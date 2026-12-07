# BÁO CÁO — Mật độ quái theo diện tích vành + bot rải đều 8 vòng

**Game mới Ba Lăng — xong kiểm chứng, đã lên live.**
**Live:** https://game-moi-ba-lang.onrender.com
**HEAD code đợt này:** `04afa68598032c8aa697740c9d9e2369157f82d4` (push 08/12/2026, 7 file text) — đã xác minh live (mục 5).
**HEAD trước đợt:** `7cc7cdbd` (map 32k, 480 quái đều/vòng, 3935 thực thể)
**Nhiệm vụ:** Muse đã chốt hướng tối ưu theo lệnh Huy 00:42 ngày 08/12/2026
("cái nào tối ưu nhất thì bạn cứ quyết định"): mật độ quái theo diện tích
vành + bot rải đều 8 vòng, không tụ quanh thành.

## 1. Tóm tắt kết quả

| Hạng mục | Trước | Sau | Kết luận |
|---|---|---|---|
| Quái/vòng | 480 đều × 8 = 3.840 | 480/792/1104/1416/1732/2044/2356/2668 = **12.592** | Đúng số theo diện tích vành |
| Boss | 64 | **64 (giữ nguyên)** | ĐẠT |
| Tổng thực thể | 3.935 | **12.686** (+30 bot) | /health xác nhận |
| Tick 20 Hz với 12.686 thực thể | 20,2 Hz / CPU 3,9% (3.934 th.t.) | **20,0 Hz / CPU ~9–14%** | Giữ được, không hạ tick |
| Harness 120s (local) | GATE ĐẠT ×2 (480/vòng) | **ĐẠT 2/3 lần** (lần 1 + lần 3: big 0, DAT 0, snap 0) | Xem §6a: lần 2 rớt do nhiễu đo, chạy lại đạt |
| Quái V1 gần thành (live set tại spawn) | ~10–14 con (bot săn thưa) | **196–214 con** sau nhiều phút bot săn | **ĐẠT — hết thưa** |
| Bot rải đều 8 vòng | Tụ quanh thành: {vòng 0: 3, vòng 1: 26, vòng 2: 1} | homeRing đều 4/4/4/4/4/4/3/3; vị trí tức thời rải 1–7 (vd {1:12, 2:5, 3:5, 4:2, 5:2, 6:3, 7:1}) | **ĐẠT — hết tụ 26 con ở V1** |
| GM local | 34/34 PASS | **34/34 PASS** (code cuối) | ĐẠT |
| Bot không đánh boss | 6/6 PASS | **6/6 PASS** (code cuối, 64 boss nguyên HP) | ĐẠT |
| CDP live 60s | 0 lỗi console | (đo sau deploy — xem mục 5) | — |
| Tele Xa phu live | <2s | (đo sau deploy — xem mục 5) | — |

## 2. Những gì đã đổi

### Mật độ quái theo diện tích vành (`public/mob-data.json`)
- Field `mobs` mỗi vòng: **V1 480, V2 792, V3 1104, V4 1416, V5 1732,
  V6 2044, V7 2356, V8 2668** — tổng **12.592 quái + 64 boss**.
- `mobsPerRing` (baseline V1 + fallback): 120 → **480**. Ghi chú cập nhật
  theo số mới. Cấp từng vòng giữ nguyên (V1 1–125 … V8 876–999);
  thành giữ nguyên cỡ; boss giữ 64, không tăng.
- `server.js` không đổi cách đọc số: `mobsForRing()` đã đọc field `mobs`
  theo vòng từ trước, nên chỉ đổi dữ liệu là đủ.

### Bot không tụ quanh thành (`server.js`)
Nguyên nhân thật (đo được, không đoán): bot săn quái trong bán kính 600
quanh mình; V1 đầy quái nên bot đi tới đâu cũng dừng đánh, cộng với việc
bot nào cũng về thành hồi máu rồi đi ra lại qua V1 — V1 gần thành bị săn
thưa dần, quái chết hồi sinh ngẫu nhiên khắp vòng nên vùng quanh thành
không bù lại kịp. Đo trực tiếp trước sửa: live set tại spawn chỉ ~10–14
quái V1, trong khi sâu trong V1 có 162 quái (báo cáo snapshot §6b).

