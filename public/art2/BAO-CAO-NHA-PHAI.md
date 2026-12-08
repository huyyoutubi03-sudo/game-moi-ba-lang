# Báo cáo — Nhà 10 môn phái + khung gia nhập (Huy lệnh 11:40 ngày 08/12/2026)

> Huy: "có thêm nhà của các phái để gia nhập môn phái" + mở rộng thành cho
> 1000 người cùng online. Vị trí đặt **theo bố cục thành mở rộng** (không
> khóa theo thành cũ). Sau cờ `?art=moi2`, mặc định TẮT, **chưa push**.

## 1. Thiết kế nhà phái (mỗi phái 1 nhà, dấu ấn riêng)

Nền: frame `house` 320×320 của atlas thành; vẽ trong game 300×300, chân =
đáy footprint (như nhà khu). Ba lớp nhận diện:

- **Mái đổi màu theo hệ ngũ hành** (chỉ vùng mái y<185): Kim vàng `#c9a227`
  (Thiếu Lâm, Thiên Vương) · Mộc xanh rừng `#566233` (Đường Môn, Ngũ Độc) ·
  Thủy lam `#5888a8` (Nga Mi, Thúy Yên) · Hỏa đỏ `#9d4833` (Cái Bang,
  Thiên Nhẫn) · Thổ nâu xám `#8b8887` (Võ Đang, Côn Lôn).
- **Bảng hoành phi nướng vào mặt tiền** (Huy 11:37: bảng dính liền kiến
  trúc như nhà xưa): gỗ tối `#3d2818` + viền vàng `#c9a227` + chữ vàng Noto
  Serif Bold 22px ghi tên phái + 4 đinh vàng + **2 chốt gỗ trên đỉnh bảng
  gắn vào dầm/mái** + bóng đổ dưới đáy bảng. Tâm bảng ở đường đỉnh cửa —
  cùng chỗ bảng nhà khu.
- **Huy hiệu tròn trên cửa** (đĩa màu hệ + viền vàng): Thiếu Lâm chưởng ấn ·
  Thiên Vương cờ hiệu · Đường Môn quạt · Ngũ Độc song xà · Nga Mi sen ·
  Thúy Yên trăng liềm · Cái Bang hồ lô · Thiên Nhẫn ngọn lửa · Võ Đang
  thái cực (đường S thật) · Côn Lôn tia chớp.

Đã thử câu đối dọc 2 bên cửa rồi bỏ: chữ Latin xếp dọc chật, cắt, không đọc
được ở zoom game. Nhận diện bằng mái + bảng + huy hiệu.

**Atlas riêng** `atlas-sects.png` 2048×648, 10 khung `sect_<slug>` (atlas
thành chính đã đầy 96%). Palette lock 16 màu (14 màu khóa chung + 2 màu mới
`#5888a8` biển Thủy, `#9d4833` đỏ lửa Hỏa) + trong suốt — tiền lệ
palette-char. Cổng 0: đủ 10 nhà, mỗi nhà 15–16 màu (≤16), tên đúng.
Chi tiết: `GATE0-SECTS-REPORT.json`. Build: `tools/build-sects.py`.

## 2. Vị trí — theo bố cục thành MỞ RỘNG

Bố cục mở rộng (thành 4800×3600 cho 1000 người cùng online) đã đặt 10 nhà
phái trong `map.json` `thanhMoi.sectHouses`; client đọc vị trí từ đó:

- **Bắc** (phía đông, quanh quảng trường): Thiếu Lâm (16600,14700) ·
  Thiên Vương (17400,14700) · Đường Môn (18000,14700) · Nga Mi (16600,15050) ·
  Thúy Yên (17400,15050).
- **Nam**: Ngũ Độc (16600,17300) · Cái Bang (17400,17300) ·
  Thiên Nhẫn (18000,17300) · Võ Đang (16600,16950) · Côn Lôn (17400,16950).

Cùng cỡ nhà khu 150×161, khe giữa các nhà 600–800 đơn vị — gần quảng trường
2400×1800, người chơi mới vào thành thấy ngay, không chen chúc. Hồ sơ thiết
kế + luật gia nhập: `public/sect-houses.json`.

Mock cho Huy xem mắt (vị trí thật từ map.json):
- `mock-sects-thanh.png` — toàn thành mở rộng, 10 nhà phái viền vàng.
- `mock-sects-nha.png` — zoom nhà Võ Đang (mái Thổ + bảng + huy hiệu thái cực).
- `mock-sects-gianhap.png` — khung gia nhập (nội dung khớp code thật).

