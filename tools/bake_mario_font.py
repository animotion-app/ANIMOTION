#!/usr/bin/env python3
"""Bake the Super Mario number/letter font (art-src/mario/font-sheet.png, the owner's own sheet) into the HUD's
bitmap-font JSON, same format as tools/bake_fonts.py: apps/<app>/hud/fonts/<name>.json.

    python3 tools/bake_mario_font.py     # needs Pillow, numpy, scipy

Every glyph cell has one height; digits share one advance (tabular) so a changing number does not shift sideways.
"""
import base64, json, os, sys
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as ndi

HERE = os.path.dirname(os.path.abspath(__file__))
SHEET = os.path.join(HERE, '..', 'art-src', 'mario', 'font-sheet.png')
APPS = os.path.join(HERE, '..', 'apps')
SHEET_ROWS = {1: 'ABCDEFGHIJK', 3: 'LMNOPQRSTU', 5: 'VWXYZ', 13: '0123456789'}
DIGITS = '0123456789'
# app, name, digit/capital height in px, characters
FONTS = [
    ('hud', 'mario_speed', 105, DIGITS),
    ('hud', 'mario_speed_s', 64, DIGITS),
    ('hud', 'mario_gear', 30, DIGITS + 'PRNDSM-'),
    ('hud', 'mario_label', 20, ' ' + DIGITS + 'ABCDEFGHIJKLMNOPQRSTUVWXYZ-/'),
    ('hudw', 'mario_gear', 70, DIGITS + 'PRND-'),
    ('hudw', 'mario_val', 26, DIGITS + ' -.'),
    ('hudw', 'mario_label', 16, ' ' + DIGITS + 'ABCDEFGHIJKLMNOPQRSTUVWXYZ-/'),
]

def sheet_bank():
    sheet = np.asarray(Image.open(SHEET).convert('L')).astype(float)
    lab, _ = ndi.label(sheet < 90)
    rows = {}
    for i, o in enumerate(ndi.find_objects(lab)):
        h, w = o[0].stop - o[0].start, o[1].stop - o[1].start
        if h > 25 and w > 8:
            rows.setdefault(round((o[0].start + o[0].stop) / 2 / 70), []).append((o[1].start, i + 1, o))
    bank = {}
    for key, chars in SHEET_ROWS.items():
        items = sorted(rows.get(key, []))
        if len(items) != len(chars):
            sys.exit('font sheet: row %d has %d glyphs, expected %d' % (key, len(items), len(chars)))
        for ch, (_, idx, o) in zip(chars, items):
            mask = ndi.binary_dilation(lab[o] == idx, iterations=2)
            bank[ch] = np.clip((205 - sheet[o]) / 205, 0, 1) * mask
    # the sheet has no slash (KM/H): a slanted bar as thick as the letters' strokes, drawn 4x and scaled down
    h = max(b.shape[0] for b in bank.values())
    w, t = int(h * 0.62), int(h * 0.27)
    im = Image.new('L', (w * 4, h * 4), 0)
    ImageDraw.Draw(im).polygon([((w - t) * 4, 0), (w * 4 - 1, 0), (t * 4, h * 4 - 1), (0, h * 4 - 1)], fill=255)
    bank['/'] = np.asarray(im.resize((w, h), Image.LANCZOS)).astype(float) / 255
    return bank

def bake(bank, cap, chars):
    ref = max(b.shape[0] for b in bank.values())
    k = cap / float(ref)
    gap = cap * 0.09
    ims = {}
    for c in chars:
        if c == ' ':
            continue
        if c in ('-', '.'):
            w, h = (int(round(cap * 0.5)), max(2, int(round(cap * 0.17)))) if c == '-' else (max(2, int(round(cap * 0.2))),) * 2
            a = np.full((h, w), 255, np.uint8)
            ims[c] = (a, cap - (int(round(cap * 0.5)) + h // 2 if c == '-' else h))   # top offset from cap line
            continue
        a = bank[c]
        w, h = max(1, int(round(a.shape[1] * k))), max(1, int(round(a.shape[0] * k)))
        im = Image.fromarray((a * 255).astype(np.uint8), 'L').resize((w, h), Image.LANCZOS)
        arr = np.asarray(im).astype(float) / 255
        if k > 1.4:
            arr = np.clip((arr - 0.5) * 2.4 + 0.5, 0, 1)
        ims[c] = ((arr * 255).astype(np.uint8), cap - h)
    cell = max(a.shape[0] + t for a, t in ims.values())
    digit_adv = max(a.shape[1] for c, (a, t) in ims.items() if c.isdigit()) + int(round(gap)) if any(c.isdigit() for c in ims) else 0
    glyphs, x, y, rowh, W = {}, 0, 0, cell, 1024
    pieces = []
    for c in chars:
        if c == ' ':
            glyphs[' '] = {'x': 0, 'y': 0, 'w': 0, 'h': 0, 'ox': 0, 'advance': int(round(cap * 0.45))}
            continue
        a, t = ims[c]
        h, w = a.shape
        if x + w > W:
            x, y = 0, y + cell
        full = np.zeros((cell, w), np.uint8)
        full[t:t + h, :] = a
        pieces.append((x, y, full))
        adv = digit_adv if c.isdigit() else int(round(w + gap))
        glyphs[c] = {'x': x, 'y': y, 'w': w, 'h': cell, 'ox': (adv - w) // 2 if c.isdigit() else 0, 'advance': adv}
        x += w
    H = y + cell
    atlas = np.zeros((H, W), np.uint8)
    for px, py, p in pieces:
        atlas[py:py + cell, px:px + p.shape[1]] = p
    return {'source': 'font-sheet.png (Super Mario)', 'size': cap, 'cellHeight': cell, 'baseline': cap, 'glyphs': glyphs,
            'width': W, 'height': H, 'alpha': base64.b64encode(atlas.tobytes()).decode('ascii')}

if __name__ == '__main__':
    bank = sheet_bank()
    for app, name, cap, chars in FONTS:
        d = os.path.join(APPS, 'custom_allinone', app, 'fonts')      # hud/ the cluster's, hudw/ the HUD's
        with open(os.path.join(d, name + '.json'), 'w') as f:
            json.dump(bake(bank, cap, chars), f, separators=(',', ':'))
        print(app, name, cap)
