'use strict';
const ML = require('./mlights');
/**
 * M Sport (Dec 26 2026): BMW's own M Sport cluster, for the owner ("make it exact", "waze would be in the middle and fit
 * exactly like bmw"). The picture is redrawn from his references (tools/bake_ms_art.py, tools/msport_vec.json); live here:
 *
 *   The blue band along the left rail fills with the speed, the red band along the right rail with the revs, each with a white
 *   leading edge, as BMW's does. The yellow shift marks light near the redline (flash past it). The fuel bar and the oil bar
 *   fill from the bottom. On a plug-in hybrid with the engine off the right rail is BMW's power meter: its numbers make way for
 *   eDRIVE / READY / CHARGE, the band lights blue from READY up as the motor drives, cyan below it as it charges, and the oil bar
 *   shows the battery (its labels 0 / 50 / 100 %). Waze opens in the centre plate, filling its shape.
 *
 * mssky: the panel above BMW's strip (1920 x 660), one R8 atlas (hud/art/ms-sky). Uniforms as Wasteland's (hud.js _wlTick):
 * u_cm (.z the redline on the 0..8 scale /8, for the shift marks; .w the red mark, a fraction of the rev scale's top), u_nv (speed along SPEEDS 0..1, revs 0..1 of the top, the oil's
 * heat 40..150 °C as 0..1, the fuel), u_hy (engine 0 off..1 running, motor driving 0..1, charging 0..1, the battery 0..1),
 * u_hz (.x a plug-in hybrid), u_ha (.x the rev scale's top in thousands, .y 1 km/h / 0 mph); u_wzw the Waze window (hud.js
 * mapWin, animated from the middle), declared here so hud.js leaves the cut to this shader.
 */
const LW = 1920, LH = 660, AT_H = 1110;
const READY = 0.25;                                       // the power meter's READY: the rev scale's 2 (bake_ms_art.py)
// the centre plate, clockwise [x, y, corner radius] (BMW's, as tools/bake_ms_art.py M_PLATE): Waze fills it, cut to its edges here
const PLATE = [[713, 147.6], [1353.1, 147.6], [1146, 561.1], [632.2, 561.1, 32], [569, 435.1]];
const MAP_RECT = [568, 146, 786, 416];                    // the plate's bounds
// Waze's arrow: 60 % down (its place in every theme) and midway between the plate's slanting sides at that height
const MAP_ARROW = [889, 448];
const RAIL_X = (y) => '(1639.1 + 0.533 * (' + y + ' - 140.0))';      // the rev rail's inside edge (bake_ms_art.py RAIL_I)
const SPEEDS = { us: [0, 20, 40, 60, 80, 100, 120, 160, 200], metric: [0, 30, 60, 90, 120, 150, 210, 270, 330] };
// Every car its own scales (hud.js kind, shared/carkind.js; tools/bake_ms_art.py KINDS says where BMW's are read from): the picture,
// the speeds, the top of the revs, the heights of the speed's and the revs' numbers from 0, the redline's scale (the number `at` y,
// px a thousand, where its red ends) and whether BMW has its yellow marks (its M cars only)
const SPEEDS2 = { us: [0, 20, 40, 60, 80, 100, 120, 160], metric: [0, 30, 60, 90, 120, 150, 200, 260] };
const SY2 = [592, 528.5, 454.7, 380.8, 307, 239, 171, 103];
const KINDS = {
    m: { art: 'ms-sky', SPEEDS, top: 8, red: { at: [8, 137], px: 56.7, end: 7.93, yellow: true } },
    p: { art: 'ms-skyp', SPEEDS: SPEEDS2, top: 7.5, sy: SY2, ry: [592, 528.5, 454.7, 380.8, 307, 250.3, 193.6, 137, 108.65], red: { at: [7, 137], px: 56.7, end: 7.46 } },
    d: { art: 'ms-skyd', SPEEDS: SPEEDS2, top: 6, sy: SY2, ry: [592, 506.3, 406.7, 307, 239, 171, 103], red: { at: [6, 103], px: 68, end: 5.92 } },
};
// what only some cars show (bake_ms_art.py EXTRA): panel x, y, w, h; in the file x, y
const EXTRA = { kmhTop: [176, 84, 108, 40, 1000, 960], mphTop: [176, 84, 108, 40, 1000, 1000], revTop: [1640, 80, 60, 46, 1000, 1040], degF: [1345, 410, 175, 200, 1590, 840] };
// the file's own layout (tools/bake_ms_art.py PK): the picture from y 100 (rows 0..559), its colours at half size (560..839), the
// texts: numbers in strips that lean along with the rails, cut in two at y 365; the unit words; the small gauges' labels; the
// band's map (the right one; the left its mirror)
const LEAN = { left: [314.0, 128.0, 0.58, -84, 144], right: [306.0, 1773.0, -0.58, -40, 106] };
const f = (n) => (+n).toFixed(4);
const TICK_Y = [592, 543.5, 485.5, 426.5, 366.5, 307, 250.5, 193.5, 137];        // the scale's 0 (the band's foot), its ticks 1..8 (bake_ms_art.py)
/** GLSL: a number set's alpha at p. side: which strip; ax: its atlas x */
const strip = (side, ax) => { const L = LEAN[side]; return 'strip(p, floor(' + f(L[1]) + ' + ' + f(L[2]) + ' * abs(p.y - ' + f(L[0]) + ')) + ' + f(L[3]) + ', ' + f(L[4]) + ', ' + f(ax) + ')'; };
/** GLSL: a plain box's alpha at p: panel x, y, w, h; atlas x, y */
const box = (x, y, w, h, ax, ay) => '(p.x > ' + f(x) + ' && p.x < ' + f(x + w) + ' && p.y > ' + f(y) + ' && p.y < ' + f(y + h) + ' ? tx(p - vec2(' + f(x - ax) + ', ' + f(y - ay) + ')) : 0.0)';

