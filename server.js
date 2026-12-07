/* server.js — Máy chủ authoritative game mới "Chiến Võ Lâm Xưa" (GĐ-0).
 *
 * Viết mới 100%. Không copy code game cũ.
 * - Tick logic cố định 20 Hz (50 ms), MỘT đồng hồ logic duy nhất.
 * - Di chuyển theo input/vận tốc + timestamp tường minh; broadcast trạng
 *   thái (vị trí + vận tốc + trạng thái + timestamp máy chủ) 20 lần/giây.
 * - Bot và người chơi CHUNG MỘT đường mô phỏng (không có đường riêng).
 * - CẤM snap bắt kịp: máy chủ không bao giờ dịch chuyển tức thời thực thể
 *   để bắt kịp mốc. Dịch chuyển có chủ đích duy nhất là respawn (mob chết
 *   hồi sinh, người chơi vào game) — và mỗi lần đó epoch đoạn `seg` tăng,
 *   để client biết mà KHÔNG nội suy xuyên qua điểm nhảy.
 * - Chạy: node server.js  (mặc định cổng 8080; PORT=<cổng> node server.js)
 * - HTTP: phục vụ thư mục public/ (index.html, client.js, measure.js).
 * - WS: cùng cổng 8080.
 * - Vòng/quái/boss: 8 vòng CHỮ NHẬT đồng tâm, đọc từ public/map.json
 *   (thanhMoi.rings: outer/inner + lvlMin/lvlMax) + public/mob-data.json
 *   (8 loại quái/vòng, 480–2668 con/vòng theo diện tích vành, 64 boss,
 *   lịch hồi sinh theo giờ). Đọc file thất bại -> giữ 4 vòng tròn + quái
 *   placeholder cũ để game vẫn chạy (log lỗi rõ lúc boot).
 * - Bảng quản trị: POST /gm/api (mã GM_CODE), GET /gm (admin/gm.html,
 *   nằm ngoài public/). Xem BANG-DIEU-KHIEN-QUAN-TRI.md.
 * - Thế giới là 8 vòng chữ nhật cho TẤT CẢ demo (?tuong=bienkinh,
 *   ?tuong=votam, ?thanh=moi dùng chung máy chủ này).
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const WebSocket = require('ws');

const PORT = parseInt(process.env.PORT || '8080', 10);
const TICK_MS = 50;                 // 20 Hz
const TICK_S = TICK_MS / 1000;
const MAP_SIZE = 32000;              // Map gap 4 lan (Huy lenh 00:53 08/12/2026): 32000x32000, tam (16000,16000)
const TOWN = { x: 16000, y: 16000, r: 1500 }; // V0 thanh Ba Lang, r<=1500 an toan (thanh giu nguyen co)
const NO_HUNT_R = TOWN.r + 2000;        // 3500: bot KHONG san quai trong vung nay quanh thanh
const NO_HUNT_R2 = NO_HUNT_R * NO_HUNT_R; // (bot tu quanh thanh san thua V1 gan thanh — bao cao snapshot §6b;
// nguoi choi dung trong thanh nhin ra 2600 thay het vung nay: quai V1 gan thanh phai hien du cho nguoi choi)
function nearTown(x, y) { // true neu diem nam trong vung cam san quanh thanh
  var dx = x - TOWN.x, dy = y - TOWN.y;
  return dx * dx + dy * dy < NO_HUNT_R2;
}
const MAX_SPEED = 240;              // đơn vị/s (người chơi + bot)
const ACCEL = 1200;                 // đơn vị/s^2
const MOB_SPEED = 40;
const BOT_COUNT = 30;
const MOBS_PER_RING_FALLBACK = 8;
const MOB_HP = 200;
const BOT_DPS = 20;                 // sát thương bot gây ra / giây
const MOB_DPS = 4;                  // sát thương quái gây ra / giây
const MOB_RESPAWN_S = 5;
const RETREAT_HP = 0.30;            // bot rút khi máu < 30%
const HEAL_HP = 0.90;               // bot hồi xong khi máu >= 90%
const HEAL_RATE = 20;               // máu/s khi hồi ở thành

const BOT_NAMES = [
  'Phan Thien', 'Xuyen Van', 'Hoa Tuyen', 'Bach Lien', 'Thich Tue',
  'Thanh Hu', 'Tuy Ong', 'Cuong Ca', 'Tu Hang', 'Hue Nguyen',
  'Vo Tam', 'Kiem Khach', 'Dao Si', 'Thien Son', 'Dia Tang',
  'Phong Luu', 'Nguyet Nga', 'Tinh Ha', 'Long An', 'Ho Phach',
  'Kim Cang', 'Moc Lan', 'Thuy Van', 'Hoa Hong', 'Tho Dia',
  'Bao Kiem', 'Thiet Quyen', 'Nhu Phong', 'Van Du', 'Tieu Dao',
];

// ---- Nạp dữ liệu vòng/quái/boss (map.json + mob-data.json) ----
var MOB_DATA = null;
var RINGS = null;        // vòng chữ nhật (chuẩn) hoặc vòng tròn (fallback)
var DATA_OK = false;
try {
  var mapJson = JSON.parse(fs.readFileSync(path.join(__dirname, 'public', 'map.json'), 'utf8'));
  var mobJson = JSON.parse(fs.readFileSync(path.join(__dirname, 'public', 'mob-data.json'), 'utf8'));
  var tmRings = mapJson && mapJson.thanhMoi && mapJson.thanhMoi.rings;
  if (!Array.isArray(tmRings) || tmRings.length !== 8) throw new Error('thanhMoi.rings khong phai 8 vong');
  if (!Array.isArray(mobJson.rings) || mobJson.rings.length !== 8) throw new Error('mob-data.json khong phai 8 vong');
  tmRings.forEach(function (r, i) {
    if (!r.outer || !r.inner || r.lvlMin == null || r.lvlMax == null) throw new Error('vong ' + (i + 1) + ' thieu outer/inner/lvl');
    var md = mobJson.rings[i];
    if (!md || md.id !== r.id || !Array.isArray(md.mobTypes) || md.mobTypes.length !== 8 ||
        !Array.isArray(md.bosses) || md.bosses.length !== 8) {
      throw new Error('mob-data vong ' + r.id + ' thieu mobTypes/bosses (8 loai)');
    }
  });
  RINGS = tmRings.map(function (r) {
    return { id: r.id, name: r.name || ('Vong ' + r.id), lvlMin: r.lvlMin, lvlMax: r.lvlMax,
      outer: r.outer, inner: r.inner, shape: 'rect' };
  });
  MOB_DATA = mobJson;
  DATA_OK = true;
} catch (err) {
  console.error('[gd0] KHONG doc duoc map.json/mob-data.json (' + err.message + ') — ' +
    'giu 4 vong tron + quai placeholder cu de game van chay.');
  RINGS = [
    { id: 1, rMin: 1500, rMax: 7000, name: 'Dong Co Xanh', shape: 'circle' },
    { id: 2, rMin: 7000, rMax: 11000, name: 'Rung Suong Mu', shape: 'circle' },
    { id: 3, rMin: 11000, rMax: 15000, name: 'Nui Da Den', shape: 'circle' },
    { id: 4, rMin: 15000, rMax: 24000, name: 'Vuc Hac Am', shape: 'circle' },
  ];
}
var MOBS_PER_RING = DATA_OK ? (MOB_DATA.mobsPerRing || 120) : MOBS_PER_RING_FALLBACK;
// So quai that moi vong lay tu mob-data.json (field `mobs` theo vong;
// giu MOBS_PER_RING lam baseline V1 + fallback). Map 32k, mat do theo
// dien tich vanh: 480/792/1104/1416/1732/2044/2356/2668, tong 12.592 quai
// + 64 boss (Muse chot toi uu theo lenh Huy 00:42 08/12/2026).
function mobsForRing(ring) {
  if (!DATA_OK || !MOB_DATA || !MOB_DATA.rings) return MOBS_PER_RING;
  for (var i = 0; i < MOB_DATA.rings.length; i++) {
    if (MOB_DATA.rings[i].id === ring.id) return MOB_DATA.rings[i].mobs || MOBS_PER_RING;
  }
  return MOBS_PER_RING;
}
var MOB_LEASH = DATA_OK ? (MOB_DATA.mobLeash || 300) : 300;
var BOSS_LEASH = DATA_OK ? (MOB_DATA.bossLeash || 800) : 800;

function rand(a, b) { return a + Math.random() * (b - a); }
function randInt(a, b) { return Math.floor(rand(a, b + 1)); }
function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
function dist(ax, ay, bx, by) { var dx = ax - bx, dy = ay - by; return Math.sqrt(dx * dx + dy * dy); }
function inRect(x, y, r) { return x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1; }
function ringById(id) {
  for (var i = 0; i < RINGS.length; i++) if (RINGS[i].id === id) return RINGS[i];
  return null;
}
// Điểm ngẫu nhiên trong 1 vòng CHỮ NHẬT: thử tối đa 20 điểm trong outer,
// nhận điểm nằm ngoài inner (giống logic client).
function randPointInRectRing(ring) {
  for (var t = 0; t < 20; t++) {
    var x = rand(ring.outer.x0, ring.outer.x1);
    var y = rand(ring.outer.y0, ring.outer.y1);
    if (!inRect(x, y, ring.inner)) return { x: x, y: y };
  }
  // Hiếm khi trượt cả 20 lần: rơi vào dải trên của vành (chắc chắn ngoài inner).
  return { x: (ring.outer.x0 + ring.outer.x1) / 2,
           y: ring.outer.y0 + (ring.inner.y0 - ring.outer.y0) / 2 };
}
// Điểm ngẫu nhiên trong 1 vòng TRÒN (chỉ dùng khi fallback).
function randPointInCircleRing(ring) {
  var ang = rand(0, Math.PI * 2);
  var r = Math.sqrt(rand(ring.rMin * ring.rMin, ring.rMax * ring.rMax));
  return { x: clamp(TOWN.x + Math.cos(ang) * r, 0, MAP_SIZE),
           y: clamp(TOWN.y + Math.sin(ang) * r, 0, MAP_SIZE) };
}
function randPointInRing(ring) {
  return ring.shape === 'rect' ? randPointInRectRing(ring) : randPointInCircleRing(ring);
}
function ringOf(x, y) {
  if (DATA_OK) {
    // Trong hình chữ nhật thành (inner của vòng 1) -> 0.
    if (inRect(x, y, RINGS[0].inner)) return 0;
    for (var i = 0; i < RINGS.length; i++) {
      if (inRect(x, y, RINGS[i].outer) && !inRect(x, y, RINGS[i].inner)) return RINGS[i].id;
    }
    return 8; // ngoài mọi vành (không xảy ra: outer vòng 8 = cả map)
  }
  var d = dist(x, y, TOWN.x, TOWN.y);
  for (var j = 0; j < RINGS.length; j++) {
    if (d >= RINGS[j].rMin && d < RINGS[j].rMax) return RINGS[j].id;
  }
  return d < TOWN.r ? 0 : 4;
}

// ---- Đồng hồ trong game (tăng 1 phút mỗi phút thật) + sự kiện ----
var clockAbsMin = (function () { var d = new Date(); return d.getHours() * 60 + d.getMinutes(); })();
var clockMin = clockAbsMin % 1440;
var events = { tongkim: false, arena: false };
setInterval(function () { clockAbsMin++; clockMin = clockAbsMin % 1440; }, 60000);

// ---- Mã quản trị (GM_CODE env; không có thì sinh ngẫu nhiên, KHÔNG ghi file) ----
var GM_CODE = process.env.GM_CODE || null;
if (!GM_CODE) {
  GM_CODE = crypto.randomBytes(12).toString('hex'); // 24 ký tự hex
  console.log('[gm] admin code (boot-generated, set GM_CODE env for a stable code): ' + GM_CODE);
}
var gmLog = []; // tối đa 200 mục {t, action, detail}
function gmLogPush(action, detail) {
  gmLog.push({ t: new Date().toISOString(), action: action, detail: String(detail == null ? '' : detail).slice(0, 300) });
  if (gmLog.length > 200) gmLog.splice(0, gmLog.length - 200);
  console.log('[gm] ' + action + (detail ? ' ' + String(detail).slice(0, 200) : ''));
}

let nextId = 1;
const entities = new Map();   // id -> entity
const players = new Map();    // ws -> entity
let tick = 0;
let serverStartMs = Date.now();
let clientErrorCount = 0;

function makeEntity(kind, name, x, y) {
  var e = {
    id: nextId++, kind: kind, name: name,
    x: x, y: y, vx: 0, vy: 0,
    hp: 100, maxHp: 100, state: 'idle',
    seg: 1,              // epoch đoạn: tăng mỗi lần dịch chuyển có chủ đích
    ring: ringOf(x, y),
    // Điều khiển di chuyển (đầu vào chung cho mọi thực thể):
    desVx: 0, desVy: 0,  // vận tốc mong muốn
    tx: null, ty: null,  // đích click-to-move (chỉ người chơi)
    inputX: 0, inputY: 0, inputAt: 0,
    // Bot:
    brain: null, squad: null, enabled: true,
    // Mob / boss:
    wpX: null, wpY: null, wpAt: 0, deadAt: 0,
    homeX: null, homeY: null, leash: 0,
    mobType: null, lvl: null, boss: null, tier: null,
  };
  return e;
}

// ---- Quái: mỗi vòng 480–2668 con theo diện tích vành, 8 loại/vòng, cấp trong [lvlMin, lvlMax] ----
var ringSpawnCount = {}; // ringId -> số con đã spawn (type = types[i % 8])
function mobDataForRing(ringId) {
  if (!DATA_OK) return null;
  for (var i = 0; i < MOB_DATA.rings.length; i++) {
    if (MOB_DATA.rings[i].id === ringId) return MOB_DATA.rings[i];
  }
  return null;
}
function resolveMobType(ringId, type) {
  var md = mobDataForRing(ringId);
  if (!md) return null;
  if (typeof type === 'number' && type >= 0 && type < md.mobTypes.length) return type;
  if (typeof type === 'string') {
    for (var i = 0; i < md.mobTypes.length; i++) {
      if (md.mobTypes[i].name === type || md.mobTypes[i].name.toLowerCase() === type.toLowerCase()) return i;
    }
  }
  return null;
}
function spawnMob(ring, opts) {
  opts = opts || {};
  var p = (opts.x != null && opts.y != null)
    ? { x: clamp(+opts.x, 0, MAP_SIZE), y: clamp(+opts.y, 0, MAP_SIZE) }
    : randPointInRing(ring);
  var m = makeEntity('mob', 'Quai', p.x, p.y);
  m.homeX = p.x; m.homeY = p.y; m.leash = MOB_LEASH;
  if (DATA_OK) {
    var md = mobDataForRing(m.ring) || mobDataForRing(ring.id);
    var ti;
    if (opts.type != null) {
      ti = resolveMobType(m.ring, opts.type);
      if (ti == null) ti = resolveMobType(ring.id, opts.type);
      if (ti == null) ti = (ringSpawnCount[ring.id] || 0) % 8;
    } else {
      ti = (ringSpawnCount[ring.id] || 0) % 8;
    }
    ringSpawnCount[ring.id] = (ringSpawnCount[ring.id] || 0) + 1;
    m.mobType = ti;
    m.name = md.mobTypes[ti].name;
    m.lvl = randInt(ring.lvlMin, ring.lvlMax);
    m.boss = null; m.tier = null;
  } else {
    m.name = 'Quai V' + ring.id + '-' + m.id;
    m.mobType = null; m.lvl = null; m.boss = null; m.tier = null;
  }
  m.maxHp = MOB_HP; m.hp = MOB_HP;
  m.state = 'wander';
  pickMobWaypoint(m);
  entities.set(m.id, m);
  return m;
}
function pickMobWaypoint(m) {
  var leash = m.leash || 300;
  var ring = ringById(m.ring);
  // Vong chu nhat la hinh vanh khuyen (outer tru inner) — KHONG loi: duong
  // thang giua 2 diem cung vanh co the cat ngang vung trong (thanh / vong
  // trong hon) lam quai lac sang vong khac luc di bo. Chia vanh thanh 4 dai
  // chu nhat (tren/duoi/trai/phai); dich chi trong cung dai voi home thi
  // duong di luon nam trong dai (hinh chu nhat loi) -> quai dung bai that.
  var band = null;
  if (ring && ring.shape === 'rect') {
    var o = ring.outer, n = ring.inner;
    if (m.homeY < n.y0) band = { x0: o.x0, y0: o.y0, x1: o.x1, y1: n.y0 };
    else if (m.homeY > n.y1) band = { x0: o.x0, y0: n.y1, x1: o.x1, y1: o.y1 };
    else if (m.homeX < n.x0) band = { x0: o.x0, y0: n.y0, x1: n.x0, y1: n.y1 };
    else band = { x0: n.x1, y0: n.y0, x1: o.x1, y1: n.y1 };
  }
  for (var t = 0; t < 20; t++) {
    var a = rand(0, Math.PI * 2);
    var r = Math.sqrt(Math.random()) * leash;
    var x = clamp(m.homeX + Math.cos(a) * r, 0, MAP_SIZE);
    var y = clamp(m.homeY + Math.sin(a) * r, 0, MAP_SIZE);
    if (band) {
      x = clamp(x, band.x0, band.x1);
      y = clamp(y, band.y0, band.y1);
    }
    if (ringOf(x, y) === m.ring) { m.wpX = x; m.wpY = y; m.wpAt = Date.now(); return; }
  }
  m.wpX = m.homeX; m.wpY = m.homeY; m.wpAt = Date.now();
}
function respawnMob(m) {
  var ring = ringById(m.ring) || RINGS[0];
  var p = randPointInRing(ring);
  m.x = p.x; m.y = p.y; m.vx = 0; m.vy = 0;
  m.homeX = p.x; m.homeY = p.y;
  m.hp = m.maxHp; m.state = 'wander'; m.seg++;   // epoch tăng: client không nội suy xuyên
  pickMobWaypoint(m);
}

// ---- Boss: 64 con (mỗi vòng 8: 5 thấp + 2 trung + 1 cao) ----
var bossDefs = [];      // {name, tier, ringId}
var bossesByName = {};  // name -> {def, id (entity id, null neu chua co), nextSpawnAbsMin}
function bossLvl(def, ring) {
  var span = ring.lvlMax - ring.lvlMin;
  if (def.tier === 'low') return ring.lvlMin + Math.round(span * 0.25);
  if (def.tier === 'mid') return ring.lvlMin + Math.round(span * 0.60);
  return ring.lvlMax;
}
function nextBossSpawnAbsMin(tier, fromAbs) {
  var sched = MOB_DATA.bossSchedule;
  if (tier === 'low') { var e = sched.low.everyMin || 30; return (Math.floor(fromAbs / e) + 1) * e; }
  if (tier === 'mid') { var e2 = sched.mid.everyMin || 60; return (Math.floor(fromAbs / e2) + 1) * e2; }
  var times = (sched.high.times || ['12:00', '20:00']).map(function (s) {
    var parts = String(s).split(':'); return parseInt(parts[0], 10) * 60 + parseInt(parts[1], 10);
  }).sort(function (a, b) { return a - b; });
  var day = Math.floor(fromAbs / 1440), inDay = fromAbs % 1440;
  for (var i = 0; i < times.length; i++) if (times[i] > inDay) return day * 1440 + times[i];
  return (day + 1) * 1440 + times[0];
}
function spawnBoss(def, x, y) {
  var ring = ringById(def.ringId) || RINGS[0];
  var p = (x != null && y != null)
    ? { x: clamp(+x, 0, MAP_SIZE), y: clamp(+y, 0, MAP_SIZE) }
    : randPointInRing(ring);
  var b = makeEntity('mob', def.name, p.x, p.y);
  b.homeX = p.x; b.homeY = p.y; b.leash = BOSS_LEASH;
  b.boss = def.tier; b.tier = def.tier; b.mobType = null;
  b.lvl = bossLvl(def, ring);
  b.maxHp = MOB_HP * (MOB_DATA.bossHpMult[def.tier] || 1);
  b.hp = b.maxHp;
  b.state = 'wander';
  pickMobWaypoint(b);
  entities.set(b.id, b);
  bossesByName[def.name].id = b.id;
  bossesByName[def.name].nextSpawnAbsMin = null;
  return b;
}
function killMob(m, now) {
  m.hp = 0; m.state = 'dead'; m.deadAt = now || Date.now(); m.desVx = 0; m.desVy = 0;
  if (m.boss && bossesByName[m.name]) {
    bossesByName[m.name].nextSpawnAbsMin = nextBossSpawnAbsMin(m.boss, clockAbsMin);
  }
}
function bossByName(name) {
  var rec = bossesByName[name];
  if (!rec) return null;
  var e = rec.id != null ? entities.get(rec.id) : null;
  return { rec: rec, entity: e };
}

if (DATA_OK) {
  MOB_DATA.rings.forEach(function (md) {
    md.bosses.forEach(function (bd) {
      var def = { name: bd.name, tier: bd.tier, ringId: md.id };
      bossDefs.push(def);
      bossesByName[bd.name] = { def: def, id: null, nextSpawnAbsMin: null };
    });
  });
}
for (var ri = 0; ri < RINGS.length; ri++) {
  var n = mobsForRing(RINGS[ri]);
  for (var mi = 0; mi < n; mi++) spawnMob(RINGS[ri]);
}
if (DATA_OK) bossDefs.forEach(function (def) { spawnBoss(def); });

// Kiểm hồi sinh boss theo GIỜ CỐ ĐỊNH, mỗi 10 giây.
setInterval(function () {
  if (!DATA_OK) return;
  try {
    bossDefs.forEach(function (def) {
      var rec = bossesByName[def.name];
      if (rec.nextSpawnAbsMin == null) return;
      if (clockAbsMin < rec.nextSpawnAbsMin) return;
      var old = rec.id != null ? entities.get(rec.id) : null;
      if (old && old.state !== 'dead') { rec.nextSpawnAbsMin = null; return; }
      if (old) entities.delete(old.id);
      var b = spawnBoss(def);
      console.log('[boss] hoi sinh theo lich: ' + def.name + ' (vong ' + def.ringId +
        ', ' + def.tier + ') tai (' + Math.round(b.x) + ',' + Math.round(b.y) + ')');
    });
  } catch (err) { console.error('[boss-respawn-check]', err); }
}, 10000);

// ---- Bot: não v0 (máy trạng thái đơn giản; bản đầy đủ kiểu Võ Tâm Offline ở phần sau) ----
function spawnBot(i) {
  var ring = RINGS[i % RINGS.length];
  var p = randPointInRing(ring);
  var b = makeEntity('bot', BOT_NAMES[i % BOT_NAMES.length], p.x, p.y);
  b.maxHp = 100; b.hp = 100;
  b.ring = ring.id;
  b.homeRing = ring.id; // vong nha co dinh: bot luon quay ve bai cua minh sau khi hoi mau o thanh
  b.squad = (i % 13) + 1;
  b.enabled = true;
  b.brain = { state: 'idle', idleUntil: Date.now() + rand(500, 3000),
    wpX: p.x, wpY: p.y, targetMob: null, gmTask: null, gmTarget: null };
  b.state = 'idle';
  entities.set(b.id, b);
  return b;
}
for (var bi = 0; bi < BOT_COUNT; bi++) spawnBot(bi);

function nearestLiveMob(x, y, range, allowNearTown) {
  // Bot KHONG danh boss (boss la noi dung tranh gianh cua nguoi choi;
  // Huy lenh toi uu 08/12/2026): chi tim quai thuong con song gan nhat.
  // + Bot KHONG san quai trong vung cam san quanh thanh (bot tu quanh
  // thanh san thua V1 gan thanh — bao cao snapshot §6b): quai gan thanh
  // chi danh cho nguoi choi. GM hunt (allowNearTown=true) la lenh truc
  // tiep cua quan tri, duoc phep san moi noi.
  // Ap cho ca nao mac dinh (patrol/chase) lan GM hunt.
  var best = null, bestD = range;
  entities.forEach(function (e) {
    if (e.kind !== 'mob' || e.state === 'dead' || e.boss) return;
    if (!allowNearTown && nearTown(e.x, e.y)) return;
    var d = dist(x, y, e.x, e.y);
    if (d < bestD) { bestD = d; best = e; }
  });
  return best;
}

// Diem tuan tra cua bot: trong vong NHA cua no (homeRing, co dinh tu luc
// spawn), NGOAI vung cam san quanh thanh. (Bot ve thanh hoi mau roi tuan
// tra ngay cua thanh lam thua V1 gan thanh; phai dung homeRing chu khong
// dung ring hien tai — ring hien tai cua bot vua hoi xong la 0 (thanh),
// dung no se day tat ca bot ve cung 1 vong.)
function randPatrolPoint(bot) {
  var ring = ringById(bot.homeRing || bot.ring) || RINGS[0];
  var best = null, bestD = -1;
  for (var t = 0; t < 20; t++) {
    var p = randPointInRing(ring);
    if (!nearTown(p.x, p.y)) return p;
    var d = dist(p.x, p.y, TOWN.x, TOWN.y);
    if (d > bestD) { bestD = d; best = p; }
  }
  return best || randPointInRing(ring);
}

// Một bước mô phỏng cho 1 thực thể: gia tốc về vận tốc mong muốn rồi tích phân.
function integrate(e) {
  var dvx = e.desVx - e.vx, dvy = e.desVy - e.vy;
  var dlen = Math.sqrt(dvx * dvx + dvy * dvy);
  var maxD = ACCEL * TICK_S;
  if (dlen > maxD && dlen > 0) { dvx = dvx / dlen * maxD; dvy = dvy / dlen * maxD; }
  e.vx += dvx; e.vy += dvy;
  e.x = clamp(e.x + e.vx * TICK_S, 0, MAP_SIZE);
  e.y = clamp(e.y + e.vy * TICK_S, 0, MAP_SIZE);
  e.ring = ringOf(e.x, e.y);
}

function moveToward(e, tx, ty, speed) {
  var dx = tx - e.x, dy = ty - e.y;
  var d = Math.sqrt(dx * dx + dy * dy);
  if (d < 10) { e.desVx = 0; e.desVy = 0; return true; }
  e.desVx = dx / d * speed; e.desVy = dy / d * speed;
  return false;
}

// Bot gây sát thương lên 1 quái (dùng chung cho não mặc định + GM hunt).
function botDamageMob(b, m, now) {
  m.hp -= BOT_DPS * TICK_S;
  b.hp -= MOB_DPS * TICK_S;
  if (m.hp <= 0) killMob(m, now);
}

function botTick(b, now) {
  var br = b.brain;
  // GM: tắt bot -> đứng yên, state 'off'.
  if (!b.enabled) { b.desVx = 0; b.desVy = 0; b.state = 'off'; return; }
  // GM: nhiệm vụ ghi đè (gmTask) thắng não mặc định.
  if (br.gmTask) {
    if (br.gmTask === 'hunt') {
      var mob = nearestLiveMob(b.x, b.y, 20000, true); // GM hunt: lenh truc tiep, san moi noi
      if (!mob) { b.desVx = 0; b.desVy = 0; b.state = 'idle'; return; }
      if (dist(b.x, b.y, mob.x, mob.y) <= 150) {
        b.state = 'attack'; b.desVx = 0; b.desVy = 0;
        botDamageMob(b, mob, now);
      } else {
        b.state = 'chase';
        moveToward(b, mob.x, mob.y, MAX_SPEED);
      }
      return;
    }
    if (br.gmTask === 'town') {
      if (dist(b.x, b.y, TOWN.x, TOWN.y) <= TOWN.r * 0.8) {
        b.desVx = 0; b.desVy = 0; b.state = 'idle';
      } else {
        b.state = 'town';
        moveToward(b, TOWN.x, TOWN.y, MAX_SPEED);
      }
      return;
    }
    if (br.gmTask === 'idle') { b.desVx = 0; b.desVy = 0; b.state = 'idle'; return; }
    if (br.gmTask === 'follow') {
      var tgt = br.gmTarget != null ? entities.get(br.gmTarget) : null;
      if (!tgt || tgt.kind !== 'player') { b.desVx = 0; b.desVy = 0; b.state = 'idle'; return; }
      if (dist(b.x, b.y, tgt.x, tgt.y) <= 120) { b.desVx = 0; b.desVy = 0; b.state = 'follow'; }
      else { b.state = 'follow'; moveToward(b, tgt.x, tgt.y, MAX_SPEED); }
      return;
    }
  }
  // Rút khi máu thấp (ưu tiên cao nhất, trừ khi đang hồi).
  if (b.hp < b.maxHp * RETREAT_HP && br.state !== 'heal' && br.state !== 'retreat') {
    br.state = 'retreat'; br.targetMob = null;
  }
  switch (br.state) {
    case 'idle':
      b.desVx = 0; b.desVy = 0; b.state = 'idle';
      if (now >= br.idleUntil) {
        var p = randPatrolPoint(b);
        br.wpX = p.x; br.wpY = p.y; br.state = 'patrol';
      }
      break;
    case 'patrol': {
      b.state = 'patrol';
      // Chi san khi dang o vong NHA: tren duong tu thanh ve bai, bot di
      // thang khong dung danh — neu khong bot cu gap quai la dung danh
      // (V1 day quai, cach 600 luc nao cung co muc tieu) nen mai ket o
      // V1 gan thanh, khong bao gio ve duoc bai cua minh.
      var mob = (b.ring === b.homeRing) ? nearestLiveMob(b.x, b.y, 600) : null;
      if (mob) { br.targetMob = mob.id; br.state = 'chase'; break; }
      if (moveToward(b, br.wpX, br.wpY, MAX_SPEED)) {
        br.state = 'idle'; br.idleUntil = now + rand(2000, 5000);
      }
      break;
    }
    case 'chase': {
      b.state = 'chase';
      var m = entities.get(br.targetMob);
      if (!m || m.state === 'dead' || m.boss || nearTown(m.x, m.y) || dist(b.x, b.y, m.x, m.y) > 800) {
        br.targetMob = null; br.state = 'patrol'; break;
      }
      if (dist(b.x, b.y, m.x, m.y) <= 150) { br.state = 'attack'; break; }
      moveToward(b, m.x, m.y, MAX_SPEED);
      break;
    }
    case 'attack': {
      b.state = 'attack';
      var m2 = entities.get(br.targetMob);
      if (!m2 || m2.state === 'dead' || m2.boss || nearTown(m2.x, m2.y)) { br.targetMob = null; br.state = 'patrol'; break; }
      b.desVx = 0; b.desVy = 0;
      if (dist(b.x, b.y, m2.x, m2.y) > 200) { br.state = 'chase'; break; }
      // Gây sát thương + nhận sát thương lại từ quái.
      botDamageMob(b, m2, now);
      if (m2.state === 'dead') { br.targetMob = null; br.state = 'patrol'; }
      break;
    }
    case 'retreat':
      b.state = 'retreat';
      if (dist(b.x, b.y, TOWN.x, TOWN.y) <= TOWN.r * 0.8) { br.state = 'heal'; break; }
      moveToward(b, TOWN.x, TOWN.y, MAX_SPEED);
      break;
    case 'heal':
      b.state = 'heal';
      b.desVx = 0; b.desVy = 0;
      b.hp = Math.min(b.maxHp, b.hp + HEAL_RATE * TICK_S);
      if (b.hp >= b.maxHp * HEAL_HP) {
        br.state = 'idle'; br.idleUntil = now + rand(500, 1500);
      }
      break;
  }
}

function mobTick(m, now) {
  if (m.state === 'dead') {
    if (m.boss) return; // boss hồi sinh theo GIỜ CỐ ĐỊNH (kiểm mỗi 10 s), không đếm 5 s
    if (now - m.deadAt >= MOB_RESPAWN_S * 1000) respawnMob(m);
    return;
  }
  // Đi lang thang chậm, đổi đích mỗi 4-8 s hoặc khi tới nơi.
  if (m.wpX === null || now - m.wpAt > rand(4000, 8000) ||
      moveToward(m, m.wpX, m.wpY, MOB_SPEED)) {
    pickMobWaypoint(m);
  }
}

function playerTick(p, now) {
  // WASD (input) thắng click-to-move.
  if (now - p.inputAt <= 500 && (p.inputX !== 0 || p.inputY !== 0)) {
    var len = Math.sqrt(p.inputX * p.inputX + p.inputY * p.inputY) || 1;
    p.desVx = p.inputX / len * MAX_SPEED;
    p.desVy = p.inputY / len * MAX_SPEED;
    p.tx = null; p.ty = null;
    p.state = 'move';
  } else if (p.tx !== null && p.ty !== null) {
    if (moveToward(p, p.tx, p.ty, MAX_SPEED)) { p.tx = null; p.ty = null; p.state = 'idle'; }
    else p.state = 'move';
  } else {
    p.desVx = 0; p.desVy = 0;
    p.state = 'idle';
  }
}

function simStep() {
  var now = Date.now();
  tick++;
  entities.forEach(function (e) {
    if (e.kind === 'bot') botTick(e, now);
    else if (e.kind === 'mob') mobTick(e, now);
    else if (e.kind === 'player') playerTick(e, now);
    integrate(e);
  });
}

// ---- Snapshot delta + interest (toi uu 08/12/2026) ----
// Truoc: moi tick (20 Hz) gui FULL ~1054 thuc the (~186 KB/ban,
// ~3,6 MB/s/client) lam nghe duong truyen, tele Xa phu tre 5-15 s.
// Sau: moi client chi nhan thuc the trong tam nhin (interest, ban kinh
// 2600 quanh nguoi choi — man hinh zoom 1,2 ~1333x667 don vi the gioi,
// 2600 du phu + bien) + chi nhan thuc the doi trang thai (delta).
// Full refresh moi 20 tick (1 s) de client moi/lech tu dong phuc hoi.
// Tin giu nguyen dang {type:'snapshot', t, tick, entities:[...]} + them
// 2 field cong them (full, removed) — client cu bo qua field la; client
// hien tai merge delta trong measure.js recordSnapshot(). Khong doi giao
// thuc client, khong doi tick 20 Hz.
var INTEREST_R = 2600;
var INTEREST_R2 = INTEREST_R * INTEREST_R;
var FULL_EVERY_TICKS = 20; // full refresh moi 1 s
var clientSnap = new Map(); // ws -> {ws, last: Map(id->chuoi JSON lan gui truoc), hasBaseline}
var netStats = { bytesSent: 0, snapsSent: 0, fullSnaps: 0, deltaSnaps: 0, entSent: 0 };

function snapEnt(e) {
  var o = { id: e.id, name: e.name, kind: e.kind,
    x: +e.x.toFixed(2), y: +e.y.toFixed(2),
    vx: +e.vx.toFixed(2), vy: +e.vy.toFixed(2),
    state: e.state, hp: Math.round(e.hp), maxHp: e.maxHp,
    seg: e.seg, ring: e.ring };
  if (e.kind === 'mob') { o.mobType = e.mobType; o.lvl = e.lvl; o.boss = e.boss; }
  return o;
}

// Snapshot rieng cho 1 client: chi thuc the trong interest + chi thuc the
// doi so voi lan gui truoc (so chuoi JSON). Tra null neu client chua join
// (chua co tam interest).
function snapshotForClient(st, nowMs, isFull) {
  var pl = players.get(st.ws);
  if (!pl) return null;
  var px = pl.x, py = pl.y;
  var list = [];
  var seen = new Set();
  entities.forEach(function (e) {
    var dx = e.x - px, dy = e.y - py;
    if (dx * dx + dy * dy > INTEREST_R2) return;
    seen.add(e.id);
    var ent = snapEnt(e);
    var sig = JSON.stringify(ent);
    if (isFull || st.last.get(e.id) !== sig) {
      list.push(ent);
      st.last.set(e.id, sig);
    }
  });
  var removed = [];
  st.last.forEach(function (_v, id) {
    if (!seen.has(id)) { removed.push(id); st.last.delete(id); }
  });
  var snap = { type: 'snapshot', t: nowMs, tick: tick, full: isFull, entities: list };
  if (removed.length) snap.removed = removed;
  return snap;
}

// ---- Tóm tắt thực thể cho API GM ----
function entitySummary(e) {
  var o = { id: e.id, name: e.name, kind: e.kind,
    x: Math.round(e.x), y: Math.round(e.y),
    hp: Math.round(e.hp), maxHp: e.maxHp, state: e.state, ring: e.ring, seg: e.seg };
  if (e.kind === 'mob') { o.mobType = e.mobType; o.lvl = e.lvl; o.boss = e.boss; o.tier = e.tier; }
  if (e.kind === 'bot') { o.task = e.brain ? e.brain.gmTask : null; o.enabled = e.enabled; o.squad = e.squad; o.homeRing = e.homeRing || null; }
  return o;
}
function ringCounts() {
  return RINGS.map(function (r) {
    var mobs = 0, bosses = 0;
    entities.forEach(function (e) {
      if (e.kind !== 'mob' || e.ring !== r.id) return;
      if (e.boss) bosses++; else mobs++;
    });
    return { id: r.id, mobs: mobs, bosses: bosses };
  });
}
function countEntities() {
  var c = { total: entities.size, players: 0, bots: 0, mobs: 0, bosses: 0 };
  entities.forEach(function (e) {
    if (e.kind === 'player') c.players++;
    else if (e.kind === 'bot') c.bots++;
    else if (e.kind === 'mob') { if (e.boss) c.bosses++; else c.mobs++; }
  });
  return c;
}
function gmOk(extra) {
  var o = { ok: true };
  if (extra) Object.keys(extra).forEach(function (k) { o[k] = extra[k]; });
  return o;
}
function gmErr(msg) { return { ok: false, error: msg }; }

// ---- Xử lý 1 action GM (đã qua xác thực mã) ----
function handleGmAction(body) {
  var action = body.action;
  var id = body.id != null ? parseInt(body.id, 10) : null;
  switch (action) {
    case 'status': {
      var rc = ringCounts();
      return gmOk({ tick: tick, uptimeMs: Date.now() - serverStartMs,
        entities: countEntities(), rings: rc,
        events: { tongkim: events.tongkim, arena: events.arena }, clockMin: clockMin });
    }
    case 'list-mobs': {
      var ringFilter = body.ring != null ? parseInt(body.ring, 10) : null;
      var mobs = [];
      entities.forEach(function (e) {
        if (e.kind !== 'mob') return;
        if (ringFilter != null && e.ring !== ringFilter) return;
        mobs.push({ id: e.id, name: e.name, type: e.mobType, lvl: e.lvl, tier: e.tier,
          ring: e.ring, x: Math.round(e.x), y: Math.round(e.y),
          hp: Math.round(e.hp), maxHp: e.maxHp, state: e.state, seg: e.seg });
      });
      return gmOk({ mobs: mobs });
    }
    case 'list-bots': {
      var bots = [];
      entities.forEach(function (e) {
        if (e.kind !== 'bot') return;
        bots.push({ id: e.id, name: e.name, x: Math.round(e.x), y: Math.round(e.y),
          hp: Math.round(e.hp), maxHp: e.maxHp, state: e.state,
          task: e.brain ? e.brain.gmTask : null, enabled: e.enabled,
          squad: e.squad, ring: e.ring, homeRing: e.homeRing || null, seg: e.seg });
      });
      return gmOk({ bots: bots });
    }
    case 'list-players': {
      var pls = [];
      entities.forEach(function (e) {
        if (e.kind !== 'player') return;
        pls.push({ id: e.id, name: e.name, x: Math.round(e.x), y: Math.round(e.y),
          hp: Math.round(e.hp), maxHp: e.maxHp, ring: e.ring, seg: e.seg });
      });
      return gmOk({ players: pls });
    }
    case 'spawn-mob': {
      var ringId = body.ring != null ? parseInt(body.ring, 10) : 1;
      var ring = ringById(ringId);
      if (!ring) return gmErr('bad ring');
      if (body.type != null && DATA_OK && resolveMobType(ringId, body.type) == null) return gmErr('bad type');
      var m = spawnMob(ring, { type: body.type, x: body.x, y: body.y });
      gmLogPush('spawn-mob', 'ring=' + ringId + ' id=' + m.id + ' ' + m.name + ' (' + Math.round(m.x) + ',' + Math.round(m.y) + ')');
      return gmOk({ entity: entitySummary(m) });
    }
    case 'spawn-boss': {
      if (!DATA_OK) return gmErr('boss data unavailable');
      var brec = bossByName(body.name);
      if (!brec) return gmErr('unknown boss');
      if (brec.entity && brec.entity.state !== 'dead') {
        return { ok: false, error: 'boss already alive', id: brec.entity.id };
      }
      if (brec.entity) entities.delete(brec.entity.id);
      var b = spawnBoss(brec.rec.def);
      gmLogPush('spawn-boss', b.name + ' id=' + b.id + ' (' + Math.round(b.x) + ',' + Math.round(b.y) + ')');
      return gmOk({ entity: entitySummary(b) });
    }
    case 'boss-respawn': {
      if (!DATA_OK) return gmErr('boss data unavailable');
      var r2 = bossByName(body.name);
      if (!r2) return gmErr('unknown boss');
      if (r2.entity) entities.delete(r2.entity.id);
      var b2 = spawnBoss(r2.rec.def);
      gmLogPush('boss-respawn', b2.name + ' id=' + b2.id + ' (' + Math.round(b2.x) + ',' + Math.round(b2.y) + ')');
      return gmOk({ entity: entitySummary(b2) });
    }
    case 'remove-entity': {
      var e1 = id != null ? entities.get(id) : null;
      if (!e1) return gmErr('not found');
      if (e1.kind !== 'mob') return gmErr('only mob/boss can be removed');
      if (e1.boss && bossesByName[e1.name]) {
        bossesByName[e1.name].id = null;
        bossesByName[e1.name].nextSpawnAbsMin = nextBossSpawnAbsMin(e1.boss, clockAbsMin);
      }
      entities.delete(e1.id);
      gmLogPush('remove-entity', 'id=' + e1.id + ' ' + e1.name);
      return gmOk({ removed: e1.id });
    }
    case 'teleport-entity': {
      var e2 = id != null ? entities.get(id) : null;
      if (!e2) return gmErr('not found');
      if (body.x == null || body.y == null || isNaN(+body.x) || isNaN(+body.y)) return gmErr('bad x/y');
      var nx = clamp(+body.x, 0, MAP_SIZE), ny = clamp(+body.y, 0, MAP_SIZE);
      e2.x = nx; e2.y = ny; e2.vx = 0; e2.vy = 0; e2.seg++;
      e2.ring = ringOf(nx, ny);
      e2.tx = null; e2.ty = null; e2.inputX = 0; e2.inputY = 0; e2.desVx = 0; e2.desVy = 0;
      if (e2.kind === 'bot' && e2.brain) {
        e2.brain.state = 'idle'; e2.brain.idleUntil = Date.now() + 1000;
        e2.brain.wpX = nx; e2.brain.wpY = ny; e2.brain.targetMob = null; e2.state = 'idle';
      }
      if (e2.kind === 'mob') { e2.homeX = nx; e2.homeY = ny; pickMobWaypoint(e2); }
      gmLogPush('teleport-entity', 'id=' + e2.id + ' ' + e2.name + ' -> (' + nx + ',' + ny + ')');
      return gmOk({ entity: entitySummary(e2) });
    }
    case 'set-mob': {
      var e3 = id != null ? entities.get(id) : null;
      if (!e3) return gmErr('not found');
      if (e3.kind !== 'mob') return gmErr('not a mob');
      if (body.maxHp != null) {
        var mh = +body.maxHp;
        if (!(mh > 0)) return gmErr('bad maxHp');
        e3.maxHp = mh;
        if (e3.hp > mh) e3.hp = mh;
      }
      if (body.hp != null) e3.hp = clamp(+body.hp, 0, e3.maxHp);
      if (e3.hp <= 0 && e3.state !== 'dead') killMob(e3, Date.now());
      gmLogPush('set-mob', 'id=' + e3.id + ' ' + e3.name + ' hp=' + Math.round(e3.hp) + '/' + e3.maxHp);
      return gmOk({ entity: entitySummary(e3) });
    }
    case 'bot-set': {
      var e4 = id != null ? entities.get(id) : null;
      if (!e4) return gmErr('not found');
      if (e4.kind !== 'bot') return gmErr('not a bot');
      if (body.enabled != null) e4.enabled = !!body.enabled;
      if ('task' in body) {
        var task = body.task;
        if (task !== null && task !== 'hunt' && task !== 'town' && task !== 'idle' && task !== 'follow') {
          return gmErr('bad task');
        }
        e4.brain.gmTask = task;
        if (task === 'follow' && body.targetId == null && e4.brain.gmTarget == null) {
          // follow không target -> bot sẽ idle (xử lý trong botTick)
        }
      }
      if (body.targetId != null) e4.brain.gmTarget = parseInt(body.targetId, 10);
      if ('targetId' in body && body.targetId == null) e4.brain.gmTarget = null;
      if (body.squad != null) e4.squad = clamp(parseInt(body.squad, 10) || 1, 1, 13);
      if (body.x != null && body.y != null) {
        e4.x = clamp(+body.x, 0, MAP_SIZE); e4.y = clamp(+body.y, 0, MAP_SIZE);
        e4.vx = 0; e4.vy = 0; e4.seg++; e4.ring = ringOf(e4.x, e4.y);
        e4.brain.state = 'idle'; e4.brain.idleUntil = Date.now() + 1000;
        e4.brain.wpX = e4.x; e4.brain.wpY = e4.y; e4.brain.targetMob = null; e4.state = 'idle';
      }
      gmLogPush('bot-set', 'id=' + e4.id + ' ' + e4.name + ' task=' + e4.brain.gmTask +
        ' enabled=' + e4.enabled + ' squad=' + e4.squad);
      return gmOk({ bot: entitySummary(e4) });
    }
    case 'player-heal': {
      var e5 = id != null ? entities.get(id) : null;
      if (!e5) return gmErr('not found');
      if (e5.kind !== 'player') return gmErr('not a player');
      e5.hp = e5.maxHp;
      gmLogPush('player-heal', 'id=' + e5.id + ' ' + e5.name);
      return gmOk({ player: entitySummary(e5) });
    }
    case 'player-kick': {
      var e6 = id != null ? entities.get(id) : null;
      if (!e6) return gmErr('not found');
      if (e6.kind !== 'player') return gmErr('not a player');
      var kickedWs = null;
      players.forEach(function (p, ws) { if (p.id === e6.id) kickedWs = ws; });
      if (kickedWs) { try { kickedWs.close(); } catch (err) {} players.delete(kickedWs); }
      entities.delete(e6.id);
      gmLogPush('player-kick', 'id=' + e6.id + ' ' + e6.name);
      return gmOk({ kicked: e6.id });
    }
    case 'event': {
      if (body.name !== 'tongkim' && body.name !== 'arena') return gmErr('bad event name');
      events[body.name] = !!body.open;
      gmLogPush('event', body.name + ' open=' + events[body.name]);
      return gmOk({ events: { tongkim: events.tongkim, arena: events.arena } });
    }
    case 'clock': {
      if (body.min != null) {
        var mn = parseInt(body.min, 10);
        if (isNaN(mn) || mn < 0 || mn > 1439) return gmErr('bad min (0-1439)');
        clockAbsMin = Math.floor(clockAbsMin / 1440) * 1440 + mn;
        clockMin = mn;
        gmLogPush('clock', 'set clockMin=' + mn);
      }
      return gmOk({ clockMin: clockMin });
    }
    case 'log': {
      var n = body.n != null ? parseInt(body.n, 10) : 50;
      if (isNaN(n) || n < 1) n = 50;
      if (n > 200) n = 200;
      return gmOk({ entries: gmLog.slice(-n) });
    }
    default:
      return gmErr('unknown action');
  }
}

// ---- HTTP tĩnh ----
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.md': 'text/plain; charset=utf-8' };
const PUBLIC_DIR = path.join(__dirname, 'public');
const ADMIN_HTML = path.join(__dirname, 'admin', 'gm.html');
const httpServer = http.createServer(function (req, res) {
  try {
    if (req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, tick: tick, entities: entities.size,
        uptimeMs: Date.now() - serverStartMs, clientErrors: clientErrorCount,
        rings: ringCounts(), gm: true,
        net: { bytesSent: netStats.bytesSent, snapsSent: netStats.snapsSent,
          fullSnaps: netStats.fullSnaps, deltaSnaps: netStats.deltaSnaps,
          entSent: netStats.entSent,
          kbPerSnap: netStats.snapsSent ? +(netStats.bytesSent / netStats.snapsSent / 1024).toFixed(2) : 0 } }));
      return;
    }
    // Bảng quản trị: trang HTML (ngoài public/, không đoán được qua /gm.html).
    if (req.method === 'GET' && req.url.split('?')[0] === '/gm') {
      fs.readFile(ADMIN_HTML, function (err, data) {
        if (err) {
          res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Bang dieu khien quan tri (admin/gm.html) chua co — nhan vien khac dang viet song song. API /gm/api van chay.');
          return;
        }
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(data);
      });
      return;
    }
    // API quản trị (tách khỏi kênh chơi).
    if (req.method === 'POST' && req.url.split('?')[0] === '/gm/api') {
      var chunks = [];
      req.on('data', function (c) { chunks.push(c); });
      req.on('end', function () {
        var body;
        try { body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); }
        catch (e) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(gmErr('bad json')));
          return;
        }
        if (!body || body.code !== GM_CODE) {
          console.log('[gm] unauthorized /gm/api action=' + (body && body.action));
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(gmErr('unauthorized')));
          return;
        }
        var out;
        try { out = handleGmAction(body); }
        catch (err) {
          console.error('[gm]', err);
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(gmErr('server error')));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(out));
      });
      return;
    }
    var urlPath = req.url.split('?')[0];
    if (urlPath === '/') urlPath = '/index.html';
    var file = path.join(PUBLIC_DIR, decodeURIComponent(urlPath));
    if (!file.startsWith(PUBLIC_DIR)) { res.writeHead(403); res.end('Forbidden'); return; }
    fs.readFile(file, function (err, data) {
      if (err) { res.writeHead(404); res.end('Not found'); return; }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      res.end(data);
    });
  } catch (err) {
    res.writeHead(500); res.end('Server error');
    console.error('[http]', err);
  }
});

// ---- WebSocket ----
const wss = new WebSocket.Server({ server: httpServer });
wss.on('connection', function (ws) {
  var player = null;
  ws.on('message', function (raw) {
    var msg;
    try { msg = JSON.parse(raw.toString()); } catch (e) { return; }
    try {
      if (msg.type === 'join') {
        var name = String((msg.name || 'Khach').slice(0, 20)) || 'Khach';
        // Spawn trong thành (gần tâm) cho người chơi mới.
        var ang = rand(0, Math.PI * 2), r = rand(0, 600);
        player = makeEntity('player', name, TOWN.x + Math.cos(ang) * r, TOWN.y + Math.sin(ang) * r);
        player.maxHp = 100; player.hp = 100;
        entities.set(player.id, player);
        players.set(ws, player);
        ws.send(JSON.stringify({ type: 'welcome', id: player.id, name: name,
          tickHz: 1000 / TICK_MS, serverTime: Date.now(),
          map: { size: MAP_SIZE, town: TOWN, rings: RINGS } }));
      } else if (!player) {
        return; // chưa join thì bỏ qua mọi message khác
      } else if (msg.type === 'input') {
        player.inputX = clamp(+msg.dx || 0, -1, 1);
        player.inputY = clamp(+msg.dy || 0, -1, 1);
        player.inputAt = Date.now();
      } else if (msg.type === 'moveto') {
        var mx = clamp(+msg.x || 0, 0, MAP_SIZE);
        var my = clamp(+msg.y || 0, 0, MAP_SIZE);
        player.tx = mx; player.ty = my;
        player.inputX = 0; player.inputY = 0;
      } else if (msg.type === 'teleport') {
        // Demo thành mới (?thanh=moi): Xa phu tele tới bãi quái theo bậc cấp.
        // Chỉ dùng trong demo (GĐ-0 chưa có cấp/kiểm quyền thật — client đã
        // khóa bậc vượt quá +1 theo cấp demo). Dịch chuyển có chủ đích:
        // seg++ để client KHÔNG nội suy xuyên qua điểm nhảy (như respawn).
        // LƯU Ý đo lường: tele tạo 1 bước nhảy disp>40 của player nên cổng
        // GĐ-0 sẽ đếm snapGate+1 NẾU đo sau tele — lấy số cổng TRƯỚC khi
        // bấm tele (xem BAO-CAO-THANH-MOI.md). Harness không tele nên không ảnh hưởng.
        var tx2 = clamp(+msg.x || 0, 0, MAP_SIZE);
        var ty2 = clamp(+msg.y || 0, 0, MAP_SIZE);
        player.x = tx2; player.y = ty2; player.vx = 0; player.vy = 0;
        player.tx = null; player.ty = null; player.inputX = 0; player.inputY = 0;
        player.desVx = 0; player.desVy = 0; player.seg++;
        player.ring = ringOf(tx2, ty2);
      } else if (msg.type === 'client-error') {
        clientErrorCount++;
        console.error('[client-error]', String(msg.msg || '').slice(0, 500));
      }
    } catch (err) {
      console.error('[ws message]', err);
    }
  });
  ws.on('close', function () {
    if (player) { entities.delete(player.id); players.delete(ws); player = null; }
    clientSnap.delete(ws);
  });
  ws.on('error', function (err) { console.error('[ws]', err.message); });
});

// ---- Tick + broadcast 20 Hz (snapshot delta + interest moi client) ----
var tickTimer = setInterval(function () {
  try {
    simStep();
    var nowMs = Date.now();
    var isFull = (tick % FULL_EVERY_TICKS) === 0;
    wss.clients.forEach(function (c) {
      if (c.readyState !== WebSocket.OPEN) return;
      var st = clientSnap.get(c);
      if (!st) { st = { ws: c, last: new Map(), hasBaseline: false }; clientSnap.set(c, st); }
      var full = isFull || !st.hasBaseline;
      var snap = snapshotForClient(st, nowMs, full);
      if (!snap) return; // chua join
      st.hasBaseline = true;
      var str = JSON.stringify(snap);
      c.send(str);
      netStats.bytesSent += str.length;
      netStats.snapsSent++;
      netStats.entSent += snap.entities.length;
      if (full) netStats.fullSnaps++; else netStats.deltaSnaps++;
    });
  } catch (err) {
    console.error('[tick]', err);
  }
}, TICK_MS);

httpServer.listen(PORT, function () {
  var c = countEntities();
  console.log('[gd0] server listening on http://localhost:' + PORT + ' (tick 20Hz, ' +
    BOT_COUNT + ' bot, ' + c.mobs + ' quai, ' + c.bosses + ' boss, ' +
    (DATA_OK ? '8 vong chu nhat' : '4 vong tron fallback') + ')');
  console.log('[gd0] map ' + MAP_SIZE + 'x' + MAP_SIZE + ', thanh Ba Lang r=' + TOWN.r +
    ', vong: ' + RINGS.map(function (r) {
      return r.shape === 'rect'
        ? (r.id + ':' + r.lvlMin + '-' + r.lvlMax + ' [' + Math.round(r.outer.x0) + ',' + Math.round(r.outer.y0) + '-' + Math.round(r.outer.x1) + ',' + Math.round(r.outer.y1) + ']')
        : (r.id + ':' + r.rMin + '-' + r.rMax);
    }).join(' '));
});

process.on('SIGINT', function () {
  clearInterval(tickTimer);
  httpServer.close(function () { process.exit(0); });
});
