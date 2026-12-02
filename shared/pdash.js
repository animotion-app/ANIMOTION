'use strict';
/**
 * Photo Dash cluster theme: the iDrive 7 stock arrangement (a speedometer arc on the left, a rev counter arc on the
 * right, both open towards the middle), with the middle left to the driver's own photo (shared/photo.js: uploaded from a
 * phone) inside a rounded frame. One effect layer (GLSL ES 1.00); numbers and texts are text widgets placed by
 * tools/gen_pd_cluster.js from the same geometry. Original artwork: no logos, badges or fonts of the car's maker.
 *
 * The three colours are settings: speedometer (u_c1), rev counter (u_c2), frame / accents (u_c3).
 *
 *   u_d  mph, rpm, coolant C, fuel 0..1
 *   u_e  redline rpm, speedometer's full scale (200 mph / 320 km/h), speed in the display unit, flash 0/1 (shift cue)
 *   u_c1, u_c2, u_c3  rgb 0..1 (w unused)
 *
 * With the Waze map showing (u_hole.z > 0) the photo frame goes and its place becomes the map window.
 */

// centre x, y and radius of the two arcs; the arc's band is BAND px deep, inward from the radius
const SPD = { x: 350, y: 392, r: 270 };
const REV = { x: 1570, y: 392, r: 270 };
const BAND = 46;
// the speedometer sweeps 180 degrees from -140 (clockwise from twelve) to +40; the rev counter is its mirror, 0 at +140
const SPD_A0 = -140, REV_A0 = 140, SPAN = 180;
// the photo (its frame is FRAME px outside it) and the map window that replaces it
const PHOTO = { x: 770, y: 150, w: 380, h: 380 };
const FRAME = 12;
const HOLE = [708, 120, 504, 440];

const f = (n) => (+n).toFixed(4);
const rad = (d) => d * Math.PI / 180;

