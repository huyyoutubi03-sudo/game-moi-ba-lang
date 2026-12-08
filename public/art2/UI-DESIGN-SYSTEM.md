# UI DESIGN SYSTEM — Giao diện Ba Lăng v1.0 (08/12/2026)

> Huy lệnh 10:55 ngày 08/12/2026: thiết kế phải có quy luật và trật tự.
> Lấy Ý TƯỞNG bố cục từ Võ Lâm 1 (dải trên, dải dưới, minimap, chat, nút
> chức năng, khung panel) nhưng THIẾT KẾ LẠI HOÀN TOÀN theo phong cách Ba Lăng,
> cá nhân hóa — KHÔNG copy asset/khung/font VL1. Mọi khung làm theo đúng bộ
> quy tắc này; khung nào lệch thì sửa, không trình như "xong".

## 0. Nguyên tắc (đọc trước khi vẽ bất kỳ khung nào)

1. **Một loại — một kiểu.** Mỗi loại khung/chữ/nút chỉ có ĐÚNG 1 kiểu (xem §5).
   Không mỗi khung một kiểu, không ngoại lệ "cho đẹp".
2. **Lưới trước, vẽ sau.** Mọi tọa độ/kích thước là bội số của 4px (đơn vị lưới
   `u = 4px`), căn theo lưới chung (§1). Không đặt số lẻ, không căn bằng mắt.
3. **Khoảng cách theo thang, không theo cảm tính** (§2).
4. **Thứ bậc thị giác rõ ràng** (§3): chính to/đậm/vàng sáng — phụ nhỏ/mờ/đá.
5. **Màu khóa từ art bible, không thêm màu mới** (§4). Màu chức năng
   (HP đỏ, MP lam, EXP vàng) giữ nguyên ý nghĩa, nhưng sắc độ theo palette.
6. **Ánh sáng 1 hướng** (art bible): trên-trái sáng, dưới-phải bóng —
   mọi khung/nút/ô đều sáng mép trên + trái, tối mép dưới + phải.

## 1. Lưới căn chỉnh chung

- **Khung ảo:** 1024×768 (giữ ý tưởng VL1). Dải trên/dưới rộng 1024, căn giữa
  màn hình, scale `min(1, vw/1024)` trên máy tính.
- **Đơn vị lưới:** `u = 4px`. Mọi x/y/w/h là bội số của 4.
- **Lề ngoài:** 8px (2u) từ mép khung tới cụm đầu tiên; 8px giữa các cụm.
- **Trục căn:** dải trên + dải dưới cùng trục dọc giữa màn hình; minimap dán
  góc phải trên; chat dán góc trái dưới — 4 góc này KHÔNG đổi vị trí.
- **Điện thoại (<700px):** cùng lưới 4px, dải trên 46px (2 hàng), dải dưới
  3 hàng, nút 28px, ô 30px, khoảng cách 4px. Ô Ngự Cát ghim phải dải dưới
  (76×40, top 4 right 4), 2 hàng đầu thu hẹp `calc(100% - 88px)` — luôn
  hiện, không cuộn theo hàng nút (Huy lệnh 11:38 08/12/2026).

## 2. Thang khoảng cách (chỉ dùng các số này)

| Mức | px | Dùng cho |
|-----|----|----------|
| xs | 4 | khe trong nhóm (ô–ô, nút–nút, chữ–viền) |
| s | 8 | khe giữa nhóm nhỏ, lề trong khung, lề ngoài |
| m | 12 | khe giữa cụm |
| l | 16 | lề trong panel, khe giữa khu vực |
| xl | 24 | khe giữa hàng lớn (dải trên–nội dung) |
| 2xl | 32 | chỉ dùng cho chiều cao hàng dải dưới |

- Khoảng cách trong 1 nhóm: **4px**. Giữa 2 nhóm cùng hàng: **8px hoặc 12px**.
- Không dùng 2, 3, 5, 6, 7, 10, 20, 30px làm khoảng cách.

## 3. Thứ bậc thị giác (chính / phụ / nền)

| Bậc | Thành phần | Cỡ/chữ | Màu |
|-----|-----------|--------|-----|
| **Chính** | HP, ảnh đại diện, ô chiêu T/P, nút hành động chính (Vào thành, Đóng) | 13–16px, đậm | vàng sáng `#e3c15a`, chữ trắng |
| **Phụ** | Thể lực/Nội lực/Kinh nghiệm, cấp, ô đồ, nút chức năng | 12–13px | đá sáng `#b3afac`, vàng điểm `#c9a227` |
| **Nền** | Hạng, tên bãi, tọa độ, thẻ kênh chat, chú thích | 11–12px | đá giữa `#a6a3a0`, mờ |

