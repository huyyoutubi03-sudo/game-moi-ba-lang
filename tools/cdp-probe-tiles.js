/* tools/cdp-probe-tiles.js — Tái hiện lỗi map không lên hình trên URL công khai.
 * Mở Render trong Chrome headless, sau ~60s lấy:
 *  - FPS/frameMs + tóm tắt đo từ window.__gd0
 *  - Mẫu pixel canvas: % pixel đúng màu fallback #5d7a52, số màu khác nhau
 *    (chứng minh đất xanh phẳng đồng nhất, tiles không vẽ)
 *  - performance resource entries: số lần fetch ảnh, URL bị fetch lặp nhiều nhất
 *    (chứng minh cache thrash: cùng 1 URL bị tải lại hàng chục lần)
 * Dùng: node tools/cdp-probe-tiles.js [--seconds 60]
 *        [--url https://game-moi-ba-lang.onrender.com/?tuong=bienkinh]
 *        [--out tools/ket-qua-cdp-tiles.json]
 * TUYỆT ĐỐI không dùng localhost (LNA chặn) — chỉ URL công khai.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const WebSocket = require('ws');

function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : def;
}
const SECONDS = parseInt(arg('seconds', '60'), 10);
const URL = arg('url', 'https://game-moi-ba-lang.onrender.com/?tuong=bienkinh');
const OUT = arg('out', path.join(__dirname, 'ket-qua-cdp-tiles.json'));
const CHROME = '/opt/meta-chromium/chrome';
const PORT = 9223;
const PROFILE = '/tmp/gd0-cdp-tiles-profile';
const POLICY_FILE = '/tmp/gd0-webgl-all-origins-tiles.txt';
const POLICY_SHA = '8097045f0459c96c4cdc76e3a1af4e0f43f640b4b59c43d6db35e3641c0264c6';
fs.writeFileSync(POLICY_FILE, 'hatch-webgl-all-origins-v1\n');

function httpJson(p) {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port: PORT, path: p }, res => {
      let buf = '';
      res.on('data', c => { buf += c; });
      res.on('end', () => { try { resolve(JSON.parse(buf)); } catch (e) { reject(e); } });
    });
    req.on('error', reject);
    req.setTimeout(5000, () => req.destroy(new Error('timeout')));
  });
}
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

const PROBE_PIXELS = `(function(){
  var c = document.getElementById('game');
  if (!c) return {error: 'no canvas'};
  var x = c.getContext('2d');
  var w = c.width, h = c.height;
  var counts = {}, total = 0, green = 0;
  var stepX = Math.max(1, Math.floor(w / 48)), stepY = Math.max(1, Math.floor(h / 27));
  for (var yy = 0; yy < h; yy += stepY) {
    for (var xx = 0; xx < w; xx += stepX) {
      var d = x.getImageData(xx, yy, 1, 1).data;
      var key = d[0] + ',' + d[1] + ',' + d[2];
      counts[key] = (counts[key] || 0) + 1;
      total++;
      if (d[0] === 0x5d && d[1] === 0x7a && d[2] === 0x52) green++;
    }
  }
  var top = Object.keys(counts).map(function(k){ return [k, counts[k]]; })
    .sort(function(a,b){ return b[1]-a[1]; }).slice(0, 8);
  return {w: w, h: h, total: total, distinctColors: Object.keys(counts).length,
    fallbackGreenPct: +(100*green/total).toFixed(1), topColors: top};
})()`;

const PROBE_DETAIL = `(function(){
  // Phân biệt tiles nét (chi tiết tần số cao) với mini mờ (mượt):
  // quét 1 hàng ngang qua vùng đất trống ngoài thành, đếm số lần màu đổi
  // giữa 2 pixel kề. Tiles thật: đổi màu liên tục; chỉ có mini: mượt, ít đổi.
  var c = document.getElementById('game');
  if (!c) return {error: 'no canvas'};
  var x = c.getContext('2d');
  var y = Math.floor(c.height * 0.85), changes = 0, prev = null, n = 0;
  for (var xx = 0; xx < c.width; xx += 1) {
    var d = x.getImageData(xx, y, 1, 1).data;
    var key = d[0] + ',' + d[1] + ',' + d[2];
    if (prev !== null && key !== prev) changes++;
    prev = key; n++;
  }
  return {rowY: y, samples: n, adjacentChanges: changes,
    changeRate: +(changes / Math.max(1, n - 1)).toFixed(3)};
})()`;

const PROBE_RES = `(function(){
  var es = performance.getEntriesByType('resource').filter(function(e){
    return /\\.(jpg|png)$/.test(e.name);
  });
  var byUrl = {};
  es.forEach(function(e){ byUrl[e.name] = (byUrl[e.name] || 0) + 1; });
  var rep = Object.keys(byUrl).map(function(u){ return [u.split('/').slice(-2).join('/'), byUrl[u]]; })
    .sort(function(a,b){ return b[1]-a[1]; }).slice(0, 10);
  var pending = es.filter(function(e){ return !e.responseEnd; }).length;
  function cat(u){
    if (/mini\\.jpg$/.test(u)) return 'mini';
    if (/\\/o\\//.test(u)) return 'object';
    if (/map37\\//.test(u)) return 'tileTown';
    return 'tileOuter';
  }
  var byCat = {};
  Object.keys(byUrl).forEach(function(u){
    var c = cat(u); byCat[c] = byCat[c] || {urls: 0, fetches: 0};
    byCat[c].urls++; byCat[c].fetches += byUrl[u];
  });
  var repeated = Object.keys(byUrl).filter(function(u){ return byUrl[u] > 1; }).length;
  return {imgFetches: es.length, distinctUrls: Object.keys(byUrl).length,
    maxRepeat: rep.length ? rep[0][1] : 0, topRepeated: rep, pending: pending,
    byCat: byCat, repeatedUrls: repeated};
})()`;

async function main() {
  console.log('[probe] launching chrome -> ' + URL);
  const chrome = spawn(CHROME, [
    '--headless=new', '--no-sandbox', '--disable-dev-shm-usage',
    '--use-angle=swiftshader-webgl',
    '--hatch-webgl-allowed-domains-file=' + POLICY_FILE,
    '--hatch-webgl-allowed-domains-sha256=' + POLICY_SHA,
    '--remote-debugging-port=' + PORT,
    '--proxy-server=http://127.0.0.1:18081',
    '--proxy-bypass-list=localhost,127.0.0.1',
    '--ignore-certificate-errors', // egress proxy MITM bằng Hatch Sandbox Egress CA (curl tin, Chrome NSS không) — chỉ dùng cho kiểm chứng trong VM
    '--window-size=1920,900',
    '--user-data-dir=' + PROFILE,
    URL,
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
  chrome.stderr.on('data', () => {});
  let up = false;
  for (let i = 0; i < 40; i++) {
    try { await httpJson('/json/version'); up = true; break; } catch (e) { await sleep(1000); }
  }
  if (!up) { console.error('[probe] DevTools khong len'); chrome.kill('SIGKILL'); process.exit(2); }
  const targets = await httpJson('/json/list');
  const page = targets.find(t => t.type === 'page' && t.url.indexOf('game-moi-ba-lang') >= 0)
    || targets.find(t => t.type === 'page');
  if (!page) { console.error('[probe] khong thay tab game'); chrome.kill('SIGKILL'); process.exit(2); }
  console.log('[probe] tab: ' + page.url);
  const cdp = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false });
  let msgId = 0;
  const pending = new Map();
  function send(method, params) {
    return new Promise((resolve, reject) => {
      const id = ++msgId;
      pending.set(id, { resolve, reject });
      cdp.send(JSON.stringify({ id, method, params: params || {} }));
      setTimeout(() => { if (pending.has(id)) { pending.delete(id); reject(new Error('cdp timeout ' + method)); } }, 15000);
    });
  }
  const errors = [];
  await new Promise((resolve, reject) => { cdp.on('open', resolve); cdp.on('error', reject); });
  cdp.on('message', raw => {
    let m; try { m = JSON.parse(raw.toString()); } catch (e) { return; }
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id); pending.delete(m.id);
      if (m.error) p.reject(new Error(m.error.message)); else p.resolve(m.result);
      return;
    }
    if (m.method === 'Runtime.exceptionThrown') {
      const ex = m.params.exceptionDetails;
      errors.push({ type: 'exception', text: (ex.exception && ex.exception.description) || ex.text || '' });
    } else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      errors.push({ type: 'console.error', text: m.params.args.map(a => a.value || a.description || a.type).join(' ').slice(0, 300) });
    }
  });
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Network.enable');
  // Nới buffer resource-timing (mặc định ~150-250 entry sẽ rơi mất bằng chứng
  // fetch lặp) + tải lại trang để script này áp dụng từ đầu.
  try {
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: 'try { performance.setResourceTimingBufferSize(10000); } catch (e) {}',
    });
    await send('Page.navigate', { url: URL });
  } catch (e) { console.log('[probe] addScript/navigate: ' + e.message); }

  async function ev(expr) {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true });
    if (r.exceptionDetails) return { error: (r.exceptionDetails.exception || {}).description || r.exceptionDetails.text };
    return r.result ? r.result.value : undefined;
  }

  // Đợi __gd0 xuất hiện (Render Free có thể spin down, lần mở đầu chậm).
  let gd0 = null;
  for (let i = 0; i < 18; i++) {
    const v = await ev('window.__gd0 ? "yes" : "no"');
    if (v === 'yes') { gd0 = true; break; }
    console.log('[probe] doi __gd0... ' + (i + 1) * 5 + 's, location=' + await ev('location.href'));
    await sleep(5000);
  }
  if (!gd0) { console.error('[probe] __gd0 khong xuat hien (trang khong tai?)'); }
  const t0 = Date.now();
  const samples = [];
  while (Date.now() - t0 < SECONDS * 1000) {
    await sleep(10000);
    const f = await ev('window.__gd0 ? JSON.stringify(window.__gd0.fps()) : "no"');
    console.log('[probe ' + Math.round((Date.now() - t0) / 1000) + 's] fps=' + f);
    samples.push({ t: Math.round((Date.now() - t0) / 1000), fps: f });
  }
  const pixels = await ev(PROBE_PIXELS);
  const detail = await ev(PROBE_DETAIL);
  const res = await ev(PROBE_RES);
  const measure = await ev('window.__gd0 ? JSON.stringify(window.__gd0.measure()) : "no"');
  let shotPath = null;
  try {
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    if (shot && shot.data) {
      shotPath = OUT.replace(/\.json$/, '.png');
      fs.writeFileSync(shotPath, Buffer.from(shot.data, 'base64'));
    }
  } catch (e) { console.log('[probe] screenshot: ' + e.message); }
  console.log('=== PIXEL ==='); console.log(JSON.stringify(pixels));
  console.log('=== DETAIL (tile net vs mini mo) ==='); console.log(JSON.stringify(detail));
  console.log('=== RESOURCE ==='); console.log(JSON.stringify(res));
  console.log('=== MEASURE ==='); console.log(typeof measure === 'string' ? measure.slice(0, 600) : measure);
  console.log('=== SCREENSHOT ==='); console.log(shotPath);
  const report = { tool: 'cdp-probe-tiles.js/1', url: URL, seconds: SECONDS,
    finishedAt: new Date().toISOString(), errors, samples, pixels, detail, res,
    screenshot: shotPath,
    lastMeasure: measure };
  fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
  console.log('JSON: ' + OUT);
  try { cdp.close(); } catch (e) {}
  try { chrome.kill('SIGKILL'); } catch (e) {}
  process.exit(errors.length === 0 ? 0 : 1);
}
main().catch(err => { console.error('[probe] FAILED: ' + (err && err.stack || err)); process.exit(2); });
