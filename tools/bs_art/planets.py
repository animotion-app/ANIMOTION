"""The Beerus Space dial planets (original artwork, made here): a banded gas giant with a storm (speed) and a world
with continents, clouds and city lights (Comfort) or a cracked lava world (Sport) (revs). Only the lit disc is baked
(radius 208, its atmosphere rim inside); the rings, halo and moons are drawn by shared/bsdash.js."""
import numpy as np
from PIL import Image
from scipy.ndimage import zoom, gaussian_filter

W, H, R = 760, 480, 208
CX, CY = W / 2, H / 2
yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
DX, DY = (xx - CX) / R, (yy - CY) / R
RR = np.sqrt(DX * DX + DY * DY)
INSIDE = RR <= 1
Z = np.sqrt(np.clip(1 - RR * RR, 0, 1))
L = np.array([-0.62, -0.50, 0.60]); L /= np.linalg.norm(L)

def fbm(u, v, seed, oct=5, base=4):
    """value noise sampled at (u, v) in [0,1) tile coords"""
    rnd = np.random.RandomState(seed)
    out = np.zeros_like(u); amp = 1; tot = 0
    for o in range(oct):
        n = base * 2 ** o
        g = rnd.rand(n + 1, n + 1).astype(np.float32)
        g[:, -1] = g[:, 0]; g[-1, :] = g[0, :]
        fu, fv = (u % 1) * n, (v % 1) * n
        i, j = fu.astype(int), fv.astype(int)
        su, sv = fu - i, fv - j
        su, sv = su * su * (3 - 2 * su), sv * sv * (3 - 2 * sv)
        a = g[j, i] * (1 - su) + g[j, i + 1] * su
        b = g[j + 1, i] * (1 - su) + g[j + 1, i + 1] * su
        out += amp * (a * (1 - sv) + b * sv); tot += amp; amp *= 0.5
    return out / tot

def sphere(tilt=0.0):
    """longitude / latitude of each disc pixel, with the axis tilted"""
    c, s = np.cos(tilt), np.sin(tilt)
    x, y = DX * c - DY * s, DX * s + DY * c
    lat = np.arcsin(np.clip(y, -1, 1))
    lon = np.arctan2(x, Z + 1e-6)
    return lon, lat

def grad(t, stops):
    t = np.clip(t, 0, 1)
    pos = np.array([p for p, _ in stops]); col = np.array([c for _, c in stops], np.float32) / 255
    out = np.zeros(t.shape + (3,), np.float32)
    for k in range(3):
        out[..., k] = np.interp(t, pos, col[:, k])
    return out

def light(rgb, night=0.07, limb=0.35):
    lam = DX * L[0] + DY * L[1] + Z * L[2]
    day = np.clip((lam + 0.12) / 1.12, 0, 1) ** 0.9          # soft terminator
    shade = night + (1 - night) * day
    shade *= (1 - limb) + limb * Z ** 0.5                     # limb darkening
    return rgb * shade[..., None], day

def atmosphere(img, glow, day, width=0.07, halo=0.20, strength=0.9):
    g = np.array(glow, np.float32) / 255
    rim = np.clip((RR - (1 - width)) / width, 0, 1) ** 1.5 * INSIDE
    lit = 0.25 + 0.75 * np.clip(day * 1.4, 0, 1)
    a = rim * lit * strength
    img[..., :3] = img[..., :3] * (1 - a[..., None]) + g * a[..., None]
    # halo outside, brighter on the lit side
    side = np.clip(0.4 + 0.8 * (-(DX * L[0] + DY * L[1]) / (RR + 1e-6) * -1), 0.25, 1.2)
    h = np.clip(1 - (RR - 1) / halo, 0, 1) ** 2.2 * (RR > 1) * 0.75 * side
    return h, g

def compose(planet_rgb, alpha_out, glow):
    out = np.zeros((H, W, 4), np.float32)
    out[..., :3] = np.where(INSIDE[..., None], planet_rgb, np.array(glow, np.float32) / 255)
    out[..., 3] = np.where(INSIDE, 1.0, alpha_out)
    return out

def over(dst, rgb, a):
    a = np.clip(a, 0, 1)[..., None]
    dst[..., :3] = dst[..., :3] * (1 - a) + rgb * a
    dst[..., 3:] = dst[..., 3:] * (1 - a) + a
    return dst

