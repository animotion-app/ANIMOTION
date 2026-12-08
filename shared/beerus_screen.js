'use strict';
/**
 * Beerus Space for the centre screen (Custom Screens): the Beerus Space cluster's look on the 1600 px canvas. The owner's
 * Beerus picture of the drive mode (the normal one in Comfort / Eco Pro, the purple one in Sport) with the two dial
 * planets painted in (art/bs-screen-y / -c, tools/bake_bs_art.py), and over it, drawn live:
 *   - the speed planet: its glowing segmented ring filling with the speed, the speed and its unit in the cartoon font,
 *   - the rev planet: its ring (amber, then red near the limit), the drive mode, the gear (D, the number in manual) and rpm,
 *   - a vitals panel (oil, water, fuel bars with their values) and a music player (NOW PLAYING, an equaliser that dances
 *     while the song plays, title, artist, progress, time, play / pause),
 *   - the moons going round the planets, twinkling stars and a shooting star now and then.
 * Numbers and labels in the owner's two-tone cartoon font (art/bs_c_*.json), blue in Comfort, purple in Sport. Each glyph
 * is a cached layer (record.js makeLayer: drawn once, then only placed), so a frame stays cheap; the picture is a pixel
 * image uploaded once per drive mode (record.js setImage).
 *
 * draw(cv, d, o): d = car.data(); o = { us, tempF, redline, media, fuel, sport, mode, now }. Returns the tap areas.
 */
const path = require('path');
const zlib = require('zlib');
const Rec = require('./kit/record');

const SW = 1600;
const PLANETS0 = { speed: [230, 265], rpm: [1370, 265] }, PR = 160;
const VITALS0 = [425, 118, 240, 296], MUSIC0 = [935, 118, 240, 296];
const PILL0 = [40, 478, 120, 26];
// the design moves down by DY (each frame) when the page reaches below the app's 520 px (the full-screen layout's spare
// room under it): the picture then fills the screen down to its bottom instead of leaving a black strip
let DY = 0, PLANETS = PLANETS0, VITALS = VITALS0, MUSIC = MUSIC0, PILL = PILL0;
// colours per look: the font's fill (top, bottom) and outline, the rings' lit and unlit segments, the panels' edge
const LOOK = {
    comfort: { f0: [255, 255, 255], f1: [160, 220, 255], line: [30, 110, 230], lit: '#6fd0ff', trk: '#22355a', edge: '#6fd0ff55', moon: ['#d2d7e1', '#5a5f6e'] },
    sport: { f0: [255, 245, 255], f1: [240, 160, 255], line: [150, 40, 220], lit: '#d77bff', trk: '#42225c', edge: '#d77bff55', moon: ['#d7b9eb', '#503764'] },
};
const AMBER = '#ffb020', RED = '#ff3b5c';
const isNum = (x) => typeof x === 'number' && isFinite(x);
const tri = (cv, p, c) => cv.quad([p[0], p[1], p[2], p[2]], c);

let art = null;
function openArt() {
    if (art !== null) return art;
    art = false;
    try { art = require('./kit/pack').open(path.join(__dirname, 'art')); } catch (e) { art = false; }
    return art;
}
function artJson(name) { const a = openArt(); return a ? a.json(name) : null; }

// the two pictures, made once each from brightness + half-size colour into RGBA and handed to the renderer
const pics = {};
function picture(look) {
    if (pics[look] !== undefined) return pics[look];
    pics[look] = null;
    const jy = artJson('bs-screen-y.json'), jc = artJson('bs-screen-c.json');
    if (!jy || !jc) return null;
    const Y = zlib.inflateSync(Buffer.from(jy.z, 'base64')), C = zlib.inflateSync(Buffer.from(jc.z, 'base64'));
    const i = look === 'sport' ? 1 : 0, w = 1600, h = 520, out = Buffer.alloc(w * h * 4);
    for (let y = 0; y < h; y++) {
        const yr = (i * h + y) * w, cr = (i * 260 + (y >> 1)) * 1600;
        for (let x = 0; x < w; x++) {
            const L = Y[yr + x], cb = C[cr + (x >> 1)] - 128, crr = C[cr + 800 + (x >> 1)] - 128, o = (y * w + x) * 4;
            const r = L + 1.402 * crr, g = L - 0.344136 * cb - 0.714136 * crr, b = L + 1.772 * cb;
            out[o] = r < 0 ? 0 : r > 255 ? 255 : r; out[o + 1] = g < 0 ? 0 : g > 255 ? 255 : g; out[o + 2] = b < 0 ? 0 : b > 255 ? 255 : b; out[o + 3] = 255;
        }
    }
    const id = look === 'sport' ? 0x62730002 : 0x62730001;
    Rec.setImage(id, w, h, out);
    pics[look] = id;
    return id;
}

