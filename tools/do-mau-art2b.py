# Đo bổ sung cho art bible Giai đoạn 1: màu sói V1 (vùng trung tâm),
# rừng đúng vị trí trên ảnh demo, bề rộng mạch vữa quảng trường.
# Chạy: python3 tools/do-mau-art2b.py
from PIL import Image

DEMO = '/home/hatch/workspace/imagine_media/media-generation-demo-anh-thanh-ba-lang-dao-3-0-4730c067-30d7-4172-875e-defd8c5b2237.webp'
V1 = '/home/hatch/workspace/imagine_media/media-generation-quai-v1-dong-co-xanh-0-916e0235-cae4-43fd-8cac-77f9679621bc.webp'

def top_colors(img, box, n=5):
    crop = img.crop(box).convert('RGB')
    q = crop.quantize(colors=8)
    pal = q.getpalette()
    out = []
    for cnt, idx in sorted(q.getcolors(), reverse=True)[:n]:
        out.append({'hex': '#%02x%02x%02x' % tuple(pal[idx * 3:idx * 3 + 3]),
                    'pct': round(100.0 * cnt / (crop.size[0] * crop.size[1]), 1)})
    return out

def scanline_joints(img, y, x0, x1):
    # Quét ngang 1 dòng: pixel tối (L<95) = mạch vữa; đo độ dài từng đoạn tối
    # và khoảng cách giữa các đoạn (viên đá).
    px = img.load()
    runs, stones = [], []
    cur_dark = 0
    cur_light = 0
    for x in range(x0, x1):
        r, g, b = px[x, y]
        lum = 0.299 * r + 0.587 * g + 0.114 * b
        if lum < 95:
            if cur_light > 0:
                stones.append(cur_light)
                cur_light = 0
            cur_dark += 1
        else:
            if cur_dark > 0:
                runs.append(cur_dark)
                cur_dark = 0
            cur_light += 1
    if cur_dark:
        runs.append(cur_dark)
    if cur_light:
        stones.append(cur_light)
    runs = [r for r in runs if 1 <= r <= 12]
    stones = [s for s in stones if s >= 8]
    def med(a):
        a = sorted(a)
        return a[len(a) // 2] if a else None
    return {'joint_runs': runs[:20], 'joint_med': med(runs),
            'stone_med': med(stones), 'n_joints': len(runs)}

im = Image.open(DEMO).convert('RGB')
v1 = Image.open(V1).convert('RGB')
print('V1 wolf center (600,350,1300,950):', top_colors(v1, (600, 350, 1300, 950)))
print('V1 wolf lower (500,600,1400,1100):', top_colors(v1, (500, 600, 1400, 1100)))
for name, box in [
    ('forest left (150,450,450,750)', (150, 450, 450, 750)),
    ('forest right (1450,450,1750,750)', (1450, 450, 1750, 750)),
    ('forest bottom (700,1050,1200,1200)', (700, 1050, 1200, 1200)),
]:
    print(name, top_colors(im, box))
for y in (820, 860, 900, 940):
    print('plaza joints y=%d:' % y, scanline_joints(im, y, 700, 1250))
