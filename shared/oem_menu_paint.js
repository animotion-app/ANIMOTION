'use strict';
/**
 * oem_menu_paint.js - our right-hand menu on BMW's own cluster (oem_menu.js), drawn on the CPU into one RGBA image.
 *
 * BMW takes its own right-hand menu (the media widget, slot 0x200) off the cluster while any layer of ours is on it, so
 * with BMW colour on (oem_tint.js) the menu was gone (the owner, Dec 18 2026). This draws one in its place, in BMW's own
 * layout: the places below are BMW's, measured on the owner's five photos of his M cluster (IMG_1303..1311, each fitted to
 * the panel by the rev numbers to 2-4 px). The image is W x H at PANEL_X, PANEL_Y on the 1920 x 720 panel.
 *
 *   media     the album's cover (a note without one), the title, the artist, the time, a progress line          (BMW's media page)
 *   gear      the gear, big, with the gearbox program beside it, over a line          (BMW's gear page)
 *   g         rings at 0.8 g and 1.2 g and a cross; the dot is a layer of its own      (BMW's g-meter)
 *   oilboost  engine oil temperature and boost, each a bar on its scale               (BMW's page)
 *   sport     the engine's torque and power now, two red bars and their values        (BMW's M Sport cluster)
 *   mode      engine, chassis and steering, each with three bars                      (BMW's drive mode page)
 *   trip      total, "Values since" the reset picked: distance and average speed          (BMW's trip computer)
 *   fuel      average and live consumption: an M car's bar, or the standard dash's curve    (BMW's, both)
 *   temps     oil, coolant and outside temperature                                    (the owner's ask)
 *   tyres     each tyre's pressure and temperature round a car                        (the owner's ask)
 *   off       nothing (BMW's menu can be emptied too)
 * M Hybrid on a plug-in hybrid (HYBRID_PAGES):
 *   battery   the battery's charge, big, with its bar, and the electric range               (BMW's eDRIVE page)
 *   ranges    electric, fuel and total range, a row each                                     (BMW's range page)
 *   power     the electric motor's power: eDRIVE and CHARGE bars, what drives the car        (BMW's power page)
 *   flow      the energy flow: engine, battery, wheels, arrows lit for what moves where      (BMW's energy flow)
 *
 * White text as BMW's; bars, rings and lines in the BMW colour picked (accent), red where BMW has its red zones. On M Sport's
 * centre plate (st.style 'id8') BMW's blue, and the drive mode's top bar red, as BMW's ID8 M Sport cluster.
 * paint(page, st) -> straight RGBA Buffer (W*H*4). Plain Node 8.
 */
const covers = require('./cover_art');
const textRaster = require('./hud_text');
const arabic = require('./arabic');

const W = 400, H = 360, PANEL_X = 1200, PANEL_Y = 170;
const PAGES = ['media', 'gear', 'g', 'oilboost', 'mode', 'trip', 'fuel', 'temps', 'tyres', 'sport', 'off'];
// M Hybrid's menu on a plug-in hybrid (the owner, Dec 25 2026: battery and electric range, fuel and total range, the electric
// power, the engine and the drive mode, "what ever oem bmw hybrids have for their menu", tyre pressures and media)
const HYBRID_PAGES = ['media', 'battery', 'ranges', 'power', 'flow', 'tyres', 'off'];
const BLUE = [64, 150, 255, 255], GREEN = [80, 220, 120, 255];
const WHITE = [242, 242, 238, 255], DIM = [168, 172, 182, 255], TRACK = [96, 100, 110, 220], RED = [214, 38, 34, 255];
const TILE = [26, 30, 40, 235];
// M Sport's centre plate (BMW's ID8 M Sport cluster, st.style 'id8'): BMW's blue for what's lit, its red for the top of a
// drive mode's bars (as BMW's setup view in the middle of that cluster), on the plate's own blue (nothing painted behind)
const ID8_BLUE0 = [70, 160, 255, 255], ID8_RED0 = [232, 36, 56, 255];
let ID8_BLUE = ID8_BLUE0, ID8_RED = ID8_RED0;
/** BMW's blue or red moved to the hue h (0..1) picked in BMW colour, OEM clusters (as the theme's shader: its brightness and depth kept). */
function hued(c, h) {
    if (!(h >= 0)) return c;
    const mx = Math.max(c[0], c[1], c[2]), s = (mx - Math.min(c[0], c[1], c[2])) / mx;
    return [0, 4, 2].map((o) => Math.round(mx * (1 - s + s * clamp(Math.abs(((h * 6 + o) % 6) - 3) - 1, 0, 1)))).concat([c[3]]);
}
let ID8 = false;
// the g-meter's centre and its scale (px per g) in the image, and the dot's size (oem_menu.js moves it)
const G = { cx: 220, cy: 173, pxPerG: 92, dot: 24 };

