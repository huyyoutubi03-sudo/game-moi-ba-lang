#!/usr/bin/env python3
"""Build du lieu demo thanh Ba Lang moi (?thanh=moi) — Huy duyet 23:02 07/12/2026.

Chi THEM key 'thanhMoi' vao public/map.json; KHONG sua bat cu key nao khac
(outer/town/wall/objects/townObjects) va KHONG dong den art (map53/map37).
Nguon: TONG-HOP-THANH-BA-LANG-MOI.md + bo sung 22:37 (8 vong chu nhat),
22:41 (bot sap, lau diem nhan), 22:48 (bo ho nuoc), 23:02 (duyet mat).

Thanh moi (tam 16000,16000, cung rect thanh cu):
  - Tuong da xam hinh chu nhat, 4 cong vuong giong het (o 420x420,
    anh cong that o/182.png ve vuong 161x161), moi cong 1 Xa phu.
  - Giua thanh: quang truong da rong + lau lon lam diem nhan (KHONG ho nuoc
    — Huy khong thich nuoc trong thanh). Quang truong phu kin ao cu
    (tile 21-22 x ty13: x 7635-7927, y 8146-8438).
  - 12 nha khu co bien hieu (6 loi + 6 goc; Le quan mac dinh KHONG lam) +
    shop Ngu Cat ngoai cong tay (ban Tieu Kip Tan 50.000).
  - 8 vong chu nhat dong tam ngoai thanh, moi vong 1 tang quai
    (V1 1-125 ... V8 876-999, chia deu cap 999).
  - Bien o ria dao: tile nuoc map53 san co (hang 0/9, cot 15) + dai mirror
    — KHONG can du lieu them.
"""
import json
import os
import shutil
import sys

MANIFEST = '/home/hatch/workspace/game-moi-ba-lang/public/map.json'
BACKUP = '/tmp/map.json.before-thanh-moi'

CX, CY = 16000, 16000
GATE_SIZE = 161          # anh cong o/182.png (297x322) ve vuong 161x161
HOUSE_W, HOUSE_H = 150, 161   # mat tien nha khu dung lai anh cong, gan vuong
PLAZA = {'x0': 15400, 'y0': 15550, 'x1': 16600, 'y1': 16450}
PAVILION = {'x': 16000, 'y': 16000, 'size': 340}

HOUSES = [
    # (id, ten, mo ta, x, y, vi tri)
    ('nhiemvu', 'Nhà nhiệm vụ',
     'NPC Lão Trương — chuỗi nhiệm vụ “Vòng Săn Ba Lăng”: săn boss theo chỉ tiêu từng chương.',
     15550, 15450, 'Bắc'),
    ('datTau', 'Dã Tẩu', 'Nhiệm vụ ngày.', 16450, 15450, 'Bắc'),
    ('tongkim', 'Nhà Tống Kim',
     'Báo danh Tống Kim + đổi thưởng ở shop Quan Binh. Đánh 10:50 / 12:50 / 16:50 / 22:00.',
     15550, 16550, 'Nam'),
    ('santap', 'Sân tập',
     'Võ sư + cọc gỗ, bao cát, mộc nhân để luyện tay.', 16450, 16550, 'Nam'),
    ('muaban', 'Khu mua bán',
     'Shop chung: bán đồ trắng, thuốc; mua lại đồ rác.', 16850, 15560, 'Đông'),
    ('loiDai', 'Nhà lôi đài',
     'Đăng ký tỷ võ 1v1 + lôi đài party 3v3 (thứ Bảy 20:00). Sân đấu: quảng trường đá giữa thành.',
     16850, 15880, 'Đông'),
    ('thoren', 'Thợ rèn', 'Rèn và sửa đồ.', 16850, 16200, 'Đông'),
    ('thany', 'Ngô thần y', 'Hiệu thuốc: mua thuốc hồi máu.', 16850, 16480, 'Đông'),
    ('bangphai', 'Nhà bang phái',
     'Sảnh phái: Côn Lôn, Nga My, Ngũ Độc, Thiên Nhẫn, Thiên Vương, Thiếu Lâm, Võ Đang, Thúy Yên, Đường Môn, Cái Bang.',
     15150, 15560, 'Tây'),
    ('banghoi', 'Nhà bang hội', 'Sảnh bang hội: lập bang, quản lý bang hội.',
     15150, 15880, 'Tây'),
    ('vuondao', 'Vườn đào', 'Vườn đào của Du Cửu Châu.', 15150, 16200, 'Tây'),
    ('tuulau', 'Chủ tửu lâu', 'Tửu lâu: nghỉ chân, nghe chuyện giang hồ.',
     15150, 16480, 'Tây'),
]

XA_PHU = [  # moi cong 1 nguoi, dung canh cong (ben trong tuong)
    {'gate': 'N', 'x': 16300, 'y': 15380},
    {'gate': 'S', 'x': 16300, 'y': 16620},
    {'gate': 'W', 'x': 15030, 'y': 15700},
    {'gate': 'E', 'x': 16970, 'y': 15700},
]

