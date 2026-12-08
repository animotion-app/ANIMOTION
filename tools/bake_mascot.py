#!/usr/bin/env python3
"""
Bake your own picture into ANIMOTION's Pocket Dash (Screens tab) mascot window.

    python3 tools/bake_mascot.py my_picture.png            # writes apps/custom_allinone/art/mascot.json
    python3 tools/bake_mascot.py my_picture.png --clear    # (re)bake, same thing; see below to go back to the built-in mascot
    python3 tools/bake_mascot.py --remove                  # delete the baked picture: back to the built-in mascot

Then commit and push (git add apps/custom_allinone/art/mascot.json && git commit && git push) and update the app in the Store.

Needs Pillow:  pip install pillow
Any PNG (or JPEG) works. It is scaled to fit the window (52 x 92 pixels at most, keeping its shape) and drawn in the LCD's
four shades by brightness: white and transparent parts show the LCD colour, darker parts get darker shades. Simple pictures
with a clear dark outline look best. Use your own pictures only.
"""
import base64, os, sys, zlib, json

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'apps', 'custom_allinone', 'art', 'mascot.json')
MAXW, MAXH = 52, 92


def main(argv):
    if '--remove' in argv:
        if os.path.exists(OUT):
            os.remove(OUT)
            print('removed', os.path.normpath(OUT), '- the built-in mascot is back after you commit and push')
        else:
            print('nothing to remove')
        return 0
    files = [a for a in argv if not a.startswith('--')]
    if len(files) != 1:
        print(__doc__)
        return 1
    try:
        from PIL import Image
    except ImportError:
        print('This needs Pillow: pip install pillow')
        return 1
    im = Image.open(files[0]).convert('RGBA')
    scale = min(MAXW / im.width, MAXH / im.height)
    w, h = max(1, round(im.width * scale)), max(1, round(im.height * scale))
    im = im.resize((w, h), Image.LANCZOS)
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, 'w') as f:
        json.dump({'w': w, 'h': h, 'z': base64.b64encode(zlib.compress(im.tobytes(), 9)).decode()}, f)
    print('wrote %s (%d x %d)' % (os.path.normpath(OUT), w, h))
    print('now: git add apps/custom_allinone/art/mascot.json && git commit -m "My mascot" && git push, then update ANIMOTION in the Store')
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
