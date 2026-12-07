// Kiem GM local (PORT 8080, GM_CODE=test-code) — chay 1 lan, in PASS/FAIL tung muc.
// Map 32k (08/12/2026): 3840 quai (480/vong) + 64 boss + 30 bot = 3934 thuc the.
const http = require('http');
const WebSocket = require('ws');
const fs = require('fs');
const path = require('path');
const BASE = 'http://127.0.0.1:8080';
const CODE = 'test-code';
// So quai/vong ky vong doc tu mob-data.json (nguon that), khong hardcode.
const MOB_DATA = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public', 'mob-data.json'), 'utf8'));
const EXP_MOBS = MOB_DATA.rings.map(r => r.mobs); // [480 x 8]
const EXP_TOTAL = EXP_MOBS.reduce((a, b) => a + b, 0) + 64 + 30; // 3934
let pass = 0, fail = 0;
function check(name, ok, extra) {
  if (ok) { pass++; console.log('PASS ' + name + (extra ? ' — ' + extra : '')); }
  else { fail++; console.log('FAIL ' + name + (extra ? ' — ' + extra : '')); }
}
function gm(action, extra) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify(Object.assign({ code: CODE, action: action }, extra || {}));
    const req = http.request(BASE + '/gm/api', { method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } },
      res => { let s = ''; res.on('data', d => s += d); res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(s) })); });
    req.on('error', reject); req.end(body);
  });
}
function get(path) {
  return new Promise((resolve, reject) => {
    http.get(BASE + path, res => { let s = ''; res.on('data', d => s += d); res.on('end', () => resolve({ status: res.statusCode, body: s })); }).on('error', reject);
  });
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  // 1. status
  let r = await gm('status');
  check('status', r.status === 200 && r.json.ok && r.json.entities.total === EXP_TOTAL,
    'total=' + (r.json.entities && r.json.entities.total) + ' bots=' + (r.json.entities && r.json.entities.bots) + ' mobs=' + (r.json.entities && r.json.entities.mobs) + ' bosses=' + (r.json.entities && r.json.entities.bosses));
  check('status rings 480/8 moi vong', r.json.rings.every((x, i) => x.mobs === EXP_MOBS[i] && x.bosses === 8), JSON.stringify(r.json.rings.map(x => x.mobs + '/' + x.bosses)));
  // 2. 401
  let bad = await new Promise((resolve, reject) => {
    const body = JSON.stringify({ action: 'status' });
    const req = http.request(BASE + '/gm/api', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': body.length } },
      res => { let s = ''; res.on('data', d => s += d); res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(s) })); });
    req.on('error', reject); req.end(body);
  });
  check('401 khong code', bad.status === 401 && bad.json.error === 'unauthorized');
  let wrong = await gm('status', {});
  // gm() luon gui CODE dung; test sai code rieng:
  let wrong2 = await new Promise((resolve, reject) => {
    const body = JSON.stringify({ code: 'sai', action: 'status' });
    const req = http.request(BASE + '/gm/api', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': body.length } },
      res => { let s = ''; res.on('data', d => s += d); res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(s) })); });
    req.on('error', reject); req.end(body);
  });
  check('401 sai code', wrong2.status === 401);
  // 3. GET /gm
  let g = await get('/gm');
  check('GET /gm 200 + co 16 action', g.status === 200 && g.body.indexOf('/gm/api') >= 0 && g.body.indexOf('spawn-boss') >= 0, 'len=' + g.body.length);
  let g2 = await get('/gm.html');
  check('GET /gm.html 404 (khong lo link)', g2.status === 404);
  // 4. spawn-mob ring 1
  r = await gm('spawn-mob', { ring: 1 });
  const mobId = r.json.entity && r.json.entity.id;
  check('spawn-mob ring1', r.json.ok && r.json.entity && r.json.entity.ring === 1 && r.json.entity.lvl >= 1 && r.json.entity.lvl <= 125,
    'id=' + mobId + ' ' + (r.json.entity && r.json.entity.name) + ' Lv.' + (r.json.entity && r.json.entity.lvl) + ' (' + (r.json.entity && r.json.entity.x) + ',' + (r.json.entity && r.json.entity.y) + ')');
  r = await gm('list-mobs', { ring: 1 });
  // list-mobs tra ca quai thuong + boss: 481 quai (480 + 1 vua spawn) + 8 boss = 489
  check('list-mobs ring1 = 489 (481 quai + 8 boss) sau spawn', r.json.ok && r.json.mobs.length === EXP_MOBS[0] + 9, 'n=' + (r.json.mobs && r.json.mobs.length));
  // 5. teleport bot
  r = await gm('list-bots');
  const bot = r.json.bots[0];
  check('list-bots 30 con, squad 1-13', r.json.bots.length === 30 && r.json.bots.every(b => b.squad >= 1 && b.squad <= 13), 'bot0 id=' + bot.id);
  const seg0 = bot.seg;
  r = await gm('teleport-entity', { id: bot.id, x: 8000, y: 8000 });
  check('teleport bot -> (8000,8000), seg+1', r.json.ok && r.json.entity.x === 8000 && r.json.entity.y === 8000 && r.json.entity.seg === seg0 + 1, 'seg ' + seg0 + '->' + r.json.entity.seg);
  // 6. bot-set task + enabled
  r = await gm('bot-set', { id: bot.id, task: 'idle' });
  check('bot-set task idle', r.json.ok && r.json.bot.task === 'idle');
  r = await gm('bot-set', { id: bot.id, task: null });
  check('bot-set task null (ve nao mac dinh)', r.json.ok && r.json.bot.task === null);
  r = await gm('bot-set', { id: bot.id, enabled: false });
  check('bot-set enabled:false', r.json.ok && r.json.bot.enabled === false);
  await sleep(300);
  r = await gm('list-bots');
  const botAfter = r.json.bots.find(b => b.id === bot.id);
  check('bot tat -> state off', botAfter && botAfter.state === 'off', 'state=' + (botAfter && botAfter.state));
  await gm('bot-set', { id: bot.id, enabled: true });
  // 7. boss: giet 1 boss thap roi spawn lai + boss-respawn
  r = await gm('list-mobs', { ring: 1 });
  const boss1 = r.json.mobs.find(m => m.tier === 'low');
  check('tim duoc boss low vong 1', !!boss1, boss1 && boss1.name + ' hp=' + boss1.hp);
  r = await gm('set-mob', { id: boss1.id, hp: 0 });
  check('set-mob hp=0 -> dead', r.json.ok && r.json.entity.state === 'dead', 'state=' + r.json.entity.state);
  r = await gm('spawn-boss', { name: boss1.name });
  check('spawn-boss khi dang chet', r.json.ok && r.json.entity.boss === 'low', 'id=' + (r.json.entity && r.json.entity.id) + ' hp=' + (r.json.entity && r.json.entity.hp));
  const bossId2 = r.json.entity.id;
  r = await gm('spawn-boss', { name: boss1.name });
  check('spawn-boss khi dang song -> loi', !r.json.ok && r.json.error === 'boss already alive', r.json.error);
  r = await gm('boss-respawn', { name: boss1.name });
  check('boss-respawn doi id moi', r.json.ok && r.json.entity.id !== bossId2, 'id moi=' + r.json.entity.id);
  // 8. set-mob tren quai thuong + remove-entity
  r = await gm('set-mob', { id: mobId, hp: 50 });
  check('set-mob hp 200->50', r.json.ok && r.json.entity.hp === 50);
  r = await gm('remove-entity', { id: mobId });
  check('remove-entity quai thuong', r.json.ok && r.json.removed === mobId);
  r = await gm('remove-entity', { id: bot.id });
  check('remove-entity bot -> loi', !r.json.ok && r.json.error === 'only mob/boss can be removed', r.json.error);
  // 9. player: join WS test, heal + kick
  const ws = new WebSocket('ws://127.0.0.1:8080');
  const pid = await new Promise((resolve, reject) => {
    ws.on('open', () => ws.send(JSON.stringify({ type: 'join', name: 'KiemTraGM' })));
    ws.on('message', raw => { const m = JSON.parse(raw.toString()); if (m.type === 'welcome') resolve(m.id); });
    ws.on('error', reject);
    setTimeout(() => reject(new Error('timeout join')), 5000);
  });
  check('WS join player test', !!pid, 'id=' + pid);
  r = await gm('list-players');
  check('list-players thay KiemTraGM', r.json.players.some(p => p.id === pid), 'n=' + r.json.players.length);
  r = await gm('player-heal', { id: pid });
  check('player-heal hp 100/100', r.json.ok && r.json.player.hp === 100);
  r = await gm('player-kick', { id: pid });
  check('player-kick', r.json.ok && r.json.kicked === pid);
  await sleep(300);
  r = await gm('list-players');
  check('list-players rong sau kick', r.json.players.length === 0);
  ws.close();
  // 10. event + clock + log + health
  r = await gm('event', { name: 'tongkim', open: true });
  check('event tongkim mo', r.json.ok && r.json.events.tongkim === true);
  r = await gm('status');
  check('status phan anh tongkim=true', r.json.events.tongkim === true);
  await gm('event', { name: 'tongkim', open: false });
  r = await gm('clock');
  const clk0 = r.json.clockMin;
  check('clock doc duoc', r.json.ok && clk0 >= 0 && clk0 <= 1439, 'clockMin=' + clk0);
  r = await gm('clock', { min: 720 });
  check('clock dat 720', r.json.ok && r.json.clockMin === 720);
  r = await gm('clock', { min: 1500 });
  check('clock dat 1500 -> loi', !r.json.ok && r.json.error === 'bad min (0-1439)', r.json.error);
  await gm('clock', { min: clk0 });
  r = await gm('log', { n: 50 });
  const acts = r.json.entries.map(e => e.action);
  check('log ghi du thao tac', r.json.entries.length >= 15 && ['spawn-mob', 'teleport-entity', 'bot-set', 'spawn-boss', 'boss-respawn', 'remove-entity', 'set-mob', 'player-heal', 'player-kick', 'event', 'clock'].every(a => acts.indexOf(a) >= 0), 'entries=' + r.json.entries.length);
  const h = await get('/health');
  const hj = JSON.parse(h.body);
  check('/health gm:true + rings', hj.gm === true && hj.rings.length === 8 && hj.entities === EXP_TOTAL, 'entities=' + hj.entities);
  console.log('\nTONG: PASS ' + pass + ' / FAIL ' + fail);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('LOI SCRIPT', e); process.exit(2); });
