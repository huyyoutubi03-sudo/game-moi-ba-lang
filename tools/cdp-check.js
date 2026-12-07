/* tools/cdp-check.js — Kiểm tra trình duyệt thật (headless Chrome qua CDP).
 *
 * Mở trang game trong Chrome headless, thu lỗi console/exception trong
 * ~135 giây + lấy mẫu FPS và tóm tắt đo từ window.__gd0. Không dùng
 * thư viện CDP ngoài — chỉ dùng `ws` (đã có) + http của Node.
 * Chrome: /opt/meta-chromium/chrome, cần cờ WebGL policy v13 (xem AGENTS.md).
 *
 * Dùng: node tools/cdp-check.js [--seconds 135] [--url http://localhost:8080/]
 *        [--out tools/ket-qua-cdp.json]
 * Thoát 0 nếu 0 lỗi console; thoát 1 nếu có lỗi (ghi rõ lỗi).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawn, execSync } = require('child_process');
const WebSocket = require('ws');

function arg(name, def) {
  var i = process.argv.indexOf('--' + name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : def;
}
var SECONDS = parseInt(arg('seconds', '135'), 10);
var URL = arg('url', 'http://localhost:8080/');
var OUT = arg('out', path.join(__dirname, 'ket-qua-cdp.json'));
var CHROME = '/opt/meta-chromium/chrome';
var PORT = 9222;

var POLICY_FILE = '/tmp/gd0-webgl-all-origins.txt';
var POLICY_SHA = '8097045f0459c96c4cdc76e3a1af4e0f43f640b4b59c43d6db35e3641c0264c6';
fs.writeFileSync(POLICY_FILE, 'hatch-webgl-all-origins-v1\n');

function httpJson(pathname) {
  return new Promise(function (resolve, reject) {
    var req = http.get({ host: '127.0.0.1', port: PORT, path: pathname }, function (res) {
      var buf = '';
      res.on('data', function (c) { buf += c; });
      res.on('end', function () {
        try { resolve(JSON.parse(buf)); } catch (e) { reject(e); }
      });
    });
    req.on('error', reject);
    req.setTimeout(3000, function () { req.destroy(new Error('timeout')); });
  });
}
function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

var errors = [];
var fpsSamples = [];
var measureSamples = [];
var chrome = null;

async function main() {
  console.log('[cdp] launching chrome...');
  chrome = spawn(CHROME, [
    '--headless=new',
    '--no-sandbox', '--disable-dev-shm-usage',
    '--use-angle=swiftshader-webgl',
    '--hatch-webgl-allowed-domains-file=' + POLICY_FILE,
    '--hatch-webgl-allowed-domains-sha256=' + POLICY_SHA,
    '--remote-debugging-port=' + PORT,
    '--user-data-dir=/tmp/gd0-chrome-profile',
    URL,
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
  chrome.stdout.on('data', function () {});
  chrome.stderr.on('data', function () {});

  // Đợi DevTools lên.
  var up = false;
  for (var i = 0; i < 30; i++) {
    try { await httpJson('/json/version'); up = true; break; }
    catch (e) { await sleep(1000); }
  }
  if (!up) { console.error('[cdp] DevTools khong len sau 30s'); process.exit(2); }

  var targets = await httpJson('/json/list');
  var page = targets.find(function (t) { return t.type === 'page' && t.url.indexOf('localhost:8080') >= 0; })
    || targets.find(function (t) { return t.type === 'page'; });
  if (!page) { console.error('[cdp] khong tim thay tab game'); process.exit(2); }
  console.log('[cdp] tab: ' + page.url);

  var cdp = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false });
  var msgId = 0;
  var pending = new Map();
  function send(method, params) {
    return new Promise(function (resolve, reject) {
      var id = ++msgId;
      pending.set(id, { resolve: resolve, reject: reject });
      cdp.send(JSON.stringify({ id: id, method: method, params: params || {} }));
      setTimeout(function () {
        if (pending.has(id)) { pending.delete(id); reject(new Error('cdp timeout ' + method)); }
      }, 10000);
    });
  }
  await new Promise(function (resolve, reject) {
    cdp.on('open', resolve);
    cdp.on('error', reject);
  });
  cdp.on('message', function (raw) {
    var m;
    try { m = JSON.parse(raw.toString()); } catch (e) { return; }
    if (m.id && pending.has(m.id)) {
      var p = pending.get(m.id); pending.delete(m.id);
      if (m.error) p.reject(new Error(m.error.message)); else p.resolve(m.result);
      return;
    }
    if (m.method === 'Runtime.exceptionThrown') {
      var ex = m.params.exceptionDetails;
      errors.push({ type: 'exception', text: (ex.exception && ex.exception.description) || ex.text || JSON.stringify(ex).slice(0, 500) });
    } else if (m.method === 'Runtime.consoleAPICalled') {
      if (m.params.type === 'error') {
        errors.push({ type: 'console.error', text: m.params.args.map(function (a) { return a.value || a.description || a.type; }).join(' ').slice(0, 500) });
      }
    } else if (m.method === 'Log.entryAdded') {
      if (m.params.entry.level === 'error') {
        errors.push({ type: 'log.error', text: (m.params.entry.text || '') + ' ' + (m.params.entry.url || '') });
      }
    }
  });
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Page.enable');

  var t0 = Date.now();
  console.log('[cdp] theo doi ' + SECONDS + 's...');
  while (Date.now() - t0 < SECONDS * 1000) {
    await sleep(10000);
    try {
      var r = await send('Runtime.evaluate', {
        expression: 'window.__gd0 ? JSON.stringify({fps: window.__gd0.fps(), m: window.__gd0.measure(), url: location.href}) : "no-__gd0"',
        returnByValue: true,
      });
      var v = r.result && r.result.value;
      if (v && v !== 'no-__gd0') {
        var o = JSON.parse(v);
        fpsSamples.push({ t: Math.round((Date.now() - t0) / 1000), fps: o.fps.fps, frameMs: o.fps.frameMs, err: o.fps.err });
        measureSamples.push({ t: Math.round((Date.now() - t0) / 1000), m: o.m });
        console.log('[cdp ' + Math.round((Date.now() - t0) / 1000) + 's] url=' + o.url +
          ' fps=' + o.fps.fps + ' frameMs=' + o.fps.frameMs +
          ' big=' + o.m.bigGate + ' dat=' + o.m.datGate + ' snap=' + o.m.snapGate +
          ' gate=' + (o.m.gate.pass ? 'DAT' : 'CHUA') + ' err=' + o.fps.err);
      } else {
        console.log('[cdp] __gd0 chua co (trang chua tai xong?): ' + v);
      }
    } catch (e) {
      console.log('[cdp] evaluate loi: ' + e.message);
    }
  }

  var report = {
    tool: 'cdp-check.js/1', seconds: SECONDS, url: URL,
    finishedAt: new Date().toISOString(),
    errors: errors, fpsSamples: fpsSamples,
    lastMeasure: measureSamples.length ? measureSamples[measureSamples.length - 1].m : null,
  };
  fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
  console.log('=== KET QUA CDP ===');
  console.log('loi console/exception: ' + errors.length);
  errors.forEach(function (e) { console.log('  - [' + e.type + '] ' + e.text); });
  if (fpsSamples.length) {
    var f = fpsSamples.map(function (s) { return s.fps; });
    var avg = f.reduce(function (a, b) { return a + b; }, 0) / f.length;
    console.log('fps trung binh: ' + avg.toFixed(1) + ' (mau: ' + f.join(', ') + ')');
  }
  console.log('JSON: ' + OUT);
  try { cdp.close(); } catch (e) {}
  try { chrome.kill('SIGKILL'); } catch (e) {}
  process.exit(errors.length === 0 ? 0 : 1);
}

main().catch(function (err) {
  console.error('[cdp] FAILED: ' + (err && err.stack || err));
  try { if (chrome) chrome.kill('SIGKILL'); } catch (e) {}
  process.exit(2);
});