const isNum = (v) => typeof v === 'number' && isFinite(v);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Straight-alpha "over" of colour c at coverage a (0..1) onto the pixel at byte i. */
function over(buf, i, c, a) {
    const sa = (c[3] / 255) * a;
    if (sa <= 0) return;
    const da = buf[i + 3] / 255, oa = sa + da * (1 - sa);
    for (let k = 0; k < 3; k++) buf[i + k] = Math.round((c[k] * sa + buf[i + k] * da * (1 - sa)) / oa);
    buf[i + 3] = Math.round(oa * 255);
}
/** A segment (x0, y0) - (x1, y1), w wide, round ends, antialiased; fade: alpha from fade[0] at its start to fade[1]. */
function line(buf, x0, y0, x1, y1, w, c, fade) {
    const r = w / 2, minX = Math.max(0, Math.floor(Math.min(x0, x1) - r - 1)), maxX = Math.min(W - 1, Math.ceil(Math.max(x0, x1) + r + 1));
    const minY = Math.max(0, Math.floor(Math.min(y0, y1) - r - 1)), maxY = Math.min(H - 1, Math.ceil(Math.max(y0, y1) + r + 1));
    const dx = x1 - x0, dy = y1 - y0, L2 = Math.max(1e-6, dx * dx + dy * dy);
    for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) {
            const t = clamp(((x + 0.5 - x0) * dx + (y + 0.5 - y0) * dy) / L2, 0, 1);
            const d = Math.hypot(x + 0.5 - (x0 + dx * t), y + 0.5 - (y0 + dy * t));
            const a = clamp(r + 0.5 - d, 0, 1);
            if (a > 0) over(buf, (y * W + x) * 4, c, fade ? a * (fade[0] + (fade[1] - fade[0]) * t) : a);
        }
    }
}
/** A ring at (cx, cy), radius r, w wide, between angles a0..a1 (radians, 0 = right, clockwise; all of it if omitted). */
function arc(buf, cx, cy, r, w, c, a0, a1) {
    const R = r + w / 2 + 1;
    for (let y = Math.max(0, Math.floor(cy - R)); y <= Math.min(H - 1, Math.ceil(cy + R)); y++) {
        for (let x = Math.max(0, Math.floor(cx - R)); x <= Math.min(W - 1, Math.ceil(cx + R)); x++) {
            const px = x + 0.5 - cx, py = y + 0.5 - cy, d = Math.hypot(px, py);
            let a = clamp(w / 2 + 0.5 - Math.abs(d - r), 0, 1);
            if (a <= 0) continue;
            if (a0 !== undefined) {
                let t = Math.atan2(py, px); if (t < 0) t += 2 * Math.PI;
                let s = a0, e = a1; while (s < 0) { s += 2 * Math.PI; e += 2 * Math.PI; }
                if (!((t >= s && t <= e) || (t + 2 * Math.PI >= s && t + 2 * Math.PI <= e))) continue;
            }
            over(buf, (y * W + x) * 4, c, a);
        }
    }
}
function disc(buf, cx, cy, r, c) {
    for (let y = Math.max(0, Math.floor(cy - r - 1)); y <= Math.min(H - 1, Math.ceil(cy + r + 1)); y++) {
        for (let x = Math.max(0, Math.floor(cx - r - 1)); x <= Math.min(W - 1, Math.ceil(cx + r + 1)); x++) {
            const a = clamp(r + 0.5 - Math.hypot(x + 0.5 - cx, y + 0.5 - cy), 0, 1);
            if (a > 0) over(buf, (y * W + x) * 4, c, a);
        }
    }
}
function rect(buf, x, y, w, h, c) {
    for (let j = Math.max(0, Math.round(y)); j < Math.min(H, Math.round(y + h)); j++) {
        for (let i = Math.max(0, Math.round(x)); i < Math.min(W, Math.round(x + w)); i++) over(buf, (j * W + i) * 4, c, 1);
    }
}
/** A rounded box, filled (fill) and / or outlined (stroke, sw wide). */
function rbox(buf, x, y, w, h, r, fill, stroke, sw) {
    for (let j = Math.max(0, Math.floor(y)); j < Math.min(H, Math.ceil(y + h)); j++) {
        for (let i = Math.max(0, Math.floor(x)); i < Math.min(W, Math.ceil(x + w)); i++) {
            const qx = Math.abs(i + 0.5 - (x + w / 2)) - (w / 2 - r), qy = Math.abs(j + 0.5 - (y + h / 2)) - (h / 2 - r);
            const d = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;   // < 0 inside
            if (fill) { const a = clamp(0.5 - d, 0, 1); if (a > 0) over(buf, (j * W + i) * 4, fill, a); }
            if (stroke) { const a = clamp(sw / 2 + 0.5 - Math.abs(d + sw / 2), 0, 1); if (a > 0) over(buf, (j * W + i) * 4, stroke, a); }
        }
    }
}
/** Text s in font, its cell centred on cy; x is its left, centre or right (align). Returns its width. */
function text(buf, s, font, x, cy, c, align) {
    s = String(s);
    const f = textRaster.loadFont(font), tw = Math.ceil(textRaster.measure(s, font, 0));
    const left = Math.round(align === 'right' ? x - tw : align === 'center' ? x - tw / 2 : x), top = Math.round(cy - f.metrics.cellHeight / 2);
    const m = textRaster.mask(W, H, s, { font, align: 'left', offsetY: top, x: left, spacing: 0 });
    for (let i = 0; i < m.length; i++) if (m[i]) over(buf, i * 4, c, m[i] / 255);
    return tw;
}
/** s cut to fit maxW in font, with "..." where it was cut. */
function fit(s, font, maxW) {
    s = String(s || '');
    if (textRaster.measure(s, font, 0) <= maxW) return s;
    while (s.length > 1 && textRaster.measure(s + '...', font, 0) > maxW) s = s.slice(0, -1);
    return s.replace(/\s+$/, '') + '...';
}
/** An Arabic-script title laid out for its font (arabic.js), its end cut with "..." to fit maxW. */
function fitVisual(s, font, maxW) {
    let v = arabic.visual(s);
    if (textRaster.measure(v, font, 0) <= maxW) return v;
    let t = s;
    while (t.length > 1 && textRaster.measure(v, font, 0) > maxW) { t = t.slice(0, -1).replace(/\s+$/, ''); v = arabic.visual(t + '...'); }
    return v;
}
/** Letters our fonts have: accents dropped (é -> e), anything else out. */
function plain(s) {
    let t = String(s || '');
    if (t.normalize) t = t.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return t.replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, '-').replace(/[\u2022\u00b7]/g, '\u00b7')
        .replace(/[^\x20-\x7e\u00b7]/g, '').trim();
}

