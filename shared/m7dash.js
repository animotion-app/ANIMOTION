'use strict';
/**
 * BMW M (ID7) (Dec 26 2026): BMW's own iDrive 7 M cluster, the owner's X3 M photo as the picture (tools/bake_m7_art.py:
 * flattened, cleaned of everything that moves). Live here, on M Hybrid's tick (hud.js _mhTick, the needles along the paths
 * measured off the same dash, shared/mh_geo.js):
 *
 *   BMW's red needles: speed and revs (from the ring to just short of the number), fuel and the right gauge (oil, or the
 *   battery on a plug-in hybrid); each lights BMW's dot grid on the panel beside it red, as BMW's do, and glows softly into
 *   the dial. The right gauge's labels: the oil's 150 100 50 °C, or the battery's 100 0 % (BMW's own digits, from the photo).
 *   On a plug-in hybrid with the engine off the rev needle rests on OFF, as BMW's (no power meter here).
 *   Waze: the black middle is see-through while the window is open (hud.js mapWin, u_wzw); the panels, lines and numbers stay.
 *
 * m7sky: the panel above BMW's strip (1920 x 660), one R8 atlas (hud/art/m7-sky). Uniforms as M Hybrid's: u_ns u_nr u_nf u_nb
 * (each needle: ring x, y, end x, y), u_mg (.x a plug-in hybrid); the rest declared for the tick.
 */
const LW = 1920, LH = 660, AT_H = 1320;
const MAP_RECT = [700, 110, 520, 480];                    // the middle between the panels: Waze opens here
const LBOX = [1660, 450, 260, 220];                       // the right gauge's labels (panel), stored at half size

const f = (n) => (+n).toFixed(4);

const SKY_FS = [
    'precision highp float;',
    'uniform sampler2D u_ctex;', 'uniform float u_clock;', 'uniform vec4 u_cm;', 'uniform vec4 u_cb;',
    'uniform vec4 u_ns;', 'uniform vec4 u_nr;', 'uniform vec4 u_nf;', 'uniform vec4 u_nb;', 'uniform vec4 u_mh;', 'uniform vec4 u_mg;',
    'uniform vec4 u_ta;', 'uniform vec4 u_tb;', 'uniform vec4 u_tc;',
    'uniform vec4 u_wzw;', 'uniform vec4 u_wzc;',
    'varying vec2 v_uv;',
    'float tx(vec2 q) { return texture2D(u_ctex, q / vec2(' + f(LW) + ', ' + f(AT_H) + ')).r; }',
    // distance from p to the segment a..b and how far along (0..1)
    'vec2 seg(vec2 p, vec2 a, vec2 b) { vec2 ba = b - a; float h = clamp(dot(p - a, ba) / max(dot(ba, ba), 1.0), 0.0, 1.0); return vec2(length(p - a - ba * h), h); }',
    // BMW's needle: a red bar, w0 wide at the ring, w1 at its end, brighter along its middle; and its soft glow
    'vec4 needle(vec2 p, vec4 n, float w0, float w1) {',
    '    vec2 s = seg(p, n.xy, n.zw); float hw = mix(w0, w1, s.y) * 0.5;',
    '    float body = clamp(hw + 0.5 - s.x, 0.0, 1.0);',
    '    float core = clamp(1.0 - s.x / max(hw, 0.5), 0.0, 1.0);',
    '    return vec4(body, core, exp(-s.x / 9.0), s.y);',
    '}',
    'void main() {',
    '    vec2 p = v_uv * vec2(' + f(LW) + ', ' + f(LH) + ');',
    '    vec2 h = clamp(p * 0.5, vec2(0.5), vec2(959.5, 329.5));',
    '    float Y = tx(clamp(p, vec2(0.5), vec2(1919.5, 659.5))), cb = tx(vec2(h.x, 660.0 + h.y)) - 0.502, cr = tx(vec2(960.0 + h.x, 660.0 + h.y)) - 0.502;',
    '    vec3 col = clamp(vec3(Y + 1.402 * cr, Y - 0.344 * cb - 0.714 * cr, Y + 1.772 * cb), 0.0, 1.0);',
    '    float mk = tx(vec2(h.x, 990.0 + h.y)), pan = smoothstep(0.7, 0.95, mk), dial = smoothstep(0.3, 0.5, mk) * (1.0 - pan);',
    '    vec3 RED = vec3(1.0, 0.06, 0.05);',
    // the right gauge's labels: the oil's or the battery's (BMW's digits)
    '    vec2 lq = (p - vec2(' + f(LBOX[0]) + ', ' + f(LBOX[1]) + ')) * 0.5;',
    '    if (lq.x > 0.5 && lq.x < ' + f(LBOX[2] / 2 - 0.5) + ' && lq.y > 0.5 && lq.y < ' + f(LBOX[3] / 2 - 0.5) + ') {',
    '        float lo = tx(vec2(960.0 + lq.x, 990.0 + lq.y)), lb = tx(vec2(960.0 + lq.x, 1100.0 + lq.y));',
    '        col = mix(col, vec3(0.93, 0.93, 0.90), mix(lo, lb, u_mg.x));',
    '    }',
    // each needle's red glow on BMW's dot grid: round the needle's inner end, on the panel (its dots brightest) and the dial
    '    bool right = p.x > 960.0;',
    '    vec4 nb = right ? u_nr : u_ns;',
    '    vec2 dir = normalize(nb.zw - nb.xy + vec2(0.0001));',
    '    vec2 gc = nb.zw + dir * 70.0;',
    '    vec2 gq = (p - gc) / vec2(120.0, 62.0);',
    '    float gl = exp(-dot(gq, gq)) * (0.25 * dial + pan) + 0.35 * exp(-seg(p, nb.xy, nb.zw).x / 22.0) * dial;',
    '    col = mix(col, RED * (0.28 + 2.6 * Y), clamp(gl, 0.0, 1.0) * 0.9);',
    // the needles
    '    vec4 n1 = needle(p, nb, 9.0, 6.0);',
    '    col += RED * n1.z * 0.45;',
    '    col = mix(col, mix(vec3(0.80, 0.02, 0.02), vec3(1.0, 0.30, 0.22), n1.y), n1.x);',
    '    if (p.y > 400.0 && (p.x < 300.0 || p.x > 1640.0)) {',
    '        vec4 n2 = needle(p, right ? u_nb : u_nf, 8.0, 5.0);',
    '        col += RED * n2.z * 0.35;',
    '        col = mix(col, mix(vec3(0.80, 0.02, 0.02), vec3(1.0, 0.30, 0.22), n2.y), n2.x);',
    '    }',
    '    vec4 outc = vec4(min(col, vec3(1.0)), 1.0);',
    // Waze: the black middle see-through inside the window; the panels and anything lit stay
    '    if (u_wzw.z > 0.5) {',
    '        vec2 wd = abs(p - (u_wzw.xy + 0.5 * u_wzw.zw)) - 0.5 * u_wzw.zw;',
    '        float inside = smoothstep(2.0, -10.0, max(wd.x, wd.y));',
    '        float keep = max(pan, smoothstep(0.05, 0.16, max(max(outc.r, outc.g), outc.b)));',
    '        outc *= 1.0 - inside * (1.0 - keep);',
    '    }',
    '    gl_FragColor = outc;',
    '}',
].join('\n');

module.exports = { m7sky: SKY_FS, layout: { LW, LH, AT_H, MAP_RECT, LBOX } };
