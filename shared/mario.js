'use strict';
/**
 * Mario theme shaders (GLSL ES 1.00 for cluster-render "effect" layers). Kept out of shaders.js so the upstream
 * file stays untouched; shaders.js re-exports them.
 *
 *   mariobar  the Mario rev bar: up to 32 slanted segments in a row, a ramp up over the first few, then flat.
 *             Lit segments are green, then coin gold from u_midAt, then red from u_highAt (fractions of the bar);
 *             unlit ones are a faint white. u_flash 1 = every segment red (hud.js blinks it: the shift cue).
 *             Geometry in the widget's own pixels:
 *               u_size    widget w, h
 *               u_geo     left (x of the first segment's left edge), pitch, flatCy (centre y of the flat part), rise (px per ramp step)
 *               u_seg     n, pw (segment width), h (segment height), rampSteps
 *               u_slant   shear (x shift per px of y)
 *               u_value   0..1 along the bar;  u_midAt, u_highAt 0..1
 *               u_low, u_mid, u_high rgb;  u_track rgba (straight alpha)
 */
const MARIOBAR = `precision highp float;
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec4 u_geo;
uniform vec4 u_seg;
uniform float u_slant;
uniform float u_value;
uniform float u_midAt;
uniform float u_highAt;
uniform vec3 u_low;
uniform vec3 u_mid;
uniform vec3 u_high;
uniform vec4 u_track;
uniform float u_flash;

void main() {
    vec2 p = v_uv * u_size;
    vec4 c = vec4(0.0);
    float n = u_seg.x;
    for (int i = 0; i < 32; i++) {
        float fi = float(i);
        if (fi >= n) break;
        float cy = u_geo.z + max(0.0, u_seg.w - fi) * u_geo.w;
        vec2 q = p - vec2(u_geo.x + u_geo.y * 0.5 + fi * u_geo.y, cy);
        q.x -= q.y * u_slant;
        vec2 e = abs(q) - vec2(u_seg.y * 0.5 - 2.0, u_seg.z * 0.5 - 2.0);
        float sd = length(max(e, 0.0)) + min(max(e.x, e.y), 0.0) - 2.0;
        float body = clamp(0.5 - sd, 0.0, 1.0);
        if (body <= 0.0) continue;
        float pos = (fi + 0.5) / n;
        float lit = step(fi / n, u_value - 0.0001);
        vec3 col = pos < u_midAt ? u_low : (pos < u_highAt ? u_mid : u_high);
        if (u_flash > 0.5) { col = u_high; lit = 1.0; }
        vec3 rgb = mix(u_track.rgb, col, lit);
        float shine = clamp(0.5 - abs(q.y + u_seg.z * 0.5 - 5.0), 0.0, 1.0) * clamp(u_seg.y * 0.5 - 4.0 - abs(q.x) + 0.5, 0.0, 1.0) * lit * 0.55;
        rgb += vec3(shine);
        float a = body * mix(u_track.a, 1.0, lit);
        c = vec4(rgb * a + c.rgb * (1.0 - a), a + c.a * (1.0 - a));
    }
    // c is premultiplied; the layer wants straight alpha
    gl_FragColor = c.a > 0.0 ? vec4(c.rgb / c.a, c.a) : vec4(0.0);
}
`;


