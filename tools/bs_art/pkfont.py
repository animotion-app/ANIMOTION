"""Glyphs lifted from the user's second font chart (letters + digits 0-9), recoloured
to the theme, smoothed, and baked as images. Each glyph keeps the font's two-tone look:
an outline colour around a lighter fill."""
import numpy as np
from PIL import Image
from scipy import ndimage as nd

import os
CHART = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'art-src', 'beerus', 'font-chart.png')
_a = np.asarray(Image.open(CHART).convert('RGB')).astype(np.float32)
_R, _G, _B = _a[..., 0], _a[..., 1], _a[..., 2]
INK = (_R > 150) & (_B < 120) & ((_G > 150) | (_G < 110))
LAB, _ = nd.label(INK)
# component ids from the chart (see the probe run): char -> label id(s)
IDS = {'A': [5], 'B': [2], 'C': [7], 'E': [8], 'F': [4], 'G': [6], 'H': [3],
       'D': [15], 'K': [10], 'L': [11], 'M': [13], 'N': [14], 'O': [17], 'J': [9],
       'P': [18], 'Q': [25], 'R': [19], 'S': [20], 'T': [21], 'U': [23], 'V': [22],
       'W': [28], 'X': [26], 'Y': [27], 'Z': [30], '?': [31], '!': [29],
       '0': [43], '1': [34], '2': [37], '3': [40], '4': [38], '5': [41], '6': [35], '7': [42], '8': [39], '9': [36]}
UP = 6

def _glyph(ch):
    if ch == 'I':  # the i: stem plus its dot, everything inked in its box
        box = (118, 196, 26, 58); m = INK.copy()
    else:
        ids = IDS[ch]; m = np.isin(LAB, ids)
        ys, xs = np.where(m); box = (ys.min(), ys.max() + 1, xs.min(), xs.max() + 1)
    y0, y1, x0, x1 = box
    sil = m[y0:y1, x0:x1].astype(np.float32)
    fill = (sil > 0) & (_G[y0:y1, x0:x1] > 150)
    out = []
    for f in (sil, fill.astype(np.float32)):
        big = nd.zoom(np.pad(f, 3), UP, order=3)
        big = nd.gaussian_filter(big, UP * 0.5)
        out.append(np.clip((big - 0.5) * 5 + 0.5, 0, 1))
    s, f = out
    ys, xs = np.where(s > 0.05)
    return s[ys.min():ys.max() + 1, xs.min():xs.max() + 1], f[ys.min():ys.max() + 1, xs.min():xs.max() + 1]

G = {}
def glyph(ch):
    if ch not in G: G[ch] = _glyph(ch)
    return G[ch]
H0 = max(glyph(c)[0].shape[0] for c in 'ABCDFHKLMNPRSTUVWXYZ')   # cap height (+outline) in chart px * UP
DH = max(glyph(c)[0].shape[0] for c in '0123456789')

def _colour(sil, fill, scheme, pad=0):
    sil = np.pad(sil, pad); fill = np.pad(fill, pad)
    out_c = np.array(scheme['outline'], np.float32) / 255
    f0 = np.array(scheme['fill'][0], np.float32) / 255; f1 = np.array(scheme['fill'][1], np.float32) / 255
    t = np.linspace(0, 1, sil.shape[0])[:, None, None]
    fc = f0 * (1 - t) + f1 * t
    rgba = np.zeros(sil.shape + (4,), np.float32)
    if scheme.get('glow'):
        g = nd.gaussian_filter(sil, sil.shape[0] * 0.09)
        rgba[..., :3] = np.array(scheme['glow'], np.float32) / 255; rgba[..., 3] = np.clip(g * 1.4, 0, 1) * 0.8
    if scheme.get('edge'):  # thin dark edge outside the outline so it reads on bright space
        r = max(2, int(sil.shape[0] * 0.035)); yy, xx = np.mgrid[-r:r + 1, -r:r + 1]
        e = nd.grey_dilation(sil, footprint=(xx * xx + yy * yy) <= r * r)
        ec = np.array(scheme['edge'], np.float32) / 255
        rgba[..., :3] = rgba[..., :3] * (1 - e[..., None]) + ec * e[..., None]; rgba[..., 3] = np.maximum(rgba[..., 3], e)
    rgba[..., :3] = rgba[..., :3] * (1 - sil[..., None]) + out_c * sil[..., None]
    rgba[..., 3] = np.maximum(rgba[..., 3], sil)
    rgba[..., :3] = rgba[..., :3] * (1 - fill[..., None]) + fc * fill[..., None]
    return rgba

