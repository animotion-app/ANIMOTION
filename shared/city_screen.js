'use strict';
/**
 * City for the centre screen (Dec 8 2026): the City cluster's look on the 1600 px canvas. The cluster's own picture with
 * its two skyscrapers (art/city-screen-y / -c, tools/bake_city_art.py: the panel at 1600 wide), and over it, drawn live:
 *   - the left skyscraper: the speed and its unit on its sign, its window columns lighting up with the speed (0..200 mph),
 *     fuel up its pilaster and on the plaque at its foot,
 *   - the right one (the building the caped figure stands on): the rpm on its sign, its windows lighting up with the revs
 *     (amber from 6500, red from 7200), oil up its side and on its plaque,
 *   - the small gear skyscraper in front of the cape's foot: the gear (D, the number in Sport or manual) on its sign,
 *   - a music player between the light in the sky and the cape (NOW PLAYING, an equaliser that dances while the song plays,
 *     title, artist, progress, time),
 *   - in Sport the light in the sky blazes: a halo, turning rays and a brighter beam, pulsing faster with the revs.
 * Numbers and labels in the font traced from the owner's font sheet (art/ct_c_*.json), each glyph a cached layer
 * (record.js makeLayer: drawn once, then only placed); the picture is a pixel image uploaded once (record.js setImage).
 *
 * draw(cv, d, o): d = car.data(); o = { us, tempF, redline, media, fuel, sport, plus, mode, now, bottom, place }.
 * Returns the tap areas.
 */
const path = require('path');
const zlib = require('zlib');
const Rec = require('./kit/record');
const { WIN, PANEL, SIG } = require('./citydash').layout;

