#!/usr/bin/env python3
"""
ID8 Track (Dec 26 2026): BMW's ID8 M Sport cluster in its Track view, drawn from the geometry below (each straight edge
fitted to BMCM's photos, flattened by tools/trk_extract.py; tools/trk_vec.json keeps the numbers' places): no picture copied,
no BMW typeface (Orbitron, Tektur's 7), no M logo.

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
                     A's fuel bar (x 340..500: 80), B's fuel bar (x 1520..1700: 90), B's left plate (x 0..820: 410, 255 in it);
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
# Every car its own scales, as ID8's (tools/bake_ms_art.py KINDS): m an M car; p any other petrol car or a plug-in hybrid (revs to
# 7; 160 mph / 260 km/h, 80 / 120 in the rail's corner); d a diesel (revs to 6). Heights from 0; shared/trkdash.js has the same
KIND = 'm'
_even = lambda n: [608.0 - (608.0 - 155.0) / n * k for k in range(n + 1)]
SPEED2 = [603.0, 530.5, 458.0, 385.5, 313.0, 258.7, 204.3, 150.0]
KINDS = {'m': dict(file='trk-sky'), 'p': dict(file='trk-skyp', rev=_even(7), speed=SPEED2), 'd': dict(file='trk-skyd', rev=_even(6), speed=SPEED2)}


def rev_places():
    """[(number, x, y)], the top first: BMW's own on an M car, else along the same slant"""
    if KIND == 'm': return V['rev']
    ys, xs = [r[2] for r in V['rev']], [r[1] for r in V['rev']]; Y = KINDS[KIND]['rev']
    return [[k, int(round(np.interp(Y[k], ys, xs))), int(round(Y[k]))] for k in range(len(Y) - 1, -1, -1)]


def speed_places(labels):
    """[(text, where it ends, y)], the top first"""
    if KIND == 'm': return [(t, x, y) for t, x, (v, _, y) in zip(labels[::-1], SPEED_R, V['speed'])]
    Y = KINDS[KIND]['speed']; ys = [r[2] for r in V['speed']]
    return [(labels[k], int(round(np.interp(Y[k], ys, SPEED_R))), int(round(Y[k]))) for k in range(len(Y) - 1, -1, -1)]


LBL = 'BarlowSemiCondensed-Medium.ttf'
WHITE = (236, 238, 240)
MAPS = {'rev': (1060, 1570), 'rail': (380, 720), 'oil': (1380, 1560), 'fuelA': (340, 500), 'fuelB': (1520, 1700), 'plate': (0, 820)}


# --- BMW's shapes, each fitted to its edges in the flattened photos (straight lines to a fifth of a pixel; Dec 27 2026: the
# traced outlines had waves, stray marks and missing bits). Corners (x, y, radius)
L_PLATE = [(199.8, 161.5, 0), (784.4, 161.5, 0), (536.0, 580.0, 0), (167.0, 580.0, 33), (60.2, 401.5, 0)]            # B's big left plate
HEX = [[(791.8, 161.5, 0), (1073.6, 161.5, 0), (1109.0, 224.2, 0), (1084.6, 266.5, 0), (730.9, 266.5, 0)],
       [(1113.3, 231.8, 0), (1179.3, 346.8, 0), (1038.8, 580.0, 33), (905.3, 580.0, 0)]]
HEX_A = [[(740.8, 161.5, 0), (784.3, 161.5, 0), (631.7, 418.8, 0), (610.0, 382.6, 0)],
         [(651.6, 400.0, 0), (1004.0, 400.0, 0), (897.6, 580.0, 0), (724.8, 580.0, 33), (636.0, 426.2, 0)]]
