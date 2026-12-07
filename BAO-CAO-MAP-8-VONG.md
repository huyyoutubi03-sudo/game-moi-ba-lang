# BÁO CÁO — Map cơ bản 8 vòng + quái/boss + bảng điều khiển quản trị (game mới Ba Lăng)

**Ngày:** 08/12/2026 (làm đêm 07 → rạng 08/12/2026). **Demo live:**
https://game-moi-ba-lang.onrender.com/?thanh=moi
**HEAD live sau đợt này:** `5c7942565e04c7442b333d7ff258de8cfc379b04`
(HEAD trước đợt: `d5ae848f7bb3` — demo thành, không đụng tới; 2 demo cũ
`?tuong=bienkinh`, `?tuong=votam` giữ nguyên).

**Kết quả ngắn:** map 8 vòng + 960 quái + 64 boss + bảng quản trị đã lên live
và chạy. Harness cổng **ĐẠT** (nối khóa 100%, DAT 0, snap 0). GM local
**34/34 PASS**. CDP live 60s: **0 lỗi console**, xanh phẳng 0%, 0 fetch lặp,
12/13 kiểm tương tác đạt. **Chưa đạt trọn:** tele Xa phu trên đường đo
headless chập chờn (2 lần tới được, 5 lần không tới trong thời gian chờ) —
code tele đã chứng minh đúng ở máy chủ local + handler chạy đúng trong tab
live; lỗi nằm ở đường đo headless (xem §5). **Chưa qua cổng mắt Huy.**

---

## 1. Đã làm gì

### 1.1. Dữ liệu map — `public/mob-data.json` (mới, 12.105 byte)

- 8 vòng chữ nhật đồng tâm (V1 Đồng Cỏ Xanh 1–125 … V8 Vực Hắc Ám 876–999),
  mỗi vòng: tên, cấp, màu nền/tint + alpha + chi tiết nền.
- 8 loại quái/vòng (tên, màu, màu tối, cỡ, hình dạng: ears/horns/wings/
  spikes/snake/fly/shell/plain), 8 boss/vòng (tên, tier, màu, hình dạng).
- HP boss ×40/×120/×350 so với quái cùng cấp (thấp 8.000, trung 24.000,
  cao 70.000); cỡ boss 1.8/2.3/3.0; leash quái 300 / boss 800;
  120 điểm spawn/vòng.
- Lịch hồi sinh boss theo **giờ cố định**: thấp mỗi 30 phút (:00/:30),
  trung mỗi 60 phút (:00), cao 12:00 + 20:00 (giờ trong game).
- Tứ Hung = 4 boss cao V5–V8 (Độc Vương, Hỏa Ma Vương, Băng Vương,
  Hắc Ám Ma Đế) — cao trào chuỗi “Vòng Săn Ba Lăng”.

### 1.2. Máy chủ — `server.js` (398 → 935 dòng, chỉ file này đổi phía server)

- Đọc `public/map.json` (`thanhMoi.rings`: outer/inner + lvlMin/lvlMax) +
  `public/mob-data.json` lúc boot; kiểm đủ 8 vòng × 8 loại quái × 8 boss.
  **Chỉ đọc hình học vòng từ `map.json` (dòng 66:
  `mapJson.thanhMoi.rings`) — không đọc tiles, không phụ thuộc art.**
  Đọc lỗi → fallback 4 vòng tròn + 32 quái placeholder cũ (đã kiểm thật).
- `ringOf(x,y)` theo hình chữ nhật thành; `randPointInRectRing` (tối đa
  20 điểm ngẫu nhiên trong outer, nhận điểm ngoài inner).
- **960 quái** (120/vòng, 8 loại/vòng luân phiên, cấp ngẫu nhiên trong
  khoảng vòng, leash 300). Snapshot quái thêm `mobType`, `lvl`, `boss:null`.
- **64 boss** (mỗi vòng 8: 5 thấp + 2 trung + 1 cao), spawn đủ lúc boot ở
  tọa độ ngẫu nhiên trong vòng, leash 800; chết → hồi sinh theo lịch
  (kiểm mỗi 10 giây, tọa độ ngẫu nhiên mới, `seg++`).
