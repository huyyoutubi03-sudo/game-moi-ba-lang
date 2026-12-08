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
const persistence = require('./server/persistence');
persistence.init(); // Đợt A: chọn backend lưu trữ (upstash/file/ram-only), không crash nếu chưa cấu hình
const collision = require('./server/collision');
const spatial = require('./server/spatial');
const snapshot = require('./server/snapshot'); // Đợt A: dirty-flag snapshot
const combat = require('./server/combat'); // Đợt B: toán combat + trang bị thuần (unit test riêng)
const UI2_ASSETS = require('./server/ui2-assets'); // nút PNG + font TTF nhúng base64 (push-files chỉ đẩy file chữ)
const CB = combat.loadData(); // sects/skills/items/balance/mob-data (đọc 1 lần lúc boot)
const SECT_IDS = CB.sects.sects.map(function (s) { return s.id; });
const T1GEAR = { tier: 'T1', branchByTier: { T2: null, T3: null, T4: null },
  plus: { weapon: 0, hat: 0, armor: 0, gloves: 0, belt: 0, pants: 0, shoes: 0, necklace: 0 } };

const PORT = parseInt(process.env.PORT || '8080', 10);
const TICK_MS = 50;                 // 20 Hz
const TICK_S = TICK_MS / 1000;

// ---- balance.json (Đợt A — hằng số dời khỏi code, GIỮ NGUYÊN GIÁ TRỊ) ----
// Đọc lỗi -> dùng giá trị mặc định hard-code + log. Không crash.
var BAL_DEFAULT = {
  movement: { maxSpeed: 240, accel: 1200, mobSpeed: 40 },
  combat: { mobHp: 200, botDps: 20, mobDps: 4, mobRespawnS: 5 },
  bot: { count: 30, retreatHp: 0.30, healHp: 0.90, healRate: 20, patrolHuntRange: 600,
    attackRange: 150, abandonDist: 800, reChaseDist: 200, gmHuntRange: 20000,
    waypointMinS: 4, waypointMaxS: 8, idleSpawnMs: [500, 3000], idlePatrolMs: [2000, 5000],
    idleHealMs: [500, 1500], followDist: 120, retreatTownFactor: 0.8 },
  town: { x: 16000, y: 16000, r: 1500, noHuntR: 3500, spawnR: 600 },
  net: { interestR: 2600, fullEveryTicks: 20, inputExpiryMs: 500 },
  world: { mapSize: 32000, bossCheckS: 10, clockMs: 60000, gmLogMax: 200,
    nameMaxLen: 20, squadMin: 1, squadMax: 13 },
};
function loadBalance() {
  try {
    var b = JSON.parse(fs.readFileSync(path.join(__dirname, 'public', 'balance.json'), 'utf8'));
    var out = JSON.parse(JSON.stringify(BAL_DEFAULT));
    Object.keys(BAL_DEFAULT).forEach(function (g) {
      if (b && b[g] && typeof b[g] === 'object') {
        Object.keys(BAL_DEFAULT[g]).forEach(function (k) {
          if (b[g][k] !== undefined) out[g][k] = b[g][k];
        });
      }
    });
    return out;
  } catch (err) {
    console.error('[gd0] KHONG doc duoc balance.json (' + err.message + ') — dung gia tri mac dinh hard-code.');
    return JSON.parse(JSON.stringify(BAL_DEFAULT));
  }
}
var BAL = loadBalance();
const MAP_SIZE = BAL.world.mapSize;   // Map gap 4 lan (Huy lenh 00:53 08/12/2026): 32000x32000, tam (16000,16000)
const TOWN = { x: BAL.town.x, y: BAL.town.y, r: BAL.town.r }; // V0 thanh Ba Lang, r<=1500 an toan (thanh giu nguyen co)
const NO_HUNT_R = BAL.town.noHuntR;        // 3500: bot KHONG san quai trong vung nay quanh thanh
const NO_HUNT_R2 = NO_HUNT_R * NO_HUNT_R; // (bot tu quanh thanh san thua V1 gan thanh — bao cao snapshot §6b;
// nguoi choi dung trong thanh nhin ra 2600 thay het vung nay: quai V1 gan thanh phai hien du cho nguoi choi)
function nearTown(x, y) { // true neu diem nam trong vung cam san quanh thanh
  var dx = x - TOWN.x, dy = y - TOWN.y;
  return dx * dx + dy * dy < NO_HUNT_R2;
}
const MAX_SPEED = BAL.movement.maxSpeed;              // đơn vị/s (người chơi + bot)
const ACCEL = BAL.movement.accel;                 // đơn vị/s^2
const MOB_SPEED = BAL.movement.mobSpeed;
const BOT_COUNT = BAL.bot.count;
const MOBS_PER_RING_FALLBACK = 8;
const MOB_HP = BAL.combat.mobHp;
const BOT_DPS = BAL.combat.botDps;                 // sát thương bot gây ra / giây
const MOB_DPS = BAL.combat.mobDps;                  // sát thương quái gây ra / giây
const MOB_RESPAWN_S = BAL.combat.mobRespawnS;
const RETREAT_HP = BAL.bot.retreatHp;            // bot rút khi máu < 30%
const HEAL_HP = BAL.bot.healHp;               // bot hồi xong khi máu >= 90%
const HEAL_RATE = BAL.bot.healRate;               // máu/s khi hồi ở thành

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
// ---- Nạp lịch sự kiện (schedule.json — nguồn duy nhất, Đợt 0) ----
// GM `event` nhận tên event từ đây, không hard-code. Đọc lỗi → chỉ còn 'arena'.
var SCHEDULE_EVENTS = [{ name: 'arena' }];
try {
  var schedJson = JSON.parse(fs.readFileSync(path.join(__dirname, 'public', 'schedule.json'), 'utf8'));
  if (Array.isArray(schedJson.events) && schedJson.events.length > 0 &&
      schedJson.events.every(function (e) { return typeof e.name === 'string'; })) {
    SCHEDULE_EVENTS = schedJson.events.map(function (e) { return { name: e.name }; });
  } else {
    console.error('[gd0] schedule.json khong co events hop le — dung fallback arena.');
  }
} catch (err) {
  console.error('[gd0] KHONG doc duoc schedule.json (' + err.message + ') — dung fallback arena.');
}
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

// ---- Đợt A: hình học tường thành thống nhất (rect = rings[0].inner) ----
// map.json không có field thanhMoi.wall riêng — rect tường chính là inner
// của vòng 1; mất dữ liệu thì fallback rect đã audit trong collision.js.
var WALL = collision.createWall(DATA_OK && RINGS[0] && RINGS[0].inner ? RINGS[0].inner : null);
console.log('[gd0] tuong thanh: rect [' + WALL.rect.x0 + ',' + WALL.rect.y0 + ' - ' +
  WALL.rect.x1 + ',' + WALL.rect.y1 + '] day ' + WALL.thick + ', cong ' + WALL.gate +
  ' (N/S/W/E: ' + WALL.gates.map(function (g) { return g.name + ' (' + Math.round(g.x) + ',' + Math.round(g.y) + ')'; }).join(' ') + ')');
// Spatial hash rebuild mỗi simStep, dùng cho nearestLiveMob tầm nhỏ.
var entityGrid = spatial.createGrid(512);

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
var events = {};
SCHEDULE_EVENTS.forEach(function (e) { events[e.name] = false; });
setInterval(function () { clockAbsMin++; clockMin = clockAbsMin % 1440; }, BAL.world.clockMs);

