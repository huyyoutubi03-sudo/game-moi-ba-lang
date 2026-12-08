# Báo cáo nhân FX 9 phái (08/12/2026)

Huy duyệt sóng Thiếu Lâm + lệnh nhân 9 phái 13:31. Chuẩn: mỗi phái ảnh
tham chiếu GPT trước, sprite giữ hình thái y như ảnh, sống động từng
khung, mỗi phái chiêu/hình/màu khác nhau. Local sau cờ ?art=moi2 TẮT,
chưa push.

## Sản phẩm
- Mock tổng 9 phái: public/art2/mock-fx-9phai.png
- Atlas FX 200 khung (20 lõi + 10 phái × 18: đạn 4 + nổ 5 + buff 6 +
  bị động 3), used_h 1216/2048, PNG 2.348.670B, art2-fx-data.js
  3.165.052B. Script gộp: dot-b/fx-9phai/build-fx-10phai.py.
- skills.json nối khung thật đủ 30 chiêu (dame 700ms, buff 1200ms,
  bị động 450ms). Manifest đồng bộ hash 4 file đợt này (index.html
  lane khác còn lệch, tính lại trước push gộp).
- Mock/GIF/ảnh GPT từng phái trong dot-b/fx-9phai/nhom-a|b|c/
  (mock-<phái>.png, gif-<phái>-dame/buff/passive.gif; nhóm C bị động
  tên gif-<phái>-pass.gif; ref-<phái>-dame/emblem.png).

## Motif buff / bị động
- Thiên Vương: vòng cờ sao xoay / khiên sao.
- Đường Môn: vòng dây leo + quạt / phi tiêu độc vòng lá.
- Ngũ Độc: vòng song xà quấn / đầu rắn nhe nanh.
- Nga Mi: vòng sen cam lộ / sen nở vòng nước.
- Thúy Yên: vòng trăng liềm tuyết / bông tuyết liềm.
- Cái Bang: vòng hồ lô rượu lửa / hồ lô lửa.
- Thiên Nhẫn: vòng đao lửa huyết / ngọn lửa đao.
- Võ Đang: vòng thái cực + kiếm quay / thái cực nhỏ.
- Côn Lôn: vòng núi đá sét / kiếm dọc quấn sét.

## Kiểm chứng
- Cổng 0: 200/200 khung, mỗi phái 18, 0 chồng lấn, 0 tràn, khung
  tối đa 128px, tối đa 12 màu/khung, 0 pixel ngoài palette khóa 16
  (alpha>10). GATE0-FX-REPORT.json cập nhật bản 10 phái.
- node --check client.js + art2-fx-data.js OK. client.js không sửa
  (md5 a14d2b36… giữ nguyên, drawSign 5, vlNguCat 2).
- Harness client 15/15 (atlas 200 khung nạp, FX dame chạy, 0
  exception; đã sửa kỳ vọng harness 38 -> 200 khung).
- Drill tải 10 client săn+cast 60s: snapshot 27,91 KB/bản (≤40 đạt),
  event nhận 64,6/s (≤200 đạt), DAT=0, snap=2 (chưa đạt snap=0 —
  cùng mẫu nhiễu biên đã gặp), tick avg 37,93ms. FPS Chrome thật
  chưa đo (LNA chặn headless localhost) — mắt Huy là cổng cuối.

## Hạn chế / chờ Huy
- Palette khóa không có hồng: sen Nga Mi trắng-ấm thay hồng (hình
  thái giữ, màu hồng chỉ ở ảnh tham chiếu). Muốn sen hồng thật cần
  Huy quyết mở palette.
- art2-fx-data.js 3,17MB base64 — cân nhắc lazy-load nếu Huy thấy nặng.
- Chưa kiểm chuyển động trong game/FPS đông người cast trên Chrome
  thật; chưa push.
