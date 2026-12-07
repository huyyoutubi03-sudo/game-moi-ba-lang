#!/usr/bin/env python3
"""Build map art for game-moi-ba-lang from old-game maps (Huy order 07/12/2026).

Sources (read-only, never modified):
  - Outer terrain + scenery: Ba Lang Huyen = map 53
    ~/workspace/vl1-deploy/assets/web/map/full/53/  (17x10 tiles 768px, 1784 objs)
  - Town (centre): Bien Kinh = map 37 town block
    ~/workspace/vl1-deploy/assets/web/map/full/37/  (tiles tx16..30, ty7..16 + objs)
    + gatehouse image o/182.png (verified: roofed gate structure)

Output: ~/workspace/game-moi-ba-lang/public/map53/ + public/map37/ + public/map.json

Transform (no distortion, uniform scale):
  - Outer: S_OUT = 32000/13056 = 2.4509804, tile 768 -> 1882.353 new units.
    17 cols fill width exactly; 10 rows = 18823.5 tall, centred vertically
    (oy = 6588.2). Top/bottom bands mirror edge rows (old game's lotBien idea).
    Black column tx=16 mirrors tx=15. Black tiles are skipped (mini shows through).
  - Town: block tx16..30 x ty7..16 (15x10 tiles = 11520x7680 old px),
    S_TOWN = 0.19 -> 2188.8 x 1459.2, centred at (16000,16000):
    town rect x 14905..17094, y 15270..16729 (half-diagonal 1321 < V0 r1500).
    Black tiles skipped (mini shows through).
  - Objects: same transforms; outer objects near top/bottom edges get
    mirrored copies into the bands. Line objects keep ax,ay,bx,by.
"""
import json
import os
import shutil
import sys

from PIL import Image

SRC53 = '/home/hatch/workspace/vl1-deploy/assets/web/map/full/53'
SRC37 = '/home/hatch/workspace/vl1-deploy/assets/web/map/full/37'
OUT = '/home/hatch/workspace/game-moi-ba-lang/public'
TILE_PX = 512
TILE_Q = 80

S_OUT = 32000 / 13056
OY_OUT = (32000 - 7680 * S_OUT) / 2.0
TILE_OUT = 768 * S_OUT  # 1882.353
S_TOWN = 0.19
TOWN_TX0, TOWN_TY0, TOWN_COLS, TOWN_ROWS = 16, 7, 15, 10
TOWN_OX = 16000 - (TOWN_COLS * 768 * S_TOWN) / 2.0
TOWN_OY = 16000 - (TOWN_ROWS * 768 * S_TOWN) / 2.0
print(f'S_OUT={S_OUT:.6f} OY_OUT={OY_OUT:.1f} TILE_OUT={TILE_OUT:.1f}')
print(f'TOWN_OX={TOWN_OX:.1f} TOWN_OY={TOWN_OY:.1f} town rect '
      f'{TOWN_OX:.0f}..{TOWN_OX + TOWN_COLS * 768 * S_TOWN:.0f} x '
      f'{TOWN_OY:.0f}..{TOWN_OY + TOWN_ROWS * 768 * S_TOWN:.0f}')


def tile_stats(path):
    """mean brightness + variance on a small downscale; black if mean<12."""
    im = Image.open(path).convert('L').resize((32, 32))
    px = list(im.getdata())
    mean = sum(px) / len(px)
    var = sum((v - mean) ** 2 for v in px) / len(px)
    return mean, var


def quad_mask(path):
    """Mask cac goc phan tu den cua 1 tile (bit 1=TL 2=TR 4=BL 8=BR).
    Do 07/12/2026: bien den khop nua o — gia tri den/goc o thanh chi co
    {0, 0.01, 0.47, 0.79, 0.97, 0.98, 1.0} (do tren 135 o giu lai).
    Nguong 0.40: cat ca 2 goc le (16_14 BL=47%, 17_15 BR=79%), chi chua
    lai nhieu JPEG <=1%/goc (khong nhin thay). Goc cat bo thi client lo
    lop duoi (co ngoai / mini xanh) thay vi de nguyen mang den."""
    im = Image.open(path).convert('L').resize((128, 128))
    px = list(im.getdata())
    mask = 0
    for qi, (x0, y0) in enumerate([(0, 0), (64, 0), (0, 64), (64, 64)]):
        n = 0
        for y in range(y0, y0 + 64):
            for x in range(x0, x0 + 64):
                if px[y * 128 + x] < 16:
                    n += 1
        if n / 4096 >= 0.40:
            mask |= 1 << qi
    return mask