HEX_B = [[(651.6, 400.0, 0), (1004.0, 400.0, 0), (897.6, 580.0, 0), (544.8, 580.0, 0)]]
BLUE_HEX = [(161, 19, 80, 136), (190, 21, 74, 128), (230, 21, 65, 117), (260, 20, 61, 108), (295, 18, 54, 97), (330, 17, 49, 92), (410, 17, 47, 91),
            (435, 17, 49, 93), (460, 18, 54, 99), (490, 19, 61, 110), (535, 19, 70, 124), (580, 18, 78, 134)]
BLUE_L = [(161, 20, 77, 131), (200, 20, 67, 118), (230, 18, 57, 102), (260, 17, 49, 91), (290, 16, 43, 82), (320, 15, 38, 74), (380, 13, 32, 65),
          (440, 14, 33, 66), (470, 15, 38, 75), (500, 16, 45, 86), (530, 17, 54, 101), (560, 19, 62, 112), (580, 20, 67, 117)]
# BMW's thin lines, on the plates only
GRID = [[(1042.8, 161.0), (1165.0, 376.0)], [(1123.5, 298.5), (1160.0, 298.5)], [(1064.0, 544.3), (972.7, 544.3), (951.5, 582.0)], [(769.8, 399.0), (662.0, 582.0)], [(600.0, 295.5), (706.0, 295.5)]]
GRID_L = [[(620.2, 161.0), (543.3, 295.6), (371.0, 582.0)], [(706.0, 295.6), (543.3, 295.6), (686.0, 539.5)], [(396.0, 540.0), (420.0, 582.0)]]

# the rev band: every slanted edge falls 0.6125 across for each px down
K = -0.6125
def _xL(y): return 1338.2 + K * (y - 140.0)                      # the band's left edge (its rim's outside)
def _xR(y): return 1438.9 + K * (y - 140.0)                      # the band's right edge
def _rL(y): return 1428.2 + K * (y - 200.0)                      # the rail's pink inner line, its outside
def _rR(y): return 1494.3 + K * (y - 140.0)                      # the rail's outer edge
BAND_TOP, BAND_BOT = 121.2, 555.5
BAND = [(_xL(BAND_TOP), BAND_TOP), (_xR(BAND_TOP), BAND_TOP), (_xR(BAND_BOT), BAND_BOT), (_xL(BAND_BOT), BAND_BOT)]
TICK_Y = [155.5, 210.5, 265.5, 319.5, 378.0, 436.0, 493.0, 550.5]   # 8 .. 1
def ticks(): return [[(_xR(y - 3.3) + 5.5, y - 3.3), (_rL(y - 3.3) + 6.5, y - 3.3), (_rL(y + 3.3) + 6.5, y + 3.3), (_xR(y + 3.3) + 5.5, y + 3.3)] for y in (TICK_Y if KIND == 'm' else [q + 0.5 for q in KINDS[KIND]['rev'][1:]])]
# the speed rail (A): its middle line [x, y, radius] and width; the foot it runs into, thicker; a dash at each number
RAIL = [(690.0, 120.8, 0), (635.2, 120.8, 0), (523.9, 311.0, 16), (692.3, 598.0, 0)]
RAIL_W = 4.6
RAIL_FOOT = [(686.3, 592.0), (690.3, 589.7), ('c', (698.0, 603.0), (705.0, 615.4), (722.0, 615.4)), (788.6, 615.4), (792.6, 623.8), (716.0, 623.8), ('c', (702.0, 623.8), (694.5, 606.5), (686.3, 592.0))]
CYAN = [(118, 118, 198, 216), (160, 70, 178, 206), (311, 40, 168, 208), (450, 52, 166, 200), (600, 40, 152, 188), (624, 36, 148, 186)]
SPEED_Y = [150.5, 205.5, 259.5, 313.5, 371.5, 429.5, 487.5, 545.5]
SPEED_R = [605, 570, 536, 513, 538, 573, 606, 640, 672]          # where BMW's speed numbers end (each set flush to the rail)
# the small bars: x at the top and the bottom of the bar, and of its thin line; y from, to
GAUGES = {'fuelA': dict(y=(421.3, 598.3), bar=((368.0, 383.9), (471.4, 487.4)), line=((359.4, 363.7), (463.9, 468.4)), hot=False),
          'oil': dict(y=(431.0, 607.6), bar=((1521.9, 1538.0), (1412.7, 1429.0)), line=((1540.6, 1545.3), (1432.2, 1437.1)), hot=True),
          'fuelB': dict(y=(432.6, 609.4), bar=((1670.4, 1686.3), (1560.4, 1576.7)), line=((1689.8, 1694.6), (1579.4, 1584.2)), hot=False)}


