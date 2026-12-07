/* tools/cdp-probe.js — Chẩn đoán nhanh: trang game có tải được trong Chrome headless không?
 * Mở 1 tab mới qua CDP, bật Network/Page/Runtime, điều hướng tới URL, báo
 * location.href thực, readyState, độ dài DOM, lỗi network, exception.
 * Dùng: node tools/cdp-probe.js [url]
 */
'use strict';
const fs = require('fs');
const http = require('http');
const { spawn } = require('child_process');
const WebSocket = require('ws');

var URL = process.argv[2] || 'http://localhost:8080/';
var CHROME = '/opt/meta-chromium/chrome';
var PORT = 9223;
var POLICY_FILE = '/tmp/gd0-webgl-all-origins.txt';
var POLICY_SHA = '8097045f0459c96c4cdc76e3a1af4e0f43f640b4b59c43d6db35e3641c0264c6';
fs.writeFileSync(POLICY_FILE, 'hatch-webgl-all-origins-v1\n');

function httpJson(pathname, method) {
  return new Promise(function (resolve, reject) {
    var req = http.request({ host: '127.0.0.1', port: PORT, path: pathname, method: method || 'GET' }, function (res) {
      var buf = '';
      res.on('data', function (c) { buf += c; });
      res.on('end', function () { try { resolve(JSON.parse(buf)); } catch (e) { resolve(buf); } });
    });
    req.on('error', reject);
    req.setTimeout(5000, function () { req.destroy(new Error('timeout')); });
    req.end();
  });
}
function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

async function main() {
  var chrome = spawn(CHROME, [
    '--headless=new', '--no-sandbox', '--disable-dev-shm-usage',
    '--use-angle=swiftshader-webgl',
    '--hatch-webgl-allowed-domains-file=' + POLICY_FILE,
    '--hatch-webgl-allowed-domains-sha256=' + POLICY_SHA,
    '--remote-debugging-port=' + PORT,
    '--user-data-dir=/tmp/gd0-chrome-probe',
    'about:blank',
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
  chrome.stderr.on('data', function () {});

  var up = false;
  for (var i = 0; i < 30; i++) {
    try { await httpJson('/json/version'); up = true; break; } catch (e) { await sleep(1000); }
  }
  if (!up) { console.log('PROBE: DevTools khong len'); process.exit(2); }

  // Tạo tab mới qua DevTools HTTP (tránh Page.navigate từ about:blank).
  var target = await httpJson('/json/new?' + encodeURIComponent(URL), 'PUT');
  console.log('PROBE: target url=' + (target && target.url) + ' id=' + (target && target.id));
  if (!target || !target.webSocketDebuggerUrl) { console.log('PROBE: khong tao duoc tab'); process.exit(2); }

  var cdp = new WebSocket(target.webSocketDebuggerUrl, { perMessageDeflate: false });
  var msgId = 0;
  var pending = new Map();
  var events = [];
  function send(method, params) {
    return new Promise(function (resolve, reject) {
      var id = ++msgId;
      pending.set(id, { resolve: resolve, reject: reject });
      cdp.send(JSON.stringify({ id: id, method: method, params: params || {} }));
      setTimeout(function () { if (pending.has(id)) { pending.delete(id); reject(new Error('timeout ' + method)); } }, 10000);
    });
  }
  await new Promise(function (resolve, reject) { cdp.on('open', resolve); cdp.on('error', reject); });
  cdp.on('message', function (raw) {
    var m;
    try { m = JSON.parse(raw.toString()); } catch (e) { return; }
    if (m.id && pending.has(m.id)) {
      var p = pending.get(m.id); pending.delete(m.id);
      if (m.error) p.reject(new Error(m.error.message)); else p.resolve(m.result);
      return;
    }
    if (m.method === 'Network.loadingFailed') events.push('loadingFailed: ' + (m.params.errorText || '') + ' ' + (m.params.type || ''));
    if (m.method === 'Network.responseReceived') events.push('response: ' + m.params.response.status + ' ' + m.params.response.url);
    if (m.method === 'Runtime.exceptionThrown') events.push('exception: ' + JSON.stringify(m.params.exceptionDetails).slice(0, 300));
    if (m.method === 'Page.loadEventFired') events.push('loadEventFired');
  });
  await send('Runtime.enable');
  await send('Network.enable');
  await send('Page.enable');
  await sleep(8000);
  var r = await send('Runtime.evaluate', { expression: 'JSON.stringify({href: location.href, ready: document.readyState, title: document.title, domLen: document.documentElement.outerHTML.length, hasGD0: typeof window.__gd0, hasMeasure: typeof GD0Measure})', returnByValue: true });
  console.log('PROBE eval: ' + (r.result && r.result.value));
  console.log('PROBE events:');
  events.forEach(function (e) { console.log('  - ' + e); });
  cdp.close();
  chrome.kill('SIGKILL');
  process.exit(0);
}
main().catch(function (err) { console.error('PROBE FAILED: ' + err.message); process.exit(2); });
