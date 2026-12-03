#!/usr/bin/env python3
"""Bake the Beerus Space cluster's art and fonts (shared/bsdash.js draws them):

  apps/custom_clusters/hud/art/bs-y.json    the two backgrounds' brightness, R8 1440 x 990 (Comfort on top, Sport under)
  apps/custom_clusters/hud/art/bs-c.json    their colour, R8 1440 x 496 (Cb | Cr, Comfort on top, Sport under)
  apps/custom_clusters/hud/art/bs-aura.json Sport's fire round Beerus, RGBA 225 x 274 (R inner fire, G outer flare, B "not Beerus")
  apps/custom_clusters/hud/art/bs-ply.json  the four dial planets' brightness, R8 832 x 832 (speed / rpm x Comfort / Sport)
  apps/custom_clusters/hud/art/bs-plc.json  their colour, R8 832 x 416 (Cb row, Cr row)
  apps/custom_clusters/hud/fonts/bs_*.json  the owner's cartoon font (art-src/beerus/font-chart.png) as two-tone fonts:
                                            "alpha" the outline (the glyph's whole shape), "alpha2" its fill

Pictures as brightness + half-size colour (as a JPEG keeps them) so both backgrounds fit cluster-render's pixel memory:
5 R8 assets of 2.3 MiB (counted twice: 4.7 MiB) instead of 22 MiB of RGBA. The pictures are the owner's own
(art-src/beerus/comfort.png, sport.png, 2048 x 768); each is scaled to fit between the hood and the bottom strip and its
edges are carried out to the panel's width (as the owner's idv7lol theme beerus-space did).

    python3 tools/bake_bs_art.py          # needs Pillow, numpy, scipy

Format as tools/bake_mario_art.py: {w, h, z} with z the base64 of the zlib-deflated pixels, plus "fmt": "r8" for one byte a
pixel. Prints the Sport flame positions for shared/bsdash.js (WISPS).
"""
import base64, json, math, os, random, sys, zlib
import numpy as np
from PIL import Image, ImageFilter, ImageDraw
from scipy import ndimage as nd

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, 'bs_art'))
SRC = os.path.join(HERE, '..', 'art-src', 'beerus')
HUD = os.path.join(HERE, '..', 'apps', 'custom_clusters', 'hud')
PREVIEW = os.environ.get('BS_PREVIEW')          # a folder: also save the full-size pictures there, to look at

W, H = 1920, 660                 # the layer (BMW keeps the bottom strip under y 660)
PIC_Y, PIC_H = 120, 540          # the picture's place: under the hood / camera, down to the strip
AURA = (740, 112, 450, 548)      # Sport's fire, panel px (x, y, w, h); stored at half size


def save_art(name, w, h, buf, fmt=None, extra=None):
    d = {'w': w, 'h': h, 'z': base64.b64encode(zlib.compress(bytes(buf), 9)).decode('ascii')}
    if fmt: d['fmt'] = fmt
    if extra: d.update(extra)
    with open(os.path.join(HUD, 'art', name + '.json'), 'w') as f:
        json.dump(d, f, separators=(',', ':'))
    print('wrote art/%s.json %dx%d %s %d KB' % (name, w, h, fmt or 'rgba', os.path.getsize(os.path.join(HUD, 'art', name + '.json')) // 1024))


def ycc(rgb):
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    y = 0.299 * r + 0.587 * g + 0.114 * b
    cb = 0.5 - 0.168736 * r - 0.331264 * g + 0.5 * b
    cr = 0.5 + 0.5 * r - 0.418688 * g - 0.081312 * b
    return y, cb, cr


def plane(a, w, h):
    im = Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8), 'L').resize((w, h), Image.LANCZOS)
    return np.asarray(im)


