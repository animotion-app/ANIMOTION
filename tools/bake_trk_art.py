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
import importlib.util as _ilu
_s = _ilu.spec_from_file_location('chroma_half', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'chroma_half.py')); CH = _ilu.module_from_spec(_s); _s.loader.exec_module(CH)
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
MAPS = {'rev': (1060, 1570), 'rail': (380, 720), 'oil': (1380, 1560), 'fuelA': (320, 480), 'fuelB': (1520, 1700), 'plate': (0, 820)}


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


BAR_W = 16.0                                                     # the bars' width (BMW's, against its labels)


def bar(c, top, bot, empty_end, caps):
    """BMW's gauge bar (his close-ups of BMW's, Dec 27 2026): four light grey segments (the layer dims the empty ones to mid
    grey), and one thin line along its outer side, coloured at its ends (oil: red hot top, blue cold bottom; fuel: red at 0)"""
    top, bot = np.array(top, float), np.array(bot, float); ax = (bot - top) / np.linalg.norm(bot - top); L = np.linalg.norm(bot - top)
    nrm = np.array([-ax[1], ax[0]]); wid = BAR_W
    for k in range(4):
        a0 = top + ax * (L * k / 4 + 2); a1 = top + ax * (L * (k + 1) / 4 - 2)
        path(c, [a0 - nrm * wid / 2, a0 + nrm * wid / 2, a1 + nrm * wid / 2, a1 - nrm * wid / 2])
        g = cairo.LinearGradient(0, min(a0[1], a1[1]), 0, max(a0[1], a1[1])); sh = 0.90 - 0.03 * k
        g.add_color_stop_rgb(0, min(1, sh * 1.06), min(1, sh * 1.06), min(1, sh * 1.08)); g.add_color_stop_rgb(1, sh * 0.9, sh * 0.9, sh * 0.92)
        c.set_source(g); c.fill()
    e = -nrm * (wid / 2 + 5); cap = dict(caps)
    c.set_line_width(2.4); c.set_line_cap(cairo.LINE_CAP_ROUND)
    for t0, t1, col in ((0.0, 0.17, cap.get('top')), (0.17, 0.85, None), (0.85, 1.0, cap.get('bot'))):
        c.set_source_rgba(*(col or (0.88, 0.89, 0.90)), 0.95); c.move_to(*(top + e + (bot - top) * t0)); c.line_to(*(top + e + (bot - top) * t1)); c.stroke()
    c.set_line_cap(cairo.LINE_CAP_BUTT)


# --- BMW's rev band, drawn clean (his car, Dec 26: the traced band was grainy round the red) --------------------------
# measured row by row on BMW's photo (IMG_1559 flattened): the band (a bright rim on its left edge), a dark channel, the
# rail (a pink highlight on its inner edge), the ticks (a dash across the channel at each thousand), the top line
def _xL(y): return 1338.0 - 0.6125 * (y - 140.0)                 # the band's left edge (its rim's outside)
def _xR(y): return 1439.5 - 0.6175 * (y - 140.0)                 # the band's right edge
def _rL(y): return 1431.0 - 0.6118 * (y - 200.0)                 # the rail's inner edge (below its top corner)
def _rR(y): return 1495.0 - 0.6125 * (y - 140.0)                 # the rail's outer edge
BAND_TOP, BAND_BOT = 127.5, 555.5
BAND = [(1335.0, BAND_TOP), (1447.5, BAND_TOP), (_xR(BAND_BOT), BAND_BOT), (_xL(BAND_BOT), BAND_BOT), (_xL(140.0), 140.0), (1340.0, 136.0)]
RAIL = [(1475.0, BAND_TOP), (1502.5, 123.5), (_rR(BAND_BOT), BAND_BOT), (_rL(BAND_BOT), BAND_BOT), (1443.5, 180.0), (1477.0, 140.0)]
TICK_Y = [155.5, 210.5, 265.5, 319.5, 378.0, 436.0, 493.0, 551.0]   # 8 .. 1
def _rin(y): return _rL(y) if y >= 180.0 else 1477.0 + (1443.5 - 1477.0) * (y - 140.0) / 40.0
TICKS = [[(_xR(y - 3.25) + 4.5, y - 3.25), (_rin(y - 3.25) + 2.0, y - 3.25), (_rin(y + 3.25) + 2.0, y + 3.25), (_xR(y + 3.25) + 4.5, y + 3.25)] for y in TICK_Y]
CLEAR = [(1248.0, 120.0), (1508.0, 120.0), (_rR(562.0) + 6.0, 562.0), (_xL(562.0) - 6.0, 562.0), (1328.0, 129.0), (1248.0, 129.0)]