// ======================================================================================================
// The Mario night-sky cluster (layout mario.json in Cluster Themes), ported from the standalone Custom Clusters app:
// the geometry and colours are the Studio theme's (night-sky-arcade, SuperMarioGhost-v20). Widget types:
//   mariosky     effect: gradient and twinkling stars (u_time)
//   mariogl/gr   effects: the left (angled speed bars, fuel, left shift lights) and right (rev bars, rev-limit strip,
//                coolant, right shift lights) gauge groups. u_d = [mph, rpm, coolant C, fuel %] (fuel -1: unknown),
//                u_f = [redline panic 0/1, sport 0/1, 0, 0]
//   artimg       image widget: art from hud/art/<name>.json (zlib RGBA, made by tools/bake_mario_art.py)
//   marioghost   effect with a texture (the ghost); the shader drifts it from u_time, goes wild and flashes red in the redline panic
// ======================================================================================================
const zlib = require('zlib');
// ---------------------------------------------------------------- palette (Studio "night" and "sport")
const hex = (h) => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
const PAL = {
    bg: '#050d2a', sky: '#14408a', muted: '#9db4dc', success: '#3ddc84', warning: '#ffb020',
    rb: ['#ff2d2d', '#ff8a1f', '#ffe14d', '#3ddc84', '#2fd6ff', '#3f6dff', '#b44dff'],
    night: { accent: '#2aa3ff', track: '#12275a', danger: '#ff2d4a' },
    sport: { accent: '#ff2d2d', track: '#2a1630', danger: '#ff7a1a' },
};

// ---------------------------------------------------------------- geometry (px, from the theme)
const SPEED_BARS = [
    { id: 'speedA', c: [255, 353.8], w: 26, h: 252.4, rot: -33.69, n: 18, lo: 0, hi: 80, tickN: 5, side: -1,
      zones: [[0, 22.9, 0], [22.9, 45.7, 1], [45.7, 68.6, 2], [68.6, 80, 3]] },
    { id: 'speedB', c: [220, 259.4], w: 26, h: 126.2, rot: 33.69, n: 9, lo: 80, hi: 120, tickN: 3, side: -1,
      zones: [[80, 91.4, 3], [91.4, 114.3, 4], [114.3, 120, 5]] },
    { id: 'speedC', c: [290, 154.4], w: 26, h: 126.2, rot: 33.69, n: 9, lo: 120, hi: 200, tickN: 3, side: -1,
      zones: [[120, 154.3, 5], [154.3, 200, 6]] },
];
const REV_BARS = [
    { id: 'revLo', c: [1672, 353.8], w: 20, h: 252.4, rot: 33.69, n: 18, lo: 0, hi: 4000, tickN: 5, side: 1,
      zones: [[0, 1142.9, 0], [1142.9, 2285.7, 1], [2285.7, 3428.6, 2], [3428.6, 4000, 3]] },
    { id: 'revHi', c: [1675, 143.8], w: 20, h: 252.4, rot: -33.6, n: 18, lo: 4000, hi: 8000, tickN: 5, side: 1,
      zones: [[4000, 4571.4, 3], [4571.4, 5714.3, 4], [5714.3, 7200, 5], [7200, 7600, 'W'], [7600, 8000, 'D']],
      pulseAbove: 7200 },
];
const FUEL = { id: 'fuel', c: [340.9, 457.7], w: 18, h: 92, rot: -33.69, n: 16, lo: 0, hi: 100, tickN: 0, side: -1,
    zones: [[0, 15, 'D']] };
const TEMP = { id: 'temp', c: [1591.1, 457.7], w: 18, h: 92, rot: 33.69, n: 16, lo: 50, hi: 150, tickN: 0, side: 1,
    zones: [[130, 150, 'D']] };
// the theme's x, y are the top-left of the unrotated box; the bar turns about its centre
[].concat(SPEED_BARS, REV_BARS, [FUEL, TEMP]).forEach((g) => { g.c = [g.c[0] + g.w / 2, g.c[1] + g.h / 2]; });
// frame lines: [x, y, w, h, 'A' accent | 'D' danger]
const LINES_L = [[330, 148.5, 360, 3, 'A'], [330, 598.5, 550, 3, 'A'], [346, 569, 524, 2, 'A'], [346, 179, 334, 2, 'A']];
const LINES_R = [[1260, 148.5, 360, 3, 'D'], [1070, 598.5, 550, 3, 'D'], [1080, 569, 524, 2, 'D'], [1270, 179, 334, 2, 'D']];
const SHIFT_L = { x: 350, y: 156, w: 330, h: 18, from: 5000, to: 7000, flip: false };
// the theme has this row at x 1600 (cut off by the panel edge); here it mirrors the left row inside the right frame
const SHIFT_R = { x: 1270, y: 156, w: 330, h: 18, from: 5000, to: 7000, flip: true };
// HUD shader rects (where the layer sits on the panel)
const HUD_L = { x: 90, y: 30, w: 820, h: 590 };
const HUD_R = { x: 1050, y: 30, w: 870, h: 590 };