/** A bar on a scale: the track, the red zone from red (0..1), the value v (0..1) filled in white (BMW's look). */
function scaleBar(buf, x0, x1, y, v, red, accent) {
    line(buf, x0, y, x1, y, 3, TRACK);
    if (isNum(red)) line(buf, x0 + (x1 - x0) * red, y, x1, y, 4, RED);
    if (isNum(v)) { const e = x0 + (x1 - x0) * clamp(v, 0, 1); if (e > x0 + 1) line(buf, x0, y, e, y, 6, accent); }
}

// the pages ---------------------------------------------------------------------------------------------------------

/** A picture (RGB) at (x, y), its corners r round. */
function cover(buf, art, x, y, r) {
    for (let j = 0; j < art.h; j++) {
        for (let i = 0; i < art.w; i++) {
            const qx = Math.max(Math.abs(i + 0.5 - art.w / 2) - art.w / 2 + r, 0), qy = Math.max(Math.abs(j + 0.5 - art.h / 2) - art.h / 2 + r, 0);
            const a = qx && qy ? clamp(r + 0.5 - Math.hypot(qx, qy), 0, 1) : 1, p = (j * art.w + i) * 3;
            if (a > 0) over(buf, ((y + j) * W + x + i) * 4, [art.data[p], art.data[p + 1], art.data[p + 2], 255], a);
        }
    }
}
function pageMedia(buf, st, accent) {
    const m = st.media || {};
    // the song's cover (cover_art.js), else a tile with a note in the colour
    const art = m.cover ? covers.get(m.cover) : null;
    if (art) cover(buf, art, 220 - art.w / 2, 14, 10);
    else {
        rbox(buf, 154, 22, 132, 132, 10, TILE, accent, 3);
        disc(buf, 207, 112, 13, accent); disc(buf, 247, 102, 13, accent);
        line(buf, 219, 112, 219, 58, 5, accent); line(buf, 259, 102, 259, 50, 5, accent); line(buf, 219, 60, 259, 50, 8, accent);
    }
    if (!m.title) { text(buf, 'No media', 'om_text', 220, 214, DIM, 'center'); return; }
    // Arabic script in its own fonts, joined and right to left (arabic.js); a title in letters no font here has gives its
    // place to the artist, so a song that plays never shows as nothing (the owner's car, Dec 27 2026)
    const show = (s, font, y, c) => {
        if (arabic.has(s)) { text(buf, fitVisual(String(s), font + '_ar', 356), font + '_ar', 220, y, c, 'center'); return; }
        // (356: to 398 of the page's 400; at 372 a long name ended cut through a letter. Smaller letters before any are cut off)
        const t = plain(s), f = (font === 'om_title' ? ['om_title', 'om_text', 'om_trip'] : ['om_text', 'om_trip']).filter((k) => textRaster.measure(t, k, 0) <= 356)[0] || 'om_trip';
        text(buf, fit(t, f, 356), f, 220, y, c, 'center');
    };
    const drawn = (s) => arabic.has(s) || !!plain(s);
    const title = drawn(m.title) ? m.title : m.artist, artist = title === m.artist ? '' : m.artist;
    if (drawn(title)) show(title, 'om_title', 214, WHITE); else text(buf, 'Playing', 'om_title', 220, 214, WHITE, 'center');
    if (artist && drawn(artist)) show(artist, 'om_text', 258, DIM);
    if (isNum(m.elapsed)) text(buf, clockOf(m.elapsed), 'om_small', 340, 310, WHITE, 'right');
    line(buf, 37, 342, 340, 342, 2, TRACK);
    if (isNum(m.elapsed) && isNum(m.total) && m.total > 0) line(buf, 37, 342, 37 + 303 * clamp(m.elapsed / m.total, 0, 1), 342, 4, accent);
}
function clockOf(s) { s = Math.max(0, Math.floor(s)); return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); }

function pageGear(buf, st, accent) {
    const g = st.gear || {};
    // BMW's line under it: whole in the colour picked, as the one under the speed (the owner's photo, Dec 27 2026: "half white
    // and a small colour"); with a fade alone BMW's lines are white, so white with the colour at its end
    if (st.picked) line(buf, 20, 240, 378, 240, 3, accent); else line(buf, 20, 240, 378, 240, 3, WHITE, [0.1, 0.9]);
    line(buf, 338, 240, 378, 240, 5, accent);
    // P, R, N alone; automatic: D (or S) big and the gear it is in beside it, as the owner asked ("when im not in manual mode
    // it needs to say D", Dec 18 2026); manual: the gear big, M beside it
    const auto = g.prog === 'D' || g.prog === 'S';
    const big = g.letter || (auto ? g.prog : isNum(g.num) ? String(g.num) : '-');
    const small = g.letter ? '' : auto ? (isNum(g.num) ? String(g.num) : '') : g.prog === 'M' ? 'M' : '';
    const w = Math.ceil(textRaster.measure(big, 'om_gear', 0)), ws = small ? Math.ceil(textRaster.measure(small, 'om_title', 0)) : 0;
    const x = 160 - (w + (small ? 12 + ws : 0)) / 2;
    text(buf, big, 'om_gear', x, 188, WHITE, 'left');
    if (small) text(buf, small, 'om_title', x + w + 12, 204, auto ? DIM : WHITE, 'left');
}

