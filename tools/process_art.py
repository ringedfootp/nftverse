"""Turn the ChatGPT pictures in art/src/ into the files the game serves (assets/art/).

Usage: python tools/process_art.py
Nothing here draws art: it only cuts the flat magenta background away, crops, scales
and recolours the generated pictures (see art/PROMPTS.md and CREDITS.md).
"""
import os
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'art', 'src')
OUT = os.path.join(ROOT, 'assets', 'art')
os.makedirs(OUT, exist_ok=True)


def load(name):
    with Image.open(os.path.join(SRC, name)) as im:
        return np.asarray(im.convert('RGB')).astype(np.float32)


def magenta_alpha(a):
    """Alpha from how magenta each pixel is, measured against the picture's own corners.
    GPT's 'pure #ff00ff' is really ~#fc04fa with noise, so the key is relative to it."""
    k = 24
    corners = np.concatenate([a[:k, :k].reshape(-1, 3), a[:k, -k:].reshape(-1, 3),
                              a[-k:, :k].reshape(-1, 3), a[-k:, -k:].reshape(-1, 3)])
    bg = np.median(corners, axis=0)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    full = max(1.0, min(bg[0], bg[2]) - bg[1])
    m = np.clip((np.minimum(r, b) - g) / full, 0, 1)
    dist = np.sqrt(((a - bg) ** 2).sum(axis=2))
    alpha = 1 - m
    alpha[dist < 60] = 0                      # the background itself, noise included
    return alpha, bg


def bbox(alpha, thr=0.5):
    ys, xs = np.where(alpha > thr)
    return xs.min(), ys.min(), xs.max() + 1, ys.max() + 1


def premul_resize(rgb, alpha, size):
    """Box-filter shrink that ignores the background colour (premultiplied)."""
    pm = np.dstack([rgb * alpha[..., None], alpha * 255]).clip(0, 255).astype(np.uint8)
    im = Image.fromarray(pm, 'RGBA').resize(size, Image.BOX)
    o = np.asarray(im).astype(np.float32)
    al = o[..., 3] / 255
    col = np.where(al[..., None] > 0.01, o[..., :3] / np.maximum(al[..., None], 0.01), 0)
    return col.clip(0, 255), al


def pixelate(rgb, alpha, size, colours=20):
    """Shrink to real pixel size: hard edges and a small palette, like hand-made sprites."""
    col, al = premul_resize(rgb, alpha, size)
    hard = al >= 0.5
    img = Image.fromarray(col.astype(np.uint8), 'RGB')
    pal = img.quantize(colors=colours, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).convert('RGB')
    out = np.dstack([np.asarray(pal), np.where(hard, 255, 0)]).astype(np.uint8)
    return Image.fromarray(out, 'RGBA')


def soft(rgb, alpha, size):
    col, al = premul_resize(rgb, alpha, size)
    al = np.clip((al - 0.15) / 0.7, 0, 1)
    return Image.fromarray(np.dstack([col, al * 255]).astype(np.uint8), 'RGBA')


def unmix(a, alpha, bg):
    """Take the magenta tint back out of edge pixels."""
    al = np.maximum(alpha, 0.01)[..., None]
    return ((a - (1 - al) * bg) / al).clip(0, 255)


report = []

# 1. wordmark: cut out, crop, 2x size for a ~32 px tall logo
a = load('logo-wordmark.png'); al, bg = magenta_alpha(a)
x0, y0, x1, y1 = bbox(al, 0.08)
P = 8; x0, y0, x1, y1 = max(0, x0 - P), max(0, y0 - P), x1 + P, y1 + P
rgb = unmix(a, al, bg)[y0:y1, x0:x1]; al = al[y0:y1, x0:x1]
h = 64; w = round((x1 - x0) * h / (y1 - y0))
soft(rgb, al, (w, h)).save(os.path.join(OUT, 'wordmark.png'), optimize=True)
report.append(('wordmark.png', w, h))

