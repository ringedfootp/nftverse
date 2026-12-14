# Renders maps/city.tmj to qa/shots/map-preview.png so the layout can be checked by eye.
#   python tools/render_map.py [scale]
import json, sys, os
from PIL import Image, ImageDraw
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
scale = int(sys.argv[1]) if len(sys.argv) > 1 else 2
m = json.load(open(os.path.join(ROOT, 'maps', 'city.tmj')))
ts = m['tilesets'][0]
sheet = Image.open(os.path.normpath(os.path.join(ROOT, 'maps', ts['image']))).convert('RGBA')
W, H, T, cols = m['width'], m['height'], m['tilewidth'], ts['columns']
out = Image.new('RGBA', (W * T, H * T), (11, 11, 30, 255))
tiles = {}
def tile(gid):
    if gid not in tiles:
        i = gid - 1
        tiles[gid] = sheet.crop(((i % cols) * T, (i // cols) * T, (i % cols) * T + T, (i // cols) * T + T))
    return tiles[gid]
for L in m['layers']:
    if L['type'] != 'tilelayer' or L['name'] == 'collide':
        continue
    for k, gid in enumerate(L['data']):
        if gid:
            out.alpha_composite(tile(gid), ((k % W) * T, (k // W) * T))
d = ImageDraw.Draw(out)
if '--collide' in sys.argv:
    col = next(L for L in m['layers'] if L['name'] == 'collide')
    for k, gid in enumerate(col['data']):
        if gid:
            x, y = (k % W) * T, (k // W) * T
            d.rectangle((x + 4, y + 4, x + 11, y + 11), outline=(255, 0, 0, 255))
for o in next(L for L in m['layers'] if L['type'] == 'objectgroup')['objects']:
    if o['type'] in ('door', 'spawn'):
        d.rectangle((o['x'] - 3, o['y'] - 3, o['x'] + 3, o['y'] + 3), outline=(0, 255, 255, 255))
out = out.resize((W * T * scale, H * T * scale), Image.NEAREST)
os.makedirs(os.path.join(ROOT, 'qa', 'shots'), exist_ok=True)
out.save(os.path.join(ROOT, 'qa', 'shots', 'map-preview.png'))
print('qa/shots/map-preview.png', out.size)
