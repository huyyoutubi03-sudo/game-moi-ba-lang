# BÁO CÁO MAP MỚI — Nền Ba Lăng thật + thành Biện Kinh (2 demo tường)

Ngày: 07/12/2026. Huy lệnh sau khi xem mắt GĐ-0 trên Render: bỏ vòng tròn
placeholder ("sao làm gì hình tròn vậy"), map phải như Võ Lâm 1, làm
nguyên cái thành (không chỉ tường). Chỉ đổi PHẦN NHÌN — logic, tick 20 Hz,
giao thức WebSocket, vùng V0–V4 theo bán kính KHÔNG đổi. Không push/deploy
trong đợt này.

## 1. Nguồn art (đã xác minh bằng mắt + số liệu)

Đính chính quan trọng: **map 37 là Biện Kinh, map 53 mới là Ba Lăng Huyện**
(`cau-hinh.json`: "53 Ba Lăng huyện, 37 Biện Kinh"; `map.json` key `town`
= 汴京 Biện Kinh, client id 37). Brief đầu ghi nhầm 37 là Ba Lăng.

| Nguồn | Dùng làm gì | Đã kiểm chứng |
|---|---|---|
| Map 53 Ba Lăng Huyện (`vl1-deploy/assets/web/map/full/53/`, 17×10 ô 768px = 13056×7680) | Nền + vật ngoài thành | 170 tiles; 9 ô đen (cả cột tx=16); 36 ô phẳng (cỏ tổng hợp); 1784 vật, 202 PNG dùng |
| Map 37 Biện Kinh (`.../full/37/`, 37×26 ô) | Thành ở tâm: block tx16–30 × ty7–16 (15×10 ô) + vật trong thành + cổng nhà o/182.png | 135/150 tiles giữ được (15 ô đen bỏ); 3152 vật trong thành, 459 PNG; o/182.png đã xem: nhà cổng mái ngói thật |
| Võ Tâm Offline (`nghien-cuu-vloffline-bot/`, 3305 file, 78 MB) | **KHÔNG có art tường thành.** Toàn bộ là .lua/.txt/.tsv/.ini/.log (bot/config/script); `Client/Spr/` chỉ có thư mục `lock` trống; 5 file .7z/.rar là gói script (congthanh, droprate), không phải art. Không tải từ mạng, không chạy file thực thi. | Đã tìm hết cây thư mục + liệt kê theo đuôi file |

## 2. Cách làm rộng map (không méo hình, tỉ lệ đều)

- Ngoài thành: scale đều **S=1,22549** (16000/13056), ô 768 → 941,2 đơn vị.
  17 cột vừa đúng 16000; 10 hàng = 9411,8, căn giữa dọc (oy=3294,1).
  Dải trên/dưới (3294 mỗi bên) lấp bằng mirror hàng biên (kiểu `lotBien`
  của game cũ) + vật gần mép mirror theo. Cột đen tx=16 mirror sang tx=15.
- Thành: block Biện Kinh 15×10 ô scale đều **0,19** → 2189×1459, đặt ở tâm
  (8000,8000): rect x 6906–9094, y 7270–8730, nửa đường chéo 1321 < r1500
  (vừa trong V0). Ô đen bỏ qua, mini thành lộ ra dưới (không còn mảng đen).
- Tiles downscale 768 → 512px q80; vật PNG giữ nguyên (có alpha).
- Tổng art: **39,1 MB** (map53 16 MB + map37 23 MB + map.json 764 KB) —
  cần 3 lần push-files (mỗi lần ≤16 MiB) khi đẩy.

## 3. Thành Ba Lăng (nguyên thành, không chỉ tường)

- Tường bao quanh, đường đá qua 4 cổng, quảng trường lát đá + ao (có sẵn
  trong tiles thành), khu nhà (nhà gắn trong tiles thành + vật), cây cối
  (vật thật trong thành), cổng thành là lối ra vào các vùng ngoài.