# ------------------------------------------------------------------------------------------------- backgrounds
def background(path):
    """the picture fitted between the hood and the strip, its edges carried out to 1920 wide, a few stars added"""
    im = Image.open(path).convert('RGB')
    k = PIC_H / im.height
    iw, ih = round(im.width * k), PIC_H
    small = np.asarray(im.resize((iw, ih), Image.LANCZOS)).astype(np.float32)
    ox, oy = (W - iw) // 2, PIC_Y
    e = 300      # the outer 300 px of each side stretched sideways to fill the width: the horizon carries on smoothly
    L = np.asarray(Image.fromarray(small[:, :e].astype('uint8')).resize((e + ox, ih), Image.LANCZOS)).astype(np.float32)
    Rr = np.asarray(Image.fromarray(small[:, iw - e:].astype('uint8')).resize((e + W - ox - iw, ih), Image.LANCZOS)).astype(np.float32)
    wide = np.concatenate([L, small[:, e:iw - e], Rr], axis=1)
    pad = np.pad(wide, ((oy, max(0, H - oy - ih)), (0, 0), (0, 0)), mode='reflect')[:H]
    # above the picture, over the head: plain space (the top rows' colour), no reflection of the ears
    top = pad[:oy]
    sky = np.median(small[:12].reshape(-1, 3), axis=0)
    cx0, cx1 = ox + int(iw * 0.40), ox + int(iw * 0.60)
    wgt = np.clip(np.minimum(np.arange(W) - cx0 + 80, cx1 + 80 - np.arange(W)) / 80, 0, 1)[None, :, None]
    # the picture's top rows, smeared sideways, fade up into the plain sky, so no edge shows where the picture starts
    row = nd.gaussian_filter1d(wide[:6].mean(0), 40, axis=0)[None, :, :]
    k = (np.arange(oy, dtype=np.float32) / max(1, oy - 1))[:, None, None] ** 2
    top[:] = top * (1 - wgt) + (sky * (1 - k) + row * k) * wgt
    full = Image.fromarray(np.clip(pad, 0, 255).astype('uint8'))
    soft = full.filter(ImageFilter.GaussianBlur(6))
    mask = np.zeros((H, W), np.float32); mask[oy:oy + ih, :] = 1
    mask = np.asarray(Image.fromarray((mask * 255).astype('uint8')).filter(ImageFilter.GaussianBlur(18))).astype(np.float32) / 255
    out = np.asarray(full).astype(np.float32) * mask[..., None] + np.asarray(soft).astype(np.float32) * (1 - mask[..., None])
    bg = Image.fromarray(np.clip(out, 0, 255).astype('uint8'))
    rnd = random.Random(7); d = ImageDraw.Draw(bg)
    for _ in range(420):
        x, y = rnd.randrange(W), rnd.randrange(H)
        if mask[y, x] > 0.5: continue
        b = rnd.randint(130, 255); r = rnd.choice([0, 0, 0, 1])
        d.ellipse([x - r, y - r, x + r, y + r], fill=(b, b, min(255, b + 20)))
    return np.asarray(bg).astype(np.float32) / 255