// ---- Mã quản trị (GM_CODE env; không có thì sinh ngẫu nhiên, KHÔNG ghi file) ----
var GM_CODE = process.env.GM_CODE || null;
if (!GM_CODE) {
  GM_CODE = crypto.randomBytes(12).toString('hex'); // 24 ký tự hex
  console.log('[gm] admin code (boot-generated, set GM_CODE env for a stable code): ' + GM_CODE);
}
var gmLog = []; // tối đa 200 mục {t, action, detail}
function gmLogPush(action, detail) {
  gmLog.push({ t: new Date().toISOString(), action: action, detail: String(detail == null ? '' : detail).slice(0, 300) });
  if (gmLog.length > BAL.world.gmLogMax) gmLog.splice(0, gmLog.length - BAL.world.gmLogMax);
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
    // Đợt B: combat mở rộng — nl (Nội lực), buffs, status (slow/stun),
    // dots (DoT đang chạy), hots (HoT), shield (khiên hấp thụ), passIcd
    // (cooldown nội bộ của bị động), lastCast (hồi chiêu từng chiêu),
    // baseMaxHp (máu tối đa gốc, chưa tính buff +% máu tối đa),
    // dmgLedger (ai gây bao nhiêu dame lên mình) + lastHitBy.
    combat: { hp: 100, maxHp: 100, baseMaxHp: 100, nl: 102, nlMax: 102,
      buffs: {}, buffCount: 0, status: { slowUntil: 0, stunUntil: 0 }, dots: [], hots: [],
      shield: { amount: 0, until: 0 }, passIcd: {}, lastCast: {} },
    dmgLedger: {}, lastHitBy: null,
    sect: null, // Đợt B: phái (người chơi/bot); mob/boss = null
    profile: null,                    // Đợt A: chỉ player có profile, bot/mob = null
    state: 'idle',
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
  // Đợt B: HP quái theo cấp (SO-LIEU §2.1: 180 + 6,6×(cấp−1)); fallback không dữ liệu giữ 200.
  m.combat.maxHp = (m.lvl != null) ? Math.round(combat.mobHp(m.lvl)) : MOB_HP;
  m.combat.hp = m.combat.maxHp;
  m.combat.baseMaxHp = m.combat.maxHp;
  m.state = 'wander';
  pickMobWaypoint(m);
  entities.set(m.id, m);
  registerMobBucket(m);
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
    if (ringOf(x, y) === m.ring) { m.wpX = x; m.wpY = y; m.wpAt = Date.now(); m.wpDur = rand(BAL.bot.waypointMinS * 1000, BAL.bot.waypointMaxS * 1000); return; }
  }
  m.wpX = m.homeX; m.wpY = m.homeY; m.wpAt = Date.now(); m.wpDur = rand(BAL.bot.waypointMinS * 1000, BAL.bot.waypointMaxS * 1000);
}
function respawnMob(m) {
  var ring = ringById(m.ring) || RINGS[0];
  var p = randPointInRing(ring);
  m.x = p.x; m.y = p.y; m.vx = 0; m.vy = 0;
  m.homeX = p.x; m.homeY = p.y;
  m.combat.hp = m.combat.maxHp; m.state = 'wander'; m.seg++;   // epoch tăng: client không nội suy xuyên
  // Đợt B: hồi sinh thì xóa sổ dame + trạng thái combat cũ.
  m.dmgLedger = {}; m.lastHitBy = null;
  m.combat.buffs = {}; m.combat.buffCount = 0; m.combat.status = { slowUntil: 0, stunUntil: 0 };
  m.combat.dots = []; m.combat.hots = []; m.combat.shield = { amount: 0, until: 0 };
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
  // Đợt B: HP boss = HP quái theo cấp × hệ số tier (giữ nguyên mob-data.json).
  b.combat.maxHp = Math.round(combat.mobHp(b.lvl) * (MOB_DATA.bossHpMult[def.tier] || 1));
  b.combat.hp = b.combat.maxHp;
  b.combat.baseMaxHp = b.combat.maxHp;
  // Đợt B: Tứ Hung = 4 boss cao V5–V8 (rớt Tứ Hung Lệnh).
  b.isTuHung = (def.tier === 'high' && def.ringId >= 5);
  b.state = 'wander';
  pickMobWaypoint(b);
  entities.set(b.id, b);
  registerMobBucket(b);
  bossesByName[def.name].id = b.id;
  bossesByName[def.name].nextSpawnAbsMin = null;
  return b;
}
function killMob(m, now) {
  m.combat.hp = 0; m.state = 'dead'; m.deadAt = now || Date.now(); m.desVx = 0; m.desVy = 0;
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
}, BAL.world.bossCheckS * 1000);

