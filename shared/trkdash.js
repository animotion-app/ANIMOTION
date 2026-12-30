'use strict';
const ML = require('./mlights'), { share } = require('./msdash');
/**
 * ID8 Track (Dec 26 2026): BMW's ID8 M Sport cluster in its Track view (the owner, with BMCM's photos: "this will be id8
 * track cluster the left hand side will be the rotating menu so all bmw menus waze but then the speedo need to also come
 * back with the rotate"; "when the speedo returns there needs to be a animation closing the menu"). The picture is redrawn
 * from those photos (tools/bake_trk_art.py); live here, on Wasteland's tick (hud.js _wlTick):
 *
 *   The left side turns with BC (hud.js: the menu's pages 'speedo', 'waze', then ours): the speedo (BMW's speed rail, lit
 *   from 0 to the speed, its numbers, the fuel bar beside it), or BMW's big left plate with a page or Waze in it (the fuel bar
 *   beside the oil's). Between the two the plate sweeps open or shut along its own slant, a cyan edge running with it.
 *   The rev band lights red from 0 to the revs with a white leading edge; BMW's redline beside the rail: two yellow marks, then red
 *   to the 8 (hud.js _bmwRed), the yellow flashing past it. The oil and fuel bars light from their foot.
 *
 * trksky: the panel above BMW's strip (1920 x 660), one R8 atlas (hud/art/trk-sky). u_cm: .y the left side (0 speedo .. 1
 * the plate, eased by hud.js), .z the redline /8000 (its 0..8 scale), .w the red mark; u_nv, u_hy, u_hz, u_ha as Wasteland's;
 * u_wzw the Waze window (declared here: the cut is this shader's, inside the plate).
 */
const LW = 1920, LH = 660, AT_H = 1425;
// B's left plate, clockwise (tools/bake_trk_art.py L_PLATE): Waze fills it, cut to its edges here
const PLATE = [[199.8, 161.5], [784.4, 161.5], [536, 580], [167, 580, 33], [60.2, 401.5]];
const MAP_RECT = [60, 160, 726, 421];                    // the plate's bounds
// Waze's arrow: 60 % down (its place in every theme) and midway between the plate's slanting sides at that height
const MAP_ARROW = [351, 467];
const f = (n) => (+n).toFixed(4);
const SPEEDS = { us: [0, 20, 40, 60, 80, 100, 120, 160, 200], metric: [0, 30, 60, 90, 120, 150, 210, 270, 330] };
const SPEEDS2 = { us: [0, 20, 40, 60, 80, 100, 120, 160], metric: [0, 30, 60, 90, 120, 150, 200, 260] };
// the maps (bake_trk_art.py MAPS, pack()): panel x from, atlas x at (half size, rows 855..1139 from y 90)
const MAP = { rev: [1060, 940, 255], rail: [380, 1195, 170], oil: [1380, 1365, 90], fuelA: [340, 1455, 80], fuelB: [1520, 1535, 90], ticks: [1060, 1625, 255] };
// a car that shows °F: 300, °F, 210, 120 over the oil's own labels (bake_trk_art.py DEG): panel x, y, w, h; in the file x, y
const DEG = [[1427, 426, 82, 28, 1826, 1270], [1436, 466, 40, 28, 1826, 1300], [1386, 504, 70, 28, 1826, 1330], [1335, 582, 82, 28, 1826, 1360]];
// each scale's heights on the panel: its 0 first, then every number (bake_trk_art.py: V rev, V speed), and the gauges' foot, top
const REV_Y = [608, 551, 493, 436, 378, 320, 265, 210, 155], SPEED_Y = [603, 545, 487, 429, 371, 313, 259, 205, 150];
const GAUGE_Y = { oil: [607.6, 431.0], fuelA: [598.3, 421.3], fuelB: [609.4, 432.6] };
// Every car its own scales, as ID8's (shared/msdash.js KINDS; tools/bake_trk_art.py has the same heights)
const even = (n) => Array.from({ length: n + 1 }, (q, k) => 608 - 453 / n * k), SY2 = [603, 530.5, 458, 385.5, 313, 258.7, 204.3, 150];
const KINDS = {
    m: { art: 'trk-sky', SPEEDS, top: 8, sy: SPEED_Y, ry: REV_Y, red: { at: [8, 155.5], px: 55, end: 7.93, yellow: true } },
    p: { art: 'trk-skyp', SPEEDS: SPEEDS2, top: 7.5, sy: SY2, ry: even(7).concat(122.6), red: { at: [7, 155.5], px: 453 / 7, end: 6.94 } },
    d: { art: 'trk-skyd', SPEEDS: SPEEDS2, top: 6, sy: SY2, ry: even(6), red: { at: [6, 155.5], px: 75.5, end: 5.95 } },
};
/** GLSL: 0..1 along a scale at p.y (a map of positions blended towards 0 at its edge and lit specks there, Dec 27 2026); top: the
 *  last number's worth (7.5: half a thousand past the 7) */