# -------------------------------------------------------------------------------------------- Sport's fire
def aura(sport):
    """masks of the purple fire in the Sport picture: the inner fire (blurred), the outer flare (grown and blurred more)
    and where Beerus is not (so neither washes over him); half size"""
    bx, by, bw, bh = AURA
    a = sport[by:by + bh, bx:bx + bw]
    R, G, B = a[..., 0], a[..., 1], a[..., 2]
    mx = a.max(-1); mn = a.min(-1); sat = (mx - mn) / (mx + 1e-6)
    mag = np.clip((R / (B + 1e-6) - 0.5) / 0.15, 0, 1)
    m1 = np.clip((sat - 0.8) / 0.15, 0, 1) * np.clip((mx - 0.45) / 0.4, 0, 1) * (B > R * 0.95) * mag
    m2 = np.clip((R - 0.85) / 0.1, 0, 1) * np.clip((B - 0.9) / 0.08, 0, 1)
    m = np.maximum(m1, m2)
    yy, xx = np.mgrid[0:bh, 0:bw]
    ex, ey, erx, ery = 965, PIC_Y + (390 - 136) * PIC_H / 566, 210, 300
    ell = ((xx + bx - ex) / erx) ** 2 + ((yy + by - ey) / ery) ** 2
    m *= np.clip((1.0 - ell) / 0.25, 0, 1)
    rows = (m > 0.4).mean(1)
    lo, hi = int(ey) - 20 - by, int(ey) + 90 - by
    hy = lo + int(np.argmax(rows[lo:hi]))                         # the planet's horizon line crossing the picture
    band = np.clip((32 - np.abs(yy - hy)) / 10, 0, 1) * (np.abs(xx + bx - ex) > 105)
    m *= 1 - band
    gb, rb = G / (B + 1e-6), R / (B + 1e-6)
    body = (((sat < 0.72) & (mx > 0.22) & (m2 < 0.3)) | ((rb < 0.35) & (mx > 0.3)) | ((R > B) & (mx > 0.35))) & (ell < 0.8)
    body = nd.binary_opening(body, iterations=1)
    body = nd.binary_closing(body, iterations=3)
    body = nd.binary_fill_holes(body)
    lab, n = nd.label(body)
    if n:
        sizes = nd.sum(body, lab, range(1, n + 1))
        body = lab == (np.argmax(sizes) + 1)
    body = nd.binary_dilation(body, iterations=2)
    keep = 1 - np.clip(nd.gaussian_filter(body.astype(np.float32), 1.5) * 1.3, 0, 1)
    edge = np.clip(np.minimum(np.minimum(xx, bw - 1 - xx), np.minimum(yy, bh - 1 - yy)) / 45.0, 0, 1) ** 1.5
    glow = np.clip(nd.gaussian_filter(m, 7) * 1.3, 0, 1) * keep * 0.6 * edge
    flare = np.clip(nd.gaussian_filter(nd.grey_dilation(m, size=(17, 17)), 14) * 1.4, 0, 1) * keep * np.clip((1.05 - ell) / 0.3, 0, 1) * 0.42 * edge
    core = m * keep * edge
    # where the flames lick off: the fire's outer edge along rays from the middle (panel px)
    mb = nd.gaussian_filter(m, 4)
    wisps = []
    for ang in (-115, -88, -62, -38, 38, 62, 88, 115, -140, 140):
        th = math.radians(ang); last = None
        for r in range(40, 330):
            x = ex + r * math.sin(th) - bx; y = ey - 10 - r * math.cos(th) - by
            if not (0 <= x < bw and 0 <= y < bh): break
            if mb[int(y), int(x)] > 0.3: last = (x, y)
        if last: wisps.append([round(last[0] + bx), round(last[1] + by)])
    hw, hh = bw // 2, bh // 2
    rgba = np.zeros((hh, hw, 4), np.uint8)
    for i, ch in enumerate((glow, flare, keep * edge)):
        rgba[..., i] = plane(ch, hw, hh)
    rgba[..., 3] = 255
    return rgba, core, wisps


# ------------------------------------------------------------------------------------------------- fonts
import pkfont as pk

