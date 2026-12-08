/* server/collision.js — Va chạm tường thành (Đợt A, pure, unit-test được).
 *
 * Hình học thành thống nhất (1 nguồn duy nhất): rect tường = rings[0].inner
 * trong map.json (x0:13600, y0:14200, x1:18400, y1:17800 — MỞ RỘNG THÀNH
 * 1000 NGƯỜI 08/12/2026, cũ 14905.6/15270.4/17094.4/16729.6), dày 90,
 * cổng rộng 420 ở trung điểm mỗi cạnh. Tường = 8 đoạn AABB (mỗi cạnh 2 đoạn,
 * trừ khoảng trống cổng). Entity là điểm (bán kính 0 ở Đợt A — đơn giản hoá
 * ghi rõ; bán kính thực thể tính sau ở Đợt B nếu cần).
 * - resolveMove: thử X rồi Y (không resolve cùng lúc để khỏi kẹt góc) ->
 *   trượt dọc tường thay vì dính.
 * - pushOut: thực thể đã nằm trong tường thì đẩy ra theo trục xuyên ít nhất.
 * - steerTarget: đích ở phía bên kia tường thì đi qua cổng gần nhất; tới
 *   trong ~60 của cổng thì đi thẳng tới đích thật.
 */
'use strict';

var WALL_THICK = 90;
var GATE_SIZE = 420;
var FALLBACK_RECT = { x0: 13600, y0: 14200, x1: 18400, y1: 17800 }; // MO RONG THANH 1000 08/12/2026

function createWall(rect) {
  rect = rect || FALLBACK_RECT;
  var cx = (rect.x0 + rect.x1) / 2, cy = (rect.y0 + rect.y1) / 2;
  var h = WALL_THICK / 2, g = GATE_SIZE / 2;
  var segments = [
    // Bắc/Nam: kéo dài x tới [x0-h, x1+h] để PHỦ KÍN góc ngoài (nếu chỉ tới
    // x0/x1 thì góc ngoài hở 1 notch 45x45, thực thể đi chéo sẽ lọt qua).
    // Bắc: y ~ y0, 2 đoạn trừ [cx-g, cx+g]
    { x0: rect.x0 - h, y0: rect.y0 - h, x1: cx - g, y1: rect.y0 + h },
    { x0: cx + g, y0: rect.y0 - h, x1: rect.x1 + h, y1: rect.y0 + h },
    // Nam: y ~ y1
    { x0: rect.x0 - h, y0: rect.y1 - h, x1: cx - g, y1: rect.y1 + h },
    { x0: cx + g, y0: rect.y1 - h, x1: rect.x1 + h, y1: rect.y1 + h },
    // Tây: x ~ x0
    { x0: rect.x0 - h, y0: rect.y0, x1: rect.x0 + h, y1: cy - g },
    { x0: rect.x0 - h, y0: cy + g, x1: rect.x0 + h, y1: rect.y1 },
    // Đông: x ~ x1
    { x0: rect.x1 - h, y0: rect.y0, x1: rect.x1 + h, y1: cy - g },
    { x0: rect.x1 - h, y0: cy + g, x1: rect.x1 + h, y1: rect.y1 },
  ];
  var gates = [
    { name: 'N', x: cx, y: rect.y0 },
    { name: 'S', x: cx, y: rect.y1 },
    { name: 'W', x: rect.x0, y: cy },
    { name: 'E', x: rect.x1, y: cy },
  ];
  return { rect: rect, thick: WALL_THICK, gate: GATE_SIZE,
    segments: segments, gates: gates, cx: cx, cy: cy };
}

function inRect(x, y, r) { return x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1; }

function pointInWall(wall, x, y) {
  for (var i = 0; i < wall.segments.length; i++) {
    var s = wall.segments[i];
    if (x >= s.x0 && x <= s.x1 && y >= s.y0 && y <= s.y1) return true;
  }
  return false;
}

// Điểm nằm trong thành, co vào 50 mỗi phía (điểm kiểm retreat/heal — thay
// cho "cách tâm <= TOWN.r x 0,8" cũ: điểm cách tâm 1200 có thể nằm ngoài
// tường, bot kẹt ở tường mãi không tới được điểm retreat).
function inTownRect(wall, x, y, margin) {
  var m = margin == null ? 50 : margin;
  var r = wall.rect;
  return x >= r.x0 + m && x <= r.x1 - m && y >= r.y0 + m && y <= r.y1 - m;
}

// Đẩy điểm đã nằm trong tường ra ngoài theo trục xuyên ít nhất.
function pushOut(wall, x, y) {
  for (var i = 0; i < wall.segments.length; i++) {
    var s = wall.segments[i];
    if (x >= s.x0 && x <= s.x1 && y >= s.y0 && y <= s.y1) {
      var dl = x - s.x0, dr = s.x1 - x, dt = y - s.y0, db = s.y1 - y;
      var min = Math.min(dl, dr, dt, db);
      if (min === dl) x = s.x0 - 0.01;
      else if (min === dr) x = s.x1 + 0.01;
      else if (min === dt) y = s.y0 - 0.01;
      else y = s.y1 + 0.01;
      return { x: x, y: y, pushed: true };
    }
  }
  return { x: x, y: y, pushed: false };
}

// Resolve từng trục (X rồi Y): thử X trước, nếu điểm mới trong tường thì
// giữ x cũ (vx = 0 theo trục đó); rồi thử Y tương tự.
function resolveMove(wall, oldX, oldY, newX, newY) {
  var x = newX, y = newY, hitX = false, hitY = false;
  var po = pushOut(wall, oldX, oldY); // điểm cũ đã trong tường: đẩy ra trước
  oldX = po.x; oldY = po.y;
  if (pointInWall(wall, newX, oldY)) { x = oldX; hitX = true; }
  if (pointInWall(wall, x, newY)) { y = oldY; hitY = true; }
  return { x: x, y: y, hitX: hitX, hitY: hitY, wasInside: po.pushed };
}

function nearestGate(wall, x, y) {
  var best = null, bestD = Infinity;
  for (var i = 0; i < wall.gates.length; i++) {
    var g = wall.gates[i];
    var dx = x - g.x, dy = y - g.y, d = dx * dx + dy * dy;
    if (d < bestD) { bestD = d; best = g; }
  }
  return best;
}

// Đích hiệu dụng khi đi từ (ex,ey) tới (tx,ty): một đầu trong rect, một
// đầu ngoài (đường thẳng phải cắt tường) thì đi qua cổng gần nhất; tới
// trong ~60 của cổng thì đi thẳng tới đích thật.
function steerTarget(wall, ex, ey, tx, ty) {
  var inE = inRect(ex, ey, wall.rect), inT = inRect(tx, ty, wall.rect);
  if (inE === inT) return { x: tx, y: ty };
  var g = nearestGate(wall, ex, ey);
  var dx = ex - g.x, dy = ey - g.y;
  if (dx * dx + dy * dy < 60 * 60) return { x: tx, y: ty };
  return { x: g.x, y: g.y };
}

module.exports = {
  createWall: createWall, pointInWall: pointInWall, inRect: inRect,
  inTownRect: inTownRect, pushOut: pushOut, resolveMove: resolveMove,
  nearestGate: nearestGate, steerTarget: steerTarget,
  WALL_THICK: WALL_THICK, GATE_SIZE: GATE_SIZE, FALLBACK_RECT: FALLBACK_RECT,
};
