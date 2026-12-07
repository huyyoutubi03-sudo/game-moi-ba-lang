# Thiết kế map đảo Ba Lăng — 8 vòng, quái + boss từng vòng

Huy lệnh 23:09 ngày 07/12/2026: xong thành rồi tới map; tự do thiết kế map sao cho hợp lý, hài hòa; vừa làm map thì phân bố luôn quái từng map; thiết kế quái từng map, ảnh demo trước; cả boss nữa.
Luật nền đã chốt: đảo lớn, thành kiên cố giữa đảo, 8 vòng chữ nhật đồng tâm (ảnh Huy gửi 22:37, đếm được 8 vòng), mỗi vòng 1 tầng quái, rừng bao quanh, biển ở rìa đảo, không nước trong thành; cấp tối đa 999; Xa phu 4 cổng, 20 bậc 50 cấp, đi vượt tối đa 1 bậc, tele ngẫu nhiên; boss ra tọa độ ngẫu nhiên + giờ cố định; boss cuối thưởng đồ ngẫu nhiên (party: đòn kết liễu, tất cả thành viên mỗi người 1 món).
Kế hoạch 12 phần giữ: mỗi vòng 8 loại quái, 480 điểm spawn/vòng (map 32k), leash 300; boss 64 con (mỗi vòng 8: 5 thấp + 2 trung + 1 cao); quái thường không rớt đồ, đồ chỉ từ boss/nhiệm vụ/shop đồ trắng.

## Cỡ map 32.000×32.000 (Huy lệnh 00:53 ngày 08/12/2026: map phải to gấp 4 lần)

- Map 16.000×16.000 → **32.000×32.000** (mỗi cạnh ×2, diện tích ×4), tâm **(16000,16000)**.
- Thành giữ nguyên cỡ (2189×1460) ở tâm: rect x[14905,17094] y[15270,16729].
- Ranh giới 8 vòng ×2 theo bề rộng (mỗi vòng rộng gấp đôi, diện tích vành ×4); cấp từng vòng giữ nguyên.
- Số quái mỗi vòng ×4 để giữ mật độ: **480/vòng, tổng 3840 quái** (mật độ chuẩn = mật độ V1).
- Boss giữ **64 con (8/vòng)**, không tăng số boss.
- Tổng thực thể: 3840 quái + 64 boss + 30 bot = 3934 (+ người chơi).

| Vòng | Vành ngoài (rect) | Cấp |
|---|---|---|
| V1 | x[12085,19915] y[12723,19277] | 1–125 |
| V2 | x[10358,21642] y[10906,21094] | 126–250 |
| V3 | x[8632,23368] y[9088,22912] | 251–375 |
| V4 | x[6906,25094] y[7270,24730] | 376–500 |
| V5 | x[5179,26821] y[5453,26547] | 501–625 |
| V6 | x[3453,28547] y[3635,28365] | 626–750 |
| V7 | x[1726,30274] y[1818,30182] | 751–875 |
| V8 | x[0,32000] y[0,32000] | 876–999 |

## Chia cấp 8 vòng (mỗi vòng ~125 cấp)

| Vòng | Cấp | Tên | Địa hình |
|---|---|---|---|
| V1 | 1–125 | Đồng Cỏ Xanh | Thảo nguyên xanh, cỏ cao, nắng nhẹ |
| V2 | 126–250 | Rừng Sương Mù | Rừng rậm, sương mù, ẩm ướt |
| V3 | 251–375 | Đồi Đá Xám | Đồi đá xám, khô, gió |
| V4 | 376–500 | Núi Đá Đen | Núi đá đen, hẻm vực, tối |
| V5 | 501–625 | Rừng Độc | Rừng độc, nấm phát sáng, cây độc, không nước |
| V6 | 626–750 | Hoang Mạc Lửa | Sa mạc lửa, dung nham, khói |
| V7 | 751–875 | Băng Nguyên | Đồng băng trắng, tuyết, lạnh |
| V8 | 876–999 | Vực Hắc Ám | Vực tối đen, lửa ma, xương khô |

Càng xa thành càng tối, càng nguy hiểm, quái càng dữ — đúng ý Huy "hung thú từ nhỏ tới lớn".

## V1 — Đồng Cỏ Xanh (1–125)