/** GLSL: 0..1 along a scale at p.y; Y each number's height from 0, the last step's own share of a number's (0.5 past the 7) */
const along = (Y, top) => '((' + Y.slice(1).map((y, i) => 'clamp((' + f(Y[i]) + ' - p.y) / ' + f(Y[i] - y) + ', 0.0, 1.0)' + (i + 1 > top ? ' * ' + f(top - i) : '')).join(' + ') + ') / ' + f(top) + ')';
/** where height y is along a scale, 0..1 */
const fracAt = (Y, top, y) => Y.slice(1).reduce((n, q, i) => n + Math.min(1, Math.max(0, (Y[i] - y) / (Y[i] - q))) * Math.min(1, top - i), 0) / top;
const PW_TICKS = [485.5, 396, 307, 205];                  // a plug-in hybrid's power meter: READY, 25, 50, 75 % (BMW's, a 330e); 100 % the top line
/** GLSL: how far up the scale the electric motor's share of its power (u_hy.y) stands: each quarter at its own tick; F: the ticks' and 100 %'s places, 0..1 */
const share = (F) => f(F[0]) + F.slice(1).map((q, i) => ' + ' + f(q - F[i]) + ' * clamp(u_hy.y * 4.0 - ' + f(i) + ', 0.0, 1.0)').join('');

