#!/usr/bin/env python3
"""
ID8 Track (Dec 26 2026): BMW's ID8 M Sport cluster in its Track view (the owner, with BMCM's photos IMG_1557, speedo on the
left, and IMG_1559, a menu page in the left plate: "i want to create this as well exactly how the id8 cluster has been
created"). Both photos flattened to the panel (the first by the screen's corners, the second onto the first by 450 matched
points: they line up to a pixel); every shape measured off them by its colour into tools/trk_vec.json (outlines and colours,
no pixels), for tools/bake_trk_art.py.

    python3 tools/trk_extract.py art-src/trk/IMG_1557.jpg art-src/trk/IMG_1559.jpg

trk_vec.json: for each state, A (speedo) and B (a menu page or Waze in the left plate): plates (blue, each with its colours
top to bottom), cyan (the speed rail, the plate's brackets), red_fill (the rev band), red_line (its outlines and ticks),
white (the 0 block, the gauge bars); B's left plate's outline; the numbers' places.
"""
import json, os, sys
import cv2
import numpy as np
from PIL import Image, ImageOps

HERE = os.path.dirname(os.path.abspath(__file__))
W, H = 1920, 660
SCREEN = [[68, 612], [1393, 612], [1393, 1117], [68, 1117]]      # IMG_1557's lit screen, corner to corner (the panel 1920 x 720)
# the numbers (measured on the flattened photos): [text, x, y, cap]
SPEED = [(330, 535, 150), (270, 519, 205), (210, 496, 259), (150, 472, 313), (120, 497, 371), (90, 536, 429), (60, 575, 487), (30, 614, 545), (0, 655, 603)]
REV = [(8, 1525, 155), (7, 1493, 210), (6, 1458, 265), (5, 1424, 320), (4, 1384, 378), (3, 1353, 436), (2, 1317, 493), (1, 1276, 551), (0, 1246, 608)]
OIL = [('150', 1472, 440), ('°C', 1456, 480), ('100', 1421, 518), ('50', 1382, 596)]
OIL_ICON = (1406, 556)
FUEL_A = [('1', 405, 432), ('1/2', 472, 510), ('0', 507, 587)]
FUEL_A_ICON = (490, 548)
FUEL_B = [('1', 1647, 444), ('1/2', 1580, 520), ('0', 1544, 599)]
FUEL_B_ICON = (1568, 560)
UNITS = {'speed': (661, 103), 'rev': (1403, 106)}
# BMW's speed rail (A): its centre line, and the gauge bars: top end, bottom end (each 20 px wide, 4 segments)
RAIL = [[690, 121], [636, 121], [528, 314], [691, 601], [702, 612], [792, 612]]
BARS = {'oil': [[1534, 429], [1420, 611]], 'fuelA': [[367, 416], [477, 598]], 'fuelB': [[1686, 428], [1572, 610]]}
GAUGE_BOXES = [(1395, 415, 1560, 625), (350, 400, 495, 615), (1545, 415, 1710, 625)]
GEAR = (940, 334)
DIGIT = (975, 466)


def load(p): return cv2.cvtColor(np.asarray(ImageOps.exif_transpose(Image.open(p)).convert('RGB')), cv2.COLOR_RGB2BGR)


def flatten(pa, pb):
    a, b = load(pa), load(pb)
    ga, gb = cv2.cvtColor(a, cv2.COLOR_BGR2GRAY), cv2.cvtColor(b, cv2.COLOR_BGR2GRAY)
    ma = np.zeros_like(ga); ma[600:1130, 860:1400] = 255; ma[1060:1130, 0:500] = 255; ma[780:1060, 60:130] = 255
    mb = np.zeros_like(gb); mb[520:1070, 840:1400] = 255; mb[1000:1070, 0:500] = 255; mb[700:1000, 0:80] = 255
    s = cv2.SIFT_create(4000); ka, da = s.detectAndCompute(ga, ma); kb, db = s.detectAndCompute(gb, mb)
    m = [x for x, y in cv2.BFMatcher().knnMatch(db, da, k=2) if x.distance < 0.75 * y.distance]
    Hb, inl = cv2.findHomography(np.float32([kb[x.queryIdx].pt for x in m]), np.float32([ka[x.trainIdx].pt for x in m]), cv2.RANSAC, 3.0)
    print('IMG_1559 onto IMG_1557: %d of %d points' % (int(inl.sum()), len(m)))
    Ha = cv2.getPerspectiveTransform(np.float32(SCREEN), np.float32([[0, 0], [1920, 0], [1920, 720], [0, 720]]))
    return cv2.warpPerspective(a, Ha, (1920, 720), flags=cv2.INTER_CUBIC)[:H], cv2.warpPerspective(b, Ha @ Hb, (1920, 720), flags=cv2.INTER_CUBIC)[:H]


