'use strict';
/**
 * Joker cluster theme (Dec 12 2026): the owner's neon night city (a man in a long coat on a rooftop, the moon behind
 * him, a storm), carried out to the whole panel with its colours pushed to neon, and two helicopters whose searchlights
 * end in pools of light facing the driver: the gauges are stencilled into those pools, so they look part of the picture
 * (the owner: "blend in with the background ... not like overlays"). Ported from the owner's idv7lol theme "Dark Man".
 * Two kinds of effect layer (GLSL ES 1.00):
 *
 *   darksky   the whole panel above the bottom strip (1920 x 660): the picture (brightness + half-size colour, one R8
 *             atlas, hud/art/dark-sky, tools/bake_dark_art.py) with the two pools, their gobo rings and the fuel / oil
 *             strips painted in. Drawn over it here: the city lights flickering and flashing, red aircraft lights
 *             blinking, the three lightning bolts striking now and then (more often in Sport), the coat swaying in the
 *             wind (faster with the speed), the two searchlight beams with the rain falling through them and through the
 *             pools, the two helicopters hovering (rotors spinning, tail lights blinking, the lamps flaring) and in Sport a
 *             red-magenta gel on the pools. The Waze window (BC button): a third helicopter flies in from the top right and
 *             shines its searchlight down between the pools; the window opens in its pool of light, over the man.
 *   darkring  a gauge cut into a pool's gobo: "segments" segments of a ring (or a straight strip) that let the light
 *             through from the start with the value (speed, rpm, fuel, oil); "at": the light's amber from, red from
 *             (fractions of the gauge; a negative first: all of it red under that fraction, for the fuel).
 *
 * The numbers and words are text widgets in a font traced from the owner's font sheet (hud/fonts/dm_*), soft-edged and
 * dark: the shadow a stencil throws into the light. Placed by tools/gen_dark_cluster.js from the geometry below. Motion
 * follows u_clock (seconds, the Mario ghosts' clock); speed and mode only blend between fixed rates (as Batman's cape), so
 * nothing jumps.
 *
 * One sampler (u_ctex), the atlas (R8, 1920 x AT_H): rows 0..659 the panel's brightness, 660..989 its colour (Cb | Cr,
 * half size), 990..1407 the city lights for panel rows LY0..LY1 (1..63 a light that flickers off now and then, 64..127 one
 * that flashes, by id; 128..255 a red rooftop light and its glow, 128 + 127 x how much), from R0 the moving parts (AT below): the coat (brightness, alpha, Cb, Cr), the helicopter
 * (brightness, alpha, Cb, Cr) and the bolts' light.
 * darksky uniforms: u_ctex, u_clock, u_cm (sport 0..1, speed 0..1, revs 0..1, 0), u_cb (the third helicopter's flight and light 0..1, the window 0..1, 0, 0)
 * darkring:         u_size, u_value 0..1, u_seg (segments, gap: degrees on a ring / px on a strip, start degrees, sweep
 *                   degrees), u_ring (a ring: centre x, y in the layer, r0, r1; a strip: x, y, w, -h), u_at, u_lit u_amb u_red
 */