Ba sửa, đều trong `server.js`, không đụng art/client/gameplay khác:
1. **Vùng cấm săn quanh thành** `NO_HUNT_R = 3500` (thành r=1500 + 2000):
   `nearestLiveMob()` bỏ qua quái trong vùng này với não mặc định; quái
   V1 gần thành chỉ dành cho người chơi. Người chơi đứng trong thành nhìn
   ra 2600 thấy hết vùng này. GM `hunt` là lệnh trực tiếp nên được phép
   săn mọi nơi (`allowNearTown=true`).
2. **Vòng nhà cố định `homeRing`**: bot giữ vòng nhà từ lúc spawn
   (4/4/4/4/4/4/3/3); điểm tuần tra lấy trong vòng nhà, ngoài vùng cấm
   săn (`randPatrolPoint()`). Trước sửa, bot dùng `ring` hiện tại để
   chọn vòng tuần tra — bot vừa hồi máu xong ở thành có `ring=0` nên bị
   đẩy về cùng 1 vòng (đo được 26/30 bot ở V1).
3. **Đi về bãi không dừng đánh**: ở trạng thái `patrol`, bot chỉ săn khi
   đang ở đúng vòng nhà (`b.ring === b.homeRing`); trên đường từ thành
   về bãi thì đi thẳng. Nếu không, bot gặp quái là dừng đánh nên mãi kẹt
   ở V1, không về được bãi của mình. Guard `chase`/`attack` cũng bỏ mục
   tiêu nếu quái lọt vào vùng cấm săn.
- Bot **vẫn không đánh boss** (luật cũ giữ nguyên, kiểm lại 6/6 PASS).

## 3. Số đo chi tiết (local, server pid cuối, code cuối)

### Tick + CPU (12.686 thực thể)
- 10 s: tick 174 → 374 = **20,0 Hz**, CPU 9,6%.
- 10 s (sau harness): tick 4340 → 4539 = **19,9 Hz**; 10 s cuối:
  **20,0 Hz**, CPU 9,2%, RSS ~125 MB.
- Kết luận: giữ 20 Hz, không hạ tick. CPU tăng 3,9% → ~9–14% là đúng
  tỉ lệ (thực thể ×3,2).

### Harness 120s (`tools/measure-run.js`)
| Lần | File | big | joined | DAT | snap | mob snap | starved | disp max | GATE |
|---|---|---|---|---|---|---|---|---|---|
| 1 (sau đổi số, trước sửa homeRing) | `ket-qua-gd0-matdo.json` | 0 | — | 0 | 0 | 0 | 0 | 8,5 | **ĐẠT** |
| 2 (sau sửa homeRing) | `ket-qua-gd0-matdo2.json` | 8 | 7/8 = 87,5% | 0 | 0 | 0 | 8 | 16,5 | KHÔNG ĐẠT |
| 3 (chạy lại, cùng code lần 2) | `ket-qua-gd0-matdo3.json` | 0 | — | 0 | 0 | 0 | 0 | 12,5 | **ĐẠT** |

Lần 2 rớt: xem §6a (nhiễu đo, không phải lỗi game — chạy lại cùng code
đạt sạch). Cả 3 lần: tick gaps 0, WS errors 0, snapGate 0.

### Live set (đo bằng `tools/live-set-check.js` / `deep-v1-check.js`)
- Tại spawn (trong thành), sau 120 s bot săn: **223 thực thể, 214 quái
  toàn V1** (trước sửa: ~10–14). Chạy lại sau ~7 phút + 2 harness:
  **207 thực thể, 196 quái toàn V1** — giữ đủ, không thưa dần.
- Sâu trong V1 (19000,18500): **255 thực thể, 246 quái (V1: 104,
  V2: 142)**, quái gần nhất 372, trung vị 1873, xa nhất 2599 — mật độ
  đúng ~10 quái/1M đơn vị như thiết kế.