function pageG(buf, st, accent) {
    const cx = G.cx, cy = G.cy;
    line(buf, cx - 133, cy, cx + 133, cy, 2, TRACK); line(buf, cx, cy - 141, cx, cy + 136, 2, TRACK);
    // 1.2 g: four arcs between the axes, as BMW's; 0.8 g: a thin ring in the same four arcs
    for (let q = 0; q < 4; q++) {
        const a = q * Math.PI / 2;
        arc(buf, cx, cy, 110, 7, accent, a + 0.16, a + Math.PI / 2 - 0.16);
        arc(buf, cx, cy, 70, 3, TRACK, a + 0.2, a + Math.PI / 2 - 0.2);
    }
    text(buf, '1.2g', 'om_small', cx + 4, cy - 117, WHITE, 'center');
    text(buf, '0.8g', 'om_small', cx + 2, cy - 68, WHITE, 'center');
}

/** Temperature (C) as shown: C or F. */
function tC(v, F) { return isNum(v) ? Math.round(F ? v * 9 / 5 + 32 : v) : null; }

function pageOilBoost(buf, st, accent) {
    const F = st.units && st.units.temp === 'F', psi = st.units && st.units.pressure === 'psi';
    // oil: 70..130 C, red from 120 (BMW's scale)
    thermo(buf, 126, 74, WHITE);
    text(buf, F ? '°F' : '°C', 'om_text', 301, 84, WHITE, 'center');
    scaleBar(buf, 109, 320, 119, isNum(st.oil) ? (st.oil - 70) / 60 : null, 50 / 60, accent);
    [[70, 109], [100, 222], [130, 330]].forEach(([c, x]) => text(buf, String(tC(c, F)), 'om_small', x, 150, WHITE, 'center'));
    // boost: 0..2 bar (0..30 psi)
    turbo(buf, 127, 205, WHITE);
    text(buf, psi ? 'psi' : 'bar', 'om_text', 294, 215, WHITE, 'center');
    const max = psi ? 30 : 2, b = isNum(st.boost) ? (psi ? st.boost * 14.5038 : st.boost) : null;
    scaleBar(buf, 109, 316, 250, isNum(b) ? Math.max(0, b) / max : null, null, accent);
    (psi ? [['0', 114], ['15', 222], ['30', 331]] : [['0.0', 114], ['1.0', 222], ['2.0', 331]]).forEach(([s, x]) => text(buf, s, 'om_small', x, 278, WHITE, 'center'));
}
function thermo(buf, x, y, c) {
    line(buf, x, y - 16, x, y + 6, 4, c); disc(buf, x, y + 10, 6, c);
    for (let k = 0; k < 3; k++) line(buf, x + 6, y - 12 + k * 7, x + 12, y - 12 + k * 7, 2, c);
    line(buf, x - 13, y + 20, x + 13, y + 20, 2, c);
}
function turbo(buf, x, y, c) { arc(buf, x, y, 11, 3, c, 0.6, 2 * Math.PI); disc(buf, x, y, 4, c); line(buf, x + 9, y - 7, x + 18, y - 14, 3, c); }

const ROWS = [105, 171, 240];
const LEVEL = { EFFICIENT: 1, COMFORT: 1, SPORT: 2, 'SPORT PLUS': 3 };

function pageMode(buf, st, accent) {
    const s = st.setup;
    const rows = [['engine', iconEngine], ['chassis', iconChassis], ['steering', iconWheel]];
    rows.forEach(([k, icon], i) => {
        const y = ROWS[i], v = s ? s[k] || '' : '--', lit = LEVEL[v] || 0;
        icon(buf, 56, y + 4, WHITE);
        text(buf, v, 'om_row', 98, y, WHITE, 'left');
        for (let b = 0; b < 3; b++) {
            const x0 = 94 + b * 94, x1 = x0 + 84;
            // BMW's ID8 M Sport: the lit segments white, the top one red, none past it (the owner's photo, Dec 27 2026)
            if (ID8) { if (b < lit) line(buf, x0, y + 28, x1, y + 28, 5, b === lit - 1 ? ID8_RED : WHITE); continue; }
            line(buf, x0, y + 28, x1, y + 28, 6, b < lit ? accent : TRACK);
        }
    });
}
function iconEngine(buf, x, y, c) { arc(buf, x, y, 14, 3, c, Math.PI * 0.85, Math.PI * 2.15); line(buf, x, y, x + 8, y - 9, 3, c); disc(buf, x, y, 3, c); }
function iconChassis(buf, x, y, c) { line(buf, x - 12, y + 12, x + 12, y - 12, 3, c); for (let k = -2; k <= 2; k++) line(buf, x + k * 4 - 5, y - k * 4 - 5, x + k * 4 + 5, y - k * 4 + 5, 2, c); }
function iconWheel(buf, x, y, c) { arc(buf, x, y, 14, 3, c); disc(buf, x, y, 4, c); line(buf, x - 13, y - 2, x + 13, y - 2, 3, c); line(buf, x, y, x, y + 13, 3, c); }