const SW = 1600;
const K = 1600 / 1920, Y0 = 40;                  // cluster panel px -> screen px: x * K, y * K - Y0 (+ DY)
const LIT = '#ffd36a', AMBER = '#ff9a1f', RED = '#ff2a2a', BRASS = '#c8a85a', LABEL = '#d2b264';
// the DESIGN pill sits between the skyscrapers (its design dots go right of it, clear of the fuel plaque)
const MUSIC0 = [722, 196, 300, 256], PILL0 = [430, 484, 120, 26];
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
let pic;
function picture() {
    if (pic !== undefined) return pic;
    pic = null;
    const jy = artJson('city-screen-y.json'), jc = artJson('city-screen-c.json');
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
    pic = 0x63740001;
    Rec.setImage(pic, w, h, out);
    return pic;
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
function city(cv, name, s, x, y, align, c) {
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
/** A skyscraper's lit windows (WIN geometry, cluster px), lit up to frac; amber / red from at[0] / at[1]. */
function windows(cv, g, frac, at) {
    const cw = (g.w - (g.cols - 1) * g.colGap) / g.cols, slot = (g.h + g.gap) / g.segs, sh = slot - g.gap;
    for (let i = 0; i < g.segs; i++) {
        const fr = (i + 0.5) / g.segs;
        if (!(frac > 0 && fr <= frac + 0.5 / g.segs)) break;
        const c = at && fr >= at[1] ? RED : at && fr >= at[0] ? AMBER : LIT;
        const y1 = g.y + g.h - i * slot;
        for (let k = 0; k < g.cols; k++) {
            const x0 = g.x + k * (cw + g.colGap);
            cv.fillRect(X(x0), Y(y1 - sh), cw * K, sh * K, c);
        }
    }
}
function panel(cv, b) {
    cv.roundRect(b[0] - 3, b[1] - 3, b[2] + 6, b[3] + 6, 12, BRASS + '99');
    cv.roundRect(b[0], b[1], b[2], b[3], 10, '#05070ee8');
}
/** Sport: the light in the sky blazes (halo, turning rays, a brighter beam), pulsing faster with the revs. */
function blaze(cv, t, revs) {
    const cx = X(SIG.c[0]), cy = Y(SIG.c[1]), R = SIG.r * K;
    const pulse = 0.85 + 0.15 * Math.sin(t * (5.7 + 6.8 * revs));
    const sx = X(SIG.src[0]), sy = Y(SIG.src[1]), dx = cx - sx, dy = cy - sy, len = Math.hypot(dx, dy), nx = -dy / len, ny = dx / len;
    [[1.0, 0.16], [0.7, 0.14]].forEach(([wk, a]) => {
        const w0 = 12 * wk, w1 = 50 * wk;
        cv.quad([[sx + nx * w0, sy + ny * w0], [cx + nx * w1, cy + ny * w1], [cx - nx * w1, cy - ny * w1], [sx - nx * w0, sy - ny * w0]], '#fff1c0' + hex2(a * pulse));
    });
    for (let i = 0; i < 9; i++) {
        const a = t * 0.9 + i * Math.PI * 2 / 9, a1 = a - 0.07, a2 = a + 0.07, r0 = R * 0.95, r1 = R * (2.1 + 0.35 * Math.sin(t * 3 + i));
        cv.quad([[cx + Math.cos(a1) * r0, cy + Math.sin(a1) * r0], [cx + Math.cos(a) * r1, cy + Math.sin(a) * r1],
            [cx + Math.cos(a2) * r0, cy + Math.sin(a2) * r0], [cx + Math.cos(a2) * r0, cy + Math.sin(a2) * r0]], '#fff4cc' + hex2(0.35 * pulse));
    }
    // the halo as rings round the emblem (never over it: its bats stay sharp), brightest next to it
    [[1.04, 1.25, 0.34], [1.25, 1.55, 0.18], [1.55, 1.95 + 0.1 * pulse, 0.09]].forEach(([r0, r1, a]) => cv.arc(cx, cy, R * r0, R * r1, -180, 180, '#fff3c4' + hex2(a * pulse)));
    cv.arc(cx, cy, R * 0.86, R * 1.04, -180, 180, '#ffffff' + hex2(0.55 + 0.3 * pulse));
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

    const p = picture();
    if (p) { if (DY > 0) cv.image(p, 0, 0, SW, bottom); cv.image(p, 0, DY, SW, 520); }
    else cv.gradientRect(0, 0, SW, bottom, [[0, '#03050c'], [1, '#1b2448']]);
    if (o.sport) blaze(cv, t, Math.max(0, Math.min(1, (rpm - 1000) / 5500)));

    // the left skyscraper: speed and fuel
    const spd = us ? kmh * 0.621371 : kmh;
    windows(cv, WIN.speed, Math.min(1, kmh / 321.9));
    const fuel = isNum(o.fuel) ? Math.max(0, Math.min(1, o.fuel)) : null;
    windows(cv, WIN.fuel, fuel || 0);
    const ps = PANEL.speed, sx = X((ps[0] + ps[2]) / 2);
    city(cv, 'ct_c_speed', String(Math.round(spd)), sx, Y(ps[1]) + 3, 'center', LIT);
    city(cv, 'ct_c_label', us ? 'MPH' : 'KM/H', X(ps[2]) - 10, Y(ps[3]) - cellH('ct_c_label') - 3, 'right', LABEL);
    const pf = PANEL.fuel;
    city(cv, 'ct_c_val', fuel === null ? '--%' : Math.round(fuel * 100) + '%', X(pf[0]) + 38, Y(pf[1]) + 4, 'left', fuel !== null && fuel < 0.15 && blink ? RED : LIT);

    // the right one: rpm and oil
    const rz = [(red - 500) / 8000, red / 8000];
    windows(cv, WIN.rpm, Math.min(1, rpm / 8000), rz);
    const oilF = isNum(d.oil) ? Math.max(0, Math.min(1, (d.oil - 40) / 110)) : 0;
    windows(cv, WIN.oil, oilF, [90 / 110, 90 / 110]);
    const pr = PANEL.rpm;
    city(cv, 'ct_c_rpm', String(Math.round(rpm / 50) * 50), X((pr[0] + pr[2]) / 2), Y(pr[1]) + 3, 'center', rpm >= red - 500 ? (rpm >= red ? RED : AMBER) : LIT);
    city(cv, 'ct_c_label', 'RPM', X(pr[2]) - 8, Y(pr[3]) - cellH('ct_c_label') - 1, 'right', LABEL);
    const po = PANEL.oil, oil = isNum(d.oil) ? Math.round(tF ? d.oil * 1.8 + 32 : d.oil) + (tF ? '°F' : '°C') : '--';
    city(cv, 'ct_c_val', oil, X(po[0]) + 38, Y(po[1]) + 4, 'left', isNum(d.oil) && d.oil > 140 && blink ? RED : LIT);

    // the gear on the small skyscraper's sign: P / R / N, the gear number in Sport or manual, else D (as the cluster)
    const st = d.stage, g = d.gear, pg = PANEL.gear;
    const gl = st === 'P' || st === 'R' || st === 'N' ? st : isNum(g) && g > 0 && (d.program === 'M' || o.sport) ? String(g) : 'D';
    city(cv, 'ct_c_gear', gl, X((pg[0] + pg[2]) / 2), (Y(pg[1]) + Y(pg[3])) / 2 - cellH('ct_c_gear') / 2, 'center', rpm >= red && blink ? RED : LIT);

    // the music player
    panel(cv, MUSIC);
    const [mx, my, mw] = MUSIC, mc = mx + mw / 2;
    city(cv, 'ct_c_label', 'NOW PLAYING', mc, my + 16, 'center', LABEL);
    const mi = o.media;
    if (mi) {
        for (let i = 0; i < 14; i++) {
            const lv = mi.playing ? 0.25 + 0.75 * Math.abs(Math.sin(t * (2.2 + i * 0.37) + i * 1.9)) : 0.12;
            const h = Math.round(54 * lv);
            // windows lighting up: the equaliser as a little skyscraper row
            cv.roundRect(mx + 38 + i * 16, my + 106 - h, 11, h, 2, i % 4 === 3 ? AMBER : LIT);
        }
        cv.text(fit(cv, mi.title, 24, mw - 30, 'bold'), mc, my + 146, 24, '#ffffff', { align: 'center', font: 'bold', literal: true });
        cv.text(fit(cv, mi.artist || '', 20, mw - 30, 'label'), mc, my + 176, 20, LABEL, { align: 'center', font: 'label', literal: true });
        cv.roundRect(mx + 24, my + 198, mw - 48, 8, 4, '#ffffff1f');
        if (isNum(mi.frac)) cv.roundRect(mx + 24, my + 198, Math.max(8, (mw - 48) * Math.max(0, Math.min(1, mi.frac))), 8, 4, LIT);
        if (mi.total) cv.text(mmss(mi.elapsed) + ' / ' + mmss(mi.total), mc, my + 230, 18, '#ffffffcc', { align: 'center', font: 'label', literal: true });
        const cy = my + 232;
        const bx = mx + mw - 40;
        if (mi.playing) { cv.roundRect(bx - 10, cy - 11, 7, 22, 2, '#ffffff'); cv.roundRect(bx + 3, cy - 11, 7, 22, 2, '#ffffff'); }
        else tri(cv, [[bx - 8, cy - 12], [bx - 8, cy + 12], [bx + 12, cy]], '#ffffff');
    } else {
        cv.circle(mc - 10, my + 118, 14, LIT); cv.fillRect(mc + 1, my + 56, 6, 62, LIT); cv.fillRect(mc + 1, my + 56, 26, 8, LIT);
        city(cv, 'ct_c_label', 'NO MUSIC', mc, my + 160, 'center', '#ffffff');
    }

    // DESIGN: the pill under the screen steps to the next design
    cv.roundRect(PILL[0], PILL[1], PILL[2], PILL[3], PILL[3] / 2, BRASS + '88');
    cv.text('DESIGN', PILL[0] + PILL[2] / 2, PILL[1] + 19, 16, '#ffffff', { align: 'center', font: 'bold', literal: true });
    if (o.place) cv.fillRect(0, 0, 12, bottom, '#000000');
    return { styleBtn: [-100, -100, 1], unitsBtn: [sx, Y(ps[1]) + 40, 110], designBtn: PILL, startBtn: PILL };
}

module.exports = { draw, SW };
