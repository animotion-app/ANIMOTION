#!/usr/bin/env python3
"""
BMW M (ID7) (Dec 26 2026): BMW's own iDrive 7 M cluster, measured off the owner's photo of his X3 M (IMG_1493) into clean
vector geometry, tools/m7_vec.json; tools/bake_m7_art.py draws the theme from that file alone.

    python3 tools/m7_extract.py photo.jpg

The photo is flattened to the panel by its 19 scale numbers onto where BMW colour's mask of the same dash has them
(shared/mh_geo.js; about 1 px rms). Taken from it: BMW's white line art as filled outlines (the rings' double line, the small
marks, the lines under the speed and the gear, the bottom lines, the small gauges), the two grey panels (their outer edge as
the photo has it, the bulges round the numbers' glow closed; the inner chevron two fitted lines; the flat foot), the
coloured zones (the fuel ring's red end, the oil ring's red and blue ends, the shift marks before 8), and the shading inside
each dial by distance from the ring. The ticks, numbers, needles and their glow are drawn from mh_geo.js (positions only).
"""
import json, os, subprocess, sys
import cv2
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
W, H = 1920, 660
PH = {'s': [(598, 1077), (494, 1075), (435, 1002), (388, 912), (362, 826), (427, 740), (505, 679), (594, 632), (695, 610), (793, 598), (890, 596)],
      'r': [None, (1818, 1085), (1888, 970), (1930, 855), (1873, 757), (1774, 683), (1657, 634), (1530, 614), (1400, 604)]}   # on the photo at 2212 wide


def geo():
    return json.loads(subprocess.check_output(['node', '-e', "process.stdout.write(JSON.stringify(require(%r)))" % os.path.join(HERE, '..', 'shared', 'mh_geo.js')]))


def flatten(img, G):
    s = img.shape[1] / 2212.0
    src, dst = [], []
    for (v, x, y), q in zip(G['speed'], PH['s']): src.append((q[0] * s, q[1] * s)); dst.append((x, y))
    for (v, x, y), q in zip(G['rev'], PH['r']):
        if q: src.append((q[0] * s, q[1] * s)); dst.append((x, y))
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY); src2 = []
    for (x, y) in src:                                  # each number's bright centroid near the first guess
        r = int(40 * s); x0, y0 = int(x - r), int(y - r); win = gray[y0:y0 + 2 * r, x0:x0 + 2 * r]
        _, b = cv2.threshold(win, 200, 255, cv2.THRESH_BINARY); n, l, st, c = cv2.connectedComponentsWithStats(b)
        ok = [k for k in range(1, n) if st[k, 4] > 30 and np.hypot(c[k, 0] - r, c[k, 1] - r) < r * 0.8]
        if ok: ys, xs = np.where(np.isin(l, ok)); src2.append((x0 + xs.mean(), y0 + ys.mean()))
        else: src2.append((x, y))
    Hm, _ = cv2.findHomography(np.float32(src2), np.float32(dst), 0)
    pr = cv2.perspectiveTransform(np.float32(src2)[None], Hm)[0]
    print('flattened: %.1f px rms' % np.sqrt((np.linalg.norm(pr - np.float32(dst), axis=1) ** 2).mean()))
    return cv2.warpPerspective(img, Hm, (W, 720), flags=cv2.INTER_AREA)[:H]


