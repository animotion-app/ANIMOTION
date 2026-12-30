#!/usr/bin/env python3
"""
screen_previews.py - the pictures ANIMOTION's Screens tab shows of each centre-screen design (shared/page.js swatch).

    python3 kit/tools/build.py custom_allinone && python3 tools/screen_previews.py

Shoots every design with tools/shot_screens.js (the built app, demo data) and writes
apps/custom_allinone/hud/previews/screen_<id>.json = { big, small: {w, h, z} } like tools/previews.py's
(z = base64 of the zlib-deflated RGBA rows): big, the middle of the design at the tab's big picture's shape;
small, its very middle at a gallery card's shape. Rebuild the app afterwards (the build packs hud/).
Needs Pillow (pip install pillow).
"""
import base64
import json
import os
import subprocess
import sys
import zlib

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..')
DIST = os.path.join(ROOT, 'dist', 'custom_allinone')
SHOTS = os.path.join(ROOT, 'preview', 'screens')
OUT = os.path.join(ROOT, 'apps', 'custom_allinone', 'hud', 'previews')
BIG = (888, 333)          # the big picture, 523 x 196 on the page
SMALL = (280, 105)        # a gallery card's picture, the cluster theme cards' shape (tools/previews.py panel small)


def crop(im, ratio):
    """The middle of im at w / h = ratio."""
    w, h = im.size
    if w / h > ratio:
        cw = round(h * ratio)
        x = (w - cw) // 2
        return im.crop((x, 0, x + cw, h))
    ch = round(w / ratio)
    y = (h - ch) // 2
    return im.crop((0, y, w, y + ch))


def enc(im, size):
    # 256 colours (tools/preview_pal.py): a fifth of RGBA, so the Store's on-car build stays under its 200 MiB of writes
    from preview_pal import enc as pal
    return pal(crop(im, size[0] / size[1]).resize(size, Image.LANCZOS))


def main():
    if not os.path.isdir(DIST):
        sys.exit('build first: python3 kit/tools/build.py custom_allinone')
    os.makedirs(SHOTS, exist_ok=True)
    subprocess.run(['node', os.path.join(HERE, 'shot_screens.js'), DIST, SHOTS], check=True)
    for f in sorted(os.listdir(SHOTS)):
        if not f.endswith('.png') or f == 'road.png':     # (Road View's own: a street of the bench's drive, bench/fake-road.js)
            continue
        im = Image.open(os.path.join(SHOTS, f)).convert('RGBA')
        name = 'screen_' + f[:-4]
        out = {'big': enc(im, BIG), 'small': enc(im, SMALL)}
        with open(os.path.join(OUT, name + '.json'), 'w') as fh:
            json.dump(out, fh, separators=(',', ':'))
        print('wrote hud/previews/%s.json %d KB' % (name, os.path.getsize(os.path.join(OUT, name + '.json')) // 1024))


if __name__ == '__main__':
    main()