def outlines(mask, eps=0.9, holes=False, minA=12):
    cs, hi = cv2.findContours(mask.astype(np.uint8), cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
    out = []
    if hi is None: return out
    for i, c in enumerate(cs):
        if hi[0][i][3] != -1 or cv2.contourArea(c) < minA: continue
        rs = [cv2.approxPolyDP(c, eps, True).reshape(-1, 2).tolist()]
        j = hi[0][i][2]
        while holes and j != -1:
            if cv2.contourArea(cs[j]) >= minA: rs.append(cv2.approxPolyDP(cs[j], eps, True).reshape(-1, 2).tolist())
            j = hi[0][j][0]
        out.append(rs)
    return out


def stops(f, m, n=8):
    ys, xs = np.where(m)
    if not len(ys): return []
    y0, y1 = ys.min(), ys.max(); st = []
    for k in range(n):
        a = y0 + (y1 - y0) * k / n; b = y0 + (y1 - y0) * (k + 1) / n
        sl = m & (np.arange(H)[:, None] >= a) & (np.arange(H)[:, None] <= b)
        if sl.sum() > 8: st.append([round(float((a + b) / 2), 1)] + (np.median(f[sl], axis=0)[::-1] / 255.0).round(4).tolist())
    return st


def number_mask():
    m = np.zeros((H, W), np.uint8)
    boxes = [(x, y, 34 + 13 * len(str(t)), 17) for t, x, y in SPEED] + [(x, y, 24, 18) for t, x, y in REV]
    boxes += [(x, y, 8 + 13 * len(t), 16) for t, x, y in OIL + FUEL_A + FUEL_B] + [(OIL_ICON[0], OIL_ICON[1], 16, 14), (FUEL_A_ICON[0], FUEL_A_ICON[1], 16, 14), (FUEL_B_ICON[0], FUEL_B_ICON[1], 16, 14)]
    boxes += [(UNITS['speed'][0], UNITS['speed'][1], 34, 14), (UNITS['rev'][0], UNITS['rev'][1], 82, 14), (GEAR[0], GEAR[1], 70, 60), (DIGIT[0], DIGIT[1], 80, 34)]
    for x, y, hw, hh in boxes: cv2.rectangle(m, (int(x - hw), int(y - hh)), (int(x + hw), int(y + hh)), 1, -1)
    return m > 0


def state(f, nm, plate_out=None):
    hsv = cv2.cvtColor(f, cv2.COLOR_BGR2HSV); Hh, S, V = [hsv[..., i].astype(int) for i in range(3)]
    num = number_mask()
    blue = (Hh >= 98) & (Hh <= 124) & (S > 100) & (V > 50); blue[625:] = False
    cyan = (Hh >= 84) & (Hh < 98) & (S > 80) & (V > 100)
    redb = ((Hh < 10) | (Hh > 168)) & (S > 140) & (V > 150)
    redd = ((Hh < 10) | (Hh > 168)) & (S > 110) & (V > 45) & (V <= 150)
    white = (S < 70) & (V > 120) & ~num
    # drawn by the baker from their measured lines instead: the speed rail, the gauge bars (their pixels are left out here)
    for x0, y0, x1, y1 in GAUGE_BOXES: white[y0:y1, x0:x1] = False
    cyan[:, :800] &= np.arange(W)[None, :800] >= 0
    if plate_out is None: cyan[90:640, 480:800] = False
    red_ok = ~num; red_ok[:, :300] = False
    redb &= red_ok; redd &= red_ok
    if plate_out is not None:                       # B: nothing of the page's (text, the car) is the cluster's
        pm = np.zeros((H, W), np.uint8); cv2.fillPoly(pm, [np.int32(plate_out)], 1); pm = cv2.dilate(pm, np.ones((25, 25), np.uint8))
        white &= pm == 0; redb &= pm == 0; redd &= pm == 0
    white[:, :300] = False; white[625:] = False
    # the plates: each blue piece with its text and pictures filled in (outer outlines), its colours top to bottom
    # under the big speed's digit and unit the plate glows too pale to read as blue: closed there
    bc = cv2.morphologyEx(blue.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((45, 45), np.uint8)) > 0
    x0, y0 = DIGIT[0] - 80, DIGIT[1] - 34; blue[y0:y0 + 68, x0:x0 + 160] |= bc[y0:y0 + 68, x0:x0 + 160]
    b8 = cv2.morphologyEx(blue.astype(np.uint8), cv2.MORPH_OPEN, np.ones((2, 2), np.uint8))
    plates = []
    for rs in outlines(b8, 1.0, False, 700):
        pm = np.zeros((H, W), np.uint8); cv2.fillPoly(pm, [np.int32(rs[0])], 1)
        m2 = (pm > 0) & blue
        plates.append({'poly': rs[0], 'stops': stops(f, cv2.erode(m2.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0)})
    lines = {}
    for key, m, col in (('cyan', cyan, None), ('red_fill', redd, None), ('red_line', redb, None), ('white', white, None)):
        m8 = cv2.morphologyEx(m.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((2, 2), np.uint8))
        lines[key] = []
        for rs in outlines(m8, 0.7, True, 6):
            pm = np.zeros((H, W), np.uint8); cv2.fillPoly(pm, [np.int32(rs[0])], 1)
            mm = (pm > 0) & m
            if mm.sum() < 3: continue
            lines[key].append({'rings': rs, 'rgb': (np.median(f[mm], axis=0)[::-1] / 255.0).round(4).tolist(), 'stops': stops(f, mm, 6) if key in ('red_fill', 'white') else []})
    print('%s: plates %d, cyan %d, red fill %d, red lines %d, white %d' % (nm, len(plates), len(lines['cyan']), len(lines['red_fill']), len(lines['red_line']), len(lines['white'])))
    return dict(plates=plates, **lines)


def main(pa, pb):
    fa, fb = flatten(pa, pb)
    cv2.imwrite('/tmp/trk_fa.png', fa); cv2.imwrite('/tmp/trk_fb.png', fb)
    # B's left plate (where the menu and Waze go): its blue left of x 800, text and picture filled in
    hsv = cv2.cvtColor(fb, cv2.COLOR_BGR2HSV)
    bl = (hsv[..., 0] >= 98) & (hsv[..., 0] <= 124) & (hsv[..., 1] > 100) & (hsv[..., 2] > 50); bl[:, 800:] = False; bl[625:] = False
    # its own piece only (the dark seam keeps it apart from the hexagon), its text and picture inside its outline
    bl = cv2.morphologyEx(bl.astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    n, l, st, _ = cv2.connectedComponentsWithStats(bl); big = (l == l[380, 300]).astype(np.uint8)
    c = max(cv2.findContours(big, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)[0], key=cv2.contourArea)
    plate = cv2.approxPolyDP(cv2.convexHull(c), 2.0, True).reshape(-1, 2).tolist()
    SB = state(fb, 'B', plate)
    # the big left plate itself: its clean outline (the page's text bites into its edge on the photo), its colours kept
    for P in SB['plates']:
        if cv2.pointPolygonTest(np.float32(P['poly']).reshape(-1, 1, 2), (300.0, 380.0), False) >= 0:
            P['poly'] = plate
    out = {'A': state(fa, 'A'), 'B': SB, 'plate': plate,
           'speed': SPEED, 'rev': REV, 'oil': OIL, 'oil_icon': OIL_ICON, 'fuelA': FUEL_A, 'fuelA_icon': FUEL_A_ICON,
           'fuelB': FUEL_B, 'fuelB_icon': FUEL_B_ICON, 'units': UNITS, 'gear': GEAR, 'digit': DIGIT, 'rail': RAIL, 'bars': BARS,
           'rail_rgb': (np.median(fa[(cv2.cvtColor(fa, cv2.COLOR_BGR2HSV)[..., 0] >= 80) & (cv2.cvtColor(fa, cv2.COLOR_BGR2HSV)[..., 0] < 100) & (cv2.cvtColor(fa, cv2.COLOR_BGR2HSV)[..., 2] > 130)], axis=0)[::-1] / 255.0).round(4).tolist()}
    json.dump(out, open(os.path.join(HERE, 'trk_vec.json'), 'w'), separators=(',', ':'))
    print('trk_vec.json %d KB, left plate %d points' % (os.path.getsize(os.path.join(HERE, 'trk_vec.json')) // 1024, len(plate)))


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
