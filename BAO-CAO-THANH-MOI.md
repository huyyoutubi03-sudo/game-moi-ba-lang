# BAO-CAO-THANH-MOI.md — Demo thành Ba Lăng mới (`?thanh=moi`)

Ngày: 07/12/2026 (thi công 23:03 → 23:47). Huy duyệt mắt ảnh phác thảo 23:02
ngày 07/12/2026 ("ổn đó") — cho dựng demo thành thật trong game theo hướng đã
sửa. Tổng hợp thiết kế: `co-van-thanh-ba-lang-moi/TONG-HOP-THANH-BA-LANG-MOI.md`
(gồm bổ sung 22:37 / 22:41 / 22:48 / 23:02).

## Link demo

- **Mới: https://game-moi-ba-lang.onrender.com/?thanh=moi**
- Cũ (giữ nguyên để so sánh): `?tuong=bienkinh`, `?tuong=votam`
- Render Free (Singapore); lần mở đầu sau lúc nghỉ có thể chậm ~50 giây.
- Live HEAD: `446acdab577d` (đối chiếu md5 `client.js` / `map.json` /
  `index.html` khớp local; `server.js` chứng minh bằng tele thật qua CDP).

## Demo gồm những gì

- **Tường đá xám hình chữ nhật**, 4 cổng vuông giống hệt nhau (ô 420×420, ảnh
  cổng nhà thật `o/182.png` vẽ vuông 161×161), đường đá qua cổng.
- **Tháp canh san sát + pháo hạng nặng (Huy bổ sung 23:26 ngày 07/12/2026)**:
  16 tháp dọc tường (4 tháp góc 220 + 12 tháp tường 140: Bắc/Nam 4 tháp mỗi
  phía, Đông/Tây 2 tháp mỗi phía), trên MỖI tháp 1 pháo hạng nặng vẽ bằng
  hình khối đơn giản (nòng kim loại tối + 2 bánh xe), nòng chĩa ra ngoài —
  kiểu sẵn sàng chiến đấu. Vị trí tháp đã kiểm bằng tính toán: không tháp
  nào đè nhau, không tháp nào đè cổng. Không art mới, không dán ảnh.
- **12 nhà khu có biển hiệu** (mặt tiền dùng lại `o/182.png`, phân biệt bằng
  biển hiệu gỗ + vị trí), bấm vào mở đối thoại (tên khu + mô tả):
  6 lõi — Nhà nhiệm vụ (Lão Trương), Nhà Tống Kim, Khu mua bán, Nhà lôi đài,
  Nhà bang phái, Nhà bang hội; 6 khu gốc — Thợ rèn, Ngô thần y, Dã Tẩu,
  Sân tập, Vườn đào, Tửu lâu. Lễ quan mặc định KHÔNG làm đợt này (chưa đủ
  chỗ đẹp — chờ duyệt vị trí).
- **Shop Ngự Cát** ngoài cổng tây (6600,8000), trên trục cổng: bán vật phẩm,
  Tiêu Kíp Tán **50.000 lượng/cái (−1 điểm PK)**; tên đỏ mua được ở đây.
  (4 cây đè lên vị trí shop — shop vẽ đè lên, cây chỉ còn quanh shop như
  shop ven đường có cây, chấp nhận được.)
- **Giữa thành: quảng trường đá rộng + lầu lớn làm điểm nhấn (KHÔNG hồ nước
  — Huy không thích nước trong thành).** Quảng trường 7400–8600 × 7550–8450
  (phủ kín ao cũ), lát đá viên nhỏ 34×26 + viền đá + mảng tone lớn + vòng
  tròn đồng tâm quanh lầu; lầu vẽ dạng tháp lớn (cùng ngôn ngữ tháp góc,
  to ~1,5 lần) + chóp vàng + biển hiệu "Lầu Ba Lăng". Nền trong thành lát
  gạch hết; vườn đào giữ làm vườn cây.
- **Đảo lớn:** thành giữa đảo, rừng bao quanh, biển ở rìa đảo (tiles nước
  map53 ở rìa — đã có sẵn trong art, không code thêm); **8 vòng chữ nhật
  đồng tâm** ngoài thành, mỗi vòng 1 tầng quái (V1 1–125 … V8 876–999),
  ranh giới vẽ đường mỏng nhạt + nhãn "Vòng k · quái a–b"; tên khu theo
  vòng khi di chuyển.
