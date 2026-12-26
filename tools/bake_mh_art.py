#!/usr/bin/env python3
"""
M Hybrid (Dec 25 2026): the owner's own X3 M cluster, like for like, for plug-in hybrids (the owner: "can we use the mask to
make a acurate copy of my cluster so he can have a bmw m cluster in his hybrid", "dont change any shapes keep it exactly
exactly the same"). Every line is where BMW colour's mask (shared/oem_tint_mask.js, his own dash, flattened to the panel)
has it; the widths, the glow inside the rings, the grey panels and their dots are measured on his photo of the same dash
(IMG_1493, Dec 25 2026: flattened to the panel by its 19 scale numbers onto the mask's, 1.6 px rms). Nothing of BMW's is
copied as pixels: the lines are drawn again along the mask's skeleton, the numbers are text in Barlow Condensed Bold (SIL OFL), leaning as BMW's, sized to
BMW's proportions, the M logo is left out.

    python3 tools/bake_mh_art.py [photo.jpg]       (the photo only for the preview check; the numbers below are measured)

hud/art/mh-sky (R8, 1920 x 1980):
    rows    0..659   the line art: both rings, their marks and ticks, the small gauges' arcs, the lines under the speed and the
                     gear, the bottom lines; the soft glow inside each ring (BMW's)
    rows  660..1319  the two grey panels (their edge antialiased); the shader puts BMW's dots on them and the red glow by the
                     needle
    rows 1320..1979  the value along a scale (1..255) where its coloured marks may go: outside the rev scale from 5600 rpm
                     (red and yellow dashes from the redline) and inside the small gauges' arcs at their empty ends (red)
    rows 1980..2639  the numbers and words shown by default: the speed scale in mph, the rev numbers, the battery's 100 50 0
    rows 2640..3299  the others in the same places: the speed scale in km/h (0..300), the power meter's CHARGE READY eDRIVE,
                     the oil temperature's 150 100 50 (a car without a high-voltage battery)
    rows 3300..3464  (480 wide) where each pixel is along its scale, a quarter of the size: BMW colour's fades follow it
    Every white glows softly, as BMW's (measured on the photo).
shared/mh_geo.js: where every number goes, and each needle's path along its scale (generated; do not edit).
hud/fonts mh_*: Barlow Condensed Bold leaning 0.21 (BMW's slanted numbers, not its typeface), Barlow Semi Condensed for the units and labels.
"""
import base64
import json
import os
import subprocess
import sys
from collections import deque

import cairocffi as cairo
import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from skimage.morphology import skeletonize

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..')
HUD = os.path.join(ROOT, 'apps', 'custom_allinone', 'hud')
SRC = os.path.join(HERE, 'fonts-src')
sys.path.insert(0, HERE)
from bake_g5_art import save_art                       # noqa: E402

W, H, AT_H = 1920, 660, 1815
FR_W, FR_H = 480, 165       # the scale position map, at a quarter of the panel's size (rows 1650..1814)
BLOOM = (2.6, 0.42)         # BMW's soft glow round its whites (the photo): blur px, strength

# --- measured on the owner's photo (flattened to the panel) -------------------------------------------------------------
RING_W = 6.6            # the rings' bright line, px (the photo, close up)
RAIL = (6.4, 2.4, 0.66)  # BMW's second, thinner line just outside it: px out from the bright line's middle, width, brightness
TICK_W = 2.6            # the other lines (under the speed and the gear, the bottom lines)
TICK = (7.2, 6.0, 0.92)  # the ticks: BMW's bar from the ring to each number: width at the ring, at the number end, brightness
                         # (0.66 until Dec 26 2026: it read as a grey smear beside BMW's, whose ticks are near white)
MINOR = (8.0, 2.4)      # the small marks between two numbers (every 10 mph, every 500 rpm): length inwards, width
MARK_V = (10.0, 13.0)   # the V hanging from the ring at each number: its width at the ring, its depth
RIBBON = (29.0, 0.42, 0.88, 2.2)  # BMW's lit ribbon inside each ring (his photo, Dec 26 2026, close up): its width px,
                                  # its brightness at the inner edge and at its brightest, and its inner edge line px
GLOW = (0.50, 7.0, 34.0)  # the glow inside a ring: its peak (of white), where it peaks (px in), how fast it fades (px)
# the panels' inner (chevron) edges: two straight pieces each side (rows 150..570 of the photo)
CHEV = {'L': [(640, 150), (550, 270), (529, 420), (594, 570)], 'R': [(1288, 150), (1378, 270), (1374, 480), (1333, 570)]}
# the panels' outer outline as traced on the photo by their dots (convex hull taken, so the numbers' glow can't bite into it)
PANEL_OUT = {
    'L': [[700, 113], [588, 115], [541, 129], [484, 128], [445, 135], [385, 153], [355, 172], [307, 203], [279, 233], [240, 267], [210, 319],
          [208, 365], [222, 413], [243, 447], [269, 490], [298, 535], [307, 545], [432, 534], [511, 582], [592, 584]],
    'R': [[1253, 116], [1281, 145], [1307, 167], [1356, 232], [1401, 301], [1412, 335], [1412, 381], [1401, 422], [1333, 579], [1412, 581],
          [1504, 529], [1575, 530], [1619, 542], [1662, 474], [1688, 434], [1712, 368], [1709, 314], [1677, 264], [1651, 238], [1593, 192],
          [1564, 190], [1560, 165], [1492, 142], [1451, 142], [1323, 126], [1293, 113]],
}
# BMW's needle at 0 (the photo, parked): from the ring towards the 0, this direction (the other 0 its mirror)
ZERO_DIR = (128.8, -102.8)
# the small gauges' labels on the photo: fuel (left) 1, 1/2, 0 (full .. empty); the right one's 150, 100, 50 places (top ..
# bottom) are the battery's 100, 50, 0 here; the units and icons
SMALL = {'fuel': [(70, 470), (104, 547), (160, 603)], 'batt': [(1840, 476), (1816, 545), (1763, 600)]}
TEXT_BOXES = [(16, 607, 18, 18), (1900, 585, 16, 16), (1887, 616, 20, 16), (527, 607, 34, 18), (1420, 621, 74, 18)]   # fuel / oil icon, C, mph, 1/min x1000


