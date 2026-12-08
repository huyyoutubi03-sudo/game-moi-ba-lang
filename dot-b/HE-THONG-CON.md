# Đợt B — Hệ thống con combat (QĐ-8) + công thức dame

Ngày: 08/12/2026. Trạng thái: **thiết kế chốt, viết trước khi code chiêu** (theo QĐ-8 của
tổng hợp chiêu thức). Mọi số trong file này là **mặc định drill** — chưa phải số chốt cứng;
chỉnh theo drill TTK khi thi công, không tự biến thành chốt.

Nguồn số liệu gốc: `dot-0/SO-LIEU-P1-P5.md` §2.1 (quái), §3.1 (người chơi), §3.2 (boss);
đặc tả trang bị `trang-bi/HE-THONG-TRANG-BI.md`; tổng hợp chiêu thức
`chieu-thuc/co-van-chieu-thuc/TONG-HOP-CHIEU-THUC.md`.

---

## §1. Công thức dame (điểm nối bắt buộc với SO-LIEU §3.1)

### §1.1. Vì sao không dùng trực tiếp tổng Công của đồ

SO-LIEU §3.1 chốt DPS tham chiếu của người chơi tăng **tuyến tính theo cấp**:

    DPS_ref(cấp) = 30 + 1,1 × (cấp − 1)          (cấp 1: 30; cấp 999: 1128)

Trong khi Công tổng của bộ đồ tăng theo **bậc nhân**: T1 ×1, T2 ×2,5, T3 ×6, T4 ×15
(đặc tả trang bị §3.2), và bậc kỳ vọng nhảy theo mốc cấp 251/501/751. Hai đường tăng
trưởng không đồng dạng: không có công thức tuyến tính nào dùng trực tiếp Công tổng mà
khớp TTK ~6 giây ở mọi cấp (ở T4, Công tổng gấp 15 lần T1 trong khi DPS_ref chỉ gấp
~4 lần từ cấp 1 lên 999).

Vì vậy công thức dame dùng **DPS_ref làm gốc** và dùng đồ làm **hệ số hiệu chỉnh
tương đối** (so với bậc kỳ vọng ở cấp đó). Công tổng vẫn là chỉ số hiển thị trong
khung Nhân vật và là cơ sở so sánh đồ; nó không biến mất, chỉ không làm gốc dame.

### §1.2. Công thức

    dame_mỗi_đòn = DPS_ref(cấp_tấn_công) × (thời_gian_đòn_giây)
                 × (bậc_thực_tế / bậc_kỳ_vọng_theo_cấp)
                 × hệ_số_nhánh × (1 + 0,05 × cộng_trung_bình)
                 × (1 + 0,05 × (cấp_tấn_công − cấp_phòng_thủ))
                 × hệ_số_khắc × hệ_số_bạo_kích
                 − giáp_mục_tiêu
    dame tối thiểu 1.

- `bậc_thực_tế / bậc_kỳ_vọng`: hệ số bậc T1=1, T2=2,5, T3=6, T4=15. Bậc kỳ vọng theo
  cấp: cấp <251 → T1; <501 → T2; <751 → T3; còn lại T4. Ví dụ: cấp 300 mang T1
  (2,5 kỳ vọng) thì hệ số = 1/2,5 = 0,4 — đánh chậm hơn hẳn; cấp 300 mang T3 thì
  hệ số = 6/2,5 = 2,4 — đánh nhanh hơn hẳn. Đây là cơ chế ép người chơi nâng đồ
  theo đúng mốc cấp.
- `hệ_số_nhánh`: nhánh Thợ Săn = 1,3 (chỉ số Công); nhánh Thủ Thành = 0,9.
  Lấy theo nhánh của **bậc hiện tại**; T1 chưa có nhánh → 1,0.
- `cộng_trung_bình`: trung bình cộng của 8 ô (+0…+10). Mỗi +1 cho +5% toàn bộ
  Công/Thủ/Máu (đặc tả §5.2) → hệ số (1 + 0,05 × cộng_trung_bình).
- `cấp chênh`: mỗi cấp hơn đối thủ +5% dame; kẹp trong [0,5 ; 2,0] để không vô cực.
- `hệ_số_khắc`: xem §5 (ngũ hành).
- `hệ_số_bạo_kích`: bạo kích ×1,5; không bạo kích ×1 (xem §4).
- `giáp_mục_tiêu`: quái = 0 ở Đợt B (quái chưa có giáp; bổ sung ở Đợt E nếu cần);
  người chơi = Thủ_tổng × 0,3? — Không: dùng công thức giảm phần trăm (xem §3.3).

