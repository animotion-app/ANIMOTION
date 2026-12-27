#!/usr/bin/env python3
"""
The menu's fonts with Arabic script (hud/fonts om_title_ar, om_text_ar), for song titles (shared/arabic.js): the Latin of
om_title / om_text (Barlow Semi Condensed) and, at private code points, each Arabic-script letter in its four joined shapes
(Cairo, SIL OFL), on one baseline. The letters' order comes from shared/arabic.js, so the two can't drift apart.

    python3 tools/bake_ar_fonts.py         (needs Pillow with raqm)
"""
import base64, json, os, subprocess
from PIL import Image, ImageDraw, ImageFont, features

HERE = os.path.dirname(os.path.abspath(__file__)); SRC = os.path.join(HERE, 'fonts-src')
OUT = os.path.join(HERE, '..', 'apps', 'custom_allinone', 'hud', 'fonts')
assert features.check('raqm'), 'Pillow without raqm: the letters would come out unjoined'
A = json.loads(subprocess.check_output(['node', '-e', "const a=require(process.argv[1]);console.log(JSON.stringify(a))", os.path.join(HERE, '..', 'shared', 'arabic.js')]))
J, PAD, WIDE = '\u200d', 2, 1024


def bake(name, latin, lsize, arabic, asize):
    fl = ImageFont.truetype(os.path.join(SRC, latin), lsize); fa = ImageFont.truetype(os.path.join(SRC, arabic), asize, layout_engine=ImageFont.Layout.RAQM)
    todo = [(chr(i), fl, chr(i), {}) for i in range(32, 127)]
    rtl = dict(direction='rtl', language='ar')
    n = len(A['LETTERS'])
    for i, s in enumerate(list(A['LETTERS']) + [A['LAM'] + x for x in A['LIG']]):
        dual = s in A['DUAL']; right = s in A['RIGHT'] or i >= n
        for shape, txt in enumerate((s, s + J, J + s + J, J + s)):
            if shape in (1, 2) and not dual or shape == 3 and not (dual or right): continue
            todo.append((chr(A['BASE'] + i * 4 + shape), fa, txt, rtl))
    boxes = [f.getbbox(t, anchor='ls', **kw) for _, f, t, kw in todo]
    top = min(b[1] for b in boxes); bot = max(b[3] for b in boxes); cell = bot - top + 2 * PAD
    x = y = 0; place = []
    for b in boxes:
        w = max(0, b[2] - b[0]) + 2 * PAD
        if x + w > WIDE: x, y = 0, y + cell
        place.append((x, y, w)); x += w
    im = Image.new('L', (WIDE, y + cell), 0); d = ImageDraw.Draw(im); glyphs = {}
    for (c, f, t, kw), b, (gx, gy, w) in zip(todo, boxes, place):
        cellim = Image.new('L', (w, cell), 0); ImageDraw.Draw(cellim).text((PAD - b[0], PAD - top), t, font=f, fill=255, anchor='ls', **kw); im.paste(cellim, (gx, gy))
        glyphs[c] = {'x': gx, 'y': gy, 'w': w, 'h': cell, 'ox': b[0] - PAD, 'advance': round(f.getlength(t, **kw))}
    json.dump({'source': latin + ' + ' + arabic, 'size': lsize, 'cellHeight': cell, 'baseline': PAD - top, 'glyphs': glyphs, 'width': WIDE, 'height': im.height,
               'alpha': base64.b64encode(im.tobytes()).decode()}, open(os.path.join(OUT, name + '.json'), 'w'), separators=(',', ':'), ensure_ascii=True)
    print(name, len(glyphs), 'glyphs, cell', cell, 'atlas', im.size)


bake('om_title_ar', 'BarlowSemiCondensed-SemiBold.ttf', 50, 'Cairo-SemiBold.ttf', 44)
bake('om_text_ar', 'BarlowSemiCondensed-Medium.ttf', 38, 'Cairo-Medium.ttf', 34)
