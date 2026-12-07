/* tools/measure-bw.js — Đo băng thông snapshot thực tế từ góc 1 client.
 *
 * Kết nối WebSocket, join, moveto mỗi 15 s như harness, đếm byte nhận được.
 * In: số snapshot, tổng byte, KB/bản trung bình, KB/s, số thực thể/bản
 * (trung bình/min/max), số bản full/delta (server mới gửi cờ `full`).
 * Server cũ (không có cờ full) đếm vào legacySnaps.
 *
 * Dùng: node tools/measure-bw.js [--seconds 30] [--url ws://localhost:8080]
 *        [--out tools/ket-qua-bw.json]
 */
'use strict';
const fs = require('fs');
const path = require('path');
const WebSocket = require('ws');

function arg(name, def) {
  var i = process.argv.indexOf('--' + name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : def;
}
var SECONDS = parseInt(arg('seconds', '30'), 10);
var URL = arg('url', 'ws://localhost:8080');
var OUT = arg('out', path.join(__dirname, 'ket-qua-bw.json'));

var startMs = Date.now();
var snaps = 0, bytes = 0, ents = 0, entMin = Infinity, entMax = 0;
var fullSnaps = 0, deltaSnaps = 0, legacySnaps = 0;
var removedTotal = 0;
var myId = null;
var ws = null;
var moveTimer = null;

function finish() {
  clearInterval(moveTimer);
  var secs = (Date.now() - startMs) / 1000;
  var rep = {
    tool: 'measure-bw.js/1',
    seconds: SECONDS, url: URL, finishedAt: new Date().toISOString(),
    snaps: snaps,
    bytesTotal: bytes,
    kbPerSnap: snaps ? +(bytes / snaps / 1024).toFixed(2) : null,
    kbPerSec: secs ? +(bytes / secs / 1024).toFixed(2) : null,
    mbPerSec: secs ? +(bytes / secs / 1024 / 1024).toFixed(3) : null,
    entsPerSnapAvg: snaps ? +(ents / snaps).toFixed(1) : null,
    entsPerSnapMin: entMin === Infinity ? null : entMin,
    entsPerSnapMax: entMax,
    fullSnaps: fullSnaps, deltaSnaps: deltaSnaps, legacySnaps: legacySnaps,
    removedTotal: removedTotal,
  };
  fs.writeFileSync(OUT, JSON.stringify(rep, null, 2));
  console.log('=== KET QUA BANG THONG (' + SECONDS + 's) ===');
  console.log('snapshots: ' + snaps + ' | full: ' + fullSnaps + ' | delta: ' + deltaSnaps + ' | legacy: ' + legacySnaps);
  console.log('KB/ban trung binh: ' + rep.kbPerSnap + ' | KB/s: ' + rep.kbPerSec + ' | MB/s: ' + rep.mbPerSec);
  console.log('thuc the/ban: tb ' + rep.entsPerSnapAvg + ' | min ' + rep.entsPerSnapMin + ' | max ' + rep.entsPerSnapMax);
  console.log('removed tong: ' + removedTotal);
  console.log('JSON: ' + OUT);
  try { ws.close(); } catch (e) {}
  process.exit(0);
}

ws = new WebSocket(URL);
ws.on('open', function () {
  ws.send(JSON.stringify({ type: 'join', name: 'DoBw' }));
});
ws.on('message', function (raw) {
  var msg;
  try { msg = JSON.parse(raw.toString()); } catch (e) { return; }
  if (msg.type === 'welcome') { myId = msg.id; return; }
  if (msg.type !== 'snapshot') return;
  snaps++;
  bytes += raw.length;
  var n = msg.entities ? msg.entities.length : 0;
  ents += n;
  if (n < entMin) entMin = n;
  if (n > entMax) entMax = n;
  if (msg.full === true) fullSnaps++;
  else if (msg.full === false) deltaSnaps++;
  else legacySnaps++;
  if (msg.removed) removedTotal += msg.removed.length;
});
ws.on('error', function (err) { console.error('ws error: ' + err.message); });
ws.on('close', function () { console.log('ws closed'); });

function sendMove() {
  if (!ws || ws.readyState !== WebSocket.OPEN || myId === null) return;
  var ang = Math.random() * Math.PI * 2;
  var r = 1500 + Math.random() * 20500;
  var x = Math.max(0, Math.min(32000, 16000 + Math.cos(ang) * r));
  var y = Math.max(0, Math.min(32000, 16000 + Math.sin(ang) * r));
  ws.send(JSON.stringify({ type: 'moveto', x: Math.round(x), y: Math.round(y) }));
}
moveTimer = setInterval(sendMove, 15000);
setTimeout(sendMove, 2000);
setTimeout(finish, SECONDS * 1000);