## 3. Khung gia nhập môn phái (đặc tả trang bị §2.1)

Bấm vào nhà phái → khung **"Gia nhập môn phái — <phái>"** (khung F1 `#dlg`):
tên + hệ, mô tả phái (`sects.json`), vũ khí sau khi gia nhập, **vũ khí hiện
tại** (chưa gia nhập = **Kiếm Cơ Bản**; đã gia nhập = vũ khí phái đó) +
**chỉ số giữ nguyên (Công 20, Thủ 0, Máu 0 ở T1)**, chiêu dame + cấp mở
(`skills.json`), nút **"Gia nhập <phái>"**. Đã là đệ tử thì báo "Bạn đã là
đệ tử phái này", không hiện nút.

Gia nhập: `joinedSect = slug`, `mySect = slug`, gửi `{type:'sect'}` lên máy
chủ (Đợt B lưu vào profile, như `__gd0.setSect`), làm mới nhãn chiêu T/P,
khung xác nhận "Đã gia nhập… Vũ khí đổi sang… — chỉ số giữ nguyên".
Phái đã gia nhập hiệu lực = `joinedSect` (phiên này) hoặc `myProfile.sect`
(máy chủ đã lưu).

**Điểm chưa chốt (ghi rõ trong khung):** thời điểm chọn phái gắn với
cấp/nhiệm vụ nào chưa được Huy chốt riêng — tạm thời gia nhập tự do, không
khóa cấp. Bộ chọn phái lúc vào game vẫn là chọn sớm để xem mắt; khi luồng
cuối chốt (bỏ bộ chọn, chỉ gia nhập ở nhà phái) thì "vũ khí hiện tại" của
nhân vật mới luôn là Kiếm Cơ Bản đúng §2.1.

## 4. Nối vào client (chống va chạm 3 agent cùng sửa client.js)

Đọc client.js tươi trước khi sửa; chỉ thêm 6 đoạn, đều đánh dấu comment
"Huy 11:40 08/12/2026": (1) nạp `art2-sects-data.js` khi cờ art2 bật (mẫu
sc2/sc3/sc4) + trạng thái `joinedSect`; (2) `drawSects()` theo mẫu
`drawSign`/`drawA2`; (3) `sectInfo`/`effJoinedSect`/`openJoinSect`/`joinSect`;
(4) bấm nhà phái trong `handleZoneClick`; (5) vẽ nhà phái trong Y-sort sau
vòng nhà khu (cờ tắt/chưa tải xong: placeholder + bảng canvas như nhà khu,
bấm gia nhập vẫn được); (6) hook `__gd0.sectHouses/openJoinSect/joinSect`.

Sau sửa grep kiểm: `drawSign` 5=5, `attack` 7=7, `nguCat` 9=9 — code bảng
tên / combat Đợt B / ô Ngự Cát còn nguyên. `node --check` OK.

## 5. Kiểm chứng

- **Cổng 0**: 10/10 nhà, 15–16 màu/nhà (≤16), tên đúng, atlas 2048×648,
  `art2-sects-data.js` 196KB. Xem mắt: contact sheet 10 nhà (mái 5 hệ phân
  biệt rõ, bảng đọc tốt) + zoom huy hiệu 10/10 đọc được.
- **Máy chủ local** (cổng 8092, đã tắt sau kiểm): `/health` ok, 12.686 thực
  thể, `clientErrors` 0; file mới trả 200 đủ; boot log
  `manifest OK (25 file)`.
