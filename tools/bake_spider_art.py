#!/usr/bin/env python3
"""Bake the SpiderMan cluster's art and fonts (shared/spiderdash.js draws them), from the owner's idv7lol theme "Swing Man"
(Dec 9 2026): the owner's sunset-city picture with the swinging man in the middle, carried out to the whole panel, and four
skyscrapers painted in as the gauges (speed, fuel with the gear sign on its roof, oil, rpm).

  apps/custom_allinone/hud/art/spider-sky.json   R8 1920 x 1650 (shared/spiderdash.js AT_H):
        rows 0..659      the panel by day, its brightness (the man and his webs lifted off, the sky filled in)
        rows 660..989    its colour, Cb | Cr at half size
        rows 990..1649   the night lights, a byte a pixel: 1..63 a window lit or dark for the night (by its id), 64..127
                         one window each that switches now and then (citydash FLIP), 128..255 a star (its brightness)
  apps/custom_allinone/hud/art/spider-fig.json   R8 1920 x 276 (spiderdash FIG_H): the moving parts, the man (brightness,
                         alpha, his short web line's alpha; Cb, Cr and his glow at half size), the long web line's alpha
                         (at x 1480) and its glow (quarter size)
  apps/custom_allinone/hud/fonts/sp_*.json       the font traced from the owner's font sheet (tools/spider_art/bfont.py)
  apps/custom_allinone/art/spider-screen-*.json  the centre screen's pictures (shared/spider_screen.js), day and night,
                                                 1600 x 520 (brightness) + 1600 x 260 (Cb | Cr)
  apps/custom_allinone/art/sp_c_*.json           the screen's sizes of the font
  apps/custom_allinone/hudw/art/spider-logo(-sport).json  the HUD's emblem: the owner's spider logo (art-src/spider/logo.jpg)
                                                 lit LED amber (RGBA 96 x 112; Sport: moonlit white-blue, a cool glow)
  apps/custom_allinone/hudw/fonts/sp_h_*.json    the HUD's sizes of the font

    python3 tools/bake_spider_art.py            # needs Pillow, numpy, scipy, opencv (cv2)
    SPIDER_PREVIEW=/tmp/spider python3 tools/bake_spider_art.py     # also saves the full-size pictures there

Format as tools/bake_city_art.py: {w, h, z, fmt: "r8"}, z the base64 of the zlib-deflated pixels.
"""
import base64, json, math, os, sys, zlib
import numpy as np, cv2
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, 'spider_art'))
from cutout import cutout                                  # noqa: E402
from panel import day_panel                                # noqa: E402
from bfont import BFont                                    # noqa: E402
from layout import S, IMG_X, IMG_W, SUN, C                 # noqa: E402

SRC = os.path.join(HERE, '..', 'art-src', 'spider')
APP = os.path.join(HERE, '..', 'apps', 'custom_allinone')
HUD = os.path.join(APP, 'hud')
PREVIEW = os.environ.get('SPIDER_PREVIEW')
W, H, LH = 1920, 720, 660
AT_H, LROW, FIG_H = 1650, 990, 276                         # shared/spiderdash.js
MAN = (840, 150, 370, 180)                                 # spiderdash MAN: the man's box on the panel
WEB = (580, 352, 422, 276)                                 # spiderdash WEB: the long web line's box
TF = BFont()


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


def to_panel(layer):
    """A picture-size RGBA layer (cutout) scaled and placed on the 1920 x 720 panel, float 0..1."""
    im = Image.fromarray(layer).convert('RGBA').resize((IMG_W, H), Image.LANCZOS)
    full = np.zeros((H, W, 4), np.float32)
    full[:, IMG_X:IMG_X + IMG_W] = np.asarray(im).astype(np.float32) / 255
    return full


