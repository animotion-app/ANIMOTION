'use strict';
/**
 * Joker for the centre screen (Dec 12 2026; the Joker cluster's, files dark): the cluster's look on the 1600 px canvas.
 * The cluster's own picture with its two helicopters, their beams and the pools of light (art/dark-screen-comfort-*,
 * -sport-* with the searchlights' red-magenta gel in Sport, tools/bake_dark_art.py: the panel at 1600 wide), and over it,
 * drawn live:
 *   - the left pool: the speed stencilled into the light, its unit, its ring of light (0..200 mph), the fuel strip and %,
 *   - the right pool: the rpm, the gear (D, the number in Sport or manual), the drive mode, the rev ring (amber 500 under
 *     the redline, red from it), the oil strip and its temperature,
 *   - a music player over the river on the right, in the Joker colours (purple glass, green lights),
 *   - red aircraft lights blinking on the rooftops (as on the cluster).
 * Numbers and words in the font traced from the owner's font sheet (art/dm_c_*.json), dark like the shadow a stencil throws
 * into the light, each glyph a cached layer (record.js makeLayer); the pictures are pixel images uploaded once (record.js
 * setImage).
 *
 * draw(cv, d, o): d = car.data(); o = { us, tempF, redline, media, fuel, sport, plus, mode, now, bottom, place }.
 * Returns the tap areas.
 */
const path = require('path');
const zlib = require('zlib');
const Rec = require('./kit/record');
const { POOL, RING, BEACONS, BAR, SPOT } = require('./darkdash').layout;

const SW = 1600;
const K = 1600 / 1920, Y0 = 40;                  // cluster panel px -> screen px: x * K, y * K - Y0 (+ DY)
const INK = '#0e1022', GREENL = '#91f0cb', PINKL = '#cea7ff', AMBER = '#e9cd9b', RED = '#ff7882';
const JGREEN = '#39ff78', JPURPLE = '#b246ff', GLASS = '#14081fe6';
// the music player over the river on the right; the DESIGN pill under the man
const MUSIC0 = [1262, 168, 276, 248], PILL0 = [740, 484, 120, 26];
let DY = 0;
const isNum = (x) => typeof x === 'number' && isFinite(x);
const hex2 = (k) => Math.round(Math.max(0, Math.min(1, k)) * 255).toString(16).padStart(2, '0');
const tri = (cv, p, c) => cv.quad([p[0], p[1], p[2], p[2]], c);
const X = (x) => x * K, Y = (y) => y * K - Y0 + DY;

let art = null;
function artJson(name) {
    if (art === null) { try { art = require('./kit/pack').open(path.join(__dirname, 'art')); } catch (e) { art = false; } }
    return art ? art.json(name) : null;
}

// the picture, made once from brightness + half-size colour into RGBA and handed to the renderer
const pics = {};
function picture(tag) {
    if (pics[tag] !== undefined) return pics[tag];
    pics[tag] = null;
    const jy = artJson('dark-screen-' + tag + '-y.json'), jc = artJson('dark-screen-' + tag + '-c.json');
    if (!jy || !jc) return null;
    const Yb = zlib.inflateSync(Buffer.from(jy.z, 'base64')), C = zlib.inflateSync(Buffer.from(jc.z, 'base64'));
    const w = 1600, h = 520, out = Buffer.alloc(w * h * 4);
    for (let y = 0; y < h; y++) {
        const yr = y * w, cr = (y >> 1) * 1600;
        for (let x = 0; x < w; x++) {
            const L = Yb[yr + x], cb = C[cr + (x >> 1)] - 128, crr = C[cr + 800 + (x >> 1)] - 128, o = (y * w + x) * 4;
            const r = L + 1.402 * crr, g = L - 0.344136 * cb - 0.714136 * crr, b = L + 1.772 * cb;
            out[o] = r < 0 ? 0 : r > 255 ? 255 : r; out[o + 1] = g < 0 ? 0 : g > 255 ? 255 : g; out[o + 2] = b < 0 ? 0 : b > 255 ? 255 : b; out[o + 3] = 255;
        }
    }
    pics[tag] = tag === 'sport' ? 0x646d0002 : 0x646d0001;
    Rec.setImage(pics[tag], w, h, out);
    return pics[tag];
}

