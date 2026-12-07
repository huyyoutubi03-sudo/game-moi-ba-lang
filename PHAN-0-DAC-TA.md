# PHẦN 0 — ĐẶC TẢ ĐÓNG BĂNG (HỢP ĐỒNG LÕI GAME MỚI)

Trạng thái: **ĐÓNG BĂNG sau khi GĐ-0 qua cổng** (ngày 07/12/2026).
Các phần sau (P1–P11 trong `TONG-HOP-THIET-KE-GAME-MOI.md`) MỞ RỘNG hợp
đồng này, KHÔNG được đổi các mục dưới đây nếu không có quyết riêng của Huy.
Code GĐ-0: `~/workspace/game-moi-ba-lang/` (server.js, public/, tools/).

## 1. Stack (đóng băng)

- Máy chủ: Node.js + thư viện `ws` (WebSocket thuần, tự viết đồng bộ bên
  trên). KHÔNG dùng Colyseus/Reldens/framework sync.
- Client: HTML5 Canvas 2D thuần, không bước build.
- Chỉ dùng gói miễn phí. Chạy local: `node server.js` (cổng 8080).

## 2. Máy chủ authoritative (đóng băng)

- Tick logic cố định **20 Hz (50 ms)**, MỘT đồng hồ logic duy nhất cho mọi
  thực thể.
- Di chuyển theo input/vận tốc + timestamp tường minh: client gửi lệnh di
  chuyển, máy chủ mô phỏng, máy chủ broadcast trạng thái gồm vị trí +
  vận tốc + trạng thái di chuyển + timestamp máy chủ, 20 lần/giây.
- Bot và người chơi CHUNG MỘT đường mô phỏng phía máy chủ (không có
  đường riêng cho bot).
- **CẤM snap bắt kịp (cấm DAT-snap):** máy chủ không bao giờ dịch chuyển
  tức thời một thực thể để bắt kịp mốc. Dịch chuyển có chủ đích duy nhất
  được phép là spawn/respawn (vào game, quái chết hồi sinh) — và mỗi lần
  đó epoch đoạn `seg` của thực thể TĂNG, để client biết mà KHÔNG nội suy
  xuyên qua điểm nhảy (điểm nhảy được đếm là chen/snap có chủ đích, không
  phải lỗi vẽ).
- Tốc độ tối đa người chơi + bot: **240 đơn vị/s**; gia tốc **1200 đơn
  vị/s²**; quái placeholder: 40 đơn vị/s. 1 đơn vị logic = 1 px ở zoom 1.

## 3. Map P1 (đóng băng — theo TONG-HOP-THIET-KE §2 P1)

- Map logic **16000×16000**, tâm **(8000, 8000)**.
- V0 thành Ba Lăng: r ≤ 1500, an toàn, cấm PK (cơ chế cấm PK ở phần sau).
- V1 Đồng Cỏ Xanh: 1500–3500 (quái 1–20).
- V2 Rừng Sương Mù: 3500–5500 (quái 21–45).
- V3 Núi Đá Đen: 5500–7500 (quái 46–70).
- V4 Vực Hắc Ám: r > 7500 (quái 71–100; tới góc map ~11314).
- GĐ-0: mọi nơi đều đi được (va chạm, cổng cấp vào vòng: phần sau).
  Art placeholder (màu + hình đơn giản).

## 4. Giao thức WebSocket (đóng băng — tên message, trường, đơn vị)

Đơn vị: vị trí/vận tốc theo đơn vị logic (1 đơn vị = 1 px zoom 1);
thời gian theo mili-giây (epoch `Date.now()` của máy chủ); tốc độ theo
đơn vị/giây; góc không dùng (hướng = vector vận tốc).

### Client → Server

