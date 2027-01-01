#!/usr/bin/env python3
"""
M Sport (Dec 26 2026): BMW's own M Sport cluster (the blue speed rail, the red rev rail, the plates between), for the owner:
"make it exact". Drawn from the geometry below: every rail, band, plate, grid line and gauge bar fitted to BMW's own picture
(ID8_4) flattened to the panel, as straight lines and arcs, the left side the right's mirror. No picture is copied, no BMW typeface (Orbitron for the squared numbers, Tektur's 7 for BMW's diagonal one), no M logo.

    python3 tools/bake_ms_art.py

hud/art/ms-sky (R8, 1920 x 1890), as Fallout's (tools/bake_fo_art.py):
    rows    0..659   the art's brightness (Y), everything that doesn't move
    rows  660..989   960 wide halves at half size: Cb | Cr
    rows  990..1319  at half size: x 0..959 where each band pixel is along its scale (1..255 for 0..1; 0 elsewhere);
                     x 960..1919 unused (the gauges and the Waze plate are worked out in the shader, msdash.js)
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

# the scales: each number's place on the panel (measured on the reference), position 0 at the bottom
# (Dec 29 2026, the owner: "our rpm numbers look like they need to be moved down slightly to match their scale". On a real iDrive 8 car
# every number is level with its mark, both sides; the flattened reference leaned: its speed numbers 6 px low, its rev numbers 9 high.
# Each at its mark now, moved along the rail so its distance from it stays.)
SPEED_Y = [602, 543.5, 485.5, 426.5, 366.5, 307, 250.5, 193.5, 137]
SPEED_X = [331.7, 279.4, 243.4, 206.4, 162.7, 131, 150, 173, 204.7]
KMH = ['0', '30', '60', '90', '120', '150', '210', '270', '330']
MPH = ['0', '20', '40', '60', '80', '100', '120', '160', '200']     # BMW's mph scale (the owner's other reference, ID8_2)
REV_Y = [592, 543.5, 485.5, 426.5, 366.5, 307, 250.5, 193.5, 137]
REV_X = [1605.7, 1629.6, 1671.9, 1709, 1738.6, 1775, 1753, 1719, 1692.3]
READY = 0.25                                                        # the power meter's READY: at the rev scale's 2

# Every car its own scales (the owner, Dec 28 2026: "perfect for all people no matter the car petrol diesel hybrid m car non m car"),
# as BMW's iDrive 8 has them (read off photos of an M340i, a 330i, two 320i, an M340d, three 330e and a US car):
#   m  an M car: revs to 8, 200 mph / 330 km/h (above, as BMW's M cluster)
#   p  any other petrol car, a plug-in hybrid too: revs to 7 and half a thousand on, the 4 in the rail's corner; 160 mph / 260 km/h,
#      80 / 120 in the corner, the last number level with the top line
#   d  a diesel: revs to 6, the 3 in the corner, the 6 level with the top line; the speed as p
# Between two numbers one height all along each straight half of the rail, a little less from 0 to 1 (it starts at the band's foot).
# Heights on the panel, from 0; shared/msdash.js has the same.
KINDS = {
    'm': dict(file='ms-sky', rev=[592.0, 543.5, 485.5, 426.5, 366.5, 307.0, 250.5, 193.5, 137.0], speed=[592.0, 543.5, 485.5, 426.5, 366.5, 307.0, 250.5, 193.5, 137.0]),
    'p': dict(file='ms-skyp', rev=[592.0, 528.5, 454.7, 380.8, 307.0, 250.3, 193.6, 137.0], speed=[592.0, 528.5, 454.7, 380.8, 307.0, 239.0, 171.0, 103.0]),
    'd': dict(file='ms-skyd', rev=[592.0, 506.3, 406.7, 307.0, 239.0, 171.0, 103.0], speed=[592.0, 528.5, 454.7, 380.8, 307.0, 239.0, 171.0, 103.0]),
}
KMH2 = ['0', '30', '60', '90', '120', '150', '200', '260']
MPH2 = ['0', '20', '40', '60', '80', '100', '120', '160']
KIND = 'm'

# --- the picture -------------------------------------------------------------------------------------------------------
# BMW's geometry, fitted to its own picture edge by edge (Dec 27 2026: the rails were traced pixel by pixel before, and on his
# car they waved, changed width and had bits missing). Everything is on the right-hand side; the left is its exact mirror
# about the panel's middle, x 960, as BMW's is. x at a height: upper part from y 140, lower part from y 360, px across per
# px down.
TOP, BOT = 103.0, 594.4                                             # the rails' top line and their cut ends
RAIL_O = ((1655.3, 0.535), (1711.0, -0.6265), 32)                   # the outer rail: outside edge (upper, lower, corner radius)
RAIL_I = ((1639.1, 0.533), (1701.2, -0.621), 28)                    #                 inside edge
BAND_I = ((1564.7, 0.5355), (1653.6, -0.6200), 38)                  # the band: its edge towards the plates
BAND_O = ((1614.7, 0.534), (1679.0, -0.6250), 23)                   #           its edge towards the rail
WALL_C = ((1556.9, 0.534), (1645.3, -0.6205), 30.5, 4.5)            # the thin inner line: its middle, radius, width
GAUGE = dict(y0=418.0, y1=596.0, l=1540.4, r=1559.9, k=-0.6160, lin=(1562.4, 1567.9))   # the small bars, x at y 420
# the plates: corners (x, y, radius)
M_PLATE = [(713.0, 147.6, 0), (1353.1, 147.6, 0), (1146.0, 561.1, 0), (632.2, 561.1, 32), (569.0, 435.1, 0)]
R_PLATES = [[(1362.1, 147.6, 0), (1519.5, 147.6, 24), (1557.5, 222.7, 0), (1530.4, 276.8, 0), (1297.3, 276.8, 0)],
            [(1562.0, 231.6, 0), (1606.9, 320.8, 0), (1551.7, 320.8, 0), (1534.6, 286.6, 0)],
            [(1238.0, 395.3, 0), (1471.0, 395.3, 0), (1387.9, 561.1, 32), (1154.9, 561.1, 0)]]
L_PLATES = [[(395.4, 147.6, 24), (480.7, 147.6, 0), (343.8, 420.0, 0), (297.1, 339.8, 26)],
            [(489.8, 147.6, 0), (586.4, 147.6, 38), (645.3, 264.9, 0), (625.2, 305.0, 0), (410.6, 305.0, 0)],
            [(508.5, 313.4, 0), (621.0, 313.4, 0), (564.1, 427.2, 0)]]
# BMW's blue down the plates (both sides alike, as in his photos of BMW's; the picture's left half lies in a shadow)
BLUE_Y = [(148, 0.055, 0.275, 0.540), (176, 0.059, 0.255, 0.502), (212, 0.059, 0.235, 0.447), (265, 0.067, 0.204, 0.384), (312, 0.067, 0.184, 0.349),
          (409, 0.067, 0.157, 0.322), (455, 0.063, 0.169, 0.341), (500, 0.055, 0.184, 0.365), (561, 0.043, 0.196, 0.373)]
GRID = [[(868.4, 147.6), (661.0, 561.1)], [(560.0, 315.0), (673.2, 533.7)], [(1024.2, 147.6), (1232.8, 561.1)], [(1089.0, 274.2), (1600.0, 274.2)],
        [(1274.7, 147.6), (1340.0, 276.8)], [(557.7, 304.2), (786.3, 304.2)], [(612.0, 192.5), (557.7, 304.2)], [(551.0, 313.4), (529.5, 356.3)],
        [(926.6, 561.1), (963.2, 486.3), (1184.0, 486.3)], [(1400.4, 395.3), (1436.0, 466.5)]]
RAIL_RED = [(103, 255, 48, 92), (150, 255, 36, 88), (190, 255, 29, 85), (230, 255, 19, 84), (270, 255, 16, 72), (310, 255, 17, 60), (350, 255, 17, 50),
            (390, 245, 16, 42), (430, 231, 17, 34), (470, 217, 30, 40), (510, 203, 43, 48), (550, 189, 56, 54), (594, 170, 65, 58)]
RAIL_BLUE = [(103, 70, 180, 231), (150, 43, 164, 225), (190, 27, 156, 222), (230, 10, 148, 219), (270, 7, 146, 220), (350, 7, 143, 222), (390, 7, 136, 214),
             (430, 8, 131, 205), (470, 12, 133, 196), (510, 16, 132, 186), (550, 20, 137, 176), (594, 22, 134, 164)]


def at(e, y):
    """an edge's x at height y (its straight parts)"""
    return e[0][0] + e[0][1] * (y - 140.0) if y < corner(e)[1] else e[1][0] + e[1][1] * (y - 360.0)


