#!/usr/bin/env python3
"""
Bakes the Attack on Titan cluster's art (shared/aotdash.js) from the owner's two pictures in art-src/aot (Dec 17 2026):
"i want to use these and make a new cluster ... i want it to fit the theme and look amazing on the cluster"; "one is comfort
one is for sport+ maybe add more destruction for sport+ maybe another giant maybe one through the wall keep it on track with
the show".

    python3 tools/bake_aot_art.py [preview folder]

hud/art/aot-sky (R8, 1920 x 2046, the same packing as tools/bake_g5_art.py's g5-sky):
    rows    0..659   Comfort's brightness (Levi on the wall, the Attack Titan over the sunset)
    rows  660..1319  Sport Plus's (Eren, the Colossal Titan over the wall)
    then 242 rows each: Cb | Cr of Comfort, Cb | Cr of Sport Plus, the codes of Comfort | Sport Plus (960 wide halves)
The codes say what moves (0 nothing, then 40 a kind, the value in the kind how freely):
    1..40 the cloak, 41..80 the flag, 81..120 the clouds, 121..160 the smoke over the town,
    161..200 Comfort: the Attack Titan's hair / Sport Plus: the Colossal's steam, 201..254 Comfort: the blade / Sport Plus:
    the Colossal (its heat).
Fonts (hud/fonts): UnifrakturMaguntia (blackletter) for the numbers and the words, two-tone (a fill and an outline); the
HUD's (hudw/fonts, aoth_*) plain.
"""
import os
import sys
import json

import numpy as np
import cv2
import scipy.ndimage as nd
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bake_g5_art as g5                               # noqa: E402  its packing, masks and two-tone fonts

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, '..', 'art-src', 'aot')
HUD = os.path.join(HERE, '..', 'apps', 'custom_allinone', 'hud')
PREVIEW = sys.argv[1] if len(sys.argv) > 1 else None
W, HW, HH, CH, AT_H = g5.W, g5.HW, g5.HH, g5.CH, g5.AT_H
grid, in_poly, soft, code, hsv_half, ycc = g5.grid, g5.in_poly, g5.soft, g5.code, g5.hsv_half, g5.ycc


def panel(name):
    im = Image.open(os.path.join(SRC, name)).convert('RGB').resize((1920, 720), Image.LANCZOS)
    return np.asarray(im.crop((0, 20, 1920, 680))).copy()


def grow(mask, r):
    return cv2.dilate(mask.astype(np.uint8), np.ones((2 * r + 1, 2 * r + 1), np.uint8)).astype(bool)


def cloth(v, X, Y, poly, dark, anchor, reach):
    """A cloak or a flag: its dark cloth in poly (and a few px of what is round its edge, so the edge moves), freer the
    further from where it is held (anchor x, y; full at reach px)."""
    region = in_poly(poly, X, Y)
    m = grow((v < dark) & region, 4) & region
    d = np.hypot(X - anchor[0], Y - anchor[1])
    return m, np.clip(d / reach, 0, 1) ** 1.3


def comfort_maps(rgb):
    X, Y = grid()
    small, h, s, v = hsv_half(rgb)
    cm = np.zeros((HH, HW), np.uint8)
    body = in_poly([(300, 120), (700, 100), (1000, 300), (1000, 660), (230, 660)], X, Y)
    sky = (Y < 330) & ~in_poly([(860, 0), (1660, 0), (1660, 250), (1380, 300), (1100, 300), (860, 220)], X, Y) & ~body
    clouds = sky & (v > 0.42) & (X > 300)
    code(cm, clouds, 81, 120, soft(clouds, 4))
    # the smoke over the town (pale, grey-pink) in front of the wall's foot and the roofs; not the bell tower
    smoke = (X > 1000) & (Y > 345) & (Y < 600) & (v > 0.36) & (s < 0.42) & ~in_poly([(1245, 360), (1320, 360), (1325, 600), (1240, 600)], X, Y)
    smoke = nd.binary_opening(smoke, iterations=1)
    code(cm, smoke, 121, 160, soft(smoke, 3) * np.clip((560 - Y) / 140, 0.3, 1))
    # the Attack Titan's hair streaming in the wind (dark, over the sky)
    hair = in_poly([(1160, 0), (1440, 0), (1420, 120), (1300, 190), (1160, 140)], X, Y) & (v < 0.24)
    hair = grow(hair, 2) & in_poly([(1150, 0), (1450, 0), (1430, 130), (1300, 200), (1150, 150)], X, Y)
    code(cm, hair, 161, 200, np.clip((1440 - X) / 260, 0, 1))
    # Levi's blade (a glint runs along it)
    blade = in_poly([(870, 392), (900, 380), (1000, 640), (1000, 660), (960, 660)], X, Y) & (v > 0.45) & (s < 0.35)
    code(cm, blade, 201, 254, np.clip((Y - 380) / 280, 0, 1))
    # the flag on the left, held at its pole
    flag, ff = cloth(v, X, Y, [(36, 0), (255, 0), (268, 140), (252, 238), (120, 218), (36, 200)], 0.42, (30, 120), 260)
    code(cm, flag & (ff > 0.05), 41, 80, ff)
    # his cloak, thrown out to the left from his shoulders
    cape, cf = cloth(v, X, Y, [(0, 150), (330, 140), (430, 180), (430, 520), (240, 560), (0, 560)], 0.22, (470, 260), 470)
    code(cm, cape & (cf > 0.08), 1, 40, cf)
    return cm


