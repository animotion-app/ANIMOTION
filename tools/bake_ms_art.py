#!/usr/bin/env python3
"""
M Sport (Dec 26 2026): BMW's own M Sport cluster (the blue speed rail, the red rev rail, the plates between), for the owner:
"make it exact". Drawn again from the geometry in tools/msport_vec.json: every rail, band, plate, grid line and gauge bar
measured off his reference pictures (ID8_4, ID8_6) flattened to the panel, kept as polygons and colours. No picture is
copied, no BMW typeface (Orbitron for the squared numbers, Tektur's 7 for BMW's diagonal one), no M logo.

    python3 tools/bake_ms_art.py

hud/art/ms-sky (R8, 1920 x 1890), as Fallout's (tools/bake_fo_art.py):
    rows    0..659   the art's brightness (Y), everything that doesn't move
    rows  660..989   960 wide halves at half size: Cb | Cr
    rows  990..1319  at half size: x 0..959 where each band pixel is along its scale (1..255 for 0..1; 0 elsewhere);
                     x 960..1919 where each gauge bar pixel is along its bar, empty end to full (1..255); the centre
                     plate, where Waze opens, 255
    rows 1320..1889  the numbers and words, each set in its own box (alpha), the shader picks a set:
                     x    0..339  the speed scale in km/h and its unit    (panel x 60..399, y 60..629)
                     x  340..679  the speed scale in mph and its unit
                     x  680..1059 the rev scale and its unit              (panel x 1440..1819, y 60..629)
                     x 1060..1439 a plug-in hybrid's power meter: ePOWER, eDRIVE, READY, CHARGE
                     x 1440..1659 the oil temperature's labels             (panel x 1370..1589, y 400..619), rows 1320..1539
                     x 1660..1879 the battery's labels (a plug-in hybrid)
hud/fonts ms_speed, ms_gear: the big speed and the gear letter (Orbitron Bold, its rounded-box O as BMW's zero).
"""
import base64
import importlib.util
import json
import os
import zlib
import importlib.util as _ilu
_s = _ilu.spec_from_file_location('chroma_half', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'chroma_half.py')); CH = _ilu.module_from_spec(_s); _s.loader.exec_module(CH)

import cairocffi as cairo
import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
HUD = os.path.join(HERE, '..', 'apps', 'custom_allinone', 'hud')
SRC = os.path.join(HERE, 'fonts-src')
W, H, AT_H = 1920, 660, 1890
V = json.load(open(os.path.join(HERE, 'msport_vec.json')))

# the scales: each number's place on the panel (measured on the reference), position 0 at the bottom
SPEED_Y = [608, 549, 491, 432, 374, 314, 258, 201, 144]
SPEED_X = [328, 276, 240, 203, 158, 128, 146, 169, 201]
KMH = ['0', '30', '60', '90', '120', '150', '210', '270', '330']
MPH = ['0', '20', '40', '60', '80', '100', '120', '160', '200']     # BMW's mph scale (the owner's other reference, ID8_2)
REV_Y = [582, 538, 479, 417, 361, 298, 241, 184, 127]
REV_X = [1612, 1633, 1676, 1715, 1742, 1773, 1748, 1714, 1687]
READY = 0.25                                                        # the power meter's READY: at the rev scale's 2