### §1.3. Đòn cơ bản và chiêu

- Đòn cơ bản: 1,0 giây/đòn, tầm 150, hệ số chiêu = 1,0.
- Chiêu dame: hệ số S = 2,0, hồi chiêu 8 giây, tầm theo chiêu (cận 150 / xa 300–600),
  AoE tối đa 5 mục tiêu, S = 1,2 cho chiêu AoE.
- Chiêu buff: thời gian 15 giây, hồi chiêu 20 giây.

### §1.4. TTK kiểm chứng (số học, chưa drill)

HP quái (SO-LIEU §2.1): `HP_quái(cấp) = 180 + 6,6 × (cấp − 1)`.

| Cấp | DPS_ref | HP quái | TTK đơn (đồ đúng bậc, +0) |
|---:|---:|---:|---:|
| 1 | 30,0 | 180,0 | 6,0 s |
| 126 | 167,5 | 1005,0 | 6,0 s |
| 251 | 305,0 | 1830,0 | 6,0 s |
| 501 | 580,0 | 3480,0 | 6,0 s |
| 751 | 855,0 | 5130,0 | 6,0 s |
| 876 | 992,5 | 5955,0 | 6,0 s |

Mục tiêu drill: **TTK quái thường cùng cấp, đơn, đồ đúng bậc = 6,0 giây (dải 4–8 giây)**;
drill đạt khi đo được sai ≤20% so với mục tiêu.

Dame quái (SO-LIEU §2.1): `3 + 0,02 × cấp` /giây khi áp sát. HP người chơi
(SO-LIEU §3.1): `300 + 12 × (cấp − 1) + HP_đồ_theo_bậc` (T1 360, T2 900, T3 2160,
T4 5400 — tức HP_đồ = tổng Máu 8 ô × hệ số bậc). Ví dụ cấp 1: 300 + 360 = 660 HP;
quái V1 cấp 1 đánh 3,02/s → người chơi trụ ~218 giây trước 1 con quái. (Con số này
chỉ để kiểm tính hợp lý, không phải mục tiêu drill.)

Boss HP = HP_quái(cấp boss) × hệ số tier (thấp ×40, trung ×120, cao ×350 — giữ
nguyên `mob-data.json`). TTK boss tính được (mục tiêu, chưa chốt cứng):
thấp ~48 giây/party 5, trung ~144 giây/party 5, cao ~210 giây/party 10.
Ví dụ CV1 R3 dài hơn là số ví dụ chưa chốt — không tự tăng hệ số HP boss.

---

## §2. Hệ con 1 — Nội lực (NL)

- `NL_max = 100 + 2 × cấp` (mục tiêu drill).
- Hồi 5/s (cả trong và ngoài combat — giữ đơn giản ở Đợt B).
- Chiêu dame tốn 20 NL; chiêu buff tốn 15 NL; đòn cơ bản tốn 0.
- Thiếu NL thì cast thất bại (server trả `cast-fail`, client hiện "Không đủ nội lực").
- Thanh MP trên HUD nối vào NL thật (Đợt B). Thể lực chưa có hệ thống — thanh Thể lực
  vẫn hiển thị đầy như trước, không nối dữ liệu giả.

## §3. Hệ con 2 — Né và kháng (phòng thủ)

### §3.1. Né (dodge)

- Cơ bản: **0%** cho cả người và quái.
- Chỉ tăng qua buff (VD: Đường Môn "Thanh Đằng Hộ Thể" +15% né) và trang bị sau này.
- Né được thì đòn đó **0 dame** (event `damage` gửi `dmg:0, dodge:1`).
- Trần: **30%** (mọi nguồn cộng dồn, kẹp ở 30%).

### §3.2. Kháng (resist)

- Kháng hệ: cơ bản **0%** cho mỗi hệ (Kim/Mộc/Thủy/Hỏa/Thổ).
- Chỉ tăng qua buff (VD: Ngũ Độc "Độc Vụ Hộ Thân" +20% kháng mọi hệ).
- Dame nhận = dame × (1 − kháng_hệ_của_người_tấn_công), áp sau hệ số khắc.
- Trần: **50%** mỗi hệ.

### §3.3. Giáp (Thủ) — giảm dame theo phần trăm

Thủ tổng của người chơi (từ đồ: tổng Thủ 8 ô × hệ số bậc × hệ số nhánh × (1+0,05×cộng_tb)
× bộ thưởng nếu có) giảm dame nhận theo công thức:

    dame_nhận = dame × (1 − Thủ / (Thủ + 300))