def path(c, p):
    c.move_to(*p[0])
    for q in p[1:]: c.line_to(*q)
    c.close_path()


def curved(c, pts):
    c.move_to(*pts[0])
    for q in pts[1:]:
        if q[0] == 'c': c.curve_to(*q[1], *q[2], *q[3])
        else: c.line_to(*q)
    c.close_path()


def plates(c, P, blue, grid):
    for p in P: MS.rounded(c, p)
    c.set_source(MS.down(blue, 161, 580)); c.fill()
    c.save()
    for p in P: MS.rounded(c, p)
    c.clip(); c.set_line_width(1.5); c.set_line_join(cairo.LINE_JOIN_MITER)
    c.set_source(MS.down([(161, 62, 150, 220), (300, 58, 122, 190), (420, 50, 112, 182), (580, 50, 134, 206)], 161, 580, 255.0, 0.62))
    for g in grid:
        c.move_to(*g[0])
        for q in g[1:]: c.line_to(*q)
        c.stroke()
    c.restore()


def gauge(c, G):
    """BMW's small bar: four segments cut level, and its thin line beside it (the oil's red at the hot end, blue at the cold)"""
    (y0, y1), (tl, tr), (bl, br), h = G['y'], G['bar'][0], G['bar'][1], (G['y'][1] - G['y'][0]) / 4
    at = lambda a, b, y: a + (b - a) * (y - y0) / (y1 - y0)
    for n in range(4):
        a, b = y0 + n * h + (0.9 if n else 0), y0 + (n + 1) * h - (0.9 if n < 3 else 0)
        path(c, [(at(tl, bl, a), a), (at(tr, br, a), a), (at(tr, br, b), b), (at(tl, bl, b), b)])
        g = cairo.LinearGradient(0, a, 0, b); sh = 0.92 - 0.02 * n; g.add_color_stop_rgb(0, sh, sh, sh * 1.01); g.add_color_stop_rgb(1, sh * 0.88, sh * 0.88, sh * 0.90); c.set_source(g); c.fill()
    (tl, tr), (bl, br) = G['line']; W3 = (0.86, 0.87, 0.88)
    for a, b, col in ([(y0, y0 + 22.8, (0.90, 0.15, 0.26)), (y0 + 24.4, y1 - 22.8, W3), (y1 - 21.2, y1, (0.10, 0.58, 0.84))] if G['hot'] else [(y0, y1, W3)]):
        path(c, [(at(tl, bl, a), a), (at(tr, br, a), a), (at(tr, br, b), b), (at(tl, bl, b), b)]); c.set_source_rgb(*col); c.fill()