- **Quái đi đúng bãi (sửa trong đợt tích hợp):** vòng chữ nhật là vành
  khuyên (outer trừ inner) — **không lồi** — đường thẳng giữa 2 điểm
  cùng vành có thể cắt ngang vùng trong (thành/vòng trong), làm quái lạc
  sang vòng khác lúc đi bộ (đo được: vòng 3 lên 122, vòng 5 xuống 118).
  Sửa `pickMobWaypoint`: chia vành thành 4 dải chữ nhật (trên/dưới/trái/
  phải), đích chỉ trong cùng dải với home → đường đi luôn trong dải lồi.
  Sau sửa: đếm vòng đúng **120/8 ở cả 8 vòng**, kiểm lại bằng `/health`
  và GM `list-mobs`. (Luật Huy 23:40 — quái đúng bãi theo vị trí thật.)
- Bot: `squad = (index % 13) + 1`, `enabled` mặc định true,
  `brain.gmTask`/`gmTarget`; `!enabled` → `state='off'`; gmTask
  hunt/town/idle/follow ghi đè não mặc định. Tick 20 Hz giữ nguyên.
- **Bảng quản trị:** `POST /gm/api` (mã `GM_CODE` env; không có thì sinh
  24 ký tự hex bằng `crypto.randomBytes` lúc boot, log 1 lần, **không ghi
  file**); sai/thiếu mã → 401 `{ok:false,error:'unauthorized'}`; mọi thao
  tác ghi log (tối đa 200 mục) + `console.log('[gm] ...')`. `GET /gm`
  phục vụ `admin/gm.html` (ngoài `public/`; `GET /gm.html` → 404, không
  lộ link). Đủ **16 action**: status, list-mobs, list-bots, list-players,
  spawn-mob, spawn-boss, boss-respawn, remove-entity, teleport-entity,
  set-mob, bot-set, player-heal, player-kick, event, clock, log.
  `/health` thêm `{rings:[{id,mobs,bosses}], gm:true}` (không lộ mã).

### 1.3. Client — `public/client.js` (nhân viên client) + tích hợp của tôi

- Tải `mob-data.json` lúc boot (lỗi → fallback quái đỏ cũ).
- Vẽ quái theo loại (màu/cỡ/hình dạng, boss viền vàng + vương miện +
  tên vàng + cấp), bóng tiếp đất; tô nền vành vòng (chỉ `?thanh=moi`,
  `fill('evenodd')`, alpha thấp, chấm chi tiết theo hash ô lưới 120);
  `areaName` theo vòng chữ nhật cho cả 3 demo; hook
  `__gd0.mobs()/rings()/mobDataLoaded()`.
- Trang GM `admin/gm.html` (10.642 byte): đủ 16/16 action,
  `fetch('/gm/api')` + `sessionStorage`, 0 `<img>`, `index.html`
  không link tới nó.
- **Tích hợp của tôi (`public/measure.js`, 2 sửa):**
  1. `step()` → `out.set` thêm `lvl, boss, mobType` (trước đó client chỉ
     nhận diện boss/quái bằng khớp tên + hash theo id; giờ lấy thẳng
     field máy chủ gửi).
  2. **`dispStats` theo histogram, không mở mảng** — sửa gốc lỗi treo:
     cách cũ mở mọi dòng đo thành mảng rồi sort; với ~1055 thực thể,
     `summary()` sort ~7,6 triệu phần tử (~1.316 ms đo được trên histogram
     7,6M dòng) → treo vòng render ~200 ms mỗi lần gọi (harness gọi mỗi
     10 s, browser gọi mỗi 30 frame) và tự sinh snap giả trong phép đo.
     Cách mới đi bộ theo bucket cho **đúng cùng phân vị/mean/max**
     (kiểm bằng test so sánh trực tiếp: IDENTICAL=true, 1.316 ms → 1 ms),
     vì mọi giá trị trong 1 bucket đều bằng `b+0.5`.

### 1.4. Xa phu tele — giữ nguyên, đã kiểm lại

