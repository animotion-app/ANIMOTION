#!/usr/bin/env python3
"""
tint_mask_shift.py - moves BMW colour's mask (shared/oem_tint_mask.js) by an affine correction measured on the car.

    python3 tools/tint_mask_shift.py ax bx cx ay by cy

The colour moves by d(x, y) = (ax x + bx y + cx, ay x + by y + cy) panel px: the mask and the numbers' centres (needle path).
Dec 8 2026: measured on three photos of the car with the colour on (IMG_0772, 0774, 0775): each flattened to the mask, then
the shift that best puts the colour over BMW's white found in eight tiles; all three agreed (left 1-4 px, right 5-9 px,
down 4-10 px), fitted to an affine.
"""
import sys, re, json, zlib, base64
import numpy as np, cv2

ax, bx, cx, ay, by, cy = [float(v) for v in sys.argv[1:7]]
P = 'shared/oem_tint_mask.js'
src = open(P).read()
z = re.search(r"MASK: '([^']+)'", src).group(1)
m = np.frombuffer(zlib.decompress(base64.b64decode(z)), np.uint8).reshape(360, 960).astype(np.float32)
# the mask is half size: sample new(p) = old(p - d(p)) with d in panel px
yy, xx = np.mgrid[0:360, 0:960].astype(np.float32)
X, Y = xx * 2 + 1, yy * 2 + 1
dx, dy = ax * X + bx * Y + cx, ay * X + by * Y + cy
n = cv2.remap(m, (X - dx - 1) / 2, (Y - dy - 1) / 2, cv2.INTER_LINEAR, borderValue=0)
z2 = base64.b64encode(zlib.compress(np.clip(n, 0, 255).astype(np.uint8).tobytes(), 9)).decode()
def mv(key):
    pts = json.loads(re.search(key + r": (\[.*?\]\]),", src).group(1))
    return [[f, round(x + ax * x + bx * y + cx, 1), round(y + ay * x + by * y + cy, 1)] for f, x, y in pts]
sp, rv = mv('SPEED'), mv('REV')
src = src.replace(z, z2)
src = re.sub(r"SPEED: \[.*?\]\],", 'SPEED: ' + json.dumps(sp) + ',', src, count=1)
src = re.sub(r"REV: \[.*?\]\],", 'REV: ' + json.dumps(rv) + ',', src, count=1)
open(P, 'w').write(src)
print(P, 'moved: left top', (round(ax*100+bx*100+cx, 1), round(ay*100+by*100+cy, 1)), 'right bottom', (round(ax*1800+bx*600+cx, 1), round(ay*1800+by*600+cy, 1)))
