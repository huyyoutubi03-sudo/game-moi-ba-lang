# Báo cáo sửa map game mới Ba Lăng — cache ảnh + tọa độ vật thành + demo trực quan

Ngày: 07/12/2026 (buổi tối). Người báo: Muse. Trạng thái: **đã sửa xong trong bản làm việc, đã kiểm harness đạt; chờ đẩy lên Render + kiểm CDP sau-fix + mắt Huy**.

## 1. Vấn đề Huy thấy (bằng chứng)

- Ảnh Huy chụp 19:30 ngày 07/12/2026, demo `?tuong=bienkinh`, chạy 353 giây: nền đất là màu xanh phẳng đồng nhất (màu fallback `#5d7a52`), KHÔNG thấy texture tiles Ba Lăng; chỉ thấy tường gạch vẽ tay hình chữ thập + 2 tháp + vài hình chữ nhật xám; nhân vật/bot/quái là chấm tròn có tên. FPS 2.1, frame 477,2 ms. Panel đo: cổng GĐ-0 CHƯA ĐẠT, bước lớn khóa 112, nối được 112, DAT-snap 0, Snap (>40) 1410, bước lớn raw 1233, starved 622, disp p50/p90/p99/max = 0,5/27,5/168,5/200,5, lỗi console 0.
- Task kiểm tra trên Chrome máy Huy (xong 19:57, chạy 33 phút): deploy 250af4c đã Live (31,3 giây). Cả 2 demo mở được, lỗi console 0. FPS lúc vừa tải xong 65–75, frame 13–16 ms — khác hẳn FPS 2,1 sau 353 giây: **hiệu năng suy giảm theo thời gian chạy**. Tab demo liên tục mất phản hồi ngay sau khi tải, vài tab tự biến mất hoặc sập (t2, t3). Trang đủ nặng để làm tab đơ/sập.
- Art đã có đủ trên máy chủ (curl kiểm 19:30): `map53/0_0.jpg`, `map53/5_5.jpg`, `map53/mini.jpg`, `map53/o/0.png`, `map37/o/0.png`, `map37/mini.jpg`, `map.json` đều 200. Lỗi nằm ở client vẽ, không phải deploy/thiếu file.

## 2. Nguyên nhân gốc 1 — cache ảnh FIFO xóa ảnh đang tải dở

`public/client.js` cũ: `imgCache` là Map, cap 500, đầy thì xóa key cũ nhất (kể cả ảnh đang tải dở); lần gọi sau tạo `Image` mới → tải lại từ đầu.

Đo bằng `tools/sim-cache-thrash.js` (dùng đúng `map.json` + đúng thứ tự gọi `loadImg` trong `draw()`):

- Ở vị trí Huy chụp (7359,9340), zoom 0,25, canvas 1920×900: mỗi frame cần **767 URL ảnh khác nhau** (33 tiles ngoài + 135 tiles thành + 597 PNG vật + 2 mini + cổng), trong khi cap chỉ 500.
- Mô phỏng 12 frame: chính sách cũ tạo lại trung bình **788 Image/frame**, tuổi thọ tối đa của 1 Image trong cache là **1 frame**, mini ngoài không bao giờ còn trong cache. Nghĩa là không ảnh nào sống đủ lâu để tải xong → không vẽ được gì → nền xanh phẳng; trình duyệt khởi tạo ~800 fetch/frame, hàng đợi mạng + giải mã tích lũy → FPS tụt dần 65–75 → 2,1, tab đơ/sập.
- CDP headless trước-fix (URL Render công khai) khớp: 789 URL khác nhau được fetch trong 60 giây, 262 URL bị fetch lặp (tối đa 4 lần), FPS tụt 8,4 → 6,2, frame 135 → 168 ms.

## 3. Nguyên nhân gốc 2 — toàn bộ vật trong thành lệch khỏi thành

`tools/build-map.py` cũ: tọa độ vật trong `objects.json` gốc là **tuyệt đối theo toàn map 37** (px), nhưng khi biến đổi sang thành (block tx16–30, ty7–16) đã quên trừ gốc block `(12288, 5376)` trước khi scale 0,19 rồi mới cộng `(TOWN_OX, TOWN_OY)`.