- Xa phu 4 cổng, 20 bậc 50 cấp, cấp demo = 1 nên chỉ bậc 1–49 và 50–99
  mở, 18 bậc khóa; chọn bậc → tele tới tọa độ ngẫu nhiên trong bãi quái
  bậc đó (client `randPointInRectRing` loại trừ hình chữ nhật thành).
  Kiểm xem §5 (có vấn đề đường đo, không phải code tele).

---

## 2. Số đo harness (cổng chính thức, tool nguyên bản)

Chạy `node tools/measure-run.js --seconds 120` trên server local
(PORT 8080, `GM_CODE=test-code`), **2 lần, cả 2 đều ĐẠT**:

| Lần | rowsGate | bước lớn khóa | nối được | DAT | snapGate | starved | tick gaps | dispGate p50/p90/p99/max |
|---|---|---|---|---|---|---|---|---|
| 1 (sau sửa dispStats) | 223.045 | 1 | 1/1 = **100%** | 0 | 0 | 3 | 0 | 0,5 / 4,5 / 4,5 / 12,5 |
| 2 (sau sửa waypoint theo dải) | 221.805 | 1 | 1/1 = **100%** | 0 | 0 | 2 | 0 | 0,5 / 3,5 / 4,5 / 12,5 |

- Tổng rows lần 2: 7.548.525. WS errors 0. `gate.pass = true` cả 2 lần.
- Bước lớn khóa duy nhất cả 2 lần đều loại `i-b` (khung render cắt đúng
  1 biên snapshot) — nối được, không phải lỗi.
- Mob (quần thể riêng, không vào cổng): snap 116–152/7,3M dòng — toàn là
  respawn có chủ đích (`seg++`, dịch chuyển có chủ đích), đúng thiết kế.
- Lưu ý trung thực: mẫu bước lớn khóa chỉ có **1** nên 100% là đạt cổng
  theo định nghĩa nhưng độ tin cậy thống kê thấp; tín hiệu cấu trúc là
  kiến trúc mới gần như không sinh bước lớn (277 bước raw phần lớn là
  nhiễu timer). Cổng quyết định vẫn là **mắt Huy**.

**Chẩn đoán harness (đã chứng minh, không đoán):** bản đo chính thức đầu
tiên của nhân viên server **KHÔNG ĐẠT** (snap 124) — nguyên nhân là
`progressTimer` gọi `measure.summary()` mỗi 10 s → `dispStats` sort
~7 triệu dòng gây treo vòng render ~200 ms. Đã sửa gốc ở `measure.js`
(xem §1.3.2) thay vì sửa số đo; chạy lại bằng tool nguyên bản thì ĐẠT
2/2 lần. File: `tools/ket-qua-gd0.json` (lần 2),
`tools/ket-qua-gd0-gm.json` (lần đầu của nhân viên server, để đối chiếu).

---

## 3. Kiểm bảng quản trị (local, `GM_CODE=test-code`) — 34/34 PASS

Script `tools/gm-test-local.js`, kết quả đầy đủ trong
`tools/ket-qua-gm-local.txt`. Tóm tắt:

- `status`: total 1054 (30 bot, 960 quái, 64 boss), 8 vòng đúng 120/8.
- 401 không code + 401 sai code. `GET /gm` 200 (đủ 16 action).
  `GET /gm.html` 404 (không lộ link).
- `spawn-mob` ring 1 → `Sói Xám` Lv.53 tại (7057,8988); đếm ring 1 tăng
  đúng 1. `list-mobs` ring 1 = 129 (121 quái + 8 boss — list-mobs trả cả
  boss, không phải lỗi đếm).
- `teleport-entity` bot → (8000,8000), `seg` +1, state idle.
- `bot-set` task idle → null; `enabled:false` → `state:'off'`; bật lại OK.
- Boss: giết `Sói Đầu Đàn` (low) bằng `set-mob hp=0` → `spawn-boss`
  được; spawn lại khi đang sống → lỗi `boss already alive`;
  `boss-respawn` đổi id mới.
