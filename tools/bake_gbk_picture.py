#!/usr/bin/env python3
"""Bake Game Boi Batman's picture (the window on the right) into apps/custom_allinone/hud/art/gbk-bat.json.

The owner's pixel Batman (a screenshot of it, each art pixel about 31 screen pixels) is read back to its own pixel grid
(29 x 47 cells), given a one-cell outline in the LCD's yellow (black art would vanish on the black LCD) and a margin for the
cape to swing into, then drawn at CELL px a cell (nearest, so it stays crisp: shared/gbkdash.js draws it 1:1).

The texture is two pictures stacked (as Game Boi Goku's, so the shader reads it exactly twice, straight, no loops):
  top:    the art (straight-alpha RGBA)
  bottom: a mask: r how much the cape there swings (the dark cape cells low on his sides, spread 2 cells so it can swing
          out past its edge, more towards the hem), g the eyes' glow (a halo round the white eye cells), b the eye cells

    python3 tools/bake_gbk_picture.py --src batman.png        # needs Pillow and numpy

Format as tools/bake_mario_art.py: {w, h, z} with z the base64 of the zlib-deflated RGBA (h is both halves).
"""
import argparse, base64, json, os, zlib
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'apps', 'custom_allinone', 'hud', 'art', 'gbk-bat.json')
CELL = 6                     # px a cell on the cluster
MARGIN = 4                   # cells each side for the cape to swing into
OUTLINE = (236, 190, 40)     # the LCD's yellow, a touch darker than the numbers


def grid(src):
    """The art's own pixel grid: the cell size and offset where cells are most even inside (searched)."""
    best = None
    for cs in np.arange(20.0, 40.0, 0.5):
        for ox in np.arange(0, cs, 2.0):
            for oy in np.arange(0, cs, 2.0):
                xs = np.arange(ox + cs * 0.5, src.shape[1], cs); ys = np.arange(oy + cs * 0.5, src.shape[0], cs)
                if len(xs) < 8 or len(ys) < 8:
                    continue
                xi, yi = xs.astype(int), ys.astype(int)
                d = 0.0
                for fx in (-0.32, 0.32):
                    for fy in (-0.32, 0.32):
                        xx = np.clip((xs + fx * cs).astype(int), 0, src.shape[1] - 1); yy = np.clip((ys + fy * cs).astype(int), 0, src.shape[0] - 1)
                        d += np.abs(src[np.ix_(yy, xx)] - src[np.ix_(yi, xi)]).sum()
                if best is None or d < best[0]:
                    best = (d, cs, ox, oy)
    # refine round the best
    _, c0, x0, y0 = best
    for cs in np.arange(c0 - 0.6, c0 + 0.6, 0.1):
        for ox in np.arange(max(0, x0 - 3), x0 + 3, 1.0):
            for oy in np.arange(max(0, y0 - 3), y0 + 3, 1.0):
                xs = np.arange(ox + cs * 0.5, src.shape[1], cs); ys = np.arange(oy + cs * 0.5, src.shape[0], cs)
                xi, yi = xs.astype(int), ys.astype(int)
                d = 0.0
                for fx in (-0.32, 0.32):
                    for fy in (-0.32, 0.32):
                        xx = np.clip((xs + fx * cs).astype(int), 0, src.shape[1] - 1); yy = np.clip((ys + fy * cs).astype(int), 0, src.shape[0] - 1)
                        d += np.abs(src[np.ix_(yy, xx)] - src[np.ix_(yi, xi)]).sum()
                if d < best[0]:
                    best = (d, cs, ox, oy)
    return best[1:]


def dilate(m, r):
    out = m.copy()
    for dy in range(-r, r + 1):
        for dx in range(-r, r + 1):
            if dx * dx + dy * dy <= r * r + 1:
                out = np.maximum(out, np.roll(np.roll(m, dy, 0), dx, 1))
    return out


def blur(m, r):
    k = np.zeros_like(m, dtype=float)
    n = 0.0
    for dy in range(-r, r + 1):
        for dx in range(-r, r + 1):
            w = max(0.0, 1.0 - (dx * dx + dy * dy) ** 0.5 / (r + 1))
            k += w * np.roll(np.roll(m.astype(float), dy, 0), dx, 1); n += w
    return k / n


