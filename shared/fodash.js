'use strict';
/**
 * Fallout (Dec 25 2026): the owner's idv7lol Studio design for plug-in hybrids ("i want the design i provided can you add your own
 * animation and make it work for different hybrid drving modes"). The picture is the owner's (tools/bake_fo_art.py); its
 * drawn-in readouts are live here:
 *
 *   The left dial the speed, with the fuel along its foot. The right dial the revs while the engine runs; the engine off, the
 *   electric power (CHARGE | READY | eDRIVE), the needle sweeping from one scale to the other; the battery along its foot.
 *   The green screen: HP the battery (the fuel on a car without one), AP the electric motor driving (the revs), RADS charging
 *   (the oil's heat), as bars; the battery, electric range and total range beside the figure (layout text).
 *   Our own touches: the two lamps at the top are energy lights (the left glows as the motor drives, the right blue as it
 *   charges; in Sport both are shift lights near the redline); the screen has scanlines, a rolling refresh band and flicker,
 *   and glitches as the drive mode changes; light sweeps over the logo and the bottle cap; the emblems breathe; dust drifts.
 *   Electric is cyan, Hybrid the design's amber, Sport red.
 *
 * fosky: the panel above BMW's strip (1920 x 660), one R8 atlas (hud/art/fo-sky). Uniforms as Wasteland's (hud.js _wlTick):
 * u_cm (.w the red mark on the rev scale), u_cb (the Waze window), u_nv (speed, revs, the oil's heat, the fuel, 0..1), u_hy
 * (engine 0 off..1 running, motor driving 0..1, charging 0..1, the battery or the fuel 0..1), u_hz (a plug-in hybrid, the look
 * 0 Electric..1 Hybrid..2 Sport, -, -), u_ha (the rev scale's top, the speed strip 0 mph / 1 km/h, the rev strip, the look the
 * car is going to: a change of mode glitches while the look catches up).
 */
const LW = 1920, LH = 660, AT_H = 1350;
const S = 660 / 969, OX = (1920 - 2048 * S) / 2;
const at = (x, y) => [OX + S * x, S * y];                // a point of the owner's picture on the panel
const DL = at(408, 482), DR = at(1650, 482);
const RING = 240;                                          // the dials' outer ring, px
const A = { L: [-2.3562, 1.7453], R: [-1.7453, 2.0595] };  // their sweeps (bake_fo_art.py ANG): the right one clear of the cap  // their sweeps (bake_fo_art.py ANG)
const READY = 0.25;
const STRIP = [0, 990, 1000, 72, 140, 0.04];               // the numbers unrolled in the atlas (bake_fo_art.py)
const LAMPS = [at(670, 95), at(1395, 95)];
const SCREEN = [at(620, 602), at(1420, 850)];              // the green screen's glass
const BARS = { x: at(732, 0)[0], w: 116, h: 17, y: [at(0, 663)[1], at(0, 720)[1], at(0, 790)[1]] };
const CAP = at(1925, 760);
const LOGO = [at(860, 0), at(1225, 280)];
const EMB = [at(600, 862), at(750, 925), at(1300, 862), at(1452, 925)];
const MAP_RECT = [790, 150, 340, 400];

const f = (n) => (+n).toFixed(4);
const v2 = (a) => 'vec2(' + f(a[0]) + ', ' + f(a[1]) + ')';