Ví dụ: T1 Thủ tổng = 53 → giảm 15,0%. T4 Thủ tổng ≈ 53×15×1,3 ≈ 1034 → giảm 77,5%
(kẹp tối đa 80% — công thức tự kẹp ở 100% khi Thủ→∞, không cần kẹp thêm ở Đợt B).
Quái không có Thủ ở Đợt B (giáp mục tiêu = 0 trong §1.2 khi đánh quái).

## §4. Hệ con 3 — Bạo kích (crit)

- Cơ bản: **5%** tỉ lệ, **×1,5** dame.
- Nhánh Thợ Săn: **+10%** tỉ lệ bạo kích (cộng dồn với cơ bản → 15% khi mang nhánh
  Thợ Săn ở bậc hiện tại).
- Buff tăng bạo kích (VD: Cái Bang "Tửu Ý Cuồng Ca" +15%) cộng dồn; trần tỉ lệ 50%.
- Roll mỗi đòn (server `Math.random`). Event `damage` có field `crit:1` khi bạo kích.

## §5. Hệ con 4 — Ngũ hành (khắc/sinh)

### §5.1. Vòng khắc (dame)

    Kim → Mộc → Thổ → Thủy → Hỏa → Kim

- Đánh vào hệ bị mình khắc: **×1,25** (mục tiêu drill).
- Đánh vào hệ khắc mình: **×0,90**.
- Còn lại: ×1,0.
- 10 phái theo hệ (đã chốt): Kim = Thiếu Lâm, Thiên Vương; Mộc = Đường Môn, Ngũ Độc;
  Thủy = Nga Mi, Thúy Yên; Hỏa = Cái Bang, Thiên Nhẫn; Thổ = Võ Đang, Côn Lôn.

### §5.2. Vòng sinh (buff/hỗ trợ)

    Kim → Thủy → Mộc → Hỏa → Thổ → Kim

- Khi một người buff/hồi cho người khác mà hệ của người buff **sinh ra** hệ của người
  nhận (VD: Thủy buff cho Mộc), hiệu lực buff/hồi **×1,25**.
- Tự buff cho mình: ×1,0 (không tự sinh).
- Ở Đợt B, buff chủ yếu là tự buff; cơ chế sinh được code sẵn và drill bằng 2 tài khoản
  test (1 người buff cho người khác khác hệ). Party buff đầy đủ ở Đợt D/E.

### §5.3. Hệ của quái (gán tạm ở Đợt B, chờ Huy chốt)

Quái chưa có hệ trong thiết kế gốc. Để drill được ma trận khắc ở Đợt B, gán hệ cho quái
theo **địa hình vòng** (bảng `ringElements` trong `skills.json`, đánh dấu là gán tạm):

| Vòng | Địa hình | Hệ gán |
|---|---|---|
| V1 | Đồng Cỏ Xanh | Mộc |
| V2 | Rừng Sương Mù | Mộc |
| V3 | Đồi Đá Xám | Thổ |
| V4 | Núi Đá Đen | Thổ |
| V5 | Rừng Độc | Mộc |
| V6 | Hoang Mạc Lửa | Hỏa |
| V7 | Băng Nguyên | Thủy |
| V8 | Vực Hắc Ám | Thổ (vực đá tối — gán tạm, chờ Huy chốt) |

Boss cùng vòng lấy hệ của vòng. Nếu Huy đổi bảng này thì chỉ đổi dữ liệu, không đổi code.

## §6. Hệ con 5 — Khống chế (CC)

Hai loại, đều theo **thời gian** (không theo số đòn):

- **Slow**: tốc độ di chuyển ×0,5 trong thời gian hiệu lực. Áp cho cả người và quái.
- **Stun**: đứng yên, không di chuyển, không đánh trong thời gian hiệu lực.
- Nguồn ở Đợt B: chiêu (VD: Côn Lôn "Thiên Lôi Phá" choáng 1s; Thúy Yên "Băng Tinh Kết"
  chậm 50% 3s), nội tại (VD: Côn Lôn "Lôi Đình Hộ Giáp" 15% choáng kẻ đánh 1s, ICD 12s).
- **ICD (internal cooldown)**: mỗi nội tại có cooldown nội bộ riêng (ghi trong `skills.json`
  field `icdMs`); hết ICD mới kích hoạt lại được.
