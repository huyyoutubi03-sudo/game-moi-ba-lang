/* server/spatial.js — Spatial hash lưới ô đều (Đợt A).
 *
 * cell = 512 (interest 2600 ≈ 5 ô, tầm săn bot 600 ≈ 1–2 ô; con số này là
 * mặc định, chỉnh theo đo). Rebuild 1 lần mỗi simStep. query(x, y, r) trả
 * entity trong hình vuông bao + lọc theo khoảng cách thật (tập trả về là
 * SIÊU TẬP của brute-force cùng tầm — kiểm tương đương 100% ở unit test).
 */
'use strict';

function createGrid(cellSize) {
  var cell = cellSize || 512;
  var buckets = new Map();
  function key(cx, cy) { return cx + ':' + cy; }
  return {
    cell: cell,
    clear: function () { buckets.clear(); },
    insert: function (e) {
      var k = key(Math.floor(e.x / cell), Math.floor(e.y / cell));
      var b = buckets.get(k);
      if (!b) { b = []; buckets.set(k, b); }
      b.push(e);
    },
    query: function (x, y, r) {
      var out = [];
      var x0 = Math.floor((x - r) / cell), x1 = Math.floor((x + r) / cell);
      var y0 = Math.floor((y - r) / cell), y1 = Math.floor((y + r) / cell);
      var r2 = r * r;
      for (var cx = x0; cx <= x1; cx++) {
        for (var cy = y0; cy <= y1; cy++) {
          var b = buckets.get(key(cx, cy));
          if (!b) continue;
          for (var i = 0; i < b.length; i++) {
            var e = b[i];
            var dx = e.x - x, dy = e.y - y;
            if (dx * dx + dy * dy <= r2) out.push(e);
          }
        }
      }
      return out;
    },
  };
}

module.exports = { createGrid: createGrid };