def corner(e):
    """where an edge's two straight parts meet"""
    (a, ka), (b, kb) = e[0], e[1]
    y = (b - 360.0 * kb - a + 140.0 * ka) / (ka - kb)
    return a + ka * (y - 140.0), y


def rounded(c, pts, close=True):
    """a path through pts [(x, y, radius)], each corner an arc touching both its sides"""
    n = len(pts); P = [np.array(p[:2], float) for p in pts]
    for i in range(n):
        p, r = P[i], (pts[i][2] if len(pts[i]) > 2 else 0)
        end = not close and i in (0, n - 1)
        if r <= 0 or end:
            (c.line_to if i else c.move_to)(*p); continue
        a, b = P[i - 1] - p, P[(i + 1) % n] - p; a /= np.linalg.norm(a); b /= np.linalg.norm(b)
        half = np.arccos(np.clip(a @ b, -1, 1)) / 2; t = r / np.tan(half); s = p + a * t; e = p + b * t
        k = 4 / 3 * np.tan((np.pi - 2 * half) / 4) * r
        (c.line_to if i else c.move_to)(*s); c.curve_to(*(s - a * k), *(e - b * k), *e)
    if close: c.close_path()


def down(stops, y0, y1, div=255.0, alpha=1.0):
    g = cairo.LinearGradient(0, y0, 0, y1)
    for y, *col in stops: g.add_color_stop_rgba(min(1, max(0, (y - y0) / (y1 - y0))), *[v / div for v in col], alpha)
    return g


