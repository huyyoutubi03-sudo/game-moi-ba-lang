# BÁO CÁO — Bảng tên cho tất cả nhà/khu trong thành Ba Lăng

Huy lệnh 11:12 ngày 08/12/2026, kèm ảnh tháp Lầu Ba Lăng với ô đỏ khoanh chỗ
trên cửa vòm (chỗ treo bảng tên). Local, sau cờ `?art=moi2`, mặc định TẮT,
**KHÔNG push**.

## 1. Đã làm — 22 bảng, 19 khung

| Nhóm | Bảng | Tên trên bảng |
|---|---|---|
| Tháp | 1 | Lầu Ba Lăng |
| Nhà khu | 12 | Nhà nhiệm vụ, Dã Tẩu, Nhà Thủ Thành, Sân tập, Khu mua bán, Nhà lôi đài, Thợ rèn, Ngô thần y, Nhà bang phái, Nhà bang hội, Vườn đào, Chủ tửu lâu |
| Shop | 1 | Shop Ngự Cát |
| Cổng | 4 | Cổng Bắc, Cổng Nam, Cổng Đông, Cổng Tây (mới — trước đây cổng không có bảng) |
| Xa phu | 4 | Xa phu (1 khung dùng chung) |

Tên lấy đúng `map.json` (đối chiếu khớp 100%) và tài liệu thiết kế: tháp là
"Lầu Ba Lăng" (Ải Thí Luyện là chức năng trong khung đối thoại, không phải tên
nhà). Cổng lấy tên theo hướng (không có tên riêng trong tài liệu).

## 2. Kiểu bảng (phong cách Ba Lăng)

- Gỗ tối `#3d2818` + vân gỗ + viền vàng `#c9a227` + đinh vàng 4 góc, chữ vàng
  Noto Serif Bold **22px** (font OFL, như HUD Ba Lăng), viền tối 1px quanh chữ.
- Tương phản vàng/trên gỗ **5,73:1** — đọc được ở zoom mặc định ×1.
- Mỗi bảng 5 màu, đều nằm trong palette khóa 16 màu (khóa bằng
  `palette_snap` như `build-art2.py`).
- Atlas **riêng** (atlas thành chính đã đầy 96%, `used_h` 1969/2048 — theo
  tiền lệ atlas-char): `atlas-signs.png` 2048×88, 19 khung, cao bảng 40,
  `art2-signs-data.js` base64 33 KB.
- Vị trí (đo từ sprite gốc): tháp — trên cửa vòm vàng, dưới mái thấp nhất
  (đúng ô đỏ Huy khoanh); nhà — tâm bảng ở đường đỉnh cửa; cổng — trên vòm;
  Xa phu — bảng đứng đất bên trạm (trái với cổng N/E, phải với cổng S/W).

## 3. Lỗi thật tìm được khi kiểm mock (đã sửa)

1. Bảng nhà chồm hết lên mái (đặt đáy bảng ở đỉnh cửa → 3/4 bảng nằm trên
   mái): hạ xuống, tâm bảng ở đường đỉnh cửa (house 92, house2 145).
2. Bảng Xa phu cổng Nam/Tây bị cổng che mất trong Y-sort (bảng trái nằm
   trong vùng sprite cổng, cổng vẽ sau): chuyển 2 bảng này sang phải trạm.
   (Lỗi này có sẵn từ bảng canvas cũ, không phải do đổi mới.)

## 4. Nối vào game

- `public/client.js`: nạp `art2-signs-data.js` khi cờ art2 bật (mẫu như
  atlas-char), hàm `drawSign()` vẽ bảng theo pivot giữa-đáy; bảng vẽ ngay
  sau phần dưới của nhà/cổng trong Y-sort (sort ổn định giữ thứ tự chèn).
- Cờ tắt hoặc chưa tải xong: giữ bảng canvas cũ (giao diện mặc định không đổi).
- `public/data-manifest.json`: cập nhật hash `client.js` + thêm 4 file mới
  (20 file).

## 5. Kiểm chứng

- `node --check` client.js + server.js: OK.
- Cổng 0: đủ 22 bảng / 19 khung, atlas vừa (88/2048), palette lock (≤5 màu/bảng),
  tên khớp map.json, mọi frame gọi trong client đều có trong atlas-signs.
- Máy chủ local (PORT 8091): 4 file mới đều 200, `/health` ok=true, 12.686
  thực thể, boot log `manifest OK (20 file)`, 0 lỗi.
- **Chưa kiểm:** 0 lỗi console trên URL live (cần push rồi kiểm CDP live,
  hoặc trên Chrome thật của Huy) — như các đợt trước.

## 6. Mock xem mắt

