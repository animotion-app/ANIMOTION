'use strict';
/**
 * Mario for the centre screen (Custom Screens, Dec 5 2026): the Mario cluster's night sky on the 1600 px canvas, drawn live:
 *   - a deep blue night sky with twinkling stars, a shooting star now and then, the moon glowing, the tree line along
 *     the bottom (the cluster's own art: art/mario-*.json, tools/bake_mario_art.py),
 *   - the speed in the Super Mario font with its unit and a row of slanted bars filling green, orange, red with the speed,
 *   - the gear (P R N, D, the number in manual or Sport Plus) big, the drive mode over it, the rpm under it and a row of
 *     slanted rev bars (orange near the limit, red at it),
 *   - a vitals panel (oil, water, fuel) and a music player (NOW PLAYING, an equaliser that dances while the song plays,
 *     title, artist, progress, time),
 *   - three ghosts drifting in the sky; past the redline they panic: they shake, flash red and glow (as on the cluster).
 * Numbers and labels in the Super Mario font (art/mario_*.json, the cluster's), each glyph a cached layer (record.js
 * makeLayer: drawn once, then only placed); the gear's glyphs scaled up 3x pixel for pixel. The art is cached layers too.
 *
 * draw(cv, d, o): d = car.data(); o = { us, tempF, redline, media, fuel, sport, plus, mode, now, bottom, place }.
 * Returns the tap areas.
 */
const path = require('path');
const zlib = require('zlib');
const Rec = require('./kit/record');

const SW = 1600;
const GOLD = '#ffd140', SKY = '#29a3ff', RED = '#ff2e2e', ORANGE = '#ff9614', GREEN = '#3ddb85';
const SPEED0 = [235, 92], GEAR0 = [1365, 92];
const VITALS0 = [440, 104, 270, 290], MUSIC0 = [890, 104, 270, 290];
const PILL0 = [40, 478, 120, 26];
let DY = 0;
const isNum = (x) => typeof x === 'number' && isFinite(x);
const tri = (cv, p, c) => cv.quad([p[0], p[1], p[2], p[2]], c);
const hex2 = (k) => Math.round(Math.max(0, Math.min(1, k)) * 255).toString(16).padStart(2, '0');

let art = null;
function artJson(name) {
    if (art === null) { try { art = require('./kit/pack').open(path.join(__dirname, 'art')); } catch (e) { art = false; } }
    return art ? art.json(name) : null;
}

// ---------------------------------------------------------------------------------------------- the art as layers
const layers = {};
/** An RGBA art file ({w, h, z}) scaled to w x h (nearest pixel) as a cached layer; runs of one colour drawn as one rect. */
function artLayer(name, w, h) {
    const key = name + '|' + w + 'x' + h;
    if (layers[key] !== undefined) return layers[key];
    layers[key] = null;
    const j = artJson(name);
    if (!j || !j.z) return null;
    const px = zlib.inflateSync(Buffer.from(j.z, 'base64')), sw = j.w, sh = j.h;
    layers[key] = Rec.makeLayer(w, h, (r) => {
        for (let y = 0; y < h; y++) {
            const sy = Math.min(sh - 1, Math.floor((y + 0.5) * sh / h));
            let x = 0;
            while (x < w) {
                const at = (xx) => (sy * sw + Math.min(sw - 1, Math.floor((xx + 0.5) * sw / w))) * 4;
                const i = at(x), a = px[i + 3];
                if (a < 8) { x++; continue; }
                let e = x + 1;
                while (e < w) { const k = at(e); if (px[k] !== px[i] || px[k + 1] !== px[i + 1] || px[k + 2] !== px[i + 2] || px[k + 3] !== a) break; e++; }
                r.fillRect(x, y, e - x, 1, [px[i], px[i + 1], px[i + 2], a]);
                x = e;
            }
        }
    });
    return layers[key];
}

