#!/usr/bin/env python3
"""
Paints and bakes the Wasteland cluster's art and fonts (shared/wldash.js draws them): the first theme for plug-in hybrids
(the owner, Dec 25 2026, with a picture of the idea: "can we make this into a cluster ... add a new section called hybrid make
it like this add your own touch this will be for hybrid cars so make sure it works with their features").

    python3 tools/bake_wl_art.py [preview folder]

The landscape is our own, painted here from nothing (cairo and noise, no picture used): a dead plain at night with a water
tower, ruins, a radar dish, wind turbines, and a power line that still works. One brightness only: the shader colours it for the
drive mode (Electric green, Hybrid green with an amber horizon, Sport ember red).

hud/art/wl-sky (R8, 1920 x 1370):
    rows   0..659   the landscape's brightness
    rows 660..989   960 wide halves: the lit windows and lamps (soft) | the power line the energy runs along (soft)
    rows 990..1245  a cloud, 256 x 256, that tiles (the drifting clouds, the northern lights, the mist)
    rows 990..1369  from x 260: the dials' numbers, unrolled round the dial (1000 x 76 each: mph, km/h, revs 0..7, revs 0..8,
                    the electric power), upright once rolled back (wldash.js STRIP); no text layers for them
Fonts (hud/fonts wl_*): Barlow Semi Condensed / Condensed (SIL OFL), the big numbers slanted 11 degrees, two-tone; wl_icon the
little pictures of the middle (battery, bolt, pump, oil's thermometer, road) as letters.
"""
import base64
import json
import math
import os
import random
import sys

import cairocffi as cairo
import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from bake_g5_art import save_art                       # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
HUD = os.path.join(HERE, '..', 'apps', 'custom_allinone', 'hud')
FONTS = os.path.join(HERE, 'fonts-src')
PREVIEW = sys.argv[1] if len(sys.argv) > 1 else None
W, H, AT_H = 1920, 660, 1370
MOON = (1012, 468)                       # its middle (wldash.js MOON); the shader draws it
R = random.Random(530)
NR = np.random.RandomState(530)


# --- noise ---------------------------------------------------------------------------------------------------------------
def tile_noise(n, cells, rs):
    """Smooth noise, n x n, that tiles, cells to a side."""
    g = rs.rand(cells, cells).astype(np.float32)
    t = np.arange(n, dtype=np.float32) * cells / n
    i = np.floor(t).astype(int); f = t - i; f = f * f * (3 - 2 * f)
    a, b = i % cells, (i + 1) % cells
    top = g[a][:, a] * (1 - f)[None, :] + g[a][:, b] * f[None, :]
    bot = g[b][:, a] * (1 - f)[None, :] + g[b][:, b] * f[None, :]
    return top * (1 - f)[:, None] + bot * f[:, None]


def fbm(n, start, octaves, rs):
    out, amp, tot = np.zeros((n, n), np.float32), 1.0, 0.0
    for o in range(octaves):
        out += tile_noise(n, start << o, rs) * amp; tot += amp; amp *= 0.5
    return out / tot


# --- drawing -------------------------------------------------------------------------------------------------------------
class Layer:
    """One depth: shapes in one brightness on a clear ground."""
    def __init__(self):
        self.s = cairo.ImageSurface(cairo.FORMAT_A8, W, H)
        self.c = cairo.Context(self.s)
        self.c.set_source_rgba(1, 1, 1, 1)
        self.c.set_line_cap(cairo.LINE_CAP_ROUND); self.c.set_line_join(cairo.LINE_JOIN_ROUND)

    def poly(self, pts):
        self.c.move_to(*pts[0])
        for p in pts[1:]: self.c.line_to(*p)
        self.c.close_path(); self.c.fill()

    def line(self, pts, w):
        self.c.set_line_width(w); self.c.move_to(*pts[0])
        for p in pts[1:]: self.c.line_to(*p)
        self.c.stroke()

    def hole(self, pts):
        self.c.save(); self.c.set_operator(cairo.OPERATOR_CLEAR); self.poly(pts); self.c.restore()

    def a(self):
        self.s.flush()
        return np.frombuffer(self.s.get_data(), np.uint8).reshape(H, self.s.get_stride())[:, :W].astype(np.float32) / 255


