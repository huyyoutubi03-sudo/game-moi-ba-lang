// Kiem merge delta snapshot trong GD0Measure (recordSnapshot).
// Chay: node tools/measure-merge-test.js  (exit 0 = PASS het)
const GD0Measure = require('../public/measure.js');
let pass = 0, fail = 0;
function check(name, ok, extra) {
  if (ok) { pass++; console.log('PASS ' + name + (extra ? ' — ' + extra : '')); }
  else { fail++; console.log('FAIL ' + name + (extra ? ' — ' + extra : '')); }
}
function ent(id, kind, name, x, y, extra) {
  const o = { id: id, kind: kind, name: name, x: x, y: y, vx: 0, vy: 0,
    state: 'idle', hp: 100, maxHp: 100, seg: 1, ring: 0 };
  if (extra) Object.keys(extra).forEach(k => { o[k] = extra[k]; });
  return o;
}
const m = new GD0Measure();
// 1. Full dau tien: 3 thuc the.
m.recordSnapshot({ t: 1000, tick: 20, full: true, entities: [
  ent(1, 'player', 'A', 100, 100),
  ent(2, 'mob', 'Soi', 200, 200, { state: 'wander', hp: 200, maxHp: 200, ring: 1, mobType: 0, lvl: 10, boss: null }),
  ent(3, 'bot', 'Bot', 300, 300),
] });
check('full: live 3 thuc the', m.live.size === 3, 'live=' + m.live.size);
check('full: snapshot luu 3 thuc the', m.snaps[0].ents.size === 3);
// 2. Delta: id 2 doi vi tri + mau, id 3 roi khoi tam nhin (removed).
m.recordSnapshot({ t: 1050, tick: 21, full: false, entities: [
  ent(2, 'mob', 'Soi', 210, 205, { state: 'wander', hp: 190, maxHp: 200, ring: 1, mobType: 0, lvl: 10, boss: null }),
], removed: [3] });
check('delta: live con 2 (id 3 bi removed)', m.live.size === 2, 'live=' + m.live.size);
check('delta: id 2 cap nhat x=210 hp=190', m.live.get(2).x === 210 && m.live.get(2).hp === 190);
check('delta: id 1 giu nguyen (khong gui lai van con)', m.live.get(1) && m.live.get(1).x === 100);
check('delta: snapshot truoc khong bi doi (ban sao doc lap)',
  m.snaps[0].ents.size === 3 && m.snaps[0].ents.get(2).x === 200 && m.snaps[0].ents.has(3));
check('delta: snapshot sau co 2 thuc the', m.snaps[1].ents.size === 2);
// 3. Delta rong (khong doi gi): live giu nguyen.
m.recordSnapshot({ t: 1100, tick: 22, full: false, entities: [], removed: [] });
check('delta rong: live van 2', m.live.size === 2);
// 4. Legacy (khong co field full) -> coi la full, thay live.
m.recordSnapshot({ t: 1150, tick: 23, entities: [ent(9, 'player', 'B', 500, 500)] });
check('legacy (khong full): thay live bang 1 thuc the', m.live.size === 1 && m.live.get(9).name === 'B');
// 5. step() van noi suy duoc qua cap snapshot da merge.
const out = m.step(1125, Date.now());
check('step() tra Map (noi suy qua snapshot merge)', out instanceof Map, 'size=' + out.size);
console.log('\nTONG: PASS ' + pass + ' / FAIL ' + fail);
process.exit(fail ? 1 : 0);
