# ART BIBLE — Game mới Ba Lăng (Giai đoạn 1, lát cắt thành) — v1.0, 08/12/2026

## Câu nhìn (1 câu)
Thành đá vuông, lầu nhiều tầng mái ngói giữa quảng trường đá, nhà mái ngói đối xứng, đào hồng rải đều — painterly, chiều sâu 3 lớp, sáng 1 hướng trên-trái + bóng, màu đá ấm, không phẳng.

## Ảnh chuẩn (khóa — xem ảnh này là đúng, không đo theo cảm tính)
1. `anh-chuan/anh-thanh-chuan.png` — **chuẩn thành** (thay demo-3): bố cục + tỉ lệ thành + bảng màu. Tường đá xám vuông có răng; 4 cổng là nhà cổng mái ngói sẫm; lầu giữa nhiều tầng mái ngói + cột gỗ + đế đá; nhà mái ngói xếp đối xứng quanh biên; đào hồng rải đều; rừng quanh thành; biển rìa đảo.
2. `anh-chuan/anh-chuan-map-quai.jpg` — **chuẩn map + quái**: 5 dải vòng (xanh → đá đen → dung nham đỏ → băng trắng → đá đen rìa) + biển; hàng quái 8 con + chiến binh giáp đá (dáng + màu quái).
3. Ảnh quái/boss V1–V8 (`imagine_media/media-generation-quai-v*-*.webp`) + map đảo 8 vòng — **neo từng vòng** (dáng + màu; tên quái/boss theo `thiet-ke-map/THIET-KE-MAP-DAO.md`). V1: Sói Xám, boss Lang Vương Đồng Cỏ (sói xám khổng lồ, mắt xanh).
4. `CHUAN-VL1.md` — chuẩn VL1: chiều sâu 3 lớp rõ; sáng có hướng + bóng tiếp đất; điểm nhấn ở giữa; màu biến thiên không phẳng; giữ dáng + chi tiết gốc ở cỡ hiển thị thật; không xoay hue; mọi bản trình kèm ảnh chụp trong game cỡ thật + ảnh tham chiếu đặt cạnh.

## Bảng màu — `public/art2/palette.json` (khóa 16 màu + 1 trong suốt)
Đo bằng PIL từ ảnh chuẩn mới (đào hồng phân đoạn pixel hồng; quảng trường/tường/mái/gỗ/rừng/biển theo vùng đúng tọa độ). Đá `#b3afac/#a6a3a0/#8b8887`; tường `#4f564b/#292d33`; ngói `#545c5f/#3c474e/#273543`; gỗ `#423831/#3d2818`; đào `#f6c6d1/#d19ba6/#bd8492`; sói `#5b5a53`; rừng `#566233`; vàng điểm `#c9a227` (kiểm lại ở style tile). Quy tắc: hue-shifting (bóng dịch hue nghiêng xanh/tím, không chỉ tối màu); ấm = tiền cảnh, lạnh = nền; ≤6–8 màu/sprite; không đen/trắng thuần; 2/3 tối. Phụ lục vòng V1–V8 trong `palette.json` (reference, đợt 2).