def ridge(y, amp, step, seed, x0=-40, x1=W + 40):
    r = random.Random(seed); pts = []; x = x0; v = 0.0
    while x < x1:
        v = v * 0.72 + r.uniform(-1, 1) * amp * 0.6
        pts.append((x, y + v)); x += step * r.uniform(0.6, 1.4)
    pts.append((x1, y))
    return pts


def ruin(L, x, base, w, h, seed, floors, lamps=None, lit=0.0):
    """A broken block: an uneven top, empty windows; some still lit (into lamps)."""
    r = random.Random(seed); n = max(4, int(w / 9)); top = []
    drop = r.uniform(0.25, 0.55); lean = r.choice([-1, 1])
    for i in range(n + 1):
        u = i / n; e = u if lean > 0 else 1 - u
        y = base - h * (1 - drop * max(0, e - 0.35) / 0.65 * r.uniform(0.6, 1.15))
        top.append((x + w * u, y)); top.append((x + w * min(1, u + 0.5 / n), y + r.uniform(-3, 5)))
    L.poly([(x, base + 40)] + top + [(x + w, base + 40)])
    # bent bars out of the broken end
    for i in range(3):
        bx = x + w * (0.95 - 0.12 * i if lean > 0 else 0.05 + 0.12 * i); by = base - h * (1 - drop) - 1
        L.line([(bx, by + 6), (bx + r.uniform(-3, 3), by - r.uniform(6, 13)), (bx + r.uniform(-7, 7), by - r.uniform(13, 20))], 1.1)
    ww = max(4.0, w / (n + 1)); fh = h / floors
    for f in range(floors):
        y = base - h + fh * (f + 0.28)
        for i in range(1, n, 2):
            wx = x + w * i / n - ww * 0.35; u = i / n; e = u if lean > 0 else 1 - u
            if y < base - h * (1 - drop * max(0, e - 0.35) / 0.65) + 5 or y > base - 6: continue
            if r.random() < 0.13: continue
            q = [(wx, y), (wx + ww * 0.8, y), (wx + ww * 0.8, y + fh * 0.46), (wx, y + fh * 0.46)]
            L.hole(q)
            if lamps is not None and r.random() < lit: lamps.append((q, r.uniform(0.6, 1.0)))


def tower(L, x, base, s, lamps):
    """The water tower."""
    y = base - 128 * s; tw = 34 * s
    L.poly([(x - tw, y), (x + tw, y), (x + tw * 0.98, y + 40 * s), (x - tw * 0.98, y + 40 * s)])
    L.poly([(x - tw - 4 * s, y + 1), (x, y - 19 * s), (x + tw + 4 * s, y + 1)])
    L.line([(x, y - 18 * s), (x, y - 30 * s)], 1.6 * s)
    L.poly([(x - tw - 5 * s, y + 40 * s), (x + tw + 5 * s, y + 40 * s), (x + tw + 5 * s, y + 44 * s), (x - tw - 5 * s, y + 44 * s)])
    for i in range(12): L.line([(x - tw - 4 * s + i * (2 * tw + 8 * s) / 11, y + 31 * s), (x - tw - 4 * s + i * (2 * tw + 8 * s) / 11, y + 42 * s)], 0.8 * s)
    L.line([(x - tw - 5 * s, y + 31 * s), (x + tw + 5 * s, y + 31 * s)], 1.1 * s)
    lt = y + 43 * s
    for a, b in ((-0.8, -1.12), (-0.28, -0.4), (0.28, 0.4), (0.8, 1.12)): L.line([(x + tw * a, lt), (x + tw * b, base + 6)], 3.0 * s)
    for k in range(3):
        y0 = lt + (base - lt) * k / 3; y1 = lt + (base - lt) * (k + 1) / 3; e0 = 0.8 + 0.32 * k / 3; e1 = 0.8 + 0.32 * (k + 1) / 3
        L.line([(x - tw * e0, y0), (x + tw * e1, y1)], 1.2 * s); L.line([(x + tw * e0, y0), (x - tw * e1, y1)], 1.2 * s)
        L.line([(x - tw * e1, y1), (x + tw * e1, y1)], 1.4 * s)
    L.line([(x + tw * 0.98, y + 8 * s), (x + tw * 1.25, base)], 1.0 * s)
    lamps.append(([(x - 2, y - 33 * s), (x + 2, y - 33 * s), (x + 2, y - 29 * s), (x - 2, y - 29 * s)], 1.0))


