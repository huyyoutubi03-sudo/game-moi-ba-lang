/* server/snapshot.js — Dirty-flag snapshot (Đợt A).
 *
 * KHÔNG đổi wire format: cùng 1 entity, cùng 1 tick, cùng 1 client thì bản
 * snapshot gửi đi giống hệt trước/sau — chỉ đổi chỗ stringify (cache sig
 * 1 lần/tick thay vì mỗi client) + điều kiện gửi (dirty / chưa từng nhận).
 *
 * updateDirty(e): sau integrate() mỗi tick, so field snapshot (x, y, vx, vy
 * làm tròn 2 chữ số như snapEnt; state, hp làm tròn nguyên, maxHp, seg,
 * ring; Đợt B thêm nl (người chơi) + sect (người chơi/bot)) với tick trước
 * lưu ở e._prev — khác -> e._dirty = true, cập nhật e._prev, hủy cache e._sig;
 * giống -> e._dirty = false (giữ e._sig cũ).
 *
 * buildSnapshot(st, ...): gửi entity nếu isFull HOẶC e._dirty HOẶC client
 * chưa từng nhận entity đó (!st.last.has(id) — entity đi vào interest do
 * NGƯỜI CHƠI di chuyển, dù entity không đổi). sig lấy từ cache e._sig.
 * removed[] giữ nguyên như cũ.
 *
 * LƯU Ý: updateDirty phải chạy sau integrate() trong MỌI simStep, TRƯỚC
 * mọi lần buildSnapshot trong cùng tick — GM đổi entity giữa 2 tick (vd
 * set-mob) sẽ được updateDirty ở tick sau bắt lại, không mất snapshot.
 */
'use strict';

function snapEnt(e) {
  // Tối ưu Đợt B (drill tải: 53,15 KB/bản > trần 40 KB): tọa độ làm tròn
  // nguyên; quái thường bỏ name + vx/vy (client dựng tên từ mobType,
  // nội suy theo vị trí) — boss/người/bot giữ name, người/bot giữ vx/vy.
  var o = { id: e.id, kind: e.kind,
    x: Math.round(e.x), y: Math.round(e.y),
    state: e.state, hp: Math.round(e.combat.hp), maxHp: e.combat.maxHp,
    seg: e.seg, ring: e.ring };
  if (e.kind === 'mob') {
    o.mobType = e.mobType; o.lvl = e.lvl; o.boss = e.boss;
    if (e.boss) o.name = e.name;
  } else {
    o.name = e.name;
    o.vx = Math.round(e.vx); o.vy = Math.round(e.vy);
  }
  // Đợt B: người chơi/bot gửi thêm phái (client vẽ đúng sprite phái);
  // người chơi gửi thêm Nội lực (thanh MP nối thật, hồi 5/s).
  if (e.kind === 'player' || e.kind === 'bot') { o.sect = e.sect || null; }
  if (e.kind === 'player') { o.nl = Math.round(e.combat.nl || 0); o.nlMax = e.combat.nlMax || 0; }
  return o;
}

function updateDirty(e) {
  var p = e._prev;
  var rx = Math.round(e.x), ry = Math.round(e.y);
  var rvx = (e.kind === 'mob') ? 0 : Math.round(e.vx);
  var rvy = (e.kind === 'mob') ? 0 : Math.round(e.vy);
  var rhp = Math.round(e.combat.hp);
  var rnl = (e.kind === 'player') ? Math.round(e.combat.nl || 0) : 0;
  var rsect = (e.kind === 'player' || e.kind === 'bot') ? (e.sect || null) : null;
  if (!p || p.x !== rx || p.y !== ry || p.vx !== rvx || p.vy !== rvy ||
      p.state !== e.state || p.hp !== rhp || p.maxHp !== e.combat.maxHp ||
      p.seg !== e.seg || p.ring !== e.ring || p.nl !== rnl || p.sect !== rsect) {
    // Tối ưu 08/12/2026: sửa tại chỗ _prev, không cấp object mới mỗi tick.
    if (!p) p = e._prev = {};
    p.x = rx; p.y = ry; p.vx = rvx; p.vy = rvy; p.state = e.state; p.hp = rhp;
    p.maxHp = e.combat.maxHp; p.seg = e.seg; p.ring = e.ring; p.nl = rnl; p.sect = rsect;
    e._dirty = true;
    e._sig = null;
  } else {
    e._dirty = false;
  }
}

// Snapshot riêng cho 1 client. Tra null neu client chua join.
// grid (tùy chọn): spatial hash để chỉ quét entity trong interest thay vì
// toàn bộ 12.687 entity/client/tick (tối ưu 08/12/2026).
function buildSnapshot(st, entities, players, tick, nowMs, isFull, interestR2, grid) {
  var pl = players.get(st.ws);
  if (!pl) return null;
  var px = pl.x, py = pl.y;
  var list = [];
  var seen = new Set();
  var cands = grid ? grid.query(px, py, Math.sqrt(interestR2)) : null;
  function consider(e) {
    var dx = e.x - px, dy = e.y - py;
    if (dx * dx + dy * dy > interestR2) return;
    seen.add(e.id);
    if (isFull || e._dirty || !st.last.has(e.id)) {
      var ent = snapEnt(e);
      var sig = e._sig || (e._sig = JSON.stringify(ent));
      list.push(ent);
      st.last.set(e.id, sig);
    }
  }
  if (cands) { for (var i = 0; i < cands.length; i++) consider(cands[i]); }
  else entities.forEach(consider);
  var removed = [];
  st.last.forEach(function (_v, id) {
    if (!seen.has(id)) { removed.push(id); st.last.delete(id); }
  });
  var snap = { type: 'snapshot', t: nowMs, tick: tick, full: isFull, entities: list };
  if (removed.length) snap.removed = removed;
  return snap;
}

module.exports = { snapEnt: snapEnt, updateDirty: updateDirty, buildSnapshot: buildSnapshot };