def rings_of(mask, holes=True):
    """filled outlines of a mask: [{'rings': [outer, hole, ...]}], each ring a list of [x, y]"""
    cs, hi = cv2.findContours(mask.astype(np.uint8), cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
    out = []
    if hi is None: return out
    for i, c in enumerate(cs):
        if hi[0][i][3] != -1 or cv2.contourArea(c) < 4: continue
        rs = [cv2.approxPolyDP(c, 0.45, True).reshape(-1, 2).tolist()]
        j = hi[0][i][2]
        while holes and j != -1:
            if cv2.contourArea(cs[j]) >= 2: rs.append(cv2.approxPolyDP(cs[j], 0.45, True).reshape(-1, 2).tolist())
            j = hi[0][j][0]
        out.append({'rings': rs})
    return out


def main(photo):
    G = geo()
    f = flatten(cv2.imread(photo), G)
    hsv = cv2.cvtColor(f, cv2.COLOR_BGR2HSV); Hh, S, V = [hsv[..., i].astype(int) for i in range(3)]
    # what isn't line art: the numbers and words, the live speed, gear and needles, the map, the badge, BMW's lamps
    ex = np.zeros((H, W), np.uint8)
    for v, x, y in G['speed']: cv2.rectangle(ex, (int(x - 38), int(y - 22)), (int(x + 38), int(y + 22)), 1, -1)
    for v, x, y in G['rev']: cv2.rectangle(ex, (int(x - 26), int(y - 28)), (int(x + 26), int(y + 28)), 1, -1)
    for t, x, y in G['fuelLabels'] + G['battLabels']: cv2.rectangle(ex, (int(x - 30), int(y - 20)), (int(x + 30), int(y + 20)), 1, -1)
    for r in [(480, 140, 1230, 560), (520, 320, 710, 380), (1300, 595, 1530, 640), (1440, 555, 1530, 600), (1245, 575, 1295, 640), (480, 575, 560, 640),
              (1830, 215, 1890, 265), (1880, 560, 1920, 630), (0, 580, 40, 620), (830, 140, 1090, 190), (1290, 315, 1405, 390), (700, 535, 870, 605)]:
        cv2.rectangle(ex, r[:2], r[2:], 1, -1)
    white = (V > 150) & (S < 70) & (ex == 0)
    white = cv2.morphologyEx(white.astype(np.uint8), cv2.MORPH_OPEN, np.ones((2, 2), np.uint8)) > 0
    n, l, st, _ = cv2.connectedComponentsWithStats(white.astype(np.uint8))
    white = np.isin(l, [k for k in range(1, n) if st[k, 4] >= 6])
    # the panels: smooth mid grey with low saturation; closed over the numbers' glow; the chevron fitted; a flat foot
    bl = cv2.blur(V.astype(np.float32), (15, 15)); bs = cv2.blur(S.astype(np.float32), (15, 15))
    hp = cv2.blur(cv2.absdiff(V.astype(np.float32), cv2.blur(V.astype(np.float32), (7, 7))), (11, 11))
    red = ((Hh < 10) | (Hh > 170)) & (S > 80) & (V > 60)
    pan0 = ((bl > 56) & (bl < 84) & (bs < 40)).astype(np.uint8); pan0[:, 760:1160] = 0
    pan0 = cv2.morphologyEx(pan0, cv2.MORPH_OPEN, np.ones((9, 9), np.uint8))
    yy, xx = np.mgrid[0:H, 0:W]; panels = {}
    for side, (x0, x1) in (('L', (150, 760)), ('R', (1160, 1760))):
        m = pan0.copy(); m[:, :x0] = 0; m[:, x1:] = 0
        rg = red & (hp > 3.0); rg[:, :x0] = 0; rg[:, x1:] = 0; rg[:420] = 0; rg[600:] = 0
        m = cv2.morphologyEx((m | rg).astype(np.uint8), cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (31, 31)))
        n, l, st, _ = cv2.connectedComponentsWithStats(m); m = (l == 1 + np.argmax(st[1:, 4])).astype(np.uint8)
        m = cv2.morphologyEx(m, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (15, 15)))
        c = max(cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)[0], key=cv2.contourArea)[:, 0, :].astype(np.float32)
        k = 9; c = np.stack([np.convolve(np.r_[c[-k:, i], c[:, i], c[:k, i]], np.ones(2 * k + 1) / (2 * k + 1), 'valid') for i in (0, 1)], 1)
        A = np.zeros((H + 200, W + 200), np.uint8); cv2.fillPoly(A, [c.astype(np.int32) + 100], 1)
        A = cv2.morphologyEx(A, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (71, 71)))[100:-100, 100:-100]
        o = np.zeros((H, W), np.uint8); cv2.fillPoly(o, [c.astype(np.int32)], 1); inn = []
        for y in range(125, 575, 4):
            xs = np.where(o[y] > 0)[0]
            if len(xs): inn.append((xs.max() if side == 'L' else xs.min(), y))
        inn = np.array(inn, np.float32); j = np.argmin(inn[:, 0]) if side == 'L' else np.argmax(inn[:, 0]); ym = inn[j, 1]
        fit = lambda p: cv2.fitLine(p, cv2.DIST_HUBER, 0, 0.01, 0.01).ravel()
        Lu, Ll = fit(inn[inn[:, 1] < ym - 8]), fit(inn[inn[:, 1] > ym + 8])
        xat = lambda L, y: L[2] + (y - L[3]) * L[0] / L[1]
        xin = np.maximum(xat(Lu, yy), xat(Ll, yy)) if side == 'L' else np.minimum(xat(Lu, yy), xat(Ll, yy))
        yb = float(np.median(c[c[:, 1] > 560][:, 1]))
        p = ((A > 0) & ((xx <= xin) if side == 'L' else (xx >= xin)) & (yy <= yb)).astype(np.uint8)
        cc = max(cv2.findContours(p, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)[0], key=cv2.contourArea)
        panels[side] = cv2.approxPolyDP(cc, 0.6, True).reshape(-1, 2).tolist()
    pm = np.zeros((H, W), np.uint8)
    for s in 'LR': cv2.fillPoly(pm, [np.int32(panels[s])], 1)
    # the lines under the speed and gear cross the panels: there only those (a thin band), elsewhere on the panels nothing
    band = np.zeros((H, W), bool); band[396:420, 250:760] = True; band[396:420, 1160:1640] = True
    white &= (pm == 0) | (band & (V > 120) & (S < 45))
    white |= (pm > 0) & band & (V > 120) & (S < 45) & (ex == 0)
    # BMW's ring is a chrome tube: its grey body round the bright line (drawn under it)
    body = (V > 88) & (S < 70) & (ex == 0) & (pm == 0) & ~white
    body &= cv2.dilate(white.astype(np.uint8), np.ones((7, 7), np.uint8)) > 0
    body = cv2.morphologyEx(body.astype(np.uint8), cv2.MORPH_OPEN, np.ones((2, 2), np.uint8)) > 0
    # the coloured zones: the shift marks (above the rev scale's 7..8) and the small gauges' ends (touching their rings)
    redm = ((Hh < 10) | (Hh > 168)) & (S > 120) & (V > 110); yel = (Hh >= 12) & (Hh <= 35) & (S > 120) & (V > 140); blu = (Hh >= 95) & (Hh <= 125) & (S > 120) & (V > 120)
    zones = []
    top = np.zeros((H, W), bool); top[30:80, 1180:1480] = True
    for m, col in ((redm & top, [1.0, 0.10, 0.10]), (yel & top, [1.0, 0.80, 0.10])):
        for z in rings_of(m, False): z['rgb'] = col; zones.append(z)
    # the small gauges' coloured ends, by where they are (a needle is the other red piece): the fuel ring's red at its foot,
    # the oil ring's red at its top and blue at its foot
    for (x0, x1), mk, col, pick in (((0, 260), redm, [0.95, 0.08, 0.08], lambda st: st[1] >= 610), ((1680, 1920), redm, [0.95, 0.08, 0.08], lambda st: st[1] < 500),
                                    ((1680, 1920), blu, [0.15, 0.55, 1.0], lambda st: st[1] >= 610)):
        m = np.zeros((H, W), bool); m[420:H, x0:x1] = mk[420:H, x0:x1]
        n, l, st, _ = cv2.connectedComponentsWithStats(m.astype(np.uint8))
        for k in range(1, n):
            if st[k, 4] >= 25 and pick(st[k]):
                for z in rings_of(l == k, False): z['rgb'] = col; zones.append(z)
    # the shading inside each dial, by distance from its ring (median of the photo's dial, numbers, ticks and glow left out)
    big = np.zeros((H, W), np.uint8)
    n, l, st, _ = cv2.connectedComponentsWithStats(white.astype(np.uint8))
    for k in range(1, n):
        if st[k, 4] > 3000: big[l == k] = 1
    dr = cv2.distanceTransform(1 - big, cv2.DIST_L2, 5); dp = cv2.distanceTransform(1 - pm, cv2.DIST_L2, 5)
    between = (pm == 0) & (dr + dp < 68) & (dr > 0.5) & (V < 120) & (S < 80); between[440:] = False
    prof = []
    for d0 in range(0, 64, 2):
        m = between & (dr >= d0) & (dr < d0 + 2)
        if m.sum() > 40: prof.append([d0 + 1] + (np.median(f[m], axis=0)[::-1] / 255.0).round(4).tolist())
    dial = ((pm == 0) & (dr + dp < 70) & (dr > 0)).astype(np.uint8)
    dial = cv2.morphologyEx(dial, cv2.MORPH_CLOSE, np.ones((7, 7), np.uint8))
    out = {'panels': panels, 'lines': rings_of(white), 'body': rings_of(body), 'body_grey': round(float(np.median(V[body])) / 255.0, 4), 'zones': zones, 'profile': prof, 'dial': rings_of(dial, True),
           'panel_rgb': (np.median(f[(pm > 0) & (V < 110) & (S < 40)], axis=0)[::-1] / 255.0).round(4).tolist(), 'grid': 9.1}
    json.dump(out, open(os.path.join(HERE, 'm7_vec.json'), 'w'), separators=(',', ':'))
    print('m7_vec.json: lines %d, zones %d, profile %d, panels L %d R %d pts' % (len(out['lines']), len(zones), len(prof), len(panels['L']), len(panels['R'])))
    cv2.imwrite('/tmp/m7_flat.png', f)


if __name__ == '__main__':
    main(sys.argv[1])
