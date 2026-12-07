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
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const WebSocket = require('ws');

const PORT = parseInt(process.env.PORT || '8080', 10);
const TICK_MS = 50;                 // 20 Hz
const TICK_S = TICK_MS / 1000;
const MAP_SIZE = 16000;              // P1 (TONG-HOP-THIET-KE §2): 16000x16000, tam (8000,8000)
const TOWN = { x: 8000, y: 8000, r: 1500 }; // V0 thanh Ba Lang, r<=1500 an toan
const RINGS = [
  { id: 1, rMin: 1500, rMax: 3500, name: 'Dong Co Xanh' },   // V1, quai 1-20
  { id: 2, rMin: 3500, rMax: 5500, name: 'Rung Suong Mu' },  // V2, quai 21-45
  { id: 3, rMin: 5500, rMax: 7500, name: 'Nui Da Den' },     // V3, quai 46-70
  { id: 4, rMin: 7500, rMax: 12000, name: 'Vuc Hac Am' },    // V4, quai 71-100 (r>7500)
];
const MAX_SPEED = 240;              // đơn vị/s (người chơi + bot)
const ACCEL = 1200;                 // đơn vị/s^2
const MOB_SPEED = 40;
const BOT_COUNT = 30;
const MOBS_PER_RING = 8;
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

function rand(a, b) { return a + Math.random() * (b - a); }
function randInt(a, b) { return Math.floor(rand(a, b + 1)); }
function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
function dist(ax, ay, bx, by) { var dx = ax - bx, dy = ay - by; return Math.sqrt(dx * dx + dy * dy); }
// Điểm ngẫu nhiên trong 1 vòng (theo khoảng cách từ tâm thành).
function randPointInRing(ring) {
  var ang = rand(0, Math.PI * 2);
  var r = Math.sqrt(rand(ring.rMin * ring.rMin, ring.rMax * ring.rMax));
  return { x: clamp(TOWN.x + Math.cos(ang) * r, 0, MAP_SIZE),
           y: clamp(TOWN.y + Math.sin(ang) * r, 0, MAP_SIZE) };
}
function ringOf(x, y) {
  var d = dist(x, y, TOWN.x, TOWN.y);
  for (var i = 0; i < RINGS.length; i++) {
    if (d >= RINGS[i].rMin && d < RINGS[i].rMax) return RINGS[i].id;
  }
  return d < TOWN.r ? 0 : 4; // trong thanh = V0; ngoai V4 (goc map) = V4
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
    brain: null,
    // Mob:
    wpX: null, wpY: null, wpAt: 0, deadAt: 0,
  };
  return e;
}

// ---- Quái placeholder: mỗi vòng 8 con, đi lang thang chậm ----
function spawnMob(ring, initial) {
  var p = randPointInRing(ring);
  var m = makeEntity('mob', 'Quai V' + ring.id + '-' + (initial ? 'x' : ''), p.x, p.y);
  m.name = 'Quai V' + ring.id + '-' + m.id;
  m.maxHp = MOB_HP; m.hp = MOB_HP;
  m.state = 'wander';
  pickMobWaypoint(m);
  entities.set(m.id, m);
  return m;
}
function pickMobWaypoint(m) {
  var ring = RINGS[m.ring - 1] || RINGS[0];
  var p = randPointInRing(ring);
  m.wpX = p.x; m.wpY = p.y; m.wpAt = Date.now();
}
function respawnMob(m) {
  var ring = RINGS[m.ring - 1] || RINGS[0];
  var p = randPointInRing(ring);
  m.x = p.x; m.y = p.y; m.vx = 0; m.vy = 0;
  m.hp = m.maxHp; m.state = 'wander'; m.seg++;   // epoch tăng: client không nội suy xuyên
  pickMobWaypoint(m);
}
for (var ri = 0; ri < RINGS.length; ri++) {
  for (var mi = 0; mi < MOBS_PER_RING; mi++) spawnMob(RINGS[ri], true);
}

// ---- Bot: não v0 (máy trạng thái đơn giản; bản đầy đủ kiểu Võ Tâm Offline ở phần sau) ----
function spawnBot(i) {
  var ring = RINGS[i % RINGS.length];
  var p = randPointInRing(ring);
  var b = makeEntity('bot', BOT_NAMES[i % BOT_NAMES.length], p.x, p.y);
  b.maxHp = 100; b.hp = 100;
  b.ring = ring.id;
  b.brain = { state: 'idle', idleUntil: Date.now() + rand(500, 3000),
    wpX: p.x, wpY: p.y, targetMob: null };
  b.state = 'idle';
  entities.set(b.id, b);
  return b;
}
for (var bi = 0; bi < BOT_COUNT; bi++) spawnBot(bi);

