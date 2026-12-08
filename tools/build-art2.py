#!/usr/bin/env python3
# build-art2.py — Pipeline hậu xử lý art2 (Giai đoạn 1).
# AI sinh → PIL: tách nền → vừa khung → khóa palette (≤16+1, dither) → đóng atlas 2048 + JSON
# → art2-data.js (base64, file text đẩy được) + style tile + báo cáo Cổng 0.
# Chạy: python3 tools/build-art2.py
import base64
import io
import json
import math
import os
import sys
from collections import deque

from PIL import Image, ImageDraw, ImageFilter

ROOT = '/home/hatch/workspace/game-moi-ba-lang'
RAW = os.path.join(ROOT, 'art2-raw')
OUT = os.path.join(ROOT, 'public', 'art2')
PALETTE_PATH = os.path.join(OUT, 'palette.json')

try:
    import numpy as _np
    import scipy.ndimage as _ndi
    HAVE_SCIPY = True
except Exception:
    _np = None
    _ndi = None
    HAVE_SCIPY = False


def load_palette():
    with open(PALETTE_PATH, encoding='utf-8') as f:
        data = json.load(f)
    cols = []
    for c in data['locked']:
        h = c['hex'].lstrip('#')
        cols.append((int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)))
    return cols


PALETTE = load_palette()
PALETTE_HEX = ['#%02x%02x%02x' % c for c in PALETTE]


def color_dist(a, b):
    return math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2)


