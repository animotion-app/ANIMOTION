'use strict';
/**
 * Disc Dash cluster theme: the Disc Dash centre-screen design (shared/pocket.js) on the instrument cluster. A four-shade
 * LCD in a dark bezel, all drawn on a grid of U-pixel "LCD pixels" by one effect layer (GLSL ES 1.00): rpm bar, speed,
 * gear box, oil and fuel bars, a car on a scrolling road, and in the right-hand box an original pixel-art record that
 * turns while a song plays, with a progress line. Numbers and texts are text widgets in our own pixel font
 * (tools/bake_lcd_font.py) placed by tools/gen_dd_cluster.js from the same geometry. Original artwork.
 *
 *   u_d   mph (unused), rpm, fuel 0..1, oil 0..1
 *   u_e   rev bar's red zone starts (0..1), the record's angle (rad), song progress 0..1 (-1: none), road offset in cells
 *   u_f   car bob 0/1, shift flash 0/1
 *   u_p0..u_p3  the LCD's four shades, lightest to darkest (rgb 0..1)
 */
// the LCD grid: U px per LCD pixel, GW x GH of them, from (OX, OY) on the 1920 x 660 layer
const U = 6, OX = 140, OY = 96, GW = 273, GH = 86;
// where things sit, in LCD pixels (x0, y0, x1, y1 are inclusive)
const L = {
    RPM_BAR: { x: 36, y: 6, w: 174 }, OIL_BAR: { x: 36, y: 49, w: 132 }, FUEL_BAR: { x: 36, y: 59, w: 132 },
    GEAR_BOX: [164, 13, 200, 46], MUSIC_BOX: [210, 13, 268, 80], TEXT_WIN: [214, 264],
    DISC: { x: 239, y: 37, r: 20 }, PROGRESS_Y: 77, ROAD: { x0: 4, x1: 205, line: 78, dash: 81 }, CAR: { x: 90, y: 65 },
};

// four shades, lightest to darkest
const PALETTES = {
    lime:  [[198, 232, 58], [162, 200, 30], [88, 112, 16], [28, 42, 6]],
    green: [[185, 212, 111], [143, 176, 74], [77, 108, 45], [29, 48, 23]],
    amber: [[244, 200, 114], [218, 155, 59], [139, 90, 29], [46, 27, 10]],
    ice:   [[200, 230, 242], [141, 192, 216], [62, 115, 146], [16, 42, 59]],
    mono:  [[211, 214, 205], [164, 168, 159], [90, 94, 87], [27, 30, 26]],
};
const f = (n) => (+n).toFixed(4);

