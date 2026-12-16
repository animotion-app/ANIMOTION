#!/usr/bin/env python3
"""Bake the One Piece Gear 5 cluster's art and fonts (shared/g5dash.js draws them).

The owner's two pictures (Dec 16 2026, art-src/g5/comfort.png and sport.png, 2048 x 768, the cluster's own shape):
Comfort the red one (Luffy on the ramparts at sunset, Enies Lobby and its bridge), Sport Plus the purple one (Gear 5
Luffy laughing at Egghead, Punk Records, the Thousand Sunny). "can we make a new cluster using these add animations
effect and a natural way to add clusters speed rpm oil and fuel"; "the purple image will be sports+ and the red will be
comfort".

  apps/custom_allinone/hud/art/g5-sky.json  R8 1920 x 2046, one atlas (the car's cluster-render compiles an effect with one
                                            sampler only, and takes no asset over 2048 a side):
        rows    0.. 659  Comfort's brightness (the picture scaled to the panel's 1920 wide, rows 20..679 of it)
              660..1319  Sport Plus's brightness
             1320..1561  Comfort's colour, half as wide and 242 rows high: Cb (x 0..959) | Cr (x 960..1919)
             1562..1803  Sport Plus's colour, the same
             1804..2045  the moving parts, the same size: Comfort's code (x 0..959) | Sport Plus's (x 960..1919)
  Comfort's codes:  1..40 Luffy's shirt tail (how far it flaps), 41..80 the Jolly Roger (how far from the pole),
                    81..120 the clouds (drift), 121..160 the sky seen through the bridge's arches (by x; no effect since the bench showed the mask catching rocks),
                    161..200 the sea (how deep), 201..254 the spray at the rocks (its phase along the shore)
  Sport Plus's:     1..40 the Gear 5 clouds and hair (how free), 41..80 neon (flicker), 81..120 the clouds (drift),
                    121..160 the waterfalls (fall), 161..200 the sea (how deep), 201..230 the Thousand Sunny (bob)
  Sport Plus's "01" on the tower and EGGHEAD LABORATORY on the sign are painted out (the gear and the speed go there).

  apps/custom_allinone/hud/fonts/g5c_*.json  Erica One (SIL OFL), Comfort's: dark ink with a light outline, two-tone
  apps/custom_allinone/hud/fonts/g5s_*.json  Tektur Medium (SIL OFL), Sport Plus's: light with a dark outline, two-tone

    python3 tools/bake_g5_art.py [preview folder]     # needs Pillow, numpy, scipy, opencv
"""
import base64, json, os, sys, zlib
import numpy as np
import cv2
from PIL import Image, ImageDraw, ImageFont
from scipy import ndimage as nd

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, '..', 'art-src', 'g5')
HUD = os.path.join(HERE, '..', 'apps', 'custom_allinone', 'hud')
FONTS = os.path.join(HERE, 'fonts-src')
PREVIEW = sys.argv[1] if len(sys.argv) > 1 else None

W, H, HW, HH = 1920, 660, 960, 330
CH = 242                 # the colour and the codes are stored 242 rows high (an asset is at most 2048 a side)
AT_H = 1320 + 3 * CH


def save_art(name, w, h, buf, folder=None):
    d = {'w': w, 'h': h, 'z': base64.b64encode(zlib.compress(bytes(buf), 9)).decode('ascii'), 'fmt': 'r8'}
    with open(os.path.join(folder or os.path.join(HUD, 'art'), name + '.json'), 'w') as f:
        json.dump(d, f, separators=(',', ':'))
    print('art %s %dx%d' % (name, w, h))


def panel(name):
    """The picture on the panel: 2048 x 768 to 1920 x 720, rows 20..679 (BMW keeps the strip under 660)."""
    im = Image.open(os.path.join(SRC, name)).convert('RGB').resize((1920, 720), Image.LANCZOS)
    return np.asarray(im.crop((0, 20, 1920, 680))).copy()


