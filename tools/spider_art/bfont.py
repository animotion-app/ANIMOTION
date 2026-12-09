"""The SpiderMan theme's font, traced from the owner's font sheet (art-src/spider/font-sheet.jpg, Dec 9 2026): a tall
condensed poster face. Each glyph is cut from the sheet as a soft mask and scaled to the cap height asked for (letters and
digits both fill the cap: on the sheet the digits stand a little shorter than the capitals).

    BFont().glyph_image('7', 44, (255, 255, 255, 255))   # RGBA, cap 44 px tall (Q hangs below)
"""
import os
import numpy as np
import cv2
from PIL import Image

SHEET = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'art-src', 'spider', 'font-sheet.jpg')
# the sheet's rows: (cap top, cap height, [(char, x0, x1), ...]); x spans from the sheet's ink, y from each row's caps
_ROW1 = (14, 93, 'ABCDEFGHIJKLM', [93, 132, 170, 208, 246, 275, 303, 341, 377, 397, 436, 475, 502],
         [35, 32, 32, 32, 25, 24, 32, 32, 12, 32, 35, 23, 46])
_ROW2 = (133, 93, 'NOPQRSTUVWXYZ', [76, 115, 154, 198, 237, 275, 312, 343, 379, 415, 471, 508, 543],
         [33, 33, 34, 33, 33, 31, 27, 32, 34, 54, 35, 34, 28])
_DIG = (503, 76, '0123456789', [10, 39, 53, 82, 109, 138, 166, 193, 220, 248], [24, 9, 25, 24, 26, 24, 24, 24, 24, 24])
_PUNCT = {'%': (371, 417), '-': (568, 587), '.': (594, 603), '/': (606, 634), ',': (554, 563)}


class BFont:
    def __init__(self, path=SHEET, track=0.12):
        g = np.asarray(Image.open(path).convert('L')).astype(np.float32)
        ink = np.clip((200 - g) / 150, 0, 1)                 # soft ink: the jpeg's grey edges become alpha
        self.track = track
        self.g = {}
        for top, cap, chars, xs, ws in (_ROW1, _ROW2, _DIG):
            for c, x0, w in zip(chars, xs, ws):
                self._cut(ink, c, x0 - 1, x0 + w + 1, top, cap)
        for c, (x0, x1) in _PUNCT.items():
            self._cut(ink, c, x0 - 1, x1 + 1, _DIG[0], _DIG[1])

    def _cut(self, ink, c, x0, x1, top, cap):
        y0, y1 = top - 2, top + cap + (16 if c == 'Q' else 2)
        m = ink[y0:y1, x0:x1].copy()
        cols = np.where(m.max(0) > 0.3)[0]
        m = m[:, cols[0]:cols[-1] + 1]
        self.g[c] = {'m': m, 'cap': float(cap), 'top': 2}

    def adv(self, c):
        if c not in self.g: return 0.30
        gl = self.g[c]
        return gl['m'].shape[1] / gl['cap']

    def width(self, s, cap):
        return sum(self.adv(c) * cap for c in s) + self.track * cap * (len(s) - 1)

    def mask(self, c, cap):
        gl = self.g[c]
        k = cap / gl['cap']
        m = gl['m']
        big = cv2.resize(m, (m.shape[1] * 6, m.shape[0] * 6), interpolation=cv2.INTER_CUBIC)
        big = np.clip((cv2.GaussianBlur(big, (0, 0), 2.0) - 0.5) * 3.5 + 0.5, 0, 1)
        w = max(1, int(round(m.shape[1] * k))); h = max(1, int(round(m.shape[0] * k)))
        out = cv2.resize(big, (w, h), interpolation=cv2.INTER_AREA)
        top = int(round(gl['top'] * k))
        return out[top:]                                     # hangs from the cap line

    def glyph_image(self, c, cap, fill):
        m = self.mask(c, cap)
        im = Image.new('RGBA', (m.shape[1], m.shape[0]), fill)
        im.putalpha(Image.fromarray((m * 255 + 0.5).astype(np.uint8)))
        return im

    def text_mask(self, s, cap):
        parts = []
        gap = max(1, int(round(cap * self.track)))
        for c in s:
            if c == ' ' or c not in self.g:
                parts.append(np.zeros((cap, int(cap * 0.3)), np.float32)); continue
            m = self.mask(c, cap)[:cap]
            if m.shape[0] < cap: m = np.pad(m, ((0, cap - m.shape[0]), (0, 0)))
            parts.append(m); parts.append(np.zeros((cap, gap), np.float32))
        return np.concatenate(parts[:-1] if parts and parts[-1].shape[1] == gap else parts, 1)
