#!/usr/bin/env python3
"""
ID8 Track (Dec 26 2026): BMW's ID8 M Sport cluster in its Track view, drawn from tools/trk_vec.json (BMW's shapes measured
off BMCM's photos by tools/trk_extract.py): no picture copied, no BMW typeface (Orbitron, Tektur's 7), no M logo.

    python3 tools/bake_trk_art.py

Two states (shared/trkdash.js blends them as BC turns the left side): A, the speedo (the speed rail and its numbers, the fuel
bar beside it); B, a menu page or Waze in the big left plate (the fuel bar beside the oil's).

hud/art/trk-sky (R8, 1920 x 1925; the car's renderer takes 2048 at most):
    rows    0..659   B's brightness (Y)
    rows  660..989   960 wide halves at half size: B's Cb | Cr
    rows  990..1649  x 0..819: A's brightness over x 0..819 (A differs from B only there, and by the fuel bar on the right)
                     x 820..1229, rows 990..1319: A's Cb (half size); x 1230..1639: A's Cr
                     rows 1320..1649 from x 820, at half size: the maps (1..255 along each, 0 elsewhere): the rev band
                     (panel x 1060..1570: 255 wide), the speed rail (panel x 380..720: 170), the oil bar (x 1360..1540: 90),
                     A's fuel bar (x 320..480: 80), B's fuel bar (x 1520..1700: 90), B's left plate (x 0..820: 410, 255 in it);
                     the rev band's ticks (x 1060..1570 again, 255 on a tick: their colour follows the redline)
    rows 1650..1924  the speed numbers and unit (panel x 400..699, y 90..639, alpha), each set in two halves side by side:
                     km/h y 90..364 at x 0..299, y 365..639 at x 300..599; mph at x 600..899 and 900..1199
hud/fonts trk_speed, trk_gear, trk_unit.
"""
import base64, importlib.util, json, os, zlib
import cairocffi as cairo
import cv2
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
HUD = os.path.join(HERE, '..', 'apps', 'custom_allinone', 'hud')
W, H, AT_H = 1920, 660, 1925          # (at most 2048 rows: the car's renderer's limit)
V = json.load(open(os.path.join(HERE, 'trk_vec.json')))
_s = importlib.util.spec_from_file_location('ms', os.path.join(HERE, 'bake_ms_art.py')); MS = importlib.util.module_from_spec(_s); _s.loader.exec_module(MS)
MPH = ['0', '20', '40', '60', '80', '100', '120', '160', '200']
KMH = ['0', '30', '60', '90', '120', '150', '210', '270', '330']
LBL = 'BarlowSemiCondensed-Medium.ttf'
WHITE, PINK = (236, 238, 240), (240, 150, 160)
MAPS = {'rev': (1060, 1570), 'rail': (380, 720), 'oil': (1360, 1540), 'fuelA': (320, 480), 'fuelB': (1520, 1700), 'plate': (0, 820)}


def path(c, p):
    c.move_to(*p[0])
    for q in p[1:]: c.line_to(*q)
    c.close_path()


def grad(c, P, rgb):
    st = P.get('stops') or []
    if len(st) < 2: c.set_source_rgb(*(st[0][1:] if st else rgb)); return
    y0, y1 = st[0][0], st[-1][0]
    g = cairo.LinearGradient(0, y0, 0, max(y1, y0 + 1))
    for s in st: g.add_color_stop_rgb((s[0] - y0) / max(1, y1 - y0), *s[1:])
    c.set_source(g)


def bar(c, top, bot, empty_end, caps):
    """BMW's gauge bar: four segments light to dark from the full end, a thin line along its outer side, coloured end caps"""
    top, bot = np.array(top, float), np.array(bot, float); ax = (bot - top) / np.linalg.norm(bot - top); L = np.linalg.norm(bot - top)
    nrm = np.array([-ax[1], ax[0]]); wid = 20.0
    for k in range(4):
        a0 = top + ax * (L * k / 4 + 2); a1 = top + ax * (L * (k + 1) / 4 - 2)
        path(c, [a0 - nrm * wid / 2, a0 + nrm * wid / 2, a1 + nrm * wid / 2, a1 - nrm * wid / 2])
        sh = 0.93 - 0.14 * k; c.set_source_rgb(sh, sh, sh * 1.01); c.fill()
    for at, col in caps:                                            # 'top' / 'bot': a short coloured tip on the outer line
        p0 = top if at == 'top' else bot; d = ax if at == 'top' else -ax
        q0 = p0 - nrm * (wid / 2 + 5); q1 = q0 + d * 18
        path(c, [q0 - nrm * 1.6, q1 - nrm * 1.6, q1 + nrm * 1.6, q0 + nrm * 1.6]); c.set_source_rgb(*col); c.fill()
    e = nrm * (wid / 2 + 5)
    c.set_source_rgba(0.88, 0.89, 0.91, 0.9); c.set_line_width(2.2); c.move_to(*(top - e + ax * 18)); c.line_to(*(bot - e - ax * 18)); c.stroke()