# ---------- tách nền ----------
def cutout(path, bg_thresh=48, keep_all=False):
    """Tách nền trắng: nền = vùng gần-màu-góc nối với biên; giữ thành phần mờ lớn nhất (+ kề ≤5px).
    keep_all=True: giữ mọi thành phần (dùng cho walk sheet có 8 khung rời). Trả về RGBA (nền trong suốt)."""
    im = Image.open(path).convert('RGB')
    w, h = im.size
    if HAVE_SCIPY:
        arr = _np.asarray(im).astype(int)
        # màu góc (trung vị 4 góc 8x8)
        corners = []
        for (x0, y0) in [(0, 0), (w - 8, 0), (0, h - 8), (w - 8, h - 8)]:
            corners.append(arr[y0:y0 + 8, x0:x0 + 8].reshape(-1, 3).mean(axis=0))
        seed = _np.median(_np.array(corners), axis=0)
        diff = _np.sqrt(((arr - seed) ** 2).sum(axis=2))
        near = diff < bg_thresh
        lab, n = _ndi.label(near)
        border_ids = set()
        border_ids.update(_np.unique(lab[0, :]).tolist())
        border_ids.update(_np.unique(lab[-1, :]).tolist())
        border_ids.update(_np.unique(lab[:, 0]).tolist())
        border_ids.update(_np.unique(lab[:, -1]).tolist())
        border_ids.discard(0)
        bg = _np.isin(lab, list(border_ids))
        alpha = (~bg).astype(_np.uint8) * 255
        # giữ thành phần mờ lớn nhất + kề ≤5px (bỏ đảo bóng nướng rời)
        # (bỏ qua khi keep_all: walk sheet có 8 khung rời nhau)
        if not keep_all:
            lab2, n2 = _ndi.label(alpha > 0)
            if n2 > 1:
                sizes = _ndi.sum(alpha > 0, lab2, range(1, n2 + 1))
                big = int(_np.argmax(sizes)) + 1
                bigmask = lab2 == big
                dil = _ndi.binary_dilation(bigmask, iterations=5)
                keep = _np.isin(lab2, [i + 1 for i in range(n2)
                                       if _np.any(lab2[dil] == i + 1)])
                alpha = (keep & (alpha > 0)).astype(_np.uint8) * 255
        out = im.convert('RGBA')
        out.putalpha(Image.fromarray(alpha, 'L'))
        return out
    # Fallback thuần PIL: flood-fill bằng BFS trên mask thu nhỏ 1/2
    small = im.resize((w // 2, h // 2), Image.LANCZOS)
    px = small.load()
    sw, sh = small.size
    seed = px[0, 0]
    seen = bytearray(sw * sh)
    dq = deque([(0, 0), (sw - 1, 0), (0, sh - 1), (sw - 1, sh - 1)])
    for p in list(dq):
        seen[p[1] * sw + p[0]] = 1
    while dq:
        x, y = dq.popleft()
        for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if 0 <= nx < sw and 0 <= ny < sh and not seen[ny * sw + nx]:
                if color_dist(px[nx, ny], seed) < bg_thresh:
                    seen[ny * sw + nx] = 1
                    dq.append((nx, ny))
    mask = Image.new('L', (sw, sh), 0)
    md = mask.load()
    for y in range(sh):
        for x in range(sw):
            if seen[y * sw + x]:
                md[x, y] = 255
    mask = mask.resize((w, h), Image.LANCZOS)
    out = im.convert('RGBA')
    alpha = Image.eval(mask, lambda v: 255 - v)
    out.putalpha(alpha)
    return out


def bbox_of(rgba):
    a = rgba.split()[3]
    return a.getbbox()


def fit_frame(rgba, fw, fh, body_w, name='', fit_h=None):
    """Thu nhỏ sao cho chiều rộng bbox = body_w, đặt đáy giữa khung (chân đế = đáy khung).
    fit_h: trần chiều cao bbox (dùng cho sprite cao như tháp — scale = min(theo rộng, theo cao))."""
    bb = bbox_of(rgba)
    if not bb:
        raise ValueError('empty sprite: ' + name)
    bw = bb[2] - bb[0]
    bh = bb[3] - bb[1]
    scale = body_w / float(bw)
    if fit_h:
        scale = min(scale, fit_h / float(bh))
    nw = max(1, int(round(rgba.size[0] * scale)))
    nh = max(1, int(round(rgba.size[1] * scale)))
    r = rgba.resize((nw, nh), Image.LANCZOS)
    frame = Image.new('RGBA', (fw, fh), (0, 0, 0, 0))
    bb2 = bbox_of(r)
    # căn giữa ngang theo bbox, đáy bbox chạm đáy khung - 2px
    dx = (fw - (bb2[2] - bb2[0])) // 2 - bb2[0]
    dy = (fh - 2) - bb2[3]
    frame.alpha_composite(r, (dx, dy))
    return frame


def palette_snap(rgba, name=''):
    """Khóa màu về ≤16 màu palette (dither Floyd-Steinberg), giữ nguyên alpha."""
    pal_img = Image.new('P', (16, 1))
    flat = []
    for c in PALETTE:
        flat.extend(c)
    # Lặp lại 16 màu cho đủ 256 mục palette — KHÔNG đệm đen (đen thuần sẽ thành màu thứ 17)
    pal_img.putpalette((flat * 16)[:768])
    rgb = rgba.convert('RGB')
    q = rgb.quantize(palette=pal_img, dither=Image.NONE)
    out = q.convert('RGBA')
    out.putalpha(rgba.split()[3])
    return out


def count_colors(rgba):
    a = rgba.split()[3]
    px = rgba.load()
    seen = set()
    w, h = rgba.size
    for y in range(0, h, 2):
        for x in range(0, w, 2):
            if px[x, y][3] > 10:
                seen.add(px[x, y][:3])
    return len(seen)


# ---------- nối liền: ảnh AI không đều nên cắt đúng chu kỳ vẫn còn mối nối ----------
def make_seamless(img, blend=24, axis=1):
    """Làm ảnh nối liền theo 1 trục: dời nửa chiều (mối nối ra giữa), trộn mềm vùng giữa,
    dời lại — mối nối thành dải chuyển mềm 24px ở mép (đỡ lộ hơn vạch cứng)."""
    if not HAVE_SCIPY:
        return img
    a = _np.asarray(img).astype(_np.float32)
    n = a.shape[axis]
    off = n // 2
    b = blend // 2
    tmp = _np.roll(a, -off, axis=axis)  # tmp[i] = img[(i+off) % n]; mối nối ra giữa
    idx = _np.arange(off - b, off + b)
    t = ((idx - (off - b)) / (2.0 * b))
    shape = [1] * a.ndim
    shape[axis] = len(idx)
    t = t.reshape(shape)
    left = _np.take(tmp, idx - b, axis=axis)
    right = _np.take(tmp, idx + b, axis=axis)
    blended = (1 - t) * left + t * right
    sl = [slice(None)] * a.ndim
    sl[axis] = idx
    tmp[tuple(sl)] = blended
    out = _np.roll(tmp, -off, axis=axis)  # dời lại: dải trộn ra mép
    return Image.fromarray(_np.clip(out, 0, 255).astype(_np.uint8), mode=img.mode)


# ---------- paving: cắt 4 viên từ mạch tới mạch, làm liền mạch ----------
def make_paving(src):
    im = Image.open(src).convert('RGB')
    w, h = im.size
    g = im.convert('L')
    arr = _np.asarray(g).astype(float) if HAVE_SCIPY else None
    if HAVE_SCIPY:
        col = arr.mean(axis=0)  # mạch dọc = cột tối
        row = arr.mean(axis=1)
    else:
        col = [sum(g.getpixel((x, y)) for y in range(0, h, 4)) / (h // 4) for x in range(w)]
        row = [sum(g.getpixel((x, y)) for x in range(0, w, 4)) / (w // 4) for y in range(h)]
    def dips(profile):
        # vị trí các rãnh tối (cực tiểu địa phương dưới ngưỡng)
        import statistics
        med = statistics.median(profile)
        th = med - 12
        out = []
        for i in range(1, len(profile) - 1):
            if profile[i] < th and profile[i] <= profile[i - 1] and profile[i] <= profile[i + 1]:
                if not out or i - out[-1] > 20:
                    out.append(i)
        return out
    dx = dips(list(col))
    dy = dips(list(row))
    # chu kỳ = khoảng cách trung vị giữa các rãnh
    def period(ds):
        if len(ds) < 2:
            return w // 7
        gaps = sorted(ds[i + 1] - ds[i] for i in range(len(ds) - 1))
        return gaps[len(gaps) // 2]
    px_, py_ = period(dx), period(dy)
    # cắt từ TÂM rãnh tới TÂM rãnh (dùng đúng vị trí rãnh đo được, không cộng chu kỳ làm tròn)
    x0 = dx[1] if len(dx) > 5 else dx[0]
    x1 = dx[5] if len(dx) > 5 else x0 + 4 * px_
    y0 = dy[1] if len(dy) > 5 else dy[0]
    y1 = dy[5] if len(dy) > 5 else y0 + 4 * py_
    crop = im.crop((x0, y0, x1, y1))
    tile = crop.resize((512, 512), Image.LANCZOS)
    # làm dày mạch tới ~8px — CHỈ các đường lưới nội bộ (128/256/384);
    # mạch ở mép (0/512) là mạch chung của 2 ô kề, không tô thêm (kẻo gấp đôi ở mối nối)
    tile = tile.convert('RGBA')
    ov = Image.new('RGBA', (512, 512), (0, 0, 0, 0))
    od = ImageDraw.Draw(ov)
    for gx in (128, 256, 384):
        for d in range(1, 5):
            a = int(140 * (1 - d / 5.0))
            od.line([(gx - d, 0), (gx - d, 512)], fill=(139, 136, 135, a))
            od.line([(gx + d, 0), (gx + d, 512)], fill=(139, 136, 135, a))
    for gy in (128, 256, 384):
        for d in range(1, 5):
            a = int(140 * (1 - d / 5.0))
            od.line([(0, gy - d), (512, gy - d)], fill=(139, 136, 135, a))
            od.line([(0, gy + d), (512, gy + d)], fill=(139, 136, 135, a))
    tile.alpha_composite(ov)
    # nối liền 2 chiều (ảnh AI không đều: cắt đúng chu kỳ vẫn còn mối nối)
    tile = make_seamless(tile, 24, axis=1)
    tile = make_seamless(tile, 24, axis=0)
    # kiểm liền mạch 3x3: chênh lệch tối đa qua mối nối
    big = Image.new('RGB', (1536, 1536))
    for iy in range(3):
        for ix in range(3):
            big.paste(tile.convert('RGB'), (ix * 512, iy * 512))
    seam = 0
    bp = big.load()
    for y in range(1536):
        d = abs(bp[511, y][0] - bp[512, y][0]) + abs(bp[511, y][1] - bp[512, y][1])
        seam = max(seam, d)
        d = abs(bp[1023, y][0] - bp[1024, y][0]) + abs(bp[1023, y][1] - bp[1024, y][1])
        seam = max(seam, d)
    for x in range(1536):
        d = abs(bp[x, 511][0] - bp[x, 512][0]) + abs(bp[x, 511][1] - bp[x, 512][1])
        seam = max(seam, d)
    return tile, {'period': (px_, py_), 'seam_max': seam, 'joints_x': dx[:9], 'joints_y': dy[:9]}


# ---------- wall trim: cắt đúng 3 nhịp răng, resize 512x160 ----------
def make_walltrim(src):
    """Trim-sheet ghép 3 phần, mỗi phần tự nối ngang theo chu kỳ riêng:
    răng cắt khe→khe (3 nhịp răng), gạch cắt rãnh dọc→rãnh dọc, chân cắt khe khối→khe khối.
    Ra 512x160."""
    import statistics
    im = Image.open(src).convert('RGB')
    w, h = im.size
    g = im.convert('L')
    # dò răng: y của pixel KHÔNG trắng đầu tiên (<245) trong 30% trên, từng cột (bước 2)
    top = []
    for x in range(0, w, 2):
        found = None
        for y in range(0, int(h * 0.3)):
            if g.getpixel((x, y)) < 245:
                found = y
                break
        top.append(found if found is not None else int(h * 0.3))
    centers = []
    in_t = False
    start = 0
    for i, v in enumerate(top):
        is_t = v < 75
        if is_t and not in_t:
            start = i
            in_t = True
        elif not is_t and in_t:
            centers.append((start + i - 1) // 2 * 2)
            in_t = False
    if in_t:
        centers.append((start + len(top) - 1) // 2 * 2)
    # răng: khe→khe, 3 nhịp (mối nối nằm trong khe trắng giữa 2 răng → không thấy)
    if len(centers) >= 6:
        gm = sorted(centers[i + 1] - centers[i] for i in range(len(centers) - 1))
        per = gm[len(gm) // 2]
        gapc = [(centers[i] + centers[i + 1]) // 2 for i in range(len(centers) - 1)]
        mx0, mx1 = gapc[1], gapc[4]
    else:
        per = w // 10
        mx0, mx1 = per, per + 3 * per
    mx1 = min(mx1, w)
    mwidth = mx1 - mx0
    # dò hàng gạch ngang: rãnh tối theo hàng trong vùng tường (y 150..750)
    rowprof = []
    for y in range(150, 750):
        s = 0
        n = 0
        for x in range(mx0, mx1, 8):
            s += g.getpixel((x, y))
            n += 1
        rowprof.append(s / max(1, n))
    joints = []
    lo = min(rowprof)
    for i in range(1, len(rowprof) - 1):
        if rowprof[i] < rowprof[i - 1] and rowprof[i] <= rowprof[i + 1] \
                and rowprof[i] < lo + 30:
            if not joints or i - joints[-1] > 20:
                joints.append(i)
    if len(joints) >= 6:
        brick_y0, brick_y1 = joints[1] + 150, joints[5] + 150
    else:
        brick_y0, brick_y1 = 160, 420

    def band_joints(y0, y1):
        """Rãnh dọc trong 1 dải y hẹp: danh sách x (cực tiểu địa phương, tối hơn trung vị)."""
        prof = []
        for x in range(0, w, 2):
            s = 0
            n = 0
            for y in range(y0, y1, 2):
                s += g.getpixel((x, y))
                n += 1
            prof.append(s / max(1, n))
        med = statistics.median(prof)
        js = []
        for i in range(1, len(prof) - 1):
            if prof[i] < prof[i - 1] and prof[i] <= prof[i + 1] and prof[i] < med - 8:
                if not js or i * 2 - js[-1] > 15:
                    js.append(i * 2)
        return js

    def bracket_period(js, near0, width):
        """x0 = rãnh gần near0; x1 = x0 + số nguyên chu kỳ gần width nhất (giữ pha running bond)."""
        if len(js) < 3:
            return near0, near0 + width
        gaps = sorted(js[i + 1] - js[i] for i in range(len(js) - 1))
        per = gaps[len(gaps) // 2]
        x0 = min(js, key=lambda j: abs(j - near0))
        nper = max(1, round(width / per))
        return x0, x0 + nper * per

    # gạch: dò trong 1 hàng gạch duy nhất (hàng giữa) — tránh running bond trộn 2 pha
    mid = (brick_y0 + brick_y1) // 2
    bx0, bx1 = bracket_period(band_joints(mid - 15, mid + 15), mx0, mwidth)
    # chân: dò trong dải giữa của chân tường
    cx0, cx1 = bracket_period(band_joints(800, 880), mx0, mwidth)
    # ghép 3 phần: răng 32 + gạch 96 (4 hàng) + chân 32
    merlon = im.crop((mx0, 0, mx1, 140)).resize((512, 32), Image.LANCZOS).convert('RGBA')
    # làm trong suốt khoảng trời giữa các răng (gần-trắng) để đất sau tường hiện qua
    md = merlon.load()
    for y in range(32):
        for x in range(512):
            r, g_, b_, a_ = md[x, y]
            if r > 235 and g_ > 235 and b_ > 235:
                md[x, y] = (r, g_, b_, 0)
    brick = im.crop((bx0, brick_y0, bx1, brick_y1)).resize((512, 96), Image.LANCZOS)
    base = im.crop((cx0, 760, cx1, h)).resize((512, 32), Image.LANCZOS)
    trim = Image.new('RGBA', (512, 160), (0, 0, 0, 0))
    trim.paste(brick.convert('RGBA'), (0, 32))
    trim.paste(base.convert('RGBA'), (0, 128))
    trim.paste(merlon, (0, 0), merlon)
    # nối liền ngang (ảnh AI không đều: cắt đúng chu kỳ vẫn còn mối nối)
    trim = make_seamless(trim, 24, axis=1)
    # kiểm nối ngang: ghép 3 lần trên nền xám (khe răng trong suốt → nền), chênh lệch qua mối nối
    big = Image.new('RGB', (1536, 160), (128, 128, 128))
    trgb = trim.convert('RGB')
    talpha = trim.split()[3]
    for ix in range(3):
        big.paste(trgb, (ix * 512, 0), talpha)
    bp = big.load()
    seam = 0
    seam_sum = 0
    seam_n = 0
    strips = {'merlon': (0, 32), 'brick': (32, 128), 'base': (128, 160)}
    strip_stat = {}
    for name, (ry0, ry1) in strips.items():
        sm = 0
        ss = 0
        sn = 0
        for y in range(ry0, ry1):
            for xx in (511, 1023):
                d = sum(abs(bp[xx, y][c] - bp[xx + 1, y][c]) for c in range(3))
                sm = max(sm, d)
                ss += d
                sn += 1
        strip_stat[name] = {'max': sm, 'mean': round(ss / max(1, sn), 1)}
    for y in range(160):
        for xx in (511, 1023):
            d = sum(abs(bp[xx, y][c] - bp[xx + 1, y][c]) for c in range(3))
            seam = max(seam, d)
            seam_sum += d
            seam_n += 1
    return trim.convert('RGBA'), {'merlon_period': per, 'crop': (mx0, 0, mx1, h),
                                  'brick_box': [bx0, brick_y0, bx1, brick_y1],
                                  'brick_crop': [bx0, bx1], 'base_crop': [cx0, cx1],
                                  'seam_max': seam,
                                  'seam_mean': round(seam_sum / max(1, seam_n), 1),
                                  'seam_strips': strip_stat,
                                  'merlon_centers': centers[:12]}


# ---------- walk sheet: tách 8 khung ----------
def split_walk(rgba, flip=False):
    if flip:
        rgba = rgba.transpose(Image.FLIP_LEFT_RIGHT)
    a = rgba.split()[3]
    if HAVE_SCIPY:
        arr = _np.asarray(a) > 10
        lab, n = _ndi.label(arr)
        boxes = []
        for i in range(1, n + 1):
            ys, xs = _np.where(lab == i)
            if len(xs) < 500:
                continue
            boxes.append((int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())))
        boxes.sort()
        # gộp các mảnh nhỏ kề nhau (đuôi/chân tách) theo trục x: gom box chồng lấn x
        merged = []
        for b in boxes:
            if merged and b[0] <= merged[-1][2] + 8:
                p = merged[-1]
                merged[-1] = (min(p[0], b[0]), min(p[1], b[1]),
                              max(p[2], b[2]), max(p[3], b[3]))
            else:
                merged.append(b)
        frames = []
        for (x0, y0, x1, y1) in merged:
            frames.append(rgba.crop((max(0, x0 - 4), max(0, y0 - 4),
                                     min(rgba.size[0], x1 + 5), min(rgba.size[1], y1 + 5))))
        if len(frames) == 8:
            return frames
        # fallback: lưới đều 8 cột
    w, h = rgba.size
    cw = w // 8
    return [rgba.crop((i * cw, 0, (i + 1) * cw, h)) for i in range(8)]


# ---------- đóng atlas ----------
def pack_atlas(frames):
    """frames: list (id, Image RGBA). Shelf packer, atlas 2048x2048."""
    items = sorted(frames, key=lambda t: (-t[1].size[1], -t[1].size[0]))
    shelves = []  # (y, height, x_used)
    pos = {}
    y = 0
    for fid, img in items:
        fw, fh = img.size
        placed = False
        for si, (sy, sh, used) in enumerate(shelves):
            if fh <= sh and used + fw <= 2048:
                pos[fid] = (used, sy)
                shelves[si] = (sy, sh, used + fw)
                placed = True
                break
        if not placed:
            if y + fh > 2048:
                raise ValueError('atlas overflow: ' + fid)
            pos[fid] = (0, y)
            shelves.append((y, fh, fw))
            y += fh
    atlas = Image.new('RGBA', (2048, 2048), (0, 0, 0, 0))
    meta = {}
    for fid, img in frames:
        x, yy = pos[fid]
        atlas.alpha_composite(img, (x, yy))
        bb = bbox_of(img)
        meta[fid] = {'x': x, 'y': yy, 'w': img.size[0], 'h': img.size[1],
                     'pivot': {'x': img.size[0] // 2, 'y': img.size[1]},
                     'trim': {'x': bb[0], 'y': bb[1], 'w': bb[2] - bb[0],
                              'h': bb[3] - bb[1]} if bb else None}
    return atlas, meta, y


# ---------- tháp 80 tầng: lắp từ module tầng (trim-sheet) ----------
def make_tower80():
    """Tháp Thí Luyện 80 tầng (Huy duyệt 07:24 08/12/2026: 80 tầng khớp 80 tầng ải).
    Ảnh AI thap80 (~21 tầng) -> tách đế (bệ đá + cửa vòm vàng + mái tầng 1),
    chóp vàng, 11 strip tầng sạch ở thân giữa; thân = 78 strip lặp lại
    (7 lần x 11 + 1), mỗi strip chuẩn hóa cùng chiều cao, thu hẹp dần lên đỉnh.
    Ra 2 frame 512x512 (pavilion = nửa dưới, pavilionTop = nửa trên)."""
    import random
    src = os.path.join(RAW, 'media-generation-media-generation-art2-thap80-0-ff6e4b76-bfd9-4b39-8015-1f0c31fe50d0.webp')
    rgba = cutout(src)
    eaves = [550, 615, 690, 770, 856, 942, 1041, 1150, 1266, 1385, 1541, 1741]
    strips = []
    for i in range(len(eaves) - 1):
        crop = rgba.crop((0, eaves[i], rgba.size[0], eaves[i + 1]))
        bb = bbox_of(crop)
        if bb:
            strips.append(crop.crop(bb))
    # đế: [E2=1541, đáy] = tường tầng 1 + mái tầng 1 + cửa + bệ đá
    base_crop = rgba.crop((0, 1541, rgba.size[0], rgba.size[1]))
    base_crop = base_crop.crop(bbox_of(base_crop))
    base_w = 255
    base_h = max(1, int(round(base_crop.size[1] * base_w / base_crop.size[0])))
    base = base_crop.resize((base_w, base_h), Image.LANCZOS)
    # chóp vàng y 41..190
    fin_crop = rgba.crop((0, 41, rgba.size[0], 190))
    fin_crop = fin_crop.crop(bbox_of(fin_crop))
    fin_w = 30
    fin_h = max(1, int(round(fin_crop.size[1] * fin_w / fin_crop.size[0] * 0.85)))
    fin = fin_crop.resize((fin_w, fin_h), Image.LANCZOS)
    # mái đỉnh (tầng 80)
    roof80_h = 10
    roof80 = strips[0].resize((100, roof80_h), Image.LANCZOS)
    top_h = fin_h + roof80_h
    shaft_top = top_h
    shaft_bot = 1024 - base_h
    shaft_h = shaft_bot - shaft_top
    tier_h = shaft_h / 78.0
    tower = Image.new('RGBA', (512, 1024), (0, 0, 0, 0))
    tower.alpha_composite(fin, ((512 - fin_w) // 2, 0))
    tower.alpha_composite(roof80, ((512 - 100) // 2, fin_h))
    random.seed(80)
    n_src = len(strips)
    y = float(shaft_top)
    for j in range(78):
        src_idx = (j + (j // n_src) * 4) % n_src
        w = int(round(100 + (210 - 100) * (77 - j) / 77))
        h = int(round(tier_h)) if j < 77 else int(shaft_bot - y)
        h = max(6, h)
        fr = strips[src_idx].resize((w, h), Image.LANCZOS)
        dv = random.randint(-6, 6)
        px = fr.load()
        for yy in range(fr.size[1]):
            for xx in range(fr.size[0]):
                r, g, bl, a = px[xx, yy]
                if a > 10:
                    px[xx, yy] = (max(0, min(255, r + dv)), max(0, min(255, g + dv)),
                                  max(0, min(255, bl + dv)), a)
        tower.alpha_composite(fr, ((512 - w) // 2, int(round(y))))
        y += h
    tower.alpha_composite(base, ((512 - base_w) // 2, 1024 - base_h))
    top_fr = tower.crop((0, 0, 512, 512))
    bot_fr = tower.crop((0, 512, 512, 1024))
    # kiểm đếm mái: cực đại địa phương của độ rộng hàng (mái rộng hơn tường kề);
    # chỉ đếm trong vùng mái (dưới chóp, trên bệ đá) để loại mấu chóp + mép bệ.
    arr = _np.asarray(tower)
    widths = (arr[:, :, 3] > 10).sum(axis=1)
    peaks = []
    for yy in range(5, 1020):
        if widths[yy] >= widths[yy - 1] and widths[yy] >= widths[yy + 1]:
            # prominence CHẶT: mái phải cao hơn CẢ HAI phía kề (max), kẻo
            # mấu chóp / cột cửa / bậc thềm cũng tính thành mái.
            ref = max(widths[max(0, yy - 6):yy].min(), widths[yy + 1:yy + 7].min())
            if widths[yy] - ref >= 4:
                if not peaks or yy - peaks[-1] >= 6:
                    peaks.append(yy)
                elif widths[yy] > widths[peaks[-1]]:
                    peaks[-1] = yy
    roof_peaks = [p for p in peaks if top_h - 15 <= p <= 1024 - base_h + 100]
    info = {'frames': {'pavilion': (512, 512), 'pavilionTop': (512, 512)},
            'total_h': 1024, 'base_h': base_h, 'top_h': top_h,
            'shaft_h': shaft_h, 'tier_h': round(tier_h, 2),
            'width_peaks': len(peaks), 'roof_peaks': len(roof_peaks),
            'tiers_expected': 80, 'tiers_ok': len(roof_peaks) == 80}
    return [('pavilionTop', top_fr), ('pavilion', bot_fr)], info


def main():
    report = {'scipy': HAVE_SCIPY, 'assets': {}}
    raws = {
        'paving': 'media-generation-art2-paving-raw-0-37ae95d4-0976-4410-bd63-f4a034bacd9a.png',
        'walltrim': 'media-generation-art2-walltrim-raw-0-abb2500e-095c-41b7-afd4-601ddf3a40ba.png',
        # Tháp Thí Luyện 80 tầng (Huy duyệt 07:24 08/12/2026): ảnh AI thap80 làm
        # nguồn module tầng; tháp 5 tầng cũ chỉ còn là tư liệu tham chiếu.
        'thap80': 'media-generation-media-generation-art2-thap80-0-ff6e4b76-bfd9-4b39-8015-1f0c31fe50d0.webp',
        'pavilion': 'media-generation-art2-thap-thi-luyen-raw-0-71d0cdec-3488-44a5-9cf1-8a51ec56be45.webp',
        'gate': 'media-generation-art2-gate-raw-0-b3490124-cec1-4706-bbc6-346fa7372fb0.png',
        'house': 'media-generation-art2-house-raw-0-87cc12b0-c5ae-4a1d-bac0-497952a79eba.png',
        'tree': 'media-generation-art2-tree-raw-0-311f43bd-ace1-4208-803d-e3c22e422002.png',
        'tower': 'media-generation-art2-tower-raw-0-ba64f2be-093e-4ec6-ae7b-f1982d64e6ef.png',
        # Thành đầy đủ (Huy lệnh 02:13 08/12/2026): tháp nòng chĩa bắc/nam,
        # Xa phu (người + ngựa + xe), nhà mái đỏ (biến thể nhà khu).
        'towerN': 'media-generation-art2-towern-raw-0-34747f7a-046e-4f26-b3ae-5d58d10c33fc.webp',
        'towerS': 'media-generation-art2-towers-raw-0-c8d9612d-43da-4f69-bc97-6a41d72b047a.webp',
        'xaphu': 'media-generation-art2-xaphu-raw-0-cc0ac230-bf51-4bc0-9163-5c97305e328b.webp',
        'house2': 'media-generation-art2-house2-raw-0-e21c35f3-d6a3-42c0-bcbd-2436780aeb00.webp',
        'corner': 'media-generation-art2-corner-raw-0-6ccf226a-8f17-4284-a6fc-79a490bf4101.png',
        'wolfkey': 'media-generation-art2-wolfkey-raw-0-0b2e087b-66be-4f73-9c73-e4b7baba0bd7.png',
        'wolfwalk': 'media-generation-art2-wolfwalk-raw-0-b71e6cac-528e-4c6f-8e3f-e3ff9b480ac4.png',
        'bosskey': 'media-generation-art2-bosskey-raw-0-acc83efc-a94f-4a83-811e-8d2d1d0eaad1.png',
        'bosswalk': 'media-generation-art2-bosswalk-raw-0-aeb1b9dc-db0b-4f03-a250-9b6fb4bce729.png',
    }
    for k, v in raws.items():
        p = os.path.join(RAW, v)
        if not os.path.exists(p):
            report['assets'][k] = {'error': 'missing raw: ' + v}
            print('MISSING', k, v)
    # 1. paving + walltrim (texture, không tách nền)
    paving, pinfo = make_paving(os.path.join(RAW, raws['paving']))
    paving = palette_snap(paving.convert('RGBA'), 'paving')
    report['assets']['paving'] = {'frame': paving.size, 'colors': count_colors(paving), **pinfo}
    trim, tinfo = make_walltrim(os.path.join(RAW, raws['walltrim']))
    trim = palette_snap(trim, 'walltrim')
    report['assets']['walltrim'] = {'frame': trim.size, 'colors': count_colors(trim), **tinfo}
    # 2. sprite tĩnh: tách nền → vừa khung → khóa palette
    specs = [
        ('gate', 448, 448, 420, None),
        ('house', 320, 320, 300, None),
        ('tree', 256, 256, 200, None),
        ('tower', 256, 320, 200, None),
        ('towerN', 256, 256, 200, None),
        ('towerS', 256, 256, 200, None),
        ('xaphu', 256, 256, 240, None),
        ('house2', 256, 256, 240, None),
        ('corner', 256, 256, 200, None),
        ('wolfkey', 256, 256, 90, None),
        ('bosskey', 384, 384, 170, None),
    ]
    frames = [('paving', paving), ('walltrim', trim)]
    for fid, fw, fh, body, fit_h in specs:
        rgba = cutout(os.path.join(RAW, raws[fid]))
        bb = bbox_of(rgba)
        fr = fit_frame(rgba, fw, fh, body, fid, fit_h=fit_h)
        fr = palette_snap(fr, fid)
        frames.append((fid, fr))
        report['assets'][fid] = {'frame': (fw, fh), 'body_w': body,
                                 'raw_bbox': bb, 'colors': count_colors(fr)}
        print('sprite', fid, 'bbox', bb, 'colors', report['assets'][fid]['colors'])
    # 2b. tháp 80 tầng: 2 frame (pavilionTop + pavilion), lắp từ module tầng.
    tower_frames, tower_info = make_tower80()
    for fid, fr in tower_frames:
        fr = palette_snap(fr, fid)
        frames.append((fid, fr))
        report['assets'][fid] = {'frame': fr.size,
                                 'colors': count_colors(fr)}
        print('tower80', fid, 'colors', report['assets'][fid]['colors'])
    report['assets']['tower80'] = tower_info
    print('tower80 tiers:', tower_info['roof_peaks'], '/', tower_info['tiers_expected'],
          'OK' if tower_info['tiers_ok'] else 'SAI SO TANG')
    # 3. walk sheets
    for fid, fw, fh, body, flip in [('wolfwalk', 256, 256, 90, False),
                                    ('bosswalk', 384, 384, 170, True)]:
        rgba = cutout(os.path.join(RAW, raws[fid]), keep_all=True)
        parts = split_walk(rgba, flip=flip)
        report['assets'][fid] = {'frames_found': len(parts), 'flipped': flip}
        print('walk', fid, 'frames', len(parts))
        for i, part in enumerate(parts):
            fr = fit_frame(part, fw, fh, body, '%s_%d' % (fid, i))
            fr = palette_snap(fr, '%s_%d' % (fid, i))
            frames.append(('%s_%d' % (fid, i), fr))
            report['assets']['%s_%d' % (fid, i)] = {'frame': (fw, fh), 'colors': count_colors(fr)}
    # 4. atlas
    atlas, meta, used_h = pack_atlas(frames)
    atlas.save(os.path.join(OUT, 'atlas.png'), optimize=True)
    with open(os.path.join(OUT, 'atlas.json'), 'w', encoding='utf-8') as f:
        json.dump({'size': 2048, 'used_h': used_h, 'frames': meta,
                   'palette': PALETTE_HEX, 'scale': 1}, f, ensure_ascii=False, indent=1)
    # 5. style tile: dải màu + ô đá + đoạn tường + nhà + sói cạnh nhau đúng tỉ lệ
    st = Image.new('RGBA', (1024, 420), (255, 255, 255, 255))
    d = ImageDraw.Draw(st)
    for i, c in enumerate(PALETTE):
        d.rectangle([10 + i * 32, 10, 10 + i * 32 + 30, 40], fill=c + (255,))
    st.alpha_composite(paving.resize((180, 180)), (10, 60))
    st.alpha_composite(trim.resize((512, 160)), (200, 60))
    house_fr = dict(frames)['house']
    st.alpha_composite(house_fr.resize((200, 200)), (200, 230))
    wolf_fr = dict(frames)['wolfkey']
    st.alpha_composite(wolf_fr.resize((200, 200)), (430, 230))
    pav_fr = dict(frames)['pavilion']
    st.alpha_composite(pav_fr.resize((260, 260)), (730, 60))
    st.convert('RGB').save(os.path.join(OUT, 'style-tile.png'))
    # 6. art2-data.js (base64 atlas + frames)
    buf = io.BytesIO()
    atlas.save(buf, format='PNG', optimize=True)
    b64 = base64.b64encode(buf.getvalue()).decode('ascii')
    js = ('// art2 — atlas base64 + frames (Giai đoạn 1). Sinh bởi tools/build-art2.py.\n'
          '// Nạp động khi ?art=moi2; không nạp khi cờ tắt.\n'
          'window.__ART2 = ' + json.dumps(
              {'atlas': 'data:image/png;base64,' + b64, 'frames': meta,
               'palette': PALETTE_HEX, 'size': 2048}, ensure_ascii=False) + ';\n')
    with open(os.path.join(OUT, 'art2-data.js'), 'w', encoding='utf-8') as f:
        f.write(js)
    report['atlas'] = {'size': atlas.size, 'used_h': used_h,
                       'png_bytes': len(buf.getvalue()), 'js_bytes': len(js),
                       'frames': len(meta)}
    with open(os.path.join(OUT, 'GATE0-REPORT.json'), 'w', encoding='utf-8') as f:
        json.dump(report, f, ensure_ascii=False, indent=1)
    print(json.dumps(report, ensure_ascii=False, indent=1))


if __name__ == '__main__':
    main()
