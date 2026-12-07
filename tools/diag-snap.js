// Chẩn đoán snap: log MỌI dòng disp>40 (snap) với đầy đủ đặc trưng,
// để xác định cơ chế gây snap=35 ở quần thể player+bot sau tối ưu delta+interest.
// Chạy 60 s rồi in bảng phân loại theo (kind, cls, hasE0, hasE1, segEq).
var WebSocket = require('ws');
var GD0Measure = require('../public/measure.js');
var fs = require('fs');

var URL = 'ws://localhost:8080';
var SECONDS = 60;
var RENDER_DELAY_MS = 100;
var CATCH_UP_LAG_MS = 150;
var CATCH_UP_KEEP_MS = 50;

var measure = new GD0Measure();
var ws, myId = null, serverOffset = 0;
var snapCount = 0, tickGaps = 0, wsErrors = 0, lastTick = 0, lastSnapT = 0;
var endMs = Date.now() + SECONDS * 1000;
var logFile = '/tmp/diag-snap.jsonl';
var logStream = fs.createWriteStream(logFile);
var byKey = {};

measure.onEvent = function (ev) {
  if (ev.type !== 'snap') return;
  var key = [ev.kind, ev.cls, ev.hasE0 ? 1 : 0, ev.hasE1 ? 1 : 0, ev.segEq ? 1 : 0].join('/');
  byKey[key] = (byKey[key] || 0) + 1;
  logStream.write(JSON.stringify(ev) + '\n');
};

ws = new WebSocket(URL);
ws.on('open', function () {
  ws.send(JSON.stringify({ type: 'join', name: 'ChanDoan' }));
});
ws.on('message', function (raw) {
  var msg;
  try { msg = JSON.parse(raw.toString()); } catch (e) { return; }
  if (msg.type === 'welcome') {
    myId = msg.id;
    serverOffset = msg.serverTime - Date.now();
    console.log('joined id=' + myId + ' offset=' + serverOffset);
  } else if (msg.type === 'snapshot') {
    if (lastTick && msg.tick - lastTick > 1) tickGaps += (msg.tick - lastTick - 1);
    lastTick = msg.tick;
    lastSnapT = msg.t;
    snapCount++;
    measure.recordSnapshot(msg);
  }
});
ws.on('error', function (err) { wsErrors++; console.log('ws error: ' + err.message); });

var renderTimer = setInterval(function () {
  var rt = Date.now() + serverOffset - RENDER_DELAY_MS;
  var catchUp = false;
  if (lastSnapT > 0) {
    var lag = lastSnapT - rt;
    if (lag > CATCH_UP_LAG_MS) { rt = lastSnapT - CATCH_UP_KEEP_MS; catchUp = true; }
  }
  measure.step(rt, Date.now(), { catchUp: catchUp });
  if (Date.now() >= endMs) finish();
}, 16);

function sendMove() {
  if (!ws || ws.readyState !== WebSocket.OPEN || myId === null) return;
  var ang = Math.random() * Math.PI * 2;
  var r = 1500 + Math.random() * 20500;
  var x = Math.max(0, Math.min(32000, 16000 + Math.cos(ang) * r));
  var y = Math.max(0, Math.min(32000, 16000 + Math.sin(ang) * r));
  ws.send(JSON.stringify({ type: 'moveto', x: Math.round(x), y: Math.round(y) }));
}
var moveTimer = setInterval(sendMove, 15000);
setTimeout(sendMove, 2000);

function finish() {
  clearInterval(renderTimer);
  clearInterval(moveTimer);
  var s = measure.summary();
  console.log('=== DIAG SNAP 60s ===');
  console.log('snapGate(player+bot): ' + s.snapGate + ' | snap tong: ' + s.snap +
    ' | bigGate: ' + s.bigGate + ' | datGate: ' + s.datGate);
  console.log('snaps nhan: ' + snapCount + ' | tickGaps: ' + tickGaps + ' | wsErr: ' + wsErrors);
  console.log('phan loai snap (kind/cls/hasE0/hasE1/segEq):');
  Object.keys(byKey).sort().forEach(function (k) { console.log('  ' + k + ': ' + byKey[k]); });
  console.log('log chi tiet: ' + logFile);
  logStream.end();
  try { ws.close(); } catch (e) {}
  setTimeout(function () { process.exit(0); }, 300);
}