def draw(S, st):
    s = cairo.ImageSurface(cairo.FORMAT_ARGB32, W, H); c = cairo.Context(s)
    c.set_source_rgb(0, 0, 0); c.paint(); c.set_fill_rule(cairo.FILL_RULE_EVEN_ODD)
    for P in S['plates']: path(c, P['poly']); grad(c, P, None); c.fill()
    if st == 'B':                                                   # the dark seam round the big left plate, as BMW's
        path(c, V['plate']); c.set_source_rgb(0, 0, 0); c.set_line_width(5.0); c.stroke()
        for P in S['plates']:
            if P['poly'] == V['plate']: path(c, P['poly']); grad(c, P, None); c.fill()
    c.set_fill_rule(cairo.FILL_RULE_WINDING)
    RED, BLU = (0.92, 0.12, 0.16), (0.15, 0.55, 1.0)
    bar(c, *V['bars']['oil'], 'bot', [('top', RED), ('bot', BLU)])
    bar(c, *V['bars']['fuelA' if st == 'A' else 'fuelB'], 'bot', [('bot', RED)])
    if st == 'A':                                                   # BMW's speed rail
        c.set_line_join(cairo.LINE_JOIN_MITER); c.set_line_cap(cairo.LINE_CAP_BUTT); c.set_line_width(3.4)
        c.move_to(*V['rail'][0])
        for q in V['rail'][1:]: c.line_to(*q)
        c.set_source_rgb(*V['rail_rgb']); c.stroke()
    c.set_fill_rule(cairo.FILL_RULE_EVEN_ODD)
    for key in ('white', 'red_fill', 'red_line', 'cyan'):
        for L in S[key]:
            for r in L['rings']: path(c, r)
            grad(c, L, L['rgb']) if key in ('white', 'red_fill') else c.set_source_rgb(*L['rgb']); c.fill()
    s.flush()
    rgb = np.frombuffer(s.get_data(), np.uint8).reshape(H, W, 4)[:, :, 2::-1].copy()
    hi = np.clip(rgb.astype(np.float32) / 255.0 - 0.5, 0, 1)
    rgb = np.clip(rgb + cv2.GaussianBlur(hi, (0, 0), 2.2) * 255 * 0.35, 0, 255).astype(np.uint8)
    return Image.fromarray(rgb)


def numbers(img, st):
    for v, x, y in V['rev']: MS.text(img, str(v), 27, x, y, PINK, 'bmw')
    MS.text(img, '1/min x 1000', 19, V['units']['rev'][0], V['units']['rev'][1], (240, 150, 160), 'label')
    for t, x, y in V['oil']: MS.text(img, t, 19 if t != '°C' else 17, x, y, WHITE, 'bmw' if t != '°C' else 'label')
    for t, x, y in (V['fuelA'] if st == 'A' else V['fuelB']): MS.text(img, t, 19, x, y, WHITE, 'bmw')
    # (A's speed unit is the layer's, with its numbers: km/h or mph)


def rev_y2pos(y):
    ys = [r[2] for r in V['rev']][::-1]; return np.interp(y, ys[::-1] if ys[0] > ys[-1] else ys, list(range(8, -1, -1)) if ys[0] < ys[-1] else list(range(0, 9))) / 8.0


def maps():
    """the live maps at full size: rev band position, rail position, gauge positions, B's plate, the band's ticks"""
    yy = np.arange(H, dtype=np.float32)
    ry = [r[2] for r in V['rev']]                                   # 8 .. 0, y growing
    rpos = np.clip(np.interp(yy, ry, [8, 7, 6, 5, 4, 3, 2, 1, 0]) / 8.0, 0, 1)
    sy = [r[2] for r in V['speed']]
    spos = np.clip(np.interp(yy, sy, [8, 7, 6, 5, 4, 3, 2, 1, 0]) / 8.0, 0, 1)
    out = {}
    band = np.zeros((H, W), np.uint8)
    for L in V['B']['red_fill']:
        if cv2.contourArea(np.float32(L['rings'][0])) > 3000:
            for r in L['rings'][:1]: cv2.fillPoly(band, [np.int32(r)], 1)
    band = cv2.dilate(band, np.ones((3, 3), np.uint8)) > 0
    out['rev'] = np.where(band, rpos[:, None], -1)
    rail = np.zeros((H, W), np.uint8); cv2.polylines(rail, [np.int32(V['rail'])], False, 1, 15)
    r = np.where(rail > 0, spos[:, None], -1); r[(rail > 0) & (yy[:, None] > 601)] = 0; r[(rail > 0) & (yy[:, None] < 122)] = 1; out['rail'] = r
    for k, (top, bot) in V['bars'].items():
        top, bot = np.array(top, float), np.array(bot, float); ax = bot - top; L2 = float(ax @ ax); nrm = np.array([-ax[1], ax[0]]) / np.sqrt(L2)
        q = np.array([top - nrm * 13, top + nrm * 13, bot + nrm * 13, bot - nrm * 13], np.int32); m = np.zeros((H, W), np.uint8); cv2.fillPoly(m, [q], 1)
        ys, xs = np.where(m > 0); t = np.clip(((xs - top[0]) * ax[0] + (ys - top[1]) * ax[1]) / L2, 0, 1)
        g = np.full((H, W), -1.0); g[ys, xs] = 1 - t; out[k] = g
    pm = np.zeros((H, W), np.uint8); cv2.fillPoly(pm, [np.int32(V['plate'])], 1); out['plate'] = np.where(pm > 0, 1.0, -1)
    tk = np.zeros((H, W), np.uint8)
    for L in V['B']['red_line']:
        a = cv2.contourArea(np.float32(L['rings'][0]))
        if 15 < a < 400: cv2.fillPoly(tk, [np.int32(L['rings'][0])], 1)
    out['ticks'] = np.where(tk > 0, 1.0, -1)
    return out


