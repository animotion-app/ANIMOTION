'use strict';
/**
 * City cluster theme: the owner's night-city picture (a caped figure on a rooftop, a signal light in the sky) carried out
 * to the whole panel, with two skyscrapers painted in as the gauges. Ported from the owner's idv7lol theme "City"
 * (Dec 8 2026). Two kinds of effect layer (GLSL ES 1.00):
 *
 *   citysky  the whole panel above the bottom strip (1920 x 660): the picture (brightness + half-size colour in one R8
 *            atlas, hud/art/city-sky, tools/bake_city_art.py) with the two skyscrapers, their signs and unlit windows
 *            baked in. Over it, drawn here: the cape, which billows in every mode (a travelling wave from the shoulders
 *            to its tips, faster with the speed, livelier in Sport), and in Sport the light in the sky blazing: a halo,
 *            a slow bloom, turning rays and a brighter beam, pulsing faster with the revs.
 *   citywin  a skyscraper's lit windows: "cols" columns of "segments" windows that light from the bottom with the value
 *            (speed, rpm, fuel, oil), warm window yellow, then amber and red from "at" (fractions of the bar).
 *
 * The numbers and words are text widgets in a font traced from the owner's font sheet (hud/fonts/ct_*), placed by
 * tools/gen_city_cluster.js from the geometry below. Motion follows u_clock (seconds, the Mario ghosts' clock); every
 * movement is a smooth function of time, and speed / revs only blend between fixed rates, so nothing jumps.
 *
 * One sampler (u_ctex). Atlas rows (R8, 1920 wide): 0..659 the picture's brightness, 660..989 its colour (Cb | Cr, half
 * size), 990.. the cape box: its brightness, its alpha, its Cb and Cr (half size), side by side. Under the moving part of
 * the cape the picture is filled in (the sky and city behind it), so the cape can swing off it.
 * citysky uniforms: u_ctex, u_clock, u_cm (sport 0/1, speed 0..1, revs 0..1, 0), u_cb (the Waze searchlight 0..1, the window 0..1, 0, 0)
 * citywin:          u_size, u_value 0..1, u_seg (segments, gap px, columns, column gap px), u_at (amber from, red from),
 *                   u_lit u_amb u_red u_off (rgba 0..1)
 */

const LW = 1920, LH = 660;
const AT_H = 1678;                                     // the atlas height (tools/bake_city_art.py)
const LIGHTS_Y = 380, LIGHTS_ROW = 1398;               // the room lights: panel rows from 380 are atlas rows from 1398
// the cape: its box on the panel (x, y, w, h) and the shoulder line (x): nothing right of it moves; the wave grows over
// SPAN px to the tips (tools/bake_city_art.py CAPE, AX, SPAN)
const CAPE = [1316, 203, 378, 408];
const AX = 1688, SPAN = 366.6;
// the Waze window's searchlight: the lamp on the left skyscraper's crown, and the window's middle (the layout's mapWin)
const LAMP = [352, 121], MAP_MID = [960, 380];
// the light in the sky: its centre, the emblem's radius, the beam's source, and the box Sport's glow is drawn in
const SIG = { c: [792.56, 182.44], r: 68.64, src: [557.0, 471.04], box: [517, 0, 505, 501] };
// the skyscrapers' window columns, sign panels and plaques (panel px; tools/bake_city_art.py paints the frames)
const WIN = {
    speed: { x: 236, y: 364, w: 178, h: 226, cols: 3, colGap: 23, segs: 16, gap: 5 },
    fuel: { x: 184, y: 364, w: 14, h: 226, cols: 1, colGap: 0, segs: 10, gap: 4 },
    rpm: { x: 1748, y: 478, w: 134, h: 120, cols: 3, colGap: 13, segs: 16, gap: 3 },
    oil: { x: 1725, y: 478, w: 12, h: 120, cols: 1, colGap: 0, segs: 10, gap: 3 },
};
const PANEL = { speed: [198, 250, 452, 346], rpm: [1726, 404, 1896, 466], fuel: [214, 600, 436, 638], oil: [1726, 606, 1896, 640],
    gear: [1610, 510, 1684, 578] };
// the small gear skyscraper in front of the cape's foot (x0, y0, x1, y1 each: body, setback, crown, spire): the cape is never
// drawn over these, so the tower stays in front of it however it swings
const TOWER2 = [[1600, 500, 1694, 660], [1614, 476, 1680, 500], [1632, 456, 1662, 476], [1640, 420, 1654, 456]];

