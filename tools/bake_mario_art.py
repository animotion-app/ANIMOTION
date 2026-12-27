#!/usr/bin/env python3
"""Bake the Mario cluster art (art-src/mario/*.png, the owner's own Nintendo-themed art) into
apps/custom_allinone/hud/art/<name>.json: {w, h, z} where z is base64 of the zlib-deflated straight-alpha RGBA, already
scaled to the size it is drawn at (shared/mario.js artRgba reads it; node's zlib is on the car, no PNG decoder needed).

    python3 tools/bake_mario_art.py        # needs Pillow, numpy, scipy
"""
import base64, json, os, zlib
import numpy as np
from PIL import Image
from bake_mario_font import sheet_bank      # the same folder
HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, '..', 'art-src', 'mario')
OUT = os.path.join(HERE, '..', 'apps', 'custom_allinone', 'hud', 'art')
# name: drawn size (w, h) in the 1920x720 panel
SIZES = {
    'moon': (260, 260), 'trees-left': (480, 150), 'trees-mid': (960, 70), 'trees-right': (480, 150),
    'scale-lu': (269, 269), 'scale-ll': (249, 181), 'scale-ru': (366, 271), 'scale-rl': (262, 183),
    'scale-mph': (70, 20), 'logo': (174, 68),
    'ghost': (86, 86), 'ghost-dark': (90, 90), 'ghost-glow': (370, 370),
}
# Fewer layers: the static art is merged into a few images (cluster-render draws at most 8 layers per connection).
# group: (z, [(piece, x, y)])  positions are panel pixels
GROUPS = {
    'art-moon': (10, [('moon', 1150, 95)]),
    'art-trees': (20, [('trees-left', 0, 496), ('trees-mid', 480, 576), ('trees-right', 1440, 496)]),
    'art-scale-l': (50, [('scale-lu', 115, 118), ('scale-ll', 162, 449)]),
    'art-scale-r': (52, [('scale-ru', 1459, 117), ('scale-rl', 1515, 448)]),
    'art-centre': (54, [('logo', 879, 152), ('scale-mph', 924, 442)]),
}
# The speed dial's numbers and its unit are in the pictures: the same two again for km/h (Units: km/h), in the sheet's own
# font, each number where the mph one stands (right edge, top; canvas px), the values hud.js SPEED_SCALE.metric. A 3-digit
# number stands where 80 did, so both pictures get PAD px more room on the left: one box in the layout, whichever shows.
PAD = 26
BLUE = (42, 163, 255)
KMH = [('320', 199, 0), ('250', 164, 52), ('180', 132, 105), ('150', 95, 157), ('120', 38, 244), ('90', 82, 331), ('60', 120, 383), ('30', 155, 436), ('0', 178, 488)]
os.makedirs(OUT, exist_ok=True)

def label(bank, text, cap, gap):
    ref = max(b.shape[0] for b in bank.values())
    ims = []
    for ch in text:
        a = bank[ch]
        ims.append(Image.fromarray((a * 255).astype(np.uint8), 'L').resize((max(1, round(a.shape[1] * cap / ref)), max(1, round(a.shape[0] * cap / ref))), Image.LANCZOS))
    out = Image.new('L', (sum(i.width for i in ims) + gap * (len(ims) - 1), cap), 0)
    x = 0
    for i in ims:
        out.paste(i, (x, cap - i.height))
        x += i.width + gap
    im = Image.new('RGBA', out.size, BLUE + (0,))
    im.putalpha(out)
    return im

def load(name):
    w, h = SIZES[name]
    im = Image.open(os.path.join(SRC, name + '.png')).convert('RGBA')
    if im.size != (w, h):
        # resize on premultiplied colour so transparent edges do not bleed dark
        r, g, b, a = im.split()
        z = Image.new('L', im.size, 0)
        pm = Image.merge('RGBA', (Image.composite(r, z, a), Image.composite(g, z, a), Image.composite(b, z, a), a)).resize((w, h), Image.LANCZOS)
        px = pm.load()
        for y in range(h):
            for x in range(w):
                R, G, B, A = px[x, y]
                if A:
                    px[x, y] = (min(255, R * 255 // A), min(255, G * 255 // A), min(255, B * 255 // A), A)
        im = pm
    return im

total = 0
def write(name, im, extra):
    global total
    w, h = im.size
    z = base64.b64encode(zlib.compress(im.tobytes(), 9)).decode('ascii')
    d = {'w': w, 'h': h, 'z': z}
    d.update(extra)
    with open(os.path.join(OUT, name + '.json'), 'w') as f:
        json.dump(d, f, separators=(',', ':'))
    total += len(z)
    print('%-12s %4dx%-4d %7d bytes json' % (name, w, h, len(z)))

for name in ('ghost', 'ghost-dark', 'ghost-glow'):
    write(name, load(name), {})
bank = sheet_bank()
for name, (zi, pieces) in GROUPS.items():
    x0 = min(p[1] for p in pieces); y0 = min(p[2] for p in pieces)
    x1 = max(p[1] + SIZES[p[0]][0] for p in pieces); y1 = max(p[2] + SIZES[p[0]][1] for p in pieces)
    canvas = Image.new('RGBA', (x1 - x0, y1 - y0), (0, 0, 0, 0))
    for piece, x, y in pieces:
        canvas.alpha_composite(load(piece), (x - x0, y - y0))
    if name == 'art-scale-l':
        wide = Image.new('RGBA', (canvas.width + PAD, canvas.height), (0, 0, 0, 0))
        wide.alpha_composite(canvas, (PAD, 0))
        canvas, x0 = wide, x0 - PAD
        km = canvas.copy()
        km.paste((0, 0, 0, 0), (0, 0, PAD + 210, km.height))           # the numbers
        km.paste((0, 0, 0, 0), (PAD + 210, 0, km.width, 30))           # MPH; the fuel gauge's 1, 1/2, 0 stay
        for text, right, top in KMH:
            im = label(bank, text, 24, 1)
            km.alpha_composite(im, (PAD + right + 1 - im.width, top))
        km.alpha_composite(label(bank, 'KM/H', 15, 1), (PAD + 217, 4))
        write(name + '-km', km, {'x': x0, 'y': y0, 'z_order': zi})
    if name == 'art-centre':
        km = canvas.copy()
        km.paste((0, 0, 0, 0), (0, 442 - y0, km.width, km.height))
        im = label(bank, 'KM/H', 20, 2)
        km.alpha_composite(im, (959 - x0 - im.width // 2, 442 - y0))
        write(name + '-km', km, {'x': x0, 'y': y0, 'z_order': zi})
    write(name, canvas, {'x': x0, 'y': y0, 'z_order': zi})
print('total', total)
