#!/usr/bin/env python3
"""Bake the Game Boi cluster's two pictures (the window on the right) into apps/custom_allinone/hud/art:
gb-comfort.json (Comfort and Eco Pro: it bobs and pixel Zs float up from it) and gb-sport.json (Sport: it shakes, lightning
round it). Each picture's see-through margins are trimmed, then it is scaled to fit its box (shared/gbdash.js PIC), aspect
kept. Use pictures with a see-through background (PNG); a solid background shows as a box.

    python3 tools/bake_gb_pictures.py --comfort sleepy.png --sport charged.png     # needs Pillow
    python3 tools/bake_gb_pictures.py --comfort sleepy.png                          # just one of them

Format as tools/bake_mario_art.py: {w, h, z} with z the base64 of the zlib-deflated straight-alpha RGBA.
"""
import argparse, base64, json, os, zlib
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'apps', 'custom_allinone', 'hud', 'art')
BOX = {'comfort': (236, 151), 'sport': (220, 310)}      # shared/gbdash.js PIC (w, h)


def bake(which, path):
    im = Image.open(path).convert('RGBA')
    bb = im.getchannel('A').getbbox()
    if bb:
        im = im.crop(bb)
    bw, bh = BOX[which]
    k = min(bw / im.width, bh / im.height)
    im = im.resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.NEAREST if k >= 1 else Image.LANCZOS)
    d = {'w': im.width, 'h': im.height, 'source': os.path.basename(path), 'z': base64.b64encode(zlib.compress(im.tobytes(), 9)).decode('ascii')}
    out = os.path.join(OUT, 'gb-' + which + '.json')
    with open(out, 'w') as f:
        json.dump(d, f, separators=(',', ':'))
    print('wrote', os.path.relpath(out), im.width, 'x', im.height)


ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
ap.add_argument('--comfort', help='picture for Comfort and Eco Pro')
ap.add_argument('--sport', help='picture for Sport')
a = ap.parse_args()
if not a.comfort and not a.sport:
    ap.error('give --comfort and/or --sport')
for which in ('comfort', 'sport'):
    if getattr(a, which):
        bake(which, getattr(a, which))