def clean_band(c):
    """BMW's band, rail, ticks and top line, over the traced pieces (already cleared there)"""
    c.set_fill_rule(cairo.FILL_RULE_WINDING)
    path(c, BAND); g = cairo.LinearGradient(0, BAND_TOP, 0, BAND_BOT)
    g.add_color_stop_rgb(0, 117 / 255, 27 / 255, 37 / 255); g.add_color_stop_rgb(1, 102 / 255, 21 / 255, 30 / 255); c.set_source(g); c.fill()
    c.set_line_cap(cairo.LINE_CAP_BUTT); c.set_line_width(2.6)          # the rim, just inside its left edge
    c.move_to(_xL(140.0) + 1.3, 140.0); c.line_to(_xL(BAND_BOT) + 1.3, BAND_BOT); c.set_source_rgb(185 / 255, 72 / 255, 92 / 255); c.stroke()
    path(c, RAIL); c.set_source_rgb(176 / 255, 30 / 255, 38 / 255); c.fill()
    c.set_line_width(2.0); c.move_to(1477.0 + 1.0, 140.0); c.line_to(1443.5 + 1.0, 180.0); c.line_to(_rL(BAND_BOT) + 1.0, BAND_BOT)
    c.set_source_rgb(228 / 255, 112 / 255, 124 / 255); c.stroke()     # the rail's pink highlight
    for t in TICKS: path(c, t); c.set_source_rgb(200 / 255, 58 / 255, 82 / 255); c.fill()
    c.rectangle(1253.0, 124.5, 1502.0 - 1253.0, 2.2); c.set_source_rgb(176 / 255, 30 / 255, 38 / 255); c.fill()   # the top line
    c.rectangle(1422.0, 123.3, 1502.0 - 1422.0, 3.4); c.fill()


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
        if key in ('red_fill', 'red_line'):                         # not in the band's area: drawn clean below
            c.save(); c.rectangle(0, 0, W, H); path(c, CLEAR); c.set_fill_rule(cairo.FILL_RULE_EVEN_ODD); c.clip(); c.new_path()
        for L in S[key]:
            for r in L['rings']: path(c, straight(r))
            grad(c, L, L['rgb']) if key in ('white', 'red_fill') else c.set_source_rgb(*L['rgb']); c.fill()
        if key in ('red_fill', 'red_line'): c.restore(); c.set_fill_rule(cairo.FILL_RULE_EVEN_ODD)
    clean_band(c); c.set_fill_rule(cairo.FILL_RULE_EVEN_ODD)
    MS.icon_oil(c, *V['oil_icon'], 0.8)                                # BMW's oil can and fuel pumps (his car: missing)
    MS.icon_pump(c, *(V['fuelA_icon'] if st == 'A' else V['fuelB_icon']), 0.8)
    s.flush()
    rgb = np.frombuffer(s.get_data(), np.uint8).reshape(H, W, 4)[:, :, 2::-1].copy()
    rgb = clean_red(rgb)
    hi = np.clip(rgb.astype(np.float32) / 255.0 - 0.5, 0, 1)
    rgb = np.clip(rgb + cv2.GaussianBlur(hi, (0, 0), 2.2) * 255 * 0.35, 0, 255).astype(np.uint8)
    return Image.fromarray(rgb)


def straight(r, eps=2.0):
    """a traced ring (hundreds of points following the photo's wobble; his car, Dec 26: grainy round the red) made of
    straight runs: wobble under eps px straightened, BMW's real corners and notches kept"""
    if len(r) < 12: return r
    return cv2.approxPolyDP(np.float32(r).reshape(-1, 1, 2), eps, True).reshape(-1, 2).tolist()