def pylon(L, x, base, h):
    """A lattice pylon; returns its insulators' ends."""
    w = h * 0.17; y = base - h; arms = []
    L.line([(x - w, base), (x - w * 0.24, y + h * 0.3), (x, y)], 1.5); L.line([(x + w, base), (x + w * 0.24, y + h * 0.3), (x, y)], 1.5)
    n = 6
    for k in range(n):
        a, b = k / n, (k + 1) / n
        ya, yb = base - h * 0.7 * a, base - h * 0.7 * b; wa, wb = w * (1 - 0.76 * a), w * (1 - 0.76 * b)
        L.line([(x - wa, ya), (x + wb, yb)], 0.8); L.line([(x + wa, ya), (x - wb, yb)], 0.8)
    for k, (dy, aw) in enumerate(((0.16, 0.26), (0.3, 0.34))):
        ay = y + h * dy; L.line([(x - h * aw, ay + 1.5), (x, ay - h * 0.03), (x + h * aw, ay + 1.5)], 1.4)
        L.line([(x - h * aw, ay + 1.5), (x + h * aw, ay + 1.5)], 1.0)
        for d in (-1, 1): L.line([(x + d * h * aw, ay + 1.5), (x + d * h * aw, ay + 6)], 1.3); arms.append((x + d * h * aw, ay + 6))
    return arms


def dish(L, x, base, s):
    """The radar dish, looking up to the left at the moon."""
    L.poly([(x - 15 * s, base + 8), (x - 6 * s, base - 26 * s), (x + 6 * s, base - 26 * s), (x + 15 * s, base + 8)])
    for k in (-1, 1): L.line([(x + 22 * s * k, base + 8), (x, base - 22 * s)], 2 * s)
    c = L.c; c.save(); c.translate(x, base - 38 * s); c.rotate(math.radians(-38))
    c.move_to(-37 * s, 0); c.curve_to(-26 * s, 25 * s, 26 * s, 25 * s, 37 * s, 0); c.curve_to(22 * s, 6 * s, -22 * s, 6 * s, -37 * s, 0); c.fill()
    c.set_line_width(1.5 * s)
    for k in (-27, 27): c.move_to(k * s, 2 * s); c.line_to(0, -27 * s); c.stroke()
    c.arc(0, -28 * s, 3.4 * s, 0, 7); c.fill(); c.restore()


def scrub(L, y, x0, x1, n, seed, hmax):
    r = random.Random(seed)
    for _ in range(n):
        x = r.uniform(x0, x1); h = r.uniform(3, hmax); b = r.uniform(-0.5, 0.5)
        L.line([(x, y(x) + 3), (x + b * h * 0.5, y(x) - h * 0.6), (x + b * h, y(x) - h)], r.uniform(0.7, 1.5))


