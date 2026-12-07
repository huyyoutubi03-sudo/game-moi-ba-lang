#!/usr/bin/env node
/* Kiem tra logic cat goc o den + duong da lat tren code THAT trong public/client.js.
 * Trich xuat nguyen van 3 ham (blackQMask, drawTileQuarters, stoneRoad) roi
 * chay voi ctx gia, khong chay toan bo game. Dung: node tools/test-quarter-clip.js
 */
'use strict';
const fs = require('fs');
const path = require('path');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'public', 'client.js'), 'utf8');

function extractFn(src, name) {
  const i = src.indexOf('function ' + name + '(');
  if (i < 0) throw new Error('khong thay ham ' + name);
  let j = src.indexOf('{', i);
  let depth = 0;
  for (let k = j; k < src.length; k++) {
    if (src[k] === '{') depth++;
    else if (src[k] === '}') { depth--; if (depth === 0) return src.slice(i, k + 1); }
  }
  throw new Error('khong dong duoc ham ' + name);
}

let failures = 0;
function check(cond, label) {
  console.log((cond ? 'PASS' : 'FAIL') + ' ' + label);
  if (!cond) failures++;
}

// --- blackQMask + drawTileQuarters (can ctx gia) ---
const ctx = {
  calls: [],
  _fill: '',
  set fillStyle(v) { this._fill = v; this.calls.push(['fillStyle', v]); },
  get fillStyle() { return this._fill; },
  fillRect(x, y, w, h) { this.calls.push(['fillRect', x, y, w, h, this._fill]); },
  drawImage(im, a, b, c, d, e, f, g, h) {
    if (arguments.length === 9) this.calls.push(['drawImage', a, b, c, d, e, f, g, h]);
    else this.calls.push(['drawImage', a, b, c, d]);
  },
};
const scope1 = { ctx };
const fn1 = new Function('ctx',
  extractFn(SRC, 'blackQMask') + '\n' +
  extractFn(SRC, 'drawTileQuarters') + '\n' +
  'return { blackQMask, drawTileQuarters };');
const lib = fn1(ctx);

// blackQMask
const L = [[16, 14, 4], [17, 8, 8], [26, 12, 14]];
check(lib.blackQMask(L, 16, 14) === 4, 'blackQMask (16,14)=4 (BL den)');
check(lib.blackQMask(L, 17, 8) === 8, 'blackQMask (17,8)=8 (BR den)');
check(lib.blackQMask(L, 26, 12) === 14, 'blackQMask (26,12)=14 (chi TL that)');
check(lib.blackQMask(L, 16, 15) === 0, 'blackQMask o khong co trong list = 0');
check(lib.blackQMask(null, 16, 14) === 0, 'blackQMask list null = 0');

// drawTileQuarters: anh 512x512 -> goc 256x256; o ve 145.92 -> goc 72.96
const fakeIm = { complete: true, naturalWidth: 512, naturalHeight: 512 };
ctx.calls = [];
lib.drawTileQuarters(fakeIm, 100, 200, 145.92, 145.92, 14);
let imgs = ctx.calls.filter(c => c[0] === 'drawImage');
check(imgs.length === 1, 'mask 14 chi ve 1 goc (TL that), duoc ' + imgs.length);
check(imgs.length === 1 && imgs[0][1] === 0 && imgs[0][2] === 0 && imgs[0][3] === 256 && imgs[0][4] === 256,
  'goc TL lay dung source (0,0,256,256)');
check(imgs.length === 1 && Math.abs(imgs[0][5] - 100) < 1e-9 && Math.abs(imgs[0][6] - 200) < 1e-9,
  'goc TL dat dung vi tri dich (100,200)');
ctx.calls = [];
lib.drawTileQuarters(fakeIm, 0, 0, 145.92, 145.92, 8); // chi BR den
imgs = ctx.calls.filter(c => c[0] === 'drawImage');
check(imgs.length === 3, 'mask 8 ve 3 goc, duoc ' + imgs.length);
check(imgs.every(c => !(c[1] === 256 && c[2] === 256)), 'khong ve goc BR den');
ctx.calls = [];
lib.drawTileQuarters({ complete: false, naturalWidth: 0 }, 0, 0, 100, 100, 14);
check(ctx.calls.length === 0, 'anh chua tai xong thi khong ve gi');

// --- stoneRoad (can X/Y/s/ctx gia) ---
const X = x => x, Y = y => y, s = 1;
const ctx2 = {
  calls: [],
  _fill: '',
  set fillStyle(v) { this._fill = v; this.calls.push(['fillStyle', v]); },
  get fillStyle() { return this._fill; },
  fillRect(x, y, w, h) { this.calls.push(['fillRect', +x.toFixed(2), +y.toFixed(2), +w.toFixed(2), +h.toFixed(2), this._fill]); },
};
const fn2 = new Function('ctx', 'X', 'Y', 's',
  extractFn(SRC, 'stoneRoad') + '\nreturn stoneRoad;');
const stoneRoad = fn2(ctx2, X, Y, s);
function runRoad(seed) {
  ctx2.calls = [];
  stoneRoad(100, 200, 420, 210, seed);
  return JSON.parse(JSON.stringify(ctx2.calls));
}
const r0a = runRoad(0), r0b = runRoad(0);
check(JSON.stringify(r0a) === JSON.stringify(r0b), 'stoneRoad xac dinh: goi 2 lan giong het nhau');
const r1 = runRoad(1);
check(JSON.stringify(r0a) !== JSON.stringify(r1), 'stoneRoad seed khac nhau thi van khac nhau');
const stones = r0a.filter(c => c[0] === 'fillRect' && c[5] !== '#6f6a5c');
check(stones.length > 40, 'duong 420x210 co ' + stones.length + ' vien da (>40)');
check(!r0a.some(c => c[5] === '#9a9a8a'), 'khong con mau xam phang #9a9a8a');
const tones = new Set(stones.map(c => c[5]));
check(tones.size > 10, 'da lat co ' + tones.size + ' tong mau khac nhau (>10)');
const xs = stones.map(c => c[1]), ys = stones.map(c => c[2]);
const xe = stones.map(c => c[1] + c[3]), ye = stones.map(c => c[2] + c[4]);
check(Math.min(...xs) >= 100 && Math.max(...xe) <= 100 + 420 + 0.01,
  'da lat khong tran ra ngoai hinh chu nhat duong (x ' + Math.min(...xs) + '..' + Math.max(...xe).toFixed(1) + ')');
check(Math.min(...ys) >= 200 && Math.max(...ye) <= 200 + 210 + 0.01,
  'da lat khong tran ra ngoai theo chieu doc (y ' + Math.min(...ys) + '..' + Math.max(...ye).toFixed(1) + ')');

console.log(failures === 0 ? 'TAT CA DAT' : 'CO ' + failures + ' LOI');
process.exit(failures === 0 ? 0 : 1);
