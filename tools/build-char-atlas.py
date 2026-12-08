#!/usr/bin/env python3
# build-char-atlas.py — Atlas nhân vật thứ 2, riêng (Giai đoạn 2, 08/12/2026).
# Đóng gói 270 khung nhân vật (10 phái x 27) vào 1 atlas 2048x2048 riêng,
# KHÔNG đụng atlas thành (đã dùng 1969/2048).
#
# Pipeline (dùng lại tools/build-art2.py + tools/snap-char.py):
#   split_walk(flip=False) -> fit cố định tỉ lệ theo phái -> palette snap
#   (palette-char 15 màu) -> CẮT THEO BBOX -> pack_atlas shelf 2048
#   (raise lỗi nếu tràn thay vì lặng lẽ cắt).
#
# HAI ĐIỂM KHÁC BIỆT CÓ ĐO LƯỜNG so với pipeline gốc (ghi rõ trong báo cáo):
#  1. KHÔNG chạy cutout(): file gốc đã có alpha thật (nền trong suốt).
#     cutout() convert('RGB') sẽ biến pixel trong suốt thành đen rồi tách
#     nền theo màu đen -> ăn mất viền tối + mất mép khử răng cưa.
#     Dùng alpha có sẵn làm mặt nạ (bbox_of/split_walk đọc alpha).
#  2. KHÔNG fit_frame() theo từng khung (scale theo bbox rộng từng khung):
#     đo 08/12/2026 — Thiếu Lâm walk-front rộng bbox 60-66 (cao 127 không
#     đổi); Thiên Vương walk-front rộng 86-119 (cao 156-161). Fit theo
#     từng khung sẽ co chiều cao Thiên Vương từ ~130 xuống ~95 giữa các
#     khung (dao động 35% — nhân vật phồng/xẹp khi đi). Thay bằng tỉ lệ
#     CỐ ĐỊNH theo phái: scale = body_w / key_bbox_w (sidecar trim w),
#     mọi khung cùng phái chung 1 tỉ lệ, đặt đáy khung + căn giữa bbox
#     (cùng công thức đặt của fit_frame). Chiều cao khung giữ nguyên
#     theo từng frame (Thiên Vương ~159, các phái khác ~125-131) — code
#     vẽ dùng trim/pivot từng frame trong atlas JSON, không giả định
#     kích thước đồng nhất.
#
# Quy ước đặt tên frame (thống nhất 10 phái):
#   <slug>_key_front | <slug>_key_back | <slug>_key_side
#   <slug>_walk_front_0..7 | <slug>_walk_back_0..7 | <slug>_walk_side_0..7
# Slug: thieulam, thienvuong, duongmon, ngudoc, ngami, thuyyen, caibang,
#   thiennhan, vodang, conlon. Sheet side mặt hướng PHẢI (mắt kiểm
#   side-key Thiếu Lâm 08/12/2026); code lật ngang khi đi sang TRÁI.
#
# Chạy: python3 tools/build-char-atlas.py
# Ra: public/art2/atlas-char.png, atlas-char.json, art2-char-data.js
#     (__ART2_CHAR), public/art2/GATE0-CHAR-REPORT.json
import base64
import importlib.util
import io
import json
import os
import sys

from PIL import Image

ROOT = '/home/hatch/workspace/game-moi-ba-lang'
RAW = os.path.join(ROOT, 'art2-raw', 'nhan-vat')
OUT = os.path.join(ROOT, 'public', 'art2')


def _load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


_b2 = _load('b2', os.path.join(ROOT, 'tools', 'build-art2.py'))
_snap = _load('snapchar', os.path.join(ROOT, 'tools', 'snap-char.py'))
split_walk = _b2.split_walk
bbox_of = _b2.bbox_of
pack_atlas = _b2.pack_atlas
count_colors = _b2.count_colors
CHAR_PALETTE = _snap.load_palette()
CHAR_PALETTE_HEX = ['#%02x%02x%02x' % c for c in CHAR_PALETTE]