function pageTemps(buf, st, accent) {
    const F = st.units && st.units.temp === 'F', u = F ? '°F' : '°C';
    const rows = [['OIL', st.oil, 70, 130, 120], ['COOLANT', st.coolant, 50, 130, 115], ['OUTSIDE', st.ambient, null]];
    rows.forEach(([name, v, lo, hi, red], i) => {
        const y = ROWS[i], out = name === 'OUTSIDE';
        // outside to a tenth with its sign, as BMW's own (+9.5 C)
        const t = out ? (isNum(v) ? Math.round((F ? v * 9 / 5 + 32 : v) * 10) / 10 : null) : tC(v, F);
        text(buf, name, 'om_row', 40, y, WHITE, 'left');
        text(buf, (t === null ? '--' : (out && t > 0 ? '+' : '') + (out ? t.toFixed(1) : t)) + u, 'om_row', 368, y, WHITE, 'right');
        if (lo !== null) scaleBar(buf, 40, 368, y + 30, isNum(v) ? (v - lo) / (hi - lo) : null, (red - lo) / (hi - lo), accent);
    });
}

function pageTyres(buf, st, accent) {
    const psi = st.units && st.units.pressure === 'psi', F = st.units && st.units.temp === 'F';
    const ty = st.tyres || { p: {}, t: {} };
    // the car from above
    rbox(buf, 180, 52, 80, 250, 30, null, TRACK, 3);
    line(buf, 188, 110, 252, 110, 3, TRACK); line(buf, 190, 236, 250, 236, 3, TRACK);
    [[172, 84], [268, 84], [172, 248], [268, 248]].forEach(([x, y]) => rbox(buf, x - 6, y - 22, 12, 44, 4, accent, null, 0));
    text(buf, psi ? 'psi' : 'bar', 'om_small', 220, 175, DIM, 'center');
    [['FL', 120, 84], ['FR', 320, 84], ['RL', 120, 248], ['RR', 320, 248]].forEach(([k, x, y]) => {
        const p = ty.p[k], t = ty.t[k];
        text(buf, isNum(p) ? (psi ? String(Math.round(p * 14.5038)) : p.toFixed(1)) : '--', 'om_text', x, y - 12, WHITE, 'center');
        text(buf, isNum(t) ? tC(t, F) + (F ? '°F' : '°C') : '--', 'om_small', x, y + 24, DIM, 'center');
    });
}

// BMW's trip computer and fuel pages (the owner, Dec 26 2026), values from trip.js. Places measured on his photos of the M
// dash (fitted to the panel by the rev numbers to 1-3 px) and a 1 Series customer's of the standard dash (by its outline)
const STEEL = [186, 184, 176, 215], CAST = [70, 72, 78, 190], ICE = [150, 214, 236, 255];
/** A bar's piece x0..x1 at its top, y0..y1, its ends leaning right by slant to the bottom; antialiased sideways. */
function slab(buf, x0, x1, y0, y1, slant, c) {
    for (let y = Math.max(0, y0); y < Math.min(H, y1); y++) {
        const d = slant * (y + 0.5 - y0) / (y1 - y0), a = x0 + d, b = x1 + d;
        for (let x = Math.max(0, Math.floor(a)); x < Math.min(W, Math.ceil(b)); x++) {
            const k = clamp(Math.min(x + 1, b) - Math.max(x, a), 0, 1);
            if (k > 0) over(buf, (y * W + x) * 4, c, k);
        }
    }
}
/** 38719, 31191.8, 29.5: as BMW writes them; -- for none. */
const dec = (v, d) => (isNum(v) ? (d ? v.toFixed(d) : String(Math.round(v))) : '--');
/** BMW's average sign and the value, from x; returns its width. */
function average(buf, v, x, cy) {
    arc(buf, x + 11, cy + 1, 9.5, 2.6, WHITE); line(buf, x + 1, cy + 12, x + 21, cy - 10, 2.4, WHITE);
    return 25 + text(buf, dec(v, 1), 'om_trip', x + 25, cy, WHITE, 'left');
}
/** The live consumption at x (its left, or its right end), BMW's two bold dashes for none. */
function liveCons(buf, v, x, cy, align) {
    if (isNum(v)) { text(buf, dec(v, 1), 'om_trip', x, cy, WHITE, align); return; }
    const l = align === 'right' ? x - 30 : x; rect(buf, l, cy - 1, 13, 5, WHITE); rect(buf, l + 16, cy - 1, 13, 5, WHITE);
}
const CONS_UNIT = { l: 'l/100 km', uk: 'mpg', us: 'mpg', kml: 'km/l' };