# ------------------------------------------------------------------------------------------------- the night lights
def light_map(day, pan):
    """1920 x 660 bytes: window ids 1..127 (the extension's windows and small dark cells in the picture's buildings), stars
    128..255 in the sky."""
    rng = np.random.default_rng(3)
    L = np.zeros((LH, W), np.uint8)
    wins = [w for w in pan['windows'] if w[3] < LH]
    # 64 of the extension's windows (spread over both sides, big enough to see) switch now and then: ids 64..127, one
    # window each; every other window and the picture's cells: ids 1..63, lit or dark for the night
    big = [i for i, w in enumerate(wins) if (w[2] - w[0]) >= 4 and (w[3] - w[1]) >= 5]
    pick = set(rng.choice(big, size=min(64, len(big)), replace=False).tolist())
    k = 64
    for i, (x0, y0, x1, y1) in enumerate(wins):
        if i in pick: v, k = k, k + 1
        else: v = int(rng.integers(1, 64))
        L[int(round(y0)):int(round(y1)), int(round(x0)):int(round(x1))] = v
    pic = day[:, IMG_X:IMG_X + IMG_W].astype(np.float32).mean(2)
    loc = cv2.blur(pic, (7, 7))
    allow = np.zeros((H, IMG_W), bool)
    allow[372:540] = True
    for (ax0, ay0, ax1, ay1) in [(712, 332, 792, 646), (1074, 498, 1204, 646), (671, 456, 742, 646)]:
        allow[ay0:ay1, ax0 - IMG_X:ax1 - IMG_X] = True
    cand = np.argwhere((pic < loc - 14) & allow)
    rng.shuffle(cand)
    used = np.zeros((H, IMG_W), bool)
    n = 0
    for (y, x) in cand[:9000]:
        if used[max(0, y - 6):y + 7, max(0, x - 6):x + 7].any() or y >= LH - 3: continue
        used[y, x] = True
        s = 1 if (y - 372) / 260 < .35 else 2
        if rng.random() < .62:
            L[y:y + s + 1, IMG_X + x:IMG_X + x + s + 1] = rng.integers(1, 64); n += 1
    # stars: in the sky only, clear of the moon and the clouds
    sky = ~pan['nonsky'][:LH]
    sky[:, IMG_X:IMG_X + IMG_W] = False
    sky[:330, IMG_X:IMG_X + IMG_W] = True
    sky &= day[:LH].mean(2) < 228
    sky[400:] = False
    for _ in range(460):
        x, y = int(rng.integers(0, W)), int(rng.integers(0, 380))
        if not sky[y, x] or math.hypot(x - SUN[0], y - SUN[1]) < 120: continue
        L[y, x] = int(rng.uniform(150, 255))
    print('night lights: %d windows, %d cells in the picture' % (len(pan['windows']), n))
    return L


def hsh(v):
    return (np.sin(v * 12.9898) * 43758.5453) % 1.0


WARM = np.array([[255, 214, 120], [255, 196, 96], [255, 230, 160], [190, 220, 255]], np.float32) / 255
STOPS = np.array([0, .35, .65, .85, 1.0])
GRADE = np.array([[6, 8, 22], [22, 28, 62], [54, 68, 122], [112, 132, 190], [200, 214, 245]], np.float32) / 255
CRATERS = [(-8, -6, 7, 18), (9, 4, 5, 14), (-2, 12, 4, 12), (12, -10, 3, 10), (-14, 8, 3, 10)]


def night_of(day, lights, t=0.0):
    """The panel at night, as shared/spiderdash.js draws it (for the screen's picture and the previews): the day graded to
    moonlit blue, the moon where the sun was, the windows lit (as before any of them switches), the stars."""
    a = day.astype(np.float32) / 255
    lum = a @ np.array([0.30, 0.55, 0.15], np.float32)
    g = np.stack([np.interp(lum, STOPS, GRADE[:, c]) for c in range(3)], -1)
    n = g * 0.86 + a * 0.14 * np.array([0.55, 0.6, 0.9])
    yy, xx = np.mgrid[0:a.shape[0], 0:a.shape[1]].astype(np.float32)
    tp = np.clip(1 - yy / 380, 0, 1)[..., None]
    n = n * (1 - 0.35 * tp) + np.array([10, 12, 34]) / 255 * 0.35 * tp
    d2 = (xx - SUN[0]) ** 2 + (yy - SUN[1]) ** 2
    n += np.exp(-d2 / (2 * 95 ** 2))[..., None] * 0.215 * np.array([0.65, 0.8, 1.0])
    n += np.exp(-d2 / (2 * 30 ** 2))[..., None] * 0.235 * np.array([0.8, 0.9, 1.0])
    disc = np.clip(27.8 - np.sqrt(d2), 0, 1)
    mc = np.full(n.shape, [0.925, 0.94, 0.98], np.float32)
    for cx, cy, r, k in CRATERS:
        mc -= (np.clip(r + 0.8 - np.hypot(xx - SUN[0] - cx, yy - SUN[1] - cy), 0, 1) * k / 255)[..., None]
    n = n * (1 - disc[..., None]) + mc * disc[..., None]
    rows = min(LH, a.shape[0])
    v = lights[:rows].astype(np.float32)
    idv = np.where((v > 0) & (v < 128), v, 0)
    on = (idv > 0) & np.where(idv > 63.5, hsh(idv) < 0.5, hsh(idv) < 0.45)     # as the shader before any switch
    col = WARM[np.floor(hsh(idv * 3.1) * 4).astype(int).clip(0, 3)] * (0.55 + 0.45 * hsh(idv * 7.7))[..., None]
    sub = n[:rows]
    sub[on] = col[on]
    star = np.where(v >= 128, (v - 128) / 127, 0)
    sub[:] = np.maximum(sub, star[..., None] * np.array([1, 1, 1.05]))
    return (np.clip(n, 0, 1) * 255 + 0.5).astype(np.uint8)