- Tiêu đề panel: 16px đậm, vàng sáng, có hoa đào 16px bên trái.
- Chữ trong game: **Noto Serif** (OFL, miễn phí, đủ tiếng Việt) — xem §4.
- Không dùng quá 3 cỡ chữ trên cùng 1 khung.

## 4. Bảng màu khóa (từ `public/art2/palette.json` — không thêm màu)

| Vai trò | Hex | Dùng cho |
|---------|-----|----------|
| Vàng sáng (chữ chính, nhấn) | `#e3c15a` | tiêu đề, chữ vàng, glyph hover |
| Vàng điểm (viền, accent) | `#c9a227` | viền khung, viền nút, chóp |
| Vàng tối | `#a8871f` | viền khi nhấn, chữ mờ vàng |
| Đá sáng | `#b3afac` | chữ phụ sáng, mặt đá sáng |
| Đá giữa | `#a6a3a0` | chữ phụ, mặt đá |
| Đá tối | `#8b8887` | nền tối, mạch vữa |
| Ngói sáng | `#545c5f` | mặt nút sáng, mép sáng |
| Ngói giữa | `#3c474e` | nền nút, nền panel |
| Ngói tối | `#273543` | nền sâu, viền trong |
| Gần-đen | `#292d33` | nền tối nhất, bóng sâu |
| Gỗ giữa | `#423831` | thanh tiêu đề panel, biển hiệu |
| Gỗ tối | `#3d2818` | bóng gỗ |
| Đào sáng | `#f6c6d1` | hoa đào, tin hệ thống |
| Đào giữa | `#d19ba6` | cánh hoa |
| Đào tối | `#bd8492` | cánh hoa bóng |
| Rêu tối | `#4f564b` | viền ô, lá tối |
| Rừng | `#566233` | lá, cỏ |
| Biển | `#305c7e` | nền minimap (biển) |
| **Màu chức năng** (giữ ý nghĩa, sắc theo palette) | | |
| Sinh lực HP | `#c25a48` → `#8e3a2c` | fill thanh HP |
| Nội lực MP | `#5a7fb0` → `#3a5a86` | fill thanh MP |
| Thể lực | `#6fae62` → `#4a7a42` | fill thanh Thể lực |
| Kinh nghiệm | `#d8b23a` → `#a8871f` | fill thanh EXP |
| Nguy hiểm (PK) | `#d06048` | glyph PK |
| Chữ chat | `#f2e6c4` (giấy) | chữ chat trên nền tối |
| Chữ hệ thống | `#f6c6d1` (đào) | tin hệ thống |

- Nền panel/khung: gradient ngói `#3c474e → #273543` (tối dần xuống-phải).
- Nền dải: gradient đá-ngói `#2b3138 → #1f2429` + vân gạch ngang mờ mỗi 8px.
- Không đen/trắng thuần. Không thêm màu ngoài bảng này.

## 5. Kiểu khung — 1 loại 1 kiểu (khóa)

### F1 — Khung panel / đối thoại (`#dlg`, `#sectPick`, panel lớn)
- Nền: gradient ngói `#3c474e → #273543`, vân gạch ngang mờ 8px.
- Viền: ngoài 1px vàng `#c9a227` + trong 2px ngói tối `#273543`.
- Góc: vuông, bo 8px. Bóng: `0 4px 16px rgba(0,0,0,.5)`.
- Tiêu đề: nền gỗ `#423831`, chữ 16px đậm vàng sáng, hoa đào 16px bên trái,
  gạch vàng 2px dưới tiêu đề. Lề trong 16px, khe tiêu đề–nội dung 12px.
- Nút trong panel: kiểu B2 (xem dưới), cao 28px.

### F2 — Thanh (HP/MP/Thể lực/EXP)
- Khung: rãnh khắc đá — nền `#1c2126`, viền 1px vàng mờ `rgba(201,162,39,.6)`,
  bo 6px, bóng trong `inset 0 2px 4px rgba(0,0,0,.7)`.
- Fill: gradient dọc màu chức năng (§4), sáng trên → tối dưới, bo 5px.
- Chữ trên thanh: 11px trắng, bóng đen 4 hướng, căn giữa.
- Cỡ: dải trên 120×14px; điện thoại 12px cao.