def clean_red(rgb):
    """the traced red shapes nearly touch in places, leaving thin broken black slivers with red specks along them (his car,
    Dec 26: "grainy" round the red); BMW's has none. Gaps of up to 2 px between red shapes are filled from the red beside
    them and specks under 10 px removed; BMW's own black seams (wider) are kept."""
    r, g, b = [rgb[..., i].astype(np.int32) for i in range(3)]
    red = ((r > 70) & (r > g * 1.8) & (r > b * 1.3)).astype(np.uint8)
    n, l, st, _ = cv2.connectedComponentsWithStats(red, connectivity=8)
    speck = np.isin(l, [k for k in range(1, n) if st[k, 4] < 10])
    rgb = rgb.copy(); rgb[speck] = 0; red[speck] = 0
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
    gap = (cv2.morphologyEx(red, cv2.MORPH_CLOSE, k, iterations=1) > 0) & (red == 0) & (r + g + b < 160)
    if gap.any():
        rgb = cv2.inpaint(rgb, gap.astype(np.uint8), 2, cv2.INPAINT_TELEA)
    return rgb


def numbers(img, st):
    for v, x, y in V['rev']: MS.text(img, str(v), 27, x, y, PINK, 'bmw')
    MS.text(img, '1/min x 1000', 19, V['units']['rev'][0], V['units']['rev'][1], (240, 150, 160), 'label')
    for t, x, y in V['oil']: MS.text(img, t, 20 if t != '°C' else 17, x, y, WHITE, 'bmwl' if t != '°C' else 'label')   # BMW's wide label digits
    for t, x, y in (V['fuelA'] if st == 'A' else V['fuelB']): MS.text(img, t, 20, x, y, WHITE, 'bmwl')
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
    band = np.zeros((H, W), np.uint8); cv2.fillPoly(band, [np.int32(np.round(BAND))], 1)
    band = cv2.dilate(band, np.ones((3, 3), np.uint8)) > 0
    out['rev'] = np.where(band, rpos[:, None], -1)
    rail = np.zeros((H, W), np.uint8); cv2.polylines(rail, [np.int32(V['rail'])], False, 1, 15)
    r = np.where(rail > 0, spos[:, None], -1); r[(rail > 0) & (yy[:, None] > 601)] = 0; r[(rail > 0) & (yy[:, None] < 122)] = 1; out['rail'] = r
    for k, (top, bot) in V['bars'].items():
        top, bot = np.array(top, float), np.array(bot, float); ax = bot - top; L2 = float(ax @ ax); nrm = np.array([-ax[1], ax[0]]) / np.sqrt(L2)
        q = np.array([top - nrm * (BAR_W / 2 + 1), top + nrm * (BAR_W / 2 + 1), bot + nrm * (BAR_W / 2 + 1), bot - nrm * (BAR_W / 2 + 1)], np.int32); m = np.zeros((H, W), np.uint8); cv2.fillPoly(m, [q], 1)   # (short of the thin line)
        ys, xs = np.where(m > 0); t = np.clip(((xs - top[0]) * ax[0] + (ys - top[1]) * ax[1]) / L2, 0, 1)
        g = np.full((H, W), -1.0); g[ys, xs] = 1 - t; out[k] = g
    pm = np.zeros((H, W), np.uint8); cv2.fillPoly(pm, [np.int32(V['plate'])], 1); out['plate'] = np.where(pm > 0, 1.0, -1)
    tk = np.zeros((H, W), np.uint8)
    for t in TICKS: cv2.fillPoly(tk, [np.int32(np.round(t))], 1)
    tk = cv2.dilate(tk, np.ones((3, 3), np.uint8))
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
    at[:660] = yb[..., 0]; at[660:990, :960], at[660:990, 960:] = CH.half(yb[..., 1], yb[..., 2], 960, 330)
    at[990:1650, :820] = ya[:, :820, 0]
    at[990:1320, 820:1230], at[990:1320, 1230:1640] = CH.half(np.ascontiguousarray(ya[:, :820, 1]), np.ascontiguousarray(ya[:, :820, 2]), 410, 330)
    M = maps(); x = 820
    for k in ('rev', 'rail', 'oil', 'fuelA', 'fuelB', 'plate'):
        a, b = MAPS[k]; w = (b - a) // 2
        at[1320:1650, x:x + w] = CH.map_half(np.ascontiguousarray(enc(M[k][:, a:b])), w, 330); print('map', k, 'at x', x, 'w', w); x += w
    a, b = MAPS['rev']; at[990:1320, 1640:1640 + (b - a) // 2] = CH.map_half(np.ascontiguousarray(enc(M['ticks'][:, a:b])), (b - a) // 2, 330)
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