const f = (n) => (+n).toFixed(4);

// Room lights switching (Batman's buildings, SpiderMan's city at night), the owner's rhythm (Dec 9 2026): about five windows
// switch at once every 10 s, and two or three more at each of two moments in between (3.4 s and 6.8 s after). A window keeps
// its new state and switches again some 50..130 s later, so only the windows switching change at each moment. Each window
// (by its id) belongs to one of the three moments and has its own period and phase, in 10 s steps; n: how many ids there are.
const FLIP = [
    'float hsh(float v) { return fract(sin(v * 12.9898) * 43758.5453); }',
    'float flipLight(float id, float t, float n) {',
    '    float c = hsh(id * 5.7), small = step(0.6, c);',
    '    float off = small * (3.4 + 3.4 * step(0.8, c));',
    '    float per = max(2.0, floor(mix(0.12 * n, 0.08 * n, small) + hsh(id * 2.3) * 3.0 - 1.0));',
    '    float k = floor((t - off) / 10.0) + floor(hsh(id * 8.1) * per);',
    '    return mod(floor(k / per), 2.0);',
    '}',
].join('\n');
const SKY_FS = [
    'precision highp float;',
    'uniform sampler2D u_ctex;', 'uniform float u_clock;', 'uniform vec4 u_cm;', 'uniform vec4 u_cb;',
    'varying vec2 v_uv;',
    'float tx(vec2 px) { return texture2D(u_ctex, px / vec2(' + f(LW) + ', ' + f(AT_H) + ')).r; }',
    'vec3 ycc(float y, float cb, float cr) { cb -= 0.5; cr -= 0.5; return vec3(y + 1.402 * cr, y - 0.344136 * cb - 0.714136 * cr, y + 1.772 * cb); }',
    // the cape's swing at a point dist px from the shoulders, its weight wg, at phase ph (px: x, y)
    FLIP,
    'vec2 swing(float dist, float wg, float ph) {',
    '    return wg * vec2(3.5 * cos(dist / 70.0 - ph), 7.5 * sin(dist / 62.0 - ph) + 2.0 * sin(dist / 23.0 - 2.0 * ph));',
    '}',
    'void main() {',
    '    vec2 p = v_uv * vec2(' + f(LW) + ', ' + f(LH) + ');',
    '    float t = u_clock, sport = u_cm.x;',
    '    vec2 h = clamp(p * 0.5, vec2(0.5), vec2(959.5, 329.5));',
    '    float py = tx(p);',
    '    vec3 col = ycc(py, tx(vec2(h.x, 660.0 + h.y)), tx(vec2(960.0 + h.x, 660.0 + h.y)));',
    // room lights in the buildings behind switch (a lit one goes dark, a dark one lights) to the owner's rhythm (Dec 9 2026):
    // about five at once every 10 s, and two or three more at a random moment twice in between (shared/citydash.js FLIP)
    '    if (p.y >= ' + f(LIGHTS_Y) + ') {',
    '        float wid = floor(tx(vec2(p.x, ' + f(LIGHTS_ROW - LIGHTS_Y) + ' + p.y)) * 255.0 + 0.5);',
    '        if (wid > 0.5) {',
    '            float flip = flipLight(wid, t, 92.0);',
    '            float wasLit = step(0.35, py);',
    '            vec3 lit = vec3(0.86, 0.74, 0.40);',
    '            col = mix(col, mix(lit, vec3(0.05, 0.06, 0.10), wasLit), flip);',
    '        }',
    '    }',
    // the cape: the picture inside its box, swung by the wave and laid over the filled-in sky
    '    vec2 q = p - vec2(' + f(CAPE[0]) + ', ' + f(CAPE[1]) + ');',
    '    if (q.x > 0.0 && q.y > 0.0 && q.x < ' + f(CAPE[2]) + ' && q.y < ' + f(CAPE[3]) + ') {',
    '        float dist = ' + f(AX) + ' - p.x;',
    '        float tw = 0.0;',
].concat(TOWER2.map((r) => '        tw = max(tw, step(' + f(r[0]) + ', p.x) * step(p.x, ' + f(r[2]) + ') * step(' + f(r[1]) + ', p.y) * step(p.y, ' + f(r[3]) + '));'), [
    '        float wg = pow(clamp(dist / ' + f(SPAN) + ', 0.0, 1.0), 1.4) * clamp(dist / 40.0, 0.0, 1.0);',
    // fixed rates only, blended (a rate that changed with the mode or the speed would sweep the phase and spin the cape)
    '        vec2 d = mix(mix(swing(dist, wg, t * 4.33), swing(dist, wg, t * 7.4), sport), swing(dist, wg, t * 12.5), u_cm.y);',
    '        vec2 s = q - d;',
    '        float inside = step(0.0, s.x) * step(0.0, s.y) * step(s.x, ' + f(CAPE[2]) + ') * step(s.y, ' + f(CAPE[3]) + ');',
    '        s = clamp(s, vec2(0.5), vec2(' + f(CAPE[2] - 0.5) + ', ' + f(CAPE[3] - 0.5) + '));',
    '        vec2 sh = clamp(s * 0.5, vec2(0.5), vec2(' + f(CAPE[2] / 2 - 0.5) + ', ' + f(CAPE[3] / 2 - 0.5) + '));',
    '        float a = tx(vec2(' + f(CAPE[2]) + ' + s.x, 990.0 + s.y)) * inside;',
    '        vec3 cc = ycc(tx(vec2(s.x, 990.0 + s.y)), tx(vec2(' + f(CAPE[2] * 2) + ' + sh.x, 990.0 + sh.y)),',
    '                      tx(vec2(' + f(CAPE[2] * 2.5) + ' + sh.x, 990.0 + sh.y)));',
    '        cc *= 1.0 + 0.10 * wg * mix(sin(dist / 62.0 - t * 4.33 + 1.2), sin(dist / 62.0 - t * 7.4 + 1.2), sport);',
    '        col = mix(col, cc, a * (1.0 - tw));',
    '    }',
    // Sport: the light in the sky blazes
    '    vec2 gq = p - vec2(' + f(SIG.box[0]) + ', ' + f(SIG.box[1]) + ');',
    '    if (sport > 0.01 && gq.x > 0.0 && gq.x < ' + f(SIG.box[2]) + ' && gq.y < ' + f(SIG.box[3]) + ') {',
    '        const float R = ' + f(SIG.r) + ';',
    '        vec2 g = p - vec2(' + f(SIG.c[0]) + ', ' + f(SIG.c[1]) + ');',
    '        float rr = length(g), ang = atan(g.y, g.x);',
    '        float ph = t * 5.7;',
    '        float pulse = 0.85 + 0.15 * mix(sin(ph), sin(t * 12.5), u_cm.z);',
    '        float out1 = max(rr - R, 0.0);',
    '        float halo = exp(-out1 / (34.0 * pulse)) * 0.85 * step(R * 0.97, rr);',
    '        float bloom = exp(-pow(rr / (R * 2.6), 2.0)) * 0.38 * pulse;',
    '        float ring = step(R * 0.9, rr);',
    '        float rays = pow(0.5 + 0.5 * cos(ang * 9.0 + ph), 6.0) * exp(-out1 / 120.0) * 0.42 * ring;',
    '        float rays2 = pow(0.5 + 0.5 * cos(ang * 5.0 - ph * 2.0 + 1.0), 8.0) * exp(-out1 / 200.0) * 0.26 * ring;',
    '        vec2 bv = vec2(' + f(SIG.c[0] - SIG.src[0]) + ', ' + f(SIG.c[1] - SIG.src[1]) + ');',
    '        float bt = clamp(dot(p - vec2(' + f(SIG.src[0]) + ', ' + f(SIG.src[1]) + '), bv) / dot(bv, bv), 0.0, 1.0);',
    '        float bd = length(p - vec2(' + f(SIG.src[0]) + ', ' + f(SIG.src[1]) + ') - bt * bv);',
    '        float beam = exp(-pow(bd / (14.0 + bt * 44.0), 2.0)) * (0.45 + 0.1 * sin(ph * 2.0 + bt * 6.0)) * step(bt, 0.98);',
    '        float a = clamp(halo + bloom + rays + rays2 + beam, 0.0, 0.95);',
    '        if (rr < R * 0.95) a = min(a, 0.22);',                 // the emblem stays readable
    '        a *= smoothstep(0.0, 70.0, gq.x) * smoothstep(0.0, 70.0, ' + f(SIG.box[2]) + ' - gq.x) * smoothstep(0.0, 40.0, ' + f(SIG.box[3]) + ' - gq.y);',
    '        a *= sport;',                                         // fades in and out with the mode (hud.js eases u_cm.x)
    '        if (rr < R * 1.05 && py > 0.55) col = mix(col, vec3(1.0), 0.9 * sport);',   // the emblem's white ring lit up
    '        vec3 gc = mix(vec3(1.0, 0.925, 0.667), vec3(1.0, 1.0, 0.98), clamp(1.0 - rr / (R * 2.5), 0.0, 1.0));',
    '        col = mix(col, gc, a);',
    '    }',
    // the Waze window opening (u_cb.x 0..1, then the window grows: u_cb.y): the searchlight on the left skyscraper lights,
    // its beam reaches out to the middle and a spot of light swells there for the window to open in; closing, it goes back
    '    if (u_cb.x > 0.001) {',
    '        vec2 S = vec2(' + f(LAMP[0]) + ', ' + f(LAMP[1]) + '), C = vec2(' + f(MAP_MID[0]) + ', ' + f(MAP_MID[1]) + ');',
    '        vec2 v = mix(S, C, min(1.0, u_cb.x * 1.25)) - S;',
    '        float L2 = max(dot(v, v), 1.0), bu = dot(p - S, v) / L2, bt = clamp(bu, 0.0, 1.0);',
    '        float bd = length(p - S - bt * v);',
    '        float beam = exp(-pow(bd / (5.0 + bt * sqrt(L2) * 0.15), 2.0)) * step(0.0, bu) * 0.6;',
    '        float spot = exp(-pow(length(p - C) / (20.0 + 150.0 * u_cb.x), 2.0)) * smoothstep(0.7, 1.0, u_cb.x) * 0.55 * (1.0 - u_cb.y);',
    '        float lamp = exp(-length(p - S) / 6.0);',
    '        float a = clamp((beam + spot) * mix(1.0, 0.6, u_cb.y) + lamp, 0.0, 0.95) * min(1.0, u_cb.x * 4.0);',
    '        col = mix(col, vec3(1.0, 0.94, 0.72), a);',
    '    }',
    '    gl_FragColor = vec4(col, 1.0);',
    '}',
]).join('\n');