- **CDP Chrome headless** (`tools/cdp-sects-check.js`, file:// vì LNA chặn
  localhost trong VM): **9/10 PASS** — atlas sẵn 10 khung; khung gia nhập
  Võ Đang đúng tiêu đề/nội dung/nút (vũ khí hiện tại Kiếm Cơ Bản); bấm Gia
  nhập → `joined=vodang`, `mySect=vodang`, khung xác nhận; mở lại báo đã là
  đệ tử; **0 lỗi console thật** (15 lỗi giả file:// ws/CORS đã lọc). Rớt 1:
  "10 vị trí từ map.json" — file:// fetch bị CORS chặn nên client không đọc
  được map; vị trí đã kiểm riêng bằng đọc map.json trực tiếp + mock vị trí
  thật + máy chủ trả map.json 200. Ảnh khung thật:
  `tools/ket-qua-cdp-sects-khung.png`.
- Chưa kiểm được: nhà phái vẽ trong game ở vị trí thật (cần HTTP/live —
  LNA chặn localhost trong VM; mắt Huy trên Chrome thật sau khi push là cổng
  cuối). Code vẽ theo đúng mẫu nhà khu đã chạy.

## 6. File

Mới: `public/art2/atlas-sects.png` + `atlas-sects.json` +
`art2-sects-data.js` + `GATE0-SECTS-REPORT.json` + 3 mock
`mock-sects-thanh/nha/gianhap.png`; `public/sect-houses.json`;
`tools/build-sects.py`, `tools/make-sects-mock.py`, `tools/cdp-sects-check.js`.
Sửa: `public/client.js` (+174 dòng), `public/data-manifest.json` (20→25 file,
hash client.js cập nhật). **Chưa push** — chờ Huy duyệt mắt + duyệt đẩy.

## 7. V2 — Huy sửa 11:58 ngày 08/12/2026 (bảng tên phái trên nhà)

Huy: "trên cái nhà phải có bản tên phái nữa. bảo rồi mà. còn tên hiện trên
bản đồ thì khác nữa". Bản đầu bảng nướng vào sprite nhưng bo tròn, cao 40,
tâm giữa nhà, chồm lên mái — trông như biển treo rời; nhãn tên dưới nhà
trong mock toàn thành không thay được bảng trên nhà.

Đã làm lại bảng cả 10 nhà phái đúng chuẩn signs v2 (mục 8
`BAO-CAO-BANG-TEN.md`), nướng thẳng vào sprite `atlas-sects`:
ván gỗ **góc vuông**, vân gỗ ngang, đáy dưới đậm 4px, viền vàng khắc chìm
cách mép 5px, **2 giá đỡ gỗ cắm lên dầm/mái + đinh vàng**, bóng đổ 3px
xuống tường; đáy bảng ở đỉnh cửa (frame y208), mép trên chui vào dầm mái
(y174), tâm bảng theo **tâm cửa** (x139); chữ Noto Serif Bold 20px frame
(~18,8px trên màn hình ở zoom ×1, nhà vẽ 300/320). Tên trên bảng = tên
phái trong `sects.json`, khớp `map.json` `sectHouses[].sect` 10/10; nhãn
dưới nhà trong mock toàn thành đúng tên phái nhưng chỉ là nhãn phụ — trong
game không có nhãn dưới nhà phái, bảng trên nhà là chính.

Mock v2: `mock-sects2-nha.png` (zoom Thiếu Lâm Kim / Nga Mi Thủy / Võ Đang
Thổ), `mock-sects2-thanh.png` (toàn thành). Mock v1 giữ làm hồ sơ "trước".
Cổng 0 v2: đủ 10 bảng/10 nhà, tên đúng, palette lock 15–16 màu/nhà
(`GATE0-SECTS-REPORT.json` version 2). Không sửa `client.js` trong đợt này
(bảng nướng trong sprite; fallback canvas khi cờ tắt giữ nguyên như nhà
khu). **Chưa push**, sau cờ `?art=moi2`, mặc định TẮT.

## v3 — 22 nhà theo ảnh chuẩn Huy 12:17 + 12:18, bỏ nhà Ngự Cát 12:20 (08/12/2026)

Huy gửi ảnh chuẩn 12:17 ("bảng kiểu này nè"), làm rõ 12:18: chỉ lấy kiểu
nhà + bảng hoành phi + ký hiệu mỗi phái, **bỏ hẳn hồ sen/nước** (Nga Mi
không nước, không chậu sen), áp dụng cho **tất cả nhà còn lại**. Huy lệnh
12:20: **bỏ nhà Ngự Cát vật lý** — Ngự Cát chỉ còn ô cố định trên giao diện.

Đã dựng lại **22 nhà** (10 nhà phái + 12 nhà khu) một chuẩn: công trình
chi tiết painterly có sân/tường bao, trang trí riêng từng phái/khu, bảng
hoành phi gỗ chữ vàng gắn dưới mái hiên trên cửa dính liền mặt tiền, huy
hiệu ký hiệu cạnh bảng (phái: sen/cờ thương/quạt/rắn/kiếm đèn lồng/liềm
tuyết/gậy hồ lô/đao lửa/thái cực/sét kiếm; khu: cuộn giấy/thảo dược/khiên/
bia/cân/kiếm chéo/đe búa/cối thuốc/cờ/cờ lớn/hoa đào/vò rượu). Ảnh chuẩn
chỉ làm chuẩn phong cách, không dán vào game. Sprite 448x320, chữ bảng
21px đọc rõ zoom x1, palette khoá 16 màu (13–16 màu/nhà, Cổng 0 đạt,
`GATE0-SECTS-REPORT.json` version 3, atlas 1832x1976 md5
`410d370c536a85440b6f998a2d493e8e`).

Ô đất: sprite 448 rộng vừa bố cục hiện tại — khoảng cách tâm nhà gần nhất
500 (khe 52), hàng nhà phái cách nhau 350 theo Y, không chồng sprite,
không chắn đường/cổng; **không cần nới ô**. Vùng bấm nới trong code thành
380x300 theo sprite (footprint map giữ nguyên w150/h161).

Gỡ nhà Ngự Cát: xoá `thanhMoi.nguCat` khỏi `map.json`, gỡ render/bảng
tên/click nhà Ngự Cát + đường đá cổng Tây vẽ theo `M.nguCat.x` (nay đường
ra cổng dài 420) + `zones()` hook trong `client.js`; ô giao diện Ngự Cát
(`#vlNguCat`, shop) giữ nguyên. Grep `M.nguCat|sign_ngucat` trong
client/map/server = 0 (chỉ còn biến ô giao diện). Frame `sign_ngucat`
trong atlas-signs thành thừa, không còn code dùng — dọn ở đợt signs sau.

Chống va chạm Đợt B: đọc tươi `client.js` trước sửa, chỉ sửa phần nhà/
bố cục; sau sửa `drawSign` còn 5, `attack` còn 7, `vlNguCat` còn 2.
Kiểm: `node --check` client + art2-sects-data OK; máy chủ local
`/health` ok 12.686 thực thể, clientErrors 0; map qua HTTP không còn
nguCat, đủ 12 nhà khu + 10 nhà phái. Chưa kiểm 0 lỗi console trên trình
duyệt thật (headless bị LNA chặn localhost). `art2-sects-data.js` 1,8 MB
(base64 atlas) — cân nhắc lazy-load nếu Huy thấy nặng.

Mock: `mock-sects3-nha.png` (Thiếu Lâm/Nga Mi/Võ Đang), `mock-zone3-nha.png`
(Thợ rèn/Ngô thần y/Lôi đài/Khu mua bán), `mock-sects3-thanh.png` (toàn
thành, không nhà Ngự Cát). Sau cờ `?art=moi2`, mặc định TẮT, **chưa push**,
chờ Huy duyệt mắt.

## v4 — Bảng tên đồng bộ với từng nhà (Huy sửa 12:50 ngày 08/12/2026)

Huy: "cái biển đồng bộ với nhà luôn mà". Bản v3 bảng tên 22 nhà giống hệt
nhau (ván tối + chữ vàng) trong khi mỗi nhà một kiểu/màu mái. Đã làm lại
bảng cả 22 nhà phối với chính nhà đó — màu nền/vân/viền/chữ/đáy/giá đỡ/
đinh + hoa văn mép bảng theo mái, trang trí và tính chất nhà; vẫn hoành
phi dưới mái hiên dính liền mặt tiền, giá đỡ + bóng đổ, chữ 21px đọc rõ
zoom x1, huy hiệu ký hiệu cạnh bảng giữ nguyên. Chỉ dùng 16 màu palette
khoá (22 tông bảng riêng, 15 màu nền khác nhau).

Nhà phái: Thiếu Lâm sơn son thếp vàng theo mái vàng Kim · Thiên Vương lam
sẫm cờ hiệu · Đường Môn xanh rừng Mộc lá quạt · Ngũ Độc xanh độc vảy rắn ·
Nga Mi lam Thủy sóng nước · Thúy Yên lam băng tuyết · Cái Bang gỗ mộc vá
chằng · Thiên Nhẫn đỏ lửa Hỏa · Võ Đang đá xám Thổ mạch đá · Côn Lôn đá
đen tia sét vàng. Nhà khu: Nhà nhiệm vụ giấy cuộn · Dã Tẩu gỗ nhạt thảo
dược · Nhà Thủ Thành đá xám khiên · Sân tập gỗ sáng bia · Khu mua bán
vàng kim tiền · Nhà lôi đài gỗ tối viền đỏ · Thợ rèn sắt đen than lửa ·
Ngô thần y giấy thuốc lam thảo · Nhà bang phái lam cờ · Nhà bang hội lam
sẫm cờ lớn · Vườn đào đào hồng · Chủ tửu lâu gỗ tối dây rượu.

Build: `tools/build-sects-v3.py` (bảng tông `THEMES` theo từng nhà) dựng
lại `atlas-sects.png` (1832x1976, md5 `d397c29bb7d169910b445098ed022dd8`)
+ `art2-sects-data.js`. Cổng 0 v4 đạt: đủ 22 nhà/22 bảng tên đúng, palette
lock toàn bộ (13–16 màu/nhà), `GATE0-SECTS-REPORT.json` version 4 (ghi
tông + màu bảng từng nhà). Không sửa `client.js` (bảng nướng trong
sprite; md5 client giữ `947db189…`, grep `drawSign` 5 / `attack` 7 /
`vlNguCat` 2 không đổi). Kiểm: `node --check` client + art2-sects-data
OK; máy chủ local cổng 8095 `/health` ok 12.686 thực thể, clientErrors 0,
file atlas/data mới trả 200 (manifest còn lệch hash `public/index.html`
của lane khác, không đụng). Chưa kiểm 0 lỗi console trên trình duyệt
thật (headless bị LNA chặn localhost).

Mock: `mock-sects4-nha.png` (5 nhà phái đủ 5 hệ), `mock-zone4-nha.png`
(Thợ rèn/Ngô thần y/Vườn đào/Khu mua bán), `mock-sects4-thanh.png` (toàn
thành); script `tools/make-sects4-mock.py`. Sau cờ `?art=moi2`, mặc định
TẮT, **chưa push**, chờ Huy duyệt mắt.

## v5 — Biển gỗ mặt tiền theo đúng ảnh chuẩn (Huy nhắc lại 13:09 ngày 08/12/2026)

Huy gửi lại ảnh chuẩn: "có ảnh tham chiếu mà làm vẫn không đồng bộ được
cái biển vậy?" Lỗi v4: biển là tấm chữ nhật phẳng quay thẳng ra người
xem, màu bão hoà, to, dán lên nhà. Đã làm lại biển cả 22 nhà đúng chuẩn
ảnh: bảng gỗ nhỏ (104–151x30px trong khung 448x320) gắn trên mặt tiền
dưới mái hiên, nghiêng phối cảnh theo mặt tường (mép trên xuôi xuống
phải 7% chiều rộng, cạnh phải ngắn còn 86%), gỗ nâu có thớ/vát mép/độ
dày ván/móc treo vàng lên dầm, chữ vàng khắc 15–18px đọc được zoom x1,
hoa văn góc vàng; tông gỗ + điểm nhấn nhỏ hài hoà từng nhà (Thiếu Lâm
gỗ ấm + vàng, Nga Mi gỗ + lam, Võ Đang gỗ + xám...) nhưng vẫn là bảng gỗ
thật, không tấm màu phẳng. Huy hiệu tròn cạnh biển trên mặt tiền, hơi
ép ngang theo phối cảnh; ký hiệu Thiếu Lâm chưởng ấn, Nga Mi sen vàng
trên đĩa lam, Võ Đang thái cực khớp ảnh chuẩn. Đã đặt cạnh ảnh chuẩn
đối chiếu trực tiếp 3 nhà Thiếu Lâm/Nga Mi/Võ Đang khi làm.

Build: `tools/build-sects-v3.py` (bảng `BOARD_STYLE` + biển gỗ phối cảnh)
dựng lại `atlas-sects.png` (1832x1976, md5
`204a911e74c24e8e247115185ea41f95`) + `art2-sects-data.js`. Cổng 0 v5
đạt: đủ 22 nhà/22 biển tên đúng, palette lock toàn bộ (13–16 màu/nhà),
`GATE0-SECTS-REPORT.json` version 5. Không sửa `client.js` (biển nướng
trong sprite; md5 client giữ `947db189…`, grep `drawSign` 5 / `attack` 7
/ `vlNguCat` 2 không đổi). Kiểm: `node --check` client + art2-sects-data
OK; manifest đồng bộ hash 4 file nhà phái. Chưa kiểm 0 lỗi console trên
trình duyệt thật (headless bị LNA chặn localhost) — cần mắt Huy trên
Chrome thật sau push gộp.

Mock: `mock-sects5-nha.png` (Thiếu Lâm/Nga Mi/Võ Đang đúng 3 nhà ảnh
chuẩn), `mock-zone5-nha.png` (Thợ rèn/Ngô thần y/Vườn đào/Khu mua bán),
`mock-sects5-thanh.png` (toàn thành); script `tools/make-sects5-mock.py`.
Sau cờ `?art=moi2`, mặc định TẮT, **chưa push**, chờ Huy duyệt mắt.