def bake(path):
    src = np.asarray(Image.open(path).convert('RGBA')).astype(float)
    cs, ox, oy = grid(src)
    xs = np.arange(ox + cs * 0.5, src.shape[1], cs).astype(int); ys = np.arange(oy + cs * 0.5, src.shape[0], cs).astype(int)
    cells = src[np.ix_(ys, xs)]
    on = cells[..., 3] > 128
    yy, xx = np.where(on)
    cells, on = cells[yy.min():yy.max() + 1, xx.min():xx.max() + 1], on[yy.min():yy.max() + 1, xx.min():xx.max() + 1]
    h, w = on.shape
    print('art grid: %.1f px a cell, %d x %d cells' % (cs, w, h))
    # room: the outline (1) and the cape's swing (MARGIN) each side, the outline above and below
    H, W = h + 2, w + 2 + 2 * MARGIN
    rgb = np.zeros((H, W, 3)); a = np.zeros((H, W), bool)
    rgb[1:1 + h, 1 + MARGIN:1 + MARGIN + w] = cells[..., :3]; a[1:1 + h, 1 + MARGIN:1 + MARGIN + w] = on
    ring = dilate(a.astype(np.uint8), 1).astype(bool) & ~a
    rgb[ring] = OUTLINE
    alpha = a | ring
    lum = rgb[..., 0] * 0.3 + rgb[..., 1] * 0.59 + rgb[..., 2] * 0.11
    Y, X = np.mgrid[0:H, 0:W]
    cx = 1 + MARGIN + w / 2.0
    # the cape: dark cells low on his sides (from 40 % down), out from his middle third
    cape = a & (lum < 95) & (Y >= 1 + h * 0.40) & (np.abs(X + 0.5 - cx) > w * 0.17)
    # spread outwards only (away from his middle), so the swing doesn't drag his legs and boots
    out = cape.copy()
    for d in (1, 2, 3):
        left = np.roll(cape, -d, 1) & (X + 0.5 < cx); right = np.roll(cape, d, 1) & (X + 0.5 > cx)
        out = out | left | right
    cape = out.astype(float) * np.clip((Y - (1 + h * 0.40)) / (h * 0.45), 0, 1)
    # the eyes: near-white cells in his head (top third; the skin is warmer)
    eyes = a & (rgb.min(axis=2) > 205) & (Y < 1 + h * 0.33)
    halo = blur(dilate(eyes.astype(np.uint8), 1).astype(float), 3)
    print('cape cells: %d, eye cells: %d' % (int((cape > 0.05).sum()), int(eyes.sum())))
    art = np.zeros((H, W, 4), np.uint8)
    art[..., :3] = np.clip(rgb, 0, 255); art[..., 3] = alpha * 255
    mask = np.zeros((H, W, 4), np.uint8)
    mask[..., 0] = np.clip(cape * 255, 0, 255); mask[..., 1] = np.clip(halo / max(halo.max(), 1e-6) * 255, 0, 255)
    mask[..., 2] = eyes * 255; mask[..., 3] = 255
    big = lambda m: np.asarray(Image.fromarray(m, 'RGBA').resize((W * CELL, H * CELL), Image.NEAREST))
    both = np.concatenate([big(art), big(mask)], 0)
    d = {'w': W * CELL, 'h': both.shape[0], 'cell': CELL, 'source': os.path.basename(path),
         'z': base64.b64encode(zlib.compress(both.tobytes(), 9)).decode('ascii')}
    with open(OUT, 'w') as f:
        json.dump(d, f, separators=(',', ':'))
    print('wrote', os.path.relpath(OUT), W * CELL, 'x', H * CELL, '(and its mask under it)')
    return art, mask


ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
ap.add_argument('--src', required=True, help='the pixel Batman (PNG, see-through background)')
ap.add_argument('--preview', help='also write a preview PNG here')
a = ap.parse_args()
art, mask = bake(a.src)
if a.preview:
    s = 10
    pa = Image.fromarray(art, 'RGBA').resize((art.shape[1] * s, art.shape[0] * s), Image.NEAREST)
    pm = Image.fromarray(mask[..., :3].copy(), 'RGB').resize((art.shape[1] * s, art.shape[0] * s), Image.NEAREST)
    bg = Image.new('RGB', (pa.width * 2 + 20, pa.height), (9, 9, 8))
    bg.paste(pa, (0, 0), pa); bg.paste(pm, (pa.width + 20, 0)); bg.save(a.preview)