Quái (8): Sói Xám, Heo Rừng, Rắn Lục, Ong Vàng, Cáo Đỏ, Gấu Nhỏ, Chim Ưng, Dê Sừng Cong.
Boss (8): thấp — Sói Đầu Đàn, Heo Vương Rừng, Rắn Chúa, Ong Chúa, Cáo Tinh; trung — Ưng Vương, Gấu Vương; cao — **Lang Vương Đồng Cỏ** (sói xám khổng lồ, mắt xanh).
Dấu nhận biết: cỏ xanh + sói xám.

## V2 — Rừng Sương Mù (126–250)

Quái (8): Sói Sương, Nhện Đen, Hổ Vằn, Báo Đốm, Rắn Hổ Mang, Quạ Đen, Cây Khô Tinh, Sên Lớn.
Boss (8): thấp — Nhện Chúa, Quạ Vương, Rắn Hổ Chúa, Báo Đầu Đàn, Sên Vương; trung — Hổ Vằn Vương, Cây Tinh Cổ; cao — **Hổ Vương Sương Mù** (hổ vằn khổng lồ trong sương).
Dấu nhận biết: sương mù + hổ vằn.

## V3 — Đồi Đá Xám (251–375)

Quái (8): Sói Đá, Bò Cạp Đá, Rắn Đá, Dơi Đá, Gấu Đá, Thạch Nhân Nhỏ, Kền Kền Đá, Thằn Lằn Đá.
Boss (8): thấp — Bò Cạp Đá Vương, Dơi Đá Vương, Rắn Đá Vương, Sói Đá Đầu Đàn, Kền Kền Vương; trung — Gấu Đá Vương, Thạch Nhân Vương; cao — **Thạch Vương Đồi Đá** (người đá khổng lồ).
Dấu nhận biết: đá xám + người đá.

## V4 — Núi Đá Đen (376–500)

Quái (8): Hắc Báo, Sói Đen, Rắn Đen, Dơi Đen, Quỷ Đá Nhỏ, Ma Trơi, Kền Kền Đen, Nhện Đen Lớn.
Boss (8): thấp — Hắc Báo Vương, Sói Đen Đầu Đàn, Dơi Đen Vương, Nhện Đen Vương, Ma Trơi Vương; trung — Quỷ Đá Vương, Rắn Đen Vương; cao — **Hắc Thạch Ma Vương** (quỷ đá đen khổng lồ).
Dấu nhận biết: đá đen + ma trơi xanh.

## V5 — Rừng Độc (501–625)

Đổi từ Đầm Lầy Độc sang Rừng Độc ngày 07/12/2026 (Huy không thích nước — bỏ nước khỏi V5).
Quái (8): Cóc Độc, Rắn Độc, Nhện Độc, Bò Cạp Độc, Sên Độc, Muỗi Độc, Nấm Độc Tinh, Cây Độc Tinh.
Boss (8): thấp — Cóc Độc Vương, Muỗi Độc Vương, Sên Độc Vương, Nấm Độc Vương, Cây Độc Vương; trung — Bò Cạp Độc Vương, Rắn Độc Vương; cao — **Độc Vương Rừng Độc** (cóc độc khổng lồ đội vương miện nấm, da tím xanh).
Dấu nhận biết: nấm độc phát sáng + cây độc, không nước. **Tứ Hung 1.**

## V6 — Hoang Mạc Lửa (626–750)

Quái (8): Hỏa Hồ, Hỏa Xà, Hỏa Báo, Hỏa Nhân, Dung Nham Tinh, Bò Cạp Lửa, Dơi Lửa, Sói Lửa.
Boss (8): thấp — Hỏa Hồ Vương, Bò Cạp Lửa Vương, Dơi Lửa Vương, Sói Lửa Đầu Đàn, Dung Nham Vương; trung — Hỏa Báo Vương, Hỏa Nhân Vương; cao — **Hỏa Ma Vương** (quỷ lửa khổng lồ, sừng đỏ).
Dấu nhận biết: cát đỏ + dung nham. **Tứ Hung 2.**

## V7 — Băng Nguyên (751–875)