const along = (Y, top) => { top = top || Y.length - 1; return '((' + Y.slice(1).map((y, i) => 'clamp((' + f(Y[i]) + ' - p.y) / ' + f(Y[i] - y) + ', 0.0, 1.0)' + (i + 1 > top ? ' * ' + f(top - i) : '')).join(' + ') + ') / ' + f(top) + ')'; };
/** where height y is along a scale, 0..1 */
const fracAt = (Y, top, y) => Y.slice(1).reduce((n, q, i) => n + Math.min(1, Math.max(0, (Y[i] - y) / (Y[i] - q))) * Math.min(1, top - i), 0) / top;
const SLANT = 0.58;                                        // the plate's right edge: x + 0.58 y is about constant along it
const SWEEP = [250.0, 1210.0];                             // x + 0.58 y from the plate's left tip to the far corner of the left side

// (each map read inside its own columns: the next one's or the picture's never blends in at its edge)
const mp = (k) => 'tx(vec2(' + f(MAP[k][1]) + ' + clamp((p.x - ' + f(MAP[k][0]) + ') * 0.5, 0.5, ' + f(MAP[k][2] - 0.5) + '), ' + '810.0 + clamp(p.y * 0.5, 45.5, 329.5)))';

// a plug-in hybrid's own words (bake_trk_art.py HY): panel x, y, w, h; in the file x, y; and its power meter's READY, at the scale's 2
const HY = { bat: [1360, 428, 150, 184, 1672, 1142], eDRIVE: [1472, 196, 92, 28, 1826, 1142], READY: [1296, 479, 92, 28, 1826, 1174], CHARGE: [1259, 537, 92, 28, 1826, 1206], ePOWER: [1357, 92, 92, 28, 1826, 1238] };
const READY = 0.25, FOOT = 0.125;                          // (FOOT: the band's own foot, at the scale's 1: full charge)
/** GLSL: a word's alpha at p */
const word = (k) => { const [x, y, w, h, ax, ay] = Array.isArray(k) ? k : HY[k]; return '(p.x > ' + f(x) + ' && p.x < ' + f(x + w) + ' && p.y > ' + f(y) + ' && p.y < ' + f(y + h) + ' ? tx(p - vec2(' + f(x - ax) + ', ' + f(y - ay) + ')) : 0.0)'; };

const PW_TICKS = [493, 408.5, 324, 239.5, 155.5];             // a plug-in hybrid's power meter: READY, 25, 50, 75, 100 %

