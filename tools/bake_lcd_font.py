#!/usr/bin/env python3
"""Bake the Disc Dash cluster's pixel font from our own 5x7 letters (shared/pocket.js GLYPH) into the HUD's bitmap-font
JSON (same format as tools/bake_fonts.py): apps/custom_clusters/hud/fonts/lcd.json (1 LCD pixel = 6 px, for labels and
song titles) and lcd3.json (3x that, for the speed and the gear); gb_*.json, the same letters at the Game Boi theme's sizes,
and gb_h_*.json in apps/custom_huds/hud/fonts for the Game Boi HUD.

    python3 tools/bake_lcd_font.py     # needs numpy and node
"""
import base64, json, os, subprocess
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'apps', 'custom_clusters', 'hud', 'fonts')
glyphs = json.loads(subprocess.check_output(['node', '-e', "console.log(JSON.stringify(require('./shared/pocket').GLYPH))"], cwd=os.path.join(HERE, '..')))
glyphs['°'] = glyphs['*']          # the degree sign
FONTS = [
    ('lcd', 6, ' ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-.:%\'/&,!?()+°'),
    ('lcd3', 18, ' 0123456789PRNDSM-'),
    # Game Boi (shared/gbdash.js): small labels and values, RPM / MPH, the gear, the speed
    ('gb_xs', 3, ' ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-.:%\'/&,!?()+°'),
    ('gb_s', 4, ' ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-.:%\'/&,!?()+°'),
    ('gb_m', 5, ' ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-.:%\'/&,!?()+°'),
    ('gb_g', 12, ' 0123456789PRNDSM-'),
    ('gb_xl', 20, ' 0123456789-'),
    # the Game Boi HUD (Custom HUDs): the mode, labels, the speed, the gear
    ('gb_h_xs', 2, ' ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-.:%\'/&,!?()+°', 'custom_huds'),
    ('gb_h_s', 3, ' ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-.:%\'/&,!?()+°', 'custom_huds'),
    ('gb_h_spd', 8, ' 0123456789-', 'custom_huds'),
    ('gb_h_gear', 10, ' 0123456789PRNDSM-', 'custom_huds'),
]
W = 1024
for name, k, chars, *app in FONTS:
    out = os.path.join(HERE, '..', 'apps', app[0] if app else 'custom_clusters', 'hud', 'fonts')
    cell, gw, adv = 7 * k, 5 * k, 6 * k
    x = y = 0
    meta, pieces = {}, []
    for ch in chars:
        if ch == ' ':
            meta[' '] = {'x': 0, 'y': 0, 'w': 0, 'h': 0, 'ox': 0, 'advance': adv}
            continue
        rows = glyphs[ch]
        a = np.zeros((cell, gw), np.uint8)
        for r in range(7):
            for q in range(5):
                if rows[r][q] == '1':
                    a[r * k:(r + 1) * k, q * k:(q + 1) * k] = 255
        if x + gw > W:
            x, y = 0, y + cell
        pieces.append((x, y, a))
        meta[ch] = {'x': x, 'y': y, 'w': gw, 'h': cell, 'ox': 0, 'advance': adv}
        x += gw
    H = y + cell
    atlas = np.zeros((H, W), np.uint8)
    for px, py, a in pieces:
        atlas[py:py + cell, px:px + a.shape[1]] = a
    with open(os.path.join(out, name + '.json'), 'w') as f:
        json.dump({'source': 'own 5x7 pixel letters (shared/pocket.js)', 'size': cell, 'cellHeight': cell, 'baseline': cell, 'glyphs': meta,
                   'width': W, 'height': H, 'alpha': base64.b64encode(atlas.tobytes()).decode('ascii')}, f, separators=(',', ':'))
    print(name, cell, 'px cell,', len(meta), 'glyphs')