- `set-mob` hp 200→50; `remove-entity` quái thường OK, bot → lỗi
  `only mob/boss can be removed`.
- Player test (WS join `KiemTraGM`): `player-heal` hp 100/100;
  `player-kick` → WS đóng, `list-players` rỗng.
- `event` tongkim mở/đóng, `status` phản ánh đúng; `clock` đọc/đặt
  720 OK, đặt 1500 → lỗi `bad min (0-1439)`; `log` ghi đủ mọi thao tác.
- `/health`: `gm:true`, 8 vòng, entities 1054.
- Mã boot-generated (không `GM_CODE`): sinh 24 ký tự hex, log 1 lần,
  gọi `status` bằng mã đó OK (server test đã tắt; không ghi mã ra đây).
- **Lịch hồi sinh boss (kiểm sống):** giết `Ong Chúa` (low) lúc clock
  1029 → lịch tiếp 1050; đặt clock 1049, chờ ~75 s → clock 1050,
  `Ong Chúa` sống lại id mới tại (8433,9002), log server
  `[boss] hoi sinh theo lich`. Boss trung (60') và cao (12:00/20:00)
  dùng chung code `nextBossSpawnAbsMin` nhưng chưa chờ đủ giờ thật
  để thấy sống.
- **Fallback (kiểm thật):** copy server sang `/tmp/fb` thiếu `map.json`
  → log lỗi rõ, chạy 4 vòng tròn + 32 quái placeholder, 0 boss,
  `/health` 62 entities.

---

## 4. Xác minh live (sau push, HEAD `5c79425`)

- `client.js`, `measure.js`, `mob-data.json` live **md5 khớp byte** với
  local (5ab16704… / e714883b… / cd7e82da…).
- `/health` live: 1054 entities, 8 vòng đúng 120/8, `gm:true`,
  tick 1090, uptime 54 s (deploy mới).
- `GET /gm` → 200. `POST /gm/api` không code → **401 unauthorized**.
- **CDP 60 s trên URL Render công khai `?thanh=moi`** (probe
  `tools/cdp-probe-map.js`, file `tools/ket-qua-cdp-map.json`):
  - **0 lỗi console/exception.** FPS headless 8–12,2 (SwiftShader;
    thấp hơn 13–16 trước đây vì thực thể tăng 62 → 1055 — xem §7).
  - Pixel: xanh fallback **0%**, 556 màu khác nhau.
  - Fetch: **536/536 URL riêng biệt, 0 fetch lặp**, 0 pending.
  - Measure trong browser: gate **pass** (nối 224/224 = 100%, DAT 0,
    snapGate 0; starved 628 — xem §7).
  - Kiểm tương tác: **12/13 ĐẠT** — mobDataLoaded, 8 vòng (tên + cấp
    1–125 … 876–999), mobs total 1024 (960 + 64 boss), mỗi vòng 128
    (120 quái + 8 boss), zones 12 nhà / 4 Xa phu / 8 vòng / 20 bậc,
    Xa phu cổng tây mở danh sách. **Chỉ ROT: tele** (xem §5).
- 2 demo cũ chưa chạy lại lượt này (`?tuong=bienkinh` đã hồi quy ĐẠT
  ở đợt thành mới; `?tuong=votam` chưa chạy lại — ghi rõ, không nhận
  vơ).

---

## 5. Tele Xa phu — đã chứng minh code đúng, đường đo headless chập chờn

### 5.1. Code tele đúng (chứng minh 3 lớp)

1. **Máy chủ local:** WS join → gửi `{type:'teleport', x:6174, y:7599}`
   → vị trí (7640,8174) → **(6174,7599), ring 0 → 1, seg 1 → 2.
   TELE-SERVER-OK.**
2. **Handler trong tab live chạy đúng:** bấm bậc 1 → dialog hiện
   “Đã tele tới bãi quái 50–99 (Vòng 1, quái cấp 1–125) tại tọa độ
   6174/7599” — tọa độ tính đúng (ngoài hình chữ nhật thành, trong
   vành V1).
3. **Live (retry):** tele tới được **2 lần** — (8867,6883) sau ~4 s;
   (9524,6556) ở lần bấm thứ 2 (lần 1 mất, lần 2 tới sau ~1 s).
   Cả 2 điểm đều trong V1, ngoài thành.

### 5.2. Đường đo headless mất/tre tin gửi lên

- **Moveto:** bấm đất cách 300 đơn vị → người chơi đứng yên 6 s rồi
  mới bắt đầu đi, tới đích sau ~12 s. **Tin gửi lên trễ ~7 s.**
- **Phím D giữ 3 s:** người chơi không nhúc nhích (dx=0) — trong khi
  socket vẫn sống (conn “đang chơi”, measure.rows tăng đều 17–21k/s).
- **Tele:** 5/7 lần thử trên đường headless không tới trong thời gian
  chờ (1,5 s / 3 s / 6 s / 12 s / 15 s); 2/7 lần tới (sau ~1 s và ~4 s).
- **Nguyên nhân đo được:** snapshot giờ **~190 KB/bản, ~3,7 MB/s mỗi
  client** (1055 thực thể × 20 Hz). Đường đo headless đi qua proxy
  egress 127.0.0.1:18081 → internet → Render; tin nhỏ gửi lên bị
  trễ/mất khi luồng xuống bão hòa. **Không phải lỗi code tele:**
  cùng đường đo này, tele đã chạy được lúc 23:36 ngày 07/12 khi
  snapshot chỉ có 62 thực thể (~12 KB/bản).
- **Kết luận:** tele Xa phu **đã xác minh được trên live** (2 lần tới
  đúng V1) nhưng **không ổn định trên đường đo headless** — cần Huy
  bấm thử trên Chrome thật của anh, hoặc đo lại sau khi snapshot được
  tối ưu (delta/interest — việc riêng, chưa làm trong đợt này).

---

## 6. Kiểm bằng mắt người chơi (tự xem 6 ảnh chụp CDP)

Ảnh trong `tools/`: `ket-qua-cdp-map-thanh.png`, `-v1.png`, `-v3.png`,
`-v6.png`, `-v8.png`, `-tele.png` (chụp trên bản live, 00:35 08/12 —
**ảnh nền tiles VL1 cũ, trước lệnh gỡ tiles 00:36**; xem §8).

- **Thành (tâm):** quảng trường vẫn là **mảng gạch be phẳng rất lớn**,
  lầu đọc như hình chữ nhật nâu lồng nhau phẳng, chỉ có chóp vàng nhỏ —
  **chưa giống ảnh demo đã duyệt** (Huy 23:41). Nhà 2 bên (art thật)
  thì ra chất Võ Lâm. Biển “Nhà bang hội” đọc rõ. → Thuộc phạm vi
  worker art đang làm lại (giai đoạn 1), không sửa trong đợt này.
- **V1 Đồng Cỏ Xanh (9300,9400):** ra dáng game thật — đồng cỏ, cây
  art thật, hàng rào, đống rơm; quái có tên + cấp + thanh máu, bot
  Long An đang ở trong bãi. Quái Lv.169/195 ở mép phải khung hình là
  quái V2 bên kia ranh giới vòng (đúng — thế giới mở, không có tường
  ngăn vòng). Quái là hình khối vẽ tạm (tròn + tai/mắt), chưa phải art
  thật — chờ hướng art.
- **V3 Đồi Đá Xám (4700,6000):** đất nâu + cây rải rác, chỉ thấy 2 quái
  trong khung 1600×750 (“Dơi Đá · Lv.303” đúng V3; “Rắn Hổ Mang ·
  Lv.184” ở mép phải là quái V2 bên kia ranh). **Mật độ quái thưa:**
  120 con/vòng nhưng vành V3 rộng gấp ~2,3× vành V1 nên cùng 120 con
  thì thưa hơn hẳn — cảm giác bãi trống. (Số 120/vòng là theo đặc tả
  đã duyệt; tăng mật độ vòng ngoài là việc riêng, cần Huy quyết.)
- **V6 Hoang Mạc Lửa (2000,8000):** vườn đào hồng + cây xanh + đá đọc
  đẹp nhất trong các vòng — bản sắc rõ. Chỉ thấy 1 quái trong khung
  (cùng ghi chú mật độ thưa như V3).
- **V8 Vực Hắc Ám (800,800 — góc bản đồ):** nền đất tối phẳng, lặp,
  **thấy rõ mối nối tile** (dải sáng dọc + dải ngang + mảng xanh nhạt
  góc dưới-phải — vùng mirror lấp biên), **không thấy biển ở rìa đảo**
  trong khung này. 2 quái đúng cấp V8 (“Ám Ma · Lv.967”, “Hắc Long
  Con · Lv.886”). Rìa đảo/biển chưa đọc được bằng mắt — việc của đợt
  art (nền/biển mới).
- **Tele:** người chơi còn trong thành (7777,7915) — ảnh của lượt
  tele không tới (xem §5); quảng trường phẳng thấy lại ở đây.

---

## 7. Giới hạn còn lại (nói thật)

1. **Tele trên đường đo headless chập chờn** (§5): 2/7 lần tới. Cần
   Huy bấm thử trên Chrome thật, hoặc đo lại sau tối ưu snapshot.
2. **Snapshot ~190 KB/bản, ~3,7 MB/s mỗi client** — nặng cho gói
   Render Free (0,1 CPU) và cho trình duyệt yếu. Cần delta/interest
   (chỉ gửi thực thể gần người chơi + thay đổi) ở đợt sau; chưa làm.
3. **FPS headless tụt 13–16 → 8–12** sau khi thực thể tăng 62 → 1055
   (SwiftShader; trên Chrome thật trước đây là 65–75 với 62 thực thể —
   chưa đo lại với 1055 thực thể, cần mắt Huy).
4. **Mặt tiền hình khối là TẠM** (người/bot/quái vẽ hình khối, lầu +
   quảng trường còn phẳng) — chờ hướng art mới (worker art đang làm
   giai đoạn 1; xem §8). Tuyệt đối không dán ảnh AI vào game.
5. **GM trên live chưa kiểm chức năng đầy đủ:** chỉ kiểm được cổng
   (`GET /gm` 200, `/gm/api` 401 không code). Chức năng GM live cần
   `GM_CODE` — parent phải đặt biến môi trường `GM_CODE` trên Render
   dashboard (hoặc đọc mã sinh lúc boot từ log Render) rồi đưa mã cho
   đợt kiểm sau. Local đã 34/34 PASS.
6. **Boss trung (60') và cao (12:00/20:00) chưa chờ đủ giờ thật** để
   thấy hồi sinh sống; chỉ boss thấp đã kiểm sống. Đồng hồ/sự kiện
   (`tongkim`/`arena`) mới là cờ trạng thái — chưa có cơ chế Tống Kim/
   lôi đài thật (phần sau).
7. **Bot vẫn đánh cả boss** (thấy `Rắn Chúa` còn 1177/8000 HP,
   `Cáo Tinh` chết trước khi can thiệp) — boss chết rồi hồi sinh theo
   lịch như thiết kế; nếu Huy muốn bot không đánh boss thì là việc riêng.
8. **2 demo cũ:** `?tuong=votam` chưa chạy lại lượt này.
9. **Ảnh demo quái/boss V8 chưa làm** (V1–V7 đã gửi Huy xem mắt).
10. **Biên bắc map ngoài đen một phần** (hàng 0 đen ~50%, chỉ lộ khi
    y<4235) — cần quyết riêng nếu sửa; không đụng trong đợt này.
11. Sync record local thiếu commit `a8ef3e7`/`d507089` (chỉ ghi chép);
    push đợt này đã cập nhật tới `5c79425` — kiểm lại file sync sau.

---

## 8. Lệnh gỡ tiles cũ (Huy 00:36 ngày 08/12/2026) — dữ liệu của tôi không phụ thuộc tiles

**Đã kiểm thật (grep + boot thử), không đoán:**

- `server.js`: **0 tham chiếu** tới `map53`/`map37`. Chỉ đọc
  `mapJson.thanhMoi.rings` (hình học vòng: outer/inner + lvlMin/lvlMax)
  và `public/mob-data.json`. Không đọc tiles, không đọc art.
- `public/mob-data.json`: **0 tham chiếu** tới `map53`/`map37` hay
  đường dẫn tile nào (chỉ có tên, cấp, màu/tint, hình dạng, HP, lịch).
- Boot thử server với `map.json` hiện tại trên cổng 8081:
  **1054 entities, 8 vòng đúng 120/8** — đường dữ liệu còn nguyên.
- `public/map.json` hiện tại vẫn còn `thanhMoi` (8 rings, 20 bands,
  12 houses); `public/art2/` + `art.json` **chưa tồn tại** (worker art
  chưa tạo tới lúc kiểm) — khi art mới lên, dữ liệu vòng/quái/boss/
  spawn/tele của tôi **không cần đổi gì**, vì nó chỉ là hình học +
  tên + số, không trỏ tới file art nào.
- Phần duy nhất trong game còn đọc tiles cũ là **client vẽ nền/vật**
  (`map.json` mục `outer`/`town`/`objects` + loader trong
  `public/client.js`) — đó là phạm vi worker art đang dời sang thư mục
  tư liệu tham chiếu + dựng lại bằng art2/; tôi **không đụng** hàm vẽ/
  Y-sort trong `client.js` và trường art trong `map.json` (theo lệnh
  tránh đụng file 00:32).
- Probe `tools/cdp-probe-map.js` có 1 tham chiếu `map37` trong hàm phân
  loại URL ảnh lúc chẩn đoán (chỉ để gắn nhãn, không phải dữ liệu game)
  — đã bổ sung thêm nhãn `art2/` cho art mới.
- Nền/đất placeholder hiện tại: tint vòng theo màu trong
  `mob-data.json` (client tô vành vòng) — khi art2/ lên, client (worker
  art) sẽ map nền theo art mới; dữ liệu tint giữ nguyên làm fallback.

---

## 9. Luật Huy đã áp dụng trong đợt này (ghi theo lệnh)

- **23:40 — Ghép phải có logic thật + góc nhìn người chơi:** tường bao
  kín thành, cổng dẫn ra đường, đường nối tới khu, tele rơi đúng vòng,
  quái đúng bãi, boss đúng khu — không đặt đồ cho có. Áp dụng: sửa
  waypoint quái theo dải vành (quái không cắt ngang thành/vòng trong);
  kiểm bằng ảnh chụp góc nhìn người chơi (§6), không chỉ số liệu.
- **23:41 — Demo kiểu nào thì trong game phải ra đúng kiểu đó:** lầu +
  quảng trường trong game còn phẳng, chưa giống ảnh demo đã duyệt —
  ghi rõ ở §6, không nhận vơ là xong; thuộc phạm vi worker art.
- **23:42 — Chuẩn art là ảnh demo đã duyệt; tiles VL1 cũ chỉ là tư liệu
  prototype, không phải chuẩn cuối.** Áp dụng: không dùng tiles cũ làm
  mặt tiền mới; quái/boss vẽ hình khối tạm, không dán ảnh AI.
- **23:44 — Tường/gạch đúng quy trình từng phân đoạn** (từng hàng gạch,
  mạch vữa, có kết cấu thật, không vẽ mảng phẳng) — thuộc phạm vi
  worker art (quảng trường/lầu/tường đang làm lại); ghi nhận, không
  tự vẽ mảng phẳng mới trong đợt này.
- **23:44 — Làm việc chuyên nghiệp, không đưa bản tạm ra như bản xong:**
  mặt tiền hình khối + quảng trường phẳng được ghi rõ là TẠM (§7.4),
  không trình như bản xong.
- **23:45 — TẠM DỪNG dựng lại art chờ hướng tổng hợp cố vấn:** đợt này
  chỉ làm dữ liệu vòng/quái/boss, bảng quản trị, logic tele, đo kiểm —
  không dựng art mới. (Worker art giai đoạn 1 bắt đầu 00:32 08/12 theo
  lệnh mới của Huy; tôi không đụng file của họ.)
- **23:47 — Xây từ phần nhỏ nhất, không cắt ghép:** dữ liệu vòng/quái/
  boss xây từ đơn vị nhỏ nhất (1 vòng, 1 loại quái, 1 boss, 1 luật
  spawn) rồi ghép lên; không cắt ghép art/map cũ.
- **23:14 — Quái/boss như thật, tuyệt đối không dán ảnh AI như hình
  phẳng** (bài học con rồng bị chê phẳng): quái/boss trong game vẽ
  bằng hình khối có bóng tiếp đất; ảnh demo chỉ là phác thảo xem hướng.
- **23:55 — Lập kế hoạch tính song song:** đợt này chạy 2 nhân viên
  song song (server + client) + tôi tích hợp/kiểm chứng; chỉ 2 thứ
  không song song được là việc trước xong mới tới việc sau và mắt Huy.
- **00:36 08/12 — Xóa hết các bản lỗi cắt ghép; gỡ tiles VL1 cũ khỏi
  game live:** dữ liệu của tôi không phụ thuộc tiles cũ (xem §8).

---

## 10. File đã đổi + đã đẩy

**Đẩy đợt 1 — commit `5c7942565e04c7442b333d7ff258de8cfc379b04`**
(trước đó HEAD `d5ae848f7bb3`):

- `server.js` (935 dòng: 8 vòng chữ nhật, 960 quái, 64 boss + lịch,
  GM API 16 action, bot squad/gmTask)
- `public/client.js` (1341 dòng: vẽ quái theo loại, tô vành vòng,
  hook `__gd0.mobs()/rings()`, trang GM không link trong game)
- `public/measure.js` (dispStats theo histogram + `out.set` thêm
  `lvl/boss/mobType`)
- `public/mob-data.json` (mới: 8 vòng × 8 loại quái × 8 boss + lịch)
- `admin/gm.html` (mới: trang quản trị đủ 16 action)
- `tools/cdp-probe-map.js`, `tools/gm-test-local.js`,
  `tools/ket-qua-gd0.json`, `tools/ket-qua-gd0-gm.json`,
  `tools/ket-qua-gm-local.txt`

**Đẩy đợt 2 (báo cáo này + probe chẩn đoán):**

- `BAO-CAO-MAP-8-VONG.md` (báo cáo này)
- `tools/ket-qua-cdp-map.json` (CDP 60 s live + 6 ảnh chụp)
- `tools/cdp-probe-map.js` (probe map, đã sửa assert đếm boss +
  chờ tele 12 s + nhãn art2)
- `tools/cdp-probe-tele.js`, `tools/cdp-probe-ws.js`,
  `tools/cdp-probe-input.js`, `tools/cdp-probe-delay.js`,
  `tools/cdp-probe-retry.js` (probe chẩn đoán tele/WS/input/độ trễ)

Ảnh chụp PNG (nhị phân, không đẩy qua push-files, giữ local):
`tools/ket-qua-cdp-map-thanh.png`, `-v1.png`, `-v3.png`, `-v6.png`,
`-v8.png`, `-tele.png`.

**Không đẩy/đụng trong đợt 2:** `client.js`, `server.js`, `map.json`
(worker art đang làm trong các file này — tránh đụng file).

---

## 11. Cần parent / Huy

1. **Huy bấm thử tele Xa phu + đi bộ trên Chrome thật** (link
   https://game-moi-ba-lang.onrender.com/?thanh=moi) — đường đo
   headless không kết luận được tele có mượt không (§5).
2. **Đặt `GM_CODE` trên Render dashboard** (hoặc đọc mã boot-generated
   từ log Render) rồi đưa mã cho đợt kiểm GM live.
3. Quyết riêng (chưa làm): mật độ quái vòng ngoài có tăng không (§6);
   bot có đánh boss không (§7.7); giờ ra boss cụ thể (§7.6);
   tối ưu snapshot delta/interest (§7.2).
4. Mắt Huy là cổng cuối — chưa qua cổng mắt.
