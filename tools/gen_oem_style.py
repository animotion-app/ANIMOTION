#!/usr/bin/env python3
"""
shared/oem_style_map.js: the "M fade" style of BMW dash colour (the owner, Dec 20 2026: "can we have the Red / Yellow fades
on the dials style just that only from this picture", a photo of an M dash with a red band inside each dial's ring and its
ticks going yellow to red). A 480 x 180 RGB picture of the panel (worked out at 960 x 360), from the built-in mask's dial rings (shared/oem_tint_mask.js,
the same rings on every G-series dash, Dec 19 2026):
  R: the band's glow: a stripe just inside each ring, strongest a little in, fading out inwards
  G: where along its dial (0 at the dial's 0, 1 at its top number), for the colour from yellow to red
  B: the ticks' zone: the strip inside the ring the ticks are in (they take the fade; the numbers further in keep their colour)
Run again when the built-in mask changes.
"""
import re, zlib, base64, math, numpy as np, cv2, json, subprocess
src = open('shared/oem_tint_mask.js').read()
m = np.frombuffer(zlib.decompress(base64.b64decode(re.search(r"MASK: '([^']+)'", src).group(1))), np.uint8).reshape(360, 960)
M = cv2.resize(m, (1920, 720), interpolation=cv2.INTER_LINEAR)
nums = json.loads(subprocess.check_output(['node', '-e', "const m=require('./shared/oem_tint_mask');console.log(JSON.stringify([m.SPEED,m.REV]))"]))
NA = 1440
# each dial's ring: the largest piece of the line art on its side (the fuel and oil gauges, the numbers and the ticks that
# don't touch it are other pieces)
on = (M > 200).astype(np.uint8)
n, lab, st, _ = cv2.connectedComponentsWithStats(on, connectivity=8)
RINGS = {}
for left in (True, False):
    best = max((i for i in range(1, n) if (st[i, cv2.CC_STAT_LEFT] + st[i, cv2.CC_STAT_WIDTH] / 2 < 960) == left), key=lambda i: st[i, cv2.CC_STAT_AREA])
    RINGS[left] = lab == best
out = np.zeros((360, 960, 3), np.float32)
yy, xx = np.mgrid[0:360, 0:960].astype(np.float32) * 2 + 0.5
for (piv, xr, path) in [((600, 470), (0, 960), nums[0]), ((1320, 470), (960, 1920), nums[1])]:
    # the ring: the outermost line art along rays from the pivot (not the fuel and oil gauges at the bottom corners)
    R = np.zeros(NA, np.float32)
    ring = RINGS[piv[0] < 960]
    for k in range(NA):
        a = 2 * math.pi * k / NA; last = 0
        for r in range(40, 1000):
            x = int(piv[0] + r * math.cos(a)); y = int(piv[1] + r * math.sin(a))
            if x < xr[0] or x >= xr[1] or y < 0 or y >= 720: break
            if ring[y, x]: last = r
        R[k] = last
    # smoothed round the dial (a tick or a gap at one angle is not the ring): each angle's the median of its neighbours'
    Rm = np.array([np.median(np.take(R, range(k - 12, k + 13), mode='wrap')) for k in range(NA)], np.float32)
    R = np.where(np.abs(R - Rm) > 12, Rm, R)
    # where along the dial: from the 0's angle to the top number's, the outer way round (the speedo by its left, the revs by
    # its right), as the needle goes
    a0 = math.atan2(path[0][2] - piv[1], path[0][1] - piv[0]); a1 = math.atan2(path[-1][2] - piv[1], path[-1][1] - piv[0])
    left = piv[0] < 960
    norm = lambda v: v % (2 * math.pi)
    ccw = norm(a1 - a0); viaccw = norm((math.pi if left else 0) - a0) < ccw
    d = 1 if viaccw else -1; sweep = ccw if viaccw else 2 * math.pi - ccw
    side = (xx < 960) if left else (xx >= 960)
    ang = np.arctan2(yy - piv[1], xx - piv[0]); rad = np.hypot(xx - piv[0], yy - piv[1])
    t = np.mod(d * (ang - a0), 2 * math.pi) / sweep
    k = (np.mod(ang, 2 * math.pi) / (2 * math.pi) * NA).astype(int) % NA
    rr = R[k]; inset = rr - rad
    ok = side & (rr > 0) & (t <= 1.0)
    # the band: from 10 px in (the ring's own line, about 9 px of the mask, stays BMW's white), full by 15, to 30, gone by 60
    glow = np.clip((inset - 10) / 5, 0, 1) * np.clip(1 - (inset - 30) / 30, 0, 1)
    # its two ends drawn in softly (over the first and last 3 % of the dial)
    ends = np.clip(t / 0.03, 0, 1) * np.clip((1 - t) / 0.03, 0, 1)
    zone = np.clip((inset - 10) / 3, 0, 1) * np.clip(1 - (inset - 42) / 6, 0, 1)
    g = np.where(ok, glow * ends, 0); z = np.where(ok, zone * ends, 0)
    out[..., 0] = np.maximum(out[..., 0], g); out[..., 2] = np.maximum(out[..., 2], z)
    out[..., 1] = np.where(ok & ((g > 0) | (z > 0)), np.clip(t, 0, 1), out[..., 1])