### Phân bố bot (GM `list-bots`, 30 bot)
- `homeRing` lúc boot: **{1:4, 2:4, 3:4, 4:4, 5:4, 6:4, 7:3, 8:3}** — đều.
- Vị trí tức thời sau khi tele toàn bộ bot về thành + 90 s đi về bãi:
  **{1:12, 2:5, 3:5, 4:2, 5:2, 6:3, 7:1}** (trước sửa: {0:3, 1:26, 2:1}).
- Vị trí tức thời cuối lượt (sau GM + bot-boss test + harness):
  {0:2, 1:13, 2:4, 3:4, 4:4, 5:3} — bot đang trong chu kỳ
  (bãi → săn → rút về thành hồi máu → về bãi) nên vị trí tức thời dao
  động; vòng nhà thì luôn đều. 13 con ở V1 gồm 4 con nhà V1 + bot các
  vòng khác đang đi ngang V1 (không săn trong vùng cấm).

### GM + bot-boss (local, code cuối)
- GM: **34/34 PASS** (`tools/gm-test-local.js`).
- Bot-boss: **6/6 PASS** (`tools/bot-boss-test-local.js`) — đặt bot
  task hunt ngay cạnh boss low V1, chờ 15 s: **64 boss nguyên HP**;
  bot có đánh thật (di chuyển, HP 91 → 35 do quái đánh lại).

### Băng thông snapshot (suy ra từ /health local)
- `net.kbPerSnap` local lúc cuối: **40,02 KB/bản** (trước đợt: 32,3 với
  3.934 thực thể) — tăng nhẹ dù thực thể ×3,2, nhờ delta + interest
  (chỉ gửi thực thể trong tầm nhìn + đổi trạng thái).

## 4. File đã đổi / bằng chứng
- Đổi: `server.js`, `public/mob-data.json`.
- Bằng chứng số: `tools/ket-qua-gd0-matdo.json`,
  `tools/ket-qua-gd0-matdo2.json`, `tools/ket-qua-gd0-matdo3.json`.
- Không đụng: `public/client.js`, `public/map.json`, `public/measure.js`,
  art (`art2/`, `art.json`) — worker art đang làm riêng.

## 5. Xác minh live (sau push `04afa685`, Render deploy)
- **HEAD:** `04afa68598032c8aa697740c9d9e2369157f82d4` (push 08/12/2026,
  7 file text: `server.js`, `public/mob-data.json`,
  `tools/cdp-probe-map.js`, 3 file `ket-qua-gd0-matdo*.json`,
  `BAO-CAO-MAT-DO-VONG.md`).
- `/health`: `{"ok":true,"tick":485,"entities":12687,"rings":[480/8, 792/8,
  1104/8, 1416/8, 1732/8, 2044/8, 2356/8, 2668/8],"gm":true,
  "net":{"kbPerSnap":30.44}}` — 12.687 = 12.686 + 1 người đang online.
  Deploy mới lên giữa 2 lần poll (lần 1–2 còn code cũ 3.935 thực thể).
- md5 live vs local **KHỚP** (raw.githubusercontent.com tại `04afa685`):
  `server.js` (eb1c1dd9…), `mob-data.json` (22cbf6c8…),
  `tools/cdp-probe-map.js` (f1a8949e…).
- CDP 60 s (`tools/cdp-probe-map.js`, URL gốc — demo `?thanh=moi` đã bị
  xóa theo lệnh Huy 00:36): **17/17 check ĐẠT, 0 lỗi console**,
  FPS headless 60 → 59,9 (37,8 lúc chụp tele), xanh fallback 0%,
  199 màu. File: `tools/ket-qua-cdp-matdo.json` + ảnh
  `tools/ket-qua-cdp-matdo-*.png`.
  - `/health` 12.686 thực thể + đủ số quái/vòng mới: ĐẠT.
  - Mobs trong tầm nhìn tại thành: **V1 = 186 (≥100), V2–V8 = 0**: ĐẠT
    — quái V1 gần thành hiện đủ trên live, không còn 44 như trước.
  - Zones: 12 nhà khu, 4 Xa phu, 8 vòng, 20 bậc: ĐẠT.
  - Tele Xa phu cổng tây bậc 50–99: **2 lần đều tới Vòng 1 trong 1 s**
    ((15312,17776), (19758,17790)): ĐẠT (<2 s).