# (slug, base file, tên phái, hệ, vũ khí)
SECTS = [
    ('thieulam', 'nhan-vat-nam-thanh-nien-cotrang', 'Thiếu Lâm', 'Kim', 'Phật chưởng tay không'),
    ('thienvuong', 'nhan-vat-thien-vuong-cotrang', 'Thiên Vương', 'Kim', 'Thương + cờ'),
    ('duongmon', 'nhan-vat-nu-trung-nien-cotrang', 'Đường Môn', 'Mộc', 'Quạt + phi tiêu'),
    ('ngudoc', 'nhan-vat-ngu-doc-cotrang', 'Ngũ Độc', 'Mộc', 'Song xà'),
    ('ngami', 'nhan-vat-nu-thanh-nien-cotrang', 'Nga Mi', 'Thủy', 'Kiếm Nga Mi'),
    ('thuyyen', 'nhan-vat-thuy-yen-cotrang', 'Thúy Yên', 'Thủy', 'Liềm + tuyết'),
    ('caibang', 'nhan-vat-cai-bang-cotrang', 'Cái Bang', 'Hỏa', 'Gậy'),
    ('thiennhan', 'nhan-vat-thien-nhan-cotrang', 'Thiên Nhẫn', 'Hỏa', 'Đao lửa'),
    ('vodang', 'nhan-vat-nam-trung-nien-cotrang', 'Võ Đang', 'Thổ', 'Kiếm Võ Đang'),
    ('conlon', 'nhan-vat-con-lon-cotrang', 'Côn Lôn', 'Thổ', 'Kiếm'),
]


def fit_fixed(rgba, fw, fh, scale, name=''):
    """Đặt figure vào khung fw x fh với tỉ lệ CỐ ĐỊNH (không theo bbox rộng
    từng khung): căn giữa ngang theo bbox, đáy bbox chạm đáy khung - 2px.
    Cùng công thức đặt của build-art2.fit_frame, chỉ khác scale cố định."""
    bb = bbox_of(rgba)
    if not bb:
        raise ValueError('empty sprite: ' + name)
    nw = max(1, int(round(rgba.size[0] * scale)))
    nh = max(1, int(round(rgba.size[1] * scale)))
    r = rgba.resize((nw, nh), Image.LANCZOS) if (nw, nh) != rgba.size else rgba
    frame = Image.new('RGBA', (fw, fh), (0, 0, 0, 0))
    bb2 = bbox_of(r)
    dx = (fw - (bb2[2] - bb2[0])) // 2 - bb2[0]
    dy = (fh - 2) - bb2[3]
    frame.alpha_composite(r, (dx, dy))
    return frame


def trim_frame(frame, name=''):
    """Cắt theo bbox (giữ nguyên pivot chân = đáy giữa bbox đã cắt)."""
    bb = bbox_of(frame)
    if not bb:
        raise ValueError('empty frame after fit: ' + name)
    return frame.crop(bb)