const LW = 1920, LH = 660;
const AT_H = 1680, LROW = 990, LY0 = 228, LY1 = 646, R0 = 1408;   // tools/bake_dark_art.py
const POOL = { left: [612, 430], right: [1240, 430], r: 165 };    // the two pools of light (the lenses); 1.9.51: bigger (was 145)
const RING = { r0: 133, r1: 150, start: 135, sweep: 270, segs: 40, gap: 1.6 };
const COAT = [822, 318, 224, 234];                                // the coat's box on the panel
const HELI = { w: 228, h: 104, lamp: [88, 88], hub: [112, 30], tail: [210, 37] };   // the helicopter sprite (its own px)
const LAMP = { left: [400, 200], right: [1480, 200] };            // the searchlights; the left helicopter is mirrored
const BOLTS = [[372, 168, 218, 182], [1436, 132, 184, 160], [786, 196, 98, 138]];   // left, right, by the man
const AT = { coat: [0, R0], heli: [680, R0], bolts: [[1380, R0], [680, R0 + 112], [870, R0 + 112]] };
const BEACONS = [[36, 276], [83, 267], [213, 271], [260, 276], [324, 457], [1155, 568]];
const MOON = [960, 214];
// the Waze window (the layout's mapWin): over the man, between the pools, under the third helicopter (1.9.51) that flies in
// from the top right (HELI3: from, to: its searchlight's place) and shines its searchlight down for the window to open in
// 1.9.53: centred between the two gauges (their rings 762..1090, so 20 px clear of each) and at their height (430);
// 1.9.51 grew the gauges round new centres but left the window at 796,232, 6 px from the rev ring and 34 from the speed one
const MAP_RECT = [782, 244, 288, 372], MAP_MID = [926, 430];
const HELI3 = { from: [1640, 10], to: [1200, 190] };
// what the layout places in the pools (tools/gen_dark_cluster.js): bars (x, y, w, h), text centres / right edges (panel px)
const BAR = { fuel: [560, 525, 50, 11], oil: [1188, 525, 40, 11] };
const SPOT = { speed: [612, 414], unit: [612, 492], fuelRight: [690, 530], rpm: [1240, 336], gear: [1240, 418], mode: [1240, 496], oilRight: [1324, 530] };

const f = (n) => (+n).toFixed(4);
const v2 = (a) => 'vec2(' + f(a[0]) + ', ' + f(a[1]) + ')';

