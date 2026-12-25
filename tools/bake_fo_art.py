#!/usr/bin/env python3
"""
Bakes the Fallout cluster's art (shared/fodash.js) from the owner's picture, art-src/fallout/design.png (an idv7lol Studio theme,
Dec 25 2026: "can you create a new id7lol cluster i want the design i provided can you add your own animation and make it work
for different hybrid drving modes as this will be for hybrid cars").

    python3 tools/bake_fo_art.py [preview folder]

The picture's drawn-in readouts (needles, scale numbers, the speed, the gear, the green screen's bars and values, the bottom
row) are painted out so that the live ones go in their places; everything else is the owner's picture, scaled to the panel's
height and centred, the sides carried on in the same dark metal.

hud/art/fo-sky (R8, 1920 x 1350):
    rows   0..659   the picture's brightness (Y)
    rows 660..989   960 wide halves: Cb | Cr
    rows 990..1349  the dials' numbers, unrolled round each dial (x 0..999, 72 rows each: mph, km/h, revs 0..7, revs 0..8,
                    the electric power), upright once rolled back (fodash.js STRIP); a cloud that tiles at x 1010..1265
Fonts (hud/fonts fo_*): Barlow Condensed (SIL OFL), slanted, two-tone.
"""
import math
import os
import sys

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from bake_g5_art import save_art                     # noqa: E402
import bake_wl_art as wl                              # noqa: E402  its two-tone fonts and noise

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, '..', 'art-src', 'fallout', 'design.png')
FONTS = os.path.join(HERE, 'fonts-src')
PREVIEW = sys.argv[1] if len(sys.argv) > 1 else None
W, H, AT_H = 1920, 660, 1350
S = 660 / 969.0                                       # the picture's scale onto the panel
OX = (W - 2048 * S) / 2                               # and where it starts
DL, DR = (408, 482), (1650, 482)                      # the dials in the picture
SW, SH, SR, SU = 1000, 72, 140, 0.04                  # a strip of dial numbers: size, radius of its row 0, past the ends
RT = 184                                              # the numbers' radius on the panel
ANG = {'L': (-135, 100), 'R': (-100, 118)}            # the right one stops short of the bottle cap            # each dial's sweep, degrees from the top
SCALES = [('L', [str(v) for v in range(0, 161, 20)]), ('L', [str(v) for v in range(0, 261, 20)]),
          ('R', [str(i) for i in range(8)]), ('R', [str(i) for i in range(9)]), ('R', None)]


def clean(a):
    """Paint out the drawn-in readouts (they are live on the car)."""
    Hh, Ww = a.shape[:2]
    b, g, r = [a[..., i].astype(np.int16) for i in range(3)]
    V = np.maximum(np.maximum(r, g), b)
    yy, xx = np.mgrid[0:Hh, 0:Ww]
    bright = ((V > 105) & (r - b > 55)) | ((g > 100) & (g - r > 25) & (g - b > 20)) | ((b > 110) & (b - r > 35)) | ((r > 165) & (g > 165) & (b > 150))
    haze = (V > 55) & (r - b > 28)
    circ = lambda c, rad: (xx - c[0]) ** 2 + (yy - c[1]) ** 2 <= rad * rad
    pip = (xx > 595) & (xx < 1445) & (yy > 580)
    cap = circ((1925, 760), 105)
    region = (circ(DL, 372) | circ(DR, 372)) & ~pip & ~cap
    for x0, y0, x1, y1 in [(150, 875, 370, 948), (895, 875, 1165, 948), (1755, 875, 1915, 948), (722, 642, 912, 818), (1180, 636, 1400, 832)]:
        region |= (xx >= x0) & (xx < x1) & (yy >= y0) & (yy < y1)
    keep = (xx >= 856) & (xx < 908) & (yy >= 766) & (yy < 814)          # the trefoil by RADS
    inner = (circ(DL, 335) | circ(DR, 335)) & ~pip & ~cap
    m = (((bright & region) | (haze & inner)) & ~keep).astype(np.uint8) * 255
    m = cv2.dilate(m, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (13, 13)))
    m[~region | keep] = 0
    out = cv2.inpaint(a, m, 9, cv2.INPAINT_TELEA)
    grain = np.random.RandomState(7).normal(0, 5, a.shape).astype(np.float32)
    mm = cv2.GaussianBlur(m.astype(np.float32) / 255, (0, 0), 2)[..., None]
    return np.clip(out.astype(np.float32) + grain * mm, 0, 255).astype(np.uint8)