# --- the picture -------------------------------------------------------------------------------------------------------
def draw_base():
    s = cairo.ImageSurface(cairo.FORMAT_ARGB32, W, H); c = cairo.Context(s)
    c.set_source_rgb(0, 0, 0); c.paint()
    c.set_line_join(cairo.LINE_JOIN_ROUND); c.set_line_cap(cairo.LINE_CAP_ROUND)

    def path(p):
        c.move_to(*p[0])
        for q in p[1:]: c.line_to(*q)
        c.close_path()
    for P in V['plates']:                                           # each plate shaded top to bottom as measured
        p = np.array(P['poly'])
        if P['i'] not in (0, 10):                                   # BMW's plates are straight-edged: close the notches the reference's digits left
            p = cv2.convexHull(p.astype(np.float32)).reshape(-1, 2)
        y0, y1 = P['y']; path(p)
        g = cairo.LinearGradient(0, y0, 0, y1)
        for yy, col in P['stops']: g.add_color_stop_rgb(min(1, max(0, (yy - y0) / max(1, y1 - y0))), *col)
        c.set_source(g); c.fill()
    c.set_line_width(1.6); c.set_source_rgba(0.16, 0.40, 0.80, 0.55)   # BMW's thin lines across the plates
    for x1, y1, x2, y2 in V['grid']: c.move_to(x1, y1); c.line_to(x2, y2); c.stroke()
    for G in V['gauges']:                                           # the fuel and oil bars: four segments, light to dark
        top, bot = np.array(G['top']), np.array(G['bot']); ax = (bot - top) / np.linalg.norm(bot - top)
        nrm = np.array([-ax[1], ax[0]]); wid = G['wid']; L = np.linalg.norm(bot - top)
        for k in range(4):
            a0 = top + ax * L * (k / 4) + ax * 1.5; a1 = top + ax * L * ((k + 1) / 4) - ax * 1.5
            path([a0 - nrm * wid / 2, a0 + nrm * wid / 2, a1 + nrm * wid / 2, a1 - nrm * wid / 2])
            sh = 0.90 - 0.03 * k; g = cairo.LinearGradient(0, min(a0[1], a1[1]), 0, max(a0[1], a1[1]))   # BMW's: all light grey (lit)
            g.add_color_stop_rgb(0, *np.clip(np.array([sh, sh, sh * 1.02]) * 1.08, 0, 1)); g.add_color_stop_rgb(1, *(np.array([sh, sh, sh * 1.02]) * 0.9))
            c.set_source(g); c.fill()
        # BMW's thin line along the bar's outer edge (his close-ups, Dec 27 2026: ours was on the inner edge); on the oil, red
        # at its hot top and blue at its cold bottom, one line
        e = nrm * (wid / 2 + 4) * (1 if G['i'] == 2 else -1)
        c.set_line_width(2.4); c.set_line_cap(cairo.LINE_CAP_ROUND)
        if G['i'] == 2: c.set_source_rgba(0.88, 0.89, 0.90, 0.95); c.move_to(*(top + e)); c.line_to(*(bot + e)); c.stroke()
        else:
            for t0, t1, col in ((0.0, 0.17, (0.92, 0.16, 0.24)), (0.17, 0.85, (0.88, 0.89, 0.90)), (0.85, 1.0, (0.20, 0.62, 1.0))):
                c.set_source_rgba(*col, 0.95); c.move_to(*(top + e + (bot - top) * t0)); c.line_to(*(top + e + (bot - top) * t1)); c.stroke()
        c.set_line_cap(cairo.LINE_CAP_BUTT)
    for x0, x1, col in ((360, 905, (0.05, 0.45, 0.85)), (1015, 1560, (0.85, 0.08, 0.16))):   # the glow under the bottom rails
        g = cairo.LinearGradient(0, 618, 0, 640); g.add_color_stop_rgba(0, *col, 0.26); g.add_color_stop_rgba(1, *col, 0.0)
        c.set_source(g); c.rectangle(x0, 618, x1 - x0, 22); c.fill()
    c.set_fill_rule(cairo.FILL_RULE_EVEN_ODD)                       # the rails, walls, ticks: with their holes
    def by_bar_end(L):
        r0 = np.array(L['rings'][0], np.float32); cx, cy = r0.mean(0); col = np.array(L['rgb'])
        if cv2.contourArea(r0) > 260 or col.max() - col.min() < 0.25: return False
        return any(np.hypot(cx - q[0], cy - q[1]) < 34 for G in V['gauges'] for q in (G['top'], G['bot']))
    for L in V['lineart']:
        if by_bar_end(L): continue
        for r in L['rings']: path(r)
        c.set_source_rgb(*L['rgb']); c.fill()
    c.set_fill_rule(cairo.FILL_RULE_WINDING)
    # (BMW's two yellow shift marks are the layer's, at the car's own red mark: shared/msdash.js)
    for p in V['stops']: path(p); c.set_source_rgb(0.66, 0.66, 0.67); c.fill()
    icon_oil(c, 1421, 546, 0.95)                                    # BMW's oil can (between 100 and 50)
    icon_pump(c, 487, 548, 1.0)                                     # its fuel pump (beside the 1/2)
    s.flush()
    bgr = np.frombuffer(s.get_data(), np.uint8).reshape(H, W, 4)[:, :, :3].copy()      # cairo keeps B, G, R, A
    img = Image.fromarray(bgr[:, :, ::-1].copy())
    for t, x, y in (('1', 407, 428), ('1/2', 469, 497), ('0', 513, 586)): text(img, t, 20, x, y, (225, 227, 230), 'bmwl')     # the fuel's (BMW's narrow digits)
    return img


