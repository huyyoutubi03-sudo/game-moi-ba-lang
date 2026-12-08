# BÁO CÁO ĐỢT B — COMBAT TỐI THIỂU + HỆ TRANG BỊ MỚI + 30 CHIÊU

Ngày: 08/12/2026. Huy duyệt Đợt A 11:19, lệnh làm tiếp Đợt B. Thi công theo
kế hoạch Đợt B (`ke-hoach-phan-sau/TONG-HOP-KE-HOACH-PHAN-SAU.md`) + tổng hợp
chiêu thức QĐ-1…QĐ-12 + §10 ngũ hành + đặc tả trang bị §2.1 (vũ khí đầu
**Kiếm Cơ Bản**, không phải "Đao Săn"). **Chưa push/deploy** — dừng sau sóng
hero Thiếu Lâm trình Huy xem mắt. Cờ `?art=moi2` vẫn TẮT mặc định.

## 1. Đã làm

### 1.1. Thiết kế 5 hệ con trước khi code chiêu (QĐ-8) — `dot-b/HE-THONG-CON.md`
- Nội lực: NL_max = 100 + 2×cấp, hồi 5/s; chiêu dame tốn 20, buff 15.
- Né: cơ bản 0%, buff mới cộng, trần 30%, né được thì 0 dame.
- Kháng hệ: cơ bản 0%, buff cộng, trần 50%.
- Khống chế: slow ×0,5 tốc, stun đứng yên; boss miễn stun (chỉ slow).
- Bạo kích: cơ bản 5% ×1,5; nhánh Thợ Săn +10%.
- Dame = DPS_ref(cấp) × hệ số bậc thực tế/kỳ vọng × nhánh × cộng trung bình
  × chênh cấp (kẹp 0,5–2,0) × khắc ngũ hành (×1,25/×0,90) × bạo, trừ giáp
  Thủ/(Thủ+300), tối thiểu 1. DPS_ref = 30 + 1,1×(cấp−1).
- HP quái = 180 + 6,6×(cấp−1); boss ×40/×120/×350 theo tier. TTK mục tiêu
  quái cùng cấp, đơn: 6,0s (dải 4–8s).
- Damage ledger duy nhất + loot về người dame cao nhất; 1 event `cast`/cast,
  damage gộp 200ms, FX không qua snapshot, FX interest 1.200.
- Hệ quái theo vòng gán tạm để drill ma trận khắc (V1/V2/V5 Mộc, V3/V4/V8
  Thổ, V6 Hỏa, V7 Thủy) — **chờ Huy chốt**.
- Mở khóa chiêu đề xuất: dame cấp 1, buff cấp 10, bị động cấp 20 (H-3 mặc định).
- Bot dùng chiêu (H-6 mặc định), phái luân phiên 10 phái, không đánh boss.

### 1.2. Dữ liệu
- `public/sects.json` mới: 10 phái + hệ + vũ khí §2.1.
- `public/skills.json` mới: 30 chiêu (10 phái × dame/buff/bị động) + `_meta`
  (ngũ hành, trần FX 256/300/12, hitstop 33/66/100ms).
- `items.json`: vũ khí "Đao Săn" → "Kiếm Cơ Bản", thêm `gearSet.upgrade`
  (T2 cấp 251: 15×4 nguyên liệu V1–V4 + 10.000 vàng; T3 cấp 501: 25×4 V3–V6
  + 50.000; T4 cấp 751: 40×4 V5–V8 + 200.000) + `setBonusObj`.
- `balance.json`: thêm mục `combat` (nhịp đòn, tầm, NL, bạo, né, kháng,
  hệ số khắc, exp, loot 30%, respawn…).
- `profile-schema.json` + `server/persistence.js`: thêm `sect`, HP mặc định 660.
- `data-manifest.json`: 31 file (thêm 6 file Đợt B, refresh hash).
- `HOP-DONG-DU-LIEU.md` §10.1: ghi mở rộng WS Đợt B.

### 1.3. Máy chủ
- `server/combat.js` mới (module thuần): công thức dame, ngũ hành, trang bị
  (nâng bậc/cộng/đổi nhánh), loot, buff/status. Unit test **68/68 PASS**.
- `server.js` nối combat: phái lên server, `attack`/`sect`/`gear-*`/`profile`,
  event cast/damage/die/loot/gear-result/notice, bot cast, quái áp sát gây
  dame, chết/hồi sinh cổng thành 5s, tele chặn vượt bậc (cấp + 50), GM
  `gear-give`/`sect-set`, `/health` thêm tick p95 + eventsPerSec.