def build_tiles(src_dir, out_dir, tx0, tx1, ty0, ty1):
    os.makedirs(out_dir, exist_ok=True)
    kept, skipped, quad = [], [], {}
    for ty in range(ty0, ty1 + 1):
        for tx in range(tx0, tx1 + 1):
            p = os.path.join(src_dir, f'{tx}_{ty}.jpg')
            if not os.path.exists(p):
                skipped.append((tx, ty, 'missing'))
                continue
            mean, _ = tile_stats(p)
            if mean < 12:
                skipped.append((tx, ty, 'black'))
                continue
            mask = quad_mask(p)
            if mask:
                quad[(tx, ty)] = mask
            im = Image.open(p).convert('RGB').resize((TILE_PX, TILE_PX), Image.LANCZOS)
            im.save(os.path.join(out_dir, f'{tx}_{ty}.jpg'), quality=TILE_Q)
            kept.append((tx, ty))
    return kept, skipped, quad


def copy_used_pngs(src_dir, objs_json, used_idx, out_dir):
    os.makedirs(out_dir, exist_ok=True)
    total = 0
    for i in sorted(used_idx):
        f = objs_json['imgs'][i][0]
        src = os.path.join(src_dir, f)
        dst = os.path.join(out_dir, os.path.basename(f))
        shutil.copyfile(src, dst)
        total += os.path.getsize(dst)
    return len(used_idx), total


def xform_obj(o, imgs, scale, ox, oy):
    """[i,x,y,ax,ay(,bx,by)] old px -> new units. Returns dict or None."""
    i = o[0]
    w, h = imgs[i][1], imgs[i][2]
    d = {'i': i, 'x': o[1] * scale + ox, 'y': o[2] * scale + oy,
         'w': w * scale, 'h': h * scale,
         'ax': o[3] * scale + ox, 'ay': o[4] * scale + oy,
         'key': o[4] * scale + oy}
    if len(o) > 5:
        d['bx'] = o[5] * scale + ox
        d['by'] = o[6] * scale + oy
        d['key'] = (o[4] + o[6]) / 2 * scale + oy
        d['line'] = True
    return d


# ---------- Outer: map 53 ----------
o53 = json.load(open(os.path.join(SRC53, 'objects.json')))
kept53, skip53, quad53 = build_tiles(SRC53, os.path.join(OUT, 'map53'),
                                     0, 16, 0, 9)
print(f'53 tiles: kept {len(kept53)}, skipped {len(skip53)} {skip53[:12]}')
print(f'53 quad-den (chi ghi log, KHONG dua vao manifest — mini ngoai den '
      f'92% o hang 0 nua tren nen cat goc van lo den, can sua rieng): '
      f'{sorted(quad53.items())}')
shutil.copyfile(os.path.join(SRC53, 'mini.jpg'), os.path.join(OUT, 'map53', 'mini.jpg'))

outer_objs, used53 = [], set()
for o in o53['objs']:
    d = xform_obj(o, o53['imgs'], S_OUT, 0, OY_OUT)
    if d['x'] < -600 or d['x'] > 32600 or d['y'] < -600 or d['y'] > 32600:
        continue
    outer_objs.append(d)
    used53.add(o[0])
# Mirrored copies into top/bottom bands (objects near the map edges).
mirrored = 0
for d in list(outer_objs):
    if d['y'] < OY_OUT + 1200:  # near top edge -> mirror into top band
        m = dict(d)
        my = 2 * OY_OUT - d['y']
        m['y'] = my
        m['ay'] = 2 * OY_OUT - d['ay']
        if 'by' in m:
            m['by'] = 2 * OY_OUT - d['by']
        m['key'] = 2 * OY_OUT - d['key']
        if 0 <= my <= OY_OUT:
            outer_objs.append(m)
            mirrored += 1
    elif d['y'] > (32000 - OY_OUT) - 1200:  # near bottom edge
        b = 32000 - OY_OUT
        m = dict(d)
        my = 2 * b - d['y']
        m['y'] = my
        m['ay'] = 2 * b - d['ay']
        if 'by' in m:
            m['by'] = 2 * b - d['by']
        m['key'] = 2 * b - d['key']
        if b <= my <= 32000:
            outer_objs.append(m)
            mirrored += 1
n53, bytes53 = copy_used_pngs(SRC53, o53, used53, os.path.join(OUT, 'map53', 'o'))
print(f'53 objs: {len(outer_objs)} (mirrored {mirrored}), PNGs {n53}, {bytes53 / 1e6:.1f} MB')

# ---------- Town: map 37 block ----------
o37 = json.load(open(os.path.join(SRC37, 'objects.json')))
kept37, skip37, quad37 = build_tiles(SRC37, os.path.join(OUT, 'map37'),
                                     TOWN_TX0, TOWN_TX0 + TOWN_COLS - 1,
                                     TOWN_TY0, TOWN_TY0 + TOWN_ROWS - 1)