def mask_js():
    out = subprocess.check_output(['node', '-e', "const m=require('" + os.path.join(ROOT, 'shared', 'oem_tint_mask').replace('\\', '/') +
                                   "');console.log(JSON.stringify({w:m.W,h:m.H,z:m.MASK,s:m.SPEED,r:m.REV}))"])
    d = json.loads(out)
    import zlib
    px = np.frombuffer(zlib.decompress(base64.b64decode(d['z'])), np.uint8).reshape(d['h'], d['w'])
    full = cv2.resize(px, (1920, 720), interpolation=cv2.INTER_CUBIC).astype(np.float32) / 255
    return full, d['s'], d['r']


def mainpath(S, start):
    """The longest line through a skeleton from the end nearest start: a ring and the bottom line it runs into."""
    ys, xs = np.nonzero(S)
    idx = {(x, y): i for i, (x, y) in enumerate(zip(xs, ys))}
    s = min(range(len(xs)), key=lambda i: (xs[i] - start[0]) ** 2 + (ys[i] - start[1]) ** 2)
    dist, prev, q, far = {s: 0}, {s: None}, deque([s]), s
    while q:
        i = q.popleft()
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                j = idx.get((xs[i] + dx, ys[i] + dy))
                if j is not None and j not in dist:
                    dist[j] = dist[i] + 1; prev[j] = i; q.append(j)
                    if dist[j] > dist[far]: far = j
    path, i = [], far
    while i is not None: path.append((xs[i], ys[i])); i = prev[i]
    return np.array(path[::-1], float)


def smooth(p, s=2.5):
    k = int(s * 3); g = np.exp(-np.arange(-k, k + 1) ** 2 / (2 * s * s)); g /= g.sum()
    pad = np.vstack([np.repeat(p[:1], k, 0), p, np.repeat(p[-1:], k, 0)])
    return np.c_[np.convolve(pad[:, 0], g, 'valid'), np.convolve(pad[:, 1], g, 'valid')]


def order_piece(pts):
    """A skeleton piece's pixels in order along it (from one end)."""
    S = np.zeros((720, 1920), bool); S[pts[:, 1], pts[:, 0]] = True
    nb = lambda x, y: [(x + a, y + b) for a in (-1, 0, 1) for b in (-1, 0, 1) if (a or b) and 0 <= x + a < 1920 and 0 <= y + b < 720 and S[y + b, x + a]]
    ends = [tuple(p) for p in pts if len(nb(*p)) == 1]
    start = ends[0] if ends else tuple(pts[0])
    return mainpath(S, start)


def arclen(p):
    return np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]


def at(p, cum, s):
    return np.array([np.interp(s, cum, p[:, 0]), np.interp(s, cum, p[:, 1])])


def nearest(p, q):
    d = np.hypot(p[:, 0] - q[0], p[:, 1] - q[1]); return int(np.argmin(d))


