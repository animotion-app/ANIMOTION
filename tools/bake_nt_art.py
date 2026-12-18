#!/usr/bin/env python3
"""Bake the Night Tree cluster's art and fonts (shared/ntdash.js draws them), from the owner's idv7lol theme "Dark_treer"
(Dec 15 2026): the owner's picture (a red maple over a shrine on a rocky shore, a paper lantern, a man in a red cape sitting
on the rocks, the full moon, a ship on the sea), carried out to the whole panel, and a second maple painted in on the right,
growing from the rocks there, with four paper lanterns hanging from it: speed, revs and gear, fuel, oil (the owner: "add
another tree on the right ... used for the speedo rpm oil and fuel readings ... so it fits the image").

  apps/custom_allinone/hud/art/nt-sky.json   R8 1920 x AT_H (shared/ntdash.js):
        rows 0..659        the panel's brightness (the picture + the right maple and its lanterns; the cape and the ship
                           lifted off, the shore behind them filled in)
        rows 660..989      its colour, Cb | Cr at half size
        rows 990..1319     the wind's map at half size, left: how much each point sways (the maples' leaves and twigs);
                           right: the sea (128..255 water, how much it moves; 1..127 the foam at the rocks, by its phase)
        rows R0..          the moving parts, brightness + alpha + Cb | Cr at half size: the cape, the ship
  apps/custom_allinone/hud/fonts/nt_*.json   the font traced from the owner's font sheet (art-src/nt/font-sheet.png), ink

    python3 tools/bake_nt_art.py                 # Pillow, numpy, opencv
    NT_PREVIEW=/tmp/nt python3 tools/bake_nt_art.py
"""
import base64, json, math, os, sys, zlib
import numpy as np, cv2
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, '..', 'art-src', 'nt')
APP = os.path.join(HERE, '..', 'apps', 'custom_allinone')
HUD = os.path.join(APP, 'hud')
PREVIEW = os.environ.get('NT_PREVIEW')
W, H, LH = 1920, 720, 660
sys.path.insert(0, os.path.join(HERE, '..'))
G = json.loads(os.popen('node -e "process.stdout.write(JSON.stringify(require(\'%s\').layout))"' % os.path.join(HERE, '..', 'shared', 'ntdash.js').replace('\\', '/')).read())
S, OX, OY = G['PIC']                                 # the picture (2048 x 768) on the panel
AT_H, WROW = G['AT_H'], G['WROW']
LAMPS = G['LAMPS']                                   # name: [cx, cy, half w, half h, bands]
CAPE, SHIP, HORIZON = G['CAPE'], G['SHIP'], G['HORIZON']
rng = np.random.default_rng(15)
yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)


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
    a = a[..., None] if a.ndim == 2 else a
    return dst * (1 - a) + rgb * a


def bez(p, n=200):
    p = np.array(p, np.float32)
    t = np.linspace(0, 1, n)[:, None]
    if len(p) == 4:
        return (1 - t) ** 3 * p[0] + 3 * (1 - t) ** 2 * t * p[1] + 3 * (1 - t) * t ** 2 * p[2] + t ** 3 * p[3]
    return (1 - t) ** 2 * p[0] + 2 * (1 - t) * t * p[1] + t ** 2 * p[2]


# ------------------------------------------------------------------------------------------------- the picture
def place(src):
    """The picture scaled onto the panel (BGR float, H x W)."""
    im = cv2.resize(src, None, fx=S, fy=S, interpolation=cv2.INTER_AREA)
    out = np.zeros((H, W, 3), np.float32)
    y0 = max(0, -OY)
    out[max(0, OY):max(0, OY) + im.shape[0] - y0, OX:OX + im.shape[1]] = im[y0:y0 + H - max(0, OY), :W - OX]
    return out


def leaf_patches(src):
    """Clusters of red maple leaves cut from the owner's maple (BGR + alpha), to dress the new tree in the same leaves."""
    out = []
    for (x0, y0, x1, y1) in [(560, 10, 760, 140), (760, 60, 990, 210), (330, 0, 560, 110), (0, 60, 160, 200), (600, 100, 760, 180),
                             (850, 120, 990, 200)]:
        r = src[y0:y1, x0:x1].astype(np.float32)
        b, g, rr = r[..., 0], r[..., 1], r[..., 2]
        a = np.clip((rr - np.maximum(g, b) - 40) / 70, 0, 1)
        a = cv2.GaussianBlur(a, (0, 0), 0.6)
        out.append((r, a))
    return out