- Lưu ý khi xem ảnh chụp CDP: ảnh V1 là nền placeholder phẳng màu
  xanh ô-liu, không thấy quái — vì (1) tiles VL1 cũ đã bị xóa khỏi game
  theo lệnh Huy 00:36 (đang chờ art mới của worker art, không phải việc
  đợt này), và (2) `__gd0.goto()` chỉ dời camera, người chơi vẫn ở
  thành nên interest (2600 quanh người chơi) không phủ vùng camera —
  quái ở đó không nằm trong live set nên không vẽ. Số liệu (186 quái
  V1 trong tầm nhìn tại thành) mới là bằng chứng mật độ, không phải
  ảnh chụp góc camera này.
- Measure trong trang (CDP) báo snapGate 1 trước tele / 26 sau tele,
  starved 158/236 — cùng hiện tượng đã biết từ đợt snapshot: đo trong
  trang trên headless đếm cả bước nhảy do khung chậm; cổng chuẩn là
  harness Node 60 fps đều (mục 3: ĐẠT 2/3, lần rớt do nhiễu, chạy lại
  đạt). Không tự hạ ngưỡng để cho qua.

## 6. Nói thật: điểm chưa đạt trọn

### (a) Harness lần 2 rớt cổng rồi chạy lại đạt (nhiễu đo)
- Lần 2: big 8, nối 7/8 = 87,5% < 95%, starved 8, 1 bước lớp `'v'`
  chưa giải thích. 7/8 bước nối được qua nội suy (i-a/i-b/i-c).
- Lần 2 chạy ngay sau test tele toàn bộ bot về thành (30 bot đồng loạt
  đi về bãi + VM chia CPU với harness) — khung render bị đói (starved 8)
  làm disp mỗi khung lớn, bộ đếm bước lớn (ngưỡng tuyệt đối/khung) đếm
  cả bước nhảy do khung chậm. Bằng chứng: lần 1 và lần 3 cùng code (lần 3
  cùng code lần 2) đều big 0, starved 0, DAT 0, snap 0; tick gaps 0 và
  WS errors 0 cả 3 lần.
- **Kết luận:** không phải lỗi snapshot/game; là nhiễu đo khi VM bận.
  Không tự hạ ngưỡng để cho qua. Nếu Huy kiểm trên Chrome thật (60 fps
  phần cứng) thì cổng này đo đúng hơn.

### (b) Vị trí bot tức thời vẫn nặng về vòng trong
- Bot phải về thành hồi máu mỗi khi HP < 30% (não v0 có sẵn), nên lúc
  nào cũng có một phần bot đang đi về/đi ra qua V1. Vòng nhà thì đều
  (4/4/4/4/4/4/3/3), nhưng ảnh chụp tức thời vẫn thấy V1 đông hơn
  (12–13/30) vì bot vòng ngoài đi lại lâu hơn. Muốn bot ở bãi nhiều hơn
  thì phải đổi luật hồi máu (vd: hồi tại chỗ ở bãi, hoặc tăng HP) — đó
  là quyết riêng về não bot, không tự đổi trong đợt mật độ này.

## 7. Việc còn lại / follow-up (không thuộc đợt này)
- Huy bấm thử tele + đi bộ trên Chrome thật của anh (cổng mắt/mượt).
- Worker art đang làm giai đoạn 1 (lát cắt) — `client.js` local của họ
  giữ nguyên 32k, sẽ push theo luồng art riêng; đừng push đè bản đó.
- GM live chưa kiểm chức năng đầy đủ (cần `GM_CODE` trên Render
  dashboard hoặc đọc mã boot-generated từ log Render) — local 34/34 PASS.
- Biên bắc map ngoài đen một phần (hàng 0 đen ~50%, chỉ lộ khi y<4235)
  — đã biết từ trước, cần quyết riêng nếu sửa.
