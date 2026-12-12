#!/usr/bin/env python3
"""Bake the Joker cluster's art and fonts (shared/darkdash.js draws them), from the owner's idv7lol theme "Dark Man"
(Dec 12 2026): the owner's neon night-city picture (a man in a long coat on a rooftop, the moon behind him, a storm),
carried out to the whole panel, its colours pushed to neon, and two helicopters whose searchlights end in pools of light
facing the driver: the gauges are stencilled into those pools (speed and fuel left; revs, gear, drive mode and oil right).

  apps/custom_allinone/hud/art/dark-sky.json   R8 1920 x 1680 (shared/darkdash.js AT_H):
        rows 0..659      the panel's brightness: the picture with the two light pools, their gobo rings and the fuel / oil
                         strips painted in; the helicopters, the lightning bolts and the moving part of the coat lifted off
        rows 660..989    its colour, Cb | Cr at half size
        rows 990..1407   the city lights, a byte a pixel for panel rows 228..645: 1..63 a light that flickers off now and
                         then, 64..127 one that flashes bright now and then (each by its id), 128..255 a red rooftop light
                         and its glow (how much of it: the light blinks)
        rows 1408..      the moving parts: the coat (brightness, alpha; Cb, Cr at half size), the helicopter (brightness,
                         alpha; Cb, Cr at half size; drawn twice, mirrored on the left) and the three lightning bolts (their
                         light: the bolt and its glow on the clouds)
  apps/custom_allinone/hud/fonts/dm_*.json     the font traced from the owner's font sheet, soft-edged like a shadow
                                               thrown by a stencil in the searchlight
  apps/custom_allinone/hudw/art/dark-card(-sport).json  the HUD's emblem: a Joker playing card in neon, a purple card with
                                               a green J (RGBA 96 x 112; Sport: brighter, a red-magenta glow)
  apps/custom_allinone/hudw/fonts/dm_h_*.json  the HUD's sizes of the font
  apps/custom_allinone/art/dark-screen-*.json   the centre screen's pictures (shared/dark_screen.js): the panel at rest with
                                               the helicopters' beams, Comfort and Sport (the red-magenta gel), 1600 x 520
                                               (brightness) + 1600 x 260 (Cb | Cr)
  apps/custom_allinone/art/dm_c_*.json          the screen's sizes of the font

    python3 tools/bake_dark_art.py              # needs Pillow, numpy, opencv (cv2)
    DARK_PREVIEW=/tmp/dark python3 tools/bake_dark_art.py     # also saves the full-size pictures there

Format as tools/bake_spider_art.py: {w, h, z, fmt: "r8"}, z the base64 of the zlib-deflated pixels.
"""
import base64, json, math, os, zlib
import numpy as np, cv2
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, '..', 'art-src', 'dark')
APP = os.path.join(HERE, '..', 'apps', 'custom_allinone')
HUD = os.path.join(APP, 'hud')
PREVIEW = os.environ.get('DARK_PREVIEW')
W, H, LH = 1920, 720, 660
# shared/darkdash.js
AT_H, LROW, LY0, LY1, R0 = 1680, 990, 228, 646, 1408
S, OX, OY = 0.80, 148, 120                       # the picture (2048 x 768) on the panel: scale and place
CL, CR, R = (612, 430), (1240, 430), 165         # the two pools of light (the lenses), their radius (1.9.51: was 145)
RING_R0, RING_R1, A0, SWEEP, NSEG, SEG_GAP = 133, 150, 135.0, 270.0, 40, 1.6
COAT = (822, 318, 224, 234)                      # the coat's box on the panel
HELI_W, HELI_H = 228, 104                        # the helicopter (the picture's own, 0.8 of its size)
BEACONS = [(36, 276), (83, 267), (213, 271), (260, 276), (324, 457), (1155, 568)]
BOLTS = {'left': (372, 168, 218, 182), 'right': (1436, 132, 184, 160), 'mid': (786, 196, 98, 138)}
# where each moving part sits in the atlas (x, y)
AT = {'coat': (0, R0), 'heli': (680, R0), 'bolt_left': (1380, R0), 'bolt_right': (680, R0 + 112), 'bolt_mid': (870, R0 + 112)}
FUEL_BAR = (560, 525, 50, 11)                    # the fuel and oil strips (darkring bars in the layout)
OIL_BAR = (1188, 525, 40, 11)
BEAM = np.array([214, 228, 255], np.float32)     # the searchlights' cool white (RGB)
SHADOW = np.array([14, 16, 34], np.float32)      # what a stencil leaves in the light: the dark rainy night
rng = np.random.default_rng(11)


def save_art(name, w, h, buf, fmt=None, folder=None):
    d = {'w': w, 'h': h, 'z': base64.b64encode(zlib.compress(bytes(buf), 9)).decode('ascii')}
    if fmt: d['fmt'] = fmt
    p = os.path.join(folder or os.path.join(HUD, 'art'), name + '.json')
    with open(p, 'w') as f:
        json.dump(d, f, separators=(',', ':'))
    print('wrote %s %dx%d %s %d KB' % (os.path.relpath(p, APP), w, h, fmt or 'rgba', os.path.getsize(p) // 1024))


def ycc(rgb):
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    return (0.299 * r + 0.587 * g + 0.114 * b, 0.5 - 0.168736 * r - 0.331264 * g + 0.5 * b, 0.5 + 0.5 * r - 0.418688 * g - 0.081312 * b)


def plane(a, w, h):
    return np.asarray(Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8), 'L').resize((w, h), Image.LANCZOS))


def ss(v):
    v = np.clip(v, 0, 1)
    return v * v * (3 - 2 * v)


def over(dst, rgb, a):
    a = a[..., None]
    return dst * (1 - a) + rgb * a


yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)


