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

  function draw() {
    var w = canvas.width, h = canvas.height;
    ctx.fillStyle = '#0d1117';
    ctx.fillRect(0, 0, w, h);
    var s = cam.scale, ox = w / 2 - cam.x * s, oy = h / 2 - cam.y * s;
    function X(x) { return x * s + ox; }
    function Y(y) { return y * s + oy; }

    // Lưới nền mỗi 1000 đơn vị (map P1 16000x16000).
    ctx.strokeStyle = 'rgba(255,255,255,0.05)';
    ctx.lineWidth = 1;
    for (var g = 0; g <= 16000; g += 1000) {
      ctx.beginPath(); ctx.moveTo(X(g), Y(0)); ctx.lineTo(X(g), Y(16000)); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(X(0), Y(g)); ctx.lineTo(X(16000), Y(g)); ctx.stroke();
    }
    // Vòng quái P1 (placeholder, màu khác nhau). V4 r>7500, vẽ tới góc map (~11314).
    var rings = [
      { r: 11314, c: 'rgba(120,40,40,0.20)', label: 'Vòng 4 — Vực Hắc Ám (71–100)' },
      { r: 7500, c: 'rgba(140,110,40,0.22)', label: 'Vòng 3 — Núi Đá Đen (46–70)' },
      { r: 5500, c: 'rgba(40,110,60,0.25)', label: 'Vòng 2 — Rừng Sương Mù (21–45)' },
      { r: 3500, c: 'rgba(40,90,110,0.25)', label: 'Vòng 1 — Đồng Cỏ Xanh (1–20)' },
      { r: 1500, c: 'rgba(60,90,140,0.35)', label: 'Ba Lăng' },
    ];
    rings.forEach(function (rg) {
      ctx.fillStyle = rg.c;
      ctx.beginPath(); ctx.arc(X(8000), Y(8000), rg.r * s, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.beginPath(); ctx.arc(X(8000), Y(8000), rg.r * s, 0, Math.PI * 2); ctx.stroke();
    });
    ctx.fillStyle = '#e6edf3';
    ctx.font = 'bold 15px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Ba Lăng', X(8000), Y(8000) - 8);
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(230,237,243,0.75)';
    ctx.fillText('Vòng 1 — Đồng Cỏ Xanh', X(8000), Y(8000 - 2500));
    ctx.fillText('Vòng 2 — Rừng Sương Mù', X(8000), Y(8000 - 4500));
    ctx.fillText('Vòng 3 — Núi Đá Đen', X(8000), Y(8000 - 6500));
    ctx.fillText('Vòng 4 — Vực Hắc Ám', X(8000), Y(8000 - 9400));
    // Biên map.
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.strokeRect(X(0), Y(0), 16000 * s, 16000 * s);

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
