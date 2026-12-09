"""Render text with the traced glyphs (glyphs.json)."""
import json
from PIL import Image, ImageDraw

class TFont:
    def __init__(self, path, track=0.16):
        self.g = json.load(open(path)); self.track = track

    def adv(self, c):
        return self.g[c]['adv'] if c in self.g else 0.45          # a space (or a missing glyph)

    def width(self, s, cap):
        return sum(self.adv(c) * cap for c in s) + self.track * cap * (len(s) - 1)

    def draw(self, img, xy, s, cap, fill, anchor='ls', ss=4):
        """Draw onto RGBA/RGB image. anchor: l/m/r + t/s (top / baseline)."""
        w = self.width(s, cap)
        x, y = xy
        if anchor[0] == 'm': x -= w / 2
        elif anchor[0] == 'r': x -= w
        if anchor[1] == 's': y -= cap
        pad = 4
        W, H = int(w + 2 * pad + 2), int(cap * 1.25 + 2 * pad)
        layer = Image.new('L', (W * ss, H * ss), 0)
        d = ImageDraw.Draw(layer)
        cx = pad
        for c in s:
            if c not in self.g:
                cx += self.adv(c) * cap + self.track * cap
                continue
            gl = self.g[c]
            # fill outers first, then holes
            for cont, hole in sorted(zip(gl['contours'], gl['holes']), key=lambda t: t[1]):
                pts = [((cx + px * cap) * ss, (pad + py * cap) * ss) for px, py in cont]
                d.polygon(pts, fill=0 if hole else 255)
            cx += gl['adv'] * cap + self.track * cap
        layer = layer.resize((W, H), Image.LANCZOS)
        col = Image.new('RGBA', (W, H), fill)
        ox, oy = round(x - pad), round(y - pad)
        if img.mode == 'RGBA':
            tmp = Image.new('RGBA', img.size, (0, 0, 0, 0))
            tmp.paste(col, (ox, oy), layer)
            img.alpha_composite(tmp)
        else:
            img.paste(col.convert('RGB'), (ox, oy), layer)

    def glyph_image(self, c, cap, fill, ss=4):
        """Tight RGBA image of one glyph, cap height = cap px, width = adv*cap."""
        gl = self.g[c]
        W, H = max(1, round(gl['adv'] * cap)), round(cap)
        layer = Image.new('L', (W * ss, H * ss), 0)
        d = ImageDraw.Draw(layer)
        for cont, hole in sorted(zip(gl['contours'], gl['holes']), key=lambda t: t[1]):
            d.polygon([(px * cap * ss, py * cap * ss) for px, py in cont], fill=0 if hole else 255)
        layer = layer.resize((W, H), Image.LANCZOS)
        im = Image.new('RGBA', (W, H), fill)
        im.putalpha(layer)
        return im