def side(c, left):
    """one side's rails, band, ticks and gauge, drawn on the right; the left mirrored about x 960"""
    c.save()
    if left: c.translate(1920, 0); c.scale(-1, 1)
    rail = down(RAIL_BLUE if left else RAIL_RED, TOP, BOT)
    edge = lambda e: [(at(e, 107.0), 107.0), (*corner(e), e[2]), (at(e, BOT), BOT)]
    # the band (the layer lights it)
    a, b = edge(BAND_I), edge(BAND_O); rounded(c, [a[0], a[1], a[2], b[2], b[1], b[0]])
    c.set_source(down([(107, 2, 40, 61), (190, 2, 38, 58), (270, 2, 33, 51), (350, 3, 30, 46), (430, 4, 25, 38), (510, 3, 19, 27), (594, 4, 14, 21)] if left else
                      [(107, 126, 18, 31), (190, 122, 18, 31), (270, 105, 18, 29), (350, 94, 17, 27), (430, 74, 16, 23), (510, 59, 15, 20), (594, 41, 13, 17)], TOP, BOT)); c.fill()
    def ticks():
        # a tick at each number, bright at its free end, fading into the rail
        for y in KINDS[KIND]['speed' if left else 'rev'][1:]:
            if y < 110: continue                                        # (level with the top line: the line is its tick)
            k = RAIL_I[0][1] if y < 306 else RAIL_I[1][1]; xr = at(RAIL_I, y) - (4.0 if abs(y - 307) < 1 else 0.0); x0 = xr - 14.5
            rounded(c, [(x0 - 2 * k, y - 2.0), (xr - 2 * k + 1, y - 2.0), (xr + 2 * k + 1, y + 2.0), (x0 + 2 * k, y + 2.0)])
            g = cairo.LinearGradient(x0, 0, xr + 1, 0); col = (0.16, 0.66, 0.90) if left else (1.0, 0.18, 0.33); dim = 1.0 if y < 400 else 0.85
            g.add_color_stop_rgb(0, *[v * dim for v in col]); g.add_color_stop_rgb(0.45, *[v * dim * 0.9 for v in col]); g.add_color_stop_rgb(1, *[v * 0.35 for v in col]); c.set_source(g); c.fill()
    if KIND != 'm': ticks()                                          # (under the rail: a plug-in hybrid's power meter has others there, and nothing of these may stay on the rail's edge)
    # the outer rail, with the top line it starts from
    a, b = edge(RAIL_O), edge(RAIL_I)
    rounded(c, [(at(RAIL_O, TOP), TOP), a[1], a[2], b[2], b[1], (at(RAIL_I, 107.2), 107.2), (1250.8, 107.2), (1248.8, TOP)]); c.set_source(rail); c.fill()
    # the thin inner line, one width all along, curving out of the top line
    c.set_line_width(WALL_C[3]); c.set_line_cap(cairo.LINE_CAP_BUTT); c.save(); c.rectangle(1200, TOP, 600, BOT - TOP); c.clip()
    x, y = corner(WALL_C); top = 105.0
    rounded(c, [(1440.0, top), (at(WALL_C, top), top, 30.5), (x, y, WALL_C[2]), (at(WALL_C, 602.0), 602.0)], close=False); c.set_source(rail); c.stroke(); c.restore()
    if KIND == 'm': ticks()
    # the small bar: four segments cut level, as BMW's, and its thin line: on the oil, red at the hot end and blue at the cold
    G = GAUGE; gx = lambda x, y: x + G['k'] * (y - 420.0); H4 = (G['y1'] - G['y0']) / 4
    for n in range(4):
        ya, yb = G['y0'] + n * H4 + (0.8 if n else 0), G['y0'] + (n + 1) * H4 - (0.8 if n < 3 else 0)
        rounded(c, [(gx(G['l'], ya), ya), (gx(G['r'], ya), ya), (gx(G['r'], yb), yb), (gx(G['l'], yb), yb)])
        g = cairo.LinearGradient(0, ya, 0, yb); sh = 0.92 - 0.02 * n; g.add_color_stop_rgb(0, sh, sh, sh * 1.01); g.add_color_stop_rgb(1, sh * 0.88, sh * 0.88, sh * 0.90); c.set_source(g); c.fill()
    parts = [(G['y0'], G['y1'], (0.86, 0.87, 0.88))] if left else [(G['y0'], 434.0, (0.92, 0.14, 0.30)), (435.6, 577.0, (0.86, 0.87, 0.88)), (578.6, G['y1'], (0.12, 0.62, 0.86))]
    for ya, yb, col in parts:
        rounded(c, [(gx(G['lin'][0], ya), ya), (gx(G['lin'][1], ya), ya), (gx(G['lin'][1], yb), yb), (gx(G['lin'][0], yb), yb)]); c.set_source_rgb(*col); c.fill()
    # the foot: the white stop, the bottom rail and its reflection
    rounded(c, [(1495.6, 598.4), (1562.2, 598.4), (1558.0, 605.6), (1491.4, 605.6)]); c.set_source_rgb(0.66, 0.66, 0.67); c.fill()
    c.move_to(1555.5, 609.6); c.curve_to(1547, 617, 1538, 620.8, 1523.5, 620.8); c.line_to(1015.2, 620.8); c.line_to(1011.4, 613.8); c.line_to(1477, 613.8); c.line_to(1489, 609.6); c.close_path()
    c.set_source_rgb(*((0.0, 0.345, 0.62) if left else (0.62, 0.066, 0.20))); c.fill()
    c.save(); c.move_to(1330, 626.3); c.line_to(1523.5, 626.3); c.curve_to(1545, 626.3, 1558, 634, 1574, 650); c.line_to(1330, 650); c.close_path(); c.clip()
    col = (0.0, 0.33, 0.60) if left else (0.62, 0.05, 0.12)
    g = cairo.LinearGradient(1365, 0, 1525, 0); g.add_color_stop_rgba(0, *col, 0); g.add_color_stop_rgba(1, *col, 1); c.set_source(g); c.paint()
    g = cairo.LinearGradient(0, 626, 0, 650); g.add_color_stop_rgba(0, 0, 0, 0, 0); g.add_color_stop_rgba(1, 0, 0, 0, 1); c.set_source(g); c.paint(); c.restore()
    c.restore()