def rev_side(c):
    """the rev band with its rim, the rail with its pink inner line, the ticks, the top line, the white stop, the red foot"""
    rgb = lambda r, g, b: c.set_source_rgb(r / 255, g / 255, b / 255)
    path(c, BAND); c.set_source(MS.down([(121, 113, 26, 34), (555, 102, 22, 34)], 121, 555)); c.fill()
    path(c, [(_rL(BAND_TOP) + 5.0, BAND_TOP), (_rR(BAND_TOP), BAND_TOP), (_rR(BAND_BOT), BAND_BOT), (_rL(BAND_BOT) + 5.0, BAND_BOT)]); c.set_source(MS.down([(121, 180, 30, 48), (555, 172, 32, 50)], 121, 555)); c.fill()
    # (above the 8 the rail is narrower: no pink line there)
    path(c, [(_rL(BAND_TOP) + 4.0, BAND_TOP), (_rL(BAND_TOP) + 12.0, BAND_TOP), (_rL(152.2) + 12.0, 152.2), (_rL(152.2) + 4.0, 152.2)]); rgb(0, 0, 0); c.fill()
    # (the thin line beside the rail is BMW's redline: the layer's, shared/trkdash.js. All the way down the scale it is a car's with
    # its engine off, the photos this was drawn from; the owner, Dec 28 2026: "look at the original bmw redline see how that works")
    path(c, [(_rL(152.2), 152.2), (_rL(152.2) + 6.6, 152.2), (_rL(BAND_BOT) + 6.6, BAND_BOT), (_rL(BAND_BOT), BAND_BOT)]); rgb(0, 0, 0); c.fill()
    for t in ticks(): path(c, t); rgb(196, 62, 84); c.fill()
    # the top line, and the band's rim curving out of it
    path(c, [(1249.6, 127.8), (1253.6, 121.2), (_rR(121.2), 121.2), (_rR(127.8), 127.8)]); rgb(172, 40, 56); c.fill()
    path(c, [(1252.6, 122.9), (1253.6, 121.2), (_rR(121.2), 121.2), (_rR(122.9), 122.9)]); rgb(214, 128, 138); c.fill()
    c.save(); c.rectangle(1000, 121.2, 600, BAND_BOT - 121.2); c.clip(); c.set_line_width(3.0)
    m = 125.6; x = lambda y: _xL(y) + 1.8
    c.save(); MS.rounded(c, [(1322.0, m), (x(m), m, 9.0), (x(160.0), 160.0)], close=False); c.line_to(x(m), m); c.close_path(); rgb(140, 32, 44); c.fill(); c.restore()
    MS.rounded(c, [(1322.0, m), (x(m), m, 9.0), (x(562.0), 562.0)], close=False); c.set_source(MS.down([(121, 172, 40, 56), (128, 172, 40, 56), (142, 196, 92, 106), (562, 196, 92, 106)], 121, 562)); c.stroke(); c.restore()
    # the white stop at 0: a thin bar and a block
    wl, wr = (lambda y: 1076.9 - 0.6 * (y - 571.0)), (lambda y: 1230.0 - 0.61 * (y - 571.0))
    for a, b in ((560.0, 566.9), (569.6, 605.6)): path(c, [(wl(a), a), (wr(a), a), (wr(b), b), (wl(b), b)]); rgb(228, 226, 226); c.fill()
    # the red foot under it
    c.move_to(wl(605.6), 605.6); c.line_to(wr(605.6), 605.6); c.curve_to(1200.5, 620.5, 1196.0, 628.2, 1182.0, 628.2); c.line_to(864.8, 628.2); c.line_to(858.8, 616.8); c.line_to(1036.0, 616.8)
    c.curve_to(1048.0, 616.8, 1051.5, 612.0, wl(605.6), 605.6); c.close_path(); c.set_source(MS.down([(605, 176, 28, 42), (628, 166, 34, 56)], 605, 628)); c.fill()
    c.set_line_width(1.6); c.move_to(859.6, 617.6); c.line_to(1036.0, 617.6); c.curve_to(1048.5, 617.6, 1052.3, 612.6, wl(606.5) + 0.8, 606.5); rgb(206, 96, 112); c.stroke()