def paint_out(rgb, boxes, thr):
    """Paint out the bright lettering inside boxes (x0, y0, x1, y1), from what is round it."""
    m = np.zeros(rgb.shape[:2], np.uint8)
    y = rgb.astype(np.float32) @ np.array([0.299, 0.587, 0.114], np.float32)
    for (x0, y0, x1, y1) in boxes:
        m[y0:y1, x0:x1] = (y[y0:y1, x0:x1] > thr) * 255
    m = cv2.dilate(m, np.ones((5, 5), np.uint8))
    return cv2.inpaint(rgb, m, 7, cv2.INPAINT_TELEA)


def ycc(rgb):
    im = Image.fromarray(rgb).convert('YCbCr')
    y, cb, cr = [np.asarray(c) for c in im.split()]
    half = lambda a: np.asarray(Image.fromarray(a).resize((HW, HH), Image.BOX))
    return y, half(cb), half(cr)


def hsv_half(rgb):
    small = cv2.resize(rgb, (HW, HH), interpolation=cv2.INTER_AREA)
    hsv = cv2.cvtColor(small, cv2.COLOR_RGB2HSV_FULL).astype(np.float32)
    return small.astype(np.float32), hsv[..., 0] * 360 / 255, hsv[..., 1] / 255, hsv[..., 2] / 255


def grid():
    yy, xx = np.mgrid[0:HH, 0:HW].astype(np.float32)
    return xx * 2 + 1, yy * 2 + 1                       # panel px of each half-size pixel's centre


def in_poly(pts, X, Y):
    m = np.zeros((HH, HW), np.uint8)
    cv2.fillPoly(m, [np.array([[x / 2, y / 2] for x, y in pts], np.int32)], 1)
    return m.astype(bool)


def soft(mask, r):
    """0..1, fading in r half-px from the mask's edge."""
    d = nd.distance_transform_edt(mask)
    return np.clip(d / r, 0, 1)


def code(cmap, mask, lo, hi, v):
    """Codes lo..hi from v 0..1 where mask."""
    c = np.clip(np.round(lo + np.clip(v, 0, 1) * (hi - lo)), lo, hi).astype(np.uint8)
    cmap[mask] = c[mask]


def comfort_maps(rgb):
    X, Y = grid()
    small, h, s, v = hsv_half(rgb)
    cm = np.zeros((HH, HW), np.uint8)
    luffy = in_poly([(0, 0), (600, 0), (610, 150), (790, 250), (800, 560), (770, 660), (0, 660)], X, Y)
    building = in_poly([(1440, 300), (1500, 250), (1580, 60), (1800, 40), (1920, 120), (1920, 520), (1440, 520)], X, Y)
    warm = ((h < 50) | (h > 330)) & (s > 0.35)
    # the clouds: the warm sky round the sun, not Luffy, the sun, the bridge or the castle
    sun = (X - 1105) ** 2 + (Y - 388) ** 2 < 86 ** 2
    bridge_zone = (X > 735) & (X < 1500) & (Y > 425)
    sky = warm & ~luffy & ~sun & ~bridge_zone & (Y < 470) & ~building
    code(cm, sky, 81, 120, soft(sky, 6))
    # the sea and its spray
    sea = (X > 790) & (Y > 585) & ((X < 1150) | (Y > 612))
    foam = (v > 0.72) & (s < 0.3) & (((X > 1150) & (Y > 370)) | ((X > 790) & (Y > 590)))
    code(cm, sea & ~foam, 161, 200, np.clip((Y - 585) / 75, 0, 1))
    ph = ((X / 230.0 + Y / 140.0) % 1.0)
    code(cm, foam, 201, 254, ph)
    # the arches: the bright sky seen through the bridge, one by one from the left
    arch = (X > 740) & (X < 1460) & (Y > 470) & (Y < 578) & (v > 0.55) & (s > 0.4) & ((h < 60) | (h > 330))
    arch = nd.binary_opening(arch, iterations=1)
    code(cm, arch, 121, 160, (X - 745) / (1455 - 745))
    arches = [int(X[arch].min()), int(X[arch].max())]
    # the Jolly Roger (top left, from its pole) and the shirt's tail (far left)
    flag = (X < 330) & (Y < 190) & ~in_poly([(200, 0), (330, 0), (330, 190), (250, 190)], X, Y) | ((X < 200) & (Y < 175))
    flag &= (v < 0.45) | ((s < 0.25) & (v > 0.6))
    code(cm, flag & (Y < 190), 41, 80, np.clip(X / 300, 0.1, 1))
    shirt = (X < 160) & (Y > 330) & (Y < 490) & ((h < 20) | (h > 340)) & (s > 0.45)
    code(cm, shirt, 1, 40, np.clip((170 - X) / 150, 0.15, 1) * soft(shirt, 3))
    return cm, arches


