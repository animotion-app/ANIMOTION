import json, math, random
import numpy as np, cv2
from PIL import Image, ImageDraw, ImageFont, ImageFilter
from layout import *  # noqa: F401,F403

def day_panel(clean):
    """The panel by day (1920 x 720 RGB): the owner's picture (clean: the man and webs lifted off) in the middle, the sky,
    clouds and city carried out to both edges, the four gauge buildings painted in. Also the windows that can light at night
    (1x rects), the aircraft beacons and where the extension is not sky."""
    clean = Image.fromarray(clean)
    random.seed(7); np.random.seed(7)
    SS = 2
    W, H = 1920, 720
    WS, HS = W*SS, H*SS
    OUT = (58, 24, 30)          # comic outline colour
    ANTON = '/usr/share/fonts/truetype/google-fonts/ofl/anton/Anton-Regular.ttf'

    cs = clean.resize((IMG_W, H), Image.LANCZOS)
    csa = np.array(cs).astype(np.float32)

    def P(v): return int(round(v*SS))

    # ------------------------------------------------------------------ sky
    # per-row sky colour taken from the picture's edges, with cloud rows bridged
    def edge_rows(col):
        c = csa[:, col].copy()
        lum = c.mean(1); sat = c.max(1)-c.min(1)
        bad = (lum > 232) | (np.arange(H) > 396)  # clouds / below horizon
        good = np.where(~bad)[0]
        for ch in range(3):
            c[:, ch] = np.interp(np.arange(H), good, c[good, ch])
        return c
    Lc = (edge_rows(1)+edge_rows(2)+edge_rows(3))/3
    Rc = (edge_rows(IMG_W-2)+edge_rows(IMG_W-3)+edge_rows(IMG_W-4))/3
    # below the horizon keep warming towards the sunset glow
    glow = np.array([244, 214, 192], np.float32)
    for y in range(390, H):
        t = min(1, (y-390)/60)
        Lc[y] = Lc[389]*(1-t)+glow*t; Rc[y] = Rc[389]*(1-t)+glow*t
    Lc = cv2.GaussianBlur(Lc[:, None, :], (1, 21), 0)[:, 0]
    Rc = cv2.GaussianBlur(Rc[:, None, :], (1, 21), 0)[:, 0]

    yy, xx = np.mgrid[0:HS, 0:WS].astype(np.float32)/SS
    def raw_edge(cols):
        c = np.mean([csa[:, k] for k in cols], axis=0)
        return c
    EL = raw_edge(range(0, 8)); ER = raw_edge(range(IMG_W-8, IMG_W))
    EL = cv2.GaussianBlur(EL[:, None, :], (1, 41), 0)[:, 0]; ER = cv2.GaussianBlur(ER[:, None, :], (1, 41), 0)[:, 0]
    ML = cv2.GaussianBlur(Lc[:, None, :], (1, 81), 0)[:, 0]
    MR = cv2.GaussianBlur(Rc[:, None, :], (1, 81), 0)[:, 0]
    # only trust the raw edge where it is sky (not cloud, not building)
    def trust(E):
        lum = E.mean(1)
        t = ((lum < 236) & (np.arange(H) < 392)).astype(np.float32)
        return cv2.GaussianBlur(t[:, None], (1, 9), 0)[:, 0]
    TL, TR = trust(EL), trust(ER)
    iy = np.clip(yy.astype(int), 0, H-1)
    left = xx < W/2
    dx = np.where(left, IMG_X - xx, xx - (IMG_X+IMG_W)).clip(0, None)
    fall = np.exp(-dx/140)[..., None]
    M = np.where(left[..., None], ML[iy], MR[iy])
    E = np.where(left[..., None], EL[iy], ER[iy])
    T = np.where(left, TL[iy], TR[iy])[..., None]
    EB = cv2.GaussianBlur(np.where(T > 0.5, E, M), (1, 1), 0)
    sky = M + (E - M)*fall*T
    dist = np.hypot(xx-SUN[0], (yy-SUN[1])*1.3)
    seam_d = np.where(left, np.hypot(IMG_X-SUN[0], (yy-SUN[1])*1.3), np.hypot(IMG_X+IMG_W-SUN[0], (yy-SUN[1])*1.3))
    k = np.clip((dist-seam_d)/900, 0, 1)[..., None]
    cool = np.array([158, 140, 196], np.float32)
    sky = sky*(1-0.28*k) + cool*0.28*k
    canvas = Image.fromarray(sky.clip(0, 255).astype(np.uint8)).convert('RGBA')
    d = ImageDraw.Draw(canvas)

    # ------------------------------------------------------------ speed lines
    lines = Image.new('RGBA', (WS, HS), (0, 0, 0, 0)); ld = ImageDraw.Draw(lines)
    for side in (-1, 1):
        for i in range(170):
            ang = random.uniform(math.radians(195), math.radians(268)) if side < 0 else random.uniform(math.radians(272), math.radians(345))
            r0 = random.uniform(330, 650); ln = random.uniform(120, 520)
            x0 = SUN[0]+math.cos(ang)*r0; y0 = SUN[1]+math.sin(ang)*r0
            x1 = SUN[0]+math.cos(ang)*(r0+ln); y1 = SUN[1]+math.sin(ang)*(r0+ln)
            if side < 0 and min(x0, x1) > IMG_X+20: continue
            if side > 0 and max(x0, x1) < IMG_X+IMG_W-20: continue
            a = random.randint(40, 95)
            ld.line([(P(x0), P(y0)), (P(x1), P(y1))], fill=(120, 78, 120, a), width=random.choice([1, 2, 2, 3]))
    canvas.alpha_composite(lines)

    # ---------------------------------------------------------------- clouds
    def cloud(cx0, cx1, base, height, seed):
        rnd = random.Random(seed)
        m = Image.new('L', (WS, HS), 0); md = ImageDraw.Draw(m)
        x = cx0
        puffs = []
        while x < cx1:
            r = rnd.uniform(0.35, 1.0)*height*(0.55+0.45*math.sin(math.pi*(x-cx0)/max(1, cx1-cx0)))
            r = max(r, height*0.25)
            puffs.append((x, base-r*0.55, r))
            x += r*rnd.uniform(0.7, 1.1)
        for (px, py, r) in puffs:
            md.ellipse([P(px-r), P(py-r), P(px+r), P(py+r)], fill=255)
        md.rectangle([P(cx0-height*0.4), P(base-height*0.3), P(cx1+height*0.4), P(base)], fill=255)
        md.rectangle([0, P(base), WS, HS], fill=0)
        mm = np.array(m)
        outline = cv2.dilate(mm, np.ones((5, 5), np.uint8)) > 0
        lay = np.zeros((HS, WS, 4), np.uint8)
        lay[outline] = (214, 168, 186, 255)
        body = mm > 0
        # shading: lower part pinkish
        yy_ = np.arange(HS)[:, None].repeat(WS, 1)
        t = np.clip((yy_/SS-(base-height*0.55))/(height*0.55), 0, 1)
        col = np.stack([253-12*t, 250-34*t, 248-24*t], -1)
        lay[body, :3] = col[body].astype(np.uint8); lay[body, 3] = 255
        # inner puff lines
        li = Image.fromarray(lay); ldd = ImageDraw.Draw(li)
        for (px, py, r) in puffs[1:-1]:
            if rnd.random() < 0.6:
                ldd.arc([P(px-r*0.8), P(py-r*0.8), P(px+r*0.8), P(py+r*0.8)], 200, 320, fill=(226, 190, 204, 255), width=2)
        canvas.alpha_composite(li)

    cloud(360, 720, 290, 58, 1)
    cloud(40, 250, 300, 30, 2)
    cloud(500, 700, 352, 16, 3)
    cloud(150, 330, 175, 22, 4)
    cloud(1225, 1560, 289, 36, 5)
    cloud(1230, 1330, 356, 15, 6)
    cloud(1600, 1880, 330, 26, 7)
    cloud(1420, 1600, 150, 18, 8)

    # -------------------------------------------------------------- buildings
    night_windows = []      # (x0,y0,x1,y1) 1x, windows that can light up at night
    beacons = []            # (x,y) 1x red aircraft lights

    def rect(x0, y0, x1, y1, fill, outline=OUT, w=2):
        d.rectangle([P(x0), P(y0), P(x1), P(y1)], fill=fill, outline=outline, width=w*SS if outline else 0)

    def shade(c, f):
        return tuple(int(max(0, min(255, v*f))) for v in c[:3])

    def window_grid(x0, y0, x1, y1, ww, wh, gx, gy, pane, record=True, prob=1.0, rnd=random):
        cols = int((x1-x0+gx)//(ww+gx)); rows = int((y1-y0+gy)//(wh+gy))
        if cols <= 0 or rows <= 0: return
        ox = x0+((x1-x0)-(cols*ww+(cols-1)*gx))/2
        for r in range(rows):
            for c in range(cols):
                if rnd.random() > prob: continue
                wx = ox+c*(ww+gx); wy = y0+r*(wh+gy)
                d.rectangle([P(wx), P(wy), P(wx+ww), P(wy+wh)], fill=pane)
                if record: night_windows.append((wx, wy, wx+ww, wy+wh, pane))

    def far_skyline(xa, xb, ytop_rng, ybot, seed):
        rnd = random.Random(seed)
        x = xa
        while x < xb:
            w = rnd.uniform(14, 42); top = rnd.uniform(*ytop_rng)
            base = (206, 150, 142) if rnd.random() < .5 else (196, 138, 136)
            base = shade(base, rnd.uniform(.92, 1.05))
            d.rectangle([P(x), P(top), P(x+w), P(ybot)], fill=base, outline=(150, 92, 96), width=SS)
            if rnd.random() < .3:
                d.rectangle([P(x+w*.3), P(top-rnd.uniform(6, 14)), P(x+w*.7), P(top)], fill=base, outline=(150, 92, 96), width=SS)
            window_grid(x+3, top+5, x+w-3, ybot-4, 2.5, 3.5, 3, 4, shade(base, .78), record=True, prob=.55, rnd=rnd)
            x += w*rnd.uniform(.55, 1.0)

    def mid_block(x0, x1, top, bottom, base, seed, side=None, side_lit=True):
        rnd = random.Random(seed)
        rect(x0, top, x1, bottom, base)
        if side:
            sx0, sx1 = side
            rect(sx0, top, sx1, bottom, shade(base, 1.18 if side_lit else .8))
        # cornice
        rect(x0-3, top-6, x1+3, top+3, shade(base, 1.1))
        fx0 = x0 if not side or side[0] > x0 else side[1]
        fx1 = x1 if not side or side[1] < x1 else side[0]
        window_grid(fx0+7, top+14, fx1-7, bottom-6, rnd.choice([6, 7, 8]), rnd.choice([9, 10, 11]), 6, 8, shade(base, .62), rnd=rnd)
        if side:
            window_grid(side[0]+4, top+14, side[1]-4, bottom-6, 4, 10, 4, 8, shade(base, .9), rnd=rnd)

    def water_tower(cx, base, w, h):
        legh = h*0.35
        for lx in (cx-w*.4, cx, cx+w*.4):
            d.line([(P(lx), P(base)), (P(lx), P(base-legh))], fill=OUT, width=2*SS)
        d.line([(P(cx-w*.4), P(base)), (P(cx+w*.4), P(base-legh))], fill=OUT, width=SS)
        d.line([(P(cx+w*.4), P(base)), (P(cx-w*.4), P(base-legh))], fill=OUT, width=SS)
        by1 = base-legh; by0 = by1-h*0.42
        rect(cx-w/2, by0, cx+w/2, by1, (176, 122, 102))
        for i in range(1, 5):
            xx_ = cx-w/2+i*w/5; d.line([(P(xx_), P(by0)), (P(xx_), P(by1))], fill=(140, 92, 80), width=SS)
        d.polygon([(P(cx-w/2-3), P(by0)), (P(cx+w/2+3), P(by0)), (P(cx), P(by0-h*.28))], fill=(196, 146, 122), outline=OUT, width=2*SS)

    def ac_units(x0, x1, roof, rnd):
        x = x0+6
        while x < x1-20:
            w = rnd.uniform(10, 22); h = rnd.uniform(6, 12)
            rect(x, roof-h, x+w, roof, (170, 150, 156), w=1)
            x += w+rnd.uniform(6, 22)

    def antenna(x, top, base):
        d.line([(P(x), P(top)), (P(x), P(base))], fill=OUT, width=3*SS)
        d.line([(P(x-8), P(top+18)), (P(x+8), P(top+18))], fill=OUT, width=2*SS)
        d.ellipse([P(x-3), P(top-3), P(x+3), P(top+3)], fill=(150, 40, 40), outline=OUT, width=SS)
        beacons.append((x, top))

    snap0 = np.array(canvas).copy()
    far_skyline(0, IMG_X+10, (372, 430), 560, 11)
    far_skyline(IMG_X+IMG_W-10, W, (360, 425), 560, 12)
    snap1 = np.array(canvas)
    farm = (np.abs(snap1.astype(int)-snap0.astype(int)).sum(2) > 0)
    hz = np.clip(1-(yy-360)/220, 0, 1)*0.45
    hz = (hz*farm)[..., None]
    glowc = np.array([246, 206, 188, 255], np.float32)
    canvas = Image.fromarray((snap1*(1-hz)+glowc*hz).clip(0, 255).astype(np.uint8))
    d = ImageDraw.Draw(canvas)
    snap1 = np.array(canvas).copy()

    # mid buildings left
    mid_block(318, 412, 430, 720, (150, 108, 116), 21, side=(390, 412))
    mid_block(590, 690, 468, 720, (120, 92, 98), 22)
    mid_block(0, 90, 470, 720, (126, 96, 104), 23)
    # mid buildings right (gear bracket area kept calm)
    mid_block(1395, 1520, 452, 720, (128, 96, 104), 31)
    mid_block(1505, 1610, 404, 720, (150, 112, 120), 32, side=(1505, 1524), side_lit=True)
    mid_block(1598, 1700, 476, 720, (118, 90, 98), 33)
    water_tower(1560, 404, 46, 92)
    mid_block(1225, 1290, 420, 720, (112, 86, 94), 34)

    # continuation of the picture's own near buildings at the seams
    csn = np.array(cs)
    lb = tuple(int(v) for v in csn[540, 3])
    rect(560, 452, 700, 720, (100, 82, 88))
    window_grid(568, 470, 690, 715, 8, 12, 7, 9, (70, 55, 62))
    rb = (100, 80, 88)
    rect(1240, 596, 1300, 720, (150, 112, 92))

    # ---------------- gauge building helper
    def gauge_tower(spec, base, bars, nseg, sign=None, plaque=None, crown=True, side_lit=True):
        x0, x1, top = spec['x0'], spec['x1'], spec['top']
        sx0, sx1 = spec['side']
        rect(x0, top, x1, 720, base)
        rect(sx0, top, sx1, 720, shade(base, 1.22 if side_lit else .78))
        # vertical pilasters on the side face
        for i in range(1, 3):
            xx_ = sx0+(sx1-sx0)*i/3
            d.line([(P(xx_), P(top+10)), (P(xx_), P(720))], fill=shade(base, .95), width=SS)
        # cornices
        rect(x0-5, top-8, x1+5, top+4, shade(base, 1.12))
        if crown and 'crown' in spec:
            cx0, cx1, cy = spec['crown']
            rect(cx0, cy, cx1, top-8, shade(base, 1.05))
            rect(cx0-4, cy-6, cx1+4, cy+3, shade(base, 1.15))
            window_grid(cx0+8, cy+9, cx1-8, top-12, 6, 10, 8, 6, shade(base, .6))
            ax, at = spec['antenna']
            antenna(ax, at, cy-6)
        # band ledges between window floors
        for (bx, by, bw, bh) in bars:
            pass
        # recessed column behind each bar + window panes matching each segment
        for (bx, by, bw, bh) in bars:
            rect(bx-5, by-6, bx+bw+5, by+bh+6, shade(base, .7))
            for (rx0, ry0, rx1, ry1) in seg_rects(bx, by, bw, bh, nseg):
                d.rectangle([P(rx0), P(ry0), P(rx1), P(ry1)], fill=(52, 44, 60))
                d.line([(P(rx0+3), P(ry1-2)), (P(rx0+bw*.45), P(ry0+2))], fill=(86, 76, 98), width=SS)
        if sign:
            led_panel(*sign)
        if plaque:
            led_panel(*plaque)

    def led_panel(x0, y0, x1, y1):
        rect(x0-4, y0-4, x1+4, y1+4, (70, 56, 60))
        rect(x0, y0, x1, y1, (22, 14, 18), outline=(16, 8, 10), w=2)
        # subtle scan lines
        for yv in np.arange(y0+3, y1-2, 3):
            d.line([(P(x0+3), P(yv)), (P(x1-3), P(yv))], fill=(30, 20, 24), width=1)

    A_BASE = (176, 138, 146)
    gauge_tower(A, A_BASE, A_BARS, A_SEGS, sign=A_SIGN)
    # building C with rooftop billboard on legs
    C_BASE = (150, 116, 124)
    gauge_tower(C, C_BASE, C_BARS, C_SEGS, plaque=C_PLAQUE, crown=False)
    for lx in (440, 484, 528):
        d.line([(P(lx), P(C_SIGN[3])), (P(lx), P(C['top']-8))], fill=OUT, width=4*SS)
    d.line([(P(440), P(C['top']-10)), (P(528), P(C_SIGN[3]+4))], fill=OUT, width=2*SS)
    d.line([(P(528), P(C['top']-10)), (P(440), P(C_SIGN[3]+4))], fill=OUT, width=2*SS)
    led_panel(*C_SIGN)
    beacons.append((C_SIGN[0]-2, C_SIGN[1]-6)); beacons.append((C_SIGN[2]+2, C_SIGN[1]-6))
    d.ellipse([P(C_SIGN[0]-5), P(C_SIGN[1]-9), P(C_SIGN[0]+1), P(C_SIGN[1]-3)], fill=(150, 40, 40), outline=OUT, width=SS)
    d.ellipse([P(C_SIGN[2]-1), P(C_SIGN[1]-9), P(C_SIGN[2]+5), P(C_SIGN[1]-3)], fill=(150, 40, 40), outline=OUT, width=SS)
    ac_units(C['x0'], 430, C['top']-8, random.Random(5))
    D_BASE = (160, 124, 132)
    gauge_tower(D, D_BASE, D_BARS, D_SEGS, plaque=D_PLAQUE, crown=False)
    ac_units(D['x0']+24, D['x1'], D['top']-8, random.Random(6))
    B_BASE = (176, 138, 146)
    gauge_tower(B, B_BASE, B_BARS, B_SEGS, sign=B_SIGN)

    # foreground rooftops along the bottom (car cuts this strip anyway)
    rect(-4, 640, 360, 724, (96, 78, 84))
    rect(1500, 646, 1924, 724, (96, 78, 84))

    # ---------------------------------------------------------------- labels
    # ------------------------------------------------------ building shading
    fin = np.array(canvas).astype(np.float32)
    # keep only windows that are still visible (not covered by nearer buildings)
    vis = []
    for (x0, y0, x1, y1, pane) in night_windows:
        cx, cy = P((x0+x1)/2), P((y0+y1)/2)
        if cy >= HS or cx >= WS: continue
        if np.abs(fin[cy, cx, :3]-np.array(pane[:3])).sum() < 6:
            vis.append((x0, y0, x1, y1))
    night_windows = vis
    bm = (np.abs(fin.astype(int)-snap1.astype(int)).sum(2) > 0)
    bm = cv2.GaussianBlur(bm.astype(np.float32), (5, 5), 0)
    fac = np.clip(1.10-(yy-200)/520*0.30, 0.74, 1.12)
    warm = np.clip(1-(yy-200)/300, 0, 1)
    tint = np.stack([1+0.06*warm, 1+0.0*warm, 1-0.04*warm], -1)
    shaded = fin[..., :3]*fac[..., None]*tint
    # rim light toward the sun on building edges: brighten pixels whose left/right neighbour is sky
    fin[..., :3] = fin[..., :3]*(1-bm[..., None]) + shaded*bm[..., None]
    canvas = Image.fromarray(fin.clip(0, 255).astype(np.uint8))
    nonsky = ((bm > 0.01) | farm).astype(np.uint8)*255
    nonsky_1x = np.asarray(Image.fromarray(nonsky).resize((W, H), Image.BILINEAR)) > 100

    # ------------------------------------------------------------ downscale
    ext = canvas.resize((W, H), Image.LANCZOS).convert('RGB')
    ext_np = np.array(ext).astype(np.float32)
    ext_np = cv2.GaussianBlur(ext_np, (0, 0), 0.6)
    ext_np += np.random.normal(0, 2.2, ext_np.shape)

    # paste the picture with soft side seams
    alpha = np.ones((H, IMG_W), np.float32)
    for y in range(H):
        fe = 34 if y < 300 else (14 if y < 400 else 8)
        ramp = np.linspace(0, 1, fe)**1.2
        alpha[y, :fe] = ramp; alpha[y, -fe:] = ramp[::-1]
    region = ext_np[:, IMG_X:IMG_X+IMG_W]
    ext_np[:, IMG_X:IMG_X+IMG_W] = region*(1-alpha[..., None]) + csa*alpha[..., None]

    # re-draw the gauge buildings that overlap the seam? (none overlap) -> done
    day = Image.fromarray(ext_np.clip(0, 255).astype(np.uint8))
    print('panel: %d windows that can light, %d beacons' % (len(night_windows), len(beacons)))
    return {'day': np.asarray(day), 'windows': night_windows, 'beacons': beacons, 'nonsky': nonsky_1x}