// ---------------------------------------------------------------------------------------------- the Super Mario font
const fonts = {};
function font(name) {
    if (fonts[name] !== undefined) return fonts[name];
    const j = artJson(name + '.json');
    fonts[name] = j && j.alpha ? { m: j, a: Buffer.from(j.alpha, 'base64'), layers: new Map() } : null;
    return fonts[name];
}
/** A glyph in colour c as a cached layer, k times its size (pixel for pixel). */
function glyphLayer(f, ch, c, k) {
    const key = ch + '|' + c + '|' + k;
    if (f.layers.has(key)) return f.layers.get(key);
    const g = f.m.glyphs[ch];
    if (!g || !g.w) { f.layers.set(key, null); return null; }
    const W = f.m.width, rgb = [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
    const lay = Rec.makeLayer(g.w * k, g.h * k, (r) => {
        for (let y = 0; y < g.h; y++) {
            const row = (g.y + y) * W + g.x;
            let x = 0;
            while (x < g.w) {
                const a = f.a[row + x];
                if (a >= 250) {
                    let e = x;
                    while (e < g.w && f.a[row + e] >= 250) e++;
                    r.fillRect(x * k, y * k, (e - x) * k, k, [rgb[0], rgb[1], rgb[2], 255]);
                    x = e;
                } else {
                    if (a > 8) r.fillRect(x * k, y * k, k, k, [rgb[0], rgb[1], rgb[2], a]);
                    x++;
                }
            }
        }
    });
    f.layers.set(key, lay);
    return lay;
}
function textW(f, s, k) { let w = 0; for (const ch of s) { const g = f.m.glyphs[ch]; if (g) w += g.advance * k; } return w; }
/** s in Mario font `name` (k times its size), colour c, x at align, y = the cell's top. A shadow under it (dy 3 * k). */
function mario(cv, name, s, x, y, align, c, k, shadow) {
    k = k || 1;
    const f = font(name);
    s = String(s);
    if (!f) { cv.text(s, x, y + 20 * k, 24 * k, c, { align, font: 'bold', literal: true }); return; }
    const w = textW(f, s, k);
    const put = (col, ox, oy) => {
        let pen = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x;
        for (const ch of s) {
            const g = f.m.glyphs[ch];
            if (!g) continue;
            const L = glyphLayer(f, ch, col, k);
            if (L) cv.blit(L, Math.round(pen + g.ox * k + ox), Math.round(y + oy));
            pen += g.advance * k;
        }
    };
    if (shadow) put('#000000', 0, 3 * k);
    put(c, 0, 0);
}
const cellH = (name) => { const f = font(name); return f ? f.m.cellHeight : 30; };

// ---------------------------------------------------------------------------------------------- the sky
const STARS = [];
for (let i = 0; i < 46; i++) {
    const r = (n) => { const v = Math.sin(i * 12.9898 + n * 78.233) * 43758.5453; return v - Math.floor(v); };
    STARS.push([Math.round(r(1) * SW), Math.round(20 + r(2) * 360), 1 + r(3) * 1.8, 0.8 + r(4) * 2.2, r(5) * 6.28]);
}
function sky(cv, t, bottom) {
    cv.gradientRect(0, 0, SW, bottom, [[0, '#061033'], [0.55, '#0d2a6b'], [1, '#1b4fa0']]);
    STARS.forEach(([x, y, s, sp, ph]) => {
        const k = 0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin(t * sp + ph), 2);
        cv.circle(x, y + DY, s, '#ffffff' + hex2(k));
        if (s > 2.2 && k > 0.8) { cv.fillRect(x - 6, y + DY - 0.5, 12, 1, '#ffffff' + hex2(k * 0.6)); cv.fillRect(x - 0.5, y + DY - 6, 1, 12, '#ffffff' + hex2(k * 0.6)); }
    });
    // a shooting star every 11 s (1.4 s on screen), right to left over the top
    const ph = (t % 11) / 11;
    if (ph < 0.13) {
        const k = ph / 0.13, ax = 1180, ay = 26 + DY, bx = 780, by = 92 + DY;
        const hx = ax + (bx - ax) * k, hy = ay + (by - ay) * k, fade = Math.min(1, k / 0.1) * Math.min(1, (1 - k) / 0.25);
        const len = Math.hypot(ax - bx, ay - by), dx = (ax - bx) / len, dy = (ay - by) / len;
        for (let i = 0; i < 8; i++) cv.line(hx + dx * i * 14, hy + dy * i * 14, hx + dx * (i + 1) * 14, hy + dy * (i + 1) * 14, 3 - i * 0.3, '#fff3b0' + hex2(fade * (1 - i / 8)));
        cv.circle(hx, hy, 3, '#ffffff' + hex2(fade));
    }
}
function moonAt(cv, cx, cy, size, t) {
    const pulse = 0.5 + 0.5 * Math.sin(t * 0.8);
    [0.62, 0.5, 0.4].forEach((m, i) => cv.circle(cx, cy, size * 0.5 * m, '#fff6c8' + hex2((0.05 + 0.04 * pulse) * (i + 1))));      // the art's moon fills about a third of its box
    const L = artLayer('mario-art-moon.json', size, size);
    if (L) cv.blit(L, Math.round(cx - size / 2), Math.round(cy - size / 2));
    else cv.circle(cx, cy, size * 0.42, '#fff6c8');
}
/** A ghost at (x, y), s px: drifting; panic: shaking, red, glowing. */
function ghost(cv, x, y, s, panic, t, seed) {
    if (panic) {
        x += Math.sin(t * 41 + seed) * 4; y += Math.cos(t * 37 + seed) * 3;
        const fl = Math.floor(t * 8 + seed) % 2;
        cv.circle(x, y, s * 0.9, RED + (fl ? '44' : '22'));
        cv.circle(x, y, s * 0.68, RED + (fl ? '55' : '33'));
    }
    const L = artLayer('mario-ghost.json', s, s);
    if (L) cv.blit(L, Math.round(x - s / 2), Math.round(y - s / 2));
    else cv.circle(x, y, s * 0.4, '#ffffffdd');
    if (panic && Math.floor(t * 8 + seed) % 2) cv.circle(x, y, s * 0.42, RED + '66');
}
/** Slanted bars from (x, y), n of them, w px each step, lit up to frac; colours by share (green, orange, red) or zones. */
function bars(cv, x, y, n, step, h, frac, colourOf, mirror) {
    for (let i = 0; i < n; i++) {
        const lit = (i + 0.5) / n <= frac, bx = mirror ? x - (i + 1) * step : x + i * step, sl = 12, bw = step - 6;
        const c = lit ? colourOf((i + 0.5) / n) : '#ffffff1c';
        cv.quad([[bx + sl, y], [bx + sl + bw, y], [bx + bw, y + h], [bx, y + h]], c);
        if (lit) cv.quad([[bx + sl, y], [bx + sl + bw, y], [bx + sl + bw - 2, y + 4], [bx + sl - 2, y + 4]], '#ffffff55');
    }
}
function panel(cv, b) {
    cv.roundRect(b[0] - 3, b[1] - 3, b[2] + 6, b[3] + 6, 20, GOLD + '88');
    cv.roundRect(b[0], b[1], b[2], b[3], 17, '#061230e6');
}
function meter(cv, x, y, w, frac, hot) {
    const n = 10, slot = (w + 4) / n;
    for (let i = 0; i < n; i++) cv.roundRect(x + i * slot, y, slot - 4, 14, 3, (i + 0.5) / n <= frac ? (hot ? RED : SKY) : '#ffffff1f');
}
function fit(cv, s, size, maxW, fontName) {
    s = String(s || '');
    if (cv.textWidth(s, size, { font: fontName, literal: true }) <= maxW) return s;
    while (s.length > 1 && cv.textWidth(s + '...', size, { font: fontName, literal: true }) > maxW) s = s.slice(0, -1);
    return s.replace(/\s+$/, '') + '...';
}
const mmss = (s) => (isNum(s) && s >= 0 ? Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0') : '-:--');
const up = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9 \-]/g, '');