def sport_maps(rgb):
    X, Y = grid()
    small, h, s, v = hsv_half(rgb)
    cm = np.zeros((HH, HW), np.uint8)
    # the clouds over the sea (white and puffy) and the sky's
    clouds = (X > 980) & (Y < 470) & (v > 0.72) & (s < 0.28)
    code(cm, clouds, 81, 120, soft(clouds, 4))
    # the sea
    sea = (X > 1000) & (Y > 524) & ((X > 1150) | (Y > 575)) & (v > 0.12) & ~((X > 1630) & (X < 1800) & (Y < 535))
    code(cm, sea & (v < 0.85), 161, 200, np.clip((Y - 520) / 120, 0, 1))
    # the waterfalls
    falls = np.zeros_like(sea)
    for (x0, y0, x1, y1) in [(1050, 335, 1118, 468), (1300, 380, 1345, 468), (1405, 388, 1450, 468)]:
        falls |= (X > x0) & (X < x1) & (Y > y0) & (Y < y1)
    falls &= (v > 0.62) & (s < 0.38)
    code(cm, falls, 121, 160, soft(falls, 2))
    # neon: purple, magenta and cyan lights (signs, rings), right of Luffy
    neon = (v > 0.68) & (s > 0.5) & (((h > 255) & (h < 320)) | ((h > 170) & (h < 200))) & ~in_poly([(0, 0), (760, 0), (980, 300), (1000, 660), (0, 660)], X, Y)
    neon |= ((X < 200) & (Y < 260) | (X > 1780) & (Y < 300)) & (v > 0.7) & (s > 0.45)
    code(cm, neon, 41, 80, soft(neon, 2))
    # the Thousand Sunny bobbing
    ship = in_poly([(1640, 340), (1790, 340), (1800, 470), (1785, 530), (1645, 530), (1635, 470)], X, Y)
    code(cm, ship, 201, 230, soft(ship, 5))
    # the Gear 5 clouds and his hair: white and lilac, freer the further from his body and face
    left = in_poly([(0, 0), (1060, 0), (1060, 660), (0, 660)], X, Y)
    white = (v > 0.72) & (s < 0.42) & left
    face = (X - 470) ** 2 / 85 ** 2 + (Y - 120) ** 2 / 75 ** 2 < 1
    body = in_poly([(200, 170), (560, 150), (800, 330), (1000, 470), (1000, 660), (300, 660), (220, 400)], X, Y)
    free = np.where(body, 0.22, 1.0) * np.where(face, 0.0, 1.0)
    glow = (v > 0.6) & (s > 0.35) & (h > 250) & (h < 320) & left & ~body
    wisp = (white | glow) & (free > 0)
    code(cm, wisp, 1, 40, free * soft(wisp, 3))
    return cm