def rings(out, col, seed, tilt=-0.33, incl=0.27, r0=1.22, r1=1.86, front_alpha=0.42):
    c, s = np.cos(tilt), np.sin(tilt)
    u = DX * c - DY * s; v = (DX * s + DY * c) / incl
    rho = np.sqrt(u * u + v * v)
    t = (rho - r0) / (r1 - r0)
    band = (t >= 0) & (t <= 1)
    rnd = np.random.RandomState(seed)
    prof = gaussian_filter(rnd.rand(400), 2.2)
    prof = (prof - prof.min()) / (prof.max() - prof.min())
    dens = np.interp(np.clip(t, 0, 1), np.linspace(0, 1, 400), prof)
    dens = 0.25 + 0.75 * dens
    dens *= np.where((t > 0.62) & (t < 0.68), 0.1, 1)          # a dark gap
    dens *= np.clip(t / 0.06, 0, 1) * np.clip((1 - t) / 0.06, 0, 1)
    a = dens * band * 0.85
    shade = grad(np.clip(t, 0, 1), col)
    # the planet's shadow falls on the ring behind it, on the night side
    back = v > 0
    hidden = back & INSIDE
    a = np.where(hidden, 0, a)
    a = np.where(~back & INSIDE, a * front_alpha, a)
    sh = (DX * L[0] + DY * L[1]) < -0.0
    shade = shade * np.where((back & ~INSIDE & (np.abs(u * c + 0) < 1) & sh)[..., None], 0.45, 1)
    return over(out, shade, a)

def save(arr, path):
    Image.fromarray((np.clip(arr, 0, 1) * 255).astype('uint8'), 'RGBA').save(path, optimize=True)

# ---------------------------------------------------------------- gas giant
def gas_giant(path, stops, glow, ring_cols, seed, storm_col):
    lon, lat = sphere(tilt=-0.33)
    u = lon / (2 * np.pi) + 0.5; v = lat / np.pi + 0.5
    turb = fbm(u * 2, v * 3, seed, oct=6, base=3)
    warp = fbm(u * 3 + 0.3, v * 6, seed + 1, oct=5, base=4)
    t = v * 9 + (turb - 0.5) * 0.9 + np.sin(u * 14 + v * 30 + warp * 5) * 0.06
    bands = 0.5 + 0.5 * np.sin(t * np.pi * 2)
    fine = fbm(u * 6 + warp * 0.3, v * 30, seed + 2, oct=4, base=4)
    rgb = grad(np.clip(bands * 0.75 + fine * 0.3 - 0.05, 0, 1), stops)
    # great storm
    sl, sb = -0.35, 0.42
    dl = (lon - sl) * np.cos(lat) / 0.26; db = (lat - sb) / 0.12
    d = np.sqrt(dl * dl + db * db)
    sw = np.exp(-d * d * 1.3) * (0.7 + 0.3 * np.sin(np.arctan2(db, dl) * 3 + d * 8))
    rgb = rgb * (1 - sw[..., None] * 0.85) + np.array(storm_col, np.float32) / 255 * sw[..., None] * 0.85
    rgb *= 0.78                                                  # keep it dim behind the dial text
    rgb, day = light(rgb)
    out = compose(rgb, 0, glow)
    h, g = atmosphere(out, glow, day)
    out[..., 3] = np.where(INSIDE, 1, h); out[..., :3] = np.where(INSIDE[..., None], out[..., :3], g)
    # specular sheen
    spec = np.exp(-((DX + 0.38) ** 2 + (DY + 0.36) ** 2) / 0.06) * 0.16 * INSIDE
    out[..., :3] += spec[..., None]
    return out

# --------------------------------------------------------------- rocky world
def moon(out, mx, my, mr, col, seed):
    dx, dy = (xx - mx) / mr, (yy - my) / mr
    r = np.sqrt(dx * dx + dy * dy); ins = r <= 1
    z = np.sqrt(np.clip(1 - r * r, 0, 1))
    u, v = (dx + 1) / 2, (dy + 1) / 2
    n = fbm(u * 2, v * 2, seed, oct=5, base=4)
    rgb = grad(n, col)
    rnd = np.random.RandomState(seed)
    for _ in range(9):
        cx, cy, cr = rnd.uniform(-0.7, 0.7), rnd.uniform(-0.7, 0.7), rnd.uniform(0.08, 0.22)
        d = np.sqrt((dx - cx) ** 2 + (dy - cy) ** 2) / cr
        rgb *= (1 - 0.35 * np.exp(-d * d * 3))[..., None]
        rgb += (0.12 * np.exp(-((d - 1) ** 2) * 25))[..., None]
    lam = np.clip(dx * L[0] + dy * L[1] + z * L[2], 0, 1)
    rgb = rgb * (0.06 + 0.94 * lam)[..., None]
    a = np.clip((1 - r) * mr / 1.2, 0, 1)
    return over(out, rgb, a * ins)

