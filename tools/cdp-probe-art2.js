/* tools/cdp-probe-art2.js — Kiểm cảnh art2 (?art=moi2) trên URL công khai.
 * Mở URL Render trong Chrome headless, sau ~60s lấy:
 *  - Lỗi console/exception (Cổng 3: 0 lỗi).
 *  - window.__gd0.art2(): cờ bật, atlas đã tải, 30 frame (tháp 10 tầng tượng trưng: pavilion 512x689).
 *  - Mẫu pixel canvas: % pixel đúng màu fallback cũ #5d7a52 (phải ~0%),
 *    số màu khác nhau (art2 có màu, không phải mảng phẳng).
 *  - performance resource entries: số lần fetch ảnh (.jpg/.png) — art2 dùng
 *    atlas base64 nên phải 0 fetch ảnh, 0 URL lặp.
 *  - FPS + tóm tắt đo từ window.__gd0 (harness cổng vẫn ĐẠT).
 *  - Tương tác: zones() (12 nhà, 4 Xa phu, 8 vòng, 20 bậc); city() (24 tháp,
 *    12 nhà, 8 cây đào, 4 Xa phu, tháp thí luyện); bấm 1 nhà khu
 *    (đối thoại đúng tên) + mở Xa phu 1 cổng (20 bậc) + bấm Tháp Thí Luyện
 *    (đối thoại Ải Thí Luyện).
 *  - 6 shot Cổng 1: tâm thành (tháp thí luyện), tường bắc, cổng nam + sói demo,
 *    nhà + cây đào, boss demo, cổng tây + shop Ngự Cát.
 * Dùng: node tools/cdp-probe-art2.js [--seconds 60]
 *        [--url https://game-moi-ba-lang.onrender.com/?art=moi2]
 *        [--out tools/ket-qua-cdp-art2.json]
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
const URL = arg('url', 'https://game-moi-ba-lang.onrender.com/?art=moi2');
const OUT = arg('out', path.join(__dirname, 'ket-qua-cdp-art2.json'));
const CHROME = '/opt/meta-chromium/chrome';
const PORT = 9225;
const PROFILE = '/tmp/gd0-cdp-art2-profile';
const POLICY_FILE = '/tmp/gd0-webgl-all-origins-art2.txt';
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
  var counts = {}, total = 0, greenOld = 0, grassV1 = 0;
  var stepX = Math.max(1, Math.floor(w / 48)), stepY = Math.max(1, Math.floor(h / 27));
  for (var yy = 0; yy < h; yy += stepY) {
    for (var xx = 0; xx < w; xx += stepX) {
      var d = x.getImageData(xx, yy, 1, 1).data;
      var key = d[0] + ',' + d[1] + ',' + d[2];
      counts[key] = (counts[key] || 0) + 1;
      total++;
      if (d[0] === 0x5d && d[1] === 0x7a && d[2] === 0x52) greenOld++;
      if (d[0] === 0x62 && d[1] === 0x69 && d[2] === 0x4b) grassV1++;
    }
  }
  var top = Object.keys(counts).map(function(k){ return [k, counts[k]]; })
    .sort(function(a,b){ return b[1]-a[1]; }).slice(0, 8);
  return {w: w, h: h, total: total, distinctColors: Object.keys(counts).length,
    fallbackOldGreenPct: +(100*greenOld/total).toFixed(1),
    grassV1Pct: +(100*grassV1/total).toFixed(1), topColors: top};
})()`;

const PROBE_RES = `(function(){
  var es = performance.getEntriesByType('resource').filter(function(e){
    return /\\.(jpg|png|js)$/.test(e.name);
  });
  var byUrl = {};
  es.forEach(function(e){ byUrl[e.name] = (byUrl[e.name] || 0) + 1; });
  var rep = Object.keys(byUrl).map(function(u){ return [u.split('/').slice(-2).join('/'), byUrl[u]]; })
    .sort(function(a,b){ return b[1]-a[1]; }).slice(0, 10);
  var imgEs = es.filter(function(e){ return /\\.(jpg|png)$/.test(e.name); });
  var repeated = Object.keys(byUrl).filter(function(u){ return byUrl[u] > 1; }).length;
  return {allFetches: es.length, imgFetches: imgEs.length,
    distinctUrls: Object.keys(byUrl).length,
    maxRepeat: rep.length ? rep[0][1] : 0, topRepeated: rep,
    repeatedUrls: repeated};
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
    '--ignore-certificate-errors',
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
      setTimeout(() => { if (pending.has(id)) { pending.delete(id); reject(new Error('cdp timeout ' + method)); } }, 20000);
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
  async function shot(name) {
    try {
      const s = await send('Page.captureScreenshot', { format: 'png' });
      if (s && s.data) {
        const p = OUT.replace(/\.json$/, '-' + name + '.png');
        fs.writeFileSync(p, Buffer.from(s.data, 'base64'));
        console.log('[probe] screenshot: ' + p);
        return p;
      }
    } catch (e) { console.log('[probe] screenshot ' + name + ': ' + e.message); }
    return null;
  }

  // Đợi __gd0 + art2 ready (Render Free có thể spin down, lần mở đầu chậm).
  let gd0 = null, art2 = null;
  for (let i = 0; i < 18; i++) {
    const v = await ev('window.__gd0 ? JSON.stringify(window.__gd0.art2()) : "no"');
    if (v && v !== 'no') {
      try { art2 = JSON.parse(v); } catch (e) {}
      if (art2 && art2.ready) { gd0 = true; break; }
    }
    console.log('[probe] doi art2 ready... ' + (i + 1) * 5 + 's, art2=' + v + ', location=' + await ev('location.href'));
    await sleep(5000);
  }
  if (!gd0) { console.error('[probe] art2 khong ready: ' + JSON.stringify(art2)); }

  // --- 60s lấy FPS + lỗi console ---
  const t0 = Date.now();
  const samples = [];
  while (Date.now() - t0 < SECONDS * 1000) {
    await sleep(10000);
    const f = await ev('window.__gd0 ? JSON.stringify(window.__gd0.fps()) : "no"');
    console.log('[probe ' + Math.round((Date.now() - t0) / 1000) + 's] fps=' + f);
    samples.push({ t: Math.round((Date.now() - t0) / 1000), fps: f });
  }
  const art2Final = await ev('window.__gd0 ? JSON.stringify(window.__gd0.art2()) : "no"');
  const measureBefore = await ev('window.__gd0 ? JSON.stringify(window.__gd0.measure()) : "no"');
  const pixels = await ev(PROBE_PIXELS);
  const res = await ev(PROBE_RES);

  // --- 6 shot Cổng 1 ---
  const shots = {};
  async function gotoShot(name, x, y, waitMs) {
    await ev('window.__gd0.goto(' + x + ',' + y + ')');
    await sleep(waitMs || 1000);
    shots[name] = await shot(name);
  }
  await gotoShot('1-tam-thanh', 16000, 16000);
  await gotoShot('2-tuong-bac', 16000, 15480);
  await gotoShot('3-cong-nam-soi', 16000, 17400);
  await gotoShot('4-nha-cay', 15550, 15450);
  await gotoShot('5-boss', 17200, 17600);
  await gotoShot('6-tay-ngu-cat', 14600, 16000, 1500);

  // --- Tương tác nhanh: zones + 1 nhà + 1 Xa phu ---
  const checks = [];
  function check(name, ok, detail) {
    checks.push({ name, ok: !!ok, detail: detail || '' });
    console.log('[check] ' + (ok ? 'DAT ' : 'ROT ') + name + (detail ? ' — ' + detail : ''));
  }
  check('art2.flag', art2 && art2.flag === true, JSON.stringify(art2));
  check('art2.ready', art2 && art2.ready === true, JSON.stringify(art2));
  check('art2.30 frames', art2 && art2.frames === 30, art2 ? String(art2.frames) : '');
  check('console 0 loi', errors.length === 0, errors.length + ' loi');
  check('pixel xanh cu ~0%', pixels && pixels.fallbackOldGreenPct <= 1, pixels ? String(pixels.fallbackOldGreenPct) + '%' : '');
  check('0 fetch anh', res && res.imgFetches === 0, res ? String(res.imgFetches) : '');
  check('0 URL lap', res && res.repeatedUrls === 0, res ? String(res.repeatedUrls) : '');
  const zones = await ev('window.__gd0 ? JSON.stringify(window.__gd0.zones()) : "no"');
  let z = null;
  try { z = JSON.parse(zones); } catch (e) { z = null; }
  check('zones.12 nha khu', z && z.houses && z.houses.length === 12, 'co ' + (z && z.houses ? z.houses.length : 0));
  check('zones.4 Xa phu', z && z.xaPhu && z.xaPhu.length === 4, 'co ' + (z && z.xaPhu ? z.xaPhu.length : 0));
  check('zones.8 vong', z && z.rings && z.rings.length === 8, 'co ' + (z && z.rings ? z.rings.length : 0));
  check('zones.20 bac', z && z.bands === 20, 'co ' + (z ? z.bands : 0));
  const city = await ev('window.__gd0 ? JSON.stringify(window.__gd0.city()) : "no"');
  let ct = null;
  try { ct = JSON.parse(city); } catch (e) { ct = null; }
  check('thanh.24 thap', ct && ct.towers === 24, 'co ' + (ct ? ct.towers : 0));
  check('thanh.12 nha', ct && ct.houses === 12, 'co ' + (ct ? ct.houses : 0));
  check('thanh.8 cay dao', ct && ct.trees === 8, 'co ' + (ct ? ct.trees : 0));
  check('thanh.4 Xa phu', ct && ct.xaPhu === 4, 'co ' + (ct ? ct.xaPhu : 0));
  check('thanh.thap thi luyen', ct && ct.pavilion === 'Ải Thí Luyện', ct ? ct.pavilion : '');
  async function closeDlg() {
    await ev('(function(){ var b = document.getElementById("dlgClose"); if (b) b.click(); return true; })()');
    await sleep(300);
  }
  async function clickCenter() {
    const r = await ev('(function(){ var c = document.getElementById("game"); return JSON.stringify({w: c.width, h: c.height}); })()');
    let w = 1920, h = 900;
    try { const o = JSON.parse(r); w = o.w; h = o.h; } catch (e) {}
    await ev('window.__gd0.clickAt(' + Math.round(w / 2) + ',' + Math.round(h / 2) + ')');
    await sleep(600);
    return await ev('window.__gd0 ? JSON.stringify(window.__gd0.dlg()) : "no"');
  }
  if (z && z.houses && z.houses.length) {
    const h0 = z.houses[0];
    await ev('window.__gd0.goto(' + h0.x + ',' + h0.y + ')');
    await sleep(800);
    const d = await clickCenter();
    let dlg = null;
    try { dlg = JSON.parse(d); } catch (e) {}
    check('nha dau mo doi thoai', dlg && dlg.title === h0.name, dlg ? dlg.title : String(d).slice(0, 80));
    await closeDlg();
    const xp0 = z.xaPhu[0];
    await ev('window.__gd0.goto(' + xp0.x + ',' + xp0.y + ')');
    await sleep(800);
    const d2 = await clickCenter();
    let dlg2 = null;
    try { dlg2 = JSON.parse(d2); } catch (e) {}
    check('Xa phu mo danh sach', dlg2 && /^Xa phu/.test(dlg2.title || ''), dlg2 ? dlg2.title : String(d2).slice(0, 80));
    if (dlg2) {
      const bandInfo = await ev('(function(){ var bs = document.querySelectorAll("#xaBands button[data-band]"); var en = 0, dis = 0; bs.forEach(function(b){ if (b.disabled) dis++; else en++; }); return JSON.stringify({total: bs.length, enabled: en, disabled: dis}); })()');
      let bi = null;
      try { bi = JSON.parse(bandInfo); } catch (e) {}
      check('Xa phu 20 bac (2 mo/18 khoa)', bi && bi.total === 20 && bi.enabled === 2 && bi.disabled === 18, bandInfo);
    }
    await closeDlg();
  }
  // Tháp Thí Luyện: bấm vào tháp giữa quảng trường mở đối thoại Ải Thí Luyện.
  await ev('window.__gd0.goto(16000,16000)');
  await sleep(800);
  const d3 = await clickCenter();
  let dlg3 = null;
  try { dlg3 = JSON.parse(d3); } catch (e) {}
  check('thap mo Ai Thi Luyen', dlg3 && /^Ải Thí Luyện/.test(dlg3.title || ''), dlg3 ? dlg3.title : String(d3).slice(0, 80));
  await closeDlg();
  await ev('window.__gd0.unlockCam()');
  const report = { tool: 'cdp-probe-art2.js/1', url: URL, seconds: SECONDS,
    finishedAt: new Date().toISOString(), errors, samples, pixels, res,
    art2: art2Final, measureBefore, checks, shots };
  fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
  console.log('JSON: ' + OUT);
  console.log('=== CHECKS ===');
  console.log(JSON.stringify(checks, null, 2));
  console.log('=== ART2 ==='); console.log(art2Final);
  console.log('=== PIXEL ==='); console.log(JSON.stringify(pixels));
  console.log('=== RESOURCE ==='); console.log(JSON.stringify(res));
  const failed = checks.filter(c => !c.ok).length;
  console.log('[probe] checks ROT: ' + failed + '/' + checks.length + ', console errors: ' + errors.length);
  try { cdp.close(); } catch (e) {}
  try { chrome.kill('SIGKILL'); } catch (e) {}
  process.exit(errors.length === 0 && failed === 0 ? 0 : 1);
}
main().catch(err => { console.error('[probe] FAILED: ' + (err && err.stack || err)); process.exit(2); });
