'use strict';
/**
 * Pocket Dash: a retro handheld-style dashboard for the centre screen. A small four-shade LCD in a slate body, drawn
 * entirely in blocky "pixels" from our own 5x7 letters and sprites: rpm bar, speed, gear, oil and water temperatures,
 * a scrolling road with a little car, and a blinking mascot. Original artwork: no console maker's design, logos or
 * characters. draw(cv, d, o): d = car.data(); o = { palette, us, tempF, redline, bottom, now }.
 */
const SW = 1600;                                   // the canvas the app draws on (width)
const LCD = { x: 400, y: 54, w: 800, h: 392 };     // the LCD, bezel included
const U = 4;                                       // px per LCD pixel (inner 190 x 100 LCD pixels)

// four shades, lightest to darkest
const PALETTES = {
    green: ['#b9d46f', '#8fb04a', '#4d6c2d', '#1d3017'],
    amber: ['#f4c872', '#da9b3b', '#8b5a1d', '#2e1b0a'],
    ice:   ['#c8e6f2', '#8dc0d8', '#3e7392', '#102a3b'],
    mono:  ['#d3d6cd', '#a4a89f', '#5a5e57', '#1b1e1a'],
    lime:  ['#c6e83a', '#a2c81e', '#587010', '#1c2a06'],
};
const BODY = { body: '#d6d5d0', bodyHi: '#e3e2de', low: '#c8c7c1', bezel: '#1f2a30', btnA: '#2fa7a0', btnB: '#e8a13c', pad: '#2a3338', text: '#5d6266' };

const G = {
    '0': '01110 10001 10011 10101 11001 10001 01110', '1': '00100 01100 00100 00100 00100 00100 01110',
    '2': '01110 10001 00001 00010 00100 01000 11111', '3': '11110 00001 00001 01110 00001 00001 11110',
    '4': '00010 00110 01010 10010 11111 00010 00010', '5': '11111 10000 11110 00001 00001 10001 01110',
    '6': '00110 01000 10000 11110 10001 10001 01110', '7': '11111 00001 00010 00100 01000 01000 01000',
    '8': '01110 10001 10001 01110 10001 10001 01110', '9': '01110 10001 10001 01111 00001 00010 01100',
    A: '01110 10001 10001 11111 10001 10001 10001', C: '01110 10001 10000 10000 10000 10001 01110',
    D: '11110 10001 10001 10001 10001 10001 11110', E: '11111 10000 10000 11110 10000 10000 11111',
    F: '11111 10000 10000 11110 10000 10000 10000', G: '01110 10001 10000 10111 10001 10001 01111',
    H: '10001 10001 10001 11111 10001 10001 10001', I: '01110 00100 00100 00100 00100 00100 01110',
    K: '10001 10010 10100 11000 10100 10010 10001', L: '10000 10000 10000 10000 10000 10000 11111',
    M: '10001 11011 10101 10101 10001 10001 10001', N: '10001 11001 10101 10011 10001 10001 10001',
    O: '01110 10001 10001 10001 10001 10001 01110', P: '11110 10001 10001 11110 10000 10000 10000',
    R: '11110 10001 10001 11110 10100 10010 10001', S: '01111 10000 10000 01110 00001 00001 11110',
    T: '11111 00100 00100 00100 00100 00100 00100', '*': '01100 10010 10010 01100 00000 00000 00000',
    '-': '00000 00000 00000 11111 00000 00000 00000', '.': '00000 00000 00000 00000 00000 01100 01100',
    B: '11110 10001 10001 11110 10001 10001 11110', J: '00111 00010 00010 00010 00010 10010 01100',
    Q: '01110 10001 10001 10001 10101 10010 01101', U: '10001 10001 10001 10001 10001 10001 01110',
    V: '10001 10001 10001 10001 10001 01010 00100', W: '10001 10001 10001 10101 10101 11011 10001',
    X: '10001 10001 01010 00100 01010 10001 10001', Y: '10001 10001 01010 00100 00100 00100 00100',
    Z: '11111 00001 00010 00100 01000 10000 11111', '%': '11001 11010 00010 00100 01000 01011 10011',
    ':': '00000 01100 01100 00000 01100 01100 00000', "'": '00100 00100 01000 00000 00000 00000 00000',
    '/': '00001 00010 00010 00100 01000 01000 10000', '&': '01100 10010 10100 01000 10101 10010 01101',
    ',': '00000 00000 00000 00000 01100 00100 01000', '!': '00100 00100 00100 00100 00100 00000 00100',
    '?': '01110 10001 00001 00110 00100 00000 00100', '(': '00010 00100 01000 01000 01000 00100 00010',
    ')': '01000 00100 00010 00010 00010 00100 01000', '+': '00000 00100 00100 11111 00100 00100 00000',
    ' ': '00000 00000 00000 00000 00000 00000 00000',
};
const GLYPH = {};
Object.keys(G).forEach((k) => { GLYPH[k] = G[k].split(' '); });