// images: name, x, y, w (drawn size); z orders them
const IMAGES = [
    ['moon', 1150, 95, 260, 260, 10],
    ['trees-left', 0, 496, 480, 150, 20], ['trees-mid', 480, 576, 960, 70, 21], ['trees-right', 1440, 496, 480, 150, 22],
    ['scale-lu', 115, 118, 269, 269, 50], ['scale-ll', 162, 449, 249, 181, 51],
    ['scale-ru', 1459, 117, 366, 271, 52], ['scale-rl', 1515, 448, 262, 183, 53],
    ['scale-mph', 924, 442, 70, 20, 54],   // no logo (IP clean-up, Dec 14 2026)
];
// ghosts: art, x, y, size, drift (dx, dy, one-way ms), z, panic amplitude
const BIG = { art: 'ghost-glow', x: 400, y: 190, size: 370, z: 30 };
const GHOSTS = [
    { art: 'ghost', x: 1070, y: 270, size: 86, dx: 130, dy: 30, ms: 9000, z: 31 },
    { art: 'ghost', x: 1020, y: 450, size: 86, dx: 170, dy: 30, ms: 13000, z: 32 },
    { art: 'ghost', x: 760, y: 490, size: 86, dx: 100, dy: -40, ms: 11000, z: 33 },
    { art: 'ghost', x: 770, y: 270, size: 86, dx: 60, dy: 50, ms: 15000, z: 34 },
    { art: 'ghost-dark', x: 1180, y: 330, size: 90, dx: 120, dy: 50, ms: 17000, z: 35 },
];

// ---------------------------------------------------------------- shaders
const f = (n) => (+n).toFixed(4);
const v3 = (h) => { const c = hex(h); return 'vec3(' + f(c[0]) + ',' + f(c[1]) + ',' + f(c[2]) + ')'; };

const SKY_FS = [
    'precision highp float;', 'uniform float u_time;', 'uniform vec4 u_hole;', 'uniform float u_holeR;', 'varying vec2 v_uv;',
    'const vec3 BG = ' + v3(PAL.bg) + ';', 'const vec3 SKY = ' + v3(PAL.sky) + ';',
    'float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
    'void main() {',
    '    vec2 p = v_uv * vec2(1920.0, 660.0);',
    '    vec3 c = mix(BG, SKY, v_uv.y);',
    '    vec2 cell = floor(p / 7.0);',
    '    float h = hash(cell);',
    '    vec2 at = vec2(hash(cell + 7.7), hash(cell + 3.1)) * 3.0 + 2.0;',
    '    float d = length(fract(p / 7.0) * 7.0 - at);',
    '    float rad = 0.6 + 1.1 * hash(cell + 11.3);',
    '    float star = step(0.955, h) * clamp(rad + 0.5 - d, 0.0, 1.0);',
    '    float tw = 0.55 + 0.45 * sin(u_time * (0.8 + 2.6 * h) + h * 60.0);',
    '    float fade = smoothstep(470.0, 250.0, p.y);',
    '    c += vec3(0.85, 0.92, 1.0) * star * tw * fade;',
    '    float a = 1.0;',
    '    if (u_hole.z > 0.0) {',
    '        vec2 hs = u_hole.zw * 0.5;',
    '        vec2 q = abs(p - (u_hole.xy + hs)) - (hs - vec2(u_holeR));',
    '        float dh = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - u_holeR;',
    '        c = mix(c, vec3(1.0, 0.82, 0.25), (1.0 - smoothstep(2.0, 3.5, dh)) * step(-0.5, dh) * 0.95);',
    '        a = clamp(dh + 0.5, 0.0, 1.0);',
    '    }',
    '    gl_FragColor = vec4(c, a);',
    '}'].join('\n');