### F3 — Ô / nút tile (ô đồ, ô chiêu, nút chức năng, nút minimap)
- Nền: gradient ngói `#545c5f → #273543` (sáng trên-trái → tối dưới-phải).
- Viền: 1px vàng mờ, bo 3px; mép trên/trái sáng 1px, mép dưới/phải tối 1px.
- Glyph: nét vàng nhạt `#e8c84a`, 2px, 1 glyph/khung, căn giữa.
- Rê chuột: nền sáng hơn + viền vàng sáng `#e8c84a` + glyph `#f6e0a0`.
- Nhấn: nền tối hơn + glyph vàng điểm `#c9a227`, glyph lún 1px.
- Cỡ: ô đồ/chiêu **36×36**, nút chức năng **28×28**, nút minimap **14×14**,
  ô Ngự Cát **76×40** (ô riêng cố định, luôn hiện, viền vàng 2px đặc —
  Huy lệnh 11:38 08/12/2026, như nút Bảo Vật VL1). Phím tắt góc trên-phải 11px (số lam nhạt, chữ T/P vàng).
- Ô trống: nền rãnh tối `#232120` + viền rêu `#4f564b` (không glyph).

### F4 — Khung nổi mờ (chat, minimap, tên bãi)
- Nền: `rgba(20,26,32,.78)` (ngói tối trong suốt), không viền dày.
- Viền: 1px vàng mờ hoặc không viền (chat: không viền, nền gradient mờ ngang).
- Minimap: viền 2px ngói tối + góc vàng 1px; biển `#305c7e`; vành vòng theo
  màu vòng art bible (§6); chấm người chơi trắng + vòng vàng.
- Chữ: giấy `#f2e6c4` (chat), đào `#f6c6d1` (hệ thống), thẻ kênh: chọn vàng
  sáng, chưa chọn đá giữa.

### B1 — Nút hành động chính (Vào thành, Đóng, Xác nhận)
- Cao 32px, lề 16px hai bên, nền gỗ `#423831` → ngói tối, viền 1px vàng
  `#c9a227`, chữ 14px đậm vàng sáng, bo 6px.

### B2 — Nút thường trong panel
- Cao 28px, nền ngói giữa `#3c474e`, viền 1px vàng mờ, chữ 13px giấy
  `#f2e6c4`, bo 6px. Rê chuột: nền sáng + viền vàng sáng.

## 6. Bố cục khóa (tọa độ theo lưới 4px, khung ảo 1024×768)

### Dải trên — 1024×24, y 0
| Thành phần | x | w | Ghi chú |
|------------|---|---|---------|
| Ảnh đại diện | 6 | 46×46 | tràn xuống dưới dải 11px, viền vàng 2px + ngói trong 2px |
| Logo "Ba Lăng" | 64 | ~52 | 13px đậm vàng sáng + hoa đào 16px |
| Phái | 144 | 96 | 12px đá sáng (tên phái; hệ ở huy hiệu ngũ hành dải dưới) |
| Cấp | 244 | 64 | 12px trắng, căn giữa |
| Thanh Thể lực | 316 | 120×14 | F2 |
| Thanh Sinh lực | 444 | 120×14 | F2 |
| Thanh Nội lực | 572 | 120×14 | F2 |
| Thanh Kinh nghiệm | 700 | 120×14 | F2 |
| Hạng | 836 | 56 | 12px trắng, căn giữa |
- Khe thanh–thanh: 8px. Khe EXP–Hạng: 16px.

### Dải dưới — 1024×93, y 675 (khung ảo) / bottom:0
- Nền: đá-ngói (§4) + vân gạch ngang mờ 8px + viền trên vàng 2px.
- **Hàng A (y 8–44):** ô chat gõ (x 128–488) · ô chiêu T/P (x 500, 540;
  36×36) · huy hiệu ngũ hành (x 584–648; 64×32, chữ hệ phái, F3) · nút chức
  năng hàng trên (x 656–844; 28×28, khe 4) · chữ hiệu "Ba Lăng" + hoa đào
  (x 856–932) · **ô Ngự Cát riêng cố định, luôn hiện** (x 940–1016; 76×40,
  y 8–48; không nằm trong 16 nút chức năng, bấm mở shop mọi lúc — Huy lệnh
  11:38 08/12/2026).
- **Hàng B (y 48–84):** 9 ô đồ (x 128 + n×40; 36×36, khe 4) · nút chức
  năng hàng dưới (x 700–1016; 28×28, khe 4, căn phải). Khoảng trống giữa
  cụm ô đồ và cụm nút chức năng là **mặt đá** — không lấp trang trí,
  không đặt thêm nút (quy tắc, không phải thiếu sót).
- Ô chat gõ: nút kênh 24px + khe 4 + ô nhập 284px + khe 4 + mặt cười 20px
  + khe 4 + gửi 20px. Ô nhập: rãnh tối `#232120`, viền vàng mờ, chữ giấy.