// the mascot: an original round critter with ears (12 x 12), awake and blinking
const CRITTER = [
    '..XX....XX..', '.XXXX..XXXX.', '.XXXXXXXXXX.', 'XXXXXXXXXXXX', 'XX.XXXXXX.XX', 'XX.XXXXXX.XX',
    'XXXXXXXXXXXX', 'XXXXXXXXXXXX', '.XXX.XX.XXX.', '.XXXXXXXXXX.', '..XXXXXXXX..', '...XX..XX...',
];
const CAR = ['....XXXXXX....', '..XXXXXXXXXX..', 'XXXXXXXXXXXXXX', 'XXXXXXXXXXXXXX', '.XX..XXXX..XX.', '.XX........XX.'];

const isNum = (x) => typeof x === 'number' && isFinite(x);

// the driver's own mascot picture (tools/bake_mascot.py -> art/mascot.json), drawn in the LCD's four shades; none: the built-in critter
let mascot, mascotRuns = {};
function loadMascot() {
    if (mascot !== undefined) return mascot;
    mascot = null;
    try {
        const zlib = require('zlib'), path = require('path');
        const j = require('./kit/pack').open(path.join(__dirname, 'art')).json('mascot.json');
        if (j && j.z) { const buf = zlib.inflateSync(Buffer.from(j.z, 'base64')); if (buf.length === j.w * j.h * 4) mascot = { w: j.w, h: j.h, rgba: buf }; }
    } catch (e) { mascot = null; }
    return mascot;
}
/** The picture as horizontal runs [x, y, length, shade] for a palette: white / see-through parts are left out (the LCD shows). */
function mascotRunsFor(pal) {
    const m = loadMascot();
    if (!m) return null;
    if (mascotRuns[pal[0]]) return mascotRuns[pal[0]];
    const runs = [];
    for (let y = 0; y < m.h; y++) {
        let start = -1, cur = -1;
        const flush = (x) => { if (start >= 0) runs.push([start, y, x - start, cur]); start = -1; };
        for (let x = 0; x <= m.w; x++) {
            let sh = -1;
            if (x < m.w) {
                const i = (y * m.w + x) * 4, a = m.rgba[i + 3] / 255, lum = (0.299 * m.rgba[i] + 0.587 * m.rgba[i + 1] + 0.114 * m.rgba[i + 2]) / 255;
                if (a >= 0.5 && lum < 0.82) sh = lum < 0.28 ? 3 : lum < 0.52 ? 2 : 1;
            }
            if (sh !== cur) { flush(x); if (sh >= 0) start = x; cur = sh; }
        }
    }
    mascotRuns[pal[0]] = runs;
    return runs;
}

/** Everything below draws in LCD pixels (1 unit = U screen px) inside the LCD's inner area. */
function lcdPainter(cv, ox, oy) {
    const px = (x, y, w, h, c) => cv.fillRect(ox + Math.round(x) * U, oy + Math.round(y) * U, Math.round(w) * U, Math.round(h) * U, c);
    const text = (s, x, y, sc, c) => {
        let cx = x;
        String(s).toUpperCase().split('').forEach((ch) => {
            const g = GLYPH[ch] || GLYPH[' '];
            for (let r = 0; r < 7; r++) for (let q = 0; q < 5; q++) if (g[r][q] === '1') px(cx + q * sc, y + r * sc, sc, sc, c);
            cx += 6 * sc;
        });
        return cx - x - sc;
    };
    const width = (s, sc) => Math.max(0, String(s).length * 6 * sc - sc);
    const bitmap = (rows, x, y, sc, c, flip) => rows.forEach((row, r) => row.split('').forEach((ch, q) => { if (ch === 'X') px(x + (flip ? row.length - 1 - q : q) * sc, y + r * sc, sc, sc, c); }));
    return { px, text, width, bitmap };
}

