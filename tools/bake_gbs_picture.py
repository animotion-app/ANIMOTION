#!/usr/bin/env python3
"""Bake Game Boi Doctor Strange's picture (the window on the right) into apps/custom_allinone/hud/art/gbs-dr.json.

The owner's pixel Doctor Strange is a short animation (his idv7lol theme "Dr Man": "pixel DR.mp4", which the Studio keeps
as one sheet of 320 x 320 frames on a white background). Each frame is read back to its own pixel grid (10 px a cell in
the sheet), the white background and the black ground line under his feet are taken out, and every frame is cropped to
the cells any frame uses (16 x 17), so the whole animation is one tiny sheet the shader draws 1:1 at CELL px a cell.

The texture is two sheets stacked (one read each, straight, no loops: shared/gbsdash.js):
  top:    the frames (straight-alpha RGBA), COLS across
  bottom: each frame's glow (its shape spread by two cells and softened: his aura in Sport)

    python3 tools/bake_gbs_picture.py --src art-src/gbs/dr-frames.png     # needs Pillow and numpy

Format as tools/bake_mario_art.py: {w, h, z} (z: base64 of the zlib-deflated RGBA), plus frames, cols, fw, fh (a frame's
cells) and cell.
"""
import argparse, base64, json, os, zlib
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'apps', 'custom_allinone', 'hud', 'art', 'gbs-dr.json')
FRAME = 320            # the sheet's frames (px)
GRID = 10              # the art's cell in the sheet (px)
CELL = 12              # px a cell on the cluster
COLS = 7


def cells_of(f, oy):
    xs = np.arange(GRID // 2, FRAME, GRID); ys = np.arange(oy + GRID // 2, FRAME, GRID)
    ys = ys[ys < FRAME]
    c = f[np.ix_(ys, xs)]
    on = ~(c[..., :3].min(axis=2) > 225) & (c[..., 3] > 128)          # not the white background
    return c[..., :3], on


def grid_offset(f):
    best = None
    for oy in range(GRID):
        c, _ = cells_of(f, oy)
        ys = np.arange(oy + GRID // 2, FRAME, GRID)
        d = 0.0
        for dy in (-3, 3):
            yy = np.clip(ys[:len(c)] + dy, 0, FRAME - 1)
            xs = np.arange(GRID // 2, FRAME, GRID)
            d += np.abs(f[np.ix_(yy, xs)][..., :3].astype(int) - c.astype(int)).mean()
        if best is None or d < best[0]:
            best = (d, oy)
    return best[1]


def blur(m, r):
    out = np.zeros_like(m, dtype=float); n = 0.0
    for dy in range(-r, r + 1):
        for dx in range(-r, r + 1):
            w = max(0.0, 1.0 - (dx * dx + dy * dy) ** 0.5 / (r + 1))
            out += w * np.roll(np.roll(m.astype(float), dy, 0), dx, 1); n += w
    return out / n


def bake(path):
    sheet = np.asarray(Image.open(path).convert('RGBA'))
    rows, cols = sheet.shape[0] // FRAME, sheet.shape[1] // FRAME
    frames = []
    for r in range(rows):
        for c in range(cols):
            f = sheet[r * FRAME:(r + 1) * FRAME, c * FRAME:(c + 1) * FRAME]
            if ((f[..., :3].min(axis=2) < 225) & (f[..., 3] > 128)).sum() == 0:     # empty slots (white, or see-through)
                continue
            frames.append(f)
    oy = grid_offset(frames[len(frames) // 2])
    F = []
    for f in frames:
        c, on = cells_of(f, oy)
        # the ground line: the lowest rows of only dark cells, below an empty row
        ys = [y for y in range(on.shape[0]) if on[y].any()]
        for y in reversed(ys):
            dark = (c[y][on[y]].max(axis=1) < 60).all()
            if dark and not on[y - 1].any():
                on[y] = False
            else:
                break
        F.append((c, on))
    U = [999, 999, 0, 0]
    for c, on in F:
        y, x = np.where(on)
        U = [min(U[0], x.min()), min(U[1], y.min()), max(U[2], x.max()), max(U[3], y.max())]
    fw, fh = U[2] - U[0] + 1, U[3] - U[1] + 1
    n = len(F); rws = (n + COLS - 1) // COLS
    # one cell of room round each frame for the glow
    pad = 2; W, H = (fw + 2 * pad), (fh + 2 * pad)
    art = np.zeros((rws * H, COLS * W, 4), np.uint8); glow = np.zeros_like(art)
    for k, (c, on) in enumerate(F):
        x0, y0 = (k % COLS) * W + pad, (k // COLS) * H + pad
        cc, oo = c[U[1]:U[3] + 1, U[0]:U[2] + 1], on[U[1]:U[3] + 1, U[0]:U[2] + 1]
        art[y0:y0 + fh, x0:x0 + fw, :3] = cc; art[y0:y0 + fh, x0:x0 + fw, 3] = oo * 255
        a = np.zeros((H, W)); a[pad:pad + fh, pad:pad + fw] = oo
        g = blur(a, 2)
        g = np.clip(g / max(g.max(), 1e-6) * 1.4, 0, 1)
        glow[(k // COLS) * H:(k // COLS + 1) * H, (k % COLS) * W:(k % COLS + 1) * W] = np.dstack([np.full((H, W), 255), np.full((H, W), 255), np.full((H, W), 255), g * 255]).astype(np.uint8)
    both = np.concatenate([art, glow], 0)
    d = {'w': int(both.shape[1]), 'h': int(both.shape[0]), 'frames': int(n), 'cols': COLS, 'fw': int(W), 'fh': int(H), 'cell': CELL,
         'source': os.path.basename(path), 'z': base64.b64encode(zlib.compress(both.tobytes(), 9)).decode('ascii')}
    with open(OUT, 'w') as fo:
        json.dump(d, fo, separators=(',', ':'))
    print('frames %d, %d x %d cells each (with room for the glow); sheet %d x %d (and its glow under it); grid offset %d' % (n, W, H, both.shape[1], both.shape[0] // 2, oy))
    return art


ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
ap.add_argument('--src', required=True, help='the frames sheet (320 x 320 frames, white background)')
ap.add_argument('--preview', help='also write a preview PNG here')
a = ap.parse_args()
art = bake(a.src)
if a.preview:
    im = Image.fromarray(art, 'RGBA'); bg = Image.new('RGBA', im.size, (24, 10, 40, 255)); bg.alpha_composite(im)
    bg.resize((im.width * 6, im.height * 6), Image.NEAREST).save(a.preview)