NGU_CAT_CANDIDATES = [(14600, 16000), (14550, 15900), (14650, 16150)]


def ring_of_level(level):
    """Vong (1-8) chua cap level: chia deu 999 cap, moi vong ~125 cap."""
    r = (level - 1) // 125 + 1
    return 8 if r > 8 else r


def band_ring(i):
    """Vong chua bac i (0-19): bac i = cap [i*50+1, (i+1)*50-1] (bac 19: 950-999)."""
    mid = i * 50 + 25
    return ring_of_level(mid)


def main():
    with open(MANIFEST, encoding='utf-8') as f:
        m = json.load(f)
    if 'thanhMoi' in m:
        print('thanhMoi da co — ghi de bang du lieu moi (khong sua key khac)')
    shutil.copyfile(MANIFEST, BACKUP)
    T, W = m['town'], m['wall']
    tx0, ty0, tx1, ty1 = W['x0'], W['y0'], W['x1'], W['y1']
    hx0, hy0 = (tx1 - tx0) / 2.0, (ty1 - ty0) / 2.0

    # 8 vong chu nhat dong tam: ranh gioi x2 theo be rong so voi ban 16k
    # (moi vong rong gap doi, dien tich gap 4) — lay nua rong vong o ban
    # 16k (noi suy tu rect thanh ra ria 8000) roi nhan doi.
    rings = []
    prev = {'x0': tx0, 'y0': ty0, 'x1': tx1, 'y1': ty1}
    for k in range(1, 9):
        hx = 2.0 * (hx0 + (8000 - hx0) * k / 8.0)
        hy = 2.0 * (hy0 + (8000 - hy0) * k / 8.0)
        outer = {'x0': CX - hx, 'y0': CY - hy, 'x1': CX + hx, 'y1': CY + hy}
        lvl_min = (k - 1) * 125 + 1
        lvl_max = 999 if k == 8 else k * 125
        rings.append({'id': k, 'name': 'Vòng %d' % k, 'lvlMin': lvl_min,
                      'lvlMax': lvl_max, 'outer': outer, 'inner': dict(prev)})
        prev = outer
    # 20 bac 50 cap cho Xa phu.
    bands = []
    for i in range(20):
        # Bac Huy chot: 1-49, 50-99, 100-149, ... 950-999 (bac 0 bat dau 1,
        # cac bac sau bat dau dung chan 50).
        lo = 1 if i == 0 else i * 50
        hi = 999 if i == 19 else i * 50 + 49
        bands.append({'i': i, 'min': lo, 'max': hi, 'ring': band_ring(i)})

    # Shop Ngu Cat ngoai cong tay: chon vi tri khong de len vat ngoai.
    ngu_cat = None
    for (nx, ny) in NGU_CAT_CANDIDATES:
        clash = 0
        for o in m['objects']:
            if (o['x'] < nx + HOUSE_W / 2 and o['x'] + o['w'] > nx - HOUSE_W / 2
                    and o['y'] < ny + HOUSE_H / 2
                    and o['y'] + o['h'] > ny - HOUSE_H / 2):
                clash += 1
        print(f'Ngu Cat ung vien ({nx},{ny}): {clash} vat ngoai de len')
        if clash == 0:
            ngu_cat = {'x': nx, 'y': ny}
            break
    if ngu_cat is None:
        ngu_cat = {'x': NGU_CAT_CANDIDATES[0][0], 'y': NGU_CAT_CANDIDATES[0][1]}
        print('KHONG co vi tri sach — dung ung vien 1, nha se ve DE len vat')

    houses = [{'id': h[0], 'name': h[1], 'desc': h[2], 'x': h[3], 'y': h[4],
               'w': HOUSE_W, 'h': HOUSE_H, 'side': h[5]} for h in HOUSES]

    # --- Kiem noi bo (assert) truoc khi ghi ---
    # 1. Vong long nhau + phu kin map.
    for k in range(8):
        o, inn = rings[k]['outer'], rings[k]['inner']
        assert o['x0'] < inn['x0'] and o['y0'] < inn['y0'] \
            and o['x1'] > inn['x1'] and o['y1'] > inn['y1'], rings[k]
    assert abs(rings[7]['outer']['x0']) < 0.01 and abs(rings[7]['outer']['x1'] - 32000) < 0.01
    assert abs(rings[7]['outer']['y0']) < 0.01 and abs(rings[7]['outer']['y1'] - 32000) < 0.01
    # 2. Nha trong thanh, khong de len quang truong / duong cong / cong.
    gate_roads = [  # 4 doan duong da qua cong (nhu client.js stoneRoad)
        {'x0': CX - 210, 'y0': ty0 - 60, 'x1': CX + 210, 'y1': ty0 + 90 + 60},
        {'x0': CX - 210, 'y0': ty1 - 90 - 60, 'x1': CX + 210, 'y1': ty1 + 60},
        {'x0': tx0 - 60, 'y0': CY - 210, 'x1': tx0 + 90 + 60, 'y1': CY + 210},
        {'x0': tx1 - 90 - 60, 'y0': CY - 210, 'x1': tx1 + 60, 'y1': CY + 210},
    ]

    def overlap(a, b):
        return not (a['x1'] <= b['x0'] or a['x0'] >= b['x1']
                    or a['y1'] <= b['y0'] or a['y0'] >= b['y1'])

    for h in houses:
        r = {'x0': h['x'] - h['w'] / 2, 'x1': h['x'] + h['w'] / 2,
             'y0': h['y'] - h['h'] / 2, 'y1': h['y'] + h['h'] / 2}
        assert tx0 + 90 < r['x0'] and r['x1'] < tx1 - 90, h['id']
        assert ty0 + 90 < r['y0'] and r['y1'] < ty1 - 90, h['id']
        assert not overlap(r, PLAZA), ('nha de quang truong', h['id'])
        for gr in gate_roads:
            assert not overlap(r, gr), ('nha de duong cong', h['id'])
    # 3. Quang truong phu kin ao cu (tile 21-22 x ty13).
    pond = {'x0': 15635.2, 'y0': 16145.9, 'x1': 15927.0, 'y1': 16437.8}
    assert PLAZA['x0'] <= pond['x0'] and PLAZA['y0'] <= pond['y0'] \
        and PLAZA['x1'] >= pond['x1'] and PLAZA['y1'] >= pond['y1']
    # 4. Xa phu trong thanh, canh cong (cach cong <= 500, khong de nha/duong).
    gates = {'N': (CX, ty0), 'S': (CX, ty1), 'W': (tx0, CY), 'E': (tx1, CY)}
    for xp in XA_PHU:
        gx, gy = gates[xp['gate']]
        assert abs(xp['x'] - gx) + abs(xp['y'] - gy) <= 900, xp
        assert tx0 + 90 < xp['x'] < tx1 - 90 and ty0 + 90 < xp['y'] < ty1 - 90, xp
        r = {'x0': xp['x'] - 30, 'x1': xp['x'] + 30,
             'y0': xp['y'] - 40, 'y1': xp['y'] + 40}
        for h in houses:
            hr = {'x0': h['x'] - h['w'] / 2, 'x1': h['x'] + h['w'] / 2,
                  'y0': h['y'] - h['h'] / 2, 'y1': h['y'] + h['h'] / 2}
            assert not overlap(r, hr), ('xa phu de nha', xp)
    # 5. Ngu Cat NGOAI tuong tay, tren truc cong tay (y=16000).
    assert ngu_cat['x'] + HOUSE_W / 2 < tx0, ngu_cat
    assert abs(ngu_cat['y'] - CY) <= 200, ngu_cat
    # 6. Lau trong quang truong.
    assert PLAZA['x0'] + 200 < PAVILION['x'] < PLAZA['x1'] - 200
    assert PLAZA['y0'] + 200 < PAVILION['y'] < PLAZA['y1'] - 200

    m['thanhMoi'] = {
        'version': 1,
        'wallColor': {'fill': '#6e6a63', 'mortar': 'rgba(0,0,0,0.22)',
                      'top': '#9a948a', 'merlon': '#7a746c',
                      'tower': '#544a3d', 'towerRoof': ['#6b4a35', '#7d5a41', '#8a6a4a']},
        'gate': {'size': 420, 'img': 'map37/o/182.png', 'imgSize': GATE_SIZE},
        'plaza': PLAZA,
        'pavilion': PAVILION,
        'rings': rings,
        'bands': bands,
        'houses': houses,
        'xaPhu': XA_PHU,
        'nguCat': {'x': ngu_cat['x'], 'y': ngu_cat['y'], 'w': HOUSE_W, 'h': HOUSE_H,
                   'name': 'Shop Ngự Cát',
                   'desc': 'Shop bán vật phẩm: Tiêu Kíp Tán 50.000 lượng/cái (−1 điểm PK). Tên đỏ mua được ở đây (ngoài cổng tây).'},
        'demoLevel': 1,
    }
    with open(MANIFEST, 'w', encoding='utf-8') as f:
        json.dump(m, f, ensure_ascii=False, separators=(',', ':'))
    print('OK: them key thanhMoi vao public/map.json')
    print(f'  vong: {len(rings)} (V1 {rings[0]["lvlMin"]}-{rings[0]["lvlMax"]} ... '
          f'V8 {rings[7]["lvlMin"]}-{rings[7]["lvlMax"]})')
    print(f'  nha khu: {len(houses)} + Ngu Cat o ({ngu_cat["x"]},{ngu_cat["y"]})')
    print(f'  Xa phu: {len(XA_PHU)} — bac: {len(bands)} (0: 1-49 ... 19: 950-999)')
    print(f'  quang truong: {PLAZA} / lau: {PAVILION}')


if __name__ == '__main__':
    main()