const FS = [
    'precision highp float;',
    'uniform vec4 u_d;', 'uniform vec4 u_e;', 'uniform vec4 u_f;',
    'uniform vec4 u_p0;', 'uniform vec4 u_p1;', 'uniform vec4 u_p2;', 'uniform vec4 u_p3;',
    'varying vec2 v_uv;',
    'const float PI = 3.14159265;',
    'float cv(float d) { return clamp(0.5 - d, 0.0, 1.0); }',
    'float inb(float v, float a, float b) { return step(a, v) * step(v, b); }',
    'float rect(vec2 q, float x0, float y0, float x1, float y1) { return inb(q.x, x0, x1) * inb(q.y, y0, y1); }',
    'vec3 shade(float s) {',
    '    vec3 c = mix(u_p0.rgb, u_p1.rgb, step(0.5, s));',
    '    c = mix(c, u_p2.rgb, step(1.5, s));',
    '    return mix(c, u_p3.rgb, step(2.5, s));',
    '}',
    // a bar of 3-wide segments (2 lit columns, 1 gap), 5 rows tall; mode 0: segments from `hot` (0..1) on are dark, mode 1: the first `hot` of them are
    'vec3 bar(vec3 c, vec2 q, float x0, float y0, float w, float frac, float hot, float mode, float flash) {',
    '    float n = floor(w / 3.0);',
    '    float dx = q.x - x0;',
    '    float i = floor(dx / 3.0);',
    '    float m = step(0.0, dx) * step(dx, n * 3.0 - 1.0) * step(mod(dx, 3.0), 1.5) * inb(q.y, y0, y0 + 4.0);',
    '    float lit = floor(clamp(frac, 0.0, 1.0) * n + 0.5);',
    '    float on = step(i + 0.5, lit);',
    '    float isHot = mix(step(hot, i / n), step(i + 0.5, hot * n), mode);',
    '    vec3 col = mix(u_p1.rgb, mix(u_p2.rgb, u_p3.rgb, max(isHot, flash)), on);',
    '    return mix(c, col, m);',
    '}',
    'void main() {',
    '    vec2 p = v_uv * vec2(1920.0, 660.0);',
    '    vec2 q = floor((p - vec2(' + f(OX) + ',' + f(OY) + ')) / ' + f(U) + ');',
    '    vec3 c = vec3(0.0);',
    // the bezel: a slate rounded box round the LCD, a lighter edge
    '    vec2 cen = vec2(' + f(OX + GW * U / 2) + ',' + f(OY + GH * U / 2) + ');',
    '    vec2 hs = vec2(' + f(GW * U / 2 + 34) + ',' + f(GH * U / 2 + 34) + ');',
    '    vec2 bd = abs(p - cen) - (hs - vec2(44.0));',
    '    float sb = length(max(bd, 0.0)) + min(max(bd.x, bd.y), 0.0) - 44.0;',
    '    c = mix(c, vec3(0.105, 0.135, 0.155), cv(sb));',
    '    c = mix(c, vec3(0.20, 0.25, 0.28), cv(abs(sb + 3.0) - 1.5));',
    // the LCD
    '    c = mix(c, u_p0.rgb, rect(q, 0.0, 0.0, ' + f(GW - 1) + ', ' + f(GH - 1) + '));',
    // rpm, oil, fuel bars
    '    c = bar(c, q, ' + [L.RPM_BAR.x, L.RPM_BAR.y, L.RPM_BAR.w].map(f).join(', ') + ', u_d.y / 8000.0, u_e.x, 0.0, u_f.y);',
    '    c = bar(c, q, ' + [L.OIL_BAR.x, L.OIL_BAR.y, L.OIL_BAR.w].map(f).join(', ') + ', u_d.w, 0.85, 0.0, 0.0);',
    '    c = bar(c, q, ' + [L.FUEL_BAR.x, L.FUEL_BAR.y, L.FUEL_BAR.w].map(f).join(', ') + ', u_d.z, 0.2, 1.0, 0.0);',
    // the gear box and the music box: 1 and 2 LCD pixels thick
    '    float gb = rect(q, ' + L.GEAR_BOX.map(f).join(', ') + ') - rect(q, ' + [L.GEAR_BOX[0] + 1, L.GEAR_BOX[1] + 1, L.GEAR_BOX[2] - 1, L.GEAR_BOX[3] - 1].map(f).join(', ') + ');',
    '    c = mix(c, u_p3.rgb, gb);',
    '    float mb = rect(q, ' + L.MUSIC_BOX.map(f).join(', ') + ') - rect(q, ' + [L.MUSIC_BOX[0] + 2, L.MUSIC_BOX[1] + 2, L.MUSIC_BOX[2] - 2, L.MUSIC_BOX[3] - 2].map(f).join(', ') + ');',
    '    c = mix(c, u_p3.rgb, mb);',
    // the record: grooves, two light bands and a label with a spot, all turning with u_e.y
    '    vec2 dd = vec2(q.x + 0.5 - ' + f(L.DISC.x) + ', q.y + 0.5 - ' + f(L.DISC.y) + ');',
    '    float r = length(dd);',
    '    float a = atan(dd.y, dd.x) - u_e.y;',
    '    float band = step(mod(mod(a, PI) + PI, PI), 0.55);',
    '    float fl = floor(r);',
    '    float sh = mix(mix(3.0, 2.0, step(mod(fl, 4.0), 0.5)), mix(1.0, 2.0, step(mod(fl, 3.0), 0.5)), band);',
    '    float lab = step(r, 6.4);',
    '    sh = mix(sh, 3.0, step(r, 7.6) * (1.0 - lab));',
    '    sh = mix(sh, 1.0, lab);',
    '    vec2 sp = vec2(cos(u_e.y + 0.8), sin(u_e.y + 0.8)) * 4.0;',
    '    sh = mix(sh, 3.0, lab * step(length(dd - sp), 1.7));',
    '    sh = mix(sh, 0.0, step(r, 1.6));',
    '    sh = mix(sh, 3.0, step(' + f(L.DISC.r - 1.4) + ', r));',
    '    c = mix(c, shade(sh), step(r, ' + f(L.DISC.r) + '));',
    // the song's progress line under the texts
    '    float pg = rect(q, ' + [L.TEXT_WIN[0], L.PROGRESS_Y, L.TEXT_WIN[1], L.PROGRESS_Y].map(f).join(', ') + ') * step(0.0, u_e.z);',
    '    float pw = ' + f(L.TEXT_WIN[1] - L.TEXT_WIN[0] + 1) + ';',
    '    c = mix(c, mix(u_p1.rgb, u_p3.rgb, step(q.x - ' + f(L.TEXT_WIN[0]) + ' + 0.5, floor(pw * u_e.z + 0.5))), pg);',
    // the road: a line and scrolling dashes, the car (14 x 6 sprite at 2x) on it
    '    float rd = inb(q.x, ' + f(L.ROAD.x0) + ', ' + f(L.ROAD.x1) + ');',
    '    c = mix(c, u_p3.rgb, rd * step(abs(q.y - ' + f(L.ROAD.line) + '), 0.5));',
    '    float dash = step(mod(q.x + floor(u_e.w + 0.5), 16.0), 7.5);',
    '    c = mix(c, u_p2.rgb, rd * dash * step(abs(q.y - ' + f(L.ROAD.dash) + '), 0.5));',
    '    float cx = floor((q.x - ' + f(L.CAR.x) + ') / 2.0);',
    '    float cy = floor((q.y - ' + f(L.CAR.y) + ' - u_f.x) / 2.0);',
    '    float rowv = 0.0;',
    '    if (cy < 0.5) rowv = 1008.0; else if (cy < 1.5) rowv = 4092.0; else if (cy < 3.5) rowv = 16383.0; else if (cy < 4.5) rowv = 6630.0; else rowv = 6150.0;',
    '    float bit = mod(floor(rowv / exp2(13.0 - cx)), 2.0);',
    '    c = mix(c, u_p3.rgb, bit * inb(cx, 0.0, 13.0) * inb(cy, 0.0, 5.0));',
    '    gl_FragColor = vec4(c, 1.0);',
    '}'].join('\n');

module.exports = { ddash: FS, PALETTES, layout: { U, OX, OY, GW, GH, L } };
