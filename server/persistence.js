/* server/persistence.js — Seam lưu trữ duy nhất (Đợt A, HOP-DONG §12).
 *
 * Mọi hệ khác chỉ gọi seam này, không chạm store trực tiếp.
 * - Định dạng save: {version: 1, checksum, savedAt, profile}; checksum =
 *   SHA-256 hex của canonical JSON của profile (key sắp xếp ổn định).
 * - Key: bl:player:<id> + backup bl:player:<id>:bak (Redis) hoặc
 *   du-lieu/profiles/<id>.json + .bak (file local, CHỈ dev — KHÔNG BAO GIỜ
 *   set PERSISTENCE_BACKEND=file trên Render vì FS ephemeral).
 * - Save: đọc bản hiện tại -> ghi sang :bak -> ghi bản mới (ghi file qua
 *   tmp + fsync + rename, CẤM ghi thẳng đè file chính).
 * - Load: thử bản chính (verify checksum) -> hỏng/thiếu thì thử :bak ->
 *   cả hai hỏng thì null (server tạo profile mới, không crash).
 * - Backend chọn lúc boot: (1) có UPSTASH_REDIS_REST_URL + TOKEN -> upstash
 *   (require LAZY trong try/catch — gói chưa cài thì rơi xuống ram-only);
 *   (2) PERSISTENCE_BACKEND=file -> file; (3) còn lại -> ram-only.
 * - API promise-based (Upstash REST là async): loadProfile / saveProfile /
 *   saveAllDirty / getStatus / deleteProfile + registerProfile / markDirty /
 *   unregisterProfile / newProfile. Không bao giờ throw vì lỗi store: lỗi
 *   được log + ghi vào getStatus().lastError, game tiếp tục chạy bằng RAM.
 */
'use strict';
var fs = require('fs');
var path = require('path');
var crypto = require('crypto');

var CURRENT_VERSION = 1;
var FILE_DIR = path.join(__dirname, '..', 'du-lieu', 'profiles');

// --- Canonical JSON (key sắp xếp ổn định, đệ quy) ---
function canonical(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  var keys = Object.keys(v).sort();
  return '{' + keys.map(function (k) { return JSON.stringify(k) + ':' + canonical(v[k]); }).join(',') + '}';
}
function checksumOf(profile) {
  return crypto.createHash('sha256').update(canonical(profile), 'utf8').digest('hex');
}
function newPid() { return crypto.randomBytes(8).toString('hex'); }

// --- Template profile mới (theo public/profile-schema.json) ---
var EMBEDDED_DEFAULT = {
  id: '', name: '', lvl: 1, exp: 0, gold: 0, hp: 660, maxHp: 660, sect: null,
  atk: 0, def: 0, partyId: null, pk: 0,
  gear: { tier: 'T1', branchByTier: { T2: null, T3: null, T4: null },
    plus: { weapon: 0, hat: 0, armor: 0, gloves: 0, belt: 0, pants: 0, shoes: 0, necklace: 0 } },
  titles: [], mount: null, inventory: [], quests: {},
  vuotai: { bestFloor: 0, bestChapter: null, attemptsLeft: 3, lastDay: '', weekBest: 0, weekTimeMs: 0 },
  defense: { contribution: 0, wavesDefended: 0, lastTideDay: '' },
};
function profileTemplate() {
  try {
    var s = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public', 'profile-schema.json'), 'utf8'));
    if (s && s.profile && typeof s.profile === 'object') return JSON.parse(JSON.stringify(s.profile));
  } catch (err) { /* rơi xuống EMBEDDED_DEFAULT */ }
  return JSON.parse(JSON.stringify(EMBEDDED_DEFAULT));
}
function newProfile(pid, name) {
  var p = profileTemplate();
  p.id = pid; p.name = name || 'Khach';
  return p;
}

// --- Migrate: v1 -> giữ nguyên; đổi schema sau thì thêm switch v1 -> v2 -> ... ---
function migrate(profile) {
  if (!profile || typeof profile !== 'object') return null;
  return profile;
}

// Parse + verify 1 envelope đã đọc (string). Trả {profile, futureVersion} hoặc null.
function parseEnvelope(raw) {
  var env;
  try { env = JSON.parse(raw); } catch (err) { return null; }
  if (!env || typeof env !== 'object' || !env.profile || typeof env.profile !== 'object') return null;
  if (typeof env.version !== 'number') return null;
  if (env.checksum !== checksumOf(env.profile)) return null; // checksum sai -> coi như hỏng
  var future = env.version > CURRENT_VERSION;
  if (future) {
    // Giữ nguyên, không ghi đè: đánh dấu không-enumerable để saveProfile từ chối.
    try { Object.defineProperty(env.profile, '__futureVersion', { value: true, enumerable: false }); } catch (e) {}
    console.error('[profile] profile version tuong lai (' + env.version + ') — giu nguyen, khong ghi de: ' + env.profile.id);
  } else if (env.version !== CURRENT_VERSION) {
    var m = migrate(env.profile);
    if (!m) return null;
  }
  return { profile: env.profile, futureVersion: future };
}
function makeEnvelope(profile) {
  return JSON.stringify({ version: CURRENT_VERSION, checksum: checksumOf(profile),
    savedAt: new Date().toISOString(), profile: profile });
}