// The ghost: a texture drawn inside a box larger than itself, moved by the shader from u_clock (seconds, sent by hud.js
// _marioTick: the renderer's own u_time did not move them on the car) (not by cluster-render's
// "animate", which did not move it on the car). u_box = box w, h and where the ghost rests in it; u_move = drift dx, dy,
// the period of one there-and-back in seconds, and the wild amplitude; u_ctl = panic 0/1, seed, ghost size, wobble 0/1; u_poof 0..1 shrinks the ghost into its own centre in a white puff
// (the Waze map opened: hud.js _marioTick drives it).
const SPRITE_FS = [
    'precision highp float;', 'uniform sampler2D u_tex;', 'uniform float u_clock;', 'uniform vec4 u_box;', 'uniform vec4 u_move;', 'uniform vec4 u_ctl;', 'uniform float u_poof;', 'uniform vec2 u_mus;',
    'varying vec2 v_uv;',
    'void main() {',
    '    vec2 p = v_uv * u_box.xy;',
    '    float sz = u_ctl.z, s = u_ctl.y, t = u_clock;',
    '    float ph = 0.5 - 0.5 * cos(6.2831853 * t / max(u_move.z, 0.001));',
    '    vec2 calm = u_move.xy * ph;',
    '    vec2 wv = 0.55 * u_move.w * vec2(0.8 * sin(t * 9.0 + s * 3.1) + sin(t * 17.0 + s), 0.65 * sin(t * 7.0 + s * 1.7) + 0.35 * sin(t * 13.0 + s * 2.0));',
    '    vec2 q = p - u_box.zw - mix(calm, wv, u_ctl.x);',
    '    vec2 c = q - 0.5 * sz;',
    '    float pr = length(c) / (0.5 * sz);',
    '    float k = 1.0 - clamp(u_poof, 0.0, 1.0);',
    '    k = k * k * (3.0 - 2.0 * k);',
    '    float a = u_ctl.w * u_ctl.x * 0.3 * sin(t * 11.0 + s);',
    '    float bt = pow(0.5 - 0.5 * cos(6.2831853 * t / max(u_mus.y, 0.05)), 3.0) * u_mus.x;',
    '    c = vec2(cos(a) * c.x + sin(a) * c.y, -sin(a) * c.x + cos(a) * c.y) / (max(k, 0.001) * (1.0 + 0.05 * bt));',
    '    vec2 uv = (c + 0.5 * sz) / sz;',
    '    vec4 tx = vec4(0.0);',
    '    if (k > 0.002 && uv.x >= 0.0 && uv.x <= 1.0 && uv.y >= 0.0 && uv.y <= 1.0) tx = texture2D(u_tex, uv);',
    '    float flash = u_ctl.x * step(0.5, fract(t / 0.22));',
    '    float hue = fract(t * 0.18 + s * 0.13 + (p.x + p.y) / (3.0 * u_box.x));',
    '    vec3 rb = clamp(abs(fract(hue + vec3(0.0, 0.6667, 0.3333)) * 6.0 - 3.0) - 1.0, 0.0, 1.0);',
    '    float lum = dot(tx.rgb, vec3(0.3, 0.59, 0.11));',
    '    vec3 rgb = mix(tx.rgb, rb * (0.5 + 0.8 * lum) + 0.18 * bt, u_mus.x * (0.55 + 0.3 * bt));',
    '    rgb = mix(rgb, vec3(1.0, 0.08, 0.1), 0.85 * flash * step(0.02, tx.a));',
    '    vec4 o = vec4(rgb * tx.a, tx.a) * smoothstep(0.0, 0.3, k);',
    '    float puff = sin(3.14159 * clamp(u_poof, 0.0, 1.0)) * smoothstep(1.35, 0.25, pr) * 0.85;',
    '    o = o + vec4(vec3(puff), puff) * (1.0 - o.a);',
    '    gl_FragColor = o;',
    '}'].join('\n');