# ------------------------------------------------------------------------------------------------- the picture
def lift_helicopters(src):
    """The picture with its three helicopters and their beams painted out (the theme draws its own two)."""
    FH, FW = src.shape[:2]
    holes = np.zeros((FH, FW), np.uint8)
    cv2.fillPoly(holes, [np.array([(1300, 78), (1575, 78), (1575, 205), (1430, 205), (1312, 345), (1262, 330), (1380, 190), (1300, 190)])], 255)
    cv2.fillPoly(holes, [np.array([(515, 200), (640, 200), (640, 262), (712, 352), (680, 365), (600, 262), (515, 262)])], 255)
    cv2.fillPoly(holes, [np.array([(1150, 246), (1258, 246), (1258, 282), (1180, 282), (1140, 345), (1118, 338), (1170, 280), (1150, 280)])], 255)
    small = cv2.resize(src, (FW // 2, FH // 2), interpolation=cv2.INTER_AREA)
    hs = cv2.resize(holes, (FW // 2, FH // 2), interpolation=cv2.INTER_NEAREST)
    inp = cv2.inpaint(small, cv2.dilate(hs, np.ones((5, 5), np.uint8)), 12, cv2.INPAINT_TELEA)
    inp = cv2.resize(inp, (FW, FH), interpolation=cv2.INTER_CUBIC)
    r = np.random.default_rng(5)
    grain = r.normal(0, 4.0, src.shape).astype(np.float32)
    rain = rain_streaks(FW, FH, 2600, r)
    fill = np.clip(inp.astype(np.float32) + grain + rain[..., None] * np.array([1.0, 0.85, 0.75]), 0, 255)
    hm = cv2.GaussianBlur(holes, (0, 0), 3).astype(np.float32)[..., None] / 255
    return np.clip(src.astype(np.float32) * (1 - hm) + fill * hm, 0, 255).astype(np.uint8), rain


def rain_streaks(w, h, n, r):
    rain = np.zeros((h, w), np.float32)
    for _ in range(n):
        x = r.integers(0, w); y = r.integers(0, h); l = r.integers(8, 26)
        cv2.line(rain, (int(x), int(y)), (int(x - l * 0.25), int(y + l)), float(r.uniform(10, 26)), 1, cv2.LINE_AA)
    return rain


def extend(img, rain):
    """The picture scaled into the panel (the moon and the man clear of the cowl and the camera), carried out to the
    edges: the margins are the picture mirrored, softened and darkened like haze; the mirrored moon above is painted out."""
    FH, FW = img.shape[:2]
    sw, sh = round(FW * S), round(FH * S)
    sc = cv2.resize(img, (sw, sh), interpolation=cv2.INTER_AREA)
    ext = cv2.copyMakeBorder(sc, OY, max(0, H - (OY + sh)) + 2, OX, W - (OX + sw), cv2.BORDER_REFLECT)[:H, :W].astype(np.float32)
    blur = cv2.GaussianBlur(ext, (0, 0), 7)
    d = np.maximum.reduce([np.clip(OX - xx, 0, None), np.clip(xx - (OX + sw - 1), 0, None), np.clip(OY - yy, 0, None)])
    t = np.clip(d / 50.0, 0, 1)[..., None]
    ext = ext * (1 - t * 0.85) + blur * (t * 0.85)
    ext = ext * (1 - 0.25 * np.clip(d / 140.0, 0, 1)[..., None])
    base = np.clip(ext, 0, 255).astype(np.uint8)
    mm = np.zeros((H, W), np.uint8)
    cv2.circle(mm, (960, 2 * OY - 214), 112, 255, -1)
    mm[OY - 2:, :] = 0
    q = cv2.resize(base, (W // 4, H // 4), interpolation=cv2.INTER_AREA)
    qm = cv2.resize(mm, (W // 4, H // 4), interpolation=cv2.INTER_NEAREST)
    qi = cv2.inpaint(q, cv2.dilate(qm, np.ones((5, 5), np.uint8)), 9, cv2.INPAINT_TELEA)
    qi = cv2.resize(qi, (W, H), interpolation=cv2.INTER_CUBIC).astype(np.float32)
    qi = qi * 0.8 + np.random.default_rng(6).normal(0, 3.0, qi.shape) + cv2.resize(rain, (W, H))[..., None] * 0.6 * np.array([1.0, .85, .75])
    ma = cv2.GaussianBlur(mm, (0, 0), 12).astype(np.float32)[..., None] / 255
    ma[OY:, :] = 0
    return np.clip(base * (1 - ma) + qi * ma, 0, 255).astype(np.uint8)


def neon(base):
    """Colours pushed to neon: purples, magentas and reds lifted, the lights blooming (BGR in, BGR out)."""
    f = base.astype(np.float32) / 255
    hsv = cv2.cvtColor(f, cv2.COLOR_BGR2HSV)
    hh, s_, vv = hsv[..., 0], hsv[..., 1], hsv[..., 2]
    lit = np.clip((vv - 0.10) / 0.25, 0, 1)
    s2 = np.clip(s_ * (1 + 0.9 * lit), 0, 1)
    purple = np.exp(-((hh - 290) / 35) ** 2) + np.exp(-((hh - 330) / 25) ** 2) * 0.8
    red = np.exp(-(np.minimum(hh, 360 - hh) / 18) ** 2)
    v2 = np.clip(vv * (1 + 0.55 * s2 * np.clip(vv * 2.2, 0, 1) * (0.6 + purple + red)), 0, 1)
    v2 = np.clip(v2 ** 1.05 * 1.04, 0, 1)
    boost = cv2.cvtColor(np.dstack([hh, s2, v2]).astype(np.float32), cv2.COLOR_HSV2BGR)
    bright = np.clip((boost.max(2) - 0.45) / 0.4, 0, 1)
    q = cv2.resize(boost * bright[..., None], (W // 4, H // 4), interpolation=cv2.INTER_AREA)
    b1 = cv2.resize(cv2.GaussianBlur(q, (0, 0), 3), (W, H))
    b2 = cv2.resize(cv2.GaussianBlur(q, (0, 0), 10), (W, H))
    out = 1 - (1 - boost) * (1 - np.clip(b1 * 0.75 + b2 * 0.55, 0, 1))
    return np.clip(out * 255, 0, 255).astype(np.uint8)


# ------------------------------------------------------------------------------------------------- the coat
def coat_mask(im):
    X0, Y0, X1, Y1 = 820, 318, 1060, 560
    r = im[Y0:Y1, X0:X1].copy()
    h, w = r.shape[:2]
    P = lambda pts: np.array([(x - X0, y - Y0) for x, y in pts], np.int32)
    gm = np.full((h, w), cv2.GC_BGD, np.uint8)
    outline = [(925, 322), (985, 320), (1012, 345), (1022, 400), (1030, 450), (1012, 470), (1008, 500), (1010, 535), (985, 535), (960, 530),
               (930, 528), (905, 532), (880, 535), (860, 525), (840, 520), (842, 505), (865, 480), (890, 455), (905, 420), (908, 375), (915, 340)]
    cv2.fillPoly(gm, [P(outline)], cv2.GC_PR_FGD)
    cv2.polylines(gm, [P(outline)], True, cv2.GC_PR_BGD, 10)
    core = [(940, 335), (980, 335), (1000, 370), (1005, 440), (995, 500), (975, 515), (940, 512), (910, 505), (880, 505), (870, 500),
            (895, 480), (915, 450), (922, 400), (928, 360)]
    cv2.fillPoly(gm, [P(core)], cv2.GC_FGD)
    cv2.setRNGSeed(1)
    cv2.grabCut(r, gm, None, np.zeros((1, 65)), np.zeros((1, 65)), 8, cv2.GC_INIT_WITH_MASK)
    m = ((gm == 1) | (gm == 3)).astype(np.uint8)
    n, lab, st, _ = cv2.connectedComponentsWithStats(m)
    m = (lab == 1 + np.argmax(st[1:, 4])).astype(np.uint8)
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    full = np.zeros(im.shape[:2], np.float32)
    full[Y0:Y1, X0:X1] = m
    return full


def coat_weight():
    """How much each point of the coat moves (shared/darkdash.js has the same): nothing at the waist and the hand, the
    hem a little, the tail flaring left the most."""
    wy = ss((yy - 395) / 125)
    wx = np.clip((968 - xx) / 120, 0, 1)
    return wy * (0.30 + 0.70 * wx) * np.clip((1000 - xx) / 40, 0, 1), wx


def lift_coat(bg, cm):
    """The coat (RGBA in its box) and the picture with the moving part of it filled in from the city behind."""
    wgt, _ = coat_weight()
    moving = (cm > 0.5) & (wgt > 0.02)
    hole = cv2.dilate(moving.astype(np.uint8) * 255, np.ones((25, 25), np.uint8))
    hole[xx >= 1004] = 0
    hole[(yy >= 522) & (xx > 902)] = 0
    bx, by, bw, bh = COAT
    x0, y0, x1, y1 = bx - 20, by - 20, bx + bw + 20, by + bh + 20
    crop = bg[y0:y1, x0:x1].astype(np.uint8)
    hc = hole[y0:y1, x0:x1]
    pl = cv2.inpaint(cv2.resize(crop, None, fx=.5, fy=.5, interpolation=cv2.INTER_AREA),
                     cv2.resize(hc, None, fx=.5, fy=.5, interpolation=cv2.INTER_NEAREST), 8, cv2.INPAINT_TELEA)
    pl = cv2.resize(pl, (crop.shape[1], crop.shape[0]), interpolation=cv2.INTER_CUBIC).astype(np.float32)
    pl += np.random.default_rng(7).normal(0, 3, pl.shape)
    hm = cv2.GaussianBlur(hc, (0, 0), 2).astype(np.float32)[..., None] / 255
    coat = np.dstack([bg[by:by + bh, bx:bx + bw], cv2.GaussianBlur(cm, (0, 0), 0.8)[by:by + bh, bx:bx + bw]])
    plate = bg.copy()
    plate[y0:y1, x0:x1] = crop * (1 - hm) + pl * hm
    return coat, plate


# ------------------------------------------------------------------------------------------------- lightning
def lift_bolt(bg, box):
    """A bolt's light (the bolt, a little glow round it, a wide glow on the clouds), and the picture without the bolt."""
    x0, y0, w, h = box
    r = bg[y0:y0 + h, x0:x0 + w]
    lum = r.max(2)
    th = lum - cv2.morphologyEx(lum, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)))
    m = ((th > 45) & (lum > 150)).astype(np.uint8)
    n, lab, st, _ = cv2.connectedComponentsWithStats(m)
    keep = np.zeros_like(m)
    for i in range(1, n):
        w_, h_, a_ = st[i][2], st[i][3], st[i][4]
        if max(w_, h_) >= 12 and a_ < 0.45 * w_ * h_: keep[lab == i] = 1
    keep = cv2.dilate(keep, np.ones((3, 3), np.uint8))
    clean = cv2.inpaint(r.astype(np.uint8), keep * 255, 5, cv2.INPAINT_TELEA).astype(np.float32)
    ka = cv2.GaussianBlur(keep.astype(np.float32), (0, 0), 0.8)
    big = cv2.GaussianBlur(ka, (0, 0), 16)
    light = np.clip(ka + cv2.GaussianBlur(ka, (0, 0), 4) * 0.55 + big / max(big.max(), 1e-6) * 0.45, 0, 1)
    ex = np.minimum(np.arange(w), w - 1 - np.arange(w))[None, :] / 14.0
    ey = np.minimum(np.arange(h), h - 1 - np.arange(h))[:, None] / 14.0
    edge = ss(np.minimum(ex, ey))
    bg[y0:y0 + h, x0:x0 + w] = clean
    return light * edge


# ------------------------------------------------------------------------------------------------- the city lights
def light_map(bg, cm):
    """Panel rows LY0..LY1-1, a byte a pixel: the small bright lights of the city (windows, signs, the river), each with an
    id: 1..63 flickers off now and then, 64..127 flashes bright now and then. Not under the pools, the coat or the man."""
    lum = bg.max(2)
    op = cv2.morphologyEx(lum, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7)))
    lm = ((lum - op > 34) & (lum > 95) & (yy > 236) & (yy < LY1)).astype(np.uint8)
    lm[cv2.dilate((cm > 0.3).astype(np.uint8), np.ones((9, 9), np.uint8)) > 0] = 0
    n, lab, st, cen = cv2.connectedComponentsWithStats(lm)
    L = np.zeros((LY1 - LY0, W), np.uint8)
    k = 0
    for i in range(1, n):
        x, y, w, h, a = st[i]
        cx, cy = cen[i]
        if not (2 <= a <= 90 and w <= 14 and h <= 16): continue
        if math.hypot(cx - CL[0], cy - CL[1]) < R + 75 or math.hypot(cx - CR[0], cy - CR[1]) < R + 75: continue
        if rng.random() < 0.5: continue
        v = int(rng.integers(64, 128)) if rng.random() < 0.3 else int(rng.integers(1, 64))
        sub = (lab[y:y + h, x:x + w] == i)
        L[y - LY0:y - LY0 + h, x:x + w][sub] = v
        k += 1
    # the red aircraft lights on the rooftops (shared/darkdash.js BEACONS): their light and glow, 128 + 127 x how much
    for bx, by in BEACONS:
        d2 = (xx - bx) ** 2 + (yy - by) ** 2
        w = np.clip(np.exp(-d2 / 8.0) + np.exp(-d2 / 110.0) * 0.5, 0, 1)[LY0:LY1]
        on = w > 0.02
        L[on] = np.maximum(L[on] * (L[on] >= 128), (128 + np.round(w[on] * 127)).astype(np.uint8))
    print('city lights: %d of %d' % (k, n - 1))
    return L


# ------------------------------------------------------------------------------------------------- the pools of light
def fbm(h, w, seed):
    r = np.random.default_rng(seed)
    f = np.zeros((h, w), np.float32)
    for sc, amp in ((48, .5), (20, .3), (8, .2)):
        n = r.random((h // sc + 2, w // sc + 2)).astype(np.float32)
        f += cv2.resize(n, (w, h), interpolation=cv2.INTER_CUBIC)[:h, :w] * amp
    return (f - f.mean()) / (f.std() + 1e-6)


FOG = fbm(H, W, 4)


def pool(bg, C):
    """The end of a searchlight facing the driver: a soft pool of light in the rain, the city faint behind the fog."""
    cx, cy = C
    d = np.hypot(xx - cx, yy - cy)
    lum0 = cv2.GaussianBlur(bg.max(2), (0, 0), 6) / 255.0
    fog = np.clip(0.82 + 0.20 * FOG + 0.45 * (lum0 - 0.22), 0.5, 1.25)
    edge = ss((R + 30 - d) / 40.0)
    core = np.exp(-((xx - cx + 14) ** 2 + (yy - cy + 18) ** 2) / (2 * (R * 0.62) ** 2))
    I = np.clip(edge * (0.40 + 0.34 * core) * fog, 0, 0.85)
    halo = np.exp(-np.clip(d - R - 20, 0, None) / 30.0) * (d > R) * 0.18 * fog
    I = np.clip(np.maximum(I, halo), 0, 0.85)
    veil = edge * 0.38
    g = cv2.GaussianBlur(bg, (0, 0), 2.0)
    bg = bg * (1 - veil[..., None]) + (g * 0.55 + g.mean(2, keepdims=True) * 0.45) * 0.6 * veil[..., None]
    light = BEAM[::-1]
    return 255 - (255 - bg) * (1 - I[..., None] * light / 255)


def ring_shadow(bg, C):
    d = np.hypot(xx - C[0], yy - C[1])
    band = ss((d - (RING_R0 - 3)) / 2.5) * ss(((RING_R1 + 3) - d) / 2.5)
    ang = (np.degrees(np.arctan2(yy - C[1], xx - C[0])) - A0) % 360
    band = band * ss((SWEEP + 1.5 - ang) / 1.5) * ss((ang + 1.5) / 1.5)
    return over(bg, SHADOW[::-1], cv2.GaussianBlur(band.astype(np.float32), (0, 0), 0.9) * 0.62)


def strip_shadow(bg, rect):
    x, y, w, h = rect
    band = np.zeros((H, W), np.float32)
    cv2.rectangle(band, (x - 3, y - 3), (x + w + 2, y + h + 2), 1.0, -1)
    return over(bg, SHADOW[::-1], cv2.GaussianBlur(band, (0, 0), 1.0) * 0.8)


def stencil(mask, strength=0.9):
    """A shape as a shadow in the light: soft-focused, with a faint penumbra (alpha 0..1)."""
    sharp = cv2.GaussianBlur(mask, (0, 0), 0.9)
    pen = cv2.GaussianBlur(mask, (0, 0), 2.6) * 0.35
    return np.clip(np.maximum(sharp * strength, pen), 0, 1)


def icon(bg, kind, size, x, y):
    s = 4; S_ = size * s
    m = np.zeros((S_, int(S_ * 1.3)), np.uint8)
    if kind == 'fuel':
        cv2.rectangle(m, (int(S_ * .1), int(S_ * .12)), (int(S_ * .62), S_ - 1), 255, -1)
        cv2.rectangle(m, (int(S_ * .2), int(S_ * .24)), (int(S_ * .52), int(S_ * .46)), 0, -1)
        cv2.polylines(m, [np.array([(int(S_ * .62), int(S_ * .32)), (int(S_ * .9), int(S_ * .48)), (int(S_ * .9), int(S_ * .85)), (int(S_ * 1.02), int(S_ * .85))])], False, 255, int(S_ * .09))
    else:
        pts = np.array([(0, .55), (.22, .36), (.72, .36), (1.12, .16), (1.0, .5), (.82, .8), (0, .8)]) * S_
        cv2.fillPoly(m, [pts.astype(np.int32)], 255)
        cv2.circle(m, (int(S_ * 1.12), int(S_ * .86)), int(S_ * .08), 255, -1)
        cv2.rectangle(m, (int(S_ * .4), int(S_ * .2)), (int(S_ * .52), int(S_ * .36)), 255, -1)
    m = cv2.resize(m, (m.shape[1] // s, m.shape[0] // s), interpolation=cv2.INTER_AREA).astype(np.float32) / 255
    m = cv2.copyMakeBorder(m, 6, 6, 6, 6, cv2.BORDER_CONSTANT, 0)
    a = stencil(m)
    h, w = a.shape
    bg[y - 6:y - 6 + h, x - 6:x - 6 + w] = over(bg[y - 6:y - 6 + h, x - 6:x - 6 + w], SHADOW[::-1], a)
    return bg


# ------------------------------------------------------------------------------------------------- the helicopter
def helicopter(src):
    """The picture's big helicopter matted off its sky (the sky behind it painted in, the difference is the helicopter),
    at 0.8 of its size: RGBA float, BGR order."""
    src = src.astype(np.float32)
    x0, y0, x1, y1 = 1295, 70, 1580, 200
    O = src[y0:y1, x0:x1]
    h, w = O.shape[:2]
    X0, Y0, X1, Y1 = x0 - 60, y0 - 40, x1 + 40, y1 + 40
    big = src[Y0:Y1, X0:X1].astype(np.uint8)
    poly = np.array([(20, 72), (150, 36), (250, 8), (262, 20), (272, 50), (258, 86), (200, 104), (150, 113), (100, 113), (92, 98), (70, 86), (20, 80)]) + [60, 40]
    hole = np.zeros(big.shape[:2], np.uint8)
    cv2.fillPoly(hole, [poly], 255)
    hole = cv2.dilate(hole, np.ones((9, 9), np.uint8))
    sm = cv2.resize(big, None, fx=.5, fy=.5, interpolation=cv2.INTER_AREA)
    hm = cv2.resize(hole, None, fx=.5, fy=.5, interpolation=cv2.INTER_NEAREST)
    B = cv2.inpaint(sm, hm, 10, cv2.INPAINT_TELEA)
    B = cv2.GaussianBlur(cv2.resize(B, (big.shape[1], big.shape[0]), interpolation=cv2.INTER_CUBIC), (0, 0), 2).astype(np.float32)[40:40 + h, 60:60 + w]
    a = np.clip((np.abs(O - B).max(2) - 9) / 26, 0, 1)
    reg = np.zeros((h, w), np.uint8); cv2.fillPoly(reg, [poly - [60, 40]], 255)
    reg = cv2.GaussianBlur(cv2.dilate(reg, np.ones((5, 5), np.uint8)), (0, 0), 2) / 255.0
    core = np.zeros((h, w), np.uint8)
    cv2.fillPoly(core, [np.array([(100, 76), (118, 58), (165, 48), (215, 50), (245, 60), (250, 72), (215, 82), (175, 92), (150, 104), (108, 104), (96, 94)])], 255)
    cv2.fillPoly(core, [np.array([(244, 58), (251, 16), (257, 12), (257, 30), (251, 60)])], 255)
    core = cv2.GaussianBlur(core, (0, 0), 1.5) / 255.0
    a = cv2.GaussianBlur((np.maximum(a, core) * reg).astype(np.float32), (0, 0), 0.6)
    F = (O - (1 - a[..., None]) * B) / np.maximum(a[..., None], 0.05)
    F = np.clip(np.where(a[..., None] > 0.05, F, O), 0, 255)
    rgba = np.dstack([F, a * 255]).astype(np.float32)
    rgba = cv2.resize(rgba, (HELI_W, HELI_H), interpolation=cv2.INTER_AREA)
    # the searchlight is the theme's own (shader): take the picture's flare off the nose
    lx, ly = 88, 88
    d = np.hypot(np.arange(HELI_W)[None, :] - lx, np.arange(HELI_H)[:, None] - ly)
    rgba[..., 3] *= np.clip((d - 4) / 10, 0, 1) * 0.6 + 0.4 * (rgba[..., :3].max(2) < 200)
    return rgba


# ------------------------------------------------------------------------------------------------- the atlas
def put_ycc(A, x, y, rgb_bgr, alpha=None):
    """Brightness (and alpha) at full size, Cb and Cr at half: [Y][A][Cb][Cr] or [Y][Cb][Cr] side by side."""
    h, w = rgb_bgr.shape[:2]
    Y, Cb, Cr = ycc(rgb_bgr[..., ::-1] / 255.0)
    A[y:y + h, x:x + w] = plane(Y, w, h)
    x2 = x + w
    if alpha is not None:
        A[y:y + h, x2:x2 + w] = plane(alpha, w, h); x2 += w
    hw, hh = w // 2, h // 2
    A[y:y + hh, x2:x2 + hw] = plane(Cb, hw, hh)
    A[y:y + hh, x2 + hw:x2 + 2 * hw] = plane(Cr, hw, hh)


def bake_sky(panel, lights, coat, heli, bolts):
    A = np.zeros((AT_H, W), np.uint8)
    Y, Cb, Cr = ycc(panel[:LH, :, ::-1].astype(np.float32) / 255)
    A[0:LH] = plane(Y, W, LH)
    A[LH:LH + 330, 0:960] = plane(Cb, 960, 330)
    A[LH:LH + 330, 960:1920] = plane(Cr, 960, 330)
    A[LROW:LROW + (LY1 - LY0)] = lights
    put_ycc(A, AT['coat'][0], AT['coat'][1], coat[..., :3], coat[..., 3])
    put_ycc(A, AT['heli'][0], AT['heli'][1], heli[..., :3], heli[..., 3] / 255)
    for k, v in bolts.items():
        x, y = AT['bolt_' + k]
        A[y:y + v.shape[0], x:x + v.shape[1]] = plane(v, v.shape[1], v.shape[0])
    save_art('dark-sky', W, AT_H, A.tobytes(), 'r8')
    if PREVIEW: Image.fromarray(A).save(os.path.join(PREVIEW, 'dark-atlas.png'))


# ------------------------------------------------------------------------------------------------- the font
class Sheet:
    """The owner's font sheet (a specimen picture: capitals in three rows, small letters, digits), traced into glyph masks."""
    def __init__(self, path):
        im = cv2.imread(path)
        g = cv2.cvtColor(im, cv2.COLOR_BGR2GRAY)
        self.ink = (255 - g).astype(np.float32) / 255
        b = (g < 140).astype(np.uint8)
        self.n, self.lab, self.st, self.cen = cv2.connectedComponentsWithStats(b, 8)
        self.G = {}
        # the digits share their row with the small letters' tails: each digit's box, and where a tail above it is cut off
        dig = {'0': (92, 174), '1': (162, 242), '2': (228, 298), '3': (298, 378), '4': (380, 470), '5': (470, 545), '6': (549, 625),
               '7': (624, 700), '8': (704, 782), '9': (782, 866)}
        cuts = {'1': 649, '3': 667, '9': 655}
        st, cen = self.st, self.cen
        for d, (x0, x1) in dig.items():
            ids = [i for i in range(1, self.n) if st[i][4] >= 4 and x0 <= cen[i][0] < x1 and 655 <= cen[i][1] < 790]
            for i in range(1, self.n):
                x, y, w, h, a = st[i]
                if i in ids or a < 4: continue
                if y + h > 690 and x < x1 and x + w > x0 and (min(x1, x + w) - max(x0, x)) > 0.5 * w: ids.append(i)
            self.G[d] = self._glyph(ids, (x0, 640, x1, 790), cuts.get(d))
        for y0, y1, chars in [(8, 133, 'ABCDEFGHI'), (133, 268, 'JKLMNOPQR'), (268, 395, 'STUVWXYZ')]:
            ids = sorted([i for i in range(1, self.n) if y0 <= cen[i][1] < y1 and st[i][4] >= 4], key=lambda i: st[i][0])
            big = [i for i in ids if st[i][4] > 300]
            groups = []
            for i in big:
                x, y, w, h, a = st[i]
                if groups and (min(groups[-1][2], x + w) - max(groups[-1][1], x)) > 0.45 * min(w, groups[-1][2] - groups[-1][1]):
                    gg = groups[-1]; gg[0].append(i); gg[1] = min(gg[1], x); gg[2] = max(gg[2], x + w)
                else: groups.append([[i], x, x + w])
            assert len(groups) == len(chars), (chars, len(groups))
            for i in ids:
                if i in big: continue
                cx = cen[i][0]
                k = min(range(len(groups)), key=lambda j: 0 if groups[j][1] <= cx <= groups[j][2] else min(abs(cx - groups[j][1]), abs(cx - groups[j][2])))
                groups[k][0].append(i)
            for ch, gg in zip(chars, groups):
                self.G[ch] = self._glyph(gg[0], (0, y0, 963, y1))
        self.rows = {}
        dt, db = min(self.G[d][1] for d in dig), max(self.G[d][1] + self.G[d][0].shape[0] for d in dig)
        for d in dig: self.rows[d] = (dt, db)
        for row in ('ABCDEFGHI', 'JKLMNOPQR', 'STUVWXYZ'):
            t = min(self.G[c][1] for c in row); b_ = max(self.G[c][1] + self.G[c][0].shape[0] for c in row)
            for c in row: self.rows[c] = (t, b_)

    def _glyph(self, ids, box, cut=None):
        x0, y0, x1, y1 = box
        m = np.isin(self.lab, ids).astype(np.uint8)
        if cut is not None: m[:cut, :] = 0
        m = cv2.dilate(m, np.ones((3, 3), np.uint8))
        a = (self.ink * m)[y0:y1, x0:x1]
        ys, xs = np.where(a > 0.05)
        return a[ys.min():ys.max() + 1, xs.min():xs.max() + 1], int(y0 + ys.min())

    def cell(self, ch, cap):
        """The glyph at cap px for its row's full height, hanging from the row's top (float alpha, cap rows)."""
        if ch == '%': return self._percent(cap)
        if ch == '°': return self._degree(cap)
        if ch == '-': return self._dash(cap)
        if ch == '/': return self._slash(cap)
        if ch == '+': return self._plus(cap)
        a, top = self.G[ch]
        t, b = self.rows[ch]
        sc = cap / (b - t)
        nh, nw = max(1, round(a.shape[0] * sc)), max(1, round(a.shape[1] * sc))
        g = cv2.resize(a, (nw, nh), interpolation=cv2.INTER_AREA)
        out = np.zeros((cap, nw), np.float32)
        oy = round((top - t) * sc)
        out[oy:oy + nh] = g[:cap - oy]
        return out

    def _draw(self, cap, wf, fn):
        s = 4
        m = np.zeros((cap * s, max(1, int(cap * wf)) * s), np.uint8)
        fn(m, m.shape[0], m.shape[1])
        return cv2.resize(m, (m.shape[1] // s, m.shape[0] // s), interpolation=cv2.INTER_AREA).astype(np.float32) / 255

    def _percent(self, cap):
        def f(m, h, w):
            t = max(2, int(h * .08))
            cv2.ellipse(m, (int(w * .27), int(h * .3)), (int(w * .17), int(h * .13)), 0, 0, 360, 255, t)
            cv2.ellipse(m, (int(w * .73), int(h * .72)), (int(w * .17), int(h * .13)), 0, 0, 360, 255, t)
            cv2.line(m, (int(w * .82), int(h * .14)), (int(w * .18), int(h * .9)), 255, int(t * 1.3))
        return self._draw(cap, .62, f)

    def _degree(self, cap):
        def f(m, h, w):
            cv2.circle(m, (w // 2, int(h * .24)), int(h * .13), 255, max(2, int(h * .07)))
        return self._draw(cap, .34, f)

    def _dash(self, cap):
        def f(m, h, w):
            cv2.rectangle(m, (int(w * .1), int(h * .5)), (int(w * .9), int(h * .62)), 255, -1)
        return self._draw(cap, .42, f)

    def _slash(self, cap):
        def f(m, h, w):
            cv2.line(m, (int(w * .85), int(h * .12)), (int(w * .15), int(h * .92)), 255, max(2, int(h * .1)))
        return self._draw(cap, .4, f)

    def _plus(self, cap):
        def f(m, h, w):
            cx, cy, t = w // 2, int(h * .55), int(h * .1)
            cv2.rectangle(m, (cx - t, cy - int(h * .26)), (cx + t, cy + int(h * .26)), 255, -1)
            cv2.rectangle(m, (cx - int(w * .42), cy - t), (cx + int(w * .42), cy + t), 255, -1)
        return self._draw(cap, .62, f)


def bake_font(sheet, name, cap, chars, track=0.06, folder=None):
    """As tools/bake_spider_art.py's: a single-tone atlas, every glyph hanging from the cap line, digits in equal cells;
    softened like a shadow thrown into the searchlight by a stencil."""
    pad = max(3, int(round(cap * 0.12)))
    cell = cap + 2 * pad
    blur = max(0.6, cap / 80.0)
    hp = int(math.ceil(blur * 2.5))                       # room for the soft edge either side
    ims = {}
    for c in chars:
        if c == ' ': continue
        g = sheet.cell(c, cap)
        g = cv2.copyMakeBorder(g, 0, 0, hp, hp, cv2.BORDER_CONSTANT, 0)
        ims[c] = np.clip(cv2.GaussianBlur(g, (0, 0), blur) * 1.08, 0, 1)
    digit_w = max(ims[c].shape[1] for c in ims if c.isdigit()) if any(c.isdigit() for c in ims) else 0
    gp = int(round(cap * track)) - 2 * hp
    glyphs, pieces, x, y, Wa = {}, [], 0, 0, 1024
    for c in chars:
        if c == ' ':
            glyphs[' '] = {'x': 0, 'y': 0, 'w': 0, 'h': 0, 'ox': 0, 'advance': int(round(cap * 0.3))}
            continue
        a = (ims[c] * 255 + 0.5).astype(np.uint8)
        h, w = a.shape
        if x + w > Wa: x, y = 0, y + cell
        col = np.zeros((cell, w), np.uint8)
        col[pad:pad + h] = a[:cell - pad]
        pieces.append((x, y, col))
        adv = max(1, (digit_w if c.isdigit() else w) + gp)
        if c == '1': adv = max(1, int(round(digit_w * 0.72)) + gp)
        glyphs[c] = {'x': x, 'y': y, 'w': w, 'h': cell, 'ox': (adv - gp - w) // 2 if c.isdigit() else 0, 'advance': adv}
        x += w + 1
    Ha = y + cell
    A = np.zeros((Ha, Wa), np.uint8)
    for px, py, col in pieces:
        A[py:py + cell, px:px + col.shape[1]] = col
    d = {'source': 'art-src/dark/font-sheet.png (traced from the owner\'s font sheet)', 'size': cap, 'cellHeight': cell,
         'baseline': pad + cap, 'glyphs': glyphs, 'width': Wa, 'height': Ha, 'alpha': base64.b64encode(A.tobytes()).decode('ascii')}
    p = os.path.join(folder or os.path.join(HUD, 'fonts'), name + '.json')
    with open(p, 'w') as f:
        json.dump(d, f, separators=(',', ':'), ensure_ascii=False)
    print('wrote %s cap %d cell %d' % (os.path.relpath(p, APP), cap, cell))


DIG = '0123456789'
AZ = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
FONTS = [('dm_speed', 90, DIG + '-'), ('dm_rpm', 31, DIG + '-'), ('dm_gear', 100, DIG + 'PRND-'),
         ('dm_label', 20, ' ' + AZ + '/+'), ('dm_val', 20, DIG + '-%°CF')]


# ------------------------------------------------------------------------------------------------- the HUD's emblem
PURPLE = np.array([178, 70, 255]) / 255.0
GREEN = np.array([57, 255, 120]) / 255.0


def bake_card(sheet, sport, w=96, h=112):
    """A Joker playing card in neon (the owner: the Joker colours): a purple card outline with small purple diamonds in two
    corners and a big green J in the traced font; Sport brighter, its glow red-magenta."""
    s = 4
    m = np.zeros((h * s, w * s), np.uint8)
    cw, ch = int(w * 0.70 * s), int(h * 0.84 * s)
    x0, y0 = (w * s - cw) // 2, (h * s - ch) // 2
    r = int(9 * s)
    cv2.rectangle(m, (x0 + r, y0), (x0 + cw - r, y0 + ch), 255, -1)
    cv2.rectangle(m, (x0, y0 + r), (x0 + cw, y0 + ch - r), 255, -1)
    for cx, cy in ((x0 + r, y0 + r), (x0 + cw - r, y0 + r), (x0 + r, y0 + ch - r), (x0 + cw - r, y0 + ch - r)):
        cv2.circle(m, (cx, cy), r, 255, -1)
    inner = cv2.erode(m, np.ones((int(3.2 * s), int(3.2 * s)), np.uint8))
    frame = (m.astype(np.float32) - inner) / 255
    pip = np.zeros_like(m)
    for cx, cy in ((x0 + int(11 * s), y0 + int(13 * s)), (x0 + cw - int(11 * s), y0 + ch - int(13 * s))):
        d = int(5 * s)
        cv2.fillPoly(pip, [np.array([(cx, cy - d), (cx + int(d * .7), cy), (cx, cy + d), (cx - int(d * .7), cy)])], 255)
    frame = cv2.resize(np.maximum(frame, pip / 255.0), (w, h), interpolation=cv2.INTER_AREA)
    J = sheet.cell('J', int(h * 0.56))
    jm = np.zeros((h, w), np.float32)
    jy, jx = (h - J.shape[0]) // 2, (w - J.shape[1]) // 2
    jm[jy:jy + J.shape[0], jx:jx + J.shape[1]] = J
    gl_c = np.array([1.0, 0.25, 0.65]) if sport else PURPLE
    k = 1.25 if sport else 1.0
    glow = np.clip((cv2.GaussianBlur(frame, (0, 0), 4) * 1.4 + cv2.GaussianBlur(jm, (0, 0), 4) * 0.9) * k, 0, 0.8 if sport else 0.6)
    A = np.clip(np.maximum.reduce([frame, jm, glow]), 0, 1)
    rgb = (PURPLE * (frame * (1 - jm))[..., None] + GREEN * jm[..., None] + gl_c * (glow * (1 - np.maximum(frame, jm)))[..., None])
    rgb = rgb / np.maximum(np.maximum(frame * (1 - jm) + jm + glow * (1 - np.maximum(frame, jm)), 1e-4), 1e-4)[..., None]
    rgb = np.clip(rgb + 0.25 * np.maximum(frame, jm)[..., None], 0, 1)        # a white-hot core in the tubes
    rgba = np.dstack([rgb, A])
    folder = os.path.join(APP, 'hudw', 'art')
    save_art('dark-card' + ('-sport' if sport else ''), w, h, (rgba * 255 + 0.5).astype(np.uint8).tobytes(), None, folder)
    if PREVIEW: Image.fromarray((rgba * 255).astype(np.uint8), 'RGBA').save(os.path.join(PREVIEW, 'dark-card%s.png' % ('-sport' if sport else '')))


# ------------------------------------------------------------------------------------------------- the centre screen
SCR_K, SCR_DY = 1600 / 1920, 40      # panel px -> screen px: x * K, y * K - DY (shared/dark_screen.js)


def beam_alpha(P, C, r=None):
    """A searchlight's haze from lamp P to pool C (as shared/darkdash.js beam(), still): alpha 0..1, panel size."""
    r = r or R
    vx, vy = C[0] - P[0], C[1] - P[1]
    dd = math.hypot(vx, vy); ux, uy = vx / dd, vy / dd
    qx, qy = xx - P[0], yy - P[1]
    al = qx * ux + qy * uy; pe = -qx * uy + qy * ux
    tb = r / math.sqrt(dd * dd - r * r)
    e = np.clip((al * tb - np.abs(pe)) / (2 + al * 0.05), 0, 1)
    dc = np.hypot(xx - C[0], yy - C[1])
    stop = dd - r * r / dd
    m = e * ss((dc - (r - 14)) / 26) * ss((stop + 6 - al) / 12) * ss(al / 8)
    core = np.exp(-(pe / (al * tb * 0.45 + 0.1)) ** 2)
    return m * (0.20 + 0.16 * core + 0.10 * al / dd)


def gel(P):
    """Sport: the pools take on the red-magenta gel (as the shader), P BGR float."""
    dp = np.minimum(np.hypot(xx - CL[0], yy - CL[1]), np.hypot(xx - CR[0], yy - CR[1]))
    pw = (ss((R + 30 - dp) / 40.0) * 0.32 + np.exp(-np.clip(dp - R, 0, None) / 30.0) * 0.12)[..., None]
    tint = P * np.array([1.05, 0.55, 1.15]) + np.array([0.08, 0.0, 0.12]) * 255
    return P * (1 - pw) + tint * pw


def bake_screen(rest, tag):
    P = rest.astype(np.float32)
    a = np.clip(beam_alpha((400, 200), CL) + beam_alpha((1480, 200), CR), 0, 0.85)[..., None]
    P = P * (1 - a) + BEAM[::-1] * a
    if tag == 'sport': P = gel(P)
    rgb = np.clip(P[..., ::-1], 0, 255).astype(np.uint8)
    im = Image.fromarray(rgb).resize((1600, round(H * SCR_K)), Image.LANCZOS).crop((0, SCR_DY, 1600, SCR_DY + 520))
    Y, Cb, Cr = ycc(np.asarray(im).astype(np.float32) / 255)
    folder = os.path.join(APP, 'art')
    save_art('dark-screen-%s-y' % tag, 1600, 520, plane(Y, 1600, 520).tobytes(), 'r8', folder)
    Cc = np.zeros((260, 1600), np.uint8)
    Cc[:, :800] = plane(Cb, 800, 260); Cc[:, 800:] = plane(Cr, 800, 260)
    save_art('dark-screen-%s-c' % tag, 1600, 260, Cc.tobytes(), 'r8', folder)
    if PREVIEW: im.save(os.path.join(PREVIEW, 'dark-screen-%s.png' % tag))


SCREEN_FONTS = [('dm_c_speed', 76, DIG + '-'), ('dm_c_rpm', 26, DIG + '-'), ('dm_c_gear', 84, DIG + 'PRND-'),
                ('dm_c_val', 17, DIG + '-%°CF/ '), ('dm_c_label', 16, ' ' + AZ + '/-+')]
HUD_FONTS = [('dm_h_speed', 50, DIG + '-'), ('dm_h_gear', 44, DIG + 'PRND-'), ('dm_h_label', 14, ' ' + AZ + '/-'), ('dm_h_rpm', 26, DIG + '-')]


def preview(panel, coat, heli, bolts):
    """The panel as the shader draws it at rest (for the previews and the README): the coat, the helicopters and their
    beams laid on."""
    P = panel.astype(np.float32)
    bx, by, bw, bh = COAT
    P[by:by + bh, bx:bx + bw] = over(P[by:by + bh, bx:bx + bw], coat[..., :3], coat[..., 3])
    for mirror, L_ in ((True, (400, 200)), (False, (1480, 200))):
        hh = heli[:, ::-1] if mirror else heli
        lx = HELI_W - 1 - 88 if mirror else 88
        x0, y0 = L_[0] - lx, L_[1] - 88
        P[y0:y0 + HELI_H, x0:x0 + HELI_W] = over(P[y0:y0 + HELI_H, x0:x0 + HELI_W], hh[..., :3], hh[..., 3] / 255)
    return np.clip(P, 0, 255).astype(np.uint8)


if __name__ == '__main__':
    if PREVIEW: os.makedirs(PREVIEW, exist_ok=True)
    src = cv2.imread(os.path.join(SRC, 'darkman.jpg'))
    lifted, rain = lift_helicopters(src)
    bg = neon(extend(lifted, rain)).astype(np.float32)
    cm = coat_mask(bg.astype(np.uint8))
    coat, bg = lift_coat(bg, cm)
    bolts = {k: lift_bolt(bg, b) for k, b in BOLTS.items()}
    lights = light_map(bg, cm)
    for C in (CL, CR): bg = pool(bg, C)
    for C in (CL, CR): bg = ring_shadow(bg, C)
    bg = strip_shadow(bg, FUEL_BAR); bg = strip_shadow(bg, OIL_BAR)
    bg = icon(bg, 'fuel', 20, CL[0] - 82, CL[1] + 100 - 16)
    bg = icon(bg, 'oil', 18, CR[0] - 82, CR[1] + 100 - 15)
    panel = np.clip(bg, 0, 255).astype(np.uint8)
    heli = helicopter(src)
    bake_sky(panel, lights, coat, heli, bolts)
    sheet = Sheet(os.path.join(SRC, 'font-sheet.png'))
    for name, cap, chars in FONTS:
        bake_font(sheet, name, cap, chars)
    for name, cap, chars in HUD_FONTS:
        bake_font(sheet, name, cap, chars, folder=os.path.join(APP, 'hudw', 'fonts'))
    bake_card(sheet, False); bake_card(sheet, True)
    for name, cap, chars in SCREEN_FONTS:
        bake_font(sheet, name, cap, chars, folder=os.path.join(APP, 'art'))
    rest = preview(panel, coat, heli, bolts)
    bake_screen(rest, 'comfort'); bake_screen(rest, 'sport')
    if PREVIEW:
        cv2.imwrite(os.path.join(PREVIEW, 'dark-panel.png'), panel)
        cv2.imwrite(os.path.join(PREVIEW, 'dark-rest.png'), rest)
