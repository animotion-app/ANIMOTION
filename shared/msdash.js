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
const LW = 1920, LH = 660, AT_H = 1890;
const READY = 0.25;                                       // the power meter's READY: the rev scale's 2 (bake_ms_art.py)
// the centre plate, clockwise [x, y, corner radius] (BMW's, as tools/bake_ms_art.py M_PLATE): Waze fills it, cut to its edges here
const PLATE = [[713, 147.6], [1353.1, 147.6], [1146, 561.1], [632.2, 561.1, 32], [569, 435.1]];
const MAP_RECT = [568, 146, 786, 416];                    // the plate's bounds
// Waze's arrow: 60 % down (its place in every theme) and midway between the plate's slanting sides at that height
const MAP_ARROW = [910, 395];
const RAIL_X = (y) => '(1639.1 + 0.533 * (' + y + ' - 140.0))';      // the rev rail's inside edge (bake_ms_art.py RAIL_I)
const SPEEDS = { us: [0, 20, 40, 60, 80, 100, 120, 160, 200], metric: [0, 30, 60, 90, 120, 150, 210, 270, 330] };
// the number sets in the atlas (rows 1320..): [atlas x, panel x, panel y, w, h]
const SETS = { kmh: [0, 60, 60, 340, 570], mph: [340, 60, 60, 340, 570], rev: [680, 1440, 60, 380, 570], pow: [1060, 1440, 60, 380, 570],
    oil: [1440, 1370, 400, 220, 220], bat: [1660, 1370, 400, 220, 220] };

const f = (n) => (+n).toFixed(4);
const inBox = (s) => 'p.x > ' + f(s[1]) + ' && p.x < ' + f(s[1] + s[3]) + ' && p.y > ' + f(s[2]) + ' && p.y < ' + f(s[2] + s[4]);
const nTx = (s) => 'tx(vec2(p.x - ' + f(s[1] - s[0]) + ', p.y - ' + f(s[2] - 1320) + '))';

const SKY_FS = [
    'precision highp float;',
    'uniform sampler2D u_ctex;', 'uniform float u_clock;', 'uniform vec4 u_cm;', 'uniform vec4 u_tc;', 'uniform vec4 u_nv;', 'uniform vec4 u_hy;', 'uniform vec4 u_hz;', 'uniform vec4 u_ha;',
    'uniform vec4 u_wzw;', 'uniform vec4 u_wzc;',
    'varying vec2 v_uv;',
    'float tx(vec2 q) { return texture2D(u_ctex, q / vec2(' + f(LW) + ', ' + f(AT_H) + ')).r; }',
    ML.HUE,
    'void main() {',
    '    vec2 p = v_uv * vec2(' + f(LW) + ', ' + f(LH) + ');',
    '    float t = u_clock;',
    // the picture (Y full size, Cb Cr at half)
    '    vec2 h = clamp(p * 0.5, vec2(0.5), vec2(959.5, 329.5));',
    '    float Y = tx(clamp(p, vec2(0.5), vec2(1919.5, 659.5))), cb = tx(vec2(h.x, 660.0 + h.y)) - 0.502, cr = tx(vec2(960.0 + h.x, 660.0 + h.y)) - 0.502;',
    '    float ck = smoothstep(0.015, 0.09, Y); cb *= ck; cr *= ck;',  // (near-black kept neutral: the half-size colour doesn't tint the black beside a coloured edge)
    '    vec3 col = clamp(vec3(Y + 1.402 * cr, Y - 0.344 * cb - 0.714 * cr, Y + 1.772 * cb), 0.0, 1.0);',
    // the state: the revs on BMW's 0..8 scale, its red mark; a plug-in hybrid with the engine off shows the power meter
    '    float top = max(u_ha.x, 1.0), rv = u_nv.y * top / 8.0, red = u_cm.w * top / 8.0;',
    '    float ev = u_hz.x * (1.0 - u_hy.x);',
    '    float pw = ' + f(READY) + ' + ' + f(1 - READY) + ' * u_hy.y - ' + f(READY) + ' * u_hy.z;',
    '    vec3 BLUE = vec3(0.12, 0.58, 1.0), RED = vec3(1.0, 0.10, 0.26), HOT = vec3(1.0, 0.86, 0.30);',
    // the bands: lit to the value, a white leading edge (the right one from READY as the power meter)
    '    float bv = tx(vec2(h.x, 990.0 + h.y));',
    '    if (bv > 0.002) {',
    '        float u = (bv * 255.0 - 1.0) / 254.0, right = step(960.0, p.x);',
    '        float val = mix(u_nv.x, mix(rv, pw, ev), right), org = right * ev * ' + f(READY) + ';',
    '        float lo = min(org, val), hi = max(org, val);',
    '        float lit = smoothstep(lo - 0.004, lo + 0.002, u) * smoothstep(hi + 0.004, hi - 0.002, u) * step(0.003, hi - lo + 0.003 * (1.0 - ev));',
    '        vec3 lc = mix(BLUE, mix(RED, mix(vec3(0.20, 0.62, 1.0), vec3(0.25, 0.95, 1.0), step(u, ' + f(READY) + ')), ev), right);',   // the power meter: driving blue, charging cyan
    '        lc = mix(lc, vec3(1.0, 0.16, 0.12), right * (1.0 - ev) * step(red, u));',
    '        float cov = smoothstep(0.015, 0.12, Y);',   // the picture's own smooth edge (the map is half size)
    '        col = mix(col, lc * (0.70 + 0.45 * u), lit * 0.92 * cov);',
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
    '        col = mix(col, vec3(1.0, 0.13, 0.30), strip * chan * free);',
    '        col = mix(col, mix(vec3(1.0, 0.95, 0.25), vec3(1.0, 1.0, 0.75), past), (m1 + m2) * chan * free);',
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
    '    }',
    // the numbers: km/h or mph; the revs, or the power meter's words (fading between them); the oil's labels or the battery's
    '    float met = u_ha.y;',
    '    if (' + inBox(SETS.kmh) + ') {',
    '        float n = mix(' + nTx(SETS.mph) + ', ' + nTx(SETS.kmh) + ', met);',
    '        col = mix(col, mix(vec3(0.46, 0.80, 0.96), vec3(0.62, 0.64, 0.66), step(p.y, 100.0)), n);',
    '    }',
    '    if (' + inBox(SETS.rev) + ') {',
    '        float nr = ' + nTx(SETS.rev) + ', np = ' + nTx(SETS.pow) + ';',
    '        vec3 rc = mix(vec3(0.99, 0.77, 0.78), vec3(0.78, 0.59, 0.60), clamp((p.y - 127.0) / 455.0, 0.0, 1.0));',   // BMW's: every number pink, dimmer towards the foot
    '        col = mix(col, rc, nr * (1.0 - ev));',
    '        col = mix(col, mix(vec3(0.62, 0.84, 1.0), vec3(0.92, 0.94, 0.96), step(p.y, 470.0) * step(400.0, p.y)), np * ev);',
    '    }',
    '    if (' + inBox(SETS.oil) + ') {',
    '        float n = mix(' + nTx(SETS.oil) + ', ' + nTx(SETS.bat) + ', u_hz.x);',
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

module.exports = { mssky: SKY_FS, SPEEDS, layout: { LW, LH, AT_H, MAP_RECT, MAP_ARROW, READY, SETS } };
