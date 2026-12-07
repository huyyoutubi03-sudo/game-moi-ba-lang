// Kiem bot KHONG danh boss (PORT 8080, GM_CODE=test-code).
// Dat 1 bot task 'hunt' ngay canh 1 boss song, cho 15s, so HP toan bo boss
// truoc/sau: sau sua luat, KHONG boss nao mat mau (bot chi danh quai thuong).
// Dong thoi kiem bot co danh that (doi vi tri / mat mau do quai danh lai)
// de test khong rong (bot idle cung cho boss HP khong doi).
const http = require('http');
const BASE = 'http://127.0.0.1:8080';
const CODE = 'test-code';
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
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  // 1. HP boss luc dau (chi boss con song; boss chet san khong tinh).
  let r = await gm('list-mobs', {});
  const bosses0 = {};
  let alive0 = 0, dead0 = 0;
  r.json.mobs.forEach(m => {
    if (!m.tier) return;
    if (m.state === 'dead') { dead0++; return; }
    bosses0[m.id] = { name: m.name, hp: m.hp, ring: m.ring };
    alive0++;
  });
  console.log('boss song luc dau: ' + alive0 + ' (chet san: ' + dead0 + ')');
  check('co boss song de kiem', alive0 >= 60, 'alive=' + alive0);
  // Chon 1 boss thap vong 1 con song lam "moi".
  const target = r.json.mobs.find(m => m.tier === 'low' && m.ring === 1 && m.state !== 'dead');
  check('tim duoc boss low vong 1 con song', !!target, target && target.name + ' hp=' + target.hp + ' (' + target.x + ',' + target.y + ')');
  // 2. Dat bot hunt ngay canh boss (cach 100).
  r = await gm('list-bots');
  const bot = r.json.bots[0];
  const bot0 = { x: bot.x, y: bot.y, hp: bot.hp };
  await gm('teleport-entity', { id: bot.id, x: target.x + 100, y: target.y });
  r = await gm('bot-set', { id: bot.id, task: 'hunt' });
  check('bot-set hunt + tele canh boss', r.json.ok && r.json.bot.task === 'hunt',
    'bot=' + bot.name + ' tele (' + (target.x + 100) + ',' + target.y + ')');
  // 3. Cho 15s: bot hunt (tam 20000) — neu luat cu, boss mat ~300 HP (20 DPS);
  // neu luat moi, bot quay sang quai thuong, boss nguyen HP.
  console.log('cho 15s...');
  await sleep(15000);
  // 4. So HP toan bo boss.
  r = await gm('list-mobs', {});
  let changed = [];
  r.json.mobs.forEach(m => {
    if (!m.tier || !bosses0[m.id]) return;
    if (m.hp !== bosses0[m.id].hp) changed.push(m.name + ' ' + bosses0[m.id].hp + '->' + m.hp);
  });
  check('KHONG boss nao mat mau sau 15s', changed.length === 0, changed.length ? changed.slice(0, 5).join('; ') : '64 boss nguyen HP');
  const tgtAfter = r.json.mobs.find(m => m.id === target.id);
  check('boss moi nguyen HP', tgtAfter && tgtAfter.hp === target.hp,
    target.name + ' hp=' + (tgtAfter && tgtAfter.hp) + ' (truoc ' + target.hp + ')');
  // 5. Bot co danh that khong (khong idle): doi vi tri hoac mat mau.
  r = await gm('list-bots');
  const botAfter = r.json.bots.find(b => b.id === bot.id);
  const moved = Math.abs(botAfter.x - (target.x + 100)) + Math.abs(botAfter.y - target.y) > 50;
  const hurt = botAfter.hp < bot0.hp;
  check('bot co danh that (di chuyen hoac mat mau)', moved || hurt,
    'state=' + botAfter.state + ' pos=(' + botAfter.x + ',' + botAfter.y + ') hp=' + botAfter.hp + ' (truoc ' + bot0.hp + ')');
  // 6. Don dep: tra bot ve thanh, tat hunt.
  await gm('bot-set', { id: bot.id, task: null });
  await gm('teleport-entity', { id: bot.id, x: 16000, y: 16000 });
  console.log('\nTONG: PASS ' + pass + ' / FAIL ' + fail);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('LOI SCRIPT', e); process.exit(2); });