/** The shader for one kind of car ('m', 'p', 'd'). */
function sky(kind) {
const K = KINDS[kind], M = kind === 'm', RDY = M ? READY : fracAt(K.ry, K.top, 493), FT = M ? FOOT : fracAt(K.ry, K.top, 551), R = K.red;
return [
    'precision highp float;',
    'uniform sampler2D u_ctex;', 'uniform float u_clock;', 'uniform vec4 u_cm;', 'uniform vec4 u_tc;', 'uniform vec4 u_nv;', 'uniform vec4 u_hy;', 'uniform vec4 u_hz;', 'uniform vec4 u_ha;',
    'uniform vec4 u_wzw;', 'uniform vec4 u_wzc;', 'uniform vec4 u_bw;',
    'varying vec2 v_uv;',
    'float tx(vec2 q) { return texture2D(u_ctex, q / vec2(' + f(LW) + ', ' + f(AT_H) + ')).r; }',
    'vec3 ycc(float Y, float cb, float cr) { cb -= 0.502; cr -= 0.502; float ck = smoothstep(0.015, 0.09, Y); cb *= ck; cr *= ck; return clamp(vec3(Y + 1.402 * cr, Y - 0.344 * cb - 0.714 * cr, Y + 1.772 * cb), 0.0, 1.0); }',
    ML.HUE,
    'void main() {',
    '    vec2 p = v_uv * vec2(' + f(LW) + ', ' + f(LH) + ');',
    '    float t = u_clock, st = clamp(u_cm.y, 0.0, 1.0);',
    // B everywhere
    '    vec2 h = clamp(p * 0.5, vec2(0.5, 45.5), vec2(959.5, 329.5));',
    '    vec3 col = ycc(p.y < 90.0 ? 0.0 : tx(vec2(p.x, clamp(p.y - 90.0, 0.5, 569.5))), tx(vec2(h.x, 525.0 + h.y)), tx(vec2(960.0 + h.x, 525.0 + h.y)));',
    // the left side: A over x 0..819, swept away along the plate's slant as the plate opens (and back as it shuts)
    '    float sw = p.x + ' + f(SLANT) + ' * p.y, edge = mix(' + f(SWEEP[0] - 30) + ', ' + f(SWEEP[1] + 30) + ', st);',
    '    float showB = smoothstep(edge + 5.0, edge - 5.0, sw);',
    '    float moving = st * (1.0 - st) * 4.0;',
    '    if (p.x < 820.0) {',
    // the fuel's 0 up and left while BMW's speed limit sign shows, whole beside it (as ID8's, msdash.js; it had lost its corner to the sign)
    '        vec2 pa = p; bool cut = false;',
    '        if (u_bw.y > 0.5 && p.x > 486.0 && p.x < 522.0 && p.y > 563.0 && p.y < 601.0) { if (p.x < 511.5 && p.y < 589.5) pa += vec2(10.0, 11.0); else cut = p.x > 493.0 && p.y > 573.0; }',
    '        vec2 ha = vec2(clamp(pa.x * 0.5 - 175.0, 0.5, 234.5), 810.0 + clamp(pa.y * 0.5, 45.5, 329.5));',
    '        vec3 ca = p.x < 350.0 || p.y < 90.0 || cut ? vec3(0.0) : ycc(tx(vec2(pa.x - 350.0, 765.0 + min(pa.y, 659.5))), tx(vec2(470.0 + ha.x, ha.y)), tx(vec2(705.0 + ha.x, ha.y)));',
    // the speed rail lit from 0 to the speed, a white mark at it (A)
    '        float rl = ' + mp('rail') + ';',
    '        if (rl > 0.5 && p.x > 380.0 && p.x < 720.0) {',
    '            float u = ' + along(K.sy) + ', v = u_nv.x, lum = max(max(ca.r, ca.g), ca.b);',
    '            float on = smoothstep(v + 0.004, v - 0.002, u) * step(0.001, v + u * 0.0);',
    // (his car, Dec 26: the lit rail didn't show; now the rail bright cyan-white to the speed with a soft glow round it)
    '            float ln = smoothstep(0.15, 0.5, lum) * smoothstep(604.0, 588.0, p.y);',
    '            ca = mix(ca, mix(ca * 0.5, vec3(0.62, 0.96, 1.0), on), ln);',   // above the speed dimmed, up to it bright
    '            ca += vec3(1.0) * exp(-abs(u - v) * 160.0) * ln * step(0.002, v);',   // (only the rail's own pixels: the map's blended border would light an outline)
    '        }',
    // the speed numbers and unit: km/h or mph (A)
    '        if (p.x > 400.0 && p.x < 699.0 && p.y > 90.0 && p.y < 639.0) {',
    '            float lo = step(365.0, p.y);',                         // each set in two halves side by side
    '            vec2 nq = vec2(470.0 + p.x - 400.0 + lo * 300.0, 1140.0 + p.y - 90.0 - lo * 275.0);',
    '            float n = mix(tx(nq + vec2(600.0, 0.0)), tx(nq), u_ha.y);',
    '            ca = mix(ca, vec3(0.93, 0.94, 0.95), n);',
    '        }',
    // A's fuel bar lit from its foot
    '        float fa = ' + mp('fuelA') + ';',
    '        if (fa > 0.5 && p.x > 340.0 && p.x < 500.0) ca *= mix(0.60, 1.0, smoothstep(u_nv.w + 0.006, u_nv.w - 0.006, ' + along(GAUGE_Y.fuelA) + '));',
    '        col = mix(ca, col, showB);',
    '        col += vec3(0.25, 0.85, 1.0) * exp(-abs(sw - edge) / 4.0) * moving * step(' + f(SWEEP[0] - 40) + ', sw) * 0.9;',
    '    }',
    // B's fuel bar (beside the oil's): only with the plate open, lit from its foot
    '    if (p.x > 1520.0 && p.x < 1720.0 && p.y > 400.0 && p.y < 640.0) {',
    '        float fb = ' + mp('fuelB') + ';',
    '        if (fb > 0.5 && p.x < 1700.0) col *= mix(0.60, 1.0, smoothstep(u_nv.w + 0.006, u_nv.w - 0.006, ' + along(GAUGE_Y.fuelB) + '));',
    // hidden with the plate shut: B's fuel bar and what lies right of the oil bar, never the oil bar itself (his car, Dec 26:
    // the oil bar's top was cut off by this box)
    '        float hide = max(step(0.002, fb), step(1556.0 - (p.y - 429.0) * 0.626, p.x));',
    '        col *= mix(1.0, smoothstep(0.35, 0.9, st), hide);',
    '    }',
    // a plug-in hybrid (u_hz.x): the oil's labels make way for the battery's, its thin line's red and blue ends for plain white;
    // with the engine off (ev) the revs' numbers for BMW's power meter: CHARGE below READY, eDRIVE above
    '    float ev = u_hz.x * (1.0 - u_hy.x);',
    '    if (u_hz.x > 0.001 && p.x > 1340.0 && p.x < 1560.0 && p.y > 426.0 && p.y < 614.0) {',
    '        float gx = p.x + 0.618 * (p.y - 431.0);',                                    // the bar's left edge at 1521.9, its line 1540..1546
    '        float lab = step(1420.0, gx) * step(gx, 1518.0);',
    '        col *= 1.0 - lab * u_hz.x;',
    '        col = mix(col, vec3(0.90, 0.91, 0.92) * smoothstep(0.05, 0.75, max(max(col.r, col.g), col.b)), step(1538.9, gx) * step(gx, 1549.0) * u_hz.x);',
    '        col = mix(col, vec3(0.93, 0.94, 0.95), ' + word('bat') + ' * u_hz.x);',
    '    }',
    // °F (u_ha.z): BMW's 300, 210 and 120 in the °C labels' place
    '    float dF = u_ha.z * (1.0 - u_hz.x);',
    '    if (dF > 0.001 && p.x > 1334.0 && p.x < 1520.0 && p.y > 425.0 && p.y < 612.0) {',
    '        float gx = p.x + 0.618 * (p.y - 431.0);',
    // (the oil can between the 100 and the 50 stays)
    '        col *= 1.0 - dF * step(1420.0, gx) * step(gx, 1518.0) * step(8.0, abs(p.y - 551.0) - 14.0);',
    '        col = mix(col, vec3(0.93, 0.94, 0.95), (' + DEG.map(word).join(' + ') + ') * dF);',
    '    }',
    '    if (ev > 0.001 && p.x > 1170.0 && p.x < 1580.0 && p.y > 88.0 && p.y < 624.0) {',
    '        float rx = p.x - (1494.3 - 0.6125 * (p.y - 140.0));',                         // from the rail's outer edge
    '        col *= 1.0 - ev * max(step(3.0, rx) * step(rx, 64.0) * step(130.0, p.y), step(1325.0, p.x) * step(p.x, 1482.0) * step(p.y, 117.0));',
    // (the revs' ticks make way for the meter's own; an M car's stand where READY does)
    M ? '' : [
    '        float sx = p.x + 0.6125 * (p.y - 140.0), inn = smoothstep(1440.6, 1441.6, sx) * smoothstep(1472.6, 1471.6, sx) * step(153.0, p.y) * step(p.y, 556.0);',
    '        float tk = ' + PW_TICKS.map((y) => 'smoothstep(3.8, 2.8, abs(p.y - ' + f(y) + '))').join(' + ') + ';',
    '        col = mix(col, vec3(0.77, 0.24, 0.33) * min(tk, 1.0) * smoothstep(1443.5, 1444.5, sx), inn * ev);'].join('\n'),
    '        float n = ' + ['eDRIVE', 'READY', 'CHARGE', 'ePOWER'].map(word).join(' + ') + ';',
    '        col = mix(col, mix(vec3(0.62, 0.84, 1.0), vec3(0.92, 0.94, 0.96), step(p.y, 520.0) * step(460.0, p.y)), n * ev);',
    '    }',
    // the oil bar (a plug-in hybrid: the battery, blue-white), lit from its foot
    '    float ob = p.x > 1380.0 && p.x < 1560.0 ? ' + mp('oil') + ' : 0.0;',
    '    if (ob > 0.5) {',
    '        float oil = clamp((110.0 * u_nv.z - 10.0) / 100.0, 0.0, 1.0), lv = mix(oil, u_hy.w, u_hz.x);',
    '        float on = smoothstep(lv + 0.006, lv - 0.006, ' + along(GAUGE_Y.oil) + ');',
    '        col *= mix(0.60, 1.0, on);',
    '        col = mix(col, col * vec3(0.55, 0.85, 1.25), on * u_hz.x);',
    '    }',
    // the rev band: lit red to the revs, a white leading edge. As the power meter: from READY
    // up blue as the motor drives, down cyan as it charges (as ID8's, shared/msdash.js)
    '    float rv = u_nv.y, R8 = u_cm.z * 8.0;',
    '    float pw = ' + (M ? f(RDY) + ' + ' + f(1 - RDY) + ' * u_hy.y' : share(PW_TICKS.map((y) => fracAt(K.ry, K.top, y)))) + ' - ' + f(RDY - FT) + ' * u_hy.z;',
    '    if (p.x > 1060.0 && p.x < 1570.0) {',
    '        float bv = ' + mp('rev') + ';',
    '        if (bv > 0.5) {',
    '            float u = ' + along(K.ry, K.top) + ';',
    '            float val = mix(rv, pw, ev), org = ' + f(RDY) + ' * ev, lo = min(org, val), hi = max(org, val);',
    '            float lit = mix(1.0, smoothstep(lo - 0.004, lo + 0.002, u), step(0.001, ev)) * smoothstep(hi + 0.004, hi - 0.002, u) * step(0.003, hi - lo);',
    '            vec3 lc = mix(mix(vec3(1.0, 0.10, 0.18), vec3(1.0, 0.22, 0.16), step(R8 / ' + f(K.top) + ', u)), mix(vec3(0.20, 0.62, 1.0), vec3(0.25, 0.95, 1.0), step(u, ' + f(RDY) + ')), ev);',
    '            float cov = smoothstep(0.03, 0.16, max(max(col.r, col.g), col.b));',   // the picture's own smooth edge (the map is half size)
    '            col = mix(col, lc * (0.72 + 0.4 * u), lit * 0.9 * cov);',
    '            col += mix(vec3(1.0, 0.75, 0.75), vec3(0.80, 0.93, 1.0), ev) * exp(-abs(u - val) * 170.0) * step(0.003, val) * 0.8 * cov;',
    '        }',
    // BMW's redline, beside the rail: yellow for 630 rpm up to the red mark, cut in two by the tick, then red to the 8 (as ID8's,
    // shared/msdash.js, mirrored; 155.5 px down at 8, 55 px a thousand)
    '        if (p.y > 156.0 && p.y < ' + (M ? '500.0' : '345.0') + ') {',
    // (the other cars': only red, from its mark)
    '            float up = 0.15 * clamp(R8 - 6.2, 0.0, 1.0), ry = ' + (M ? 'p.y < 319.5 ? 8.0 - (p.y - 155.5) / 55.0 : 5.0 - (p.y - 319.5) / 57.9' : f(R.at[0]) + ' - (p.y - ' + f(R.at[1]) + ') / ' + f(R.px)) + ', lo = R8' + (R.yellow ? ' - 0.48' : '') + ', d = 1433.2 - 0.6125 * (p.y - 200.0) - p.x, e = 0.5 / ' + f(R.px) + ';',
    '            float mk = smoothstep(1.6, 2.6, d) * smoothstep(9.9, 8.9, d) * step(0.5, R8) * (1.0 - ev) * smoothstep(3.2, 4.2, abs(fract(ry + 0.5) - 0.5) * ' + f(R.px) + ') * smoothstep(' + f(R.end) + ' + e, ' + f(R.end) + ' - e, ry) * smoothstep(lo - e, lo + e, ry);',
    '            vec3 yel = mix(vec3(1.0, 1.0, 0.314), vec3(1.0, 1.0, 0.75), step(R8 / ' + f(K.top) + ', rv) * step(0.5, fract(t * 7.0)));',
    '            col = mix(col, mix(yel, vec3(0.92, 0.24, 0.32), ' + (R.yellow ? 'smoothstep(R8 + up - e, R8 + up + e, ry)' : '1.0') + '), mk);',
    '        }',
    '    }',
].concat(
    // BMW's M stripes behind a menu page in the left plate (open), and its shift lights above the top lines (mlights.js)
    ML.shift({ y0: 69, y1: 91, left: [330, 730], right: [1213, 1500] }), ML.PLATE, ML.tint(),
    ML.stripes({ blueX: 400, w: 64, slope: 0.55, yRef: 240, top: 160, bottom: 500, gate: 'u_cm.x * showB' }), [
    '    vec4 outc = vec4(min(col, vec3(1.0)), 1.0);',
    // Waze: see-through in the left plate, inside the window as it opens (with the plate open)
    '    if (u_wzw.z > 0.5 && p.x < 820.0) {',
].concat(ML.polygon('pd', PLATE), [
    '        vec2 wd = abs(p - (u_wzw.xy + 0.5 * u_wzw.zw)) - 0.5 * u_wzw.zw;',
    '        outc *= 1.0 - smoothstep(0.6, -0.6, pd) * smoothstep(8.0, 0.0, max(wd.x, wd.y)) * showB;',
    '    }',
    '    gl_FragColor = outc;',
    '}',
])).filter((l) => l !== '').join('\n');
}
const FS = {};
/** The shader for a kind of car, made once. */
const skyFor = (kind) => FS[kind] || (FS[kind] = sky(KINDS[kind] ? kind : 'm'));

module.exports = { trksky: skyFor('m'), skyFor, KINDS, SPEEDS, layout: { LW, LH, AT_H, MAP_RECT, MAP_ARROW, MAP } };