def main():
    report = {'sects': {}, 'frames_total': 0}
    frames = []  # (id, Image RGBA đã trim)
    total_px = 0
    for slug, base, name, elem, weapon in SECTS:
        sidecar = json.load(open(os.path.join(RAW, base + '.json'), encoding='utf-8'))
        body_w = sidecar['trim']['w']
        # Key mặt trước -> tỉ lệ cố định của phái (scale ~1.0 vì file gốc
        # đã đúng cỡ; KHÔNG ép Thiên Vương nhỏ lại).
        key_front = Image.open(os.path.join(RAW, base + '-sprite.png')).convert('RGBA')
        kbb = bbox_of(key_front)
        if not kbb:
            raise ValueError('empty key sprite: ' + slug)
        scale = body_w / float(kbb[2] - kbb[0])
        info = {'name': name, 'element': elem, 'weapon': weapon, 'base': base,
                'body_w': body_w, 'key_bbox': list(kbb), 'scale': round(scale, 4),
                'frames': {}}
        parts = {}
        # 3 key pose (file gốc đã có alpha — không cutout).
        for suffix, d in [('sprite', 'front'), ('back-key', 'back'), ('side-key', 'side')]:
            parts['key_' + d] = Image.open(os.path.join(RAW, '%s-%s.png' % (base, suffix))).convert('RGBA')
        # 3 sheet walk x 8 khung (split_walk, flip=False — không lật trong sheet).
        for d in ('front', 'back', 'side'):
            sheet = Image.open(os.path.join(RAW, '%s-walk-%s.png' % (base, d))).convert('RGBA')
            found = split_walk(sheet, flip=False)
            if len(found) != 8:
                raise ValueError('%s walk-%s: split_walk ra %d khung (cần 8)' % (slug, d, len(found)))
            for i, part in enumerate(found):
                parts['walk_%s_%d' % (d, i)] = part
        if len(parts) != 27:
            raise ValueError('%s: %d khung (cần 27)' % (slug, len(parts)))
        for fid_suffix, part in sorted(parts.items()):
            fid = '%s_%s' % (slug, fid_suffix)
            fr = fit_fixed(part, 256, 256, scale, fid)
            fr = _snap.snap(fr, CHAR_PALETTE)
            tr = trim_frame(fr, fid)
            frames.append((fid, tr))
            total_px += tr.size[0] * tr.size[1]
            info['frames'][fid] = {'trimmed': list(tr.size),
                                   'colors': count_colors(tr)}
            print('frame', fid, tr.size, 'colors', info['frames'][fid]['colors'])
        report['sects'][slug] = info
    report['frames_total'] = len(frames)
    report['trimmed_px'] = total_px
    if len(frames) != 270:
        raise ValueError('tổng khung %d (cần 270)' % len(frames))
    # Đóng atlas 2048x2048 — pack_atlas raise lỗi nếu tràn.
    atlas, meta, used_h = pack_atlas(frames)
    atlas.save(os.path.join(OUT, 'atlas-char.png'), optimize=True)
    with open(os.path.join(OUT, 'atlas-char.json'), 'w', encoding='utf-8') as f:
        json.dump({'size': 2048, 'used_h': used_h, 'frames': meta,
                   'palette': CHAR_PALETTE_HEX, 'scale': 1,
                   'sects': [s[0] for s in SECTS]}, f, ensure_ascii=False, indent=1)
    buf = io.BytesIO()
    atlas.save(buf, format='PNG', optimize=True)
    b64 = base64.b64encode(buf.getvalue()).decode('ascii')
    js = ('// art2-char — atlas nhân vật base64 + frames (Giai đoạn 2, 08/12/2026).\n'
          '// Sinh bởi tools/build-char-atlas.py. Nạp động khi ?art=moi2; không nạp khi cờ tắt.\n'
          '// Atlas RIÊNG, không đụng atlas thành (atlas.png/atlas.json).\n'
          'window.__ART2_CHAR = ' + json.dumps(
              {'atlas': 'data:image/png;base64,' + b64, 'frames': meta,
               'palette': CHAR_PALETTE_HEX, 'size': 2048,
               'sects': [s[0] for s in SECTS]}, ensure_ascii=False) + ';\n')
    with open(os.path.join(OUT, 'art2-char-data.js'), 'w', encoding='utf-8') as f:
        f.write(js)
    max_colors = max(v['colors'] for s in report['sects'].values()
                     for v in s['frames'].values())
    report['atlas'] = {'size': [2048, 2048], 'used_h': used_h,
                       'png_bytes': len(buf.getvalue()), 'js_bytes': len(js),
                       'frames': len(meta), 'max_colors_per_frame': max_colors}
    with open(os.path.join(OUT, 'GATE0-CHAR-REPORT.json'), 'w', encoding='utf-8') as f:
        json.dump(report, f, ensure_ascii=False, indent=1)
    print('ATLAS-CHAR frames=%d used_h=%d/%d trimmed_px=%d png=%dB js=%dB max_colors=%d'
          % (len(meta), used_h, 2048, total_px, len(buf.getvalue()), len(js), max_colors))


if __name__ == '__main__':
    main()
