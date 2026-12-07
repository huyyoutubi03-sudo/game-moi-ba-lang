# BÁO CÁO GĐ-0 — Prototype chuyển động "Chiến Võ Lâm Xưa" (1 map Ba Lăng)

Ngày đo chính thức: **07/12/2026** (chạy đo cuối 15:11–15:13 giờ VN, trên code cuối cùng).
Map: **16000×16000, tâm (8000,8000)** — V0 thành r≤1500, V1 1500–3500, V2 3500–5500,
V3 5500–7500, V4 r>7500 (theo `thiet-ke/TONG-HOP-THIET-KE-GAME-MOI.md` §2 P1).

## 1. Cách chạy

```bash
cd ~/workspace/game-moi-ba-lang
npm install          # chỉ 1 phụ thuộc: ws 8.23.1
node server.js       # máy chủ + trang tĩnh trên cổng 8080
# mở trình duyệt: http://localhost:8080/
```

Đo 2 phút (harness Node giả làm client thật, đo đúng module `measure.js` của client):

```bash
node tools/measure-run.js --seconds 120 --out tools/ket-qua-gd0.json
```

Kiểm tra client thật trong jsdom (Canvas stub + rAF stub + WebSocket thật):

```bash
node /tmp/gd0-jsdom/jsdom-test.js --seconds 30   # jsdom cài riêng ở /tmp, không phải phụ thuộc game
```

## 2. Kết quả đo chính thức — 120 giây, 30 bot + 1 người chơi

| Chỉ số (quần thể cổng = player + bot) | Kết quả | Cổng |
|---|---|---|
| Số dòng đo | 226.517 (tổng cả mob: 460.341) | — |
| Bước lớn khóa | **2** | — |
| Nối được / tỉ lệ nối khóa | **2 / 100%** | ≥ 95% — **ĐẠT** |
| DAT (bắt đầu đoạn mới lệch dự đoán > 36 đơn vị) | **0** | ≈ 0 — **ĐẠT** |
| Snap (player+bot) | **0** | ≈ 0 — **ĐẠT** |
| Bước lớn raw (không chuỗi yên) | 277 | chỉ tham chiếu |
| starved (khung chạy trước snapshot mới nhất) | 1 | — |
| catch-up rows (nội suy nhanh có trần) | 0 | — |
| ratio > 1,3 (đoạn nối dài bất thường) | 0 / 7.308 (max 1,067) | — |
| disp p50 / p90 / p99 / max | 3,5 / 4,5 / 4,5 / **20,5** | — |
| Snapshots nhận / tick gaps / lỗi WS | 2.380 / 0 / 0 | — |
| Mob snap (respawn có chủ đích, ngoài cổng) | 76 / 233.824 dòng | — |

Phân rã 2 bước lớn khóa: cả 2 đều **i-b** (khung render cắt đúng 1 biên snapshot),
đều nối được — tức là nội suy tiếp tục trơn tru sang đoạn mới, không có nhảy hình.
Không có bước lớn nào thuộc reset / chen / i-a / i-c / i-d / i-e (DAT) / i-f / iv / v.

**Verdict đo lường: CỔNG GĐ-0 ĐẠT** (nối khóa 100%, DAT 0, snap 0).

Lần đo trước trên cùng map (trước khi gắn hook chẩn đoán): 226.641 dòng, 0 bước lớn
khóa, DAT 0, snap 0, raw 375 — cùng kết luận, đã thay bằng lần đo cuối trên code cuối.

## 3. Giải thích 277 bước lớn raw + disp max 20,5 (không giấu số)

Bảng raw đếm MỌI khung có disp ≥ 5 mà không yêu cầu chuỗi yên trước đó, nên nó
nhạy với jitter của timer. Phân tích log chẩn đoán `tools/raw-v-log.jsonl`:

- 45 dòng raw loại **v** (không thuộc lớp nào của bảng khóa) chỉ rơi vào **2 khung
  render** (20–25 thực thể cùng 1 khung), dtRow **22–38 ms** thay vì 16,7 ms.
- **43/45 dòng có disp ≈ 240 × dtRow** (lệch ≤ 0,3): đúng công thức khung dài bình
  thường ở tốc độ tối đa 240 đơn vị/giây. 2 dòng còn lại là người chơi (segLen 9,
  đang tăng/giảm tốc, disp = v × dtRow với v < 240).
- Tất cả đều shift 0, không đổi đoạn, không catch-up — không có nhảy vị trí, không
  có DAT, không có snap. Nguyên nhân là **timer Node trong VM bị trễ vài ms**
  (CPU chia sẻ), không phải lỗi đồng bộ.
- disp max 20,5 = 1 khung ~85 ms (240 × 0,085). Phân bố disp p99 = 4,5 cho thấy
  99% khung bình thường.
- Phần còn lại của 277 dòng raw: i-a 69 + i-b 135 + i-c 28 — đều là khung cắt biên
  snapshot hoặc khung vào đoạn mới, đã được bảng khóa phân loại và không tạo thành
  chuỗi bước lớn khóa nào.

