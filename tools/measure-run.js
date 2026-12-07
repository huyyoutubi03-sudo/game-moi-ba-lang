/* tools/measure-run.js — Harness đo GĐ-0 (chạy bằng Node, không cần trình duyệt).
 *
 * Giả làm 1 client thật: kết nối WebSocket tới server, nhận snapshot 20 Hz,
 * chạy vòng render 60 fps bằng đúng module đo GD0Measure mà trình duyệt dùng
 * (public/measure.js), và cho nhân vật đo di chuyển bằng moveto mỗi 15 s.
 * Chạy 120 s rồi in kết quả + ghi tools/ket-qua-gd0.json. Thoát 0 nếu qua
 * cổng GĐ-0 (player+bot: nối khóa >= 95% hoặc 0 bước lớn, DAT = 0, snap = 0),
 * thoát 1 nếu không qua (không tự nới cổng).
 *
 * Dùng: node tools/measure-run.js [--seconds 120] [--url ws://localhost:8080]
 *        [--out tools/ket-qua-gd0.json]
 */
'use strict';
const fs = require('fs');
const path = require('path');
const WebSocket = require('ws');
const GD0Measure = require('../public/measure.js');

function arg(name, def) {
  var i = process.argv.indexOf('--' + name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : def;
}
var SECONDS = parseInt(arg('seconds', '120'), 10);
var URL = arg('url', 'ws://localhost:8080');
var OUT = arg('out', path.join(__dirname, 'ket-qua-gd0.json'));
var RENDER_DELAY_MS = 100;
var CATCH_UP_LAG_MS = 250;
var CATCH_UP_KEEP_MS = 120;

var measure = new GD0Measure({
  onEvent: function (ev) {
    fs.appendFileSync(path.join(__dirname, 'raw-v-log.jsonl'), JSON.stringify(ev) + '\n');
  },
});
var ws = null;
var myId = null;
var serverOffset = 0;
var lastSnapT = 0;
var lastTick = 0;
var snapCount = 0;
var tickGaps = 0;      // số lần tick nhảy > 1 (mất snapshot)
var wsErrors = 0;
var startMs = Date.now();
var endMs = startMs + SECONDS * 1000;
var moveTimer = null;
var renderTimer = null;
var progressTimer = null;

function log() {
  console.log.apply(console, ['[measure ' + ((Date.now() - startMs) / 1000).toFixed(0) + 's]'].concat([].slice.call(arguments)));
}

function finish() {
  clearInterval(renderTimer);
  clearInterval(moveTimer);
  clearInterval(progressTimer);
  var s = measure.summary();
  var report = {
    tool: 'measure-run.js/1',
    seconds: SECONDS,
    url: URL,
    finishedAt: new Date().toISOString(),
    server: { snapsReceived: snapCount, tickGaps: tickGaps, wsErrors: wsErrors, lastTick: lastTick },
    measure: s,
    gate: s.gate,
  };
  fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
  console.log('=== KET QUA DO GD-0 (' + SECONDS + 's) ===');
  console.log('rows (player+bot): ' + s.rowsGate + ' | rows tong: ' + s.rows);
  console.log('buoc lon (khoa, player+bot): ' + s.bigGate + ' | noi duoc: ' + s.joinedGate +
    ' | ti le noi: ' + (s.joinedRate === null ? '— (0 buoc lon)' : (s.joinedRate * 100).toFixed(2) + '%'));
  console.log('DAT (player+bot): ' + s.datGate + ' | snap (player+bot): ' + s.snapGate);
  console.log('buoc lon raw (khong chuoi yen, player+bot): ' + s.rawBigGate);
  console.log('starved: ' + s.starved + ' | catch-up rows: ' + s.catchUpRows +
    ' | ratio>1.3: ' + s.ratio.gt13 + ' / ' + s.ratio.n);
  console.log('disp (player+bot) p50/p90/p99/max: ' + s.dispGate.med + ' / ' + s.dispGate.p90 +
    ' / ' + s.dispGate.p99 + ' / ' + s.dispGate.max);
  console.log('phan ra khoa (player+bot): ' + JSON.stringify(s.byClassGate));
  console.log('mob: ' + JSON.stringify(s.perKind.mob));
  console.log('snaps: ' + snapCount + ' | tick gaps: ' + tickGaps + ' | ws errors: ' + wsErrors);
  console.log('GATE: ' + (s.gate.pass ? 'DAT' : 'KHONG DAT'));
  console.log('JSON: ' + OUT);
  try { ws.close(); } catch (e) {}
  process.exit(s.gate.pass ? 0 : 1);
}

ws = new WebSocket(URL);
ws.on('open', function () {
  ws.send(JSON.stringify({ type: 'join', name: 'DoKiem' }));
});
ws.on('message', function (raw) {
  var msg;
  try { msg = JSON.parse(raw.toString()); } catch (e) { return; }
  if (msg.type === 'welcome') {
    myId = msg.id;
    serverOffset = msg.serverTime - Date.now();
    log('joined as id=' + myId + ', offset=' + serverOffset + 'ms');
  } else if (msg.type === 'snapshot') {
    if (lastTick && msg.tick - lastTick > 1) tickGaps += (msg.tick - lastTick - 1);
    lastTick = msg.tick;
    lastSnapT = msg.t;
    snapCount++;
    measure.recordSnapshot(msg);
  }
});
ws.on('error', function (err) { wsErrors++; log('ws error: ' + err.message); });
ws.on('close', function () { log('ws closed'); });

// Vòng render 60 fps (mô phỏng rAF): nội suy + đo.
renderTimer = setInterval(function () {
  var rt = Date.now() + serverOffset - RENDER_DELAY_MS;
  var catchUp = false;
  if (lastSnapT > 0) {
    var lag = lastSnapT - rt;
    if (lag > CATCH_UP_LAG_MS) { rt = lastSnapT - CATCH_UP_KEEP_MS; catchUp = true; }
  }
  measure.step(rt, Date.now(), { catchUp: catchUp });
  if (Date.now() >= endMs) finish();
}, 16);

// Cho nhân vật đo di chuyển: moveto tới điểm ngẫu nhiên mỗi 15 s.
function sendMove() {
  if (!ws || ws.readyState !== WebSocket.OPEN || myId === null) return;
  var ang = Math.random() * Math.PI * 2;
  var r = 1500 + Math.random() * 20500; // quanh tam (16000,16000), toi ria map (V8)
  var x = Math.max(0, Math.min(32000, 16000 + Math.cos(ang) * r));
  var y = Math.max(0, Math.min(32000, 16000 + Math.sin(ang) * r));
  ws.send(JSON.stringify({ type: 'moveto', x: Math.round(x), y: Math.round(y) }));
}
moveTimer = setInterval(sendMove, 15000);
setTimeout(sendMove, 2000);

progressTimer = setInterval(function () {
  var s = measure.summary();
  log('rowsGate=' + s.rowsGate + ' big=' + s.bigGate + ' joined=' + s.joinedGate +
    ' dat=' + s.datGate + ' snap=' + s.snapGate + ' snaps=' + snapCount);
}, 10000);

setTimeout(function () {
  log('het ' + SECONDS + 's, ket thuc…');
}, SECONDS * 1000);