def branch(mask, shade, pts, w0, w1, n=240):
    """A branch along a bezier, from width w0 to w1 (2x supersampled masks): body into mask, and a 0..1 across-coordinate
    into shade (0 the lit left edge .. 1 the right) for the bark's light."""
    c = bez(pts, n)
    for i in range(len(c) - 1):
        t = i / (len(c) - 1)
        w = (w0 + (w1 - w0) * t) * 2
        p0, p1 = c[i] * 2, c[i + 1] * 2
        cv2.line(mask, tuple(np.int32(p0)), tuple(np.int32(p1)), 255, max(1, int(w)), cv2.LINE_AA)
    return c


def paint_tree(panel, src):
    """The right maple: a gnarled trunk rising from the rocks at the right edge, a long bough curving over the top to the
    left with the rev lantern hanging from it, the speed lantern hanging from the trunk's crook, a low bough under the gear
    box with the fuel and oil lanterns, all dressed in the owner's own red leaves (cut from his maple)."""
    T = G['TREE']
    m = np.zeros((H * 2, W * 2), np.uint8)
    spines = []
    for b in T['boughs']:
        spines.append((branch(m, None, b['p'], b['w'][0], b['w'][1]), b['w']))
    m = cv2.resize(m, (W, H), interpolation=cv2.INTER_AREA).astype(np.float32) / 255
    # bark: dark, grained along the boughs (noise stretched), lit warm from the lanterns and cool from the moon on the left
    n1 = cv2.resize(rng.random((H // 6, W // 2)).astype(np.float32), (W, H), interpolation=cv2.INTER_CUBIC)
    n2 = cv2.GaussianBlur(rng.random((H, W)).astype(np.float32), (0, 0), 1.2)
    grain = 0.55 + 0.35 * n1 + 0.5 * (n2 - 0.5)
    base = np.array([16, 22, 34], np.float32)              # BGR, near black brown (the owner's trunk)
    # light: distance-to-edge gives the rounding; the left (moon) edge cool, near the lanterns warm
    dist = cv2.distanceTransform((m > 0.5).astype(np.uint8), cv2.DIST_L2, 5)
    rim = np.clip(1 - dist / 6.0, 0, 1) * (m > 0.5)
    gx = cv2.Sobel(m, cv2.CV_32F, 1, 0, ksize=5)
    left = np.clip(-gx / (np.abs(gx).max() + 1e-6) * 4, 0, 1)
    warm = np.zeros((H, W), np.float32)
    for k, L in LAMPS.items():
        warm += np.exp(-(((xx - L[0]) / (L[2] * 2.2)) ** 2 + ((yy - L[1]) / (L[3] * 2.0)) ** 2))
    warm = np.clip(warm, 0, 1)
    bark = base[None, None] * grain[..., None]
    bark += np.array([20, 70, 150], np.float32) * (warm * (0.04 + 0.7 * rim))[..., None] * 0.8
    bark += np.array([60, 52, 46], np.float32) * (left * rim * 0.6)[..., None]
    # knots and cracks: darker streaks
    bark *= (0.75 + 0.25 * cv2.GaussianBlur((n2 > 0.52).astype(np.float32), (0, 0), 1.5))[..., None]
    panel[:] = over(panel, bark, m)
    # roots into the rocks: soften the base into the rocks
    # cords and the lanterns' wooden caps
    # leaves: the owner's red maple clusters along the boughs' outer parts, larger clusters at the tips, darker deep in
    P = leaf_patches(src)
    for spine, (w0, w1) in spines:
        npts = len(spine)
        for i in range(0, npts, 9):
            t = i / npts
            if t < 0.35 and w0 > 30: continue
            if rng.random() < 0.62: continue
            px, py = spine[i]
            r, a = P[rng.integers(len(P))]
            sc = 0.45 + 0.55 * t * rng.random() + 0.15
            if rng.random() < 0.5: r, a = r[:, ::-1], a[:, ::-1]
            ang = rng.uniform(-35, 35)
            hh_, ww_ = r.shape[:2]
            M = cv2.getRotationMatrix2D((ww_ / 2, hh_ / 2), ang, sc)
            ow, oh = int(ww_ * sc * 1.4) + 4, int(hh_ * sc * 1.4) + 4
            M[0, 2] += ow / 2 - ww_ / 2; M[1, 2] += oh / 2 - hh_ / 2
            rr = cv2.warpAffine(r, M, (ow, oh), flags=cv2.INTER_LINEAR)
            aa = cv2.warpAffine(a, M, (ow, oh), flags=cv2.INTER_LINEAR)
            x0 = int(px - ow / 2 + rng.uniform(-14, 14)); y0 = int(py - oh * rng.uniform(0.55, 0.9))
            dk = rng.uniform(0.4, 0.9)
            for_ = (slice(max(0, y0), min(H, y0 + oh)), slice(max(0, x0), min(W, x0 + ow)))
            sy, sx = for_[0].start - y0, for_[1].start - x0
            ph, pw = for_[0].stop - for_[0].start, for_[1].stop - for_[1].start
            if ph <= 0 or pw <= 0: continue
            dst = panel[for_]
            # keep the leaves off the lanterns
            keep = np.ones((ph, pw), np.float32)
            for k, L in LAMPS.items():
                keep *= np.clip(((((xx[for_] - L[0]) / (L[2] + 6)) ** 2 + ((yy[for_] - L[1]) / (L[3] + 10)) ** 2) - 1) * 3, 0, 1)
            panel[for_] = over(dst, rr[sy:sy + ph, sx:sx + pw] * dk, aa[sy:sy + ph, sx:sx + pw] * keep)
            LEAF[for_] = np.maximum(LEAF[for_], aa[sy:sy + ph, sx:sx + pw] * keep)
    BODY[:] = np.maximum(BODY, m)


def lantern(panel, L):
    """A round paper lantern like the owner's by the shrine: a barrel of paper on bamboo ribs (one band a rib: the gauge's
    segments, shared/ntdash.js lights them), yellow-white where the flame is, orange to deep red at the sides, its paper
    grained, dark lacquered caps top and bottom, a cord up to its bough, glowing on everything near."""
    cx, cy, hw, hh, nb = L[:5]
    top = L[5]
    cv2.line(panel, (int(cx), int(top)), (int(cx), int(cy - hh * 0.95)), (14, 18, 24), 2, cv2.LINE_AA)
    g = np.exp(-(((xx - cx) / (hw * 2.4)) ** 2 + ((yy - cy) / (hh * 2.1)) ** 2))
    panel[:] = panel + np.array([30, 105, 255], np.float32) * (g * 0.34)[..., None] * np.clip(1 - panel / 280, 0, 1)
    u = (xx - cx) / hw
    v = (yy - cy) / hh
    half = np.sqrt(np.clip(1 - (v * 0.96) ** 2, 0, 1)) * 0.98 + 0.02
    inside = np.clip((half - np.abs(u)) * hw / 1.2, 0, 1) * np.clip((0.93 - np.abs(v)) * hh / 1.2, 0, 1)
    q = np.clip(np.abs(u) / np.maximum(half, 1e-3), 0, 1)            # 0 the middle .. 1 the side
    heat = np.clip(1 - q ** 1.6, 0, 1) * (0.78 + 0.22 * np.clip(1 - np.abs(v + 0.15), 0, 1))
    core = np.array([120, 225, 255], np.float32)                     # BGR: yellow-white
    mid = np.array([30, 130, 246], np.float32)                       # orange
    edge = np.array([18, 40, 150], np.float32)                       # deep red
    col = np.where(heat[..., None] > 0.5, mid + (core - mid) * ((heat[..., None] - 0.5) / 0.5) ** 1.5, edge + (mid - edge) * (heat[..., None] / 0.5))
    paper_n = cv2.GaussianBlur(rng.random((H, W)).astype(np.float32), (0, 0), 0.8)
    vert = cv2.resize(rng.random((1, W)).astype(np.float32), (W, H), interpolation=cv2.INTER_LINEAR)
    col = col * (0.92 + 0.10 * paper_n + 0.06 * vert)[..., None]
    band = (0.93 - v) / 1.86 * nb
    rib = np.exp(-((band - np.round(band)) / 0.06) ** 2) * (np.abs(v) < 0.9)
    col = col * (1 - 0.32 * rib)[..., None]
    panel[:] = over(panel, col, inside)
    for s_ in (-1, 1):
        y = cy + s_ * hh * 0.93
        cv2.ellipse(panel, (int(cx), int(y)), (int(hw * 0.52), max(3, int(hh * 0.075))), 0, 0, 360, (10, 12, 20), -1, cv2.LINE_AA)
        cv2.ellipse(panel, (int(cx), int(y + s_ * 2)), (int(hw * 0.52), max(3, int(hh * 0.075))), 0, 0, 360, (24, 50, 110), 1, cv2.LINE_AA)
    LAMPM[:] = np.maximum(LAMPM, inside)


# ------------------------------------------------------------------------------------------------- moving parts
def lift(bg, box, mask_fn):
    """A moving part (BGR + alpha in its box) and the panel with it filled in from round about."""
    x, y, w, h = box
    cm = mask_fn(bg)
    hole = cv2.dilate((cm > 0.3).astype(np.uint8) * 255, np.ones((11, 11), np.uint8))
    x0, y0, x1, y1 = max(0, x - 30), max(0, y - 30), min(W, x + w + 30), min(H, y + h + 30)
    crop = bg[y0:y1, x0:x1].astype(np.uint8)
    hc = hole[y0:y1, x0:x1]
    pl = cv2.inpaint(crop, hc, 9, cv2.INPAINT_TELEA).astype(np.float32)
    pl += rng.normal(0, 2.5, pl.shape)
    hm = cv2.GaussianBlur(hc, (0, 0), 2).astype(np.float32)[..., None] / 255
    part = np.dstack([bg[y:y + h, x:x + w], cv2.GaussianBlur(cm, (0, 0), 0.8)[y:y + h, x:x + w]])
    out = bg.copy()
    out[y0:y1, x0:x1] = crop * (1 - hm) + pl * hm
    return part, out


def grab(bg, box, fg_poly, bg_pad=10, it=6):
    """grabCut inside box (panel px) from a rough outline: a soft mask (panel size)."""
    x, y, w, h = box
    r = bg[y:y + h, x:x + w].astype(np.uint8)
    gm = np.full((h, w), cv2.GC_BGD, np.uint8)
    P = np.array([(px - x, py - y) for px, py in fg_poly], np.int32)
    cv2.fillPoly(gm, [P], cv2.GC_PR_FGD)
    inner = cv2.erode((gm == cv2.GC_PR_FGD).astype(np.uint8), np.ones((15, 15), np.uint8))
    gm[inner > 0] = cv2.GC_FGD
    cv2.setRNGSeed(1)
    cv2.grabCut(r, gm, None, np.zeros((1, 65)), np.zeros((1, 65)), it, cv2.GC_INIT_WITH_MASK)
    m = ((gm == 1) | (gm == 3)).astype(np.uint8)
    n, lab, st, _ = cv2.connectedComponentsWithStats(m)
    if n > 1: m = (lab == 1 + np.argmax(st[1:, 4])).astype(np.uint8)
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    full = np.zeros((H, W), np.float32)
    full[y:y + h, x:x + w] = m
    return full


def put_ycc(A, x, y, rgb_bgr, alpha=None):
    h, w = rgb_bgr.shape[:2]
    Y, Cb, Cr = ycc(rgb_bgr[..., ::-1] / 255.0)
    A[y:y + h, x:x + w] = plane(Y, w, h)
    x2 = x + w
    if alpha is not None:
        A[y:y + h, x2:x2 + w] = plane(alpha, w, h); x2 += w
    hw, hh = w // 2, h // 2
    A[y:y + hh, x2:x2 + hw] = plane(Cb, hw, hh)
    A[y:y + hh, x2 + hw:x2 + 2 * hw] = plane(Cr, hw, hh)


LEAF = np.zeros((H, W), np.float32)
BODY = np.zeros((H, W), np.float32)
LAMPM = np.zeros((H, W), np.float32)

# ------------------------------------------------------------------------------------------------- the font
COLS = [0, 110, 220, 330, 440, 550, 660, 770, 880, 990]
BLOCKS = [([0, 120, 240, 360], ['ABCDEFGHI', 'JKLMNOPQR', 'STUVWXYZ']), ([384, 504, 624, 744], ['abcdefghi', 'jklmnopqr', 'stuvwxyz']),
          ([768, 888, 1008, 1128], ['012345678', "9.,;:$#'!", '"/?%&()@'])]


class Sheet:
    """The owner's font sheet (art-src/nt/font-sheet.png: a grid of 110 x 120 cells, each glyph with its name small and
    grey in the corner), traced into glyph masks. Every glyph keeps its place in its cell, so the capitals and digits stand
    on one line (cap height: the digits' and capitals' common top to their foot)."""
    def __init__(self, path):
        im = Image.open(path).convert('RGBA')
        bg = Image.new('RGBA', im.size, (255, 255, 255, 255)); bg.alpha_composite(im)
        a = np.array(bg.convert('L')).astype(np.float32)
        self.G = {}
        for rows, lines in BLOCKS:
            for r, line in enumerate(lines):
                for c, ch in enumerate(line):
                    x0, x1, y0, y1 = COLS[c] + 2, COLS[c + 1] - 1, rows[r] + 2, rows[r + 1] - 1
                    cell = a[y0:y1, x0:x1]
                    ink = np.clip((235 - cell) / 235, 0, 1)
                    b = (cell < 128).astype(np.uint8)
                    n, lab, st, _ = cv2.connectedComponentsWithStats(b, 8)
                    keep = np.zeros_like(b)
                    for i in range(1, n):
                        if cell[lab == i].min() < 70 and st[i][4] >= 3: keep[lab == i] = 1
                    keep = cv2.dilate(keep, np.ones((3, 3), np.uint8))
                    self.G[ch] = ink * keep
        # the line: the top and foot of the capitals and digits (their cell rows)
        self.top, self.foot = 31, 92

    def cell(self, ch, cap):
        if ch == '-': return self._draw(cap, .42, lambda m, h, w: cv2.rectangle(m, (int(w * .12), int(h * .52)), (int(w * .88), int(h * .64)), 255, -1))
        if ch == '°': return self._draw(cap, .34, lambda m, h, w: cv2.circle(m, (w // 2, int(h * .2)), int(h * .12), 255, max(2, int(h * .07))))
        g = self.G[ch]
        cols = np.nonzero(g.sum(0) > 0.05)[0]
        g = g[:, cols[0]:cols[-1] + 1] if len(cols) else g[:, :1]
        sc = cap / (self.foot - self.top)
        part = g[max(0, self.top - 2):self.foot + 2]
        nh, nw = max(1, round(part.shape[0] * sc)), max(1, round(part.shape[1] * sc))
        out = cv2.resize(part, (nw, nh), interpolation=cv2.INTER_AREA if sc < 1 else cv2.INTER_CUBIC)
        out = np.clip((out - 0.5) * 1.3 + 0.5, 0, 1) if sc > 1 else out          # crisp edges when grown
        o = np.zeros((cap, nw), np.float32)
        oy = round(-2 * sc) if self.top >= 2 else 0
        src0 = -oy
        o[:min(cap, nh - src0)] = out[src0:src0 + cap]
        return o

    def _draw(self, cap, wf, fn):
        k = 4
        m = np.zeros((cap * k, max(1, int(cap * wf)) * k), np.uint8)
        fn(m, m.shape[0], m.shape[1])
        return cv2.resize(m, (m.shape[1] // k, m.shape[0] // k), interpolation=cv2.INTER_AREA).astype(np.float32) / 255


def bake_font(sheet, name, cap, chars, track=0.05, folder=None):
    """A single-tone atlas (alpha), every glyph hanging from the cap line, digits in equal cells (as the Joker's)."""
    pad = max(3, int(round(cap * 0.12)))
    cell = cap + 2 * pad
    ims = {c: sheet.cell(c, cap) for c in chars if c != ' '}
    digit_w = max([ims[c].shape[1] for c in ims if c.isdigit()] or [0])
    gp = int(round(cap * track))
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
        glyphs[c] = {'x': x, 'y': y, 'w': w, 'h': cell, 'ox': (adv - gp - w) // 2 if c.isdigit() else 0, 'advance': adv}
        x += w + 1
    Ha = y + cell
    A = np.zeros((Ha, Wa), np.uint8)
    for px, py, col in pieces:
        A[py:py + cell, px:px + col.shape[1]] = col
    d = {'source': "art-src/nt/font-sheet.png (traced from the owner's font sheet)", 'size': cap, 'cellHeight': cell,
         'baseline': pad + cap, 'glyphs': glyphs, 'width': Wa, 'height': Ha, 'alpha': base64.b64encode(A.tobytes()).decode('ascii')}
    p = os.path.join(folder or os.path.join(HUD, 'fonts'), name + '.json')
    with open(p, 'w') as f:
        json.dump(d, f, separators=(',', ':'), ensure_ascii=False)
    print('wrote %s cap %d cell %d' % (os.path.relpath(p, APP), cap, cell))
    if PREVIEW: Image.fromarray(255 - A).save(os.path.join(PREVIEW, name + '.png'))


DIG = '0123456789'
AZ = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
FONTS = [('nt_speed', 84, DIG + '-'), ('nt_rpm', 30, DIG + '-'), ('nt_gear', 58, DIG + 'PRNDMS-'),
         ('nt_label', 20, ' ' + AZ + '/'), ('nt_val', 26, DIG + '-%°CF')]
# the HUD's sizes (hudw/fonts) and the centre screen's (art/, shared/nt_screen.js)
FONTS_HUD = [('nt_h_speed', 50, DIG + '-'), ('nt_h_gear', 40, DIG + 'PRNDMS-'), ('nt_h_label', 16, ' ' + AZ + '/'), ('nt_h_rpm', 22, DIG + '-')]
FONTS_SCREEN = [('nt_c_speed', 66, DIG + '-'), ('nt_c_rpm', 26, DIG + '-'), ('nt_c_gear', 44, DIG + 'PRNDMS-'), ('nt_c_label', 17, ' ' + AZ + '/'),
                ('nt_c_val', 21, DIG + '-%°CF')]



def main():
    src = cv2.imread(os.path.join(SRC, 'night-tree.png'), cv2.IMREAD_COLOR).astype(np.float32)
    panel = place(src)
    # the owner's maple's leaves (red on the dark): what sways
    b, g, r = panel[..., 0], panel[..., 1], panel[..., 2]
    red = np.clip((r - np.maximum(g, b) * 1.9 - 10) / 60, 0, 1) * (r > 60) * (yy < 470) * (xx < 1000)
    red *= 1 - ((xx > 520) & (xx < 820) & (yy > 270)).astype(np.float32)     # not the man (his cape, his hat's ribbon)
    # nor the shrine (its roof, beams, posts, the house, the lantern): wood lit red at the edges, which must stand still
    still = np.zeros((H, W), np.uint8)
    sp = lambda q: np.array([(int(x * S + OX), int(y * S + OY)) for x, y in q], np.int32)
    for poly in ([(130, 70), (270, 10), (660, 185), (650, 250), (380, 250), (130, 140)], [(0, 200), (250, 330), (250, 560), (0, 560)],
                 [(340, 140), (470, 140), (470, 620), (330, 620)], [(150, 120), (300, 120), (300, 500), (150, 500)],
                 [(455, 255), (565, 255), (565, 415), (455, 415)]):
        cv2.fillPoly(still, [sp(poly)], 1)
    red *= 1 - cv2.GaussianBlur(still.astype(np.float32), (0, 0), 3)
    LEAF[:] = red
    paint_tree(panel, src)
    # the gauge lanterns are drawn by the shader (they swing): here only where they hang, kept clear of leaves and foam
    for k, L in LAMPS.items():
        cx, cy, hw, hh = L[:4]
        LAMPM[:] = np.maximum(LAMPM, (((xx - cx) / (hw + 8)) ** 2 + ((yy - cy) / (hh + 6)) ** 2 <= 1).astype(np.float32))
    pt = lambda q: [(int(x * S + OX), int(y * S + OY)) for x, y in q]
    cape_m = grab(panel, CAPE, pt([(612, 418), (700, 414), (760, 440), (800, 462), (832, 492), (812, 512), (790, 545), (800, 640), (640, 646),
                                   (520, 626), (420, 612), (392, 600), (440, 588), (500, 584), (560, 566), (590, 520), (600, 470)]))
    # the man's head and hat, the arm and his legs stay: only red cloth (the cape)
    bb, gg, rr = panel[..., 0], panel[..., 1], panel[..., 2]
    cloth = ((rr > gg * 1.6) & (rr > bb * 1.4) & (rr > 40)).astype(np.float32)
    cloth = cv2.morphologyEx(cloth, cv2.MORPH_CLOSE, np.ones((7, 7), np.uint8))
    cape_m = cape_m * (1 - ((xx > 560) & (xx < 740) & (yy < 405)))
    ship_m = grab(panel, SHIP, pt([(1230, 372), (1270, 410), (1300, 425), (1312, 470), (1330, 530), (1316, 566), (1190, 568), (1176, 520),
                                   (1182, 430), (1215, 420)]))
    # what moves, bent in place by the shader (no hole to fill): a code a pixel, at half size (shared/ntdash.js windCode)
    #   1..100 the maples' leaves and twigs (how much they sway), 101..200 the cape (how much it ripples), 201..255 the ship
    leaf = np.clip(cv2.GaussianBlur(LEAF, (0, 0), 3) * 1.6, 0, 1)
    twig = cv2.GaussianBlur(BODY, (0, 0), 2) * np.clip((560 - yy) / 400, 0, 1) * (1 - np.clip((xx - 1780) / 120, 0, 1)) * 0.6
    leaf = np.maximum(leaf, twig) * (1 - LAMPM)
    capew = cv2.GaussianBlur(cape_m, (0, 0), 8) * cape_weight()
    shipw = cv2.GaussianBlur(ship_m, (0, 0), 4)
    code = np.zeros((H, W), np.float32)
    code = np.where(leaf > 0.03, 1 + 99 * leaf, code)
    code = np.where(capew > 0.03, 101 + 99 * np.clip(capew, 0, 1), code)
    code = np.where(shipw > 0.03, 201 + 54 * np.clip(shipw, 0, 1), code)
    # the sea: below the horizon, left of the rocks; foam where the source is white water at the rocks
    sea = (yy > HORIZON) * ss((yy - HORIZON) / 10) * (1 - BODY) * (1 - LAMPM) * (1 - cv2.GaussianBlur((shipw > 0.1).astype(np.float32), (0, 0), 3))
    lum = panel.mean(2)
    rocks = cv2.GaussianBlur(((lum < 38) & (yy > HORIZON + 60)).astype(np.float32), (0, 0), 4)
    sea *= np.clip(1 - rocks * 1.4, 0, 1) * (xx > 760)
    foam = ((lum > 150) & (yy > HORIZON + 70) & (xx > 1300)).astype(np.float32) * (cv2.dilate(LAMPM, np.ones((31, 31), np.uint8)) < 0.1)
    foam = cv2.GaussianBlur(cv2.dilate(foam, np.ones((5, 5), np.uint8)), (0, 0), 2)
    phase = np.clip((xx - 1300) / 500, 0, 1)
    scode = np.where(sea > 0.05, 128 + 127 * sea, 0)
    scode = np.where(foam > 0.15, 1 + 126 * phase, scode)
    if PREVIEW:
        os.makedirs(PREVIEW, exist_ok=True)
        cv2.imwrite(os.path.join(PREVIEW, 'panel.png'), np.clip(panel[:LH], 0, 255).astype(np.uint8))
        cv2.imwrite(os.path.join(PREVIEW, 'code.png'), code[:LH].astype(np.uint8))
        cv2.imwrite(os.path.join(PREVIEW, 'scode.png'), scode[:LH].astype(np.uint8))
    A = np.zeros((AT_H, W), np.uint8)
    Y, Cb, Cr = ycc(np.clip(panel[:LH, :, ::-1], 0, 255).astype(np.float32) / 255)
    A[0:LH] = plane(Y, W, LH)
    A[LH:LH + 330, 0:960] = plane(Cb, 960, 330)
    A[LH:LH + 330, 960:1920] = plane(Cr, 960, 330)
    near = lambda c: cv2.resize(c[:LH], (960, 330), interpolation=cv2.INTER_NEAREST).astype(np.uint8)
    A[WROW:WROW + 330, 0:960] = near(code)
    A[WROW:WROW + 330, 960:1920] = near(scode)
    save_art('nt-sky', W, AT_H, A.tobytes(), 'r8')
    if PREVIEW: Image.fromarray(A).save(os.path.join(PREVIEW, 'atlas.png'))
    return panel, src


def cape_weight_mask():
    """How much of the cape moves (as the shader's cape weight): nothing at the shoulders, the tail flaring left the most."""
    return cape_weight()


def cape_weight():
    """How much of the cape moves (the shader's cape weight): the tail flaring out to the left the most, the lower hem a
    little, the shoulders and the skull emblem on his back not at all (1.9.81, the owner: "his cape has a weird affect
    doesn't look right": the emblem warped and the hem tore when the whole back rippled)."""
    tail = np.clip((600 - xx) / 180, 0, 1)
    hem = ss((yy - 500) / 80)
    w = np.clip(tail * 0.95 + hem * 0.4, 0, 1)
    emblem = ss((np.sqrt((xx - 610) ** 2 + (yy - 450) ** 2) - 72) / 45)
    return w * emblem * np.clip((760 - xx) / 60, 0, 1) * ss((yy - 400) / 50)


# ------------------------------------------------------------------------------------------------- the centre screen
SCR_K, SCR_Y0 = 1600 / 1920, 30      # panel px -> screen px: x * K, y * K - Y0 (shared/nt_screen.js)


def bake_screen(panel, tag):
    """The centre screen's picture (shared/nt_screen.js): the panel with its four gauge lanterns lit whole (the screen darkens
    the bands the values don't reach), 1600 x 520, brightness + half-size colour as the Joker's. Sport: the blood moon and the
    lanterns' light gone red, as the cluster's Sport."""
    pn = panel.copy()
    for k, L in LAMPS.items():
        lantern(pn, L)
    if tag == 'sport':
        M = G['MOON']
        md = np.sqrt((xx - M[0]) ** 2 + (yy - M[1]) ** 2)
        disk = np.clip((M[2] + 4 - md) / 12, 0, 1)
        pn = pn * (1 - disk[..., None]) + pn * np.array([0.42, 0.55, 1.25], np.float32) * disk[..., None]
        halo = np.exp(-np.maximum(md - M[2] * 0.92, 0) / 46) * 0.30 + np.exp(-np.maximum(md - M[2], 0) / 170) * 0.16
        pn = pn + np.array([30, 56, 255], np.float32) * (halo * (md > M[2] * 0.9))[..., None] * np.clip(1 - pn / 300, 0, 1)
        lit = cv2.GaussianBlur(LAMPM, (0, 0), 6)
        pn = pn * (1 - 0.6 * lit[..., None]) + pn * np.array([0.36, 0.52, 1.12], np.float32) * (0.6 * lit[..., None])
        pn = pn * np.array([0.92, 0.9, 1.0], np.float32)
    pn = np.clip(pn[:660], 0, 255)
    im = cv2.resize(pn, (1600, 550), interpolation=cv2.INTER_AREA)[SCR_Y0:SCR_Y0 + 520]
    Y, Cb, Cr = ycc(im[..., ::-1].astype(np.float32) / 255)
    folder = os.path.join(APP, 'art')
    save_art('nt-screen-%s-y' % tag, 1600, 520, plane(Y, 1600, 520).tobytes(), 'r8', folder)
    Cc = np.zeros((260, 1600), np.uint8)
    Cc[:, :800] = plane(Cb, 800, 260)
    Cc[:, 800:] = plane(Cr, 800, 260)
    save_art('nt-screen-%s-c' % tag, 1600, 260, Cc.tobytes(), 'r8', folder)
    if PREVIEW: cv2.imwrite(os.path.join(PREVIEW, 'nt-screen-%s.png' % tag), im.astype(np.uint8))


if __name__ == '__main__':
    if '--fonts' not in sys.argv:
        panel, _ = main()
        bake_screen(panel, 'comfort')
        bake_screen(panel, 'sport')
    sh = Sheet(os.path.join(SRC, 'font-sheet.png'))
    for n, cap, chars in FONTS: bake_font(sh, n, cap, chars)
    for n, cap, chars in FONTS_HUD: bake_font(sh, n, cap, chars, folder=os.path.join(APP, 'hudw', 'fonts'))
    for n, cap, chars in FONTS_SCREEN: bake_font(sh, n, cap, chars, folder=os.path.join(APP, 'art'))
