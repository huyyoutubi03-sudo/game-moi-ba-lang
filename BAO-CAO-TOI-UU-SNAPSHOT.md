# BÁO CÁO — Tối ưu snapshot (delta + interest), map 32k, 480 quái/vòng, bot không đánh boss

**Game mới Ba Lăng — xong kiểm chứng, đã lên live.**
**Live:** https://game-moi-ba-lang.onrender.com
**HEAD code đợt này:** `9e8657cf2943f901e76de6167db462e8453d3bed` (push 08/12/2026 ~18:2x, 25 file text) — đã xác minh live (mục 5).
**HEAD trước đợt:** `4cf5bc32` (map 16k, 1054 thực thể)
**Lưu ý lúc viết báo cáo:** worker art vừa push tiếp `6aa9f3b299` ("Art2 Giai đoạn 1: atlas + client ?art=moi2 mặc định TẮT, xóa demo cắt ghép") lên trên `9e8657cf`; Render đang deploy bản đó. Mọi số đo live trong báo cáo này (tele, CDP, md5, /health) đo trên `9e8657cf` lúc nó còn là HEAD; art2 mặc định TẮT nên không đổi hành vi game. Link demo `?thanh=moi` trong báo cáo là link lúc đo — sau bản art, 3 demo cắt ghép đã bị xóa khỏi code (theo lệnh Huy 00:36 ngày 08/12/2026), game chính mở ở URL gốc.

## 1. Tóm tắt kết quả

| Hạng mục | Trước | Sau | Kết luận |
|---|---|---|---|
| Băng thông snapshot/client | 186,01 KB/bản — 3,606 MB/s | 30,95 KB/bản — 0,597 MB/s (đo lần 1); 13,83 KB/bản — 0,268 MB/s (đo lần 2, vùng thưa) | **Giảm ~6–13 lần**, dù tổng thực thể tăng 3,7 lần (1054 → 3934) |
| Harness 120s (local, 60fps) | GATE ĐẠT (16k, snap 0) | **GATE ĐẠT ×2** (sau3: 68090 dòng; sau4: 40912 dòng) — nối khóa 0 bước lớn, DAT 0, snap 0, mob snap 0 | ĐẠT |
| Tick 20 Hz với 3934 thực thể | — | 20,2 Hz (202 tick/10s), CPU server 3,9% | Giữ được, không hạ tick |
| Tele Xa phu (live, CDP) | 5/7 lần không tới trong 1,5–15s chờ | **Tới V1 sau 0,5s; 1s; 1s (3 lần)** | **ĐẠT (<2s)** — hết nghẽn |
| GM local | — | **34/34 PASS** | ĐẠT |
| Bot không đánh boss | Bot đánh cả boss | **6/6 PASS** — 64 boss nguyên HP sau 15s | ĐẠT |
| Merge delta (client) | — | **10/10 PASS** | ĐẠT |
| CDP live 60s | — | **0 lỗi console**; 16/17 check ĐẠT | 1 check ROT (xem §6) |
| /health live | 1054 thực thể, 8 vòng 120/8 | **3935 thực thể, 8 vòng 480/8, gm:true, net.kbPerSnap 32,3** | ĐẠT |

Số 3935 (không phải 3934) = 3934 thực thể game + 1 người chơi đang online lúc đo.

## 2. Những gì đã đổi

### Snapshot: delta + interest (`server.js`, `public/measure.js`)
- **Interest:** mỗi client chỉ nhận thực thể trong bán kính **2600** quanh người chơi (màn hình zoom 1,2 ≈ 1333×667 đơn vị thế giới; 2600 phủ màn hình + biên).
- **Delta (mức thực thể):** trong interest, chỉ gửi thực thể mà dạng serialize của nó đổi so với lần gửi trước cho client đó; thực thể tĩnh bỏ qua; thực thể mới vào interest gửi đủ field; danh sách `removed` cho thực thể rời interest hoặc bị xóa; **full refresh mỗi 20 tick (1 s)** + snapshot đầu tiên cho client mới luôn full.
- Tin giữ nguyên dạng `{type:'snapshot', t, tick, entities:[...]}` + thêm 2 field cộng thêm (`full`, `removed` khi có) — client cũ bỏ qua field lạ. Snapshot thật ra là **20 Hz** (gửi mỗi tick).
- **Merge phía client (chỉ sửa `public/measure.js` `recordSnapshot`, không sửa `client.js`):** giữ `live` Map bền; snapshot full thì thay live; snapshot delta thì merge theo id + áp `removed`; lưu bản sao `new Map(live)` vào bộ đệm để nội suy không đổi.
- **Net stats:** `netStats` (`bytesSent, snapsSent, fullSnaps, deltaSnaps, entSent`) + `/health` thêm field `net` với `kbPerSnap` trung bình từ lúc boot.