const SKY_FS = [
    'precision highp float;',
    'uniform sampler2D u_ctex;', 'uniform float u_clock;', 'uniform vec4 u_cm;', 'uniform vec4 u_cb;', 'uniform vec4 u_nv;', 'uniform vec4 u_hy;', 'uniform vec4 u_hz;', 'uniform vec4 u_ha;',
    'varying vec2 v_uv;',
    'float tx(vec2 q) { return texture2D(u_ctex, q / vec2(' + f(LW) + ', ' + f(AT_H) + ')).r; }',
    'float hs(float v) { return fract(sin(v * 12.9898) * 43758.5453); }',
    'void main() {',
    '    vec2 p = v_uv * vec2(' + f(LW) + ', ' + f(LH) + ');',
    '    float t = u_clock, sp = clamp(u_hz.y - 1.0, 0.0, 1.0), el = 1.0 - clamp(u_hz.y, 0.0, 1.0);',
    '    vec3 acc = mix(mix(vec3(1.0, 0.70, 0.20), vec3(0.30, 0.86, 1.0), el), vec3(1.0, 0.28, 0.10), sp);',
    '    vec3 blue = vec3(0.30, 0.70, 1.0);',
    '    float gl = clamp(abs(u_ha.w - u_hz.y) * 1.6, 0.0, 1.0) * step(0.45, hs(floor(t * 22.0)));',      // the mode's glitch
    // the owner's picture
    '    vec2 h = clamp(p * 0.5, vec2(0.5), vec2(959.5, 329.5));',
    '    float Y = tx(clamp(p, vec2(0.5), vec2(1919.5, 659.5))), cb = tx(vec2(h.x, 660.0 + h.y)) - 0.502, cr = tx(vec2(960.0 + h.x, 660.0 + h.y)) - 0.502;',
    '    vec3 col = clamp(vec3(Y + 1.402 * cr, Y - 0.344 * cb - 0.714 * cr, Y + 1.772 * cb), 0.0, 1.0);',
    '    float warm = smoothstep(0.10, 0.28, col.r - col.b) * smoothstep(0.30, 0.55, Y);',
    // the lamps: energy lights (left driving, right charging), shift lights in Sport; a petrol car: they breathe
    '    if (p.y < 110.0 && abs(p.x - 966.0) < 300.0) {',
    '        float side = step(966.0, p.x);',
    '        vec2 L = mix(' + v2(LAMPS[0]) + ', ' + v2(LAMPS[1]) + ', side);',
    '        float d = length(p - L), shift = step(u_cm.w - 0.07, u_nv.y) * u_hy.x * step(0.5, fract(t * 6.0));',
    '        float I = mix(0.45 + 0.15 * sin(t * 1.7 + side * 2.0), mix(0.30 + 0.9 * u_hy.y, 0.30 + 0.9 * u_hy.z, side), u_hz.x);',
    '        I = mix(I, 0.25 + 1.1 * shift, sp);',
    '        vec3 Lc = mix(mix(acc, blue, side * u_hz.x * (1.0 - sp)), vec3(1.0, 0.2, 0.1), sp * shift);',
    '        float k = smoothstep(26.0, 20.0, d);',
    '        col = mix(col, Lc * (0.25 + Y * 1.6) * I, k * 0.85) + Lc * I * exp(-max(d - 20.0, 0.0) / 16.0) * 0.45;',
    '    }',
    // a light sweep over the logo and over the bottle cap, the emblems breathing
    '    if (p.x > ' + f(LOGO[0][0]) + ' && p.x < ' + f(LOGO[1][0]) + ' && p.y < ' + f(LOGO[1][1]) + ')',
    '        col += vec3(1.0, 0.95, 0.8) * warm * exp(-pow((p.x + p.y * 0.45 - mod(t * 140.0, 1700.0) - 600.0) / 16.0, 2.0)) * 0.7;',
    '    vec2 cq = p - ' + v2(CAP) + ';',
    '    if (dot(cq, cq) < 4500.0) col += vec3(1.0) * smoothstep(0.35, 0.7, Y) * exp(-pow((cq.x - cq.y + 280.0 - mod(t * 90.0, 700.0)) / 8.0, 2.0)) * 0.6;',
    '    if (p.y > ' + f(EMB[0][1]) + ' && p.y < ' + f(EMB[1][1]) + ' && ((p.x > ' + f(EMB[0][0]) + ' && p.x < ' + f(EMB[1][0]) + ') || (p.x > ' + f(EMB[2][0]) + ' && p.x < ' + f(EMB[3][0]) + ')))',
    '        col *= 1.0 + warm * (0.25 + 0.25 * sin(t * 1.8));',
    // --- the dials ---
    '    float side = step(966.0, p.x);',
    '    vec2 q = p - mix(' + v2(DL) + ', ' + v2(DR) + ', side);',
    '    float r = length(q);',
    '    if (r < ' + f(RING + 14) + ' && r > 120.0 && dot(cq, cq) > 4700.0) {',
    '        float a0 = mix(' + f(A.L[0]) + ', ' + f(A.R[0]) + ', side), a1 = mix(' + f(A.L[1]) + ', ' + f(A.R[1]) + ', side);',
    '        float a = atan(q.x, -q.y), u = (a - a0) / (a1 - a0), ins = step(-0.003, u) * step(u, 1.003);',
    '        float ev = (1.0 - u_hy.x) * side;',
    '        float pw = ' + f(READY) + ' + ' + f(1 - READY) + ' * u_hy.y - ' + f(READY) + ' * u_hy.z;',
    '        float val = mix(u_nv.x, mix(pw, u_nv.y, u_hy.x), side), org = ' + f(READY) + ' * ev;',
    '        vec3 lc = mix(acc, blue, ev * step(u, ' + f(READY) + ')) * (1.0 - 0.6 * gl);',
    '        float red = side * u_hy.x * step(u_cm.w, u);',
    '        float N = mix(mix(8.0, 13.0, u_ha.y), mix(u_ha.x, 8.0, ev), side), k = u * N * 2.0;',
    '        float arcw = (a1 - a0) * r / (N * 2.0), dk = abs(fract(k + 0.5) - 0.5) * arcw, big = step(mod(floor(k + 0.5) + 0.25, 2.0), 0.5);',
    '        float mark = smoothstep(mix(1.6, 2.6, big), mix(0.6, 1.4, big), dk) * step(mix(220.0, 206.0, big), r) * step(r, 233.0) * ins;',
    '        vec3 tick = mix(vec3(1.0, 0.86, 0.55), vec3(1.0, 0.18, 0.10), red);',
    '        col = mix(col, tick, mark * mix(0.6, 0.95, big));',
    '        col += mix(lc, vec3(1.0, 0.2, 0.1), red) * smoothstep(1.8, 0.6, abs(r - ' + f(RING) + ')) * 0.55 * ins;',
    '        col += vec3(1.0, 0.16, 0.08) * red * ins * smoothstep(5.0, 3.0, abs(r - 228.0)) * 0.7;',
    // the numbers, those of the two right-hand scales fading into each other
    '        vec2 sq = vec2((u + ' + f(STRIP[5]) + ') / ' + f(1 + 2 * STRIP[5]) + ', r - ' + f(STRIP[4]) + ');',
    '        if (sq.x > 0.0 && sq.x < 1.0 && sq.y > 1.0 && sq.y < ' + f(STRIP[3] - 1) + ') {',
    '            vec2 so = vec2(' + f(STRIP[0]) + ' + sq.x * ' + f(STRIP[2]) + ', ' + f(STRIP[1]) + ' + sq.y);',
    '            float nu = mix(tx(so + vec2(0.0, ' + f(STRIP[3]) + ' * mix(u_ha.y, 4.0, side))), tx(so + vec2(0.0, ' + f(STRIP[3]) + ' * mix(u_ha.y, 2.0 + (u_ha.x - 7.0), side))), mix(1.0, u_hy.x, side));',
    '            col = mix(col, mix(mix(vec3(1.0, 0.80, 0.36), lc, 0.35), vec3(1.0, 0.25, 0.15), red), nu);',
    '            col += lc * nu * 0.25;',
    '        }',
    // lit to the value along the ring
    '        float lit = ins * smoothstep(min(org, val) - 0.004, min(org, val) + 0.002, u) * smoothstep(max(org, val) + 0.004, max(org, val) - 0.002, u);',
    '        col += mix(lc, vec3(1.0, 0.2, 0.1), red) * lit * (smoothstep(4.0, 2.0, abs(r - 246.0)) * 0.9 + exp(-abs(r - 246.0) / 8.0) * 0.4);',
    // the needle
    '        float na = a0 + val * (a1 - a0);',
    '        vec2 nd = vec2(sin(na), -cos(na));',
    '        float al = dot(q, nd), ac = abs(q.x * nd.y - q.y * nd.x);',
    '        vec3 nc = mix(lc, vec3(1.0, 0.2, 0.1), side * u_hy.x * step(u_cm.w, val));',
    '        col += nc * exp(-ac / 7.0) * smoothstep(140.0, 175.0, al) * smoothstep(250.0, 232.0, al) * 0.5;',
    '        col = mix(col, mix(nc, vec3(1.0, 0.95, 0.85), 0.5), smoothstep(150.0, 154.0, al) * smoothstep(236.0, 232.0, al) * smoothstep(3.4, 2.0, ac + (236.0 - al) * 0.012));',
    '    }',
    // the fuel (left) and the battery (right) along each dial's foot
    '    float b = atan(q.x, q.y);',
    '    if (abs(b) < 0.62 && r > 206.0 && r < 224.0 && dot(cq, cq) > 4700.0) {',
    '        float fl = (b + 0.6) / 1.2, lv = mix(u_nv.w, u_hy.w, side), seg = step(0.14, fract(fl * 14.0));',
    '        vec3 bc = mix(mix(vec3(1.0, 0.72, 0.22), acc, 0.4 * side), vec3(1.0, 0.2, 0.1), step(lv, 0.149));',
    '        col = mix(col, mix(col * 0.5, bc, step(fl, lv)), seg * smoothstep(0.62, 0.58, abs(b)) * smoothstep(206.0, 208.0, r) * smoothstep(224.0, 222.0, r));',
    '    }',
    // --- the green screen: its bars, scanlines, a rolling refresh band, flicker; a glitch as the drive mode changes ---
    '    vec2 sc = (p - ' + v2([(SCREEN[0][0] + SCREEN[1][0]) / 2, (SCREEN[0][1] + SCREEN[1][1]) / 2]) + ') / ' + v2([(SCREEN[1][0] - SCREEN[0][0]) / 2, (SCREEN[1][1] - SCREEN[0][1]) / 2]) + ';',
    '    if (abs(sc.x) < 1.0 && abs(sc.y) < 1.0) {',
    '        vec3 G = vec3(0.42, 1.0, 0.45);',
    '        float bx = (p.x - ' + f(BARS.x) + ') / ' + f(BARS.w) + ';',
    '        float row = floor((p.y - ' + f(BARS.y[0] - 14) + ') / ' + f((BARS.y[2] - BARS.y[0]) / 2) + ' + 0.5);',
    '        float by = p.y - mix(mix(' + f(BARS.y[0]) + ', ' + f(BARS.y[1]) + ', step(0.5, row)), ' + f(BARS.y[2]) + ', step(1.5, row));',
    '        if (bx > -0.02 && bx < 1.02 && abs(by) < ' + f(BARS.h / 2 + 2) + ' && row > -0.5 && row < 2.5) {',
    '            float v = mix(mix(u_hy.w, mix(u_nv.y, u_hy.y, u_hz.x), step(0.5, row)), mix(u_nv.z, u_hy.z, u_hz.x), step(1.5, row));',
    '            float seg = mix(1.0, step(0.18, fract(bx * 8.0)), step(1.5, row));',
    '            float frame = step(abs(by), ' + f(BARS.h / 2 + 1.5) + ') * (1.0 - step(abs(by), ' + f(BARS.h / 2 - 0.5) + ') * step(0.008, bx) * step(bx, 0.992));',
    '            float fill = step(bx, v) * step(abs(by), ' + f(BARS.h / 2 - 2) + ') * seg;',
    '            col = mix(col, G * (0.85 + 0.15 * sin(p.y * 2.0)), max(fill, frame * 0.8));',
    '        }',
    '        float roll = exp(-pow((p.y - ' + f(SCREEN[0][1]) + ' - mod(t * 70.0, 260.0)) / 12.0, 2.0));',
    '        col *= (0.88 + 0.12 * sin(p.y * 3.1416)) * (0.95 + 0.05 * hs(floor(t * 14.0)));',
    '        col += G * (roll * 0.06 + gl * 0.25 * step(0.6, hs(floor(p.y / 6.0) + floor(t * 30.0))));',
    '    }',
    // dust in the air (green), embers in Sport
    '    vec2 eq = p + vec2(14.0 * sin(t * 0.4 + p.y * 0.01), (10.0 + 30.0 * sp) * t);',
    '    vec2 ec = floor(eq / 80.0), er = eq - ec * 80.0 - 40.0 - 24.0 * vec2(hs(ec.x + ec.y * 7.0) - 0.5, hs(ec.y + ec.x * 3.0) - 0.5);',
    '    col += mix(vec3(0.5, 1.0, 0.45), vec3(1.0, 0.45, 0.15), sp) * step(0.83 - 0.12 * sp, hs(ec.x * 5.3 + ec.y * 1.9)) * smoothstep(1.8, 0.4, length(er)) * (0.35 + 0.35 * sin(t * 2.1 + ec.x));',
    // the Waze window opening: a ring of light round it
    '    if (u_cb.x > 0.004) {',
    '        vec2 wq = (p - ' + v2([MAP_RECT[0] + MAP_RECT[2] / 2, MAP_RECT[1] + MAP_RECT[3] / 2]) + ') / ' + v2([MAP_RECT[2] / 2 + 12, MAP_RECT[3] / 2 + 12]) + ';',
    '        col += acc * smoothstep(0.03, 0.0, abs(max(abs(wq.x), abs(wq.y)) - 1.0)) * u_cb.x * (1.0 - u_cb.y) * (0.5 + 0.3 * sin(t * 5.0 + p.x * 0.04 + p.y * 0.04));',
    '    }',
    '    gl_FragColor = vec4(col, 1.0);',
    '}',
].join('\n');

/** The speed's scale: evenly apart, as the design's. */
const SPEEDS = { us: [0, 20, 40, 60, 80, 100, 120, 140, 160], metric: [0, 20, 40, 60, 80, 100, 120, 140, 160, 180, 200, 220, 240, 260] };

module.exports = { fosky: SKY_FS, SPEEDS, at, layout: { LW, LH, AT_H, DL, DR, RING, LAMPS, SCREEN, BARS, CAP, MAP_RECT } };