print(f'37 town tiles: kept {len(kept37)}, skipped {len(skip37)} {skip37[:20]}')
print(f'37 quad-den: {len(quad37)} o {sorted(quad37.items())}')
shutil.copyfile(os.path.join(SRC37, 'mini.jpg'), os.path.join(OUT, 'map37', 'mini.jpg'))

TX0_OLD, TX1_OLD = TOWN_TX0 * 768, (TOWN_TX0 + TOWN_COLS) * 768
TY0_OLD, TY1_OLD = TOWN_TY0 * 768, (TOWN_TY0 + TOWN_ROWS) * 768
town_objs, used37 = [], set()
for o in o37['objs']:
    if not (TX0_OLD <= o[1] <= TX1_OLD and TY0_OLD <= o[2] <= TY1_OLD):
        continue
    # SUA LOI 07/12/2026: toa do vat trong objects.json goc la TUYET DOI theo
    # toan map 37 (px), phai tru goc block (TX0_OLD, TY0_OLD) TRUOC khi scale
    # roi moi cong TOWN_OX/TOWN_OY. Ban cu quen tru -> toan bo 3152 vat thanh
    # lech (+2334.7, +1021.4), roi ra ngoai thanh ve phia dong/nam.
    oo = [o[0], o[1] - TX0_OLD, o[2] - TY0_OLD, o[3] - TX0_OLD, o[4] - TY0_OLD]
    if len(o) > 5:
        oo += [o[5] - TX0_OLD, o[6] - TY0_OLD]
    d = xform_obj(oo, o37['imgs'], S_TOWN, TOWN_OX, TOWN_OY)
    d['town'] = True
    town_objs.append(d)
    used37.add(o[0])
n37, bytes37 = copy_used_pngs(SRC37, o37, used37, os.path.join(OUT, 'map37', 'o'))
print(f'37 town objs: {len(town_objs)}, PNGs {n37}, {bytes37 / 1e6:.1f} MB')

# Gatehouses: real 37 gate image o/182.png at the 4 mid-side gates.
# (182 is already among town objs; gates reference it by file name.)
gate_w, gate_h = o37['imgs'][182][1], o37['imgs'][182][2]
wall = {'x0': TOWN_OX, 'y0': TOWN_OY,
        'x1': TOWN_OX + TOWN_COLS * 768 * S_TOWN,
        'y1': TOWN_OY + TOWN_ROWS * 768 * S_TOWN,
        'thick': 90, 'gate': 420,
        'gateImg': 'map37/o/182.png', 'gateW': gate_w * 0.5, 'gateH': gate_h * 0.5}
print('wall rect:', {k: round(v) if isinstance(v, float) else v for k, v in wall.items()})

manifest = {
    'outer': {'scale': S_OUT, 'ox': 0, 'oy': OY_OUT, 'tile': TILE_OUT,
              'cols': 17, 'rows': 10, 'dir': 'map53',
              'mini': 'map53/mini.jpg',
              'miniRect': [0, OY_OUT, 32000, 7680 * S_OUT]},
    'town': {'scale': S_TOWN, 'ox': TOWN_OX, 'oy': TOWN_OY,
             'tile': 768 * S_TOWN, 'tx0': TOWN_TX0, 'ty0': TOWN_TY0,
             'cols': TOWN_COLS, 'rows': TOWN_ROWS, 'dir': 'map37',
             'mini': 'map37/mini.jpg',
             'miniRect': [TX0_OLD, TY0_OLD, TX1_OLD - TX0_OLD, TY1_OLD - TY0_OLD],
             'miniSize': [28416, 19968],
             'skipTiles': [[int(a), int(b)] for a, b, _ in skip37],
             # O den mot phan: [tx, ty, mask] mask bit 1=TL 2=TR 4=BL 8=BR
             # (bit 1 = goc den). Client chi ve cac goc khong den; goc den
             # lo tile co map53 ben duoi. Do 07/12/2026, xem
             # tools/ket-qua-do-den-o-thanh.json.
             'blackQ': [[int(tx), int(ty), int(m)] for (tx, ty), m in
                        sorted(quad37.items())]},
    'wall': wall,
    'skipTilesNote': 'town black tiles are in manifest town.skipTiles',
    'objects': outer_objs,
    'townObjects': town_objs,
}
with open(os.path.join(OUT, 'map.json'), 'w', encoding='utf-8') as f:
    json.dump(manifest, f, ensure_ascii=False, separators=(',', ':'))
print('manifest: public/map.json')

# Totals
total = 0
for root, _, files in os.walk(os.path.join(OUT, 'map53')):
    total += sum(os.path.getsize(os.path.join(root, x)) for x in files)
for root, _, files in os.walk(os.path.join(OUT, 'map37')):
    total += sum(os.path.getsize(os.path.join(root, x)) for x in files)
total += os.path.getsize(os.path.join(OUT, 'map.json'))
print(f'TOTAL map art: {total / 1e6:.1f} MB')