### Map 32k — Huy lệnh 00:53 ngày 08/12/2026 (map phải to gấp 4 lần)
- `MAP_SIZE = 32000`, tâm `(16000,16000)`; thành giữ nguyên cỡ 2189×1460 ở tâm; `TOWN = {x:16000, y:16000, r:1500}`.
- Ranh giới 8 vòng ×2 theo bề rộng (diện tích gấp 4); cấp từng vòng giữ nguyên (V1 1–125 … V8 876–999).
- V1 x[12084.8,19915.2] y[12723.2,19276.8]; V2 x[10358.4,21641.6] y[10905.6,21094.4]; V3 x[8632,23368] y[9088,22912]; V4 x[6905.6,25094.4] y[7270.4,24729.6]; V5 x[5179.2,26820.8] y[5452.8,26547.2]; V6 x[3452.8,28547.2] y[3635.2,28364.8]; V7 x[1726.4,30273.6] y[1817.6,30182.4]; V8 x[0,32000] y[0,32000].
- Nhà khu (12), Xa phu (4: N (16300,15380), S (16300,16620), W (15030,15700), E (16970,15700)), Ngự Cát (14600,16000), lầu (16000,16000), quảng trường x[15400,16600] y[15550,16450] — tất cả tịnh tiến +8000, cỡ không đổi.
- `public/map.json` biến đổi hình học (không tái tạo bằng `build-map.py` để tránh động thư mục tiles của worker art): outer scale 1,22549 → 2,45098; vật ngoài ×2 quanh tâm; town tịnh tiến +8000; backup bản 16k tại `/tmp/map.json.16k.bak`; sau đó chạy `build-thanh-moi.py` tái tạo key `thanhMoi`. Kiểm chứng: 2003 objects, 3152 townObjects, số lượng không đổi.
- `public/client.js`: hằng `CX = 16000, CY = 16000`, thay hết 21 dòng chứa `8000` (camera, cổng, tường, nhãn, `__gd0.goto` mặc định, tên khu dự phòng).

### Mật độ quái — 480/vòng (ghi rõ mâu thuẫn)
- `mob-data.json`: field `mobs` mỗi vòng = **480**; tổng **3840 quái + 64 boss** (boss giữ 64, không tăng).
- **Mâu thuẫn cần Huy biết:** quyết mật độ trước đó (tăng theo diện tích vành trên map 16k) cho ra 120/198/276/354/433/511/589/667 (tổng 3.148). Lệnh map ×4 của Huy (00:53) nói rõ "120 → 480/vòng, tổng 3.840 quái" và "đếm quái/vòng đúng 480/8" — đã thi công theo số này (480 đều mỗi vòng). Cách tính theo diện tích vành trên map 32k sẽ cho 480/792/1104/1416/1732/2044/2356/2668 (tổng 12.592), **không** phải số đã làm. Nếu Huy muốn theo diện tích vành thì đó là quyết riêng sau, không tự đổi.

### Bot không đánh boss (`server.js`)
- `nearestLiveMob` loại boss (`e.boss != null`) — áp cho cả GM hunt lẫn patrol/chase; thêm guard ở trạng thái chase/attack: nếu target là boss thì bỏ target về patrol.
- Boss vẫn do người chơi đánh; bot chỉ đánh quái thường.

### Giờ boss giữ nguyên
Thấp mỗi 30', trung mỗi 60', cao 12:00 + 20:00 — không đổi.

## 3. Chẩn đoán harness rớt cổng — nguyên nhân thật + cách sửa

Sau khi thi công xong, harness 120s lần 1 và lần 2 đều **RỚT** (sau1: snapGate=35; sau2: snapGate=65; DAT 0; bước lớn khóa 0; disp max 200,5). Đây không phải lỗi server — mà là **lỗi đo trong `public/measure.js`**, do interest làm thực thể ra/vào tầm nhìn liên tục.

