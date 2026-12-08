#!/usr/bin/env python3
"""Bake the City cluster's art and fonts (shared/citydash.js draws them):

  apps/custom_allinone/hud/art/city-sky.json  R8 1920 x 1678: the panel picture's brightness (1920 x 660), its colour
                                              (Cb | Cr, 960 x 330 each), the cape box (378 x 408): its brightness, its
                                              alpha, its Cb and Cr (half size), side by side from row 990, and from row 1398
                                              the room lights that switch on and off (panel rows 380..659: a window id a pixel)
  apps/custom_allinone/hud/fonts/ct_*.json    the font traced from the owner's font sheet (art-src/city/glyphs.json:
                                              polygons, cap height 1), single-tone
  apps/custom_allinone/art/city-screen-y/-c   the centre screen's picture (shared/city_screen.js): the panel picture with the
                                              skyscrapers at 1600 wide, brightness 1600 x 520 and colour (Cb | Cr, 800 x 260)
  apps/custom_allinone/art/ct_c_*.json        the screen's sizes of the font
  apps/custom_allinone/hudw/art/city-signal(-sport).json  the HUD's emblem (RGBA 100 x 100): the light in the owner's
                                              picture cut out round its ring with a glow (Sport: a brighter glow and rays)
  apps/custom_allinone/hudw/fonts/ct_h_*.json the HUD's sizes of the font

The picture is the owner's (art-src/city/city.png, 1920 x 1028), scaled 0.78 and set right so the caped figure stands
clear of the middle; the sky and a far skyline carry it out to the left edge, and two skyscrapers are painted in as the
gauges: speed and fuel on the left one, rpm and oil on the building the figure stands on (as the owner's idv7lol theme
"City" did, Dec 8 2026). Under the moving part of the cape the picture is filled in, so the cape can swing off it.

    python3 tools/bake_city_art.py            # needs Pillow, numpy, scipy, opencv (cv2)
    CITY_PREVIEW=/tmp/city python3 tools/bake_city_art.py     # also saves the full-size pictures there, to look at

Format as tools/bake_bs_art.py: {w, h, z, fmt: "r8"}, z the base64 of the zlib-deflated pixels.
"""
import base64, json, os, random, sys, zlib
import numpy as np, cv2
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage as ndi

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, 'city_art'))
from tfont import TFont                                   # noqa: E402

SRC = os.path.join(HERE, '..', 'art-src', 'city')
HUD = os.path.join(HERE, '..', 'apps', 'custom_allinone', 'hud')
APP = os.path.join(HERE, '..', 'apps', 'custom_allinone')
PREVIEW = os.environ.get('CITY_PREVIEW')

W, H, LH = 1920, 720, 660            # paint the whole panel, keep the part above the bottom strip
S, OX, OY = 0.78, 440, -50           # the owner's picture -> panel px
CAPE = (1316, 203, 378, 408)         # shared/citydash.js CAPE
TOWER2 = [(1600, 500, 1694, 660), (1614, 476, 1680, 500), (1632, 456, 1662, 476), (1640, 420, 1654, 456)]   # citydash TOWER2
AX_FULL = 1600                       # the shoulders in the picture's px: nothing right of them moves
AT_H = 1678                          # shared/citydash.js AT_H
rng = random.Random(7)

orig = Image.open(os.path.join(SRC, 'city.png')).convert('RGB')
FW, FH = orig.size
TF = TFont(os.path.join(SRC, 'glyphs.json'))


def to_panel(x, y): return (S * x + OX, S * y + OY)


