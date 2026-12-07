# Chiến Võ Lâm Xưa (mới) — GĐ-0 Prototype chuyển động

Game hoàn toàn mới, code viết mới 100%. GĐ-0 chỉ làm chuyển động: 1 map
Ba Lăng 16000×16000, 30 bot, máy chủ authoritative tick 20 Hz, client
Canvas 2D nội suy. Xem đặc tả đóng băng đầy đủ trong
[PHAN-0-DAC-TA.md](PHAN-0-DAC-TA.md) và kết quả đo trong
[BAO-CAO-GD0.md](BAO-CAO-GD0.md).

## Chạy local

```bash
npm install   # 1 lần duy nhất (chỉ phụ thuộc: ws)
node server.js
# Mở trình duyệt: http://localhost:8080/
```

Di chuyển: WASD / mũi tên, hoặc click chuột để đi tới điểm; lăn chuột
zoom. Panel góc phải hiện FPS + kết quả đo lường trực tiếp.

## Đo lường (cổng GĐ-0)

```bash
npm run measure     # harness Node: client giả, đo 120 s, in kết quả, exit 0 nếu qua cổng
npm run cdp-check   # Chrome headless qua CDP: lỗi console + FPS trong ~135 s
```

Cổng: chạy 2 phút với 30 bot — (nối khóa ≥95% hoặc 0 bước lớn) VÀ
DAT = 0 VÀ snap = 0 (quần thể player+bot) VÀ 0 lỗi console.