def icon_oil(c, x, y, s=1.0, col=(0.92, 0.93, 0.94)):
    """BMW's oil temperature symbol, outlined as on its dash: the oil can (spout, lid), a thermometer in it and the wavy
    oil line under it (his close-up of BMW's, Dec 27 2026); centred at x, y, s 1 about 36 px wide"""
    c.save(); c.translate(x, y); c.scale(s, s); c.set_source_rgb(*col); c.set_line_join(cairo.LINE_JOIN_ROUND); c.set_line_cap(cairo.LINE_CAP_ROUND)
    c.set_line_width(2.0)
    c.move_to(-12, -1); c.line_to(-12, 7); c.line_to(7, 7); c.line_to(15, -1); c.line_to(6, 1); c.line_to(1, -1); c.close_path(); c.stroke()
    c.move_to(-12, 1); c.line_to(-17, -2); c.line_to(-17, 2); c.stroke()
    c.move_to(15, -1); c.line_to(18, -3); c.stroke(); c.arc(18.5, 3.5, 1.3, 0, 6.3); c.fill()
    c.set_line_width(2.2); c.move_to(-3, 4); c.line_to(-3, -10); c.stroke()
    for k in range(3): c.move_to(-3, -8 + k * 3); c.line_to(0, -8 + k * 3); c.stroke()
    c.arc(-3, 4, 2.2, 0, 6.3); c.fill()
    c.set_line_width(1.8); c.move_to(-15, 11)
    for k in range(6): c.curve_to(-13 + k * 5, 9, -12 + k * 5, 13, -10 + k * 5, 11)
    c.stroke(); c.restore()


def icon_pump(c, x, y, s=1.0, col=(0.92, 0.93, 0.94)):
    """BMW's fuel pump and the arrow to the filler side (centred at x, y), as on its dash"""
    c.save(); c.translate(x, y); c.scale(s, s); c.set_source_rgb(*col); c.set_line_join(cairo.LINE_JOIN_ROUND)
    c.move_to(-11, -11); c.line_to(1, -11); c.line_to(1, 11); c.line_to(-11, 11); c.close_path(); c.fill()
    c.set_source_rgb(0, 0, 0); c.rectangle(-8.5, -8.5, 7, 6); c.fill(); c.set_source_rgb(*col)
    c.set_line_width(2.0); c.move_to(1, -6); c.line_to(5, -6); c.line_to(6, 6); c.curve_to(6, 9, 9, 9, 9, 6); c.line_to(8, -4); c.line_to(5, -8); c.stroke()
    c.move_to(12, -5); c.line_to(18, 0); c.line_to(12, 5); c.close_path(); c.fill(); c.restore()


def font(name, size, var=None):
    f = ImageFont.truetype(os.path.join(SRC, name), size)
    if var:
        try: f.set_variation_by_name(var)
        except Exception: pass
    return f


def glyphs(t, cap, face='orb', sx=1.12):
    """an L image of text t, its capitals `cap` px tall, in BMW's squared face (Orbitron; Tektur's 7)"""
    wide = face == 'bmwl'; face = 'bmw' if wide else face
    if face not in ('orb', 'bmw'):                                  # words: set whole, one baseline
        f = font(face, int(round(cap / 0.70))); bb = f.getbbox(t)
        m = Image.new('L', (bb[2] - bb[0] + 6, bb[3] - bb[1] + 6), 0); ImageDraw.Draw(m).text((3 - bb[0], 3 - bb[1]), t, font=f, fill=255)
        return m.crop(m.getbbox() or (0, 0, m.width, m.height))
    parts = []
    for ch in t:
        if face == 'bmw' and ch == '7': f, s, x = font('Tektur-Medium.ttf', int(round(cap / 0.72))), '7', 0.98
        elif face == 'bmw': f, s, x = font('Orbitron[wght].ttf', int(round(cap / 0.72)), 'Bold'), ('O' if ch == '0' else ch), 1.12 if wide else 0.86
        elif face == 'orb' and ch == '7': f, s, x = font('Tektur-Medium.ttf', int(round(cap / 0.72))), '7', 1.22
        elif face == 'orb': f, s, x = font('Orbitron[wght].ttf', int(round(cap / 0.72)), 'SemiBold'), ('O' if ch == '0' else ch), sx
        else: f, s, x = font(face, int(round(cap / 0.70))), ch, 1.0
        bb = f.getbbox(s); w, h = max(1, bb[2] - bb[0]) + 4, int(cap * 1.9)
        m = Image.new('L', (w, h), 0); ImageDraw.Draw(m).text((2 - bb[0], int(cap * 0.45) - bb[1] + int(round(cap / 0.72 * 0.0))), s, font=f, fill=255)
        if ch == ' ': m = Image.new('L', (int(cap * 0.35), h), 0)
        m = m.resize((max(1, int(m.width * x)), h), Image.LANCZOS)
        if face == 'bmw' and ch != ' ':                             # BMW sets its digits tight: no side padding
            bx = m.point(lambda v: 255 if v > 40 else 0).getbbox(); m = m.crop((bx[0], 0, bx[2], h)) if bx else m
        parts.append(m)
    gap = max(1, int(round(cap * (0.06 if face == 'bmw' else 0.10))))
    out = Image.new('L', (sum(p.width for p in parts) + gap * (len(parts) - 1), parts[0].height), 0); x = 0
    for p in parts: out.paste(p, (x, 0), p); x += p.width + gap
    bb = out.getbbox() or (0, 0, out.width, out.height)
    return out.crop((0, bb[1], out.width, bb[3]))