def plus_maps(rgb):
    X, Y = grid()
    small, h, s, v = hsv_half(rgb)
    cm = np.zeros((HH, HW), np.uint8)
    body = in_poly([(330, 0), (720, 0), (720, 300), (830, 660), (300, 660)], X, Y)
    colossal = in_poly([(1290, 0), (1530, 0), (1530, 200), (1480, 270), (1340, 270), (1290, 200)], X, Y)
    dome = in_poly([(920, 285), (990, 215), (1100, 195), (1220, 205), (1300, 250), (1300, 285)], X, Y)
    sky = (Y < 285) & ~body & ~colossal & ~dome
    near = np.hypot(X - 1410, (Y - 140) * 1.3) < 300
    clouds = sky & (v > 0.42) & (X > 300)
    code(cm, clouds & ~near, 81, 120, soft(clouds, 4))
    # the Colossal's steam: the pale cloud round its head billows out from it
    steam = sky & near & (v > 0.38)
    code(cm, steam, 161, 200, soft(steam, 3) * np.clip(np.hypot(X - 1410, Y - 140) / 260, 0.25, 1))
    head = in_poly([(1300, 0), (1515, 0), (1520, 120), (1490, 215), (1450, 262), (1370, 262), (1320, 200), (1300, 100)], X, Y)
    code(cm, head & (v > 0.12), 201, 254, np.clip(1 - np.hypot(X - 1410, Y - 120) / 190, 0, 1))
    smoke = (X > 720) & (Y > 300) & (Y < 620) & (v > 0.36) & (s < 0.42) & ~in_poly([(1265, 330), (1345, 330), (1350, 600), (1260, 600)], X, Y)
    smoke = nd.binary_opening(smoke, iterations=1)
    code(cm, smoke, 121, 160, soft(smoke, 3) * np.clip((590 - Y) / 150, 0.3, 1))
    flag, ff = cloth(v, X, Y, [(28, 0), (262, 0), (302, 60), (348, 190), (322, 292), (170, 252), (28, 232)], 0.38, (22, 130), 320)
    code(cm, flag & (ff > 0.05), 41, 80, ff)
    cape, cf = cloth(v, X, Y, [(0, 230), (360, 220), (460, 260), (520, 660), (0, 660)], 0.22, (560, 280), 520)
    code(cm, cape & (cf > 0.08), 1, 40, cf)
    return cm


def main():
    c = panel('comfort.png')
    s = panel('plus.png')
    cy, ccb, ccr = ycc(c)
    sy, scb, scr = ycc(s)
    cmap, smap = comfort_maps(c), plus_maps(s)
    at = np.zeros((AT_H, W), np.uint8)
    at[0:660] = cy; at[660:1320] = sy
    sq = lambda a: cv2.resize(a, (HW, CH), interpolation=cv2.INTER_AREA)
    sqc = lambda a: cv2.resize(a, (HW, CH), interpolation=cv2.INTER_NEAREST)
    r0, r1, r2 = 1320, 1320 + CH, 1320 + 2 * CH
    at[r0:r0 + CH, :HW] = sq(ccb); at[r0:r0 + CH, HW:] = sq(ccr)
    at[r1:r1 + CH, :HW] = sq(scb); at[r1:r1 + CH, HW:] = sq(scr)
    at[r2:r2 + CH, :HW] = sqc(cmap); at[r2:r2 + CH, HW:] = sqc(smap)
    g5.save_art('aot-sky', W, AT_H, at.tobytes())
    for name, m in (('comfort', cmap), ('plus', smap)):
        print(name, 'codes', {k: int(((m >= a) & (m <= b)).sum()) for k, (a, b) in
                              {'cloak': (1, 40), 'flag': (41, 80), 'clouds': (81, 120), 'smoke': (121, 160), '5': (161, 200), '6': (201, 254)}.items()})
    if PREVIEW:
        os.makedirs(PREVIEW, exist_ok=True)
        pal = np.array([[0, 0, 0]] + [[255, 0, 0]] * 40 + [[255, 255, 0]] * 40 + [[0, 160, 255]] * 40 + [[0, 255, 0]] * 40 + [[255, 0, 255]] * 40 + [[255, 255, 255]] * 55, np.uint8)
        for name, m, img in (('cmap', cmap, c), ('smap', smap, s)):
            base = cv2.resize(img, (HW, HH), interpolation=cv2.INTER_AREA)
            Image.fromarray(np.where(m[..., None] > 0, pal[m] // 2 + base // 2, base // 3)).save(os.path.join(PREVIEW, name + '.png'))
    # the fonts (the owner, Dec 17 2026: "this is the font to use", an Old English blackletter): UnifrakturMaguntia, the
    # nearest under the SIL OFL (Old English Text itself is Monotype's); digits tabular, outlined dark
    F = os.path.join(HUD, 'fonts')
    BL = 'UnifrakturMaguntia-Book.ttf'
    g5.two_tone('aot_speed', BL, 112, '0123456789-', 5, F)
    g5.two_tone('aot_val', BL, 38, '0123456789-%°', 3, F)
    g5.two_tone('aot_gear', BL, 80, '0123456789PRNDMS-', 4, F)
    g5.two_tone('aot_label', BL, 26, 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz+/ ', 3, F)
    # the HUD's (hudw/fonts, plain: the HUD lights and glows them; tools/gen_aot_hud.js)
    HF = os.path.join(HUD, '..', 'hudw', 'fonts')
    g5.one_tone('aoth_speed', BL, 58, '0123456789-', HF)
    g5.one_tone('aoth_label', BL, 19, 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz/ ', HF)
    g5.one_tone('aoth_gear', BL, 46, '0123456789PRNDMS-', HF)

if __name__ == '__main__':
    main()
