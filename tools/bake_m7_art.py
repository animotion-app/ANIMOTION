#!/usr/bin/env python3
"""
BMW M (ID7) (Dec 26 2026): BMW's own iDrive 7 M cluster, from the owner's photo of his X3 M (IMG_1493): "can't we just copy
the cluster image and you make the rev counter and etc work". The photo, flattened to the panel (tools/m7_extract.py, about
1 px rms by its 19 scale numbers), cleaned of everything that moves or isn't the cluster, is the picture; shared/m7dash.js
draws the needles, their red glow on BMW's dot grid, and the right gauge's labels (oil or battery) over it; the layout the
big speed, its unit, the gear and a plug-in hybrid's words.

    python3 tools/bake_m7_art.py art-src/m7/IMG_1493.jpg

Taken out of the photo: the needles and their red glow (the panels' dot grid copied back from ten grid rows above, the
dials' insides their own shading by distance from the ring), the big speed, its unit and the gear, the map and the X3 M
badge (the middle is black, Waze opens there; BMW's M logo is its trademark, never in the theme), the speed limit sign,
the info "i" and the parking lamp, the camera's blue cast (black outside the dash, neutral grey inside it), and the right
gauge's labels (kept as glyphs: the oil's set; the battery's made from the same digits).

hud/art/m7-sky (R8, 1920 x 1155):
    rows    0..659   the picture's brightness (Y), its darks brought down to BMW's (TONE)
    rows  660..989   960 wide halves at half size: Cb | Cr
    rows  990..1154  x 0..479 at a quarter size: the panels (255) and the dials' insides (128), for the glow; x 620..1099 at a
                     quarter size: the middle where Waze shows (255 all map, soft and darker towards its edges, as BMW's);
                     at half size the right gauge's labels (260 x 220 at panel x 1660, y 450): the oil's at x 490..619, rows
                     990..1099, the battery's at x 1110..1239, rows 1045..1154
hud/fonts m7_speed, m7_gear, m7_unit, m7_word.
"""
import base64, importlib.util, json, os, sys, zlib
import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont
import importlib.util as _ilu
_s = _ilu.spec_from_file_location('chroma_half', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'chroma_half.py')); CH = _ilu.module_from_spec(_s); _s.loader.exec_module(CH)

HERE = os.path.dirname(os.path.abspath(__file__))
HUD = os.path.join(HERE, '..', 'apps', 'custom_allinone', 'hud')
W, H, AT_H = 1920, 660, 1155
TONE = 2.3          # the photo's darks brought down to BMW's (his car, Dec 26: BMW's panels about 3 % grey on the screen; the
                    # night photo had lifted them to 25 %, and shown again they came out light grey)
_s = importlib.util.spec_from_file_location('m7x', os.path.join(HERE, 'm7_extract.py')); X = importlib.util.module_from_spec(_s); _s.loader.exec_module(X)
LAB = {'150': (1808, 460, 1872, 494), '100': (1785, 529, 1848, 562), '50': (1740, 584, 1790, 616), 'C': (1888, 572, 1918, 608), 'oil': (1878, 606, 1918, 636)}
LBOX = (1660, 450, 1920, 670)        # where the right gauge's labels go (panel), stored at half size


def fill_from_grid(out, src, fill, pm, step=90):
    ys, xs = np.where(fill)
    for y, x in zip(ys, xs):
        for d in (-step, step, -2 * step, 2 * step, -3 * step, 3 * step):
            yy = y + d
            if 0 <= yy < H and pm[yy, x] and not fill[yy, x]: out[y, x] = src[yy, x]; break


def shading(f, ring, region, white):
    """the photo's own shading inside `region` by distance from `ring` (median per 2 px): a function of the distance"""
    dr = cv2.distanceTransform((~ring).astype(np.uint8), cv2.DIST_L2, 5)
    hsv = cv2.cvtColor(f, cv2.COLOR_BGR2HSV); ok = region & ~white & (hsv[..., 1] < 140)
    P = []
    for d0 in range(0, 90, 2):
        m = ok & (dr >= d0) & (dr < d0 + 2)
        if m.sum() > 30: P.append([d0 + 1] + np.median(f[m], axis=0).tolist())
    P = np.array(P, float)
    g = P[:, 1:].mean(1, keepdims=True); P[:, 1:] = g * 0.92            # neutral grey, as BMW's (the camera adds blue)
    return dr, P


