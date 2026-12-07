/* tools/cdp-probe-map.js — Kiểm map 8 vòng + quái/boss + GM gate trên bản live.
 * Mở URL công khai trong Chrome headless, ~60s lấy:
 *  - FPS/frameMs + số đo measure từ window.__gd0 (TRƯỚC khi tele)
 *  - Mẫu pixel canvas: % pixel đúng màu fallback #5d7a52, số màu khác nhau
 *  - performance resource entries: số lần fetch ảnh, URL fetch lặp
 *  - /health: 3934 thực thể (3840 quái 480/vòng + 64 boss + 30 bot + 1 người);
 *    __gd0.mobs(): chỉ quái/boss TRONG TẦM NHÌN (interest 2600) — V1 ≥100,
 *    các vòng khác 0 (V2+ xa hơn 2600 từ tâm thành)
 *  - __gd0.rings(): 8 vòng, cấp 1–125 … 876–999; mobDataLoaded() = true
 *  - Hồi quy demo thành: zones() (12 nhà, 4 Xa phu, 8 vòng, 20 bậc, Ngự Cát)
 *  - Tele Xa phu cổng tây bậc 50–99 -> rơi đúng Vòng 1 (2 lần, đo thời gian
 *    tới: phải <2s sau tối ưu delta+interest)
 *  - Ảnh chụp góc nhìn người chơi: thành, V1, V3, V6, V8 (rìa biển), sau tele
 * Dùng: node tools/cdp-probe-map.js [--seconds 60]
 *        [--url https://game-moi-ba-lang.onrender.com/?thanh=moi]
 *        [--out tools/ket-qua-cdp-map.json]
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
const URL = arg('url', 'https://game-moi-ba-lang.onrender.com/?thanh=moi');
const OUT = arg('out', path.join(__dirname, 'ket-qua-cdp-map.json'));
const CHROME = '/opt/meta-chromium/chrome';
const PORT = 9225;
const PROFILE = '/tmp/gd0-cdp-map-profile';
const POLICY_FILE = '/tmp/gd0-webgl-all-origins-map.txt';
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
    if (/\\/art2\\//.test(u)) return 'art2'; // art moi (Huy lenh 00:36 08/12: bo tiles cu)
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
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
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
  const measureBefore = await ev('window.__gd0 ? JSON.stringify(window.__gd0.measure()) : "no"');
  const pixels = await ev(PROBE_PIXELS);
  const res = await ev(PROBE_RES);

  const checks = [];
  function check(name, ok, detail) {
    checks.push({ name, ok: !!ok, detail: detail || '' });
    console.log('[check] ' + (ok ? 'DAT ' : 'ROT ') + name + (detail ? ' — ' + detail : ''));
  }

  // --- Map: mobData, rings, mobs ---
  const mobDataLoaded = await ev('window.__gd0 ? window.__gd0.mobDataLoaded() : "no"');
  check('mobDataLoaded', mobDataLoaded === true, String(mobDataLoaded));
  const rings = await ev('window.__gd0 ? JSON.stringify(window.__gd0.rings()) : "no"');
  let rl = null;
  try { rl = JSON.parse(rings); } catch (e) {}
  check('rings 8 vong', rl && rl.length === 8, rings && rings.slice(0, 200));
  if (rl) {
    check('rings cap 1-125 ... 876-999', rl[0].lvlMin === 1 && rl[0].lvlMax === 125 && rl[7].lvlMin === 876 && rl[7].lvlMax === 999,
      'V1 ' + rl[0].lvlMin + '-' + rl[0].lvlMax + ', V8 ' + rl[7].lvlMin + '-' + rl[7].lvlMax);
    check('rings ten V1 Dong Co Xanh / V8 Vuc Hac Am', rl[0].name === 'Đồng Cỏ Xanh' && rl[7].name === 'Vực Hắc Ám',
      rl[0].name + ' / ' + rl[7].name);
  }
  // So tong chinh xac lay tu /health (may chu); __gd0.mobs() chi dem quai
  // TRONG TAM NHIN (interest 2600 quanh nguoi choi) — dung kiem interest.
  const health = await ev('fetch("/health").then(function(r){ return r.json(); }).then(JSON.stringify)');
  let hj = null;
  try { hj = JSON.parse(health); } catch (e) {}
  check('/health 12686 thuc the (12592 quai + 64 boss + 30 bot)', hj && hj.entities >= 12686, health && String(health).slice(0, 200));
  if (hj && hj.rings) {
    let okRings = true, detail = [];
    const want = [480, 792, 1104, 1416, 1732, 2044, 2356, 2668]; // mat do theo dien tich vanh
    for (let i = 0; i < 8; i++) {
      const b = hj.rings[i];
      detail.push('V' + (i + 1) + ':' + (b ? b.mobs + '/' + b.bosses : '?'));
      if (!b || b.mobs !== want[i] || b.bosses !== 8) okRings = false;
    }
    check('/health rings 480/792/1104/1416/1732/2044/2356/2668 quai + 8 boss moi vong', okRings, detail.join(' '));
  }
  const mobs = await ev('window.__gd0 ? JSON.stringify(window.__gd0.mobs()) : "no"');
  let mo = null;
  try { mo = JSON.parse(mobs); } catch (e) {}
  // Luu y: byRing[].mobs dem ca boss (kind='mob' gom boss). Nguoi choi dung
  // o thanh (tam 16000): interest 2600 chi thay V1 (V2 gan nhat cach tam
  // 3276); V1 thay ~180 con (480 quai tren vanh 48 trieu dv2, trong vong
  // tron 2600 tru thanh ~18 trieu dv2) — lay nguong rong >=100.
  check('mobs trong tam nhin: V1 >=100, V2-V8 = 0', mo && mo.byRing && mo.byRing[1] && mo.byRing[1].mobs >= 100 && mo.byRing[1].mobs <= 488 &&
    [2, 3, 4, 5, 6, 7, 8].every(function (k) { return !mo.byRing[k] || mo.byRing[k].mobs === 0; }),
    mobs && mobs.slice(0, 300));

  // --- Hồi quy demo thành: zones ---
  const zones = await ev('window.__gd0 ? JSON.stringify(window.__gd0.zones()) : "no"');
  let z = null;
  try { z = JSON.parse(zones); } catch (e) {}
  check('zones.thanhMoi', z && z.thanhMoi === true, zones && zones.slice(0, 120));
  if (z && z.thanhMoi) {
    check('zones.12 nha khu', z.houses && z.houses.length === 12, 'co ' + (z.houses || []).length);
    check('zones.4 Xa phu', z.xaPhu && z.xaPhu.length === 4, 'co ' + (z.xaPhu || []).length);
    check('zones.8 vong', z.rings && z.rings.length === 8, 'co ' + (z.rings || []).length);
    check('zones.20 bac', z.bands === 20, 'co ' + z.bands);
  }

  // --- Ảnh góc nhìn người chơi: thành, V1, V3, V6, V8 (rìa biển) ---
  const shots = {};
  async function gotoShot(x, y, name) {
    await ev('window.__gd0.goto(' + x + ',' + y + ')');
    await sleep(1500);
    shots[name] = await shot(name);
  }
  await gotoShot(16000, 16000, 'thanh');
  await gotoShot(18600, 18800, 'v1');
  await gotoShot(9400, 12000, 'v3');
  await gotoShot(4000, 16000, 'v6');
  await gotoShot(1600, 1600, 'v8');

  // --- Tele Xa phu cổng tây bậc 50–99 -> Vòng 1 (map 32k, 2 lan) ---
  // V1 moi: x[12084,19916] y[12724,19276]; thanh moi: x[14905,17094] y[15270,16729].
  // Sau toi uu delta+interest, tele phai toi trong <2s (truoc day tre 5-15s
  // do snapshot 3,6 MB/s lam nghe duong len) — do thoi gian toi bang poll 1s.
  const V1R = { x0: 12084, x1: 19916, y0: 12724, y1: 19276 };
  const TOWNR = { x0: 14905, x1: 17094, y0: 15270, y1: 16729 };
  function inV1OutTown(tp) {
    if (!tp) return false;
    return tp.x >= V1R.x0 && tp.x <= V1R.x1 && tp.y >= V1R.y0 && tp.y <= V1R.y1 &&
      (tp.x < TOWNR.x0 || tp.x > TOWNR.x1 || tp.y < TOWNR.y0 || tp.y > TOWNR.y1);
  }
  async function closeDlg() {
    await ev('(function(){ var b = document.getElementById("dlgClose"); if (b) b.click(); return true; })()');
    await sleep(300);
  }
  async function teleOnce(xpW) {
    await ev('window.__gd0.goto(' + xpW.x + ',' + xpW.y + ')');
    await sleep(800);
    await ev('(function(){ var c = document.getElementById("game"); var r = c.getBoundingClientRect(); c.dispatchEvent(new MouseEvent("click", {clientX: r.left + r.width/2, clientY: r.top + r.height/2, bubbles: true})); return true; })()');
    await sleep(600);
    const d = await ev('window.__gd0 ? JSON.stringify(window.__gd0.dlg()) : "no"');
    let dlg = null;
    try { dlg = JSON.parse(d); } catch (e) {}
    if (!dlg || !/^Xa phu/.test(dlg.title || '')) {
      return { ok: false, waitS: null, pos: null, dlgTitle: dlg ? dlg.title : String(d).slice(0, 80) };
    }
    await ev('(function(){ var b = document.querySelector("#xaBands button[data-band=\\"1\\"]"); if (b) b.click(); return true; })()');
    let p = '"no"', waitS = null;
    for (let w = 0; w < 12; w++) {
      await sleep(1000);
      p = await ev('window.__gd0 ? JSON.stringify(window.__gd0.player()) : "no"');
      let tp = null;
      try { tp = JSON.parse(p); } catch (e) {}
      if (inV1OutTown(tp)) { waitS = w + 1; break; }
    }
    let telePos = null;
    try { telePos = JSON.parse(p); } catch (e) {}
    await closeDlg();
    return { ok: inV1OutTown(telePos), waitS: waitS, pos: telePos, dlgTitle: dlg.title };
  }
  let teleOk = false, teleWaits = [];
  if (z && z.thanhMoi) {
    const xpW = z.xaPhu.find(p => p.gate === 'W');
    if (xpW) {
      const t1 = await teleOnce(xpW);
      check('Xa phu cong tay mo danh sach (lan 1)', /^Xa phu/.test(t1.dlgTitle || ''), t1.dlgTitle);
      check('Tele lan 1 bac 50-99 toi Vong 1', t1.ok, JSON.stringify(t1.pos) + ' sau ' + t1.waitS + 's');
      if (t1.waitS != null) teleWaits.push(t1.waitS);
      const t2 = await teleOnce(xpW);
      check('Xa phu cong tay mo danh sach (lan 2)', /^Xa phu/.test(t2.dlgTitle || ''), t2.dlgTitle);
      check('Tele lan 2 bac 50-99 toi Vong 1', t2.ok, JSON.stringify(t2.pos) + ' sau ' + t2.waitS + 's');
      if (t2.waitS != null) teleWaits.push(t2.waitS);
      teleOk = t1.ok && t2.ok;
      check('Tele toi trong <2s (ca 2 lan)', teleWaits.length === 2 && teleWaits.every(function (w) { return w <= 2; }), 'cho: ' + teleWaits.join('s, ') + 's');
    }
  }
  const measureAfter = await ev('window.__gd0 ? JSON.stringify(window.__gd0.measure()) : "no"');
  await ev('window.__gd0.unlockCam()');
  await sleep(2500);
  shots.tele = await shot('tele');

  const report = { tool: 'cdp-probe-map.js/1', url: URL, seconds: SECONDS,
    finishedAt: new Date().toISOString(), errors, samples, pixels, res,
    measureBefore, measureAfter, checks, shots };
  fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
  console.log('JSON: ' + OUT);
  console.log('=== CHECKS ==='); console.log(JSON.stringify(checks, null, 2));
  console.log('=== MEASURE TRUOC TELE ==='); console.log(measureBefore);
  console.log('=== MEASURE SAU TELE ==='); console.log(measureAfter);
  console.log('=== PIXEL ==='); console.log(JSON.stringify(pixels));
  console.log('=== RESOURCE ==='); console.log(JSON.stringify(res));
  const failed = checks.filter(c => !c.ok).length;
  console.log('[probe] checks ROT: ' + failed + '/' + checks.length + ', console errors: ' + errors.length);
  try { cdp.close(); } catch (e) {}
  try { chrome.kill('SIGKILL'); } catch (e) {}
  process.exit(errors.length === 0 && failed === 0 ? 0 : 1);
}
main().catch(err => { console.error('[probe] FAILED: ' + (err && err.stack || err)); process.exit(2); });