- Nhà cửa: đã xem kỹ — vật trong 2 map hầu hết là CÂY (đã xem o/11, o/13,
  o/83, o/134, o/136, o/205...), nhà gắn sẵn trong tiles thành (tile 22_11:
  nhà mái đá + sân lát). Không bịa thêm nhà.
- Demo 1 `?tuong=bienkinh` (mặc định): tường gạch vẽ lại hoàn chỉnh theo
  mẫu Biện Kinh — dải đá xám-nâu + mạch gạch + mép sáng + răng tường +
  tháp góc 4 góc + 4 cổng (cổng nhà ảnh thật o/182.png).
- Demo 2 `?tuong=votam`: KHÔNG vẽ tường lại — tường = vật tường thật copy
  từ Biện Kinh (vật line + hàng rào trong thành, thu nhỏ theo tỉ lệ thành)
  + cổng nhà thật o/182.png. Ghi rõ: không có art Võ Tâm cục bộ nên đây
  là tham chiếu gần nhất, không bịa; Huy gửi thêm hình Võ Tâm thì làm lại
  demo 2 đúng art đó.

## 4. Hai link demo (sau khi push, cùng 1 deploy — tham số URL, không đổi code)

- Demo 1 (Biện Kinh): `https://game-moi-ba-lang.onrender.com/?tuong=bienkinh`
- Demo 2 (Võ Tâm): `https://game-moi-ba-lang.onrender.com/?tuong=votam`
- Không tham số = demo 1. Server phục vụ file tĩnh, query không ảnh hưởng
  (server.js tách `?` trước khi đọc file — đã kiểm code).

## 5. File đổi

- `public/client.js` — bỏ vòng tròn/lưới/nhãn vùng; thêm loader `map.json`,
  cache ảnh, vẽ mini + tiles + vật (xếp theo chân, có bóng tiếp đất) +
  thành + 2 kiểu tường theo `?tuong=`. Nội suy/đo/input/HUD giữ nguyên.
- `public/index.html` — ghi chú 2 demo ở khung giúp đỡ + tên tường ở HUD.
- `public/map.json` — manifest (tỉ lệ, offset, tiles bỏ qua, 5155 vật).
- `public/map53/` — 161 tiles + mini.jpg + 202 PNG vật (Ba Lăng).
- `public/map37/` — 135 tiles + mini.jpg + 459 PNG vật + cổng o/182.png.
- `tools/build-map.py` — script dựng art (chạy lại được).
- `tools/ket-qua-map-moi.json` — số đo lần 1 (snap 25 do VM mới, xem §6).
- `tools/ket-qua-map-moi2.json` — số đo lần 2 đo lại sạch (GATE ĐẠT).
- `tools/ket-qua-cdp-bienkinh.json`, `tools/ket-qua-cdp-votam.json` —
  CDP 135 s mỗi demo (0 lỗi, không mẫu FPS — xem §7).
- `server.js` KHÔNG đổi. `measure.js` KHÔNG đổi.

## 6. Số đo (chạy lại sau khi đổi map)

Đo đồng bộ 120 s (`tools/measure-run.js`, cổng GĐ-0 — player+bot), server
local, code đồng bộ/tick KHÔNG đổi (chỉ đổi phần vẽ client; harness đo
không chạy client.js nên số đo này kiểm phần đồng bộ vẫn nguyên vẹn):

- **Lần 1 (18:41, ngay sau khi VM bị thay mới + server khởi động lại):**
  nối khóa 5/5 = 100% (cổng ≥95% đạt), DAT 0, **snap 25 — KHÔNG ĐẠT**,
  snapshot 2380, tick gap 0, lỗi WS 0. Snap 25 là nhiễu timer của chính
  harness trên VM vừa khởi động lại (render loop Node trễ >170 ms/frame
  gây disp > 40; tick máy chủ vẫn đều, gap 0) — không phải do map mới.