- Boss: **miễn stun** (chỉ nhận slow) ở Đợt B — tránh khóa chết boss bằng CC. Ghi chú:
  đây là quyết định mặc định, chỉnh ở Đợt E nếu Huy muốn khác.
- Trạng thái lưu ở `e.status = { slowUntil, stunUntil }` (timestamp ms). Server kiểm tra
  mỗi tick trước khi di chuyển/đánh.

## §7. Các cơ chế phụ (bắt buộc cho vòng chơi Đợt B)

### §7.1. Kinh nghiệm / cấp

- Giết quái: `+exp = cấp_quái × 10`.
- Lên cấp khi `exp ≥ 100 × cấp^1,35` (khớp hàm `vlExpNeed` đã có ở client — cùng công thức).
- Lên cấp: cấp +1, hồi đầy máu + đầy NL, maxHp tính lại theo §1.4.
- **Đường cong này là số tạm, chỉnh theo drill/kinh tế — không phải số đã chốt.**
  Cấp tối đa vẫn 999 (không đổi).

### §7.2. Damage ledger và loot

- Mỗi lần gây dame, ghi vào `target.dmgLedger[attackerId] += dmg` và `target.lastHitBy = attackerId`.
- Loot về **người gây dame cao nhất** (luật party tinh chỉnh ở Đợt E).
- Quái thường: **30% rớt 1 nguyên liệu vòng** + vàng `50 + (vòng−1)×50 … 100 + (vòng−1)×50`
  (ngẫu nhiên trong khoảng). Tỉ lệ 30% là mặc định, drill ≥200 lần giết V1 (sai ≤10%).
- Boss thấp: 3 nguyên liệu; trung: 5 + 1 Đá Cường Hóa; cao V1–V4: 8 + 2 Đá;
  Tứ Hung (cao V5–V8): 8 + 2 Đá + 1 Tứ Hung Lệnh.
- Đá Đúc Lại: boss trung/cao rớt hiếm **10%**.
- Event `loot` chỉ gửi cho người nhận (không broadcast).
- Không còn đồ rớt trực tiếp: mọi thưởng là nguyên liệu/Đá/Hòm/vàng.

### §7.3. Trang bị (đặc tả HE-THONG-TRANG-BI.md — tóm tắt điểm nối code)

- 1 bộ "Bộ Đồ Thợ Săn Tập Sự", 8 ô. Lão Trương phát đủ 8 món T1 +0 khi nhận nhiệm
  vụ Chương 0 — ở Đợt B, profile mới **nhận sẵn đủ 8 món T1 +0** (nhiệm vụ Chương 0
  chưa có; khi Đợt E làm nhiệm vụ thì gắn phát đồ vào nhiệm vụ, không đổi dữ liệu đồ).
- Nâng bậc theo bộ (cả 8 món cùng lên), 100% thành công khi đủ nguyên liệu + vàng,
  yêu cầu cấp 251/501/751. Chi phí (đặc tả §4.1): T1→T2: 15×4 nguyên liệu V1–V4 +
  10.000 vàng; T2→T3: 25×4 nguyên liệu V3–V6 + 50.000; T3→T4: 40×4 nguyên liệu
  V5–V8 + 200.000.
- Phân nhánh mỗi bậc chọn độc lập 1 trong 2: Thợ Săn (Công ×1,3, Bạo kích +10%,
  Thủ/Máu ×0,9) / Thủ Thành (Thủ ×1,3, Máu ×1,2, Công ×0,9). Đổi nhánh = 1 Đá Đúc Lại,
  không mất cấp +, không mất bậc.
- Cộng đồ từng món +1→+10, mỗi + cho +5% Công/Thủ/Máu của món đó. Tỉ lệ:
  +1 100%, +2 95%, +3 90%, +4 85%, +5 80%, +6 75%, +7 70%, +8 65%, +9 60%, +10 50%.
  Chi phí Đá Cường Hóa 1→5 viên + vàng 500→120.000 (theo cấp +), nhân ×1/×2/×4/×8
  theo bậc T1–T4. Thất bại giữ nguyên cấp +, không vỡ. Nâng bậc không mất cấp +.
- Bộ thưởng đủ 8 món cùng bậc + cùng nhánh: Thợ Săn +10% dame lên quái/boss;
  Thủ Thành +10% giảm dame + 5% máu tối đa.
- NPC Thợ Rèn (nhà "Thợ rèn" trong thành, 16850,16200) là nơi nâng/cộng/đổi nhánh.
- Chỉ số gốc 8 món T1 (đặc tả §2.2): xem `items.json` gearSet (đã có sẵn từ Đợt 0).