def paint():
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    # the sky: dark over, light at the horizon under the moon, long torn clouds
    hz = np.clip((yy - 60) / 470, 0, 1)
    side = np.exp(-((xx - MOON[0]) / 620) ** 2)
    L0 = 0.035 + 0.30 * hz ** 2.4 * (0.45 + 0.75 * side)
    d = np.hypot((xx - MOON[0]) / 1.25, yy - MOON[1])
    L0 += 0.34 * np.exp(-d / 95) + 0.14 * np.exp(-d / 260)
    big = fbm(1024, 3, 7, NR)
    cl = cv2.resize(big, (2700, 900), interpolation=cv2.INTER_CUBIC)[120:120 + H, 200:200 + W]
    cl2 = cv2.resize(np.roll(big, 400, 1), (3600, 620), interpolation=cv2.INTER_CUBIC)
    cl2 = cv2.resize(cl2[:, 500:500 + W], (W, H))
    c = np.clip((0.6 * cl + 0.4 * cl2 - 0.47) * 4.2, 0, 1)
    L0 = L0 * (1 - 0.62 * c * (0.35 + 0.65 * hz)) + 0.10 * np.clip((cl2 - 0.53) * 6, 0, 1) * np.exp(-d / 420) * hz
    stars = np.zeros((H, W), np.float32)
    for _ in range(260):
        x, y = R.randrange(W), int(R.random() ** 1.6 * 330); stars[y, x] = R.uniform(0.15, 0.75)
    L0 += np.maximum(stars, cv2.GaussianBlur(stars, (0, 0), 0.7) * 1.4) * (1 - c)
    out = L0
    mist = cv2.resize(fbm(512, 4, 5, NR), (W * 2, H), interpolation=cv2.INTER_CUBIC)[:, 300:300 + W]

    def lay(L, lum, fog_y, fog, rim=0.0):
        """Lay a depth over the picture; mist gathers from fog_y down; a rim of moonlight on edges facing the moon."""
        nonlocal out
        a = L.a(); body = np.full((H, W), lum, np.float32)
        if rim:
            sh = np.where(xx < MOON[0], np.roll(a, -2, 1), np.roll(a, 2, 1)); up = np.roll(a, 2, 0)
            edge = np.clip(a - np.minimum(sh, 1), 0, 1) + 0.6 * np.clip(a - up, 0, 1)
            body += rim * np.clip(edge, 0, 1) * (0.3 + 0.7 * np.exp(-np.abs(xx - MOON[0]) / 700))
        body += fog * np.clip((yy - fog_y) / 60, 0, 1) * (0.35 + 1.1 * mist)
        out = out * (1 - a) + body * a

    lamps = []
    far = Layer(); far.poly([(0, H)] + ridge(520, 26, 46, 11) + [(W, H)])
    lay(far, 0.20, 505, 0.12)
    sky = Layer(); r = random.Random(77); x = -10
    while x < W:                                              # the dead city on the horizon
        w = r.uniform(16, 46); near_moon = abs(x + w / 2 - MOON[0]) < 78
        if not near_moon and r.random() < 0.62: ruin(sky, x, 535, w, r.uniform(16, 60) * (1.35 if (x < 640 or x > 1300) else 0.8), r.randrange(9999), r.randrange(3, 6), lamps, 0.05)
        x += w + r.uniform(0, 26)
    lay(sky, 0.135, 500, 0.13, 0.05)
    # the plain with the power line over it
    mid = Layer(); m = ridge(551, 9, 60, 5); mid.poly([(0, H)] + m + [(W, H)])
    line = np.zeros((H, W), np.uint8); xs = [64, 252, 462, 700, 868, 1168, 1330, 1470, 1682, 1870]; hs = [92, 86, 80, 66, 54, 54, 66, 78, 88, 94]
    arms = [pylon(mid, x, 556, h) for x, h in zip(xs, hs)]
    wires = []
    for k in range(4):
        pts = []
        for i in range(len(arms) - 1):
            a, b = arms[i][k], arms[i + 1][k]; n = 60
            for j in range(n):
                u = j / n; pts.append((a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u + 15 * 4 * u * (1 - u) * abs(b[0] - a[0]) / 210))
        wires.append(pts); mid.line(pts, 0.9)
    lay(mid, 0.075, 540, 0.10, 0.08)
    wl = Layer()
    for pts in wires[2:]: wl.line(pts, 2.6)                    # the lower pair carries the pulses
    # near: the water tower, the ruins, the dish, the poles of the turbines
    nr = Layer(); gy = lambda x: 578 + 7 * math.sin(x * 0.011) + 4 * math.sin(x * 0.037 + 1)
    nr.poly([(0, H)] + [(x, gy(x)) for x in range(0, W + 8, 8)] + [(W, H)])
    tower(nr, 556, 574, 0.98, lamps)
    ruin(nr, 340, 582, 88, 74, 31, 4, lamps, 0.16); ruin(nr, 436, 584, 52, 46, 8, 3, lamps, 0.12)
    ruin(nr, 1512, 582, 104, 128, 52, 7, lamps, 0.18); ruin(nr, 1622, 584, 66, 84, 19, 5, lamps, 0.16); ruin(nr, 1420, 584, 64, 50, 23, 3, lamps, 0.12)
    ruin(nr, 20, 586, 96, 120, 61, 6, lamps, 0.12); ruin(nr, 1810, 586, 92, 138, 64, 7, lamps, 0.12)
    dish(nr, 1148, 572, 0.92)
    for (x, y) in ((292, 446), (762, 478), (1702, 452)):       # the turbines' masts (their blades turn: wldash.js MILLS)
        nr.poly([(x - 1.6, y), (x + 1.6, y), (x + 3.6, 588), (x - 3.6, 588)]); nr.line([(x - 4, y), (x + 5, y)], 4.4)
    r = random.Random(3)                                       # dead trees
    def branch(x, y, a, l, w):
        if l < 4: return
        x1, y1 = x + math.cos(a) * l, y + math.sin(a) * l; nr.line([(x, y), (x1, y1)], w)
        for _ in range(r.choice([2, 2, 3])): branch(x1, y1, a + r.uniform(-0.75, 0.75), l * r.uniform(0.55, 0.78), w * 0.66)
    for x, l in ((186, 26), (652, 20), (1268, 21), (1764, 27)): branch(x, 582, -math.pi / 2 + r.uniform(-0.15, 0.15), l, 3.4)
    scrub(nr, gy, 0, W, 900, 9, 9)
    lay(nr, 0.028, 566, 0.055, 0.13)
    # the energy passes behind the tower, the ruins and the masts
    half = wl.a() * (1 - nr.a()); half = np.clip(half + cv2.GaussianBlur(half, (0, 0), 3.0) * 0.9, 0, 1); half = np.round(cv2.resize(half, (W // 2, H // 2), interpolation=cv2.INTER_AREA) * 255).astype(np.uint8)
    # the road to the horizon, cracked, its edges lit; the ground beside it
    vx, vy = MOON[0] - 4, 541; road = Layer(); road.poly([(vx - 3, vy), (vx + 3, vy), (1222, H), (806, H)])
    a = road.a() * np.clip((yy - vy) / 10, 0, 1); t = np.clip((yy - vy) / (H - vy), 0, 1)
    grit = cv2.resize(fbm(512, 32, 3, NR), (W, H)); sheen = np.exp(-((xx - vx) / (12 + 150 * t)) ** 2)
    out = out * (1 - a) + (0.05 + 0.17 * sheen * (1 - 0.55 * t) + 0.05 * (grit - 0.5)) * a
    e = Layer(); e.line([(vx - 3, vy), (806, H)], 1.6); e.line([(vx + 3, vy), (1222, H)], 1.6)
    out = out + e.a() * 0.16 * np.clip((yy - vy) / 40, 0, 1)
    fg = Layer(); gf = lambda x: 632 + 26 * math.exp(-((x - 1012) / 330) ** 2) + 5 * math.sin(x * 0.02)
    fg.poly([(0, H)] + [(x, gf(x)) for x in range(0, W + 8, 8)] + [(W, H)]); scrub(fg, gf, 0, 800, 500, 21, 15); scrub(fg, gf, 1225, W, 480, 22, 15)
    for x in list(range(20, 790, 92)) + list(range(1240, W, 92)):   # a fence
        fg.line([(x, gf(x) + 4), (x + 3, gf(x) - 24)], 2.6)
    for dy in (-20, -11):
        for x0, x1 in ((20, 776), (1240, W - 20)): fg.line([(x, gf(x) + dy + 2.5 * math.sin((x - 20) / 92 * math.pi) ** 2) for x in range(x0, x1, 8)], 0.9)
    lay(fg, 0.012, 700, 0, 0.06)
    out += NR.normal(0, 0.006, out.shape).astype(np.float32)   # no bands in the dark
    lum = np.clip(out, 0, 1)
    # the lamps, soft
    lm = Layer()
    for q, b in lamps: lm.c.set_source_rgba(1, 1, 1, b); lm.poly(q)
    la = lm.a(); la = np.clip(la + cv2.GaussianBlur(la, (0, 0), 3.2) * 1.5, 0, 1); la = cv2.resize(la, (W // 2, H // 2), interpolation=cv2.INTER_AREA)
    return lum, la, half, len(lamps)


SW, SH, SR, SU = 1000, 76, 156, 0.06       # a strip of dial numbers: its size, the radius of its row 0, the scale it covers past each end
SWEEP, RT = 2.2689, 197
SCALES = [[(i / 8, str(v)) for i, v in enumerate((0, 20, 40, 60, 80, 100, 120, 140, 160))], [(i / 8, str(v)) for i, v in enumerate((0, 20, 40, 60, 100, 140, 180, 220, 260))],
          [(i / 7, str(i)) for i in range(8)], [(i / 8, str(i)) for i in range(9)], [(0, '100'), (0.25, '0'), (0.625, '50'), (1, '100')]]


def strips():
    """The dials' numbers, unrolled: drawn upright round a dial four times as big, then read along the arc."""
    out = np.zeros((SH * len(SCALES), SW), np.uint8); S = 4; C = 250; ft = ImageFont.truetype(os.path.join(FONTS, 'BarlowSemiCondensed-Medium.ttf'), 36 * S)
    for k, sc in enumerate(SCALES):
        im = Image.new('L', (2 * C * S,) * 2, 0)
        for u, t in sc:
            a = u * 2 * SWEEP - SWEEP; tw = ft.getlength(t) / S; r = RT - abs(math.sin(a)) * max(0, tw / 2 - 12) * 0.95
            g = Image.new('L', im.size, 0); x, y = (C + r * math.sin(a)) * S, (C - r * math.cos(a)) * S
            ImageDraw.Draw(g).text((x, y), t, font=ft, fill=255, anchor='mm')
            g = g.transform(g.size, Image.AFFINE, (1, 0.12, -0.12 * y, 0, 1, 0), Image.BICUBIC); im = Image.fromarray(np.maximum(np.asarray(im), np.asarray(g)))
        yy, xx = np.mgrid[0:SH, 0:SW].astype(np.float32); u = (xx + 0.5) / SW * (1 + 2 * SU) - SU; a = u * 2 * SWEEP - SWEEP; r = yy + 0.5 + SR
        src = cv2.GaussianBlur(np.asarray(im), (0, 0), S * 0.36)
        out[k * SH:(k + 1) * SH] = cv2.remap(src, ((C + r * np.sin(a)) * S - 0.5).astype(np.float32), ((C - r * np.cos(a)) * S - 0.5).astype(np.float32), cv2.INTER_LINEAR)
    return out


# --- fonts ---------------------------------------------------------------------------------------------------------------
def font2(name, file, size, chars, stroke, slant=0.0, wide=1024, icons=None):
    """A two-tone font as bake_g5_art.two_tone's ("alpha" the outline, "alpha2" the fill), slanted by slant (px over px up)."""
    f = ImageFont.truetype(os.path.join(FONTS, file), size) if file else None
    ink = [c for c in chars if c != ' ']; S = 4; pieces, glyphs = [], {}
    big = ImageFont.truetype(os.path.join(FONTS, file), size * S) if file else None
    if file:
        bx = [big.getbbox(c, anchor='ls') for c in ink]; top, bot = min(b[1] for b in bx) // S - stroke - 2, -(-max(b[3] for b in bx) // S) + stroke + 2
    else: top, bot = -size - stroke - 2, stroke + 2
    cell = bot - top; digits = [c for c in ink if c.isdigit()]
    tab = max(f.getlength(c) for c in digits) + stroke * 0.7 if digits else 0; x = y = 0
    for c in chars:
        if c == ' ': glyphs[' '] = {'x': 0, 'y': 0, 'w': 0, 'h': 0, 'ox': 0, 'advance': int(round(size * 0.27))}; continue
        adv0 = f.getlength(c) if file else size * 1.1; pad = stroke + 3 + int(abs(slant) * cell) + 1; cw = int(adv0) + 2 * pad + 6
        im = Image.new('L', (cw * S, cell * S), 0); dr = ImageDraw.Draw(im)
        if file: dr.text((pad * S, -top * S), c, font=big, fill=255, anchor='ls')
        else: icons[c](dr, pad * S, -top * S, size * S)
        if slant: im = im.transform(im.size, Image.AFFINE, (1, slant, -slant * -top * S, 0, 1, 0), Image.BICUBIC)
        a = np.asarray(im); k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * stroke * S + 1,) * 2) if stroke else None
        o = cv2.dilate(a, k) if stroke else a
        a2 = cv2.resize(a, (cw, cell), interpolation=cv2.INTER_AREA); a1 = cv2.resize(o, (cw, cell), interpolation=cv2.INTER_AREA)
        cols = np.where(a1.max(0) > 0)[0]; l, r = int(cols[0]), int(cols[-1]) + 1; a1, a2 = a1[:, l:r], a2[:, l:r]
        if x + a1.shape[1] > wide: x, y = 0, y + cell
        pieces.append((x, y, a1, a2)); adv = adv0 + stroke * 0.7; dg = c.isdigit()
        glyphs[c] = {'x': x, 'y': y, 'w': r - l, 'h': cell, 'ox': int(round(l - pad + stroke * 0.35 + ((tab - adv) / 2 if dg else 0))), 'advance': int(round(tab if dg else adv))}
        x += r - l + 1
    Ha = y + cell; A1, A2 = np.zeros((Ha, wide), np.uint8), np.zeros((Ha, wide), np.uint8)
    for px, py, a1, a2 in pieces: A1[py:py + cell, px:px + a1.shape[1]] = a1; A2[py:py + cell, px:px + a1.shape[1]] = a2
    d = {'source': (file + ' (SIL OFL)' if file else 'our own') + ', outlined ' + str(stroke) + ' px', 'size': size, 'cellHeight': cell, 'baseline': -top, 'glyphs': glyphs, 'width': wide, 'height': Ha,
         'alpha': base64.b64encode(A1.tobytes()).decode('ascii'), 'alpha2': base64.b64encode(A2.tobytes()).decode('ascii')}
    with open(os.path.join(HUD, 'fonts', name + '.json'), 'w') as fo: json.dump(d, fo, separators=(',', ':'))
    print('font %-9s %3dpx cell %3d' % (name, size, cell))


def ic_batt(d, x, y, s):
    d.rounded_rectangle([x, y - s * 0.72, x + s * 0.98, y - s * 0.12], s * 0.1, outline=255, width=int(s * 0.085))
    d.rectangle([x + s * 1.0, y - s * 0.53, x + s * 1.08, y - s * 0.31], fill=255)
    d.polygon([(x + s * a, y - s * b) for a, b in ((0.55, 0.66), (0.28, 0.4), (0.46, 0.4), (0.42, 0.18), (0.7, 0.46), (0.52, 0.46))], fill=255)


def ic_bolt(d, x, y, s): d.polygon([(x + s * a, y - s * b) for a, b in ((0.66, 0.98), (0.16, 0.42), (0.48, 0.42), (0.34, -0.06), (0.9, 0.56), (0.56, 0.56))], fill=255)


def ic_pump(d, x, y, s):
    d.rounded_rectangle([x + s * 0.08, y - s * 0.94, x + s * 0.64, y - s * 0.04], s * 0.07, fill=255); d.rectangle([x + s * 0.18, y - s * 0.82, x + s * 0.54, y - s * 0.52], fill=0)
    d.rectangle([x, y - s * 0.08, x + s * 0.72, y], fill=255)
    d.line([(x + s * 0.64, y - s * 0.5), (x + s * 0.78, y - s * 0.5), (x + s * 0.78, y - s * 0.2), (x + s * 0.92, y - s * 0.2), (x + s * 0.92, y - s * 0.62), (x + s * 0.74, y - s * 0.84)], fill=255, width=int(s * 0.075), joint='curve')


def ic_temp(d, x, y, s):
    d.rounded_rectangle([x + s * 0.34, y - s * 0.98, x + s * 0.62, y - s * 0.2], s * 0.14, outline=255, width=int(s * 0.075)); d.ellipse([x + s * 0.24, y - s * 0.42, x + s * 0.72, y + s * 0.06], fill=255)
    d.rectangle([x + s * 0.44, y - s * 0.72, x + s * 0.52, y - s * 0.3], fill=255)
    for k in (0.86, 0.7, 0.54): d.rectangle([x + s * 0.72, y - s * k, x + s * 0.88, y - s * (k - 0.06)], fill=255)


def ic_road(d, x, y, s):
    d.line([(x + s * 0.34, y - s * 0.92), (x + s * 0.04, y)], fill=255, width=int(s * 0.1)); d.line([(x + s * 0.66, y - s * 0.92), (x + s * 0.96, y)], fill=255, width=int(s * 0.1))
    for a, b in ((0.9, 0.74), (0.6, 0.4), (0.24, 0.0)): d.rectangle([x + s * 0.46, y - s * a, x + s * 0.54, y - s * b], fill=255)


if __name__ == '__main__':
    lum, la, wire, n = paint()
    at = np.zeros((AT_H, W), np.uint8)
    at[:660] = np.round(np.clip(lum, 0, 1) ** (1 / 1.6) * 255)              # more steps in the dark; the shader raises it back
    at[660:990, :960] = np.round(la * 255); at[660:990, 960:] = wire
    cloud = fbm(256, 4, 5, NR); cloud = (cloud - cloud.min()) / (cloud.max() - cloud.min()); at[990:1246, :256] = np.round(cloud * 255)
    st = strips(); at[990:990 + st.shape[0], 260:260 + SW] = st
    save_art('wl-sky', W, AT_H, at.tobytes())
    print(n, 'lamps', os.path.getsize(os.path.join(HUD, 'art', 'wl-sky.json')) // 1024, 'KB')
    UP = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
    font2('wl_speed', 'BarlowSemiCondensed-SemiBold.ttf', 136, '0123456789-PRNDSM', 4, 0.19)
    font2('wl_gear', 'BarlowSemiCondensed-SemiBold.ttf', 116, '0123456789-PRNDSM', 4, 0.19)
    font2('wl_val', 'BarlowSemiCondensed-SemiBold.ttf', 38, '0123456789-+:.%° ' + UP + UP.lower(), 3)
    font2('wl_label', 'BarlowSemiCondensed-SemiBold.ttf', 25, '0123456789-+:.%/x° ' + UP + UP.lower().replace('x', ''), 2)
    font2('wl_icon', None, 32, 'BEFTR', 2, icons={'B': ic_batt, 'E': ic_bolt, 'F': ic_pump, 'T': ic_temp, 'R': ic_road})
    if PREVIEW:
        os.makedirs(PREVIEW, exist_ok=True); g = lum
        def ramp(acc, hor):
            acc, hor = np.array(acc), np.array(hor); yy = np.mgrid[0:H, 0:W][0][..., None]; hz = np.exp(-((yy - 520) / 90.0) ** 2) * 0.8
            col = acc * (1 - hz) + hor * hz; v = g[..., None]
            return np.clip((col * v * 1.5 + np.clip(v - 0.45, 0, 1) * 1.0 + col * cv2.resize(la, (W, H))[..., None]) * 255, 0, 255).astype(np.uint8)
        for nme, a, h in (('electric', (0.35, 1.0, 0.25), (0.6, 1.0, 0.4)), ('hybrid', (0.3, 0.9, 0.45), (1.0, 0.7, 0.25)), ('sport', (1.0, 0.32, 0.12), (1.0, 0.55, 0.15))):
            Image.fromarray(ramp(a, h)).save(os.path.join(PREVIEW, 'scene-' + nme + '.png'))
