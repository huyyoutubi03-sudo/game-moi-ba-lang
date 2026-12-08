# BÁO CÁO — MỞ RỘNG THÀNH BA LĂNG CHO 1000 NGƯỜI CÙNG ONLINE

**Lệnh Huy 11:40 ngày 08/12/2026:** "mở rộng thành ra, tôi thấy nhỏ quá so với
quy mô 1000 người cùng onl".
**Trạng thái:** đã thi công trên bản local, sau cờ `?art=moi2` (mặc định TẮT),
**CHƯA push** — chờ mắt Huy duyệt mock.

## 1. Kích thước mới + sức chứa

| Hạng mục | Cũ | Mới |
|---|---|---|
| Tường thành | 2189 × 1459 (3,19 triệu đv²) | **4800 × 3600** (17,28 triệu đv², gấp **5,4×**) |
| Quảng trường | 1200 × 900 | **2400 × 1800** (4,32 triệu đv²) |
| Đại lộ Bắc–Nam / Đông–Tây | — | rộng **420** (x/y 15790–16210) |
| Tháp canh + pháo | 24 | **68** (khoảng cách ~240) |
| Nhà | 12 khu | 12 khu + **10 nhà phái** + 6 ô đất trống dự trữ |
| Cây đào | 8 | **20** (16 quanh quảng trường + 4 dọc đường vòng) |

**Sức chứa ước tính (số tính, không phải số đo load test):**
- Quảng trường khả dụng ~3,97 triệu đv² → **~620 người** ở mật độ đứng 80×80,
  **~400 người** ở mật độ thoải mái 100×100 (mock đám đông vẽ 553 người,
  vẫn thấy lối đi).
- Cả thành đi lại ~13,44 triệu đv² → 1000 người cùng ở trong thành ≈
  **116×116/người**. Thành cũ ≈ 45×45/người — đúng cảm giác chen chúc Huy nêu.

Giữ nguyên: 4 cổng vuông 4 phía (rộng 420, dày tường 90), quảng trường đá,
Tháp Thí Luyện giữa quảng trường (tâm 16000,16000, sprite không phóng to để
tránh mờ), phong cách Ba Lăng theo art bible. Không cần vẽ atlas mới: tường
dùng trim-sheet lặp theo rect, nhà dùng frame `house`/`house2`, tháp dùng
frame `pavilion` — tất cả vẽ từ dữ liệu vị trí.

## 2. Bố cục (logic thật + góc nhìn người chơi)

- Hai đại lộ 420 nối 4 cổng với quảng trường; nhà xếp đối xứng hai bên đại
  lộ, không nhà nào chắn cửa cổng hay nằm trên đại lộ.
- Hai phái cùng hệ đứng cạnh nhau; nhà phái gom 2 dãy Bắc/Nam quanh quảng
  trường để người mới dễ tìm khi gia nhập phái.
- Nhà cách nhau ≥300; góc thành để trống làm vườn (6 ô đất dự trữ cho công
  trình sau này).
- Xa phu đứng trong tường cạnh cổng như cũ; Shop Ngự Cát vẫn ngoài cổng Tây
  (tên đỏ mua được), cách tường 305 như bản cũ.

| Công trình | Vị trí (x, y) |
|---|---|
| Tường | (13600,14200) – (18400,17800) |
| Quảng trường | (14800,15100) – (17200,16900) |
| Tháp Thí Luyện | (16000,16000) |
| Nhà nhiệm vụ / Dã Tẩu | (14200,14700) / (15000,14700) — Bắc |
| Nhà Thủ Thành / Sân tập | (14200,17300) / (15000,17300) — Nam |
| Khu mua bán / Nhà lôi đài | (17950,15450) / (17450,15450) — Đông |
| Thợ rèn / Ngô thần y | (17950,16600) / (17450,16600) — Đông |
| Nhà bang phái / Nhà bang hội | (14050,15450) / (14550,15450) — Tây |
| Vườn đào / Chủ tửu lâu | (14050,16600) / (14550,16600) — Tây |
| Thiếu Lâm / Thiên Vương / Đường Môn | (16600,14700) / (17400,14700) / (18000,14700) — Bắc |
| Nga Mi / Thúy Yên | (16600,15050) / (17400,15050) — Bắc |
| Ngũ Độc / Cái Bang / Thiên Nhẫn | (16600,17300) / (17400,17300) / (18000,17300) — Nam |
| Võ Đang / Côn Lôn | (16600,16950) / (17400,16950) — Nam |
| Xa phu N/S/W/E | (16300,14310) / (16300,17690) / (13725,15700) / (18275,15700) |
| Shop Ngự Cát | (13295,16000) — ngoài cổng Tây |