| Message | Trường | Ý nghĩa |
|---|---|---|
| `join` | `name` (string, ≤20 ký tự) | Xin vào game; máy chủ spawn trong thành V0 |
| `input` | `dx`, `dy` (số −1..1) | Hướng di chuyển WASD/mũi tên; gửi khi đổi + heartbeat 200 ms khi giữ phím; máy chủ coi hết hạn sau 500 ms không nhận |
| `moveto` | `x`, `y` (đơn vị logic, kẹp [0,16000]) | Click-to-move; WASD thắng moveto |
| `client-error` | `msg` (string) | Client báo lỗi console về máy chủ (để cổng 0 lỗi đo được) |

### Server → Client

| Message | Trường | Ý nghĩa |
|---|---|---|
| `welcome` | `id`, `name`, `tickHz` (=20), `serverTime` (ms), `map` {`size`:16000, `town`:{x,y,r}, `rings`:[{id,rMin,rMax,name}]} | Trả sau `join`; client dùng `serverTime` để đồng bộ đồng hồ (`offset = serverTime − Date.now()`) |
| `snapshot` | `t` (ms), `tick` (số nguyên tăng dần), `entities`: [{`id`, `name`, `kind` (`player`/`bot`/`mob`), `x`, `y`, `vx`, `vy`, `state`, `hp`, `maxHp`, `seg`, `ring`}] | Broadcast 20 Hz, toàn bộ thực thể (không lọc theo tầm nhìn ở GĐ-0) |

### Lược đồ thực thể (đóng băng, phần sau chỉ THÊM trường, không đổi tên/kiểu)

`id` số nguyên duy nhất; `seg` epoch đoạn (số nguyên, tăng khi dịch
chuyển có chủ đích); `ring` 0–4 (0 = trong thành V0); `state` chuỗi tự
do theo loại thực thể (bot v0: idle/patrol/chase/attack/retreat/heal;
mob: wander/dead; player: idle/move).

## 5. Client vẽ (đóng băng)

- Chỉ vẽ vị trí NỘI SUY giữa 2 trạng thái logic gần nhất, KHÔNG đọc
  thẳng vị trí logic. Bộ đệm trễ render **~100 ms**.
- Nếu render tụt lại quá **250 ms** so với mép snapshot mới nhất, chỉ
  được nhảy render time về mức tụt **120 ms** (1 lần), và khung đó được
  ghi là catch-up (lớp iv-run trong bảng đo). Không bao giờ nhảy render
  time về "hiện tại" trong 1 bước.
- Khi `seg` của thực thể đổi: KHÔNG nội suy xuyên qua — render ngay tại
  vị trí mới (pop có chủ đích, đếm chen/snap), bắt đầu đoạn mới.
- Camera theo người chơi; WASD/mũi tên + click-to-move; lăn chuột zoom.
- Hiện FPS + frame time + panel debug đo lường.

## 6. Bot v0 (đóng băng — não đầy đủ kiểu Võ Tâm Offline làm ở P9)

Máy trạng thái: idle → patrol (waypoint) → chase/attack quái gần →
retreat khi máu < 30% → heal ở thành tới ≥90% → quay lại. Bot di chuyển
đúng luật như người chơi (cùng tốc độ/gia tốc). 30 bot, chia đều 4 vòng
làm vòng nhà. Quái placeholder: mỗi vòng 8 con, đi lang thang 40 đơn
vị/s, HP 200, chết hồi sinh sau 5 s tại điểm ngẫu nhiên cùng vòng.

## 7. Đo lường (đóng băng — port bảng khóa P-0β)

- Module `public/measure.js` (UMD, dùng chung trình duyệt + Node):
  ghi bước di chuyển từng thực thể từng khung, phân loại bước lớn bằng
  bảng khóa P-0β (file gốc:
  `vl1-mot-thoi-ky-niem/bot-130/co-van-lech-pha-bot-6/dot-0b/BANG-KHOA.md`).
