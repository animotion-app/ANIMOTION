'use strict';
/**
 * 992 GT3 RS cluster theme: one effect layer (GLSL ES 1.00) that draws the five dials of the layout: a small
 * clock / outside temperature dial on the left, the speedometer, the big rev counter in the middle, a round
 * info panel (range, oil, water, boost bars) and a small coolant / fuel dial on the right. The numbers around the
 * dials and the texts inside them are text widgets (tools/gen_rs_cluster.js places them from the same geometry).
 * Original artwork drawn from the layout of the owner's reference photo: no logos, badges or fonts of the car's maker.
 *
 * With the Waze map showing inside the theme (u_hole set, "holeWhen": "mapUp") the rev counter goes and its place
 * becomes the map window, with a thin yellow edge.
 *
 *   u_d  mph, rpm, coolant C, fuel 0..1
 *   u_e  redline rpm, speedometer's full scale (200 mph / 320 km/h), speed in the display unit, flash 0/1 (shift cue)
 *   u_b  bar fills 0..1: range (fuel), oil, water, boost
 *   u_f  coolant dial pointer 0..1, 0, 0, 0
 */
const DIALS = {
    // centre x, y, radius
    clock: [164, 372, 137],
    speed: [501, 364, 181],
    tach: [960, 340, 256],
    info: [1426, 360, 175],
    aux: [1755, 372, 137],
};
// the speedometer's and rev counter's sweep: from -130 degrees to +130 degrees clockwise from twelve o'clock
const SWEEP = { a0: -130, span: 260 };
// the info panel: row centres from the dial's centre, bar left / width, and the row count
const INFO = { rows: [-60, -19, 22, 63], barX: -60, barW: 92, barH: 8 };
const HOLE = [708, 104, 504, 468];   // the Waze map's window while it shows (replaces the rev counter)

const f = (n) => (+n).toFixed(4);
const D = (k) => 'vec2(' + f(DIALS[k][0]) + ',' + f(DIALS[k][1]) + ')';

