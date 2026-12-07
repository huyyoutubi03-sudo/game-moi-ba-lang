/* tools/sim-cache-thrash.js — Mô phỏng cache ảnh của client.js.
 * Điều kiện đúng như ảnh Huy chụp: player (7359,9340), scale 0.25,
 * canvas 1920x900. Đếm số URL ảnh khác nhau mà draw() gọi loadImg mỗi
 * frame, mô phỏng 2 chính sách cache qua 12 frame:
 *  - CU (cũ): FIFO cap 500, xóa key cũ nhất (kể cả ảnh đang tải dở).
 *  - MOI (mới): LRU cap 1500, KHÔNG xóa ảnh đang tải dở, KHÔNG xóa ảnh
 *    dùng trong frame hiện tại; chỉ xóa ảnh ĐÃ tải xong + lâu nhất không
 *    dùng. Ảnh được coi là "tải xong" sau khi sống qua 1 biên frame
 *    (mô hình lạc quan nhưng đủ để chứng minh bất biến: ảnh đang tải
 *    không bao giờ bị xóa nên chắc chắn hoàn tất).
 * Chạy: node tools/sim-cache-thrash.js [camX camY scale cw ch]
 */
'use strict';
const fs = require('fs');
const d = JSON.parse(fs.readFileSync(__dirname + '/../public/map.json', 'utf8'));
const O = d.outer, T = d.town, W = d.wall;

const SCALE = parseFloat(process.argv[4] || '0.25'),
  CW = parseInt(process.argv[5] || '1920', 10), CH = parseInt(process.argv[6] || '900', 10);
const camX = parseFloat(process.argv[2] || '7359'), camY = parseFloat(process.argv[3] || '9340');
const vx0 = camX - CW / 2 / SCALE, vx1 = camX + CW / 2 / SCALE;
const vy0 = camY - CH / 2 / SCALE, vy1 = camY + CH / 2 / SCALE;
console.log('viewport world: x ' + vx0.toFixed(0) + '..' + vx1.toFixed(0) +
  ' y ' + vy0.toFixed(0) + '..' + vy1.toFixed(0) + ' (scale ' + SCALE + ', canvas ' + CW + 'x' + CH + ')');

// Thứ tự gọi loadImg đúng như client.js draw(): mini ngoài, mini thành,
// tiles ngoài, tiles thành, vật (theo key), cổng nhà.
function frameUrls() {
  const urls = [];
  urls.push(O.mini);
  urls.push(T.mini);
  const tx0 = Math.max(0, Math.floor(vx0 / O.tile) - 1);
  const tx1 = Math.min(O.cols - 1, Math.floor(vx1 / O.tile) + 1);
  const ty0 = Math.max(-4, Math.floor(vy0 / O.tile) - 1);
  const ty1 = Math.min(O.rows + 3, Math.floor(vy1 / O.tile) + 1);
  const outerTiles = [];
  for (let ty = ty0; ty <= ty1; ty++) {
    const sty = ty < 0 ? -ty - 1 : (ty >= O.rows ? 2 * O.rows - ty - 1 : ty);
    for (let tx = tx0; tx <= tx1; tx++) {
      const stx = tx >= O.cols - 1 ? O.cols - 2 : tx;
      outerTiles.push(O.dir + '/' + stx + '_' + sty + '.jpg');
    }
  }
  urls.push(...outerTiles);
  const ttx0 = Math.max(T.tx0, Math.floor((vx0 - T.ox) / T.tile) + T.tx0 - 1);
  const ttx1 = Math.min(T.tx0 + T.cols - 1, Math.floor((vx1 - T.ox) / T.tile) + T.tx0 + 1);
  const tty0 = Math.max(T.ty0, Math.floor((vy0 - T.oy) / T.tile) + T.ty0 - 1);
  const tty1 = Math.min(T.ty0 + T.rows - 1, Math.floor((vy1 - T.oy) / T.tile) + T.ty0 + 1);
  const skip = new Set((T.skipTiles || []).map(p => p[0] + ',' + p[1]));
  const townTiles = [];
  for (let tty = tty0; tty <= tty1; tty++)
    for (let ttx = ttx0; ttx <= ttx1; ttx++) {
      if (skip.has(ttx + ',' + tty)) continue;
      townTiles.push(T.dir + '/' + ttx + '_' + tty + '.jpg');
    }
  urls.push(...townTiles);
  const vis = [];
  for (const o of d.objects)
    if (!(o.x + o.w < vx0 || o.x > vx1 || o.y + o.h < vy0 || o.y > vy1)) vis.push(o);
  for (const o of d.townObjects)
    if (!(o.x + o.w < vx0 || o.x > vx1 || o.y + o.h < vy0 || o.y > vy1)) vis.push(o);
  vis.sort((a, b) => a.key - b.key);
  const objUrls = vis.map(o => (o.town ? T.dir : O.dir) + '/o/' + o.i + '.png');
  urls.push(...objUrls);
  urls.push(W.gateImg);
  return { urls, outerTiles: new Set(outerTiles).size, townTiles: new Set(townTiles).size,
    objPlace: vis.length, objDistinct: new Set(objUrls).size };
}

