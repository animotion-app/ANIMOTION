'use strict';
/**
 * Game Boi for the centre screen (Custom Screens): the Game Boi cluster's console (shared/gbdash.js) redrawn for the
 * 1600 px canvas. Grey body, d-pad, A / B, SELECT / START, speaker slots, the slate bezel with its power light and the
 * GAME BOI badge, and the LCD in the cluster's colours: the car's vitals on the left (rpm bar and counter, speed, gear,
 * oil and water temperatures, fuel, a car driving along the road with the speed) and a music player in the right-hand
 * window where the cluster has its picture: NOW PLAYING, a pixel equaliser that dances while the song plays, the title
 * and artist (scrolling when long), a progress bar with the time, and play / pause.
 * Drawn from the same 5x7 letters as Pocket Dash (shared/pocket.js). Original artwork.
 *
 * Game Boi Charizard (o.charizard): the same console in amber, melting from the heat (melt below): in Sport the music
 * window's frame glows red-hot and drips over the screen's edge, the screen drips onto the bezel, the bezel onto the body,
 * and the A and B buttons drip; in Comfort and Eco Pro only a few small drips at the window's corner.
 *
 * Game Boi Goku (screens_tab.js): the same console, silver in Comfort and Eco Pro, blue in Sport (palettes silver / blue).
 *
 * Game Boi Batman (o.batman): the cluster's black console (body, bezel, yellow A / B) with the black LCD and yellow ink
 * (palette batman), eight pixel bats hanging along the top that sway and blink, light rain on the LCD; in Sport heavier
 * rain, lightning flashing the LCD now and then, and every 25 to 45 s the bats fly round the whole screen and back
 * (batScene below; the same original pixel bats as the cluster's, shared/gbkdash.js).
 *
 * Game Boi Doctor Strange (o.strange): the cluster's mystic console, dark indigo with gold ink; a gold circle of runes turns
 * round the music window and gold sparks drift up. Switching to Sport opens a portal: a ring of gold and violet sparks
 * sweeps out from the music window while every colour turns to the purple of Sport (1.6 s; back in 1.1 s out of Sport);
 * in Sport glowing orbs drift round the console, stars twinkle on the body and violet rune circles turn fast
 * (strangeScene below, as the cluster's, shared/gbsdash.js).
 *
 * draw(cv, d, o): d = car.data(); o = { palette, us, tempF, redline, media, fuel, now, charizard, sport }. Returns the tap areas.
 */
const Pocket = require('./pocket');
const GLYPH = Pocket.GLYPH;

