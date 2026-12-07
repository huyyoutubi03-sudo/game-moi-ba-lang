#!/usr/bin/env python3
"""Do ti le den tung tile thanh (map37 block tx16-30, ty7-16) + mau mini o cung vi tri.
Dung de quyet dinh dua o nao vao skipTiles (lo mini/co ngoai) hay mirror.
Chay: python3 tools/do-den-o-thanh.py
Ghi: tools/ket-qua-do-den-o-thanh.json
"""
import json
import os

from PIL import Image

ROOT = '/home/hatch/workspace/game-moi-ba-lang/public'
TOWN_DIR = os.path.join(ROOT, 'map37')
MINI = os.path.join(ROOT, 'map37', 'mini.jpg')
OUT = '/home/hatch/workspace/game-moi-ba-lang/tools/ket-qua-do-den-o-thanh.json'

TX0, TY0, COLS, ROWS = 16, 7, 15, 10
MINI_W_LOGICAL, MINI_H_LOGICAL = 28416, 19968  # map37: 37x26 tile 768px
BLACK_T = 16  # pixel coi la den neu L < 16


def frac_black(im):
    """im: PIL L. Tra ve ti le pixel L < BLACK_T."""
    px = list(im.getdata())
    n = len(px)
    return sum(1 for v in px if v < BLACK_T) / n


def main():
    mini = Image.open(MINI)
    mw, mh = mini.size
    mini_l = mini.convert('L')
    print(f'mini.jpg thuc: {mw}x{mh} (logical {MINI_W_LOGICAL}x{MINI_H_LOGICAL})')
    rows = []
    for ty in range(TY0, TY0 + ROWS):
        for tx in range(TX0, TX0 + COLS):
            p = os.path.join(TOWN_DIR, f'{tx}_{ty}.jpg')
            if not os.path.exists(p):
                rows.append({'tx': tx, 'ty': ty, 'missing': True,
                             'black': 1.0, 'mean': 0.0,
                             'mini_black': 1.0, 'mini_rgb': [0, 0, 0]})
                continue
            im = Image.open(p).convert('L')
            # downscale 512 -> 64 cho nhanh, ti le den khong doi dang ke
            small = im.resize((64, 64))
            black = frac_black(small)
            mean = sum(small.getdata()) / (64 * 64)
            # vung mini tuong ung o (tx,ty): ti le theo toa do logical
            x0 = int(tx * 768 / MINI_W_LOGICAL * mw)
            x1 = int((tx + 1) * 768 / MINI_W_LOGICAL * mw)
            y0 = int(ty * 768 / MINI_H_LOGICAL * mh)
            y1 = int((ty + 1) * 768 / MINI_H_LOGICAL * mh)
            crop = mini.crop((x0, y0, x1, y1))
            crop_l = crop.convert('L').resize((32, 32))
            mini_black = frac_black(crop_l)
            rgb = crop.resize((8, 8)).convert('RGB')
            px = list(rgb.getdata())
            mr = sum(c[0] for c in px) / len(px)
            mg = sum(c[1] for c in px) / len(px)
            mb = sum(c[2] for c in px) / len(px)
            rows.append({'tx': tx, 'ty': ty, 'missing': False,
                         'black': round(black, 3), 'mean': round(mean, 1),
                         'mini_black': round(mini_black, 3),
                         'mini_rgb': [round(mr), round(mg), round(mb)]})
    heavy = [r for r in rows if r['black'] >= 0.10]
    print(f'tong {len(rows)} o thanh; den >=10%: {len(heavy)} o')
    for r in sorted(heavy, key=lambda r: -r['black']):
        print(f"  {r['tx']}_{r['ty']}: den={r['black']:.0%} mean={r['mean']} "
              f"mini_den={r['mini_black']:.0%} mini_rgb={r['mini_rgb']} "
              f"{'THIEU FILE' if r.get('missing') else ''}")
    # Ngoai: tile map53 nam duoi thanh (world 6905..9094 x 7270..8730)
    print('--- tile ngoai duoi thanh (map53) ---')
    for (tx, ty) in [(7, 4), (8, 4), (9, 4), (7, 5), (8, 5), (9, 5)]:
        p = os.path.join(ROOT, 'map53', f'{tx}_{ty}.jpg')
        if not os.path.exists(p):
            print(f'  map53/{tx}_{ty}.jpg THIEU')
            continue
        im = Image.open(p).convert('L').resize((32, 32))
        print(f'  map53/{tx}_{ty}.jpg: den={frac_black(im):.0%} '
              f'mean={sum(im.getdata()) / 1024:.0f}')
    # Ngoai hang 0 (bien bac map53): goc phan tu den + mau mini o cung vi tri.
    # Ghi de lam bang chung: cat goc o day van lo mini den ben duoi nen
    # KHONG ap dung co che blackQ cho tile ngoai trong dot nay.
    print('--- tile ngoai hang 0 (bien bac) + mini map53 ---')
    outer_row0 = []
    for tx in range(16):
        p = os.path.join(ROOT, 'map53', f'{tx}_0.jpg')
        if not os.path.exists(p):
            outer_row0.append({'tx': tx, 'ty': 0, 'missing': True})
            continue
        im = Image.open(p).convert('L').resize((128, 128))
        px = list(im.getdata())

        def q(x0, y0):
            n = 0
            for y in range(y0, y0 + 64):
                for x in range(x0, x0 + 64):
                    if px[y * 128 + x] < BLACK_T:
                        n += 1
            return round(n / 4096, 3)
        outer_row0.append({'tx': tx, 'ty': 0, 'missing': False,
                           'quad': [q(0, 0), q(64, 0), q(0, 64), q(64, 64)]})
    print('  quad [TL,TR,BL,BR] hang 0:',
          [(r['tx'], r['quad']) for r in outer_row0 if not r.get('missing')])
    mini53 = Image.open(os.path.join(ROOT, 'map53', 'mini.jpg'))
    mw53, mh53 = mini53.size  # logical 13056x7680
    mini53_row0 = {}
    for name, (ly0, ly1) in {'top_half': (0, 384), 'bottom_half': (384, 768)}.items():
        c = mini53.crop((0, int(ly0 / 7680 * mh53), mw53,
                         int(ly1 / 7680 * mh53))).convert('L').resize((64, 32))
        px = list(c.getdata())
        mini53_row0[name] = {'black': round(sum(1 for v in px if v < BLACK_T) / len(px), 3),
                             'mean': round(sum(px) / len(px), 1)}
    print('  mini53 hang 0:', mini53_row0)
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump({'black_threshold': BLACK_T, 'tiles': rows,
                   'outer_row0_quad': outer_row0,
                   'outer_row0_mini': mini53_row0}, f,
                  ensure_ascii=False, indent=1)
    print('ghi', OUT)


if __name__ == '__main__':
    main()