// the song's progress line under the big ghost: a rounded track, the played part in gold, a knob at the position
const TRACK_FS = [
    'precision highp float;', 'uniform vec4 u_size;', 'uniform vec2 u_tp;', 'varying vec2 v_uv;',
    'void main() {',
    '    vec2 p = v_uv * u_size.xy;',
    '    float h = 0.5 * u_size.y, r = 0.5 * u_size.y - 1.0;',
    '    float x = clamp(p.x, h, u_size.x - h);',
    '    float d = length(vec2(p.x - x, p.y - h)) - r * 0.45;',
    '    float cv = clamp(0.5 - d, 0.0, 1.0);',
    '    float px = h + (u_size.x - 2.0 * h) * u_tp.x;',
    '    float played = step(p.x, px);',
    '    vec3 col = mix(vec3(0.85, 0.85, 0.85), vec3(1.0, 0.82, 0.25), played);',
    '    float ca = cv * (played * 0.95 + (1.0 - played) * 0.38);',
    '    float knob = clamp(0.5 - (length(p - vec2(px, h)) - r), 0.0, 1.0) * u_tp.y;',
    '    vec4 o = vec4(col * ca, ca);',
    '    o = vec4(vec3(1.0) * knob, knob) + o * (1.0 - knob);',
    '    gl_FragColor = o;',
    '}'].join('\n');

const ZCOL = (z) => (typeof z === 'number' ? 'RB' + z : z === 'W' ? 'WARN' : z === 'D' ? 'DNG' : z === 'T' ? 'TRK' : 'vec3(1.0)');

function gaugeFn(g, val) {
    const a = g.rot * Math.PI / 180, cs = Math.cos(a), sn = Math.sin(a), hx = g.w / 2, hy = g.h / 2;
    const L = [];
    L.push('vec4 ' + g.id + '(vec4 dst, vec2 p) {');
    L.push('    vec2 d = p - vec2(' + f(g.c[0]) + ',' + f(g.c[1]) + ');');
    L.push('    vec2 q = vec2(d.x * ' + f(cs) + ' + d.y * ' + f(sn) + ', -d.x * ' + f(sn) + ' + d.y * ' + f(cs) + ');');
    L.push('    dst = over(dst, TRK, cov(sdBox(q, vec2(' + f(hx) + ',' + f(hy) + '))));');
    L.push('    float yb = ' + f(hy) + ' - q.y;');
    L.push('    float pitch = ' + f((g.h + 2) / g.n) + ';');
    L.push('    float sh = pitch - 2.0;');
    L.push('    float idx = floor(yb / pitch);');
    L.push('    float within = yb - idx * pitch;');
    L.push('    float ca = clamp(' + f(hx) + ' - abs(q.x) + 0.5, 0.0, 1.0) * clamp(min(within, sh - within) + 0.5, 0.0, 1.0)');
    L.push('             * step(0.0, idx) * step(idx, ' + f(g.n - 1) + ');');
    L.push('    float frac = clamp((' + val + ' - ' + f(g.lo) + ') / ' + f(g.hi - g.lo) + ', 0.0, 1.0);');
    L.push('    float v = ' + f(g.lo) + ' + (idx + 0.5) / ' + f(g.n) + ' * ' + f(g.hi - g.lo) + ';');
    L.push('    float lit = step(idx + 0.5, frac * ' + f(g.n) + ');');
    L.push('    vec3 col = ' + ZCOL(g.base || '') + ';');
    g.zones.forEach((z) => L.push('    if (v >= ' + f(z[0]) + ' && v < ' + f(z[1]) + ') col = ' + ZCOL(z[2]) + ';'));
    if (g.pulseAbove) L.push('    col *= mix(1.0, 0.4 + 0.6 * step(0.5, fract(u_time * 3.1)), step(' + f(g.pulseAbove) + ', v) * u_f.x);');
    L.push('    vec3 off = mix(TRK, vec3(1.0), 0.07);');
    L.push('    dst = over(dst, mix(off, col, lit), ca);');
    for (let k = 0; k < g.tickN; k++) {
        const yk = g.tickN > 1 ? (k / (g.tickN - 1)) * g.h : 0;
        L.push('    dst = over(dst, MUTED, clamp(4.5 - abs(q.x - ' + f(g.side * (hx + 3 + 4)) + '), 0.0, 1.0) * clamp(1.5 - abs(yb - ' + f(yk) + '), 0.0, 1.0));');
    }
    L.push('    return dst;');
    L.push('}');
    return L.join('\n');
}

