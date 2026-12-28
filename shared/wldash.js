'use strict';
/**
 * Wasteland (Dec 25 2026): the first theme made for plug-in hybrids, from the owner's picture of the idea ("make it like this
 * add your own touch this will be for hybrid cars so make sure it works with their features"). A dead plain at night, painted
 * by tools/bake_wl_art.py (our own), with the car's two energies running through it:
 *
 *   The left dial the speed. The right dial changes with what drives the car: the engine running, a rev counter; the engine
 *   off, a power meter as BMW's own (CHARGE | READY | eDRIVE), its needle sweeping from one scale to the other. With the
 *   engine running a thin inner arc still shows the electric motor helping or charging.
 *   The moon is the battery: it fills with the charge (red and beating under 15 %). Energy runs along the power line, left to
 *   right as the electric motor drives the car, back and blue as it charges. The wind turbines turn, the lamps flicker, the road
 *   runs with the speed, clouds and mist drift.
 *   Electric: green, with northern lights. Hybrid: green with an amber horizon, both energies. Sport: ember red, embers rising.
 *   A car without a high-voltage battery: the moon and the first row are the fuel, the oil's temperature is in the second row,
 *   the right dial is always the rev counter.
 *
 * wlsky: the whole panel above BMW's strip (1920 x 660), one R8 atlas (hud/art/wl-sky). Uniforms: u_ctex, u_clock (s), u_cm
 * (as every sky: Sport, speed, revs; .w the redline on the rev scale), u_cb (the Waze window: the rows make room, then it opens), u_nv (the speed and the revs
 * along their scales, 0..1), u_hy (the engine 0 off..1 running, the electric motor driving 0..1, charging 0..1, the battery or
 * the fuel 0..1), u_hz (a plug-in hybrid 0 / 1, the look 0 Electric .. 1 Hybrid .. 2 Sport, the road's phase, the mode marked
 * 0..2), u_ha (the rev scale's top in thousands, the numbers' strips: the speed's 0 mph / 1 km/h, the revs' 2 / 3). No loops; the clouds two reads.
 */
const LW = 1920, LH = 660, AT_H = 1370;
const DL = [428, 336], DR = [1492, 336], RAD = 254;      // the dials: centres, radius
const SWEEP = 2.2689;                                      // 130 degrees each side of the top
const MOON = [1012, 468, 41];
const MILLS = [[292, 446], [762, 478], [1702, 452]];
const READY = 0.25;                                        // READY on the power scale: charging below, driving above
const TABS = [840, 632, 120, 112, 30];                     // the drive modes: first centre x, y, apart, the mark's size
const BAR = [846, 274, 232, 9];                            // the battery's bar: x, y, w, h
const MAP_RECT = [710, 198, 500, 392];                     // the Waze window: the middle, between the dials
// The middle's lines (Dec 28 2026): all of it clear of the driver camera, whose lower edge is at about y 135 on a customer's 530e
// (it cut the temperature and the time at y 140): the texts' centres (tools/gen_wl_cluster.js) and the lines under and between.
const MID = { top: 168, line: 188, head: 210, rows: [248, 318, 379], seps: [287, 349] };
const STRIP = [260, 990, 1000, 76, 156, 0.06];             // the dials' numbers unrolled in the atlas (bake_wl_art.py strips): x, y, w, h, radius of row 0, past the ends

const f = (n) => (+n).toFixed(4);
const v2 = (a) => 'vec2(' + f(a[0]) + ', ' + f(a[1]) + ')';