/** The shader for one kind of car ('m', 'p', 'd'). */
function sky(kind) {
const K = KINDS[kind], M = kind === 'm', RDY = M ? READY : fracAt(K.ry, K.top, PW_TICKS[0]), R = K.red;
return [
    'precision highp float;',
    'uniform sampler2D u_ctex;', 'uniform float u_clock;', 'uniform vec4 u_cm;', 'uniform vec4 u_tc;', 'uniform vec4 u_nv;', 'uniform vec4 u_hy;', 'uniform vec4 u_hz;', 'uniform vec4 u_ha;',
    'uniform vec4 u_wzw;', 'uniform vec4 u_wzc;', 'uniform vec4 u_bw;',
    'varying vec2 v_uv;',
    'float tx(vec2 q) { return texture2D(u_ctex, q / vec2(' + f(LW) + ', ' + f(AT_H) + ')).r; }',
    'float strip(vec2 p, float x0, float w, float ax) { float u = p.x - x0, lo = step(365.0, p.y); if (u < 0.0 || u > w || p.y < 100.0 || p.y > 630.0) return 0.0; return tx(vec2(ax + u + lo * w, 740.0 + p.y - lo * 265.0)); }',
    ML.HUE,
    'void main() {',
    '    vec2 p = v_uv * vec2(' + f(LW) + ', ' + f(LH) + ');',
    '    float t = u_clock;',
    // the picture (Y full size, Cb Cr at half)
    // the fuel's 0 a little up and left while BMW's speed limit sign shows (hud.js bmwShader, u_bw.y): it stands where the 0's corner is
    '    vec2 q0 = p; bool gone = false;',
    '    if (u_bw.y > 0.5 && p.x > 488.0 && p.x < 527.0 && p.y > 563.0 && p.y < 599.0) { if (p.x < 512.5 && p.y < 587.0) q0 += vec2(14.0, 11.5); else gone = p.x > 501.5 && p.y > 574.0; }',
    '    vec2 h = clamp(q0 * 0.5, vec2(0.5, 50.5), vec2(959.5, 329.5));',
    '    float Y = p.y < 100.0 || gone ? 0.0 : tx(vec2(q0.x, clamp(q0.y - 100.0, 0.5, 559.5))), cb = tx(vec2(h.x, 510.0 + h.y)) - 0.502, cr = tx(vec2(960.0 + h.x, 510.0 + h.y)) - 0.502;',
    '    float ck = smoothstep(0.015, 0.09, Y); cb *= ck; cr *= ck;',  // (near-black kept neutral: the half-size colour doesn't tint the black beside a coloured edge)
    '    vec3 col = clamp(vec3(Y + 1.402 * cr, Y - 0.344 * cb - 0.714 * cr, Y + 1.772 * cb), 0.0, 1.0);',
    // the state: the revs on BMW's 0..8 scale, its red mark; a plug-in hybrid with the engine off shows the power meter
    '    float rv = u_nv.y, red = u_cm.z * ' + f(8 / K.top) + ';',
    '    float ev = u_hz.x * (1.0 - u_hy.x);',
    '    float pw = ' + (M ? f(RDY) + ' + ' + f(1 - RDY) + ' * u_hy.y' : share(PW_TICKS.concat(103).map((y) => fracAt(K.ry, K.top, y)))) + ' - ' + f(RDY) + ' * u_hy.z;',
    '    vec3 BLUE = vec3(0.12, 0.58, 1.0), RED = vec3(1.0, 0.10, 0.26), HOT = vec3(1.0, 0.86, 0.30);',
    // the bands: lit to the value, a white leading edge (the right one from READY as the power meter)
    '    float bx = (abs(p.x - 960.0) + 960.0 - 1500.0) * 0.5, bv = bx > 0.0 && bx < 110.0 && p.y > 100.0 && p.y < 600.0 ? tx(vec2(1470.0 + clamp(bx, 0.5, 109.5), 840.0 + clamp((p.y - 100.0) * 0.5, 0.5, 249.5))) : 0.0;',
    '    if (bv > 0.5) {',
    M ? '        float right = step(960.0, p.x), u = ' + along(TICK_Y, 8) + ';'
        : '        float right = step(960.0, p.x), u = right > 0.5 ? ' + along(K.ry, K.top) + ' : ' + along(K.sy, 7) + ';',
    '        float val = mix(u_nv.x, mix(rv, pw, ev), right), org = right * ev * ' + f(RDY) + ';',
    '        float lo = min(org, val), hi = max(org, val);',
    '        float lit = smoothstep(lo - 0.004, lo + 0.002, u) * smoothstep(hi + 0.004, hi - 0.002, u) * step(0.002, hi - lo);',
    '        vec3 lc = mix(BLUE, mix(RED, mix(vec3(0.20, 0.62, 1.0), vec3(0.25, 0.95, 1.0), step(u, ' + f(RDY) + ')), ev), right);',   // the power meter: driving blue, charging cyan
    '        lc = mix(lc, vec3(1.0, 0.16, 0.12), right * (1.0 - ev) * step(red, u));',
    // the picture's own smooth edge, against the unlit band's brightness at this height (it darkens towards the foot, where one
    // threshold for all of it left the lit band a third as strong: his car, Dec 27 2026, "the colour is faint")
    '        float dn = clamp((p.y - 107.0) / 487.0, 0.0, 1.0), cov = smoothstep(0.15, 0.85, Y / mix(mix(0.122, 0.046, dn), mix(0.203, 0.085, dn), right));',
    '        col = mix(col, lc * mix(0.95 + 0.15 * u, 0.70 + 0.45 * u, right), lit * mix(1.0, 0.92, right) * cov);',
    '        float edge = exp(-abs(u - val) * 160.0) * step(0.004, abs(val - org) + (1.0 - ev));',
    '        col += mix(lc, vec3(1.0), 0.6) * edge * 0.75 * step(0.003, val + ev) * cov;',
    '    }',
    // BMW's redline, in the channel inside the rev rail: yellow for 630 rpm up to the red mark (the tick between cuts it in two),
    // then the rail's own red to the 8; the ticks stay clear of both (measured on BMW's own picture: yellow 6.72 to 7.35, red from
    // there, for its 7,200 rpm; 137 px down at 8, 56.7 px a thousand). u_cm.z the mark (hud.js _bmwRed: lower on cold oil, as
    // BMW's); the yellow flashes past it with the engine running
    // (the other cars': no yellow, only red, from 6,500 on a petrol engine and 5,000 on a diesel to the end of the scale)
    '    if (p.x > 1590.0 && p.x < 1790.0 && p.y > ' + (M ? '138.0' : '108.0') + ' && p.y < ' + (M ? '500.0' : '320.0') + ') {',
    '        float R8 = u_cm.z * 8.0, rvy = ' + (M ? 'p.y < 307.0 ? 8.0 - (p.y - 137.0) / 56.7 : 5.0 - (p.y - 307.0) / 59.5' : f(R.at[0]) + ' - (p.y - ' + f(R.at[1]) + ') / ' + f(R.px)) + ';',
    // (the rail's inside edge: its upper and lower halves, rounded into each other as the rail is)
    '        float ra = ' + RAIL_X('p.y') + ', rb = 1701.2 - 0.621 * (p.y - 360.0), rk = max(16.0 - abs(ra - rb), 0.0) / 16.0, ax = p.x - (min(ra, rb) - rk * rk * 4.0);',
    '        float chan = smoothstep(-11.9, -10.9, ax) * smoothstep(-1.6, -2.6, ax) * step(0.5, R8);',
    // (a lowered one: the yellow ends at the mark itself, as on his own BMW dial, Dec 29 2026: 3.67 to 4.13, red from 4.15)
    '        float up = 0.15 * clamp(R8 - 6.2, 0.0, 1.0), e = 0.5 / ' + f(R.px) + ', top = ' + (R.yellow ? 'smoothstep(R8 + up - e, R8 + up + e, rvy)' : '1.0') + ', lo = R8' + (R.yellow ? ' - 0.48' : '') + ';',
    '        float free = smoothstep(3.2, 4.2, abs(fract(rvy + 0.5) - 0.5) * ' + f(R.px) + ') * smoothstep(' + f(R.end) + ' + e, ' + f(R.end) + ' - e, rvy) * smoothstep(lo - e, lo + e, rvy);',
    '        float past = step(red, rv) * step(0.5, fract(t * 7.0)) * (1.0 - ev);',
    '        vec3 rs = vec3(1.0, max(0.185 - 0.0009 * (p.y - 103.0), 0.055), 0.36 - 0.0003 * (p.y - 103.0) - 0.0009 * max(p.y - 270.0, 0.0));',
    '        col = mix(col, mix(mix(vec3(1.0, 1.0, 0.314), vec3(1.0, 1.0, 0.75), past), rs, top), chan * free * (1.0 - ev));',
    '    }',
    // a plug-in hybrid as the power meter: the revs' ticks make way for the meter's own (an M car's stand where READY does)
    M ? '' : [
    '    if (ev > 0.001 && p.x > 1500.0 && p.x < 1760.0 && p.y > 108.0 && p.y < 590.0) {',
    '        float ri = p.y < 308.7 ? ' + RAIL_X('p.y') + ' : 1701.2 - 0.621 * (p.y - 360.0), rx = p.x - ri, inn = smoothstep(-17.5, -16.5, rx) * smoothstep(0.4, -0.6, rx);',
    '        float tk = ' + PW_TICKS.map((y) => 'smoothstep(2.5, 1.5, abs(p.y - ' + f(y) + '))').join(' + ') + ';',
    '        col = mix(col, vec3(1.0, 0.18, 0.33) * mix(0.9, 0.4, smoothstep(-9.0, -1.0, rx)) * min(tk, 1.0), inn * ev);',
    '    }'].join('\n'),
    // the fuel bar (left) and the oil bar (right; a plug-in hybrid: the battery), lit from the foot (y 596) to the top (418)
    '    if (p.y > 416.0 && p.y < 598.0) {',
    '        float right = step(960.0, p.x), gx = mix(1920.0 - p.x, p.x, right) + 0.616 * (p.y - 420.0);',   // the left one mirrored
    '        if (gx > 1539.0 && gx < 1561.0) {',
    '            float u = (596.0 - p.y) / 178.0;',
    '            float oil = clamp((110.0 * u_nv.z - 10.0) / 100.0, 0.0, 1.0);',
    '            float lv = mix(u_nv.w, mix(oil, u_hy.w, u_hz.x), right);',
    '            float on = smoothstep(lv + 0.004, lv - 0.004, u);',
    '            col *= mix(0.60, 1.0, on);',   // BMW's: the empty segments mid grey (his close-ups, Dec 27 2026)
    '            col = mix(col, col * vec3(1.0, 0.55, 0.30) * 1.3, on * (1.0 - right) * step(u_nv.w, 0.15) * step(0.4, Y));',   // low fuel: amber
    '            col = mix(col, col * vec3(0.55, 0.85, 1.25), on * right * u_hz.x * step(0.4, Y));',                              // the battery: blue-white
    '        }',
    // (the battery's thin line plain white: the oil's is red at its hot end and blue at its cold)
    '        if (right > 0.5 && gx > 1561.0 && gx < 1574.0) col = mix(col, vec3(0.90, 0.91, 0.92) * smoothstep(0.05, 0.75, max(max(col.r, col.g), col.b)), u_hz.x);',
    '    }',
    // the numbers: km/h or mph; the revs, or the power meter's words (fading between them); the oil's labels or the battery's
    '    float met = u_ha.y;',
    '    if (p.x < 420.0 && p.y > 60.0) {',
    '        float n = mix(' + strip('left', 288) + ' + ' + box(308, 60, 80, 40, 1080, 920) + ', ' + strip('left', 0) + ' + ' + box(308, 60, 80, 40, 1000, 920) + ', met);',
    M ? '' : '        n += mix(' + box(...EXTRA.mphTop) + ', ' + box(...EXTRA.kmhTop) + ', met);',      // (level with the top line)
    '        col = mix(col, mix(vec3(0.435, 0.796, 0.957) * (1.0 - 0.0013 * max(p.y - 365.0, 0.0)), vec3(0.62, 0.64, 0.66), step(p.y, 100.0)' + (M ? '' : ' * step(300.0, p.x)') + '), n);',
    '    }',
    '    if (p.x > 1439.0 && p.y > 60.0) {',
    '        float nr = ' + strip('right', 576) + ' + ' + box(1440, 60, 160, 40, 1000, 840) + (kind === 'd' ? ' + ' + box(...EXTRA.revTop) : '') + ', np = ' + strip('right', 788) + ' + ' + box(1444, 60, 150, 40, 1000, 880) + ';',
    '        vec3 rc = p.y < 100.0' + (M ? '' : ' && p.x < 1610.0') + ' ? vec3(0.953, 0.498, 0.498) : vec3(1.0, 0.796, 0.796) * (1.0 - 0.0014 * max(p.y - 370.0, 0.0));',   // BMW's: the unit salmon, every number pink, dimmer towards the foot
    '        col = mix(col, rc, nr * (1.0 - ev));',
    '        col = mix(col, mix(vec3(0.62, 0.84, 1.0), vec3(0.92, 0.94, 0.96), step(p.y, 520.0) * step(460.0, p.y)), np * ev);',
    '    }',
    // (u_ha.z: a car that shows °F has 300 / 210 / 120 there)
    '    if (p.x > 1344.0 && p.x < 1521.0 && p.y > 410.0 && p.y < 610.0) {',
    '        float n = mix(mix(' + box(1370, 410, 150, 200, 1160, 840) + ', ' + box(...EXTRA.degF) + ', u_ha.z), ' + box(1370, 410, 150, 200, 1312, 840) + ', u_hz.x);',
    '        col = mix(col, vec3(0.93, 0.93, 0.94), n);',
    '    }',
].concat(
    // BMW's shift lights above the top lines; the colours picked; its M stripes behind a menu page in the centre plate (mlights.js)
    ML.shift({ y0: 47, y1: 69, left: [288, 688], right: [1232, 1632] }), ML.PLATE, ML.tint(),
    ML.stripes({ blueX: 939, w: 61, slope: 0.507, yRef: 270, top: 146, bottom: 420, gate: 'u_cm.x' }), [
    '    vec4 outc = vec4(min(col, vec3(1.0)), 1.0);',
    // Waze: see-through in the centre plate, inside the window as it opens from the middle (hud.js mapWin)
    '    if (u_wzw.z > 0.5 && p.x > 560.0 && p.x < 1360.0 && p.y > 140.0 && p.y < 568.0) {',
].concat(ML.polygon('pd', PLATE), [
    '        vec2 wd = abs(p - (u_wzw.xy + 0.5 * u_wzw.zw)) - 0.5 * u_wzw.zw;',
    '        outc *= 1.0 - smoothstep(0.6, -0.6, pd) * smoothstep(8.0, 0.0, max(wd.x, wd.y));',
    '    }',
    '    gl_FragColor = outc;',
    '}',
])).filter((l) => l !== '').join('\n');
}
const FS = {};
/** The shader for a kind of car, made once. */
const skyFor = (kind) => FS[kind] || (FS[kind] = sky(KINDS[kind] ? kind : 'm'));

module.exports = { mssky: skyFor('m'), skyFor, share, KINDS, SPEEDS, layout: { LW, LH, AT_H, MAP_RECT, MAP_ARROW, READY } };