const COMMON = [
    'float tx(vec2 px) { return texture2D(u_ctex, px / vec2(' + f(LW) + ', ' + f(AT_H) + ')).r; }',
    'vec3 ycc(float y, float cb, float cr) { cb -= 0.5; cr -= 0.5; return vec3(y + 1.402 * cr, y - 0.344136 * cb - 0.714136 * cr, y + 1.772 * cb); }',
    'float hs(float v) { return fract(sin(v * 12.9898) * 43758.5453); }',
    // the coat's swing at p (px) for phase ph: a travelling wave from the waist down and out to the tail (as the bake's weight)
    'vec2 sway(vec2 p, float ph, float wg, float wx) {',
    '    float d = (968.0 - p.x) / 46.0 + (p.y - 400.0) / 70.0;',
    '    return vec2(9.5 * wg * sin(ph - d) + 2.8 * wg * sin(2.0 * ph - 2.3 * d + 0.7), 3.6 * wg * wx * sin(ph - d + 1.3));',
    '}',
    // a lightning bolt's strike now (0..1): a double strike and an afterglow every `per` seconds, from `off`
    'float strike(float t, float per, float off) {',
    '    float k = mod(t + off, per);',
    '    float a = exp(-k / 0.07) + 0.85 * step(0.2, k) * exp(-max(k - 0.2, 0.0) / 0.08) + 0.5 * step(0.42, k) * exp(-max(k - 0.42, 0.0) / 0.12);',
    '    return clamp(a, 0.0, 1.0);',
    '}',
    // a searchlight's beam at p (lamp L, pool C): its haze (0..1) and where rain in it shows (0..1)
    'vec2 beam(vec2 p, vec2 L, vec2 C, float R, float t) {',
    '    vec2 v = C - L; float dd = length(v); vec2 u = v / dd;',
    '    vec2 q = p - L; float al = dot(q, u), pe = dot(q, vec2(-u.y, u.x));',
    '    float tb = R / sqrt(dd * dd - R * R);',
    '    float e = clamp((al * tb - abs(pe)) / (2.0 + al * 0.05), 0.0, 1.0);',
    '    float dc = length(p - C);',
    '    float stop = dd - R * R / dd;',
    '    float m = e * smoothstep(R - 14.0, R + 12.0, dc) * smoothstep(stop + 6.0, stop - 6.0, al) * smoothstep(0.0, 8.0, al);',
    '    float core = exp(-pow(pe / (al * tb * 0.45 + 0.1), 2.0));',
    '    float fl = 0.93 + 0.07 * sin(t * 9.0 + L.x);',
    '    return vec2(m * (0.20 + 0.16 * core + 0.10 * al / dd) * fl, max(m * (0.45 + 0.4 * core), smoothstep(R + 6.0, R - 14.0, dc) * 0.55));',
    '}',
    // rain catching the light: streaks falling, slanted
    'float rainAt(vec2 p, float t) {',
    '    vec2 rq = vec2(p.x + p.y * 0.25, p.y - t * 260.0) / vec2(11.0, 34.0);',
    '    vec2 rc = floor(rq), rf = fract(rq);',
    '    float rh = hs(rc.x * 7.13 + rc.y * 1.37);',
    '    return step(0.72, rh) * smoothstep(0.13, 0.02, abs(rf.x - 0.2 - 0.6 * fract(rh * 17.0))) * smoothstep(0.0, 0.25, rf.y) * smoothstep(0.75, 0.45, rf.y);',
    '}',
    // a helicopter (its searchlight at L, mirrored when mir is 1) laid over col: the picture's helicopter, a bob, the rotor
    // spinning (a faint disc and two blade pairs), the tail light blinking, the lamp flaring
    'vec3 heli(vec3 col, vec2 p, vec2 L, float mir, float t) {',
    '    vec2 q = p - L - vec2(0.0, 1.5 * sin(t * 2.1 + mir * 1.7));',
    '    vec2 s = vec2(mix(' + f(HELI.lamp[0]) + ' + q.x, ' + f(HELI.lamp[0]) + ' - q.x, mir), ' + f(HELI.lamp[1]) + ' + q.y);',
    '    if (s.x > 0.0 && s.x < ' + f(HELI.w) + ' && s.y > -12.0 && s.y < ' + f(HELI.h) + ') {',
    '        vec2 c = clamp(s, vec2(0.5), vec2(' + f(HELI.w - 0.5) + ', ' + f(HELI.h - 0.5) + '));',
    '        vec2 ch = clamp(c * 0.5, vec2(0.5), vec2(' + f(HELI.w / 2 - 0.5) + ', ' + f(HELI.h / 2 - 0.5) + '));',
    '        float a = tx(vec2(' + f(AT.heli[0] + HELI.w) + ', ' + f(R0) + ') + c) * step(0.0, s.y);',
    '        vec3 hc = ycc(tx(vec2(' + f(AT.heli[0]) + ', ' + f(R0) + ') + c), tx(vec2(' + f(AT.heli[0] + HELI.w * 2) + ', ' + f(R0) + ') + ch),',
    '                      tx(vec2(' + f(AT.heli[0] + HELI.w * 2.5) + ', ' + f(R0) + ') + ch));',
    '        col = mix(col, hc, a);',
    '        vec2 e = (s - ' + v2(HELI.hub) + ') / vec2(94.0, 11.0);',
    '        float rr = length(e);',
    '        if (rr < 1.0) {',
    '            float bl = pow(abs(cos(atan(e.y, e.x) * 2.0 - t * 31.0)), 24.0);',
    '            col = mix(col, vec3(0.47, 0.52, 0.63), (0.10 + 0.40 * bl) * smoothstep(1.0, 0.8, rr));',
    '        }',
    '        vec2 tl = s - ' + v2(HELI.tail) + ';',
    '        float ta = (exp(-dot(tl, tl) / 3.0) + exp(-dot(tl, tl) / 40.0) * 0.5) * step(fract(t / 1.1 + mir * 0.5), 0.2);',
    '        col = mix(col, vec3(1.0, 0.16, 0.16), clamp(ta, 0.0, 1.0));',
    '    }',
    '    float dl = length(q);',
    '    float fl = (0.88 + 0.12 * sin(t * 7.0 + mir)) * (exp(-dl / 3.5) + exp(-dl / 10.0) * 0.45 + pow(abs(cos(atan(q.y, q.x) * 2.0)), 30.0) * exp(-dl / 16.0) * 0.6);',
    '    return mix(col, vec3(0.96, 0.97, 1.0), clamp(fl, 0.0, 1.0));',
    '}',
].join('\n');

// the bolts' boxes, their places in the atlas and their rhythms (seconds between strikes, offset)
const STRIKE = [[7.3, 1.0], [9.1, 4.2], [11.7, 7.5]];
const inBox = (b) => 'p.x > ' + f(b[0]) + ' && p.y > ' + f(b[1]) + ' && p.x < ' + f(b[0] + b[2]) + ' && p.y < ' + f(b[1] + b[3]);
const boltPick = (i) => '{ bo = ' + v2(BOLTS[i]) + '; ba = ' + v2(AT.bolts[i]) + '; bp = vec2(' + f(STRIKE[i][0]) + ', ' + f(STRIKE[i][1]) + '); }';