- **Lần 2 (18:43, đo lại sạch, cùng code + server): GATE ĐẠT** —
  nối khóa 2/2 = 100%, DAT 0, **snap 0**, snapshot 2388, tick gap 0,
  lỗi WS 0, starved 0. disp p50/p90/p99 = 3,5/4,5/4,5, giống hệt GĐ-0
  (2/2, DAT 0, snap 0). Xem `tools/ket-qua-map-moi2.json` (lần 2, đạt)
  và `tools/ket-qua-map-moi.json` (lần 1, snap 25 do VM mới).
- Kết luận: cổng nối vẫn giữ sau khi đổi map; lần 1 là nhiễu môi trường
  đã được đo lại xác nhận, không tự nới cổng, không đổ cho map.
- Bằng chứng GĐ-0 gốc (`ket-qua-gd0.json` không ghi đè;
  `raw-v-log.jsonl` đã cắt về đúng 88 dòng gốc sau mỗi lần đo).

## 7. Kiểm trình duyệt thật (CDP)

- Demo Biện Kinh (`?tuong=bienkinh`): CDP 135 s — **0 lỗi
  console/exception**, `tools/ket-qua-cdp-bienkinh.json`.
- Demo Võ Tâm (`?tuong=votam`): CDP 135 s — **0 lỗi
  console/exception**, `tools/ket-qua-cdp-votam.json`.
- **Hạn chế lớn (giống hệt CDP GĐ-0 gốc — cũng 0 lỗi, 0 mẫu FPS):**
  `window.__gd0` không xuất hiện lần nào trong cả 2 lần chạy.
  Chẩn đoán bằng `tools/cdp-probe.js`: `location.href` thực là
  `chrome-error://chromewebdata/` — trang game KHÔNG tải được trong
  Chrome headless của VM này do LNA chặn điều hướng tới localhost
  (đã biết, xem AGENTS.md). Nên "0 lỗi" chỉ nghĩa là trang lỗi không
  sinh thêm lỗi, KHÔNG phải bằng chứng client chạy sạch. Kiểm mắt thật
  (FPS, hình map, 2 kiểu tường) chỉ làm được trên Chrome máy Huy qua
  Render sau khi push.
- Kiểm tĩnh thay thế (không cần trình duyệt, đã làm):
  `node --check public/client.js` đạt; toàn bộ file art mà `map.json`
  trỏ tới đều tồn tại trên đĩa — 202 PNG vật ngoài + 459 PNG vật thành
  (0 thiếu), tiles ngoài 161 + tiles thành 135 khớp đúng lưới kỳ vọng
  (thừa 1 tile `map53/16_9.jpg` không dùng tới — cột đen tx=16 được
  mirror sang tx=15 nên tile này không bao giờ tải, vô hại), 2 mini +
  cổng `o/182.png` đủ; server local trả 200 cho `/`, `/map.json` và
  cả 2 URL demo.

## 8. Chưa làm được / lưu ý

- Nhà trong thành: chỉ có nhà gắn trong tiles + vật thật; chưa dựng thêm
  nhà rời (không xác định được ảnh nhà riêng trong objects.json — vật
  kiểm tra đều là cây/hàng rào/cổng).
- Tường demo 2 mỏng (vật thật thu nhỏ 0,19×) — đúng bản chất copy nguyên;
  nếu Huy muốn tường Võ Tâm dày/rõ như demo 1 thì cần hình tường Võ Tâm.
- Thành lớn hơn V0 về mặt nhìn? Không — thành vừa trong V0 (nửa chéo
  1321 < 1500). Bot/quái vẫn đi xuyên tường (GĐ-0 chưa có va chạm) — chỉ
  là hình, chưa chặn đi lại.
- Dải mirror trên/dưới ngoài thành không có vật ở xa mép (chỉ vật gần mép
  được mirror) — vùng xa V4 thưa cây hơn vùng giữa.