// ---------------------------------------------------------------------------------------------- the cartoon font
const fonts = {};
function font(name) {
    if (fonts[name] !== undefined) return fonts[name];
    const j = artJson(name + '.json');
    fonts[name] = j && j.alpha && j.alpha2 ? { m: j, a1: Buffer.from(j.alpha, 'base64'), a2: Buffer.from(j.alpha2, 'base64'), layers: new Map() } : null;
    return fonts[name];
}
/** A glyph as a cached layer: its outline (the whole shape) in the outline colour, the fill over it fading top to bottom.
 *  Solid runs are one rect each; the soft edge pixels single rects at their own alpha. */
function glyphLayer(f, ch, look) {
    const key = ch + '|' + look;
    if (f.layers.has(key)) return f.layers.get(key);
    const g = f.m.glyphs[ch];
    if (!g || !g.w) { f.layers.set(key, null); return null; }
    const L = LOOK[look], W = f.m.width, H = g.h;
    const lay = Rec.makeLayer(g.w, H, (r) => {
        const runRows = (atlas, colOf) => {
            for (let y = 0; y < H; y++) {
                const row = (g.y + y) * W + g.x, c = colOf(y);
                let x = 0;
                while (x < g.w) {
                    const a = atlas[row + x];
                    if (a >= 250) {
                        let e = x;
                        while (e < g.w && atlas[row + e] >= 250) e++;
                        r.fillRect(x, y, e - x, 1, [c[0], c[1], c[2], 255]);
                        x = e;
                    } else {
                        if (a > 8) r.fillRect(x, y, 1, 1, [c[0], c[1], c[2], a]);
                        x++;
                    }
                }
            }
        };
        runRows(f.a1, () => L.line);
        runRows(f.a2, (y) => { const k = H > 1 ? y / (H - 1) : 0; return [0, 1, 2].map((i) => Math.round(L.f0[i] + (L.f1[i] - L.f0[i]) * k)); });
    });
    f.layers.set(key, lay);
    return lay;
}
function textWidth(f, s) { let w = 0; for (const ch of s) { const g = f.m.glyphs[ch]; if (g) w += g.advance; } return w; }
/** Draw s in cartoon font `name`, x at align ('left' | 'center' | 'right'), y = the cell's top. */
function cartoon(cv, name, s, x, y, align, look) {
    const f = font(name);
    if (!f) { cv.text(s, x, y + 10, 24, '#ffffff', { align, font: 'bold', literal: true }); return; }
    s = String(s);
    const w = textWidth(f, s);
    let pen = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x;
    for (const ch of s) {
        const g = f.m.glyphs[ch];
        if (!g) continue;
        const L = glyphLayer(f, ch, look);
        if (L) cv.blit(L, Math.round(pen + g.ox), Math.round(y));
        pen += g.advance;
    }
}
const cellH = (name) => { const f = font(name); return f ? f.m.cellHeight : 30; };

