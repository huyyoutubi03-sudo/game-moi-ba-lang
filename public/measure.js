/* GD0Measure — module đo lường chuyển động cho GĐ-0 game mới Ba Lăng.
 *
 * Port logic phân loại bước lớn từ BẢNG KHÓA P-0β (Đợt 0b vòng 6, khóa
 * 14:49 ngày 06/12/2026) sang kiến trúc mới. KHÔNG copy code game cũ:
 * mọi logic dưới đây viết mới, chỉ giữ lại ĐỊNH NGHĨA của bảng khóa.
 *
 * Ánh xạ khái niệm cũ -> mới:
 * - "dòng cal"  = 1 khung render của 1 thực thể (1 row / entity / frame).
 * - "đoạn" (segment) = khoảng nội suy giữa 2 snapshot liên tiếp của cùng
 *   1 thực thể. segMoi = khung đầu tiên nội suy cặp snapshot mới.
 *   shift = số biên snapshot vượt qua kể từ khung trước.
 *   k = hệ số nội suy trong đoạn (0..1); k0cur = k tại dòng đầu của đoạn;
 *   segEntryAge = số dòng kể từ khi vào đoạn; segDur = t1-t0 của đoạn
 *   (danh định 0,05 s); segLen = độ dài đoạn (đơn vị logic).
 * - dispPost = độ dịch chuyển logic (đơn vị) của thực thể trong 1 khung
 *   render; 1 đơn vị logic = 1 px ở zoom 1 (chuẩn đo của bảng khóa).
 * - Bước lớn = disp trong [5,40] SAU chuỗi >=2 dòng có disp <= 2;
 *   2 < disp < 5 cắt chuỗi; disp > 40 = snap (lớp vi, ngoài mẫu số cổng).
 * - (i-e) DAT-snap: ở kiến trúc cũ là rt - vtPre > 0,15 s. Ở kiến trúc
 *   mới, tương đương là: vị trí bắt đầu đoạn mới lệch khỏi vị trí dự
 *   đoán (vị trí render trước + vận tốc đoạn trước x dtRow) quá
 *   0,15 s x tốc độ tối đa (36 đơn vị). Máy chủ GĐ-0 KHÔNG BAO GIỜ dịch
 *   chuyển tức thời thực thể mà không tăng epoch đoạn (seg), nên DAT
 *   phải bằng 0 theo thiết kế; phép đo này kiểm chứng điều đó.
 * - (iv-run) kẹp-chạy: khung render đang bắt kịp (catch-up) sau khi tụt,
 *   hoặc (dispPre - dispPost) > 0,5. Không có nhánh "don" ở kiến trúc mới.
 * - (iii) reset: mất tick snapshot (tick nhảy > 2) trong 150 ms trước dòng.
 * - (ii) chen: thực thể xuất hiện lại / respawn (epoch đoạn tăng) trong
 *   150 ms trước dòng — dịch chuyển có chủ đích, không phải lỗi vẽ.
 * - (i-f) bước đầu đoạn dài sau ghim: prevPinned VÀ segDur > 0,25 s.
 *   Ở GĐ-0 segDur danh định 0,05 s nên lớp này luôn 0 (ghi rõ để đối chiếu).
 * - Quần thể cổng: player + bot (tương đương "oth" ở P-0β). Mob báo riêng:
 *   respawn của mob là dịch chuyển có chủ đích (chen/snap), không vào cổng.
 * - Bổ sung (không thay bảng khóa): bảng "raw" (cùng phân loại nhưng KHÔNG
 *   yêu cầu chuỗi yên lặng trước) + phân bố disp, để không giấu bước nhảy
 *   nào xảy ra giữa lúc đang di chuyển liên tục.
 *
 * Thứ tự ưu tiên (giữ y hệt bảng khóa): reset > chen > (i) > (iv) > (v);
 * trong (i): a > b > c > d > e > f; trong (iv): run > edge.
 * Cổng GĐ-0: quần thể player+bot, (nối khóa >= 95% HOẶC 0 bước lớn)
 * VÀ DAT = 0 VÀ snap = 0.
 *
 * Dùng được cả ở trình duyệt (UMD global GD0Measure) và Node
 * (module.exports). Không phụ thuộc DOM.
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.GD0Measure = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var BIG_MIN = 5, BIG_MAX = 40;      // ngưỡng bước lớn (đơn vị logic)
  var QUIET_MAX = 2;                  // dòng yên: disp <= 2
  var QUIET_NEED = 2;                 // chuỗi yên tối thiểu trước bước lớn
  var SNAP_MIN = 40;                  // disp > 40 = snap (lớp vi)
  var RESET_WIN_MS = 150;             // cửa sổ reset/chen trước dòng
  var DAT_TIME_S = 0.15;              // ngưỡng DAT theo bảng khóa
  var MAX_SPEED = 240;                // tốc độ tối đa (đơn vị/s)
  var DAT_GAP = DAT_TIME_S * MAX_SPEED; // 36 đơn vị
  var K_EDGE = 0.98;                  // kẹp-biên k >= 0,98
  var SNAP_BUF = 40;                  // số snapshot giữ trong bộ đệm

  function dist(ax, ay, bx, by) {
    var dx = ax - bx, dy = ay - by;
    return Math.sqrt(dx * dx + dy * dy);
  }

  function emptyByClass() {
    return { reset: 0, chen: 0, 'i-a': 0, 'i-b': 0, 'i-c': 0, 'i-d': 0,
      'i-e': 0, 'i-f': 0, 'iv-run': 0, 'iv-edge': 0, v: 0 };
  }

  function GD0Measure(opts) {
    opts = opts || {};
    this.maxSpeed = opts.maxSpeed || MAX_SPEED;
    this.datGap = DAT_TIME_S * this.maxSpeed;
    this.onEvent = typeof opts.onEvent === 'function' ? opts.onEvent : null; // hook chẩn đoán (không đổi số đo)
    this.snaps = [];          // [{t, tick, ents: Map(id -> ent)}]
    this.live = null;         // live map ben cho merge delta (server 08/12/2026)
    this.rows = new Map();    // id -> trạng thái dòng của thực thể
    this.prevRt = null;       // render time khung trước
    this.prevWall = null;     // wall time khung trước
    this.startedAt = null;
    this.lastTick = null;
    this.resetAt = 0;         // thời điểm reset toàn cục gần nhất (ms, theo t snapshot)
    // Thống kê (quần thể player+bot = cổng; mob báo riêng)
    this.stat = {
      rows: 0, rowsGate: 0,
      big: 0, bigGate: 0, joined: 0, joinedGate: 0,
      snap: 0, snapGate: 0, dat: 0, datGate: 0,
      starved: 0, early: 0, catchUpRows: 0,
      byClass: emptyByClass(), byClassGate: emptyByClass(),
      indep: emptyByClass(), indepGate: emptyByClass(),
      overlapHist: { 0: 0, 1: 0, 2: 0, '3+': 0 },
      rawBig: 0, rawBigGate: 0, rawByClass: emptyByClass(), rawByClassGate: emptyByClass(),
      ratioN: 0, ratioSum: 0, ratioGt13: 0, ratioMax: 0,
      dispHist: {}, dispHistGate: {},
      perKind: {}
    };
    this._ensureKind('player');
    this._ensureKind('bot');
    this._ensureKind('mob');
  }

  GD0Measure.prototype._ensureKind = function (kind) {
    if (!this.stat.perKind[kind]) {
      this.stat.perKind[kind] = { rows: 0, big: 0, joined: 0, snap: 0, dat: 0,
        byClass: emptyByClass() };
    }
  };

  GD0Measure.prototype._histAdd = function (hist, v) {
    var b = Math.floor(v);
    if (b > 200) b = 200;
    hist[b] = (hist[b] || 0) + 1;
  };

  // Ghi 1 snapshot từ máy chủ: {t, tick, entities:[{id,name,kind,x,y,vx,vy,state,hp,seg,ring}]}
  // Snapshot DELTA + INTEREST (server 08/12/2026): ban full (full !== false)
  // thay toan bo live map; ban delta (full === false) chi gui thuc the doi
  // + danh sach `removed` (roi khoi tam nhin / bi xoa) — merge vao live map
  // ben. Ban cu khong co field `full` duoc coi la full (tuong thich nguoc).
  // Luu BAN SAO cua live map vao bo dem de merge sau khong lam doi cac
  // snapshot da luu (noi suy doc tu bo dem).
  GD0Measure.prototype.recordSnapshot = function (snap) {
    if (this.startedAt === null) this.startedAt = snap.t;
    var ents;
    if (snap.full === false && this.live) {
      ents = this.live;
      for (var i = 0; i < snap.entities.length; i++) {
        ents.set(snap.entities[i].id, snap.entities[i]);
      }
      if (snap.removed) {
        for (var j = 0; j < snap.removed.length; j++) ents.delete(snap.removed[j]);
      }
    } else {
      ents = new Map();
      for (var k = 0; k < snap.entities.length; k++) {
        ents.set(snap.entities[k].id, snap.entities[k]);
      }
      this.live = ents;
    }
    this.snaps.push({ t: snap.t, tick: snap.tick, ents: new Map(ents) });
    if (this.snaps.length > SNAP_BUF) this.snaps.splice(0, this.snaps.length - SNAP_BUF);
    // Mất tick snapshot (tick nhảy > 2) = reset toàn cục (bảng khóa §2 iii).
    if (this.lastTick !== null && snap.tick - this.lastTick > 2) this.resetAt = snap.t;
    this.lastTick = snap.tick;
  };

  // Tìm cặp snapshot bao quanh renderTime. Trả {i0, i1, k, starved, early}.
  GD0Measure.prototype._bracket = function (rt) {
    var s = this.snaps, n = s.length;
    if (n === 0) return null;
    if (n === 1) return { i0: 0, i1: 0, k: 0, starved: false, early: true };
    if (rt <= s[0].t) return { i0: 0, i1: 0, k: 0, starved: false, early: true };
    if (rt >= s[n - 1].t) return { i0: n - 1, i1: n - 1, k: 1, starved: true, early: false };
    var lo = 0, hi = n - 1;
    while (lo < hi - 1) {
      var mid = (lo + hi) >> 1;
      if (s[mid].t <= rt) lo = mid; else hi = mid;
    }
    var t0 = s[lo].t, t1 = s[hi].t;
    var k = t1 > t0 ? (rt - t0) / (t1 - t0) : 0;
    if (k < 0) k = 0; if (k > 1) k = 1;
    return { i0: lo, i1: hi, k: k, starved: false, early: false };
  };

  // Đánh giá các vị từ tại 1 dòng. f = đặc trưng dòng.
  // Trả {cls (ưu tiên), preds (tập vị từ đúng), nPreds}.
  GD0Measure.prototype._classify = function (f) {
    var p = {};
    p.reset = (f.resetRecent === true);
    p.chen = (f.chenRecent === true);
    p['i-a'] = (f.shift >= 2);
    p['i-b'] = (f.segMoi === true && f.shift === 1);
    p['i-c'] = (f.segEntryAge <= 1 && f.k0cur >= 0.5);
    p['i-d'] = (!f.segMoi && f.prevK !== null && f.k !== null &&
      f.segDur >= 0.03 && f.dtRow > 0 && f.dtRow <= 0.5 &&
      (f.k - f.prevK) > (f.dtRow * 1.3) / f.segDur);
    p['i-e'] = (f.datActive === true);
    p['i-f'] = (f.prevPinned === true && f.segDur > 0.25);
    p['iv-run'] = (f.catchUp === true || (f.dispPre - f.disp) > 0.5);
    p['iv-edge'] = (f.k !== null && f.k >= K_EDGE);
    var cls = 'v';
    if (p.reset) cls = 'reset';
    else if (p.chen) cls = 'chen';
    else if (p['i-a']) cls = 'i-a';
    else if (p['i-b']) cls = 'i-b';
    else if (p['i-c']) cls = 'i-c';
    else if (p['i-d']) cls = 'i-d';
    else if (p['i-e']) cls = 'i-e';
    else if (p['i-f']) cls = 'i-f';
    else if (p['iv-run']) cls = 'iv-run';
    else if (p['iv-edge']) cls = 'iv-edge';
    var n = 0;
    for (var key in p) if (p[key]) n++;
    return { cls: cls, preds: p, nPreds: n };
  };

  // 1 khung render. rt = render time (ms, cùng gốc với snapshot.t).
  // wallNow = wall clock lúc gọi (ms). opts.catchUp = đang bắt kịp.
  // Trả Map(id -> {x, y}) vị trí render để client vẽ.
  GD0Measure.prototype.step = function (rt, wallNow, opts) {
    opts = opts || {};
    var catchUp = !!opts.catchUp;
    var br = this._bracket(rt);
    var out = new Map();
    if (!br) { this.prevRt = rt; this.prevWall = wallNow; return out; }
    var s = this.snaps;
    var dtRow = (this.prevRt !== null) ? (rt - this.prevRt) / 1000 : null; // giây
    var dtWall = (this.prevWall !== null) ? (wallNow - this.prevWall) / 1000 : null;
    if (dtRow !== null && dtWall !== null && dtWall > 0) {
      var ratio = dtRow / dtWall;
      this.stat.ratioN++;
      this.stat.ratioSum += ratio;
      if (ratio > 1.3) this.stat.ratioGt13++;
      if (ratio > this.stat.ratioMax) this.stat.ratioMax = ratio;
    }
    // Đếm biên snapshot vượt qua kể từ khung trước: shift.
    var shift = 0;
    if (this.prevRt !== null) {
      for (var i = 0; i < s.length; i++) {
        if (s[i].t > this.prevRt && s[i].t <= rt) shift++;
      }
    }
    if (br.starved) this.stat.starved++;
    if (br.early) this.stat.early++;
    if (catchUp) this.stat.catchUpRows++;

    var s0 = s[br.i0], s1 = s[br.i1];
    var ids = new Set();
    s0.ents.forEach(function (_, id) { ids.add(id); });
    s1.ents.forEach(function (_, id) { ids.add(id); });
    var self = this;
    ids.forEach(function (id) {
      var e0 = s0.ents.get(id), e1 = s1.ents.get(id);
      if (!e0 && !e1) return;
      var e = e1 || e0;
      var kind = e.kind || 'bot';
      self._ensureKind(kind);
      var gate = (kind === 'player' || kind === 'bot');
      var rs = self.rows.get(id);
      if (!rs) {
        rs = { prevX: null, prevY: null, prevDisp: 0, quietRun: 0,
          segKey: null, prevK: null, k0cur: 0, segEntryAge: 0,
          prevPinned: false, segStartX: 0, segStartY: 0, chenAt: 0,
          datActive: false, datGap: 0, prevSegVx: 0, prevSegVy: 0,
          prevSegDur: 0.05 };
        self.rows.set(id, rs);
      }
      // Vị trí render + đặc trưng đoạn.
      var px, py, k = null, segMoi = false, segDur = 0.05, segLen = 0;
      var segKey = null, chenNow = false;
      if (e0 && e1 && e0.seg === e1.seg && br.i0 !== br.i1) {
        // Nội suy thường trong đoạn.
        segKey = e0.seg + ':' + s0.t + '-' + s1.t;
        k = br.k;
        px = e0.x + (e1.x - e0.x) * k;
        py = e0.y + (e1.y - e0.y) * k;
        segDur = Math.max(0.001, (s1.t - s0.t) / 1000);
        segLen = dist(e0.x, e0.y, e1.x, e1.y);
      } else if (e1 && (br.starved || br.i0 === br.i1)) {
        // Giữ vị trí snapshot cuối (starved) hoặc snapshot duy nhất (early).
        segKey = (e1.seg || 0) + ':hold:' + s1.t;
        k = br.starved ? 1 : 0;
        px = e1.x; py = e1.y;
        segDur = 0.05; segLen = 0;
      } else {
        // Epoch đoạn đổi (spawn/respawn) hoặc thực thể mới thấy: chen.
        // segKey phải duy nhất theo LẦN XUẤT HIỆN (thêm thời điểm snapshot):
        // nếu chỉ dùng seg thì lần rời interest (chen) và lần quay lại (chen)
        // có cùng segKey, đoạn không đổi → chenAt không được làm mới và
        // lần quay lại bị phân loại sai thành 'v' (snap giả).
        var ee = e1 || e0;
        segKey = (ee.seg || 0) + ':chen:' + (ee.seg || 0) + ':' + (e1 ? s1.t : s0.t);
        k = 0;
        px = ee.x; py = ee.y;
        segDur = 0.05; segLen = 0;
        chenNow = true;
      }
      if (rs.segKey !== segKey) {
        segMoi = true;
        // DAT: vị trí bắt đầu đoạn mới lệch khỏi dự đoán bao nhiêu?
        if (rs.prevX !== null && dtRow !== null && dtRow > 0) {
          var predX = rs.prevX + rs.prevSegVx * dtRow;
          var predY = rs.prevY + rs.prevSegVy * dtRow;
          rs.datGap = dist(px, py, predX, predY);
          rs.datActive = rs.datGap > self.datGap;
        } else {
          rs.datGap = 0; rs.datActive = false;
        }
        rs.k0cur = (k === null ? 0 : k);
        rs.segEntryAge = 0;
        if (chenNow) rs.chenAt = rt;
        // Vận tốc đoạn trước (để dự đoán lần sau): lấy từ cặp snapshot vừa qua.
        if (e0 && e1 && segDur > 0) {
          rs.prevSegVx = (e1.x - e0.x) / segDur;
          rs.prevSegVy = (e1.y - e0.y) / segDur;
          rs.prevSegDur = segDur;
        }
      } else {
        rs.segEntryAge++;
        if (rs.segEntryAge > 2) rs.datActive = false; // DAT chỉ xét 2 dòng đầu đoạn
      }
      out.set(id, { x: px, y: py, kind: kind, name: e.name, state: e.state,
        hp: e.hp, maxHp: e.maxHp, ring: e.ring,
        lvl: e.lvl, boss: e.boss, mobType: e.mobType,
        nl: e.nl, nlMax: e.nlMax, sect: e.sect });

      // disp + chuỗi yên lặng + phân loại.
      // chen (thực thể mới thấy / đổi đoạn: quay lại sau khi rời interest,
      // respawn, teleport có chủ đích) KHÔNG đo disp: không có vị trí render
      // trước đó có ý nghĩa để so sánh — đo disp với vị trí cũ đã lỗi thời
      // sẽ đếm lần xuất hiện lại đúng vị trí thật thành snap giả.
      // (Tương tự thực thể thấy lần đầu: prevX === null.)
      if (rs.prevX === null || chenNow) {
        rs.prevX = px; rs.prevY = py; rs.segKey = segKey; rs.prevK = k;
        rs.prevPinned = (k === null);
        return;
      }
      var disp = dist(px, py, rs.prevX, rs.prevY);
      var quietBefore = rs.quietRun;
      var f = {
        resetRecent: (rt - self.resetAt <= RESET_WIN_MS),
        chenRecent: (rt - rs.chenAt <= RESET_WIN_MS),
        shift: shift, segMoi: segMoi, segEntryAge: rs.segEntryAge,
        k0cur: rs.k0cur, prevK: rs.prevK, k: k, segDur: segDur,
        dtRow: (dtRow === null ? 0 : dtRow), datActive: rs.datActive,
        prevPinned: rs.prevPinned, catchUp: catchUp,
        dispPre: rs.prevDisp, disp: disp
      };
      var st = self.stat;
      var pk = st.perKind[kind];
      st.rows++; pk.rows++; if (gate) st.rowsGate++;
      self._histAdd(st.dispHist, disp);
      if (gate) self._histAdd(st.dispHistGate, disp);

      if (disp > SNAP_MIN) {
        // Snap (lớp vi): đếm riêng, không vào mẫu số cổng.
        var cs = self._classify(f);
        if (self.onEvent) {
          self.onEvent({ type: 'snap', id: id, kind: kind, rt: rt,
            disp: +disp.toFixed(2), cls: cs.cls,
            chen: !!cs.preds.chen, reset: !!cs.preds.reset,
            segMoi: segMoi, shift: shift,
            k: (k === null ? null : +k.toFixed(3)),
            prevK: (rs.prevK === null ? null : +rs.prevK.toFixed(3)),
            segDur: +segDur.toFixed(3), dtRow: (dtRow === null ? null : +dtRow.toFixed(3)),
            hasE0: !!e0, hasE1: !!e1, segEq: !!(e0 && e1 && e0.seg === e1.seg),
            starved: !!br.starved,
            px: +px.toFixed(1), py: +py.toFixed(1),
            prevX: +rs.prevX.toFixed(1), prevY: +rs.prevY.toFixed(1) });
        }
        st.snap++; pk.snap++; if (gate) st.snapGate++;
        for (var ck in cs.preds) if (cs.preds[ck]) { st.indep[ck]++; if (gate) st.indepGate[ck]++; }
        rs.quietRun = 0;
      } else if (disp >= BIG_MIN) {
        // Bước lớn: bảng raw (không yêu cầu chuỗi yên) luôn đếm.
        var cr = self._classify(f);
        st.rawBig++;
        st.rawByClass[cr.cls]++;
        if (cr.cls === 'v' && self.onEvent) {
          self.onEvent({ type: 'raw-v', id: id, kind: kind, rt: rt,
            disp: +disp.toFixed(2), shift: shift, segMoi: segMoi,
            segEntryAge: rs.segEntryAge, k0cur: +rs.k0cur.toFixed(3),
            k: (k === null ? null : +k.toFixed(3)),
            prevK: (rs.prevK === null ? null : +rs.prevK.toFixed(3)),
            segDur: +segDur.toFixed(3), dtRow: (dtRow === null ? null : +dtRow.toFixed(3)),
            dispPre: +rs.prevDisp.toFixed(2), catchUp: catchUp,
            segLen: +segLen.toFixed(1) });
        }
        if (gate) { st.rawBigGate++; st.rawByClassGate[cr.cls]++; }
        if (quietBefore >= QUIET_NEED) {
          var c = self._classify(f);
          st.big++; pk.big++;
          if (gate) st.bigGate++;
          st.byClass[c.cls]++;
          if (gate) st.byClassGate[c.cls]++;
          if (c.cls !== 'v') { st.joined++; pk.joined++; if (gate) st.joinedGate++; }
          if (c.cls === 'i-e') { st.dat++; pk.dat++; if (gate) st.datGate++; }
          for (var ik in c.preds) if (c.preds[ik]) { st.indep[ik]++; if (gate) st.indepGate[ik]++; }
          var oh = c.nPreds >= 3 ? '3+' : String(c.nPreds);
          st.overlapHist[oh]++;
        }
        rs.quietRun = 0;
      } else if (disp <= QUIET_MAX) {
        rs.quietRun++;
      } else {
        rs.quietRun = 0; // 2 < disp < 5 cắt chuỗi (bảng khóa §1)
      }
      rs.prevX = px; rs.prevY = py; rs.prevDisp = disp;
      rs.segKey = segKey; rs.prevK = k;
      rs.prevPinned = (k === null);
    });

    this.prevRt = rt;
    this.prevWall = wallNow;
    return out;
  };

  // dispStats theo histogram (không mở mảng): mọi giá trị trong 1 bucket đều
  // bằng b+0.5 nên đi bộ theo bucket cho đúng cùng phân vị/mean/max như cách
  // cũ mở mảng + sort — chỉ khác là O(số bucket) thay vì O(số dòng log).
  // QUAN TRỌNG: summary() chạy mỗi 10 s (harness) và mỗi 30 frame (browser);
  // với ~1055 thực thể, cách cũ sort ~7 triệu phần tử gây treo ~200 ms và
  // tự sinh snap giả trong phép đo. Sửa này giữ nguyên số đo, bỏ treo.
  function dispStats(hist) {
    var keys = Object.keys(hist).map(Number).sort(function (a, b) { return a - b; });
    var total = 0, sum = 0;
    for (var i = 0; i < keys.length; i++) {
      var n = hist[keys[i]];
      total += n; sum += (keys[i] + 0.5) * n;
    }
    if (total === 0) return { n: 0, med: null, p90: null, p99: null, max: null, mean: null };
    function q(p) {
      var idx = Math.min(total - 1, Math.floor(p * total));
      var cum = 0;
      for (var j = 0; j < keys.length; j++) {
        cum += hist[keys[j]];
        if (cum > idx) return keys[j] + 0.5;
      }
      return keys[keys.length - 1] + 0.5;
    }
    return { n: total, mean: +(sum / total).toFixed(3), med: q(0.5),
      p90: q(0.9), p99: q(0.99), max: keys[keys.length - 1] + 0.5 };
  }

  GD0Measure.prototype.summary = function () {
    var st = this.stat;
    var rate = st.bigGate > 0 ? st.joinedGate / st.bigGate : null;
    var rateAll = st.big > 0 ? st.joined / st.big : null;
    var gatePass = (st.datGate === 0 && st.snapGate === 0 &&
      (st.bigGate === 0 || rate >= 0.95));
    return {
      rows: st.rows, rowsGate: st.rowsGate,
      big: st.big, bigGate: st.bigGate,
      joined: st.joined, joinedGate: st.joinedGate,
      joinedRate: rate, joinedRateAll: rateAll,
      dat: st.dat, datGate: st.datGate,
      snap: st.snap, snapGate: st.snapGate,
      starved: st.starved, early: st.early, catchUpRows: st.catchUpRows,
      byClass: st.byClass, byClassGate: st.byClassGate,
      indep: st.indep, indepGate: st.indepGate,
      overlapHist: st.overlapHist,
      rawBig: st.rawBig, rawBigGate: st.rawBigGate,
      rawByClass: st.rawByClass, rawByClassGate: st.rawByClassGate,
      ratio: { n: st.ratioN,
        med: st.ratioN ? +(st.ratioSum / st.ratioN).toFixed(4) : null,
        gt13: st.ratioGt13, max: +st.ratioMax.toFixed(4) },
      disp: dispStats(st.dispHist),
      dispGate: dispStats(st.dispHistGate),
      perKind: st.perKind,
      gate: { population: 'player+bot', pass: gatePass,
        rule: 'joined>=95% (hoac 0 buoc lon) VA dat=0 VA snap=0' },
      snapsBuffered: this.snaps.length
    };
  };

  GD0Measure.prototype.toJSON = function () {
    return this.summary();
  };

  return GD0Measure;
});