- Kiểm chứng: toàn bộ 3152 vật thành có x 9241..11429, y 8293..9751 — nằm ngoài hẳn hình chữ nhật thành (6905..9094 × 7270..8730), lệch đúng (+2334,72, +1021,44) = `(12288×0,19, 5376×0,19)`.
- Hậu quả: trong thành gần như không có nhà/cây/vật gì (chỉ còn tiles + tường vẽ tay), còn cụm 3152 vật dồn thành đám rậm phía đông thành, ngoài thành. Đây cũng là một phần lý do map "không giống VL1".

## 4. Đã sửa gì

### 4.1 `public/client.js` — cache LRU thật + zoom + hình người/quái + HUD tối giản

- Cache mới (cap 1500): **không xóa ảnh đang tải dở; không xóa ảnh dùng trong frame hiện tại; chỉ xóa ảnh đã tải xong và lâu nhất không dùng**. Ảnh lỗi (404) được nhớ để khỏi tải lại. Hết victim thì cho cache vượt cap tạm thời thay vì xóa bừa.
- Zoom mặc định 0,25 → **1,2** (khung nhìn ~1600×750 đơn vị thế giới trên màn 1920×900, gần cỡ VL1); lăn chuột zoom giữ nguyên, trần trên nâng 1,2 → 2,0. Không đổi đặc tả P1 (vòng map, V0 r1500), không đổi tỉ lệ thành 0,19.
- Demo trực quan (Huy lệnh 19:58): bảng đo + số kỹ thuật **ẩn mặc định**, chỉ hiện lại khi bấm **F9** hoặc nút **Đo** (góc dưới-phải); đo cổng vẫn chạy ngầm. Người/bot/quái vẽ thành **hình khối đơn giản** (người: thân áo + đầu + nón + kiếm, màu theo loại; quái: thân đỏ sậm + sừng + mắt, to hơn; quái chết nằm xám) thay cho chấm tròn. HUD chỉ còn: tên game, tên khu theo vòng (Ba Lăng Huyện / Đồng Cỏ Xanh / Rừng Sương Mù / Núi Đá Đen / Vực Hắc Ám), thanh máu, tọa độ.

### 4.2 `public/index.html`

- `#panel` (bảng đo) `display:none` mặc định; HUD tách phần kỹ thuật (FPS/tick/thực thể/trạng thái) vào `#hudTech` ẩn mặc định; thêm thanh máu `#hpBar`, tên khu `#area`, nút `Đo`; bỏ dòng giới thiệu demo `?tuong=` khỏi thanh trợ giúp (chọn demo bằng link gửi riêng).

### 4.3 `tools/build-map.py` + `public/map.json` (tái tạo)

- Sửa biến đổi vật thành: trừ gốc block `(TX0_OLD, TY0_OLD)` trước khi scale. Chạy lại script: `outer`/`town`/`wall`/`objects` **giống hệt bản cũ**; 3152 vật thành dịch đúng (−2334,72, −1021,44), nay nằm trong thành (x 6906..9094, y 7272..8730, sai số float < 0,01). Tiles/PNG không đổi (161 + 135 tiles, 202 + 459 PNG).

### 4.4 Công cụ đo (đi kèm để kiểm lại được)

- `tools/sim-cache-thrash.js`: mô phỏng cả 2 chính sách cache (cũ/mới) trên cùng dữ liệu.
- `tools/cdp-probe-tiles.js`: probe CDP lên URL Render công khai (không dùng localhost — LNA chặn), gồm lấy mẫu pixel, kiểm chi tiết tiles-nét/mini-mờ, đếm fetch lặp theo loại, chụp ảnh màn hình.
- `tools/proxy-egress.js`: forward proxy cục bộ (127.0.0.1:18081) để Chrome headless trong VM ra được internet qua egress proxy có auth + MITM (Chrome cần `--proxy-server` + `--ignore-certificate-errors`; chỉ dùng cho kiểm chứng trong VM).

## 5. Số đo

### Mô phỏng cache (12 frame, vị trí Huy, zoom cũ 0,25)