/** A song's text for the LCD font: accents dropped, plain punctuation, upper case, the rest left out. */
function mediaText(v) {
    let t = String(v === undefined || v === null ? '' : v);
    try { t = t.normalize('NFD'); } catch (e) { /* no ICU */ }
    return t.replace(/[̀-ͯ]/g, '').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-')
        .replace(/[^\x20-\x7e]/g, '').replace(/\s+/g, ' ').trim().toUpperCase();
}
const MEDIA_TYPES = { 1: 'ARTIST', 2: 'ALBUM', 3: 'TITLE' };
/** The head unit's now playing (HmiMediaState playerMetadata / trackProgress, front screen); same reading as the Vector cluster's music panel. */
class Media {
    constructor() { this.title = ''; this.artist = ''; this.elapsed = 0; this.total = 0; this.moved = 0; this.at = 0; }
    feed(kind, v) {
        if (!v || typeof v !== 'object') return;
        if (v.sink !== undefined && v.sink !== 0 && v.sink !== 'FRONT') return;
        if (kind === 'meta') {
            const type = (t) => MEDIA_TYPES[t] || String(t || '').toUpperCase();
            const lines = [[mediaText(v.firstLineText), type(v.firstLineType)], [mediaText(v.secondLineText), type(v.secondLineType)]];
            let title = '', artist = '';
            lines.forEach(([t, k]) => { if (!t) return; if (k === 'TITLE' && !title) title = t; else if (k === 'ARTIST' && !artist) artist = t; });
            if (!title) title = (lines.find(([t, k]) => t && k !== 'ARTIST' && t !== artist) || [''])[0];
            if (!artist) artist = (lines.find(([t]) => t && t !== title) || [''])[0];
            if (!title && v.threeRowText) {
                const rows = String(v.threeRowText).split(/[\r\n]+/).map(mediaText).filter(Boolean);
                title = rows[0] || ''; artist = rows[1] || '';
            }
            if (title !== this.title || artist !== this.artist) { this.elapsed = 0; this.total = 0; this.moved = 0; }
            this.title = title; this.artist = artist;
        } else {
            const e = Number(v.elapsed), t = Number(v.total);
            if (!isFinite(e) || !isFinite(t) || v.hasProgress === false) { this.total = 0; return; }
            const k = t > 10800 ? 1000 : 1;                      // a big total is milliseconds
            if (e / k !== this.elapsed) this.moved = Date.now();
            this.elapsed = e / k; this.total = t / k; this.at = Date.now();
        }
    }
    /** { title, artist, playing, frac (0..1 or null), elapsed, total (s; 0 unknown) } for now; null with nothing to show. */
    now(t) {
        if (!this.title) return null;
        const live = this.total > 0 && this.at && t - this.at < 5000;
        const playing = !this.total ? true : t - this.moved < 2500;
        const el = live ? this.elapsed + (playing ? (t - this.at) / 1000 : 0) : null;
        return { title: this.title, artist: this.artist, playing, frac: el === null ? null : Math.max(0, Math.min(1, el / this.total)), elapsed: el, total: live ? this.total : 0 };
    }
}

/** The pixel-art record: a ring-grooved disc with a light sheen and a label with a spot, both turning with `rot` (radians). */
function drawDisc(p, cx, cy, R, rot, pal) {
    for (let y = Math.floor(cy - R); y <= Math.ceil(cy + R); y++) {
        for (let x = Math.floor(cx - R); x <= Math.ceil(cx + R); x++) {
            const dx = x + 0.5 - cx, dy = y + 0.5 - cy, r = Math.sqrt(dx * dx + dy * dy);
            if (r > R) continue;
            let sh;
            if (r > R - 1.1) sh = 3;                                        // the edge
            else if (r > 4.6) {
                const a = Math.atan2(dy, dx) - rot, m = ((a % Math.PI) + Math.PI) % Math.PI;   // two light bands opposite each other
                const band = m < 0.55;
                sh = band ? (Math.floor(r) % 3 === 0 ? 2 : 1) : (Math.floor(r) % 4 === 0 ? 2 : 3);
            } else if (r > 4.0) sh = 3;                                     // the label's rim
            else {
                sh = 1;                                                     // the label
                const sx = Math.cos(rot + 0.8) * 2.5, sy = Math.sin(rot + 0.8) * 2.5;
                if ((dx - sx) * (dx - sx) + (dy - sy) * (dy - sy) < 1.0) sh = 3;   // a spot on it: shows the turning
                if (r < 1.0) sh = 0;                                        // the spindle hole
            }
            p.px(x, y, 1, 1, pal[sh]);
        }
    }
}
/** Text in a window: only the part inside [x0, x0 + w) is drawn; longer than the window it scrolls (the gap lets it wrap), shorter it is centred. */
function windowText(p, s, x0, w, y, now, pal, shade) {
    const wid = p.width(s, 1);
    if (wid <= w) { p.text(s, x0 + Math.floor((w - wid) / 2), y, 1, pal[shade]); return; }
    const loop = wid + 12, off = Math.floor(now / 130) % loop;
    [-off, loop - off].forEach((o) => {
        String(s).split('').forEach((ch, i) => {
            const g = GLYPH[ch] || GLYPH[' '], gx = x0 + o + i * 6;
            if (gx + 5 <= x0 || gx >= x0 + w) return;
            for (let rr = 0; rr < 7; rr++) for (let q = 0; q < 5; q++) if (g[rr][q] === '1' && gx + q >= x0 && gx + q < x0 + w) p.px(gx + q, y + rr, 1, 1, pal[shade]);
        });
    });
}