def strip_edge(c):
    """the top of BMW's lower strip, showing under the foot: blue at the left, fading along into red, gone before the panel ends"""
    c.save(); c.move_to(709.0, 632.4); c.line_to(1186.0, 632.4); c.curve_to(1191.0, 632.4, 1192.5, 636.5, 1194.5, 641.0); c.line_to(1196.0, 660.0); c.line_to(692.0, 660.0); c.close_path(); c.clip()
    g = cairo.LinearGradient(700, 0, 1190, 0)
    for t, col, a in ((0.0, (30, 98, 172), 1.0), (0.16, (28, 82, 146), 0.9), (0.42, (58, 34, 66), 0.6), (0.7, (140, 32, 46), 0.9), (1.0, (178, 34, 46), 1.0)): g.add_color_stop_rgba(t, *[v / 255 for v in col], a)
    c.rectangle(690, 632.4, 510, 5.6); c.set_source(g); c.fill()
    g = cairo.LinearGradient(700, 640, 880, 668)                    # the blue corner under it
    g.add_color_stop_rgba(0, 28 / 255, 94 / 255, 168 / 255, 1); g.add_color_stop_rgba(0.75, 20 / 255, 60 / 255, 110 / 255, 0); c.rectangle(690, 632.4, 200, 28); c.set_source(g); c.fill()
    g = cairo.LinearGradient(0, 637, 0, 658); g.add_color_stop_rgba(0, 0, 0, 0, 0); g.add_color_stop_rgba(1, 0, 0, 0, 1); c.rectangle(690, 637, 510, 23); c.set_source(g); c.fill()
    c.restore()


def speed_rail(c, w=None):
    """the speed rail's own line (w: as a mask, this much wider)"""
    c.set_line_join(cairo.LINE_JOIN_MITER); c.set_line_cap(cairo.LINE_CAP_BUTT); c.set_line_width(RAIL_W + (w or 0))
    MS.rounded(c, RAIL, close=False); c.stroke()


def draw(st):
    s = cairo.ImageSurface(cairo.FORMAT_ARGB32, W, H); c = cairo.Context(s)
    c.set_source_rgb(0, 0, 0); c.paint()
    plates(c, HEX + (HEX_A if st == 'A' else HEX_B), BLUE_HEX, GRID + ([] if st == 'A' else GRID_L))
    if st == 'B': plates(c, [L_PLATE], BLUE_L, GRID_L)
    gauge(c, GAUGES['oil']); gauge(c, GAUGES['fuelA' if st == 'A' else 'fuelB'])
    cy = MS.down(CYAN, 118, 624)
    if st == 'A':
        c.set_source(cy); speed_rail(c)
        for y in (SPEED_Y if KIND == 'm' else [q + 0.5 for q in SPEED2[:0:-1]]):       # a dash inside it at each number
            x = (635.2 - 0.5852 * (y - 120.8) if y < 311 else 523.9 + 0.5868 * (y - 311.0)) + (5.4 if y != 313.5 else 8.0)
            MS.rounded(c, [(x + 0.8, y - 2.1), (x + 9.0, y - 2.1, 1.5), (x + 9.0, y + 2.1, 1.5), (x - 0.4, y + 2.1)]); c.set_source_rgb(0.80, 0.92, 0.96); c.fill()
    else:                                                           # with the plate open only the rail's top corner stays
        c.save(); c.rectangle(600, 100, 100, 46.5); c.clip(); c.set_source(cy); speed_rail(c); c.restore()
    curved(c, RAIL_FOOT); c.set_source(cy); c.fill()
    if st == 'A': path(c, [(691.5, 600.6), (718.0, 600.6), (722.0, 607.4), (695.5, 607.4)]); c.set_source_rgb(0.90, 0.92, 0.93); c.fill()   # the 0's white dash
    strip_edge(c); rev_side(c)
    MS.icon_oil(c, *V['oil_icon'], 0.8)                                # BMW's oil can and fuel pumps (his car: missing)
    MS.icon_pump(c, *(V['fuelA_icon'] if st == 'A' else V['fuelB_icon']), 0.8)
    s.flush()
    return Image.fromarray(np.frombuffer(s.get_data(), np.uint8).reshape(H, W, 4)[:, :, 2::-1].copy())