const SKY_FS = [
    'precision highp float;',
    'uniform sampler2D u_ctex;', 'uniform float u_clock;', 'uniform vec4 u_cm;', 'uniform vec4 u_cb;',
    'varying vec2 v_uv;',
    COMMON,
    'void main() {',
    '    vec2 p = v_uv * vec2(' + f(LW) + ', ' + f(LH) + ');',
    '    float t = u_clock, sport = u_cm.x;',
    '    vec2 h = clamp(p * 0.5, vec2(0.5), vec2(959.5, 329.5));',
    '    vec3 col = ycc(tx(p), tx(vec2(h.x, 660.0 + h.y)), tx(vec2(960.0 + h.x, 660.0 + h.y)));',
    // the city's lights: some flicker off for a moment now and then, some flash bright (each by its id, its own rhythm)
    '    if (p.y >= ' + f(LY0) + ' && p.y < ' + f(LY1) + ') {',
    '        float v = floor(tx(vec2(p.x, ' + f(LROW - LY0) + ' + p.y)) * 255.0 + 0.5);',
    '        if (v > 0.5 && v < 63.5) {',
    '            float per = 2.0 + 4.0 * hs(v * 1.3), n = floor(t / per + hs(v * 2.7));',
    '            float off = step(fract(t / per + hs(v * 2.7)), 0.16 + 0.10 * hs(v * 5.1)) * step(0.35, hs(v * 3.3 + n));',
    '            col = mix(col, col * 0.22, off);',
    '        } else if (v > 63.5 && v < 127.5) {',
    '            float per = 3.0 + 6.0 * hs(v * 1.9), k = fract(t / per + hs(v * 4.1)) * per;',
    '            float fl = exp(-k / 0.12) + step(0.3, k) * exp(-max(k - 0.3, 0.0) / 0.1) * step(0.5, hs(v * 6.6 + floor(t / per)));',
    '            col = mix(col, min(col * 1.6 + 0.25, vec3(1.0)), clamp(fl, 0.0, 1.0));',
    '        } else if (v > 127.5) {',
    // red aircraft lights on the rooftops: on for half a second every 1.5 s, dark between
    '            float bk = step(fract(t / 1.5), 0.33);',
    '            col = mix(col, mix(col * 0.35, vec3(1.0, 0.24, 0.22), bk), (v - 128.0) / 127.0 * mix(0.8, 0.95, bk));',
    '        }',
    '    }',
    // lightning: each bolt strikes now and then, more often in Sport
    '    vec2 bo = vec2(-1.0), ba = vec2(0.0), bp = vec2(1.0);',
    '    if (' + inBox(BOLTS[0]) + ') ' + boltPick(0),
    '    else if (' + inBox(BOLTS[1]) + ') ' + boltPick(1),
    '    else if (' + inBox(BOLTS[2]) + ') ' + boltPick(2),
    '    if (bo.x >= 0.0) {',
    '        float k = tx(ba + p - bo) * strike(t, bp.x * mix(1.0, 0.55, sport), bp.y);',
    '        col = mix(col, vec3(0.88, 0.92, 1.0), clamp(k * 1.2, 0.0, 1.0));',
    '    }',
    // Sport: the searchlights take on a red-magenta gel
    '    if (sport > 0.004) {',
    '        float dp = min(length(p - ' + v2(POOL.left) + '), length(p - ' + v2(POOL.right) + '));',
    '        float pw = smoothstep(' + f(POOL.r + 30) + ', ' + f(POOL.r - 10) + ', dp) * 0.32 + exp(-max(dp - ' + f(POOL.r) + ', 0.0) / 30.0) * 0.12;',
    '        col = mix(col, col * vec3(1.15, 0.55, 1.05) + vec3(0.12, 0.0, 0.08), pw * sport);',
    '    }',
    // the coat: the picture inside its box, swayed by the wave and laid over the city filled in behind it
    '    vec2 cq = p - ' + v2(COAT) + ';',
    '    if (cq.x > 0.0 && cq.y > 0.0 && cq.x < ' + f(COAT[2]) + ' && cq.y < ' + f(COAT[3]) + ') {',
    '        float wx = clamp((968.0 - p.x) / 120.0, 0.0, 1.0);',
    '        float wg = smoothstep(0.0, 1.0, (p.y - 395.0) / 125.0) * (0.30 + 0.70 * wx) * clamp((1000.0 - p.x) / 40.0, 0.0, 1.0);',
    // fixed rates only, blended (a rate that changed with the mode or the speed would sweep the phase)
    '        vec2 d = mix(mix(sway(p, t * 4.36, wg, wx), sway(p, t * 6.0, wg, wx), sport), sway(p, t * 10.5, wg, wx), u_cm.y);',
    '        vec2 s = cq - d;',
    '        float ins = step(0.0, s.x) * step(0.0, s.y) * step(s.x, ' + f(COAT[2]) + ') * step(s.y, ' + f(COAT[3]) + ');',
    '        s = clamp(s, vec2(0.5), vec2(' + f(COAT[2] - 0.5) + ', ' + f(COAT[3] - 0.5) + '));',
    '        vec2 sh = clamp(s * 0.5, vec2(0.5), vec2(' + f(COAT[2] / 2 - 0.5) + ', ' + f(COAT[3] / 2 - 0.5) + '));',
    '        float a = tx(vec2(' + f(AT.coat[0] + COAT[2]) + ', ' + f(R0) + ') + s) * ins;',
    '        vec3 cc = ycc(tx(vec2(' + f(AT.coat[0]) + ', ' + f(R0) + ') + s), tx(vec2(' + f(AT.coat[0] + COAT[2] * 2) + ', ' + f(R0) + ') + sh),',
    '                      tx(vec2(' + f(AT.coat[0] + COAT[2] * 2.5) + ', ' + f(R0) + ') + sh));',
    '        cc *= 1.0 + 0.12 * wg * sin(t * 4.36 - (968.0 - p.x) / 46.0 - (p.y - 400.0) / 70.0 + 1.0);',
    '        col = mix(col, cc, a);',
    '    }',
    // the Waze window (1.9.51, the owner: another helicopter shines a spotlight for it): u_cb.x 0..1, the third helicopter
    // flies in from the top right (to 0.55), then its searchlight comes on and a pool of light swells in the middle, and the
    // window opens in it (u_cb.y); closing plays it backwards: the light goes out and the helicopter flies off
    '    float fly = smoothstep(0.0, 0.55, u_cb.x), lit = smoothstep(0.5, 1.0, u_cb.x) * (1.0 - 0.4 * u_cb.y);',
    '    vec2 L3 = mix(' + v2(HELI3.from) + ', ' + v2(HELI3.to) + ', fly) - vec2(0.0, 26.0 * sin(fly * 3.14159));',
    '    float wz = step(0.001, u_cb.x);',
    // the side helicopters' beams and the rain falling through them and their pools (one routine for both)
    '    if (p.y < ' + f(POOL.left[1] + POOL.r + 8) + ' && (p.x < ' + f(POOL.left[0] + POOL.r + 8) + ' || p.x > ' + f(POOL.right[0] - POOL.r - 8) + ')) {',
    '        float lf = step(p.x, 960.0);',
    '        vec2 bm = beam(p, mix(' + v2(LAMP.right) + ', ' + v2(LAMP.left) + ', lf), mix(' + v2(POOL.right) + ', ' + v2(POOL.left) + ', lf), ' + f(POOL.r) + ', t);',
    '        col = mix(col, vec3(0.839, 0.894, 1.0), clamp(bm.x + rainAt(p, t) * bm.y * 0.8, 0.0, 0.85));',
    '    }',
    // the third helicopter's beam and its own pool of light in the middle (the side pools are painted in the picture), over
    // the side beams where they cross
    '    if (lit > 0.001 && p.x > ' + (MAP_MID[0] - 180).toFixed(1) + ' && p.x < 1225.0 && p.y > 150.0 && p.y < ' + (MAP_MID[1] + 194).toFixed(1) + ') {',
    '        float br = mix(20.0, 175.0, lit);',
    '        vec2 b3 = beam(p, L3, ' + v2(MAP_MID) + ', br, t);',
    '        float pool = smoothstep(br + 26.0, br - 34.0, length(p - ' + v2(MAP_MID) + ')) * 0.6;',
    '        col = mix(col, vec3(0.839, 0.894, 1.0), clamp((b3.x * 1.5 + pool + rainAt(p, t) * b3.y * 0.8) * min(1.0, lit * 1.6), 0.0, 0.85));',
    '    }',
    // the helicopters (the third while it flies in, hovers or flies off)
    '    bool h3 = wz > 0.5 && abs(p.x - L3.x - 26.0) < 128.0 && p.y > L3.y - 104.0 && p.y < L3.y + 32.0;',
    '    if (h3 || (p.y < 240.0 && (p.x < 560.0 || p.x > 1320.0))) {',
    '        float lh = step(p.x, 960.0);',
    '        vec2 hl = mix(' + v2(LAMP.right) + ', ' + v2(LAMP.left) + ', lh);',
    '        if (h3) { hl = L3; lh = 0.0; }',
    '        col = heli(col, p, hl, lh, t);',
    '    }',
    '    gl_FragColor = vec4(col, 1.0);',
    '}',
].join('\n');