function pageTrip(buf, st, accent) {
    const t = st.trip || {}, u = t.dist || 'km', T = 'om_trip';
    let x = 31;
    x += text(buf, 'Total ', T, x, 88, WHITE, 'left');
    x += text(buf, dec(t.total), T, x, 88, WHITE, 'left');
    text(buf, ' ' + u, T, x, 88, WHITE, 'left');
    // BMW's rule: two lines, a thick end and two strokes
    slab(buf, 32, 109, 118, 122, 2, STEEL); slab(buf, 111, 316, 118, 122, 2, STEEL);
    slab(buf, 325, 366, 114, 121, -5, accent); slab(buf, 370, 373, 114, 121, -5, accent); slab(buf, 377, 380, 114, 121, -5, accent);
    text(buf, 'Values since', 'om_trip', 114, 153, WHITE, 'left');
    text(buf, t.what || '--', 'om_text', 115, 192, WHITE, 'left');
    // the distance: a dot, an arrow, a stop
    disc(buf, 126, 244, 3.5, WHITE); line(buf, 130, 244, 146, 244, 4, WHITE);
    for (let k = 0; k < 9; k++) line(buf, 141 + k, 244 - (8 - k), 141 + k, 244 + (8 - k), 1.4, WHITE);
    line(buf, 156, 236, 156, 252, 3, WHITE);
    x = 184; x += text(buf, dec(t.since, 1), T, x, 243, WHITE, 'left'); text(buf, ' ' + u, T, x, 243, WHITE, 'left');
    // the average speed: a dial
    arc(buf, 141, 292, 16, 3.2, WHITE, Math.PI * 0.72, Math.PI * 2.28);
    line(buf, 141, 292, 135, 283, 3.5, WHITE); disc(buf, 141, 292, 3.5, WHITE);
    x = 184; x += text(buf, dec(t.speed, 1), T, x, 291, WHITE, 'left'); text(buf, u === 'mi' ? ' mph' : ' km/h', T, x, 291, WHITE, 'left');
}

function pageFuel(buf, st, accent) { (st.fuelStyle === 'm' ? fuelBar : fuelCurve)(buf, st.trip || {}, accent); }

/** An M car's: a bar from little to much consumption, left to right, the battery (energy recovered) at its left end. */
function fuelBar(buf, t, accent) {
    const c = t.cons || 'l', marks = c === 'l' ? [0, 10, 20, 30] : c === 'kml' ? [30, 20, 10, 0] : [90, 60, 30, 0];
    const X = [131, 201, 270, 339], at = (v) => X[0] + (X[3] - X[0]) * clamp((v - marks[0]) / (marks[3] - marks[0]), 0, 1);
    liveCons(buf, t.now, 86, 124, 'right');
    text(buf, t.nowUnit || CONS_UNIT[c], 'om_trip', 93, 124, WHITE, 'left');
    average(buf, t.avg, 240, 174);
    slab(buf, 57, 119, 205, 211, 5, t.regen ? ICE : STEEL);
    slab(buf, 122, 126, 205, 218, 8, STEEL);
    const now = isNum(t.now) && !t.nowUnit ? at(t.now) : null;
    for (let i = 0; i < 3; i++) {
        const a = X[i], b = X[i + 1] - 4;
        slab(buf, a, b, 204, 218, 9, [150, 148, 141, 205]);
        if (now !== null && now > a) slab(buf, a, Math.min(b, now), 204, 218, 9, accent);     // lit up to the live consumption
    }
    if (isNum(t.avg)) { const m = at(t.avg) - 6; slab(buf, m - 3, m + 15, 200, 218, 12, [12, 13, 18, 255]); slab(buf, m, m + 12, 200, 218, 12, WHITE); }
    marks.forEach((m, i) => text(buf, String(m), 'om_small', [138, 211, 282, 343][i], 238, WHITE, 'center'));
    rbox(buf, 57, 231, 39, 24, 3, null, ICE, 2.5); rect(buf, 63, 228, 7, 3, ICE); rect(buf, 83, 228, 7, 3, ICE);
    line(buf, 64, 243, 71, 243, 2.5, ICE); line(buf, 81, 243, 89, 243, 2.5, ICE); line(buf, 85, 239, 85, 247, 2.5, ICE);
}

// the standard dash's curve: its outer edge and the band's inner edge, [x, y] down the page
/** Points down the page, a smooth line through them (Catmull-Rom, four steps between each two). */
function smooth(P) {
    const out = [P[0]], n = P.length;
    for (let i = 0; i < n - 1; i++) {
        const a = P[Math.max(0, i - 1)], b = P[i], c = P[i + 1], d = P[Math.min(n - 1, i + 2)];
        for (let s = 1; s <= 4; s++) {
            const t = s / 4, f = (k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t * t * t);
            out.push([f(0), f(1)]);
        }
    }
    return out;
}
const CURVE = smooth([[207, 81], [229, 101], [250, 122], [266, 145], [280, 167], [287, 183], [288, 195], [285, 210], [277, 229], [265, 250], [250, 275], [233, 303]]);
const INNER = smooth([[171, 81], [200, 109], [225, 133], [245, 157], [255, 177], [257, 192], [253, 215], [240, 245], [222, 272], [200, 303]]);
const xAt = (P, y) => { for (let i = 1; i < P.length; i++) if (y <= P[i][1]) return P[i - 1][0] + (P[i][0] - P[i - 1][0]) * (y - P[i - 1][1]) / (P[i][1] - P[i - 1][1]); return P[P.length - 1][0]; };
/** The standard dash's: more consumption further up, a pointer at the average, the band lit up to the live value. */
function fuelCurve(buf, t, accent) {
    const c = t.cons || 'l', marks = c === 'l' ? [0, 10, 20] : c === 'kml' ? [30, 15, 0] : [60, 30, 0];
    const Y0 = 303, Y1 = 81, at = (v) => Y0 + (Y1 - Y0) * clamp((v - marks[0]) / (marks[2] - marks[0]), 0, 1);
    const now = isNum(t.now) && !t.nowUnit ? at(t.now) : null;
    for (let y = Y1; y < Y0; y++) {
        const a = xAt(INNER, y), b = xAt(CURVE, y), lit = now !== null && y >= now;
        for (let x = Math.floor(a); x < Math.ceil(b); x++) {
            const k = clamp(Math.min(x + 1, b) - Math.max(x, a), 0, 1);
            if (k <= 0) continue;
            over(buf, (y * W + x) * 4, CAST, k);
            if (lit) over(buf, (y * W + x) * 4, [accent[0], accent[1], accent[2], 235], k * (0.25 + 0.65 * (x - a) / (b - a)));
        }
    }
    line(buf, 169, Y1, 207, Y1, 4, WHITE); line(buf, 198, Y0, 233, Y0, 4, WHITE);
    for (let i = 1; i < CURVE.length; i++) line(buf, CURVE[i - 1][0], CURVE[i - 1][1], CURVE[i][0], CURVE[i][1], 4, WHITE);
    [[247, 256, 138], [273, 283, 193], [253, 264, 246]].forEach(([a, b, y]) => line(buf, a, y, b, y, 2.5, WHITE));
    text(buf, String(marks[2]), 'om_small', 147, 76, WHITE, 'right'); text(buf, String(marks[1]), 'om_small', 231, 184, WHITE, 'right'); text(buf, String(marks[0]), 'om_small', 184, 289, WHITE, 'right');
    liveCons(buf, t.now, 86, 182, 'left');
    text(buf, t.nowUnit || CONS_UNIT[c], 'om_small', 87, 217, WHITE, 'left');
    let y = 195;
    if (isNum(t.avg)) { y = at(t.avg); const e = xAt(CURVE, y); slab(buf, e - 40, e, Math.round(y) - 4, Math.round(y) + 5, -4, WHITE); }
    average(buf, t.avg, Math.round(xAt(CURVE, y)) + 13, Math.round(clamp(y - 6, 70, 310)));
}

