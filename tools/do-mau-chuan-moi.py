# Đo bảng màu từ ẢNH CHUẨN MỚI (Huy gửi 00:48 08/12/2026) cho art bible/palette.
# anh-thanh-chuan.png (1600x1066) THAY demo-3 làm chuẩn thành.
# anh-chuan-map-quai.jpg (1920x1280) làm chuẩn map + quái.
# Chạy: python3 tools/do-mau-chuan-moi.py
from PIL import Image

THANH = '/home/hatch/workspace/game-moi-ba-lang/anh-chuan/anh-thanh-chuan.png'
MAPQ = '/home/hatch/workspace/game-moi-ba-lang/anh-chuan/anh-chuan-map-quai.jpg'

def top_colors(img, box, n=4):
    crop = img.crop(box).convert('RGB')
    q = crop.quantize(colors=8)
    pal = q.getpalette()
    out = []
    for cnt, idx in sorted(q.getcolors(), reverse=True)[:n]:
        out.append({'hex': '#%02x%02x%02x' % tuple(pal[idx * 3:idx * 3 + 3]),
                    'pct': round(100.0 * cnt / (crop.size[0] * crop.size[1]), 1)})
    return out

def med_color(px):
    px = sorted(px)
    n = len(px)
    return tuple(px[n // 2][i] for i in range(3)) if n else None

def main():
    t = Image.open(THANH).convert('RGB')
    print('thanh size:', t.size)
    # Đào hồng: phân đoạn pixel hồng toàn ảnh
    px = t.load()
    W, H = t.size
    pinks = []
    for y in range(0, H, 2):
        for x in range(0, W, 2):
            r, g, b = px[x, y]
            if r > 170 and 110 < g < 210 and 130 < b < 220 and (r - g) > 30 and (r - b) > 5:
                pinks.append((r, g, b))
    print('peach pixels:', len(pinks))
    if pinks:
        m = med_color(pinks)
        print('peach median: #%02x%02x%02x' % m)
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
    for name, box in [
        ('plaza A center (650,550,950,680)', (650, 550, 950, 680)),
        ('plaza B left (350,550,550,700)', (350, 550, 550, 700)),
        ('wall north (600,150,1000,175)', (600, 150, 1000, 175)),
        ('wall south (300,830,1300,855)', (300, 830, 1300, 855)),
        ('pavilion roof (740,320,860,380)', (740, 320, 860, 380)),
        ('house roof N (450,190,550,220)', (450, 190, 550, 220)),
        ('south gate roof (740,760,860,800)', (740, 760, 860, 800)),
        ('pavilion columns (760,410,840,440)', (760, 410, 840, 440)),
        ('forest TL (100,100,350,220)', (100, 100, 350, 220)),
        ('forest bottom (100,950,400,1050)', (100, 950, 400, 1050)),
        ('sea top (100,10,500,60)', (100, 10, 500, 60)),
    ]:
        print(name, top_colors(t, box))
    m = Image.open(MAPQ).convert('RGB')
    print('map-quai size:', m.size)
    for name, box in [
        ('ice wolf (1380,850,1600,1050)', (1380, 850, 1600, 1050)),
        ('stone warrior (880,1100,1040,1270)', (880, 1100, 1040, 1270)),
        ('leaf goblin (20,850,220,1050)', (20, 850, 220, 1050)),
        ('ring green (700,400,1200,600)', (700, 400, 1200, 600)),
        ('ring rock (300,80,500,150)', (300, 80, 500, 150)),
        ('ring lava (1400,300,1550,400)', (1400, 300, 1550, 400)),
        ('ring ice (250,300,350,450)', (250, 300, 350, 450)),
        ('sea (50,50,250,120)', (50, 50, 250, 120)),
        ('row bg (100,1150,500,1250)', (100, 1150, 500, 1250)),
    ]:
        print(name, top_colors(m, box))

if __name__ == '__main__':
    main()