def _to_img(rgba, height, ref):
    pad = int(ref * 0.16)
    im = Image.fromarray((np.clip(rgba, 0, 1) * 255).astype('uint8'), 'RGBA')
    s = height / ref
    return im.resize((max(1, round(im.width * s)), max(1, round(im.height * s))), Image.LANCZOS), pad * s

def word(text, height, scheme, spacing=-0.02, space=0.32):
    """text in the chart's letters; `height` = cap height in px (padding added round it)"""
    parts = []
    for ch in text.upper():
        if ch == ' ': parts.append(None); continue
        if ch == '+':
            s = int(H0 * 0.62); t = int(s * 0.36); sil = np.zeros((s, s), np.float32)
            sil[:, (s - t) // 2:(s + t) // 2] = 1; sil[(s - t) // 2:(s + t) // 2, :] = 1
            sil = nd.gaussian_filter(sil, 2); w = int(t * 0.42)
            fill = np.zeros_like(sil); fill[w:-w, (s - t) // 2 + w:(s + t) // 2 - w] = 1; fill[(s - t) // 2 + w:(s + t) // 2 - w, w:-w] = 1
            parts.append((sil, fill)); continue
        parts.append(glyph(ch))
    gap = int(H0 * spacing); sp = int(H0 * space)
    W = sum((p[0].shape[1] if p else sp) for p in parts) + gap * (len(parts) - 1)
    sil = np.zeros((H0, W), np.float32); fill = np.zeros((H0, W), np.float32); x = 0
    for p in parts:
        if p is None: x += sp + gap; continue
        s, f = p; h, w = s.shape
        y = (H0 - h) // 2 if h < H0 * 0.92 else H0 - h
        sil[y:y + h, x:x + w] = np.maximum(sil[y:y + h, x:x + w], s); fill[y:y + h, x:x + w] = np.maximum(fill[y:y + h, x:x + w], f)
        x += w + gap
    return _to_img(_colour(sil, fill, scheme, int(H0 * 0.16)), height, H0)[0]

def digit(d, height, scheme, cell=None):
    """one digit, centred in a fixed-width cell so numbers line up; returns (image, cell px)"""
    s, f = glyph(str(d))
    if d == 0:  # the chart's 0 is small and round; lift it to the other digits' height
        k = DH * 0.9 / s.shape[0]
        s = np.clip(nd.zoom(s, k, order=1), 0, 1); f = np.clip(nd.zoom(f, k, order=1), 0, 1)
    h, w = s.shape
    cw = max(cell or max(glyph(c)[0].shape[1] for c in '0123456789'), w)
    S = np.zeros((DH, cw), np.float32); F = np.zeros((DH, cw), np.float32)
    x = (cw - w) // 2; y = DH - h
    S[y:y + h, x:x + w] = s; F[y:y + h, x:x + w] = f
    return _to_img(_colour(S, F, scheme, int(DH * 0.16)), height, DH)

if __name__ == '__main__':
    SC = dict(fill=((255, 255, 255), (160, 220, 255)), outline=(30, 110, 230), edge=(4, 10, 35), glow=(80, 170, 255))
    SS = dict(fill=((255, 245, 255), (240, 160, 255)), outline=(150, 40, 220), edge=(25, 4, 40), glow=(210, 90, 255))
    bg = Image.new('RGBA', (1300, 360), (15, 10, 35, 255))
    bg.alpha_composite(word('COMFORT ECO PRO', 50, SC), (10, 10))
    bg.alpha_composite(word('SPORT + MPH RPM FUEL OIL', 50, SS), (10, 100))
    x = 10
    for i in range(10):
        im, _ = digit(i, 110, SC if i % 2 else SS); bg.alpha_composite(im, (x, 200)); x += im.width - 30
    bg.save('/tmp/pk_test.png')
