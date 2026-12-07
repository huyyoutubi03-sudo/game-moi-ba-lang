/* client.js — Client GĐ-0: Canvas 2D + nội suy giữa 2 snapshot + đo lường.
 * Viết mới 100%. Không copy code game cũ.
 *
 * Luật vẽ (đặc tả đóng băng):
 * - Chỉ vẽ vị trí NỘI SUY giữa 2 trạng thái logic gần nhất, KHÔNG đọc
 *   thẳng vị trí logic. Bộ đệm trễ render ~100 ms.
 * - CẤM snap bắt kịp: nếu render tụt lại quá 250 ms so với mép snapshot
 *   mới nhất, chỉ được nhảy render time về mức tụt 120 ms (1 lần), và
 *   khung đó được ghi là catch-up (lớp iv-run trong bảng đo).
 * - Mọi lỗi console đều được đếm + gửi về máy chủ (cổng GĐ-0: 0 lỗi).
 */
'use strict';
(function () {
  var RENDER_DELAY_MS = 100;
  var CATCH_UP_LAG_MS = 250;   // tụt quá mức này thì bắt kịp (có trần)
  var CATCH_UP_KEEP_MS = 120;  // sau khi bắt kịp, giữ tụt tối đa mức này

  var canvas = document.getElementById('game');
  var ctx = canvas.getContext('2d');
  var measure = new GD0Measure();

  var ws = null;
  var myId = null;
  var serverOffset = 0;        // serverTime - Date.now()
  var lastTick = 0;
  var lastSnapT = 0;
  var CX = 16000, CY = 16000; // tam map + tam thanh (map 32k, Huy lenh 00:53 08/12/2026: map gap 4 lan, thanh giu nguyen co o tam)
  var cam = { x: CX, y: CY, scale: 1.2 }; // tam map 32k (16000,16000); zoom mac dinh 1.2 ~ khung nhin 1600x750 don vi the gioi (gan nhu VL1), lan chuot zoom them
  var camLock = false; // chi dung cho hook do CDP (__gd0.goto): khoa camera theo
  // nguoi choi de probe bam dung vung (mac dinh false, game choi binh thuong
  // khong anh huong — camera van theo nguoi choi nhu cu).
  var keys = {};
  var inputSent = { x: 0, y: 0 };
  var inputTimer = null;
  var fpsEMA = 60, frameMsEMA = 16.7, lastRAF = 0;
  var errCount = 0;
  var startMs = Date.now();
  var rendered = new Map();    // id -> {x,y,kind,name,state,hp,maxHp,ring}
  var playerPos = null;
  var lastArea = '', lastHp = -1; // HUD tối giản: chỉ cập nhật tên khu / máu khi đổi

  // ---- Map thật (Huy lệnh 07/12/2026): nền Ba Lăng map 53 + thành Biện Kinh
  // map 37 ở tâm. Chỉ đổi PHẦN NHÌN, không đổi đồng bộ/tick/vùng logic.
  // Vùng V0–V4 vẫn là logic theo bán kính (server.js), KHÔNG vẽ vòng tròn.
  // ?tuong=bienkinh (mặc định): tường gạch vẽ lại theo mẫu Biện Kinh + cổng.
  // ?tuong=votam: tường = vật tường thật copy từ Biện Kinh (không có art Võ Tâm
  //   cục bộ — xem BAO-CAO-MAP-MOI.md), chỉ cổng nhà (ảnh thật o/182.png).
  var wallStyle = (function () {
    try {
      var m = /[?&]tuong=(bienkinh|votam)/.exec(location.search || '');
      return m ? m[1] : 'bienkinh';
    } catch (e) { return 'bienkinh'; }
  })();
  // Demo thành mới (?thanh=moi, Huy duyệt 23:02 07/12/2026): GIỮ NGUYÊN 2
  // demo cũ (?tuong=bienkinh / ?tuong=votam) — chỉ đổi phần nhìn của thành
  // + khu + Xa phu (xem TONG-HOP-THANH-BA-LANG-MOI.md + bổ sung 22:37 /
  // 22:41 / 22:48 / 23:02). Không đổi đồng bộ/tick/vùng logic máy chủ.
  var thanhMoi = (function () {
    try { return /[?&]thanh=moi/.test(location.search || ''); }
    catch (e) { return false; }
  })();
  var hudT = document.getElementById('hudTitle');
  if (hudT) hudT.textContent = thanhMoi ?
    'Chiến Võ Lâm Xưa (mới) — GĐ-0 · thành Ba Lăng mới' :
    'Chiến Võ Lâm Xưa (mới) — GĐ-0 · tường ' +
    (wallStyle === 'votam' ? 'Võ Tâm' : 'Biện Kinh');
  var mapData = null;          // fetch('map.json') -> {outer, town, wall, objects, townObjects}
  var mapFailed = false;
  var frameNo = 0;             // tăng mỗi frame trong draw(), để cache biết ảnh nào đang dùng
  // Cache ảnh LRU thật (sửa lỗi 07/12/2026: cap 500 FIFO xóa ảnh đang tải dở
  // vì mỗi frame cần ~790 URL khác nhau ở tâm thành -> không ảnh nào kịp tải
  // xong, trình duyệt tạo ~800 Image/frame -> FPS 2.1 trên Chrome thật).
  // Luật mới: KHÔNG xóa ảnh đang tải dở; KHÔNG xóa ảnh dùng trong frame hiện
  // tại; chỉ xóa ảnh ĐÃ tải xong và lâu nhất không dùng. Cap 1500 > tập làm
  // việc ở zoom mặc định mới (~470 URL), đủ chỗ cho cả 2 mini + tiles + vật.
  var imgCache = new Map();    // src -> Image (có thêm _st: {done, lastUsed})
  var IMG_CAP = 1500;
  var plazaCv = null; // cache offscreen: lát đá quảng trường vẽ 1 lần, vẽ lại mỗi frame bằng drawImage (đỡ ~700 fillRect/frame)
  function loadImg(src) {
    var im = imgCache.get(src);
    if (im) { im._st.lastUsed = frameNo; return im; }
    if (imgCache.size >= IMG_CAP) {
      var victimKey = null, victimUsed = Infinity;
      imgCache.forEach(function (cand, key) {
        // Chỉ xét ảnh đã tải xong (done) và không dùng trong frame hiện tại.
        if (cand._st.done && cand._st.lastUsed < frameNo && cand._st.lastUsed < victimUsed) {
          victimKey = key; victimUsed = cand._st.lastUsed;
        }
      });
      if (victimKey !== null) imgCache.delete(victimKey);
      // Không có victim (toàn ảnh đang tải hoặc đang dùng): cho cache vượt
      // cap tạm thời, không xóa gì — ảnh sẽ hoàn tất rồi mới bị xóa sau.
    }
    im = new Image();
    im._st = { done: false, lastUsed: frameNo };
    im.onload = function () { im._st.done = true; };
    im.onerror = function () { im._st.done = true; }; // 404: nhớ để khỏi tải lại
    im.src = src;
    imgCache.set(src, im);
    return im;
  }
  function drawImgIfReady(im, dx, dy, dw, dh) {
    if (im.complete && im.naturalWidth) ctx.drawImage(im, dx, dy, dw, dh);
  }
  // O den mot phan: chi ve cac goc phan tu khong den; goc den lo lop duoi
  // (co ngoai / mini xanh). blackQ: [[tx,ty,mask]] mask bit 1=TL 2=TR
  // 4=BL 8=BR (bit 1 = goc den). Bien den khop nua o nen cat dung nua
  // anh la sach (do 07/12/2026, xem tools/ket-qua-do-den-o-thanh.json).
  function blackQMask(list, tx, ty) {
    if (!list) return 0;
    for (var i = 0; i < list.length; i++) {
      if (list[i][0] === tx && list[i][1] === ty) return list[i][2];
    }
    return 0;
  }
  function drawTileQuarters(im, dx, dy, dw, dh, mask) {
    if (!im.complete || !im.naturalWidth) return;
    var hw = im.naturalWidth / 2, hh = im.naturalHeight / 2;
    var qw = dw / 2, qh = dh / 2;
    if (!(mask & 1)) ctx.drawImage(im, 0, 0, hw, hh, dx, dy, qw, qh);
    if (!(mask & 2)) ctx.drawImage(im, hw, 0, hw, hh, dx + qw, dy, qw, qh);
    if (!(mask & 4)) ctx.drawImage(im, 0, hh, hw, hh, dx, dy + qh, qw, qh);
    if (!(mask & 8)) ctx.drawImage(im, hw, hh, hw, hh, dx + qw, dy + qh, qw, qh);
  }
  fetch('map.json').then(function (r) { return r.json(); }).then(function (j) {
    mapData = j;
  }).catch(function () { mapFailed = true; });
  // Dữ liệu vòng/quái/boss (mob-data.json) — tải giống map.json. Tải lỗi
  // thì mobData=null và mọi phần mới dưới đây về lại hành vi cũ (quái đỏ
  // 1 màu), không làm vỡ game.
  var mobData = null;
  fetch('mob-data.json').then(function (r) { return r.json(); }).then(function (j) {
    mobData = j;
  }).catch(function () { mobData = null; });

  // ---- Tra cứu mob-data.json (chỉ đọc; không sửa dữ liệu) ----
  function mobRingById(id) {
    if (!mobData || !mobData.rings) return null;
    for (var i = 0; i < mobData.rings.length; i++) {
      if (mobData.rings[i].id === id) return mobData.rings[i];
    }
    return null;
  }
  // Hình học vòng chữ nhật từ map.json (outer/inner), khớp theo id.
  function ringGeomById(id) {
    if (!mapData || !mapData.thanhMoi || !mapData.thanhMoi.rings) return null;
    for (var i = 0; i < mapData.thanhMoi.rings.length; i++) {
      if (mapData.thanhMoi.rings[i].id === id) return mapData.thanhMoi.rings[i];
    }
    return null;
  }
  function hexA(hex, alpha) {
    var h = String(hex || '#888888').replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var n = parseInt(h, 16);
    if (isNaN(n)) return 'rgba(128,128,128,' + alpha + ')';
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' +
      (n & 255) + ',' + alpha + ')';
  }
  // Loại quái của 1 thực thể mob. Server sau này có thể gửi e.mobType
  // (tên) hoặc e.type (chỉ số); hiện tại chưa có field đó nên chọn xác
  // định theo id (ổn định giữa các frame, mỗi con 1 loại trong vòng).
  function mobTypeFor(e, id) {
    var R = mobRingById(e.ring);
    if (!R || !R.mobTypes || !R.mobTypes.length) return null;
    var i, want = e.mobType || e.type;
    if (typeof want === 'string') {
      for (i = 0; i < R.mobTypes.length; i++) {
        if (R.mobTypes[i].name === want) return R.mobTypes[i];
      }
    }
    if (typeof want === 'number') {
      return R.mobTypes[((want % R.mobTypes.length) + R.mobTypes.length) % R.mobTypes.length];
    }
    var s = String(id == null ? '' : id) + ':' + String(e.name || '');
    var h = 0;
    for (i = 0; i < s.length; i++) h = ((h * 31) + s.charCodeAt(i)) >>> 0;
    return R.mobTypes[h % R.mobTypes.length];
  }
  // Boss của 1 thực thể mob (null nếu là quái thường). Khớp tên boss
  // trong vòng trước; nếu server chỉ gửi cờ e.boss thì chọn xác định theo id.
  function bossFor(e, id) {
    var R = mobRingById(e.ring);
    if (!R || !R.bosses || !R.bosses.length) return null;
    var i, nm = e.bossName || (typeof e.name === 'string' ? e.name : '');
    for (i = 0; i < R.bosses.length; i++) {
      if (R.bosses[i].name === nm) return R.bosses[i];
    }
    if (e.boss === true || e.isBoss === true) {
      var s = String(id == null ? '' : id);
      var h = 0;
      for (i = 0; i < s.length; i++) h = ((h * 31) + s.charCodeAt(i)) >>> 0;
      return R.bosses[h % R.bosses.length];
    }
    return null;
  }

  function resize() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
  }
  window.addEventListener('resize', resize);
  resize();

  function $(id) { return document.getElementById(id); }
  function showErr(msg) {
    errCount++;
    var el = $('err');
    el.style.display = 'block';
    el.textContent = 'Lỗi console (' + errCount + '): ' + String(msg).slice(0, 200);
    $('mErr').textContent = String(errCount);
    if (ws && ws.readyState === WebSocket.OPEN) {
      try { ws.send(JSON.stringify({ type: 'client-error', msg: String(msg).slice(0, 500) })); } catch (e) {}
    }
  }
  window.addEventListener('error', function (ev) { showErr(ev.message || ev.error); });
  window.addEventListener('unhandledrejection', function (ev) { showErr('unhandledrejection: ' + ev.reason); });

  function connect() {
    var proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
    ws = new WebSocket(proto + location.host);
    ws.onopen = function () {
      $('conn').textContent = 'đã kết nối — đang vào game…';
      var name = 'NguoiChoi' + Math.floor(Math.random() * 900 + 100);
      ws.send(JSON.stringify({ type: 'join', name: name }));
    };
    ws.onmessage = function (ev) {
      var msg;
      try { msg = JSON.parse(ev.data); } catch (e) { return; }
      if (msg.type === 'welcome') {
        myId = msg.id;
        serverOffset = msg.serverTime - Date.now();
        $('conn').textContent = 'đang chơi: ' + msg.name + ' (tick ' + msg.tickHz + ' Hz)';
      } else if (msg.type === 'snapshot') {
        lastTick = msg.tick;
        lastSnapT = msg.t;
        measure.recordSnapshot(msg);
      }
    };
    ws.onclose = function () {
      $('conn').textContent = 'MẤT KẾT NỐI — tải lại trang để chơi tiếp';
      setTimeout(connect, 3000);
    };
    ws.onerror = function () { $('conn').textContent = 'lỗi kết nối WebSocket'; };
  }

  // ---- Input: WASD/mũi tên + click-to-move ----
  function currentDir() {
    var x = 0, y = 0;
    if (keys['KeyA'] || keys['ArrowLeft']) x -= 1;
    if (keys['KeyD'] || keys['ArrowRight']) x += 1;
    if (keys['KeyW'] || keys['ArrowUp']) y -= 1;
    if (keys['KeyS'] || keys['ArrowDown']) y += 1;
    return { x: x, y: y };
  }
  function sendInput() {
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    var d = currentDir();
    if (d.x !== inputSent.x || d.y !== inputSent.y) {
      inputSent = d;
      ws.send(JSON.stringify({ type: 'input', dx: d.x, dy: d.y }));
    }
  }
  window.addEventListener('keydown', function (ev) {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].indexOf(ev.code) >= 0) ev.preventDefault();
    keys[ev.code] = true;
    sendInput();
  });
  window.addEventListener('keyup', function (ev) { keys[ev.code] = false; sendInput(); });
  // Giữ phím: gửi heartbeat input mỗi 200 ms để máy chủ không coi là hết hạn.
  inputTimer = setInterval(sendInput, 200);

  function screenToWorld(sx, sy) {
    return { x: cam.x + (sx - canvas.width / 2) / cam.scale,
             y: cam.y + (sy - canvas.height / 2) / cam.scale };
  }

  // ---- Thành mới (?thanh=moi): bấm nhà khu / Xa phu / lầu / Ngự Cát mở
  // đối thoại (không đi tới). Không đụng handler click-to-move của 2 demo cũ.
  var DEMO_LEVEL = 1; // demo Xa phu: cấp người chơi (GĐ-0 chưa có cấp thật)
  var dlgEl = null;
  function openDialog(title, bodyHtml) {
    if (!dlgEl) dlgEl = document.getElementById('dlg');
    if (!dlgEl) return;
    document.getElementById('dlgTitle').textContent = title;
    document.getElementById('dlgBody').innerHTML = bodyHtml;
    dlgEl.style.display = 'block';
  }
  function closeDialog() {
    if (dlgEl) dlgEl.style.display = 'none';
  }
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  // Điểm ngẫu nhiên trong 1 vòng chữ nhật (vành giữa inner và outer).
  function randPointInRectRing(R) {
    for (var t = 0; t < 20; t++) {
      var x = R.outer.x0 + Math.random() * (R.outer.x1 - R.outer.x0);
      var y = R.outer.y0 + Math.random() * (R.outer.y1 - R.outer.y0);
      if (x < R.inner.x0 || x > R.inner.x1 || y < R.inner.y0 || y > R.inner.y1) {
        return { x: Math.round(x), y: Math.round(y) };
      }
    }
    return { x: Math.round((R.outer.x1 + R.inner.x1) / 2),
             y: Math.round((R.outer.y0 + R.outer.y1) / 2) };
  }
  function openXaPhu(xp) {
    var M = mapData.thanhMoi;
    var curBand = Math.floor((DEMO_LEVEL - 1) / 50); // bậc chứa cấp hiện tại
    var html = '<p>Cấp của bạn (demo): <b>' + DEMO_LEVEL + '</b> — chỉ đi được bậc ' +
      'hiện tại và hơn 1 bậc. Chọn bậc là tự tele tới tọa độ ngẫu nhiên trong ' +
      'bãi quái bậc đó.</p><div id="xaBands">';
    for (var i = 0; i < M.bands.length; i++) {
      var b = M.bands[i];
      var locked = b.i > curBand + 1;
      html += '<button data-band="' + b.i + '"' + (locked ? ' disabled' : '') +
        ' style="margin:2px;padding:6px 8px">' + b.min + '–' + b.max +
        (locked ? ' (khóa)' : '') + '</button>';
    }
    var nextMin = M.bands[curBand + 1] ? M.bands[curBand + 1].min : 999;
    html += '</div><p style="color:#8b949e;font-size:12px">Bậc khóa: chưa đủ cấp ' +
      '(lên cấp ' + nextMin + ' mới mở được bậc tiếp theo).</p>';
    openDialog('Xa phu — cổng ' + xp.gate, html);
    var btns = document.querySelectorAll('#xaBands button[data-band]');
    for (var j = 0; j < btns.length; j++) {
      btns[j].addEventListener('click', function (ev) {
        var bi = parseInt(ev.currentTarget.getAttribute('data-band'), 10);
        var band = M.bands[bi];
        var R = M.rings[band.ring - 1];
        var p = randPointInRectRing(R);
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'teleport', x: p.x, y: p.y }));
        }
        openDialog('Xa phu — cổng ' + xp.gate,
          '<p>Đã tele tới bãi quái <b>' + band.min + '–' + band.max + '</b> (Vòng ' +
          band.ring + ', quái cấp ' + R.lvlMin + '–' + R.lvlMax + ') tại tọa độ ' +
          p.x + '/' + p.y + '.</p>');
      });
    }
  }
  // Trả true nếu click trúng 1 khu / Xa phu / lầu / Ngự Cát (đã mở đối thoại).
  function handleZoneClick(wx, wy) {
    var M = mapData.thanhMoi;
    var i, h;
    for (i = 0; i < M.houses.length; i++) {
      h = M.houses[i];
      if (wx >= h.x - h.w / 2 && wx <= h.x + h.w / 2 &&
          wy >= h.y - h.h / 2 && wy <= h.y + h.h / 2) {
        openDialog(h.name, '<p>' + esc(h.desc) + '</p>');
        return true;
      }
    }
    var nc = M.nguCat;
    if (wx >= nc.x - nc.w / 2 && wx <= nc.x + nc.w / 2 &&
        wy >= nc.y - nc.h / 2 && wy <= nc.y + nc.h / 2) {
      openDialog(nc.name, '<p>' + esc(nc.desc) + '</p>' +
        '<p>Tiêu Kíp Tán: <b>50.000 lượng/cái</b> (−1 điểm PK).</p>');
      return true;
    }
    for (i = 0; i < M.xaPhu.length; i++) {
      var xp = M.xaPhu[i];
      if (Math.abs(wx - xp.x) <= 40 && Math.abs(wy - xp.y) <= 40) {
        openXaPhu(xp);
        return true;
      }
    }
    var pv = M.pavilion;
    if (Math.abs(wx - pv.x) <= pv.size / 2 && Math.abs(wy - pv.y) <= pv.size / 2) {
      openDialog('Lầu Ba Lăng',
        '<p>Điểm nhấn giữa thành — lầu lớn trên quảng trường đá. ' +
        'Quảng trường này cũng là sân đấu lôi đài.</p>');
      return true;
    }
    return false;
  }
  canvas.addEventListener('click', function (ev) {
    var w = screenToWorld(ev.clientX, ev.clientY);
    // Thành mới: bấm nhà/Xa phu/lầu/Ngự Cát thì mở đối thoại, KHÔNG đi tới.
    if (thanhMoi && mapData && mapData.thanhMoi) {
      if (handleZoneClick(w.x, w.y)) return;
    }
    if (!ws || ws.readyState !== WebSocket.OPEN || myId === null) return;
    ws.send(JSON.stringify({ type: 'moveto', x: Math.round(w.x), y: Math.round(w.y) }));
  });
  canvas.addEventListener('wheel', function (ev) {
    ev.preventDefault();
    cam.scale = Math.max(0.08, Math.min(2.0, cam.scale * (ev.deltaY < 0 ? 1.15 : 1 / 1.15)));
  }, { passive: false });

  // ---- Vòng render: nội suy + đo lường ----
  function frame(now) {
    requestAnimationFrame(frame);
    if (lastRAF) {
      var dt = now - lastRAF;
      if (dt > 0 && dt < 500) {
        fpsEMA = fpsEMA * 0.95 + (1000 / dt) * 0.05;
        frameMsEMA = frameMsEMA * 0.95 + dt * 0.05;
      }
    }
    lastRAF = now;

    // Render time = wall - 100 ms (bộ đệm trễ). Bắt kịp có trần khi tụt quá 250 ms.
    var rt = Date.now() + serverOffset - RENDER_DELAY_MS;
    var catchUp = false;
    if (lastSnapT > 0) {
      var lag = lastSnapT - rt;
      if (lag > CATCH_UP_LAG_MS) { rt = lastSnapT - CATCH_UP_KEEP_MS; catchUp = true; }
    }
    rendered = measure.step(rt, Date.now(), { catchUp: catchUp });

    var me = myId !== null ? rendered.get(myId) : null;
    if (me) {
      playerPos = me;
      if (!camLock) { // khoa khi probe goto (xem __gd0.goto) — khong thi camera cuon ve nguoi choi moi frame
        cam.x += (me.x - cam.x) * 0.2;
        cam.y += (me.y - cam.y) * 0.2;
      }
    }
    draw();
    if ((frame._n = (frame._n || 0) + 1) % 30 === 0) updatePanel();
  }

  // ---- Thành Ba Lăng (mẫu Biện Kinh, map 37) ----
  // bienkinh: tường gạch vẽ lại hoàn chỉnh (khép kín, 4 cổng, tháp góc) +
  //   cổng nhà ảnh thật o/182.png. votam: không vẽ tường lại — chỉ vật
  //   tường thật copy từ Biện Kinh (đã vẽ cùng vật thành) + cổng nhà thật.
  function drawTown(W, vx0, vx1, vy0, vy1) {
    if (W.x1 < vx0 || W.x0 > vx1 || W.y1 < vy0 || W.y0 > vy1) return;
    // Thành mới: vẽ riêng, không đụng 2 nhánh cũ (bienkinh/votam).
    if (thanhMoi && mapData && mapData.thanhMoi) { drawThanhMoi(W, vx0, vx1, vy0, vy1); return; }
    var s = cam.scale;
    function X(x) { return x * s + (canvas.width / 2 - cam.x * s); }
    function Y(y) { return y * s + (canvas.height / 2 - cam.y * s); }
    var gx = [CX, CX, W.x0, W.x1]; // cổng N, S, W, E
    var gy = [W.y0, W.y1, CY, CY];
    var gim = loadImg(W.gateImg);
    var t = W.thick, g = W.gate / 2, cx = CX;
    // Đường đá lát qua cổng (chỉ bienkinh): nền mạch tối + từng viên đá
    // lệch tông (hash xác định theo vị trí nên không nhấp nháy giữa các
    // frame), khớp đường đá trong tiles — thay mảng xám phẳng #9a9a8a.
    function stoneRoad(x, y, w, h, seed) {
      ctx.fillStyle = '#6f6a5c'; // mạch nối tối
      ctx.fillRect(X(x), Y(y), w * s, h * s);
      var cw = 46, ch = 34; // cỡ 1 viên đá (đơn vị thế giới)
      for (var iy = 0; iy * ch < h; iy++) {
        var off = (iy % 2) ? cw / 2 : 0;
        for (var ix = -1; ix * cw < w + cw; ix++) {
          var sx = x + ix * cw + off, sy = y + iy * ch;
          if (sx >= x + w || sx + cw <= x) continue;
          var hh = ((ix * 73856093) ^ (iy * 19349663) ^ (seed * 83492791)) >>> 0;
          var dv = (hh % 25) - 12; // -12..+12
          ctx.fillStyle = 'rgb(' + (163 + dv) + ',' + (156 + dv) + ',' + (139 + dv) + ')';
          var ax = Math.max(sx, x), ay = Math.max(sy, y);
          var bx = Math.min(sx + cw, x + w), by = Math.min(sy + ch, y + h);
          ctx.fillRect(X(ax) + 1.5 * s, Y(ay) + 1.5 * s,
            Math.max(0, bx - ax - 3) * s, Math.max(0, by - ay - 3) * s);
        }
      }
    }
    if (wallStyle !== 'bienkinh') {
      // Votam: chỉ cổng nhà thật (tường thật đã vẽ cùng vật thành).
      for (var gi = 0; gi < 4; gi++) {
        drawImgIfReady(gim, X(gx[gi] - W.gateW / 2), Y(gy[gi] - W.gateH + 20),
          W.gateW * s, W.gateH * s);
      }
      return;
    }
    // Bóng tiếp đất của tường (chuẩn VL1: bóng lệch hướng sáng thống nhất),
    // vẽ theo đúng từng đoạn tường (chừa cổng).
    var segs = [
      [W.x0, W.y0, cx - g - W.x0, t], [cx + g, W.y0, W.x1 - cx - g, t],
      [W.x0, W.y1 - t, cx - g - W.x0, t], [cx + g, W.y1 - t, W.x1 - cx - g, t],
      [W.x0, W.y0, t, CY - g - W.y0], [W.x0, CY + g, t, W.y1 - CY - g],
      [W.x1 - t, W.y0, t, CY - g - W.y0], [W.x1 - t, CY + g, t, W.y1 - CY - g],
    ];
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    for (var si = 0; si < segs.length; si++) {
      ctx.fillRect(X(segs[si][0]) + 16 * s, Y(segs[si][1]) + 20 * s,
        segs[si][2] * s, segs[si][3] * s);
    }
    // Dải tường: đá xám-nâu đậm như Biện Kinh + mạch gạch + mép sáng.
    function band(x, y, w, h, horiz) {
      ctx.fillStyle = '#4a4238';
      ctx.fillRect(X(x), Y(y), w * s, h * s);
      ctx.strokeStyle = 'rgba(0,0,0,0.20)';
      ctx.lineWidth = 1;
      var i, p;
      if (horiz) {
        for (p = y + 22; p < y + h; p += 22) {
          ctx.beginPath(); ctx.moveTo(X(x), Y(p)); ctx.lineTo(X(x + w), Y(p)); ctx.stroke();
        }
        for (i = 0; i * 44 < w; i++) {
          p = x + i * 44 + ((Math.floor((y) / 22) % 2) ? 22 : 0);
          if (p > x && p < x + w) {
            ctx.beginPath(); ctx.moveTo(X(p), Y(y)); ctx.lineTo(X(p), Y(y + h)); ctx.stroke();
          }
        }
      } else {
        for (p = x + 22; p < x + w; p += 22) {
          ctx.beginPath(); ctx.moveTo(X(p), Y(y)); ctx.lineTo(X(p), Y(y + h)); ctx.stroke();
        }
        for (i = 0; i * 44 < h; i++) {
          p = y + i * 44 + ((Math.floor((x) / 22) % 2) ? 22 : 0);
          if (p > y && p < y + h) {
            ctx.beginPath(); ctx.moveTo(X(x), Y(p)); ctx.lineTo(X(x + w), Y(p)); ctx.stroke();
          }
        }
      }
      ctx.fillStyle = '#8a7f6d'; // mép sáng trên
      if (horiz) ctx.fillRect(X(x), Y(y), w * s, 8 * s);
      else ctx.fillRect(X(x), Y(y), 8 * s, h * s);
      // Răng tường (merlon) dọc giữa dải.
      ctx.fillStyle = '#5d5346';
      var n = Math.floor((horiz ? w : h) / 110);
      for (i = 0; i <= n; i++) {
        var c = (horiz ? x : y) + i * 110;
        if (horiz) ctx.fillRect(X(c - 17), Y(y + t / 2 - 15), 34 * s, 30 * s);
        else ctx.fillRect(X(x + t / 2 - 15), Y(c - 17), 30 * s, 34 * s);
      }
    }
    // Tường Bắc/Nam + Tây/Đông (chừa cổng giữa mỗi phía).
    for (var bi = 0; bi < segs.length; bi++) {
      band(segs[bi][0], segs[bi][1], segs[bi][2], segs[bi][3], bi < 4);
    }
    // Đường đá qua cổng (vẽ trước cổng nhà để cổng đè lên trên).
    stoneRoad(cx - g, W.y0 - 60, W.gate, t + 120, 0);
    stoneRoad(cx - g, W.y1 - t - 60, W.gate, t + 120, 1);
    stoneRoad(W.x0 - 60, CY - g, t + 120, W.gate, 2);
    stoneRoad(W.x1 - t - 60, CY - g, t + 120, W.gate, 3);
    // Cổng nhà (ảnh thật) — vẽ sau đường đá.
    for (var gi = 0; gi < 4; gi++) {
      drawImgIfReady(gim, X(gx[gi] - W.gateW / 2), Y(gy[gi] - W.gateH + 20),
        W.gateW * s, W.gateH * s);
    }
    // Tháp góc: khối vuông + mái chóp 3 lớp.
    var corners = [[W.x0, W.y0], [W.x1, W.y0], [W.x0, W.y1], [W.x1, W.y1]];
    for (var ci = 0; ci < 4; ci++) {
      var px = corners[ci][0], py = corners[ci][1], ts = 220;
      ctx.fillStyle = '#544a3d';
      ctx.fillRect(X(px - ts / 2), Y(py - ts / 2), ts * s, ts * s);
      ctx.fillStyle = '#6b4a35';
      ctx.fillRect(X(px - 85), Y(py - 85), 170 * s, 170 * s);
      ctx.fillStyle = '#7d5a41';
      ctx.fillRect(X(px - 60), Y(py - 60), 120 * s, 120 * s);
      ctx.fillStyle = '#8a6a4a';
      ctx.fillRect(X(px - 35), Y(py - 35), 70 * s, 70 * s);
    }
  }

  // ---- Thành Ba Lăng mới (?thanh=moi) — Huy duyệt 23:02 07/12/2026 ----
  // Tường đá xám hình chữ nhật, 4 cổng vuông (ảnh o/182 vẽ vuông), quảng
  // trường đá + lầu điểm nhấn (KHÔNG hồ nước — Huy không thích nước trong
  // thành), 12 nhà khu có biển hiệu, 4 Xa phu ở cổng, shop Ngự Cát ngoài
  // cổng tây, 8 vòng chữ nhật đồng tâm. Toàn bộ vẽ procedural từ code có
  // sẵn (band/stoneRoad) — không art mới, không thêm URL ảnh nào.
  function drawThanhMoi(W, vx0, vx1, vy0, vy1) {
    var M = mapData.thanhMoi;
    var s = cam.scale;
    function X(x) { return x * s + (canvas.width / 2 - cam.x * s); }
    function Y(y) { return y * s + (canvas.height / 2 - cam.y * s); }
    var t = W.thick, g = W.gate / 2, cx = CX;
    var pal = M.wallColor;
    // Lát đá (mẫu viên 46x34 so le như stoneRoad cũ — khớp đường đá trong
    // tiles, không dùng mảng phẳng): đường qua cổng + 4 lối ra lầu.
    function stoneFill(x, y, w, h, seed) {
      ctx.fillStyle = '#6f6a5c';
      ctx.fillRect(X(x), Y(y), w * s, h * s);
      var cw = 46, ch = 34;
      for (var iy = 0; iy * ch < h; iy++) {
        var off = (iy % 2) ? cw / 2 : 0;
        for (var ix = -1; ix * cw < w + cw; ix++) {
          var sx = x + ix * cw + off, sy = y + iy * ch;
          if (sx >= x + w || sx + cw <= x) continue;
          var hh = ((ix * 73856093) ^ (iy * 19349663) ^ (seed * 83492791)) >>> 0;
          var dv = (hh % 25) - 12;
          ctx.fillStyle = 'rgb(' + (163 + dv) + ',' + (156 + dv) + ',' + (139 + dv) + ')';
          var ax = Math.max(sx, x), ay = Math.max(sy, y);
          var bx = Math.min(sx + cw, x + w), by = Math.min(sy + ch, y + h);
          ctx.fillRect(X(ax) + 1.5 * s, Y(ay) + 1.5 * s,
            Math.max(0, bx - ax - 3) * s, Math.max(0, by - ay - 3) * s);
        }
      }
    }
    // Lát đá quảng trường: vẽ 1 lần vào canvas offscreen (1200x900),
    // mỗi frame chỉ drawImage (đỡ ~700 fillRect/frame). Viên nhỏ hơn
    // (34x26 thay vì 46x34 như đường) + biến thiên tone mạnh hơn để sân
    // đọc được là nền lát đá, không phải tường gạch.
    function stonePattern(c2, w, h, seed, cw, ch, dvRange) {
      cw = cw || 46; ch = ch || 34; dvRange = dvRange || 12;
      c2.fillStyle = '#6f6a5c';
      c2.fillRect(0, 0, w, h);
      for (var iy = 0; iy * ch < h; iy++) {
        var off = (iy % 2) ? cw / 2 : 0;
        for (var ix = -1; ix * cw < w + cw; ix++) {
          var sx = ix * cw + off, sy = iy * ch;
          if (sx >= w || sx + cw <= 0) continue;
          var hh = ((ix * 73856093) ^ (iy * 19349663) ^ (seed * 83492791)) >>> 0;
          var dv = (hh % (dvRange * 2 + 1)) - dvRange;
          c2.fillStyle = 'rgb(' + (163 + dv) + ',' + (156 + dv) + ',' + (139 + dv) + ')';
          var ax = Math.max(sx, 0), ay = Math.max(sy, 0);
          var bx = Math.min(sx + cw, w), by = Math.min(sy + ch, h);
          c2.fillRect(ax + 1.5, ay + 1.5, Math.max(0, bx - ax - 3), Math.max(0, by - ay - 3));
        }
      }
    }
    // 1. Ranh giới 8 vòng chữ nhật đồng tâm (đường mỏng nhạt) + nhãn tầng quái.
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.lineWidth = 2;
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    for (var ri = 0; ri < M.rings.length; ri++) {
      var R = M.rings[ri];
      if (R.outer.x1 < vx0 || R.outer.x0 > vx1 || R.outer.y1 < vy0 || R.outer.y0 > vy1) continue;
      ctx.strokeRect(X(R.outer.x0), Y(R.outer.y0),
        (R.outer.x1 - R.outer.x0) * s, (R.outer.y1 - R.outer.y0) * s);
      ctx.fillStyle = 'rgba(230,237,243,0.55)';
      ctx.fillText('Vòng ' + R.id + ' · quái ' + R.lvlMin + '–' + R.lvlMax,
        X(CX), Y(R.outer.y0) + 18);
    }
    // 2. Quảng trường đá (phủ kín ao cũ tile 21-22 x ty13) — KHÔNG hồ nước.
    if (!plazaCv) {
      plazaCv = document.createElement('canvas');
      plazaCv.width = M.plaza.x1 - M.plaza.x0;
      plazaCv.height = M.plaza.y1 - M.plaza.y0;
      var pc = plazaCv.getContext('2d');
      stonePattern(pc, plazaCv.width, plazaCv.height, 7, 34, 26, 18);
      // Biến thiên tone lớn (mảng mờ 200x140 xen kẽ tối/sáng, vị trí cố
      // định theo chỉ số) để sân không phẳng đều một màu.
      for (var pi = 0; pi < 24; pi++) {
        var ppx = ((pi * 911) % (plazaCv.width - 200));
        var ppy = ((pi * 613) % (plazaCv.height - 140));
        pc.fillStyle = (pi % 2) ? 'rgba(0,0,0,0.07)' : 'rgba(255,255,255,0.05)';
        pc.fillRect(ppx, ppy, 200, 140);
      }
      // Vòng tròn đồng tâm quanh lầu (điểm nhấn bố cục sân): 2 vòng đá tối
      // + 1 vòng sáng, tâm là lầu (tọa độ cục bộ 600,450 trong sân).
      pc.strokeStyle = 'rgba(0,0,0,0.14)';
      pc.lineWidth = 12;
      pc.beginPath(); pc.arc(600, 450, 260, 0, Math.PI * 2); pc.stroke();
      pc.strokeStyle = 'rgba(255,255,255,0.10)';
      pc.lineWidth = 6;
      pc.beginPath(); pc.arc(600, 450, 300, 0, Math.PI * 2); pc.stroke();
      pc.strokeStyle = 'rgba(0,0,0,0.10)';
      pc.lineWidth = 8;
      pc.beginPath(); pc.arc(600, 450, 220, 0, Math.PI * 2); pc.stroke();
      // Viền sân: dải đá tối quanh mép + đường sáng trong để đọc được là
      // sân lát đá (không phải tường gạch).
      pc.fillStyle = '#5d584c';
      pc.fillRect(0, 0, plazaCv.width, 18);
      pc.fillRect(0, plazaCv.height - 18, plazaCv.width, 18);
      pc.fillRect(0, 0, 18, plazaCv.height);
      pc.fillRect(plazaCv.width - 18, 0, 18, plazaCv.height);
      pc.fillStyle = 'rgba(255,255,255,0.18)';
      pc.fillRect(0, 18, plazaCv.width, 3);
      pc.fillRect(0, plazaCv.height - 21, plazaCv.width, 3);
      pc.fillRect(18, 0, 3, plazaCv.height);
      pc.fillRect(plazaCv.width - 21, 0, 3, plazaCv.height);
    }
    ctx.drawImage(plazaCv, X(M.plaza.x0), Y(M.plaza.y0),
      (M.plaza.x1 - M.plaza.x0) * s, (M.plaza.y1 - M.plaza.y0) * s);
    // 3. Đường đá qua 4 cổng (420 rộng, khớp ô cổng vuông).
    stoneFill(cx - g, W.y0 - 60, W.gate, t + 120, 0);
    stoneFill(cx - g, W.y1 - t - 60, W.gate, t + 120, 1);
    stoneFill(W.x0 - 60, CY - g, t + 120, W.gate, 2);
    stoneFill(W.x1 - t - 60, CY - g, t + 120, W.gate, 3);
    // 4. Tường đá xám: bóng + dải (mạch + mép sáng + răng tường).
    var segs = [
      [W.x0, W.y0, cx - g - W.x0, t], [cx + g, W.y0, W.x1 - cx - g, t],
      [W.x0, W.y1 - t, cx - g - W.x0, t], [cx + g, W.y1 - t, W.x1 - cx - g, t],
      [W.x0, W.y0, t, CY - g - W.y0], [W.x0, CY + g, t, W.y1 - CY - g],
      [W.x1 - t, W.y0, t, CY - g - W.y0], [W.x1 - t, CY + g, t, W.y1 - CY - g],
    ];
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    for (var si = 0; si < segs.length; si++) {
      ctx.fillRect(X(segs[si][0]) + 16 * s, Y(segs[si][1]) + 20 * s,
        segs[si][2] * s, segs[si][3] * s);
    }
    function grayBand(x, y, w, h, horiz) {
      ctx.fillStyle = pal.fill;
      ctx.fillRect(X(x), Y(y), w * s, h * s);
      ctx.strokeStyle = pal.mortar;
      ctx.lineWidth = 1;
      var i, p;
      if (horiz) {
        for (p = y + 22; p < y + h; p += 22) {
          ctx.beginPath(); ctx.moveTo(X(x), Y(p)); ctx.lineTo(X(x + w), Y(p)); ctx.stroke();
        }
        for (i = 0; i * 44 < w; i++) {
          p = x + i * 44 + ((Math.floor((y) / 22) % 2) ? 22 : 0);
          if (p > x && p < x + w) {
            ctx.beginPath(); ctx.moveTo(X(p), Y(y)); ctx.lineTo(X(p), Y(y + h)); ctx.stroke();
          }
        }
      } else {
        for (p = x + 22; p < x + w; p += 22) {
          ctx.beginPath(); ctx.moveTo(X(p), Y(y)); ctx.lineTo(X(p), Y(y + h)); ctx.stroke();
        }
        for (i = 0; i * 44 < h; i++) {
          p = y + i * 44 + ((Math.floor((x) / 22) % 2) ? 22 : 0);
          if (p > y && p < y + h) {
            ctx.beginPath(); ctx.moveTo(X(x), Y(p)); ctx.lineTo(X(x + w), Y(p)); ctx.stroke();
          }
        }
      }
      ctx.fillStyle = pal.top;
      if (horiz) ctx.fillRect(X(x), Y(y), w * s, 8 * s);
      else ctx.fillRect(X(x), Y(y), 8 * s, h * s);
      ctx.fillStyle = pal.merlon;
      var n = Math.floor((horiz ? w : h) / 110);
      for (i = 0; i <= n; i++) {
        var c = (horiz ? x : y) + i * 110;
        if (horiz) ctx.fillRect(X(c - 17), Y(y + t / 2 - 15), 34 * s, 30 * s);
        else ctx.fillRect(X(x + t / 2 - 15), Y(c - 17), 30 * s, 34 * s);
      }
    }
    for (var bi = 0; bi < segs.length; bi++) {
      grayBand(segs[bi][0], segs[bi][1], segs[bi][2], segs[bi][3], bi < 4);
    }
    // 5. Cổng vuông: ảnh cổng thật o/182.png vẽ vuông (gateW = gateH).
    var gim = loadImg(M.gate.img);
    var gx = [CX, CX, W.x0, W.x1];
    var gy = [W.y0, W.y1, CY, CY];
    for (var gi = 0; gi < 4; gi++) {
      drawImgIfReady(gim, X(gx[gi] - M.gate.imgSize / 2), Y(gy[gi] - M.gate.imgSize + 20),
        M.gate.imgSize * s, M.gate.imgSize * s);
    }
    // 6. Tháp canh + pháo hạng nặng (Huy 23:26 07/12/2026): tháp canh san
    // sát dọc tường thành (không chỉ tháp góc), trên MỖI tháp 1 pháo hạng
    // nặng, nòng chĩa ra ngoài — kiểu sẵn sàng chiến đấu. Pháo vẽ bằng
    // hình khối đơn giản (nòng + bánh xe, kim loại tối), không art mới.
    function drawTower(tx, ty, dx, dy, ts) {
      // Thân tháp + mái chóp 3 lớp (kiểu tháp góc cũ).
      ctx.fillStyle = pal.tower;
      ctx.fillRect(X(tx - ts / 2), Y(ty - ts / 2), ts * s, ts * s);
      ctx.fillStyle = pal.towerRoof[0];
      ctx.fillRect(X(tx - ts * 0.386), Y(ty - ts * 0.386), ts * 0.772 * s, ts * 0.772 * s);
      ctx.fillStyle = pal.towerRoof[1];
      ctx.fillRect(X(tx - ts * 0.273), Y(ty - ts * 0.273), ts * 0.546 * s, ts * 0.546 * s);
      ctx.fillStyle = pal.towerRoof[2];
      ctx.fillRect(X(tx - ts * 0.159), Y(ty - ts * 0.159), ts * 0.318 * s, ts * 0.318 * s);
      // Pháo hạng nặng trên nóc tháp: 2 bánh xe kim loại tối + nòng chĩa
      // ra ngoài (dx,dy), nhô khỏi mép tháp 30 đơn vị.
      var pxp = X(tx), pyp = Y(ty);
      ctx.save();
      ctx.translate(pxp, pyp);
      ctx.rotate(Math.atan2(dy, dx));
      ctx.fillStyle = '#2b2f33';
      ctx.beginPath(); ctx.arc(0, -13 * s, 11 * s, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(0, 13 * s, 11 * s, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#565b61';
      ctx.beginPath(); ctx.arc(0, -13 * s, 4 * s, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(0, 13 * s, 4 * s, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#3a3f44';
      ctx.fillRect(0, -7 * s, (ts / 2 + 30) * s, 14 * s);
      ctx.fillStyle = '#23262a';
      ctx.fillRect((ts / 2 + 22) * s, -9 * s, 8 * s, 18 * s);
      ctx.fillStyle = '#4a4f55';
      ctx.beginPath(); ctx.arc(-4 * s, 0, 9 * s, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    var towerList = [];
    var ti, fx;
    // Tháp góc (220) — pháo chĩa chéo ra ngoài.
    var cornerDirs = [[-0.7071, -0.7071], [0.7071, -0.7071], [-0.7071, 0.7071], [0.7071, 0.7071]];
    var corners = [[W.x0, W.y0], [W.x1, W.y0], [W.x0, W.y1], [W.x1, W.y1]];
    for (ti = 0; ti < 4; ti++) {
      towerList.push({ x: corners[ti][0], y: corners[ti][1],
        dx: cornerDirs[ti][0], dy: cornerDirs[ti][1], ts: 220 });
    }
    // Tháp dọc tường (140): tường Bắc/Nam 2 tháp mỗi đoạn (giữa cổng và
    // góc), tường Đông/Tây 1 tháp giữa mỗi đoạn — pháo chĩa thẳng ra ngoài.
    // Đoạn tường thu vào 110 mỗi đầu (nửa tháp góc) để tháp không đè nhau.
    function addWallTowers(fixed, isHoriz, d, perSeg) {
      var segs = isHoriz ?
        [[W.x0, cx - g], [cx + g, W.x1]] :
        [[W.y0, CY - g], [CY + g, W.y1]];
      for (var si2 = 0; si2 < 2; si2++) {
        var a = segs[si2][0] + 110, b = segs[si2][1] - 110;
        for (fx = 1; fx <= perSeg; fx++) {
          var v = a + (b - a) * fx / (perSeg + 1);
          if (isHoriz) towerList.push({ x: v, y: fixed, dx: d[0], dy: d[1], ts: 140 });
          else towerList.push({ x: fixed, y: v, dx: d[0], dy: d[1], ts: 140 });
        }
      }
    }
    addWallTowers(W.y0 + t / 2, true, [0, -1], 2);  // Bắc
    addWallTowers(W.y1 - t / 2, true, [0, 1], 2);   // Nam
    addWallTowers(W.x0 + t / 2, false, [-1, 0], 1); // Tây
    addWallTowers(W.x1 - t / 2, false, [1, 0], 1);  // Đông
    for (ti = 0; ti < towerList.length; ti++) {
      var tw = towerList[ti];
      drawTower(tw.x, tw.y, tw.dx, tw.dy, tw.ts);
    }
    // 7. Lầu điểm nhấn giữa quảng trường: tháp lớn cùng ngôn ngữ tháp góc
    // (khối vuông + mái chóp 3 lớp, có bóng tiếp đất + đế đá + chóp vàng),
    // to gấp ~1,5 lần tháp góc để làm điểm nhấn — KHÔNG vẽ ảnh nhà o/182
    // phóng lớn (mái nhà chiếm hết khung, đọc sai tỉ lệ, đã thử và bỏ).
    var pv = M.pavilion, psz = pv.size;
    ctx.fillStyle = 'rgba(0,0,0,0.30)';
    ctx.beginPath(); ctx.ellipse(X(pv.x), Y(pv.y + psz * 0.42), psz * 0.42 * s, psz * 0.10 * s, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#8a8578';
    ctx.fillRect(X(pv.x - psz / 2 - 20), Y(pv.y - psz / 2 - 20), (psz + 40) * s, (psz + 40) * s);
    ctx.fillStyle = pal.tower;
    ctx.fillRect(X(pv.x - psz / 2), Y(pv.y - psz / 2), psz * s, psz * s);
    ctx.fillStyle = pal.towerRoof[0];
    ctx.fillRect(X(pv.x - psz * 0.38), Y(pv.y - psz * 0.38), psz * 0.76 * s, psz * 0.76 * s);
    ctx.fillStyle = pal.towerRoof[1];
    ctx.fillRect(X(pv.x - psz * 0.26), Y(pv.y - psz * 0.26), psz * 0.52 * s, psz * 0.52 * s);
    ctx.fillStyle = pal.towerRoof[2];
    ctx.fillRect(X(pv.x - psz * 0.14), Y(pv.y - psz * 0.14), psz * 0.28 * s, psz * 0.28 * s);
    // Chóp vàng trên nóc làm điểm nhấn chiều cao.
    ctx.fillStyle = '#d8b36a';
    ctx.fillRect(X(pv.x - 5), Y(pv.y - psz * 0.14 - 44), 10 * s, 44 * s);
    ctx.beginPath(); ctx.arc(X(pv.x), Y(pv.y - psz * 0.14 - 48), 9 * s, 0, Math.PI * 2); ctx.fill();
    // Biển hiệu gỗ như nhà khu (nền nâu + viền vàng + chữ trắng).
    var pbw = 150, pbh = 26;
    var pbx = X(pv.x) - pbw * s / 2, pby = Y(pv.y + psz / 2 - 34);
    ctx.fillStyle = '#6b4a2f';
    ctx.fillRect(pbx, pby, pbw * s, pbh * s);
    ctx.strokeStyle = '#d8b36a';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(pbx, pby, pbw * s, pbh * s);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold ' + Math.max(10, 14 * s) + 'px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Lầu Ba Lăng', X(pv.x), pby + (pbh * s) / 2 + 5);
    // 4 lối đá từ lầu ra 4 phía quảng trường.
    stoneFill(pv.x - 40, M.plaza.y0, 80, pv.y - psz / 2 - 20 - M.plaza.y0, 11);
    stoneFill(pv.x - 40, pv.y + psz / 2 + 20, 80, M.plaza.y1 - (pv.y + psz / 2 + 20), 12);
    stoneFill(M.plaza.x0, pv.y - 40, pv.x - psz / 2 - 20 - M.plaza.x0, 80, 13);
    stoneFill(pv.x + psz / 2 + 20, pv.y - 40, M.plaza.x1 - (pv.x + psz / 2 + 20), 80, 14);
    // 8. Nhà khu + biển hiệu (mặt tiền dùng lại ảnh cổng o/182).
    for (var hi = 0; hi < M.houses.length; hi++) {
      drawHouse(M.houses[hi]);
    }
    // 9. Shop Ngự Cát ngoài cổng tây (nhà + biển hiệu).
    drawHouse(M.nguCat);
    // 10. Xa phu ở 4 cổng: hình người áo nâu + nhãn.
    for (var xi = 0; xi < M.xaPhu.length; xi++) {
      var xp = M.xaPhu[xi];
      var pxp = X(xp.x), pyp = Y(xp.y);
      ctx.fillStyle = 'rgba(0,0,0,0.30)';
      ctx.beginPath(); ctx.ellipse(pxp, pyp, 11 * s, 4 * s, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#b5651d';
      ctx.beginPath();
      ctx.moveTo(pxp - 7 * s, pyp); ctx.lineTo(pxp - 5 * s, pyp - 20 * s);
      ctx.lineTo(pxp + 5 * s, pyp - 20 * s); ctx.lineTo(pxp + 7 * s, pyp); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#f2c89b';
      ctx.beginPath(); ctx.arc(pxp, pyp - 25 * s, 6 * s, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#8a6a4a';
      ctx.beginPath(); ctx.arc(pxp, pyp - 27 * s, 6.5 * s, Math.PI, 0); ctx.fill();
      ctx.font = 'bold 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffd479';
      ctx.fillText('Xa phu', pxp, pyp - 34 * s);
    }
    function drawHouse(h) {
      var hx = X(h.x - h.w / 2), hy = Y(h.y - h.h / 2);
      drawImgIfReady(gim, hx, hy, h.w * s, h.h * s);
      // Biển hiệu gỗ trên cửa: nền nâu + viền vàng + tên khu (chữ trắng).
      var bw = Math.min(h.w * 0.92, 132), bh = 26;
      var bx = X(h.x) - bw * s / 2, by = Y(h.y + h.h / 2 - 34);
      ctx.fillStyle = '#6b4a2f';
      ctx.fillRect(bx, by, bw * s, bh * s);
      ctx.strokeStyle = '#d8b36a';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(bx, by, bw * s, bh * s);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold ' + Math.max(10, 14 * s) + 'px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(h.name, X(h.x), by + (bh * s) / 2 + 5);
    }
  }

  function draw() {
    frameNo++;
    var w = canvas.width, h = canvas.height;
    ctx.fillStyle = '#0d1117';
    ctx.fillRect(0, 0, w, h);
    var s = cam.scale, ox = w / 2 - cam.x * s, oy = h / 2 - cam.y * s;
    function X(x) { return x * s + ox; }
    function Y(y) { return y * s + oy; }

    // ---- Nền map thật ----
    // Màu nền cỏ (hiện trong lúc mini/tiles chưa tải xong).
    ctx.fillStyle = '#5d7a52';
    ctx.fillRect(0, 0, w, h);
    if (mapData) {
      var O = mapData.outer, T = mapData.town, W = mapData.wall;
      // Mini làm nền tức thì (kẻo đen trong lúc tiles tải).
      var miniO = loadImg(O.mini);
      drawImgIfReady(miniO, X(O.miniRect[0]), Y(O.miniRect[1]),
        (O.miniRect[2]) * s, (O.miniRect[3]) * s);
      var miniT = loadImg(T.mini);
      if (miniT.complete && miniT.naturalWidth) {
        ctx.drawImage(miniT,
          T.miniRect[0] / T.miniSize[0] * miniT.naturalWidth,
          T.miniRect[1] / T.miniSize[1] * miniT.naturalHeight,
          T.miniRect[2] / T.miniSize[0] * miniT.naturalWidth,
          T.miniRect[3] / T.miniSize[1] * miniT.naturalHeight,
          X(T.ox), Y(T.oy), T.cols * T.tile * s, T.rows * T.tile * s);
      }
      // Tiles trong khung nhìn (+1 vòng). Ngoài: mirror hàng biên (kiểu lotBien
      // của game cũ); cột đen tx=16 của map 53 mirror sang tx=15.
      var vx0 = cam.x - w / 2 / s, vx1 = cam.x + w / 2 / s;
      var vy0 = cam.y - h / 2 / s, vy1 = cam.y + h / 2 / s;
      var tx0 = Math.max(0, Math.floor(vx0 / O.tile) - 1);
      var tx1 = Math.min(O.cols - 1, Math.floor(vx1 / O.tile) + 1);
      var ty0 = Math.max(-4, Math.floor(vy0 / O.tile) - 1);
      var ty1 = Math.min(O.rows + 3, Math.floor(vy1 / O.tile) + 1);
      for (var ty = ty0; ty <= ty1; ty++) {
        var sty = ty < 0 ? -ty - 1 : (ty >= O.rows ? 2 * O.rows - ty - 1 : ty);
        for (var tx = tx0; tx <= tx1; tx++) {
          var stx = tx >= O.cols - 1 ? O.cols - 2 : tx; // cột 16 đen -> mirror 15
          var tim = loadImg(O.dir + '/' + stx + '_' + sty + '.jpg');
          drawImgIfReady(tim, X(tx * O.tile), Y(ty * O.tile), O.tile * s, O.tile * s);
        }
      }
      // Tiles thành (block map 37), bỏ ô đen (mini thành lộ ra dưới).
      var ttx0 = Math.max(T.tx0, Math.floor((vx0 - T.ox) / T.tile) + T.tx0 - 1);
      var ttx1 = Math.min(T.tx0 + T.cols - 1, Math.floor((vx1 - T.ox) / T.tile) + T.tx0 + 1);
      var tty0 = Math.max(T.ty0, Math.floor((vy0 - T.oy) / T.tile) + T.ty0 - 1);
      var tty1 = Math.min(T.ty0 + T.rows - 1, Math.floor((vy1 - T.oy) / T.tile) + T.ty0 + 1);
      for (var tty = tty0; tty <= tty1; tty++) {
        for (var ttx = ttx0; ttx <= ttx1; ttx++) {
          if (T.skipTiles) {
            var skipped = false;
            for (var si = 0; si < T.skipTiles.length; si++) {
              if (T.skipTiles[si][0] === ttx && T.skipTiles[si][1] === tty) { skipped = true; break; }
            }
            if (skipped) continue; // ô đen gốc: không tải, mini thành lộ ra dưới
          }
          var ttim = loadImg(T.dir + '/' + ttx + '_' + tty + '.jpg');
          var tmask = blackQMask(T.blackQ, ttx, tty);
          var tdx = X(T.ox + (ttx - T.tx0) * T.tile);
          var tdy = Y(T.oy + (tty - T.ty0) * T.tile);
          if (tmask) drawTileQuarters(ttim, tdx, tdy, T.tile * s, T.tile * s, tmask);
          else drawImgIfReady(ttim, tdx, tdy, T.tile * s, T.tile * s);
        }
      }
      // Nền từng vòng (CHỈ ?thanh=moi + mobData đã tải): tô vành vòng
      // (outer trừ inner) bằng terrain.tint ở terrain.alpha — tiles thật
      // vẫn lộ ra dưới lớp tô (alpha thấp). Không tô ở 2 demo cũ.
      if (thanhMoi && mobData && mobData.rings && mapData.thanhMoi) {
        for (var ri2 = 0; ri2 < mobData.rings.length; ri2++) {
          var RD = mobData.rings[ri2];
          var RG = ringGeomById(RD.id);
          if (!RG || !RD.terrain) continue;
          if (RG.outer.x1 < vx0 || RG.outer.x0 > vx1 ||
              RG.outer.y1 < vy0 || RG.outer.y0 > vy1) continue;
          ctx.beginPath();
          ctx.rect(X(RG.outer.x0), Y(RG.outer.y0),
            (RG.outer.x1 - RG.outer.x0) * s, (RG.outer.y1 - RG.outer.y0) * s);
          ctx.rect(X(RG.inner.x0), Y(RG.inner.y0),
            (RG.inner.x1 - RG.inner.x0) * s, (RG.inner.y1 - RG.inner.y0) * s);
          ctx.fillStyle = hexA(RD.terrain.tint, RD.terrain.alpha);
          ctx.fill('evenodd');
        }
        // Chấm chi tiết xác định theo ô lưới ~120 đơn vị: chấm nếu
        // hash%3==0, màu = tint vòng chứa ô, alpha 0.25, bán kính 3–6
        // theo hash. Chỉ các ô trong khung nhìn và trong vành 1 vòng.
        var CELL = 120;
        for (var dgy = Math.floor(vy0 / CELL) * CELL; dgy <= vy1; dgy += CELL) {
          for (var dgx = Math.floor(vx0 / CELL) * CELL; dgx <= vx1; dgx += CELL) {
            var dh = ((dgx * 73856093) ^ (dgy * 19349663)) >>> 0;
            if (dh % 3 !== 0) continue;
            var dcx = dgx + CELL / 2, dcy = dgy + CELL / 2, dotRing = null;
            for (var dr2 = 0; dr2 < mobData.rings.length; dr2++) {
              var DR = mobData.rings[dr2], DG = ringGeomById(DR.id);
              if (!DG) continue;
              if (dcx >= DG.outer.x0 && dcx <= DG.outer.x1 &&
                  dcy >= DG.outer.y0 && dcy <= DG.outer.y1 &&
                  (dcx < DG.inner.x0 || dcx > DG.inner.x1 ||
                   dcy < DG.inner.y0 || dcy > DG.inner.y1)) { dotRing = DR; break; }
            }
            if (!dotRing || !dotRing.terrain) continue;
            ctx.fillStyle = hexA(dotRing.terrain.tint, 0.25);
            ctx.beginPath();
            ctx.arc(X(dcx), Y(dcy), (3 + (dh % 4)) * s, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
      // Vật trong khung nhìn, xếp theo chân (như map.js objectsIn).
      var vis = [];
      var i, o;
      for (i = 0; i < mapData.objects.length; i++) {
        o = mapData.objects[i];
        if (o.x + o.w < vx0 || o.x > vx1 || o.y + o.h < vy0 || o.y > vy1) continue;
        vis.push(o);
      }
      for (i = 0; i < mapData.townObjects.length; i++) {
        o = mapData.townObjects[i];
        if (o.x + o.w < vx0 || o.x > vx1 || o.y + o.h < vy0 || o.y > vy1) continue;
        vis.push(o);
      }
      vis.sort(function (a, b) { return a.key - b.key; });
      for (i = 0; i < vis.length; i++) {
        o = vis[i];
        var oim = loadImg((o.town ? T.dir : O.dir) + '/o/' + o.i + '.png');
        if (!oim.complete || !oim.naturalWidth) continue;
        // Bóng tiếp đất (vật điểm rộng >= 40 đơn vị mới).
        if (!o.line && o.w >= 40) {
          ctx.fillStyle = 'rgba(0,0,0,0.28)';
          ctx.beginPath();
          ctx.ellipse(X(o.ax), Y(o.ay), o.w * 0.4 * s, Math.max(2, o.w * 0.11 * s), 0, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.drawImage(oim, X(o.x), Y(o.y), o.w * s, o.h * s);
      }
      // ---- Thành Ba Lăng ở tâm ----
      drawTown(W, vx0, vx1, vy0, vy1);
      // Tên thành ở quảng trường (nhỏ, không che người chơi lúc spawn).
      ctx.fillStyle = 'rgba(230,237,243,0.85)';
      ctx.font = 'bold 15px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Ba Lăng', X(CX), Y(CY - 550));
    } else if (mapFailed) {
      ctx.fillStyle = 'rgba(230,237,243,0.7)';
      ctx.font = '13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('không tải được map.json', X(CX), Y(CY));
    }

    // Thực thể: hình người / hình quái vẽ bằng khối đơn giản (TẠM — chưa phải
    // art VL1 thật, file .spr gốc không tái phân phối được). Nhìn vào phải ra
    // đang chơi game, không phải biểu đồ chấm.
    rendered.forEach(function (e, id) {
      var px = X(e.x), py = Y(e.y);
      if (px < -60 || px > w + 60 || py < -80 || py > h + 60) return;
      var dead = e.kind === 'mob' && e.state === 'dead';
      var isBoss = false, mobSize = 1; // boss / cỡ quái (dùng cho tên + thanh máu)
      // Bóng tiếp đất (quái vẽ bóng riêng to theo cỡ trong nhánh mob).
      if (e.kind !== 'mob') {
        ctx.fillStyle = 'rgba(0,0,0,0.30)';
        ctx.beginPath(); ctx.ellipse(px, py, 11 * s, 4 * s, 0, 0, Math.PI * 2); ctx.fill();
      }
      var figH; // chiều cao hình (đơn vị màn hình) để đặt tên + thanh máu phía trên
      if (e.kind === 'mob') {
        // Quái theo loại trong mob-data.json (TẠM — hình khối cơ bản đã
        // có, màu theo vòng, bóng tiếp đất; chờ hướng cố vấn art).
        // Không có mobData (tải lỗi) thì về lại quái đỏ 1 màu như cũ.
        var boss = bossFor(e, id);
        var typ = boss ? null : mobTypeFor(e, id);
        var mColor = boss ? boss.color : (typ ? typ.color : '#c0392b');
        var mDark = boss ? '#3a2f18' : (typ && typ.dark ? typ.dark : '#7b241c');
        var shape = boss ? boss.shape : (typ ? typ.shape : 'plain');
        isBoss = !!boss;
        if (boss && mobData && mobData.bossSize) mobSize = mobData.bossSize[boss.tier] || 1.8;
        else if (typ && typ.size) mobSize = typ.size;
        var u = s * mobSize; // đơn vị vẽ quái (đã nhân cỡ loại/boss)
        figH = 34 * u;
        // Bóng tiếp đất to theo cỡ.
        ctx.fillStyle = 'rgba(0,0,0,0.30)';
        ctx.beginPath(); ctx.ellipse(px, py, 11 * u, 4 * u, 0, 0, Math.PI * 2); ctx.fill();
        if (dead) {
          ctx.fillStyle = '#666666';
          ctx.beginPath(); ctx.ellipse(px, py - 4 * u, 15 * u, 6 * u, 0, 0, Math.PI * 2); ctx.fill();
        } else {
          // Cánh (vẽ trước thân để gốc cánh chìm dưới thân).
          if (shape === 'wings' || shape === 'fly') {
            ctx.fillStyle = shape === 'fly' ? 'rgba(255,255,255,0.45)' : mDark;
            ctx.beginPath(); ctx.ellipse(px - 15 * u, py - 16 * u, 11 * u, 5 * u, -0.5, 0, Math.PI * 2); ctx.fill();
            ctx.beginPath(); ctx.ellipse(px + 15 * u, py - 16 * u, 11 * u, 5 * u, 0.5, 0, Math.PI * 2); ctx.fill();
          }
          // Thân: bầu dục; snake thì thân dài nằm ngang.
          ctx.fillStyle = mColor;
          ctx.beginPath();
          if (shape === 'snake') ctx.ellipse(px, py - 10 * u, 22 * u, 8 * u, 0, 0, Math.PI * 2);
          else if (shape === 'fly') ctx.ellipse(px, py - 12 * u, 8 * u, 7 * u, 0, 0, Math.PI * 2);
          else ctx.ellipse(px, py - 13 * u, 15 * u, 13 * u, 0, 0, Math.PI * 2);
          ctx.fill();
          if (isBoss) { // viền vàng quanh thân boss
            ctx.strokeStyle = '#ffd479';
            ctx.lineWidth = Math.max(1, 2 * s);
            ctx.beginPath();
            if (shape === 'snake') ctx.ellipse(px, py - 10 * u, 22 * u, 8 * u, 0, 0, Math.PI * 2);
            else if (shape === 'fly') ctx.ellipse(px, py - 12 * u, 8 * u, 7 * u, 0, 0, Math.PI * 2);
            else ctx.ellipse(px, py - 13 * u, 15 * u, 13 * u, 0, 0, Math.PI * 2);
            ctx.stroke();
          }
          // Chi tiết nhỏ trên thân bầu dục sẵn có.
          ctx.fillStyle = mDark;
          if (shape === 'ears') {
            ctx.beginPath(); ctx.moveTo(px - 12 * u, py - 22 * u); ctx.lineTo(px - 16 * u, py - 32 * u); ctx.lineTo(px - 6 * u, py - 25 * u); ctx.closePath(); ctx.fill();
            ctx.beginPath(); ctx.moveTo(px + 12 * u, py - 22 * u); ctx.lineTo(px + 16 * u, py - 32 * u); ctx.lineTo(px + 6 * u, py - 25 * u); ctx.closePath(); ctx.fill();
          } else if (shape === 'horns') {
            ctx.beginPath(); ctx.moveTo(px - 10 * u, py - 22 * u);
            ctx.quadraticCurveTo(px - 22 * u, py - 34 * u, px - 26 * u, py - 27 * u);
            ctx.quadraticCurveTo(px - 17 * u, py - 23 * u, px - 6 * u, py - 22 * u);
            ctx.closePath(); ctx.fill();
            ctx.beginPath(); ctx.moveTo(px + 10 * u, py - 22 * u);
            ctx.quadraticCurveTo(px + 22 * u, py - 34 * u, px + 26 * u, py - 27 * u);
            ctx.quadraticCurveTo(px + 17 * u, py - 23 * u, px + 6 * u, py - 22 * u);
            ctx.closePath(); ctx.fill();
          } else if (shape === 'spikes') {
            for (var spi = -1; spi <= 1; spi++) {
              ctx.beginPath();
              ctx.moveTo(px + (spi * 9 - 4) * u, py - 22 * u);
              ctx.lineTo(px + spi * 9 * u, py - 31 * u);
              ctx.lineTo(px + (spi * 9 + 4) * u, py - 22 * u);
              ctx.closePath(); ctx.fill();
            }
          } else if (shape === 'shell') {
            ctx.beginPath(); ctx.ellipse(px, py - 15 * u, 12 * u, 8 * u, 0, Math.PI, 0); ctx.fill();
            ctx.strokeStyle = mDark; ctx.lineWidth = Math.max(1, 1.5 * s);
            ctx.beginPath(); ctx.moveTo(px - 12 * u, py - 15 * u); ctx.lineTo(px + 12 * u, py - 15 * u); ctx.stroke();
          }
          // Mắt (snake: mắt ở đầu trước bên phải).
          var ey = shape === 'snake' ? py - 12 * u : py - 16 * u;
          var ex1 = shape === 'snake' ? px + 13 * u : px - 5 * u;
          var ex2 = shape === 'snake' ? px + 18 * u : px + 5 * u;
          ctx.fillStyle = '#ffffff';
          ctx.beginPath(); ctx.arc(ex1, ey, 2.5 * u, 0, Math.PI * 2); ctx.fill();
          ctx.beginPath(); ctx.arc(ex2, ey, 2.5 * u, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#1a1a1a';
          ctx.beginPath(); ctx.arc(ex1, ey, 1.2 * u, 0, Math.PI * 2); ctx.fill();
          ctx.beginPath(); ctx.arc(ex2, ey, 1.2 * u, 0, Math.PI * 2); ctx.fill();
          if (isBoss) { // vương miện vàng nhỏ trên đầu boss
            ctx.fillStyle = '#ffd479';
            ctx.beginPath();
            ctx.moveTo(px - 9 * u, py - 24 * u);
            ctx.lineTo(px - 9 * u, py - 32 * u);
            ctx.lineTo(px - 4.5 * u, py - 27 * u);
            ctx.lineTo(px, py - 33 * u);
            ctx.lineTo(px + 4.5 * u, py - 27 * u);
            ctx.lineTo(px + 9 * u, py - 32 * u);
            ctx.lineTo(px + 9 * u, py - 24 * u);
            ctx.closePath(); ctx.fill();
          }
        }
      } else {
        // Người: thân áo + đầu + nón + kiếm (màu theo loại: bạn xanh dương, bot xanh lá).
        figH = 32 * s;
        ctx.fillStyle = e.kind === 'player' ? '#2f7fc4' : '#2e9e5b';
        ctx.beginPath();
        ctx.moveTo(px - 7 * s, py); ctx.lineTo(px - 5 * s, py - 20 * s);
        ctx.lineTo(px + 5 * s, py - 20 * s); ctx.lineTo(px + 7 * s, py); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#f2c89b'; // đầu
        ctx.beginPath(); ctx.arc(px, py - 25 * s, 6 * s, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = e.kind === 'player' ? '#8a6a4a' : '#3a5a3a'; // nón
        ctx.beginPath(); ctx.arc(px, py - 27 * s, 6.5 * s, Math.PI, 0); ctx.fill();
        ctx.strokeStyle = '#d7dde3'; // kiếm bên hông
        ctx.lineWidth = Math.max(1, 2 * s);
        ctx.beginPath(); ctx.moveTo(px + 7 * s, py - 13 * s); ctx.lineTo(px + 12 * s, py - 26 * s); ctx.stroke();
        if (id === myId) { // vòng trắng mỏng dưới chân để nhận ra mình
          ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.ellipse(px, py, 13 * s, 5 * s, 0, 0, Math.PI * 2); ctx.stroke();
        }
      }
      // Tên + thanh máu phía trên đầu. Quái: tên + cấp (e.lvl, nếu có);
      // boss: tên màu vàng. Thanh máu boss rộng hơn.
      ctx.font = '11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      var nameY = py - figH - 12;
      var label = e.name;
      if (e.kind === 'mob' && typeof e.lvl === 'number') label += ' · Lv.' + e.lvl;
      ctx.fillStyle = isBoss ? '#ffd479' : (id === myId ? '#ffffff' : 'rgba(230,237,243,0.9)');
      ctx.fillText(label, px, nameY);
      if (e.kind !== 'player' && e.maxHp && !dead) {
        var bw = isBoss ? 40 : 26, frac = Math.max(0, e.hp / e.maxHp);
        ctx.fillStyle = 'rgba(0,0,0,0.6)';
        ctx.fillRect(px - bw / 2, nameY + 3, bw, 4);
        ctx.fillStyle = frac > 0.3 ? '#3ddc84' : '#ff6b6b';
        ctx.fillRect(px - bw / 2, nameY + 3, bw * frac, 4);
      }
    });

    $('fps').textContent = fpsEMA.toFixed(1);
    $('frameMs').textContent = frameMsEMA.toFixed(1);
    $('tick').textContent = String(lastTick);
    $('ents').textContent = String(rendered.size);
    $('pos').textContent = playerPos ? Math.round(playerPos.x) + '/' + Math.round(playerPos.y) : '—';
    // HUD tối giản kiểu game: tên khu + thanh máu (chỉ cập nhật khi đổi).
    if (playerPos) {
      var an = areaName(playerPos.x, playerPos.y);
      if (an !== lastArea) { lastArea = an; $('area').textContent = an; }
      var hp = (typeof playerPos.hp === 'number') ? playerPos.hp : 100;
      var mhp = playerPos.maxHp || 100;
      var hf = Math.max(0, Math.min(1, hp / mhp));
      var hpPct = Math.round(hf * 100);
      if (hpPct !== lastHp) {
        lastHp = hpPct;
        $('hpBar').style.width = hpPct + '%';
        $('hpBar').style.background = hf > 0.3 ? '#3ddc84' : '#ff6b6b';
        $('hpText').textContent = Math.max(0, Math.round(hp)) + '/' + Math.round(mhp);
      }
    }
  }

  // ---- Demo trực quan (Huy lệnh 07/12/2026): màn hình đầu tiên phải như đang
  // chơi game — bảng đo + số kỹ thuật ẨN mặc định, chỉ hiện khi bấm F9 / nút Đo.
  // Đo cổng vẫn chạy ngầm (measure.step trong frame()).
  function areaName(x, y) {
    // Vòng chữ nhật bất cứ khi nào mapData.thanhMoi tồn tại (cả 3 demo):
    // trong hình chữ nhật thành -> 'Ba Lăng Huyện'; trong vành vòng k ->
    // tên vòng từ mobData nếu có, không có thì 'Vòng k · quái a–b';
    // ngoài hết -> 'Ngoài đảo'.
    if (mapData && mapData.thanhMoi) {
      var M = mapData.thanhMoi;
      var W = mapData.wall;
      if (x >= W.x0 && x <= W.x1 && y >= W.y0 && y <= W.y1) return 'Ba Lăng Huyện';
      for (var i = 0; i < M.rings.length; i++) {
        var R = M.rings[i];
        if (x >= R.outer.x0 && x <= R.outer.x1 && y >= R.outer.y0 && y <= R.outer.y1) {
          var RD = mobRingById(R.id);
          if (RD) return RD.name;
          return 'Vòng ' + R.id + ' · quái ' + R.lvlMin + '–' + R.lvlMax;
        }
      }
      return 'Ngoài đảo';
    }
    var dx = x - CX, dy = y - CY, r = Math.sqrt(dx * dx + dy * dy);
    if (r <= 1500) return 'Ba Lăng Huyện';
    if (r <= 7000) return 'Đồng Cỏ Xanh';
    if (r <= 11000) return 'Rừng Sương Mù';
    if (r <= 15000) return 'Núi Đá Đen';
    return 'Vực Hắc Ám';
  }
  function toggleMeasure() {
    var p = $('panel'), t = $('hudTech');
    var show = p.style.display === 'none';
    p.style.display = show ? 'block' : 'none';
    t.style.display = show ? 'block' : 'none';
  }
  window.addEventListener('keydown', function (ev) {
    if (ev.code === 'F9') { ev.preventDefault(); toggleMeasure(); }
  });
  $('btnDo').addEventListener('click', toggleMeasure);
  var dlgCloseBtn = $('dlgClose');
  if (dlgCloseBtn) dlgCloseBtn.addEventListener('click', closeDialog);

  function fmtRate(v) { return v === null ? '— (0 bước lớn)' : (v * 100).toFixed(2) + '%'; }
  function updatePanel() {
    var s = measure.summary();
    $('runTime').textContent = String(Math.floor((Date.now() - startMs) / 1000));
    $('mRows').textContent = String(s.rowsGate);
    $('mBig').textContent = String(s.bigGate);
    $('mJoined').textContent = String(s.joinedGate);
    $('mRate').textContent = fmtRate(s.joinedRate);
    $('mDat').textContent = String(s.datGate);
    $('mSnap').textContent = String(s.snapGate);
    $('mRaw').textContent = String(s.rawBigGate);
    $('mStarved').textContent = String(s.starved);
    $('mCatch').textContent = String(s.catchUpRows);
    $('mDisp').textContent = s.dispGate.n ? (s.dispGate.med + ' / ' + s.dispGate.p90 + ' / ' + s.dispGate.p99 + ' / ' + s.dispGate.max) : '—';
    $('mErr').textContent = String(errCount);
    var g = $('gate');
    if (s.gate.pass) { g.textContent = 'ĐẠT'; g.className = 'ok'; }
    else { g.textContent = 'CHƯA ĐẠT'; g.className = 'bad'; }
    var order = ['reset', 'chen', 'i-a', 'i-b', 'i-c', 'i-d', 'i-e', 'i-f', 'iv-run', 'iv-edge', 'v'];
    $('mClasses').textContent = order.map(function (c) { return c + ':' + s.byClassGate[c]; }).join('  ');
    $('mKinds').textContent = ['player', 'bot', 'mob'].map(function (k) {
      var pk = s.perKind[k];
      return k + ' dòng:' + pk.rows + ' bước lớn:' + pk.big + ' nối:' + pk.joined + ' DAT:' + pk.dat + ' snap:' + pk.snap;
    }).join('<br>');
    $('mErr').textContent = String(errCount);
  }

  function downloadJSON() {
    var blob = new Blob([JSON.stringify(measure.summary(), null, 2)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'gd0-do-luong.json';
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
  }
  $('btnJson').addEventListener('click', downloadJSON);
  $('btnCopy').addEventListener('click', function () {
    var t = JSON.stringify(measure.summary());
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t);
  });
  $('btnReset').addEventListener('click', function () {
    measure = new GD0Measure();
    startMs = Date.now();
    updatePanel();
  });

  // Cho công cụ đo ngoài (CDP) đọc: FPS + tóm tắt đo.
  window.__gd0 = {
    measure: function () { return measure.summary(); },
    fps: function () { return { fps: +fpsEMA.toFixed(1), frameMs: +frameMsEMA.toFixed(1), err: errCount }; },
    // Hook kiểm demo thành mới (không phải cheat): dời camera, liệt kê
    // vùng bấm được, bấm chuột thật tại tọa độ màn hình.
    goto: function (x, y) { cam.x = +x || CX; cam.y = +y || CY; camLock = true; },
    unlockCam: function () { camLock = false; return true; },
    zones: function () {
      if (!thanhMoi || !mapData || !mapData.thanhMoi) return { thanhMoi: false };
      var M = mapData.thanhMoi, out = { thanhMoi: true, houses: [], xaPhu: [], nguCat: null, pavilion: null };
      M.houses.forEach(function (h) { out.houses.push({ name: h.name, x: h.x, y: h.y, w: h.w, h: h.h }); });
      M.xaPhu.forEach(function (p) { out.xaPhu.push({ gate: p.gate, x: p.x, y: p.y }); });
      out.nguCat = { name: M.nguCat.name, x: M.nguCat.x, y: M.nguCat.y, w: M.nguCat.w, h: M.nguCat.h };
      out.pavilion = { x: M.pavilion.x, y: M.pavilion.y, size: M.pavilion.size };
      out.rings = M.rings.map(function (r) { return { id: r.id, lvlMin: r.lvlMin, lvlMax: r.lvlMax }; });
      out.bands = M.bands.length;
      return out;
    },
    clickAt: function (sx, sy) {
      var r = canvas.getBoundingClientRect();
      canvas.dispatchEvent(new MouseEvent('click', {
        clientX: r.left + sx, clientY: r.top + sy, bubbles: true }));
      return true;
    },
    dlg: function () {
      var d = document.getElementById('dlg');
      if (!d || d.style.display === 'none') return null;
      return { title: document.getElementById('dlgTitle').textContent,
               body: document.getElementById('dlgBody').textContent.slice(0, 500) };
    },
    player: function () { return playerPos ? { x: Math.round(playerPos.x), y: Math.round(playerPos.y) } : null; },
    // Hook __gd0 mới: thống kê quái/boss + vòng (đo CDP).
    mobs: function () {
      var out = { total: 0, bosses: 0, byRing: {} };
      rendered.forEach(function (e, id) {
        if (e.kind !== 'mob') return;
        var r = e.ring || 0;
        if (!out.byRing[r]) out.byRing[r] = { mobs: 0, bosses: 0 };
        out.total++;
        out.byRing[r].mobs++;
        if (bossFor(e, id)) { out.bosses++; out.byRing[r].bosses++; }
      });
      return out;
    },
    rings: function () {
      if (mobData && mobData.rings) {
        return mobData.rings.map(function (r) {
          return { id: r.id, name: r.name, lvlMin: r.lvlMin, lvlMax: r.lvlMax };
        });
      }
      if (mapData && mapData.thanhMoi) {
        return mapData.thanhMoi.rings.map(function (r) {
          return { id: r.id, name: 'Vòng ' + r.id, lvlMin: r.lvlMin, lvlMax: r.lvlMax };
        });
      }
      return [];
    },
    mobDataLoaded: function () { return !!mobData; },
  };

  connect();
  requestAnimationFrame(frame);
})();