def numbers(img, st):
    for v, x, y in rev_places(): k = 1.0 - 0.0014 * max(y - 370.0, 0.0); MS.text(img, str(v), 27, x, y, (int(255 * k), int(203 * k), int(203 * k)), 'scale')   # BMW's: dimmer towards the foot
    MS.text(img, '1/min x 1000', 20, V['units']['rev'][0], V['units']['rev'][1], (243, 127, 127), 'fit:156:Barlow-Medium.ttf')
    for t, x, y in V['oil']: MS.text(img, t, 20 if t != '°C' else 17, x, y, WHITE, 'bmwl' if t != '°C' else 'label')   # BMW's wide label digits
    for t, x, y in (V['fuelA'] if st == 'A' else V['fuelB']): MS.text(img, t, 20, x, y, WHITE, 'bmwl')
    # (A's speed unit is the layer's, with its numbers: km/h or mph)


def maps():
    """the live maps at full size: rev band position, rail position, gauge positions, B's plate, the band's ticks"""
    yy = np.arange(H, dtype=np.float32)
    ry = [r[2] for r in V['rev']]                                   # 8 .. 0, y growing
    rpos = np.clip(np.interp(yy, ry, [8, 7, 6, 5, 4, 3, 2, 1, 0]) / 8.0, 0, 1)
    sy = [r[2] for r in V['speed']]
    spos = np.clip(np.interp(yy, sy, [8, 7, 6, 5, 4, 3, 2, 1, 0]) / 8.0, 0, 1)
    out = {}
    def mask(fn, grow=(3, 5)):                                       # a shape as it is drawn, a little wider (the picture's own edge fades the light)
        su = cairo.ImageSurface(cairo.FORMAT_A8, W, H); c = cairo.Context(su); fn(c); su.flush()
        m = (np.frombuffer(su.get_data(), np.uint8).reshape(H, su.get_stride())[:, :W] > 0).astype(np.uint8)
        return cv2.dilate(m, np.ones(grow, np.uint8)) > 0 if grow else m > 0
    def fill(p):
        def fn(c): path(c, p); c.fill()
        return fn
    out['rev'] = np.where(mask(fill(BAND), (3, 3)) & (yy[:, None] >= 128), rpos[:, None], -1)            # (under the top line)
    r = np.where(mask(lambda c: speed_rail(c, 2.0)), spos[:, None], -1); r[(r >= 0) & (yy[:, None] < 122)] = 1; out['rail'] = r
    for k, G in GAUGES.items():
        (y0, y1), (tl, tr), (bl, br) = G['y'], *G['bar']
        out[k] = np.where(mask(fill([(tl - 0.8, y0 - 0.8), (tr + 0.8, y0 - 0.8), (br + 0.8, y1 + 0.8), (bl - 0.8, y1 + 0.8)]), None), np.clip(1 - (yy[:, None] + 0.5 - y0) / (y1 - y0), 0, 1), -1)
    out['plate'] = np.where(mask(lambda c: (MS.rounded(c, L_PLATE), c.fill()), None), 1.0, -1)
    tk = np.zeros((H, W), np.uint8)
    for t in ticks(): cv2.fillPoly(tk, [np.int32(np.round(t))], 1)
    out['ticks'] = np.where(tk > 0, 1.0, -1)
    return out


def enc(m):
    return np.where(m >= 0, 1 + np.round(np.clip(m, 0, 1) * 254), 0).astype(np.uint8)