def main():
    M, SP, RV = mask_js()
    B = (M > 0.5)
    n, lab, st, cen = cv2.connectedComponentsWithStats(B.astype(np.uint8), 8)
    comp = lambda x, y: lab[y, x]
    S = skeletonize(B)

    # the rings: the longest line through each dial's skeleton, from its top end
    rings = {}
    for side, top in (('L', (707, 46)), ('R', (1217, 46))):
        c = comp(*top)
        p = mainpath(S & (lab == c), top)
        if side == 'L':                                                    # stop where the bottom line meets "mph"
            k = np.where((p[:, 1] < 630) & (p[:, 0] > 380) & (np.arange(len(p)) > len(p) // 2))[0]
            p = p[:k[0]] if len(k) else p
        rings[side] = smooth(p, 10.0)
    # the small gauges' labels, unit and icon, kept out of their arcs
    boxes0 = np.zeros((720, 1920), np.uint8)
    for side in SMALL:
        for (x, y), hw in zip(SMALL[side], (30, 30, 22)): cv2.rectangle(boxes0, (x - hw, y - 18), (x + hw, y + 18), 1, -1)
    for x, y, hw, hh in TEXT_BOXES[:3]: cv2.rectangle(boxes0, (x - hw, y - hh), (x + hw, y + hh), 1, -1)
    # the small gauges' arcs
    arcs = {}
    for side, pick in (('fuel', (lambda x: x < 200)), ('batt', (lambda x: x > 1720))):
        big = [i for i in range(1, n) if st[i][4] > 5000 and pick(cen[i][0]) and cen[i][1] > 430]
        c = big[0]
        Sa = S & (lab == c) & (boxes0 == 0)          # the arc alone: not through its labels, the unit or the icon merged into it
        n3, lab3, st3, _ = cv2.connectedComponentsWithStats(Sa.astype(np.uint8), 8)
        big3 = 1 + int(np.argmax(st3[1:, 4]))
        Sa = lab3 == big3
        ys, xs = np.nonzero(Sa)
        top = (xs[np.argmin(ys)], ys.min())
        arcs[side] = smooth(mainpath(Sa, top), 9.0)

    # numbers' boxes (not line art): the scale numbers, the small gauges' labels, the units and icons
    nums = []
    for fr, x, y in SP: v = str(int(round(fr * 200))); nums.append(('s', v, x, y, 8 + 12 * len(v), 19))
    for fr, x, y in RV: v = str(int(round(fr * 8))); nums.append(('r', v, x, y, 16, 24))
    boxes = np.zeros((720, 1920), np.uint8)
    for _, _, x, y, hw, hh in nums: cv2.rectangle(boxes, (int(x - hw), int(y - hh)), (int(x + hw), int(y + hh)), 1, -1)
    for side in SMALL:
        for (x, y), hw in zip(SMALL[side], (30, 30, 22)): cv2.rectangle(boxes, (x - hw, y - 18), (x + hw, y + 18), 1, -1)
    for x, y, hw, hh in TEXT_BOXES: cv2.rectangle(boxes, (x - hw, y - hh), (x + hw, y + hh), 1, -1)

    # the other lines: the skeleton less the rings, the arcs and the boxes, in pieces
    used = np.zeros((720, 1920), np.uint8)
    for p in list(rings.values()) + list(arcs.values()): cv2.polylines(used, [p.astype(np.int32)], False, 1, 9)
    rest = S & (used == 0) & (boxes == 0)
    rest[H:] = False
    m2, lab2, st2, _ = cv2.connectedComponentsWithStats(rest.astype(np.uint8), 8)
    pieces = []
    for i in range(1, m2):
        if st2[i][4] < 4: continue
        ys, xs = np.nonzero(lab2 == i)
        p = order_piece(np.c_[xs, ys])
        if len(p) < 60 or p[:, 1].min() < 590 or not (500 < p[:, 0].mean() < 1420): continue    # only the bottom lines towards the middle (ticks, the lines under the speed and gear are drawn below)
        pieces.append(smooth(p, 2.0))

    # draw: cairo, antialiased, at the panel's size
    surf = cairo.ImageSurface(cairo.FORMAT_A8, W, 720)
    cx = cairo.Context(surf)
    cx.set_line_cap(cairo.LINE_CAP_ROUND); cx.set_line_join(cairo.LINE_JOIN_ROUND)

    def stroke(p, w, a=1.0):
        cx.set_source_rgba(0, 0, 0, a); cx.set_line_width(w)
        cx.move_to(*p[0])
        for q in p[1:]: cx.line_to(*q)
        cx.stroke()
    # each ring and small gauge: the bright line, and BMW's thinner second line just outside it with a dark gap between
    def outward(p, centre):
        t = np.gradient(p, axis=0); t /= np.linalg.norm(t, axis=1)[:, None]; nrm = np.c_[-t[:, 1], t[:, 0]]
        nrm *= -np.sign(((np.array(centre) - p) * nrm).sum(1))[:, None]
        return nrm
    for p, c, k in ((rings['L'], (470, 380), 1.0), (rings['R'], (1450, 380), 1.0), (arcs['fuel'], (300, 560), 0.8), (arcs['batt'], (1620, 560), 0.8)):
        stroke(p + outward(p, c) * RAIL[0] * k, RAIL[1] * k, RAIL[2])
        stroke(p, RING_W * k)
    for p in pieces: stroke(p, TICK_W, 0.92)
    surf.flush()
    art = np.frombuffer(surf.get_data(), np.uint8).reshape(720, surf.get_stride())[:, :W].astype(np.float32) / 255

    # the glow inside each ring and each small gauge's arc (BMW's lit band), and the panels
    glow = np.zeros((720, W), np.float32)
    ribbon = np.zeros((720, W), np.float32)
    for p, far in ((rings['L'], [[760, 640], [760, 46]]), (rings['R'], [[1160, 640], [1160, 46]]),
                   (arcs['fuel'], [[260, 660], [260, 440]]), (arcs['batt'], [[1660, 660], [1660, 440]])):
        line = np.full((720, W), 255, np.uint8); cv2.polylines(line, [p.astype(np.int32)], False, 0, 1)
        d = cv2.distanceTransform(line, cv2.DIST_L2, 5)
        inside = np.zeros((720, W), np.uint8); cv2.fillPoly(inside, [np.vstack([p, far]).astype(np.int32)], 1)
        a, pk, fall = GLOW
        g = a * np.exp(-np.maximum(d - pk, 0) / fall) * np.clip((d - 2) / (pk - 2), 0, 1) * inside
        if p is arcs['fuel'] or p is arcs['batt']: g *= 0.7
        glow = np.maximum(glow, g)
        # BMW's ribbon: a lit band of a set width inside the ring, brightest a third of the way in, with a crisp line along
        # its inner edge (the photo close up). The soft glow above alone read as a smear; this is what gives it its body.
        rw, lo, hi, ew = RIBBON
        if p is arcs['fuel'] or p is arcs['batt']: rw, hi = rw * 0.55, hi * 0.85
        f = np.clip(d / rw, 0, 1)
        band = (lo + (hi - lo) * np.exp(-((f - 0.34) / 0.30) ** 2)) * (d <= rw) * inside
        band = np.maximum(band, hi * 1.25 * np.clip(1 - np.abs(d - rw) / ew, 0, 1) * inside)   # the inner edge line
        ribbon = np.maximum(ribbon, band)
    pan = np.zeros((720, W), np.uint8)
    ys, xs = np.mgrid[0:720, 0:W]
    for side in 'LR':
        m = np.zeros((720, W), np.uint8); cv2.fillPoly(m, [cv2.convexHull(np.array(PANEL_OUT[side], np.int32))], 255)
        c = CHEV[side]
        xl = lambda a, b: a[0] + (b[0] - a[0]) * (ys - a[1]) / (b[1] - a[1])
        if side == 'L': keep = xs < np.maximum(xl(c[0], c[1]), xl(c[2], c[3]))
        else: keep = xs > np.minimum(xl(c[0], c[1]), xl(c[2], c[3]))
        pan = np.maximum(pan, m * keep)
    pan = cv2.GaussianBlur(pan.astype(np.float32) / 255, (0, 0), 0.7)
    glow *= (1 - pan)
    ribbon *= (1 - pan * 0.45)
    lines = np.maximum(np.maximum(art, glow), ribbon)
    art_bloom_src = art.copy()          # the lines alone: what glows (the rings' inner glow is soft already)
    lines_static = np.zeros((720, W), np.float32)
    at_ = np.zeros((AT_H, W), np.uint8)
    at_[:H] = np.clip(lines[:H] * 255, 0, 255).astype(np.uint8)
    # rows 1320..1649 at half size: the panels (x 0..959) and the coloured marks' scale value (x 960..1919)
    at_[2 * H:2 * H + H // 2, :W // 2] = np.clip(cv2.resize(pan[:H], (W // 2, H // 2), interpolation=cv2.INTER_AREA) * 255, 0, 255).astype(np.uint8)

    # the needles' paths: at each number its tick's foot on the ring and the number; between them along the ring
    # BMW's marks hang from the ring on its inside: a V at each number, a short stub between two (the photo); in the mask they
    # show as the ring's white reaching further in. Measured along each ring: how far in the white goes past the line.
    def notches(P, centre):
        t = np.gradient(P, axis=0); t /= np.linalg.norm(t, axis=1)[:, None]; nrm = np.c_[-t[:, 1], t[:, 0]]
        nrm *= np.sign(((np.array(centre) - P) * nrm).sum(1))[:, None]
        ext = np.zeros(len(P))
        for i in range(len(P)):
            for d in np.arange(3, 24, 0.5):
                q = P[i] + nrm[i] * d; x, y = int(q[0]), int(q[1])
                if 0 <= x < W and 0 <= y < 720 and M[y, x] > 0.45: ext[i] = d
                elif d > 5: break
        cum = arclen(P); pk = []
        for i in range(3, len(P) - 3):
            if ext[i] >= 10.5 and ext[i] == ext[max(0, i - 6):i + 7].max():
                if pk and cum[i] - cum[pk[-1]] < 12:
                    if ext[i] > ext[pk[-1]]: pk[-1] = i
                else: pk.append(i)
        return nrm, ext, pk
    MARKS = {}

    def scale(side, P, nums_, zero_dir):
        cum = arclen(P)
        nrm, ext, pk = notches(P, (470, 380) if side == 'L' else (1450, 380))
        major = [i for i in pk if ext[i] >= 17]
        anchors = []
        for k, (fr, x, y) in enumerate(nums_):
            if k == 0:
                # the 0: from it back along BMW's needle (the photo, parked) until it meets the ring
                d = np.array(zero_dir, float); d /= np.hypot(*d)
                d = -d if side == 'L' else d * np.array([1, -1])
                best, bs = 1e9, 0
                for t in np.arange(0, 200, 0.5):
                    q = np.array([x, y]) + d * t
                    j = nearest(P, q); dd = np.hypot(*(P[j] - q))
                    if dd < best: best, bs = dd, cum[j]
                    if dd < 1.0: break
                anchors.append((fr, bs, x, y))
                continue
            # the number's V: the deepest mark before the last number's (the ring runs from its top end, so the scale's 0 is at
            # its far end) and near the number; the top number's is the ring's own end
            last = anchors[-1][1]
            cand = [i for i in major if cum[i] < last - 20 and np.hypot(*(P[i] - (x, y))) < 150]
            j = min(cand, key=lambda i: np.hypot(*(P[i] - (x, y)))) if cand else 0
            anchors.append((fr, cum[j], x, y))
        used = set(int(np.searchsorted(cum, a[1])) for a in anchors)
        MARKS[side] = {'major': [(P[int(np.searchsorted(cum, a[1]))], nrm[min(len(P) - 1, int(np.searchsorted(cum, a[1])))], (a[2], a[3])) for a in anchors],
                       'minor': [(P[i], nrm[i]) for i in pk if ext[i] < 17 and all(abs(cum[i] - cum[min(len(P) - 1, u)]) > 15 for u in used)]}
        anchors.sort(key=lambda a: a[0])
        out = []
        for i in range(101):
            f = i / 100.0
            fr = [a[0] for a in anchors]
            s = np.interp(f, fr, [a[1] for a in anchors])
            nx = np.interp(f, fr, [a[2] for a in anchors]); ny = np.interp(f, fr, [a[3] for a in anchors])
            r = at(P, cum, s)
            out.append([round(float(r[0]), 1), round(float(r[1]), 1), round(float(nx), 1), round(float(ny), 1)])
        return out
    needles = {
        'speed': scale('L', rings['L'], SP, ZERO_DIR),
        'rev': scale('R', rings['R'], RV, ZERO_DIR),
    }
    for side in ('fuel', 'batt'):
        P = arcs[side]; cum = arclen(P)
        lab_ = SMALL[side]                                    # top .. bottom = full .. empty
        anc = sorted([(1.0 - k * 0.5, cum[nearest(P, q)], q[0], q[1]) for k, q in enumerate(lab_)])
        out = []
        for i in range(51):
            f = i / 50.0
            s = np.interp(f, [a[0] for a in anc], [a[1] for a in anc])
            r = at(P, cum, s)
            nx = np.interp(f, [a[0] for a in anc], [a[2] for a in anc]); ny = np.interp(f, [a[0] for a in anc], [a[3] for a in anc])
            out.append([round(float(r[0]), 1), round(float(r[1]), 1), round(float(nx), 1), round(float(ny), 1)])
        needles[side] = out
    # the ticks, from each number's foot on the ring to the number (BMW's grey bars), and the small marks between numbers
    surf = cairo.ImageSurface(cairo.FORMAT_A8, W, 720); cx = cairo.Context(surf); cx.set_line_cap(cairo.LINE_CAP_ROUND)
    csurf = cairo.ImageSurface(cairo.FORMAT_A8, W, 720); cut = cairo.Context(csurf)
    def taper(a, b, w0, w1, alpha):
        d = b - a; L = np.hypot(*d); u = d / L; nrm = np.array([-u[1], u[0]])
        cx.set_source_rgba(0, 0, 0, alpha)
        cx.move_to(*(a + nrm * w0 / 2)); cx.line_to(*(b + nrm * w1 / 2)); cx.line_to(*(b - nrm * w1 / 2)); cx.line_to(*(a - nrm * w0 / 2)); cx.close_path(); cx.fill()
    for side in ('L', 'R'):
        for r, nv, num_ in MARKS[side]['major']:
            r = np.array(r); nv = np.array(nv); tg = np.array([-nv[1], nv[0]])
            # BMW's tick (the photo, close up): along the sides of a dial a grey bar from the ring to the number, a dark slot cut
            # into the bright line where it meets it; along the top (the ring nearly level) a U hanging from the ring and a
            # thin, faint line from it to the number
            n_ = np.array(num_, float); u = (n_ - r) / np.hypot(*(n_ - r)); tg = np.array([-u[1], u[0]])
            top = r[1] < 90
            cx.set_line_cap(cairo.LINE_CAP_BUTT)
            if top:
                # the U hangs straight in from the ring (its normal), the faint line leaves its bottom for the number
                nn = nv / np.hypot(*nv); tn = np.array([-nn[1], nn[0]]); r0 = r + nn * (RING_W / 2 - 0.5)
                cx.set_source_rgba(0, 0, 0, 1.0); cx.set_line_width(1.8)
                d = r0 + nn * 10
                cx.move_to(*(r0 + tn * 4.5)); cx.line_to(*(d + tn * 4.5)); cx.curve_to(*(d + tn * 4.5 + nn * 3.5), *(d - tn * 4.5 + nn * 3.5), *(d - tn * 4.5)); cx.line_to(*(r0 - tn * 4.5)); cx.stroke()
                base = d + nn * 3; u = (n_ - base) / np.hypot(*(n_ - base))
                end, w0, w1, al = n_ - u * 30, 2.4, 1.8, 0.50
            else:
                base, end, w0, w1, al = r + u * (RING_W / 2 + 1.0), n_ - u * 28, TICK[0], TICK[1], TICK[2]
                cut.set_source_rgba(0, 0, 0, 1.0); cut.set_line_width(3.0); cut.move_to(*(r - u * 0.5)); cut.line_to(*(r + u * (RING_W / 2 + 0.5))); cut.stroke()
            # one tapered piece, fading a quarter towards the number
            uu = (end - base) / np.hypot(*(end - base)); tt = np.array([-uu[1], uu[0]])
            g = cairo.LinearGradient(base[0], base[1], end[0], end[1]); g.add_color_stop_rgba(0, 0, 0, 0, al); g.add_color_stop_rgba(1, 0, 0, 0, al * 0.90)
            cx.set_source(g)
            cx.move_to(*(base + tt * w0 / 2)); cx.line_to(*(end + tt * w1 / 2)); cx.line_to(*(end - tt * w1 / 2)); cx.line_to(*(base - tt * w0 / 2)); cx.close_path(); cx.fill()
            cx.set_line_cap(cairo.LINE_CAP_ROUND)
        for r, nv in MARKS[side]['minor']:
            r = np.array(r); nv = np.array(nv)
            cx.set_source_rgba(0, 0, 0, 0.95); cx.set_line_width(MINOR[1])
            cx.move_to(*(r - nv * 1)); cx.line_to(*(r + nv * MINOR[0])); cx.stroke()
    # the small gauges: at each label a short mark into the arc and BMW's grey line towards the label
    for key in ('fuel', 'batt'):
        T = np.array(needles[key])
        for i in (0, 25, 50):
            r, n_ = T[i, :2], T[i, 2:]
            u = (n_ - r) / np.hypot(*(n_ - r)); end = n_ - u * 30
            cx.set_source_rgba(0, 0, 0, 0.95); cx.set_line_width(2.2)
            cx.move_to(*(r - u * 1)); cx.line_to(*(r + u * 7)); cx.stroke()
            L = np.hypot(*(end - r)); steps = max(2, int(L / 2))
            for k in range(steps):
                a0 = r + (end - r) * k / steps; a1 = r + (end - r) * (k + 1) / steps
                cx.set_source_rgba(0, 0, 0, 0.5 * (1 - 0.45 * k / steps)); cx.set_line_width(2.6 - 0.8 * k / steps)
                cx.move_to(*a0); cx.line_to(*a1); cx.stroke()
    # the lines under the speed and the gear: BMW's bright bar and double dash at the outer end
    for x0, x1, y, dirn in ((282, 572, 411.5, 1), (1640, 1342, 410.5, -1)):
        cx.set_source_rgba(0, 0, 0, 0.9); cx.set_line_width(2.4)
        cx.move_to(x0 + dirn * 60, y); cx.line_to(x1, y); cx.stroke()
        cx.set_source_rgba(0, 0, 0, 1.0); cx.set_line_width(5.2)
        cx.move_to(x0 + dirn * 22, y); cx.line_to(x0 + dirn * 62, y); cx.stroke()
        cx.set_line_width(1.6)
        for dy in (-2.4, 2.4):
            cx.move_to(x0, y + dy); cx.line_to(x0 + dirn * 16, y + dy); cx.stroke()
    surf.flush()
    tk = np.frombuffer(surf.get_data(), np.uint8).reshape(720, surf.get_stride())[:, :W]
    csurf.flush(); cutm = np.frombuffer(csurf.get_data(), np.uint8).reshape(720, csurf.get_stride())[:, :W].astype(np.float32) / 255
    art_bloom_src = art_bloom_src * (1 - cutm * 0.85)
    at_[:H] = np.maximum((at_[:H].astype(np.float32) * (1 - cutm[:H] * 0.85)).astype(np.uint8), tk[:H])
    # where each scale's coloured marks go (rows 1320..1979): the value along the scale (1..255) in a band beside the line,
    # 0 elsewhere; the shader draws BMW's red and yellow dashes outside the rev scale from the redline, and the small gauges'
    # red zones (fuel nearly empty, battery nearly flat) inside their arcs
    band = np.zeros((720, W), np.uint8)
    def mark(key, off, wid, f0, f1, n):
        T = np.array(needles[key]); m = len(T) - 1
        for i in range(int(f0 * m), int(f1 * m)):
            a, b = T[i], T[i + 1]
            ua = (a[2:] - a[:2]) / np.hypot(*(a[2:] - a[:2])); ub = (b[2:] - b[:2]) / np.hypot(*(b[2:] - b[:2]))
            q = np.array([a[:2] + ua * off, b[:2] + ub * off, b[:2] + ub * (off + wid), a[:2] + ua * (off + wid)])
            cv2.fillConvexPoly(band, q.round().astype(np.int32), int(1 + 254 * i / m))
    mark('rev', -15, 7, 0.70, 1.0, 0)
    mark('fuel', 5, 6, 0.0, 0.16, 0)
    mark('batt', 5, 6, 0.0, 0.16, 0)
    mark('batt', 5, 6, 0.84, 1.0, 0)          # the oil's hot end (a car without a high-voltage battery: red there, blue at the cold end)
    at_[2 * H:2 * H + H // 2, W // 2:] = cv2.resize(band[:H], (W // 2, H // 2), interpolation=cv2.INTER_NEAREST)

    # the numbers and words, drawn into the atlas so BMW colour reaches them as it does BMW's own (the owner, Dec 25 2026: "i
    # also want this to work with the colour wheel"), rows 660..1319: the ones shown by default (mph | the rev numbers | the
    # battery's 100 50 0) in their places; the others (km/h | the power meter's words | the oil temperature's 150 100 50)
    # moved by an offset per group into room left free (the shader reads them there instead: mh_geo.js alt)
    A = np.zeros((720, W), np.float32)
    for v, x, y in [(int(round(fr * 200)), x, y) for fr, x, y in SP]: label(A, str(v), 'num', x, y)
    for v, x, y in [(int(round(fr * 8)), x, y) for fr, x, y in RV]: label(A, str(v), 'rev', x, y)
    for s_, (x, y) in zip(('100', '50', '0'), SMALL['batt']): label(A, s_, 'gl', x, y)
    label(A, 'mph', 'unit', 527, 607)
    label(A, '%', 'unit', 1902, 585); battery(A, 1887, 616)
    G = {k: np.zeros((720, W), np.float32) for k in ('L', 'R', 'G')}
    for v, x, y in [(int(round(fr * 200)), x, y) for fr, x, y in SP]: label(G['L'], str(int(round(v / 200 * 300))), 'num', x, y)
    label(G['L'], 'km/h', 'unit', 462, 623)
    RT = np.array(needles['rev'])
    for word, f_ in (('CHARGE', 0.07), ('READY', 0.25), ('eDRIVE', 0.80)):      # eDRIVE high, clear of the right-hand menu
        i = int(round(f_ * 100)); label(G['R'], word, 'word', RT[i, 2] - (20 if word != 'READY' else 0), RT[i, 3])
    for s_, (x, y) in zip(('150', '100', '50'), SMALL['batt']): label(G['G'], s_, 'gl', x, y)
    label(G['G'], '°C', 'unit', 1900, 585); oilcan(G['G'], 1887, 616)
    alt = {}
    A0 = A.copy(); Gall = np.maximum(np.maximum(G['L'], G['R']), G['G'])
    for k in ('L', 'R', 'G'):
        g = G[k][:H] > 0.01
        ys_, xs_ = np.nonzero(g)
        x0, x1, y0, y1 = xs_.min(), xs_.max(), ys_.min(), ys_.max()
        busy = cv2.dilate((A[:H] > 0.01).astype(np.uint8), np.ones((41, 41), np.uint8)) > 0
        found = None
        for dy in sorted(range(-640, 641, 10), key=abs):
            for dx in sorted(range(-1900, 1901, 10), key=abs):
                if x0 + dx < 2 or x1 + dx > W - 3 or y0 + dy < 2 or y1 + dy > H - 3: continue
                if busy[ys_ + dy, xs_ + dx].any(): continue
                found = (dx, dy); break
            if found: break
        dx, dy = found
        A[:H] = np.maximum(A[:H], np.roll(np.roll(G[k][:H], dy, 0), dx, 1))
        alt[k] = [int(dx), int(dy)]
    # the static words and labels: the fuel gauge's, the rev scale's unit, the oil / battery mark
    for s_, (x, y) in zip(('1', '1/2', '0'), SMALL['fuel']): label(lines_static, s_, 'gl', x, y)
    label(lines_static, '1/min x1000', 'unit', 1420, 621)
    pump(lines_static, 18, 607)
    def bloom(a):
        return np.maximum(a, cv2.GaussianBlur(a, (0, 0), BLOOM[0]) * BLOOM[1] * 2.2)
    at_[:H] = np.clip(np.maximum(at_[:H].astype(np.float32) / 255, bloom(np.maximum(lines_static[:H], art_bloom_src[:H]))) * 255, 0, 255).astype(np.uint8)
    at_[H:2 * H] = np.clip(bloom(A[:H]) * 255, 0, 255).astype(np.uint8)
    # where each pixel is along its scale (0..1, 1..255; 0 off the dials), for BMW colour's fades from each dial's 0 to its top
    fr = np.zeros((FR_H, FR_W), np.uint8)
    pts, val = [], []
    for key in ('speed', 'rev'):
        T = np.array(needles[key]); m = len(T) - 1
        for i in range(len(T)):
            for t in np.linspace(-0.2, 1.1, 14):
                pts.append(T[i, :2] + (T[i, 2:] - T[i, :2]) * t); val.append(i / m)
    for key in ('fuel', 'batt'):
        T = np.array(needles[key]); m = len(T) - 1
        for i in range(len(T)):
            for t in np.linspace(-0.3, 1.0, 10):
                pts.append(T[i, :2] + (T[i, 2:] - T[i, :2]) * t); val.append(i / m)
    pts = np.array(pts) / 4.0; val = np.array(val)
    from scipy.spatial import cKDTree
    tree = cKDTree(pts)
    gy, gx = np.mgrid[0:FR_H, 0:FR_W]
    d, j = tree.query(np.c_[gx.ravel() + 0.5, gy.ravel() + 0.5])
    fv = np.where(d < 12, 1 + 254 * val[j], 0).reshape(FR_H, FR_W)
    fr[:] = np.clip(fv, 0, 255).astype(np.uint8)
    at_[2 * H + H // 2:2 * H + H // 2 + FR_H, :FR_W] = fr
    # where the numbers shown by default are (x 480..959) and where the others belong (x 960..1439), a quarter of the size,
    # so the moved ones never show in the default's place and the reverse
    zone = lambda a: cv2.resize(cv2.dilate((a[:H] > 0.01).astype(np.uint8) * 255, np.ones((13, 13), np.uint8)), (FR_W, FR_H), interpolation=cv2.INTER_AREA)
    at_[2 * H + H // 2:2 * H + H // 2 + FR_H, FR_W:2 * FR_W] = zone(A0)
    at_[2 * H + H // 2:2 * H + H // 2 + FR_H, 2 * FR_W:3 * FR_W] = zone(Gall)
    save_art('mh-sky', W, AT_H, at_.tobytes())

    geo = {'speed': [[int(round(fr * 200)), round(x, 1), round(y, 1)] for fr, x, y in SP],
           'rev': [[int(round(fr * 8)), round(x, 1), round(y, 1)] for fr, x, y in RV],
           'fuelLabels': [['1', 70, 470], ['1/2', 104, 547], ['0', 160, 603]],
           'battLabels': [['100', 1840, 476], ['50', 1816, 545], ['0', 1763, 600]],
           'needles': needles, 'alt': alt}
    js = ("'use strict';\n/**\n * mh_geo.js - generated by tools/bake_mh_art.py from BMW colour's mask of the owner's X3 M (shared/oem_tint_mask.js):\n"
          " * the scale numbers' places ([value, x, y] on the panel), the small gauges' labels, and each needle's path along its scale\n"
          " * ([ring x, y, number x, y] at even steps from 0 to the top: speed and revs 101, fuel and battery 51). Do not edit.\n */\n"
          "module.exports = " + json.dumps(geo, separators=(',', ':')) + ';\n')
    open(os.path.join(ROOT, 'shared', 'mh_geo.js'), 'w').write(js)
    print('rings', {k: len(v) for k, v in rings.items()}, 'pieces', len(pieces))

    fonts()
    if len(sys.argv) > 1: preview(sys.argv[1], at_, needles)


LABEL_FONTS = {
    'num': ('BarlowCondensed-Bold.ttf', 44, None, 1.0),      # the speed scale: 28 px tall, as BMW's (the photo)
    'rev': ('BarlowCondensed-Bold.ttf', 60, None, 1.0),      # the rev scale: 38 px, wider (the photo)
    'gl': ('BarlowCondensed-Bold.ttf', 34, None, 1.0),       # the small gauges
    'unit': ('BarlowSemiCondensed-Medium.ttf', 34, None, 1.0),
    'word': ('BarlowSemiCondensed-SemiBold.ttf', 28, None, 1.0),
}
_LF = {}


def label(plane, text, kind, x, y):
    """text centred at (x, y) on plane (max), in the label font kind, narrowed as BMW's; Orbitron's slashed zero as its O."""
    file, size, var, sx = LABEL_FONTS[kind]
    if kind not in _LF:
        f = ImageFont.truetype(os.path.join(SRC, file), size * 4)
        if var: f.set_variation_by_name(var)
        _LF[kind] = f
    f = _LF[kind]
    t = text.replace('0', 'O') if 'Orbitron' in file else text
    l, tp, r, b = f.getbbox(t)
    img = Image.new('L', (r - l + 16, b - tp + 16), 0)
    ImageDraw.Draw(img).text((8 - l, 8 - tp), t, font=f, fill=255)
    w = max(1, int(round(img.width * sx / 4))); h = max(1, int(round(img.height / 4)))
    a = np.asarray(img.resize((w, h), Image.LANCZOS), np.float32) / 255
    x0 = int(round(x - w / 2)); y0 = int(round(y - h / 2))
    ys0, xs0 = max(0, y0), max(0, x0); ys1, xs1 = min(plane.shape[0], y0 + h), min(plane.shape[1], x0 + w)
    plane[ys0:ys1, xs0:xs1] = np.maximum(plane[ys0:ys1, xs0:xs1], a[ys0 - y0:ys1 - y0, xs0 - x0:xs1 - x0])


def battery(plane, x, y):
    """A small battery, as BMW's own mark beside a battery gauge, centred at (x, y)."""
    surf = cairo.ImageSurface(cairo.FORMAT_A8, 40, 24); cx = cairo.Context(surf); cx.set_line_width(2.2)
    cx.rectangle(4, 5, 28, 14); cx.stroke(); cx.rectangle(32, 9, 4, 6); cx.fill(); cx.rectangle(8, 9, 12, 6); cx.fill()
    surf.flush(); a = np.frombuffer(surf.get_data(), np.uint8).reshape(24, surf.get_stride())[:, :40].astype(np.float32) / 255
    plane[y - 12:y + 12, x - 20:x + 20] = np.maximum(plane[y - 12:y + 12, x - 20:x + 20], a)


def pump(plane, x, y):
    """BMW's fuel mark beside the fuel gauge: a pump with its hose and the arrow to the filler side, centred at (x, y)."""
    surf = cairo.ImageSurface(cairo.FORMAT_A8, 40, 30); cx = cairo.Context(surf); cx.set_line_width(2.0)
    cx.rectangle(5, 5, 12, 20); cx.stroke(); cx.rectangle(7, 7, 8, 6); cx.fill()
    cx.move_to(17, 10); cx.line_to(21, 12); cx.line_to(21, 22); cx.line_to(24, 22); cx.line_to(24, 13); cx.stroke()
    cx.move_to(28, 11); cx.line_to(35, 15); cx.line_to(28, 19); cx.close_path(); cx.fill()
    surf.flush(); a = np.frombuffer(surf.get_data(), np.uint8).reshape(30, surf.get_stride())[:, :40].astype(np.float32) / 255
    x0 = max(0, x - 20); a = a[:, x0 - (x - 20):]
    plane[y - 15:y + 15, x0:x0 + a.shape[1]] = np.maximum(plane[y - 15:y + 15, x0:x0 + a.shape[1]], a)


def oilcan(plane, x, y):
    """BMW's oil temperature mark: a can with its spout and a drop, centred at (x, y)."""
    surf = cairo.ImageSurface(cairo.FORMAT_A8, 44, 26); cx = cairo.Context(surf); cx.set_line_width(2.0)
    cx.move_to(8, 9); cx.line_to(26, 9); cx.line_to(36, 6); cx.line_to(28, 19); cx.line_to(8, 19); cx.close_path(); cx.stroke()
    cx.move_to(12, 9); cx.line_to(12, 5); cx.move_to(8, 5); cx.line_to(16, 5); cx.stroke()
    cx.arc(39, 15, 2.2, 0, 6.3); cx.fill()
    surf.flush(); a = np.frombuffer(surf.get_data(), np.uint8).reshape(26, surf.get_stride())[:, :44].astype(np.float32) / 255
    plane[y - 13:y + 13, x - 22:x + 22] = np.maximum(plane[y - 13:y + 13, x - 22:x + 22], a)


def bake_font(name, file, size, chars, sx=1.0, weight=None, subs=None, stroke=0, shear=0.0):
    """As tools/bake_fonts.py bake(), each glyph narrowed to sx of its width and leaned by `shear` (x per y above the
    baseline): BMW's cluster numbers are narrower than the source's and lean about 12 degrees (his photo, Dec 26 2026)."""
    PAD, ATLAS_W = 2, 1024
    font = ImageFont.truetype(os.path.join(SRC, file), size)
    if weight: font.set_variation_by_name(weight)
    subs = subs or {}
    g = lambda c: subs.get(c, c)
    ink = [c for c in chars if c != ' ']
    boxes = {c: font.getbbox(g(c), anchor='ls', stroke_width=stroke) for c in ink}
    top = min(b[1] for b in boxes.values()); bottom = max(b[3] for b in boxes.values())
    height = bottom - top + 2 * PAD
    DIG = '0123456789'
    tab = max(font.getlength(g(d)) + 2 * stroke for d in DIG if d in chars) * sx if any(d in chars for d in DIG) else 0
    cells = []
    for c in chars:
        adv = (font.getlength(g(c)) + 2 * stroke) * sx
        if c == ' ': cells.append((c, None, 0, round(adv or size * 0.25))); continue
        l, _, r, _ = boxes[c]
        w0 = r - l + 2 * PAD
        base = PAD - top                               # the baseline in the cell
        lean = int(np.ceil(abs(shear) * max(base, height - base))) if shear else 0
        img = Image.new('L', (w0 + 2 * lean, height), 0)
        ImageDraw.Draw(img).text((lean + PAD - l, base), g(c), font=font, fill=255, anchor='ls', stroke_width=stroke, stroke_fill=255)
        if shear:
            a = np.array(img, np.float32)
            M = np.float32([[1, -shear, shear * base], [0, 1, 0]])
            img = Image.fromarray(cv2.warpAffine(a, M, (img.width, height), flags=cv2.INTER_LANCZOS4).clip(0, 255).astype(np.uint8))
        if sx != 1.0: img = img.resize((max(1, int(round(img.width * sx))), height), Image.LANCZOS)
        l -= lean
        shift = (tab - adv) / 2 if c in DIG else 0
        cells.append((c, img, round(l * sx - PAD + shift), round(tab if c in DIG else adv)))
    x = y = 0; placed = {}
    for c, img, ox, adv in cells:
        if img is None: continue
        if x + img.width > ATLAS_W: x, y = 0, y + height
        placed[c] = (x, y); x += img.width
    atlas = Image.new('L', (ATLAS_W, y + height), 0); glyphs = {}
    for c, img, ox, adv in cells:
        if img is None: glyphs[c] = {'x': 0, 'y': 0, 'w': 0, 'h': 0, 'ox': 0, 'advance': adv}; continue
        gx, gy = placed[c]; atlas.paste(img, (gx, gy))
        glyphs[c] = {'x': gx, 'y': gy, 'w': img.width, 'h': img.height, 'ox': ox, 'advance': adv}
    meta = {'source': file + (' narrowed to %.2f' % sx if sx != 1 else ''), 'size': size, 'cellHeight': height, 'baseline': PAD - top,
            'glyphs': glyphs, 'width': ATLAS_W, 'height': atlas.height, 'alpha': base64.b64encode(atlas.tobytes()).decode('ascii')}
    with open(os.path.join(HUD, 'fonts', name + '.json'), 'w') as f: json.dump(meta, f, separators=(',', ':'), ensure_ascii=False)
    print('font %-9s %3dpx cell %3d' % (name, size, height))


def fonts():
    D = '0123456789'
    # BMW's cluster numbers (his photo, Dec 26 2026): a narrow grotesque with flat terminals, leaning about 12 degrees, and a
    # plain oval zero. Orbitron (used until Dec 26) is a wide rounded face whose zero is slashed, so it was drawn as its O -- a
    # rounded box, which is why the speed and the gear looked wrong. Barlow Condensed is the closest free face we carry.
    LEAN = 0.21                                      # x per y above the baseline: BMW's lean
    bake_font('mh_num', 'BarlowCondensed-Bold.ttf', 40, D, 1.0, None, None, 0, LEAN)        # the speed scale: 25 px tall
    bake_font('mh_rev', 'BarlowCondensed-Bold.ttf', 54, D, 1.0, None, None, 0, LEAN)        # the rev scale: 34 px
    bake_font('mh_gl', 'BarlowCondensed-Bold.ttf', 34, D + '/', 1.0, None, None, 0, LEAN)   # the small gauges: 1, 1/2, 0
    bake_font('mh_speed', 'BarlowCondensed-Bold.ttf', 96, D + '-', 1.0, None, None, 1, LEAN)      # the big speed: 60 px
    bake_font('mh_gear', 'BarlowCondensed-Bold.ttf', 110, 'PRNDSM-' + D, 1.0, None, None, 1, LEAN)  # the gear letter: 64 px
    A = ''.join(chr(i) for i in range(32, 127)) + '\u00b0'
    bake_font('mh_unit', 'BarlowSemiCondensed-Medium.ttf', 34, A)                 # mph, 1/min x1000, %
    bake_font('mh_label', 'BarlowSemiCondensed-SemiBold.ttf', 27, A)              # CHARGE, READY, eDRIVE, the mode


def preview(photo, at_, needles):
    """The art over the owner's flattened photo (red) next to it, to check the lines sit on BMW's."""
    print('preview: see /tmp/mh_check.png')
    cv2.imwrite('/tmp/mh_art.png', at_[:H])


if __name__ == '__main__':
    main()
