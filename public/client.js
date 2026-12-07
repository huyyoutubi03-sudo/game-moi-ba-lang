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
  var cam = { x: 8000, y: 8000, scale: 0.25 }; // tam map P1 (8000,8000)
  var keys = {};
  var inputSent = { x: 0, y: 0 };
  var inputTimer = null;
  var fpsEMA = 60, frameMsEMA = 16.7, lastRAF = 0;
  var errCount = 0;
  var startMs = Date.now();
  var rendered = new Map();    // id -> {x,y,kind,name,state,hp,maxHp,ring}
  var playerPos = null;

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
  var hudT = document.getElementById('hudTitle');
  if (hudT) hudT.textContent = 'Chiến Võ Lâm Xưa (mới) — GĐ-0 · tường ' +
    (wallStyle === 'votam' ? 'Võ Tâm' : 'Biện Kinh');
  var mapData = null;          // fetch('map.json') -> {outer, town, wall, objects, townObjects}
  var mapFailed = false;
  var imgCache = new Map();    // src -> Image (tile + vật + cổng), cap LRU đơn giản
  var IMG_CAP = 500;
  function loadImg(src) {
    var im = imgCache.get(src);
    if (im) return im;
    if (imgCache.size >= IMG_CAP) { var fk = imgCache.keys().next().value; imgCache.delete(fk); }
    im = new Image();
    im.src = src;
    imgCache.set(src, im);
    return im;
  }
  function drawImgIfReady(im, dx, dy, dw, dh) {
    if (im.complete && im.naturalWidth) ctx.drawImage(im, dx, dy, dw, dh);
  }
  fetch('map.json').then(function (r) { return r.json(); }).then(function (j) {
    mapData = j;
  }).catch(function () { mapFailed = true; });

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
  canvas.addEventListener('click', function (ev) {
    if (!ws || ws.readyState !== WebSocket.OPEN || myId === null) return;
    var w = screenToWorld(ev.clientX, ev.clientY);
    ws.send(JSON.stringify({ type: 'moveto', x: Math.round(w.x), y: Math.round(w.y) }));
  });
  canvas.addEventListener('wheel', function (ev) {
    ev.preventDefault();
    cam.scale = Math.max(0.08, Math.min(1.2, cam.scale * (ev.deltaY < 0 ? 1.15 : 1 / 1.15)));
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
      cam.x += (me.x - cam.x) * 0.2;
      cam.y += (me.y - cam.y) * 0.2;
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
    var s = cam.scale;
    function X(x) { return x * s + (canvas.width / 2 - cam.x * s); }
    function Y(y) { return y * s + (canvas.height / 2 - cam.y * s); }
    var gx = [8000, 8000, W.x0, W.x1]; // cổng N, S, W, E
    var gy = [W.y0, W.y1, 8000, 8000];
    var gim = loadImg(W.gateImg);
    // Cổng nhà (ảnh thật) ở cả 2 demo.
    for (var gi = 0; gi < 4; gi++) {
      drawImgIfReady(gim, X(gx[gi] - W.gateW / 2), Y(gy[gi] - W.gateH + 20),
        W.gateW * s, W.gateH * s);
    }
    if (wallStyle !== 'bienkinh') return;
    var t = W.thick, g = W.gate / 2, cx = 8000;
    // Bóng tiếp đất của tường (chuẩn VL1: bóng lệch hướng sáng thống nhất),
    // vẽ theo đúng từng đoạn tường (chừa cổng).
    var segs = [
      [W.x0, W.y0, cx - g - W.x0, t], [cx + g, W.y0, W.x1 - cx - g, t],
      [W.x0, W.y1 - t, cx - g - W.x0, t], [cx + g, W.y1 - t, W.x1 - cx - g, t],
      [W.x0, W.y0, t, 8000 - g - W.y0], [W.x0, 8000 + g, t, W.y1 - 8000 - g],
      [W.x1 - t, W.y0, t, 8000 - g - W.y0], [W.x1 - t, 8000 + g, t, W.y1 - 8000 - g],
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
    // Đường đá qua cổng.
    ctx.fillStyle = '#9a9a8a';
    ctx.fillRect(X(cx - g), Y(W.y0 - 60), W.gate * s, (t + 120) * s);
    ctx.fillRect(X(cx - g), Y(W.y1 - t - 60), W.gate * s, (t + 120) * s);
    ctx.fillRect(X(W.x0 - 60), Y(8000 - g), (t + 120) * s, W.gate * s);
    ctx.fillRect(X(W.x1 - t - 60), Y(8000 - g), (t + 120) * s, W.gate * s);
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

  function draw() {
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
          drawImgIfReady(ttim,
            X(T.ox + (ttx - T.tx0) * T.tile), Y(T.oy + (tty - T.ty0) * T.tile),
            T.tile * s, T.tile * s);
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
      ctx.fillText('Ba Lăng', X(8000), Y(7450));
    } else if (mapFailed) {
      ctx.fillStyle = 'rgba(230,237,243,0.7)';
      ctx.font = '13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('không tải được map.json', X(8000), Y(8000));
    }

    // Thực thể: hình tròn + tên + vạch máu (bot/quái).
    rendered.forEach(function (e, id) {
      var px = X(e.x), py = Y(e.y);
      if (px < -40 || px > w + 40 || py < -40 || py > h + 40) return;
      var r = e.kind === 'player' ? 9 : (e.kind === 'bot' ? 8 : 7);
      var col = e.kind === 'player' ? '#35c4ff' : (e.kind === 'bot' ? '#3ddc84' :
        (e.state === 'dead' ? '#666666' : '#ff6b6b'));
      if (id === myId) { ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2; }
      else { ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 1; }
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      // Vạch vận tốc.
      if (e.kind !== 'mob' || e.state !== 'dead') {
        ctx.strokeStyle = 'rgba(255,255,255,0.5)';
        ctx.beginPath(); ctx.moveTo(px, py);
        ctx.lineTo(px + (e.vx || 0) * 0.05 * s, py + (e.vy || 0) * 0.05 * s); ctx.stroke();
      }
      // Tên + máu.
      ctx.fillStyle = id === myId ? '#ffffff' : 'rgba(230,237,243,0.9)';
      ctx.font = '11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(e.name, px, py - r - 4);
      if (e.kind !== 'player' && e.maxHp) {
        var bw = 26, frac = Math.max(0, e.hp / e.maxHp);
        ctx.fillStyle = 'rgba(0,0,0,0.6)';
        ctx.fillRect(px - bw / 2, py + r + 2, bw, 4);
        ctx.fillStyle = frac > 0.3 ? '#3ddc84' : '#ff6b6b';
        ctx.fillRect(px - bw / 2, py + r + 2, bw * frac, 4);
      }
    });

    $('fps').textContent = fpsEMA.toFixed(1);
    $('frameMs').textContent = frameMsEMA.toFixed(1);
    $('tick').textContent = String(lastTick);
    $('ents').textContent = String(rendered.size);
    $('pos').textContent = playerPos ? Math.round(playerPos.x) + '/' + Math.round(playerPos.y) : '—';
  }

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
  };

  connect();
  requestAnimationFrame(frame);
})();