def synth(ch, cap):
    """the few characters the chart lacks (- % ° +), drawn in its chunky style at UP scale: (outline, fill)"""
    U = pk.UP; s = int(cap * U)
    t = int(s * 0.16)                                    # the outline's width
    def fin(img, w, h):
        f = (np.asarray(img).astype(np.float32) / 255)
        f = nd.gaussian_filter(f, U * 0.6); f = np.clip((f - 0.5) * 5 + 0.5, 0, 1)
        r = t; yy, xx = np.mgrid[-r:r + 1, -r:r + 1]
        o = nd.grey_dilation(f, footprint=(xx * xx + yy * yy) <= r * r)
        ys, xs = np.where(o > 0.05)
        return o[ys.min():ys.max() + 1, xs.min():xs.max() + 1], f[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    if ch == '-':
        im = Image.new('L', (int(s * 0.55) + 2 * t, s), 0); d = ImageDraw.Draw(im)
        d.rectangle([t, int(s * 0.44), int(s * 0.55) + t, int(s * 0.62)], fill=255)
        return fin(im, 0, 0)
    if ch == '+':
        im = Image.new('L', (int(s * 0.7) + 2 * t, s), 0); d = ImageDraw.Draw(im); m = int(s * 0.35) + t
        d.rectangle([t, int(s * 0.44), int(s * 0.7) + t, int(s * 0.62)], fill=255)
        d.rectangle([m - int(s * 0.09), int(s * 0.18), m + int(s * 0.09), int(s * 0.88)], fill=255)
        return fin(im, 0, 0)
    if ch == '%':
        w = int(s * 0.8); im = Image.new('L', (w + 2 * t, s + 2 * t), 0); d = ImageDraw.Draw(im); r = int(s * 0.17)
        d.ellipse([t, t + int(s * 0.05), t + 2 * r, t + int(s * 0.05) + 2 * r], fill=255)
        d.ellipse([t + w - 2 * r, t + s - 2 * r - int(s * 0.02), t + w, t + s - int(s * 0.02)], fill=0, outline=255, width=int(r * 0.9))
        d.ellipse([t, t + int(s * 0.05), t + 2 * r, t + int(s * 0.05) + 2 * r], fill=0, outline=255, width=int(r * 0.9))
        d.polygon([(t + w - int(s * 0.12), t), (t + w, t), (t + int(s * 0.12), t + s), (t, t + s)], fill=255)
        return fin(im, 0, 0)
    if ch == '/':
        im = Image.new('L', (int(s * 0.5) + 2 * t, s + 2 * t), 0); d = ImageDraw.Draw(im); k = int(s * 0.14)
        d.polygon([(t + int(s * 0.5) - k, t), (t + int(s * 0.5), t), (t + k, t + s), (t, t + s)], fill=255)
        return fin(im, 0, 0)
    if ch == '°':
        r = int(s * 0.2); im = Image.new('L', (2 * r + 2 * t, 2 * r + 2 * t), 0); d = ImageDraw.Draw(im)
        d.ellipse([t, t, t + 2 * r, t + 2 * r], fill=0, outline=255, width=int(r * 0.75))
        return fin(im, 0, 0)
    raise KeyError(ch)


def glyph_pair(ch, cap):
    """(outline, fill) for a character, at UP scale, and its kind (digit, small, high)"""
    if ch in '-+%°/':
        return synth(ch, pk.H0 / pk.UP), 'sym'
    s, f = pk.glyph(ch)
    if ch.isdigit():
        if ch == '0':   # the chart's 0 is small and round: up to the other digits' height, but no wider than the widest of them
            wmax = max(pk.glyph(c)[0].shape[1] for c in '123456789')
            k = min(pk.DH * 0.9 / s.shape[0], wmax / s.shape[1])
            s = np.clip(nd.zoom(s, k, order=1), 0, 1); f = np.clip(nd.zoom(f, k, order=1), 0, 1)
        return (s, f), 'digit'
    return (s, f), 'letter'


def bake_font(name, cap, chars, gap=-0.03):
    """cap: the capital (and digit) height in px. Same format as tools/bake_fonts.py plus "alpha2" (the fill)."""
    ref = {'letter': pk.H0, 'digit': pk.DH, 'sym': pk.H0}
    pad = max(2, int(round(cap * 0.10)))
    cell = cap + 2 * pad
    ims = {}
    for c in chars:
        if c == ' ': continue
        (s, f), kind = glyph_pair(c, cap)
        k = cap / ref[kind]
        w, h = max(1, int(round(s.shape[1] * k))), max(1, int(round(s.shape[0] * k)))
        so = np.asarray(Image.fromarray((s * 255).astype(np.uint8)).resize((w, h), Image.LANCZOS))
        fo = np.asarray(Image.fromarray((f * 255).astype(np.uint8)).resize((w, h), Image.LANCZOS))
        if kind == 'digit' or h >= cap * 0.92: top = pad + cap - h                 # on the baseline
        elif c in '°': top = pad
        else: top = pad + (cap - h) // 2                                             # the round small letters, - and +: centred
        ims[c] = (so, fo, max(0, top))
    gp = int(round(cap * gap))
    digit_adv = max(ims[c][0].shape[1] for c in ims if c.isdigit()) + gp if any(c.isdigit() for c in ims) else 0
    glyphs, x, y, Wa = {}, 0, 0, 1024
    pieces = []
    for c in chars:
        if c == ' ':
            glyphs[' '] = {'x': 0, 'y': 0, 'w': 0, 'h': 0, 'ox': 0, 'advance': int(round(cap * 0.35))}
            continue
        so, fo, top = ims[c]
        h, w = so.shape
        if x + w > Wa: x, y = 0, y + cell
        a1 = np.zeros((cell, w), np.uint8); a2 = np.zeros((cell, w), np.uint8)
        hh = min(h, cell - top)
        a1[top:top + hh] = so[:hh]; a2[top:top + hh] = fo[:hh]
        pieces.append((x, y, a1, a2))
        adv = digit_adv if c.isdigit() else w + gp
        glyphs[c] = {'x': x, 'y': y, 'w': w, 'h': cell, 'ox': (adv - w) // 2 if c.isdigit() else 0, 'advance': adv}
        x += w + 1
    Ha = y + cell
    A1 = np.zeros((Ha, Wa), np.uint8); A2 = np.zeros((Ha, Wa), np.uint8)
    for px, py, a1, a2 in pieces:
        A1[py:py + cell, px:px + a1.shape[1]] = a1; A2[py:py + cell, px:px + a2.shape[1]] = a2
    d = {'source': 'art-src/beerus/font-chart.png (the owner\'s cartoon font), two-tone', 'size': cap, 'cellHeight': cell, 'baseline': pad + cap,
         'glyphs': glyphs, 'width': Wa, 'height': Ha,
         'alpha': base64.b64encode(A1.tobytes()).decode('ascii'), 'alpha2': base64.b64encode(A2.tobytes()).decode('ascii')}
    with open(os.path.join(HUD, 'fonts', name + '.json'), 'w') as f:
        json.dump(d, f, separators=(',', ':'))
    print('wrote fonts/%s.json cap %d cell %d' % (name, cap, cell))
    return d


DIG = '0123456789'
AZ = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
FONTS = [('bs_speed', 132, DIG + '-', -0.09), ('bs_gear', 132, DIG + 'PRND-', -0.03), ('bs_rpm', 44, DIG + '-', -0.06),
         ('bs_mode', 30, ' ' + AZ + '-+', -0.03), ('bs_label', 28, ' ' + AZ + '/', -0.03), ('bs_val', 26, DIG + '-%°CF ', -0.04)]

if __name__ == '__main__':
    only = sys.argv[1:]
    if not only or 'fonts' in only:
        for n, cap, chars, gap in FONTS:
            bake_font(n, cap, chars, gap)
    if not only or 'art' in only:
        bgs = [background(os.path.join(SRC, n + '.png')) for n in ('comfort', 'sport')]
        if PREVIEW:
            for n, b in zip(('comfort', 'sport'), bgs): Image.fromarray((b * 255).astype(np.uint8)).save(os.path.join(PREVIEW, 'bs_bg_' + n + '.png'))
        YW, YH, CW, CH = 1440, 495, 720, 248
        Y = np.zeros((YH * 2, YW), np.uint8); C = np.zeros((CH * 2, CW * 2), np.uint8)
        for i, b in enumerate(bgs):
            y, cb, cr = ycc(b)
            Y[i * YH:(i + 1) * YH] = plane(y, YW, YH)
            C[i * CH:(i + 1) * CH, :CW] = plane(cb, CW, CH); C[i * CH:(i + 1) * CH, CW:] = plane(cr, CW, CH)
        save_art('bs-y', YW, YH * 2, Y, 'r8')
        save_art('bs-c', CW * 2, CH * 2, C, 'r8')
        a, core, wisps = aura(bgs[1])
        save_art('bs-aura', a.shape[1], a.shape[0], a)
        print('WISPS', json.dumps(wisps))
        import planets
        ds = planets.discs()
        if PREVIEW:
            for i, dd in enumerate(ds): Image.fromarray((np.clip(dd, 0, 1) * 255).astype(np.uint8)).save(os.path.join(PREVIEW, 'bs_disc_%d.png' % i))
        PY = np.zeros((832, 832), np.uint8); PC = np.zeros((416, 832), np.uint8)
        for i, dd in enumerate(ds):
            y, cb, cr = ycc(np.clip(dd, 0, 1))
            ox, oy = (i % 2) * 416, (i // 2) * 416
            PY[oy:oy + 416, ox:ox + 416] = plane(y, 416, 416)
            PC[0:208, i * 208:(i + 1) * 208] = plane(cb, 208, 208); PC[208:416, i * 208:(i + 1) * 208] = plane(cr, 208, 208)
        save_art('bs-ply', 832, 832, PY, 'r8')
        save_art('bs-plc', 832, 416, PC, 'r8')