const f0 = frameUrls();
const distinct = new Set(f0.urls).size;
console.log('tiles ngoài (distinct): ' + f0.outerTiles);
console.log('tiles thành (distinct): ' + f0.townTiles);
console.log('vật trong khung nhìn: ' + f0.objPlace + ' lượt đặt, ' + f0.objDistinct + ' PNG khác nhau');
console.log('tổng URL khác nhau / frame: ' + distinct);
console.log('mini ngoài "' + O.mini + '" ở vị trí gọi số 1/' + f0.urls.length);

const FRAMES = 12;
function simOld() {
  const CAP = 500, cache = new Map(); // url -> frame tạo
  let recreated = 0; const inserts = [];
  for (let fr = 1; fr <= FRAMES; fr++) {
    let ins = 0;
    for (const u of f0.urls) {
      if (cache.has(u)) continue;
      if (cache.size >= CAP) { cache.delete(cache.keys().next().value); }
      cache.set(u, fr); ins++; recreated++;
    }
    inserts.push(ins);
  }
  let maxAge = 0;
  for (const born of cache.values()) maxAge = Math.max(maxAge, FRAMES - born + 1);
  return { label: 'CU (FIFO cap 500)', inserts, recreated,
    maxAge, miniInCache: cache.has(O.mini), size: cache.size };
}
function simNew() {
  const CAP = 1500, cache = new Map(); // url -> {born, done, lastUsed}
  let recreated = 0; const inserts = [];
  for (let fr = 1; fr <= FRAMES; fr++) {
    // Ảnh sống qua 1 biên frame thì coi là tải xong (done).
    for (const st of cache.values()) if (fr - st.born >= 1) st.done = true;
    let ins = 0;
    for (const u of f0.urls) {
      const st = cache.get(u);
      if (st) { st.lastUsed = fr; continue; }
      if (cache.size >= CAP) {
        let vk = null, vu = Infinity;
        for (const [k, c] of cache) {
          if (c.done && c.lastUsed < fr && c.lastUsed < vu) { vk = k; vu = c.lastUsed; }
        }
        if (vk !== null) cache.delete(vk);
      }
      cache.set(u, { born: fr, done: false, lastUsed: fr }); ins++; recreated++;
    }
    inserts.push(ins);
  }
  let maxAge = 0;
  for (const st of cache.values()) maxAge = Math.max(maxAge, FRAMES - st.born + 1);
  return { label: 'MOI (LRU cap 1500, bao ve dang-tai/dang-dung)', inserts, recreated,
    maxAge, miniInCache: cache.has(O.mini), size: cache.size };
}
for (const r of [simOld(), simNew()]) {
  console.log('--- ' + r.label + ' ---');
  console.log('  Image mới tạo lại / frame: ' + r.inserts.join(', '));
  console.log('  tổng lượt tạo Image trong ' + FRAMES + ' frame: ' + r.recreated +
    ' (trung bình ' + (r.recreated / FRAMES).toFixed(0) + '/frame)');
  console.log('  tuổi thọ tối đa của 1 Image trong cache: ' + r.maxAge + ' frame');
  console.log('  mini ngoài còn trong cache sau ' + FRAMES + ' frame? ' + r.miniInCache);
  console.log('  kích thước cache cuối: ' + r.size + ' (distinct cần: ' + distinct + ')');
}
console.log('KẾT LUẬN: cap 500 < ' + distinct + ' URL/frame => chính sách cũ xóa ảnh ' +
  'trước khi tải xong (tuổi tối đa 1 frame), không ảnh nào vẽ được; chính ' +
  'sách mới giữ đủ tập làm việc, ảnh tạo lại ~0/frame sau warmup.');