def rocky(path, ocean, land, glow, seed, clouds=True, lava=None, moon_col=None, city=None):
    lon, lat = sphere(tilt=0.25)
    u = lon / (2 * np.pi) + 0.5; v = lat / np.pi + 0.5
    n = fbm(u * 2, v * 1.2, seed, oct=7, base=3)
    if lava is None:
        landm = np.clip((n - 0.52) / 0.03, 0, 1)
        hgt = np.clip((n - 0.52) / 0.2, 0, 1)
        sea = grad(np.clip(n / 0.52, 0, 1), ocean)
        gnd = grad(hgt, land)
        rgb = sea * (1 - landm[..., None]) + gnd * landm[..., None]
        ice = np.clip((np.abs(lat) - 1.18) / 0.12, 0, 1)
        rgb = rgb * (1 - ice[..., None]) + 0.85 * ice[..., None]
    else:
        rgb = grad(n, land)
        ridge = 1 - np.abs(fbm(u * 3, v * 2, seed + 5, oct=6, base=4) * 2 - 1)
        crack = np.clip((ridge - 0.93) / 0.06, 0, 1) ** 1.6
        rgb *= (0.7 + 0.6 * fbm(u * 8, v * 5, seed + 6, oct=4, base=4))[..., None]
    rgb *= 0.85
    rgb, day = light(rgb, night=0.05)
    if clouds:
        c = fbm(u * 3 + 0.2, v * 2.4, seed + 3, oct=6, base=4)
        c = np.clip((c - 0.5) / 0.18, 0, 1) * 0.8
        rgb = rgb * (1 - c[..., None]) + (0.06 + 0.72 * day)[..., None] * c[..., None]
    if city is not None:
        landm2 = np.clip((n - 0.53) / 0.03, 0, 1)
        dots = np.clip((fbm(u * 40, v * 25, seed + 9, oct=2, base=8) - 0.62) / 0.1, 0, 1)
        night = np.clip(1 - day * 3, 0, 1)
        rgb += (np.array(city, np.float32) / 255) * (dots * landm2 * night * 0.45)[..., None]
    if lava is not None:
        glowc = np.array(lava, np.float32) / 255
        rgb += glowc * (crack * (0.32 + 0.25 * (1 - day)))[..., None]
        rgb += glowc * (gaussian_filter(crack, 3) * 0.18)[..., None]
    out = compose(rgb, 0, glow)
    h, g = atmosphere(out, glow, day, width=0.09, halo=0.24, strength=1.0)
    out[..., 3] = np.where(INSIDE, 1, h); out[..., :3] = np.where(INSIDE[..., None], out[..., :3], g)
    if moon_col:
        out = moon(out, CX + 262, CY - 168, 34, moon_col, seed + 11)
    return out

def discs():
    """the four discs, RGB 0..1 each 416 x 416: speed comfort, rpm comfort, speed sport, rpm sport"""
    a = gas_giant(None,
              [(0, (18, 40, 80)), (0.35, (45, 100, 170)), (0.6, (110, 170, 220)), (0.8, (190, 220, 245)), (1, (80, 140, 200))],
              (120, 200, 255), None, 21, (10, 25, 60))
    b = rocky(None, [(0, (5, 18, 50)), (1, (25, 85, 150))], [(0, (40, 110, 90)), (0.5, (120, 130, 80)), (1, (200, 200, 190))],
              (130, 210, 255), 31, city=(255, 200, 120))
    c = gas_giant(None,
              [(0, (35, 10, 60)), (0.35, (95, 35, 150)), (0.6, (170, 80, 220)), (0.8, (235, 170, 255)), (1, (120, 50, 180))],
              (220, 120, 255), None, 23, (40, 8, 60))
    d = rocky(None, None, [(0, (20, 6, 30)), (0.5, (55, 22, 70)), (1, (95, 45, 110))], (225, 120, 255), 33, clouds=False, lava=(255, 80, 230))
    y0, x0 = int(CY - R), int(CX - R)
    return [o[y0:y0 + 2 * R, x0:x0 + 2 * R, :3] for o in (a, b, c, d)]