def panel(a):
    """The cleaned picture on the panel, its sides carried on: the same dark blue metal with grime, darker outwards."""
    art = cv2.resize(a, (int(round(2048 * S)), H), interpolation=cv2.INTER_AREA)
    x0 = int(round(OX)); x1 = x0 + art.shape[1]
    rs = np.random.RandomState(11)
    big = cv2.resize(wl.fbm(512, 4, 6, rs), (W, H), interpolation=cv2.INTER_CUBIC)
    fine = cv2.resize(wl.fbm(512, 32, 3, rs), (W, H), interpolation=cv2.INTER_CUBIC)
    edgeL = art[:, :24].reshape(-1, 3).astype(np.float32); edgeR = art[:, -24:].reshape(-1, 3).astype(np.float32)
    base = np.median(np.vstack([edgeL, edgeR]), 0)
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    wall = base[None, None, :] * (0.55 + 0.6 * big[..., None]) * (0.85 + 0.3 * fine[..., None])
    rust = np.clip((big - 0.62) * 5, 0, 1) * np.clip((fine - 0.5) * 3, 0, 1)
    wall = wall * (1 - rust[..., None] * 0.5) + np.array([40, 70, 120], np.float32) * rust[..., None] * 0.5       # BGR: brown rust
    out = np.clip(wall, 0, 255).astype(np.uint8)
    for side in (0, 1):                                 # a seam with bolts, as the picture's panels have
        sx = 150 if side == 0 else W - 150
        cv2.line(out, (sx, 0), (sx, H), (8, 10, 12), 3, cv2.LINE_AA)
        for by in range(60, H, 120): cv2.circle(out, (sx + (14 if side == 0 else -14), by), 6, (70, 75, 80), -1, cv2.LINE_AA); cv2.circle(out, (sx + (14 if side == 0 else -14), by), 6, (15, 15, 15), 1, cv2.LINE_AA)
    out[:, x0:x1] = art
    for side, (a0, a1) in ((0, (x0, x0 + 40)), (1, (x1 - 40, x1))):     # blend the seams with the picture
        for x in range(a0, a1):
            t = (x - a0) / 40.0; k = t if side == 0 else 1 - t
            out[:, x] = (wall[:, x] * (1 - k) + art[:, x - x0] * k).clip(0, 255).astype(np.uint8)
    dark = np.clip(np.minimum(xx / x0, (W - xx) / (W - x1)), 0, 1)       # darker toward the glass edges
    out = (out * (0.5 + 0.5 * dark ** 0.7)[..., None]).astype(np.uint8)
    return out, (x0, x1)


def strips():
    out = np.zeros((SH * len(SCALES), SW), np.uint8); Sx = 4; C = 250
    ft = ImageFont.truetype(os.path.join(FONTS, 'BarlowCondensed-SemiBold.ttf'), 31 * Sx)
    for k, (side, labels) in enumerate(SCALES):
        a0, a1 = [math.radians(v) for v in ANG[side]]
        if labels is None: sc = [(0, '100'), (0.25, '0'), (0.625, '50'), (1, '100')]
        else: sc = [(i / (len(labels) - 1), t) for i, t in enumerate(labels)]
        im = Image.new('L', (2 * C * Sx,) * 2, 0)
        for u, t in sc:
            a = a0 + u * (a1 - a0); tw = ft.getlength(t) / Sx; r = RT - abs(math.sin(a)) * max(0, tw / 2 - 8)
            g = Image.new('L', im.size, 0); x, y = (C + r * math.sin(a)) * Sx, (C - r * math.cos(a)) * Sx
            ImageDraw.Draw(g).text((x, y), t, font=ft, fill=255, anchor='mm')
            g = g.transform(g.size, Image.AFFINE, (1, 0.16, -0.16 * y, 0, 1, 0), Image.BICUBIC); im = Image.fromarray(np.maximum(np.asarray(im), np.asarray(g)))
        yy, xx = np.mgrid[0:SH, 0:SW].astype(np.float32); u = (xx + 0.5) / SW * (1 + 2 * SU) - SU; a = a0 + u * (a1 - a0); r = yy + 0.5 + SR
        src = cv2.GaussianBlur(np.asarray(im), (0, 0), Sx * 0.36)
        out[k * SH:(k + 1) * SH] = cv2.remap(src, ((C + r * np.sin(a)) * Sx - 0.5).astype(np.float32), ((C - r * np.cos(a)) * Sx - 0.5).astype(np.float32), cv2.INTER_LINEAR)
    return out