const SW = 1600;
// the Game Boi cluster's colours
const BODY_BAT = { body: '#141418', shadow: '#040406', pad: '#36363e', bezel: '#28282e', edge: '#0a0a0c', led: '#e8332b', ledOff: '#7a2a26', pill: '#3a3a42', btn: '#ffcc28', btnEdge: '#a87c0a', label: '#b0b0ba', soft: '#9696a0', white: '#ebebf0' };
const BODY_GREY = { body: '#d8d8d4', shadow: '#9c9c98', pad: '#2f2f35', bezel: '#4b4b57', edge: '#2a2a30', led: '#e8332b', ledOff: '#7a2a26', pill: '#b4b4b8', btn: '#a8325e', btnEdge: '#6e1f3d', label: '#1e1e22', soft: '#cdcdd2', white: '#f5f5f5' };
const BODY = BODY_GREY;
// Game Boi Doctor Strange: Comfort's mystic console and Sport's purple one (mixed by the portal)
const BODY_MYS = { body: '#16141e', shadow: '#06050a', pad: '#343042', bezel: '#262234', edge: '#0c0a12', led: '#e8332b', ledOff: '#7a2a26', pill: '#383446', btn: '#ffaa28', btnEdge: '#aa600a', label: '#b0acc4', soft: '#9692a8', white: '#ebe8f5' };
const BODY_MYS_S = { body: '#280e46', shadow: '#10041e', pad: '#5a288c', bezel: '#3c1664', edge: '#140624', led: '#e8332b', ledOff: '#7a2a26', pill: '#502478', btn: '#ff5ae6', btnEdge: '#961e82', label: '#d2b4f0', soft: '#b496d2', white: '#f5ebff' };                 // Charizard's melt (grey console)
// LCD shades, lightest to darkest: the LCD, unlit segments, mid (artist, scale), ink. lime and amber are the cluster's own.
const PALETTES = {
    lime:  ['#bada4c', '#a3c23d', '#5d7a1c', '#10180a'],
    amber: ['#f2b23a', '#d39628', '#8b5a1d', '#10180a'],
    silver: ['#b2bab6', '#98a09d', '#56606a', '#10161c'],       // Game Boi Goku in Comfort (the cluster's grey LCD)
    blue: ['#66baff', '#4e9ce2', '#1f4f86', '#081426'],         // Game Boi Goku in Sport (the cluster's blue LCD)
    batman: ['#090908', '#2c260e', '#7a6214', '#ffd433'],       // Game Boi Batman: a black LCD, yellow ink (the cluster's)
    mystic: ['#0a0810', '#342410', '#7a5418', '#ffb43a'],       // Game Boi Doctor Strange in Comfort: gold ink (the cluster's)
    mysticS: ['#10041e', '#3e1e5c', '#7a4aa8', '#d696ff'],      // and in Sport, through the portal: violet
    green: Pocket.PALETTES.green, ice: Pocket.PALETTES.ice, mono: Pocket.PALETTES.mono,
};
const G = {
    BEZEL: [300, 56, 1000, 396, 28], LCD: [430, 70, 854, 340, 12],
    LED: [365, 226, 12], DPAD: [150, 254, 200, 66, 10],
    A: [1500, 214, 50], B: [1392, 284, 46],
    PILLS: [[640, 462, 80, 14], [820, 462, 80, 14]],
    U: 4,                                                // px per LCD pixel; the LCD's inside is 206 x 80 of them
};
// 22 x 10 car (the cluster's), a pixel note for NO MUSIC
const CAR = ['......XXXXXXXX........', '.....XX..XX..XX.......', '....XX...XX...XX......', '..XXXXXXXXXXXXXXXXXX..', '.XX................XX.',
    '.X..................X.', '.XXXXXXXXXXXXXXXXXXXX.', '...XXXX.......XXXX....', '..XX..XX.....XX..XX...', '...XXXX.......XXXX....'];
const NOTE = ['....XXXX', '....X..X', '....X..X', '....X..X', '.XXXX.XX', 'XXXXXXX.', 'XXXXX...', '.XXX....'];
const isNum = (x) => typeof x === 'number' && isFinite(x);

function painter(cv, ox, oy, U) {
    const px = (x, y, w, h, c) => cv.fillRect(ox + Math.round(x * U), oy + Math.round(y * U), Math.round(w * U), Math.round(h * U), c);
    const text = (s, x, y, sc, c) => {
        let cx = x;
        String(s).toUpperCase().split('').forEach((ch) => {
            const g = (GLYPH[ch] || GLYPH[' ']);
            for (let r = 0; r < 7; r++) for (let q = 0; q < 5; q++) if (g[r][q] === '1') px(cx + q * sc, y + r * sc, sc, sc, c);
            cx += 6 * sc;
        });
    };
    const width = (s, sc) => Math.max(0, String(s).length * 6 * sc - sc);
    const bitmap = (rows, x, y, sc, c) => rows.forEach((row, r) => row.split('').forEach((ch, q) => { if (ch === 'X') px(x + q * sc, y + r * sc, sc, sc, c); }));
    const frame = (x, y, w, h, t, c) => { px(x, y, w, t, c); px(x, y + h - t, w, t, c); px(x, y, t, h, c); px(x + w - t, y, t, h, c); };
    return { px, text, width, bitmap, frame };
}

/** Text clipped to [x0, x0 + w): centred when it fits, else scrolling round (as Disc Dash). */
function windowText(p, s, x0, w, y, now, c) {
    s = String(s || '');
    const wid = p.width(s, 1);
    if (wid <= w) { p.text(s, x0 + Math.floor((w - wid) / 2), y, 1, c); return; }
    const loop = wid + 12, off = Math.floor(now / 120) % loop;
    [-off, loop - off].forEach((o) => {
        s.split('').forEach((ch, i) => {
            const g = GLYPH[ch] || GLYPH[' '], gx = x0 + o + i * 6;
            if (gx + 5 <= x0 || gx >= x0 + w) return;
            for (let r = 0; r < 7; r++) for (let q = 0; q < 5; q++) if (g[r][q] === '1' && gx + q >= x0 && gx + q < x0 + w) p.px(gx + q, y + r, 1, 1, c);
        });
    });
}