# the two small gauges at the bottom corners (the owner, Dec 20 2026: "can also the fuel and hybrid be part of the theme
# colour"): the fuel gauge on the left; on the right our oil gauge, a hybrid's battery, an M340i's coolant: the same arcs on
# each. Their arc and ticks take the fade too (red at the gauge's low end, empty or cold, to amber at its top) and a thinner
# glow inside. Each arc: the largest piece of line art at the panel's edge there, bulging outwards; looked at from a point
# inside it (GPIV), as the dials' rings from their pivots
GPIV = {True: (200, 545), False: (1720, 545)}
GAUGE = None
for left in (True,):
    cand = [i for i in range(1, n) if st[i, cv2.CC_STAT_AREA] > 600 and st[i, cv2.CC_STAT_TOP] + st[i, cv2.CC_STAT_HEIGHT] / 2 > 420
            and ((st[i, cv2.CC_STAT_LEFT] < 40) if left else (st[i, cv2.CC_STAT_LEFT] + st[i, cv2.CC_STAT_WIDTH] > 1880))]
    if not cand: continue
    arc = lab == max(cand, key=lambda i: st[i, cv2.CC_STAT_AREA])
    piv = GPIV[left]
    ay, ax = np.nonzero(arc)
    angs = np.arctan2(ay - piv[1], ax - piv[0]); base = math.pi if left else 0.0
    un = np.mod(angs - base + math.pi, 2 * math.pi) - math.pi
    # the ends' last few per cent left out: the arcs hook round there (the right one into its icon)
    lo, hi = base + np.percentile(un, 4), base + np.percentile(un, 96)
    G = np.zeros(NA, np.float32)
    for k in range(NA):
        a_ = 2 * math.pi * k / NA
        if not (np.mod(a_ - lo, 2 * math.pi) <= np.mod(hi - lo, 2 * math.pi)): continue
        last = 0
        for r in range(20, 400):
            x = int(piv[0] + r * math.cos(a_)); y = int(piv[1] + r * math.sin(a_))
            if x < 0 or x >= 1920 or y < 0 or y >= 720: break
            if arc[y, x]: last = r
        G[k] = last
    # smoothed round the gauge (its labels and the fuel pump or battery icon touch the arc here and there), twice
    for win, lim in ((16, 8), (10, 4)):
        Gm = np.array([np.median([v for v in np.take(G, range(k - win, k + win + 1), mode='wrap') if v > 0] or [0]) for k in range(NA)], np.float32)
        G = np.where((G == 0) | (np.abs(G - Gm) > lim), Gm, G)
    # the low end: the end further down
    y_lo, y_hi = math.sin(lo), math.sin(hi)
    a_low, a_top = (lo, hi) if y_lo > y_hi else (hi, lo)
    span = np.mod(hi - lo, 2 * math.pi); dirg = 1 if a_low == lo else -1
    ga = np.arctan2(yy - piv[1], xx - piv[0]); grad = np.hypot(xx - piv[0], yy - piv[1])
    tt = np.mod(dirg * (ga - a_low), 2 * math.pi) / span
    kk = (np.mod(ga, 2 * math.pi) / (2 * math.pi) * NA).astype(int) % NA
    inset = G[kk] - grad
    okg = (tt <= 1.0) & (G[kk] > 0) & (inset > -12) & (inset < 50)
    gends = np.clip(tt / 0.05, 0, 1) * np.clip((1 - tt) / 0.05, 0, 1)
    # the arc itself (its line about 9 px of the mask) and its short ticks inside take the fade; the glow just inside it
    gglow = np.clip((inset - 9) / 4, 0, 1) * np.clip(1 - (inset - 18) / 16, 0, 1) * 0.85
    gzone = np.clip((inset + 4) / 3, 0, 1) * np.clip(1 - (inset - 26) / 5, 0, 1)
    gg = np.where(okg, gglow * gends, 0); gz = np.where(okg, gzone * gends, 0)
    gs = np.where(okg & ((gg > 0) | (gz > 0)), 0.95 - 0.7 * np.clip(tt, 0, 1), -1)
    GAUGE = (gg, gz, gs)
    print('gauge left: arc', int(arc.sum()), 'px, span', round(math.degrees(span)), 'deg')
# the right gauge is the left one's mirror image (their arcs and ticks match, 3 px apart; only the labels differ, and they
# touch its arc, which threw its own rays): the left one's, flipped
if GAUGE:
    for k, (gg, gz, gs) in enumerate((GAUGE, tuple(np.roll(a[:, ::-1], -1, axis=1) for a in GAUGE))):
        out[..., 0] = np.maximum(out[..., 0], gg); out[..., 2] = np.maximum(out[..., 2], gz)
        out[..., 1] = np.where(gs >= 0, gs, out[..., 1])
# kept at half that (480 x 180, sampled bilinear: everything in it is soft): the renderer's pixel memory is shared by every
# app on the cluster (16 MiB, each picture counted twice); 0.35 MB here, as the mask
img = cv2.resize((np.clip(out, 0, 1) * 255).round().astype(np.uint8), (480, 180), interpolation=cv2.INTER_AREA)
cv2.imwrite('/tmp/oem_style_preview.png', img[..., ::-1])
z = base64.b64encode(zlib.compress(img.tobytes(), 9)).decode()
open('shared/oem_style_map.js', 'w').write("""'use strict';
/* oem_style_map.js - generated by tools/gen_oem_style.py from the built-in mask's dial rings: the "M fade" style of BMW dash
 * colour (oem_tint.js). MAP: 480 x 180 RGB (R the band's glow inside each ring, G where along its dial 0..1, B the ticks'
 * zone), deflated, base64. */
module.exports = { W: 480, H: 180, MAP: '%s' };
""" % z)
print('shared/oem_style_map.js', len(z), 'chars')