// --- Registry trong RAM (dirty-flag + savedOnce; backend nào cũng dùng) ---
var registry = new Map(); // id -> {profile, dirty, savedOnce}
var lastSaveAt = null;
var lastError = null;
function setError(msg) { lastError = String(msg).slice(0, 300); console.error('[profile] ' + lastError); }

function registerProfile(profile) {
  if (!profile || !profile.id) return;
  var rec = registry.get(profile.id);
  if (!rec) registry.set(profile.id, { profile: profile, dirty: false, savedOnce: false });
  else rec.profile = profile;
}
function markDirty(profile) {
  if (!profile || !profile.id) return;
  var rec = registry.get(profile.id);
  if (!rec) { registry.set(profile.id, { profile: profile, dirty: true, savedOnce: false }); return; }
  rec.profile = profile; rec.dirty = true;
}
function unregisterProfile(pid) { registry.delete(pid); }

// --- Backend: upstash (lazy) / file / ram-only ---
var backend = 'ram-only';
var redis = null; // client @upstash/redis (nếu có)
var backendNote = '';

function filePath(pid) { return path.join(FILE_DIR, pid + '.json'); }
function writeFileAtomic(file, content) {
  var tmp = file + '.tmp.' + process.pid;
  var fd = fs.openSync(tmp, 'w');
  try { fs.writeSync(fd, content); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, file);
}
function fileSave(pid, envelopeStr) {
  var main = filePath(pid), bak = main + '.bak';
  var cur = null;
  try { cur = fs.readFileSync(main, 'utf8'); } catch (e) { /* chưa có bản chính */ }
  if (cur !== null) writeFileAtomic(bak, cur);
  writeFileAtomic(main, envelopeStr);
}
function fileLoad(pid) {
  var main = filePath(pid), bak = main + '.bak';
  var raw = null;
  try { raw = fs.readFileSync(main, 'utf8'); } catch (e) { /* chưa có */ }
  if (raw !== null) {
    var env = parseEnvelope(raw);
    if (env) return env;
    console.error('[profile] ban chinh hong checksum (pid=' + pid + ') — thu :bak.');
  }
  try { raw = fs.readFileSync(bak, 'utf8'); } catch (e) { return null; }
  var env2 = parseEnvelope(raw);
  if (env2) console.log('[profile] load tu :bak (pid=' + pid + ').');
  return env2;
}
function fileDelete(pid) {
  [filePath(pid), filePath(pid) + '.bak'].forEach(function (f) {
    try { fs.unlinkSync(f); } catch (e) { /* chưa có */ }
  });
}
function fileCount() {
  try {
    return fs.readdirSync(FILE_DIR).filter(function (f) { return /\.json$/.test(f); }).length;
  } catch (e) { return 0; }
}

// Upstash: get/set qua REST. get có thể trả string hoặc object (client tự
// parse JSON) — chuẩn hoá về string trước khi parseEnvelope.
async function upstashGet(key) {
  var v = await redis.get(key);
  if (v === null || v === undefined) return null;
  return typeof v === 'string' ? v : JSON.stringify(v);
}
async function upstashSave(pid, envelopeStr) {
  var key = 'bl:player:' + pid, bakKey = key + ':bak';
  var cur = null;
  try { cur = await upstashGet(key); } catch (e) { /* đọc lỗi -> vẫn thử ghi */ }
  if (cur !== null) await redis.set(bakKey, cur);
  await redis.set(key, envelopeStr);
}
async function upstashLoad(pid) {
  var key = 'bl:player:' + pid;
  var raw = null;
  try { raw = await upstashGet(key); } catch (e) { throw e; }
  if (raw !== null) {
    var env = parseEnvelope(raw);
    if (env) return env;
    console.error('[profile] ban chinh hong checksum (pid=' + pid + ') — thu :bak.');
  }
  var rawBak = null;
  try { rawBak = await upstashGet(key + ':bak'); } catch (e) { return null; }
  if (rawBak === null) return null;
  var env2 = parseEnvelope(rawBak);
  if (env2) console.log('[profile] load tu :bak (pid=' + pid + ').');
  return env2;
}
async function upstashDelete(pid) {
  await redis.del('bl:player:' + pid);
  await redis.del('bl:player:' + pid + ':bak');
}