// the hybrid pages ---------------------------------------------------------------------------------------------------
const dist = (st) => (st.units && st.units.dist) || 'mi';
const num = (v) => (isNum(v) ? String(Math.round(v)) : '--');
function battIcon(buf, x, y, w, h, v, c) {
    rbox(buf, x, y, w, h, 5, null, c, 3);
    rect(buf, x + w, y + h * 0.3, 6, h * 0.4, c);
    if (isNum(v)) rbox(buf, x + 5, y + 5, Math.max(0, (w - 10) * clamp(v, 0, 1)), h - 10, 3, v < 0.15 ? RED : c, null, 0);
}
// (the gear letter sits at the menu's left middle, x < 210 and y 140..235 of it: the hybrid pages keep clear of it)
function pageBattery(buf, st, accent) {
    const h = st.hybrid || {};
    battIcon(buf, 40, 46, 86, 44, isNum(h.soc) ? h.soc / 100 : null, accent);
    const w = text(buf, num(h.soc), 'om_gear', 160, 70, WHITE, 'left');
    text(buf, '%', 'om_title', 168 + w, 86, WHITE, 'left');
    text(buf, 'BATTERY', 'om_small', 226, 158, DIM, 'left');
    scaleBar(buf, 226, 368, 196, isNum(h.soc) ? h.soc / 100 : null, null, accent);
    text(buf, 'ELECTRIC RANGE', 'om_text', 40, 262, DIM, 'left');
    text(buf, num(h.eRange) + ' ' + dist(st), 'om_title', 368, 312, WHITE, 'right');
}
function pageRanges(buf, st, accent) {
    const h = st.hybrid || {}, u = ' ' + dist(st);
    const total = isNum(h.eRange) || isNum(h.fuelRange) ? (h.eRange || 0) + (h.fuelRange || 0) : null;
    [['ELECTRIC', h.eRange, accent, 50], ['FUEL', h.fuelRange, WHITE, 112]].forEach(([name, v, c, y]) => {
        text(buf, name, 'om_text', 40, y, DIM, 'left'); text(buf, num(v) + u, 'om_text', 368, y, c, 'right');
        line(buf, 40, y + 28, 368, y + 28, 2, TRACK);
    });
    text(buf, 'TOTAL', 'om_text', 40, 268, DIM, 'left');
    text(buf, num(total) + u, 'om_title', 368, 312, WHITE, 'right');
}
/** BMW's M Sport power page: the engine's torque and power now, each a red bar (with BMW's two slashes at its end) and
 *  its value (the video of BMW's cluster while driving, Dec 27 2026) */
