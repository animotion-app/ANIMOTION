'use strict';
/**
 * One Piece Luffy for the centre screen (Dec 15 2026; the One Piece Luffy cluster's, files nt): the cluster's look on the
 * 1600 px canvas. The cluster's own picture with the right maple and its four paper lanterns lit (art/nt-screen-comfort-*,
 * -sport-* with the blood moon and the lanterns' light gone red in Sport, tools/bake_nt_art.py: the panel at 1600 wide), and
 * over it, drawn live:
 *   - the lanterns' bands: lit from the bottom with the value (the bands it doesn't reach are darkened), the revs' top two
 *     red, low fuel's bottom band blinking red, hot oil all red, as on the cluster,
 *   - their numbers in dark ink on the paper: the speed and its unit and the drive mode, the rpm and the gear, fuel %, oil,
 *   - red maple leaves drifting down across the picture (more and faster in Sport),
 *   - a music player over the sea between the man and the ship, in lantern colours.
 * Numbers and words in the font traced from the owner's font sheet (art/nt_c_*.json), each glyph a cached layer (record.js
 * makeLayer); the pictures are pixel images uploaded once (record.js setImage).
 *
 * draw(cv, d, o): d = car.data(); o = { us, tempF, redline, media, fuel, sport, plus, mode, now, bottom, place }.
 * Returns the tap areas.
 */
const path = require('path');
const zlib = require('zlib');
const Rec = require('./kit/record');
const { LAMPS, SPOT } = require('./ntdash').layout;

const SW = 1600;
const K = 1600 / 1920, Y0 = 30;                  // cluster panel px -> screen px: x * K, y * K - Y0 (+ DY)
const INK = '#2a0c04', RED = '#ff3a22', WARM = '#ffb060', EMBER = '#ff6a2a', GLASS = '#1a0806e6';
// the music player over the sea between the man and the ship; the DESIGN pill under the man
const MUSIC0 = [668, 190, 256, 232], PILL0 = [740, 484, 120, 26];
let DY = 0;
const isNum = (x) => typeof x === 'number' && isFinite(x);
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
    const jy = artJson('nt-screen-' + tag + '-y.json'), jc = artJson('nt-screen-' + tag + '-c.json');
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
    pics[tag] = tag === 'sport' ? 0x6e740002 : 0x6e740001;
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
/** s in traced font `name`, colour c, centred on x, its cell centred on y. */
function ink(cv, name, s, x, y, c) {
    const f = font(name);
    s = String(s);
    if (!f) { cv.text(s, x, y + 8, 20, c, { align: 'center', font: 'bold', literal: true }); return; }
    let pen = x - textW(f, s) / 2;
    const top = Math.round(y - f.m.cellHeight / 2);
    for (const ch of s) {
        const g = f.m.glyphs[ch];
        if (!g) continue;
        const L = glyphLayer(f, ch, c);
        if (L) cv.blit(L, Math.round(pen + g.ox), top);
        pen += g.advance;
    }
}

// ---------------------------------------------------------------------------------------------- pieces
/**
 * A lantern's bands (L: cx, cy, half w, half h, bands; panel px): the ones v (0..1) doesn't reach darkened; red over the
 * lit bands from band `redFrom` (the revs' top two), all red (oil hot), or the bottom band blinking (fuel low).
 */