def draw_base():
    s = cairo.ImageSurface(cairo.FORMAT_ARGB32, W, H); c = cairo.Context(s)
    c.set_source_rgb(0, 0, 0); c.paint()
    plates = [M_PLATE] + R_PLATES + L_PLATES
    for P in plates: rounded(c, P)
    c.set_source(down(BLUE_Y, 148, 561, 1.0)); c.fill()
    c.save()                                                        # BMW's thin lines, on the plates only
    for P in plates: rounded(c, P)
    c.clip(); c.set_line_width(1.5); c.set_line_join(cairo.LINE_JOIN_MITER)
    c.set_source(down([(148, 0.09, 0.50, 0.86), (230, 0.09, 0.38, 0.82), (420, 0.09, 0.28, 0.72), (561, 0.09, 0.38, 0.80)], 148, 561, 1.0, 0.8))
    for g in GRID:
        c.move_to(*g[0])
        for q in g[1:]: c.line_to(*q)
        c.stroke()
    c.restore()
    side(c, False); side(c, True)
    # (BMW's two yellow shift marks and its red strip are the layer's, at the car's own red mark: shared/msdash.js)
    # (BMW's oil can, or a plug-in hybrid's battery, comes with the labels: main())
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


def icon_battery(c, x, y, s=1.0, col=(0.92, 0.93, 0.94)):
    """a battery's outline with its pole and its charge, in the oil can's line weight (centred at x, y; s 1: 34 px wide)"""
    c.save(); c.translate(x, y); c.scale(s, s); c.set_source_rgb(*col); c.set_line_join(cairo.LINE_JOIN_ROUND); c.set_line_width(2.0)
    c.rectangle(-16, -8, 29, 16); c.stroke(); c.rectangle(14, -3.5, 3.5, 7); c.fill()
    for k in range(3): c.rectangle(-12.5 + k * 7.6, -4.5, 5.6, 9); c.fill()
    c.restore()