def main(photo):
    G = X.geo()
    f = X.flatten(cv2.imread(photo), G)
    V7 = json.load(open(os.path.join(HERE, 'm7_vec.json')))
    hsv = cv2.cvtColor(f, cv2.COLOR_BGR2HSV); Hh, S, Vv = [hsv[..., i].astype(int) for i in range(3)]
    b, g, r = [f[..., i].astype(int) for i in range(3)]
    white = (Vv > 140) & (S < 75)
    PL = np.zeros((H, W), np.uint8); PR = np.zeros((H, W), np.uint8)
    cv2.fillPoly(PL, [np.int32(V7['panels']['L'])], 1); cv2.fillPoly(PR, [np.int32(V7['panels']['R'])], 1); pm = PL | PR
    zones = np.zeros((H, W), np.uint8)
    for z in V7['zones']:
        for rr in z['rings']: cv2.fillPoly(zones, [np.int32(rr)], 1)
    zones = cv2.dilate(zones, np.ones((5, 5), np.uint8)) > 0
    # the middle: between the panels' inner edges, down to BMW's bottom lines; the badge and notch above
    el, er = np.full(H, np.nan), np.full(H, np.nan)
    for y in range(H):
        a = np.where(PL[y])[0]; c = np.where(PR[y])[0]
        if len(a): el[y] = a.max()
        if len(c): er[y] = c.min()
    for e in (el, er):
        ok = ~np.isnan(e); e[:] = np.interp(np.arange(H), np.where(ok)[0], e[ok])
    xx = np.arange(W)[None, :]; yy = np.arange(H)[:, None]
    mid = (xx > el[:, None] + 1) & (xx < er[:, None] - 1) & (yy < 598)
    mid[:120] = False; mid[:120, 745:1185] = True
    keepline = np.zeros((H, W), bool); keepline[398:420, 280:705] = True; keepline[398:420, 1235:1645] = True
    mid &= ~(keepline & white)
    # outside the dash: the camera's saturated dark blue
    bg = ((S > 70) & (Vv < 95) & (Hh > 95) & (Hh < 135)).astype(np.uint8)
    bg = cv2.morphologyEx(bg, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    n, l, st, _ = cv2.connectedComponentsWithStats(bg); bg = np.isin(l, [k for k in range(1, n) if st[k, 4] > 2000])
    # what moves: the needles and the red glow (not the shift marks or the gauges' coloured ends)
    red = ((((Hh < 14) | (Hh > 160)) & (S > 55) & (Vv > 35)) | (r - np.maximum(g, b) > 18)) & ~zones & ~white
    red[:90] = False
    patch = np.zeros((H, W), bool)
    for x0, y0, x1, y1 in [(530, 315, 705, 385), (1295, 315, 1405, 390)]: patch[y0:y1, x0:x1] = True      # the big speed + unit, the gear
    out = f.copy()
    fill_from_grid(out, f, (red | patch) & (pm > 0), pm)
    # the dials' insides: their own shading, by distance from the ring
    wj = cv2.morphologyEx(white.astype(np.uint8), cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (31, 31)))
    n, l, st, _ = cv2.connectedComponentsWithStats(wj); ring = np.isin(l, [k for k in range(1, n) if st[k, 4] > 3000]) & white
    inside = (pm == 0) & ~bg & ~mid
    dr, P = shading(f, ring, inside & (yy < 440), white)
    lut = np.stack([np.interp(dr, P[:, 0], P[:, k]) for k in (1, 2, 3)], -1)
    off = cv2.dilate((red & (pm == 0)).astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool) & ~white & ~zones
    out[off] = lut[off].astype(np.uint8)
    # the speed limit sign and the info "i": BMW's bottom line carried on through them (copied along it)
    # (moved up or down by the line's own slope there: a plain copy stood half a pixel off, a step at each end; Dec 28 2026)
    def carry(x0, x1, sx, y0, y1):
        g = cv2.cvtColor(f, cv2.COLOR_BGR2GRAY).astype(np.float64); yy_ = np.arange(636, 652)
        c = lambda x: float((g[636:652, x] ** 2 * yy_).sum() / max(1.0, (g[636:652, x] ** 2).sum()))
        xs = [x for x in list(range(x0 - 14, x0 - 3)) + list(range(x1 + 4, x1 + 60))]; k = np.polyfit(xs, [c(x) for x in xs], 1)
        for x in range(x0, x1):
            d = float(np.polyval(k, x)) - c(sx + x - x0)
            col = f[:, sx + x - x0:sx + x - x0 + 1].astype(np.float32); q = np.arange(y0, y1, dtype=np.float32) - np.float32(d)
            out[y0:y1, x] = cv2.remap(col, np.zeros((y1 - y0, 1), np.float32), q[:, None], cv2.INTER_LINEAR)[:, 0]
    carry(495, 585, 590, 585, 660)
    carry(1240, 1297, 1299, 585, 660)
    out[205:275, 1820:1900] = 0                                          # the parking lamp
    # black outside and in the middle; inside the dash the camera's blue made neutral grey
    out[bg] = 0; out[mid] = 0
    h2 = cv2.cvtColor(out, cv2.COLOR_BGR2HSV)
    cast = (h2[..., 0] > 90) & (h2[..., 0] < 140) & (h2[..., 1] > 35) & ~zones
    gry = (h2[..., 2].astype(np.float32) * 0.85)
    out[cast] = np.repeat(gry[cast][:, None], 3, 1).astype(np.uint8)
    # the right gauge's labels: kept as glyphs, then its own shading put back where they were
    glyph = {}
    for k, (x0, y0, x1, y1) in LAB.items():
        gr = cv2.cvtColor(f[y0:y1, x0:x1], cv2.COLOR_BGR2GRAY).astype(np.float32)
        glyph[k] = (np.clip((gr - 95) / 120.0, 0, 1) * 255).astype(np.uint8)
    # the spots: the glyphs and their soft edges (anything lighter than the gauge round them), filled from round them
    lab = np.zeros((H, W), np.uint8)
    go = cv2.cvtColor(out, cv2.COLOR_BGR2GRAY).astype(np.int32)
    for k, (x0, y0, x1, y1) in LAB.items():
        reg = go[y0:y1, x0:x1]; base = np.percentile(reg, 30)
        lab[y0:y1, x0:x1] = (reg > base + 14).astype(np.uint8)
    lab = cv2.dilate(lab, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7)))
    lab &= (~zones).astype(np.uint8)
    out = cv2.inpaint(out, lab, 7, cv2.INPAINT_NS)
    # the photo's grain out first (his car, Dec 26: still grainy): a non-local filter, which keeps repeating detail such
    # as BMW's dot grid and the lines while it smooths the camera's noise and the JPEG's blotches in the darks
    out = cv2.fastNlMeansDenoisingColored(out, None, 9, 9, 7, 21)
    # BMW's levels: the darks down, the whites kept (a power curve; measured on his photos of BMW's own and of this theme)
    out = np.clip(255.0 * (out.astype(np.float32) / 255.0) ** TONE, 0, 255).astype(np.uint8)
    # BMW's crisp lines (his close-up of BMW's, Dec 26: ours looked blurred): the photo's softness taken out of its
    # brightness, fine detail first then the strokes' edges, and the soft halo round each white line pulled down
    yc = cv2.cvtColor(out, cv2.COLOR_BGR2YCrCb); y = yc[..., 0].astype(np.float32)
    gx = cv2.Sobel(cv2.GaussianBlur(y, (0, 0), 1.2), cv2.CV_32F, 1, 0); gy = cv2.Sobel(cv2.GaussianBlur(y, (0, 0), 1.2), cv2.CV_32F, 0, 1)
    edge = cv2.GaussianBlur(np.clip((np.sqrt(gx * gx + gy * gy) - 40.0) / 80.0, 0, 1), (0, 0), 1.0)   # only real edges sharpened
    y = y + edge * (1.4 * (y - cv2.GaussianBlur(y, (0, 0), 1.0)) + 0.7 * (y - cv2.GaussianBlur(y, (0, 0), 2.6)))
    near = cv2.dilate(white.astype(np.uint8), np.ones((9, 9), np.uint8)) > 0
    y = np.where(near & (y < 150), y * np.clip((y - 20) / 130.0, 0.35, 1.0), y)
    yc[..., 0] = np.clip(y, 0, 255).astype(np.uint8); out = cv2.cvtColor(yc, cv2.COLOR_YCrCb2BGR)
    cv2.imwrite('/tmp/m7_base.png', out)
    # --- the atlas ---
    rgb = Image.fromarray(out[..., ::-1].copy()); ycc = np.asarray(rgb.convert('YCbCr'))
    at = np.zeros((AT_H, W), np.uint8); at[:660] = ycc[..., 0]
    half = lambda c: np.asarray(Image.fromarray(c).resize((960, 330), Image.BOX))
    at[660:990, :960], at[660:990, 960:] = CH.half(ycc[..., 1], ycc[..., 2], 960, 330)
    # a quarter size: the panels (255) and the dials' insides (128) for the glow; the middle where Waze shows, its edges soft
    # and darker towards them as BMW's map (255 = all map)
    ins = (inside & ~(pm > 0)).astype(np.uint8) * 128
    at[990:1155, 0:480] = cv2.resize(np.maximum(pm * 255, ins), (480, 165), interpolation=cv2.INTER_AREA)
    mm = cv2.GaussianBlur(mid.astype(np.float32), (0, 0), 9.0)
    rr = np.hypot((xx - 960.0) / 470.0, (yy - 350.0) / 300.0)
    vis = mm * np.clip((1.18 - rr) / 0.55, 0, 1)
    at[990:1155, 620:1100] = cv2.resize((vis * 255).astype(np.uint8), (480, 165), interpolation=cv2.INTER_AREA)
    # the right gauge's labels, oil and battery, at their places (half size): BMW's own digits
    def plane(items):
        p = np.zeros((LBOX[3] - LBOX[1], LBOX[2] - LBOX[0]), np.uint8)
        for gl, (x, y) in items:
            h_, w_ = gl.shape; x0, y0 = int(x - LBOX[0]), int(y - LBOX[1])
            p[y0:y0 + h_, x0:x0 + w_] = np.maximum(p[y0:y0 + h_, x0:x0 + w_], gl)
        return cv2.resize(p, (130, 110), interpolation=cv2.INTER_AREA)
    pos = lambda k: (LAB[k][0], LAB[k][1])
    oil = plane([(glyph[k], pos(k)) for k in ('150', '100', '50', 'C', 'oil')])
    # the battery's, as BMW's on a plug-in hybrid: 100 (the oil's 100) at the top, 0 (the 50's 0) at the foot, % (the reading
    # in the middle is the layout's)
    zero = glyph['50'][:, glyph['50'].shape[1] // 2:]
    pct = np.zeros((36, 30), np.uint8); ImageDraw.Draw(im := Image.fromarray(pct)).text((3, 2), '%', font=ImageFont.truetype(os.path.join(HERE, 'fonts-src', 'BarlowSemiCondensed-Medium.ttf'), 28), fill=255); pct = np.asarray(im)
    bat = plane([(glyph['100'], (1812, 460)), (zero, (1752, 584)), (pct, (1888, 572))])
    _ms = importlib.util.spec_from_file_location('ms', os.path.join(HERE, 'bake_ms_art.py')); MS = importlib.util.module_from_spec(_ms); _ms.loader.exec_module(MS)
    MS.stamp_icon(bat, MS.icon_battery, (1895 - LBOX[0]) / 2, (621 - LBOX[1]) / 2, 0.52)      # its symbol, where the oil's is
    at[990:1100, 490:620] = oil                      # the oil's labels (half size)
    at[1045:1155, 1110:1240] = bat                   # the battery's
    d = {'w': W, 'h': AT_H, 'z': base64.b64encode(zlib.compress(at.tobytes(), 9)).decode('ascii'), 'fmt': 'r8'}
    with open(os.path.join(HUD, 'art', 'm7-sky.json'), 'w') as fo: json.dump(d, fo, separators=(',', ':'))
    print('art m7-sky %dx%d, %d KB' % (W, AT_H, len(d['z']) // 1024))
    cv2.imwrite('/tmp/m7_atlas.png', at)
    spec = importlib.util.spec_from_file_location('mh', os.path.join(HERE, 'bake_mh_art.py')); mh = importlib.util.module_from_spec(spec); spec.loader.exec_module(mh)
    D = '0123456789'
    mh.bake_font('m7_speed', 'Orbitron[wght].ttf', 92, D + '-', 1.10, 'Bold', {'0': 'O'}, 1)
    mh.bake_font('m7_gear', 'Orbitron[wght].ttf', 92, 'PRNDSM-' + D, 1.10, 'Bold', {'0': 'O'}, 1)
    mh.bake_font('m7_gnum', 'Orbitron[wght].ttf', 69, D, 1.10, 'Bold', {'0': 'O'}, 1)        # the gear, faint, before the D
    mh.bake_font('m7_unit', 'BarlowSemiCondensed-Medium.ttf', 30, ''.join(chr(i) for i in range(32, 127)))
    mh.bake_font('m7_word', 'BarlowCondensed-Bold.ttf', 34, 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz .-0123456789%')


if __name__ == '__main__':
    main(sys.argv[1])