# ------------------------------------------------------------------------------------------------- the atlas
def bake_sky(day, lights, fig, webL, webR):
    A = np.zeros((AT_H, W), np.uint8)
    y, cb, cr = ycc(day[:LH].astype(np.float32) / 255)
    A[0:LH] = plane(y, W, LH)
    A[LH:LH + 330, 0:960] = plane(cb, 960, 330)
    A[LH:LH + 330, 960:1920] = plane(cr, 960, 330)
    A[LROW:LROW + LH] = lights
    save_art('spider-sky', W, AT_H, A.tobytes(), 'r8')
    if PREVIEW: Image.fromarray(A).save(os.path.join(PREVIEW, 'spider-atlas.png'))
    A = np.zeros((FIG_H, W), np.uint8)
    R0 = 0
    # the man: his box on the panel
    mx, my, mw, mh = MAN
    f = fig[my:my + mh, mx:mx + mw]
    wr = webR[my:my + mh, mx:mx + mw, 3]
    y, cb, cr = ycc(f[..., :3])
    al = f[..., 3]
    A[R0:R0 + mh, 0:mw] = plane(y, mw, mh)
    A[R0:R0 + mh, mw:2 * mw] = plane(al, mw, mh)
    A[R0:R0 + mh, 2 * mw:3 * mw] = plane(wr, mw, mh)
    hw, hh = mw // 2, mh // 2
    A[R0:R0 + hh, 3 * mw:3 * mw + hw] = plane(cb, hw, hh)
    A[R0:R0 + hh, 3 * mw + hw:3 * mw + 2 * hw] = plane(cr, hw, hh)
    glow = np.clip(cv2.GaussianBlur(al, (0, 0), 10) * 2.0, 0, 1)
    A[R0 + hh:R0 + 2 * hh, 3 * mw:3 * mw + hw] = plane(glow, hw, hh)
    # the long web line: its alpha at full size, its glow at a quarter
    wx, wy, ww, wh = WEB
    wl = webL[wy:wy + wh, wx:wx + ww, 3]
    A[R0:R0 + wh, 1480:1480 + ww] = plane(wl, ww, wh)
    A[R0 + mh:R0 + mh + wh // 4, 0:ww // 4] = plane(np.clip(cv2.GaussianBlur(wl, (0, 0), 3) * 0.9, 0, 1), ww // 4, wh // 4)
    save_art('spider-fig', W, FIG_H, A.tobytes(), 'r8')


def long_web(webL):
    """The long web line with its piece carried past the picture's edge to building C (behind which it goes)."""
    from PIL import ImageDraw
    wl = webL.copy()
    ext = Image.new('L', (W * 4, H * 4), 0)
    ImageDraw.Draw(ext).line([(x * 4, y * 4) for x, y in [(IMG_X + 16, 583.6), (IMG_X + 2, 583.4), (650, 582.0), (625, 580.4),
                                                         (604, 579.4), (C['x1'] + 1, 579.0)]], fill=235, width=13, joint='curve')
    e = np.asarray(ext.resize((W, H), Image.LANCZOS)).astype(np.float32) / 255
    e[:, IMG_X + 3:] = 0
    wl[..., 3] = np.maximum(wl[..., 3], e)
    wl[:, :C['x1'] + 1, 3] = 0
    wl[..., :3] = 1
    return wl


def over(dst, src):
    a = src[..., 3:4]
    out = dst.copy()
    out[..., :3] = src[..., :3] * a + dst[..., :3] * (1 - a)
    return out


# ------------------------------------------------------------------------------------------------- fonts
def bake_font(name, cap, chars, track=0.12, folder=None):
    """As tools/bake_city_art.py's: a single-tone atlas, every glyph hanging from the cap line, digits in equal cells."""
    pad = max(2, int(round(cap * 0.12)))
    cell = cap + 2 * pad
    ims = {}
    for c in chars:
        if c == ' ': continue
        if c == '°':
            g = TF.glyph_image('O', max(4, round(cap * 0.36)), (255, 255, 255, 255))
        else:
            g = TF.glyph_image(c, cap, (255, 255, 255, 255))
        ims[c] = np.asarray(g)[..., 3][:cap + pad]
    digit_w = max(ims[c].shape[1] for c in ims if c.isdigit()) if any(c.isdigit() for c in ims) else 0
    gp = int(round(cap * track))
    glyphs, pieces, x, y, Wa = {}, [], 0, 0, 1024
    for c in chars:
        if c == ' ':
            glyphs[' '] = {'x': 0, 'y': 0, 'w': 0, 'h': 0, 'ox': 0, 'advance': int(round(cap * 0.3))}
            continue
        a = ims[c]
        h, w = a.shape
        if x + w > Wa: x, y = 0, y + cell
        col = np.zeros((cell, w), np.uint8)
        col[pad:pad + h] = a[:cell - pad]
        pieces.append((x, y, col))
        adv = (digit_w if c.isdigit() else w) + gp
        if c == '1': adv = int(round(digit_w * 0.7)) + gp
        glyphs[c] = {'x': x, 'y': y, 'w': w, 'h': cell, 'ox': (adv - gp - w) // 2 if c.isdigit() else 0, 'advance': adv}
        x += w + 1
    Ha = y + cell
    A = np.zeros((Ha, Wa), np.uint8)
    for px, py, col in pieces:
        A[py:py + cell, px:px + col.shape[1]] = col
    d = {'source': 'art-src/spider/font-sheet.jpg (traced from the owner\'s font sheet)', 'size': cap, 'cellHeight': cell,
         'baseline': pad + cap, 'glyphs': glyphs, 'width': Wa, 'height': Ha, 'alpha': base64.b64encode(A.tobytes()).decode('ascii')}
    p = os.path.join(folder or os.path.join(HUD, 'fonts'), name + '.json')
    with open(p, 'w') as f:
        json.dump(d, f, separators=(',', ':'), ensure_ascii=False)
    print('wrote %s cap %d cell %d' % (os.path.relpath(p, APP), cap, cell))


# ------------------------------------------------------------------------------------------------- the centre screen
SCR_K, SCR_DY = 1600 / 1920, 40      # panel px -> screen px: x * K, y * K - DY (shared/spider_screen.js)


def bake_screen(panel, tag):
    im = Image.fromarray(panel).resize((1600, round(H * SCR_K)), Image.LANCZOS).crop((0, SCR_DY, 1600, SCR_DY + 520))
    y, cb, cr = ycc(np.asarray(im).astype(np.float32) / 255)
    folder = os.path.join(APP, 'art')
    save_art('spider-screen-%s-y' % tag, 1600, 520, plane(y, 1600, 520).tobytes(), 'r8', folder)
    Cc = np.zeros((260, 1600), np.uint8)
    Cc[:, :800] = plane(cb, 800, 260); Cc[:, 800:] = plane(cr, 800, 260)
    save_art('spider-screen-%s-c' % tag, 1600, 260, Cc.tobytes(), 'r8', folder)
    if PREVIEW: im.save(os.path.join(PREVIEW, 'spider-screen-%s.png' % tag))


# ------------------------------------------------------------------------------------------------- the HUD's emblem
def bake_emblem(sport, w=96, h=112):
    """The owner's spider logo (art-src/spider/logo.jpg, black on white) as a lit sign: LED amber with a warm glow in
    Comfort; in Sport moonlit white-blue with a stronger cool glow (as the man on the cluster)."""
    g = np.asarray(Image.open(os.path.join(SRC, 'logo.jpg')).convert('L')).astype(np.float32) / 255
    ink = np.clip((0.75 - g) / 0.5, 0, 1)
    ys, xs = np.where(ink > 0.3)
    ink = ink[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    pad = 0.14
    k = min(w * (1 - 2 * pad) / ink.shape[1], h * (1 - 2 * pad) / ink.shape[0])
    fw, fh = max(1, int(ink.shape[1] * k)), max(1, int(ink.shape[0] * k))
    m = cv2.resize(ink, (fw, fh), interpolation=cv2.INTER_AREA)
    a = np.zeros((h, w), np.float32)
    ox, oy = (w - fw) // 2, (h - fh) // 2
    a[oy:oy + fh, ox:ox + fw] = m
    if sport:
        col, gcol = np.array([0.90, 0.95, 1.0]), np.array([0.62, 0.78, 1.0])
        glow = np.clip(cv2.GaussianBlur(a, (0, 0), 5) * 1.5 + cv2.GaussianBlur(a, (0, 0), 12) * 0.6, 0, 0.85)
    else:
        col, gcol = np.array([1.0, 0.80, 0.39]), np.array([1.0, 0.62, 0.20])
        glow = np.clip(cv2.GaussianBlur(a, (0, 0), 4) * 1.1, 0, 0.6)
    A = np.maximum(a, glow)
    rgb = (col * a[..., None] + gcol * (glow * (1 - a))[..., None]) / np.maximum(A, 1e-4)[..., None]
    rgba = np.dstack([np.clip(rgb, 0, 1), A])
    save_art('spider-logo' + ('-sport' if sport else ''), w, h, (rgba * 255 + 0.5).astype(np.uint8).tobytes(), None,
             os.path.join(APP, 'hudw', 'art'))
    if PREVIEW: Image.fromarray((rgba * 255).astype(np.uint8), 'RGBA').save(os.path.join(PREVIEW, 'spider-logo%s.png' % ('-sport' if sport else '')))


DIG = '0123456789'
AZ = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
FONTS = [('sp_speed', 46, DIG + '-'), ('sp_rpm', 38, DIG + '-'), ('sp_val', 20, DIG + '-%°CF'),
         ('sp_label', 13, ' ' + AZ + '/'), ('sp_gear', 46, DIG + 'PRND-')]
SCREEN_FONTS = [('sp_c_speed', 44, DIG + '-'), ('sp_c_rpm', 30, DIG + '-'), ('sp_c_gear', 40, DIG + 'PRND-'),
                ('sp_c_val', 18, DIG + '-%°CF/ '), ('sp_c_label', 15, ' ' + AZ + '/-')]
HUD_FONTS = [('sp_h_speed', 50, DIG + '-'), ('sp_h_gear', 44, DIG + 'PRND-'), ('sp_h_label', 14, ' ' + AZ + '/-'), ('sp_h_rpm', 26, DIG + '-')]

if __name__ == '__main__':
    if PREVIEW: os.makedirs(PREVIEW, exist_ok=True)
    cut = cutout(os.path.join(SRC, 'swing.png'))
    pan = day_panel(cut['clean'])
    day = pan['day']
    lights = light_map(day, pan)
    fig, webR = to_panel(cut['fig']), to_panel(cut['webR'])
    webL = long_web(to_panel(cut['webL']))
    bake_sky(day, lights, fig, webL, webR)
    # the screen's pictures and the previews: the moving parts laid on, as they rest
    dayf = day.astype(np.float32) / 255
    dayx = np.dstack([dayf, np.ones(dayf.shape[:2])])
    for lay in (webL, webR, fig): dayx = over(dayx, lay)
    nightp = night_of(day, lights, 0.0).astype(np.float32) / 255
    nfig = fig.copy(); nfig[..., :3] = fig[..., :3] * np.array([0.70, 0.78, 1.0]) + 0.06
    nweb = webL.copy(); nweb[..., :3] = np.array([0.80, 0.87, 1.0])
    nwr = webR.copy(); nwr[..., :3] = np.array([0.80, 0.87, 1.0])
    gl = np.clip(cv2.GaussianBlur(fig[..., 3], (0, 0), 10) * 0.9, 0, 0.55)
    nightx = np.dstack([nightp, np.ones(nightp.shape[:2])])
    nightx[..., :3] = nightx[..., :3] * (1 - gl[..., None]) + np.array([0.66, 0.80, 1.0]) * gl[..., None]
    for lay in (nweb, nwr, nfig): nightx = over(nightx, lay)
    dpan = (dayx[..., :3] * 255 + 0.5).astype(np.uint8); npan = (np.clip(nightx[..., :3], 0, 1) * 255 + 0.5).astype(np.uint8)
    if PREVIEW:
        Image.fromarray(dpan).save(os.path.join(PREVIEW, 'spider-day.png'))
        Image.fromarray(npan).save(os.path.join(PREVIEW, 'spider-night.png'))
    bake_screen(dpan, 'day'); bake_screen(npan, 'night')
    os.makedirs(os.path.join(APP, 'hudw', 'art'), exist_ok=True)
    bake_emblem(False); bake_emblem(True)
    for name, cap, chars in FONTS:
        bake_font(name, cap, chars)
    for name, cap, chars in SCREEN_FONTS:
        bake_font(name, cap, chars, folder=os.path.join(APP, 'art'))
    for name, cap, chars in HUD_FONTS:
        bake_font(name, cap, chars, folder=os.path.join(APP, 'hudw', 'fonts'))