const FS = [
    'precision highp float;',
    'uniform vec4 u_d;', 'uniform vec4 u_e;', 'uniform vec4 u_b;', 'uniform vec4 u_f;', 'uniform vec4 u_hole;', 'uniform float u_holeR;',
    'varying vec2 v_uv;',
    'const float A0 = ' + f(SWEEP.a0 * Math.PI / 180) + ';',
    'const float SW = ' + f(SWEEP.span * Math.PI / 180) + ';',
    'const vec3 YEL = vec3(1.0, 0.80, 0.0);',
    'const vec3 RED = vec3(0.93, 0.08, 0.10);',
    'const vec3 FACE = vec3(0.035, 0.037, 0.043);',
    'float cv(float d) { return clamp(0.5 - d, 0.0, 1.0); }',
    // clockwise angle from twelve o'clock, -pi..pi
    'float ang(vec2 d) { return atan(d.x, -d.y); }',
    // ticks: n intervals, m minor steps in each, over the sweep; returns (major cover, minor cover)
    'vec2 ticks(float a, float r, float n, float m, float rMaj, float rMin, float rOut, float wMaj, float wMin) {',
    '    float u = (a - A0) / SW * n * m;',
    '    float k = floor(u + 0.5);',
    '    float inr = step(-0.2, u) * step(u, n * m + 0.2);',
    '    float off = (u - k) / (n * m) * SW * r;',
    '    float isMaj = step(abs(mod(k, m)), 0.1);',
    '    float maj = isMaj * cv(abs(off) - 0.5 * wMaj) * cv(max(rMaj - r, r - rOut)) * inr;',
    '    float mnr = (1.0 - isMaj) * cv(abs(off) - 0.5 * wMin) * cv(max(rMin - r, r - rOut)) * inr;',
    '    return vec2(maj, mnr);',
    '}',
    // a needle from the dial's centre: along, perpendicular distance
    'float needle(vec2 d, float a, float tail, float len, float w0, float w1) {',
    '    vec2 n = vec2(sin(a), -cos(a));',
    '    float al = dot(d, n), pe = abs(dot(d, vec2(-n.y, n.x)));',
    '    float t = clamp((al + tail) / (len + tail), 0.0, 1.0);',
    '    float w = mix(w0, w1, t);',
    '    return cv(pe - 0.5 * w) * cv(max(-tail - al, al - len));',
    '}',
    'vec3 hub(vec3 c, float r, float rad) {',
    '    float h = cv(r - rad);',
    '    vec3 s = vec3(0.80) - 0.35 * smoothstep(0.0, rad, r);',
    '    c = mix(c, s, h);',
    '    return mix(c, vec3(0.1), cv(r - rad * 0.35));',
    '}',
    'void main() {',
    '    vec2 p = v_uv * vec2(1920.0, 660.0);',
    '    bool map = u_hole.z > 0.0;',
    '    vec3 c = vec3(0.0);',
    // ------------------------------------------------ clock dial
    '    vec2 d = p - ' + D('clock') + ';',
    '    float r = length(d);',
    '    if (r < ' + f(DIALS.clock[2] + 3) + ') {',
    '        c = mix(c, FACE, cv(r - ' + f(DIALS.clock[2]) + '));',
    '        c = mix(c, vec3(0.30), cv(abs(r - ' + f(DIALS.clock[2] - 1) + ') - 1.2));',
    '        c = mix(c, vec3(0.75), cv(abs(d.y - 2.0) - 0.8) * cv(abs(d.x) - 62.0));',
    '    }',
    // ------------------------------------------------ speedometer
    '    d = p - ' + D('speed') + ';',
    '    r = length(d);',
    '    if (r < ' + f(DIALS.speed[2] + 3) + ') {',
    '        float a = ang(d);',
    '        c = mix(c, FACE, cv(r - ' + f(DIALS.speed[2]) + '));',
    '        c = mix(c, vec3(0.30), cv(abs(r - ' + f(DIALS.speed[2] - 1) + ') - 1.2));',
    '        vec2 t = ticks(a, r, 10.0, 2.0, 140.0, 152.0, 167.0, 3.2, 2.0);',
    '        c = mix(c, vec3(0.92), t.x);',
    '        c = mix(c, YEL, t.y);',
    '        float sp = clamp(u_e.z / max(u_e.y, 1.0), 0.0, 1.0);',
    '        float nd = needle(d, A0 + sp * SW, 26.0, 150.0, 8.0, 3.5);',
    '        c = mix(c, YEL, nd);',
    '        c = hub(c, r, 17.0);',
    '    }',
    // ------------------------------------------------ rev counter (gone while the map shows)
    '    d = p - ' + D('tach') + ';',
    '    r = length(d);',
    '    if (!map && r < ' + f(DIALS.tach[2] + 3) + ') {',
    '        float a = ang(d);',
    '        float red = u_e.x / 8000.0;',
    '        c = mix(c, vec3(0.10), cv(r - ' + f(DIALS.tach[2]) + '));',
    '        c = mix(c, FACE, cv(r - ' + f(DIALS.tach[2] - 14) + '));',
    '        c = mix(c, vec3(0.42), cv(abs(r - ' + f(DIALS.tach[2] - 1.5) + ') - 1.2));',
    '        c = mix(c, vec3(0.26), cv(abs(r - ' + f(DIALS.tach[2] - 14) + ') - 1.0));',
    '        float f = (a - A0) / SW;',
    '        float zone = step(red, f) * step(f, 1.0) * step(0.0, f);',
    '        float flash = u_e.w;',
    '        vec3 zc = mix(vec3(0.62, 0.05, 0.07), RED, flash);',
    '        c = mix(c, zc, zone * cv(abs(r - 241.0) - 4.5));',
    '        c = mix(c, zc, zone * cv(abs(r - 229.0) - 1.0) * 0.8);',
    '        vec2 t = ticks(a, r, 8.0, 5.0, 205.0, 217.0, 233.0, 4.0, 2.2);',
    '        vec3 tc = mix(vec3(0.95), RED, zone);',
    '        c = mix(c, tc, t.x);',
    '        c = mix(c, mix(YEL, RED, zone), t.y);',
    '        c = mix(c, vec3(0.012), cv(r - 150.0));',
    '        c = mix(c, vec3(0.30), cv(abs(r - 150.0) - 1.2));',
    '        float rp = clamp(u_d.y / 8000.0, 0.0, 1.0);',
    '        float nd = needle(d, A0 + rp * SW, 30.0, 232.0, 9.0, 4.0);',
    '        c = mix(c, YEL, nd);',
    '        c = hub(c, r, 18.0);',
    '    }',
    // ------------------------------------------------ info panel
    '    d = p - ' + D('info') + ';',
    '    r = length(d);',
    '    if (r < ' + f(DIALS.info[2] + 3) + ') {',
    '        float a = ang(d);',
    '        c = mix(c, FACE, cv(r - ' + f(DIALS.info[2]) + '));',
    '        c = mix(c, vec3(0.90), cv(abs(r - ' + f(DIALS.info[2] - 2) + ') - 1.8));',
    '        float fa = abs(a);',
    '        c = mix(c, YEL, step(2.35, fa) * step(fa, 2.85) * cv(abs(r - 160.0) - 4.0));',
    '        for (int i = 0; i < 4; i++) {',
    '            float yr = ' + f(INFO.rows[0]) + ';',
    '            if (i == 1) yr = ' + f(INFO.rows[1]) + ';',
    '            if (i == 2) yr = ' + f(INFO.rows[2]) + ';',
    '            if (i == 3) yr = ' + f(INFO.rows[3]) + ';',
    '            float fill = u_b.x;',
    '            if (i == 1) fill = u_b.y;',
    '            if (i == 2) fill = u_b.z;',
    '            if (i == 3) fill = u_b.w;',
    '            float x0 = ' + f(INFO.barX) + ';',
    '            float w = ' + f(INFO.barW) + ';',
    '            float bh = ' + f(INFO.barH) + ';',
    '            float inY = cv(abs(d.y - yr) - 0.5 * bh);',
    '            float inX = cv(abs(d.x - (x0 + 0.5 * w)) - 0.5 * w);',
    '            c = mix(c, vec3(0.20), inY * inX);',
    '            float fx = clamp((d.x - x0) / w, 0.0, 1.0);',
    '            c = mix(c, vec3(0.92), inY * inX * step(fx, clamp(fill, 0.0, 1.0)) * step(0.001, fill));',
    '            c = mix(c, RED, cv(abs(d.y - yr) - 0.5 * bh - 3.0) * cv(abs(d.x - (x0 + w + 4.0)) - 1.6));',
    '            c = mix(c, vec3(0.55), cv(abs(d.y - yr) - 0.5 * bh - 3.0) * cv(abs(d.x - (x0 - 4.0)) - 1.2));',
    '        }',
    '    }',
    // ------------------------------------------------ coolant / fuel dial
    '    d = p - ' + D('aux') + ';',
    '    r = length(d);',
    '    if (r < ' + f(DIALS.aux[2] + 3) + ') {',
    '        float a = ang(d);',
    '        c = mix(c, FACE, cv(r - ' + f(DIALS.aux[2]) + '));',
    '        c = mix(c, vec3(0.90), cv(abs(r - ' + f(DIALS.aux[2] - 2) + ') - 1.8));',
    // coolant on the top arc: 60..120 C over -80..+80 degrees
    '        float u = (a + 1.3963) / 2.7925 * 12.0;',
    '        float k = floor(u + 0.5);',
    '        float inr = step(-0.2, u) * step(u, 12.2);',
    '        float off = (u - k) / 12.0 * 2.7925 * r;',
    '        float maj = step(abs(mod(k, 2.0)), 0.1);',
    '        float tk = cv(abs(off) - mix(1.0, 1.7, maj)) * cv(max(mix(104.0, 96.0, maj) - r, r - 118.0)) * inr;',
    '        float hot = step(10.0, k);',
    '        c = mix(c, mix(YEL, RED, hot), tk);',
    '        float cf = clamp(u_f.x, 0.0, 1.0);',
    '        float ca = -1.3963 + cf * 2.7925;',
    '        vec2 cn = vec2(sin(ca), -cos(ca));',
    '        float cal = dot(d, cn), cpe = abs(dot(d, vec2(-cn.y, cn.x)));',
    '        c = mix(c, vec3(1.0), cv(cpe - 2.0) * cv(max(80.0 - cal, cal - 98.0)));',
    // fuel on the bottom arc, empty at the left
    '        float b = a < 0.0 ? a + 6.2832 : a;',
    '        float inB = step(2.0, b) * step(b, 4.2832);',
    '        float ring = cv(abs(r - 104.0) - 6.0) * inB;',
    '        float fl = clamp(u_d.w, 0.0, 1.0);',
    '        float lit = step(4.2832 - fl * 2.2832, b);',
    '        vec3 fc = mix(RED, vec3(0.92), step(0.14, fl));',
    '        c = mix(c, vec3(0.20), ring);',
    '        c = mix(c, fc, ring * lit);',
    '    }',
    // ------------------------------------------------ the Waze map's window
    '    float al = 1.0;',
    '    if (map) {',
    '        vec2 hs = u_hole.zw * 0.5;',
    '        vec2 q = abs(p - (u_hole.xy + hs)) - (hs - vec2(u_holeR));',
    '        float dh = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - u_holeR;',
    '        c = mix(c, YEL, (1.0 - smoothstep(2.0, 3.5, dh)) * step(-0.5, dh) * 0.95);',
    '        al = clamp(dh + 0.5, 0.0, 1.0);',
    '    }',
    '    gl_FragColor = vec4(c, al);',
    '}'].join('\n');

module.exports = { rsdash: FS, layout: { DIALS, SWEEP, INFO, HOLE } };
