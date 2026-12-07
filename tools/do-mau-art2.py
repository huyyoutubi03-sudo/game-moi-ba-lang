# Đo màu thật từ ảnh demo thành đã duyệt (art bible Giai đoạn 1).
# Chạy: python3 tools/do-mau-art2.py
# Đo lại màu đào hồng bằng phân đoạn pixel hồng (CV2 cắt sai tọa độ trước đó),
# và xác nhận lại số đo quảng trường / tường / mái của CV2.
import json
from PIL import Image

DEMO = '/home/hatch/workspace/imagine_media/media-generation-demo-anh-thanh-ba-lang-dao-3-0-4730c067-30d7-4172-875e-defd8c5b2237.webp'
V1 = '/home/hatch/workspace/imagine_media/media-generation-quai-v1-dong-co-xanh-0-916e0235-cae4-43fd-8cac-77f9679621bc.webp'

def med_color(px):
    px = sorted(px)
    n = len(px)
    return tuple(px[n // 2][i] for i in range(3)) if n else None

def top_colors(img, box, n=3):
    crop = img.crop(box).convert('RGB')
    q = crop.quantize(colors=8)
    pal = q.getpalette()
    counts = sorted(q.getcolors(), reverse=True)
    out = []
    for cnt, idx in counts[:n]:
        out.append({'hex': '#%02x%02x%02x' % tuple(pal[idx * 3:idx * 3 + 3]),
                    'pct': round(100.0 * cnt / (crop.size[0] * crop.size[1]), 1)})
    return out

def main():
    im = Image.open(DEMO).convert('RGB')
    W, H = im.size
    print('demo size:', W, H)
    # Đào hồng: phân đoạn pixel hồng (R cao, G trung, B trung-cao, R-G>30)
    px = im.load()
    pinks = []
    step = 2
    for y in range(0, H, step):
        for x in range(0, W, step):
            r, g, b = px[x, y]
            if r > 170 and 110 < g < 210 and 130 < b < 220 and (r - g) > 30 and (r - b) > 5:
                pinks.append((r, g, b))
    print('pink pixels (sampled):', len(pinks))
    if pinks:
        m = med_color(pinks)
        print('peach median: #%02x%02x%02x' % m)
        # top 3 màu hồng bằng quantize trên pixel hồng
        tmp = Image.new('RGB', (len(pinks), 1))
        tmp.putdata(pinks)
        q = tmp.quantize(colors=5)
        pal = q.getpalette()
        for cnt, idx in sorted(q.getcolors(), reverse=True):
            print('  pink #%02x%02x%02x %.1f%%' % (
                tuple(pal[idx * 3:idx * 3 + 3])[0],
                tuple(pal[idx * 3:idx * 3 + 3])[1],
                tuple(pal[idx * 3:idx * 3 + 3])[2],
                100.0 * cnt / len(pinks)))
    # Quảng trường: vùng đá giữa sân, tránh lầu/đường/cây (lấy 2 patch)
    for name, box in [
        ('plaza patch A (x900-1200,y800-950)', (900, 800, 1200, 950)),
        ('plaza patch B (x300-600,y850-1000)', (300, 600, 600, 1000)),
        ('north wall (x600-1300,y180-215)', (600, 180, 1300, 215)),
        ('pavilion roof (x880-1010,y380-450)', (880, 380, 1010, 450)),
        ('forest (x100-500,y100-250)', (100, 100, 500, 250)),
        ('sea (x1400-1900,y60-180)', (1400, 60, 1900, 180)),
    ]:
        print(name, top_colors(im, box))
    # Ảnh V1: màu sói xám + cỏ
    v1 = Image.open(V1).convert('RGB')
    print('V1 size:', v1.size)
    print('V1 whole:', top_colors(v1, (0, 0, v1.size[0], v1.size[1]), n=5))
    res = {'demo': f'{W}x{H}'}
    print(json.dumps(res))

if __name__ == '__main__':
    main()