function rrectFn(id, cx, cy, w, h, rot, colour) {
    const a = rot * Math.PI / 180, cs = Math.cos(a), sn = Math.sin(a);
    return ['vec4 ' + id + '(vec4 dst, vec2 p) {',
        '    vec2 d = p - vec2(' + f(cx) + ',' + f(cy) + ');',
        '    vec2 q = vec2(d.x * ' + f(cs) + ' + d.y * ' + f(sn) + ', -d.x * ' + f(sn) + ' + d.y * ' + f(cs) + ');',
        '    return over(dst, ' + colour + ', cov(sdBox(q, vec2(' + f(w / 2) + ',' + f(h / 2) + '))));', '}'].join('\n');
}

function shiftFn(id, s) {
    const pw = (s.w - 9 * 6) / 10, r = s.h / 2;
    const xAt = s.flip ? (s.x + s.w - pw / 2) + ' - fi * ' + f(pw + 6) : (s.x + pw / 2) + ' + fi * ' + f(pw + 6);
    return ['vec4 ' + id + '(vec4 dst, vec2 p) {',
        '    float blink = abs(2.0 * fract(u_time / 0.32) - 1.0);',
        '    for (int i = 0; i < 10; i++) {',
        '        float fi = float(i);',
        '        vec2 q = p - vec2(' + xAt + ', ' + f(s.y + r) + ');',
        '        vec2 e = abs(q) - vec2(' + f(pw / 2 - r) + ', 0.0);',
        '        float sd = length(max(e, 0.0)) - ' + f(r) + ';',
        '        float lit = step(' + f(s.from) + ' + (fi + 1.0) * ' + f((s.to - s.from) / 10) + ', u_d.y);',
        '        vec3 col = fi < 2.5 ? SUC : (fi < 5.5 ? WARN : (fi < 8.5 ? DNG : ACC));',
        '        float hot = u_f.x;',
        '        col = mix(col, vec3(1.0, 0.1, 0.15), hot);',
        '        lit = max(lit, hot);',
        '        float k = mix(1.0, 0.25 + 0.75 * blink, hot);',
        '        vec3 base = mix(TRK, vec3(1.0), 0.05);',
        '        dst = over(dst, col, lit * k * 0.35 * exp(-max(sd, 0.0) * 0.2));',
        '        dst = over(dst, mix(base, col * k, lit), cov(sd));',
        '    }',
        '    return dst;', '}'].join('\n');
}

