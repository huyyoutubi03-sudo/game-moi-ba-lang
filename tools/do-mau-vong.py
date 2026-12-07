# Đo màu cả bộ ảnh chuẩn quái/boss V1–V8 + map đảo 8 vòng (Huy chốt khóa 00:51).
# Chỉ đo số để ghi vào art bible (phụ lục vòng); quái/boss là đợt 2.
# Chạy: python3 tools/do-mau-vong.py
from PIL import Image

FILES = {
    'map-dao': '/home/hatch/workspace/imagine_media/media-generation-ban-do-dao-ba-lang-8-vong-0-83236ada-b0ef-4fce-8657-6f54ab9487f8.webp',
    'V1': '/home/hatch/workspace/imagine_media/media-generation-quai-v1-dong-co-xanh-0-916e0235-cae4-43fd-8cac-77f9679621bc.webp',
    'V2': '/home/hatch/workspace/imagine_media/media-generation-quai-v2-rung-suong-mu-0-b272c64c-0a33-4098-ae83-11fdb106278c.webp',
    'V3': '/home/hatch/workspace/imagine_media/media-generation-quai-v3-doi-da-xam-0-b1781a5d-524f-4757-87ac-500d80940d20.webp',
    'V4': '/home/hatch/workspace/imagine_media/media-generation-quai-v4-nui-da-den-0-f466754a-ec57-4d59-b389-f796d876c38f.webp',
    'V5': '/home/hatch/workspace/imagine_media/media-generation-quai-v5-rung-doc-0-3d13c60c-b8b9-4bf7-b072-530bbabdf20a.webp',
    'V6': '/home/hatch/workspace/imagine_media/media-generation-quai-v6-hoang-mac-lua-0-be25024d-12f6-40b6-b64e-11e5016d5954.webp',
    'V7': '/home/hatch/workspace/imagine_media/media-generation-quai-v7-bang-nguyen-0-b247ab3b-a7ad-4514-b5a7-0d03be747065.webp',
    'V8': '/home/hatch/workspace/imagine_media/media-generation-quai-v8-vuc-hac-am-0-35dabf41-33fe-4f30-a2ff-92ec238ce265.webp',
}

def top_colors(img, box, n=5):
    crop = img.crop(box).convert('RGB')
    q = crop.quantize(colors=8)
    pal = q.getpalette()
    out = []
    for cnt, idx in sorted(q.getcolors(), reverse=True)[:n]:
        out.append('#%02x%02x%02x(%.0f%%)' % (
            tuple(pal[idx * 3:idx * 3 + 3])[0],
            tuple(pal[idx * 3:idx * 3 + 3])[1],
            tuple(pal[idx * 3:idx * 3 + 3])[2],
            100.0 * cnt / (crop.size[0] * crop.size[1])))
    return out

for name, path in FILES.items():
    im = Image.open(path).convert('RGB')
    W, H = im.size
    cx0, cy0, cx1, cy1 = int(W * 0.25), int(H * 0.25), int(W * 0.75), int(H * 0.75)
    print(name, f'{W}x{H}',
          'whole:', top_colors(im, (0, 0, W, H)),
          'center:', top_colors(im, (cx0, cy0, cx1, cy1)))