- **Xa phu ở 4 cổng:** bấm mở danh sách **20 bậc quái 50 cấp** (1–49 …
  950–999); cấp demo = 1 nên chỉ bậc 1–49 và 50–99 mở được, 18 bậc còn lại
  khóa; chọn bậc trong luật (đi xa nhất hơn 1 bậc) thì **tele tới tọa độ
  ngẫu nhiên trong bãi quái bậc đó** (đã kiểm thật — xem dưới).
- Chỉ dùng art đã có trong repo (`public/map37` + `public/map53`); không art
  mới, không tốn phí; không đổi đặc tả P1 khác; HUD tối giản, bảng kỹ thuật
  ẩn mặc định (F9/nút Đo).

## Số đo

### Harness `tools/measure-run.js` — 120 s, local (cổng nghiệm thu GĐ-0)

- **Cổng: ĐẠT** — nối khóa 100% (1/1 bước lớn nối được), DAT 0, snap 0
  (quần thể player+bot). Rows 460.404 (rowsGate 226.548); server
  snapsReceived 2381, tickGaps 0, wsErrors 0.
- Kết quả đầy đủ: `tools/ket-qua-gd0.json`.

### CDP `tools/cdp-probe-thanh-moi.js` — URL Render công khai `?thanh=moi`

- **Tương tác: 30/30 ĐẠT, 0 lỗi console** (lượt chạy cuối, 30 s lấy FPS +
  tương tác). FPS headless (SwiftShader) 13,6–14,2, ổn định; `err: 0`.
- Pixel: xanh fallback 0%, 593 màu khác nhau (tiles + vật vẽ đầy đủ).
- Resource: 487 fetch ảnh / 487 URL khác nhau, **fetch lặp nhiều nhất 1,
  0 URL lặp, 0 pending** — không fetch lặp, cache LRU cap 1500 giữ nguyên.
- Số đo cổng TRƯỚC tele: nối 100%, DAT 0, snap người chơi 0.
- Tele thật: chọn bậc 50–99 ở Xa phu cổng tây → người chơi tới
  (8027,9582), trong Vòng 1 (6042–9958 × 6362–9638), ngoài thành — ĐẠT.
  (Lượt chạy trước: (6218,6930), cũng ĐẠT.)
- Sau tele snap người chơi = 1 — đúng +1 dự kiến do bước nhảy tele có chủ
  đích (server `seg++` để client không nội suy xuyên điểm nhảy); đã lấy số
  cổng TRƯỚC khi bấm tele nên không ảnh hưởng cổng.
- Kết quả đầy đủ: `tools/ket-qua-cdp-thanh-moi.json`.

### Kiểm hồi quy demo cũ `?tuong=bienkinh` (15 s, sau khi đẩy bản mới)

- 0 lỗi console, FPS 15,8–17, xanh fallback 0%, 1308 màu khác nhau,
  461 fetch / 461 URL, fetch lặp nhiều nhất 1, nối 100%, DAT 0.
- Kết quả: `tools/ket-qua-cdp-thanh-moi-bienkinh-recheck.json`.
- `?tuong=votam` chưa chạy lại lượt này (đường code không đụng tới — nhánh
  mới chỉ chạy khi `?thanh=moi`; sẽ chạy lại khi có đợt kiểm sau).

## Ảnh chụp (giữ local, không đẩy lên GitHub — file nhị phân)

- `tools/ket-qua-cdp-thanh-moi-thanh.png` — quảng trường + lầu, camera tâm
  thành (8000,8000).
- `tools/ket-qua-cdp-thanh-moi-tuong-bac.png` — tường bắc + tháp canh san
  sát + pháo chĩa ra ngoài + cổng bắc.
- `tools/ket-qua-cdp-thanh-moi-tele.png` — điểm đến sau tele (Vòng 1, rừng).

Tự xem ảnh đánh giá như đang chơi game (đối chiếu chuẩn CHUAN-VL1 + ảnh
phác thảo 3 đã duyệt): tháp + pháo đọc được là sẵn sàng chiến đấu; lầu đọc
được là điểm nhấn giữa sân; nhà khu + biển hiệu rõ; rừng Vòng 1 đẹp (cây
VL1 thật, có bóng tiếp đất). Điểm yếu còn lại (ghi rõ, chưa sửa): quảng
trường vẫn là mảng gạch be lớn khi lấp đầy khung hình — vòng tròn quanh lầu
đã đỡ nhưng còn phẳng; đường đá qua cổng bắc đọc như khối gạch be lớn ở một
số góc (mẫu đá khổ lớn).