Kết luận: raw 277 là nhiễu jitter của timer, không phải hiện tượng lướt/giật
trong game. Bảng khóa (chuỗi yên) lọc đúng các trường hợp này.

## 4. Kiểm tra client thật

### 4a. jsdom — code cuối, 30 giây: ĐẠT

- **0 lỗi JavaScript**, `window.__gd0` có, đo lường chạy (55.862 dòng player+bot).
- Bước lớn khóa **0**, DAT **0**, snap **0**, cổng ĐẠT.
- FPS 61,5 / frame 16,3 ms — đây là nhịp của **rAF stub (setTimeout 16 ms)**,
  KHÔNG phải FPS trình duyệt thật; chỉ chứng minh vòng lặp vẽ + đo chạy ổn định.
- Raw 243 / disp max 31,5: cùng hiện tượng jitter timer như mục 3 (jsdom cũng
  chạy trên timer Node).

### 4b. Chrome headless trong VM — KHÔNG CHẠY ĐƯỢC (mục mở, không phải lỗi game)

- Chrome **158.0.8127.123** chặn điều hướng tới `http://localhost:8080/` (LNA —
  Local Network Access): `location.href` thực tế là `chrome-error://chromewebdata/`,
  trang game không tải, `window.__gd0` không tồn tại. Đã xác minh bằng
  `tools/cdp-probe.js` (bật Network/Page/Runtime, đọc href thật + sự kiện load).
- Lệnh `tools/cdp-check.js` chạy 135 s ghi **0 lỗi console/exception**, nhưng vì
  trang không tải nên con số 0 này **không có giá trị chứng minh** — không được
  dùng làm "0 lỗi console trên trình duyệt thật".
- Đây là giới hạn đã biết của môi trường VM này (ghi trong `~/AGENTS.md`: Chrome
  157/158 chặn mọi đường mở tab local; cloud browser cũng không tới được
  127.0.0.1 của VM). Server vẫn phục vụ tốt (curl trả 200 cho `/`, `/client.js`,
  `/measure.js`; health `{"ok":true}`; uptime 13 phút, tick 15.708, 62 thực thể,
  `clientErrors: 0`).
- **Việc còn mở:** kiểm lỗi console + FPS trên trình duyệt thật — chạy server
  local rồi mở `http://localhost:8080/` trên Chrome máy Huy (hoặc sau khi đưa lên
  staging), bấm WASD/click-to-move, đọc FPS + panel debug trong trang. Không bịa
  số này trước khi kiểm thật.

## 5. Những gì đã làm xong

- `server.js` — máy chủ authoritative, tick 20 Hz, 1 đồng hồ logic, 30 bot não v0
  (idle → tuần tra → đuổi/đánh quái → rút về khi máu thấp → hồi máu → quay lại),
  32 quái placeholder (8/vòng), broadcast snapshot 20 Hz, cấm DAT-snap, HTTP tĩnh.
- `public/index.html` + `public/client.js` — Canvas 2D, nội suy 2 snapshot,
  bộ đệm trễ render 100 ms, bắt kịp có trần khi tụt > 250 ms, WASD/mũi tên +
  click-to-move, zoom lăn chuột, HUD FPS/frame time + panel debug đo lường,
  báo lỗi console về máy chủ (`/api/client-error`).
- `public/measure.js` — module đo dùng chung trình duyệt + Node, port bảng khóa
  P-0β (thứ tự ưu tiên reset > chen > (i) > (iv) > (v)), kèm bảng raw + phân bố
  disp + hook `onEvent` chẩn đoán (không đổi số đo).
- `tools/measure-run.js` — harness đo N giây, exit 0/1 theo cổng.
- `tools/cdp-check.js` + `tools/cdp-probe.js` — kiểm tra Chrome qua CDP + chẩn
  đoán tải trang (đã lộ ra lỗi chặn LNA ở 4b).
- `PHAN-0-DAC-TA.md` — đặc tả đóng băng + giao thức message (hợp đồng cho các
  phần sau). `README.md` — cách chạy local.
- File kết quả: `tools/ket-qua-gd0.json` (đo 120 s), `tools/ket-qua-jsdom.json`
  (client jsdom 30 s), `tools/ket-qua-cdp.json` (CDP 135 s — trang không tải,
  xem mục 4b), `tools/raw-v-log.jsonl` (45 dòng raw-v chẩn đoán).

## 6. Hạn chế đã biết (không giấu)

1. **Chưa có số lỗi console / FPS trên trình duyệt thật** (mục 4b) — cần kiểm trên
   Chrome máy Huy hoặc staging.
2. FPS jsdom (61,5) là nhịp stub, không phải hiệu năng render thật.
3. Server mới chạy local, chưa deploy; chưa kiểm với > 1 người chơi thật cùng lúc
   (harness chỉ có 1 client đo + 30 bot).
4. Bot não v0 đơn giản; quái placeholder chưa có bảng số; va chạm chưa có (theo
   đặc tả, để phần sau).
