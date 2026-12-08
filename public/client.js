/* client.js — Client GĐ-0 + art2 (Giai đoạn 1, lát cắt thành Ba Lăng).
 * Viết mới 100%. Không copy code game cũ.
 *
 * Luật vẽ (đặc tả đóng băng, GĐ-0):
 * - Chỉ vẽ vị trí NỘI SUY giữa 2 trạng thái logic gần nhất, KHÔNG đọc
 *   thẳng vị trí logic. Bộ đệm trễ render ~100 ms.
 * - CẤM snap bắt kịp: nếu render tụt lại quá 250 ms so với mép snapshot
 *   mới nhất, chỉ được nhảy render time về mức tụt 120 ms (1 lần), và
 *   khung đó được ghi là catch-up (lớp iv-run trong bảng đo).
 * - Mọi lỗi console đều được đếm + gửi về máy chủ (cổng GĐ-0: 0 lỗi).
 *
 * Art2 (Giai đoạn 1, Huy lệnh 00:32 08/12/2026):
 * - Art mới sống trong public/art2/ (atlas 2048 + art2-data.js base64),
 *   sau cờ ?art=moi2 MẶC ĐỊNH TẮT. Không đổi mặc định khi chưa Huy duyệt.
 * - Cờ tắt: nền placeholder (đồng cỏ V1 xanh + đá quảng trường + tường
 *   procedural) — game vẫn chạy được sau khi gỡ tiles VL1 cũ (00:36).
 * - Cờ bật: nạp động art2-data.js, vẽ toàn bộ thành Ba Lăng (tường trim-sheet +
 *   4 cổng + 12 nhà khu + Ngự Cát + 24 tháp canh + 8 cây đào + Tháp Thí Luyện
 *   giữa quảng trường + 4 Xa phu + sói V1 + boss Lang Vương) với Y-sort chuẩn:
 *   danh sách vẽ theo chân Y; vật cao tách 2 (phần dưới vào Y-sort,
 *   phần trên vẽ đè lên thực thể); cổng là 1 vật trong danh sách.
 * - Tháp Thí Luyện (Huy chốt 02:20 08/12/2026): lầu giữa thành CHÍNH LÀ Ải
 *   Thí Luyện — tháp 10 tầng tượng trưng, cửa vòm vàng nổi bật, bấm vào mở Ải Thí Luyện.
 * - Sói/boss chạy walk 8 khung, đổi khung theo bước đi, lật sprite theo
 *   hướng di chuyển (mẫu gốc quay trái).
 * - KHÔNG còn ?tuong= / ?thanh=moi, KHÔNG nạp tiles map53/map37, KHÔNG
 *   tint/dot vòng, KHÔNG vật o/ VL1 cũ (đã dời sang tu-lieu-tham-chieu/).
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
  var CX = 16000, CY = 16000; // tam map 32k + tam thanh (map 32.000, Huy lenh 00:53 08/12/2026)
  var cam = { x: CX, y: CY, scale: 1.2 }; // zoom mac dinh 1.2 ~ khung nhin 1600x750 don vi the gioi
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
  var frameNo = 0;             // tăng mỗi frame trong draw()

  // ---- Art2 (?art=moi2, MẶC ĐỊNH TẮT) ----
  var art2 = (function () {
    try { return /[?&]art=moi2/.test(location.search || ''); }
    catch (e) { return false; }
  })();
  var art2Img = null;          // Image atlas (data URL base64)
  var art2Frames = null;       // __ART2.frames
  var art2Ready = false, art2Failed = false;
  if (art2) {
    var sc = document.createElement('script');
    sc.src = 'art2/art2-data.js';
    sc.onload = function () {
      try {
        var A = window.__ART2;
        if (A && A.atlas && A.frames) {
          art2Frames = A.frames;
          art2Img = new Image();
          art2Img.onload = function () { art2Ready = true; };
          art2Img.onerror = function () { art2Failed = true; };
          art2Img.src = A.atlas;
        } else art2Failed = true;
      } catch (e) { art2Failed = true; }
    };
    sc.onerror = function () { art2Failed = true; };
    document.head.appendChild(sc);
  }
  var hudT = document.getElementById('hudTitle');
  if (hudT) hudT.textContent = art2 ?
    'Chiến Võ Lâm Xưa (mới) — GĐ-0 · art2 thành Ba Lăng (?art=moi2)' :
    'Chiến Võ Lâm Xưa (mới) — GĐ-0 · nền placeholder';

  // ---- Nhân vật môn phái (?art=moi2, Giai đoạn 2, 08/12/2026) ----
  // Atlas nhân vật RIÊNG (art2/art2-char-data.js, __ART2_CHAR, 270 khung,
  // 10 phái Võ Lâm 1). Chỉ nạp khi cờ art2 bật; cờ tắt: người chơi giữ
  // khối placeholder cũ. Không đụng atlas thành / server.
  var SECTS = [
    { slug: 'thieulam', name: 'Thiếu Lâm', elem: 'Kim', weapon: 'Phật chưởng' },
    { slug: 'thienvuong', name: 'Thiên Vương', elem: 'Kim', weapon: 'Thương + cờ' },
    { slug: 'duongmon', name: 'Đường Môn', elem: 'Mộc', weapon: 'Quạt + phi tiêu' },
    { slug: 'ngudoc', name: 'Ngũ Độc', elem: 'Mộc', weapon: 'Song xà' },
    { slug: 'ngami', name: 'Nga Mi', elem: 'Thủy', weapon: 'Kiếm Nga Mi' },
    { slug: 'thuyyen', name: 'Thúy Yên', elem: 'Thủy', weapon: 'Liềm + tuyết' },
    { slug: 'caibang', name: 'Cái Bang', elem: 'Hỏa', weapon: 'Gậy' },
    { slug: 'thiennhan', name: 'Thiên Nhẫn', elem: 'Hỏa', weapon: 'Đao lửa' },
    { slug: 'vodang', name: 'Võ Đang', elem: 'Thổ', weapon: 'Kiếm Võ Đang' },
    { slug: 'conlon', name: 'Côn Lôn', elem: 'Thổ', weapon: 'Kiếm' },
  ];
  var mySect = 'thieulam'; // mặc định Thiếu Lâm
  // ?phai=<slug> chọn trước 1 phái (chỉ client, để xem mắt nhanh).
  try {
    var _pm = /[?&]phai=([a-z]+)/.exec(location.search || '');
    if (_pm) {
      for (var _si = 0; _si < SECTS.length; _si++) {
        if (SECTS[_si].slug === _pm[1]) { mySect = _pm[1]; break; }
      }
    }
  } catch (e) {}
  var charImg = null;          // Image atlas nhân vật (data URL base64)
  var charFrames = null;       // __ART2_CHAR.frames
  var charReady = false, charFailed = false;
  if (art2) {
    var sc2 = document.createElement('script');
    sc2.src = 'art2/art2-char-data.js';
    sc2.onload = function () {
      try {
        var C = window.__ART2_CHAR;
        if (C && C.atlas && C.frames) {
          charFrames = C.frames;
          charImg = new Image();
          charImg.onload = function () { charReady = true; };
          charImg.onerror = function () { charFailed = true; };
          charImg.src = C.atlas;
        } else charFailed = true;
      } catch (e) { charFailed = true; }
    };
    sc2.onerror = function () { charFailed = true; };
    document.head.appendChild(sc2);
  }
  // Bộ chọn phái lúc vào game: 10 nút phái, mặc định Thiếu Lâm, chỉ client.
  // Hiện khi ?art=moi2 (atlas nhân vật chỉ tồn tại ở chế độ này).
  function buildSectPicker() {
    var box = document.getElementById('sectPick');
    var btns = document.getElementById('sectBtns');
    var go = document.getElementById('sectGo');
    if (!box || !btns || !go) return;
    for (var i = 0; i < SECTS.length; i++) {
      (function (s) {
        var b = document.createElement('button');
        b.textContent = s.name + ' · ' + s.elem + ' · ' + s.weapon;
        b.setAttribute('data-slug', s.slug);
        if (s.slug === mySect) b.className = 'sel';
        b.addEventListener('click', function () {
          mySect = s.slug;
          var all = btns.querySelectorAll('button');
          for (var j = 0; j < all.length; j++) {
            all[j].className = (all[j].getAttribute('data-slug') === mySect) ? 'sel' : '';
          }
        });
        btns.appendChild(b);
      })(SECTS[i]);
    }
    go.addEventListener('click', function () { box.style.display = 'none'; });
    box.style.display = 'block';
    // Người chơi giờ là sprite phái (không còn khối xanh dương) — sửa dòng
    // chú thích cuối trang cho khớp (chỉ khi cờ art2 bật).
    var help = document.getElementById('help');
    if (help) {
      help.innerHTML = 'Di chuyển: <b>WASD / mũi tên</b> · Click chuột: đi tới điểm · ' +
        'Lăn chuột: zoom · <b>F9</b>: bảng đo<br>' +
        'Bạn = nhân vật phái đã chọn (vòng trắng dưới chân) · Xanh lá = bot · Đỏ = quái · Xám = quái chết';
    }
  }
  if (art2) buildSectPicker();

  var mapData = null;          // fetch('map.json') -> {wall, thanhMoi, ...}
  var mapFailed = false;
  fetch('map.json').then(function (r) { return r.json(); }).then(function (j) {
    mapData = j;
  }).catch(function () { mapFailed = true; });
  // Dữ liệu vòng/quái/boss (mob-data.json) — chỉ đọc tên vòng/quái/boss
  // cho areaName + tên quái; KHÔNG tô tint/dot vòng nữa.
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

  // ---- Đối thoại: bấm nhà khu / Xa phu / lầu / Ngự Cát mở đối thoại
  // (không đi tới). Dùng dữ liệu map.json (thanhMoi), không đổi logic tele.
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
             y: Math.round((R.outer.y0 + R.inner.y1) / 2) };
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
    if (!mapData || !mapData.thanhMoi) return false;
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
      if (Math.abs(wx - xp.x) <= 70 && Math.abs(wy - xp.y) <= 70) {
        openXaPhu(xp);
        return true;
      }
    }
    var pv = M.pavilion;
    if (Math.abs(wx - pv.x) <= 200 && Math.abs(wy - pv.y) <= 260) {
      openDialog('Ải Thí Luyện — Tháp Ba Lăng',
        '<p>Tháp thí luyện cao nhất thành — 10 tầng tượng trưng, cửa vòm vàng. ' +
        'Vào ải để thử thách bản thân, leo từng tầng tháp.</p>' +
        '<p><button id="btnVaoAi" style="margin:2px;padding:6px 10px">Vào Ải Thí Luyện</button></p>' +
        '<p style="color:#8b949e;font-size:12px">Quảng trường này cũng là sân đấu lôi đài.</p>');
      var btnAi = document.getElementById('btnVaoAi');
      if (btnAi) btnAi.addEventListener('click', function () {
        openDialog('Ải Thí Luyện — Tháp Ba Lăng',
          '<p>Ải Thí Luyện chưa mở — tháp đang hoàn thiện, sẽ mở ở phần sau.</p>');
      });
      return true;
    }
    return false;
  }
  canvas.addEventListener('click', function (ev) {
    var w = screenToWorld(ev.clientX, ev.clientY);
    // Bấm nhà/Xa phu/lầu/Ngự Cát thì mở đối thoại, KHÔNG đi tới.
    if (handleZoneClick(w.x, w.y)) return;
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

  // ---- Art2: vẽ sprite từ atlas ----
  function a2(name) { return art2Frames ? art2Frames[name] : null; }
  // Vẽ 1 frame atlas, pivot (chân) đặt tại (footX, footY) thế giới.
  // dw/dh: kích thước đích (đơn vị thế giới). flip: lật ngang quanh chân.
  function drawA2(name, footX, footY, dw, dh, flip) {
    var f = a2(name);
    if (!f || !art2Img) return false;
    var s = cam.scale;
    var ox = canvas.width / 2 - cam.x * s, oy = canvas.height / 2 - cam.y * s;
    function X(x) { return x * s + ox; }
    function Y(y) { return y * s + oy; }
    var dx = X(footX) - f.pivot.x * (dw / f.w) * s;
    var dy = Y(footY) - f.pivot.y * (dh / f.h) * s;
    if (!flip) {
      ctx.drawImage(art2Img, f.x, f.y, f.w, f.h, dx, dy, dw * s, dh * s);
    } else {
      ctx.save();
      ctx.translate(X(footX), 0);
      ctx.scale(-1, 1);
      ctx.translate(-X(footX), 0);
      ctx.drawImage(art2Img, f.x, f.y, f.w, f.h, dx, dy, dw * s, dh * s);
      ctx.restore();
    }
    return true;
  }
  // Vẽ 1 phần của frame (tách vật cao): isUpper=false → phần dưới (từ cắt
  // tới đáy, chân ở footY); isUpper=true → phần trên (từ đỉnh tới cắt).
  // cutFrac: tỉ lệ phần trên (từ đỉnh frame). dw/dh là kích thước KHUNG ĐẦY
  // ĐỦ (để pivot tính đúng); phần vẽ ra là lát cắt tương ứng.
  function drawA2Part(name, footX, footY, dw, dh, cutFrac, isUpper, flip) {
    var f = a2(name);
    if (!f || !art2Img) return false;
    var s = cam.scale;
    var ox = canvas.width / 2 - cam.x * s, oy = canvas.height / 2 - cam.y * s;
    function X(x) { return x * s + ox; }
    function Y(y) { return y * s + oy; }
    var cutSrc = Math.round(f.h * cutFrac);
    var dxFull = X(footX) - f.pivot.x * (dw / f.w) * s;
    var dyFull = Y(footY) - f.pivot.y * (dh / f.h) * s;
    var srcY, srcH, dstY, dstH;
    if (isUpper) {
      srcY = f.y; srcH = cutSrc;
      dstY = dyFull; dstH = cutSrc * (dh / f.h) * s;
    } else {
      srcY = f.y + cutSrc; srcH = f.h - cutSrc;
      dstY = dyFull + cutSrc * (dh / f.h) * s;
      dstH = (f.h - cutSrc) * (dh / f.h) * s;
    }
    if (!flip) {
      ctx.drawImage(art2Img, f.x, srcY, f.w, srcH, dxFull, dstY, dw * s, dstH);
    } else {
      ctx.save();
      ctx.translate(X(footX), 0);
      ctx.scale(-1, 1);
      ctx.translate(-X(footX), 0);
      ctx.drawImage(art2Img, f.x, srcY, f.w, srcH, dxFull, dstY, dw * s, dstH);
      ctx.restore();
    }
    return true;
  }

  // ---- Nhân vật môn phái (Giai đoạn 2): tra cứu + vẽ từ atlas riêng ----
  function a2c(name) { return charFrames ? charFrames[name] : null; }
  // Vẽ 1 frame nhân vật, pivot chân tại (footX, footY) thế giới.
  // dw/dh lấy theo ĐÚNG kích thước frame đã trim (từng frame khác nhau —
  // Thiên Vương cao ~159, các phái khác ~125-131; không giả định đồng nhất).
  // flip: lật ngang toàn bộ sprite quanh chân. 1px = 1 đơn vị thế giới.
  function drawCharA2(name, footX, footY, flip) {
    var f = a2c(name);
    if (!f || !charImg) return false;
    var s = cam.scale;
    var ox = canvas.width / 2 - cam.x * s, oy = canvas.height / 2 - cam.y * s;
    function X(x) { return x * s + ox; }
    function Y(y) { return y * s + oy; }
    var dx = X(footX) - f.pivot.x * s;
    var dy = Y(footY) - f.pivot.y * s;
    if (!flip) {
      ctx.drawImage(charImg, f.x, f.y, f.w, f.h, dx, dy, f.w * s, f.h * s);
    } else {
      ctx.save();
      ctx.translate(X(footX), 0);
      ctx.scale(-1, 1);
      ctx.translate(-X(footX), 0);
      ctx.drawImage(charImg, f.x, f.y, f.w, f.h, dx, dy, f.w * s, f.h * s);
      ctx.restore();
    }
    return true;
  }
  // Hướng + khung walk của nhân vật theo vị trí (mẫu walkFrameFor của sói):
  // xuống = mặt trước, lên = sau lưng, trái/phải = nghiêng. Mẫu nghiêng
  // quay PHẢI (kiểm mắt side-key 08/12/2026) — đi sang trái thì lật toàn
  // bộ sprite; đi thì chạy 8 khung walk, đứng thì key frame.
  var charState = new Map(); // id -> {px, py, phase, dir, flip}
  function charDirFor(id, x, y) {
    var st = charState.get(id);
    if (!st) { st = { px: x, py: y, phase: 0, dir: 'front', flip: false }; charState.set(id, st); }
    var dx = x - st.px, dy = y - st.py;
    var dist = Math.sqrt(dx * dx + dy * dy);
    if (dist > 0.5) {
      st.phase += dist / 12; // ~12 đơn vị thế giới / khung (như sói)
      if (Math.abs(dx) >= Math.abs(dy)) {
        st.dir = 'side';
        if (dx > 2) st.flip = false;      // sang phải: mẫu gốc, không lật
        else if (dx < -2) st.flip = true; // sang trái: lật toàn bộ sprite
      } else if (dy > 0) st.dir = 'front'; // xuống = mặt trước
      else if (dy < 0) st.dir = 'back';    // lên = sau lưng
      st.px = x; st.py = y;
    }
    var moving = dist > 0.5;
    return { dir: st.dir, frame: Math.floor(st.phase) % 8, flip: st.flip, moving: moving };
  }

  // ---- Nền placeholder (cờ art2 tắt hoặc atlas chưa tải xong) ----
  var plazaCv = null; // cache offscreen: lát đá quảng trường vẽ 1 lần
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
  function plazaCanvas(M) {
    if (plazaCv) return plazaCv;
    plazaCv = document.createElement('canvas');
    plazaCv.width = M.plaza.x1 - M.plaza.x0;
    plazaCv.height = M.plaza.y1 - M.plaza.y0;
    var pc = plazaCv.getContext('2d');
    stonePattern(pc, plazaCv.width, plazaCv.height, 7, 34, 26, 18);
    for (var pi = 0; pi < 24; pi++) {
      var ppx = ((pi * 911) % (plazaCv.width - 200));
      var ppy = ((pi * 613) % (plazaCv.height - 140));
      pc.fillStyle = (pi % 2) ? 'rgba(0,0,0,0.07)' : 'rgba(255,255,255,0.05)';
      pc.fillRect(ppx, ppy, 200, 140);
    }
    pc.strokeStyle = 'rgba(0,0,0,0.14)';
    pc.lineWidth = 12;
    pc.beginPath(); pc.arc(600, 450, 260, 0, Math.PI * 2); pc.stroke();
    pc.strokeStyle = 'rgba(255,255,255,0.10)';
    pc.lineWidth = 6;
    pc.beginPath(); pc.arc(600, 450, 300, 0, Math.PI * 2); pc.stroke();
    pc.strokeStyle = 'rgba(0,0,0,0.10)';
    pc.lineWidth = 8;
    pc.beginPath(); pc.arc(600, 450, 220, 0, Math.PI * 2); pc.stroke();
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
    return plazaCv;
  }
  // Lát đá 1 hình chữ nhật (quảng trường / đường qua cổng): art2 thì dùng
  // frame paving lát lặp; placeholder thì dùng canvas đá procedural.
  function drawPavingRect(x0, y0, x1, y1) {
    var s = cam.scale;
    var ox = canvas.width / 2 - cam.x * s, oy = canvas.height / 2 - cam.y * s;
    function X(x) { return x * s + ox; }
    function Y(y) { return y * s + oy; }
    var f = a2('paving');
    if (art2Ready && f) {
      ctx.save();
      ctx.beginPath(); ctx.rect(X(x0), Y(y0), (x1 - x0) * s, (y1 - y0) * s); ctx.clip();
      var tw = 512 * s, th = 512 * s;
      for (var yy = Y(y0); yy < Y(y1); yy += th) {
        for (var xx = X(x0); xx < X(x1); xx += tw) {
          ctx.drawImage(art2Img, f.x, f.y, f.w, f.h, xx, yy, tw, th);
        }
      }
      ctx.restore();
      return;
    }
    // Placeholder: mảng đá xám (mạch tối + viên lệch tông, hash xác định).
    ctx.fillStyle = '#6f6a5c';
    ctx.fillRect(X(x0), Y(y0), (x1 - x0) * s, (y1 - y0) * s);
    var cw = 46, ch = 34;
    for (var iy = 0; iy * ch < (y1 - y0); iy++) {
      var off = (iy % 2) ? cw / 2 : 0;
      for (var ix = -1; ix * cw < (x1 - x0) + cw; ix++) {
        var sx = x0 + ix * cw + off, sy = y0 + iy * ch;
        if (sx >= x1 || sx + cw <= x0) continue;
        var hh = ((ix * 73856093) ^ (iy * 19349663) ^ (7 * 83492791)) >>> 0;
        var dv = (hh % 25) - 12;
        ctx.fillStyle = 'rgb(' + (163 + dv) + ',' + (156 + dv) + ',' + (139 + dv) + ')';
        var ax = Math.max(sx, x0), ay = Math.max(sy, y0);
        var bx = Math.min(sx + cw, x1), by = Math.min(sy + ch, y1);
        ctx.fillRect(X(ax) + 1.5 * s, Y(ay) + 1.5 * s,
          Math.max(0, bx - ax - 3) * s, Math.max(0, by - ay - 3) * s);
      }
    }
  }
  // ---- Tường: trim-sheet art2 (lặp ngang/dọc) hoặc band procedural ----
  function drawTrimH(wx0, wx1, footY) {
    var f = a2('walltrim');
    var s = cam.scale;
    var ox = canvas.width / 2 - cam.x * s, oy = canvas.height / 2 - cam.y * s;
    function X(x) { return x * s + ox; }
    function Y(y) { return y * s + oy; }
    if (art2Ready && f) {
      var x0s = X(wx0), x1s = X(wx1), yTop = Y(footY - 160), h = 160 * s;
      ctx.save();
      ctx.beginPath(); ctx.rect(x0s, yTop, x1s - x0s, h); ctx.clip();
      var wpx = 512 * s;
      for (var x = x0s; x < x1s; x += wpx) {
        ctx.drawImage(art2Img, f.x, f.y, f.w, f.h, x, yTop, wpx, h);
      }
      ctx.restore();
      return;
    }
    // Placeholder: dải tường đá xám + mạch gạch + mép sáng + răng tường.
    var t = 90;
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillRect(X(wx0) + 16 * s, Y(footY - t) + 20 * s, (wx1 - wx0) * s, t * s);
    ctx.fillStyle = '#6e6a63';
    ctx.fillRect(X(wx0), Y(footY - t), (wx1 - wx0) * s, t * s);
    ctx.strokeStyle = 'rgba(0,0,0,0.22)';
    ctx.lineWidth = 1;
    var p;
    for (p = footY - t + 22; p < footY; p += 22) {
      ctx.beginPath(); ctx.moveTo(X(wx0), Y(p)); ctx.lineTo(X(wx1), Y(p)); ctx.stroke();
    }
    for (var i = 0; i * 44 < (wx1 - wx0); i++) {
      p = wx0 + i * 44 + ((Math.floor((footY - t) / 22) % 2) ? 22 : 0);
      if (p > wx0 && p < wx1) {
        ctx.beginPath(); ctx.moveTo(X(p), Y(footY - t)); ctx.lineTo(X(p), Y(footY)); ctx.stroke();
      }
    }
    ctx.fillStyle = '#9a948a';
    ctx.fillRect(X(wx0), Y(footY - t), (wx1 - wx0) * s, 8 * s);
    ctx.fillStyle = '#7a746c';
    var n = Math.floor((wx1 - wx0) / 110);
    for (var j = 0; j <= n; j++) {
      var c = wx0 + j * 110;
      ctx.fillRect(X(c - 17), Y(footY - t / 2 - 15), 34 * s, 30 * s);
    }
  }
  function drawTrimV(wy0, wy1, bandX, dir) {
    // Tường dọc: xoay trim 90°. dir=-1: tường tây (răng hướng tây);
    // dir=+1: tường đông (răng hướng đông). bandX: mép ngoài của dải tường.
    var f = a2('walltrim');
    var s = cam.scale;
    var ox = canvas.width / 2 - cam.x * s, oy = canvas.height / 2 - cam.y * s;
    function X(x) { return x * s + ox; }
    function Y(y) { return y * s + oy; }
    var len = wy1 - wy0;
    if (art2Ready && f) {
      var wpx = 512 * s, hpx = 160 * s;
      ctx.save();
      if (dir < 0) { // tây: translate (bandX-35, wy1), rotate -90°
        ctx.translate(X(bandX - 35), Y(wy1));
        ctx.rotate(-Math.PI / 2);
      } else { // đông: translate (bandX+35, wy0), rotate +90°
        ctx.translate(X(bandX + 35), Y(wy0));
        ctx.rotate(Math.PI / 2);
      }
      ctx.beginPath(); ctx.rect(0, 0, len * s, hpx); ctx.clip();
      for (var x = 0; x < len * s; x += wpx) {
        ctx.drawImage(art2Img, f.x, f.y, f.w, f.h, x, 0, wpx, hpx);
      }
      ctx.restore();
      return;
    }
    // Placeholder: dải dọc (đặt ngang 90 đơn vị, mạch dọc).
    var t = 90;
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillRect(X(bandX - t) + 16 * s, Y(wy0) + 20 * s, t * s, (wy1 - wy0) * s);
    ctx.fillStyle = '#6e6a63';
    ctx.fillRect(X(bandX - t), Y(wy0), t * s, (wy1 - wy0) * s);
    ctx.strokeStyle = 'rgba(0,0,0,0.22)';
    ctx.lineWidth = 1;
    var p;
    for (p = bandX - t + 22; p < bandX; p += 22) {
      ctx.beginPath(); ctx.moveTo(X(p), Y(wy0)); ctx.lineTo(X(p), Y(wy1)); ctx.stroke();
    }
    ctx.fillStyle = '#9a948a';
    ctx.fillRect(X(bandX - t), Y(wy0), 8 * s, (wy1 - wy0) * s);
    ctx.fillStyle = '#7a746c';
    var n = Math.floor((wy1 - wy0) / 110);
    for (var j = 0; j <= n; j++) {
      var c = wy0 + j * 110;
      ctx.fillRect(X(bandX - t / 2 - 15), Y(c - 17), 30 * s, 34 * s);
    }
  }
  // ---- Tháp canh: vị trí procedural từ hình học tường (16 tháp) ----
  function towerList(W) {
    var list = [];
    var cx = CX, g = W.gate / 2, t = W.thick;
    var cornerDirs = [[-0.7071, -0.7071], [0.7071, -0.7071], [-0.7071, 0.7071], [0.7071, 0.7071]];
    var corners = [[W.x0, W.y0], [W.x1, W.y0], [W.x0, W.y1], [W.x1, W.y1]];
    for (var ti = 0; ti < 4; ti++) {
      list.push({ x: corners[ti][0], y: corners[ti][1],
        dx: cornerDirs[ti][0], dy: cornerDirs[ti][1], ts: 220 });
    }
    function addWallTowers(fixed, isHoriz, d, perSeg) {
      var segs = isHoriz ?
        [[W.x0, cx - g], [cx + g, W.x1]] :
        [[W.y0, CY - g], [CY + g, W.y1]];
      for (var si2 = 0; si2 < 2; si2++) {
        var a = segs[si2][0] + 110, b = segs[si2][1] - 110;
        for (var fx = 1; fx <= perSeg; fx++) {
          var v = a + (b - a) * fx / (perSeg + 1);
          if (isHoriz) list.push({ x: v, y: fixed, dx: d[0], dy: d[1], ts: 140 });
          else list.push({ x: fixed, y: v, dx: d[0], dy: d[1], ts: 140 });
        }
      }
    }
    // Thành đầy đủ: tháp san sát (Bắc/Nam 6, Tây/Đông 4 mỗi phía + 4 góc = 24).
    addWallTowers(W.y0 + t / 2, true, [0, -1], 3);  // Bắc
    addWallTowers(W.y1 - t / 2, true, [0, 1], 3);   // Nam
    addWallTowers(W.x0 + t / 2, false, [-1, 0], 2); // Tây
    addWallTowers(W.x1 - t / 2, false, [1, 0], 2);  // Đông
    return list;
  }
  // ---- Sói/boss đi bộ: trạng thái theo thực thể / demo ----
  var walkState = new Map(); // id -> {px, py, phase, flip}
  function walkFrameFor(id, x, y, isBoss) {
    var st = walkState.get(id);
    if (!st) { st = { px: x, py: y, phase: 0, flip: false }; walkState.set(id, st); }
    var dx = x - st.px, dy = y - st.py;
    var dist = Math.sqrt(dx * dx + dy * dy);
    if (dist > 0.5) {
      st.phase += dist / 12; // ~12 đơn vị thế giới / khung
      if (dx > 2) st.flip = true;   // đi sang phải → lật (mẫu gốc quay trái)
      else if (dx < -2) st.flip = false;
      st.px = x; st.py = y;
    }
    var moving = dist > 0.5;
    return { frame: Math.floor(st.phase) % 8, flip: st.flip, moving: moving };
  }
  // Sói/boss demo đi vòng tròn (cảnh kiểm art2): vị trí xác định theo giờ.
  function demoWalker(cx0, cy0, rx, ry, periodMs, isBoss) {
    var now = Date.now();
    var ang = (now % periodMs) / periodMs * Math.PI * 2;
    var x = cx0 + rx * Math.cos(ang);
    var y = cy0 + ry * Math.sin(ang);
    // Hướng di chuyển = tiếp tuyến: dx/dang = -rx*sin, dy/dang = ry*cos.
    var vx = -rx * Math.sin(ang), vy = ry * Math.cos(ang);
    var flip = vx > 0; // mẫu gốc quay trái; đi sang phải thì lật
    var distPerMs = Math.sqrt(vx * vx + vy * vy) * (Math.PI * 2 / periodMs);
    var phase = (now * distPerMs) / 12;
    return { x: x, y: y, frame: Math.floor(phase) % 8, flip: flip, moving: true };
  }
  function drawMobSprite(e, id, px, py, s, isBoss) {
    // Quái V1 (sói / boss Lang Vương) bằng sprite art2; vòng khác giữ hình khối cũ.
    if (!art2Ready) return false;
    if (e.ring !== 1) return false;
    var w = walkFrameFor(id, e.x, e.y, isBoss);
    var name = isBoss ? 'bosswalk_' + w.frame : 'wolfwalk_' + w.frame;
    if (!w.moving) name = isBoss ? 'bosskey' : 'wolfkey';
    var dw = isBoss ? 384 : 256, dh = isBoss ? 384 : 256;
    // Bóng tiếp đất 1px vẽ bằng code (chuẩn art bible).
    ctx.fillStyle = 'rgba(0,0,0,0.30)';
    ctx.beginPath(); ctx.ellipse(px, py, (isBoss ? 22 : 11) * s, 4 * s, 0, 0, Math.PI * 2); ctx.fill();
    return drawA2(name, e.x, e.y, dw, dh, w.flip);
  }

  // ---- Vẽ cảnh: nền + Y-sort (chân Y) + phần trên vật cao ----
  function draw() {
    frameNo++;
    var w = canvas.width, h = canvas.height;
    var s = cam.scale, ox = w / 2 - cam.x * s, oy = h / 2 - cam.y * s;
    function X(x) { return x * s + ox; }
    function Y(y) { return y * s + oy; }
    // Nền đồng cỏ V1 (xanh) — hiện trong lúc map.json chưa tải xong.
    ctx.fillStyle = '#62694b';
    ctx.fillRect(0, 0, w, h);
    if (!mapData) {
      if (mapFailed) {
        ctx.fillStyle = 'rgba(230,237,243,0.7)';
        ctx.font = '13px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('không tải được map.json', X(CX), Y(CY));
      }
      drawHudOnly();
      return;
    }
    var W = mapData.wall, M = mapData.thanhMoi;
    var vx0 = cam.x - w / 2 / s, vx1 = cam.x + w / 2 / s;
    var vy0 = cam.y - h / 2 / s, vy1 = cam.y + h / 2 / s;
    var cx = CX, g = W.gate / 2, t = W.thick;

    // 1. Nền đất: quảng trường + đường đá qua 4 cổng.
    if (art2Ready) {
      drawPavingRect(M.plaza.x0, M.plaza.y0, M.plaza.x1, M.plaza.y1);
    } else {
      var pcv = plazaCanvas(M);
      ctx.drawImage(pcv, X(M.plaza.x0), Y(M.plaza.y0),
        (M.plaza.x1 - M.plaza.x0) * s, (M.plaza.y1 - M.plaza.y0) * s);
    }
    // SỬA 02:20 08/12/2026: drawPavingRect(x0,y0,x1,y1) — trước đây truyền
    // (rộng, cao) vào chỗ (x1, y1) nên đường đá qua cổng KHÔNG vẽ ra.
    drawPavingRect(cx - g, W.y0 - 60, cx + g, W.y0 + t + 60);
    drawPavingRect(cx - g, W.y1 - t - 60, cx + g, W.y1 + 60);
    drawPavingRect(14480, CY - g, W.x0 + t + 60, CY + g); // tây: kéo tới shop Ngự Cát
    drawPavingRect(W.x1 - t - 60, CY - g, W.x1 + 60, CY + g);
    // Ranh giới 8 vòng (đường mỏng nhạt + nhãn tầng quái) — không tô tint.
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

    // 2. Danh sách vẽ Y-sort + phần trên vật cao (vẽ sau tất cả).
    var drawList = []; // {y, fn}
    var upperList = []; // {fn}
    function addSingle(y, fn) { drawList.push({ y: y, fn: fn }); }
    // Vật cao tách 2: phần dưới (từ cắt tới đáy) vào Y-sort, phần trên vẽ sau.
    function addSplit(name, footX, footY, dw, dh, cutFrac, flip) {
      if (!art2Ready || !a2(name)) return false;
      addSingle(footY, function () {
        drawA2Part(name, footX, footY, dw, dh, cutFrac, false, flip);
      });
      upperList.push(function () {
        drawA2Part(name, footX, footY, dw, dh, cutFrac, true, flip);
      });
      return true;
    }
    // Tường: 4 phía, chừa cổng. N/S: 1 mục mỗi đoạn (chân = mép nam dải
    // tường). W/E: cắt khúc 512 để chân Y đúng theo chiều dài tường.
    var segsH = [[W.x0, cx - g], [cx + g, W.x1]];
    for (var si = 0; si < 2; si++) {
      (function (a, b) {
        addSingle(W.y0 + t, function () { drawTrimH(a, b, W.y0 + t); });
        addSingle(W.y1, function () { drawTrimH(a, b, W.y1); });
      })(segsH[si][0], segsH[si][1]);
    }
    var segsV = [[W.y0, CY - g], [CY + g, W.y1]];
    for (var vi = 0; vi < 2; vi++) {
      (function (a, b) {
        var y = a;
        while (y < b) {
          var y1 = Math.min(b, y + 512);
          (function (c0, c1) {
            addSingle(c1, function () { drawTrimV(c0, c1, W.x0, -1); });
            addSingle(c1, function () { drawTrimV(c0, c1, W.x1, 1); });
          })(y, y1);
          y = y1;
        }
      })(segsV[vi][0], segsV[vi][1]);
    }
    // Cổng: 4 cổng, mỗi cổng là 1 vật trong danh sách Y-sort (tách 2).
    var gates = [[CX, W.y0], [CX, W.y1], [W.x0, CY], [W.x1, CY]];
    for (var gi = 0; gi < 4; gi++) {
      (function (gx, gy) {
        var footY = gy + 60;
        if (!addSplit('gate', gx, footY, 448, 448, 0.45, false)) {
          addSingle(footY, function () { // placeholder: cổng nhà đơn giản
            ctx.fillStyle = '#544a3d';
            ctx.fillRect(X(gx - 110), Y(gy - 80), 220 * s, 160 * s);
            ctx.fillStyle = '#6b4a35';
            ctx.fillRect(X(gx - 85), Y(gy - 110), 170 * s, 40 * s);
            ctx.fillStyle = '#3a2f24';
            ctx.fillRect(X(gx - 40), Y(gy - 40), 80 * s, 120 * s);
          });
        }
      })(gates[gi][0], gates[gi][1]);
    }
    // Nhà khu + Ngự Cát (12 + 1): sprite nhà, chân = đáy footprint.
    var allHouses = M.houses.concat([M.nguCat]);
    for (var hi = 0; hi < allHouses.length; hi++) {
      (function (hh) {
        var footY = hh.y + hh.h / 2;
        // Nhà xen kẽ 2 mẫu (mái xanh-đen / mái đỏ) cho đỡ lặp; Ngự Cát mái đỏ.
        var hname = (hh === M.nguCat || hi % 2 === 1) ? 'house2' : 'house';
        addSingle(footY, function () {
          if (art2Ready && a2(hname)) {
            drawA2(hname, hh.x, footY, 300, 300, false);
          } else {
            ctx.fillStyle = '#544a3d';
            ctx.fillRect(X(hh.x - hh.w / 2), Y(hh.y - hh.h / 2), hh.w * s, hh.h * s);
            ctx.fillStyle = '#273543';
            ctx.beginPath();
            ctx.moveTo(X(hh.x - hh.w / 2 - 10), Y(hh.y - hh.h / 2));
            ctx.lineTo(X(hh.x), Y(hh.y - hh.h / 2 - 40));
            ctx.lineTo(X(hh.x + hh.w / 2 + 10), Y(hh.y - hh.h / 2));
            ctx.closePath(); ctx.fill();
          }
          // Biển hiệu gỗ + tên khu (cả 2 chế độ).
          var bw = Math.min(hh.w * 0.92, 132), bh = 26;
          var bx = X(hh.x) - bw * s / 2, by = Y(hh.y + hh.h / 2 - 34);
          ctx.fillStyle = '#6b4a2f';
          ctx.fillRect(bx, by, bw * s, bh * s);
          ctx.strokeStyle = '#d8b36a';
          ctx.lineWidth = 1.5;
          ctx.strokeRect(bx, by, bw * s, bh * s);
          ctx.fillStyle = '#ffffff';
          ctx.font = 'bold ' + Math.max(10, 14 * s) + 'px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(hh.name, X(hh.x), by + (bh * s) / 2 + 5);
        });
      })(allHouses[hi]);
    }
    // Tháp Thí Luyện 10 tầng tượng trưng — Ải Thí Luyện (Huy đổi hướng 07:55
    // 08/12/2026: tháp chỉ 10 tầng tượng trưng; 80 tầng ải nằm trong map
    // thí luyện riêng). 1 frame 512x689, chân tại footY, cao 689 đơn vị.
    (function () {
      var pv = M.pavilion, footY = pv.y + pv.size / 2;
      if (!addSplit('pavilion', pv.x, footY, 512, 689, 0.45, false)) {
        addSingle(footY, function () {
          ctx.fillStyle = 'rgba(0,0,0,0.30)';
          ctx.beginPath(); ctx.ellipse(X(pv.x), Y(pv.y + pv.size * 0.42), pv.size * 0.42 * s, pv.size * 0.10 * s, 0, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#8a8578';
          ctx.fillRect(X(pv.x - 128), Y(footY - 689), 256 * s, 689 * s);
          ctx.fillStyle = '#544a3d';
          ctx.fillRect(X(pv.x - 100), Y(footY - 689), 200 * s, 689 * s);
          ctx.fillStyle = '#6b4a35';
          ctx.fillRect(X(pv.x - 90), Y(footY - 180), 180 * s, 180 * s);
          ctx.fillStyle = '#d8b36a';
          ctx.fillRect(X(pv.x - 5), Y(footY - 180), 10 * s, 44 * s);
        });
      }
      // Biển hiệu tháp (đặt lệch trái bậc thềm — không che cửa vòm vàng).
      addSingle(footY, function () {
        var pbw = 150, pbh = 26;
        var pbx = X(pv.x - 210) - pbw * s / 2, pby = Y(pv.y + pv.size / 2 - 34);
        ctx.fillStyle = '#6b4a2f';
        ctx.fillRect(pbx, pby, pbw * s, pbh * s);
        ctx.strokeStyle = '#d8b36a';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(pbx, pby, pbw * s, pbh * s);
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold ' + Math.max(10, 14 * s) + 'px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('Ải Thí Luyện', X(pv.x - 210), pby + (pbh * s) / 2 + 5);
      });
    })();
    // Tháp canh (24): nòng pháo chĩa ra ngoài theo tường — Bắc towerN (chĩa bắc),
    // Nam towerS (chĩa nam), Đông tower (chĩa đông), Tây tower lật ngang (chĩa tây).
    var tws = towerList(W);
    for (var ti = 0; ti < tws.length; ti++) {
      (function (tw) {
        var footY = tw.y + tw.ts / 2;
        var dw = tw.ts, dh = tw.ts * 320 / 256;
        var tname = 'tower', flip = false;
        if (tw.dy < 0) { tname = 'towerN'; flip = tw.dx > 0; }
        else if (tw.dy > 0) { tname = 'towerS'; flip = tw.dx > 0; }
        else { flip = tw.dx < 0; }
        if (!addSplit(tname, tw.x, footY, dw, dh, 0.40, flip)) {
          addSingle(footY, function () {
            ctx.fillStyle = '#544a3d';
            ctx.fillRect(X(tw.x - tw.ts / 2), Y(tw.y - tw.ts / 2), tw.ts * s, tw.ts * s);
            ctx.fillStyle = '#6b4a35';
            ctx.fillRect(X(tw.x - tw.ts * 0.386), Y(tw.y - tw.ts * 0.386), tw.ts * 0.772 * s, tw.ts * 0.772 * s);
            ctx.fillStyle = '#8a6a4a';
            ctx.fillRect(X(tw.x - tw.ts * 0.159), Y(tw.y - tw.ts * 0.159), tw.ts * 0.318 * s, tw.ts * 0.318 * s);
          });
        }
      })(tws[ti]);
    }
    // Cây đào (8 cây trong quảng trường, lùi khỏi biển hiệu nhà khu).
    var trees = [[15600, 15800], [16400, 15800], [15600, 16200], [16400, 16200],
      [15500, 15650], [16500, 15650], [15500, 16350], [16500, 16350]];
    for (var tri = 0; tri < trees.length; tri++) {
      (function (tx, ty) {
        addSingle(ty, function () {
          if (art2Ready && a2('tree')) {
            drawA2('tree', tx, ty, 200, 200, false);
          } else {
            ctx.fillStyle = 'rgba(0,0,0,0.25)';
            ctx.beginPath(); ctx.ellipse(X(tx), Y(ty), 30 * s, 8 * s, 0, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = '#3d2818';
            ctx.fillRect(X(tx - 4), Y(ty - 40), 8 * s, 40 * s);
            ctx.fillStyle = '#d19ba6';
            ctx.beginPath(); ctx.arc(X(tx), Y(ty - 60), 34 * s, 0, Math.PI * 2); ctx.fill();
          }
        });
      })(trees[tri][0], trees[tri][1]);
    }
    // Xa phu (4 cổng): sprite người + ngựa + xe, biển hiệu gỗ "Xa phu" đặt
    // lệch trái (đứng cạnh người đánh xe, không che ngựa/xe). Cổng tây lật ngang.
    for (var xi = 0; xi < M.xaPhu.length; xi++) {
      (function (xp) {
        var footY = xp.y + 30;
        addSingle(footY, function () {
          if (art2Ready && a2('xaphu')) {
            ctx.fillStyle = 'rgba(0,0,0,0.30)';
            ctx.beginPath(); ctx.ellipse(X(xp.x), Y(footY), 60 * s, 7 * s, 0, 0, Math.PI * 2); ctx.fill();
            drawA2('xaphu', xp.x, footY, 256, 256, xp.gate === 'W');
          } else {
            ctx.fillStyle = 'rgba(0,0,0,0.30)';
            ctx.beginPath(); ctx.ellipse(X(xp.x), Y(footY), 14 * s, 5 * s, 0, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = '#273543';
            ctx.beginPath();
            ctx.moveTo(X(xp.x - 8), Y(footY)); ctx.lineTo(X(xp.x - 6), Y(footY - 42));
            ctx.lineTo(X(xp.x + 6), Y(footY - 42)); ctx.lineTo(X(xp.x + 8), Y(footY));
            ctx.closePath(); ctx.fill();
            ctx.fillStyle = '#f2c89b';
            ctx.beginPath(); ctx.arc(X(xp.x), Y(footY - 48), 7 * s, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = '#d8b36a';
            ctx.beginPath(); ctx.arc(X(xp.x), Y(footY - 50), 8 * s, Math.PI, 0); ctx.fill();
          }
          var bw = 96, bh = 24;
          var bx = X(xp.x - 160) - bw * s / 2, by = Y(footY - 26);
          ctx.fillStyle = '#6b4a2f';
          ctx.fillRect(bx, by, bw * s, bh * s);
          ctx.strokeStyle = '#d8b36a';
          ctx.lineWidth = 1.5;
          ctx.strokeRect(bx, by, bw * s, bh * s);
          ctx.fillStyle = '#ffffff';
          ctx.font = 'bold ' + Math.max(10, 13 * s) + 'px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('Xa phu', X(xp.x - 160), by + (bh * s) / 2 + 5);
        });
      })(M.xaPhu[xi]);
    }
    // Sói V1 + boss Lang Vương demo (đi vòng tròn ngoài cổng nam, cỏ V1).
    if (art2Ready) {
      (function () {
        var dw2 = demoWalker(16000, 17400, 280, 170, 20000, false);
        addSingle(dw2.y, function () {
          ctx.fillStyle = 'rgba(0,0,0,0.30)';
          ctx.beginPath(); ctx.ellipse(X(dw2.x), Y(dw2.y), 11 * s, 4 * s, 0, 0, Math.PI * 2); ctx.fill();
          drawA2('wolfwalk_' + dw2.frame, dw2.x, dw2.y, 256, 256, dw2.flip);
        });
      })();
      (function () {
        var db = demoWalker(17200, 17600, 320, 190, 26000, true);
        addSingle(db.y, function () {
          ctx.fillStyle = 'rgba(0,0,0,0.30)';
          ctx.beginPath(); ctx.ellipse(X(db.x), Y(db.y), 22 * s, 4 * s, 0, 0, Math.PI * 2); ctx.fill();
          drawA2('bosswalk_' + db.frame, db.x, db.y, 384, 384, db.flip);
        });
      })();
    }
    // Thực thể (người / quái / boss) — cùng danh sách Y-sort.
    rendered.forEach(function (e, id) {
      addSingle(e.y, function () { drawEntity(e, id); });
    });
    // 3. Vẽ theo chân Y, rồi phần trên vật cao đè lên.
    drawList.sort(function (a, b) { return a.y - b.y; });
    for (var di = 0; di < drawList.length; di++) drawList[di].fn();
    for (var ui = 0; ui < upperList.length; ui++) upperList[ui]();
    // Tên thành ở quảng trường (nhỏ, không che người chơi lúc spawn).
    ctx.fillStyle = 'rgba(230,237,243,0.85)';
    ctx.font = 'bold 15px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Ba Lăng', X(CX), Y(CY - 550));
    drawHudOnly();
  }

  // Thực thể: người (khối đơn giản) / quái (sprite art2 V1 hoặc khối cũ).
  function drawEntity(e, id) {
    var s = cam.scale;
    var ox = canvas.width / 2 - cam.x * s, oy = canvas.height / 2 - cam.y * s;
    function X(x) { return x * s + ox; }
    function Y(y) { return y * s + oy; }
    var px = X(e.x), py = Y(e.y);
    var w = canvas.width, h = canvas.height;
    if (px < -60 || px > w + 60 || py < -80 || py > h + 60) return;
    var dead = e.kind === 'mob' && e.state === 'dead';
    var isBoss = false, mobSize = 1;
    if (e.kind !== 'mob') {
      ctx.fillStyle = 'rgba(0,0,0,0.30)';
      ctx.beginPath(); ctx.ellipse(px, py, 11 * s, 4 * s, 0, 0, Math.PI * 2); ctx.fill();
    }
    var figH;
    if (e.kind === 'mob') {
      var boss = bossFor(e, id);
      var typ = boss ? null : mobTypeFor(e, id);
      var mColor = boss ? boss.color : (typ ? typ.color : '#c0392b');
      var mDark = boss ? '#3a2f18' : (typ && typ.dark ? typ.dark : '#7b241c');
      var shape = boss ? boss.shape : (typ ? typ.shape : 'plain');
      isBoss = !!boss;
      if (boss && mobData && mobData.bossSize) mobSize = mobData.bossSize[boss.tier] || 1.8;
      else if (typ && typ.size) mobSize = typ.size;
      var u = s * mobSize;
      figH = 34 * u;
      // Art2: quái V1 = sói / boss Lang Vương (walk 8f). Vòng khác: khối cũ.
      if (art2Ready && e.ring === 1 && !dead) {
        if (drawMobSprite(e, id, px, py, s, isBoss)) {
          figH = (isBoss ? 170 : 90) * s;
        } else {
          drawMobShape();
        }
      } else {
        drawMobShape();
      }
      function drawMobShape() {
        ctx.fillStyle = 'rgba(0,0,0,0.30)';
        ctx.beginPath(); ctx.ellipse(px, py, 11 * u, 4 * u, 0, 0, Math.PI * 2); ctx.fill();
        if (dead) {
          ctx.fillStyle = '#666666';
          ctx.beginPath(); ctx.ellipse(px, py - 4 * u, 15 * u, 6 * u, 0, 0, Math.PI * 2); ctx.fill();
          return;
        }
        if (shape === 'wings' || shape === 'fly') {
          ctx.fillStyle = shape === 'fly' ? 'rgba(255,255,255,0.45)' : mDark;
          ctx.beginPath(); ctx.ellipse(px - 15 * u, py - 16 * u, 11 * u, 5 * u, -0.5, 0, Math.PI * 2); ctx.fill();
          ctx.beginPath(); ctx.ellipse(px + 15 * u, py - 16 * u, 11 * u, 5 * u, 0.5, 0, Math.PI * 2); ctx.fill();
        }
        ctx.fillStyle = mColor;
        ctx.beginPath();
        if (shape === 'snake') ctx.ellipse(px, py - 10 * u, 22 * u, 8 * u, 0, 0, Math.PI * 2);
        else if (shape === 'fly') ctx.ellipse(px, py - 12 * u, 8 * u, 7 * u, 0, 0, Math.PI * 2);
        else ctx.ellipse(px, py - 13 * u, 15 * u, 13 * u, 0, 0, Math.PI * 2);
        ctx.fill();
        if (isBoss) {
          ctx.strokeStyle = '#ffd479';
          ctx.lineWidth = Math.max(1, 2 * s);
          ctx.beginPath();
          if (shape === 'snake') ctx.ellipse(px, py - 10 * u, 22 * u, 8 * u, 0, 0, Math.PI * 2);
          else if (shape === 'fly') ctx.ellipse(px, py - 12 * u, 8 * u, 7 * u, 0, 0, Math.PI * 2);
          else ctx.ellipse(px, py - 13 * u, 15 * u, 13 * u, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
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
        var ey = shape === 'snake' ? py - 12 * u : py - 16 * u;
        var ex1 = shape === 'snake' ? px + 13 * u : px - 5 * u;
        var ex2 = shape === 'snake' ? px + 18 * u : px + 5 * u;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(ex1, ey, 2.5 * u, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(ex2, ey, 2.5 * u, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#1a1a1a';
        ctx.beginPath(); ctx.arc(ex1, ey, 1.2 * u, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(ex2, ey, 1.2 * u, 0, Math.PI * 2); ctx.fill();
        if (isBoss) {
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
      // Người (Giai đoạn 2): mình = sprite phái đã chọn từ atlas nhân vật
      // (đi: 8 khung walk theo hướng; đứng: key frame; Y-sort theo chân như
      // quái — thực thể đã vào danh sách drawList theo e.y). Bot giữ khối
      // placeholder cũ (xanh lá) để phân biệt; atlas chưa sẵn thì mình cũng
      // giữ khối xanh dương cũ.
      var drewChar = false;
      if (id === myId && charReady) {
        var cd = charDirFor(id, e.x, e.y);
        var cname = mySect + (cd.moving ? '_walk_' + cd.dir + '_' + cd.frame
                                        : '_key_' + cd.dir);
        var cf = a2c(cname);
        if (cf) {
          drewChar = drawCharA2(cname, e.x, e.y, cd.flip);
          if (drewChar) figH = cf.h * s;
        }
      }
      if (!drewChar) {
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
      }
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
  }

  // HUD (FPS/tick/thực thể/tọa độ/khu/máu) — tách riêng để draw() gọi ở cả
  // 2 nhánh (có/không mapData).
  function drawHudOnly() {
    $('fps').textContent = fpsEMA.toFixed(1);
    $('frameMs').textContent = frameMsEMA.toFixed(1);
    $('tick').textContent = String(lastTick);
    $('ents').textContent = String(rendered.size);
    $('pos').textContent = playerPos ? Math.round(playerPos.x) + '/' + Math.round(playerPos.y) : '—';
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

  // ---- Demo trực quan: màn hình đầu tiên phải như đang chơi game — bảng đo
  // + số kỹ thuật ẨN mặc định, chỉ hiện khi bấm F9 / nút Đo.
  // Đo cổng vẫn chạy ngầm (measure.step trong frame()).
  function areaName(x, y) {
    // Vòng chữ nhật bất cứ khi nào mapData.thanhMoi tồn tại:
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
    // Hook kiểm cảnh art2 / thành: dời camera, liệt kê vùng bấm được,
    // bấm chuột thật tại tọa độ màn hình.
    goto: function (x, y) { cam.x = +x || CX; cam.y = +y || CY; camLock = true; },
    unlockCam: function () { camLock = false; return true; },
    zones: function () {
      if (!mapData || !mapData.thanhMoi) return { thanhMoi: false };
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
    // Trạng thái art2 (Cổng 1/3): cờ bật không, atlas đã tải không, lỗi không.
    art2: function () {
      return { flag: art2, ready: art2Ready, failed: art2Failed,
        frames: art2Frames ? Object.keys(art2Frames).length : 0 };
    },
    // Môn phái đã chọn + atlas nhân vật (Giai đoạn 2): phái, sẵn sàng không,
    // số khung; setSect đổi phái (chỉ client, để probe xem mắt).
    sect: function () {
      return { sect: mySect, ready: charReady, failed: charFailed,
        frames: charFrames ? Object.keys(charFrames).length : 0 };
    },
    setSect: function (slug) {
      for (var i = 0; i < SECTS.length; i++) {
        if (SECTS[i].slug === slug) { mySect = slug; return mySect; }
      }
      return null;
    },
    // Thống kê thành (Cổng 1/3): tháp/nhà/cây/Xa phu/tháp thí luyện.
    city: function () {
      if (!mapData || !mapData.thanhMoi) return { loaded: false };
      return { loaded: true, towers: towerList(mapData.wall).length,
        houses: mapData.thanhMoi.houses.length, trees: 8,
        xaPhu: mapData.thanhMoi.xaPhu.length,
        pavilion: 'Ải Thí Luyện',
        frames: art2Frames ? Object.keys(art2Frames).length : 0 };
    },
  };

  connect();
  requestAnimationFrame(frame);
})();