- Khe hàng A–hàng B: 4px (y 44→48). Lề dưới 8px (y 84→92).

### Minimap — góc phải trên
- Khung 128×128 + tên bãi (trên, phải) + tọa độ (dưới, giữa) + 4 nút 14px
  (dưới, khe 4). Tổng cao 146px.
- Màu vòng (art bible `palette.json` reference.rings — tông giữa):
  V1 `#8d865c`, V2 `#607273`, V3 `#bab7ae`, V4 `#364d4b`, V5 `#4b4b45`,
  V6 `#9d5f4b`, V7 `#96adbf`, V8 `#312f37`; quảng trường `#b3afac`.

### Khung chat — góc trái dưới, 380×190, đáy cách đáy màn hình 93px
- Nằm TRÊN dải dưới, không đè lên dải (kiểm CDP 1280px: bottom:0 làm thẻ
  kênh/tin hệ thống chui dưới dải dưới, mất 3 thẻ/hàng).
- Danh sách 380×104 (y 0–104) · thẻ kênh 2 hàng y 104–132 (5+4 thẻ × 70px,
  dài nhất "Môn phái" 50px vừa 70px) · tin hệ thống y 136–178. Chữ 13px,
  dòng 15px. Nền F4.

### Khung panel — giữa màn hình
- `#dlg`: 420px, lề trong 16px. `#sectPick`: 520px, lề trong 16px.
- Nút phái: cao 32px, khe 4px, chọn: nền gỗ + viền vàng sáng.

## 7. Font

- **Noto Serif** (OFL, miễn phí, đủ tiếng Việt) — `public/ui2/font/`:
  `noto-serif-regular.ttf` (13px thân), `noto-serif-bold.ttf` (tiêu đề).
- Thang chữ: 11px (phím tắt, chú thích) · 12px (phụ) · 13px (thân) ·
  14px (nút chính, thân panel) · 16px (tiêu đề panel).
- Không dùng font khác trong HUD. Chữ trên thanh: 11px trắng + bóng đen.

## 8. Motif riêng Ba Lăng (không lấy từ VL1)

- **Hoa đào 5 cánh** (`public/ui2/blossom.png` 24px / `blossom-16.png` 16px):
  cánh đào sáng `#f6c6d1`, viền đào tối `#bd8492`, nhụy vàng `#c9a227`.
  Dùng ở: logo, tiêu đề panel, chữ hiệu dải dưới. Không dùng ở nút nhỏ.
- **Mái lầu 2 tầng + thỏi bạc + chữ Ngự/Cát** trên ô Ngự Cát — dấu riêng
  shop; sprite `ui2/btn/ngucat.png` vẽ bằng `tools/make-ngucat-icon.py`.
- **Chấm ngũ hành**: chữ hệ phái (Kim/Mộc/Thủy/Hỏa/Thổ) đi kèm tên phái,
  không tô màu riêng theo hệ (màu hệ chỉ dùng trong FX chiêu, không dùng
  trong khung UI).

## 9. Đúng / sai (kiểm bằng mắt)

- Đúng: hàng/cột thẳng theo lưới 4px, khe đều trong nhóm, cụm cách nhau
  8/12px, 1 kiểu khung cho 1 loại, vàng chỉ dùng cho nhấn/viền.
- Sai: mỗi khung một kiểu viền/màu; khe chỗ 2px chỗ 10px; chữ 4–5 cỡ trong
  1 khung; vàng phủ khắp màn hình; copy sprite/khung/font VL1.
- Mock xem mắt phải chụp đủ 2 cỡ (máy tính + điện thoại), khung HUD hiện
  đủ 4 góc + 2 dải, không che nhân vật/tháp giữa màn hình.

## 10. Hồ sơ

- Quy tắc này: `public/art2/UI-DESIGN-SYSTEM.md` (file này).
- Icon/nút/motif: `public/ui2/btn/*.png`, `public/ui2/blossom*.png` —
  vẽ bằng `tools/make-balui-icons.py` (PIL, theo §4–§5).
- Font: `public/ui2/font/noto-serif-*.ttf` (OFL).
- Tư liệu VL1 cũ (chỉ tham chiếu, KHÔNG ship): `tu-lieu-tham-chieu/ui-vl1/`.
- CSS thực thi: `public/index.html` (khối `#vlHud`, `#dlg`, `#sectPick`).
- Logic: `public/client.js` (khối HUD, `VL_FBTNS`, `VL_RING_COLORS`).
- Mock: `tools/make-balhud-mock.py` → `public/art2/mock-balhud-*.png`.
