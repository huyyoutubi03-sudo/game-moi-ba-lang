#!/usr/bin/env python3
# make-char-mock.py — Mock kiểm mắt nhân vật 4 hướng (Giai đoạn 2).
# Vẽ TỪ ATLAS (atlas-char.png + atlas-char.json) để chứng minh tọa độ JSON
# đúng: 10 phái x 5 cột = walk_front_0 | walk_back_0 | walk_side_0 |
# walk_side_4 (kiểm khung 4 cùng hướng mặt với khung 0, không lật trong
# sheet) | walk_side_0 lật ngang (hướng trái trong game).
# Ra: art2-raw/nhan-vat/mock-4-huong.png (chỉ mock, KHÔNG đẩy live).
import json
import os

from PIL import Image, ImageDraw, ImageFont

ROOT = '/home/hatch/workspace/game-moi-ba-lang'
OUT = os.path.join(ROOT, 'public', 'art2')
MOCK = os.path.join(ROOT, 'art2-raw', 'nhan-vat', 'mock-4-huong.png')

SECTS = [
    ('thieulam', 'Thiếu Lâm'), ('thienvuong', 'Thiên Vương'),
    ('duongmon', 'Đường Môn'), ('ngudoc', 'Ngũ Độc'),
    ('ngami', 'Nga Mi'), ('thuyyen', 'Thúy Yên'),
    ('caibang', 'Cái Bang'), ('thiennhan', 'Thiên Nhẫn'),
    ('vodang', 'Võ Đang'), ('conlon', 'Côn Lôn'),
]
COLS = [('walk_front_0', 'XUỐNG\ntrước'),
        ('walk_back_0', 'LÊN\nsau lưng'),
        ('walk_side_0', 'PHẢI\nnghiêng'),
        ('walk_side_4', 'PHẢI f4\n(kiểm lật)'),
        ('walk_side_0', 'TRÁI\nnghiêng+lật')]
CELL = 220
LABEL_W = 170
HEAD_H = 104


def font(sz):
    for p in ('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
              '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'):
        if os.path.exists(p):
            try:
                return ImageFont.truetype(p, sz)
            except Exception:
                pass
    return ImageFont.load_default()


def main():
    atlas = Image.open(os.path.join(OUT, 'atlas-char.png')).convert('RGBA')
    meta = json.load(open(os.path.join(OUT, 'atlas-char.json'), encoding='utf-8'))['frames']
    W = LABEL_W + CELL * len(COLS)
    H = HEAD_H + CELL * len(SECTS)
    sheet = Image.new('RGB', (W, H), (24, 28, 34))
    d = ImageDraw.Draw(sheet)
    f_big = font(22)
    f_med = font(18)
    f_small = font(15)
    d.text((12, 8), 'NHÂN VẬT BA LĂNG — mock 4 hướng (từ atlas-char, walk frame 0/4)',
           fill=(240, 180, 41), font=f_big)
    d.text((12, 36), 'Chân Y-sort ở đáy mỗi ô. Cột TRÁI = side_0 lật ngang (code lật khi đi trái).',
           fill=(200, 210, 220), font=f_small)
    for ci, (suffix, label) in enumerate(COLS):
        x = LABEL_W + ci * CELL
        for li, line in enumerate(label.split('\n')):
            d.text((x + 8, HEAD_H - 46 + li * 20), line, fill=(150, 200, 255), font=f_small)
        d.line([(x, HEAD_H - 4), (x, H)], fill=(60, 70, 80))
    for ri, (slug, name) in enumerate(SECTS):
        y0 = HEAD_H + ri * CELL
        d.text((10, y0 + CELL // 2 - 10), name, fill=(240, 240, 230), font=f_med)
        d.text((10, y0 + CELL // 2 + 14), slug, fill=(140, 150, 160), font=f_small)
        d.line([(0, y0), (W, y0)], fill=(60, 70, 80))
        for ci, (suffix, _label) in enumerate(COLS):
            fid = '%s_%s' % (slug, suffix)
            f = meta[fid]
            spr = atlas.crop((f['x'], f['y'], f['x'] + f['w'], f['y'] + f['h']))
            if ci == 4:
                spr = spr.transpose(Image.FLIP_LEFT_RIGHT)
            cell = Image.new('RGBA', (CELL, CELL), (38, 44, 52, 255))
            # nền ô xen kẽ + đường chân
            d_cell = ImageDraw.Draw(cell)
            d_cell.line([(0, CELL - 4), (CELL, CELL - 4)], fill=(240, 180, 41, 255), width=2)
            # chân (pivot đáy giữa) đặt tại đáy ô - 4
            px = (CELL - spr.size[0]) // 2
            py = (CELL - 4) - spr.size[1]
            cell.alpha_composite(spr, (px, py))
            sheet.paste(cell.convert('RGB'), (LABEL_W + ci * CELL, y0))
    sheet.save(MOCK)
    print('mock:', MOCK, sheet.size)


if __name__ == '__main__':
    main()