def save_art(name, w, h, buf, fmt=None, folder=None):
    d = {'w': w, 'h': h, 'z': base64.b64encode(zlib.compress(bytes(buf), 9)).decode('ascii')}
    if fmt: d['fmt'] = fmt
    p = os.path.join(folder or os.path.join(HUD, 'art'), name + '.json')
    with open(p, 'w') as f:
        json.dump(d, f, separators=(',', ':'))
    print('wrote art/%s.json %dx%d %s %d KB' % (name, w, h, fmt or 'rgba', os.path.getsize(p) // 1024))


# ------------------------------------------------------------------------------------------------- the cape's outline
def cape_mask():
    """The cape, figure and rooftop in the picture's px (255 inside): a dark seed grown with GrabCut."""
    im = cv2.cvtColor(np.array(orig), cv2.COLOR_RGB2BGR)
    x0, y0, x1, y1 = 1120, 330, 1760, 820
    r = im[y0:y1, x0:x1].copy()
    lum = r.astype(int).mean(2)
    lab, _ = ndi.label(ndi.binary_opening(lum < 18, iterations=1))
    c = lab == lab[600 - y0, 1450 - x0]
    c = ndi.binary_fill_holes(ndi.binary_closing(c, iterations=4))
    gm = np.full(lum.shape, cv2.GC_PR_BGD, np.uint8)
    gm[lum < 40] = cv2.GC_PR_FGD
    gm[ndi.binary_erosion(c, iterations=6)] = cv2.GC_FGD
    gm[lum > 45] = cv2.GC_PR_BGD
    gm[:40, :440] = cv2.GC_BGD
    gm[:15, :] = cv2.GC_BGD
    cv2.setRNGSeed(1)
    cv2.grabCut(r, gm, None, np.zeros((1, 65)), np.zeros((1, 65)), 6, cv2.GC_INIT_WITH_MASK)
    m = (gm == cv2.GC_FGD) | (gm == cv2.GC_PR_FGD)
    lab, _ = ndi.label(m)
    m = ndi.binary_fill_holes(lab == lab[600 - y0, 1450 - x0])
    full = np.zeros((FH, FW), np.uint8)
    full[y0:y1, x0:x1] = m * 255
    return full


# ------------------------------------------------------------------------------------------------- the panel picture
def sky_and_skyline():
    canvas = np.zeros((H, W, 3), np.float32)
    o = np.asarray(orig).astype(np.float32)
    for y in range(H):                                    # the far-left sky of the picture, row by row
        fy = int(np.clip((y - OY) / S, 0, FH - 1))
        col = o[min(fy, 330), 2:14].mean(0)
        if fy > 330:
            t = min((fy - 330) / 300, 1)
            col = col * (1 - t) + np.array([27, 34, 63]) * t
        canvas[y, :] = col
    img = Image.fromarray(canvas.clip(0, 255).astype(np.uint8))
    d = ImageDraw.Draw(img)
    far, mid, near = (30, 42, 78), (22, 31, 58), (6, 8, 14)
    x = -10
    while x < 480:                                        # a far skyline where the picture runs out
        w = rng.randint(34, 70); top = rng.randint(250, 360)
        d.rectangle([x, top, x + w, H], fill=far)
        if rng.random() < .4: d.rectangle([x + w // 2 - 3, top - rng.randint(20, 50), x + w // 2 + 3, top], fill=far)
        x += w + rng.randint(-6, 4)
    x = -20
    while x < 480:
        w = rng.randint(40, 80); top = rng.randint(360, 450)
        d.rectangle([x, top, x + w, H], fill=mid)
        for wy in range(top + 14, 600, 22):
            for wx in range(x + 8, x + w - 8, 14):
                if rng.random() < .05: d.rectangle([wx, wy, wx + 5, wy + 7], fill=(196, 176, 98))
        x += w + rng.randint(-4, 6)
    x = -10
    while x < 480:
        w = rng.randint(50, 110); top = rng.randint(470, 540)
        d.rectangle([x, top, x + w, H], fill=near)
        for wy in range(top + 18, 640, 26):
            for wx in range(x + 10, x + w - 10, 18):
                if rng.random() < .07: d.rectangle([wx, wy, wx + 7, wy + 9], fill=(214, 186, 96))
        x += w + rng.randint(0, 8)
    img = img.filter(ImageFilter.GaussianBlur(0.6))
    sw, sh = round(FW * S), round(FH * S)
    ramp = np.ones((sh, sw), np.float32)
    ramp[:, :60] = np.linspace(0, 1, 60)[None, :]
    img.paste(orig.resize((sw, sh), Image.LANCZOS), (OX, OY), Image.fromarray((ramp * 255).astype(np.uint8)))
    arr = np.asarray(img).astype(np.float32) + np.random.default_rng(3).normal(0, 1.6, (H, W, 3))
    return Image.fromarray(arr.clip(0, 255).astype(np.uint8))


WIN_OFF, WIN_OFF_HI = (24, 31, 50), (34, 44, 70)
LABEL = (200, 168, 90)


def seg_slots(x, y, w, h, n, gap):
    sh = (h - (n - 1) * gap) / n
    return [(x, y + i * (sh + gap), x + w, y + i * (sh + gap) + sh) for i in range(n)]


def paint_windows(dr, x, y, w, h, n, gap):
    for (a, b, c, e) in seg_slots(x, y, w, h, n, gap):
        dr.rectangle([a, b, c, e], fill=WIN_OFF)
        dr.line([a, b, c, b], fill=WIN_OFF_HI)


def vgrad(dr, box, top, bot):
    x0, y0, x1, y1 = box
    for yy in range(int(y0), int(y1) + 1):
        t = (yy - y0) / max(1, y1 - y0)
        dr.line([x0, yy, x1, yy], fill=tuple(int(top[i] * (1 - t) + bot[i] * t) for i in range(3)))


def fuel_icon(dr, x, y, s, col):
    dr.rectangle([x, y + s * .15, x + s * .55, y + s], fill=col)
    dr.rectangle([x + s * .1, y + s * .25, x + s * .45, y + s * .45], fill=(12, 14, 22))
    dr.line([x + s * .55, y + s * .35, x + s * .8, y + s * .5, x + s * .8, y + s * .85], fill=col, width=max(2, int(s * .08)))


def oil_icon(dr, x, y, s, col):
    dr.polygon([(x, y + s * .55), (x + s * .2, y + s * .35), (x + s * .75, y + s * .35), (x + s, y + s * .2),
                (x + s * .85, y + s * .55), (x + s * .75, y + s * .8), (x, y + s * .8)], fill=col)
    dr.ellipse([x + s * .88, y + s * .62, x + s, y + s * .8], fill=col)


def column(dr, x, y, w, h, n, gap, cols=1, col_gap=0):
    cw = (w - (cols - 1) * col_gap) / cols
    for i in range(cols):
        cx = x + i * (cw + col_gap)
        dr.rectangle([cx - 4, y - 4, cx + cw + 4, y + h + 4], fill=(10, 13, 22))
        paint_windows(dr, cx, y, cw, h, n, gap)


def towers(img):
    # the left skyscraper: speed (sign + three window columns) and fuel (a column on its pilaster, a plaque at its foot)
    t = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    td = ImageDraw.Draw(t)
    BODY_T, BODY_B, RIM = (20, 27, 48), (8, 10, 18), (58, 78, 130)
    vgrad(td, (160, 238, 490, H), BODY_T, BODY_B)
    vgrad(td, (192, 196, 458, 238), (24, 32, 56), BODY_T)
    vgrad(td, (232, 158, 418, 196), (28, 37, 64), (24, 32, 56))
    vgrad(td, (282, 122, 368, 158), (32, 42, 72), (28, 37, 64))
    td.polygon([(312, 122), (338, 122), (325, 64)], fill=(36, 47, 80))
    td.line([(325, 64), (325, 40)], fill=(90, 110, 160), width=2)
    td.ellipse([321, 36, 329, 44], fill=(255, 70, 60))
    for (x1, y0, y1) in [(490, 238, H), (458, 196, 238), (418, 158, 196), (368, 122, 158)]:
        td.line([(x1 - 1, y0), (x1 - 1, y1)], fill=RIM, width=3)
    for rx in (172, 208, 442, 478):
        td.line([(rx, 252), (rx, H)], fill=(30, 40, 68), width=2)
    for rx in (246, 404):
        td.line([(rx, 166), (rx, 196)], fill=(40, 52, 88), width=2)
    for i, yy in enumerate((238, 196, 158)):
        td.line([(160 + i * 34, yy), (490 - i * 34, yy)], fill=(48, 62, 102), width=2)
    for fx in range(296, 360, 12):
        td.line([(fx, 128), (fx, 156)], fill=(48, 62, 100), width=2)
    P = (198, 250, 452, 346)
    td.rounded_rectangle(P, 8, fill=(6, 8, 14), outline=(120, 96, 40), width=3)
    td.rounded_rectangle((P[0] + 6, P[1] + 6, P[2] - 6, P[3] - 6), 5, outline=(40, 34, 20), width=1)
    column(td, 236, 364, 178, 226, 16, 5, 3, 23)
    column(td, 184, 364, 14, 226, 10, 4)
    BP = (214, 600, 436, 638)
    td.rounded_rectangle(BP, 6, fill=(6, 8, 14), outline=(90, 74, 34), width=2)
    fuel_icon(td, BP[0] + 12, BP[1] + 7, 24, LABEL)
    img = Image.alpha_composite(img.convert('RGBA'), t)

    # the right one: the building the figure stands on, a new facade under its roof ledge
    f = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    fd = ImageDraw.Draw(f)
    rx0, ry0 = to_panel(1570, 560); rx1, ry1 = to_panel(1920, 485)
    FX0, FX1 = 1706, 1920
    vgrad(fd, (FX0, 396, FX1, H), (16, 22, 40), (7, 9, 16))
    for xx in range(FX0, FX1):
        ry = ry0 + (xx - rx0) * (ry1 - ry0) / (rx1 - rx0)
        fd.line([(xx, ry + 6), (xx, 396)], fill=(12, 16, 30))
        fd.point((xx, ry + 7), fill=(44, 58, 98))
    fd.line([(FX0, 396), (FX1, 396)], fill=(46, 60, 100), width=2)
    fd.line([(FX0 + 1, 396), (FX0 + 1, H)], fill=(40, 54, 92), width=2)
    for rx in (1716, 1904):
        fd.line([(rx, 404), (rx, H)], fill=(28, 38, 64), width=2)
    fd.rounded_rectangle((1726, 404, 1896, 466), 7, fill=(6, 8, 14), outline=(120, 96, 40), width=3)
    column(fd, 1748, 478, 134, 120, 16, 3, 3, 13)
    column(fd, 1725, 478, 12, 120, 10, 3)
    OP = (1726, 606, 1896, 640)
    fd.rounded_rectangle(OP, 6, fill=(6, 8, 14), outline=(90, 74, 34), width=2)
    oil_icon(fd, OP[0] + 10, OP[1] + 5, 26, LABEL)
    img = Image.alpha_composite(img, f)

    # the small gear skyscraper in front of the cape's foot: a sign for the gear (D, the gear number in Sport), lit windows
    g = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    gd = ImageDraw.Draw(g)
    (bx0, by0, bx1, _), (sx0, sy0, sx1, _), (cx0, cy0, cx1, _), (px0, py0, px1, py1) = TOWER2
    vgrad(gd, (bx0, by0, bx1, H), (22, 29, 52), (8, 10, 18))
    vgrad(gd, (sx0, sy0, sx1, by0), (26, 34, 60), (22, 29, 52))
    vgrad(gd, (cx0, cy0, cx1, sy0), (30, 40, 70), (26, 34, 60))
    gd.polygon([(px0, py1), (px1, py1), ((px0 + px1) / 2, py0)], fill=(36, 47, 80))
    gd.ellipse([(px0 + px1) / 2 - 3, py0 - 3, (px0 + px1) / 2 + 3, py0 + 3], fill=(255, 70, 60))
    for (x1, y0, y1) in [(bx1, by0, H), (sx1, sy0, by0), (cx1, cy0, sy0)]:
        gd.line([(x1 - 1, y0), (x1 - 1, y1)], fill=RIM, width=2)
    gd.line([(bx0, by0), (bx1, by0)], fill=(48, 62, 102), width=2)
    gd.line([(sx0, sy0), (sx1, sy0)], fill=(48, 62, 102), width=2)
    for rx in (bx0 + 6, bx1 - 7):
        gd.line([(rx, by0 + 6), (rx, H)], fill=(30, 40, 68), width=2)
    GP = (1610, 510, 1684, 578)                                  # citydash PANEL.gear
    gd.rounded_rectangle(GP, 6, fill=(6, 8, 14), outline=(120, 96, 40), width=3)
    for wy in range(604, 652, 14):                               # a few windows under the sign, some lit
        for k, wx in enumerate((1616, 1636, 1656, 1676)):
            lit = (wy // 14 + k * 3) % 4 == 0
            gd.rectangle([wx - 4, wy, wx + 6, wy + 8], fill=(214, 186, 96) if lit else WIN_OFF)
    return Image.alpha_composite(img, g).convert('RGB')


# ------------------------------------------------------------------------------------------------- the room lights
WIN_Y0, WIN_Y1 = 380, 660            # the band of the panel the switching windows sit in (atlas rows 1398..)


def window_ids(bg):
    """The windows that switch on and off (shared/citydash.js): each one's pixels hold its id (1..255), 0 elsewhere. The
    picture's own lit windows (so they go dark now and then too) and new ones on the dark buildings in front, never on the
    skyscrapers, the cape or the light's beam."""
    a = np.asarray(bg).astype(np.float32) / 255
    lum = a.mean(2)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    keep = np.ones((H, W), bool)
    keep[:, 150:500] = False; keep[:, 1590:] = False; keep[200:615, 1300:1700] = False
    keep[:WIN_Y0] = False
    keep[:480, 480:820] = False                              # the beam
    rng2 = np.random.default_rng(5)
    ids = [int(i) for i in rng2.permutation(np.arange(1, 256))]
    out = np.zeros((H, W), np.uint8)
    k = 0
    lab, _ = ndi.label((r > 0.45) & (g > 0.38) & (b < 0.45) & (r - b > 0.15) & keep)
    for ys, xs in ndi.find_objects(lab):
        area = (ys.stop - ys.start) * (xs.stop - xs.start)
        if area < 6 or area > 150: continue
        out[max(0, ys.start - 1):ys.stop + 1, max(0, xs.start - 1):xs.stop + 1] = ids[k % 255]; k += 1
    dark = (lum < 0.075) & keep
    for y in range(430, 640, 22):
        for x in range(0, 1600, 17):
            x0 = x + int(rng2.integers(0, 4)); y0 = y + int(rng2.integers(0, 3))
            if dark[y0 - 4:y0 + 14, max(0, x0 - 4):x0 + 10].all() and rng2.random() < 0.45:
                out[y0:y0 + 9, x0:x0 + 6] = ids[k % 255]; k += 1
    print('room lights: %d windows' % k)
    return out[WIN_Y0:WIN_Y1]


# ------------------------------------------------------------------------------------------------- the atlas
def ycc(rgb):
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    return (0.299 * r + 0.587 * g + 0.114 * b, 0.5 - 0.168736 * r - 0.331264 * g + 0.5 * b, 0.5 + 0.5 * r - 0.418688 * g - 0.081312 * b)


def plane(a, w, h):
    return np.asarray(Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8), 'L').resize((w, h), Image.LANCZOS))


def bake_sky(bg):
    sw, sh = round(FW * S), round(FH * S)
    cm = np.asarray(Image.fromarray(cape_mask()).resize((sw, sh), Image.LANCZOS)).astype(np.float32) / 255
    cmask = np.zeros((H, W), np.float32)
    top = -OY
    cmask[0:min(H, sh - top), OX:W] = cm[top:top + H, :W - OX]
    ax = S * AX_FULL + OX
    xx = np.arange(W, dtype=np.float32)[None, :].repeat(H, 0)
    wgt = np.clip((ax - xx) / (S * 470), 0, 1) ** 1.4 * np.clip((ax - xx) / 40, 0, 1)
    tower = np.zeros((H, W), bool)                          # the gear tower stands in front of the cape: never part of it
    for (x0, y0, x1, y1) in TOWER2:
        tower[y0:y1 + 1, x0:x1 + 1] = True
    cmask[tower] = 0
    moving = (cmask > 0.5) & (wgt > 0.01)
    bg_np = np.asarray(bg).copy()
    inp = ndi.binary_dilation(moving, iterations=3).astype(np.uint8) * 255
    plate = cv2.inpaint(bg_np, inp, 9, cv2.INPAINT_TELEA)
    plate = np.where(inp[..., None] > 0, cv2.GaussianBlur(plate, (0, 0), 1.2), plate).astype(np.uint8)
    plate[tower] = bg_np[tower]
    cx, cy, cw, ch = CAPE
    alpha = ndi.gaussian_filter(cmask, 0.7)[cy:cy + ch, cx:cx + cw]
    capebox = bg_np[cy:cy + ch, cx:cx + cw].astype(np.float32) / 255

    A = np.zeros((AT_H, W), np.uint8)
    y, cb, cr = ycc(plate[:LH].astype(np.float32) / 255)
    A[0:LH] = plane(y, W, LH)
    A[LH:LH + 330, 0:960] = plane(cb, 960, 330)
    A[LH:LH + 330, 960:1920] = plane(cr, 960, 330)
    y, cb, cr = ycc(capebox)
    r0 = 990
    A[r0:r0 + ch, 0:cw] = plane(y, cw, ch)
    A[r0:r0 + ch, cw:2 * cw] = plane(alpha, cw, ch)
    A[r0:r0 + ch // 2, 2 * cw:2 * cw + cw // 2] = plane(cb, cw // 2, ch // 2)
    A[r0:r0 + ch // 2, 2 * cw + cw // 2:3 * cw] = plane(cr, cw // 2, ch // 2)
    A[1398:1398 + WIN_Y1 - WIN_Y0] = window_ids(bg)
    save_art('city-sky', W, AT_H, A.tobytes(), 'r8')
    if PREVIEW:
        Image.fromarray(plate).save(os.path.join(PREVIEW, 'city-plate.png'))
        Image.fromarray(A).save(os.path.join(PREVIEW, 'city-atlas.png'))


# ------------------------------------------------------------------------------------------------- fonts
def bake_font(name, cap, chars, track=0.12, folder=None):
    pad = max(2, int(round(cap * 0.12)))
    cell = cap + 2 * pad
    ims = {}
    for c in chars:
        if c == ' ': continue
        if c == '°':
            g = TF.glyph_image('O', max(4, round(cap * 0.36)), (255, 255, 255, 255))
        else:
            g = TF.glyph_image(c, cap, (255, 255, 255, 255))
        ims[c] = np.asarray(g)[..., 3]
    digit_w = max(ims[c].shape[1] for c in ims if c.isdigit()) if any(c.isdigit() for c in ims) else 0
    gp = int(round(cap * track))
    glyphs, pieces, x, y, Wa = {}, [], 0, 0, 1024
    for c in chars:
        if c == ' ':
            glyphs[' '] = {'x': 0, 'y': 0, 'w': 0, 'h': 0, 'ox': 0, 'advance': int(round(cap * 0.45))}
            continue
        a = ims[c]
        h, w = a.shape
        if x + w > Wa: x, y = 0, y + cell
        col = np.zeros((cell, w), np.uint8)
        col[pad:pad + h] = a                               # every glyph hangs from the cap line (° up there too)
        pieces.append((x, y, col))
        adv = (digit_w if c.isdigit() else w) + gp
        if c == '1': adv = int(round(digit_w * 0.62)) + gp  # the font's 1 is a narrow bar: a narrower cell, or 1300 reads 1 300
        glyphs[c] = {'x': x, 'y': y, 'w': w, 'h': cell, 'ox': (adv - gp - w) // 2 if c.isdigit() else 0, 'advance': adv}
        x += w + 1
    Ha = y + cell
    A = np.zeros((Ha, Wa), np.uint8)
    for px, py, col in pieces:
        A[py:py + cell, px:px + col.shape[1]] = col
    d = {'source': 'art-src/city/glyphs.json (traced from the owner\'s font sheet)', 'size': cap, 'cellHeight': cell,
         'baseline': pad + cap, 'glyphs': glyphs, 'width': Wa, 'height': Ha, 'alpha': base64.b64encode(A.tobytes()).decode('ascii')}
    p = os.path.join(folder or os.path.join(HUD, 'fonts'), name + '.json')
    with open(p, 'w') as f:
        json.dump(d, f, separators=(',', ':'), ensure_ascii=False)
    print('wrote %s cap %d cell %d' % (os.path.relpath(p, APP), cap, cell))


# ------------------------------------------------------------------------------------------------- the centre screen
SCR_K, SCR_DY = 1600 / 1920, 40      # panel px -> screen px: x * K, y * K - DY (shared/city_screen.js)


def bake_screen(panel):
    im = panel.resize((1600, round(H * SCR_K)), Image.LANCZOS).crop((0, SCR_DY, 1600, SCR_DY + 520))
    y, cb, cr = ycc(np.asarray(im).astype(np.float32) / 255)
    folder = os.path.join(APP, 'art')
    save_art('city-screen-y', 1600, 520, plane(y, 1600, 520).tobytes(), 'r8', folder)
    C = np.zeros((260, 1600), np.uint8)
    C[:, :800] = plane(cb, 800, 260); C[:, 800:] = plane(cr, 800, 260)
    save_art('city-screen-c', 1600, 260, C.tobytes(), 'r8', folder)
    if PREVIEW: im.save(os.path.join(PREVIEW, 'city-screen.png'))


# ------------------------------------------------------------------------------------------------- the HUD's emblem
SIG_C, SIG_R = (452, 298), 85         # the light's emblem in the owner's picture (px), its ring's outer radius


def bake_signal(sport, size=100):
    """The emblem cut out round its ring, scaled so the ring is 0.8 of the box, with a warm glow round it."""
    R = size * 0.40
    k = SIG_R / R                                           # picture px per box px
    xs = (np.arange(size) + 0.5 - size / 2) * k + SIG_C[0]
    ys = (np.arange(size) + 0.5 - size / 2) * k + SIG_C[1]
    src = np.asarray(orig).astype(np.float32) / 255
    mx, my = np.meshgrid(xs, ys)
    pic = np.stack([cv2.remap(src[..., i], mx.astype(np.float32), my.astype(np.float32), cv2.INTER_LINEAR) for i in range(3)], -1)
    yy, xx = np.mgrid[0:size, 0:size] + 0.5
    r = np.hypot(xx - size / 2, yy - size / 2)
    disc = np.clip(R + 0.5 - r, 0, 1)
    lum = pic.mean(2, keepdims=True)
    pic = np.where(lum > 0.5, np.minimum(1, pic * 1.1), pic * 0.55)         # the white ring and bats bright, the inside darker
    out = np.clip(r - R, 0, None)
    if sport:
        ang = np.arctan2(yy - size / 2, xx - size / 2)
        glow = 0.95 * np.exp(-out / (0.16 * R)) + 0.35 * np.exp(-out / (0.5 * R))
        glow += 0.45 * (0.5 + 0.5 * np.cos(ang * 9)) ** 6 * np.exp(-out / (0.7 * R))
    else:
        glow = 0.6 * np.exp(-out / (0.12 * R))
    glow = np.clip(glow, 0, 1) * (r > R - 1) * np.clip((size / 2 - r) / 6, 0, 1)
    warm = np.array([1.0, 0.93, 0.70])
    a = np.maximum(disc, glow)
    rgb = (pic * disc[..., None] + warm * glow[..., None] * (1 - disc[..., None])) / np.maximum(a, 1e-4)[..., None]
    rgba = np.dstack([np.clip(rgb, 0, 1), a])
    save_art('city-signal' + ('-sport' if sport else ''), size, size, (rgba * 255 + 0.5).astype(np.uint8).tobytes(),
             None, os.path.join(APP, 'hudw', 'art'))
    if PREVIEW: Image.fromarray((rgba * 255).astype(np.uint8), 'RGBA').save(os.path.join(PREVIEW, 'city-signal%s.png' % ('-sport' if sport else '')))


DIG = '0123456789'
AZ = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
FONTS = [('ct_speed', 44, DIG + '-'), ('ct_rpm', 26, DIG + '-'), ('ct_val', 20, DIG + '-%°CF'),
         ('ct_label', 12, ' ' + AZ + '/'), ('ct_gear', 48, DIG + 'PRND-')]
SCREEN_FONTS = [('ct_c_speed', 42, DIG + '-'), ('ct_c_rpm', 18, DIG + '-'), ('ct_c_gear', 40, DIG + 'PRND-'),
                ('ct_c_val', 18, DIG + '-%°CF/ '), ('ct_c_label', 14, ' ' + AZ + '/-')]
HUD_FONTS = [('ct_h_speed', 44, DIG + '-'), ('ct_h_gear', 44, DIG + 'PRND-'), ('ct_h_label', 12, ' ' + AZ + '/-'), ('ct_h_rpm', 24, DIG + '-')]

if __name__ == '__main__':
    bg = towers(sky_and_skyline())
    if PREVIEW:
        os.makedirs(PREVIEW, exist_ok=True)
        bg.save(os.path.join(PREVIEW, 'city-panel.png'))
    bake_sky(bg)
    bake_screen(bg)
    os.makedirs(os.path.join(APP, 'hudw', 'art'), exist_ok=True)
    bake_signal(False); bake_signal(True)
    for name, cap, chars in FONTS:
        bake_font(name, cap, chars)
    for name, cap, chars in SCREEN_FONTS:
        bake_font(name, cap, chars, folder=os.path.join(APP, 'art'))
    for name, cap, chars in HUD_FONTS:
        bake_font(name, cap, chars, folder=os.path.join(APP, 'hudw', 'fonts'))
