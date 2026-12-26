"""Half-size colour for the R8 atlases, without the smear at edges.

Each 2x2 block takes the colour of its coloured pixels (weighted by how coloured each is) rather than the plain
average, so a red line's edge keeps its full red and a black pixel beside it doesn't pull the block grey. The shaders
then keep near-black pixels neutral (their colour scaled down below Y ~0.09), so the black beside a red line stays
black: together no dotted dark rim or red specks along coloured edges (the owner, Dec 26 2026: "grainy" round the red).
"""
import numpy as np


def half(cb, cr, w, h):
    """cb, cr: full-size uint8 planes (128 = neutral) -> (cb_half, cr_half) uint8 of w x h (2:1)"""
    H2, W2 = h * 2, w * 2
    a = cb[:H2, :W2].astype(np.float32) - 128.0; b = cr[:H2, :W2].astype(np.float32) - 128.0
    wt = (np.abs(a) + np.abs(b)) ** 2 + 1.0
    blk = lambda x: x.reshape(h, 2, w, 2).sum(axis=(1, 3))
    sw = blk(wt)
    ca = blk(a * wt) / sw; cc = blk(b * wt) / sw
    return (np.clip(np.round(ca + 128.0), 0, 255).astype(np.uint8), np.clip(np.round(cc + 128.0), 0, 255).astype(np.uint8))


def map_half(m, w, h):
    """an encoded live map (uint8, 0 = none, 1..255 = position) -> half size. A half pixel is in when any of its four
    pixels is (so the band's and the bars' smooth edges are all covered, not cut in 2 px steps), holding the mean of the
    positions there; the shaders then fade the light at the picture's own edge"""
    H2, W2 = h * 2, w * 2
    a = m[:H2, :W2].astype(np.float32); on = (a > 0).astype(np.float32)
    blk = lambda x: x.reshape(h, 2, w, 2).sum(axis=(1, 3))
    n = blk(on); s = blk(a)
    return np.where(n > 0, np.clip(np.round(s / np.maximum(n, 1)), 1, 255), 0).astype(np.uint8)