// ---------------------------------------------------------------------------------------------- the traced font
const fonts = {};
function font(name) {
    if (fonts[name] !== undefined) return fonts[name];
    const j = artJson(name + '.json');
    fonts[name] = j && j.alpha ? { m: j, a: Buffer.from(j.alpha, 'base64'), layers: new Map() } : null;
    return fonts[name];
}
/** A glyph in colour c as a cached layer: solid runs one rect each, the soft edge pixels single rects at their alpha. */
function glyphLayer(f, ch, c) {
    const key = ch + '|' + c;
    if (f.layers.has(key)) return f.layers.get(key);
    const g = f.m.glyphs[ch];
    if (!g || !g.w) { f.layers.set(key, null); return null; }
    const W = f.m.width, rgb = [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
    const lay = Rec.makeLayer(g.w, g.h, (r) => {
        for (let y = 0; y < g.h; y++) {
            const row = (g.y + y) * W + g.x;
            let x = 0;
            while (x < g.w) {
                const a = f.a[row + x];
                if (a >= 250) {
                    let e = x;
                    while (e < g.w && f.a[row + e] >= 250) e++;
                    r.fillRect(x, y, e - x, 1, [rgb[0], rgb[1], rgb[2], 255]);
                    x = e;
                } else {
                    if (a > 8) r.fillRect(x, y, 1, 1, [rgb[0], rgb[1], rgb[2], a]);
                    x++;
                }
            }
        }
    });
    f.layers.set(key, lay);
    return lay;
}
function textW(f, s) { let w = 0; for (const ch of s) { const g = f.m.glyphs[ch]; w += g ? g.advance : 0; } return w; }
/** s in traced font `name`, colour c, x at align, y = the cell's top. */
function joker(cv, name, s, x, y, align, c) {
    const f = font(name);
    s = String(s);
    if (!f) { cv.text(s, x, y + 20, 22, c, { align, font: 'bold', literal: true }); return; }
    const w = textW(f, s);
    let pen = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x;
    for (const ch of s) {
        const g = f.m.glyphs[ch];
        if (!g) continue;
        const L = glyphLayer(f, ch, c);
        if (L) cv.blit(L, Math.round(pen + g.ox), Math.round(y));
        pen += g.advance;
    }
}
const cellH = (name) => { const f = font(name); return f ? f.m.cellHeight : 24; };

// ---------------------------------------------------------------------------------------------- pieces
/** A pool's ring of light (cluster geometry), its segments lit up to frac; amber / red from at[0] / at[1]. */
function ring(cv, C, frac, lit, at) {
    const cx = X(C[0]), cy = Y(C[1]), r0 = RING.r0 * K, r1 = RING.r1 * K;
    const slot = RING.sweep / RING.segs;
    for (let i = 0; i < RING.segs; i++) {
        const fr = (i + 0.5) / RING.segs;
        if (!(frac > 0 && fr <= frac + 0.5 / RING.segs)) break;
        const c = at && fr >= at[1] ? RED : at && fr >= at[0] ? AMBER : lit;
        const a0 = (RING.start + i * slot + RING.gap / 2) * Math.PI / 180, a1 = (RING.start + (i + 1) * slot - RING.gap / 2) * Math.PI / 180;
        const pt = (a, r) => [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
        cv.quad([pt(a0, r0), pt(a0, r1), pt(a1, r1), pt(a1, r0)], c);
    }
}
/** A strip of eight cells (cluster px) lit up to frac in colour c. */
function strip(cv, b, frac, c) {
    const n = 8, gap = 2, cw = (b[2] - (n - 1) * gap) / n;
    for (let i = 0; i < n; i++) {
        if (!(frac > 0 && (i + 0.5) / n <= frac + 0.5 / n)) break;
        cv.fillRect(X(b[0] + i * (cw + gap)), Y(b[1]), cw * K, b[3] * K, c);
    }
}
/** Red aircraft lights: on for half a second every 1.5 s, as on the cluster. */
function beacons(cv, t) {
    if ((t / 1.5) % 1 > 0.33) return;
    BEACONS.forEach(([x, y]) => {
        cv.circle(X(x), Y(y), 9, '#ff3a2e' + hex2(0.35));
        cv.circle(X(x), Y(y), 3.5, '#ff5a48');
    });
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
    const now = o.now || Date.now(), t = now / 1000;
    const us = o.us !== false, tF = !!o.tempF, red = o.redline || 7000;
    const rpm = isNum(d.rpm) ? d.rpm : 0, kmh = isNum(d.speed) ? d.speed : 0;
    const bottom = Math.max(520, o.bottom || 520);
    DY = Math.min(64, bottom - 520);
    const MUSIC = [MUSIC0[0], MUSIC0[1] + DY, MUSIC0[2], MUSIC0[3]];
    const PILL = [PILL0[0], PILL0[1] + DY, PILL0[2], PILL0[3]];
    const blink = Math.floor(now / 160) % 2 === 1;

    const sport = !!o.sport;
    const p = picture(sport ? 'sport' : 'comfort');
    if (p) { if (DY > 0) cv.image(p, 0, 0, SW, bottom); cv.image(p, 0, DY, SW, 520); }
    else cv.gradientRect(0, 0, SW, bottom, [[0, '#05040c'], [1, '#1a0f3a']]);
    beacons(cv, t);

    // the left pool: speed, its ring, fuel
    const spd = us ? kmh * 0.621371 : kmh;
    ring(cv, POOL.left, Math.min(1, kmh / 321.9), GREENL);
    joker(cv, 'dm_c_speed', String(Math.round(spd)), X(SPOT.speed[0]), Y(SPOT.speed[1]) - cellH('dm_c_speed') / 2, 'center', INK);
    joker(cv, 'dm_c_label', us ? 'MPH' : 'KM/H', X(SPOT.unit[0]), Y(SPOT.unit[1]) - cellH('dm_c_label') / 2, 'center', INK);
    const fuel = isNum(o.fuel) ? Math.max(0, Math.min(1, o.fuel)) : null;
    strip(cv, BAR.fuel, fuel || 0, fuel !== null && fuel < 0.125 ? RED : GREENL);
    joker(cv, 'dm_c_val', fuel === null ? '--%' : Math.round(fuel * 100) + '%', X(SPOT.fuelRight[0]), Y(SPOT.fuelRight[1]) - cellH('dm_c_val') / 2, 'right',
        fuel !== null && fuel < 0.125 && blink ? RED : INK);
    // the right pool: rpm, its ring, the gear, the drive mode, oil
    const rz = [(red - 500) / 8000, red / 8000];
    ring(cv, POOL.right, Math.min(1, rpm / 8000), PINKL, rz);
    joker(cv, 'dm_c_rpm', String(Math.round(rpm / 50) * 50), X(SPOT.rpm[0]), Y(SPOT.rpm[1]) - cellH('dm_c_rpm') / 2, 'center', INK);
    const st = d.stage, g = d.gear;
    const gl = st === 'P' || st === 'R' || st === 'N' ? st : isNum(g) && g > 0 && (d.program === 'M' || sport) ? String(g) : 'D';
    joker(cv, 'dm_c_gear', gl, X(SPOT.gear[0]), Y(SPOT.gear[1]) - cellH('dm_c_gear') / 2, 'center', rpm >= red && blink ? RED : INK);
    const mode = o.mode || 'COMFORT';
    joker(cv, 'dm_c_label', mode, X(SPOT.mode[0]), Y(SPOT.mode[1]) - cellH('dm_c_label') / 2, 'center', INK);
    const oilF = isNum(d.oil) ? Math.max(0, Math.min(1, (d.oil - 40) / 110)) : 0;
    strip(cv, BAR.oil, oilF, isNum(d.oil) && d.oil >= 130 ? RED : PINKL);
    const oil = isNum(d.oil) ? Math.round(tF ? d.oil * 1.8 + 32 : d.oil) + (tF ? '°F' : '°C') : '--';
    joker(cv, 'dm_c_val', oil, X(SPOT.oilRight[0]), Y(SPOT.oilRight[1]) - cellH('dm_c_val') / 2, 'right', isNum(d.oil) && d.oil > 140 && blink ? RED : INK);

    // the music player: purple glass with green lights
    const [mx, my, mw, mh] = MUSIC, mc = mx + mw / 2;
    cv.roundRect(mx - 3, my - 3, mw + 6, mh + 6, 14, JPURPLE + '99');
    cv.roundRect(mx, my, mw, mh, 12, GLASS);
    cv.text('NOW PLAYING', mc, my + 30, 16, JGREEN, { align: 'center', font: 'bold', literal: true });
    const mi = o.media;
    if (mi) {
        for (let i = 0; i < 14; i++) {
            const lv = mi.playing ? 0.25 + 0.75 * Math.abs(Math.sin(t * (2.2 + i * 0.37) + i * 1.9)) : 0.12;
            const h = Math.round(54 * lv);
            cv.roundRect(mx + (mw - 14 * 17 + 6) / 2 + i * 17, my + 104 - h, 11, h, 2, i % 3 === 2 ? JPURPLE : JGREEN);
        }
        cv.text(fit(cv, mi.title, 24, mw - 30, 'bold'), mc, my + 144, 24, '#ffffff', { align: 'center', font: 'bold', literal: true });
        cv.text(fit(cv, mi.artist || '', 20, mw - 30, 'label'), mc, my + 174, 20, '#d6a8ff', { align: 'center', font: 'label', literal: true });
        cv.roundRect(mx + 24, my + 194, mw - 48, 8, 4, '#ffffff1f');
        if (isNum(mi.frac)) cv.roundRect(mx + 24, my + 194, Math.max(8, (mw - 48) * Math.max(0, Math.min(1, mi.frac))), 8, 4, JGREEN);
        if (mi.total) cv.text(mmss(mi.elapsed) + ' / ' + mmss(mi.total), mc, my + 228, 18, '#ffffffcc', { align: 'center', font: 'label', literal: true });
        const cy = my + 222, bx = mx + mw - 34;
        if (mi.playing) { cv.roundRect(bx - 10, cy - 11, 7, 22, 2, '#ffffff'); cv.roundRect(bx + 3, cy - 11, 7, 22, 2, '#ffffff'); }
        else tri(cv, [[bx - 8, cy - 12], [bx - 8, cy + 12], [bx + 12, cy]], '#ffffff');
    } else {
        cv.circle(mc - 10, my + 116, 14, JGREEN); cv.fillRect(mc + 1, my + 54, 6, 62, JGREEN); cv.fillRect(mc + 1, my + 54, 26, 8, JGREEN);
        cv.text('NO MUSIC', mc, my + 168, 20, '#ffffff', { align: 'center', font: 'bold', literal: true });
    }

    // DESIGN: the pill under the man steps to the next design
    cv.roundRect(PILL[0], PILL[1], PILL[2], PILL[3], PILL[3] / 2, JPURPLE + '99');
    cv.text('DESIGN', PILL[0] + PILL[2] / 2, PILL[1] + 19, 16, '#ffffff', { align: 'center', font: 'bold', literal: true });
    if (o.place) cv.fillRect(0, 0, 12, bottom, '#000000');
    return { styleBtn: [-100, -100, 1], unitsBtn: [X(SPOT.speed[0]), Y(SPOT.speed[1]), 110], designBtn: PILL, startBtn: PILL };
}

module.exports = { draw, SW };