function pageSport(buf, st) {
    const s = st.sport || {}, us = !!s.us;
    const rows = [[s.tqP, isNum(s.tq) ? Math.round(us ? s.tq * 0.737562 : s.tq) + (us ? ' lb-ft' : ' Nm') : '--'],
        [s.pwP, isNum(s.pw) ? Math.round(s.pw * 1.34102) + ' hp' : '--']];
    rows.forEach(([p, label], i) => {
        const y = 148 + i * 66, x0 = 34, x1 = 212, e = x0 + (x1 - x0) * clamp(isNum(p) ? p / 100 : 0, 0, 1);
        line(buf, x0, y, x1, y, 14, [120, 22, 34, 150]);
        if (e > x0 + 2) { line(buf, x0, y, e, y, 14, ID8_RED); line(buf, e - 3, y + 7, e + 3, y - 7, 3, [255, 120, 130, 255]); line(buf, e + 5, y + 7, e + 11, y - 7, 3, [255, 120, 130, 255]); }
        text(buf, label, 'om_text', 244, y, WHITE, 'left');
    });
}
function pagePower(buf, st, accent) {
    const h = st.hybrid || {};
    text(buf, h.state || '--', 'om_title', 368, 40, WHITE, 'right');
    text(buf, 'eDRIVE', 'om_text', 40, 96, DIM, 'left'); text(buf, isNum(h.drive) ? Math.round(h.drive * 100) + ' %' : '--', 'om_text', 368, 96, WHITE, 'right');
    scaleBar(buf, 40, 368, 128, isNum(h.drive) ? h.drive : null, null, accent);
    text(buf, 'CHARGE', 'om_text', 40, 262, DIM, 'left'); text(buf, isNum(h.charge) ? Math.round(h.charge * 100) + ' %' : '--', 'om_text', 368, 262, WHITE, 'right');
    scaleBar(buf, 40, 368, 294, isNum(h.charge) ? h.charge : null, null, BLUE);
}
function arrow(buf, x0, y0, x1, y1, c) {
    line(buf, x0, y0, x1, y1, 5, c);
    const a = Math.atan2(y1 - y0, x1 - x0), k = 16;
    line(buf, x1, y1, x1 - k * Math.cos(a - 0.5), y1 - k * Math.sin(a - 0.5), 5, c);
    line(buf, x1, y1, x1 - k * Math.cos(a + 0.5), y1 - k * Math.sin(a + 0.5), 5, c);
}
function pageFlow(buf, st, accent) {
    const h = st.hybrid || {}, on = (b) => (b ? accent : TRACK);
    // the engine top left, the battery bottom left, the wheels right (BMW's energy flow)
    rbox(buf, 30, 16, 150, 70, 12, TILE, on(h.engine), 3); text(buf, 'ENGINE', 'om_small', 105, 38, WHITE, 'center'); text(buf, h.engine ? 'ON' : 'OFF', 'om_row', 105, 66, h.engine ? WHITE : DIM, 'center');
    rbox(buf, 30, 246, 150, 70, 12, TILE, on(h.drive > 0.03 || h.charge > 0.03), 3); battIcon(buf, 50, 266, 50, 28, isNum(h.soc) ? h.soc / 100 : null, accent);
    text(buf, num(h.soc) + '%', 'om_row', 146, 280, WHITE, 'center');
    rbox(buf, 262, 138, 116, 80, 12, TILE, WHITE, 3); text(buf, 'WHEELS', 'om_small', 320, 178, WHITE, 'center');
    if (h.engine) arrow(buf, 186, 60, 262, 150, accent); else line(buf, 186, 60, 262, 150, 3, TRACK);
    if (h.charge > 0.03) arrow(buf, 262, 206, 186, 270, BLUE);
    else if (h.drive > 0.03) arrow(buf, 186, 270, 262, 206, GREEN); else line(buf, 186, 270, 262, 206, 3, TRACK);
    text(buf, h.mode || '', 'om_title', 368, 340, WHITE, 'right');
}

/** Waze's page: nothing (its map shows there), or with no map to show what it is waiting for (hud.js _wazeHint), in the plate's middle. */
function pageWaze(buf, st) {
    if (!st.waze) return;
    const l = [''];
    String(st.waze).split(' ').forEach((w) => {
        const t = l[l.length - 1] ? l[l.length - 1] + ' ' + w : w;
        if (l[l.length - 1] && textRaster.measure(t, 'om_text', 0) > 372) l.push(w); else l[l.length - 1] = t;
    });
    const n = Math.min(l.length, 5), y0 = 180 - (n * 38 + 10) / 2;
    text(buf, 'WAZE', 'om_title', 190, y0, WHITE, 'center');
    l.slice(0, n).forEach((t, i) => text(buf, fit(t, 'om_text', 372), 'om_text', 190, y0 + 48 + i * 38, DIM, 'center'));
}

const PAINT = { waze: pageWaze, sport: pageSport, trip: pageTrip, fuel: pageFuel, battery: pageBattery, ranges: pageRanges, power: pagePower, flow: pageFlow, media: pageMedia, gear: pageGear, g: pageG, oilboost: pageOilBoost, mode: pageMode, temps: pageTemps, tyres: pageTyres };

/** The page drawn: page (one of PAGES), st { accent [r,g,b], units {temp, pressure}, media, gear, oil, coolant, ambient, boost, tyres, setup, trip (trip.js values()), fuelStyle ('m' or 'curve') }. */
function paint(page, st) {
    const buf = Buffer.alloc(W * H * 4, 0);
    const f = PAINT[page];
    ID8 = !!(st && st.style === 'id8');
    const tn = (st && st.tint) || []; ID8_BLUE = hued(ID8_BLUE0, tn[0]); ID8_RED = hued(ID8_RED0, tn[1]);
    if (f) f(buf, st || {}, ID8 ? ID8_BLUE : st && st.accent ? [st.accent[0], st.accent[1], st.accent[2], 255] : WHITE);
    return buf;
}

/** The g-meter's dot (G.dot square, red as BMW's). */
function dot() {
    const n = G.dot, buf = Buffer.alloc(n * n * 4, 0);
    for (let y = 0; y < n; y++) {
        for (let x = 0; x < n; x++) {
            const a = clamp(n / 2 - 3 + 0.5 - Math.hypot(x + 0.5 - n / 2, y + 0.5 - n / 2), 0, 1);
            if (a > 0) over(buf, (y * n + x) * 4, [232, 30, 36, 255], a);
        }
    }
    return buf;
}

module.exports = { hued, paint, dot, PAGES, HYBRID_PAGES, W, H, PANEL_X, PANEL_Y, G, plain };