def text(img, t, cap, x, y, rgb, face='orb', anchor='c'):
    m = glyphs(t, cap, face if face != 'label' else 'BarlowSemiCondensed-Medium.ttf')
    ox = x - m.width // 2 if anchor == 'c' else x if anchor == 'l' else x - m.width
    img.paste(Image.new('RGB', m.size, rgb), (int(ox), int(y - m.height // 2)), m)


def stamp(plane, t, cap, x, y, face='orb', anchor='c'):
    """text into an alpha plane (max)"""
    m = np.array(glyphs(t, cap, face)); h, w = m.shape
    ox = int(x - w // 2 if anchor == 'c' else x if anchor == 'l' else x - w); oy = int(y - h // 2)
    y0, x0 = max(0, oy), max(0, ox); y1, x1 = min(plane.shape[0], oy + h), min(plane.shape[1], ox + w)
    plane[y0:y1, x0:x1] = np.maximum(plane[y0:y1, x0:x1], m[y0 - oy:y1 - oy, x0 - ox:x1 - ox])


# --- the live maps -------------------------------------------------------------------------------------------------------
def band_map():
    """where each band pixel is along its scale (0..1 at the numbers' heights, position 0 at the bottom), at full size"""
    out = np.zeros((H, W), np.float32)
    for side, ys in (('L', SPEED_Y), ('R', REV_Y)):
        m = np.zeros((H, W), np.uint8); cv2.fillPoly(m, [np.array(V['bands'][side], np.int32)], 1)
        m = cv2.dilate(m, np.ones((3, 3), np.uint8))
        yy = np.arange(H, dtype=np.float32)
        pos = np.interp(yy, ys[::-1], list(range(8, -1, -1))) / 8.0            # y increases downwards; the scale goes up
        pos = np.clip(pos, 0, 1)
        out[m > 0] = np.repeat(pos[:, None], W, 1)[m > 0]
    return out, (out > 0) | band_hit()


def band_hit():
    m = np.zeros((H, W), bool)
    for side in 'LR':
        k = np.zeros((H, W), np.uint8); cv2.fillPoly(k, [np.array(V['bands'][side], np.int32)], 1); m |= cv2.dilate(k, np.ones((3, 3), np.uint8)) > 0
    return m


def gauge_map():
    out = np.zeros((H, W), np.float32); hit = np.zeros((H, W), bool)
    for G in V['gauges']:
        top, bot = np.array(G['top']), np.array(G['bot']); ax = bot - top; L2 = float(ax @ ax)
        nrm = np.array([-ax[1], ax[0]]) / np.sqrt(L2); wid = G['wid'] + 6
        quad = np.array([top - nrm * wid / 2, top + nrm * wid / 2, bot + nrm * wid / 2, bot - nrm * wid / 2], np.int32)
        m = np.zeros((H, W), np.uint8); cv2.fillPoly(m, [quad], 1)
        ys, xs = np.where(m > 0)
        t = np.clip(((xs - top[0]) * ax[0] + (ys - top[1]) * ax[1]) / L2, 0, 1)
        out[ys, xs] = 1 - t                                                     # the top is full (fuel) or hot (oil)
        hit[ys, xs] = True
    for P in V['plates']:                                                       # the centre plate, where Waze opens: 1
        if P['i'] == 4:
            m = np.zeros((H, W), np.uint8); cv2.fillPoly(m, [cv2.convexHull(np.array(P['poly'], np.float32)).reshape(-1, 2).astype(np.int32)], 1)
            out[m > 0] = 1.0; hit[m > 0] = True
    return out, hit


def main():
    img = draw_base()
    img.save('/tmp/ms_base.png')
    ycc = np.asarray(img.convert('YCbCr'))
    at = np.zeros((AT_H, W), np.uint8)
    at[:660] = ycc[..., 0]
    half = lambda c: np.asarray(Image.fromarray(c).resize((960, 330), Image.BOX))
    at[660:990, :960], at[660:990, 960:] = CH.half(ycc[..., 1], ycc[..., 2], 960, 330)
    bm, bh = band_map(); gm, gh = gauge_map()
    enc = lambda v, h: np.where(h, 1 + np.round(v * 254), 0).astype(np.uint8)
    hb = lambda a: cv2.resize(a, (960, 330), interpolation=cv2.INTER_NEAREST)
    at[990:1320, :960] = CH.map_half(enc(bm, bh), 960, 330); at[990:1320, 960:] = CH.map_half(enc(gm, gh), 960, 330)
    # the numbers and words, each set in its box
    T = np.zeros((570, W), np.uint8)
    def setbox(ox, w, x0, y0, items):
        p = np.zeros((570, w), np.uint8)
        for t, cap, x, y, face, anc in items: stamp(p, t, cap, x - x0, y - y0, face, anc)
        T[:, ox:ox + w] = np.maximum(T[:, ox:ox + w], p)
    LBL = 'BarlowSemiCondensed-Medium.ttf'
    setbox(0, 340, 60, 60, [(t, 24, x, y, 'orb', 'c') for t, x, y in zip(KMH, SPEED_X, SPEED_Y)] + [('km/h', 20, 348, 82, LBL, 'c')])
    setbox(340, 340, 60, 60, [(t, 24, x, y, 'orb', 'c') for t, x, y in zip(MPH, SPEED_X, SPEED_Y)] + [('mph', 20, 348, 82, LBL, 'c')])
    setbox(680, 380, 1440, 60, [(str(i), 30, x, y, 'bmw', 'c') for i, (x, y) in enumerate(zip(REV_X, REV_Y)) if i] + [('1/min x 1000', 20, 1519, 82, LBL, 'c')])
    WORD = 'BarlowCondensed-Bold.ttf'
    setbox(1060, 380, 1440, 60, [('ePOWER', 20, 1519, 82, LBL, 'c'), ('eDRIVE', 22, REV_X[7] + 8, REV_Y[7], WORD, 'c'),
                                 ('READY', 22, REV_X[2] + 10, REV_Y[2], WORD, 'c'), ('CHARGE', 22, REV_X[0] + 10, REV_Y[0], WORD, 'c')])
    setbox(1440, 220, 1370, 400, [('150', 20, 1489, 428, 'bmwl', 'c'), ('°C', 17, 1477, 468, LBL, 'c'), ('100', 20, 1439, 508, 'bmwl', 'c'), ('50', 20, 1396, 586, 'bmwl', 'c')])
    setbox(1660, 220, 1370, 400, [('100', 20, 1489, 428, 'bmwl', 'c'), ('%', 17, 1477, 468, LBL, 'c'), ('50', 20, 1439, 508, 'bmwl', 'c'), ('0', 20, 1396, 586, 'bmwl', 'c')])
    at[1320:1890] = T
    d = {'w': W, 'h': AT_H, 'z': base64.b64encode(zlib.compress(at.tobytes(), 9)).decode('ascii'), 'fmt': 'r8'}
    with open(os.path.join(HUD, 'art', 'ms-sky.json'), 'w') as f: json.dump(d, f, separators=(',', ':'))
    print('art ms-sky %dx%d, %d KB' % (W, AT_H, len(d['z']) // 1024))
    cv2.imwrite('/tmp/ms_atlas.png', at)
    # the big speed and the gear letter
    spec = importlib.util.spec_from_file_location('mh', os.path.join(HERE, 'bake_mh_art.py')); mh = importlib.util.module_from_spec(spec); spec.loader.exec_module(mh)
    D = '0123456789'
    mh.bake_font('ms_speed', 'Orbitron[wght].ttf', 96, D + '-', 1.10, 'Bold', {'0': 'O'}, 1)
    mh.bake_font('ms_gear', 'Orbitron[wght].ttf', 96, 'PRNDSM-' + D, 1.10, 'Bold', {'0': 'O'}, 1)
    mh.bake_font('ms_unit', 'BarlowSemiCondensed-Medium.ttf', 28, ''.join(chr(i) for i in range(32, 127)))


if __name__ == '__main__':
    main()