// ---------------------------------------------------------------------------------------------- drawing pieces
/** The segmented ring round a planet: 40 segments from 7:30 round to 4:30, lit up to frac. */
function ring(cv, cx, cy, frac, L, zones) {
    const n = 40, sweep = 270, seg = sweep / n;
    for (let i = 0; i < n; i++) {
        const a0 = -135 + i * seg, mid = (i + 0.5) / n, lit = mid <= frac;
        let c = lit ? L.lit : L.trk;
        if (lit && zones && mid >= zones[1]) c = RED; else if (lit && zones && mid >= zones[0]) c = AMBER;
        if (lit) cv.arc(cx, cy, PR + 9, PR + 25, a0 + 0.4, a0 + seg - 1.6, c.length === 7 ? c + '44' : c);
        cv.arc(cx, cy, PR + 12, PR + 22, a0 + 0.6, a0 + seg - 1.8, c);
    }
    if (zones) cv.arc(cx, cy, PR + 27, PR + 30, -135 + sweep * zones[1], 135, RED);
}
/** A moon on its orbit round (cx, cy): in front over the top half, hidden behind the planet underneath. */
function moon(cv, cx, cy, a, b, mr, period, dir, t, L) {
    const th = dir * 2 * Math.PI * t / period, mx = cx + a * Math.cos(th), my = cy - b * Math.sin(th);
    const behind = Math.sin(th) < 0, dist = Math.hypot(mx - cx, my - cy);
    if (behind && dist < PR + mr) return;
    // dark limb, lit face towards the top left (as the planets are lit), two soft craters
    cv.circle(mx, my, mr, L.moon[1]);
    cv.circle(mx - mr * 0.12, my - mr * 0.12, mr * 0.86, L.moon[0] + 'aa');
    cv.circle(mx - mr * 0.25, my - mr * 0.25, mr * 0.6, L.moon[0]);
    cv.circle(mx + mr * 0.1, my - mr * 0.35, mr * 0.16, L.moon[1] + '44');
    cv.circle(mx - mr * 0.38, my + mr * 0.1, mr * 0.12, L.moon[1] + '44');
}
// stars that twinkle (screen px), clear of the planets, the panels and Beerus
const STARS = [[60, 40], [420, 60], [600, 30], [690, 440], [880, 70], [1205, 52], [1240, 430], [1560, 40], [1580, 470], [470, 470], [30, 480], [1110, 470]];
function twinkles(cv, t, tint) {
    STARS.forEach(([x, y], i) => {
        const k = Math.pow(0.5 + 0.5 * Math.sin(t * (1.3 + (i % 5) * 0.37) + i * 2.1), 3);
        if (k < 0.05) return;
        const a = Math.round(k * 255).toString(16).padStart(2, '0'), s = 4 + (i % 3) * 3;
        y += DY;
        cv.fillRect(x - s * 2, y - 0.75, s * 4, 1.5, tint + a);
        cv.fillRect(x - 0.75, y - s * 2, 1.5, s * 4, tint + a);
        cv.circle(x, y, 1.8 + k * 1.5, '#ffffff' + a);
    });
}
/** A shooting star across the top every 9 s (1.3 s on screen), its tail fading behind. */
function shootingStar(cv, t, tint) {
    const ph = (t % 9) / 9;
    if (ph > 0.15) return;
    const k = ph / 0.15, ax = 1500, ay = 30 + DY, bx = 1020, by = 110 + DY;
    const hx = ax + (bx - ax) * k, hy = ay + (by - ay) * k, fade = Math.min(1, k / 0.1) * Math.min(1, (1 - k) / 0.25);
    const dx = (ax - bx) / Math.hypot(ax - bx, ay - by), dy = (ay - by) / Math.hypot(ax - bx, ay - by);
    for (let i = 0; i < 8; i++) {
        const a = Math.round(fade * 255 * (1 - i / 8)).toString(16).padStart(2, '0');
        cv.line(hx + dx * i * 16, hy + dy * i * 16, hx + dx * (i + 1) * 16, hy + dy * (i + 1) * 16, 3 - i * 0.3, tint + a);
    }
    cv.circle(hx, hy, 3, '#ffffff' + Math.round(fade * 255).toString(16).padStart(2, '0'));
}
function panel(cv, b, L) {
    cv.roundRect(b[0] - 2, b[1] - 2, b[2] + 4, b[3] + 4, 20, L.edge);
    cv.roundRect(b[0], b[1], b[2], b[3], 18, '#070a1cd0');
}
function bar(cv, x, y, w, frac, L, hot) {
    const n = 10, slot = (w + 4) / n;
    for (let i = 0; i < n; i++) {
        const lit = (i + 0.5) / n <= frac;
        cv.roundRect(x + i * slot, y, slot - 4, 14, 3, lit ? (hot ? RED : L.lit) : L.trk);
    }
}
function fit(cv, s, size, maxW, fontName) {
    s = String(s || '');
    if (cv.textWidth(s, size, { font: fontName, literal: true }) <= maxW) return s;
    while (s.length > 1 && cv.textWidth(s + '...', size, { font: fontName, literal: true }) > maxW) s = s.slice(0, -1);
    return s.replace(/\s+$/, '') + '...';
}
const mmss = (s) => (isNum(s) && s >= 0 ? Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0') : '-:--');

// ---------------------------------------------------------------------------------------------- the frame
function draw(cv, d, o) {
    const now = o.now || Date.now(), t = now / 1000, look = o.sport ? 'sport' : 'comfort', L = LOOK[look];
    const tint = o.sport ? '#ebaaff' : '#aad7ff';
    const us = o.us !== false, tF = !!o.tempF, red = o.redline || 7000;
    const rpm = isNum(d.rpm) ? d.rpm : 0, kmh = isNum(d.speed) ? d.speed : 0;
    const blink = Math.floor(now / 400) % 2 === 1;

    const bottom = Math.max(520, o.bottom || 520);
    DY = Math.min(64, bottom - 520);
    PLANETS = { speed: [PLANETS0.speed[0], PLANETS0.speed[1] + DY], rpm: [PLANETS0.rpm[0], PLANETS0.rpm[1] + DY] };
    VITALS = [VITALS0[0], VITALS0[1] + DY, VITALS0[2], VITALS0[3]]; MUSIC = [MUSIC0[0], MUSIC0[1] + DY, MUSIC0[2], MUSIC0[3]];
    PILL = [PILL0[0], PILL0[1] + DY, PILL0[2], PILL0[3]];
    const pic = picture(look);
    cv.clear(o.sport ? '#12061e' : '#050a1a');
    if (pic) {
        // stretched to the page's whole height underneath (only its starry top and its bottom edge show), the picture
        // itself over it, moved down by DY
        if (DY > 0) cv.image(pic, 0, 0, SW, bottom);
        cv.image(pic, 0, DY, SW, 520);
    }
    twinkles(cv, t, tint);
    shootingStar(cv, t, tint);

    // the speed planet
    const [sx, sy] = PLANETS.speed, spd = us ? kmh * 0.621371 : kmh;
    moon(cv, sx, sy, 205, 125, 15, 34, -1, t, L);
    ring(cv, sx, sy, Math.min(1, spd / (us ? 200 : 320)), L, null);
    cartoon(cv, 'bs_c_speed', String(Math.round(spd)), sx, sy - 14 - cellH('bs_c_speed') / 2, 'center', look);
    cartoon(cv, 'bs_c_label', us ? 'MPH' : 'KM/H', sx, sy + 62, 'center', look);

    // the rev planet: drive mode, gear, rpm
    const [rx, ry] = PLANETS.rpm;
    moon(cv, rx, ry, 205, 130, 19, 26, 1, t, L);
    ring(cv, rx, ry, Math.min(1, rpm / 8000), L, [(red - 500) / 8000, red / 8000]);
    cartoon(cv, 'bs_c_label', String(o.mode || (o.sport ? 'SPORT' : 'COMFORT')).toUpperCase().replace(/_/g, ' '), rx, ry - 112, 'center', look);
    const st = d.stage, g = d.gear;
    const gl = st === 'P' || st === 'R' || st === 'N' ? st : isNum(g) && g > 0 && (d.program === 'M' || o.plus) ? String(g) : 'D';
    cartoon(cv, 'bs_c_gear', gl, rx, ry - 20 - cellH('bs_c_gear') / 2, 'center', rpm >= red - 300 && blink ? 'sport' : look);
    cartoon(cv, 'bs_c_rpm', String(Math.round(rpm / 50) * 50), rx + 6, ry + 62, 'right', look);
    cartoon(cv, 'bs_c_label', 'RPM', rx + 16, ry + 70, 'left', look);

    // vitals: oil, water, fuel
    panel(cv, VITALS, L);
    const temp = (c) => (isNum(c) ? String(Math.round(tF ? c * 1.8 + 32 : c)) + '°' + (tF ? 'F' : 'C') : '-');
    const fuel = isNum(o.fuel) ? Math.max(0, Math.min(1, o.fuel)) : null;
    const rows = [
        ['OIL', isNum(d.oil) ? (d.oil - 50) / 100 : 0, temp(d.oil), isNum(d.oil) && d.oil > 140 && blink],
        ['WATER', isNum(d.coolant) ? (d.coolant - 40) / 90 : 0, temp(d.coolant), isNum(d.coolant) && d.coolant > 120 && blink],
        ['FUEL', fuel || 0, fuel === null ? '-' : Math.round(fuel * 100) + '%', fuel !== null && fuel < 0.15 && blink],
    ];
    const [vx, vy, vw] = VITALS;
    rows.forEach(([lab, f, val, hot], i) => {
        const y = vy + 22 + i * 92;
        cartoon(cv, 'bs_c_label', lab, vx + 20, y, 'left', look);
        cartoon(cv, 'bs_c_val', val, vx + vw - 18, y, 'right', look);
        bar(cv, vx + 20, y + 42, vw - 40, Math.max(0, Math.min(1, f)), L, hot);
    });

    // the music player
    panel(cv, MUSIC, L);
    const [mx, my, mw] = MUSIC, mc = mx + mw / 2;
    cartoon(cv, 'bs_c_label', 'NOW PLAYING', mc, my + 16, 'center', look);
    const mi = o.media;
    if (mi) {
        for (let i = 0; i < 11; i++) {
            const lv = mi.playing ? 0.25 + 0.75 * Math.abs(Math.sin(t * (2.2 + i * 0.37) + i * 1.9)) : 0.12;
            const h = Math.round(56 * lv);
            cv.roundRect(mx + 30 + i * 17, my + 118 - h, 11, h, 3, i % 2 ? L.lit : tint);
        }
        cv.text(fit(cv, mi.title, 24, mw - 30, 'bold'), mc, my + 156, 24, '#ffffff', { align: 'center', font: 'bold', literal: true });
        cv.text(fit(cv, mi.artist || '', 20, mw - 30, 'label'), mc, my + 186, 20, tint, { align: 'center', font: 'label', literal: true });
        cv.roundRect(mx + 22, my + 212, mw - 44, 8, 4, L.trk);
        if (isNum(mi.frac)) cv.roundRect(mx + 22, my + 212, Math.max(8, (mw - 44) * Math.max(0, Math.min(1, mi.frac))), 8, 4, L.lit);
        if (mi.total) cv.text(mmss(mi.elapsed) + ' / ' + mmss(mi.total), mc, my + 244, 18, '#ffffffcc', { align: 'center', font: 'label', literal: true });
        // previous, play / pause, next
        const cy = my + 272;
        if (mi.playing) { cv.roundRect(mc - 10, cy - 11, 7, 22, 2, '#ffffff'); cv.roundRect(mc + 3, cy - 11, 7, 22, 2, '#ffffff'); }
        else tri(cv, [[mc - 8, cy - 12], [mc - 8, cy + 12], [mc + 12, cy]], '#ffffff');
        [-1, 1].forEach((s) => {
            const x = mc + s * 52;
            tri(cv, [[x + s * 2, cy - 9], [x + s * 2, cy + 9], [x + s * 14, cy]], tint);
            tri(cv, [[x - s * 12, cy - 9], [x - s * 12, cy + 9], [x, cy]], tint);
        });
    } else {
        cv.circle(mc - 10, my + 128, 14, tint); cv.fillRect(mc + 1, my + 66, 6, 62, tint); cv.fillRect(mc + 1, my + 66, 26, 8, tint);
        cartoon(cv, 'bs_c_label', 'NO MUSIC', mc, my + 170, 'center', look);
    }

    // DESIGN: the pill under the screen steps to the next design
    cv.roundRect(PILL[0], PILL[1], PILL[2], PILL[3], PILL[3] / 2, L.edge);
    cv.text('DESIGN', PILL[0] + PILL[2] / 2, PILL[1] + 19, 16, '#ffffff', { align: 'center', font: 'bold', literal: true });
    // the HMI's back arrow column (the page's left 12 px in the full-screen layout) kept black from top to bottom
    if (o.place) {
        cv.fillRect(0, 0, 12, bottom, '#000000');
    }
    return { styleBtn: [-100, -100, 1], unitsBtn: [sx, sy, 140], designBtn: PILL, startBtn: PILL };
}

module.exports = { draw, SW };
