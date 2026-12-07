/* Tele thu lai: bam bac 1 ba lan (cach 5s), theo doi 30s. Neu tele toi duoc
 * thi la tre/mat tin tren duong test (egress proxy), khong phai loi game.
 * Chi dung URL cong khai.
 */
'use strict';
const fs = require('fs');
const http = require('http');
const { spawn } = require('child_process');
const WebSocket = require('ws');
function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : def;
}
const URL = arg('url', 'https://game-moi-ba-lang.onrender.com/?thanh=moi');
const CHROME = '/opt/meta-chromium/chrome';
const PORT = 9230;
const PROFILE = '/tmp/gd0-cdp-retry-profile';
const POLICY_FILE = '/tmp/gd0-webgl-all-origins-retry.txt';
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
async function main() {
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
  if (!up) { console.error('DevTools khong len'); chrome.kill('SIGKILL'); process.exit(2); }
  const targets = await httpJson('/json/list');
  const page = targets.find(t => t.type === 'page' && t.url.indexOf('game-moi-ba-lang') >= 0)
    || targets.find(t => t.type === 'page');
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
  await new Promise((resolve, reject) => { cdp.on('open', resolve); cdp.on('error', reject); });
  cdp.on('message', raw => {
    let m; try { m = JSON.parse(raw.toString()); } catch (e) { return; }
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id); pending.delete(m.id);
      if (m.error) p.reject(new Error(m.error.message)); else p.resolve(m.result);
    }
  });
  await send('Runtime.enable');
  await send('Page.enable');
  async function ev(expr) {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true });
    if (r.exceptionDetails) return { error: (r.exceptionDetails.exception || {}).description || r.exceptionDetails.text };
    return r.result ? r.result.value : undefined;
  }
  let gd0 = false;
  for (let i = 0; i < 18; i++) {
    if ((await ev('window.__gd0 ? "yes" : "no"')) === 'yes') { gd0 = true; break; }
    await sleep(5000);
  }
  console.log('gd0:', gd0);
  async function player() {
    const p = await ev('window.__gd0 ? JSON.stringify(window.__gd0.player()) : "no"');
    try { return JSON.parse(p); } catch (e) { return null; }
  }
  async function openXa() {
    const zones = await ev('window.__gd0 ? JSON.stringify(window.__gd0.zones()) : "no"');
    const z = JSON.parse(zones);
    const xpW = z.xaPhu.find(p => p.gate === 'W');
    await ev('window.__gd0.goto(' + xpW.x + ',' + xpW.y + ')');
    await sleep(1000);
    await ev('window.__gd0.clickAt(960,381)');
    await sleep(800);
    return await ev('window.__gd0 ? JSON.stringify(window.__gd0.dlg()) : "no"');
  }
  console.log('mo Xa phu:', await openXa());
  console.log('player truoc:', JSON.stringify(await player()));
  let landed = false;
  for (let attempt = 1; attempt <= 3 && !landed; attempt++) {
    console.log('--- lan bam ' + attempt + ' ---');
    console.log('bam bac 1 ->', await ev('(function(){ var b = document.querySelector("#xaBands button[data-band=\\"1\\"]"); if (!b) return "KHONG-THAY-NUT (dialog dong roi?)"; b.click(); return "clicked"; })()'));
    console.log('dlg:', await ev('window.__gd0 ? JSON.stringify(window.__gd0.dlg()) : "no"'));
    for (let i = 0; i < 10; i++) {
      await sleep(1000);
      const p = await player();
      console.log('  t+' + (i + 1) + 's:', JSON.stringify(p));
      // Tele thanh cong = nguoi choi roi khoi thanh (x<14905 hoac x>17094 hoac y<15270 hoac y>16729) va vao V1 (map 32k).
      if (p && p.x >= 12084 && p.x <= 19916 && p.y >= 12724 && p.y <= 19276 &&
          (p.x < 14905 || p.x > 17094 || p.y < 15270 || p.y > 16729)) { landed = true; break; }
    }
    if (!landed && attempt < 3) {
      // Mo lai dialog Xa phu (dialog xac nhan da thay the danh sach bac).
      await ev('(function(){ var b = document.getElementById("dlgClose"); if (b) b.click(); return true; })()');
      await sleep(500);
      console.log('mo lai Xa phu:', await openXa());
    }
  }
  console.log(landed ? 'TELE-LIVE-OK (sau thu lai)' : 'TELE-LIVE-FAIL (3 lan, 30s)');
  try { cdp.close(); } catch (e) {}
  try { chrome.kill('SIGKILL'); } catch (e) {}
  process.exit(landed ? 0 : 1);
}
main().catch(err => { console.error('FAILED: ' + (err && err.stack || err)); process.exit(2); });