def pack(a):
    """the parts laid out above (1925 rows) moved into the file the renderer gets (Dec 27 2026: 1425 rows, 2.6 MB, was 3.5: two of
    BMW's clusters must fit in its picture memory together while one opens over the other; only empty room left out): rows 0..569
    B's brightness from y 90; 570..854 its Cb | Cr; 855..1424: x 0..469 A's brightness over panel x 350..819; x 470.. rows
    855..1139 A's Cb, Cr (235 each), the maps rev, rail, oil, fuelA, fuelB, the ticks; rows 1140..1414 the speed numbers"""
    o = np.zeros((1425, W), np.uint8); assert not a[:90].any() and not a[990:1080, :820].any() and not (a[1080:1650, :350] > 20).any()
    o[:570] = a[90:660]; o[570:855] = a[660 + 45:990]
    o[855:1425, :470] = a[1080:1650, 350:820]
    x = 470
    for sx, w, row in ((820 + 175, 235, 990), (1230 + 175, 235, 990), (820, 255, 1320), (1075, 170, 1320), (1245, 90, 1320), (1335, 80, 1320), (1415, 90, 1320), (1640, 255, 990)):
        o[855:1140, x:x + w] = a[row + 45:row + 330, sx:sx + w]; x += w
    o[1140:1415, 470:1670] = a[1650:1925, :1200]
    return o


# a plug-in hybrid's own words (the shader puts them over the revs' numbers and the oil's labels): panel x, y, w, h; in the file x, y
# (deg0..3: a car that shows °F: 300, °F, 210, 120 where BMW has 150, °C, 100 and 50, as on its US cars)
DEG = {'deg0': (1427, 426, 82, 28, 1826, 1270), 'deg1': (1436, 466, 40, 28, 1826, 1300), 'deg2': (1386, 504, 70, 28, 1826, 1330), 'deg3': (1335, 582, 82, 28, 1826, 1360)}
HY = {'bat': (1360, 428, 150, 184, 1672, 1142), 'eDRIVE': (1472, 196, 92, 28, 1826, 1142), 'READY': (1296, 479, 92, 28, 1826, 1174),
      'CHARGE': (1259, 537, 92, 28, 1826, 1206), 'ePOWER': (1357, 92, 92, 28, 1826, 1238)}


def hybrid(o):
    WORD = 'BarlowCondensed-Bold.ttf'
    def put(k, items, icon=None):
        x, y, w, h, ax, ay = HY[k] if k in HY else DEG[k]; p = np.zeros((h, w), np.uint8)
        for t, cap, tx, ty, face, anc in items: MS.stamp(p, t, cap, tx - x, ty - y, face, anc)
        if icon: MS.stamp_icon(p, MS.icon_battery, icon[0] - x, icon[1] - y, 0.8)
        assert not o[ay:ay + h, ax:ax + w].any() and not p[0].any() and not p[-1].any() and not p[:, 0].any() and not p[:, -1].any(), k
        o[ay:ay + h, ax:ax + w] = p
    put('bat', [(t, 20 if t != '%' else 17, x, y, 'bmwl' if t != '%' else LBL, 'c') for t, (_, x, y) in zip(('100', '%', '50', '0'), V['oil'])], V['oil_icon'])
    rev = {v: (x, y) for v, x, y in V['rev']}
    for t, v in (('eDRIVE', 7), ('READY', 2), ('CHARGE', 1)): put(t, [(t, 22, rev[v][0] - 14, rev[v][1], WORD, 'l')])
    for k, (t, cap, tx, ty, f) in enumerate((('300', 20, 1466, 440, 'bmwl'), ('°F', 17, 1456, 480, LBL), ('210', 20, 1421, 518, 'bmwl'), ('120', 20, 1376, 596, 'bmwl'))): put('deg%d' % k, [(t, cap, tx, ty, f, 'c')])
    put('ePOWER', [('ePOWER', 19, V['units']['rev'][0], V['units']['rev'][1], LBL, 'c')])