def enc(m):
    return np.where(m >= 0, 1 + np.round(np.clip(m, 0, 1) * 254), 0).astype(np.uint8)


def main():
    A, B = draw(V['A'], 'A'), draw(V['B'], 'B')
    numbers(A, 'A'); numbers(B, 'B')
    pv = A.copy()
    for t, (v, x, y) in zip(KMH[::-1], V['speed']): MS.text(pv, t, 23, x, y, WHITE, 'orb')
    MS.text(pv, 'km/h', 18, V['units']['speed'][0], V['units']['speed'][1], WHITE, 'label')
    pv.save('/tmp/trk_A.png'); B.save('/tmp/trk_B.png')
    yb, ya = np.asarray(B.convert('YCbCr')), np.asarray(A.convert('YCbCr'))
    at = np.zeros((AT_H, W), np.uint8)
    half = lambda c, w, h: np.asarray(Image.fromarray(np.ascontiguousarray(c)).resize((w, h), Image.BOX))
    at[:660] = yb[..., 0]; at[660:990, :960] = half(yb[..., 1], 960, 330); at[660:990, 960:] = half(yb[..., 2], 960, 330)
    at[990:1650, :820] = ya[:, :820, 0]
    at[990:1320, 820:1230] = half(ya[:, :820, 1], 410, 330); at[990:1320, 1230:1640] = half(ya[:, :820, 2], 410, 330)
    M = maps(); x = 820
    for k in ('rev', 'rail', 'oil', 'fuelA', 'fuelB', 'plate'):
        a, b = MAPS[k]; w = (b - a) // 2
        at[1320:1650, x:x + w] = cv2.resize(enc(M[k][:, a:b]), (w, 330), interpolation=cv2.INTER_NEAREST); print('map', k, 'at x', x, 'w', w); x += w
    a, b = MAPS['rev']; at[990:1320, 1640:1640 + (b - a) // 2] = cv2.resize(enc(M['ticks'][:, a:b]), ((b - a) // 2, 330), interpolation=cv2.INTER_NEAREST)
    # the speed numbers and unit, km/h and mph (panel x 400..699, y 90..639)
    for ox, labels, unit in ((0, KMH, 'km/h'), (300, MPH, 'mph')):
        p = np.zeros((550, 300), np.uint8)
        for t, (v, xx, yy) in zip(labels[::-1], V['speed']): MS.stamp(p, t, 23, xx - 400, yy - 90, 'orb', 'c')
        MS.stamp(p, unit, 18, V['units']['speed'][0] - 400, V['units']['speed'][1] - 90, LBL, 'c')
        at[1650:1925, ox * 2:ox * 2 + 300] = p[:275]; at[1650:1925, ox * 2 + 300:ox * 2 + 600] = p[275:]   # top half | bottom half
    d = {'w': W, 'h': AT_H, 'z': base64.b64encode(zlib.compress(at.tobytes(), 9)).decode('ascii'), 'fmt': 'r8'}
    with open(os.path.join(HUD, 'art', 'trk-sky.json'), 'w') as f: json.dump(d, f, separators=(',', ':'))
    print('art trk-sky %dx%d, %d KB' % (W, AT_H, len(d['z']) // 1024))
    cv2.imwrite('/tmp/trk_atlas.png', at)
    _m = importlib.util.spec_from_file_location('mh', os.path.join(HERE, 'bake_mh_art.py')); mh = importlib.util.module_from_spec(_m); _m.loader.exec_module(mh)
    D = '0123456789'
    mh.bake_font('trk_gear', 'Orbitron[wght].ttf', 110, 'PRNDSM-' + D, 1.10, 'Bold', {'0': 'O'}, 1)
    mh.bake_font('trk_speed', 'Orbitron[wght].ttf', 56, D + '-', 1.10, 'Bold', {'0': 'O'}, 1)
    mh.bake_font('trk_unit', LBL, 22, ''.join(chr(i) for i in range(32, 127)))


if __name__ == '__main__':
    main()