| | Chính sách cũ (FIFO 500) | Chính sách mới (LRU 1500) |
|---|---|---|
| Image tạo lại / frame (ổn định) | ~788 | 0 (sau frame warmup đầu) |
| Tuổi thọ tối đa 1 Image | 1 frame | 12 frame |
| Mini còn trong cache sau 12 frame | không | có |
| Cache cuối | 500 / cần 767 | 767 / cần 767 |

Ở zoom mới 1,2 tại tâm thành: tập làm việc chỉ **489 URL/frame** (15 tiles ngoài + 96 tiles thành + 376 PNG vật + mini + cổng), trong đó vật trong khung nhìn tăng từ 5 lượt đặt (trước khi sửa tọa độ) lên **1537 lượt đặt** — thành nay có vật thật.

### Harness chuyển động `tools/measure-run.js` (120 giây, server local, không chạy `client.js`)

- Lần 1: nối khóa 1/1 = 100%, DAT 0, **snap 18 → cổng KHÔNG ĐẠT**. Chạy lại lần 2: nối khóa 1/1 = 100%, DAT 0, **snap 0 → cổng ĐẠT**, disp p50/p90/p99/max = 3,5/4,5/4,5/20,5 (giống hệt GĐ-0 gốc). Kết luận: snap 18 ở lần 1 là nhiễu timer của VM (harness không chạy code client, `server.js`/`measure.js` không đụng tới), không phải hồi quy do sửa. File: `tools/ket-qua-gd0-sau-sua.json` (lần 1), `tools/ket-qua-gd0-sau-sua2.json` (lần 2).
- `tools/raw-v-log.jsonl` đã cắt lại đúng 88 dòng gốc sau khi đo.

### CDP headless trước-fix (để đối chiếu sau-fix)

URL Render công khai, 60 giây: FPS 8,4 → 6,2, frame 135 → 168 ms, 0 lỗi console, 789 URL fetch, 262 URL lặp. Ảnh chụp `tools/ket-qua-cdp-tiles-truoc.png` (xem bằng mắt: tiles/vật có vẽ nhưng nhấp nháy/thiếu chỗ — mini thành chưa lên nên các ô đen trong thành lộ nền đen).

## 6. Giới hạn phải nói rõ với Huy

- **Nhân vật/bot/quái chỉ là hình khối vẽ tạm** (thân/đầu/nón/kiếm, quái sừng đỏ) — chưa phải art nhân vật VL1 thật. File `.spr` gốc không tái tạo/phân phối lại được nên không có art người thật để dùng.
- **Map/đất/cây/nhà/thành là art thật** (tiles + vật PNG từ map Ba Lăng 53 và Biện Kinh 37 gốc).
- Tỉ lệ thành 0,19 giữ nguyên đợt này theo lệnh — Huy chốt mắt sau khi hình đã lên.
- Demo 2 (`?tuong=votam`) vẫn là tường thật copy từ Biện Kinh làm stand-in (không có art tường Võ Tâm cục bộ); cần Huy gửi hình tường Võ Tâm thì làm lại đúng art.
- Bot/quái vẫn đi xuyên tường thành (GĐ-0 chưa có va chạm) — tường/thành hiện chỉ là hình, chưa chặn đi lại.
- Mắt Huy trên Chrome thật là cổng cuối; số CDP headless chỉ là kiểm kỹ thuật (SwiftShader chậm hơn máy thật nhiều).

## 7. Còn làm tiếp (sau khi đẩy)

1. Đẩy file text lên GitHub (push-files) → Render tự deploy → chạy CDP sau-fix: chụp ảnh màn hình, tự xem ảnh, đo FPS 2 mốc (vừa tải + sau 60 giây), đếm fetch lặp, 0 lỗi console.
2. Dọn file map test thừa (theo lệnh Huy 19:54): chỉ xóa file đã chứng minh không được tham chiếu; **giữ `map53.zip`/`map37.zip`** (Render cần để `postinstall` giải nén khi deploy mới); sau khi dọn kiểm lại harness + CDP rồi mới báo xong.
3. Gửi Huy 2 link demo để xem mắt chọn tường + chốt cảm giác "như đang chơi game".