// ---------------------------------------------------------------------------------------------- the frame
function draw(cv, d, o) {
    const now = o.now || Date.now(), t = now / 1000;
    const us = o.us !== false, tF = !!o.tempF, red = o.redline || 7000;
    const rpm = isNum(d.rpm) ? d.rpm : 0, kmh = isNum(d.speed) ? d.speed : 0;
    const bottom = Math.max(520, o.bottom || 520);
    DY = Math.min(64, bottom - 520);
    const SPEED = [SPEED0[0], SPEED0[1] + DY], GEAR = [GEAR0[0], GEAR0[1] + DY];
    const VITALS = [VITALS0[0], VITALS0[1] + DY, VITALS0[2], VITALS0[3]], MUSIC = [MUSIC0[0], MUSIC0[1] + DY, MUSIC0[2], MUSIC0[3]];
    const PILL = [PILL0[0], PILL0[1] + DY, PILL0[2], PILL0[3]];
    const panic = rpm >= Math.max(red - 300, 1000), blink = Math.floor(now / 160) % 2 === 1;

    sky(cv, t, bottom);
    moonAt(cv, 800, 62 + DY, 230, t);
    // the ghosts drift in the sky between the panels and over the trees
    ghost(cv, 800 + Math.sin(t * 0.5) * 34, 262 + DY + Math.sin(t * 0.9) * 26, 86, panic, t, 1);
    ghost(cv, 360 + Math.sin(t * 0.37 + 2) * 40, 420 + DY + Math.sin(t * 0.7 + 1) * 14, 62, panic, t, 2);
    ghost(cv, 1250 + Math.sin(t * 0.43 + 4) * 40, 418 + DY + Math.sin(t * 0.8 + 3) * 14, 62, panic, t, 3);
    // the tree line along the bottom
    const trees = artLayer('mario-art-trees.json', SW, 125);
    if (trees) { cv.blit(trees, 0, bottom - 125); if (bottom - 125 > 520 - 125 + DY) cv.fillRect(0, bottom - 2, SW, 2, '#02060f'); }

    // the speed: digits, unit, bars
    const spd = us ? kmh * 0.621371 : kmh, top = us ? 160 : 260;
    mario(cv, 'mario_speed', String(Math.round(spd)), SPEED[0], SPEED[1], 'center', '#ffffff', 1, true);
    mario(cv, 'mario_label', us ? 'MPH' : 'KM-H', SPEED[0], SPEED[1] + cellH('mario_speed') + 12, 'center', SKY, 1, true);
    bars(cv, SPEED[0] - 168, SPEED[1] + 160, 12, 28, 34, Math.min(1, spd / top), (s) => (s < 0.6 ? GREEN : s < 0.85 ? ORANGE : RED));
    mario(cv, 'mario_label', '0', SPEED[0] - 168, SPEED[1] + 204, 'left', '#ffffffaa');
    mario(cv, 'mario_label', String(top), SPEED[0] + 168, SPEED[1] + 204, 'right', '#ffffffaa');

    // the gear: drive mode, gear (3x), rpm, rev bars
    const st = d.stage, g = d.gear;
    const gl = st === 'P' || st === 'R' || st === 'N' ? st : isNum(g) && g > 0 && (d.program === 'M' || o.plus) ? String(g) : 'D';
    mario(cv, 'mario_label', up(o.mode || (o.sport ? 'SPORT' : 'COMFORT')), GEAR[0], GEAR[1] - 8, 'center', GOLD, 1, true);
    mario(cv, 'mario_gear', gl, GEAR[0], GEAR[1] + 20, 'center', panic && blink ? RED : '#ffffff', 3, true);
    mario(cv, 'mario_label', String(Math.round(rpm / 50) * 50) + ' RPM', GEAR[0], GEAR[1] + 128, 'center', SKY, 1, true);
    const rz = (red - 500) / 8000, rr = red / 8000;
    bars(cv, GEAR[0] + 168, GEAR[1] + 160, 12, 28, 34, Math.min(1, rpm / 8000), (s) => (s >= rr ? RED : s >= rz ? ORANGE : GOLD), true);
    mario(cv, 'mario_label', '8', GEAR[0] - 168, GEAR[1] + 204, 'left', '#ffffffaa');
    mario(cv, 'mario_label', '0', GEAR[0] + 168, GEAR[1] + 204, 'right', '#ffffffaa');

    // vitals: oil, water, fuel
    panel(cv, VITALS);
    const temp = (c) => (isNum(c) ? String(Math.round(tF ? c * 1.8 + 32 : c)) + (tF ? ' F' : ' C') : '-');
    const fuel = isNum(o.fuel) ? Math.max(0, Math.min(1, o.fuel)) : null;
    const rows = [
        ['OIL', isNum(d.oil) ? (d.oil - 50) / 100 : 0, temp(d.oil), isNum(d.oil) && d.oil > 140 && blink],
        ['WATER', isNum(d.coolant) ? (d.coolant - 40) / 90 : 0, temp(d.coolant), isNum(d.coolant) && d.coolant > 120 && blink],
        ['FUEL', fuel || 0, fuel === null ? '-' : String(Math.round(fuel * 100)), fuel !== null && fuel < 0.15 && blink],
    ];
    const [vx, vy, vw] = VITALS;
    rows.forEach(([lab, f, val, hot], i) => {
        const y = vy + 26 + i * 88;
        mario(cv, 'mario_label', lab, vx + 22, y, 'left', GOLD);
        mario(cv, 'mario_label', val, vx + vw - 22, y, 'right', '#ffffff');
        meter(cv, vx + 22, y + 34, vw - 44, Math.max(0, Math.min(1, f)), hot);
    });

    // the music player
    panel(cv, MUSIC);
    const [mx, my, mw] = MUSIC, mc = mx + mw / 2;
    mario(cv, 'mario_label', 'NOW PLAYING', mc, my + 20, 'center', GOLD);
    const mi = o.media;
    if (mi) {
        for (let i = 0; i < 12; i++) {
            const lv = mi.playing ? 0.25 + 0.75 * Math.abs(Math.sin(t * (2.2 + i * 0.37) + i * 1.9)) : 0.12;
            const h = Math.round(54 * lv);
            cv.roundRect(mx + 33 + i * 17, my + 116 - h, 11, h, 3, i % 3 === 2 ? GOLD : i % 2 ? SKY : '#ffffff');
        }
        cv.text(fit(cv, mi.title, 24, mw - 30, 'bold'), mc, my + 154, 24, '#ffffff', { align: 'center', font: 'bold', literal: true });
        cv.text(fit(cv, mi.artist || '', 20, mw - 30, 'label'), mc, my + 184, 20, SKY, { align: 'center', font: 'label', literal: true });
        cv.roundRect(mx + 24, my + 208, mw - 48, 8, 4, '#ffffff1f');
        if (isNum(mi.frac)) cv.roundRect(mx + 24, my + 208, Math.max(8, (mw - 48) * Math.max(0, Math.min(1, mi.frac))), 8, 4, GOLD);
        if (mi.total) cv.text(mmss(mi.elapsed) + ' / ' + mmss(mi.total), mc, my + 240, 18, '#ffffffcc', { align: 'center', font: 'label', literal: true });
        const cy = my + 266;
        if (mi.playing) { cv.roundRect(mc - 10, cy - 11, 7, 22, 2, '#ffffff'); cv.roundRect(mc + 3, cy - 11, 7, 22, 2, '#ffffff'); }
        else tri(cv, [[mc - 8, cy - 12], [mc - 8, cy + 12], [mc + 12, cy]], '#ffffff');
        [-1, 1].forEach((s) => {
            const x = mc + s * 52;
            tri(cv, [[x + s * 2, cy - 9], [x + s * 2, cy + 9], [x + s * 14, cy]], SKY);
            tri(cv, [[x - s * 12, cy - 9], [x - s * 12, cy + 9], [x, cy]], SKY);
        });
    } else {
        cv.circle(mc - 10, my + 128, 14, SKY); cv.fillRect(mc + 1, my + 66, 6, 62, SKY); cv.fillRect(mc + 1, my + 66, 26, 8, SKY);
        mario(cv, 'mario_label', 'NO MUSIC', mc, my + 170, 'center', '#ffffff');
    }

    // DESIGN: the pill under the screen steps to the next design
    cv.roundRect(PILL[0], PILL[1], PILL[2], PILL[3], PILL[3] / 2, GOLD + '66');
    cv.text('DESIGN', PILL[0] + PILL[2] / 2, PILL[1] + 19, 16, '#ffffff', { align: 'center', font: 'bold', literal: true });
    if (o.place) cv.fillRect(0, 0, 12, bottom, '#000000');
    return { styleBtn: [-100, -100, 1], unitsBtn: [SPEED[0], SPEED[1] + 70, 130], designBtn: PILL, startBtn: PILL };
}

module.exports = { draw, SW };
