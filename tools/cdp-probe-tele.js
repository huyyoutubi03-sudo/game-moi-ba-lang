/* Probe tap trung: Xa phu tele co chay khong? Doc noi dung dialog sau khi bam
 * bac 1 (50-99) + vi tri nguoi choi theo thoi gian. Chi dung URL cong khai.
 * Dung: node tools/cdp-probe-tele.js [--url https://game-moi-ba-lang.onrender.com/?thanh=moi]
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
const PORT = 9226;
const PROFILE = '/tmp/gd0-cdp-tele-profile';
const POLICY_FILE = '/tmp/gd0-webgl-all-origins-tele.txt';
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
      errors.push((ex.exception && ex.exception.description) || ex.text || '');
    } else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      errors.push(m.params.args.map(a => a.value || a.description || a.type).join(' ').slice(0, 300));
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
  console.log('gd0:', gd0, 'player luc dau:', await ev('window.__gd0 ? JSON.stringify(window.__gd0.player()) : "no"'));
  const zones = await ev('window.__gd0 ? JSON.stringify(window.__gd0.zones()) : "no"');
  const z = JSON.parse(zones);
  const xpW = z.xaPhu.find(p => p.gate === 'W');
  console.log('Xa phu W:', JSON.stringify(xpW));
  await ev('window.__gd0.goto(' + xpW.x + ',' + xpW.y + ')');
  await sleep(1000);
  // Bam giua canvas (960,381 — canvas 1920x763, tam dung tam Xa phu) de mo doi thoai.
  // (Bam lech 57 don vi the gioi la truot vung bam Xa phu chi +-40.)
  await ev('window.__gd0.clickAt(960,381)');
  await sleep(800);
  console.log('dlg sau bam giua:', await ev('window.__gd0 ? JSON.stringify(window.__gd0.dlg()) : "no"'));
  // Dem nut bac trong dialog.
  console.log('nut bac:', await ev('(function(){ var bs = document.querySelectorAll("#xaBands button[data-band]"); var out = []; bs.forEach(function(b){ out.push(b.getAttribute("data-band") + (b.disabled ? ":khoa" : ":mo")); }); return JSON.stringify(out); })()'));
  // Bam bac 1 (50-99).
  console.log('bam bac 1 ->', await ev('(function(){ var b = document.querySelector("#xaBands button[data-band=\\"1\\"]"); if (!b) return "KHONG-THAY-NUT"; b.click(); return "clicked disabled=" + b.disabled; })()'));
  // Map 32k: V1 x[12084,19916] y[12724,19276]; thanh x[14905,17094] y[15270,16729].
  // Do thoi gian toi V1 (muc tieu <2s sau toi uu delta+interest).
  let arrivedAt = null;
  for (let i = 0; i < 8; i++) {
    await sleep(500);
    const pp = await ev('window.__gd0 ? JSON.stringify(window.__gd0.player()) : "no"');
    console.log('t+' + ((i + 1) * 0.5) + 's player:', pp,
      '| dlg:', await ev('window.__gd0 ? JSON.stringify(window.__gd0.dlg()) : "no"'));
    if (arrivedAt === null) {
      try {
        const tp = JSON.parse(pp);
        const inV1 = tp && tp.x >= 12084 && tp.x <= 19916 && tp.y >= 12724 && tp.y <= 19276;
        const outTown = tp && (tp.x < 14905 || tp.x > 17094 || tp.y < 15270 || tp.y > 16729);
        if (inV1 && outTown) arrivedAt = (i + 1) * 0.5;
      } catch (e) {}
    }
  }
  console.log('TELE: ' + (arrivedAt === null ? 'KHONG toi V1 trong 4s' : ('toi V1 sau ' + arrivedAt + 's' + (arrivedAt <= 2 ? ' (<2s DAT)' : ' (>2s CHAM)'))));
  console.log('console errors:', JSON.stringify(errors));
  try { cdp.close(); } catch (e) {}
  try { chrome.kill('SIGKILL'); } catch (e) {}
  process.exit(0);
}
main().catch(err => { console.error('FAILED: ' + (err && err.stack || err)); process.exit(2); });