def bake(kind):
    global KIND
    KIND = kind; K, M9 = (KMH, MPH) if kind == 'm' else (MS.KMH2, MS.MPH2)
    A, B = draw('A'), draw('B')
    numbers(A, 'A'); numbers(B, 'B')
    pv = A.copy()
    for t, x, y in speed_places(K): MS.text(pv, t, 23, x, y, WHITE, 'scale', 'r')
    MS.text(pv, 'km/h', 18, V['units']['speed'][0], V['units']['speed'][1], WHITE, 'label')
    pv.save('/tmp/trk_A%s.png' % kind); B.save('/tmp/trk_B%s.png' % kind)
    yb, ya = np.asarray(B.convert('YCbCr')), np.asarray(A.convert('YCbCr'))
    at = np.zeros((AT_H, W), np.uint8)
    half = lambda c, w, h: np.asarray(Image.fromarray(np.ascontiguousarray(c)).resize((w, h), Image.BOX))
    at[:660] = yb[..., 0]; at[660:990, :960], at[660:990, 960:] = CH.half(yb[..., 1], yb[..., 2], 960, 330)
    at[990:1650, :820] = ya[:, :820, 0]
    at[990:1320, 820:1230], at[990:1320, 1230:1640] = CH.half(np.ascontiguousarray(ya[:, :820, 1]), np.ascontiguousarray(ya[:, :820, 2]), 410, 330)
    M = maps(); x = 820
    for k in ('rev', 'rail', 'oil', 'fuelA', 'fuelB', 'plate'):
        a, b = MAPS[k]; w = (b - a) // 2
        at[1320:1650, x:x + w] = CH.map_half(np.ascontiguousarray(np.where(M[k][:, a:b] >= 0, 255, 0).astype(np.uint8)), w, 330); print('map', k, 'at x', x, 'w', w); x += w
    # (these maps only say which pixels are lit: where each is along its scale the shader works out from its height, below)
    a, b = MAPS['rev']; at[990:1320, 1640:1640 + (b - a) // 2] = CH.map_half(np.ascontiguousarray(enc(M['ticks'][:, a:b])), (b - a) // 2, 330)
    # the speed numbers and unit, km/h and mph (panel x 400..699, y 90..639)
    for ox, labels, unit in ((0, K, 'km/h'), (300, M9, 'mph')):
        p = np.zeros((550, 300), np.uint8)
        for t, xx, yy in speed_places(labels): MS.stamp(p, t, 23, xx - 400, yy - 90, 'scale', 'r')
        MS.stamp(p, unit, 18, V['units']['speed'][0] - 400, V['units']['speed'][1] - 90, LBL, 'c')
        at[1650:1925, ox * 2:ox * 2 + 300] = p[:275]; at[1650:1925, ox * 2 + 300:ox * 2 + 600] = p[275:]   # top half | bottom half
    at = pack(at); hybrid(at)
    d = {'w': W, 'h': at.shape[0], 'z': base64.b64encode(zlib.compress(at.tobytes(), 9)).decode('ascii'), 'fmt': 'r8'}
    with open(os.path.join(HUD, 'art', KINDS[kind]['file'] + '.json'), 'w') as f: json.dump(d, f, separators=(',', ':'))
    print('art %s %dx%d, %d KB' % (KINDS[kind]['file'], W, at.shape[0], len(d['z']) // 1024))
    cv2.imwrite('/tmp/trk_atlas%s.png' % kind, at)


def main():
    for k in KINDS: bake(k)
    _m = importlib.util.spec_from_file_location('mh', os.path.join(HERE, 'bake_mh_art.py')); mh = importlib.util.module_from_spec(_m); _m.loader.exec_module(mh)
    D = '0123456789'
    mh.bake_font('trk_gear', 'Orbitron[wght].ttf', 110, 'PRNDSM-' + D, 1.10, 'Bold', {'0': 'O'}, 1)
    mh.bake_font('trk_gnum', 'Orbitron[wght].ttf', 50, D, 1.10, 'Bold', {'0': 'O'}, 1)        # the gear, faint, before the D
    mh.bake_font('trk_speed', 'Orbitron[wght].ttf', 56, D + '-', 1.10, 'Bold', {'0': 'O'}, 1)
    mh.bake_font('trk_unit', LBL, 22, ''.join(chr(i) for i in range(32, 127)))


if __name__ == '__main__':
    main()