**Bằng chứng chẩn đoán** (`tools/diag-snap.js`, 60s, hook log mọi dòng snap mới thêm vào `measure.js`):
- 15/15 snap của bot đều là **tái xuất hiện sau khi rời interest** (`hasE0=0, hasE1=1` — vắng ở snapshot trước, có ở snapshot sau), disp 402–3768 (bot đi bộ xa trong lúc vô hình rồi xuất hiện lại đúng vị trí thật), nhưng phân loại là `'v'` (không giải thích được) thay vì `'chen'`.
- 57/65 snap của mob cũng cùng mẫu; chỉ 8 được phân loại `'chen'` đúng.

**Gốc rễ (2 lỗi trong `measure.js`):**
1. `segKey` của nhánh `chen` chỉ dùng `seg` (`seg:chen:seg`) nên **không duy nhất theo lần xuất hiện**: lần rời interest (chen) và lần quay lại (chen) có cùng segKey → đoạn không đổi → `chenAt` không được làm mới → lần quay lại bị phân loại sai thành `'v'`.
2. Nhánh `chen` vẫn đo `disp` với vị trí render cũ đã lỗi thời: thực thể vô hình một thời gian rồi xuất hiện lại đúng vị trí thật thì **không có vị trí render trước đó có ý nghĩa để so sánh** — đo disp kiểu đó sẽ đếm lần xuất hiện lại đúng thành snap giả.

**Cách sửa (chỉ `public/measure.js`, không đụng server/client/gameplay):**
1. `segKey` chen thêm thời điểm snapshot (`seg:chen:seg:<s1.t|s0.t>`) → mỗi lần xuất hiện có key riêng → `chenAt` làm mới đúng → phân loại `'chen'` đúng.
2. Dòng `chen` **không đo disp** (return sớm như thực thể thấy lần đầu `prevX === null`): vị trí vẫn đưa ra để vẽ, chỉ không tính vào đo. Glitch DAT-snap thật (thực thể hiện liên tục, server tele bắt kịp, không đổi seg) vẫn đi nhánh nội suy → vẫn bị đếm như trước — sửa này không che glitch thật.
3. Thêm hook `onEvent({type:'snap', ...})` (cùng mẫu với hook `raw-v` đã có) để chẩn đoán.

**Kiểm lại sau sửa:** chẩn đoán 60s: **snapGate 0, snap tổng 0** (trước: 15/80). Harness 120s lần 3: **ĐẠT** (68090 dòng, big 0, DAT 0, snap 0, mob snap 0, disp max 6,5). Harness lần 4: **ĐẠT** (40912 dòng, big 0, DAT 0, snap 0, mob snap 0, disp max 7,5). Test merge 10/10 PASS (chạy lại sau sửa).

## 4. Số đo chi tiết

### Băng thông snapshot (30s, `tools/measure-bw.js`)
- **Trước** (server 16k cũ, 1054 thực thể): 186,01 KB/bản; 3,606 MB/s; 1055 thực thể/bản; 596 snapshot, toàn legacy.
- **Sau lần 1** (`tools/ket-qua-bw-sau.json`): 30,95 KB/bản; 0,597 MB/s; 176,1 thực thể/bản (154–197); 593 snapshot; full 30, delta 563, legacy 0; removed 305.
- **Sau lần 2** (`tools/ket-qua-bw-sau-fix.json`, sau sửa chen): 13,83 KB/bản; 0,268 MB/s; 80,9 thực thể/bản (22–163); 595 snapshot; full 31, delta 564. (Thấp hơn lần 1 vì người đo đứng vùng thưa; cả 2 lần đều thấp hơn trước ~6–13 lần.)
- **Live** (`/health` sau deploy): `net.kbPerSnap 32,3` — khớp đo local.