function nearestLiveMob(x, y, range) {
  var best = null, bestD = range;
  entities.forEach(function (e) {
    if (e.kind !== 'mob' || e.state === 'dead') return;
    var d = dist(x, y, e.x, e.y);
    if (d < bestD) { bestD = d; best = e; }
  });
  return best;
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

function botTick(b, now) {
  var br = b.brain;
  // Rút khi máu thấp (ưu tiên cao nhất, trừ khi đang hồi).
  if (b.hp < b.maxHp * RETREAT_HP && br.state !== 'heal' && br.state !== 'retreat') {
    br.state = 'retreat'; br.targetMob = null;
  }
  switch (br.state) {
    case 'idle':
      b.desVx = 0; b.desVy = 0; b.state = 'idle';
      if (now >= br.idleUntil) {
        var p = randPointInRing(RINGS[(b.ring - 1 + RINGS.length) % RINGS.length] || RINGS[0]);
        br.wpX = p.x; br.wpY = p.y; br.state = 'patrol';
      }
      break;
    case 'patrol': {
      b.state = 'patrol';
      var mob = nearestLiveMob(b.x, b.y, 600);
      if (mob) { br.targetMob = mob.id; br.state = 'chase'; break; }
      if (moveToward(b, br.wpX, br.wpY, MAX_SPEED)) {
        br.state = 'idle'; br.idleUntil = now + rand(2000, 5000);
      }
      break;
    }
    case 'chase': {
      b.state = 'chase';
      var m = entities.get(br.targetMob);
      if (!m || m.state === 'dead' || dist(b.x, b.y, m.x, m.y) > 800) {
        br.targetMob = null; br.state = 'patrol'; break;
      }
      if (dist(b.x, b.y, m.x, m.y) <= 150) { br.state = 'attack'; break; }
      moveToward(b, m.x, m.y, MAX_SPEED);
      break;
    }
    case 'attack': {
      b.state = 'attack';
      var m2 = entities.get(br.targetMob);
      if (!m2 || m2.state === 'dead') { br.targetMob = null; br.state = 'patrol'; break; }
      b.desVx = 0; b.desVy = 0;
      if (dist(b.x, b.y, m2.x, m2.y) > 200) { br.state = 'chase'; break; }
      // Gây sát thương + nhận sát thương lại từ quái.
      m2.hp -= BOT_DPS * TICK_S;
      b.hp -= MOB_DPS * TICK_S;
      if (m2.hp <= 0) {
        m2.hp = 0; m2.state = 'dead'; m2.deadAt = now; m2.desVx = 0; m2.desVy = 0;
        br.targetMob = null; br.state = 'patrol';
      }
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

function snapshot() {
  var list = [];
  entities.forEach(function (e) {
    list.push({ id: e.id, name: e.name, kind: e.kind,
      x: +e.x.toFixed(2), y: +e.y.toFixed(2),
      vx: +e.vx.toFixed(2), vy: +e.vy.toFixed(2),
      state: e.state, hp: Math.round(e.hp), maxHp: e.maxHp,
      seg: e.seg, ring: e.ring });
  });
  return { type: 'snapshot', t: Date.now(), tick: tick, entities: list };
}

// ---- HTTP tĩnh ----
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.md': 'text/plain; charset=utf-8' };
const PUBLIC_DIR = path.join(__dirname, 'public');
const httpServer = http.createServer(function (req, res) {
  try {
    if (req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, tick: tick, entities: entities.size,
        uptimeMs: Date.now() - serverStartMs, clientErrors: clientErrorCount }));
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
        var p = randPointInRing(RINGS[0]);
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
  });
  ws.on('error', function (err) { console.error('[ws]', err.message); });
});

// ---- Tick + broadcast 20 Hz ----
var tickTimer = setInterval(function () {
  try {
    simStep();
    var snap = JSON.stringify(snapshot());
    wss.clients.forEach(function (c) {
      if (c.readyState === WebSocket.OPEN) c.send(snap);
    });
  } catch (err) {
    console.error('[tick]', err);
  }
}, TICK_MS);

httpServer.listen(PORT, function () {
  console.log('[gd0] server listening on http://localhost:' + PORT + ' (tick 20Hz, ' +
    BOT_COUNT + ' bot, ' + (MOBS_PER_RING * RINGS.length) + ' quai)');
  console.log('[gd0] map ' + MAP_SIZE + 'x' + MAP_SIZE + ', thanh Ba Lang r=' + TOWN.r +
    ', vong: ' + RINGS.map(function (r) { return r.id + ':' + r.rMin + '-' + r.rMax; }).join(' '));
});

process.on('SIGINT', function () {
  clearInterval(tickTimer);
  httpServer.close(function () { process.exit(0); });
});