// ---- Bot: não v0 (máy trạng thái đơn giản; bản đầy đủ kiểu Võ Tâm Offline ở phần sau) ----
function spawnBot(i) {
  var ring = RINGS[i % RINGS.length];
  var p = randPointInRing(ring);
  var b = makeEntity('bot', BOT_NAMES[i % BOT_NAMES.length], p.x, p.y);
  // Đợt B: bot có phái luân phiên 10 phái, cấp = cấp tối thiểu của vòng nhà,
  // máu theo công thức người chơi với đồ T1, Nội lực riêng (dùng chiêu dame).
  b.sect = SECT_IDS[i % SECT_IDS.length];
  b.lvl = ring.lvlMin;
  b.combat.baseMaxHp = combat.maxHpFor(b.lvl, T1GEAR, CB.items);
  b.combat.maxHp = b.combat.baseMaxHp; b.combat.hp = b.combat.maxHp;
  b.combat.nlMax = combat.nlMaxFor(b.lvl); b.combat.nl = b.combat.nlMax;
  b.ring = ring.id;
  b.homeRing = ring.id; // vong nha co dinh: bot luon quay ve bai cua minh sau khi hoi mau o thanh
  b.squad = (i % BAL.world.squadMax) + BAL.world.squadMin;
  b.enabled = true;
  b.brain = { state: 'idle', idleUntil: Date.now() + rand(BAL.bot.idleSpawnMs[0], BAL.bot.idleSpawnMs[1]),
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
  // Đợt A: tầm nhỏ (<=2000) dùng spatial hash (rebuild mỗi simStep);
  // tầm lớn (GM hunt 20000 ≈ cả map) giữ quét brute-force như cũ vì hash
  // không có lợi. Lọc cùng điều kiện cũ — kết quả tương đương 100%.
  var best = null, bestD = range;
  function consider(e) {
    if (e.kind !== 'mob' || e.state === 'dead' || e.boss) return;
    if (!allowNearTown && nearTown(e.x, e.y)) return;
    var d = dist(x, y, e.x, e.y);
    if (d < bestD) { bestD = d; best = e; }
  }
  if (range >= 5000) {
    entities.forEach(consider);
  } else {
    var cands = entityGrid.query(x, y, range);
    for (var i = 0; i < cands.length; i++) consider(cands[i]);
  }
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
// Đợt A: player/bot va chạm tường (resolve từng trục X rồi Y -> trượt dọc
// tường); mob không cần (waypoint đã kẹp trong dải vành lồi).
function integrate(e, dtS) {
  dtS = dtS || TICK_S;
  var dvx = e.desVx - e.vx, dvy = e.desVy - e.vy;
  var dlen = Math.sqrt(dvx * dvx + dvy * dvy);
  var maxD = ACCEL * dtS;
  if (dlen > maxD && dlen > 0) { dvx = dvx / dlen * maxD; dvy = dvy / dlen * maxD; }
  e.vx += dvx; e.vy += dvy;
  var nx = clamp(e.x + e.vx * dtS, 0, MAP_SIZE);
  var ny = clamp(e.y + e.vy * dtS, 0, MAP_SIZE);
  if (WALL && (e.kind === 'player' || e.kind === 'bot')) {
    var res = collision.resolveMove(WALL, e.x, e.y, nx, ny);
    nx = res.x; ny = res.y;
    if (res.hitX) e.vx = 0;
    if (res.hitY) e.vy = 0;
  }
  e.x = nx; e.y = ny;
  e.ring = ringOf(e.x, e.y);
}

function moveToward(e, tx, ty, speed, dtS) {
  // Đợt B: bị chậm (slow) thì tốc độ x0,5.
  if (e.combat.status && e.combat.status.slowUntil > Date.now()) speed = speed * 0.5;
  var dx = tx - e.x, dy = ty - e.y;
  var d = Math.sqrt(dx * dx + dy * dy);
  if (d < Math.max(10, speed * (dtS || TICK_S))) { e.desVx = 0; e.desVy = 0; return true; }
  e.desVx = dx / d * speed; e.desVy = dy / d * speed;
  return false;
}

// Đợt A: đi qua cổng khi đích ở phía bên kia tường (mọi chỗ bot di chuyển
// + moveto của player). WASD KHÔNG dùng steering — người chơi tự lái,
// va chạm chỉ trượt dọc tường.
function steerToward(e, tx, ty, speed) {
  if (!WALL) return moveToward(e, tx, ty, speed);
  var t = collision.steerTarget(WALL, e.x, e.y, tx, ty);
  return moveToward(e, t.x, t.y, speed);
}

// =====================================================================
// Đợt B — Engine combat (dame / chiêu / buff / loot / chết-hồi sinh).
// Mọi công thức thuần nằm ở server/combat.js; đây là lớp trạng thái:
// validate, ledger, event (cast/damage/die/loot), interest.
// =====================================================================
var eventCount = 0, eventsPerSec = 0;
setInterval(function () { eventsPerSec = eventCount; eventCount = 0; }, 1000);
function sendEvent(ws, obj) {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  try { ws.send(JSON.stringify(obj)); eventCount++; } catch (e) {}
}
function sendEventToNearby(x, y, r, obj) {
  players.forEach(function (p, ws) {
    var dx = p.x - x, dy = p.y - y;
    if (dx * dx + dy * dy <= r * r) sendEvent(ws, obj);
  });
}
function sendEventToPlayer(p, obj) {
  if (p && p._ws) sendEvent(p._ws, obj);
}
// "Fighter view" cho combat.calcDamage: gom lvl/hệ/đồ/buff từ thực thể.
function fighterView(e) {
  var v = { kind: e.kind, lvl: 1, elem: null, gear: null, combat: e.combat, isBoss: !!e.boss };
  if (e.kind === 'player') {
    v.lvl = e.profile ? e.profile.lvl : 1;
    v.elem = combat.elemOfSect(e.sect, CB);
    v.gear = e.profile ? e.profile.gear : null;
  } else if (e.kind === 'bot') {
    v.lvl = e.lvl || 1;
    v.elem = combat.elemOfSect(e.sect, CB);
  } else {
    v.lvl = e.lvl || 1;
    v.elem = combat.elemOfRing(e.ring, CB);
  }
  return v;
}
// Gộp damage 200ms theo từng cặp (người gây, mục tiêu) — HOP-DONG §10.
var damageBatch = new Map();
function queueDamage(attackerId, targetId, dmg, hp, maxHp, crit, dodge) {
  if (dmg <= 0 && !dodge) return;
  var k = attackerId + '|' + targetId;
  var cur = damageBatch.get(k);
  if (!cur) {
    damageBatch.set(k, { attackerId: attackerId, targetId: targetId, dmg: dmg,
      hp: hp, maxHp: maxHp, crit: !!crit, dodge: !!dodge });
  } else {
    cur.dmg += dmg; cur.hp = hp; cur.maxHp = maxHp;
    if (crit) cur.crit = true;
    if (dodge) cur.dodge = true;
  }
}
function flushDamageBatch() {
  if (!damageBatch.size) return;
  damageBatch.forEach(function (d) {
    var tgt = entities.get(d.targetId);
    if (!tgt) return;
    var ev = { type: 'damage', attackerId: d.attackerId, targetId: d.targetId,
      dmg: d.dmg, hp: d.hp, maxHp: d.maxHp, crit: d.crit ? 1 : 0 };
    if (d.dodge) ev.dodge = 1;
    sendEventToNearby(tgt.x, tgt.y, INTEREST_R, { type: 'event', event: ev });
  });
  damageBatch.clear();
}
function passiveSkillFor(e) {
  if (!e.sect) return null;
  var lvl = e.kind === 'player' ? (e.profile ? e.profile.lvl : 1) : (e.lvl || 1);
  var s = CB.skillById[e.sect + '_pass'];
  if (!s || lvl < (s.unlockLvl || 20)) return null;
  return s;
}
// Kích hoạt bị động theo trigger (onHitTaken / onCrit / onKill / onDodge / onLowHp).
function triggerPassive(e, trigger, other, now, ctx) {
  var s = passiveSkillFor(e);
  if (!s || !s.effect || s.effect.trigger !== trigger) return;
  if (trigger === 'onLowHp') {
    var th = s.effect.threshold || 0.3;
    if (e.combat.hp > e.combat.maxHp * th) return;
  }
  var icd = s.effect.icdMs || 0;
  if (icd && (e.combat.passIcd[s.id] || 0) > now) return;
  if (s.effect.chance != null && Math.random() >= s.effect.chance) return;
  if (icd) e.combat.passIcd[s.id] = now + icd;
  var eff = s.effect.effect;
  if (!eff) return;
  // Hiệu ứng lên bản thân (buff/hồi) hoặc lên kẻ kia (độc/chậm/choáng).
  var target = (eff.type === 'dot' || eff.type === 'slow' || eff.type === 'stun') ? other : e;
  if (!target || target.state === 'dead') return;
  applySkillEffect(e, target, { effect: eff }, now, ctx || {});
  // FX bị động: chớp dấu dưới chân người kích hoạt (client vẽ từ event cast).
  sendEventToNearby(e.x, e.y, CB.balance.combat.castInterest, { type: 'event',
    event: { type: 'cast', casterId: e.id, skillId: s.id, targetId: target.id,
      t0: now, durMs: (s.fx && s.fx.durMs) || 250 } });
}
// Áp hiệu ứng của 1 chiêu (buff/hồi/khiên/chậm/choáng/độc) lên mục tiêu.
function applySkillEffect(caster, target, skill, now, ctx) {
  var eff = skill.effect;
  if (!eff || !target) return;
  var cLvl = caster.kind === 'player' ? (caster.profile ? caster.profile.lvl : 1) : (caster.lvl || 1);
  switch (eff.type) {
    case 'dot': {
      var total = combat.dpsRef(cLvl) * (eff.s || 0);
      var secs = Math.max(1, (eff.durMs || 1000) / 1000);
      target.combat.dots.push({ dps: total / secs, until: now + (eff.durMs || 1000),
        nextTick: now + 1000, srcId: caster.id, skillId: skill.id || 'dot' });
      break;
    }
    case 'dmgSlow':
      combat.applyStatus(target.combat, 'slow', eff.durMs || 3000, now);
      break;
    case 'dmgStun':
      if (!(target.boss && CB.balance.combat.bossStunImmune)) {
        combat.applyStatus(target.combat, 'stun', eff.durMs || 1000, now);
      }
      break;
    case 'slow':
      combat.applyStatus(target.combat, 'slow', eff.durMs || 1000, now);
      break;
    case 'stun':
      if (!(target.boss && CB.balance.combat.bossStunImmune)) {
        combat.applyStatus(target.combat, 'stun', eff.durMs || 1000, now);
      }
      break;
    case 'heal': {
      var heal = Math.round(target.combat.maxHp * (eff.pct || 0) / 100);
      target.combat.hp = Math.min(target.combat.maxHp, target.combat.hp + heal);
      if (eff.hotPct) {
        var hotTotal = Math.round(target.combat.maxHp * eff.hotPct / 100);
        var hsecs = Math.max(1, (eff.durMs || 5000) / 1000);
        target.combat.hots.push({ hps: hotTotal / hsecs, until: now + (eff.durMs || 5000), nextTick: now + 1000 });
      }
      break;
    }
    case 'shield': {
      target.combat.shield = { amount: Math.round(target.combat.maxHp * (eff.pct || 0) / 100),
        until: now + (eff.durMs || 10000) };
      break;
    }
    case 'buffDef': case 'buffAtk': case 'buffCrit': case 'buffDodge':
    case 'buffResist': case 'buffDmg': case 'buffMaxHp': {
      // Sinh: hệ của người buff sinh ra hệ của người nhận -> hiệu lực x1,25.
      var mult = 1;
      if (caster !== target && caster.sect && target.sect &&
          combat.elemGenerates(combat.elemOfSect(caster.sect, CB), combat.elemOfSect(target.sect, CB))) {
        mult = CB.balance.combat.elemGenerateBuffMult || 1.25;
      }
      combat.applyBuff(target.combat, eff.type, (eff.pct || 0) * mult, eff.durMs || 15000, now);
      break;
    }
    case 'buffAtkStack': {
      combat.applyBuff(target.combat, 'buffAtkStack', eff.pct || 0, eff.durMs || 10000, now,
        { maxStacks: eff.maxStacks || 5 });
      break;
    }
    case 'nlGain': {
      var gain = Math.round(((ctx && ctx.dmg) || 0) * (eff.pct || 0) / 100);
      caster.combat.nl = Math.min(caster.combat.nlMax, (caster.combat.nl || 0) + gain);
      break;
    }
    // 'dmg': không có hiệu ứng phụ (dame đã tính ở dealDamage).
  }
}
// Gây 1 đòn dame (đòn cơ bản hoặc chiêu) qua đường chung: ledger + event + bị động + chết.
function dealDamage(attacker, target, skill, now) {
  if (!attacker || !target) return null;
  if (target.state === 'dead' || target.combat.hp <= 0) return null;
  if (attacker.state === 'dead' || attacker.combat.hp <= 0) return null;
  if (target.kind === 'bot') return null; // không ai được đánh bot (bot không chết)
  var attView = fighterView(attacker), defView = fighterView(target);
  var instantSkill = skill;
  if (skill && skill.effect && skill.effect.instantS != null) {
    instantSkill = { effect: { s: skill.effect.instantS } }; // độc: đòn đầu chỉ 0,6x, phần còn lại là DoT
  }
  var res = combat.calcDamage(attView, defView, instantSkill, CB, Math.random, now);
  var dmg = res.dmg;
  if (!res.dodge && dmg > 0) {
    var sh = target.combat.shield;
    if (sh && sh.amount > 0 && sh.until > now) {
      var absorbed = Math.min(sh.amount, dmg);
      sh.amount -= absorbed; dmg -= absorbed;
    }
    if (dmg > 0) {
      target.combat.hp -= dmg;
      target.dmgLedger[attacker.id] = (target.dmgLedger[attacker.id] || 0) + dmg;
      target.lastHitBy = attacker.id;
    }
  }
  queueDamage(attacker.id, target.id, dmg, Math.max(0, Math.round(target.combat.hp)),
    target.combat.maxHp, res.crit, res.dodge);
  if (res.dodge) {
    triggerPassive(target, 'onDodge', attacker, now, { dmg: 0 });
  } else {
    triggerPassive(target, 'onHitTaken', attacker, now, { dmg: dmg });
    if (res.crit) triggerPassive(attacker, 'onCrit', target, now, { dmg: dmg });
    triggerPassive(target, 'onLowHp', attacker, now, { dmg: dmg });
  }
  if (target.combat.hp <= 0) killEntity(target, attacker, now);
  return res;
}
// Thi triển 1 chiêu chủ động (dame hoặc buff): validate NL/CD/tầm/cấp rồi tính dame + hiệu ứng.
function castSkill(caster, skill, target, now) {
  var bal = CB.balance.combat;
  if (!caster || caster.state === 'dead' || caster.combat.hp <= 0) return { ok: false, msg: 'Đã chết.' };
  if (combat.isStunned(caster.combat, now)) return { ok: false, msg: 'Đang bị choáng.' };
  var lvl = caster.kind === 'player' ? (caster.profile ? caster.profile.lvl : 1) : (caster.lvl || 1);
  if (lvl < (skill.unlockLvl || 1)) return { ok: false, msg: 'Chưa mở chiêu này (cấp ' + skill.unlockLvl + ').' };
  var last = caster.combat.lastCast[skill.id] || 0;
  if (now - last < (skill.cdMs || 8000)) return { ok: false, msg: 'Chiêu đang hồi.' };
  if ((caster.combat.nl || 0) < (skill.costNL || 0)) return { ok: false, msg: 'Không đủ Nội lực.' };
  var isBuff = skill.kind === 'buff';
  var tgt = isBuff ? caster : target;
  if (!isBuff) {
    if (!tgt || tgt.state === 'dead') return { ok: false, msg: 'Mục tiêu không còn.' };
    if (tgt.kind === 'player' || tgt.kind === 'bot') return { ok: false, msg: 'Chưa mở PK.' };
    if (dist(caster.x, caster.y, tgt.x, tgt.y) > (skill.range || 150)) {
      return { ok: false, msg: 'Ngoài tầm.' };
    }
  }
  caster.combat.nl -= skill.costNL || 0;
  caster.combat.lastCast[skill.id] = now;
  sendEventToNearby(caster.x, caster.y, bal.castInterest, { type: 'event',
    event: { type: 'cast', casterId: caster.id, skillId: skill.id, targetId: tgt.id,
      t0: now, durMs: (skill.fx && skill.fx.durMs) || 600 } });
  if (isBuff) { applySkillEffect(caster, tgt, skill, now, {}); return { ok: true }; }
  var targets = [tgt];
  if (skill.aoeRadius) {
    var cands = entityGrid.query(tgt.x, tgt.y, skill.aoeRadius);
    for (var i = 0; i < cands.length && targets.length < (skill.maxTargets || 5); i++) {
      var c = cands[i];
      if (c.id === tgt.id || c.kind !== 'mob' || c.state === 'dead') continue;
      targets.push(c);
    }
  }
  for (var j = 0; j < targets.length; j++) {
    dealDamage(caster, targets[j], skill, now);
    applySkillEffect(caster, targets[j], skill, now, {});
  }
  return { ok: true };
}
// Cửa attack của người chơi: đòn cơ bản (skillId vắng) hoặc chiêu của phái mình.
function handleAttack(player, msg, now) {
  var bal = CB.balance.combat;
  if (!player || player.state === 'dead' || player.combat.hp <= 0) return;
  if (combat.isStunned(player.combat, now)) return;
  var skillId = msg.skillId || 'basic';
  if (skillId === 'basic') {
    var last = player.combat.lastCast.basic || 0;
    if (now - last < (bal.basicAttackMs || 1000)) return;
    var tgt = entities.get(msg.targetId);
    if (!tgt || tgt.kind !== 'mob' || tgt.state === 'dead') return;
    if (dist(player.x, player.y, tgt.x, tgt.y) > (bal.basicRange || 150)) return;
    player.combat.lastCast.basic = now;
    sendEventToNearby(player.x, player.y, bal.castInterest, { type: 'event',
      event: { type: 'cast', casterId: player.id, skillId: 'basic', targetId: tgt.id,
        t0: now, durMs: 300 } });
    dealDamage(player, tgt, null, now);
    return;
  }
  var skill = CB.skillById[skillId];
  if (!skill) return;
  if (skill.sect !== player.sect) return; // chỉ dùng chiêu của phái mình
  var tgt2 = skill.kind === 'buff' ? player : entities.get(msg.targetId);
  var r = castSkill(player, skill, tgt2, now);
  if (!r.ok) sendEventToPlayer(player, { type: 'event', event: { type: 'notice', msg: r.msg } });
}
// Bot dùng chiêu dame của phái mình khi đủ NL + hết hồi chiêu + trong tầm.
function botCastIfReady(b, m, now) {
  if (!b.sect) return;
  var skill = CB.skillById[b.sect + '_dmg'];
  if (!skill) return;
  var last = b.combat.lastCast[skill.id] || 0;
  if (now - last < (skill.cdMs || 8000)) return;
  if ((b.combat.nl || 0) < (skill.costNL || 20)) return;
  if (dist(b.x, b.y, m.x, m.y) > (skill.range || 150)) return;
  castSkill(b, skill, m, now);
}
// Bot gây sát thương lên 1 quái (dùng chung cho não mặc định + GM hunt).
function botDamageMob(b, m, now) {
  // Đợt B: bot đánh theo nhịp 1s qua đường dame chung (ledger + event + chiêu).
  if (now - (b.combat.lastAtkAt || 0) >= 1000) {
    b.combat.lastAtkAt = now;
    botCastIfReady(b, m, now);
    dealDamage(b, m, null, now);
  }
  // Quái trả đòn liên tục khi áp sát (giảm theo Thủ/kháng của bot).
  var dps = combat.mobDpsTaken(m.lvl || 1, combat.elemOfRing(m.ring, CB), fighterView(b), CB, now);
  b.combat.hp -= dps * TICK_S;
  if (b.combat.hp <= 0) b.combat.hp = 1; // bot không chết — rút về thành hồi (luật cũ)
}
// Cộng exp + lên cấp (hồi đầy máu/NL, tính lại máu tối đa).
function grantExp(player, amount, now) {
  if (!player.profile) return;
  var prof = player.profile;
  prof.exp += amount;
  var leveled = false;
  while (prof.lvl < 999 && prof.exp >= combat.expNeed(prof.lvl)) {
    prof.exp -= combat.expNeed(prof.lvl);
    prof.lvl++;
    leveled = true;
  }
  if (leveled) {
    player.combat.baseMaxHp = combat.maxHpFor(prof.lvl, prof.gear, CB.items);
    player.combat.maxHp = player.combat.baseMaxHp;
    player.combat.hp = player.combat.maxHp;
    player.combat.nlMax = combat.nlMaxFor(prof.lvl);
    player.combat.nl = player.combat.nlMax;
    prof.maxHp = player.combat.baseMaxHp; prof.hp = player.combat.hp;
  }
  prof.hp = Math.round(player.combat.hp);
  persistence.markDirty(prof); player.profileDirty = true;
}
// Giết 1 thực thể: die event + loot/exp (quái/boss) hoặc hẹn hồi sinh (người chơi).
function killEntity(target, killer, now) {
  if (!target || target.state === 'dead') return;
  if (target.kind === 'bot') { target.combat.hp = 1; return; } // bot không chết
  if (target.kind === 'mob') {
    killMob(target, now);
    sendEventToNearby(target.x, target.y, INTEREST_R, { type: 'event',
      event: { type: 'die', id: target.id, kind: target.boss ? 'boss' : 'mob',
        killerId: killer ? killer.id : null } });
    // Loot + exp về người gây dame cao nhất (chỉ người chơi mới nhận).
    var topId = null, topDmg = 0;
    Object.keys(target.dmgLedger).forEach(function (id) {
      if (target.dmgLedger[id] > topDmg) { topDmg = target.dmgLedger[id]; topId = +id; }
    });
    var top = topId != null ? entities.get(topId) : null;
    if (top && top.kind === 'player') {
      var loot = target.boss
        ? combat.rollBossLoot({ ring: target.ring, bossTier: target.boss, isTuHung: !!target.isTuHung }, CB)
        : combat.rollMobLoot({ ring: target.ring }, CB);
      var gold = combat.lootGoldForRing(target.ring);
      loot.forEach(function (it) {
        // Tứ Hung Lệnh vào túi người ra đòn kết liễu (nếu là người chơi).
        var recv = it.id === 'tu-hung-lenh' && killer && killer.kind === 'player' ? killer : top;
        combat.invGive(recv.profile.inventory, it.id, it.qty);
        sendEventToPlayer(recv, { type: 'event',
          event: { type: 'loot', playerId: recv.id, itemId: it.id, qty: it.qty } });
        persistence.markDirty(recv.profile); recv.profileDirty = true;
      });
      if (gold > 0) { top.profile.gold += gold; }
      grantExp(top, (target.lvl || 1) * (CB.balance.combat.expPerKillMult || 10), now);
      triggerPassive(top, 'onKill', target, now, {});
      sendProfile(top);
    }
    return;
  }
  // Người chơi chết: đứng yên 5s rồi hồi sinh ở cổng thành gần nhất.
  target.state = 'dead'; target.deadAt = now; target.desVx = 0; target.desVy = 0;
  target.combat.hp = 0;
  sendEventToNearby(target.x, target.y, INTEREST_R, { type: 'event',
    event: { type: 'die', id: target.id, kind: 'player', killerId: killer ? killer.id : null } });
}
// Hồi sinh người chơi ở cổng thành gần nhất (lệch vào trong thành 120 đơn vị).
function respawnPlayer(p) {
  var gx = TOWN.x, gy = TOWN.y;
  if (WALL && WALL.gates && WALL.gates.length) {
    var best = null, bestD = Infinity;
    WALL.gates.forEach(function (g) {
      var d = dist(p.x, p.y, g.x, g.y);
      if (d < bestD) { bestD = d; best = g; }
    });
    if (best) {
      var dx = TOWN.x - best.x, dy = TOWN.y - best.y;
      var dl = Math.sqrt(dx * dx + dy * dy) || 1;
      gx = best.x + dx / dl * 120; gy = best.y + dy / dl * 120;
    }
  }
  p.x = gx; p.y = gy; p.vx = 0; p.vy = 0; p.desVx = 0; p.desVy = 0;
  p.tx = null; p.ty = null; p.inputX = 0; p.inputY = 0;
  p.state = 'idle'; p.seg++;
  p.combat.hp = p.combat.maxHp; p.combat.nl = p.combat.nlMax;
  p.combat.buffs = {}; p.combat.buffCount = 0; p.combat.status = { slowUntil: 0, stunUntil: 0 };
  p.combat.dots = []; p.combat.hots = []; p.combat.shield = { amount: 0, until: 0 };
  p.ring = ringOf(gx, gy);
}
// Quái áp sát gây dame liên tục lên người chơi (không qua damage event —
// dame nhỏ mỗi tick, chỉ hiện trên thanh máu qua snapshot).
function mobContactDamage(p, now) {
  if (!p || p.state === 'dead' || p.combat.hp <= 0) return;
  if (WALL && collision.inTownRect(WALL, p.x, p.y)) return; // trong thành an toàn
  var cands = entityGrid.query(p.x, p.y, 150);
  for (var i = 0; i < cands.length; i++) {
    var m = cands[i];
    if (m.kind !== 'mob' || m.state === 'dead') continue;
    var dps = combat.mobDpsTaken(m.lvl || 1, combat.elemOfRing(m.ring, CB), fighterView(p), CB, now);
    p.combat.hp -= dps * TICK_S;
    p.lastHitBy = m.id;
    if (p.combat.hp <= 0) { killEntity(p, m, now); return; }
  }
}
// Mỗi tick: NL hồi / DoT-HoT / buff hết hạn / máu tối đa hiệu lực / hồi sinh.
function combatTick(e, now) {
  var c = e.combat;
  if (e.state === 'dead') {
    if (e.kind === 'player' && now - (e.deadAt || 0) >= (CB.balance.combat.respawnPlayerMs || 5000)) {
      respawnPlayer(e);
    }
    return;
  }
  // Đường nhanh: quái sống không hiệu ứng đang chạy thì không có việc
  // (12.592 quái/tick — chỉ quái dính DoT/HoT/buff/khiên mới xử lý tiếp).
  if (e.kind === 'mob' && !c.dots.length && !c.hots.length &&
      !(c.shield && c.shield.amount > 0) && !c.buffCount) {
    return;
  }
  if (e.kind === 'player' || e.kind === 'bot') {
    c.nl = Math.min(c.nlMax, (c.nl || 0) + (CB.balance.combat.nlRegenPerS || 5) * TICK_S);
  }
  if (c.dots.length) {
    for (var i = c.dots.length - 1; i >= 0; i--) {
      var d = c.dots[i];
      if (now >= d.until) { c.dots.splice(i, 1); continue; }
      if (now >= d.nextTick) {
        d.nextTick += 1000;
        var dmg = Math.max(1, Math.round(d.dps));
        c.hp -= dmg;
        if (d.srcId != null) {
          e.dmgLedger[d.srcId] = (e.dmgLedger[d.srcId] || 0) + dmg;
          e.lastHitBy = d.srcId;
        }
        queueDamage(d.srcId, e.id, dmg, Math.max(0, Math.round(c.hp)), c.maxHp, false, false);
        if (c.hp <= 0) {
          var src = d.srcId != null ? entities.get(d.srcId) : null;
          killEntity(e, src, now);
          return;
        }
      }
    }
  }
  if (c.hots.length) {
    for (var j = c.hots.length - 1; j >= 0; j--) {
      var h = c.hots[j];
      if (now >= h.until) { c.hots.splice(j, 1); continue; }
      if (now >= h.nextTick) { h.nextTick += 1000; c.hp = Math.min(c.maxHp, c.hp + h.hps); }
    }
  }
  if (c.buffCount) {
    Object.keys(c.buffs).forEach(function (t) {
      if (c.buffs[t].until <= now) { delete c.buffs[t]; c.buffCount--; }
    });
  }
  if (c.shield && c.shield.amount > 0 && c.shield.until <= now) c.shield.amount = 0;
  if (e.kind === 'player' || e.kind === 'bot') {
    var effMax = Math.round((c.baseMaxHp || c.maxHp) * (1 + combat.readBuffs(c, now).maxHpPct / 100));
    if (effMax !== c.maxHp) { c.maxHp = effMax; if (c.hp > c.maxHp) c.hp = c.maxHp; }
  }
}
// Đồng bộ profile từ combat (hp/maxHp/Công/Thủ/phái) + đánh dấu dirty.
function syncProfileFromCombat(p) {
  if (!p.profile) return;
  var gs = combat.gearStats(p.profile.gear, CB.items);
  p.profile.hp = Math.round(p.combat.hp);
  p.profile.maxHp = p.combat.baseMaxHp;
  p.profile.atk = Math.round(gs.atk);
  p.profile.def = Math.round(gs.def);
  p.profile.sect = p.sect;
  persistence.markDirty(p.profile); p.profileDirty = true;
}
// Gửi hồ sơ đầy đủ cho 1 người chơi (lúc join + sau mọi thay đổi đồ/loot/cấp).
function sendProfile(p) {
  if (!p || !p.profile || !p._ws) return;
  syncProfileFromCombat(p);
  var out = JSON.parse(JSON.stringify(p.profile));
  out.nl = Math.round(p.combat.nl || 0);
  out.nlMax = p.combat.nlMax || 0;
  sendEvent(p._ws, { type: 'profile', profile: out });
}

function botTick(b, now) {
  var br = b.brain;
  // GM: tắt bot -> đứng yên, state 'off'.
  if (!b.enabled) { b.desVx = 0; b.desVy = 0; b.state = 'off'; return; }
  // Đợt B: bị choáng thì đứng yên, không đánh.
  if (combat.isStunned(b.combat, now)) { b.desVx = 0; b.desVy = 0; return; }
  // GM: nhiệm vụ ghi đè (gmTask) thắng não mặc định.
  if (br.gmTask) {
    if (br.gmTask === 'hunt') {
      var mob = nearestLiveMob(b.x, b.y, BAL.bot.gmHuntRange, true); // GM hunt: lenh truc tiep, san moi noi
      if (!mob) { b.desVx = 0; b.desVy = 0; b.state = 'idle'; return; }
      if (dist(b.x, b.y, mob.x, mob.y) <= BAL.bot.attackRange) {
        b.state = 'attack'; b.desVx = 0; b.desVy = 0;
        botDamageMob(b, mob, now);
      } else {
        b.state = 'chase';
        steerToward(b, mob.x, mob.y, MAX_SPEED);
      }
      return;
    }
    if (br.gmTask === 'town') {
      if (collision.inTownRect(WALL, b.x, b.y)) {
        b.desVx = 0; b.desVy = 0; b.state = 'idle';
      } else {
        b.state = 'town';
        steerToward(b, TOWN.x, TOWN.y, MAX_SPEED);
      }
      return;
    }
    if (br.gmTask === 'idle') { b.desVx = 0; b.desVy = 0; b.state = 'idle'; return; }
    if (br.gmTask === 'follow') {
      var tgt = br.gmTarget != null ? entities.get(br.gmTarget) : null;
      if (!tgt || tgt.kind !== 'player') { b.desVx = 0; b.desVy = 0; b.state = 'idle'; return; }
      if (dist(b.x, b.y, tgt.x, tgt.y) <= BAL.bot.followDist) { b.desVx = 0; b.desVy = 0; b.state = 'follow'; }
      else { b.state = 'follow'; steerToward(b, tgt.x, tgt.y, MAX_SPEED); }
      return;
    }
  }
  // Rút khi máu thấp (ưu tiên cao nhất, trừ khi đang hồi).
  if (b.combat.hp < b.combat.maxHp * RETREAT_HP && br.state !== 'heal' && br.state !== 'retreat') {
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
      var mob = (b.ring === b.homeRing) ? nearestLiveMob(b.x, b.y, BAL.bot.patrolHuntRange) : null;
      if (mob) { br.targetMob = mob.id; br.state = 'chase'; break; }
      if (steerToward(b, br.wpX, br.wpY, MAX_SPEED)) {
        br.state = 'idle'; br.idleUntil = now + rand(BAL.bot.idlePatrolMs[0], BAL.bot.idlePatrolMs[1]);
      }
      break;
    }
    case 'chase': {
      b.state = 'chase';
      var m = entities.get(br.targetMob);
      if (!m || m.state === 'dead' || m.boss || nearTown(m.x, m.y) || dist(b.x, b.y, m.x, m.y) > BAL.bot.abandonDist) {
        br.targetMob = null; br.state = 'patrol'; break;
      }
      if (dist(b.x, b.y, m.x, m.y) <= BAL.bot.attackRange) { br.state = 'attack'; break; }
      steerToward(b, m.x, m.y, MAX_SPEED);
      break;
    }
    case 'attack': {
      b.state = 'attack';
      var m2 = entities.get(br.targetMob);
      if (!m2 || m2.state === 'dead' || m2.boss || nearTown(m2.x, m2.y)) { br.targetMob = null; br.state = 'patrol'; break; }
      b.desVx = 0; b.desVy = 0;
      if (dist(b.x, b.y, m2.x, m2.y) > BAL.bot.reChaseDist) { br.state = 'chase'; break; }
      // Gây sát thương + nhận sát thương lại từ quái.
      botDamageMob(b, m2, now);
      if (m2.state === 'dead') { br.targetMob = null; br.state = 'patrol'; }
      break;
    }
    case 'retreat':
      b.state = 'retreat';
      if (collision.inTownRect(WALL, b.x, b.y)) { br.state = 'heal'; break; }
      steerToward(b, TOWN.x, TOWN.y, MAX_SPEED);
      break;
    case 'heal':
      b.state = 'heal';
      b.desVx = 0; b.desVy = 0;
      b.combat.hp = Math.min(b.combat.maxHp, b.combat.hp + HEAL_RATE * TICK_S);
      if (b.combat.hp >= b.combat.maxHp * HEAL_HP) {
        br.state = 'idle'; br.idleUntil = now + rand(BAL.bot.idleHealMs[0], BAL.bot.idleHealMs[1]);
      }
      break;
  }
}

function mobTick(m, now, dtS) {
  if (m.state === 'dead') {
    if (m.boss) return; // boss hồi sinh theo GIỜ CỐ ĐỊNH (kiểm mỗi 10 s), không đếm 5 s
    if (now - m.deadAt >= MOB_RESPAWN_S * 1000) respawnMob(m);
    return;
  }
  // Đợt B: bị choáng thì đứng yên.
  if (m.combat.status && m.combat.status.stunUntil > now) { m.desVx = 0; m.desVy = 0; return; }
  // Đi lang thang chậm, đổi đích mỗi 4-8 s hoặc khi tới nơi.
  if (m.wpX === null || now - m.wpAt > (m.wpDur || 6000) ||
      moveToward(m, m.wpX, m.wpY, MOB_SPEED, dtS)) {
    pickMobWaypoint(m);
  }
}

function playerTick(p, now) {
  // Đợt B: bị choáng thì đứng yên, không đánh, không di chuyển.
  if (combat.isStunned(p.combat, now)) {
    p.desVx = 0; p.desVy = 0; p.state = 'idle'; return;
  }
  // Đợt B: bị chậm (slow) thì tốc độ x0,5.
  var sp = MAX_SPEED * combat.speedMult(p.combat, now);
  // WASD (input) thắng click-to-move.
  if (now - p.inputAt <= BAL.net.inputExpiryMs && (p.inputX !== 0 || p.inputY !== 0)) {
    var len = Math.sqrt(p.inputX * p.inputX + p.inputY * p.inputY) || 1;
    p.desVx = p.inputX / len * sp;
    p.desVy = p.inputY / len * sp;
    p.tx = null; p.ty = null;
    p.state = 'move';
  } else if (p.tx !== null && p.ty !== null) {
    if (steerToward(p, p.tx, p.ty, sp)) { p.tx = null; p.ty = null; p.state = 'idle'; }
    else p.state = 'move';
  } else {
    p.desVx = 0; p.desVy = 0;
    p.state = 'idle';
  }
}

// Tối ưu đẩy live 08/12/2026 (Render Free CPU yếu: tick live ~198ms, chỉ
// ~5Hz thay vì 20Hz): quái gần người chơi (interest 2600) + quái dính
// hiệu ứng mô phỏng đủ 20Hz; quái xa chia 16 rổ, mỗi tick mô phỏng 1 rổ
// (1,25Hz) với dt cộng dồn — lang thang xa không ai thấy, vị trí/tốc độ
// vẫn đúng theo thời gian thật. Grid rebuild 2 tick/lần (lệch ≤1 tick,
// quái dịch ≤2 đơn vị/tick ở tốc độ lang thang).
var mobBuckets = null; // 16 rổ quái theo id % 16
var fxMobs = new Set(); // quái đang dính DoT/HoT/buff/khiên/chết chờ hồi sinh
var botList = null;
function registerMobBucket(e) {
  if (mobBuckets) mobBuckets[e.id % 16].push(e);
}
function simStep() {
  var now = Date.now();
  tick++;
  if (!mobBuckets) {
    mobBuckets = [];
    for (var bi = 0; bi < 16; bi++) mobBuckets.push([]);
    botList = [];
    entities.forEach(function (e) {
      if (e.kind === 'mob') mobBuckets[e.id % 16].push(e);
      else if (e.kind === 'bot') botList.push(e);
    });
  }
  if (tick % 2 === 1) {
    entityGrid.clear();
    entities.forEach(function (e) { entityGrid.insert(e); });
  }
  function simMob(e) {
    if (e._simTick === tick || entities.get(e.id) !== e) return;
    e._simTick = tick;
    var dtTicks = Math.min(16, tick - (e._lastSimTick || tick - 1));
    if (dtTicks < 1) dtTicks = 1;
    e._lastSimTick = tick;
    mobTick(e, now, dtTicks * TICK_S);
    integrate(e, dtTicks * TICK_S);
    var c = e.combat;
    var hasFx = c.dots.length || c.hots.length || c.buffCount ||
      (c.shield && c.shield.amount > 0) || e.state === 'dead';
    if (hasFx) { combatTick(e, now); fxMobs.add(e); }
    else fxMobs.delete(e);
    snapshot.updateDirty(e);
  }
  // Người chơi + bot: đủ 20Hz.
  players.forEach(function (p) {
    playerTick(p, now); integrate(p); combatTick(p, now); snapshot.updateDirty(p);
  });
  for (var i = 0; i < botList.length; i++) {
    var b = botList[i];
    botTick(b, now); integrate(b); combatTick(b, now); snapshot.updateDirty(b);
  }
  // Quái gần người chơi: đủ 20Hz cho mượt mắt.
  if (players.size) {
    players.forEach(function (p) {
      var near = entityGrid.query(p.x, p.y, INTEREST_R);
      for (var j = 0; j < near.length; j++) {
        if (near[j].kind === 'mob') simMob(near[j]);
      }
    });
  }
  // Quái dính hiệu ứng: đủ 20Hz.
  if (fxMobs.size) fxMobs.forEach(simMob);
  // Quái xa: 1 rổ/tick.
  var bucket = mobBuckets[tick % 16];
  for (var k = 0; k < bucket.length; k++) simMob(bucket[k]);
  // Đợt B: dame quái áp sát người chơi.
  players.forEach(function (p) { mobContactDamage(p, now); });
  if (tick % 4 === 0) flushDamageBatch(); // gộp damage 200ms
}

// ---- Snapshot delta + interest (toi uu 08/12/2026) + dirty-flag (Đợt A) ----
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
// Đợt A: them dirty-flag (server/snapshot.js) — sig JSON cache 1 lan/tick,
// chi gui entity dirty / client chua tung nhan; wire format KHONG doi
// (chung minh bang unit test tuong duong tools/dot-a-snapshot-test.js).
var INTEREST_R = BAL.net.interestR;
var INTEREST_R2 = INTEREST_R * INTEREST_R;
var FULL_EVERY_TICKS = BAL.net.fullEveryTicks; // full refresh moi 1 s
var clientSnap = new Map(); // ws -> {ws, last: Map(id->chuoi JSON lan gui truoc), hasBaseline}
var netStats = { bytesSent: 0, snapsSent: 0, fullSnaps: 0, deltaSnaps: 0, entSent: 0 };

// ---- Tóm tắt thực thể cho API GM ----
function entitySummary(e) {
  var o = { id: e.id, name: e.name, kind: e.kind,
    x: Math.round(e.x), y: Math.round(e.y),
    hp: Math.round(e.combat.hp), maxHp: e.combat.maxHp, state: e.state, ring: e.ring, seg: e.seg };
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
// Async từ Đợt A vì action save-all phải đợi flush persistence xong.
async function handleGmAction(body) {
  var action = body.action;
  var id = body.id != null ? parseInt(body.id, 10) : null;
  switch (action) {
    case 'status': {
      var rc = ringCounts();
      return gmOk({ tick: tick, uptimeMs: Date.now() - serverStartMs,
        entities: countEntities(), rings: rc,
        events: events, clockMin: clockMin });
    }
    case 'list-mobs': {
      var ringFilter = body.ring != null ? parseInt(body.ring, 10) : null;
      var mobs = [];
      entities.forEach(function (e) {
        if (e.kind !== 'mob') return;
        if (ringFilter != null && e.ring !== ringFilter) return;
        mobs.push({ id: e.id, name: e.name, type: e.mobType, lvl: e.lvl, tier: e.tier,
          ring: e.ring, x: Math.round(e.x), y: Math.round(e.y),
          hp: Math.round(e.combat.hp), maxHp: e.combat.maxHp, state: e.state, seg: e.seg });
      });
      return gmOk({ mobs: mobs });
    }
    case 'list-bots': {
      var bots = [];
      entities.forEach(function (e) {
        if (e.kind !== 'bot') return;
        bots.push({ id: e.id, name: e.name, x: Math.round(e.x), y: Math.round(e.y),
          hp: Math.round(e.combat.hp), maxHp: e.combat.maxHp, state: e.state,
          task: e.brain ? e.brain.gmTask : null, enabled: e.enabled,
          squad: e.squad, ring: e.ring, homeRing: e.homeRing || null, seg: e.seg,
          sect: e.sect || null, lvl: e.lvl || null }); // Đợt B
      });
      return gmOk({ bots: bots });
    }
    case 'list-players': {
      var pls = [];
      entities.forEach(function (e) {
        if (e.kind !== 'player') return;
        pls.push({ id: e.id, name: e.name, x: Math.round(e.x), y: Math.round(e.y),
          hp: Math.round(e.combat.hp), maxHp: e.combat.maxHp, ring: e.ring, seg: e.seg,
          lvl: e.profile ? e.profile.lvl : null, sect: e.sect || null,
          gold: e.profile ? e.profile.gold : null }); // Đợt B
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
      if (WALL) { var poT = collision.pushOut(WALL, nx, ny); nx = poT.x; ny = poT.y; } // đích trong tường -> đẩy ra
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
        e3.combat.maxHp = mh;
        if (e3.combat.hp > mh) e3.combat.hp = mh;
      }
      if (body.hp != null) e3.combat.hp = clamp(+body.hp, 0, e3.combat.maxHp);
      if (e3.combat.hp <= 0 && e3.state !== 'dead') killMob(e3, Date.now());
      gmLogPush('set-mob', 'id=' + e3.id + ' ' + e3.name + ' hp=' + Math.round(e3.combat.hp) + '/' + e3.combat.maxHp);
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
      if (body.squad != null) e4.squad = clamp(parseInt(body.squad, 10) || BAL.world.squadMin, BAL.world.squadMin, BAL.world.squadMax);
      if (body.x != null && body.y != null) {
        var bx4 = clamp(+body.x, 0, MAP_SIZE), by4 = clamp(+body.y, 0, MAP_SIZE);
        if (WALL) { var po4 = collision.pushOut(WALL, bx4, by4); bx4 = po4.x; by4 = po4.y; }
        e4.x = bx4; e4.y = by4;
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
      e5.combat.hp = e5.combat.maxHp;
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
      if (!Object.prototype.hasOwnProperty.call(events, body.name)) return gmErr('bad event name');
      events[body.name] = !!body.open;
      gmLogPush('event', body.name + ' open=' + events[body.name]);
      return gmOk({ events: events });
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
    // ---- Đợt A: persistence (4 action) ----
    case 'persistence': {
      return gmOk({ persistence: persistence.getStatus() });
    }
    case 'save-all': {
      var sr = await persistence.saveAllDirty();
      gmLogPush('save-all', 'saved=' + sr.saved + ' failed=' + sr.failed);
      return gmOk({ saved: sr.saved, failed: sr.failed, lastSaveAt: sr.lastSaveAt });
    }
    case 'profile-set': {
      var e7 = id != null ? entities.get(id) : null;
      if (!e7) return gmErr('not found');
      if (e7.kind !== 'player' || !e7.profile) return gmErr('not a player with profile');
      var changed7 = false;
      var fields7 = ['gold', 'exp', 'lvl'];
      for (var fi = 0; fi < fields7.length; fi++) {
        var f7 = fields7[fi];
        if (body[f7] != null) {
          var v7 = +body[f7];
          if (!isFinite(v7) || v7 < 0 || Math.floor(v7) !== v7) return gmErr('bad ' + f7);
          e7.profile[f7] = v7; changed7 = true;
        }
      }
      if (changed7) { persistence.markDirty(e7.profile); e7.profileDirty = true; }
      gmLogPush('profile-set', 'id=' + e7.id + ' gold=' + e7.profile.gold + ' exp=' + e7.profile.exp + ' lvl=' + e7.profile.lvl);
      return gmOk({ profile: JSON.parse(JSON.stringify(e7.profile)) });
    }
    case 'profile': {
      var e8 = id != null ? entities.get(id) : null;
      if (!e8) return gmErr('not found');
      if (e8.kind !== 'player' || !e8.profile) return gmErr('not a player with profile');
      return gmOk({ profile: JSON.parse(JSON.stringify(e8.profile)) });
    }
    // ---- Đợt B: GM cho drill combat + trang bị ----
    case 'gear-give': {
      var e9 = id != null ? entities.get(id) : null;
      if (!e9) return gmErr('not found');
      if (e9.kind !== 'player' || !e9.profile) return gmErr('not a player with profile');
      if (body.gold != null) {
        var g9 = +body.gold;
        if (!isFinite(g9) || g9 < 0 || Math.floor(g9) !== g9) return gmErr('bad gold');
        e9.profile.gold += g9;
      }
      if (body.item) {
        var q9 = body.qty != null ? +body.qty : 1;
        if (!isFinite(q9) || q9 < 1 || Math.floor(q9) !== q9) return gmErr('bad qty');
        combat.invGive(e9.profile.inventory, String(body.item), q9);
      }
      persistence.markDirty(e9.profile); e9.profileDirty = true;
      sendProfile(e9);
      gmLogPush('gear-give', 'id=' + e9.id + ' gold=' + body.gold + ' item=' + body.item + ' qty=' + body.qty);
      return gmOk({ profile: JSON.parse(JSON.stringify(e9.profile)) });
    }
    case 'sect-set': {
      var e10 = id != null ? entities.get(id) : null;
      if (!e10) return gmErr('not found');
      if (e10.kind !== 'player' || !e10.profile) return gmErr('not a player with profile');
      if (!body.sect || !CB.sectById[body.sect]) return gmErr('bad sect');
      e10.profile.sect = body.sect; e10.sect = body.sect;
      persistence.markDirty(e10.profile); e10.profileDirty = true;
      sendProfile(e10);
      gmLogPush('sect-set', 'id=' + e10.id + ' sect=' + body.sect);
      return gmOk({ profile: JSON.parse(JSON.stringify(e10.profile)) });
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
      var pst = persistence.getStatus();
      var tickAvg = 0, tickMax = 0, tickP95 = 0;
      if (tickDurations.length) {
        var tickSum = 0;
        var sorted = tickDurations.slice().sort(function (a, b) { return a - b; });
        tickDurations.forEach(function (d) { tickSum += d; if (d > tickMax) tickMax = d; });
        tickAvg = +(tickSum / tickDurations.length).toFixed(2);
        tickP95 = sorted[Math.floor(0.95 * (sorted.length - 1))]; // Đợt B (CV1 P0): p95 cho drill nền
      }
      res.end(JSON.stringify({ ok: true, tick: tick, entities: entities.size,
        uptimeMs: Date.now() - serverStartMs, clientErrors: clientErrorCount,
        persistence: pst.backend, lastSaveAt: pst.lastSaveAt,
        tickMs: { avg: tickAvg, max: tickMax, p95: tickP95 },
        eventsPerSec: eventsPerSec, // Đợt B: số event game gửi/giây (cổng ≤200/s)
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
        var outP;
        try { outP = handleGmAction(body); } // async từ Đợt A
        catch (err) {
          console.error('[gm]', err);
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(gmErr('server error')));
          return;
        }
        Promise.resolve(outP).then(function (out) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(out));
        }).catch(function (err) {
          console.error('[gm]', err);
          if (!res.headersSent) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(gmErr('server error')));
          }
        });
      });
      return;
    }
    var urlPath = req.url.split('?')[0];
    if (urlPath === '/') urlPath = '/index.html';
    // Asset giao diện ui2 nhúng base64 (binary không đẩy qua push-files được).
    if (Object.prototype.hasOwnProperty.call(UI2_ASSETS, urlPath)) {
      var ui2Type = urlPath.endsWith('.ttf') ? 'font/ttf' : 'image/png';
      res.writeHead(200, { 'Content-Type': ui2Type, 'Cache-Control': 'public, max-age=86400' });
      res.end(Buffer.from(UI2_ASSETS[urlPath], 'base64'));
      return;
    }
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
  ws.on('message', async function (raw) {
    var msg;
    try { msg = JSON.parse(raw.toString()); } catch (e) { return; }
    try {
      if (msg.type === 'join') {
        var name = String((msg.name || 'Khach').slice(0, BAL.world.nameMaxLen)) || 'Khach';
        // Đợt A: join nhận thêm pid (optional) để nối profile cũ.
        var pid = (typeof msg.pid === 'string' && msg.pid) ? msg.pid.slice(0, 64) : null;
        var profile = null;
        if (pid) {
          try { profile = await persistence.loadProfile(pid); } catch (err) { console.error('[profile] load loi', err); }
        }
        if (!profile) profile = persistence.newProfile(pid || persistence.newPid(), name);
        // Spawn trong thành (gần tâm) cho người chơi mới.
        var ang = rand(0, Math.PI * 2), r = rand(0, BAL.town.spawnR);
        player = makeEntity('player', name, TOWN.x + Math.cos(ang) * r, TOWN.y + Math.sin(ang) * r);
        player.profile = profile;
        player.profileDirty = false;
        // Đợt B: phái từ client (bộ chọn lúc vào) hoặc hồ sơ cũ; máu tối đa
        // tính lại từ cấp + đồ (SO-LIEU §3.1), Nội lực đầy lúc vào.
        if (profile.sect === undefined) profile.sect = null;
        if (msg.sect && CB.sectById[msg.sect]) profile.sect = msg.sect;
        player.sect = profile.sect;
        if (!profile.gear) profile.gear = JSON.parse(JSON.stringify(T1GEAR));
        player.combat.baseMaxHp = combat.maxHpFor(profile.lvl || 1, profile.gear, CB.items);
        player.combat.maxHp = player.combat.baseMaxHp;
        player.combat.hp = (profile.hp > 0) ? Math.min(profile.hp, player.combat.maxHp) : player.combat.maxHp;
        player.combat.nlMax = combat.nlMaxFor(profile.lvl || 1);
        player.combat.nl = player.combat.nlMax;
        if (profile.hp !== player.combat.hp || profile.maxHp !== player.combat.maxHp ||
            profile.name !== name || profile.sect !== player.sect) {
          profile.hp = player.combat.hp; profile.maxHp = player.combat.maxHp;
          profile.name = name; profile.sect = player.sect;
          persistence.markDirty(profile);
        }
        persistence.registerProfile(profile);
        entities.set(player.id, player);
        players.set(ws, player);
        player._ws = ws;
        ws.send(JSON.stringify({ type: 'welcome', id: player.id, name: name, pid: profile.id,
          tickHz: 1000 / TICK_MS, serverTime: Date.now(),
          map: { size: MAP_SIZE, town: TOWN, rings: RINGS } }));
        sendProfile(player); // Đợt B: hồ sơ đầy đủ ngay lúc join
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
      } else if (msg.type === 'sect') {
        // Đợt B: chọn phái (10 slug, validate server).
        if (msg.sect && CB.sectById[msg.sect]) {
          player.sect = msg.sect; player.profile.sect = msg.sect;
          persistence.markDirty(player.profile); player.profileDirty = true;
          sendProfile(player);
        }
      } else if (msg.type === 'attack') {
        // Đợt B: đánh / thi triển chiêu (server validate + tính dame).
        handleAttack(player, msg, Date.now());
      } else if (msg.type === 'gear-upgrade') {
        // Đợt B: nâng bậc theo bộ (Thợ Rèn).
        var rU = combat.applyGearUpgrade(player.profile, msg.branch || null, CB);
        if (rU.ok) {
          player.combat.baseMaxHp = combat.maxHpFor(player.profile.lvl, player.profile.gear, CB.items);
          player.combat.maxHp = player.combat.baseMaxHp;
          if (player.combat.hp > player.combat.maxHp) player.combat.hp = player.combat.maxHp;
        }
        sendEventToPlayer(player, { type: 'event', event: { type: 'gear-result', ok: rU.ok, msg: rU.msg } });
        sendProfile(player);
      } else if (msg.type === 'gear-enhance') {
        // Đợt B: cộng đồ từng món.
        var rE = combat.applyGearEnhance(player.profile, msg.slot, CB);
        if (rE.ok) {
          player.combat.baseMaxHp = combat.maxHpFor(player.profile.lvl, player.profile.gear, CB.items);
          player.combat.maxHp = player.combat.baseMaxHp;
          if (player.combat.hp > player.combat.maxHp) player.combat.hp = player.combat.maxHp;
        }
        sendEventToPlayer(player, { type: 'event', event: { type: 'gear-result', ok: rE.ok, msg: rE.msg } });
        sendProfile(player);
      } else if (msg.type === 'gear-rebranch') {
        // Đợt B: đổi nhánh (1 Đá Đúc Lại).
        var rR = combat.applyGearRebranch(player.profile, msg.tier, msg.branch, CB);
        if (rR.ok) {
          player.combat.baseMaxHp = combat.maxHpFor(player.profile.lvl, player.profile.gear, CB.items);
          player.combat.maxHp = player.combat.baseMaxHp;
          if (player.combat.hp > player.combat.maxHp) player.combat.hp = player.combat.maxHp;
        }
        sendEventToPlayer(player, { type: 'event', event: { type: 'gear-result', ok: rR.ok, msg: rR.msg } });
        sendProfile(player);
      } else if (msg.type === 'gear-info') {
        sendProfile(player);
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
        // Đợt B: chỉ đi xa nhất hơn 1 bậc (50 cấp) so với cấp hiện tại.
        var destRing = ringOf(tx2, ty2);
        if (player.profile && destRing > 0) {
          var ringDef = ringById(destRing);
          if (ringDef && ringDef.lvlMin > (player.profile.lvl || 1) + 50) {
            sendEventToPlayer(player, { type: 'event', event: { type: 'notice',
              msg: 'Cần cấp ' + (ringDef.lvlMin - 50) + ' mới đi được vòng này.' } });
            return;
          }
        }
        if (WALL) { var po2 = collision.pushOut(WALL, tx2, ty2); tx2 = po2.x; ty2 = po2.y; } // đích trong tường -> đẩy ra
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
    if (player) {
      if (player.profile) {
        // Đợt A: save best-effort khi ngắt kết nối; save lỗi thì giữ trong
        // registry để flush 5 phút thử lại, chỉ unregister khi save xong.
        var prof = player.profile;
        persistence.saveProfile(prof).then(function (ok) {
          if (ok) persistence.unregisterProfile(prof.id);
          else console.error('[profile] save on close that bai, giu trong registry de flush thu lai: ' + prof.id);
        }).catch(function (err) { console.error('[profile] save on close loi', err && err.message); });
      }
      entities.delete(player.id); players.delete(ws); player = null;
    }
    clientSnap.delete(ws);
  });
  ws.on('error', function (err) { console.error('[ws]', err.message); });
});

// ---- Tick + broadcast 20 Hz (snapshot delta + interest moi client) ----
var tickDurations = []; // ms, 100 tick gần nhất (cho /health tickMs, Đợt A)
var tickTimer = setInterval(function () {
  var tickStart = Date.now();
  try {
    simStep();
    var nowMs = Date.now();
    var isFull = (tick % FULL_EVERY_TICKS) === 0;
    wss.clients.forEach(function (c) {
      if (c.readyState !== WebSocket.OPEN) return;
      var st = clientSnap.get(c);
      if (!st) { st = { ws: c, last: new Map(), hasBaseline: false }; clientSnap.set(c, st); }
      var full = isFull || !st.hasBaseline;
      var snap = snapshot.buildSnapshot(st, entities, players, tick, nowMs, full, INTEREST_R2, entityGrid);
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
  var tickDt = Date.now() - tickStart;
  tickDurations.push(tickDt);
  if (tickDurations.length > 100) tickDurations.shift();
}, TICK_MS);

// ---- Flush profile dirty mỗi 5 phút (Đợt A — CẤM save trong tick 20 Hz) ----
setInterval(function () {
  persistence.saveAllDirty().then(function (r) {
    var swept = persistence.sweepStale(function (pid) {
      var live = false;
      entities.forEach(function (e) { if (e.kind === 'player' && e.profile && e.profile.id === pid) live = true; });
      return live;
    });
    if (r.saved > 0 || r.failed > 0 || swept > 0) {
      console.log('[profile] flush 5 phut: saved=' + r.saved + ' failed=' + r.failed + ' swept=' + swept);
    }
  }).catch(function (err) { console.error('[profile] flush loi', err); });
}, 5 * 60 * 1000);

// ---- Boot verify manifest (Đợt A, HOP-DONG §13): sai checksum -> log rõ + fallback, không crash ----
function verifyManifest() {
  try {
    var man = JSON.parse(fs.readFileSync(path.join(__dirname, 'public', 'data-manifest.json'), 'utf8'));
    var bad = [], n = 0;
    Object.keys(man.files || {}).forEach(function (rel) {
      n++;
      try {
        var buf = fs.readFileSync(path.join(__dirname, rel));
        var h = crypto.createHash('sha256').update(buf).digest('hex');
        if (h !== man.files[rel].sha256) bad.push(rel + ' (hash lech)');
      } catch (e) { bad.push(rel + ' (khong doc duoc: ' + e.message + ')'); }
    });
    if (bad.length) console.error('[gd0] manifest KHONG KHOP (' + bad.length + '/' + n + '): ' + bad.join('; ') + ' — dung file hien tai, khong crash.');
    else console.log('[gd0] manifest OK (' + n + ' file).');
  } catch (err) {
    console.error('[gd0] KHONG doc duoc data-manifest.json (' + err.message + ') — bo qua verify.');
  }
}
verifyManifest();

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

// Đợt A: SIGTERM (Render gửi khi deploy/restart) + SIGINT đều save profile
// dirty trước khi thoát (best-effort, tối đa ~5 s), rồi mới đóng server.
var shuttingDown = false;
function gracefulShutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log('[gd0] ' + signal + ' — save profile (toi da ~5s) truoc khi thoat…');
  var finished = false;
  function finish() {
    if (finished) return;
    finished = true;
    clearInterval(tickTimer);
    try { httpServer.close(function () { process.exit(0); }); } catch (e) { process.exit(0); }
    setTimeout(function () { process.exit(0); }, 1000);
  }
  setTimeout(finish, 5000);
  persistence.saveAllDirty().then(function (r) {
    console.log('[profile] shutdown save: saved=' + r.saved + ' failed=' + r.failed);
    finish();
  }).catch(function (err) { console.error('[profile] shutdown save loi', err); finish(); });
}
process.on('SIGINT', function () { gracefulShutdown('SIGINT'); });
process.on('SIGTERM', function () { gracefulShutdown('SIGTERM'); });