const WIN_FS = [
    'precision mediump float;',
    'varying vec2 v_uv;',
    'uniform vec2 u_size;', 'uniform float u_value;', 'uniform vec4 u_seg;', 'uniform vec2 u_at;',
    'uniform vec4 u_lit;', 'uniform vec4 u_amb;', 'uniform vec4 u_red;', 'uniform vec4 u_off;',
    'void main() {',
    '    vec2 p = v_uv * u_size;',
    '    float cw = (u_size.x - (u_seg.z - 1.0) * u_seg.w) / u_seg.z;',
    '    float ci = floor(p.x / (cw + u_seg.w));',
    '    float cx = p.x - ci * (cw + u_seg.w);',
    '    float y = u_size.y - p.y;',
    '    float slot = (u_size.y + u_seg.y) / u_seg.x;',
    '    float i = floor(y / slot);',
    '    float fy = y - i * slot;',
    '    float a = clamp(cx + 0.5, 0.0, 1.0) * clamp(cw - cx + 0.5, 0.0, 1.0) * clamp(fy + 0.5, 0.0, 1.0) * clamp(slot - u_seg.y - fy + 0.5, 0.0, 1.0);',
    '    if (ci >= u_seg.z || i < 0.0 || i >= u_seg.x || a <= 0.0) { gl_FragColor = vec4(0.0); return; }',
    '    float fr = (i + 0.5) / u_seg.x;',
    '    vec4 c = fr < u_at.x ? u_lit : (fr < u_at.y ? u_amb : u_red);',
    '    float lit = (u_value > 0.0 && fr <= u_value + 0.5 / u_seg.x) ? 1.0 : 0.0;',
    // a lit window is a little brighter in its middle, like a lamp behind the glass
    '    float mid = 1.0 + 0.12 * lit * (1.0 - abs(cx / cw * 2.0 - 1.0));',
    '    vec4 o = mix(u_off, c, lit);',
    '    gl_FragColor = vec4(min(o.rgb * mid, vec3(1.0)), o.a * a);',
    '}',
].join('\n');

module.exports = { FLIP, citysky: SKY_FS, citywin: WIN_FS, layout: { LW, LH, CAPE, AX, SPAN, SIG, WIN, PANEL, TOWER2, LAMP, MAP_MID } };