/** A horizontal bar of 3-wide segments: n of total lit; those from `hot` on draw in the darkest shade. */
function segBar(p, x, y, w, frac, shades, hotFrom) {
    const n = Math.floor(w / 3);
    const lit = Math.round(Math.max(0, Math.min(1, frac)) * n);
    for (let i = 0; i < n; i++) {
        const on = i < lit, hot = hotFrom !== undefined && i / n >= hotFrom;
        p.px(x + i * 3, y, 2, 5, on ? (hot ? shades[3] : shades[2]) : shades[1]);
    }
}

function draw(cv, d, o) {
    const pal = PALETTES[o.palette] || PALETTES.green, now = o.now || Date.now(), bottom = o.bottom || 500;
    // the body
    cv.clear(BODY.body);
    cv.gradientRect(0, 0, SW, bottom, [[0, BODY.bodyHi], [0.5, BODY.body], [1, BODY.low]]);
    cv.roundRect(LCD.x - 18, LCD.y - 14, LCD.w + 36, LCD.h + 28, 26, BODY.bezel);
    cv.roundRect(LCD.x, LCD.y, LCD.w, LCD.h, 8, pal[0]);
    const ox = LCD.x + 20, oy = LCD.y + 10;
    const p = lcdPainter(cv, ox, oy);

    const us = o.us !== false;
    const rpm = isNum(d.rpm) ? d.rpm : 0, kmh = isNum(d.speed) ? d.speed : 0;
    const spd = Math.round(us ? kmh * 0.621371 : kmh);
    const cool = isNum(d.coolant) ? d.coolant : null, oil = isNum(d.oil) ? d.oil : null;
    const red = o.redline || 7000;
    const tF = o.tempF === undefined ? us : !!o.tempF;
    const temp = (c) => (c === null ? '--' : String(Math.round(tF ? c * 1.8 + 32 : c)));

    // rpm
    p.text('RPM', 3, 3, 1, pal[3]);
    segBar(p, 24, 3, 126, rpm / 8000, pal, red / 8000);
    p.text(String(Math.round(rpm / 10) * 10), 186 - p.width(String(Math.round(rpm / 10) * 10), 1), 3, 1, pal[3]);

    // speed
    p.text(us ? 'MPH' : 'KMH', 3, 18, 1, pal[3]);
    const sp = String(spd);
    p.text(sp, 108 - p.width(sp, 3), 14, 3, pal[3]);

    // gear
    p.px(118, 14, 32, 1, pal[3]); p.px(118, 46, 32, 1, pal[3]); p.px(118, 14, 1, 33, pal[3]); p.px(149, 14, 1, 33, pal[3]);
    p.text('GEAR', 122, 17, 1, pal[3]);
    const st = d.stage, g = d.gear;
    const gl = st === 'P' || st === 'R' || st === 'N' ? st : isNum(g) && g > 0 ? String(g) : 'D';
    p.text(gl, 134 - Math.floor(p.width(gl, 3) / 2) + 2, 26, 3, pal[3]);

    // mascot window
    p.px(156, 14, 31, 2, pal[3]); p.px(156, 62, 31, 2, pal[3]); p.px(156, 14, 2, 50, pal[3]); p.px(185, 14, 2, 50, pal[3]);
    const blink = now % 3200 < 160, bob = Math.floor(now / 400) % 2;
    const crit = CRITTER.slice();
    if (blink) { crit[4] = 'XXXXXXXXXXXX'; crit[5] = 'XXXXXXXXXXXX'; }
    const disc = o.design === 'disc';
    const mr = disc ? null : mascotRunsFor(pal);
    if (disc) {
        const mi = o.media || null;
        const rot = mi && mi.playing ? (now / 1000) * 2.4 : 0.6;
        drawDisc(p, 171.5, 29, 12.4, rot, pal);
        if (mi) {
            windowText(p, mi.title, 158, 27, 44, now, pal, 3);
            windowText(p, mi.artist || '', 158, 27, 52, now, pal, 2);
            if (mi.frac !== null) { p.px(158, 60, 27, 1, pal[1]); p.px(158, 60, Math.max(1, Math.round(27 * mi.frac)), 1, pal[3]); }
        } else {
            windowText(p, 'NO MUSIC', 158, 27, 46, now, pal, 2);
        }
    } else if (mr) {
        // the driver's picture, 2 screen px per picture pixel, centred in the window (a pixel of an LCD pixel is U screen px)
        const m = loadMascot(), wx = ox + 158 * U, wy = oy + 16 * U, ww = 27 * U, wh = 46 * U, s2 = 2;
        const x0 = wx + Math.round((ww - m.w * s2) / 2), y0 = wy + Math.round((wh - m.h * s2) / 2) + bob * 2;
        mr.forEach((q) => cv.fillRect(x0 + q[0] * s2, y0 + q[1] * s2, q[2] * s2, s2, pal[q[3]]));
    } else {
        p.bitmap(crit, 161, 24 + bob * 2, 2, pal[3]);
        p.text(kmh < 3 ? 'ZZ' : rpm > red - 300 ? '!!' : 'GO', 161, 52, 1, pal[3]);
    }

    // oil and water
    p.text('OIL', 3, 50, 1, pal[3]);
    segBar(p, 24, 50, 86, oil === null ? 0 : (oil - 60) / 80, pal, 0.85);
    p.text(temp(oil) + '*' + (tF ? 'F' : 'C'), 113, 50, 1, pal[3]);
    if (disc) {
        const fu = isNum(o.fuel) ? Math.max(0, Math.min(1, o.fuel)) : null;
        p.text('FUEL', 3, 59, 1, pal[3]);
        // fuel: a bar that runs out on the left, the last quarter in the dark shade
        const n = Math.floor(72 / 3), lit = fu === null ? 0 : Math.round(fu * n);
        for (let i = 0; i < n; i++) p.px(29 + i * 3, 59, 2, 5, i < lit ? (i < n * 0.2 ? pal[3] : pal[2]) : pal[1]);
        p.text(fu === null ? '--' : Math.round(fu * 100) + '%', 113, 59, 1, pal[3]);
    } else {
        p.text('H2O', 3, 59, 1, pal[3]);
        segBar(p, 24, 59, 86, cool === null ? 0 : (cool - 60) / 80, pal, 0.85);
        p.text(temp(cool) + '*' + (tF ? 'F' : 'C'), 113, 59, 1, pal[3]);
    }

    // the road: a dashed line scrolling with the speed, the car bobbing with the engine
    const off = Math.floor((now / 1000) * Math.min(kmh, 200) * 0.45) % 12;
    p.px(3, 84, 150, 1, pal[3]);
    for (let x = -12; x < 150; x += 12) { const dx = x - off + 12; if (dx >= 3 && dx + 6 <= 153) p.px(dx, 87, 6, 1, pal[2]); }
    p.bitmap(CAR, 12, 77 + (rpm > 1200 && Math.floor(now / 90) % 2 ? 1 : 0), 1, pal[3]);
    p.text(disc ? 'DISC DASH' : 'POCKET DASH', 3, 69, 1, pal[2]);

    // the body: a d-pad and two round buttons (the buttons work)
    const mid = LCD.y + LCD.h / 2;
    cv.roundRect(150, mid - 24, 150, 48, 10, BODY.pad); cv.roundRect(201, mid - 75, 48, 150, 10, BODY.pad);
    cv.roundRect(206, mid - 6, 38, 12, 4, '#0c1217');
    cv.circle(1330, mid, 46, BODY.btnB); cv.circle(1450, mid, 46, BODY.btnA);
    cv.text('UNITS', 1330, mid + 84, 18, BODY.text, { align: 'center', font: 'bold', literal: true });
    cv.text('STYLE', 1450, mid + 84, 18, BODY.text, { align: 'center', font: 'bold', literal: true });
    // a small pill under the screen switches the design
    cv.roundRect(740, LCD.y + LCD.h + 26, 120, 26, 13, BODY.pad);
    cv.text('DESIGN', 800, LCD.y + LCD.h + 62 + 12, 16, BODY.text, { align: 'center', font: 'bold', literal: true });
    return { unitsBtn: [1330, mid, 46], styleBtn: [1450, mid, 46], designBtn: [740, LCD.y + LCD.h + 26, 120, 26] };
}

module.exports = { draw, PALETTES, SW, Media, mediaText, GLYPH };