// a part's box (x0, y0, x1, y1, panel px): its function runs only for pixels inside it (the GPU skips it elsewhere, where it
// changed nothing: the same picture for a fraction of the work; the owner Dec 10 2026, lighter for weak ID7s)
function gaugeBox(g) {
    const a = g.rot * Math.PI / 180, cs = Math.abs(Math.cos(a)), sn = Math.abs(Math.sin(a));
    const hx = g.w / 2 + 16, hy = g.h / 2 + 4;           // the bar, its ticks (7..12 px out) and anti-aliasing
    const ex = cs * hx + sn * hy, ey = sn * hx + cs * hy;
    return [g.c[0] - ex, g.c[1] - ey, g.c[0] + ex, g.c[1] + ey];
}
function rrectBox(cx, cy, w, h, rot) {
    const a = rot * Math.PI / 180, cs = Math.abs(Math.cos(a)), sn = Math.abs(Math.sin(a)), hx = w / 2 + 2, hy = h / 2 + 2;
    const ex = cs * hx + sn * hy, ey = sn * hx + cs * hy;
    return [cx - ex, cy - ey, cx + ex, cy + ey];
}
// the shift lights' glow (0.35 exp(-0.2 d)) is under half a step of 8-bit colour past 27 px (40 kept, so not one pixel differs)
function shiftBox(s) { return [s.x - 40, s.y - 40, s.x + s.w + 40, s.y + s.h + 40]; }
function hudShader(rect, parts) {
    const H = [
        'precision highp float;', 'uniform vec4 u_d;', 'uniform vec4 u_f;', 'uniform float u_time;',
        'varying vec2 v_uv;',
        'const vec2 ORG = vec2(' + f(rect.x) + ',' + f(rect.y) + ');', 'const vec2 SZ = vec2(' + f(rect.w) + ',' + f(rect.h) + ');',
        'const vec3 MUTED = ' + v3(PAL.muted) + ';', 'const vec3 SUC = ' + v3(PAL.success) + ';', 'const vec3 WARN = ' + v3(PAL.warning) + ';',
    ];
    PAL.rb.forEach((c, i) => H.push('const vec3 RB' + i + ' = ' + v3(c) + ';'));
    H.push('vec3 ACC; vec3 TRK; vec3 DNG;',
        'float cov(float d) { return clamp(0.5 - d, 0.0, 1.0); }',
        'float sdBox(vec2 q, vec2 h) { vec2 d = abs(q) - h; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }',
        'vec4 over(vec4 dst, vec3 c, float a) { return vec4(c * a + dst.rgb * (1.0 - a), a + dst.a * (1.0 - a)); }');
    const calls = [];
    parts.forEach((p) => {
        H.push(p.src);
        if (!p.box) { calls.push('    c = ' + p.call + ';'); return; }
        const b = [Math.max(rect.x, p.box[0]), Math.max(rect.y, p.box[1]), Math.min(rect.x + rect.w, p.box[2]), Math.min(rect.y + rect.h, p.box[3])];
        const area = Math.max(0, (b[2] - b[0]) * (b[3] - b[1])) / (rect.w * rect.h);
        calls.push('    /*@area ' + area.toFixed(4) + '*/ if (p.x > ' + f(b[0]) + ' && p.x < ' + f(b[2]) + ' && p.y > ' + f(b[1]) + ' && p.y < ' + f(b[3]) + ') { c = ' + p.call + '; }');
    });
    H.push('void main() {',
        '    vec2 p = ORG + v_uv * SZ;',
        '    ACC = mix(' + v3(PAL.night.accent) + ', ' + v3(PAL.sport.accent) + ', u_f.y);',
        '    TRK = mix(' + v3(PAL.night.track) + ', ' + v3(PAL.sport.track) + ', u_f.y);',
        '    DNG = mix(' + v3(PAL.night.danger) + ', ' + v3(PAL.sport.danger) + ', u_f.y);',
        '    vec4 c = vec4(0.0);');
    calls.forEach((l) => H.push(l));
    H.push('    gl_FragColor = c;', '}');
    return H.join('\n');
}

function lineFn(id, lines) {
    const body = lines.map((l) => '    dst = over(dst, ' + (l[4] === 'A' ? 'ACC' : 'DNG') + ', cov(sdBox(p - vec2(' + f(l[0] + l[2] / 2) + ',' + f(l[1] + l[3] / 2) + '), vec2(' + f(l[2] / 2) + ',' + f(l[3] / 2) + '))));');
    return 'vec4 ' + id + '(vec4 dst, vec2 p) {\n' + body.join('\n') + '\n    return dst;\n}';
}

