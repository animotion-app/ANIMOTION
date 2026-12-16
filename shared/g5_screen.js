'use strict';
/**
 * One Piece Gear 5 for the centre screen (Dec 16 2026; the One Piece Gear 5 cluster's, files g5; the owner: "make matching
 * hud and screen"): the cluster's two pictures on the 1600 px canvas (art/g5-screen-comfort-*, -plus-*, tools/bake_g5_art.py:
 * the panel at 1600 wide, Sport Plus's with EGGHEAD LABORATORY and the tower's "01" painted out), and over them, drawn live
 * where the cluster has them (shared/g5dash.js geometry):
 *   - Comfort and Sport, the sunset at Enies Lobby: the speed in the setting sun, its crown of 30 rays the revs (lit from the
 *     left over the top, red at the top end), the rpm over the bridge, fuel and oil filling the castle's two banners from the
 *     foot (low fuel blinks red, hot oil red), the gear and the mode carved in the rampart; embers rising (more in Sport),
 *   - Sport Plus, Gear 5 at Egghead: the speed on the sign under Punk Records (a dark holo screen), a neon ring over it for the
 *     revs (cyan to violet, the last two red), fuel and oil as two holo bars, the gear and SPORT PLUS on the tower; the drums
 *     of liberation beating out from Luffy's chest, neon sparks,
 *   - into and out of Sport Plus, a band of Gear 5 clouds (or the sunset's fire) rolling across from Luffy's side, the other
 *     picture and its numbers coming in behind it, as the cluster's sweep (each picture is 8 strips, changed under the band),
 *   - a music player in the sky, the DESIGN pill by the sea.
 * The numbers in the cluster's two-tone fonts (Erica One, Tektur) at the screen's scale (art/g5sc_*, g5ss_*), each glyph a
 * cached layer (record.js makeLayer); the pictures uploaded once (record.js setImage).
 *
 * draw(cv, d, o): d = car.data(); o = { us, tempF, redline, media, fuel, sport, plus, mode, now, bottom, place }.
 * Returns the tap areas.
 */
const path = require('path');
const zlib = require('zlib');
const Rec = require('./kit/record');
const { SUN, RAYS, FUEL, OIL, SIGN, RING, BARS, HEART, SPOT } = require('./g5dash').layout;

const SW = 1600;
const K = 1600 / 1920, Y0 = 30;                  // cluster panel px -> screen px: x * K, y * K - Y0 (+ DY)
const SWEEP_MS = 1600;                           // the band of clouds crossing (as the cluster's sweep, g5dash.js WIPE_S)
const STRIP = 200, NSTRIP = SW / STRIP;          // each picture in 8 strips, so the sweep can show the new one behind the band
const BAND = 150;                                // the band's solid half-width (a strip changes under it as the front passes its middle)
// the music player in the sky above the sun / Punk Records; the DESIGN pill by the sea
const MUSIC0 = [520, 24, 440, 120], PILL0 = [1450, 484, 120, 26];
// the cluster's colours (shared/hud_themes.js THEMES.g5): [fill, rim]
const SUNI = ['#4a1004', '#ffecaa'], SKY = ['#fff0d6', '#380a04'];
const HOLO = ['#ecf6ff', '#1c0842'], HOLOL = ['#96e6ff', '#1c0842'], RED = '#ff3a22';
let DY = 0;
const isNum = (x) => typeof x === 'number' && isFinite(x);
const X = (x) => x * K, Y = (y) => y * K - Y0 + DY;
const clamp = (v) => Math.max(0, Math.min(1, v));
const hex2 = (a) => ('0' + Math.round(clamp(a) * 255).toString(16)).slice(-2);
const mixc = (a, b, k) => {
    const p = (c, i) => parseInt(c.slice(1 + i * 2, 3 + i * 2), 16);
    return '#' + [0, 1, 2].map((i) => ('0' + Math.round(p(a, i) + (p(b, i) - p(a, i)) * clamp(k)).toString(16)).slice(-2)).join('');
};
const smooth = (a, b, v) => { const x = clamp((v - a) / (b - a)); return x * x * (3 - 2 * x); };
const rnd = (s) => { const x = Math.sin(s * 12.9898) * 43758.5453; return x - Math.floor(x); };

