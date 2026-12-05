#!/usr/bin/env python3
"""Bake the Game Boi Charizard cluster's two pictures into apps/custom_clusters/hud/art: gbc-comfort.json (Small D,
Comfort and Eco Pro) and gbc-sport.json (Big D, Sport). The owner's pixel pictures (art-src/gbc) have a flame on the
tail; it is taken out here (its flame colours inside a box round the tail tip) because shared/gbcdash.js draws a live
pixel fire in its place. Each picture is scaled to fit its box (shared/gbcdash.js PIC), aspect kept, and the fire's box
in the layer is printed: copy it into PIC.

    python3 tools/bake_gbc_pictures.py          # needs Pillow and numpy

Format as tools/bake_mario_art.py: {w, h, z} with z the base64 of the zlib-deflated straight-alpha RGBA.
"""
import base64, json, os, zlib
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, '..', 'art-src', 'gbc')
OUT = os.path.join(HERE, '..', 'apps', 'custom_clusters', 'hud', 'art')
# picture, box in the panel layer (shared/gbcdash.js PIC), the flame's box in the source picture (x0, y0, x1, y1),
# and how far the live fire reaches past the drawn flame (above and to the sides, as a share of its size)
JOBS = {
    'comfort': ('Small D.png', (40, 90, 170, 213), (176, 76, 234, 163), (0.35, 0.18)),
    'sport': ('Big D.png', (10, 56, 230, 259), (138, 20, 232, 124), (0.60, 0.22)),
}


def bake(which):
    name, (bx, by, bw, bh), (x0, y0, x1, y1), (up, side) = JOBS[which]
    im = Image.open(os.path.join(SRC, name)).convert('RGBA')
    a = np.array(im).astype(int)
    r, g, b, al = a[..., 0], a[..., 1], a[..., 2], a[..., 3]
    m = (al > 100) & (r > 170) & (b < 110) & ((r - g) > 15)
    keep = np.zeros_like(m); keep[y0:y1, x0:x1] = True
    m &= keep
    grow = m.copy()                                   # one pixel round it too (soft edges of the flame)
    grow[1:] |= m[:-1]; grow[:-1] |= m[1:]; grow[:, 1:] |= m[:, :-1]; grow[:, :-1] |= m[:, 1:]
    flame_col = (r > 150) & (b < 130) & ((r - g) > 0)
    out = np.array(im)
    out[m | (grow & flame_col & keep)] = 0
    ys, xs = np.where(m)
    fx0, fx1, fy0, fy1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    k = min(bw / im.width, bh / im.height)
    pic = Image.fromarray(out.astype(np.uint8)).resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.LANCZOS)
    # the picture sits centred in its box (gbcpic fits it the same way): the fire's box in the layer
    ox, oy = bx + (bw - pic.width) / 2, by + (bh - pic.height) / 2
    fw, fh = (fx1 - fx0) * (1 + 2 * side), (fy1 - fy0) * (1 + up)
    fire = [round(ox + (fx0 - (fx1 - fx0) * side) * k), round(oy + (fy1 - fh) * k), round(fw * k), round(fh * k)]
    d = {'w': pic.width, 'h': pic.height, 'source': name, 'z': base64.b64encode(zlib.compress(pic.tobytes(), 9)).decode('ascii')}
    path = os.path.join(OUT, 'gbc-' + which + '.json')
    with open(path, 'w') as f:
        json.dump(d, f, separators=(',', ':'))
    print('wrote', os.path.relpath(path), pic.width, 'x', pic.height, ' fire box', fire)


for w in ('comfort', 'sport'):
    bake(w)