// left HUD: frame lines, speed bars, fuel, shift lights
function leftShader() {
    const parts = [{ src: lineFn('framesL', LINES_L), call: 'framesL(c, p)' }];
    SPEED_BARS.forEach((g) => parts.push({ src: gaugeFn(g, 'u_d.x'), call: g.id + '(c, p)', box: gaugeBox(g) }));
    parts.push({ src: gaugeFn(FUEL, 'u_d.w'), call: 'fuel(c, p)', box: gaugeBox(FUEL) });
    parts.push({ src: shiftFn('shiftL', SHIFT_L), call: 'shiftL(c, p)', box: shiftBox(SHIFT_L) });
    return hudShader(HUD_L, parts);
}
// right HUD: frame lines, rev bars, 7200-8000 strip, temp, shift lights
function rightShader() {
    const parts = [{ src: lineFn('framesR', LINES_R), call: 'framesR(c, p)' }];
    REV_BARS.forEach((g) => parts.push({ src: gaugeFn(g, 'u_d.y'), call: g.id + '(c, p)', box: gaugeBox(g) }));
    parts.push({ src: gaugeFn(TEMP, 'u_d.z'), call: 'temp(c, p)', box: gaugeBox(TEMP) });
    // the rev-limit strip, beside revHi's outer (scale) edge: amber 7200-7600, red 7600-8000, a tick at 7200
    const g = REV_BARS[1], a = g.rot * Math.PI / 180, cs = Math.cos(a), sn = Math.sin(a);
    const at = (v, off) => {                       // world point of value v, `off` px out of the bar's local x
        const yb = (v - g.lo) / (g.hi - g.lo) * g.h, lx = off, ly = g.h / 2 - yb;
        return [g.c[0] + lx * cs - ly * sn, g.c[1] + lx * sn + ly * cs];
    };
    const off = g.w / 2 + 8;
    const amber = at(7400, off), red = at(7800, off), tick = at(7200, off);
    const seg = g.h * 400 / 4000;
    parts.push({ src: rrectFn('limAmber', amber[0], amber[1], 5, seg, g.rot, 'WARN * (1.0 - 0.55 * u_f.x * step(0.5, fract(u_time * 3.1)))'), call: 'limAmber(c, p)', box: rrectBox(amber[0], amber[1], 5, seg, g.rot) });
    parts.push({ src: rrectFn('limRed', red[0], red[1], 5, seg, g.rot, 'DNG * (1.0 - 0.55 * u_f.x * step(0.5, fract(u_time * 3.1)))'), call: 'limRed(c, p)', box: rrectBox(red[0], red[1], 5, seg, g.rot) });
    parts.push({ src: rrectFn('limTick', tick[0], tick[1], 24, 3, g.rot, 'WARN'), call: 'limTick(c, p)', box: rrectBox(tick[0], tick[1], 24, 3, g.rot) });
    parts.push({ src: shiftFn('shiftR', SHIFT_R), call: 'shiftR(c, p)', box: shiftBox(SHIFT_R) });
    return hudShader(HUD_R, parts);
}


// ---------------------------------------------------------------- art and ghost animation (used by hud.js)
const REDLINE = 7200, HYST = 200;      // rpm: the ghosts panic from REDLINE, calm again under REDLINE - HYST

/** The straight-alpha RGBA of baked art (hud/art/<name>.json: {w, h, z: base64 of zlib-deflated RGBA}), or null. */
function artRgba(data, name) {
    const j = data.json('art/' + name + '.json');
    if (!j || !j.z) return null;
    const buf = zlib.inflateSync(Buffer.from(j.z, 'base64'));
    return buf.length === j.w * j.h * 4 ? { w: j.w, h: j.h, rgba: buf } : null;
}

module.exports = {
    mariobar: MARIOBAR, mariosky: SKY_FS, mariogl: leftShader(), mariogr: rightShader(), marioghost: SPRITE_FS, mariotrack: TRACK_FS,
    artRgba, REDLINE, HYST,
    // geometry the layout generator (tools/gen_mario_cluster.js) places things with
    layout: { IMAGES, BIG, GHOSTS, HUD_L, HUD_R },
};
