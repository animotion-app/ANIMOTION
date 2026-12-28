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

const SKY_FS = [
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
    '    if (u_bw.y > 0.5 && p.x > 488.0 && p.x < 527.0 && p.y > 567.0 && p.y < 599.0) { if (p.x < 512.5 && p.y < 590.0) q0 += vec2(14.0, 8.0); else gone = p.x > 501.5 && p.y > 574.0; }',
    '    vec2 h = clamp(q0 * 0.5, vec2(0.5, 50.5), vec2(959.5, 329.5));',
    '    float Y = p.y < 100.0 || gone ? 0.0 : tx(vec2(q0.x, clamp(q0.y - 100.0, 0.5, 559.5))), cb = tx(vec2(h.x, 510.0 + h.y)) - 0.502, cr = tx(vec2(960.0 + h.x, 510.0 + h.y)) - 0.502;',
    '    float ck = smoothstep(0.015, 0.09, Y); cb *= ck; cr *= ck;',  // (near-black kept neutral: the half-size colour doesn't tint the black beside a coloured edge)
    '    vec3 col = clamp(vec3(Y + 1.402 * cr, Y - 0.344 * cb - 0.714 * cr, Y + 1.772 * cb), 0.0, 1.0);',
    // the state: the revs on BMW's 0..8 scale, its red mark; a plug-in hybrid with the engine off shows the power meter
    '    float top = max(u_ha.x, 1.0), rv = u_nv.y * top / 8.0, red = u_cm.w * top / 8.0;',
    '    float ev = u_hz.x * (1.0 - u_hy.x);',
    '    float pw = ' + f(READY) + ' + ' + f(1 - READY) + ' * u_hy.y - ' + f(READY) + ' * u_hy.z;',
    '    vec3 BLUE = vec3(0.12, 0.58, 1.0), RED = vec3(1.0, 0.10, 0.26), HOT = vec3(1.0, 0.86, 0.30);',
    // the bands: lit to the value, a white leading edge (the right one from READY as the power meter)
    '    float bx = (abs(p.x - 960.0) + 960.0 - 1500.0) * 0.5, bv = bx > 0.0 && bx < 110.0 && p.y > 100.0 && p.y < 600.0 ? tx(vec2(1470.0 + clamp(bx, 0.5, 109.5), 840.0 + clamp((p.y - 100.0) * 0.5, 0.5, 249.5))) : 0.0;',
    '    if (bv > 0.5) {',
    '        float u = (' + TICK_Y.slice(1).map((y, i) => 'clamp((' + f(TICK_Y[i]) + ' - p.y) / ' + f(TICK_Y[i] - y) + ', 0.0, 1.0)').join(' + ') + ') / 8.0, right = step(960.0, p.x);',
    '        float val = mix(u_nv.x, mix(rv, pw, ev), right), org = right * ev * ' + f(READY) + ';',
    '        float lo = min(org, val), hi = max(org, val);',
    '        float lit = smoothstep(lo - 0.004, lo + 0.002, u) * smoothstep(hi + 0.004, hi - 0.002, u) * step(0.003, hi - lo + 0.003 * (1.0 - ev));',
    '        vec3 lc = mix(BLUE, mix(RED, mix(vec3(0.20, 0.62, 1.0), vec3(0.25, 0.95, 1.0), step(u, ' + f(READY) + ')), ev), right);',   // the power meter: driving blue, charging cyan
    '        lc = mix(lc, vec3(1.0, 0.16, 0.12), right * (1.0 - ev) * step(red, u));',
    // the picture's own smooth edge, against the unlit band's brightness at this height (it darkens towards the foot, where one
    // threshold for all of it left the lit band a third as strong: his car, Dec 27 2026, "the colour is faint")
    '        float dn = clamp((p.y - 107.0) / 487.0, 0.0, 1.0), cov = smoothstep(0.15, 0.85, Y / mix(mix(0.122, 0.046, dn), mix(0.203, 0.085, dn), right));',
    '        col = mix(col, lc * mix(0.95 + 0.15 * u, 0.70 + 0.45 * u, right), lit * mix(1.0, 0.92, right) * cov);',
    '        float edge = exp(-abs(u - val) * 160.0) * step(0.004, abs(val - org) + (1.0 - ev));',
    '        col += mix(lc, vec3(1.0), 0.6) * edge * 0.75 * step(0.003, val + ev) * cov;',
    '    }',
    // BMW's two yellow shift marks and its red strip above them, in the channel inside the rev rail, at the car's own redline
    // (placed as in BMW's picture for its 7,200 rpm redline, by the ticks: 137 px down at 8, 56.7 px a thousand); the ticks
    // stay clear of them; the yellow flashes past the red mark with the engine running
    '    if (p.x > 1590.0 && p.x < 1740.0 && p.y > 138.0 && p.y < 320.0) {',
    '        float R8 = u_cm.z * 8.0, rvy = 8.0 - (p.y - 137.0) / 56.7, ax = p.x - ' + RAIL_X('p.y') + ';',
    '        float chan = smoothstep(-11.9, -10.9, ax) * smoothstep(-1.6, -2.6, ax) * step(0.5, R8);',
    '        float e = 0.5 / 56.7, m1 = smoothstep(R8 - 0.13 - e, R8 - 0.13 + e, rvy) * smoothstep(R8 + 0.15 + e, R8 + 0.15 - e, rvy);',
    '        float m2 = smoothstep(R8 - 0.41 - e, R8 - 0.41 + e, rvy) * smoothstep(R8 - 0.21 + e, R8 - 0.21 - e, rvy);',
    '        float strip = smoothstep(R8 + 0.15 - e, R8 + 0.15 + e, rvy) * smoothstep(7.93 + e, 7.93 - e, rvy);',
    '        float free = smoothstep(3.2, 4.2, abs(fract(rvy + 0.5) - 0.5) * 56.7);',
    '        float past = step(red, rv) * step(0.5, fract(t * 7.0)) * (1.0 - ev);',
    '        col = mix(col, vec3(1.0, 0.13, 0.30), strip * chan * free * (1.0 - ev));',
    '        col = mix(col, mix(vec3(1.0, 0.95, 0.25), vec3(1.0, 1.0, 0.75), past), (m1 + m2) * chan * free * (1.0 - ev));',
    '    }',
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
    '        col = mix(col, mix(vec3(0.46, 0.80, 0.96), vec3(0.62, 0.64, 0.66), step(p.y, 100.0)), n);',
    '    }',
    '    if (p.x > 1440.0 && p.y > 60.0) {',
    '        float nr = ' + strip('right', 576) + ' + ' + box(1444, 60, 150, 40, 1000, 840) + ', np = ' + strip('right', 788) + ' + ' + box(1444, 60, 150, 40, 1000, 880) + ';',
    '        vec3 rc = mix(vec3(0.99, 0.77, 0.78), vec3(0.78, 0.59, 0.60), clamp((p.y - 127.0) / 455.0, 0.0, 1.0));',   // BMW's: every number pink, dimmer towards the foot
    '        col = mix(col, rc, nr * (1.0 - ev));',
    '        col = mix(col, mix(vec3(0.62, 0.84, 1.0), vec3(0.92, 0.94, 0.96), step(p.y, 520.0) * step(460.0, p.y)), np * ev);',
    '    }',
    '    if (p.x > 1370.0 && p.x < 1520.0 && p.y > 410.0 && p.y < 610.0) {',
    '        float n = mix(' + box(1370, 410, 150, 200, 1160, 840) + ', ' + box(1370, 410, 150, 200, 1312, 840) + ', u_hz.x);',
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
])).join('\n');

module.exports = { mssky: SKY_FS, SPEEDS, layout: { LW, LH, AT_H, MAP_RECT, MAP_ARROW, READY } };
