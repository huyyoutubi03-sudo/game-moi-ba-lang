// Do tap live (da merge delta) cua client tai diem spawn: dung chinh measure.js.
var WebSocket = require('ws');
var GD0Measure = require('../public/measure.js');
var measure = new GD0Measure();
var ws = new WebSocket('ws://localhost:8080');
var myId = null, snaps = 0, rawEnts = [];
ws.on('open', function () { ws.send(JSON.stringify({ type: 'join', name: 'KiemLiveSet' })); });
ws.on('message', function (raw) {
  var msg;
  try { msg = JSON.parse(raw.toString()); } catch (e) { return; }
  if (msg.type === 'welcome') { myId = msg.id; }
  else if (msg.type === 'snapshot') {
    snaps++;
    rawEnts.push((msg.entities || []).length);
    measure.recordSnapshot(msg);
  }
});
setTimeout(function () {
  var s = measure.snaps, last = s[s.length - 1];
  var byKind = {}, byRing = {};
  last.ents.forEach(function (e) {
    byKind[e.kind] = (byKind[e.kind] || 0) + 1;
    if (e.kind === 'mob') byRing[e.ring] = (byRing[e.ring] || 0) + 1;
  });
  var avg = function (a) { return (a.reduce(function (x, v) { return x + v; }, 0) / a.length).toFixed(1); };
  console.log('snaps:', snaps, '| snapshot luu:', s.length, '| ent trong snapshot cuoi (live):', last.ents.size);
  console.log('theo kind:', JSON.stringify(byKind), '| mob theo ring:', JSON.stringify(byRing));
  console.log('raw entities/snapshot (delta) avg:', avg(rawEnts));
  try { ws.close(); } catch (e) {}
  process.exit(0);
}, 10000);
