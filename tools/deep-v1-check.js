// Di chuyen nguoi choi ra sau V1 (xa thanh, xa bot tap trung) roi dem live set.
var WebSocket = require('ws');
var GD0Measure = require('../public/measure.js');
var measure = new GD0Measure();
var ws = new WebSocket('ws://localhost:8080');
var myId = null;
ws.on('open', function () { ws.send(JSON.stringify({ type: 'join', name: 'KiemSauV1' })); });
ws.on('message', function (raw) {
  var msg;
  try { msg = JSON.parse(raw.toString()); } catch (e) { return; }
  if (msg.type === 'welcome') {
    myId = msg.id;
    ws.send(JSON.stringify({ type: 'moveto', x: 19000, y: 18500 }));
  } else if (msg.type === 'snapshot') { measure.recordSnapshot(msg); }
});
setTimeout(function () {
  var s = measure.snaps, last = s[s.length - 1];
  var me = last.ents.get(myId);
  var byKind = {}, byRing = {}, mobD = [];
  last.ents.forEach(function (e) {
    byKind[e.kind] = (byKind[e.kind] || 0) + 1;
    if (e.kind === 'mob') { byRing[e.ring] = (byRing[e.ring] || 0) + 1; mobD.push(Math.round(Math.hypot(e.x - me.x, e.y - me.y))); }
  });
  mobD.sort(function (a, b) { return a - b; });
  console.log('player:', me ? { x: Math.round(me.x), y: Math.round(me.y) } : null, '| live size:', last.ents.size);
  console.log('theo kind:', JSON.stringify(byKind), '| mob theo ring:', JSON.stringify(byRing));
  console.log('mob: gan nhat', mobD[0], '| trung vi', mobD[Math.floor(mobD.length / 2)], '| xa nhat', mobD[mobD.length - 1]);
  try { ws.close(); } catch (e) {}
  process.exit(0);
}, 25000);