const FS = [
    'precision highp float;',
    'uniform vec4 u_d;', 'uniform vec4 u_e;', 'uniform vec4 u_c1;', 'uniform vec4 u_c2;', 'uniform vec4 u_c3;',
    'uniform vec4 u_hole;', 'uniform float u_holeR;',
    'varying vec2 v_uv;',
    'const float PI = 3.14159265;',
    'const float BAND = ' + f(BAND) + ';',
    'const vec3 RED = vec3(0.93, 0.08, 0.10);',
    'float cv(float d) { return clamp(0.5 - d, 0.0, 1.0); }',
    'float ang(vec2 d) { return atan(d.x, -d.y); }',
    // a dial's tick marks: n major intervals, m minor steps in each, over f 0..1; returns (major, minor) cover
    'vec2 tk(float fp, float r, float R, float n, float m) {',
    '    float u = fp * n * m;',
    '    float k = floor(u + 0.5);',
    '    float inr = step(-0.2, u) * step(u, n * m + 0.2);',
    '    float off = (u - k) / (n * m) * PI * r;',
    '    float isMaj = step(abs(mod(k, m)), 0.1);',
    '    float maj = isMaj * cv(abs(off) - 1.8) * cv(max(R - 74.0 - r, r - (R - BAND - 6.0))) * inr;',
    '    float mnr = (1.0 - isMaj) * cv(abs(off) - 0.9) * cv(max(R - 66.0 - r, r - (R - BAND - 6.0))) * inr;',
    '    return vec2(maj, mnr);',
    '}',
    // one arc: fp the position 0..1 along the sweep, val the value 0..1, col the colour, red the red zone's start (2.0: none)
    'vec3 dial(vec3 c, float r, float fp, float val, vec3 col, float R, float n, float m, float red, float flash) {',
    '    float inA = step(-0.004, fp) * step(fp, 1.004);',
    '    float t = clamp((R - r) / BAND, 0.0, 1.0);',
    '    float band = cv(abs(r - (R - BAND * 0.5)) - BAND * 0.5) * inA;',
    '    c = mix(c, vec3(0.085, 0.085, 0.10), band * 0.95);',
    '    vec3 fc = mix(col, RED, step(red, fp));',
    '    fc = mix(fc, vec3(1.0), flash * 0.55);',
    '    float fm = band * step(fp, val) * step(0.0, fp);',
    '    c = mix(c, fc * (1.0 - 0.62 * t), fm);',
    // a soft glow just inside the filled band
    '    float gl = exp(-max(R - BAND - r, 0.0) / 16.0) * step(r, R - BAND) * step(fp, val) * step(0.0, fp) * inA;',
    '    c += fc * gl * 0.20;',
    '    c = mix(c, vec3(0.90), cv(abs(r - R) - 1.6) * inA);',
    '    c = mix(c, vec3(0.38), cv(abs(r - (R - BAND)) - 1.0) * inA);',
    '    vec2 t2 = tk(fp, r, R, n, m);',
    '    vec3 tc = mix(vec3(0.95), RED, step(red, fp));',
    '    c = mix(c, tc, t2.x);',
    '    c = mix(c, mix(fc, tc, 0.5), t2.y);',
    // the pointer: a short white bar across the band at the value
    '    float pe = abs(fp - val) * PI * r;',
    '    c = mix(c, vec3(1.0), cv(pe - 2.4) * cv(abs(r - (R - BAND * 0.5)) - BAND * 0.5 - 8.0) * step(0.0, val) * step(val, 1.0) * inA);',
    '    return c;',
    '}',
    'void main() {',
    '    vec2 p = v_uv * vec2(1920.0, 660.0);',
    '    bool map = u_hole.z > 0.0;',
    '    vec3 c = vec3(0.0);',
    // ------------------------------------------------ speedometer (left)
    '    vec2 d = p - vec2(' + f(SPD.x) + ',' + f(SPD.y) + ');',
    '    float r = length(d);',
    '    float fp = (ang(d) - ' + f(rad(SPD_A0)) + ') / PI;',
    '    c = dial(c, r, fp, clamp(u_e.z / u_e.y, 0.0, 1.0), u_c1.rgb, ' + f(SPD.r) + ', 10.0, 2.0, 2.0, 0.0);',
    // ------------------------------------------------ rev counter (right)
    '    d = p - vec2(' + f(REV.x) + ',' + f(REV.y) + ');',
    '    r = length(d);',
    '    fp = (' + f(rad(REV_A0)) + ' - ang(d)) / PI;',
    '    c = dial(c, r, fp, clamp(u_d.y / 8000.0, 0.0, 1.0), u_c2.rgb, ' + f(REV.r) + ', 8.0, 4.0, u_e.x / 8000.0, u_e.w);',
    // ------------------------------------------------ the photo's frame, or the Waze map's window
    '    float al = 1.0;',
    '    if (map) {',
    '        vec2 hs = u_hole.zw * 0.5;',
    '        vec2 q = abs(p - (u_hole.xy + hs)) - (hs - vec2(u_holeR));',
    '        float dh = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - u_holeR;',
    '        c = mix(c, u_c3.rgb, (1.0 - smoothstep(2.0, 3.5, dh)) * step(-0.5, dh) * 0.95);',
    '        al = clamp(dh + 0.5, 0.0, 1.0);',
    '    } else {',
    '        vec2 hs = vec2(' + f(PHOTO.w / 2 + FRAME) + ',' + f(PHOTO.h / 2 + FRAME) + ');',
    '        vec2 q = abs(p - vec2(' + f(PHOTO.x + PHOTO.w / 2) + ',' + f(PHOTO.y + PHOTO.h / 2) + ')) - (hs - vec2(40.0));',
    '        float dq = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 40.0;',
    '        c = mix(c, vec3(0.05, 0.05, 0.06), cv(dq));',
    '        c = mix(c, u_c3.rgb, cv(abs(dq + 1.5) - 1.5));',
    '        c += u_c3.rgb * exp(-max(dq, 0.0) / 14.0) * step(0.0, dq) * 0.16;',
    '    }',
    '    gl_FragColor = vec4(c, al);',
    '}'].join('\n');

module.exports = { pdash: FS, layout: { SPD, REV, BAND, SPD_A0, REV_A0, SPAN, PHOTO, FRAME, HOLE } };