### Harness 120s (local)
| Lần | File | rowsGate | bigGate | joinedGate | datGate | snapGate | mob snap | disp max | GATE |
|---|---|---|---|---|---|---|---|---|---|
| Trước | `ket-qua-gd0-truoc.json` | — | 0 | 10/10 | 0 | 0 | 128 | 24,5 | ĐẠT |
| Sau 1 | `ket-qua-gd0-sau1.json` | 69879 | 0 | 0 | 0 | **35** | 604 | 200,5 | KHÔNG ĐẠT |
| Sau 2 | `ket-qua-gd0-sau2.json` | 102151 | 1 | 0 | 0 | **65** | 568 | 200,5 | KHÔNG ĐẠT |
| Sau 3 (đã sửa chen) | `ket-qua-gd0-sau3.json` | 68090 | 0 | 0 | 0 | **0** | 0 | 6,5 | **ĐẠT** |
| Sau 4 (đã sửa chen) | `ket-qua-gd0-sau4.json` | 40912 | 0 | 0 | 0 | **0** | 0 | 7,5 | **ĐẠT** |

Cả 2 lần sau sửa đều: snaps ~2380, tick gaps 0, WS errors 0, starved 0, catch-up 0, ratio>1,3: 0.

### GM + bot-boss (local, chạy lại sau sửa)
- GM: **34/34 PASS** (`tools/gm-test-local.js`).
- Bot-boss: **6/6 PASS** (`tools/bot-boss-test-local.js`) — đặt bot task hunt ngay cạnh boss low Vòng 1, chờ 15s: không boss nào mất máu (64 boss nguyên HP); bot có đánh thật (di chuyển/mất máu do quái đánh lại).

### Tick
20,2 Hz với 3934 thực thể (202 tick/10s), CPU server 3,9% trên VM. Không hạ tick.

## 5. Xác minh live (sau push `9e8657cf`, Render deploy)
- `/health`: `{"ok":true,"tick":2220,"entities":3935,"rings":[480/8 × 8],"gm":true,"net":{"kbPerSnap":32.3}}`. Deploy mới lên giữa 2 lần poll (lần 1–2 còn code cũ 1055 thực thể; lần 3 đã là 3935).
- md5 live vs local **KHỚP**: `measure.js` (7ad9cc24…), `mob-data.json` (da9fc33b…), `map.json` (d8b30ba6…).
- `client.js` live **LỆCH** so với local — vì worker art sửa `client.js` local lúc 18:23 (sau push): thêm art2 + Y-sort + gỡ 3 demo cũ, **giữ nguyên 32k** (đã kiểm: `CX = 16000`, bán kính vòng 7000/11000/15000, không còn `8000`). Bản art chưa push — việc của worker art, không phải đợt này. Live đang chạy đúng bản đã push (32k, không art2).
- Tele Xa phu (CDP, URL công khai): Xa phu W ở (15030,15700) đúng vị trí mới; dialog mở đúng (bậc 0–1 mở, 2–19 khóa với cấp demo 1); **3 lần tele bậc 50–99 đều tới Vòng 1 trong 0,5s / 1s / 1s** — tới (19602,13808), (13494,17790), (19706,16068), đều trong V1 mới x[12084,19915] y[12723,19276]. **ĐẠT (<2s).**
- CDP 60s (`tools/cdp-probe-map.js`): **0 lỗi console**; FPS headless 17,9–19,1; xanh fallback 0%; 737 màu; 496/496 URL ảnh riêng biệt, 0 fetch lặp; **16/17 check ĐẠT** (xem §6).
- Ảnh chụp tự xem (`tools/ket-qua-cdp-map-*.png`): thành vẽ đúng (gạch lát, lầu, nhà, cây, NPC Tiểu Đạo, người chơi); V1 vẽ đúng (cỏ, đào hồng, nhà tranh, đường đất). Quảng trường + lầu vẫn phẳng như hộp nâu — **đã biết, thuộc worker art đang làm lại**, không phải việc đợt này.

## 6. Nói thật: 2 điểm chưa đạt trọn

### (a) CDP trên trình duyệt headless: measure trong trang báo snapGate 29 (trước tele) / 46 (sau tele)
- Harness local (Node, 60fps đều) cho snapGate 0 cả 2 lần; trình duyệt headless chạy **18,7 FPS, frame ~54ms** (SwiftShader) + **starved 51/87** (render tụt sau snapshot) → khung hình chậm làm disp mỗi khung lớn, bộ đếm snap (ngưỡng tuyệt đối 40/khung) đếm cả những bước nhảy do khung chậm, không phải do snapshot sai.
- Bằng chứng đây là do khung hình chứ không phải dữ liệu: cùng server + cùng `measure.js` (md5 khớp live), chỉ khác nhịp khung; các bước lớn trong trang đều **nối 100%** (joined 83/83 rồi 111/111, toàn lớp i-a/i-b/i-c — nội suy đúng); DAT 0; 0 lỗi console.
- **Kết luận:** không phải lỗi snapshot; là giới hạn của phép đo ở FPS thấp. Cần kiểm lại trên Chrome thật của Huy (60fps phần cứng) mới kết luận được cổng mắt/mượt. Không tự hạ ngưỡng snap để cho qua.

