/* tools/cdp-probe-thanh-moi.js — Kiểm demo thành Ba Lăng mới (?thanh=moi).
 * Mở URL công khai trong Chrome headless, sau ~60s lấy:
 *  - FPS/frameMs + tóm tắt đo từ window.__gd0 (lấy TRƯỚC khi bấm tele —
 *    tele tạo 1 bước nhảy disp>40 nên snapGate+1 NẾU đo sau tele)
 *  - Mẫu pixel canvas: % pixel đúng màu fallback #5d7a52, số màu khác nhau
 *  - performance resource entries: số lần fetch ảnh, URL bị fetch lặp nhiều nhất
 *  - Tương tác qua __gd0: zones() (12 nhà, 4 Xa phu, Ngự Cát, lầu, 8 vòng,
 *    20 bậc); bấm thử TỪNG nhà khu (đối thoại đúng tên), Xa phu 4 cổng
 *    (mở danh sách 20 bậc, 2 bậc mở / 18 bậc khóa ở cấp demo 1), chọn bậc
 *    50–99 rồi kiểm vị trí người chơi đổi tới Vòng 1; Ngự Cát (Tiêu Kíp Tán
 *    50.000); lầu (điểm nhấn). Ảnh chụp trước + sau tele.
 * Dùng: node tools/cdp-probe-thanh-moi.js [--seconds 60]
 *        [--url https://game-moi-ba-lang.onrender.com/?thanh=moi]
 *        [--out tools/ket-qua-cdp-thanh-moi.json]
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
const OUT = arg('out', path.join(__dirname, 'ket-qua-cdp-thanh-moi.json'));
const CHROME = '/opt/meta-chromium/chrome';
const PORT = 9224;
const PROFILE = '/tmp/gd0-cdp-thanhmoi-profile';
const POLICY_FILE = '/tmp/gd0-webgl-all-origins-thanhmoi.txt';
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

  // Đợi __gd0 xuất hiện (Render Free có thể spin down, lần mở đầu chậm).
  let gd0 = null;
  for (let i = 0; i < 18; i++) {
    const v = await ev('window.__gd0 ? "yes" : "no"');
    if (v === 'yes') { gd0 = true; break; }
    console.log('[probe] doi __gd0... ' + (i + 1) * 5 + 's, location=' + await ev('location.href'));
    await sleep(5000);
  }
  if (!gd0) { console.error('[probe] __gd0 khong xuat hien (trang khong tai?)'); }

  // --- 60s lấy FPS (chưa bấm tele) ---
  const t0 = Date.now();
  const samples = [];
  while (Date.now() - t0 < SECONDS * 1000) {
    await sleep(10000);
    const f = await ev('window.__gd0 ? JSON.stringify(window.__gd0.fps()) : "no"');
    console.log('[probe ' + Math.round((Date.now() - t0) / 1000) + 's] fps=' + f);
    samples.push({ t: Math.round((Date.now() - t0) / 1000), fps: f });
  }
  // Số đo cổng TRƯỚC khi tele (tele tạo 1 snap nên phải lấy trước).
  const measureBefore = await ev('window.__gd0 ? JSON.stringify(window.__gd0.measure()) : "no"');
  const pixels = await ev(PROBE_PIXELS);
  const res = await ev(PROBE_RES);
  // Ảnh chính: camera khóa đúng tâm thành (16000,16000) để thấy trọn quảng
  // trường + lầu + nhà 2 bên (không để người chơi spawn lệch làm lệch khung).
  await ev('window.__gd0.goto(16000,16000)');
  await sleep(1000);
  const shotTown = await shot('thanh');
  // Ảnh tường thành: camera ở phía bắc thành để thấy tường + tháp canh
  // san sát + pháo trên mỗi tháp + cổng bắc (Huy 23:26 07/12/2026).
  await ev('window.__gd0.goto(16000,15480)');
  await sleep(1000);
  const shotWall = await shot('tuong-bac');

  // --- Tương tác: zones + bấm từng nhà / Xa phu / Ngự Cát / lầu ---
  const checks = [];
  function check(name, ok, detail) {
    checks.push({ name, ok: !!ok, detail: detail || '' });
    console.log('[check] ' + (ok ? 'DAT ' : 'ROT ') + name + (detail ? ' — ' + detail : ''));
  }
  const zones = await ev('window.__gd0 ? JSON.stringify(window.__gd0.zones()) : "no"');
  let z = null;
  try { z = JSON.parse(zones); } catch (e) { z = null; }
  check('zones.thanhMoi', z && z.thanhMoi === true, zones && zones.slice(0, 120));
  if (z && z.thanhMoi) {
    check('zones.12 nha khu', z.houses && z.houses.length === 12, 'co ' + (z.houses || []).length);
    check('zones.4 Xa phu', z.xaPhu && z.xaPhu.length === 4, 'co ' + (z.xaPhu || []).length);
    check('zones.8 vong', z.rings && z.rings.length === 8, 'co ' + (z.rings || []).length);
    check('zones.20 bac', z.bands === 20, 'co ' + z.bands);
    check('zones.Ngu Cat', !!z.nguCat && z.nguCat.name === 'Shop Ngự Cát', z.nguCat && z.nguCat.name);
  }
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
  async function gotoXY(x, y) {
    await ev('window.__gd0.goto(' + x + ',' + y + ')');
    await sleep(800);
  }
  if (z && z.thanhMoi) {
    // Từng nhà khu: goto tâm nhà -> bấm giữa màn hình -> đối thoại đúng tên.
    for (const h of z.houses) {
      await gotoXY(h.x, h.y);
      const d = await clickCenter();
      let dlg = null;
      try { dlg = JSON.parse(d); } catch (e) {}
      check('nha: ' + h.name, dlg && dlg.title === h.name, dlg ? dlg.title : String(d).slice(0, 80));
      await closeDlg();
    }
    // Ngự Cát ngoài cổng tây: đúng tên + có giá Tiêu Kíp Tán 50.000.
    await gotoXY(z.nguCat.x, z.nguCat.y);
    const dNC = await clickCenter();
    let dlgNC = null;
    try { dlgNC = JSON.parse(dNC); } catch (e) {}
    check('Ngu Cat mo doi thoai', dlgNC && dlgNC.title === 'Shop Ngự Cát', dlgNC ? dlgNC.title : String(dNC).slice(0, 80));
    check('Ngu Cat gia 50.000', dlgNC && /50\.000/.test(dlgNC.body || ''), dlgNC ? (dlgNC.body || '').slice(0, 120) : '');
    await closeDlg();
    // Lầu điểm nhấn giữa quảng trường.
    await gotoXY(z.pavilion.x, z.pavilion.y);
    const dPV = await clickCenter();
    let dlgPV = null;
    try { dlgPV = JSON.parse(dPV); } catch (e) {}
    check('Lau Ba Lang mo doi thoai', dlgPV && dlgPV.title === 'Lầu Ba Lăng', dlgPV ? dlgPV.title : String(dPV).slice(0, 80));
    await closeDlg();
    // Xa phu 4 cổng: mở danh sách 20 bậc, 2 bậc mở / 18 bậc khóa (cấp demo 1).
    let teleOk = false, telePos = null;
    for (const xp of z.xaPhu) {
      await gotoXY(xp.x, xp.y);
      const d = await clickCenter();
      let dlg = null;
      try { dlg = JSON.parse(d); } catch (e) {}
      const isXP = dlg && /^Xa phu/.test(dlg.title || '');
      check('Xa phu cong ' + xp.gate + ' mo danh sach', isXP, dlg ? dlg.title : String(d).slice(0, 80));
      if (isXP) {
        const bandInfo = await ev('(function(){ var bs = document.querySelectorAll("#xaBands button[data-band]"); var en = 0, dis = 0; bs.forEach(function(b){ if (b.disabled) dis++; else en++; }); return JSON.stringify({total: bs.length, enabled: en, disabled: dis}); })()');
        let bi = null;
        try { bi = JSON.parse(bandInfo); } catch (e) {}
        check('Xa phu cong ' + xp.gate + ' 20 bac (2 mo/18 khoa)', bi && bi.total === 20 && bi.enabled === 2 && bi.disabled === 18,
          bandInfo);
        // Chỉ tele 1 lần (cổng tây, bậc 50–99) để kiểm tele thật.
        if (xp.gate === 'W') {
          await ev('(function(){ var b = document.querySelector("#xaBands button[data-band=\\"1\\"]"); if (b) b.click(); return true; })()');
          await sleep(1500);
          const p = await ev('window.__gd0 ? JSON.stringify(window.__gd0.player()) : "no"');
          try { telePos = JSON.parse(p); } catch (e) { telePos = null; }
          // Vòng 1 (map 32k): x 12084–19916, y 12724–19276, NGOÀI thành (14905–17094 x 15270–16729).
          const inV1 = telePos && telePos.x >= 12084 && telePos.x <= 19916 && telePos.y >= 12724 && telePos.y <= 19276;
          const outTown = telePos && (telePos.x < 14905 || telePos.x > 17094 || telePos.y < 15270 || telePos.y > 16729);
          teleOk = !!(inV1 && outTown);
          check('Tele bac 50-99 toi Vong 1', teleOk, p);
          await closeDlg();
        } else {
          await closeDlg();
        }
      }
    }
    // Số đo SAU tele (ghi riêng: snapGate dự kiến +1 do bước nhảy tele).
    const measureAfter = await ev('window.__gd0 ? JSON.stringify(window.__gd0.measure()) : "no"');
    // Mở khóa camera để nó theo người chơi tới điểm tele rồi mới chụp.
    await ev('window.__gd0.unlockCam()');
    await sleep(2500);
    const shotTele = await shot('tele');
    const report = { tool: 'cdp-probe-thanh-moi.js/1', url: URL, seconds: SECONDS,
      finishedAt: new Date().toISOString(), errors, samples, pixels, res,
      measureBefore, measureAfter, checks,
      screenshotTown: shotTown, screenshotWall: shotWall, screenshotTele: shotTele };
    fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
    console.log('JSON: ' + OUT);
    console.log('=== CHECKS ===');
    console.log(JSON.stringify(checks, null, 2));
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
  // Không có zones (trang lỗi): vẫn ghi báo cáo rồi thoát 1.
  const report = { tool: 'cdp-probe-thanh-moi.js/1', url: URL, seconds: SECONDS,
    finishedAt: new Date().toISOString(), errors, samples, pixels, res,
    measureBefore, checks, screenshotTown: shotTown, screenshotWall: shotWall };
  fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
  console.log('JSON: ' + OUT);
  try { cdp.close(); } catch (e) {}
  try { chrome.kill('SIGKILL'); } catch (e) {}
  process.exit(1);
}
main().catch(err => { console.error('[probe] FAILED: ' + (err && err.stack || err)); process.exit(2); });