- Smoke test WS **21/21 PASS**: TTK thật 5,6s vs kỳ vọng 5,7s (sai 1,8%),
  chiêu dame 68 đúng công thức, buff cấp 1 bị từ chối đúng, cộng/nâng/tele
  chặn đúng. GM test **41/41 PASS** (thêm gear-give/sect-set).

### 1.4. Client (trên bản giao diện Ba Lăng thiết kế lại, không hoàn tác)
- Join gửi phái + pid; chọn phái ở bộ chọn gửi lên máy chủ; hồ sơ thật
  (cấp/exp/vàng/Nội lực/Công/Thủ) lên HUD + khung Nhân vật/Túi đồ/Võ công.
- Click quái = chọn mục tiêu (vòng đỏ) + tự đánh/đuổi; click đất = đi tới.
- T = chiêu dame, P = chiêu buff; nhãn tên chiêu + lớp phủ hồi chiêu trên
  2 ô; hồi chiêu chỉ bắt đầu khi máy chủ xác nhận cast.
- FX từ event cast: đạn bay + nổ (signature), vòng buff, dấu+chớp bị động,
  fallback khung lõi hệ cho 9 phái chưa có art; hạt accent có trần; số dame
  bay (bạo vàng to, "Né!" lam); hitstop 33/66/100ms + rung nhẹ khi bạo.
- Khung Thợ Rèn thật (click nhà Thợ Rèn): 8 món + cộng, nâng bậc chọn nhánh,
  đổi nhánh; tự làm mới khi có kết quả.
- Người chơi khác vẽ đúng sprite phái của họ; Xa phu dùng cấp thật;
  tên vũ khí 10 phái sửa theo §2.1.
- Harness client (Node, DOM stub + WS thật + vòng frame thật): **15/15 PASS**,
  0 exception. Chrome headless trong VM bị LNA chặn 127.0.0.1 nên chưa chụp
  được màn hình combat thật — cần Chrome thật của Huy/mắt Huy.

### 1.5. Art FX sóng 0 (hero Thiếu Lâm) — DỪNG tại đây chờ mắt Huy
- Atlas riêng `public/art2/atlas-fx.png` 2048², **26/26 khung, Cổng 0 ĐẠT**
  (0 tràn, 0 chồng lấn, pivot/trim đủ, palette đúng 16 màu, used_h 205/2048).
- 20 khung lõi 5 hệ (ring/mark/flash/burst) vẽ PIL; 6 khung Thiếu Lâm sinh
  ảnh painterly (chưởng ấn vàng kim đạn 2 khung + nổ 4 khung).
- Mock xem mắt: `public/art2/mock-fx-thieulam.png`. Lưu ý: khung nổ cuối
  `fx_thieulam_dmg_burst_3` rất mờ (tàn lửa fade-out) — Huy thấy quá mờ thì
  sinh lại riêng khung này.
- **Không nhân art ra 9 phái còn lại** khi chưa Huy duyệt hero.

## 2. Drill + cổng Đợt B (máy chủ local, `tools/dot-b-drill.js`)

| Hạng mục | Cổng | Đo được | Kết quả |
|---|---|---|---|
| Loot nguyên liệu | 30% ±10 điểm, ≥100 lần giết | 59/200 = **29,5%**, vàng +15.091 | **ĐẠT** |
| Snapshot tải | ≤40 KB/bản | **26,08 KB/bản** (10 client săn+cast 60s) | **ĐẠT** (sau tối ưu, xem §3) |
| Event | ≤200/s | máy chủ **69/s**, client nhận 62,9/s | **ĐẠT** |
| DAT / snap | 0 / 0 | **0 / 0** (cửa sổ tải 60s, reset sau teleport dàn trận) | **ĐẠT** |
| Tick | giữ 20 Hz | avg 36,97ms, p95 54ms, ~19,7 snapshot/s/client | **ĐẠT** |
| FPS client thật | ≥50 (10 người + 30 bot cast) | **CHƯA ĐO** — LNA chặn Chrome headless tới 127.0.0.1 | **CHỜ CHROME HUY** |
| TTK ±20% | từng con | dame/đòn khớp công thức; TTK tường 8/18 trong ±20% | **CHƯA ĐẠT theo nghĩa đen** (xem §4) |
| Harness 120s ×3 | cổng đo chuyển động | run1 ĐẠT (nối 1/1), run2 ĐẠT (0 bước lớn), run3 **KHÔNG ĐẠT** (nối 5/7 = 71,4%); DAT=0, snap=0 cả 3 lượt | **2/3 ĐẠT** |

Baseline P0 (`dot-b/BASELINE-P0.json`, sau tối ưu): 1 client đứng thành
7,58 KB/snapshot, tick avg 18,36ms, p95 21ms, 12.687 thực thể.