### (b) Check probe "mobs trong tầm nhìn: V1 ≥100" ROT — được 44
- Ngưỡng này viết lúc chưa có interest (client nhận hết quái cả map nên đếm lúc nào cũng ≥100). Nay interest chỉ gửi quái trong vòng 2600, và **quái quanh thành bị bot săn thưa đi**: đo trực tiếp live set tại spawn chỉ có ~10–14 quái V1 (quái gần nhất cách 1376), trong khi sâu trong V1 (19014,18512) live set có **162 quái** (V1: 91, V2: 71), quái gần nhất cách 273 — mật độ đúng ~10 quái/1M đơn vị như thiết kế; `/health` đủ 480/vòng.
- Đây là hành vi mô phỏng có sẵn (bot tụ quanh thành, săn quái, quái chết respawn ngẫu nhiên khắp vòng nên vùng quanh thành thưa dần), **không phải lỗi tối ưu** — tối ưu chỉ đổi cái gì được gửi, không đổi vị trí/sinh quái. Ngưỡng check cũ đã lỗi thời, cần viết lại theo interest (đếm trong vòng 2600 + tính cả hiệu ứng bot săn). Ghi nhận để đợt sau quyết: có muốn quái quanh thành đông hơn không (vd: cấm bot săn trong bán kính gần thành, hoặc tăng spawn gần thành) — **chưa tự đổi**.

## 7. File đã đổi / bằng chứng
- Đổi: `server.js`, `public/client.js`, `public/measure.js`, `public/mob-data.json`, `public/map.json`, `tools/measure-run.js`, `tools/measure-bw.js`, `tools/gm-test-local.js`, `tools/cdp-probe-map.js`, `tools/cdp-probe-tele.js`, `tools/cdp-probe-thanh-moi.js`, `tools/cdp-probe-retry.js`, `tools/build-map.py`, `tools/build-thanh-moi.py`, `thiet-ke-map/THIET-KE-MAP-DAO.md`.
- Mới: `tools/measure-merge-test.js`, `tools/bot-boss-test-local.js`, `tools/diag-snap.js`, `tools/live-set-check.js`, `tools/deep-v1-check.js`.
- Bằng chứng số: `tools/ket-qua-gd0-truoc.json`, `tools/ket-qua-gd0-sau1.json`, `tools/ket-qua-gd0-sau2.json`, `tools/ket-qua-gd0-sau3.json`, `tools/ket-qua-gd0-sau4.json`, `tools/ket-qua-bw-sau.json`, `tools/ket-qua-bw-sau-fix.json`, `tools/ket-qua-cdp-map.json` + ảnh `tools/ket-qua-cdp-map-*.png`.
- Commit code: `9e8657cf2943f901e76de6167db462e8453d3bed` (25 file). Báo cáo này + 2 tool kiểm mật độ sẽ push đợt 2 sau khi viết xong.

## 8. Việc còn lại / follow-up (không thuộc đợt này)
- Huy bấm thử tele + đi bộ trên Chrome thật của anh (đường đo headless không kết luận được mượt thật; cổng snap trong trang cần FPS thật mới đo đúng).
- Worker art đang làm giai đoạn 1 (lát cắt) — `client.js` local của họ giữ nguyên 32k, sẽ push theo luồng art riêng; đừng push đè bản đó bằng bản cũ.
- Quyết riêng nếu cần: mật độ theo diện tích vành (480/792/…/2668) thay cho 480 đều; quái quanh thành có muốn đông hơn không; ngưỡng check mobs trong probe viết lại theo interest.
- GM live chưa kiểm chức năng đầy đủ (cần `GM_CODE` trên Render dashboard hoặc đọc mã boot-generated từ log Render) — local đã 34/34 PASS.
- Biên bắc map ngoài đen một phần (hàng 0 đen ~50%, chỉ lộ khi y<4235) — đã biết từ trước, cần quyết riêng nếu sửa.
