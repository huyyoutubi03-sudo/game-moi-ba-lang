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
  // Tên vũ khí theo đặc tả trang bị §2.1 (chuẩn — khớp sects.json).
  var SECTS = [
    { slug: 'thieulam', name: 'Thiếu Lâm', elem: 'Kim', weapon: 'Phật chưởng (tay không)' },
    { slug: 'thienvuong', name: 'Thiên Vương', elem: 'Kim', weapon: 'Thương Thiên Vương' },
    { slug: 'duongmon', name: 'Đường Môn', elem: 'Mộc', weapon: 'Quạt Đường Môn' },
    { slug: 'ngudoc', name: 'Ngũ Độc', elem: 'Mộc', weapon: 'Song Xà' },
    { slug: 'ngami', name: 'Nga Mi', elem: 'Thủy', weapon: 'Kiếm Nga Mi' },
    { slug: 'thuyyen', name: 'Thúy Yên', elem: 'Thủy', weapon: 'Liềm Thúy Yên' },
    { slug: 'caibang', name: 'Cái Bang', elem: 'Hỏa', weapon: 'Gậy Cái Bang' },
    { slug: 'thiennhan', name: 'Thiên Nhẫn', elem: 'Hỏa', weapon: 'Đao Thiên Nhẫn' },
    { slug: 'vodang', name: 'Võ Đang', elem: 'Thổ', weapon: 'Kiếm Võ Đang' },
    { slug: 'conlon', name: 'Côn Lôn', elem: 'Thổ', weapon: 'Kiếm Côn Lôn' },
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
  // Atlas bang ten RIENG (art2/art2-signs-data.js, __ART2_SIGNS, 19 khung,
  // 22 bang: 1 thap + 12 nha + Nguc Cat + 4 cong + 4 Xa phu). Chi nap khi
  // co art2 bat; co tat: giu bang canvas cu. Khong dung atlas thanh / server.
  var signsImg = null;         // Image atlas bang ten (data URL base64)
  var signsFrames = null;      // __ART2_SIGNS.frames
  var signsReady = false, signsFailed = false;
  if (art2) {
    var sc3 = document.createElement('script');
    sc3.src = 'art2/art2-signs-data.js';
    sc3.onload = function () {
      try {
        var S = window.__ART2_SIGNS;
        if (S && S.atlas && S.frames) {
          signsFrames = S.frames;
          signsImg = new Image();
          signsImg.onload = function () { signsReady = true; };
          signsImg.onerror = function () { signsFailed = true; };
          signsImg.src = S.atlas;
        } else signsFailed = true;
      } catch (e) { signsFailed = true; }
    };
    sc3.onerror = function () { signsFailed = true; };
    document.head.appendChild(sc3);
  }
  // Atlas FX chiêu thức RIÊNG (art2/art2-fx-data.js, __ART2_FX — sóng 0:
  // 20 khung lõi 5 hệ + 6 khung signature Thiếu Lâm, Đợt B 08/12/2026).
  // Chỉ nạp khi cờ art2 bật; chưa tải xong/thiếu khung thì FX rơi về hạt
  // accent vẽ bằng code, không lỗi.
  var fxImg = null;            // Image atlas FX (data URL base64)
  var fxFrames = null;         // __ART2_FX.frames
  var fxReady = false, fxFailed = false;
  if (art2) {
    var sc4 = document.createElement('script');
    sc4.src = 'art2/art2-fx-data.js';
    sc4.onload = function () {
      try {
        var F = window.__ART2_FX;
        if (F && F.atlas && F.frames) {
          fxFrames = F.frames;
          fxImg = new Image();
          fxImg.onload = function () { fxReady = true; };
          fxImg.onerror = function () { fxFailed = true; };
          fxImg.src = F.atlas;
        } else fxFailed = true;
      } catch (e) { fxFailed = true; }
    };
    sc4.onerror = function () { fxFailed = true; };
    document.head.appendChild(sc4);
  }

  // Atlas nha mon phai RIENG (art2/art2-sects-data.js, __ART2_SECTS, 10
  // khung sect_<slug> — mai mau he + bang hoanh phi + huy hieu tren cua).
  // Huy lenh 11:40 08/12/2026: them nha cua cac phai de gia nhap mon phai.
  // Chi nap khi co art2 bat; co tat: nha phai ve placeholder + bang canvas
  // nhu nha khu (bam gia nhap van duoc). Vi tri: map.json
  // thanhMoi.sectHouses (bo cuc thanh MO RONG 1000 nguoi).
  var sectsImg = null;         // Image atlas nha phai (data URL base64)
  var sectsFrames = null;      // __ART2_SECTS.frames
  var sectsReady = false, sectsFailed = false;
  var joinedSect = null;       // phai da gia nhap qua nha phai (null = chua)
  if (art2) {
    var sc5 = document.createElement('script');
    sc5.src = 'art2/art2-sects-data.js';
    sc5.onload = function () {
      try {
        var SH = window.__ART2_SECTS;
        if (SH && SH.atlas && SH.frames) {
          sectsFrames = SH.frames;
          sectsImg = new Image();
          sectsImg.onload = function () { sectsReady = true; };
          sectsImg.onerror = function () { sectsFailed = true; };
          sectsImg.src = SH.atlas;
        } else sectsFailed = true;
      } catch (e) { sectsFailed = true; }
    };
    sc5.onerror = function () { sectsFailed = true; };
    document.head.appendChild(sc5);
  }

  // ---- Combat Đợt B (08/12/2026): hồ sơ, mục tiêu, FX, số dame ----
  // Máy chủ authoritative: client chỉ gửi ý định (attack/sect/gear-*) và
  // vẽ theo event (cast/damage/die/loot/gear-result/notice) + profile.
  // FX không bao giờ qua snapshot (1 event cast/cast, damage gộp 200ms).
  var myProfile = null;        // hồ sơ từ message 'profile' của máy chủ
  var targetId = null;         // quái đang chọn (click quái = chọn + tự đánh)
  var lastAtkSent = 0;         // nhịp đòn cơ bản phía client (1000ms)
  var lastChaseSent = 0;       // nhịp moveto đuổi mục tiêu (500ms)
  var skillCdUntil = {};       // skillId -> thời điểm hồi xong (ms, client)
  var skillCdTotal = {};       // skillId -> tổng hồi chiêu (ms, để vẽ lớp phủ)
  var fxList = [];             // FX sprite đang chạy {kind,frames,t0,dur,x,y,x2,y2,elem}
  var fxParts = [];            // hạt accent {x,y,vx,vy,t0,life,color,r}
  var dmgNums = [];            // số dame bay {x,y,text,color,t0,crit}
  var hitstopUntil = 0;        // dừng khung hình ngắn khi mình đánh trúng
  var shakeUntil = 0;          // rung nhẹ khi bạo kích / dame lớn
  var skillsData = null;       // skills.json (30 chiêu + _meta)
  var itemsData = null;        // items.json (nguyên liệu, bộ đồ, nhánh)
  var sectsData = null;        // sects.json (10 phái, vũ khí §2.1)
  fetch('skills.json').then(function (r) { return r.json(); })
    .then(function (d) { skillsData = d; vlSkillLabels(); })
    .catch(function () {});
  fetch('items.json').then(function (r) { return r.json(); })
    .then(function (d) { itemsData = d; })
    .catch(function () {});
  fetch('sects.json').then(function (r) { return r.json(); })
    .then(function (d) { sectsData = d; })
    .catch(function () {});
  // Chiêu của phái mình theo loại (dmg/buff/passive) từ skills.json.
  function mySkill(kind) {
    if (!skillsData || !skillsData.skills) return null;
    for (var i = 0; i < skillsData.skills.length; i++) {
      var sk = skillsData.skills[i];
      if (sk.sect === mySect && sk.kind === kind) return sk;
    }
    return null;
  }
  function skillById(id) {
    if (!skillsData || !skillsData.skills) return null;
    for (var i = 0; i < skillsData.skills.length; i++) {
      if (skillsData.skills[i].id === id) return skillsData.skills[i];
    }
    return null;
  }
  // Tên vật phẩm theo id (nguyên liệu / đá / lệnh / tiêu hao) từ items.json.
  function itemName(id) {
    if (!itemsData) return id;
    var lists = ['materials', 'special', 'consumables', 'chests'];
    for (var li = 0; li < lists.length; li++) {
      var arr = itemsData[lists[li]] || [];
      for (var i = 0; i < arr.length; i++) {
        if (arr[i].id === id) return arr[i].name;
      }
    }
    if (itemsData.tieuKipTan && itemsData.tieuKipTan.id === id) {
      return itemsData.tieuKipTan.name;
    }
    return id;
  }
  // Nhãn 2 ô chiêu T/P: tên chiêu dame (T) + buff (P) của phái mình.
  function vlSkillLabels() {
    var d = mySkill('dmg'), b = mySkill('buff');
    var elL = document.getElementById('vlSkillNameL');
    var elR = document.getElementById('vlSkillNameR');
    if (elL) elL.textContent = d ? d.name : '';
    if (elR) elR.textContent = b ? b.name : '';
    var slotL = document.getElementById('vlSkillL');
    var slotR = document.getElementById('vlSkillR');
    if (slotL && d) slotL.title = d.name + ' (T) — ' + d.desc;
    if (slotR && b) slotR.title = b.name + ' (P) — ' + b.desc;
  }
  function wsSend(obj) {
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
  }
  // Thi triển chiêu của phái mình: dame cần mục tiêu (chọn quái trước),
  // buff thi triển lên bản thân. Máy chủ kiểm cấp/hồi chiêu/Nội lực/tầm.
  function castMySkill(kind) {
    var sk = mySkill(kind);
    if (!sk) { vlChatSys('Đang tải dữ liệu chiêu…'); return; }
    if (kind === 'dmg' && targetId === null) {
      vlChatSys('Chọn quái trước (click vào quái) rồi mới thi triển ' + sk.name + '.');
      return;
    }
    var now = Date.now();
    if (skillCdUntil[sk.id] && skillCdUntil[sk.id] > now) {
      vlChatSys(sk.name + ' đang hồi chiêu (' +
        Math.ceil((skillCdUntil[sk.id] - now) / 1000) + 's).');
      return;
    }
    wsSend({ type: 'attack', skillId: sk.id,
      targetId: kind === 'dmg' ? targetId : undefined });
    // Hồi chiêu phía client chỉ bắt đầu khi máy chủ xác nhận cast (event
    // cast của chính mình) — bị từ chối (ngoài tầm/thiếu NL) thì bấm lại
    // được ngay, không bị khóa oan 8–20s.
  }
  // Tự đánh: mục tiêu còn sống + trong tầm 150 thì đánh nhịp 1s; ngoài tầm
  // thì chạy tới (trừ khi đang giữ WASD — người chơi tự lái).
  setInterval(function () {
    if (targetId === null || !playerPos) return;
    var t = rendered.get(targetId);
    if (!t || t.kind !== 'mob' || t.state === 'dead' || t.hp <= 0) {
      targetId = null;
      return;
    }
    var dx = t.x - playerPos.x, dy = t.y - playerPos.y;
    var dist = Math.sqrt(dx * dx + dy * dy);
    var now = Date.now();
    if (dist <= 150) {
      if (now - lastAtkSent >= 1000) {
        lastAtkSent = now;
        wsSend({ type: 'attack', targetId: targetId });
      }
    } else {
      var d = currentDir();
      if (d.x === 0 && d.y === 0 && now - lastChaseSent >= 500) {
        lastChaseSent = now;
        wsSend({ type: 'moveto', x: Math.round(t.x), y: Math.round(t.y) });
      }
    }
  }, 250);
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
    go.addEventListener('click', function () {
      box.style.display = 'none';
      // Phái chọn ở bộ chọn phải lên máy chủ (join lúc mở trang chỉ gửi
      // phái mặc định/?phai= — chốt lựa chọn tại đây, Đợt B).
      wsSend({ type: 'sect', sect: mySect });
      vlSkillLabels();
      vlHudShow();
    });
    box.style.display = 'block';
    // Người chơi giờ là sprite phái (không còn khối xanh dương) — sửa dòng
    // chú thích cuối trang cho khớp (chỉ khi cờ art2 bật).
    var help = document.getElementById('help');
    if (help) {
      help.innerHTML = 'Di chuyển: <b>WASD / mũi tên</b> · Click quái: chọn + tự đánh · ' +
        'Click đất: đi tới điểm · <b>T</b>: chiêu dame · <b>P</b>: chiêu buff · ' +
        'Lăn chuột: zoom · <b>F9</b>: bảng đo<br>' +
        'Bạn = nhân vật phái đã chọn (vòng trắng dưới chân) · Xanh lá = bot · Đỏ = quái · Xám = quái chết';
    }
  }
  if (art2) buildSectPicker();

  // ---- HUD kiểu Ba Lăng (?art=moi2) — UI-DESIGN-SYSTEM v1.0 ----
  // Ý tưởng bố cục từ Võ Lâm 1 (khung ảo 1024×768): dải trên Logo·Phái·Cấp·
  // Thể lực·Sinh lực·Nội lực·Kinh nghiệm·Hạng; dải dưới 9 ô đồ·2 ô chiêu T/P·
  // ô chat·huy hiệu ngũ hành·nút chức năng·ô Ngự Cát; minimap góc phải trên;
  // khung chat góc trái dưới. Thiết kế lại hoàn toàn theo phong cách Ba Lăng
  // (lưới 4px, bảng màu art bible, font Noto Serif, icon vẽ mới public/ui2/).
  // Asset VL1 cũ chỉ còn trong tu-lieu-tham-chieu/ui-vl1/ để tham chiếu.
  // Chat chỉ hiển thị local — máy chủ chưa có kênh chat (nối sau).
  // Nội lực nối thật từ Đợt B (snapshot nl/nlMax); Thể lực chưa có hệ
  // thống — hiển thị đầy làm placeholder.
  var vlHud = { built: false, shown: false, welcomed: false, tab: 'Tất cả', chan: 0,
    level: 1, exp: 0, mp: 100, maxMp: 100, stamina: 100, quests: null, prices: null, avaSect: '' };
  var VL_CHANS = ['Gần', 'Thế giới', 'Đội ngũ', 'Mật'];
  var VL_TABS = ['Tất cả', 'Mật', 'Phòng', 'Bang hội', 'Môn phái', 'Khác', 'Đội ngũ', 'Thế giới', 'Hệ thống'];
  // Màu nền 8 vòng trên minimap (theo địa hình từng vòng).
  var VL_RING_COLORS = ['#8d865c', '#607273', '#bab7ae', '#364d4b', '#4b4b45', '#9d5f4b', '#96adbf', '#312f37'];
  // Nút chức năng Ba Lăng (UI-DESIGN-SYSTEM §6): 16 nút, hàng A y8 28×28,
  // hàng B y48 28×28. Tọa độ trong khối #vlBot (1024×93, lưới 4px):
  // hàng A x656–844 (khe 4), hàng B x700–1016 căn phải.
  // Ô Ngự Cát (x940 y8, 76×40) là ô RIÊNG luôn hiện (Huy lệnh 11:38
  // 08/12/2026) — phần tử #vlNguCat trong index.html, không nằm trong
  // danh sách này; bấm mở shop mọi lúc như nút Bảo Vật VL1.
  var VL_FBTNS = [
    { k: 'Sit', tip: 'Ngồi', file: 'sit.png', x: 656, y: 8, w: 28, h: 28 },
    { k: 'ChoTroi', tip: 'Chợ Trời', file: 'chotroi.png', x: 688, y: 8, w: 28, h: 28 },
    { k: 'Horse', tip: 'Lên ngựa', file: 'horse.png', x: 720, y: 8, w: 28, h: 28 },
    { k: 'Exchange', tip: 'Giao dịch', file: 'exchange.png', x: 752, y: 8, w: 28, h: 28 },
    { k: 'Rec', tip: 'Quay phim', file: 'rec.png', x: 784, y: 8, w: 28, h: 28 },
    { k: 'PK', tip: 'PK', file: 'pk.png', x: 816, y: 8, w: 28, h: 28 },
    { k: 'Status', tip: 'Nhân vật', file: 'status.png', x: 700, y: 48, w: 28, h: 28 },
    { k: 'Items', tip: 'Túi đồ', file: 'items.png', x: 732, y: 48, w: 28, h: 28 },
    { k: 'ItemEx', tip: 'Túi hành trang', file: 'itemex.png', x: 764, y: 48, w: 28, h: 28 },
    { k: 'Skills', tip: 'Võ công', file: 'skills.png', x: 796, y: 48, w: 28, h: 28 },
    { k: 'Task', tip: 'Nhiệm vụ', file: 'task.png', x: 828, y: 48, w: 28, h: 28 },
    { k: 'Friend', tip: 'Hảo hữu', file: 'friend.png', x: 860, y: 48, w: 28, h: 28 },
    { k: 'Team', tip: 'Đội ngũ', file: 'team.png', x: 892, y: 48, w: 28, h: 28 },
    { k: 'Faction', tip: 'Bang phái', file: 'faction.png', x: 924, y: 48, w: 28, h: 28 },
    { k: 'ChatRoom', tip: 'Phòng', file: 'chatroom.png', x: 956, y: 48, w: 28, h: 28 },
    { k: 'Options', tip: 'Tùy chỉnh', file: 'options.png', x: 988, y: 48, w: 28, h: 28 },
  ];
  // EXP lên cấp (Đợt 0): round(100 × cấp^1,35); cấp 1 → 100.
  function vlExpNeed(lvl) { return Math.round(100 * Math.pow(lvl, 1.35)); }
  function vlSect() {
    for (var i = 0; i < SECTS.length; i++) if (SECTS[i].slug === mySect) return SECTS[i];
    return null;
  }
  function vlSetBar(id, cur, max, txt) {
    var b = document.getElementById(id); if (!b) return;
    var f = b.querySelector('i'), s = b.querySelector('span');
    var p = max > 0 ? Math.max(0, Math.min(1, cur / max)) : 0;
    if (f) f.style.width = (p * 100).toFixed(1) + '%';
    if (s) s.textContent = txt !== undefined ? txt : (cur + '/' + max);
  }
  function vlChatLine(boxId, html) {
    var box = document.getElementById(boxId); if (!box) return;
    var d = document.createElement('div'); d.innerHTML = html;
    box.appendChild(d);
    while (box.children.length > 50) box.removeChild(box.firstChild);
    box.scrollTop = box.scrollHeight;
  }
  function vlChatSys(html) { vlChatLine('vlChatSys', html); }
  function vlChatMsg(html) { vlChatLine('vlChatList', html); }
  // Ảnh đại diện: khung key_front của phái đã chọn, crop đầu + vai (đầu khung).
  // Atlas nhân vật tải bất đồng bộ — chưa sẵn thì chữ cái đầu tên phái làm chỗ giữ.
  function vlSetAvatar() {
    var ava = document.getElementById('vlAva'); if (!ava) return;
    if (vlHud.avaSect === mySect) return;
    var C = window.__ART2_CHAR;
    var f = (C && C.frames) ? C.frames[mySect + '_key_front'] : null;
    if (f && C.atlas) {
      var w = ava.clientWidth || 46;
      var k = w / f.w;
      ava.style.backgroundImage = 'url(' + C.atlas + ')';
      ava.style.backgroundSize = Math.round(2048 * k) + 'px ' + Math.round(2048 * k) + 'px';
      ava.style.backgroundPosition = (-(f.x * k)) + 'px ' + (-(f.y * k)) + 'px';
      ava.textContent = '';
      vlHud.avaSect = mySect;
    } else {
      var s = vlSect();
      ava.textContent = s ? s.name.charAt(0) : '?';
    }
  }
  // Vẽ bản đồ đảo vào 1 canvas vuông (minimap 128 hoặc bản đồ lớn 512).
  function vlDrawMapInto(cv, size) {
    if (!cv) return;
    var c2 = cv.getContext('2d'); if (!c2) return;
    var S = size / 32000; // 1px = 32000/size đơn vị thế giới
    c2.fillStyle = '#305c7e'; c2.fillRect(0, 0, size, size); // biển (palette)
    var M = mapData && mapData.thanhMoi;
    if (M && M.rings) {
      // Vẽ từ vòng ngoài (V8) vào trong (V1): mỗi vòng là vành chữ nhật.
      for (var i = M.rings.length - 1; i >= 0; i--) {
        var o = M.rings[i].outer;
        if (!o) continue;
        c2.fillStyle = VL_RING_COLORS[i] || '#555';
        c2.fillRect(o.x0 * S, o.y0 * S, (o.x1 - o.x0) * S, (o.y1 - o.y0) * S);
      }
      // Thành: ô quảng trường lát đá giữa đảo.
      if (M.plaza) {
        c2.fillStyle = '#b3afac';
        c2.fillRect(M.plaza.x0 * S, M.plaza.y0 * S,
          (M.plaza.x1 - M.plaza.x0) * S, (M.plaza.y1 - M.plaza.y0) * S);
      }
    }
    // Chấm người chơi (vòng vàng + chấm trắng).
    if (playerPos) {
      var r = Math.max(2, size / 128 * 3);
      c2.fillStyle = '#fff';
      c2.beginPath(); c2.arc(playerPos.x * S, playerPos.y * S, r, 0, 6.2832); c2.fill();
      c2.strokeStyle = '#e3c15a'; c2.lineWidth = Math.max(1, size / 128);
      c2.beginPath(); c2.arc(playerPos.x * S, playerPos.y * S, r + 1.5, 0, 6.2832); c2.stroke();
    }
  }
  function vlDrawMinimap() { vlDrawMapInto(document.getElementById('vlMmCv'), 128); }
  function vlShowBigMap() {
    openDialog('Bản đồ thế giới — Đảo Ba Lăng',
      '<p style="color:#a6a3a0;font-size:12px">Bấm lên bản đồ để di chuyển tới đó (như bấm bản đồ nhỏ).</p>' +
      '<canvas id="vlBigMap" width="512" height="512" style="width:100%;max-width:512px;border:1px solid #c9a227;cursor:crosshair"></canvas>');
    var cv = document.getElementById('vlBigMap');
    if (cv) {
      vlDrawMapInto(cv, 512);
      cv.addEventListener('click', function (ev) {
        var r = cv.getBoundingClientRect();
        var wx = Math.round((ev.clientX - r.left) / r.width * 32000);
        var wy = Math.round((ev.clientY - r.top) / r.height * 32000);
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'moveto', x: wx, y: wy }));
        }
        closeDialog();
      });
    }
  }
  function vlSlotAction(i) {
    vlChatSys('Ô ' + (i + 1) + ' trống — chưa gắn vật phẩm dùng nhanh.');
  }
  // Ô chiêu T (dame) / P (buff) — thi triển chiêu phái mình (Đợt B).
  function vlSkillAction(side) {
    castMySkill(side === 'left' ? 'dmg' : 'buff');
  }
  function vlTaskHtml() {
    var q = vlHud.quests;
    var h = '<p><b>Chuỗi Vòng Săn Ba Lăng</b> — theo Lão Trương, 6 chương. ' +
      'Gây ≥5% dame mới tính chỉ tiêu; vé Tứ Hung vào túi người dame cao nhất, ' +
      'không giao dịch, không rơi khi chết.</p>';
    if (q && q.chapters) {
      h += '<ol style="margin:6px 0;padding-left:20px">';
      for (var i = 0; i < q.chapters.length; i++) {
        var c = q.chapters[i];
        var rw = c.reward ? (c.reward.gear || c.reward.materials || c.reward.title || '') : '';
        h += '<li><b>' + esc(c.id + ' · ' + c.name) + '</b> (Vòng ' + c.ring + ')' +
          (rw ? ' — ' + esc(rw) : '') + '</li>';
      }
      h += '</ol>';
    } else {
      h += '<p style="color:#a6a3a0;font-size:12px">Đang tải quests.json…</p>';
    }
    h += '<p style="color:#a6a3a0;font-size:12px">Nhiệm vụ thật (nhận/trả/đếm giết) làm ở Đợt E.</p>';
    return h;
  }
  // Shop Ngự Cát: giá đọc từ prices.json (Đợt 0 freeze), tên/công dụng theo
  // items.json; giá null = chưa định giá (chốt ở Đợt H). Chưa tải được
  // prices.json thì dùng giá đã chốt làm dự phòng.
  function vlShopHtml() {
    var P = (vlHud.prices && vlHud.prices.prices) || {};
    function gia(id, duPhong) {
      var p = P[id] && P[id].buy;
      return (typeof p === 'number') ? p : duPhong;
    }
    function dong(ten, giaTien, congDung) {
      return '<p><b>' + ten + '</b> — ' +
        (giaTien === null ? 'chưa định giá (Đợt H)' :
          '<b>' + giaTien.toLocaleString('vi-VN') + ' lượng/cái</b>') +
        ' · ' + congDung + '</p>';
    }
    var h = '<p>Shop bán vật phẩm, mở mọi lúc từ ô Ngự Cát trên giao diện. ' +
      'Tên đỏ mua được ở đây (nhà shop ngoài cổng tây).</p>';
    h += dong('Tiêu Kíp Tán', gia('tieu-kip-tan', 50000), '−1 điểm PK khi dùng');
    h += dong('Đá Đúc Lại', gia('da-duc-lai', 100000),
      'đổi nhánh trang bị tại Thợ Rèn (boss trung/cao rớt hiếm 10%)');
    h += dong('Thuốc Hồi Máu', gia('thuoc-hoi-mau', null), 'hồi máu khi dùng');
    h += dong('Thuốc Hồi Sức', gia('thuoc-hoi-suc', null), 'hồi thể lực khi dùng');
    h += '<p style="color:#a6a3a0;font-size:12px">Không bán Đá Cường Hóa, ' +
      'không bán đồ bậc cao. Mua/bán thật nối máy chủ ở Đợt B/H.</p>';
    return h;
  }
  // Tóm tắt bộ đồ từ hồ sơ máy chủ (bậc + nhánh + cấp cộng từng món).
  function gearSummary() {
    if (!myProfile || !myProfile.gear) return '—';
    var g = myProfile.gear;
    var branch = g.branchByTier ? g.branchByTier[g.tier] : null;
    var bname = '';
    if (branch && itemsData && itemsData.gearSet.branches[branch]) {
      var br = itemsData.gearSet.branches[branch];
      bname = ' · nhánh ' + br.name +
        (br.forms && br.forms[g.tier] ? ' (' + br.forms[g.tier] + ')' : '');
    }
    var plus = g.plus || {};
    var sum = 0, n = 0;
    for (var k in plus) { sum += plus[k]; n++; }
    return 'Bộ Đồ Thợ Săn Tập Sự ' + g.tier + bname +
      ' · cộng trung bình +' + (n ? (sum / n).toFixed(1) : '0');
  }
  function inventoryHtml() {
    if (!myProfile) return '<p>Đang tải hồ sơ…</p>';
    var inv = myProfile.inventory || [];
    var h = '<p>Vàng: <b>' + (myProfile.gold || 0).toLocaleString('vi-VN') +
      ' lượng</b></p>';
    if (!inv.length) {
      h += '<p>Túi trống — đánh quái rớt nguyên liệu (30%/con), ' +
        'boss rớt nguyên liệu + Đá Cường Hóa.</p>';
      return h;
    }
    h += '<ul style="margin:6px 0;padding-left:20px">';
    for (var i = 0; i < inv.length; i++) {
      var it = inv[i];
      var id = it.itemId || it.id;
      var qty = (typeof it.qty === 'number') ? it.qty :
        (typeof it.count === 'number' ? it.count : 1);
      h += '<li><b>' + esc(itemName(id)) + '</b> × ' + qty + '</li>';
    }
    h += '</ul><p style="color:#a6a3a0;font-size:12px">Nguyên liệu dùng tại ' +
      'Thợ Rèn trong thành để nâng bậc/cộng đồ.</p>';
    return h;
  }
  function skillsHtml() {
    var s = vlSect();
    var h = '<p>Phái <b>' + (s ? s.name + ' · hệ ' + s.elem : mySect) +
      '</b> — 3 chiêu: dame (phím T), buff (phím P), bị động tự kích hoạt.</p>';
    var kinds = [['dmg', 'Chiêu dame (T)'], ['buff', 'Chiêu buff (P)'],
      ['passive', 'Chiêu bị động']];
    for (var i = 0; i < kinds.length; i++) {
      var sk = mySkill(kinds[i][0]);
      if (!sk) {
        h += '<p>' + kinds[i][1] + ': đang tải dữ liệu chiêu…</p>';
        continue;
      }
      h += '<p><b>' + esc(sk.name) + '</b> — ' + kinds[i][1] +
        ' · mở cấp ' + sk.unlockLvl +
        (sk.cdMs ? ' · hồi ' + (sk.cdMs / 1000) + 's' : '') +
        (sk.costNL ? ' · tốn ' + sk.costNL + ' Nội lực' : '') +
        '<br><span style="color:#a6a3a0;font-size:12px">' + esc(sk.desc) +
        '</span></p>';
    }
    h += '<p style="color:#a6a3a0;font-size:12px">Click quái để chọn mục tiêu ' +
      '+ tự đánh đòn cơ bản; T thi triển chiêu dame lên mục tiêu, P buff bản thân.</p>';
    return h;
  }
  function vlFBtnAction(k) {
    var s = vlSect();
    switch (k) {
      case 'Status':
        openDialog('Nhân vật — ' + (s ? s.name : mySect),
          '<p>Môn phái: <b>' + (s ? s.name + ' · hệ ' + s.elem : mySect) + '</b></p>' +
          '<p>Vũ khí: <b>' + (s ? s.weapon : '—') + '</b></p>' +
          '<p>Cấp: <b>' + vlHud.level + '</b> · Kinh nghiệm: ' + vlHud.exp + '/' + vlExpNeed(vlHud.level) + '</p>' +
          '<p>Sinh lực: <b>' + (playerPos ? Math.round(playerPos.hp) + '/' + Math.round(playerPos.maxHp) : '—') +
          '</b> · Nội lực: <b>' + Math.round(vlHud.mp) + '/' + Math.round(vlHud.maxMp) + '</b></p>' +
          '<p>Công: <b>' + (myProfile ? myProfile.atk : '—') + '</b> · Thủ: <b>' +
          (myProfile ? myProfile.def : '—') + '</b> · Vàng: <b>' +
          (myProfile ? (myProfile.gold || 0).toLocaleString('vi-VN') : '—') + ' lượng</b></p>' +
          '<p>' + gearSummary() + '</p>');
        break;
      case 'Items':
        openDialog('Túi đồ', inventoryHtml());
        break;
      case 'ItemEx':
        openDialog('Túi hành trang', '<p>Túi hành trang trống — chưa mở.</p>');
        break;
      case 'Skills':
        openDialog('Võ công — ' + (s ? s.name : mySect), skillsHtml());
        break;
      case 'Task':
        openDialog('Nhiệm vụ', vlTaskHtml());
        break;
      case 'Friend':
        openDialog('Hảo hữu', '<p>Hảo hữu chưa mở (kết bạn làm sau).</p>');
        break;
      case 'Team':
        openDialog('Đội ngũ', '<p>Đội ngũ chưa mở (party tối đa 3 người, làm ở Đợt D/E).</p>');
        break;
      case 'Faction':
        openDialog('Bang phái', '<p>Bang phái chưa mở (nhà bang phái trong thành).</p>');
        break;
      case 'ChatRoom':
        openDialog('Phòng', '<p>Phòng chưa mở (phòng chat làm sau).</p>');
        break;
      case 'Options':
        openDialog('Tùy chỉnh',
          '<p>Âm thanh: <b>tắt</b> · Hiệu ứng: <b>bật</b> · Tự đánh: <b>tắt</b></p>' +
          '<p style="color:#a6a3a0;font-size:12px">Tùy chỉnh chi tiết làm sau.</p>' +
          '<p><button id="vlBtnDo">Bảng đo (F9)</button></p>');
        var bd = document.getElementById('vlBtnDo');
        if (bd) bd.addEventListener('click', function () { toggleMeasure(); });
        break;
      case 'Sit': vlChatSys('Ngồi — chưa mở.'); break;
      case 'ChoTroi': vlChatSys('Chợ Trời — chưa mở (giao dịch giữa người chơi làm sau).'); break;
      case 'Horse': vlChatSys('Lên ngựa — chưa có ngựa (thưởng Chương 5: Ngựa Chiến Ba Lăng).'); break;
      case 'Exchange': vlChatSys('Giao dịch — chưa mở.'); break;
      case 'Rec': vlChatSys('Quay phim — chưa mở.'); break;
      case 'PK':
        vlChatSys('PK mở từ cấp 20, chỉ ngoài thành (Đợt F). Bạn đang cấp ' + vlHud.level + '.');
        break;
      case 'Market': // ô Ngự Cát luôn hiện — mở shop mọi lúc
        openDialog('Shop Ngự Cát', vlShopHtml());
        break;
      default: vlChatSys('Nút ' + k + ' chưa mở.'); break;
    }
  }
  function vlMmAction(k) {
    switch (k) {
      case 'BtnFlag':
        vlChatSys('Cắm cờ: bấm lên bản đồ nhỏ là chạy tới chỗ đó, đừng bấm lung tung.');
        break;
      case 'SwitchBtn':
      case 'WorldMapBtn':
        vlShowBigMap();
        break;
      case 'CaveMapBtn':
        vlChatSys('Bản đồ sơn động chưa có — Ải Thí Luyện làm ở Đợt D.');
        break;
    }
  }
  function vlSendChat() {
    var inp = document.getElementById('vlChatInput'); if (!inp) return;
    var t = inp.value.trim(); if (!t) return;
    vlChatMsg('<b style="color:#e3c15a">Bạn</b> [' + VL_CHANS[vlHud.chan] + ']: ' + esc(t));
    vlChatSys('Tin chỉ hiện local — máy chủ chưa có kênh chat, sẽ nối sau.');
    inp.value = '';
  }
  function buildVL1Hud() {
    if (vlHud.built) return;
    vlHud.built = true;
    // 9 ô đồ (phím 1–9) + 2 ô chiêu T/P.
    var slotsRow = document.getElementById('vlSlotsRow');
    for (var i = 0; i < 9; i++) {
      (function (n) {
        var d = document.createElement('div');
        d.className = 'vlSlot'; d.style.left = (128 + n * 40) + 'px';
        d.title = 'Ô đồ ' + (n + 1) + ' (phím ' + (n + 1) + ')';
        d.innerHTML = '<i>' + (n + 1) + '</i>';
        d.addEventListener('click', function () { vlSlotAction(n); });
        slotsRow.appendChild(d);
      })(i);
    }
    var sk = [['left', 500, 'T'], ['right', 540, 'P']];
    for (var j = 0; j < sk.length; j++) {
      (function (side, x, letter) {
        var d = document.createElement('div');
        d.className = 'vlSkill'; d.style.left = x + 'px';
        d.id = side === 'left' ? 'vlSkillL' : 'vlSkillR';
        d.title = 'Ô chiêu ' + (side === 'left' ? 'trái' : 'phải') + ' (' + letter + ')';
        d.innerHTML = '<b>' + letter + '</b>' +
          '<div class="vlSkillCd" id="' + (side === 'left' ? 'vlSkillCdL' : 'vlSkillCdR') + '"></div>' +
          '<span class="vlSkillName" id="' + (side === 'left' ? 'vlSkillNameL' : 'vlSkillNameR') + '"></span>';
        d.addEventListener('click', function () { vlSkillAction(side); });
        slotsRow.appendChild(d);
      })(sk[j][0], sk[j][1], sk[j][2]);
    }
    vlSkillLabels();
    // Nút chức năng (sprite 3 khung: up/down/over — CSS dùng --w/--h).
    var fRow = document.getElementById('vlFBtnsRow');
    for (var b = 0; b < VL_FBTNS.length; b++) {
      (function (btn) {
        var d = document.createElement('div');
        d.className = 'vlFBtn'; d.title = btn.tip;
        d.style.left = btn.x + 'px'; d.style.top = btn.y + 'px';
        d.style.setProperty('--w', btn.w + 'px');
        d.style.setProperty('--h', btn.h + 'px');
        d.style.backgroundImage = 'url(ui2/btn/' + btn.file + ')';
        d.addEventListener('click', function () { vlFBtnAction(btn.k); });
        fRow.appendChild(d);
      })(VL_FBTNS[b]);
    }
    // Thẻ kênh chat.
    var tabs = document.getElementById('vlChatTabs');
    for (var t = 0; t < VL_TABS.length; t++) {
      (function (tab) {
        var d = document.createElement('div');
        d.className = 'vlTab' + (tab === vlHud.tab ? ' sel' : '');
        d.textContent = tab;
        d.addEventListener('click', function () {
          vlHud.tab = tab;
          var all = tabs.querySelectorAll('.vlTab');
          for (var q = 0; q < all.length; q++) {
            all[q].className = 'vlTab' + (all[q].textContent === tab ? ' sel' : '');
          }
          vlChatSys('Kênh ' + tab + ' — chưa có tin (máy chủ chưa có kênh chat).');
        });
        tabs.appendChild(d);
      })(VL_TABS[t]);
    }
    // Nút minimap + tên/tọa độ.
    var mmBtns = document.querySelectorAll('#vlMm .vlMmBtn');
    for (var m = 0; m < mmBtns.length; m++) {
      (function (el) {
        el.addEventListener('click', function () { vlMmAction(el.getAttribute('data-mm')); });
      })(mmBtns[m]);
    }
    var mmName = document.getElementById('vlMmName');
    if (mmName) mmName.addEventListener('click', vlShowBigMap);
    var mmPos = document.getElementById('vlMmPos');
    if (mmPos) mmPos.addEventListener('click', vlShowBigMap);
    var mmCv = document.getElementById('vlMmCv');
    if (mmCv) mmCv.addEventListener('click', function (ev) {
      var r = mmCv.getBoundingClientRect();
      var wx = Math.round((ev.clientX - r.left) / r.width * 32000);
      var wy = Math.round((ev.clientY - r.top) / r.height * 32000);
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'moveto', x: wx, y: wy }));
      }
    });
    // Ô chat: nút kênh, gửi, biểu cảm, Enter.
    var chBtn = document.getElementById('vlChBtn');
    if (chBtn) chBtn.addEventListener('click', function () {
      vlHud.chan = (vlHud.chan + 1) % VL_CHANS.length;
      chBtn.textContent = VL_CHANS[vlHud.chan];
      chBtn.title = 'Kênh chat: ' + VL_CHANS[vlHud.chan];
    });
    var sendBtn = document.getElementById('vlSendBtn');
    if (sendBtn) sendBtn.addEventListener('click', vlSendChat);
    var faceBtn = document.getElementById('vlFaceBtn');
    if (faceBtn) faceBtn.addEventListener('click', function () { vlChatSys('Biểu cảm chưa mở.'); });
    var inp = document.getElementById('vlChatInput');
    if (inp) {
      inp.addEventListener('keydown', function (ev) {
        ev.stopPropagation();
        if (ev.key === 'Enter') vlSendChat();
      });
      inp.addEventListener('focus', function () {
        document.getElementById('vlHud').classList.add('vlChatOpen');
      });
    }
    var tog = document.getElementById('vlChatToggle');
    if (tog) tog.addEventListener('click', function () {
      document.getElementById('vlHud').classList.toggle('vlChatOpen');
    });
    var ava = document.getElementById('vlAva');
    if (ava) ava.addEventListener('click', function () { vlFBtnAction('Status'); });
    var el = document.getElementById('vlElem');
    if (el) el.addEventListener('click', function () {
      var s2 = vlSect();
      var e = s2 ? s2.elem : 'Kim';
      var sinh = { 'Kim': 'Thủy', 'Thủy': 'Mộc', 'Mộc': 'Hỏa', 'Hỏa': 'Thổ', 'Thổ': 'Kim' };
      var khac = { 'Kim': 'Mộc', 'Mộc': 'Thổ', 'Thổ': 'Thủy', 'Thủy': 'Hỏa', 'Hỏa': 'Kim' };
      openDialog('Ngũ hành — ' + e,
        '<p>Phái ' + (s2 ? s2.name : mySect) + ' thuộc hệ <b>' + e + '</b>.</p>' +
        '<p>Tương sinh: ' + e + ' sinh ' + sinh[e] + ' (buff theo chiều sinh).</p>' +
        '<p>Tương khắc: ' + e + ' khắc ' + khac[e] + ' (dame khắc ×1,25, bị khắc ×0,90).</p>');
    });
    var rank = document.getElementById('vlRank');
    if (rank) rank.addEventListener('click', function () {
      openDialog('Hạng', '<p>Chưa có hệ xếp hạng.</p>');
    });
    // Ô Ngự Cát luôn hiện (Huy lệnh 11:38 08/12/2026): bấm mở shop mọi lúc.
    var nguCat = document.getElementById('vlNguCat');
    if (nguCat) nguCat.addEventListener('click', function () { vlFBtnAction('Market'); });
    // Nhiệm vụ thật từ quests.json (Đợt 0 đã freeze).
    fetch('quests.json').then(function (r) { return r.json(); })
      .then(function (d) { vlHud.quests = d; })
      .catch(function () {});
    // Giá shop Ngự Cát từ prices.json (Đợt 0 freeze; giá null = Đợt H).
    fetch('prices.json').then(function (r) { return r.json(); })
      .then(function (d) { vlHud.prices = d; })
      .catch(function () {});
    // Phím hotbar: 1–9 ô đồ, T/P ô chiêu (không đè WASD di chuyển).
    window.addEventListener('keydown', function (ev) {
      if (!vlHud.shown) return;
      var ae = document.activeElement;
      if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA')) return;
      var m = /^Digit([1-9])$/.exec(ev.code);
      if (m) { vlSlotAction(parseInt(m[1], 10) - 1); return; }
      if (ev.code === 'KeyT') vlSkillAction('left');
      if (ev.code === 'KeyP') vlSkillAction('right');
    });
    window.addEventListener('resize', vlHudLayout);
    vlHudLayout();
  }
  // Co giãn 2 dải theo màn hình (máy tính): scale min(1, vw/1024), căn giữa.
  // Điện thoại (<700px): CSS media query sắp lại bố cục gọn, xóa transform.
  function vlHudLayout() {
    if (!vlHud.built) return;
    var vw = window.innerWidth;
    var phone = vw < 700;
    var top = document.getElementById('vlTop');
    var bot = document.getElementById('vlBot');
    var mm = document.getElementById('vlMm');
    var ch = document.getElementById('vlChat');
    var btnDo = document.getElementById('btnDo');
    if (!phone) {
      var s = Math.min(1, vw / 1024);
      if (top) top.style.transform = 'translateX(-50%) scale(' + s + ')';
      if (bot) bot.style.transform = 'translateX(-50%) scale(' + s + ')';
      if (mm) mm.style.transform = 'scale(' + s + ')';
      if (ch) ch.style.transform = 'scale(' + s + ')';
      if (btnDo) btnDo.style.display = '';
    } else {
      if (top) top.style.transform = '';
      if (bot) bot.style.transform = '';
      if (mm) mm.style.transform = '';
      if (ch) ch.style.transform = '';
      if (btnDo) btnDo.style.display = 'none'; // điện thoại không có F9
    }
    vlSetAvatar();
  }
  function vlHudShow() {
    if (!art2) return; // HUD VL1 chỉ sau cờ ?art=moi2
    if (!vlHud.built) buildVL1Hud();
    vlHud.shown = true;
    document.getElementById('vlHud').style.display = 'block';
    // Ẩn panel debug + hướng dẫn cũ (trùng vị trí khung chat HUD mới).
    var h = document.getElementById('hud'); if (h) h.style.display = 'none';
    var hp = document.getElementById('help'); if (hp) hp.style.display = 'none';
    vlHudLayout();
    vlHudUpdate();
    if (!vlHud.welcomed) {
      vlHud.welcomed = true;
      vlChatSys('Chào mừng tới Ba Lăng! Khung chat hiện chỉ local — máy chủ chưa có kênh chat.');
      vlChatSys('Di chuyển: WASD/mũi tên · Click quái: chọn + tự đánh · T: chiêu dame · P: chiêu buff.');
      vlChatSys('Ra khỏi cổng thành săn quái kiếm nguyên liệu, về Thợ Rèn nâng/cộng đồ.');
    }
  }
  var vlLastMmDraw = 0;
  function vlHudUpdate() {
    if (!vlHud.shown) return;
    var hp = 100, mhp = 100;
    if (playerPos) {
      hp = (typeof playerPos.hp === 'number') ? playerPos.hp : 100;
      mhp = playerPos.maxHp || 100;
    }
    vlSetBar('vlBarHp', hp, mhp, Math.max(0, Math.round(hp)) + '/' + Math.round(mhp));
    // Nội lực thật (Đợt B): snapshot mang nl/nlMax của người chơi; hồ sơ
    // (profile event) là dự phòng khi snapshot chưa tới.
    if (playerPos && typeof playerPos.nl === 'number') {
      vlHud.mp = playerPos.nl;
      vlHud.maxMp = playerPos.nlMax || vlHud.maxMp;
    }
    vlSetBar('vlBarMp', vlHud.mp, vlHud.maxMp,
      Math.round(vlHud.mp) + '/' + Math.round(vlHud.maxMp));
    vlSetBar('vlBarStamina', vlHud.stamina, 100, vlHud.stamina + '/100');
    vlSetBar('vlBarExp', vlHud.exp, vlExpNeed(vlHud.level),
      vlHud.exp + '/' + vlExpNeed(vlHud.level));
    // Lớp phủ hồi chiêu 2 ô T/P (chỉ ghi DOM khi % đổi ≥2 để tránh thrash).
    var cdNow = Date.now();
    var cdPairs = [['dmg', 'vlSkillCdL'], ['buff', 'vlSkillCdR']];
    for (var ci = 0; ci < cdPairs.length; ci++) {
      var skc = mySkill(cdPairs[ci][0]);
      var cdEl = document.getElementById(cdPairs[ci][1]);
      if (!cdEl) continue;
      var pct = 0;
      if (skc && skillCdUntil[skc.id] && skillCdUntil[skc.id] > cdNow &&
          skillCdTotal[skc.id]) {
        pct = Math.round((skillCdUntil[skc.id] - cdNow) / skillCdTotal[skc.id] * 100);
      }
      var prev = parseInt(cdEl.getAttribute('data-pct') || '0', 10);
      if (Math.abs(pct - prev) >= 2 || (pct === 0 && prev !== 0)) {
        cdEl.setAttribute('data-pct', String(pct));
        cdEl.style.height = pct + '%';
      }
    }
    var lv = document.getElementById('vlLv');
    if (lv) lv.textContent = 'Cấp ' + vlHud.level;
    var sc = vlSect();
    var sectEl = document.getElementById('vlSect');
    if (sectEl && sc) sectEl.textContent = sc.name;
    var elBadge = document.getElementById('vlElem');
    if (elBadge && sc) elBadge.textContent = sc.elem;
    if (playerPos) {
      var mmName = document.getElementById('vlMmName');
      var an = areaName(playerPos.x, playerPos.y);
      if (mmName && mmName.textContent !== an) mmName.textContent = an;
      var mmPos = document.getElementById('vlMmPos');
      var ps = Math.round(playerPos.x) + '/' + Math.round(playerPos.y);
      if (mmPos && mmPos.textContent !== ps) mmPos.textContent = ps;
    }
    vlSetAvatar();
    // Minimap vẽ lại tối đa 5 lần/giây (đủ cho chấm người chơi).
    var now = Date.now();
    if (now - vlLastMmDraw > 200) { vlLastMmDraw = now; vlDrawMinimap(); }
  }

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

  // ---- Event combat từ máy chủ (Đợt B) ----
  // Màu hạt accent theo hệ (họ màu art bible, khớp atlas FX sóng 0).
  var ELEM_COLORS = { 'Kim': '#e8c84a', 'Mộc': '#5fae4e', 'Thủy': '#6fc3df',
    'Hỏa': '#e86a3a', 'Thổ': '#c9a227' };
  function spawnParticles(x, y, color, n, spread, up) {
    // Trần: pool 256 hạt, ≤12 hạt/FX (skills.json _meta.fxCaps).
    n = Math.min(n, 12);
    for (var i = 0; i < n && fxParts.length < 256; i++) {
      var a = Math.random() * Math.PI * 2;
      var v = (0.3 + Math.random() * 0.7) * (spread || 90);
      fxParts.push({ x: x, y: y, vx: Math.cos(a) * v,
        vy: Math.sin(a) * v * 0.5 - (up || 40),
        t0: Date.now(), life: 350 + Math.random() * 350,
        color: color, r: 2 + Math.random() * 2.5 });
    }
  }
  // 1 event cast → 1 FX client-side: đạn bay + nổ (dame), vòng dưới chân
  // (buff), dấu + chớp (bị động). Khung phái chưa có art (9 phái còn lại)
  // rơi về khung lõi hệ fx_core_<he>_*; thiếu cả lõi thì chỉ hạt accent.
  function spawnCastFx(ev) {
    var caster = rendered.get(ev.casterId);
    if (!caster) return;
    var sk = ev.skillId && ev.skillId !== 'basic' ? skillById(ev.skillId) : null;
    var elem = sk ? sk.element : null;
    var color = (elem && ELEM_COLORS[elem]) || '#e8c84a';
    var now = Date.now();
    if (!sk) { // đòn cơ bản: tia lửa nhỏ tại mục tiêu, không sprite
      var t0 = ev.targetId != null ? rendered.get(ev.targetId) : null;
      if (t0) spawnParticles(t0.x, t0.y - 30, '#f2e2b8', 4, 70, 30);
      return;
    }
    var frames = (sk.fx && sk.fx.frames) || [];
    var dur = (sk.fx && sk.fx.durMs) || ev.durMs || 600;
    var elemKey = { 'Kim': 'kim', 'Mộc': 'moc', 'Thủy': 'thuy',
      'Hỏa': 'hoa', 'Thổ': 'tho' }[elem] || 'kim';
    var hasFx = function (nm) { return !!(fxReady && fxFrames && fxFrames[nm]); };
    if (sk.kind === 'dmg') {
      var tgt = ev.targetId != null ? rendered.get(ev.targetId) : null;
      var tx = tgt ? tgt.x : caster.x, ty = tgt ? tgt.y : caster.y;
      var proj = frames.filter(function (f) { return f.indexOf('_proj_') >= 0; });
      var burst = frames.filter(function (f) { return f.indexOf('_burst_') >= 0; });
      proj = proj.filter(hasFx); burst = burst.filter(hasFx);
      if (proj.length && burst.length) {
        fxList.push({ kind: 'projburst', proj: proj, burst: burst,
          x: caster.x, y: caster.y - 60, x2: tx, y2: ty - 40,
          t0: now, dur: dur });
      } else if (hasFx('fx_core_' + elemKey + '_burst')) {
        fxList.push({ kind: 'burst', frames: ['fx_core_' + elemKey + '_burst'],
          x: tx, y: ty - 40, t0: now, dur: Math.min(dur, 500) });
      }
      spawnParticles(tx, ty - 40, color, 10, 130, 60);
    } else if (sk.kind === 'buff') {
      var ring = frames.filter(hasFx);
      if (!ring.length && hasFx('fx_core_' + elemKey + '_ring')) {
        ring = ['fx_core_' + elemKey + '_ring'];
      }
      if (ring.length) {
        fxList.push({ kind: 'ring', frames: ring, x: caster.x, y: caster.y,
          t0: now, dur: dur, followId: ev.casterId });
      }
      spawnParticles(caster.x, caster.y - 20, color, 8, 40, 90);
    } else { // passive: dấu tĩnh + chớp (khung phái riêng hoặc lõi hệ)
      var mark = frames.filter(hasFx);
      var seq = mark;
      if (!mark.length && hasFx('fx_core_' + elemKey + '_mark')) {
        seq = ['fx_core_' + elemKey + '_mark'];
        if (hasFx('fx_core_' + elemKey + '_flash')) {
          seq.push('fx_core_' + elemKey + '_flash');
        }
      }
      if (seq.length) {
        fxList.push({ kind: 'burst', frames: seq, x: caster.x,
          y: caster.y - 70, t0: now, dur: dur });
      }
      spawnParticles(caster.x, caster.y - 60, color, 6, 80, 50);
    }
  }
  function handleEvent(ev) {
    if (!ev || !ev.type) return;
    var now = Date.now();
    if (ev.type === 'cast') {
      spawnCastFx(ev);
      // Máy chủ xác nhận cast của mình -> bắt đầu hồi chiêu phía client.
      if (ev.casterId === myId && ev.skillId && ev.skillId !== 'basic') {
        var skc = skillById(ev.skillId);
        if (skc && skc.cdMs) {
          skillCdUntil[skc.id] = now + skc.cdMs;
          skillCdTotal[skc.id] = skc.cdMs;
        }
      }
    } else if (ev.type === 'damage') {
      var t = rendered.get(ev.targetId);
      if (t) {
        dmgNums.push({ x: t.x + (Math.random() * 30 - 15), y: t.y - 90,
          text: ev.dodge ? 'Né!' : String(ev.dmg),
          color: ev.dodge ? '#6fc3df' : (ev.crit ? '#ffd479' : '#ffffff'),
          t0: now, crit: !!ev.crit });
        if (dmgNums.length > 60) dmgNums.shift();
      }
      // Hitstop + rung khi MÌNH đánh trúng (33/66/100ms theo độ nặng).
      if (ev.attackerId === myId && !ev.dodge) {
        var hs = ev.dmg >= 100 ? 100 : (ev.dmg >= 30 ? 66 : 33);
        if (ev.crit) hs += 33;
        hitstopUntil = Math.max(hitstopUntil, now + hs);
        if (ev.crit || ev.dmg >= 100) shakeUntil = now + 110;
      }
    } else if (ev.type === 'die') {
      if (ev.id === myId) {
        targetId = null;
        vlChatSys('Bạn đã chết — hồi sinh sau 5 giây ở cổng thành gần nhất.');
      } else if (ev.id === targetId) {
        targetId = null;
      }
    } else if (ev.type === 'loot') {
      vlChatSys('Nhận được: <b>' + esc(itemName(ev.itemId)) + '</b> × ' + ev.qty);
    } else if (ev.type === 'gear-result') {
      vlChatSys((ev.ok ? '' : 'Không được: ') + esc(ev.msg || ''));
      if (gearDlgOpen) openGearDialog(); // làm mới khung Thợ Rèn
    } else if (ev.type === 'notice') {
      vlChatSys(esc(ev.msg || ''));
    }
  }
  function handleProfile(p) {
    if (!p) return;
    myProfile = p;
    if (p.sect) {
      mySect = p.sect;
      vlSkillLabels();
    }
    vlHud.level = p.lvl || 1;
    vlHud.exp = p.exp || 0;
    if (typeof p.nl === 'number') vlHud.mp = p.nl;
    if (typeof p.nlMax === 'number') vlHud.maxMp = p.nlMax;
    vlHudUpdate();
  }

  function connect() {
    var proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
    ws = new WebSocket(proto + location.host);
    ws.onopen = function () {
      $('conn').textContent = 'đã kết nối — đang vào game…';
      var name = 'NguoiChoi' + Math.floor(Math.random() * 900 + 100);
      var pid = null;
      try { pid = localStorage.getItem('bl_pid'); } catch (e) {}
      // Join mang theo phái đã chọn + pid (hồ sơ bền Đợt A/B).
      ws.send(JSON.stringify({ type: 'join', name: name, sect: mySect, pid: pid }));
    };
    ws.onmessage = function (ev) {
      var msg;
      try { msg = JSON.parse(ev.data); } catch (e) { return; }
      if (msg.type === 'welcome') {
        myId = msg.id;
        serverOffset = msg.serverTime - Date.now();
        $('conn').textContent = 'đang chơi: ' + msg.name + ' (tick ' + msg.tickHz + ' Hz)';
        if (msg.pid) {
          try { localStorage.setItem('bl_pid', msg.pid); } catch (e) {}
        }
      } else if (msg.type === 'snapshot') {
        lastTick = msg.tick;
        lastSnapT = msg.t;
        measure.recordSnapshot(msg);
      } else if (msg.type === 'profile') {
        handleProfile(msg.profile);
      } else if (msg.type === 'event') {
        handleEvent(msg.event || msg);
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
    // Đang gõ ô chat HUD thì phím không điều khiển nhân vật.
    if (ev.target && (ev.target.tagName === 'INPUT' || ev.target.tagName === 'TEXTAREA')) return;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].indexOf(ev.code) >= 0) ev.preventDefault();
    keys[ev.code] = true;
    sendInput();
  });
  window.addEventListener('keyup', function (ev) {
    if (ev.target && (ev.target.tagName === 'INPUT' || ev.target.tagName === 'TEXTAREA')) return;
    keys[ev.code] = false; sendInput();
  });
  // Giữ phím: gửi heartbeat input mỗi 200 ms để máy chủ không coi là hết hạn.
  inputTimer = setInterval(sendInput, 200);

  function screenToWorld(sx, sy) {
    return { x: cam.x + (sx - canvas.width / 2) / cam.scale,
             y: cam.y + (sy - canvas.height / 2) / cam.scale };
  }

  // ---- Đối thoại: bấm nhà khu / Xa phu / lầu / Ngự Cát mở đối thoại
  // (không đi tới). Dùng dữ liệu map.json (thanhMoi), không đổi logic tele.
  var gearDlgOpen = false; // khung Thợ Rèn đang mở (làm mới khi có gear-result)
  var dlgEl = null;
  function openDialog(title, bodyHtml) {
    if (!dlgEl) dlgEl = document.getElementById('dlg');
    if (!dlgEl) return;
    gearDlgOpen = false; // openGearDialog đặt lại true sau khi gọi hàm này
    document.getElementById('dlgTitle').textContent = title;
    document.getElementById('dlgBody').innerHTML = bodyHtml;
    dlgEl.style.display = 'block';
  }
  function closeDialog() {
    gearDlgOpen = false;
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
    var lvl = myProfile ? (myProfile.lvl || 1) : vlHud.level; // cấp thật (Đợt B)
    var curBand = Math.floor((lvl - 1) / 50); // bậc chứa cấp hiện tại
    var html = '<p>Cấp của bạn: <b>' + lvl + '</b> — chỉ đi được bậc ' +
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
    html += '</div><p style="color:#a6a3a0;font-size:12px">Bậc khóa: chưa đủ cấp ' +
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
  // Khung Thợ Rèn (Đợt B): nâng bậc theo bộ + phân nhánh, cộng từng món,
  // đổi nhánh bằng Đá Đúc Lại. Mọi thao tác gửi WS, máy chủ kiểm + trả
  // gear-result + profile mới; khung tự làm mới khi có kết quả.
  function openGearDialog() {
    if (!myProfile || !myProfile.gear) {
      openDialog('Thợ Rèn', '<p>Đang tải hồ sơ…</p>');
      return;
    }
    var g = myProfile.gear;
    var gs = itemsData ? itemsData.gearSet : null;
    var tierNum = parseInt(String(g.tier).slice(1), 10) || 1;
    var nextTier = 'T' + (tierNum + 1);
    var h = '<p>' + gearSummary() + '</p>';
    h += '<p>Công: <b>' + myProfile.atk + '</b> · Thủ: <b>' + myProfile.def +
      '</b> · Vàng: <b>' + (myProfile.gold || 0).toLocaleString('vi-VN') +
      ' lượng</b> · Cấp: <b>' + myProfile.lvl + '</b></p>';
    // 8 món + cấp cộng + nút cộng.
    if (gs) {
      h += '<table style="width:100%;border-collapse:collapse;font-size:13px">';
      var slotIds = Object.keys(gs.slots);
      for (var i = 0; i < slotIds.length; i++) {
        var sid = slotIds[i];
        var plus = (g.plus && g.plus[sid]) || 0;
        var sname = sid === 'weapon' && vlSect() ? vlSect().weapon : gs.slots[sid].name;
        h += '<tr><td style="padding:2px 4px">' + esc(sname) + ' <b>+' + plus +
          '</b></td><td style="text-align:right;padding:2px 4px">' +
          (plus < 10
            ? '<button data-enhance="' + sid + '">Cộng +' + (plus + 1) +
              ' (' + gs.enhance.rate[plus] + '%, ' + gs.enhance.stones[plus] +
              ' Đá Cường Hóa)</button>'
            : '<span style="color:#a6a3a0">tối đa</span>') +
          '</td></tr>';
      }
      h += '</table>';
      h += '<p style="color:#a6a3a0;font-size:12px">Cộng thất bại giữ nguyên ' +
        'cấp +, không bao giờ rớt xuống. Mỗi + cho +5% Công/Thủ/Máu.</p>';
    }
    // Nâng bậc + chọn nhánh.
    if (gs && tierNum < 4) {
      var up = gs.upgrade;
      var cost = up.costs[nextTier];
      var needLvl = up.levels[nextTier];
      h += '<p><b>Nâng cả bộ lên ' + nextTier + '</b> (cần cấp ' + needLvl +
        ', 100% thành công, không mất cấp +):</p><p>';
      if (cost) {
        var mats = [];
        for (var mid in cost.mats) {
          mats.push(esc(itemName(mid)) + ' × ' + cost.mats[mid]);
        }
        h += mats.join(' · ') + ' · ' + cost.gold.toLocaleString('vi-VN') +
          ' lượng</p><p>';
      }
      h += '<button data-upgrade="hunter">Nâng → Thợ Săn (công)</button> ' +
        '<button data-upgrade="defense">Nâng → Thủ Thành (thủ)</button></p>';
    } else if (tierNum >= 4) {
      h += '<p>Bộ đồ đã đạt bậc cao nhất T4.</p>';
    }
    // Đổi nhánh bậc hiện tại (T2+).
    if (tierNum >= 2) {
      h += '<p>Đổi nhánh bậc ' + g.tier + ' bằng 1 Đá Đúc Lại: ' +
        '<button data-rebranch="hunter">→ Thợ Săn</button> ' +
        '<button data-rebranch="defense">→ Thủ Thành</button></p>';
    }
    h += '<p style="color:#a6a3a0;font-size:12px">Nguyên liệu rớt từ quái ' +
      '(30%/con) và boss. Đá Cường Hóa không bán ở shop.</p>';
    openDialog('Thợ Rèn — nâng/cộng trang bị', h);
    gearDlgOpen = true;
    var bind = function (attr, fn) {
      var btns = document.querySelectorAll('#dlgBody button[' + attr + ']');
      for (var j = 0; j < btns.length; j++) {
        btns[j].addEventListener('click', function (ev) {
          fn(ev.currentTarget.getAttribute(attr));
        });
      }
    };
    bind('data-enhance', function (slot) {
      wsSend({ type: 'gear-enhance', slot: slot });
    });
    bind('data-upgrade', function (branch) {
      wsSend({ type: 'gear-upgrade', branch: branch });
    });
    bind('data-rebranch', function (branch) {
      wsSend({ type: 'gear-rebranch', tier: g.tier, branch: branch });
    });
  }
  // Khung gia nhap mon phai (Huy 11:40 08/12/2026, dac ta trang bi §2.1):
  // luc dau cam Kiem Co Ban, gia nhap xong vu khi doi sang vu khi phai,
  // chi so giu nguyen. Thoi diem chon phai gan cap/nhiem vu nao chua chot
  // — tam thoi gia nhap tu do (ghi ro trong khung).
  function sectInfo(slug) {
    var base = null, i;
    for (i = 0; i < SECTS.length; i++) if (SECTS[i].slug === slug) base = SECTS[i];
    if (!base) return null;
    var info = { slug: slug, name: base.name, elem: base.elem,
                 weapon: base.weapon, desc: '' };
    if (sectsData && sectsData.sects) {
      for (i = 0; i < sectsData.sects.length; i++) {
        if (sectsData.sects[i].id === slug) {
          info.desc = sectsData.sects[i].desc || '';
          info.weapon = sectsData.sects[i].weapon || info.weapon;
        }
      }
    }
    if (skillsData && skillsData.skills) {
      for (i = 0; i < skillsData.skills.length; i++) {
        var sk = skillsData.skills[i];
        if (sk.sect === slug && sk.kind === 'dmg') {
          info.dmgName = sk.name; info.dmgDesc = sk.desc;
          info.dmgLvl = sk.unlockLvl;
        }
      }
    }
    return info;
  }
  // Phai da gia nhap hieu luc: gia nhap qua nha phai phien nay, hoac phai
  // may chu da luu trong profile (Dot B).
  function effJoinedSect() {
    return joinedSect || (myProfile && myProfile.sect) || null;
  }
  function openJoinSect(slug) {
    var info = sectInfo(slug);
    if (!info) return;
    var cur = effJoinedSect();
    var curInfo = cur ? sectInfo(cur) : null;
    var curWeapon = curInfo ? curInfo.weapon : 'Kiếm Cơ Bản';
    var h = '<p><b>' + esc(info.name) + ' · hệ ' + esc(info.elem) + '</b></p>';
    if (info.desc) h += '<p>' + esc(info.desc) + '</p>';
    h += '<p>Vũ khí sau khi gia nhập: <b>' + esc(info.weapon) + '</b>.</p>';
    h += '<p>Vũ khí hiện tại: <b>' + esc(curWeapon) + '</b> — chỉ số giữ ' +
      'nguyên (Công 20, Thủ 0, Máu 0 ở T1).</p>';
    if (info.dmgName) {
      h += '<p>Chiêu dame: <b>' + esc(info.dmgName) + '</b> — mở cấp ' +
        info.dmgLvl + '.</p>';
    }
    if (cur === slug) {
      h += '<p>Bạn đã là đệ tử phái này.</p>';
    } else {
      h += '<p><button id="btnJoinSect">Gia nhập ' + esc(info.name) +
        '</button></p>';
    }
    h += '<p style="color:#a6a3a0;font-size:12px">Lưu ý: thời điểm chọn ' +
      'phái gắn với cấp/nhiệm vụ nào chưa chốt — tạm thời gia nhập tự do.</p>';
    openDialog('Gia nhập môn phái — ' + info.name, h);
    var btn = document.getElementById('btnJoinSect');
    if (btn) btn.addEventListener('click', function () { joinSect(slug); });
  }
  function joinSect(slug) {
    var info = sectInfo(slug);
    if (!info) return false;
    joinedSect = slug;
    mySect = slug;
    wsSend({ type: 'sect', sect: mySect }); // phai len may chu (Dot B luu profile)
    vlSkillLabels();
    openDialog('Gia nhập môn phái — ' + info.name,
      '<p>Đã gia nhập <b>' + esc(info.name) + '</b> (hệ ' + esc(info.elem) +
      '). Vũ khí đổi sang <b>' + esc(info.weapon) + '</b> — chỉ số giữ ' +
      'nguyên.</p>');
    return true;
  }
  // Trả true nếu click trúng 1 khu / nhà phái / Xa phu / lầu (đã mở đối thoại).
  function handleZoneClick(wx, wy) {
    if (!mapData || !mapData.thanhMoi) return false;
    var M = mapData.thanhMoi;
    var i, h;
    for (i = 0; i < M.houses.length; i++) {
      h = M.houses[i];
      if (wx >= h.x - 190 && wx <= h.x + 190 &&
          wy >= h.y + h.h / 2 - 300 && wy <= h.y + h.h / 2) {
        if (h.id === 'thoren') { openGearDialog(); return true; }
        openDialog(h.name, '<p>' + esc(h.desc) + '</p>');
        return true;
      }
    }
    // Nha mon phai (Huy 11:40 08/12/2026): bam mo khung gia nhap.
    var shs = M.sectHouses || [];
    for (i = 0; i < shs.length; i++) {
      var sh = shs[i];
      if (wx >= sh.x - 190 && wx <= sh.x + 190 &&
          wy >= sh.y + sh.h / 2 - 300 && wy <= sh.y + sh.h / 2) {
        openJoinSect(sh.id);
        return true;
      }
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
        '<p><button id="btnVaoAi">Vào Ải Thí Luyện</button></p>' +
        '<p style="color:#a6a3a0;font-size:12px">Quảng trường này cũng là sân đấu lôi đài.</p>');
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
    // Bấm nhà/Xa phu/lầu thì mở đối thoại, KHÔNG đi tới.
    if (handleZoneClick(w.x, w.y)) return;
    if (!ws || ws.readyState !== WebSocket.OPEN || myId === null) return;
    // Click quái (Đợt B): chọn mục tiêu gần điểm click nhất (≤90 đơn vị)
    // rồi tự đánh — vòng tự đánh 250ms lo nhịp đòn/đuổi theo.
    var bestId = null, bestD = 90;
    rendered.forEach(function (e, id) {
      if (e.kind !== 'mob' || e.state === 'dead' || e.hp <= 0) return;
      var dx = e.x - w.x, dy = e.y - w.y;
      var d = Math.sqrt(dx * dx + dy * dy);
      if (d < bestD) { bestD = d; bestId = id; }
    });
    if (bestId !== null) {
      targetId = bestId;
      lastAtkSent = Date.now();
      wsSend({ type: 'attack', targetId: targetId });
      return;
    }
    targetId = null; // click đất: bỏ mục tiêu, đi tới điểm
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
    // Hitstop (Đợt B): dừng vẽ 33–100ms khi mình đánh trúng cho đòn có lực;
    // đo lường (measure.step ở trên) vẫn chạy, không ảnh hưởng cổng đo.
    var nowMs = Date.now();
    if (nowMs < hitstopUntil) return;
    if (nowMs < shakeUntil) { // rung nhẹ khi bạo kích / dame lớn
      ctx.save();
      ctx.translate((Math.random() - 0.5) * 5, (Math.random() - 0.5) * 5);
      draw();
      ctx.restore();
    } else {
      draw();
    }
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

  // ---- Bang ten Ba Lang (atlas rieng) ----
  // Ve 1 bang ten, pivot (giua-day) dat tai (footX, footY). 1px = 1 don vi
  // the gioi (nhu art bible). Tra false neu chua tai xong / thieu khung.
  function drawSign(name, footX, footY) {
    var f = signsFrames ? signsFrames[name] : null;
    if (!f || !signsImg) return false;
    var s = cam.scale;
    var ox = canvas.width / 2 - cam.x * s, oy = canvas.height / 2 - cam.y * s;
    function X(x) { return x * s + ox; }
    function Y(y) { return y * s + oy; }
    var dx = X(footX) - f.pivot.x * s;
    var dy = Y(footY) - f.pivot.y * s;
    ctx.drawImage(signsImg, f.x, f.y, f.w, f.h, dx, dy, f.w * s, f.h * s);
    return true;
  }

  // ---- Nha mon phai (atlas rieng, Huy 11:40 08/12/2026) ----
  // Ve 1 nha phai, pivot (giua-day) tai (footX, footY), co dw x dh don vi
  // the gioi (nhu drawA2 nha khu 300x300). Tra false neu chua tai xong.
  function drawSects(name, footX, footY, dw, dh) {
    var f = sectsFrames ? sectsFrames[name] : null;
    if (!f || !sectsImg) return false;
    var s = cam.scale;
    var ox = canvas.width / 2 - cam.x * s, oy = canvas.height / 2 - cam.y * s;
    var dx = footX * s + ox - f.pivot.x * (dw / f.w) * s;
    var dy = footY * s + oy - f.pivot.y * (dh / f.h) * s;
    ctx.drawImage(sectsImg, f.x, f.y, f.w, f.h, dx, dy, dw * s, dh * s);
    return true;
  }

  // ---- FX chiêu thức (Đợt B): vẽ 1 khung atlas FX, pivot tại (wx, wy).
  // scale: hệ số phóng (đạn/nổ phóng theo radius chiêu). 1px = 1 đơn vị.
  function drawFxFrame(name, wx, wy, scale, angle) {
    var f = fxFrames ? fxFrames[name] : null;
    if (!f || !fxImg) return false;
    var s = cam.scale;
    var ox = canvas.width / 2 - cam.x * s, oy = canvas.height / 2 - cam.y * s;
    var k = (scale || 1) * s;
    if (angle) { // xoay quanh pivot (đạn bay mọi hướng, vệt lửa luôn sau)
      ctx.save();
      ctx.translate(wx * s + ox, wy * s + oy);
      ctx.rotate(angle);
      ctx.drawImage(fxImg, f.x, f.y, f.w, f.h,
        -f.pivot.x * k, -f.pivot.y * k, f.w * k, f.h * k);
      ctx.restore();
      return true;
    }
    var dx = wx * s + ox - f.pivot.x * k;
    var dy = wy * s + oy - f.pivot.y * k;
    ctx.drawImage(fxImg, f.x, f.y, f.w, f.h, dx, dy, f.w * k, f.h * k);
    return true;
  }
  // Lớp phủ FX + hạt accent + số dame bay — vẽ sau Y-sort (trên mọi vật).
  // Trần hạt: pool 256 (spawnParticles chặn), FX sprite 1/cast.
  function drawFxOverlay() {
    var now = Date.now();
    var s = cam.scale;
    var ox = canvas.width / 2 - cam.x * s, oy = canvas.height / 2 - cam.y * s;
    function X(x) { return x * s + ox; }
    function Y(y) { return y * s + oy; }
    // FX sprite.
    for (var i = fxList.length - 1; i >= 0; i--) {
      var fx = fxList[i];
      var p = (now - fx.t0) / fx.dur;
      if (p >= 1) { fxList.splice(i, 1); continue; }
      if (fx.kind === 'projburst') {
        if (p < 0.5) { // đạn bay caster → mục tiêu, quay theo hướng bay
          var q = p / 0.5;
          var fi = Math.floor((now - fx.t0) / 70) % fx.proj.length;
          drawFxFrame(fx.proj[fi],
            fx.x + (fx.x2 - fx.x) * q, fx.y + (fx.y2 - fx.y) * q, 1.35,
            Math.atan2(fx.y2 - fx.y, fx.x2 - fx.x));
        } else { // nổ tại mục tiêu
          var q2 = (p - 0.5) / 0.5;
          var bi = Math.min(fx.burst.length - 1, Math.floor(q2 * fx.burst.length));
          drawFxFrame(fx.burst[bi], fx.x2, fx.y2, 1.6);
        }
      } else if (fx.kind === 'ring') {
        var c = fx.followId != null ? rendered.get(fx.followId) : null;
        var rx = c ? c.x : fx.x, ry = c ? c.y : fx.y;
        var ri = Math.floor((now - fx.t0) / 140) % fx.frames.length;
        ctx.save();
        ctx.globalAlpha = p < 0.12 ? p / 0.12
          : (p > 0.8 ? 1 - (p - 0.8) / 0.2 : 1);
        drawFxFrame(fx.frames[ri], rx, ry,
          1.5 * (1 + 0.05 * Math.sin((now - fx.t0) / 140 * Math.PI)));
        ctx.restore();
      } else { // burst / mark+flash
        var gi = Math.min(fx.frames.length - 1, Math.floor(p * fx.frames.length));
        drawFxFrame(fx.frames[gi], fx.x, fx.y, 1.5);
      }
    }
    // Hạt accent.
    for (var j = fxParts.length - 1; j >= 0; j--) {
      var pt = fxParts[j];
      var age = now - pt.t0;
      if (age >= pt.life) { fxParts.splice(j, 1); continue; }
      var px = pt.x + pt.vx * age / 1000;
      var py = pt.y + pt.vy * age / 1000 + 60 * (age / 1000) * (age / 1000);
      ctx.save();
      ctx.globalAlpha = 1 - age / pt.life;
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(X(px), Y(py), pt.r * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    // Số dame bay lên (800ms, mờ dần; bạo kích vàng + to hơn).
    ctx.textAlign = 'center';
    for (var m = dmgNums.length - 1; m >= 0; m--) {
      var dn = dmgNums[m];
      var a2 = now - dn.t0;
      if (a2 >= 800) { dmgNums.splice(m, 1); continue; }
      ctx.save();
      ctx.globalAlpha = 1 - a2 / 800;
      ctx.font = 'bold ' + (dn.crit ? 20 : 15) + 'px system-ui, sans-serif';
      ctx.fillStyle = dn.color;
      ctx.strokeStyle = 'rgba(0,0,0,0.7)';
      ctx.lineWidth = 3;
      var sx = X(dn.x), sy = Y(dn.y) - a2 / 800 * 44;
      ctx.strokeText(dn.text, sx, sy);
      ctx.fillText(dn.text, sx, sy);
      ctx.restore();
    }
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
    // Thành mở rộng 1000 người (08/12/2026): tháp san sát giữ khoảng cách ~240 — tính perSeg theo độ dài đoạn tường (cũ: Bắc/Nam 3, Tây/Đông 2 → 24 tháp; mới: 68 tháp).
    var perSegH = Math.max(2, Math.round(((cx - g) - W.x0) / 240));
    var perSegV = Math.max(2, Math.round(((CY - g) - W.y0) / 240));
    addWallTowers(W.y0 + t / 2, true, [0, -1], perSegH);  // Bắc
    addWallTowers(W.y1 - t / 2, true, [0, 1], perSegH);   // Nam
    addWallTowers(W.x0 + t / 2, false, [-1, 0], perSegV); // Tây
    addWallTowers(W.x1 - t / 2, false, [1, 0], perSegV);  // Đông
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
    drawPavingRect(W.x0 - 420, CY - g, W.x0 + t + 60, CY + g); // tây: đường ra cổng (nhà Ngự Cát đã bỏ 12:20 08/12/2026)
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
        // Bang ten cong kieu hoanh phi (chi che do art2): dinh vao dam
        // tren vom cong, duoi lan can (day cach chan 150 — do tu sprite
        // cong goc, dinh vom frame y 298). Cung footY voi cong — sort on
        // dinh giu thu tu chen nen bang ve ngay sau phan duoi cong.
        var gname = (gy === W.y0) ? 'sign_gateN' : (gy === W.y1) ? 'sign_gateS' :
          (gx === W.x0) ? 'sign_gateW' : 'sign_gateE';
        addSingle(footY, function () {
          if (signsReady) drawSign(gname, gx, footY - 150);
        });
      })(gates[gi][0], gates[gi][1]);
    }
    // Nhà khu (12): sprite riêng từng khu theo chuẩn ảnh Huy 12:17+12:18
    // (bảng hoành phi + ký hiệu nướng sẵn, atlas-sects 448x320). Cờ tắt /
    // chưa tải: nhà mẫu cũ + bảng rời. Nhà Ngự Cát đã bỏ (Huy 12:20
    // 08/12/2026) — Ngự Cát chỉ còn ô trên giao diện.
    var allHouses = M.houses;
    for (var hi = 0; hi < allHouses.length; hi++) {
      (function (hh) {
        var footY = hh.y + hh.h / 2;
        var hname = (hi % 2 === 1) ? 'house2' : 'house';
        addSingle(footY, function () {
          if (sectsReady && drawSects('zone_' + hh.id.toLowerCase(), hh.x, footY, 448, 320)) {
            return; // bảng + ký hiệu đã nướng trong sprite
          }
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
          // Bang ten Ba Lang kieu hoanh phi (atlas rieng): dinh vao dam
          // tren cua, mep tren chui vao dam mai; tam bang theo TAM CUA
          // (cua lech trai tam nha: house dx -20, house2 dx -4).
          // Day bang: house cach chan 105 (dinh cua), house2 cach 107.
          // Co tat / chua tai xong: giu bang canvas cu.
          var signId = 'sign_' + hh.id.toLowerCase();
          var signOff = (hname === 'house2') ? 107 : 105;
          var signDx = (hname === 'house2') ? -4 : -20;
          if (!(signsReady && drawSign(signId, hh.x + signDx, footY - signOff))) {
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
          }
        });
      })(allHouses[hi]);
    }
    // Nha 10 mon phai (Huy 11:40 08/12/2026): vi tri tu map.json
    // thanhMoi.sectHouses (bo cuc thanh MO RONG 1000 nguoi: 5 nha Bac +
    // 5 nha Nam). Sprite rieng tung phai (mai mau he + bang hoanh phi +
    // huy hieu tren cua nuong san trong sprite, atlas-sects). Co tat /
    // chua tai xong: placeholder + bang canvas nhu nha khu.
    var sectHouseList = M.sectHouses || [];
    for (var shi = 0; shi < sectHouseList.length; shi++) {
      (function (sh) {
        var footY = sh.y + sh.h / 2;
        addSingle(footY, function () {
          if (!(sectsReady && drawSects('sect_' + sh.id, sh.x, footY, 448, 320))) {
            ctx.fillStyle = '#544a3d';
            ctx.fillRect(X(sh.x - sh.w / 2), Y(sh.y - sh.h / 2), sh.w * s, sh.h * s);
            ctx.fillStyle = '#273543';
            ctx.beginPath();
            ctx.moveTo(X(sh.x - sh.w / 2 - 10), Y(sh.y - sh.h / 2));
            ctx.lineTo(X(sh.x), Y(sh.y - sh.h / 2 - 40));
            ctx.lineTo(X(sh.x + sh.w / 2 + 10), Y(sh.y - sh.h / 2));
            ctx.closePath(); ctx.fill();
            var bw = Math.min(sh.w * 0.92, 132), bh = 26;
            var bx = X(sh.x) - bw * s / 2, by = Y(sh.y + sh.h / 2 - 34);
            ctx.fillStyle = '#6b4a2f';
            ctx.fillRect(bx, by, bw * s, bh * s);
            ctx.strokeStyle = '#d8b36a';
            ctx.lineWidth = 1.5;
            ctx.strokeRect(bx, by, bw * s, bh * s);
            ctx.fillStyle = '#ffffff';
            ctx.font = 'bold ' + Math.max(10, 14 * s) + 'px system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(sh.sect || sh.name, X(sh.x), by + (bh * s) / 2 + 5);
          }
        });
      })(sectHouseList[shi]);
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
      // Bang ten thap "Thap Thi Luyen" kieu hoanh phi — dinh vao dam tren
      // cua vom vang, duoi mai thap nhat (o do Huy khoanh 11:12 08/12/2026;
      // Huy doi ten thap 11:37 08/12/2026). Day bang cach chan 111 (tren
      // dinh 2 cua so nho). Co tat / chua tai xong: giu bang canvas cu.
      addSingle(footY, function () {
        if (!(signsReady && drawSign('sign_pavilion', pv.x, footY - 111))) {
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
          ctx.fillText('Tháp Thí Luyện', X(pv.x - 210), pby + (pbh * s) / 2 + 5);
        }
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
    // Cây đào (MỞ RỘNG THÀNH 1000 NGƯỜI 08/12/2026: đọc từ map.json thanhMoi.trees, fallback 8 cây cũ).
    var trees = (M.trees && M.trees.length ? M.trees : [[15600, 15800], [16400, 15800], [15600, 16200], [16400, 16200],
      [15500, 15650], [16500, 15650], [15500, 16350], [16500, 16350]]);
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
          // Bang ten Xa phu (atlas rieng): bang dung dat ben tram — trai
          // (N/E), phai (S/W: bang trai bi cong nam/tay che mat trong Y-sort).
          // Co tat / chua tai xong: giu bang canvas cu.
          var xpBx = (xp.gate === 'S' || xp.gate === 'W') ? xp.x + 160 : xp.x - 160;
          if (!(signsReady && drawSign('sign_xaphu', xpBx, footY))) {
            var bw = 96, bh = 24;
            var bx = X(xpBx) - bw * s / 2, by = Y(footY - 26);
            ctx.fillStyle = '#6b4a2f';
            ctx.fillRect(bx, by, bw * s, bh * s);
            ctx.strokeStyle = '#d8b36a';
            ctx.lineWidth = 1.5;
            ctx.strokeRect(bx, by, bw * s, bh * s);
            ctx.fillStyle = '#ffffff';
            ctx.font = 'bold ' + Math.max(10, 13 * s) + 'px system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('Xa phu', X(xpBx), by + (bh * s) / 2 + 5);
          }
        });
      })(M.xaPhu[xi]);
    }
    // Sói V1 + boss Lang Vương demo (đi vòng tròn ngoài cổng nam, cỏ V1).
    if (art2Ready) {
      (function () {
        var dw2 = demoWalker(16000, 18400, 280, 170, 20000, false); // MỞ RỘNG THÀNH 1000: dời ra ngoài tường nam mới (y1=17800)
        addSingle(dw2.y, function () {
          ctx.fillStyle = 'rgba(0,0,0,0.30)';
          ctx.beginPath(); ctx.ellipse(X(dw2.x), Y(dw2.y), 11 * s, 4 * s, 0, 0, Math.PI * 2); ctx.fill();
          drawA2('wolfwalk_' + dw2.frame, dw2.x, dw2.y, 256, 256, dw2.flip);
        });
      })();
      (function () {
        var db = demoWalker(17200, 18600, 320, 190, 26000, true); // MỞ RỘNG THÀNH 1000: dời ra ngoài tường nam mới (y1=17800)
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
    // Lớp phủ FX chiêu + số dame (Đợt B) — trên mọi vật, sau Y-sort.
    drawFxOverlay();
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
      // Vòng chọn mục tiêu (Đợt B): ellipse đỏ dưới chân quái đang đánh.
      if (id === targetId && !dead) {
        ctx.strokeStyle = '#ff6b6b';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(px, py, 20 * s, 7 * s, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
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
      // Người: mình + người chơi khác vẽ sprite theo phái của từng người
      // (snapshot mang e.sect từ Đợt B); bot giữ khối placeholder xanh lá.
      var drewChar = false;
      var sectToDraw = id === myId ? mySect :
        (e.kind === 'player' && e.sect ? e.sect : null);
      if (sectToDraw && charReady) {
        var cd = charDirFor(id, e.x, e.y);
        var cname = sectToDraw + (cd.moving ? '_walk_' + cd.dir + '_' + cd.frame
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
    // Quái thường không còn name trong snapshot (tối ưu băng thông Đợt B)
    // — tên dựng từ loại quái (mobType) trong mob-data.json.
    var label = e.name || (e.kind === 'mob' && typ ? typ.name : '');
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
    vlHudUpdate(); // HUD kiểu VL1 (?art=moi2): thanh/cấp/minimap/chat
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
      var M = mapData.thanhMoi, out = { thanhMoi: true, houses: [], xaPhu: [], pavilion: null };
      M.houses.forEach(function (h) { out.houses.push({ name: h.name, x: h.x, y: h.y, w: h.w, h: h.h }); });
      M.xaPhu.forEach(function (p) { out.xaPhu.push({ gate: p.gate, x: p.x, y: p.y }); });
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
    // HUD kiểu Võ Lâm 1 (?art=moi2): hiện không, phái, HP, số tin chat, minimap.
    vlHud: function () {
      return { shown: vlHud.shown, sect: mySect, level: vlHud.level,
        hp: playerPos ? playerPos.hp : null, maxHp: playerPos ? playerPos.maxHp : null,
        chat: (document.getElementById('vlChatList') || { children: [] }).children.length,
        sys: (document.getElementById('vlChatSys') || { children: [] }).children.length,
        mm: !!document.getElementById('vlMmCv') };
    },
    setSect: function (slug) {
      for (var i = 0; i < SECTS.length; i++) {
        if (SECTS[i].slug === slug) {
          mySect = slug;
          wsSend({ type: 'sect', sect: mySect }); // phái lên máy chủ (Đợt B)
          vlSkillLabels();
          return mySect;
        }
      }
      return null;
    },
    // Nha mon phai (Huy 11:40 08/12/2026): trang thai atlas + vi tri +
    // phai da gia nhap; openJoinSect mo khung, joinSect gia nhap (probe).
    sectHouses: function () {
      return { ready: sectsReady, failed: sectsFailed,
        frames: sectsFrames ? Object.keys(sectsFrames).length : 0,
        joined: effJoinedSect(),
        houses: (mapData && mapData.thanhMoi && mapData.thanhMoi.sectHouses)
          ? mapData.thanhMoi.sectHouses.map(function (h) {
              return { id: h.id, x: h.x, y: h.y, side: h.side };
            }) : [] };
    },
    openJoinSect: function (slug) { openJoinSect(slug); return effJoinedSect(); },
    joinSect: function (slug) { return joinSect(slug); },
    // Combat Đợt B: hồ sơ, mục tiêu, thi triển, trạng thái FX (drill/CDP).
    profile: function () { return myProfile; },
    target: function () { return targetId; },
    attackNearest: function (maxLvl) {
      if (!playerPos) return null;
      var bestId = null, bestD = 1e9;
      rendered.forEach(function (e, id) {
        if (e.kind !== 'mob' || e.state === 'dead' || e.hp <= 0) return;
        if (typeof maxLvl === 'number' && typeof e.lvl === 'number' &&
            e.lvl > maxLvl) return;
        var dx = e.x - playerPos.x, dy = e.y - playerPos.y;
        var d = dx * dx + dy * dy;
        if (d < bestD) { bestD = d; bestId = id; }
      });
      if (bestId !== null) {
        targetId = bestId;
        lastAtkSent = Date.now();
        wsSend({ type: 'attack', targetId: targetId });
      }
      return bestId;
    },
    cast: function (kind) { castMySkill(kind || 'dmg'); return true; },
    fx: function () {
      return { ready: fxReady, failed: fxFailed,
        frames: fxFrames ? Object.keys(fxFrames).length : 0,
        active: fxList.length, particles: fxParts.length,
        dmgNums: dmgNums.length };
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