# 2. app icon: the rounded square on magenta -> transparent PNG icons + a solid apple icon
a = load('logo-mark.png'); al, bg = magenta_alpha(a)
x0, y0, x1, y1 = bbox(al)
side = max(x1 - x0, y1 - y0); cx, cy = (x0 + x1) // 2, (y0 + y1) // 2
x0, y0 = max(0, cx - side // 2), max(0, cy - side // 2)
rgb = unmix(a, al, bg)[y0:y0 + side, x0:x0 + side]; alc = al[y0:y0 + side, x0:x0 + side]
for s in (512, 192, 32):
    soft(rgb, alc, (s, s)).save(os.path.join(OUT, f'icon-{s}.png'), optimize=True)
    report.append((f'icon-{s}.png', s, s))
ic = soft(rgb, alc, (180, 180)); apple = Image.new('RGBA', (180, 180), (10, 10, 31, 255)); apple.alpha_composite(ic)
apple.convert('RGB').save(os.path.join(OUT, 'apple-touch-icon.png'), optimize=True)
report.append(('apple-touch-icon.png', 180, 180))

# 3. key art: the link preview picture, 1200x630
with Image.open(os.path.join(SRC, 'key-art.png')) as im:
    im = im.convert('RGB'); sc = 1200 / im.width; im = im.resize((1200, round(im.height * sc)), Image.LANCZOS)
    top = (im.height - 630) // 2; im.crop((0, top, 1200, top + 630)).save(os.path.join(OUT, 'og.jpg'), quality=86)
report.append(('og.jpg', 1200, 630))

# 4. arcade cabinet: a real-size pixel sprite (48 px tall), shown at 2x
a = load('arcade-cabinet.png'); al, bg = magenta_alpha(a)
x0, y0, x1, y1 = bbox(al)
rgb = unmix(a, al, bg)[y0:y1, x0:x1]; alc = al[y0:y1, x0:x1]
h = 48; w = round((x1 - x0) * h / (y1 - y0))
pixelate(rgb, alc, (w, h), 16).save(os.path.join(OUT, 'cabinet.png'), optimize=True)
report.append(('cabinet.png', w, h))

# 5. four extra characters: 4x4 sheet (rows = people; columns = front, left, right, back)
#    -> 32x32 frames, row per person, 12 columns = 4 facings x 3 walk steps
#    (step 0 stands; steps 1 and 2 are the same frame lifted one pixel, a walk bob)
a = load('default-chars.png'); al, bg = magenta_alpha(a)
rgbu = unmix(a, al, bg)
H, W = al.shape; cw, ch = W / 4, H / 4
cells = []
for r in range(4):
    for c in range(4):
        X0, Y0, X1, Y1 = round(c * cw), round(r * ch), round((c + 1) * cw), round((r + 1) * ch)
        sub = al[Y0:Y1, X0:X1]
        bx0, by0, bx1, by1 = bbox(sub)
        cells.append((r, c, X0 + bx0, Y0 + by0, X0 + bx1, Y0 + by1))
tallest = max(c[5] - c[3] for c in cells)
FIG = 29                       # the tallest person is 29 px; everyone shares one scale
scale = FIG / tallest
sheet = Image.new('RGBA', (12 * 32, 4 * 32), (0, 0, 0, 0))
for r, c, x0, y0, x1, y1 in cells:
    if c == 2:                 # GPT drew both side views facing left: right = the left view mirrored
        x0, y0, x1, y1 = next(t[2:] for t in cells if t[0] == r and t[1] == 1)
    w, h = max(1, round((x1 - x0) * scale)), max(1, round((y1 - y0) * scale))
    spr = pixelate(rgbu[y0:y1, x0:x1], al[y0:y1, x0:x1], (w, h), 18)
    if c == 2: spr = spr.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
    for step, lift in ((0, 0), (1, 1), (2, 1)):
        fx = (c * 3 + step) * 32 + (32 - w) // 2
        fy = r * 32 + 32 - h - lift
        sheet.alpha_composite(spr, (fx, fy))
sheet.save(os.path.join(OUT, 'chars-extra.png'), optimize=True)
report.append(('chars-extra.png', sheet.width, sheet.height))

# 6. share card background, 1200x630
with Image.open(os.path.join(SRC, 'share-card-bg.png')) as im:
    im = im.convert('RGB'); sc = 1200 / im.width; im = im.resize((1200, round(im.height * sc)), Image.NEAREST)
    top = im.height - 630; im.crop((0, top, 1200, top + 630)).save(os.path.join(OUT, 'share-bg.png'), optimize=True)
report.append(('share-bg.png', 1200, 630))

for name, w, h in report:
    print(f'{name:22s} {w}x{h}  {os.path.getsize(os.path.join(OUT, name)) // 1024} KB')