const RING_FS = [
    'precision mediump float;',
    'varying vec2 v_uv;',
    'uniform vec2 u_size;', 'uniform float u_value;', 'uniform vec4 u_seg;', 'uniform vec4 u_ring;', 'uniform vec2 u_at;',
    'uniform vec4 u_lit;', 'uniform vec4 u_amb;', 'uniform vec4 u_red;',
    'void main() {',
    '    vec2 p = v_uv * u_size;',
    '    float n = u_seg.x, i = -1.0, d = 99.0;',
    '    if (u_ring.w > 0.0) {',
    // a ring: segments of u_seg.w degrees in all from u_seg.z, u_seg.y degrees apart
    '        vec2 q = p - u_ring.xy;',
    '        float r = length(q), ang = mod(degrees(atan(q.y, q.x)) - u_seg.z, 360.0), slot = u_seg.w / n;',
    '        i = floor(ang / slot);',
    '        float da = (abs(ang - i * slot - slot * 0.5) - (slot - u_seg.y) * 0.5) * 0.0174533 * r;',
    '        d = max(da, max(u_ring.z - r, r - u_ring.w));',
    '    } else {',
    // a strip: u_ring (x, y, w, -h), segments u_seg.y px apart
    '        float slot = (u_ring.z + u_seg.y) / n, x = p.x - u_ring.x;',
    '        i = floor(x / slot);',
    '        float fx = x - i * slot;',
    '        d = max(max(-fx, fx - (slot - u_seg.y)), max(u_ring.y - p.y, p.y - u_ring.y + u_ring.w));',
    '    }',
    '    float fr = (i + 0.5) / n;',
    '    float lit = (u_value > 0.0 && fr <= u_value + 0.5 / n) ? 1.0 : 0.0;',
    '    if (i < 0.0 || i >= n || lit < 0.5 || d > 14.0) { gl_FragColor = vec4(0.0); return; }',
    '    vec4 c = fr < u_at.x ? u_lit : (fr < u_at.y ? u_amb : u_red);',
    '    if (u_at.x < 0.0) c = u_value < -u_at.x ? u_red : u_lit;',
    // light through the stencil: a soft-edged cut, whiter in its middle, a little bloom round it
    '    float core = clamp(0.5 - d, 0.0, 1.0);',
    '    float a = max(core * 0.95, exp(-max(d, 0.0) / 3.5) * 0.45) * c.a;',
    '    gl_FragColor = vec4(mix(c.rgb, vec3(1.0), clamp(-d / 4.0, 0.0, 1.0) * 0.45 * core), a);',
    '}',
].join('\n');

module.exports = { darksky: SKY_FS, darkring: RING_FS, layout: { LW, LH, POOL, RING, COAT, HELI, LAMP, BOLTS, BEACONS, MOON, MAP_RECT, MAP_MID, HELI3, BAR, SPOT } };
