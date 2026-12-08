# BÁO CÁO — Giao diện Ba Lăng thiết kế lại (08/12/2026)

Huy lệnh 10:52 ngày 08/12/2026: làm lại TẤT CẢ khung giao diện người chơi —
lấy Ý TƯỞNG từ Võ Lâm 1, thiết kế lại hoàn toàn cho cá nhân hóa Ba Lăng.
Huy bổ sung 10:55: thiết kế phải có quy luật và trật tự — viết bộ quy tắc
trước, rồi vẽ khung theo đúng bộ đó.

## 1. Bộ quy tắc thiết kế (viết trước, làm theo sau)

- `public/art2/UI-DESIGN-SYSTEM.md` v1.0: lưới 4px, thang khoảng cách 4/8/12/16,
  thứ bậc chính/phụ/nền, bảng màu khóa 16 màu art bible + màu chức năng,
  1 kiểu khung cho 1 loại (F1 panel, F2 thanh, F3 ô/nút, F4 khung mờ,
  B1 nút chính, B2 nút thường), bố cục khóa từng tọa độ, font Noto Serif,
  motif hoa đào + mái lầu.

## 2. Đã làm (local, sau cờ `?art=moi2`, mặc định TẮT — KHÔNG push)

- **Dời asset VL1 copy khỏi UI live:** `public/ui/` → `tu-lieu-tham-chieu/ui-vl1/`
  (chỉ tham chiếu, không ship). 0 tham chiếu `ui/` còn lại trong code live.
- **Font mới:** Noto Serif Regular + Bold (OFL, miễn phí, đủ tiếng Việt),
  `public/ui2/font/`. Kiểm CDP: `computedFont` = `"Noto Serif", Georgia, serif`.
- **Icon/nút vẽ mới bằng PIL** (`tools/make-balui-icons.py`): 22 sprite nút
  strip 3 khung [thường, nhấn, rê] + Market 76×40 (mái lầu + thỏi bạc) +
  motif hoa đào 5 cánh (`blossom.png` 24px / `blossom-16.png` 16px).
  Glyph nét vàng trên nền ngói-đá, theo bảng màu art bible.
- **CSS mới** (`public/index.html`): dải trên/dưới, minimap, chat, ô, nút,
  `#dlg`/`#sectPick` kiểu F1 (tiêu đề nền gỗ + hoa đào + gạch vàng), nút B1/B2.
- **Logic** (`public/client.js`): tọa độ `VL_FBTNS` theo §6 (hàng A y8, hàng B
  y48, Market 76×40), ô đồ x = 128 + n×40, ô chiêu x 500/540, màu vòng minimap
  theo art bible, biển `#305c7e`, quảng trường `#b3afac`, `ui2/btn/`.
- **Mới theo bộ quy tắc:** ô Phái (tên phái, x144) + huy hiệu ngũ hành
  (x584–648, bấm mở khung giải thích tương sinh/tương khắc theo lệnh Huy
  10:20 08/12/2026) + chữ hiệu "Ba Lăng" + hoa đào (x856–932).
- **Khung panel F1:** Nhân vật, Túi đồ, Hành trang, Võ công, Nhiệm vụ, Hảo hữu,
  Đội ngũ, Bang phái, Phòng, Tùy chỉnh, Market Ngự Cát — tất cả render trong
  `#dlg` nên cùng 1 kiểu F1 (không mỗi khung một kiểu).

## 3. Lỗi thật tìm được khi kiểm (đã sửa)

1. **Logo "Ba Lăng" đè chữ phái** (đo bằng PIL: logo 52px, phái 94px):
   phái chỉ còn tên phái (không kèm hệ — hệ ở huy hiệu), x144, 12px.
2. **9 thẻ kênh chat tràn khung 380px** (9×60=540): xếp 2 hàng 5+4, thẻ 70px
   (dài nhất "Môn phái" 50px vừa 70px).
3. **Khung chat đè lên dải dưới** (phát hiện bằng CDP 1280px: mất 3 thẻ/hàng,
   tin hệ thống bị che): `#vlChat` đáy cách đáy màn hình 93px (điện thoại 104px).

## 4. Mock xem mắt (mới, theo bộ quy tắc)

- [mock-balhud-desktop.png](sandbox://workspace/game-moi-ba-lang/public/art2/mock-balhud-desktop.png) — 1920×763
- [mock-balhud-phone.png](sandbox://workspace/game-moi-ba-lang/public/art2/mock-balhud-phone.png) — 390×844
- [mock-balhud-panel.png](sandbox://workspace/game-moi-ba-lang/public/art2/mock-balhud-panel.png) — khung Nhân vật F1
- [mock-balhud-sectpick.png](sandbox://workspace/game-moi-ba-lang/public/art2/mock-balhud-sectpick.png) — khung chọn phái F1
- Bản QA đường lưới: `/tmp/balhud-desktop-guides.png` (trục x khóa thẳng hàng).
- Mock cũ copy VL1 (`mock-vlhud-*.png`) đã lỗi thời, giữ lại làm hồ sơ, không dùng.

## 5. Kiểm chứng

- `node --check public/client.js` + `server.js`: OK.
- Cross-check: 37 ID `getElementById` — 3 ID "thiếu" (`btnVaoAi`, `vlBigMap`,
  `vlBtnDo`) đều tạo lúc chạy trong dialog, không phải lỗi.
- Tọa độ `VL_FBTNS` (17 nút) đều là bội số 4px.
- Máy chủ local: `/`, `/index.html`, `/client.js`, toàn bộ `ui2/*`,
  `/health` đều 200; `/health` ok=true, 12.686 thực thể; `ui/` cũ trả 404.
- **Trình duyệt thật (CDP, file:// để tránh LNA):** mở `?art=moi2`, chọn phái,
  bấm "Vào thành" — HUD hiện đủ: 17 nút, 9 ô, 2 ô chiêu, 9 thẻ, 4 nút minimap,
  "Thiếu Lâm" + huy hiệu "Kim", HP "100/100", font Noto Serif. 1 lỗi duy nhất:
  `WebSocket 'ws://' invalid` — do file:// không có host để nối máy chủ game,
  không phải lỗi HUD (trên URL live có host thì không có lỗi này).
- **Chưa kiểm:** 0 lỗi console trên URL live (cần push rồi kiểm lại bằng CDP
  live, hoặc trên Chrome thật của Huy). Chưa kiểm trên Chrome thật của Huy.

## 6. Còn chờ duyệt

- Mock HUD Ba Lăng mới (4 ảnh trên) — Cổng 4 mắt Huy. Chưa push.
- Lưu ý: HP lấy từ máy chủ thật; Thể lực/Nội lực hiện đầy thanh (chờ Đợt B);
  chat chỉ hiển thị local (chưa nối máy chủ); lỗi sói live (lật hướng) vẫn
  chưa sửa — việc riêng, chạm atlas đã live.