- Ánh xạ khái niệm (chi tiết trong đầu file `measure.js`): đoạn =
  khoảng nội suy giữa 2 snapshot liên tiếp; bước lớn = disp trong
  [5,40] sau chuỗi ≥2 dòng disp ≤ 2; disp > 40 = snap (lớp vi, ngoài mẫu
  số cổng); DAT = vị trí bắt đầu đoạn mới lệch khỏi dự đoán quá
  0,15 s × tốc độ tối đa (36 đơn vị); thứ tự ưu tiên reset > chen >
  (i) > (iv) > (v) giữ y hệt bảng khóa.
- Quần thể cổng: **player + bot** (tương đương "oth" ở P-0β). Mob báo
  riêng (respawn là dịch chuyển có chủ đích).
- Bổ sung (không thay bảng khóa): bảng raw (cùng phân loại, không yêu
  cầu chuỗi yên) + phân bố disp, để không giấu bước nhảy giữa lúc đang
  di chuyển liên tục.
- **Cổng GĐ-0: chạy 2 phút với 30 bot, (nối khóa ≥95% HOẶC 0 bước lớn)
  VÀ DAT = 0 VÀ snap = 0 (quần thể player+bot) VÀ 0 lỗi console.**
  Không qua thì báo rõ số đo + nguyên nhân, không tự nới cổng.

## 8. Bố cục thư mục (đóng băng)

```
game-moi-ba-lang/
  server.js            # máy chủ authoritative + HTTP tĩnh
  package.json         # chỉ phụ thuộc: ws
  public/
    index.html         # Canvas + HUD + panel đo
    client.js          # client: nội suy, input, vẽ, panel
    measure.js         # module đo (UMD, dùng chung browser + Node)
  tools/
    measure-run.js     # harness đo Node: client giả, chạy N giây, in + ghi JSON, exit 0/1 theo cổng
    cdp-check.js       # kiểm tra Chrome headless qua CDP: lỗi console + FPS
    ket-qua-gd0.json   # kết quả đo 2 phút chính thức
    ket-qua-cdp.json   # kết quả kiểm tra trình duyệt thật
  PHAN-0-DAC-TA.md     # file này (hợp đồng đóng băng)
  BAO-CAO-GD0.md       # cách chạy + kết quả đo + verdict cổng
  README.md            # cách chạy local ngắn
```

## 9. Lịch sử đổi đặc tả GĐ-0

- Brief ban đầu: map 12000×12000, tâm (6000,6000), 3 vòng
  (1200/4000/7500). Đã code + smoke test 30 s (qua cổng) trên map này.
- Đính chính 07/12/2026 (theo TONG-HOP-THIET-KE §2 P1): map
  16000×16000, tâm (8000,8000), V0 r≤1500 + V1–V4 (1500–3500 /
  3500–5500 / 5500–7500 / r>7500). Đã sửa code + đo lại từ đầu trên map
  mới (smoke 30 s + đo chính thức 120 s + kiểm tra Chrome). Số đo cũ
  trên map 12000 HỦY, không dùng làm bằng chứng.
- Đính chính 07/12/2026 (Huy lệnh sau khi xem mắt trên Render): bỏ
  vòng tròn placeholder, dùng map thật — nền Ba Lăng map 53 làm rộng
  ra 16000×16000, thành ở tâm theo mẫu Biện Kinh map 37, 2 demo tường
  qua `?tuong=bienkinh` / `?tuong=votam`. Chỉ đổi PHẦN NHÌN
  (client.js + art trong public/map53, public/map37, public/map.json);
  logic/tick/giao thức/vùng bán kính KHÔNG đổi. Chi tiết + số đo:
  `BAO-CAO-MAP-MOI.md`. Lưu ý: map 37 là Biện Kinh, map 53 mới là
  Ba Lăng Huyện (brief đầu ghi nhầm 37 là Ba Lăng); không tìm được art
  tường thành Võ Tâm Offline trong file cục bộ nên demo votam dùng
  tường thật copy từ Biện Kinh (tham chiếu gần nhất, không bịa).