**Ghi chú cho agent nhà phái:** vị trí 10 nhà phái đã dành sẵn trong
`map.json` tại `thanhMoi.sectHouses` (id/name/sect/element/x/y/w/h/side),
tách khỏi `houses` để không phá vòng lặp 12 nhà khu hiện tại. Agent nhà phái
chỉ cần nối logic bấm/gia nhập + bảng tên vào các vị trí này; nếu muốn dời
nhà nào thì báo lại để kiểm không chồng lấn.

## 3. File đã sửa (đều đánh dấu "MỞ RỘNG THÀNH 1000 NGƯỜI 08/12/2026")

- `public/map.json` — `wall` + `thanhMoi.rings[0].inner` = rect mới,
  `plaza` mới, 12 nhà khu dời tọa độ (giữ id/tên/mô tả), thêm `sectHouses`
  (10), `xaPhu` mới, `nguCat.x=13295`, thêm `trees` (20), `sparePlots` (6),
  `thanhMoi.version` 1 → 2. Không đụng vòng 2–8, `objects`, `townObjects`.
- `public/client.js` — 4 điểm tối thiểu:
  1. Đường đá cổng Tây: hằng `14480` → `M.nguCat.x - 120`.
  2. Cây đào: đọc `M.trees` từ map.json, fallback 8 cây cũ.
  3. `towerList(W)`: `perSeg` tính theo độ dài đoạn tường (~240/tháp) →
     Bắc/Nam 9/đoạn, Tây/Đông 7/đoạn, tổng 68 tháp.
  4. Sói/boss demo dời ra ngoài tường Nam mới: (16000,18400) / (17200,18600).
- `server/collision.js` — `FALLBACK_RECT` + comment = rect mới (va chạm Đợt A
  đọc rect từ `rings[0].inner` nên tự khớp dữ liệu).
- `public/data-manifest.json` — tính lại sha256 + bytes cho `map.json` và
  `client.js`.
- Công cụ: `tools/thanh1000-layout.py` (hằng số + kiểm bố cục),
  `tools/thanh1000-mock.py` (mock), `tools/thanh1000-apply.py` (áp vào
  map.json, có chốt an toàn nếu file đã đổi), `tools/thanh1000-verify.py`
  (Cổng 0 trên file đã ghi).
- Mock: `public/art2/mock-thanh1000-toan.png` (toàn thành),
  `public/art2/mock-thanh1000-quangtruong.png` (quảng trường 553 người).

**Chống va chạm file:** đã đọc `map.json`/`client.js` tươi ngay trước khi sửa;
`map.json` chưa bị agent nào chạm (mtime 00:04 UTC), `client.js` đang được
Đợt B/bảng tên/ô Ngự Cát sửa song song nên chỉ sửa đúng 4 điểm trên với neo
chữ duy nhất. Sau sửa, grep xác nhận code các làn khác còn nguyên (15 dòng
`drawSign`/`attack`/`VL_FBTNS` trước = sau).

## 4. Kiểm chứng (Cổng 0)

- `tools/thanh1000-layout.py`: không lỗi — mọi nhà trong tường, không chồng
  hộp visual, không chắn đại lộ/cổng, Xa phu trong tường, Ngự Cát ngoài cổng
  Tây, quảng trường trong tường, tháp ở tâm.
- `tools/thanh1000-verify.py` (trên file đã ghi): **CỔNG 0 ĐẠT** —
  `wall == rings[0].inner == collision FALLBACK_RECT == (13600,14200)–(18400,17800)`;
  đủ 12 nhà khu + 10 nhà phái + 4 Xa phu + 20 cây; vòng 2–8 không đổi.
- `node --check`: `public/client.js`, `server.js`, `server/collision.js` OK.
- Khởi động máy chủ thử (cổng riêng 8093, không đụng máy chủ 8080 của Đợt A):
  `/health` ok, 12.686 thực thể, 8 vòng đúng mật độ, clientErrors=0; log boot
  "tuong thanh: rect [13600,14200 - 18400,17800] … cong N (16000,14200)
  S (16000,17800) W (13600,16000) E (18400,16000)"; "manifest OK (20 file)".
  Máy chủ thử đã tắt sau kiểm. (tickMs lúc boot avg 62ms do máy đang bận
  4 agent song song — không phải số đo tick chuẩn, chưa kết luận hồi quy.)
- **Chưa kiểm:** 0 lỗi console trên URL live (chỉ kiểm được sau khi Huy duyệt
  + push, hoặc trên Chrome thật của Huy). Mock là sơ đồ nhìn từ trên, không
  phải ảnh render trong game — mắt Huy trên game thật là cổng cuối.

## 5. Chờ duyệt

- Huy xem 2 mock, duyệt kích thước/bố cục; duyệt xong mới push (kèm các làn
  Đợt B/bảng tên/ô Ngự Cát/nhà phái khi chúng xong, tránh push lẻ).
- Bảng tên nhà phái: vị trí bảng suy từ tọa độ nhà nên tự theo bố cục mới,
  nhưng agent bảng tên/nhà phái cần kiểm mắt lại 10 bảng nhà phái khi nối.