Harness run3 rớt tỉ lệ nối (5/7) nhưng DAT=0, snap=0 — cùng mẫu nhiễu biên
nội suy Đợt A run2 mà Huy đã chấp nhận khi duyệt Đợt A (bước lớn disp nhỏ,
không phải server bỏ sót cập nhật). Không chạy lại để "câu" 3/3. Mẫu bước
lớn cả 3 lượt rất nhỏ (1/0/7) nên tỉ lệ nối nhạy với 1–2 bước.

## 3. Tối ưu bắt buộc sau drill tải lần 1 (đã làm, đã đo lại)
Drill tải lần 1 rớt: snapshot 53,15 KB/bản, tick avg 55,6ms (>50ms/tick).
Sửa đúng chỗ, không nới cổng:
- Snapshot: tọa độ làm tròn nguyên; quái thường bỏ `name` + `vx`/`vy`
  (client dựng tên từ `mobType`, nội suy theo vị trí). 53,15 → 26,08 KB.
- Tick: gộp `combatTick` vào vòng lặp chính + đường nhanh bỏ qua quái
  không hiệu ứng. Tick avg tải 55,6 → 36,97ms; baseline 49,85 → 18,36ms.
- Sau sửa: unit 68/68, smoke 21/21, GM 41/41, harness client 15/15 chạy lại đạt.

## 4. TTK — số đo nguyên trạng + phân tích
18 con, 6 vòng (V1/V2/V3/V5/V7/V8), cấp người chơi = cấp quái, đồ đúng bậc
nhánh Thợ Săn, phái trung tính hệ, đòn cơ bản:
- Dame/đòn thật khớp công thức (vd V8 cấp 944: kỳ vọng 1.526, thật
  6.867/5 đòn ≈ 1.373 + bạo; V1 cấp 6: kỳ vọng 36, thật 216/6 = 36 đúng).
- TTK tường dao động 2–8s quanh kỳ vọng rời rạc 4–6s. Ba nguồn lệch:
  (1) bạo kích (15% ở nhánh Thợ Săn bậc ≥T2) rút ngắn 1–2 đòn;
  (2) quái lang thang ra khỏi tầm 150, drill đuổi bằng moveto kiểm mỗi 1s
  nên hụt nhịp; (3) độ phân giải nhịp đòn 1s: kỳ vọng 4s, lệch 1 đòn = 25%
  đã vượt ngưỡng ±20% — ngưỡng chặt hơn độ phân giải đo.
- TTK trung vị theo vòng nằm trong dải thiết kế 4–8s. Đề xuất: cổng TTK
  đo bằng dame/đòn khớp công thức ±20% + TTK trung vị trong dải 4–8s,
  thay vì từng con ±20%. **Chờ Huy/điều phối chốt cách đo**, không tự nới.

## 5. Điểm chờ Huy quyết / xem mắt
1. **Mắt hero FX Thiếu Lâm** (mock + vào game ?art=moi2 sau khi đẩy live):
   duyệt thì nhân art FX ra 9 phái; khung nổ cuối mờ có sinh lại không.
2. **Đẩy live Đợt B** (combat + trang bị + client + FX sóng 0): chưa push.
3. **FPS ≥50 trên Chrome thật** khi 10 người + 30 bot cast — cần máy Huy.
4. **Hệ quái theo vòng** gán tạm (V8 Thổ là gán tạm vực đá tối) — chốt hệ.
5. **Quái gần thành trộn cấp 1–125**: người chơi cấp 1 click trúng quái cấp
   ~100 thì đánh ~44 đòn mới chết và bị đánh đau (đo thật trong harness).
   Quái gần thành nên cấp thấp theo khoảng cách/bậc Xa phu, hay giữ trộn?
6. **Cách đo cổng TTK** (§4).
7. Mốc mở khóa chiêu 1/10/20 và số cân bằng đều là mặc định, chỉnh theo chơi thật.

## 6. Chưa làm / giới hạn đã biết
- 9 phái chưa có art FX signature (dùng khung lõi hệ) — chờ duyệt hero.
- Thể lực chưa có hệ thống (thanh hiển thị đầy); chat vẫn local.
- Chưa có nhiệm vụ/PK/lôi đài/thủ thành/ải (Đợt C–F); party loot tinh chỉnh Đợt E.
- Ảnh chụp màn hình combat thật chưa có (LNA) — harness logic thay thế một phần.
- GM `profile-set` đổi cấp không tính lại maxHp thực thể (chỉ join/lên cấp/
  đổi đồ mới tính lại) — chấp nhận cho drill, ghi nhận.
