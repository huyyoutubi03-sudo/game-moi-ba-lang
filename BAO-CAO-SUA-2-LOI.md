# Báo cáo sửa 2 lỗi mắt thấy còn lại — demo game mới Ba Lăng

Ngày: 07/12/2026 (buổi tối). Người báo: Muse. Trạng thái: **đã sửa xong, đã đẩy lên Render, đã kiểm CDP sau-fix; chờ mắt Huy**.

Commit fix: `a8ef3e709309f8a86ca1ba8ab72c389c77253fc4` (push-files, 6 file text).
2 link demo sẵn sàng gửi Huy:
- Demo 1 (Biện Kinh): https://game-moi-ba-lang.onrender.com/?tuong=bienkinh
- Demo 2 (Võ Tâm): https://game-moi-ba-lang.onrender.com/?tuong=votam

## 1. Lỗi 1 — hình chữ nhật đen ở mép block thành: ĐÃ HẾT

### Nguyên nhân gốc (đo lại, không tin mù)

- 49/150 ô thành có đen ≥10%. Phân tích theo góc phần tư: đen **khớp đúng nửa ô** — mỗi ô đen gồm các góc phần tư hoặc ~0% hoặc ≥94% đen (chỉ 2 góc lẻ: 16_14 BL=47%, 17_15 BR=79%; biên đen lệch đúng 1px ở tỉ lệ 256). Ví dụ ô 26_12 xem bằng mắt: 1 góc đất thật + 3 góc đen tuyền.
- Mini thành ở đúng chỗ đó vẫn xanh (đen chỉ 0–22%, RGB xanh lá ~[60,65,30]); tile cỏ map53 nằm dưới thành cũng xanh (đen 0%, mean ~91–105). Vậy góc đen chỉ cần **không vẽ** là lộ cỏ xanh bên dưới — không cần bịa art mới.
- File đo: `tools/ket-qua-do-den-o-thanh.json` (script `tools/do-den-o-thanh.py`).

### Cách sửa (chọn sau khi đo, không phải đoán)

- **Cắt góc, không cắt cả ô**: `tools/build-map.py` thêm `quad_mask()` đo từng góc phần tư (ngưỡng 40% — phân bố giá trị góc chỉ có {0, 0.01, 0.47, 0.79, 0.97, 0.98, 1.0} nên ngưỡng 40% cắt sạch cả 2 góc lẻ, chỉ chừa nhiễu JPEG ≤1%/góc), ghi `town.blackQ`: 34 ô `[tx, ty, mask]` (bit 1=TL 2=TR 4=BL 8=BR).
- `public/client.js` thêm `blackQMask()` + `drawTileQuarters()`: ô trong blackQ chỉ vẽ các góc không đen (cắt đúng nửa ảnh 512px → 256px/góc); góc đen lộ tile cỏ map53 bên dưới. Giữ nguyên toàn bộ art thật — không mất ô nào, không nhân đôi ô nào (hơn hẳn phương án skip cả ô / mirror ô kề).
- Tái tạo `public/map.json` bằng build-map.py: diff chứng minh **chỉ thêm blackQ**, skipTiles/objects/wall/outer giống hệt bản cũ; 958 file art md5 giống hệt trước khi build (build tái tạo byte-for-byte).

### Bằng chứng sau-fix (CDP 60s, URL Render công khai)

| | Trước-fix | Sau-fix |
|---|---|---|
| Pixel đen tuyệt đối (0,0,0) trong mẫu 1344 điểm | 84 (demo 1), 81 (demo 2), 104 (don) | **0 trong top màu** cả 2 demo |
| Pixel đen tuyệt đối đếm toàn khung 1920×763 (trừ HUD) | ~6–8% khung hình | demo 1: **90 px (0,006%)**, demo 2: **105 px (0,007%)** |
| Cụm đen còn lại | mảng bậc thang, dải ngang | chỉ còn 4–14 đốm nhỏ ≤26 px (chi tiết tối trong art gốc: khe cửa/sổ), không còn mảng nào |

