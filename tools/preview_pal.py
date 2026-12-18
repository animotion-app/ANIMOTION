#!/usr/bin/env python3
"""
preview_pal.py - the theme and screen pictures (hud/previews, hudw/previews) as 256 colours: { w, h, z, pal }, z the
deflated rows of palette indices, pal the colours (base64 of RGB triples), read by shared/previews.js rgba(). A fifth of
the RGBA size and no visible difference at the page's size; it keeps the Store's on-car build under its 200 MiB of writes
(Dec 16 2026, 1.9.90: "Failed: the build wrote more than 209715200 bytes").

    python3 tools/preview_pal.py           # converts every picture still in RGBA (tools/previews.py and
                                           # tools/screen_previews.py write this format themselves)
"""
import base64
import json
import os
import zlib

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
DIRS = [os.path.join(HERE, '..', 'apps', 'custom_allinone', d, 'previews') for d in ('hud', 'hudw')]


def enc(im):
    """A PIL image as { w, h, z, pal }: 256 colours (median cut, Floyd-Steinberg)."""
    q = im.convert('RGB').quantize(256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.FLOYDSTEINBERG)
    pal = bytes(q.getpalette()[:768])
    return {'w': im.size[0], 'h': im.size[1], 'z': base64.b64encode(zlib.compress(q.tobytes(), 9)).decode('ascii'),
            'pal': base64.b64encode(pal).decode('ascii')}


def main():
    before = after = 0
    for d in DIRS:
        for f in sorted(os.listdir(d)):
            if not f.endswith('.json'):
                continue
            p = os.path.join(d, f)
            j = json.load(open(p))
            n0 = os.path.getsize(p)
            changed = False
            for k, v in list(j.items()):
                if isinstance(v, dict) and 'z' in v and 'pal' not in v:
                    px = zlib.decompress(base64.b64decode(v['z']))
                    if len(px) != v['w'] * v['h'] * 4:
                        continue
                    j[k] = enc(Image.frombytes('RGBA', (v['w'], v['h']), px))
                    changed = True
            if changed:
                with open(p, 'w') as fh:
                    json.dump(j, fh, separators=(',', ':'))
            before += n0
            after += os.path.getsize(p)
    print('previews: %.1f MB -> %.1f MB' % (before / 1e6, after / 1e6))


if __name__ == '__main__':
    main()