## 3 số khóa + số px khóa trong art bible (không đoán — suy từ hình học thế giới + ảnh chuẩn)
- **Lưới module:** ô map 768 đơn vị thế giới; **texel density 1px = 1 đơn vị thế giới theo chiều ngang** (zero mixels, mọi asset cùng tỉ lệ).
- **Gốc đặt:** chân đế = đáy giữa khung sprite = tọa độ thế giới của vật. Bóng tiếp đất vẽ riêng 1 lớp (code), không nướng vào sprite.
- **Ánh sáng duy nhất:** `LIGHT = {dx:+16, dy:+20}` — sáng từ trên-trái, bóng đổ xuống-phải; baked/painterly + bóng tiếp đất 1px; bóng dài theo chiều cao vật.
- **Ô nền đá:** tile 512×512, 4×4 viên lát 128px, mạch 10px (tỉ lệ mạch/viên ~1/13 theo ảnh chuẩn; đọc rõ ở zoom 1.2).
- **Gạch tường:** viên 64×24px, running bond (so le 32px), mỗi viên 3 tông (sáng trên-trái, giữa, tối dưới-phải), mạch vữa 3px tối.
- **Tường:** trim-sheet 512×160 (mặt trên 90 = đúng dày tường 90 đơn vị + mặt đứng 70 = chiều cao tường ở góc 3/4), lặp ngang, không kéo giãn; góc là sprite riêng 256×256.
- **Khung sprite (px = đơn vị thế giới):** nhà 320×320 (thân ~300); cổng 448×448 (nhà cổng ~420, đúng số đã chốt); tháp thí luyện 2 frame 512×512 chồng nhau (thân ~255 rộng × ~1024 cao, **80 tầng mái** + cột gỗ + đế đá + chóp vàng, Huy duyệt 80 tầng 07:24 08/12/2026 — mỗi tầng ải là 1 tầng tháp; đế đá + bậc thềm + cửa vòm vàng phát sáng giữ nguyên mẫu lầu 5 tầng cũ); tháp 256×320 (thân ~150×300); cây đào 256×256 (thân ~200×240); sói 256×256 (thân ~90 dài); boss 384×384 (thân ~170 dài, = 1,5–2× sói).
- **Y-sort (mẫu chuẩn §10.3, đã rút mẫu la bàn sai):** 1 danh sách vẽ theo điểm chân Y; tường là ô lưới xếp theo hàng, vẽ theo chân Y như mọi vật; vật cao tách làm 2 (phần dưới vào Y-sort, phần trên vẽ đè lên thực thể); cổng vào danh sách Y-sort như 1 vật.
- **Góc nhìn:** khóa 3/4 cho vật, mặt đất giữ nhìn từ trên xuống. **Chi tiết theo zoom:** zoom <0,5 bỏ mạch vữa; zoom ≥1,2 mới vẽ mạch + răng tường.
- **Map:** 32.000×32.000 (Huy lệnh 00:53 08/12/2026, ×4 so với 16.000), ranh giới 8 vòng ×2; thành giữ nguyên cỡ ở tâm (tường 7250–8750, lầu 8000,8000). Nền 8 vòng đợt 2 phải phủ hình học mới (vòng rộng gấp đôi). Chuẩn art không đổi.

## Đúng / sai
- Đúng: tường xây từng hàng gạch có mạch; sai: mảng be phẳng.
- Đúng: lầu nhiều tầng mái + cột gỗ + đế đá, có bóng; sai: hộp nâu + chóp vàng.
- Đúng: sprite có bóng tiếp đất, 1 hướng sáng, ≥3 lớp sâu; sai: dán nguyên ảnh AI, không bóng.
- Đúng: quái giữ dáng + chi tiết gốc ở cỡ thật, có bóng, cử động; sai: khối phẳng, tay/chân thừa, lơ lửng.

## Cơ chế giữ style (5 lớp, §10.2)
Style guide khóa trước → 1 hero asset duyệt → nhiều reference → chuẩn hóa (crop/size/anchor/pivot/tên/nén/alpha) → QA contact sheet + thử batch nhỏ bắt buộc. "AI giữ style bằng 1 ảnh neo" đã BÁC ở dạng mạnh — không tin khi chưa thử batch nhỏ.

## Danh mục P0 (12 asset, lát cắt)
`paving` (ô nền đá) · `wallTrim` (trim-sheet tường) · `wallCorner` (góc 90°) · `gate` (cổng) · `house` (nhà khu) · `tree` (cây đào) · `pavilion` (tháp thí luyện 80 tầng, nửa dưới) · `pavilionTop` (tháp thí luyện, nửa trên) · `tower` (tháp canh + pháo) · `wolfKey` (Sói Xám key pose) · `wolfWalk` (Sói Xám walk 8f) · `bossKey` (Lang Vương key pose) · `bossWalk` (Lang Vương walk 8f).
Atlas 2048×2048 + JSON (frame/pivot/trim), trim whitespace, tắt rotation, palette lock ≤16+1, zero mixels, registration không jitter. Sprite chỉ tĩnh KHÔNG qua cổng — quái/boss phải có key pose + walk 8f (4 pose Contact→Down→Pass→Up mirror, khung Pass bắt buộc; walk 4–8f @100–150ms; idle 2–4f @200–400ms).

## Cổng (áp cho lát cắt)
Cổng 0 từng đơn vị (định nghĩa → làm 1 cái → kiểm ở cỡ thật cạnh crop ảnh chuẩn → khóa) → Cổng 1 (6 shot đối chiếu) → Cổng 2 (đi bộ) → Cổng 3 (harness ≥95%, DAT 0, snap 0; CDP 60s 0 lỗi; md5 khớp) → Cổng 4 mắt Huy. Cổng nào rớt thì dừng ở đó, không trình lên như "xong".