const SKY_FS = [
    'precision highp float;',
    'uniform sampler2D u_ctex;', 'uniform float u_clock;', 'uniform vec4 u_cm;', 'uniform vec4 u_cb;', 'uniform vec4 u_nv;', 'uniform vec4 u_hy;', 'uniform vec4 u_hz;', 'uniform vec4 u_ha;',
    'varying vec2 v_uv;',
    'float tx(vec2 q) { return texture2D(u_ctex, q / vec2(' + f(LW) + ', ' + f(AT_H) + ')).r; }',
    'float cloud(vec2 q) { return tx(vec2(0.5, 990.5) + fract(q) * 255.0); }',
    'float hs(float v) { return fract(sin(v * 12.9898) * 43758.5453); }',
    'void main() {',
    '    vec2 p = v_uv * vec2(' + f(LW) + ', ' + f(LH) + ');',
    '    float t = u_clock, sp = clamp(u_hz.y - 1.0, 0.0, 1.0), hy = clamp(u_hz.y, 0.0, 1.0) * (1.0 - sp);',
    '    vec3 acc = mix(mix(vec3(0.40, 1.0, 0.27), vec3(0.34, 0.96, 0.46), hy), vec3(1.0, 0.33, 0.12), sp);',
    '    vec3 hor = mix(mix(vec3(0.62, 1.0, 0.40), vec3(1.0, 0.70, 0.26), hy), vec3(1.0, 0.56, 0.16), sp);',
    '    vec3 blue = vec3(0.30, 0.72, 1.0);',
    // the landscape in the mode's colours, the horizon in its own; clouds and mist drift over it
    '    float v = pow(tx(clamp(p, vec2(0.5), vec2(1919.5, 659.5))), 1.6);',
    '    float n1 = cloud(p * vec2(0.00062, 0.0021) + vec2(t * 0.0042, 0.0)), n2 = cloud(p * vec2(0.00115, 0.0030) + vec2(-t * 0.0065, 0.37));',
    '    float sky = smoothstep(545.0, 470.0, p.y), hq = (p.y - 520.0) / 92.0, hz = exp(-hq * hq) * 0.85;',
    '    vec3 base = mix(acc, hor, hz);',
    '    vec3 col = base * v * (1.35 + 0.55 * sky * (n1 - 0.45)) + clamp(v - 0.45, 0.0, 1.0);',
    '    col += base * 0.085 * n2 * smoothstep(470.0, 560.0, p.y) * smoothstep(660.0, 590.0, p.y);',
    // northern lights: Electric's, fainter in Hybrid, none in Sport
    '    float au = smoothstep(0.50, 0.86, n1) * smoothstep(40.0, 150.0, p.y) * smoothstep(400.0, 190.0, p.y);',
    '    col += mix(vec3(0.16, 0.95, 0.45), vec3(0.20, 0.75, 0.85), n2) * au * (0.55 + 0.45 * sin(p.x * 0.05 + n2 * 9.0 + t * 0.7)) * 0.30 * (1.0 - 0.6 * hy) * (1.0 - sp);',
    // the moon: the battery (or the fuel), filled from the bottom, its light with it
    '    vec2 mo = p - ' + v2(MOON) + ';',
    '    float md = length(mo), low = step(u_hy.w, 0.149) * step(0.001, u_hy.w);',
    '    vec3 mc = mix(mix(hor, vec3(1.0), 0.55), vec3(1.0, 0.22, 0.12), low * (0.65 + 0.35 * sin(t * 3.0)));',
    '    if (md < 200.0) {',
    '        float fill = smoothstep(-1.5, 1.5, mo.y - ' + f(MOON[2]) + ' * (1.0 - 2.0 * u_hy.w) + 1.6 * sin(mo.x * 0.14 + t * 1.3));',
    '        fill = mix(0.55, fill, step(0.001, u_hy.w));',
    '        float seas = 0.80 + 0.34 * cloud(mo * 0.0062 + 0.31);',
    '        col += mc * exp(-max(md - ' + f(MOON[2]) + ', 0.0) / 34.0) * (0.10 + 0.34 * u_hy.w) * step(' + f(MOON[2] - 1) + ', md);',
    '        col = mix(col, mc * seas * mix(0.17, 1.0, fill), smoothstep(' + f(MOON[2] + 1) + ', ' + f(MOON[2] - 1) + ', md));',
    '    }',
    // the ground: turbines, lamps, the power line, the road
    '    if (p.y > 400.0) {',
    '        vec2 mm = p.x < 527.0 ? ' + v2(MILLS[0]) + ' : p.x < 1232.0 ? ' + v2(MILLS[1]) + ' : ' + v2(MILLS[2]) + ';',
    '        vec2 mq = p - mm;',
    '        float mr = length(mq);',
    '        if (mr < 42.0) {',
    '            float an = mod(atan(mq.y, mq.x) + t * 1.15 + mm.x, 2.0944) - 1.0472;',
    '            float bl = smoothstep(1.0, 0.0, abs(an) * mr - 2.4 + mr * 0.045) * smoothstep(42.0, 39.0, mr);',
    '            col = mix(col, base * 0.035, max(bl, smoothstep(5.0, 3.6, mr)));',
    '        }',
    '        float hy2 = min(660.5 + p.y * 0.5, 989.4);',
    '        float lamp = tx(vec2(min(p.x * 0.5, 959.0), hy2)), way = tx(vec2(960.5 + p.x * 0.5, hy2));',
    '        col += mix(base, vec3(1.0), 0.25) * lamp * (0.62 + 0.38 * step(0.12, hs(floor(t * 7.0) + floor(p.x / 40.0) * 3.7)));',
    '        if (way > 0.01) {',
    '            float u = p.x / 213.3, d = u_hy.y, c = u_hy.z;',
    '            float fd = 1.0 - fract(u - t * 1.1), fc = fract(t * 1.1 + u);',
    '            float pd = pow(fd, 7.0) * smoothstep(1.0, 0.94, fd) * smoothstep(0.02, 0.10, d) * (0.55 + 0.45 * d);',
    '            float pc = pow(fc, 7.0) * smoothstep(1.0, 0.94, fc) * smoothstep(0.02, 0.10, c) * (0.55 + 0.45 * c);',
    '            col += (mix(acc, vec3(1.0), 0.45) * pd * 1.5 + mix(blue, vec3(1.0), 0.3) * pc * 1.6) * way;',
    '        }',
    '        float yr = (p.y - 541.0) / 119.0;',
    '        if (yr > 0.03) {',
    '            float da = step(0.52, fract(1.5 / yr + u_hz.z)) * smoothstep(1.6 + 4.0 * yr, 0.6 + 2.4 * yr, abs(p.x - 1008.0 - 6.0 * yr));',
    '            col += mix(base, vec3(1.0), 0.35) * da * smoothstep(0.03, 0.2, yr) * 0.75;',
    '        }',
    '    }',
    // embers rising in Sport, slow glowing spores else
    '    vec2 eq = p + vec2(16.0 * sin(t * 0.5 + p.y * 0.012), (14.0 + 34.0 * sp) * t);',
    '    vec2 ec = floor(eq / 74.0), er = eq - ec * 74.0 - 37.0 - 22.0 * vec2(hs(ec.x + ec.y * 7.0) - 0.5, hs(ec.y + ec.x * 3.0) - 0.5);',
    '    col += base * step(0.80 - 0.16 * sp, hs(ec.x * 5.3 + ec.y * 1.9)) * smoothstep(2.1, 0.5, length(er)) * (0.45 + 0.45 * sin(t * 2.3 + ec.x)) * smoothstep(120.0, 420.0, p.y);',
    // --- the dials ---
    '    float side = step(960.0, p.x), ev = (1.0 - u_hy.x) * side;',
    '    vec2 q = p - mix(' + v2(DL) + ', ' + v2(DR) + ', side);',
    '    float r = length(q);',
    '    if (r < ' + f(RAD + 34) + ') {',
    '        float a = atan(q.x, -q.y), u = (a + ' + f(SWEEP) + ') / ' + f(2 * SWEEP) + ', on = step(0.0, u) * step(u, 1.0);',
    // dark glass: the numbers above, the landscape in the bottom
    '        float in1 = smoothstep(' + f(RAD + 2) + ', ' + f(RAD - 2) + ', r);',
    '        col *= mix(1.0, mix(0.20, 0.92, smoothstep(62.0, 150.0, q.y)), in1);',
    '        col += base * in1 * 0.045 * smoothstep(' + f(RAD - 90) + ', ' + f(RAD) + ', r);',
    // what it shows: the speed; the revs; or the power, from READY either way
    '        float pw = ' + f(READY) + ' + ' + f(1 - READY) + ' * u_hy.y - ' + f(READY) + ' * u_hy.z;',
    '        float val = mix(u_nv.x, mix(pw, u_nv.y, u_hy.x), side), org = ' + f(READY) + ' * ev;',
    '        vec3 lc = mix(acc, blue, ev * step(u, ' + f(READY) + '));',
    '        float red = side * u_hy.x * step(u_cm.w, u);',
    '        lc = mix(lc, vec3(1.0, 0.16, 0.10), red);',
    // the scale: thin ring, marks, the red zone
    '        float N = mix(8.0, mix(u_ha.x, 8.0, ev), side), M = mix(4.0, 5.0, side), k = u * N * M;',
    '        float arcw = ' + f(2 * SWEEP) + ' * r / (N * M), dk = abs(fract(k + 0.5) - 0.5) * arcw, big = step(mod(floor(k + 0.5) + 0.25, M), 0.5);',
    '        float ins = step(-0.004, u) * step(u, 1.004);',
    '        float mark = smoothstep(mix(1.5, 2.3, big), mix(0.5, 1.2, big), dk) * step(mix(236.0, 226.0, big), r) * step(r, 246.0) * ins;',
    '        col = mix(col, mix(vec3(0.92, 0.97, 0.92), lc, max(red, ev * step(u, ' + f(READY - 0.01) + '))) , mark * mix(0.55, 0.95, big));',
    '        col += lc * smoothstep(2.0, 0.6, abs(r - ' + f(RAD) + ')) * mix(0.35, 0.55, on);',
    '        col += vec3(1.0, 0.16, 0.10) * red * on * smoothstep(3.6, 2.4, abs(r - 243.0)) * 0.8;',
    // the numbers (unrolled in the atlas), those of the two scales fading into each other
    '        vec2 sq = vec2((u + ' + f(STRIP[5]) + ') / ' + f(1 + 2 * STRIP[5]) + ', r - ' + f(STRIP[4]) + ');',
    '        if (sq.x > 0.0 && sq.x < 1.0 && sq.y > 1.0 && sq.y < ' + f(STRIP[3] - 1) + ') {',
    '            vec2 so = vec2(' + f(STRIP[0]) + ' + sq.x * ' + f(STRIP[2]) + ', ' + f(STRIP[1]) + ' + sq.y);',
    '            float nu = mix(tx(so + vec2(0.0, ' + f(STRIP[3]) + ' * mix(u_ha.y, 4.0, side))), tx(so + vec2(0.0, ' + f(STRIP[3]) + ' * mix(u_ha.y, u_ha.z, side))), mix(1.0, u_hy.x, side));',
    '            col = mix(col, mix(vec3(0.95, 1.0, 0.95), vec3(1.0, 0.45, 0.38), red), nu);',
    '        }',
    // lit to the value, glowing outside the ring
    '        float lit = on * smoothstep(min(org, val) - 0.004, min(org, val) + 0.002, u) * smoothstep(max(org, val) + 0.004, max(org, val) - 0.002, u);',
    '        col += lc * lit * (smoothstep(4.2, 2.2, abs(r - ' + f(RAD + 6) + ')) * 0.95 + exp(-abs(r - ' + f(RAD + 6) + ') / 9.0) * 0.42);',
    // the motor with the engine running: a thin arc inside
    '        float ar = smoothstep(2.6, 1.4, abs(r - 146.0)) * on * side * u_hy.x * u_hz.x;',
    '        float al = smoothstep(min(' + f(READY) + ', pw) - 0.003, min(' + f(READY) + ', pw), u) * smoothstep(max(' + f(READY) + ', pw) + 0.003, max(' + f(READY) + ', pw), u);',
    '        col = mix(col, mix(vec3(0.10), mix(acc, blue, step(u, ' + f(READY) + ')), max(al, 0.14)), ar * 0.95);',
    // the needle
    '        float na = val * ' + f(2 * SWEEP) + ' - ' + f(SWEEP) + ';',
    '        vec2 nd = vec2(sin(na), -cos(na));',
    '        float al2 = dot(q, nd), ac = abs(q.x * nd.y - q.y * nd.x), nb = smoothstep(212.0, 216.0, al2) * smoothstep(258.0, 254.0, al2);',
    '        vec3 nc = mix(mix(acc, blue, ev * step(val, ' + f(READY - 0.005) + ')), vec3(1.0, 0.2, 0.12), side * u_hy.x * step(u_cm.w, val));',
    '        col += nc * exp(-ac / 8.0) * smoothstep(196.0, 226.0, al2) * smoothstep(276.0, 256.0, al2) * 0.55;',
    '        col = mix(col, mix(nc, vec3(1.0), 0.55), nb * smoothstep(3.6, 2.2, ac + (258.0 - al2) * 0.030));',
    '    } else {',
    // --- the middle ---
    '        float mid = 1.0 - u_cb.x;',
    '        vec2 c = vec2(abs(p.x - 960.0), p.y);',
    '        float pan = smoothstep(248.0, 190.0, c.x) * smoothstep(130.0, 166.0, p.y) * smoothstep(436.0, 388.0, p.y) * mid;',
    '        col *= 1.0 - 0.62 * pan;',
    // the line under the temperature and the time, and those between the rows
    '        float ly = ' + f(MID.line) + ' - clamp((c.x - 176.0) * 0.62, 0.0, 22.0);',
    '        col += acc * mid * step(c.x, 216.0) * (smoothstep(1.7, 0.6, abs(p.y - ly)) * 0.9 + exp(-abs(p.y - ly) / 7.0) * 0.18);',
    '        col += acc * mid * smoothstep(172.0, 120.0, c.x) * (smoothstep(1.2, 0.4, abs(p.y - ' + f(MID.seps[0]) + ')) + smoothstep(1.2, 0.4, abs(p.y - ' + f(MID.seps[1]) + '))) * 0.30;',
    // the battery's bar
    '        vec2 b = p - ' + v2(BAR) + ';',
    '        if (b.x > -3.0 && b.x < ' + f(BAR[2] + 3) + ' && b.y > -3.0 && b.y < ' + f(BAR[3] + 3) + ') {',
    '            float e = min(min(b.x, ' + f(BAR[2]) + ' - b.x), min(b.y, ' + f(BAR[3]) + ' - b.y));',
    '            float lt = step(b.x, u_hy.w * ' + f(BAR[2]) + ') * step(0.10, fract(b.x / ' + f(BAR[2] / 10) + '));',
    '            vec3 bc = mix(mix(acc, vec3(1.0), 0.12), vec3(1.0, 0.2, 0.12), low);',
    '            bc += vec3(0.5) * lt * (u_hy.y + u_hy.z) * pow(max(0.0, sin(b.x * 0.05 - t * 4.0 * sign(u_hy.y - u_hy.z))), 8.0);',
    '            col = mix(col, mix(bc * 0.14, bc, lt), smoothstep(-0.5, 0.8, e) * mid);',
    '        }',
    // the drive modes along the bottom, the one the car is in marked (the mark slides)
    '        float tr = smoothstep(1.5, -1.5, (c.x - 186.0 - (p.y - 610.0) * 0.9) * 0.7) * smoothstep(609.0, 612.0, p.y);',
    '        col = mix(col, col * 0.18 + acc * 0.012, tr * 0.92);',
    '        col += acc * 0.45 * smoothstep(1.6, 0.6, abs(p.y - 611.0)) * step(c.x, 187.0);',
    '        vec2 tq = abs(p - vec2(' + f(TABS[0]) + ' + ' + f(TABS[2]) + ' * u_hz.w, ' + f(TABS[1]) + ')) - ' + v2([TABS[3] / 2 - 7, TABS[4] / 2 - 7]) + ';',
    '        float td = length(max(tq, 0.0)) + min(max(tq.x, tq.y), 0.0) - 7.0;',
    '        col += acc * (smoothstep(1.4, 0.4, abs(td)) * 0.95 + exp(-abs(td) / 5.0) * 0.20 + smoothstep(0.5, -0.5, td) * 0.10);',
    '    }',
    // the Waze window opening: a ring of light round where it opens
    '    if (u_cb.x > 0.004) {',
    '        vec2 wq = (p - ' + v2([MAP_RECT[0] + MAP_RECT[2] / 2, MAP_RECT[1] + MAP_RECT[3] / 2]) + ') / ' + v2([MAP_RECT[2] / 2 + 12, MAP_RECT[3] / 2 + 12]) + ';',
    '        col += acc * smoothstep(0.03, 0.0, abs(max(abs(wq.x), abs(wq.y)) - 1.0)) * u_cb.x * (1.0 - u_cb.y) * (0.5 + 0.3 * sin(t * 5.0 + p.x * 0.04 + p.y * 0.04));',
    '    }',
    '    gl_FragColor = vec4(col, 1.0);',
    '}',
].join('\n');

/** The speed's scale: nine numbers, evenly apart (BMW's own shape: finer at town speeds). */
const SPEEDS = { us: [0, 20, 40, 60, 80, 100, 120, 140, 160], metric: [0, 20, 40, 60, 100, 140, 180, 220, 260] };

module.exports = { wlsky: SKY_FS, SPEEDS, layout: { LW, LH, AT_H, DL, DR, RAD, SWEEP, MOON, MILLS, READY, TABS, BAR, MAP_RECT, STRIP, MID } };