def stamp_icon(plane, fn, x, y, s):
    """a symbol into an alpha plane (max), centred at x, y"""
    h, w = plane.shape; su = cairo.ImageSurface(cairo.FORMAT_RGB24, w, h); c = cairo.Context(su); fn(c, x, y, s, (1, 1, 1)); su.flush()
    np.maximum(plane, np.frombuffer(su.get_data(), np.uint8).reshape(h, su.get_stride())[:, :w * 4:4], out=plane)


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


# BMW's scale numbers: each digit's width against its height, and the room between two (measured on BMW's own picture flattened to
# the panel, Dec 28 2026: ours were 23 % too narrow on the revs and too far apart on the speed)
DIGIT_W = {'0': 1.12, '1': 0.52, '2': 1.06, '3': 1.04, '4': 1.23, '5': 1.06, '6': 1.17, '7': 1.14, '8': 1.16, '9': 1.17}
DIGIT_GAP = 0.23


def scale_digits(t, cap):
    """a scale number at BMW's proportions: Orbitron Bold, each digit set to its width; the 7 and the 4 from Michroma (their
    plain slanting leg), as heavy as the rest"""
    k, H8 = 8, int(round(cap * 8)); parts = []
    for ch in t:
        f = font('Michroma-Regular.ttf', H8 * 2) if ch in '74' else font('Orbitron[wght].ttf', H8 * 2, 'Bold')
        s = 'O' if ch == '0' else ch; m = Image.new('L', (H8 * 4, H8 * 4), 0); ImageDraw.Draw(m).text((H8 // 2, H8 // 2), s, font=f, fill=255)
        w = int(round(DIGIT_W[ch] * cap * k)); g = 0 if ch not in '74' else int(round(cap * 0.40))
        m = m.crop(m.getbbox()).resize((w - 2 * g, H8 - 2 * g), Image.LANCZOS)
        if g:
            b = Image.new('L', (w, H8), 0); b.paste(m, (g, g)); m = Image.fromarray(cv2.dilate(np.asarray(b), np.ones((2 * g + 1, 2 * g + 1), np.uint8)))
        parts.append(m)
    gap = int(round(DIGIT_GAP * cap * k)); W8 = sum(p.width for p in parts) + gap * (len(parts) - 1)
    out = Image.new('L', (int(np.ceil(W8 / k)) * k, H8 + (-H8) % k), 0); x = 0
    for p in parts: out.paste(p, (x, 0)); x += p.width + gap
    return out.resize((out.width // k, out.height // k), Image.BOX)


def glyphs(t, cap, face='orb', sx=1.12):
    """an L image of text t, its capitals `cap` px tall, in BMW's squared face (Orbitron; Tektur's 7)"""
    if face == 'scale': return scale_digits(t, cap)
    if face.startswith('fit:'):                                     # 'fit:<width>:<font>': a label set to BMW's own width
        _, w, fn = face.split(':'); m = glyphs(t, cap * 4, fn); return m.resize((int(w), int(round(m.height / 4))), Image.LANCZOS)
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
    """which pixels are the band's (where each is along its scale the shader works out from its height, by the ticks: a map of
    positions blended towards 0 at its edge and lit dots along the thin inner line, Dec 27 2026)"""
    # the band as it is drawn, its corners rounded alike (cut straight, the light broke up at the tips), a little wider: its
    # smooth edge is the picture's own (the shader), the map only has to cover it, in the black beside it
    surf = cairo.ImageSurface(cairo.FORMAT_A8, W, H); c = cairo.Context(surf)
    edge = lambda e: [(at(e, 107.0), 107.0), (*corner(e), e[2]), (at(e, BOT), BOT)]
    a, b = edge(BAND_I), edge(BAND_O); rounded(c, [a[0], a[1], a[2], b[2], b[1], b[0]]); c.fill(); surf.flush()
    m = np.frombuffer(surf.get_data(), np.uint8).reshape(H, surf.get_stride())[:, :W] > 0
    m = (m | m[:, ::-1]).astype(np.uint8)
    hit = cv2.dilate(m, np.ones((3, 3), np.uint8)) > 0
    return hit.astype(np.float32), hit


# where everything sits in the file (Dec 27 2026: 2.0 MB for the renderer, was 3.5: two of BMW's clusters must fit in its picture
# memory together while one opens over the other; nothing is drawn smaller, only the empty room left out). shared/msdash.js
# reads it with the same numbers
PK = dict(y0=100, rows=1110, chroma=560, text=840, half=365,
          left=(314.0, 128.0, 0.58, -84, 144), right=(306.0, 1773.0, -0.58, -40, 106), sets=(('kmh', 0, 'left'), ('mph', 288, 'left'), ('rev', 576, 'right'), ('pow', 788, 'right')),
          unit=(('rpm', 1000, 840, 1440, 160), ('pwr', 1000, 880, 1444, 150), ('kmh', 1000, 920, 308, 80), ('mph', 1080, 920, 308, 80)), lab=((1160, 1440), (1312, 1660)), band=(1470, 1500, 110))


# what only some cars show, in the small file's empty room: panel x, y, w, h; in the file x, y (shared/msdash.js EXTRA)
EXTRA = {'kmhTop': (176, 84, 108, 40, 1000, 960), 'mphTop': (176, 84, 108, 40, 1000, 1000), 'revTop': (1640, 80, 60, 46, 1000, 1040), 'degF': (1345, 410, 175, 200, 1590, 840)}


def extra(o):
    """the °F labels (every car); on the shorter scales the number level with the top line, on its own (above the leaning strips)"""
    LBL = 'BarlowSemiCondensed-Medium.ttf'
    def put(k, items, icon=None):
        x, y, w, h, ax, ay = EXTRA[k]; p = np.zeros((h, w), np.uint8)
        for t, cap, tx, ty, face, anc in items: stamp(p, t, cap, tx - x, ty - y, face, anc)
        if icon: stamp_icon(p, icon[0], icon[1] - x, icon[2] - y, 0.95)
        assert not o[ay:ay + h, ax:ax + w].any() and not p[0].any() and not p[-1].any() and not p[:, 0].any() and not p[:, -1].any(), k
        o[ay:ay + h, ax:ax + w] = p
    # BMW's own on a US car (his photos of two): 300, 210 and 120 where 150, 100 and 50 °C stand (302, 212, 122 °F), flush to the bar
    put('degF', [('300', 20, 1483, 428, 'bmwl', 'c'), ('°F', 17, 1477, 468, LBL, 'c'), ('210', 20, 1439, 508, 'bmwl', 'c'), ('120', 20, 1390, 586, 'bmwl', 'c')], (icon_oil, 1421, 546))
    if KIND == 'm': return
    y = 103.0; x = 1920 - (RAIL_O[0][0] + RAIL_O[0][1] * (y - 140.0)) - 60
    put('kmhTop', [(KMH2[-1], 23, x, y, 'scale', 'c')]); put('mphTop', [(MPH2[-1], 23, x, y, 'scale', 'c')])
    if KIND == 'd': put('revTop', [('6', 28, 1920 - x - 60 + 38, y, 'scale', 'c')])


def places(left):
    """the shorter scales' numbers: as BMW's stand to their ticks and the rail (level with the tick, this far outside)"""
    Y = KINDS[KIND]['speed' if left else 'rev']; out = []
    for i, y in enumerate(Y):
        if y < 110: continue                                        # (extra())
        yy = 602.0 if left and not i else y; e = at(RAIL_O, yy) if yy > 330 or yy < 285 else 1742.0
        out.append((i, e, yy))
    return out


def pack(a):
    """the parts above (rows 0..1889) moved into the small file"""
    out = np.zeros((PK['rows'], W), np.uint8); T = a[1320:1890]; lost = T.copy(); y0 = PK['y0']; tx = PK['text']
    out[:560] = a[y0:660]; assert not a[:y0].any()
    out[560:840] = a[660 + 50:990]
    box = {'kmh': (0, 60, 340), 'mph': (340, 60, 340), 'rev': (680, 1440, 380), 'pow': (1060, 1440, 380)}        # in T: from x, panel x, w (panel y 60)
    for name, ax, side in PK['sets']:
        cy, cx, k, lo, wid = PK[side]; ox, px, w = box[name]
        for y in range(100, 630):
            v = cx + k * abs(y + 0.5 - cy); assert abs(v - round(v)) > 0.004, (name, y)
            s = int(np.floor(v)) + lo - px + ox; lower = y >= PK['half']
            c0, c1 = max(s, ox), min(s + wid, ox + w)
            out[tx + y - 100 - (265 if lower else 0), ax + (wid if lower else 0) + c0 - s:ax + (wid if lower else 0) + c1 - s] = T[y - 60, c0:c1]; lost[y - 60, c0:c1] = 0
    src = {'rpm': 'rev', 'pwr': 'pow', 'kmh': 'kmh', 'mph': 'mph'}
    for name, ax, ay, x, w in PK['unit']:
        ox, px, _ = box[src[name]]; out[ay:ay + 40, ax:ax + w] = T[0:40, ox + x - px:ox + x - px + w]; lost[0:40, ox + x - px:ox + x - px + w] = 0
    for ax, ox in PK['lab']: out[tx:tx + 200, ax:ax + 150] = T[10:210, ox:ox + 150]; lost[10:210, ox:ox + 150] = 0      # panel x 1370.., y 410..
    ax, x, w = PK['band']; out[tx:tx + 250, ax:ax + w] = a[990 + 50:990 + 300, x // 2:x // 2 + w]
    assert lost.max() < 8, ('text outside its place', np.argwhere(lost >= 8)[:4], lost.max())
    return out


def bake(kind):
    global KIND
    KIND = kind
    img = draw_base()
    img.save('/tmp/ms_base%s.png' % kind)
    ycc = np.asarray(img.convert('YCbCr'))
    atl = np.zeros((AT_H, W), np.uint8)
    atl[:660] = ycc[..., 0]
    atl[660:990, :960], atl[660:990, 960:] = CH.half(ycc[..., 1], ycc[..., 2], 960, 330)
    bm, bh = band_map()
    enc = lambda v, h: np.where(h, 1 + np.round(v * 254), 0).astype(np.uint8)
    atl[990:1320, :960] = CH.map_half(enc(bm, bh), 960, 330)
    # the numbers and words, each set in its box
    T = np.zeros((570, W), np.uint8)
    def setbox(ox, w, x0, y0, items):
        p = np.zeros((570, w), np.uint8)
        for t, cap, x, y, face, anc in items: stamp(p, t, cap, x - x0, y - y0, face, anc)
        T[:, ox:ox + w] = np.maximum(T[:, ox:ox + w], p)
    LBL = 'BarlowSemiCondensed-Medium.ttf'
    if kind == 'm':
        num = lambda T9: [(t, 23, x, y, 'scale', 'c') for t, x, y in zip(T9, SPEED_X, SPEED_Y)]
        rev = [(str(i), 28, x, y, 'scale', 'c') for i, (x, y) in enumerate(zip(REV_X, REV_Y)) if i]
    else:
        num = lambda T9: [(T9[i], 23, 1920 - e - {1: 36, 2: 51, 3: 60}[len(T9[i])], y, 'scale', 'c') for i, e, y in places(True)]
        rev = [(str(i), 28, e + 38, y, 'scale', 'c') for i, e, y in places(False) if i]
    setbox(0, 340, 60, 60, num(KMH if kind == 'm' else KMH2) + [('km/h', 20, 348, 82, LBL, 'c')])
    setbox(340, 340, 60, 60, num(MPH if kind == 'm' else MPH2) + [('mph', 20, 348, 82, LBL, 'c')])
    setbox(680, 380, 1440, 60, rev + [('1/min x 1000', 20, 1520, 82, 'fit:156:Barlow-Medium.ttf', 'c')])
    WORD = 'BarlowCondensed-Bold.ttf'
    setbox(1060, 380, 1440, 60, [('ePOWER', 20, 1519, 82, LBL, 'c'), ('eDRIVE', 20, REV_X[7] + 11, REV_Y[7], WORD, 'c'),
                                 ('READY', 22, REV_X[2] + 10, REV_Y[2], WORD, 'c'), ('CHARGE', 22, REV_X[0] + 10, REV_Y[0], WORD, 'c')])
    setbox(1440, 220, 1370, 400, [('150', 20, 1489, 428, 'bmwl', 'c'), ('°C', 17, 1477, 468, LBL, 'c'), ('100', 20, 1439, 508, 'bmwl', 'c'), ('50', 20, 1396, 586, 'bmwl', 'c')])
    setbox(1660, 220, 1370, 400, [('100', 20, 1489, 428, 'bmwl', 'c'), ('%', 17, 1477, 468, LBL, 'c'), ('50', 20, 1439, 508, 'bmwl', 'c'), ('0', 20, 1396, 586, 'bmwl', 'c')])
    for ox, fn in ((1440, icon_oil), (1660, icon_battery)):             # the oil's symbol, the battery's (between the middle and foot numbers)
        q = T[:, ox:ox + 220].copy(); stamp_icon(q, fn, 1421 - 1370, 546 - 400, 0.95); T[:, ox:ox + 220] = q
    atl[1320:1890] = T
    atl = pack(atl); extra(atl); AT = atl.shape[0]
    d = {'w': W, 'h': AT, 'z': base64.b64encode(zlib.compress(atl.tobytes(), 9)).decode('ascii'), 'fmt': 'r8'}
    with open(os.path.join(HUD, 'art', KINDS[kind]['file'] + '.json'), 'w') as f: json.dump(d, f, separators=(',', ':'))
    print('art %s %dx%d, %d KB' % (KINDS[kind]['file'], W, AT, len(d['z']) // 1024))
    cv2.imwrite('/tmp/ms_atlas%s.png' % kind, atl)


def main():
    for k in KINDS: bake(k)
    # the big speed and the gear letter
    spec = importlib.util.spec_from_file_location('mh', os.path.join(HERE, 'bake_mh_art.py')); mh = importlib.util.module_from_spec(spec); spec.loader.exec_module(mh)
    D = '0123456789'
    mh.bake_font('ms_speed', 'Orbitron[wght].ttf', 96, D + '-', 1.10, 'Bold', {'0': 'O'}, 1)
    mh.bake_font('ms_gear', 'Orbitron[wght].ttf', 96, 'PRNDSM-' + D, 1.10, 'Bold', {'0': 'O'}, 1)
    mh.bake_font('ms_gnum', 'Orbitron[wght].ttf', 43, D, 1.10, 'Bold', {'0': 'O'}, 1)        # the gear, faint, before the D
    mh.bake_font('ms_unit', 'BarlowSemiCondensed-Medium.ttf', 28, ''.join(chr(i) for i in range(32, 127)))


if __name__ == '__main__':
    main()