let art = null;
function artJson(name) {
    if (art === null) { try { art = require('./kit/pack').open(path.join(__dirname, 'art')); } catch (e) { art = false; } }
    return art ? art.json(name) : null;
}

// the pictures, made once from brightness + half-size colour into RGBA and handed to the renderer as 8 strips 200 px wide
const pics = {};
function picture(tag) {
    if (pics[tag] !== undefined) return pics[tag];
    pics[tag] = null;
    const jy = artJson('g5-screen-' + tag + '-y.json'), jc = artJson('g5-screen-' + tag + '-c.json');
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
    const ids = [];
    for (let i = 0; i < NSTRIP; i++) {
        const sb = Buffer.alloc(STRIP * h * 4);
        for (let y = 0; y < h; y++) out.copy(sb, y * STRIP * 4, (y * w + i * STRIP) * 4, (y * w + (i + 1) * STRIP) * 4);
        ids.push((tag === 'plus' ? 0x67350200 : 0x67350100) + i);
        Rec.setImage(ids[i], STRIP, h, sb);
    }
    pics[tag] = ids;
    return ids;
}

// ---------------------------------------------------------------------------------------------- the two-tone fonts
const fonts = {};
function font(name) {
    if (fonts[name] !== undefined) return fonts[name];
    const j = artJson(name + '.json');
    fonts[name] = j && j.alpha && j.alpha2 ? { m: j, a: [Buffer.from(j.alpha, 'base64'), Buffer.from(j.alpha2, 'base64')], layers: new Map() } : null;
    return fonts[name];
}
/** A glyph's outline (part 0) or fill (part 1) in colour c as a cached layer: solid runs one rect each, soft pixels single rects. */
function glyphLayer(f, ch, part, c) {
    const key = ch + '|' + part + '|' + c;
    if (f.layers.has(key)) return f.layers.get(key);
    const g = f.m.glyphs[ch];
    if (!g || !g.w) { f.layers.set(key, null); return null; }
    const W = f.m.width, A = f.a[part], rgb = [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
    const lay = Rec.makeLayer(g.w, g.h, (r) => {
        for (let y = 0; y < g.h; y++) {
            const row = (g.y + y) * W + g.x;
            let x = 0;
            while (x < g.w) {
                const a = A[row + x];
                if (a >= 250) {
                    let e = x;
                    while (e < g.w && A[row + e] >= 250) e++;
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
/** s in two-tone font `name` (look: [fill, rim]), its cell centred on y; align: x is its centre, left or right edge. */
function ink(cv, name, s, x, y, look, align) {
    const f = font(name);
    s = String(s);
    if (!f) { cv.text(s, x, y + 8, 20, look[0], { align: align || 'center', font: 'bold', literal: true }); return; }
    const w = textW(f, s);
    let pen0 = align === 'left' ? x : align === 'right' ? x - w : x - w / 2;
    const top = Math.round(y - f.m.cellHeight / 2);
    [1, 0].forEach((part) => {           // the rim first, the fill over it
        let pen = pen0;
        for (const ch of s) {
            const g = f.m.glyphs[ch];
            if (!g) continue;
            const L = glyphLayer(f, ch, part === 1 ? 0 : 1, part === 1 ? look[1] : look[0]);
            if (L) cv.blit(L, Math.round(pen + g.ox), top);
            pen += g.advance;
        }
    });
}

// ---------------------------------------------------------------------------------------------- the sunset
/** The sun's crown of rays: the revs, from the left over the top (clock angles -120..120), gold to red at the top end. */
function crown(cv, revs, t) {
    const cx = X(SUN[0]), cy = Y(SUN[1]), r0 = RAYS[0] * K, r1 = RAYS[1] * K, n = RAYS[2], step = 240 / n;
    for (let k = 0; k < n; k++) {
        const a = -120 + (k + 0.5) * step, u = (k + 0.5) / n, lit = k < revs * n - 0.001;
        const c = lit ? mixc('#ffdc6b', '#ff3a1a', smooth(0.6, 1, u)) + 'f2' : '#2a0a0280';
        cv.arc(cx, cy, r0, r1, a - step * 0.32, a + step * 0.32, c);
        if (lit && u > 0.85) cv.arc(cx, cy, r1 + 1, r1 + 4, a - step * 0.32, a + step * 0.32, '#ff6a3a' + hex2(0.5 + 0.3 * Math.sin(t * 10)));
    }
}
/** A castle banner (B: panel x, y, w, h) filling from the foot with v in 8 bands; warn: red over it. */
function banner(cv, B, v, c, warn) {
    const x = X(B[0]), y = Y(B[1]), w = B[2] * K, h = B[3] * K, n = 8, bh = h / n, lit = Math.round(clamp(v) * n);
    for (let b = 0; b < n; b++) {
        const y1 = y + h - b * bh, y0 = y1 - bh + 2;
        if (b < lit) cv.fillRect(x + 2, y0, w - 4, bh - 2, (warn ? RED : c) + 'c8');
        else cv.fillRect(x + 2, y0, w - 4, bh - 2, '#10060418');
    }
}
/** Embers rising through the sunset (more in Sport). */
function embers(cv, t, sport, bottom, keep) {
    const n = sport ? 18 : 10;
    for (let i = 0; i < n; i++) {
        const sp = 26 + 30 * rnd(i + 1), k = (t * sp + i * 97) / (bottom + 40), f = k - Math.floor(k), seed = Math.floor(k) * 3.1 + i;
        const x = (rnd(seed) * 1500 + 60) + 24 * Math.sin(t * 0.7 + i), y = bottom + 20 - f * (bottom + 40);
        const a = (0.55 + 0.45 * Math.sin(t * 5 + i)) * (f < 0.85 ? 1 : (1 - f) / 0.15);
        if (keep && !keep(x)) continue;
        cv.circle(x, y, 1.6 + 1.6 * rnd(seed + 2), '#ff9a3a' + hex2(a * 0.9));
    }
}

// ---------------------------------------------------------------------------------------------- Gear 5
/** The sign's neon ring over the speed: the revs, its upper half from the left, cyan to violet, the last two red. */
function ring(cv, revs, t) {
    const cx = X(RING[0]), cy = Y(RING[1]), rx = RING[2] * K, ry = RING[3] * K, n = RING[4], th = 4.6;
    const pt = (u, d) => [cx - (rx + d) * Math.cos(Math.PI * u), cy - (ry + d) * Math.sin(Math.PI * u)];
    for (let k = 0; k < n; k++) {
        const lit = k < revs * n - 0.001;
        let c = mixc('#40f2ff', '#d85aff', (k + 0.5) / n);
        if (k >= n - 2) c = '#ff3340';
        const col = lit ? c + hex2(0.9 + 0.08 * Math.sin(t * 7)) : '#1a1030a8';
        const u0 = (k + 0.08) / n, u1 = (k + 0.92) / n;
        for (let j = 0; j < 3; j++) {
            const a = u0 + (u1 - u0) * j / 3, b = u0 + (u1 - u0) * (j + 1) / 3;
            cv.quad([pt(a, -th), pt(b, -th), pt(b, th), pt(a, th)], col);
        }
    }
}
/** Fuel (cyan) and oil (violet) as holo bars under the sign; low fuel blinks red, hot oil red. */
function bars(cv, fuel, oilV, blink) {
    const x = X(BARS[0]), w = BARS[2] * K, h = BARS[3] * K, n = BARS[5], sw = w / n;
    [[fuel, '#4cf2ff', fuel < 0.125 && blink], [oilV, '#d873ff', oilV >= 0.82]].forEach(([v, c, warn], row) => {
        const y = Y(BARS[1] + row * BARS[4]);
        cv.fillRect(x - 3, y - 3, w + 6, h + 6, '#05081ca0');
        const lit = Math.round(clamp(v) * n);
        for (let k = 0; k < n; k++) cv.fillRect(x + k * sw + 1, y, sw - 2, h, k < lit ? (warn ? RED : c) : c + '26');
    });
}
/** The drums of liberation: rings beating out from Luffy's chest; and neon sparks over Egghead. */
function drums(cv, t) {
    const cx = X(HEART[0]), cy = Y(HEART[1]);
    for (let i = 0; i < 2; i++) {
        const bt = (t * 0.55 + i * 0.5) % 1, r = 30 + bt * 430 * K;
        cv.arc(cx, cy, r - 3, r + 3, 0, 360, '#c890ff' + hex2((1 - bt) * 0.4));
    }
    for (let i = 0; i < 14; i++) {
        const k = Math.floor(t * 1.5 + rnd(i) * 9), x = 900 + rnd(k * 7.1 + i) * 680, y = 20 + rnd(k * 3.3 + i * 5) * 300 + DY;
        const a = Math.max(0, Math.sin((t * 1.5 + rnd(i) * 9 - k) * Math.PI));
        cv.circle(x, y, 1.8, '#c8f4ff' + hex2(a * 0.9));
    }
}

// ---------------------------------------------------------------------------------------------- the sweep
let shown = null, sweep = null;
/** The band of Gear 5 clouds (into Sport Plus: white and lavender) or of the sunset's fire (out of it) about x = f. */
function band(cv, f, into, t, bottom) {
    // three layers, deep to light (the clouds' shadowed backs, their bodies, their sunlit tops), each puff its own size and
    // place (fixed per puff, rolling a little); the fire the same, red to orange to yellow
    const cols = into ? ['#9c7cf0', '#d8c8ff', '#ffffff'] : ['#d8300c', '#ff7a1e', '#ffd060'];
    const body = into ? '#cdb8ff' : '#ff5a14';
    cv.fillRect(f - BAND + 40, 0, 2 * BAND - 80, bottom, body);
    [[13, 1.0, 62, 22, BAND - 10], [15, 0.82, 48, 18, BAND - 36], [12, 0.62, 34, 14, BAND - 70]].forEach(([n, k, r0, rv, spread], layer) => {
        for (let i = 0; i < n * 2; i++) {
            const sd = layer * 101 + i * 7.31, row = i % n;
            const x = f + (rnd(sd) * 2 - 1) * spread * (layer === 0 ? 1.05 : 1) + (layer === 0 && i % 2 ? BAND * 0.25 : 0) + 10 * Math.sin(t * 2.2 + sd);
            const y = (row + rnd(sd + 1) * 0.8) * bottom / (n - 1) - 20 + 7 * Math.sin(t * 1.8 + sd * 0.7);
            const r = (r0 + rv * rnd(sd + 2)) * (0.92 + 0.08 * Math.sin(t * 3 + sd));
            cv.circle(x, y, r * (layer === 0 ? 1 : k + 0.3), cols[layer]);
        }
    });
    // the leading edge: small puffs rolling ahead of it
    for (let r = 0; r <= 12; r++) {
        const sd = 500 + r * 3.7, y = r * bottom / 12 + 8 * Math.sin(t * 4 + r), rr = 16 + 14 * rnd(sd);
        cv.circle(f + BAND + 6 + 22 * rnd(sd + 1) + 8 * Math.sin(t * 5 + r * 1.3), y, rr, cols[1] + 'e0');
    }
}

// ---------------------------------------------------------------------------------------------- the music player
function fit(cv, s, size, maxW, fontName) {
    s = String(s || '');
    if (cv.textWidth(s, size, { font: fontName, literal: true }) <= maxW) return s;
    while (s.length > 1 && cv.textWidth(s + '...', size, { font: fontName, literal: true }) > maxW) s = s.slice(0, -1);
    return s.replace(/\s+$/, '') + '...';
}
const mmss = (s) => (isNum(s) && s >= 0 ? Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0') : '-:--');
function player(cv, M, mi, plus, t) {
    const [mx, my, mw, mh] = M;
    const edge = plus ? '#b46aff' : '#ff6a2a', warm = plus ? '#9ee8ff' : '#ffb060', sub = plus ? '#d6c4ff' : '#ffc79a';
    cv.roundRect(mx - 3, my - 3, mw + 6, mh + 6, 14, edge + '88');
    cv.roundRect(mx, my, mw, mh, 12, plus ? '#0a0820e0' : '#1a0806e0');
    cv.text('NOW PLAYING', mx + 22, my + 26, 14, warm, { align: 'left', font: 'bold', literal: true });
    const tx = mx + 172, tw = mw - 172 - 56;
    if (mi) {
        for (let i = 0; i < 9; i++) {
            const lv = mi.playing ? 0.25 + 0.75 * Math.abs(Math.sin(t * (2.2 + i * 0.37) + i * 1.9)) : 0.12;
            const h = Math.round(58 * lv);
            cv.roundRect(mx + 24 + i * 15, my + 98 - h, 10, h, 2, i % 3 === 2 ? (plus ? '#ff4fd8' : '#e8301a') : warm);
        }
        cv.text(fit(cv, mi.title, 24, tw, 'bold'), tx, my + 48, 24, '#ffffff', { align: 'left', font: 'bold', literal: true });
        cv.text(fit(cv, mi.artist || '', 19, tw, 'label'), tx, my + 74, 19, sub, { align: 'left', font: 'label', literal: true });
        cv.roundRect(tx, my + 86, tw, 7, 3.5, '#ffffff1f');
        if (isNum(mi.frac)) cv.roundRect(tx, my + 86, Math.max(7, tw * clamp(mi.frac)), 7, 3.5, edge);
        if (mi.total) cv.text(mmss(mi.elapsed) + ' / ' + mmss(mi.total), tx, my + 112, 16, '#ffffffcc', { align: 'left', font: 'label', literal: true });
        const cy = my + mh / 2, bx = mx + mw - 30;
        if (mi.playing) { cv.roundRect(bx - 10, cy - 11, 7, 22, 2, '#ffffff'); cv.roundRect(bx + 3, cy - 11, 7, 22, 2, '#ffffff'); }
        else cv.quad([[bx - 8, cy - 12], [bx - 8, cy + 12], [bx + 12, cy], [bx + 12, cy]], '#ffffff');
    } else {
        cv.circle(mx + 66, my + 86, 13, warm); cv.fillRect(mx + 76, my + 34, 6, 52, warm); cv.fillRect(mx + 76, my + 34, 24, 8, warm);
        cv.text('NO MUSIC', tx, my + 70, 22, '#ffffff', { align: 'left', font: 'bold', literal: true });
    }
}

// ---------------------------------------------------------------------------------------------- the frame
function draw(cv, d, o) {
    const now = o.now || Date.now(), t = now / 1000;
    const us = o.us !== false, tF = !!o.tempF, red = Math.max(o.redline || 7000, 3000);
    const rpm = isNum(d.rpm) ? d.rpm : 0, kmh = isNum(d.speed) ? d.speed : 0;
    const bottom = Math.max(520, o.bottom || 520);
    DY = Math.min(64, bottom - 520);
    const MUSIC = [MUSIC0[0], MUSIC0[1] + DY, MUSIC0[2], MUSIC0[3]];
    const PILL = [PILL0[0], PILL0[1] + DY, PILL0[2], PILL0[3]];
    const blink = Math.floor(now / 420) % 2 === 1;
    const sport = !!o.sport, want = o.plus ? 1 : 0;

    // the sweep: the band's front from beyond the left edge to beyond the right; left of it the new picture, right the old
    if (shown === null || o.preview) { shown = want; sweep = null; }
    if (sweep && want !== sweep.to) { shown = sweep.to; sweep = null; }
    if (want !== shown && !sweep) sweep = { at: now, from: shown, to: want };
    let front = null;
    if (sweep) {
        const pr = (now - sweep.at) / SWEEP_MS;
        if (pr >= 1) { shown = sweep.to; sweep = null; } else front = -BAND - 60 + pr * (SW + 2 * BAND + 120);
    }
    // which picture a point is in: the one shown, or either side of the band
    const sceneAt = (x) => (front === null ? shown : x < front ? sweep.to : sweep.from);
    const clear = (x, w) => front === null || x + (w || 0) / 2 < front - BAND || x - (w || 0) / 2 > front + BAND;

    for (let i = 0; i < NSTRIP; i++) {
        const sc = sceneAt(i * STRIP + STRIP / 2), p = picture(sc === 1 ? 'plus' : 'comfort');
        if (p) { if (DY > 0) cv.image(p[i], i * STRIP, 0, STRIP, bottom); cv.image(p[i], i * STRIP, DY, STRIP, 520); }
        else cv.fillRect(i * STRIP, 0, STRIP, bottom, sc === 1 ? '#1a1050' : '#8a2a10');
    }

    const revs = clamp(rpm / red), fuel = isNum(o.fuel) ? clamp(o.fuel) : null;
    const oilV = isNum(d.oil) ? clamp((d.oil - 40) / 110) : 0;
    const st = d.stage, g = d.gear;
    const gl = st === 'P' || st === 'R' || st === 'N' ? st : isNum(g) && g > 0 && (d.program === 'M' || sport) ? String(g) : 'D';
    const speed = String(Math.round(us ? kmh * 0.621371 : kmh)), unit = us ? 'MPH' : 'KM/H';
    const fuelT = fuel === null ? '--' : Math.round(fuel * 100) + '%', oilT = isNum(d.oil) ? Math.round(tF ? d.oil * 1.8 + 32 : d.oil) + '°' : '--';
    const mode = String(o.mode || 'COMFORT').toUpperCase(), rpmT = String(Math.round(rpm / 50) * 50);
    const gearHot = rpm >= red && blink;

    const scenes = front === null ? [shown] : [sweep.from, sweep.to];
    scenes.forEach((scn) => {
    const at = (x, w) => sceneAt(x) === scn && clear(x, w);
    if (scn === 0) {
        if (at(800, 0) || front !== null) embers(cv, t, sport, bottom, front === null ? null : (x) => at(x, 10));
        const C = SPOT.c, k = (pt, w) => at(X(pt[0]), w);
        if (at(X(SUN[0]), 2 * RAYS[1] * K)) crown(cv, revs, t);
        if (at(X(FUEL[0] + FUEL[2] / 2), FUEL[2] * K)) banner(cv, FUEL, fuel || 0, '#ffc640', fuel !== null && fuel < 0.125 && blink);
        if (at(X(OIL[0] + OIL[2] / 2), OIL[2] * K)) banner(cv, OIL, oilV, '#ff7a22', oilV >= 0.82);
        if (k(C.speed, 120)) { ink(cv, 'g5sc_speed', speed, X(C.speed[0]), Y(C.speed[1]), SUNI); ink(cv, 'g5sc_label', unit, X(C.unit[0]), Y(C.unit[1]), SUNI); }
        if (k(C.rpm, 100)) { ink(cv, 'g5sc_val', rpmT, X(C.rpm[0]), Y(C.rpm[1]), SKY); ink(cv, 'g5sc_label', 'RPM', X(C.rpmL[0]), Y(C.rpmL[1]), SKY); }
        // on the rampart: the gear, the mode, fuel and oil, in the revs' colours (as the cluster's, Dec 16 2026)
        if (k(C.gear, 60)) ink(cv, 'g5sc_gear', gl, X(C.gear[0]), Y(C.gear[1]), gearHot ? [RED, SKY[1]] : SKY);
        if (k([C.mode[0] - 40], 120)) ink(cv, 'g5sc_label', mode, X(C.mode[0] - 94), Y(C.mode[1]), SKY, 'left');
        // (a little further along than the cluster's: the screen's letters are a touch bigger for their scale)
        const fx = X(C.fuel[0] + 34), ox = X(C.oil[0] + 50);
        if (at(fx, 80)) { ink(cv, 'g5sc_val', fuelT, fx, Y(C.fuel[1]), SKY); ink(cv, 'g5sc_label', 'FUEL', fx, Y(C.fuelL[1]), SKY); }
        if (at(ox, 80)) { ink(cv, 'g5sc_val', oilT, ox, Y(C.oil[1]), SKY); ink(cv, 'g5sc_label', 'OIL', ox, Y(C.oilL[1]), SKY); }
    } else {
        if (at(X(HEART[0]), 0)) drums(cv, t);
        const S = SPOT.s;
        if (at(X(SIGN[0] + SIGN[2] / 2), 2 * RING[2] * K)) {
            const sx = X(SIGN[0]), sy = Y(SIGN[1]), sw = SIGN[2] * K, sh = SIGN[3] * K;
            cv.roundRect(sx, sy, sw, sh, 4, '#060b22c0');
            for (let i = 1; i < 9; i++) cv.fillRect(sx + 3, sy + i * sh / 9, sw - 6, 1, '#7ab4ff14');
            cv.strokeRoundRect(sx, sy, sw, sh, 4, 1.5, '#58a8ffb0');
            ring(cv, revs, t);
            bars(cv, fuel || 0, oilV, blink);
            ink(cv, 'g5ss_speed', speed, X(S.speed[0]), Y(S.speed[1]), HOLO);
            ink(cv, 'g5ss_label', unit, X(S.unit[0]), Y(S.unit[1]), HOLOL);
            ink(cv, 'g5ss_val', rpmT, X(S.rpm[0] + 40), Y(S.rpm[1]), HOLO, 'right');
            ink(cv, 'g5ss_label', 'RPM', X(S.rpmL[0] - 18), Y(S.rpmL[1]), HOLOL, 'left');
            ink(cv, 'g5ss_label', fuelT, X(S.fuel[0] - 10), Y(S.fuel[1]), HOLO, 'left');
            ink(cv, 'g5ss_label', 'FUEL', X(S.fuelL[0] + 18), Y(S.fuelL[1]), HOLOL, 'right');
            ink(cv, 'g5ss_label', oilT, X(S.oil[0] - 10), Y(S.oil[1]), HOLO, 'left');
            ink(cv, 'g5ss_label', 'OIL', X(S.oilL[0] + 18), Y(S.oilL[1]), HOLOL, 'right');
        }
        if (at(X(S.gear[0]), 130)) {
            ink(cv, 'g5ss_gear', gl, X(S.gear[0]), Y(S.gear[1]), gearHot ? [RED, HOLO[1]] : HOLO);
            ink(cv, 'g5ss_label', mode, X(S.mode[0]), Y(S.mode[1]), HOLOL);
        }
    }
    });

    player(cv, MUSIC, o.media, sceneAt(MUSIC[0] + MUSIC[2] / 2) === 1, t);
    cv.roundRect(PILL[0], PILL[1], PILL[2], PILL[3], PILL[3] / 2, (sceneAt(PILL[0]) === 1 ? '#8a4aff' : '#ff6a2a') + 'b0');
    cv.text('DESIGN', PILL[0] + PILL[2] / 2, PILL[1] + 19, 16, '#ffffff', { align: 'center', font: 'bold', literal: true });

    if (front !== null) band(cv, front, sweep.to === 1, t, bottom);
    if (o.place) cv.fillRect(0, 0, 12, bottom, '#000000');
    return { styleBtn: [-100, -100, 1], unitsBtn: [X(SPOT.c.speed[0]), Y(SPOT.c.speed[1]), 110], designBtn: PILL, startBtn: PILL };
}

module.exports = { draw, SW };