def two_tone(name, file, size, chars, stroke, folder):
    """A two-tone font as tools/bake_bs_art.py's: "alpha" the outline (the glyph grown by stroke px), "alpha2" the fill."""
    font = ImageFont.truetype(os.path.join(FONTS, file), size)
    pad = stroke + 2
    ink = [c for c in chars if c != ' ']
    boxes = {c: font.getbbox(c, anchor='ls', stroke_width=stroke) for c in ink}
    top = min(b[1] for b in boxes.values()); bottom = max(b[3] for b in boxes.values())
    cell = bottom - top + 2 * 2
    digits = [c for c in ink if c.isdigit()]
    tab = max(font.getlength(c) for c in digits) + 2 * stroke if digits else 0
    pieces, glyphs, x, y, Wa = [], {}, 0, 0, 1024
    for c in chars:
        if c == ' ':
            glyphs[' '] = {'x': 0, 'y': 0, 'w': 0, 'h': 0, 'ox': 0, 'advance': int(round(size * 0.3))}
            continue
        l, _, r, _ = boxes[c]
        w = r - l + 4
        a1 = Image.new('L', (w, cell), 0); a2 = Image.new('L', (w, cell), 0)
        ImageDraw.Draw(a1).text((2 - l, 2 - top), c, font=font, fill=255, anchor='ls', stroke_width=stroke, stroke_fill=255)
        ImageDraw.Draw(a2).text((2 - l, 2 - top), c, font=font, fill=255, anchor='ls')
        if x + w > Wa: x, y = 0, y + cell
        pieces.append((x, y, np.asarray(a1), np.asarray(a2)))
        adv = font.getlength(c) + 2 * stroke
        glyphs[c] = {'x': x, 'y': y, 'w': w, 'h': cell, 'ox': int(round(l - 2 + ((tab - adv) / 2 if c.isdigit() else 0))), 'advance': int(round(tab if c.isdigit() else adv))}
        x += w + 1
    Ha = y + cell
    A1 = np.zeros((Ha, Wa), np.uint8); A2 = np.zeros((Ha, Wa), np.uint8)
    for px, py, a1, a2 in pieces:
        A1[py:py + cell, px:px + a1.shape[1]] = a1; A2[py:py + cell, px:px + a2.shape[1]] = a2
    d = {'source': file + ' (SIL OFL), outlined ' + str(stroke) + ' px', 'size': size, 'cellHeight': cell, 'baseline': 2 - top, 'glyphs': glyphs,
         'width': Wa, 'height': Ha, 'alpha': base64.b64encode(A1.tobytes()).decode('ascii'), 'alpha2': base64.b64encode(A2.tobytes()).decode('ascii')}
    with open(os.path.join(folder, name + '.json'), 'w') as f:
        json.dump(d, f, separators=(',', ':'))
    print('font %-10s %3dpx cell %3d' % (name, size, cell))


def one_tone(name, file, size, chars, folder):
    """A plain font for the HUD (hudw/fonts, as tools/bake_nt_art.py's nt_h_*): "alpha" only; the HUD lights it and glows it."""
    font = ImageFont.truetype(os.path.join(FONTS, file), size)
    ink = [c for c in chars if c != ' ']
    boxes = {c: font.getbbox(c, anchor='ls') for c in ink}
    top = min(b[1] for b in boxes.values()); bottom = max(b[3] for b in boxes.values())
    cell = bottom - top + 2 * 2
    digits = [c for c in ink if c.isdigit()]
    tab = max(font.getlength(c) for c in digits) if digits else 0
    pieces, glyphs, x, y, Wa = [], {}, 0, 0, 1024
    for c in chars:
        if c == ' ':
            glyphs[' '] = {'x': 0, 'y': 0, 'w': 0, 'h': 0, 'ox': 0, 'advance': int(round(size * 0.3))}
            continue
        l, _, r, _ = boxes[c]
        w = r - l + 4
        a1 = Image.new('L', (w, cell), 0)
        ImageDraw.Draw(a1).text((2 - l, 2 - top), c, font=font, fill=255, anchor='ls')
        if x + w > Wa: x, y = 0, y + cell
        pieces.append((x, y, np.asarray(a1)))
        adv = font.getlength(c)
        glyphs[c] = {'x': x, 'y': y, 'w': w, 'h': cell, 'ox': int(round(l - 2 + ((tab - adv) / 2 if c.isdigit() else 0))), 'advance': int(round(tab if c.isdigit() else adv))}
        x += w + 1
    Ha = y + cell
    A1 = np.zeros((Ha, Wa), np.uint8)
    for px, py, a1 in pieces:
        A1[py:py + cell, px:px + a1.shape[1]] = a1
    d = {'source': file + ' (SIL OFL)', 'size': size, 'cellHeight': cell, 'baseline': 2 - top, 'glyphs': glyphs,
         'width': Wa, 'height': Ha, 'alpha': base64.b64encode(A1.tobytes()).decode('ascii')}
    with open(os.path.join(folder, name + '.json'), 'w') as f:
        json.dump(d, f, separators=(',', ':'))
    print('font %-10s %3dpx cell %3d (one tone)' % (name, size, cell))