if __name__ == '__main__' and not os.environ.get('FO_STRIPES_ONLY'):
    m_stripes()
    src = cv2.imread(SRC)
    rgb_bgr, span = panel(clean(src))
    ycc = np.asarray(Image.fromarray(cv2.cvtColor(rgb_bgr, cv2.COLOR_BGR2RGB)).convert('YCbCr'))
    at = np.zeros((AT_H, W), np.uint8)
    at[:660] = ycc[..., 0]
    half = lambda c: np.asarray(Image.fromarray(c).resize((960, 330), Image.BOX))
    at[660:990, :960] = half(ycc[..., 1]); at[660:990, 960:] = half(ycc[..., 2])
    st = strips(); at[990:990 + st.shape[0], :SW] = st
    cloud = wl.fbm(256, 4, 5, np.random.RandomState(5)); cloud = (cloud - cloud.min()) / (cloud.max() - cloud.min()); at[990:1246, 1010:1266] = np.round(cloud * 255)
    save_art('fo-sky', W, AT_H, at.tobytes())
    print('picture at x', span)
    UP = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
    wl.font2('fo_speed', 'BarlowCondensed-Bold.ttf', 124, '0123456789-PRNDSM', 4, 0.18)
    wl.font2('fo_gear', 'BarlowCondensed-Bold.ttf', 118, '0123456789-PRNDSM', 4, 0.18)
    wl.font2('fo_val', 'BarlowCondensed-SemiBold.ttf', 36, '0123456789-+:.%° ' + UP + UP.lower(), 3, 0.14)
    wl.font2('fo_label', 'BarlowCondensed-SemiBold.ttf', 24, '0123456789-+:.%/x° ' + UP + UP.lower().replace('x', ''), 2, 0.14)
    if PREVIEW:
        os.makedirs(PREVIEW, exist_ok=True); cv2.imwrite(os.path.join(PREVIEW, 'fo-panel.png'), rgb_bgr)
        cv2.imwrite(os.path.join(PREVIEW, 'fo-strips.png'), st)


def m_stripes(w=50, h=26):
    """The M stripes from the owner's picture (beside "530e" in it), on a clear ground, for any cluster's model badge
    (hud/art/m-stripes, RGBA; hud.js mBadge). Kept as the owner drew them, only cut out and sized."""
    import base64, json, zlib
    a = cv2.cvtColor(cv2.imread(SRC), cv2.COLOR_BGR2RGB)[606:654, 1528:1597].astype(np.float32)
    chroma = a.max(2) - a.min(2)
    alpha = np.clip((chroma - 40) / 60, 0, 1)
    alpha = cv2.GaussianBlur(alpha, (0, 0), 0.6)
    ys, xs = np.where(alpha > 0.05); y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    rgb = a[y0:y1, x0:x1]; al = alpha[y0:y1, x0:x1]
    scale = min(w / rgb.shape[1], h / rgb.shape[0])
    sz = (max(1, int(round(rgb.shape[1] * scale))), max(1, int(round(rgb.shape[0] * scale))))
    rgb = cv2.resize(rgb * al[..., None], sz, interpolation=cv2.INTER_AREA); al = cv2.resize(al, sz, interpolation=cv2.INTER_AREA)
    out = np.zeros((h, w, 4), np.float32); ox, oy = (w - sz[0]) // 2, (h - sz[1]) // 2
    out[oy:oy + sz[1], ox:ox + sz[0], :3] = rgb / np.maximum(al[..., None], 1e-3); out[oy:oy + sz[1], ox:ox + sz[0], 3] = al * 255
    out = np.clip(out, 0, 255).astype(np.uint8)
    d = {'w': w, 'h': h, 'z': base64.b64encode(zlib.compress(out.tobytes(), 9)).decode('ascii'), 'fmt': 'rgba'}
    with open(os.path.join(HERE, '..', 'apps', 'custom_allinone', 'hud', 'art', 'm-stripes.json'), 'w') as f: json.dump(d, f, separators=(',', ':'))
    print('art m-stripes %dx%d' % (w, h))
    return out


if __name__ == '__main__' and os.environ.get('FO_STRIPES_ONLY'):
    st = m_stripes()
    if PREVIEW: cv2.imwrite(os.path.join(PREVIEW, 'm-stripes.png'), cv2.resize(cv2.cvtColor(st, cv2.COLOR_RGBA2BGRA), None, fx=8, fy=8, interpolation=cv2.INTER_NEAREST))