function init() {
  backend = 'ram-only'; redis = null; backendNote = '';
  var url = process.env.UPSTASH_REDIS_REST_URL, token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (url && token) {
    try {
      var mod = require('@upstash/redis'); // LAZY — gói chưa cài thì throw, rơi xuống ram-only
      redis = mod.Redis.fromEnv();
      backend = 'upstash';
      backendNote = 'Upstash Redis Free (REST).';
      console.log('[profile] backend=upstash (UPSTASH_REDIS_REST_URL da co).');
      return backend;
    } catch (err) {
      setError('UPSTASH env co nhung khong khoi tao duoc client (' + err.message + ') — dung ram-only, khong crash.');
      backend = 'ram-only'; redis = null;
      return backend;
    }
  }
  if (process.env.PERSISTENCE_BACKEND === 'file') {
    try {
      fs.mkdirSync(FILE_DIR, { recursive: true });
      backend = 'file';
      backendNote = 'File local du-lieu/profiles/ — CHI DEV, khong dung tren Render.';
      console.log('[profile] backend=file (' + FILE_DIR + ').');
    } catch (err) {
      setError('khong tao duoc thu muc file backend (' + err.message + ') — dung ram-only.');
      backend = 'ram-only';
    }
    return backend;
  }
  console.log('[profile] CANH BAO: khong co store ben — backend=ram-only, tien trinh MAT khi restart. ' +
    'Dat UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN (Huy tao tai khoan Upstash) de ben.');
  backend = 'ram-only';
  return backend;
}

function getStatus() {
  var keysApprox = null;
  if (backend === 'file') keysApprox = fileCount();
  else if (backend === 'ram-only') keysApprox = registry.size;
  // upstash: khong dem duoc neu khong SCAN — de null.
  return { backend: backend, lastSaveAt: lastSaveAt, lastError: lastError, keysApprox: keysApprox };
}

// --- API chính ---
async function loadProfile(pid) {
  if (!pid) return null;
  var rec = registry.get(pid);
  if (rec) return rec.profile; // trong RAM là mới nhất (phiên đang chạy)
  if (backend === 'file') {
    try {
      var env = fileLoad(pid);
      if (!env) return null;
      registerProfile(env.profile);
      return env.profile;
    } catch (err) { setError('load file loi (pid=' + pid + '): ' + err.message); return null; }
  }
  if (backend === 'upstash') {
    try {
      var env2 = await upstashLoad(pid);
      if (!env2) return null;
      registerProfile(env2.profile);
      return env2.profile;
    } catch (err) { setError('load upstash loi (pid=' + pid + '): ' + err.message); return null; }
  }
  return null; // ram-only: chưa có trong registry -> chưa có profile
}

async function saveProfile(profile) {
  if (!profile || !profile.id) return false;
  if (profile.__futureVersion) {
    setError('tu choi save profile version tuong lai (pid=' + profile.id + ') — giu nguyen ban cu.');
    return false;
  }
  var rec = registry.get(profile.id);
  if (rec && !rec.dirty && rec.savedOnce) return true; // không đổi -> không ghi (tiết kiệm lệnh)
  var envelopeStr = makeEnvelope(profile);
  try {
    if (backend === 'file') fileSave(profile.id, envelopeStr);
    else if (backend === 'upstash') await upstashSave(profile.id, envelopeStr);
    // ram-only: registry ĐÃ là store — không ghi gì thêm.
  } catch (err) {
    setError('save loi (pid=' + profile.id + ', backend=' + backend + '): ' + err.message);
    if (rec) rec.dirty = true; // giữ dirty để flush sau thử lại
    return false;
  }
  lastSaveAt = new Date().toISOString();
  if (rec) { rec.dirty = false; rec.savedOnce = true; }
  else registry.set(profile.id, { profile: profile, dirty: false, savedOnce: true });
  return true;
}

async function saveAllDirty() {
  var saved = 0, failed = 0;
  var ids = Array.from(registry.keys());
  for (var i = 0; i < ids.length; i++) {
    var rec = registry.get(ids[i]);
    if (!rec) continue;
    if (!rec.dirty && rec.savedOnce) continue;
    var ok = await saveProfile(rec.profile);
    if (ok) saved++; else failed++;
  }
  return { saved: saved, failed: failed, lastSaveAt: lastSaveAt };
}

async function deleteProfile(pid) {
  if (!pid) return false;
  registry.delete(pid);
  try {
    if (backend === 'file') fileDelete(pid);
    else if (backend === 'upstash') await upstashDelete(pid);
  } catch (err) { setError('delete loi (pid=' + pid + '): ' + err.message); return false; }
  return true;
}

// Dọn registry: chỉ gỡ profile đã save xong, không dirty, và không còn
// người chơi nào đang giữ (gọi sau flush). Profile save lỗi được giữ lại
// để flush sau thử lại.
function sweepStale(isLive) {
  var removed = 0;
  Array.from(registry.keys()).forEach(function (id) {
    var rec = registry.get(id);
    if (!rec) return;
    if (rec.dirty || !rec.savedOnce) return;
    if (isLive && isLive(id)) return;
    registry.delete(id); removed++;
  });
  return removed;
}

module.exports = {
  init: init, getStatus: getStatus, newProfile: newProfile, newPid: newPid,
  loadProfile: loadProfile, saveProfile: saveProfile, saveAllDirty: saveAllDirty,
  deleteProfile: deleteProfile, registerProfile: registerProfile,
  markDirty: markDirty, unregisterProfile: unregisterProfile,
  sweepStale: sweepStale,
  checksumOf: checksumOf, canonical: canonical, CURRENT_VERSION: CURRENT_VERSION,
  _fileLoad: fileLoad, _parseEnvelope: parseEnvelope, // cho unit test
};