SCR_K, SCR_Y0 = 1600 / 1920, 30      # panel px -> centre screen px: x * K, y * K - Y0 (shared/g5_screen.js)


def bake_screen(rgb, tag, folder):
    """The centre screen's picture (shared/g5_screen.js): the panel at 1600 wide, rows 30..549 of it, as brightness (1600 x 520)
    and half-size colour (Cb | Cr, 800 wide each, 260 high), as One Piece Luffy's screen."""
    im = cv2.resize(rgb, (1600, 550), interpolation=cv2.INTER_AREA)[SCR_Y0:SCR_Y0 + 520]
    ycc_ = cv2.cvtColor(im, cv2.COLOR_RGB2YCrCb)
    save_art('g5-screen-%s-y' % tag, 1600, 520, ycc_[..., 0].tobytes(), folder)
    half = cv2.resize(ycc_, (800, 260), interpolation=cv2.INTER_AREA)
    C = np.zeros((260, 1600), np.uint8)
    C[:, :800] = half[..., 2]; C[:, 800:] = half[..., 1]
    save_art('g5-screen-%s-c' % tag, 1600, 260, C.tobytes(), folder)
    return im


def main():
    c = panel('comfort.png')
    s = panel('sport.png')
    # Sport Plus: the tower's "01" and the sign's EGGHEAD LABORATORY painted out (the gear and the speed go there)
    s = paint_out(s, [(874, 234, 940, 294)], 105)
    s = paint_out(s, [(1244, 240, 1406, 280), (1282, 274, 1376, 294)], 120)
    cy, ccb, ccr = ycc(c)
    sy, scb, scr = ycc(s)
    cmap, arches = comfort_maps(c)
    smap = sport_maps(s)
    at = np.zeros((AT_H, W), np.uint8)
    at[0:660] = cy; at[660:1320] = sy
    sq = lambda a: cv2.resize(a, (HW, CH), interpolation=cv2.INTER_AREA)
    sqc = lambda a: cv2.resize(a, (HW, CH), interpolation=cv2.INTER_NEAREST)   # codes are not blended
    r0, r1, r2 = 1320, 1320 + CH, 1320 + 2 * CH
    at[r0:r0 + CH, :HW] = sq(ccb); at[r0:r0 + CH, HW:] = sq(ccr)
    at[r1:r1 + CH, :HW] = sq(scb); at[r1:r1 + CH, HW:] = sq(scr)
    at[r2:r2 + CH, :HW] = sqc(cmap); at[r2:r2 + CH, HW:] = sqc(smap)
    save_art('g5-sky', W, AT_H, at.tobytes())
    print('arches', len(arches), json.dumps(arches))
    for name, m in (('comfort', cmap), ('sport', smap)):
        print(name, 'codes', {k: int(((m >= a) & (m <= b)).sum()) for k, (a, b) in
                              {'1': (1, 40), '2': (41, 80), '3': (81, 120), '4': (121, 160), '5': (161, 200), '6': (201, 254)}.items()})
    if PREVIEW:
        os.makedirs(PREVIEW, exist_ok=True)
        Image.fromarray(c).save(os.path.join(PREVIEW, 'c.png')); Image.fromarray(s).save(os.path.join(PREVIEW, 's.png'))
        pal = np.array([[0, 0, 0]] + [[255, 0, 0]] * 40 + [[255, 255, 0]] * 40 + [[0, 160, 255]] * 40 + [[0, 255, 0]] * 40 + [[0, 0, 255]] * 40 + [[255, 255, 255]] * 55, np.uint8)
        for name, m, img in (('cmap', cmap, c), ('smap', smap, s)):
            col = pal[m]
            base = cv2.resize(img, (HW, HH), interpolation=cv2.INTER_AREA)
            Image.fromarray(np.where(m[..., None] > 0, col // 2 + base // 2, base // 3)).save(os.path.join(PREVIEW, name + '.png'))
    # the fonts (digits tabular): Comfort Erica One, Sport Plus Tektur
    F = os.path.join(HUD, 'fonts')
    two_tone('g5c_speed', 'EricaOne-Regular.ttf', 64, '0123456789-', 3, F)
    two_tone('g5c_val', 'EricaOne-Regular.ttf', 30, '0123456789-%°', 2, F)
    two_tone('g5c_label', 'EricaOne-Regular.ttf', 18, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ+/ ', 2, F)
    two_tone('g5c_gear', 'EricaOne-Regular.ttf', 58, '0123456789PRNDMS-', 3, F)
    two_tone('g5s_speed', 'Tektur-Medium.ttf', 52, '0123456789-', 3, F)
    two_tone('g5s_val', 'Tektur-Medium.ttf', 24, '0123456789-%°', 2, F)
    two_tone('g5s_label', 'Tektur-Medium.ttf', 15, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ+/ 0123456789-%°', 2, F)   # its digits: fuel and oil beside the bars
    two_tone('g5s_gear', 'Tektur-Medium.ttf', 54, '0123456789PRNDMS-', 3, F)
    # the HUD (hudw/fonts, tools/gen_g5_hud.js): plain, lit and glowing by the HUD; the sunset's Erica One, Sport Plus's Tektur
    HF = os.path.join(HUD, '..', 'hudw', 'fonts')
    one_tone('g5h_speed', 'EricaOne-Regular.ttf', 46, '0123456789-', HF)
    one_tone('g5h_label', 'EricaOne-Regular.ttf', 16, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ/ ', HF)
    one_tone('g5h_gear', 'EricaOne-Regular.ttf', 42, '0123456789PRNDMS-', HF)
    one_tone('g5hs_speed', 'Tektur-Medium.ttf', 46, '0123456789-', HF)
    one_tone('g5hs_label', 'Tektur-Medium.ttf', 16, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ/ ', HF)
    one_tone('g5hs_gear', 'Tektur-Medium.ttf', 42, '0123456789PRNDMS-', HF)
    # the centre screen (art/, shared/g5_screen.js): its two pictures, and the cluster's two-tone fonts at its scale
    A = os.path.join(HUD, '..', 'art')
    bake_screen(c, 'comfort', A)
    bake_screen(s, 'plus', A)
    two_tone('g5sc_speed', 'EricaOne-Regular.ttf', 54, '0123456789-', 3, A)
    two_tone('g5sc_val', 'EricaOne-Regular.ttf', 26, '0123456789-%°', 2, A)
    two_tone('g5sc_label', 'EricaOne-Regular.ttf', 16, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ+/ ', 2, A)
    two_tone('g5sc_gear', 'EricaOne-Regular.ttf', 48, '0123456789PRNDMS-', 3, A)
    two_tone('g5ss_speed', 'Tektur-Medium.ttf', 44, '0123456789-', 3, A)
    two_tone('g5ss_val', 'Tektur-Medium.ttf', 21, '0123456789-%°', 2, A)
    two_tone('g5ss_label', 'Tektur-Medium.ttf', 14, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ+/ 0123456789-%°', 2, A)
    two_tone('g5ss_gear', 'Tektur-Medium.ttf', 45, '0123456789PRNDMS-', 3, A)


if __name__ == '__main__':
    main()