## Những gì đã sửa trong lúc thi công (ghi thật, không giấu)

1. **Lượt CDP đầu: 19/25 kiểm tương tác RỚT** — lỗi ở probe, không phải
   game: camera cứ cuốn về người chơi mỗi frame nên `goto()` của probe
   không giữ được khung hình, bấm trượt khỏi nhà. Sửa bằng cờ `camLock`
   (chỉ hook đo CDP dùng; người chơi thật không ảnh hưởng — camera vẫn theo
   người chơi như cũ). Chạy lại: 30/30 ĐẠT.
2. **Lầu vẽ lại 2 lần:** v1 khối vuông lồng nhau đọc như bia bắn phẳng →
   v2 ảnh nhà `o/182` phóng lớn đọc như mái nhà khổng lồ sai tỉ lệ → v3
   (hiện tại) tháp lớn cùng ngôn ngữ tháp góc + chóp vàng + biển hiệu.
3. **Quảng trường:** v1 mảng đá phẳng đọc như tường → thêm viền đá + mảng
   tone → viên đá nhỏ hơn (34×26) + tone mạnh hơn + vòng tròn đồng tâm
   quanh lầu (hiện tại).
4. Bậc quái 19 sửa từ 951–999 thành **950–999** (đúng luật Huy chốt:
   1–49, 50–99, …, 950–999).
5. Server local + proxy-egress đã chết lúc bắt đầu (VM thay mới) — đã khởi
   động lại; log: `tools/server-local.log`, `tools/proxy-local.log`.

## Giới hạn còn lại (chưa làm — không bịa là có)

- Nhân vật/bot/quái vẫn là hình khối tạm; đi xuyên tường (chưa có va chạm);
  chưa có đánh nhau.
- Cấp demo Xa phu cố định = 1 (GĐ-0 chưa có cấp thật); mua bán ở Ngự Cát
  mới chỉ hiện giá (chưa mua thật); đối thoại các nhà mới chỉ tên + mô tả
  (chưa có nhiệm vụ / báo danh / đổi thưởng thật).
- Chưa chốt (điểm Huy quyết kèm mặc định trong tổng hợp): giờ ra boss cụ
  thể, định nghĩa "boss cuối", giới hạn party săn boss; vị trí shop Ngự Cát
  (mặc định ngoài cổng tây, chờ Huy chốt); Lễ quan có làm hay không.
- Không tự nhận đã qua cổng mắt Huy — ảnh trên chỉ là bằng chứng để Huy
  xem mắt.

## Commit (repo `huyyoutubi03-sudo/game-moi-ba-lang`, nhánh `main`)

- `c6c325d9` — Demo thành mới (`client.js`, `index.html`, `map.json`,
  `server.js`, `tools/build-thanh-moi.py`, `tools/cdp-probe-thanh-moi.js`).
- `cf7dd8bf` — `camLock` cho probe; quảng trường viền + mảng tone; lầu v2.
- `1345610b` — Quảng trường viên đá nhỏ hơn + tone mạnh hơn; probe chụp
  ảnh chính ở tâm thành.
- `446acdab` — **Tháp canh san sát + pháo hạng nặng (Huy 23:26)**; lầu v3
  tháp lớn + chóp vàng; sân thêm vòng tròn quanh lầu.
- Sync record `game-moi-ba-lang.muse-github-snapshot-sync.json` đã cập nhật
  đủ (previous = HEAD thực tế từng bước, lấy qua GitHub API).

## Việc riêng chưa làm trong đợt này (để parent điều phối)

- Huy lệnh 23:27 ngày 07/12/2026: **lập bảng điều khiển quản trị nối thẳng
  máy chủ game** để Muse điều khiển quái/bot/người chơi lúc chạy, không sửa
  code (thiết kế trong `game-moi-ba-lang/BANG-DIEU-KHIEN-QUAN-TRI.md`, làm
  chung đợt map cơ bản). Đây là việc khác với demo thành — chưa thi công
  trong báo cáo này.