- [mock-signs-thap.png](sandbox://workspace/game-moi-ba-lang/public/art2/mock-signs-thap.png) — zoom tháp, bảng "Lầu Ba Lăng" trên cửa vòm.
- [mock-signs-thanh.png](sandbox://workspace/game-moi-ba-lang/public/art2/mock-signs-thanh.png) — toàn thành (tỉ lệ 0,7), đủ 22 bảng.
- Script dựng mock: `tools/make-signs-mock.py` (frame thật + vị trí thật).
- Script build: `tools/build-signs.py`; báo cáo kỹ thuật:
  `public/art2/GATE0-SIGNS-REPORT.json`.

## 7. Còn chờ duyệt

Mock bảng tên này (Cổng 4 mắt Huy). **Chưa push.** Lỗi sói live (lật hướng)
vẫn chưa sửa — việc riêng, chạm atlas đã live.

---

## 8. V2 — Huy lệnh 11:37 ngày 08/12/2026 (đính chính v1)

Huy lệnh: (1) tháp vẫn tên **"Tháp Thí Luyện"** (v1 ghi "Lầu Ba Lăng" — sai,
đã đổi; chữ dự phòng canvas trong client.js cũng đổi theo). (2) Bảng tên
phải **dính liền vào kiến trúc, giống nhà thời xưa** — kiểu hoành phi, không
phải bảng treo rời.

### Đã sửa

- **Kiểu bảng hoành phi:** ván gỗ góc vuông (không bo tròn), vân gỗ ngang,
  highlight 3px mép trên, đáy dưới đậm 4px = độ dày tấm ván; viền vàng khắc
  chìm cách mép 5px; **2 giá đỡ gỗ** nhô 6px trên mép trên bảng, đinh vàng,
  cắm vào dầm/mái; **bóng đổ 3px** ngay dưới bảng xuống tường (nằm trong
  sprite). Sprite tường = [giá đỡ 6][bảng H][bóng 3], pivot ở đáy tấm ván.
- **Xa phu** (không có nhà): biển đứng — bảng 40 + **2 cột chống 62px**
  xuống đất, pivot ở đáy cột = mặt đất.
- **Cỡ theo loại** (đọc được ở zoom ×1, chữ trên màn hình ≥16px): tháp/cổng
  chữ 20px, bảng cao 34; nhà chữ 17px, cao 30; Xa phu chữ 22px, cao 40.
- **Vị trí đặt vào kết cấu** (đo từ frame thật trong atlas thành):
  - Tháp: đáy bảng frame y 578 (trên đỉnh 2 cửa sổ nhỏ — v1 che mất 2 cửa
    sổ này), mép trên chui vào dầm mái (mái thấp nhất kết thúc y≈545).
  - Nhà: đáy bảng ở đỉnh cửa, mép trên chui vào dầm mái; tâm bảng theo
    **tâm cửa** (cửa lệch trái tâm nhà: house dx −20, house2 dx −4) — v1
    đặt tâm bảng giữa nhà nên lệch khỏi cửa. house bottomOff 105 (frame
    y 208), house2 bottomOff 107 (frame y 165).
  - Cổng: đáy bảng frame y 298, trên đỉnh vòm (~300), dưới lan can.
  - Xa phu: 2 cột chạm đất bên trạm.
- **Lỗi đo đạc tìm được khi kiểm mock v2 (đã sửa):** đỉnh cửa nhà house2
  thật ở frame y≈165, không phải 108 như lọc màu đo nhầm (bắt nhầm cửa sổ/
  rêu mái) — bản đầu v2 đặt bảng house2 cao lên mái; sửa bottomOff 173→107,
  dx −10→−4, kiểm lại bằng ảnh debug có lưới tọa độ frame.
- Màu vẫn chỉ dùng 4 màu trong palette khóa 16: gỗ tối `#3d2818`, gỗ sáng
  `#423831`, tối `#292d33`, vàng `#c9a227`. Mỗi bảng 5 màu (kèm bóng alpha).
- `data-manifest.json`: cập nhật hash 9 file đã đổi trên đĩa (gồm file Đợt B
  đang sửa dở: profile-schema/items/index/balance + client.js + 4 file
  bảng tên) — Đợt B sửa tiếp file nào thì phải đồng bộ lại manifest.

### Kiểm chứng v2

- `node --check` client.js + server.js: OK.
- Cổng 0 v2 (`GATE0-SIGNS-REPORT.json` version 2): đủ 22 bảng / 19 khung,
  tên tháp đúng "Tháp Thí Luyện", palette lock OK.
- Máy chủ local (PORT 8091, không đụng cổng 8080 của Đợt B): `/health`
  ok=true, 12.686 thực thể, `clientErrors: 0`, boot log `manifest OK
  (20 file)`, 0 lỗi.
- **Chưa kiểm:** 0 lỗi console trên URL live (cần push rồi kiểm CDP live,
  hoặc trên Chrome thật của Huy) — như các đợt trước.

### Mock v2 (Huy xem mắt)

- [mock-signs2-thap.png](sandbox://workspace/game-moi-ba-lang/public/art2/mock-signs2-thap.png) — zoom tháp, bảng "Tháp Thí Luyện" gắn dưới mái hiên, 2 cửa sổ nhỏ lộ ra.
- [mock-signs2-thanh.png](sandbox://workspace/game-moi-ba-lang/public/art2/mock-signs2-thanh.png) — toàn thành (tỉ lệ 0,7), đủ 22 bảng ăn vào kiến trúc.
- Mock v1 giữ nguyên làm hồ sơ "trước". **Chưa push.**