function bands(cv, L, v, warn, blink) {
    const cx = X(L[0]), cy = Y(L[1]), hw = L[2] * K, hh = L[3] * K, nb = L[4];
    const lit = Math.round(Math.max(0, Math.min(1, v)) * nb * 2) / 2;
    for (let b = 0; b < nb; b++) {
        const q0 = 0.93 - b * 1.86 / nb, q1 = 0.93 - (b + 1) * 1.86 / nb;
        const hw0 = (Math.sqrt(Math.max(0, 1 - q1 * q1 * 0.9216)) * 0.98 + 0.02) * hw, hw1 = (Math.sqrt(Math.max(0, 1 - q0 * q0 * 0.9216)) * 0.98 + 0.02) * hw;
        const y0 = cy + q1 * hh, y1 = cy + q0 * hh;
        if (y1 - y0 <= 1) continue;
        // the band's own shape (a trapezoid along the barrel's curve)
        const band = (c) => cv.quad([[cx - hw0, y0], [cx + hw0, y0], [cx + hw1, y1], [cx - hw1, y1]], c);
        const on = b + 0.5 <= lit;
        let red = false;
        if (warn === 'revs') red = on && b >= nb - 2;
        else if (warn === 'oil') red = on && v >= 0.82;
        else if (warn === 'fuel') red = b === 0 && v < 0.125 && blink;
        if (!on) band('#1c0602a8');
        if (red) band('#ff2a1490');
    }
}
/** Red maple leaves drifting down from the upper right to the lower left (a few; more and faster in Sport). */
function leaves(cv, t, sport) {
    const n = sport ? 9 : 6;
    for (let i = 0; i < n; i++) {
        const per = (sport ? 6 : 10) + (i % 3) * 2.3, k = t / per + i * 0.137, f = k - Math.floor(k), seed = Math.floor(k) * 7.31 + i * 3.7;
        const rnd = (s) => { const x = Math.sin(s * 12.9898) * 43758.5453; return x - Math.floor(x); };
        const x = 1640 - f * (1500 + 400 * rnd(seed)) + 30 * Math.sin(t * 1.3 + i);
        const y = -20 + f * (420 + 140 * rnd(seed + 1)) + 14 * Math.sin(t * 2.1 + i * 1.7) + DY;
        const r = 7 + 5 * rnd(seed + 2), a = t * (1.5 + rnd(seed + 3) * 2) + i;
        const c = Math.cos(a), s = Math.sin(a), pt = (u, v) => [x + c * u - s * v, y + s * u + c * v];
        const col = rnd(seed + 4) > 0.5 ? '#c4180c' : '#ff4a1a';
        cv.quad([pt(0, -r), pt(r * 0.8, 0), pt(0, r * 0.7), pt(-r * 0.8, 0)], col);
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
    const now = o.now || Date.now(), t = now / 1000;
    const us = o.us !== false, tF = !!o.tempF, red = o.redline || 7000;
    const rpm = isNum(d.rpm) ? d.rpm : 0, kmh = isNum(d.speed) ? d.speed : 0;
    const bottom = Math.max(520, o.bottom || 520);
    DY = Math.min(64, bottom - 520);
    const MUSIC = [MUSIC0[0], MUSIC0[1] + DY, MUSIC0[2], MUSIC0[3]];
    const PILL = [PILL0[0], PILL0[1] + DY, PILL0[2], PILL0[3]];
    const blink = Math.floor(now / 420) % 2 === 1;

    const sport = !!o.sport;
    const p = picture(sport ? 'sport' : 'comfort');
    if (p) { if (DY > 0) cv.image(p, 0, 0, SW, bottom); cv.image(p, 0, DY, SW, 520); }
    else cv.gradientRect(0, 0, SW, bottom, [[0, '#0a0610'], [1, '#2a0d08']]);
    leaves(cv, t, sport);

    // the lanterns: their bands, then their numbers in ink
    const mph = kmh * 0.621371, fuel = isNum(o.fuel) ? Math.max(0, Math.min(1, o.fuel)) : null;
    const oilV = isNum(d.oil) ? Math.max(0, Math.min(1, (d.oil - 40) / 110)) : 0;
    bands(cv, LAMPS.speed, mph / 160, null, blink);
    bands(cv, LAMPS.rpm, rpm / Math.max(red, 3000), 'revs', blink);
    bands(cv, LAMPS.fuel, fuel || 0, 'fuel', blink);
    bands(cv, LAMPS.oil, oilV, 'oil', blink);
    ink(cv, 'nt_c_speed', String(Math.round(us ? mph : kmh)), X(SPOT.speed[0]), Y(SPOT.speed[1]), INK);
    ink(cv, 'nt_c_label', us ? 'MPH' : 'KM/H', X(SPOT.unit[0]), Y(SPOT.unit[1]), INK);
    const st = d.stage, g = d.gear;
    const gl = st === 'P' || st === 'R' || st === 'N' ? st : isNum(g) && g > 0 && (d.program === 'M' || sport) ? String(g) : 'D';
    ink(cv, 'nt_c_gear', gl, X(SPOT.gear[0]), Y(SPOT.gear[1]), rpm >= red && blink ? RED : INK);
    ink(cv, 'nt_c_rpm', String(Math.round(rpm / 50) * 50), X(SPOT.rpm[0]), Y(SPOT.rpm[1]), INK);
    ink(cv, 'nt_c_val', fuel === null ? '--' : Math.round(fuel * 100) + '%', X(SPOT.fuel[0]), Y(SPOT.fuel[1]), INK);
    ink(cv, 'nt_c_label', 'FUEL', X(SPOT.fuelL[0]), Y(SPOT.fuelL[1]), INK);
    ink(cv, 'nt_c_val', isNum(d.oil) ? Math.round(tF ? d.oil * 1.8 + 32 : d.oil) + '°' : '--', X(SPOT.oil[0]), Y(SPOT.oil[1]), INK);
    ink(cv, 'nt_c_label', 'OIL', X(SPOT.oilL[0]), Y(SPOT.oilL[1]), INK);

    // the music player: dark glass in the lanterns' warm light
    const [mx, my, mw, mh] = MUSIC, mc = mx + mw / 2;
    cv.roundRect(mx - 3, my - 3, mw + 6, mh + 6, 14, EMBER + '88');
    cv.roundRect(mx, my, mw, mh, 12, GLASS);
    cv.text('NOW PLAYING', mc, my + 30, 16, WARM, { align: 'center', font: 'bold', literal: true });
    // the drive mode over the player, in the lanterns' light
    cv.text(String(o.mode || 'COMFORT').toUpperCase(), mc, my - 12, 18, sport ? '#ff6a4a' : WARM, { align: 'center', font: 'bold', literal: true });
    const mi = o.media;
    if (mi) {
        for (let i = 0; i < 14; i++) {
            const lv = mi.playing ? 0.25 + 0.75 * Math.abs(Math.sin(t * (2.2 + i * 0.37) + i * 1.9)) : 0.12;
            const h = Math.round(52 * lv);
            cv.roundRect(mx + (mw - 14 * 17 + 6) / 2 + i * 17, my + 100 - h, 11, h, 2, i % 3 === 2 ? '#e8301a' : WARM);
        }
        cv.text(fit(cv, mi.title, 24, mw - 30, 'bold'), mc, my + 140, 24, '#ffffff', { align: 'center', font: 'bold', literal: true });
        cv.text(fit(cv, mi.artist || '', 20, mw - 30, 'label'), mc, my + 168, 20, '#ffc79a', { align: 'center', font: 'label', literal: true });
        cv.roundRect(mx + 24, my + 186, mw - 48, 8, 4, '#ffffff1f');
        if (isNum(mi.frac)) cv.roundRect(mx + 24, my + 186, Math.max(8, (mw - 48) * Math.max(0, Math.min(1, mi.frac))), 8, 4, EMBER);
        if (mi.total) cv.text(mmss(mi.elapsed) + ' / ' + mmss(mi.total), mc, my + 218, 18, '#ffffffcc', { align: 'center', font: 'label', literal: true });
        const cy = my + 212, bx = mx + mw - 34;
        if (mi.playing) { cv.roundRect(bx - 10, cy - 11, 7, 22, 2, '#ffffff'); cv.roundRect(bx + 3, cy - 11, 7, 22, 2, '#ffffff'); }
        else tri(cv, [[bx - 8, cy - 12], [bx - 8, cy + 12], [bx + 12, cy]], '#ffffff');
    } else {
        cv.circle(mc - 10, my + 112, 14, WARM); cv.fillRect(mc + 1, my + 50, 6, 62, WARM); cv.fillRect(mc + 1, my + 50, 26, 8, WARM);
        cv.text('NO MUSIC', mc, my + 164, 20, '#ffffff', { align: 'center', font: 'bold', literal: true });
    }

    // DESIGN: the pill under the man steps to the next design
    cv.roundRect(PILL[0], PILL[1], PILL[2], PILL[3], PILL[3] / 2, EMBER + '99');
    cv.text('DESIGN', PILL[0] + PILL[2] / 2, PILL[1] + 19, 16, '#ffffff', { align: 'center', font: 'bold', literal: true });
    if (o.place) cv.fillRect(0, 0, 12, bottom, '#000000');
    return { styleBtn: [-100, -100, 1], unitsBtn: [X(SPOT.speed[0]), Y(SPOT.speed[1]), 110], designBtn: PILL, startBtn: PILL };
}

module.exports = { draw, SW };