/** Segments 3 LCD px apart (2 lit), the cluster's bars: lit in ink, all pale while `hot` blinks, unlit in the second shade. */
function bar(p, x, y, w, frac, pal, hot, h) {
    const n = Math.floor(w / 3), lit = Math.round(Math.max(0, Math.min(1, frac || 0)) * n);
    for (let i = 0; i < n; i++) p.px(x + i * 3, y, 2, h || 6, i < lit && !hot ? pal[3] : pal[1]);
}

const mmss = (s) => (isNum(s) && s >= 0 ? Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0') : '-:--');


/**
 * An edge sagging into drips, in 4 px columns (the LCD's pixels): from x0 to x1 below y0, each column hangs base px plus its
 * drips' share (drips: [x, half width, length]), the fill inside a rim. depth(x): how far a column's top sits below y0.
 */
function sag(cv, x0, x1, y0, base, drips, fill, rim, depth) {
    const cols = [];
    for (let x = x0; x < x1; x += 4) {
        let h = base;
        drips.forEach(([dx, w, l]) => { const q = (x + 2 - dx) / w; h += l * Math.exp(-q * q); });
        const top = y0 + (depth ? depth(x + 2) : 0);
        cols.push([x, top, Math.round(h / 4) * 4]);
    }
    cols.forEach(([x, top, h]) => { if (h > 0) cv.fillRect(x - 2, top, 8, h + 3, rim); });
    cols.forEach(([x, top, h]) => { if (h > 0) cv.fillRect(x, top, 4, h, fill); });
}

/** Game Boi Charizard's heat over the console (screen px; the window, LCD, bezel and buttons as draw() places them). */
function melt(cv, pal, sport, now) {
    const t = now / 1000;
    const L = (l, i, sp) => l * (0.72 + 0.28 * Math.sin(t * sp + i * 1.9));
    const [lx, ly, lw, lh] = G.LCD, [bx, by, bw, bh] = G.BEZEL;
    const win = [lx + 14 + 135 * G.U, ly + 10, 71 * G.U, 80 * G.U];      // the music window's frame (x, y, w, h)
    const lb = ly + lh + 5, bb = by + bh + 3;
    const pulse = 0.5 + 0.5 * Math.sin(t * 3);
    if (sport) {
        // a warm glow round the window and its frame glowing red-hot
        [230, 170, 110].forEach((r) => cv.circle(win[0] + win[2] / 2, win[1] + win[3] / 2, r, '#ff6a1a' + Math.round(10 + 8 * pulse).toString(16).padStart(2, '0')));
        const a = Math.round(130 + 70 * pulse).toString(16).padStart(2, '0'), th = 2 * G.U, hot = '#ff5a14' + a;
        cv.fillRect(win[0], win[1], win[2], th, hot); cv.fillRect(win[0], win[1] + win[3] - th, win[2], th, hot);
        cv.fillRect(win[0], win[1], th, win[3], hot); cv.fillRect(win[0] + win[2] - th, win[1], th, win[3], hot);
        // the screen under the window sags over the bezel, dripping
        const x0 = win[0] - 20, x1 = win[0] + win[2] + 12, w = x1 - x0;
        sag(cv, x0, x1, lb - 6, 4, [[x0 + w * 0.08, 7, L(26, 0, 1.3)], [x0 + w * 0.26, 9, L(40, 1, 1.1)], [x0 + w * 0.43, 6, L(20, 2, 1.6)],
            [x0 + w * 0.6, 10, L(46, 3, 1.0)], [x0 + w * 0.77, 7, L(30, 4, 1.4)], [x0 + w * 0.93, 8, L(36, 5, 1.2)]], pal[0], '#c2410c');
        // the bezel's bottom edge sags onto the body
        const b0 = bx + bw * 0.62, b1 = bx + bw - 30;
        sag(cv, b0, b1, bb - 6, 2, [[b0 + 30, 6, L(18, 6, 1.2)], [b0 + 120, 8, L(26, 7, 1.0)], [b0 + 210, 6, L(16, 8, 1.5)], [b0 + 300, 7, L(22, 9, 1.1)]], BODY.bezel, BODY.edge);
        // A and B sag and drip from their lower edge
        [G.A, G.B].forEach(([x, y, r], j) => sag(cv, x - r + 8, x + r - 8, y - 4, 4,
            [[x - 0.55 * r, 5, L(18, j * 4, 1.0)], [x - 0.15 * r, 6, L(28, j * 4 + 1, 1.2)], [x + 0.25 * r, 5, L(14, j * 4 + 2, 1.4)], [x + 0.6 * r, 5, L(22, j * 4 + 3, 0.9)]],
            BODY.btn, BODY.btnEdge, (cx) => Math.sqrt(Math.max(0, r * r - (cx - x) * (cx - x))) - 2));
    } else {
        // Comfort: the window's right edge glows hot by the heat and the screen's corner under it drips
        const a = Math.round(90 + 60 * pulse).toString(16).padStart(2, '0'), th = 2 * G.U;
        cv.fillRect(win[0] + win[2] - th, win[1] + win[3] * 0.25, th, win[3] * 0.75, '#ff5a14' + a);
        cv.fillRect(win[0] + win[2] * 0.55, win[1] + win[3] - th, win[2] * 0.45, th, '#ff5a14' + a);
        const x0 = win[0] + win[2] * 0.45, x1 = win[0] + win[2] + 12, w = x1 - x0;
        sag(cv, x0, x1, lb - 6, 2, [[x0 + w * 0.15, 6, L(18, 0, 1.2)], [x0 + w * 0.42, 8, L(30, 1, 1.0)], [x0 + w * 0.68, 6, L(22, 2, 1.4)], [x0 + w * 0.9, 7, L(26, 3, 1.1)]], pal[0], '#c2410c');
    }
}

// Game Boi Batman's bats (the cluster's art, shared/gbkdash.js): hanging (7 x 9) and flying (15 x 7, two wing frames)
const BAT_HANG = ['..X.X..', '..XXX..', '.XXXXX.', 'XXXXXXX', 'XXXXXXX', 'XXeXeXX', '.XXXXX.', '.XX.XX.', '.X...X.'];
const BAT_FLY = [['X.............X', 'XX...........XX', '.XX...X.X...XX.', '.XXX.XXXXX.XXX.', '..XXXXeXeXXXX..', '....XXXXXXX....', '......XXX......'],
    ['......X.X......', '....XXXXXXX....', '..XXXXeXeXXXX..', '.XXXX.XXX.XXXX.', 'XXX...XXX...XXX', 'XX.....X.....XX', 'X.............X']];
const PERCH = [330, 410, 500, 590, 1010, 1100, 1190, 1270];
const bat = { nextFly: 0, flyAt: -1, nextStrike: 0, strikeAt: -1 };
function sprite(cv, rows, x, y, k, flip, body, eye) {
    const w = rows[0].length;
    rows.forEach((row, r) => row.split('').forEach((ch, q) => {
        if (ch === '.') return;
        cv.fillRect(Math.round(x + (flip ? w - 1 - q : q) * k), Math.round(y + r * k), k, k, ch === 'e' ? eye : body);
    }));
}
/** The bats, the rain and the lightning over a drawn Game Boi Batman console (screen px). */
function batScene(cv, sport, now) {
    const t = now / 1000, [lx, ly, lw, lh] = G.LCD;
    if (!bat.nextFly) { bat.nextFly = now + 8000; bat.nextStrike = now + 3000; }
    // rain on the LCD: short slanted streaks, lighter in Comfort
    const n = sport ? 46 : 28, a = sport ? '66' : '44';
    for (let i = 0; i < n; i++) {
        const h1 = Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1, h2 = Math.abs(Math.sin(i * 78.233) * 12345.678) % 1;
        const sp = 90 + 80 * h2 + (sport ? 60 : 0), y = ly + ((h1 * lh + t * sp) % lh), x = lx + 8 + ((h2 * (lw - 20) + (y - ly) * 0.25) % (lw - 16));
        const len = Math.min(sport ? 14 : 10, ly + lh - 6 - y);
        if (len > 2) cv.fillRect(Math.round(x), Math.round(y), 3, Math.round(len), '#d9b84a' + a);
    }
    // lightning (Sport): two flashes over the LCD, every 6 to 14 s
    if (sport && now >= bat.nextStrike) { bat.strikeAt = now; bat.nextStrike = now + 6000 + Math.random() * 8000; }
    const se = now - bat.strikeAt;
    if (sport && bat.strikeAt > 0 && se < 450) {
        const f = se < 90 ? 1 : se < 170 ? 0.2 : se < 260 ? 0.85 : Math.max(0, 0.85 - (se - 260) / 190);
        cv.roundRect(lx, ly, lw, lh, G.LCD[4], '#fff2c0' + Math.round(f * 70).toString(16).padStart(2, '0'));
    }
    // the bats: hanging along the top; in Sport now and then a flight round the whole screen (5 s)
    if (sport && bat.flyAt < 0 && now >= bat.nextFly) { bat.flyAt = now; bat.nextFly = now + 25000 + Math.random() * 20000; }
    if (!sport && now >= bat.nextFly) bat.nextFly = now + 8000;
    const ft = bat.flyAt >= 0 ? (now - bat.flyAt) / 1000 : -1;
    if (ft > 5) bat.flyAt = -1;
    const k = 4, sm = (a0, b0, x) => { const q = Math.min(1, Math.max(0, (x - a0) / (b0 - a0))); return q * q * (3 - 2 * q); };
    PERCH.forEach((px, i) => {
        if (ft >= 0 && ft <= 5) {
            const e = sm(0, 1.1, ft) * (1 - sm(3.8, 5, ft)), dir = i % 2 ? -1 : 1;
            const pos = (tt) => { const aa = (i * 0.79) + dir * tt * (1.3 + 0.1 * i); return [px + (800 + 620 * Math.cos(aa) - px) * e, 8 + (260 + 190 * Math.sin(aa * 1.4 + i) - 8) * e]; };
            const [x, y] = pos(ft), [x2] = pos(ft + 0.05);
            sprite(cv, BAT_FLY[Math.floor(ft * 9 + i) % 2], x - 30, y - 14, k, x2 < x, '#55555f', '#ffd433');
        } else {
            const sway = Math.round(Math.sin(t * 0.9 + i * 1.7) * 1.4) * k;
            const eye = (t * 0.23 + i * 0.37) % 1 < 0.08 ? '#55555f' : '#ffd433';
            sprite(cv, BAT_HANG, px + sway, 6, k, false, '#55555f', eye);
        }
    });
}

// colours mixed (#rrggbb, t 0..1)
const hx = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const mixHex = (a, b, t) => '#' + hx(a).map((v, i) => Math.round(v + (hx(b)[i] - v) * t).toString(16).padStart(2, '0')).join('');
const mixAll = (A, B, t) => { const o = Array.isArray(A) ? [] : {}; Object.keys(A).forEach((k) => { o[k] = mixHex(A[k], B[k], t); }); return o; };
const portal = { prog: -1, at: 0 };
/** The portal's progress 0..1 (opens in Sport over 1.6 s, closes out of it over 1.1 s; the first frame starts where it is). */
function portalStep(sport, now) {
    if (portal.prog < 0) { portal.prog = sport ? 1 : 0; portal.at = now; }
    const dt = Math.min(0.25, Math.max(0, (now - portal.at) / 1000));
    portal.at = now;
    portal.prog = sport ? Math.min(1, portal.prog + dt / 1.6) : Math.max(0, portal.prog - dt / 1.1);
    return portal.prog;
}
const WIN_C = [984 + 142, 240];        // the music window's middle (screen px)
const H = (i) => Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1;
// (the car's canvas is pure JS, so all of it is small squares: no arcs or circles, a few hundred fillRects a frame)
const px = (cv, x, y, k, c) => cv.fillRect(Math.round(x - k / 2), Math.round(y - k / 2), k, k, c);
const A2 = (v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0');
/** A circle of runes in pixels: two dotted rings and blocks of marks between them, turning (turn in radians). */
function runes(cv, cx, cy, r, n, turn, c) {
    for (let i = 0; i < 64; i++) { const a = (i / 64) * 6.2832 + turn; px(cv, cx + Math.cos(a) * r, cy + Math.sin(a) * r, 3, c); px(cv, cx + Math.cos(a) * (r + 16), cy + Math.sin(a) * (r + 16), 3, c); }
    for (let i = 0; i < n; i++) {
        if (H(i * 1.7) < 0.35) continue;
        const a = turn + (i / n) * 6.2832, m = 1 + Math.floor(H(i + 3) * 3);
        for (let j = 0; j < m; j++) px(cv, cx + Math.cos(a + j * 0.05) * (r + 8), cy + Math.sin(a + j * 0.05) * (r + 8), 6, c);
    }
}
/** Game Boi Doctor Strange's magic over a drawn console (screen px): runes, sparks; the portal's ring; orbs and stars. */
function strangeScene(cv, prog, now) {
    const t = now / 1000, [bx, by, bw, bh] = G.BEZEL;
    const gold = '#ffb43a', vio = '#d696ff';
    // the circle of runes round the music window (gold and slow in Comfort, violet and fast as the portal opens)
    runes(cv, WIN_C[0], WIN_C[1], 196, 32, t * (0.14 + 1.0 * prog), mixHex(gold, vio, prog) + '66');
    if (prog > 0.5) runes(cv, WIN_C[0], WIN_C[1], 236, 24, -t * 1.2, vio + A2(prog * 80));
    // sparks drifting up the body's sides
    for (let i = 0; i < 16; i++) {
        const ph = (t * (0.15 + 0.2 * H(i * 3.1)) + H(i * 7.7)) % 1, x = H(i * 1.3) < 0.5 ? 20 + H(i * 5) * 260 : 1320 + H(i * 5) * 260;
        cv.fillRect(Math.round(x), Math.round(520 - ph * 520), H(i * 9) > 0.6 ? 10 : 6, H(i * 9) > 0.6 ? 10 : 6, mixHex(gold, H(i * 2) > 0.5 ? '#ff7ae6' : vio, prog) + A2(Math.sin(ph * Math.PI) * 200));
    }
    // the portal's edge while it opens or closes: a ring of gold and violet sparks sweeping across the screen
    if (prog > 0.01 && prog < 0.99) {
        const r = 1700 * prog * prog, n = Math.min(160, 40 + Math.round(r / 8));
        for (let i = 0; i < n; i++) {
            const a = (i / n) * 6.2832 + t * 2, rr = r + (H(i + Math.floor(t * 10)) - 0.5) * 36;
            px(cv, WIN_C[0] + Math.cos(a) * rr, WIN_C[1] + Math.sin(a) * rr, i % 3 ? 8 : 12, i % 2 ? '#ffd26e' : '#e6aaff');
        }
    }
    if (prog <= 0.01) return;
    // stars twinkling on the body (outside the bezel)
    for (let i = 0; i < 40; i++) {
        const x = Math.round(H(i * 2.3) * 1600), y = Math.round(H(i * 4.7) * 520);
        if (x > bx - 10 && x < bx + bw + 10 && y > by - 10 && y < by + bh + 10) continue;
        const tw = 0.5 + 0.5 * Math.sin(t * (2 + 4 * H(i)) + H(i + 3) * 6.28);
        if (tw < 0.4) continue;
        cv.fillRect(x - 1, y - 6, 3, 13, '#f0e0ff' + A2(tw * 220 * prog));
        cv.fillRect(x - 6, y - 1, 13, 3, '#f0e0ff' + A2(tw * 220 * prog));
    }
    // glowing orbs drifting round the console (pixel orbs: a halo, the orb, a white heart)
    const OC = ['#ff73e6', '#ff73e6', '#8cdcff', '#8cdcff', '#c88cff', '#c88cff'];
    for (let i = 0; i < 6; i++) {
        const a = H(i * 4.1) * 6.2832 + t * (0.18 + 0.1 * H(i * 2.3)) * (i % 2 ? -1 : 1);
        const x = 800 + 720 * Math.cos(a), y = 250 + 210 * Math.sin(a + i), pr = 1 + 0.15 * Math.sin(t * 3 + i * 1.7);
        px(cv, x, y, Math.round(56 * pr / 4) * 4, OC[i] + A2(50 * prog));
        px(cv, x, y, Math.round(40 * pr / 4) * 4, OC[i] + A2(110 * prog));
        px(cv, x, y, Math.round(24 * pr / 4) * 4, OC[i] + A2(255 * prog));
        px(cv, x, y, 8, '#ffffff' + A2(255 * prog));
    }
}

let carX = 0, lastT = 0;
function draw(cv, d, o) {
    const now0 = o.now || Date.now(), pp = o.strange ? portalStep(!!o.sport, now0) : 0;
    const BODY = o.batman ? BODY_BAT : o.strange ? mixAll(BODY_MYS, BODY_MYS_S, pp) : BODY_GREY;
    const pal = o.strange ? mixAll(PALETTES.mystic, PALETTES.mysticS, pp) : PALETTES[o.palette] || PALETTES.lime, now = now0;
    const us = o.us !== false, tF = !!o.tempF, red = o.redline || 7000;
    const rpm = isNum(d.rpm) ? d.rpm : 0, kmh = isNum(d.speed) ? d.speed : 0;
    const temp = (c) => (isNum(c) ? String(Math.round(tF ? c * 1.8 + 32 : c)) + '*' + (tF ? 'F' : 'C') : '--');
    const blink = Math.floor(now / 160) % 2 === 1;
    const shift = rpm >= red - 300 && blink;

    // the body: d-pad (shadow, cross), A / B, SELECT / START, speaker slots
    cv.clear(BODY.body);
    const [dx, dy, dl, dt, dr] = G.DPAD;
    [[6, BODY.shadow], [0, BODY.pad]].forEach(([s, c]) => {
        cv.roundRect(dx - dt / 2 + s, dy - dl / 2 + s, dt, dl, dr, c);
        cv.roundRect(dx - dl / 2 + s, dy - dt / 2 + s, dl, dt, dr, c);
    });
    [G.A, G.B].forEach(([x, y, r]) => { cv.circle(x + 4, y + 6, r, BODY.shadow); cv.circle(x, y, r, BODY.btnEdge); cv.circle(x, y, r - 4, BODY.btn); });
    cv.text('A', G.A[0] + 40, G.A[1] + 82, 30, BODY.label, { align: 'center', font: 'bold', literal: true });
    cv.text('B', G.B[0] + 36, G.B[1] + 78, 30, BODY.label, { align: 'center', font: 'bold', literal: true });
    G.PILLS.forEach(([x, y, w, h]) => { cv.roundRect(x - 2, y - 2, w + 4, h + 4, (h + 4) / 2, BODY.shadow); cv.roundRect(x, y, w, h, h / 2, BODY.pill); });
    cv.text('SELECT', G.PILLS[0][0] + 40, 498, 20, BODY.label, { align: 'center', font: 'bold', literal: true });
    cv.text('START', G.PILLS[1][0] + 40, 498, 20, BODY.label, { align: 'center', font: 'bold', literal: true });
    for (let i = 0; i < 6; i++) cv.line(1380 + i * 26, 500, 1412 + i * 26, 444, 7, BODY.pad);

    // the bezel, its power light (blinks at the shift point), the badge
    const [bx, by, bw, bh, br] = G.BEZEL;
    cv.roundRect(bx - 3, by - 3, bw + 6, bh + 6, br + 3, BODY.edge);
    cv.roundRect(bx, by, bw, bh, br, BODY.bezel);
    cv.circle(G.LED[0], G.LED[1], G.LED[2], shift ? BODY.ledOff : BODY.led);
    cv.text('POWER', G.LED[0], G.LED[1] + 40, 17, BODY.soft, { align: 'center', font: 'bold', literal: true });
    cv.text('GAME BOI', bx + 140, by + bh - 12, 26, BODY.white, { font: 'bold', literal: true });

    // the LCD with its ink frame
    const [lx, ly, lw, lh, lr] = G.LCD;
    cv.roundRect(lx - 5, ly - 5, lw + 10, lh + 10, lr + 4, pal[3]);
    cv.roundRect(lx, ly, lw, lh, lr, pal[0]);
    const p = painter(cv, lx + 14, ly + 10, G.U);
    const ink = pal[3];

    // vitals: rpm
    p.text('RPM', 0, 0, 1, ink);
    bar(p, 20, 0, 84, rpm / 8000, pal, shift, 7);
    const rs = String(Math.round(rpm / 10) * 10);
    p.text(rs, 128 - p.width(rs, 1), 0, 1, ink);
    // speed
    p.text(us ? 'MPH' : 'KMH', 0, 20, 1, ink);
    const sp = String(Math.round(us ? kmh * 0.621371 : kmh));
    p.text(sp, 90 - p.width(sp, 4), 12, 4, ink);
    // gear: P R N as sent, the gear number in manual (M), else D
    p.frame(96, 10, 33, 30, 1, ink);
    p.text('GEAR', 99, 12, 1, ink);
    const st = d.stage, g = d.gear;
    const gl = st === 'P' || st === 'R' || st === 'N' ? st : isNum(g) && g > 0 && d.program === 'M' ? String(g) : 'D';
    p.text(gl, 112 - Math.floor(p.width(gl, 2) / 2) + 1, 22, 2, ink);
    // oil, water, fuel (blinking when hot or low)
    const oil = d.oil, cool = d.coolant, fuel = isNum(o.fuel) ? Math.max(0, Math.min(1, o.fuel)) : null;
    const rows = [
        ['OIL', isNum(oil) ? (oil - 50) / 100 : 0, temp(oil), isNum(oil) && oil > 140 && blink],
        ['H2O', isNum(cool) ? (cool - 40) / 90 : 0, temp(cool), isNum(cool) && cool > 120 && blink],
        ['FUEL', fuel || 0, fuel === null ? '--' : Math.round(fuel * 100) + '%', fuel !== null && fuel < 0.15 && blink],
    ];
    rows.forEach(([l, f, v, hot], i) => {
        const y = 42 + i * 8;
        p.text(l, 0, y, 1, ink);
        bar(p, 26, y, 63, f, pal, hot, 6);
        p.text(v, 93, y, 1, ink);
    });
    // the road: the car drives along it, faster with the speed, and stops where it is
    const dtS = lastT ? Math.min(0.5, (now - lastT) / 1000) : 0;
    lastT = now;
    carX = (carX + Math.min(kmh, 250) * 0.35 * dtS) % 106;
    p.px(0, 76, 128, 1, ink);
    for (let x = 0; x + 6 <= 128; x += 10) p.px(x, 78, 6, 1, ink);
    p.bitmap(CAR, carX, 66, 1, ink);

    // the music player: the cluster's picture window
    const mx = 135, mw = 71;
    p.frame(mx, 0, mw, 80, 2, ink);
    const inX = mx + 3, inW = mw - 6;
    windowText(p, 'NOW PLAYING', inX, inW, 4, now, pal[2]);
    const mi = o.media;
    if (mi) {
        // the equaliser: 9 bars, dancing while it plays, resting low when paused
        for (let i = 0; i < 9; i++) {
            const lv = mi.playing ? 2 + Math.round(7 * Math.abs(Math.sin(now / 230 * (1 + i * 0.31) + i * 1.9))) : 1;
            for (let k = 0; k < lv; k++) p.px(inX + 6 + i * 6, 31 - k * 2, 4, 1, k > 5 ? ink : pal[2]);
        }
        windowText(p, mi.title, inX, inW, 37, now, ink);
        windowText(p, mi.artist || '', inX, inW, 46, now, pal[2]);
        // progress and time
        p.px(inX + 2, 56, inW - 4, 2, pal[1]);
        if (mi.frac !== null && mi.frac !== undefined) p.px(inX + 2, 56, Math.max(1, Math.round((inW - 4) * mi.frac)), 2, ink);
        const tl = mi.total ? mmss(mi.elapsed) + '/' + mmss(mi.total) : '';
        if (tl) windowText(p, tl, inX, inW, 61, now, ink);
        // previous, play / pause, next
        const cy = 71, cx = inX + Math.floor(inW / 2);
        if (mi.playing) { p.px(cx - 3, cy, 2, 7, ink); p.px(cx + 1, cy, 2, 7, ink); }
        else for (let r = 0; r < 7; r++) p.px(cx - 2, cy + r, Math.min(r, 6 - r) + 1, 1, ink);
        for (let r = 0; r < 5; r++) { const w = Math.min(r, 4 - r) + 1; p.px(cx - 13 - w, cy + 1 + r, w, 1, ink); p.px(cx - 9 - w, cy + 1 + r, w, 1, ink); p.px(cx + 9, cy + 1 + r, w, 1, ink); p.px(cx + 13, cy + 1 + r, w, 1, ink); }
    } else {
        p.bitmap(NOTE, inX + Math.floor(inW / 2) - 8, 20 + (Math.floor(now / 600) % 2), 2, pal[2]);
        windowText(p, 'NO MUSIC', inX, inW, 44, now, ink);
    }
    if (o.charizard) melt(cv, pal, !!o.sport, now);
    if (o.batman) batScene(cv, !!o.sport, now);
    if (o.strange) strangeScene(cv, pp, now);
    return { styleBtn: G.A, unitsBtn: G.B, designBtn: G.PILLS[0], startBtn: G.PILLS[1] };
}

module.exports = { draw, PALETTES, SW };