Quái (8): Băng Lang, Băng Hổ, Băng Xà, Tuyết Nhân, Băng Tinh, Gấu Băng, Cú Tuyết, Sói Tuyết.
Boss (8): thấp — Băng Lang Vương, Cú Tuyết Vương, Sói Tuyết Đầu Đàn, Băng Tinh Vương, Tuyết Nhân Vương; trung — Gấu Băng Vương, Băng Hổ Vương; cao — **Băng Vương** (vua băng, sói băng khổng lồ).
Dấu nhận biết: tuyết trắng + băng xanh. **Tứ Hung 3.**

## V8 — Vực Hắc Ám (876–999)

Quái (8): Ám Ma, Tử Linh, Quỷ Vương Nhỏ, Hắc Long Con, Ma Long, Hắc Kỵ Sĩ, U Linh, Ác Quỷ.
Boss (8): thấp — U Linh Vương, Ác Quỷ Vương, Hắc Kỵ Sĩ Vương, Tử Linh Vương, Ám Ma Vương; trung — Ma Long Vương, Quỷ Vương; cao — **Hắc Ám Ma Đế** (ma đế tối cao, cưỡi hắc long).
Dấu nhận biết: tối đen + lửa ma tím. **Tứ Hung 4 — boss cuối game.**

## Tứ Hung (chuỗi "Vòng Săn Ba Lăng")

4 boss cao của V5–V8 (Độc Vương, Hỏa Ma Vương, Băng Vương, Hắc Ám Ma Đế) là Tứ Hung — cao trào chuỗi nhiệm vụ: hạ đủ 4 boss cao trong 7 ngày + nộp 4 vé. Đếm giết khi gây ≥5% dame; vé không giao dịch, không rơi khi chết.

## Ảnh demo

- Ảnh tổng map đảo: `imagine_media/media-generation-ban-do-dao-ba-lang-8-vong-*.webp`
- Ảnh quái + boss từng vòng (demo trước, làm trong game sau): V1, V2, V3… mỗi vòng 1 ảnh (môi trường + 2–3 quái đặc trưng + boss cao).
- Quy tắc ảnh: quái/boss là thiết kế phác thảo xem hướng; bản trong game dựng lại bằng art Võ Lâm (hoặc vẽ mới theo đúng phác thảo đã duyệt mắt).

## Chưa quyết (Huy quyết lúc duyệt ảnh)

- Tên quái/boss từng vòng có giữ hay đổi tên khác.
- Tứ Hung có đúng là 4 boss cao V5–V8 hay là 4 boss riêng khác.
- Màu/chất từng vòng có cần đổi cho hợp mắt Huy hơn.

## Luật cứng — quái/boss trong game phải như thật (Huy nhắc 23:14 ngày 07/12/2026)

- Ảnh demo (AI) chỉ là phác thảo xem hướng: xem dáng, màu, chất của quái/boss từng vòng.
- Khi đưa vào game, quái/boss phải dựng lại như thực thể game thật: đúng phong cách VL1 (chiều sâu lớp, ánh sáng có hướng + bóng, giữ dáng + chi tiết gốc ở cỡ hiển thị thật — theo CHUAN-VL1.md), đúng tỉ lệ/góc nhìn trong game, có bóng tiếp đất, cử động tự nhiên.
- TUYỆT ĐỐI KHÔNG dán ảnh AI vào game như hình phẳng (bài học con rồng bị Huy chê phẳng — dán hình vào là sai).
- Không dùng ảnh AI làm sprite trực tiếp; sprite phải vẽ/dựng lại cho đúng chất game.

## Luật ghép — logic thật + góc nhìn người chơi (Huy 23:40 ngày 07/12/2026)

- Ghép map/thành/quái phải có LOGIC THẬT: tường bao kín thành, cổng dẫn ra đường, đường nối tới khu, tele rơi đúng vòng, quái đúng bãi, boss đúng khu — không đặt đồ cho có.
- Theo GÓC NHÌN NGƯỜI CHƠI: kiểm bằng cách đi bộ trong game, xem màn hình người chơi thấy gì (tỉ lệ, chiều sâu, điểm nhấn, đường đi có đọc được không) — không chỉ kiểm bằng số liệu hay bản đồ nhìn từ trên xuống.
- Áp dụng cho map 8 vòng + quái/boss và mọi phần sau.