### §7.4. Bot dùng chiêu

- Bot được gán phái luân phiên 10 phái (theo thứ tự spawn), dùng chung đường gây
  dame/ledger/event với người.
- Dame cơ bản bot giữ **20/s** (BOT_DPS v0 — không dùng DPS_ref của người).
- Chiêu dame bot = 2,0 × 20 mỗi 8 giây (tốn 20 NL, bot có NL riêng, hồi 5/s).
- Bot **không** tự buff ở Đợt B (chỉ dùng chiêu dame); buff/passive cho bot ở Đợt G.
- Bot không đánh boss (giữ nguyên luật cũ).

### §7.5. Chết / hồi sinh (người chơi)

- HP về 0 → event `die`, người chơi chết: không di chuyển/đánh được, client hiện
  thông báo; server hồi sinh sau 5 giây tại cổng thành gần nhất (tọa độ cổng),
  hồi đầy HP/NL. Không mất đồ/exp ở Đợt B (luật phạt chết để Đợt F/PK quyết).
- Quái chết: event `die` + loot roll + respawn sau 5 giây tại vị trí spawn (giữ nguyên
  luật respawn hiện có).

## §8. Hợp đồng WS — mở rộng Đợt B (ghi chú sửa đổi vào HOP-DONG §10)

Hợp đồng gốc HOP-DONG §10 đã freeze; Đợt B mở rộng như sau (theo tổng hợp chiêu thức
đã được Huy duyệt 10:43 ngày 08/12/2026):

- C→S `attack:{targetId, skillId?}` — vắng `skillId` = đòn cơ bản. Server validate:
  mục tiêu tồn tại + trong tầm + hết hồi chiêu + người tấn công còn sống + đủ NL
  (nếu là chiêu). Client không gửi kết quả dame.
- C→S `sect:{sect}` — chọn phái (10 slug, validate server).
- C→S `gear-upgrade:{branch}` / `gear-enhance:{slot}` / `gear-rebranch:{tier, branch}`
  / `gear-info:{}` — trang bị (Thợ Rèn). Server trả `event:{type:'gear-result', ok, msg}`
  + `profile` mới sau mọi thay đổi đồ/loot.
- S→C `profile:{...}` — hồ sơ đầy đủ (sect, level, exp, gold, gear, inventory, nl, hp…),
  gửi lúc join + sau mọi thay đổi.
- S→C `event:{type:'cast', casterId, skillId, targetId, t0, durMs}` — 1 event mỗi lần
  thi triển (kể cả đòn cơ bản, skillId='basic'). FX interest: chỉ gửi cho người chơi
  trong bán kính **1200** của caster.
- S→C `event:{type:'damage', attackerId, targetId, dmg, hp, maxHp, crit, dodge?}` —
  gộp 200ms theo từng cặp (người gây, mục tiêu), giữ đúng dạng đã freeze (+ field
  `dodge:1` khi né được, tương thích cộng thêm).
- S→C `event:{type:'die', id, kind, killerId}` — ngay khi chết.
- S→C `event:{type:'loot', playerId, itemId, qty}` — chỉ gửi cho người nhận.
- FX không bao giờ qua snapshot. Snapshot wire format không đổi (Đợt A).

## §9. Drill + cổng Đợt B (tóm tắt — chi tiết ở BAO-CAO-DOT-B.md)

- Unit test: công thức dame, hệ số khắc/sinh, set bonus, gear (nâng/cộng/đổi nhánh),
  loot (tỉ lệ 30%).
- GM test mở rộng: `gear-give` (cấp nguyên liệu/đá/vàng cho drill), `sect-set`.
- Drill TTK ở cấp 1/126/251/501/751/876 với đồ đúng bậc (mục tiêu 6,0s ±20%).
- Drill loot ≥200 lần giết V1 (tỉ lệ ~30% ±10%).
- Drill tải: 10 client WS + 30 bot cùng cast (tick, snapshot KB/bản, event/s, DAT/snap).
- Harness 120 giây ×3 (giữ nguyên luật Đợt A).
- Cổng: TTK ±20%, rớt đo ≥100 lần giết, nâng/cộng/bộ thưởng đúng, harness 120 giây,
  10 người + 30 bot cùng cast với fps ≥ 50, snapshot ≤ 40 KB/bản, event ≤ 200/s,
  DAT = 0, snap = 0. FPS đo bằng CDP qua proxy nếu được, không thì ghi rõ
  "chưa đo, cần Chrome thật của Huy".