- Ảnh sau-fix tự xem bằng mắt: `tools/ket-qua-cdp-fix1-bienkinh.png` (vị trí 8033/8430, thấy tường nam + cổng nam), `tools/ket-qua-cdp-fix1-votam.png` (vị trí 8281/7838, thấy toàn thành). Cả 2: **không còn mảng đen** — chỗ void cũ nay là cỏ xanh + cây, hòa với map xung quanh.
- Lưu ý: chỉ số `changeRate` hàng ngang demo 1 sau-fix là 0,137 (trước 0,904) — không phải hồi quy: hàng đo ở y=648 cắt ngang dải tường nam dài (màu #4a4238 đồng nhất) do camera lần này đứng sát tường nam; demo 2 vẫn 0,989. Ảnh chụp toàn khung vẫn đầy chi tiết (1127 màu khác nhau).

## 2. Lỗi 2 — đường đá qua cổng vẽ phẳng màu xám #9a9a8a: ĐÃ HẾT

### Nguyên nhân gốc

- `public/client.js` cũ vẽ 4 hình chữ nhật đặc `#9a9a8a` (420×210 đơn vị) qua 4 cổng, lại vẽ **sau** cổng nhà nên che mất nửa dưới ảnh cổng thật o/182.png. Trong ảnh trước-fix (don): mảng xám 195×510 px ở mép trái, pixel #9a9a8a chiếm 83/1344 mẫu (6,2%).

### Cách sửa

- `stoneRoad()` mới trong `drawTown()`: nền mạch tối #6f6a5c + viên đá 46×34 lát so le, mỗi viên lệch tông xác định bằng hash vị trí (±12 quanh #a39c8b → 23 tông, không nhấp nháy giữa các frame), khớp đường đá trong tiles. Giữ nguyên vị trí/kích thước 4 đoạn đường (không đổi tỉ lệ).
- Đổi thứ tự vẽ: **đường đá vẽ trước, cổng nhà vẽ sau** — cổng nhà thật nay đè lên trên đường, không bị che chân. (Chỉ demo bienkinh có đường vẽ tay; demo votam vốn không có mảng xám này.)
- Unit test `tools/test-quarter-clip.js` trích nguyên văn 3 hàm từ client.js chạy với ctx giả: **18/18 PASS** (cắt góc đúng source/dest, đá lát 70 viên/đoạn, 23 tông, xác định 2 lần giống hệt, không còn #9a9a8a, không tràn hình chữ nhật).

### Bằng chứng sau-fix

- Ảnh demo 1: cổng nam hiện rõ — **đường đá lát có vân khớp với đường đá trong tiles, cổng nhà mái ngói đứng trên đường**. Đếm pixel toàn khung (trừ HUD): màu `#9a9a8a` = **0 px** cả 2 demo (trước: 83 mẫu/1344 ở ảnh don). Các tông đá mới (172,165,148 / 165,158,141 / 158,151,134…) lọt top màu mẫu pixel demo 1.
- Cổng tây (mảng xám trong ảnh don) không lọt vào khung hình lần chụp này (camera đứng phía đông-nam); nhưng cả 4 cổng dùng chung đúng 1 hàm `stoneRoad` (unit test chạy cả 4 seed), cổng nam chụp được là bằng chứng cùng đường code.

## 3. Số đo cổng + hiệu năng (sau-fix, không hồi quy)

- Harness chuyển động `tools/measure-run.js` (120s, server local): nối khóa **1/1 = 100%**, DAT 0, snap 0 → **GATE ĐẠT** (disp p50/p90/p99/max = 3,5/4,5/4,5/21,5). File `tools/ket-qua-gd0.json`.
- CDP 60s demo 1: FPS 16,0 → 15,2 (ổn định cả 6 mốc 10–60s), frame ~65–70 ms, **0 lỗi console**, xanh phẳng 0%, fetch ảnh 525/525 URL riêng biệt, **0 fetch lặp**.
- CDP 60s demo 2: FPS 14,1 → 16,7, frame ~62–77 ms, **0 lỗi console**, xanh phẳng 0%, fetch ảnh 507/507, **0 fetch lặp**.
- So trước-fix: demo 1 FPS 16,4→15,4; demo 2 FPS 15,0→13,8. Hiệu năng giữ nguyên/hơn nhẹ, không tụt.

## 4. Đã đẩy lên Render

- Push 1 (commit `a8ef3e7`): `public/client.js`, `public/map.json`, `tools/build-map.py`, `tools/do-den-o-thanh.py`, `tools/ket-qua-do-den-o-thanh.json`, `tools/test-quarter-clip.js`.
- Xác minh live: tải `client.js`/`map.json` từ Render đối chiếu local — **md5 khớp byte** ngay lần kiểm đầu (deploy ~25 giây).
- Push 2 (sau CDP): báo cáo này + `tools/ket-qua-cdp-fix1-bienkinh.json` + `tools/ket-qua-cdp-fix1-votam.json` + `tools/ket-qua-gd0.json` (file text; ảnh PNG nhị phân không đẩy qua push-files, giữ local).

## 5. Phát hiện thêm (không sửa trong đợt này — cần quyết riêng)

- **Hàng 0 map ngoài (biên bắc Ba Lăng) cũng đen một phần**: 16 ô hàng 0 đen ~50% (nửa trên đen, nửa dưới thật; vài góc lệch 50–75%). Nhưng mini ngoài ở đúng chỗ đó đen **92%** nên cắt góc ở đây vẫn lộ mini đen — khác hẳn ô thành (mini xanh). Sửa biên bắc cần đụng thêm mini + dải mirror, ngoài phạm vi 2 lỗi đợt này nên **không sửa**, ghi lại đây. Nó chỉ lộ khi người chơi đi lên sát biên bắc (y<4235); khung hình mặc định quanh thành không thấy.
- Dải mirror trên/dưới + cột tx=16 map53 giữ nguyên (đã có từ trước, không đụng).

## 6. Giới hạn phải nói rõ với Huy

- Nhân vật/bot/quái vẫn là hình khối vẽ tạm (chưa phải art VL1 thật); map/nhà/cây/thành là art thật.
- Bot/quái vẫn đi xuyên tường thành (GĐ-0 chưa có va chạm).
- Demo 2 (Võ Tâm) vẫn là tường thật copy từ Biện Kinh làm stand-in (không có art tường Võ Tâm cục bộ).
- Mắt Huy trên Chrome thật là cổng cuối; số CDP headless chỉ là kiểm kỹ thuật (SwiftShader chậm hơn máy thật nhiều).
