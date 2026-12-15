'use strict';
/**
 * Game Boi Doctor Strange (layout gbs, the owner Dec 14 2026: "a new gameboi cluster ... a magical theme, the man on the right
 * animated ... remove the background ... can he do magical things and when it's sport can he make a magical portal which
 * changes the cluster to a purple magical theme with orbs and magical things"). The console is Game Boi's (gbdash) in its
 * "mystic" skin (shared/gbdash.js SKINS.mystic): dark indigo with gold ink, and inside the portal deep purple with violet
 * ink, mixed per pixel by u_portal, so the portal opening sweeps the purple across the console. Two layers of its own
 * (GLSL ES 1.00, no texture reads in loops):
 *
 *   gbspic  (a gbpic with "fx": "strange") the owner's pixel Doctor Strange, his own animation (28 frames, one tiny sheet
 *           from tools/bake_gbs_picture.py, drawn 1:1 at 12 px a cell; two straight reads: the frame and its glow). He
 *           levitates (a slow bob). Comfort: he stands, then now and then casts his shield (the whole animation), gold
 *           sparks drift up and a gold circle of runes turns slowly behind him. Sport: he keeps casting (the shield frames),
 *           a purple aura round him, violet sparks, the circle bright and fast.
 *   gbsfx   the whole panel, shown in Sport (and while the portal opens or closes): the portal's edge, a ring of gold and
 *           violet sparks sweeping out from his shield across the cluster as it turns purple (and back in as it closes);
 *           once open, glowing orbs drifting round the console, a circle of runes turning round his window and stars
 *           twinkling on the body. One small loop (the orbs), no texture.
 *
 * Uniforms: u_size (w, h, the layer's x, y on the panel), u_clock (s, the theme clock).
 *   gbspic  u_tex, u_art (the frames sheet's w, h; the texture is twice as high, the glow under it), u_fr (cols, a frame's
 *           w, h in cells, cell px), u_pic (x, y, w, h in the layer), u_k (sport 0/1, energy 0..1, portal 0..1, 0)
 *   gbsfx   u_portal (x, y on the panel, radius px, open 0..1)
 */
const GB = require('./gbdash');
const { COMMON, f } = GB.util;
const { G } = GB.layout;

// openS / closeS: ANIMOTION_PORTAL_S slows both for the bench's screenshots (like ANIMOTION_PROVE_MS); 1.6 / 1.1 s on the car
const SLOW = Number(process.env.ANIMOTION_PORTAL_S) || 0;
const PORTAL = { x: G.PANEL[0] + 200, y: G.PANEL[1] + 130, r: 1560, soft: 46, openS: SLOW || 1.6, closeS: SLOW || 1.1 };
const WIN_C = [(G.PANEL[0] + G.PANEL[2]) / 2, (G.PANEL[1] + G.PANEL[3]) / 2];

const HEAD = [
    'precision highp float;',
    'uniform vec4 u_size;', 'uniform float u_clock;',
    'varying vec2 v_uv;',
].concat(COMMON, [
    'float hsh(float x) { return fract(sin(x * 12.9898) * 43758.5453); }',
    'float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
    // a circle of runes: two thin rings and little marks between them, turning (r: inner radius, n marks)
    'float runes(vec2 d, float r, float n, float turn) {',
    '    float L = length(d), a = atan(d.y, d.x) + turn;',
    '    float ring = step(abs(L - r), 1.6) + step(abs(L - r - 14.0), 1.6);',
    '    float seg = fract(a / 6.2832 * n), id = floor(a / 6.2832 * n);',
    '    float band = step(r + 3.0, L) * step(L, r + 11.0);',
    '    float mark = band * step(0.25, seg) * step(seg, 0.25 + 0.5 * hsh(id + 3.0)) * step(0.35, hsh(id * 1.7));',
    '    float dotm = band * step(abs(seg - 0.85), 0.05) * step(abs(L - r - 7.0), 2.0);',
    '    return clamp(ring + mark + dotm, 0.0, 1.0);',
    '}',
]);

// --- his picture --------------------------------------------------------------------------------------------------------
const PIC_FS = HEAD.concat([
    'uniform sampler2D u_tex;', 'uniform vec2 u_art;', 'uniform vec4 u_fr;', 'uniform vec4 u_pic;', 'uniform vec4 u_k;',
    'void main() {',
    '    vec2 p = v_uv * u_size.xy;',
    '    float t = u_clock, sport = u_k.x, en = u_k.y;',
    // the frame: Comfort, stands (3 frames) for 4 s then casts his shield (all 28, 10 a second); Sport, keeps casting
    '    float tt = mod(t, 6.8);',
    '    float fc = tt < 4.0 ? mod(floor(tt * 4.0), 3.0) : min(27.0, floor((tt - 4.0) * 10.0));',
    '    float fs = 7.0 + mod(floor(t * (11.0 + 5.0 * en)), 16.0);',
    '    float fr = mix(fc, fs, sport);',
    '    float col = mod(fr, u_fr.x), row = floor(fr / u_fr.x);',
    // he levitates: a slow bob, whole px
    '    float bob = floor(mix(4.0, 6.0, sport) * (0.5 - 0.5 * cos(t * mix(1.7, 3.2, sport))) + 0.5);',
    '    vec2 q = p - u_pic.xy - vec2(0.0, -bob);',
    '    vec2 cl = floor(q / u_fr.w);',
    '    float inF = step(0.0, cl.x) * step(cl.x, u_fr.y - 1.0) * step(0.0, cl.y) * step(cl.y, u_fr.z - 1.0);',
    '    vec2 tc = (vec2(col * u_fr.y, row * u_fr.z) + clamp(cl, vec2(0.0), u_fr.yz - 1.0) + 0.5) / vec2(u_art.x, u_art.y * 2.0);',
    // read 1: the frame; read 2: its glow
    '    vec4 tx = texture2D(u_tex, tc) * inF;',
    '    float gl = texture2D(u_tex, tc + vec2(0.0, 0.5)).a * inF;',
    '    vec4 o = vec4(0.0);',
    // behind him: the circle of runes (gold, slow in Comfort; violet and gold, fast in Sport), on a 3 px grid
    '    vec2 pq = floor(p / 3.0) * 3.0 + 1.5;',
    '    vec2 rc = u_pic.xy + vec2(u_fr.y * u_fr.w * 0.62, u_fr.z * u_fr.w * 0.42);',
    '    float rn = runes(pq - rc, 78.0, 18.0, t * mix(0.25, 1.4, sport));',
    '    float rn2 = runes(pq - rc, 40.0, 10.0, -t * mix(0.4, 2.2, sport)) * sport;',
    '    vec3 rcol = mix(vec3(1.0, 0.70, 0.22), mix(vec3(0.80, 0.45, 1.0), vec3(1.0, 0.75, 0.3), 0.5 + 0.5 * sin(t * 3.0)), sport);',
    '    o += vec4(rcol, 1.0) * max(rn, rn2) * mix(0.45, 0.80, sport);',
    // his aura in Sport (the glow, pulsing), under him
    '    float pulse = 0.65 + 0.35 * sin(t * 5.0);',
    '    o = mix(o, vec4(0.72, 0.35, 1.0, 1.0), gl * sport * pulse * 0.75 * (1.0 - tx.a));',
    // him
    '    o = mix(o, vec4(tx.rgb, 1.0), tx.a);',
    // sparks drifting up: gold in Comfort, violet and pink in Sport
    '    for (int i = 0; i < 10; i++) {',
    '        float fi = float(i);',
    '        float ph = fract(t * (0.18 + 0.22 * hsh(fi * 3.1)) * (1.0 + 1.5 * sport) + hsh(fi * 7.7));',
    '        vec2 sp = vec2(u_pic.x + 20.0 + hsh(fi * 1.3) * (u_pic.z - 40.0) + sin(t * 1.7 + fi) * 8.0, u_pic.y + u_pic.w * (1.0 - ph));',
    '        float k = 3.0 + 3.0 * step(0.65, hsh(fi * 5.3));',
    '        float on = step(max(abs(pq.x - sp.x), abs(pq.y - sp.y)), k) * sin(ph * 3.1416);',
    '        vec3 sc = mix(vec3(1.0, 0.78, 0.30), mix(vec3(0.85, 0.5, 1.0), vec3(1.0, 0.5, 0.85), step(0.5, hsh(fi * 9.1))), sport);',
    '        o = mix(o, vec4(sc, 1.0), on);',
    '    }',
    '    gl_FragColor = o;',
    '}',
]).join('\n');

// --- the portal and its magic, over the console --------------------------------------------------------------------------
const FX_FS = HEAD.concat([
    'uniform vec4 u_portal;',
    'void main() {',
    '    vec2 p = v_uv * u_size.xy + u_size.zw;',
    '    float t = u_clock, open = u_portal.w;',
    '    vec2 pq = floor(p / 4.0) * 4.0 + 2.0;',            // a 4 px pixel grid
    '    vec4 o = vec4(0.0);',
    // the portal's edge: a ring of sparks at its radius while it opens or closes
    '    float r = u_portal.z;',
    '    if (r > 4.0 && r < ' + f(PORTAL.r - 20) + ') {',
    '        vec2 d = pq - u_portal.xy; float L = length(d), a = atan(d.y, d.x);',
    '        float band = exp(-pow((L - r) / 10.0, 2.0));',
    '        float sp = step(0.55, h2(vec2(floor(a * 60.0 + t * 9.0), floor((L - r) / 6.0))));',
    '        float glow = band * (0.55 + 0.45 * sin(a * 24.0 - t * 18.0));',
    '        vec3 c = mix(vec3(1.0, 0.72, 0.20), vec3(0.78, 0.40, 1.0), smoothstep(-14.0, 14.0, L - r));',
    '        o = vec4(c, 1.0) * clamp(glow + band * sp * 0.8, 0.0, 1.0);',
    // sparks thrown off just outside it
    '        float fly = step(0.985, h2(floor(pq / 8.0) + floor(t * 12.0))) * exp(-pow((L - r - 26.0) / 22.0, 2.0));',
    '        o = mix(o, vec4(1.0, 0.85, 0.45, 1.0), fly);',
    '    }',
    '    if (open > 0.01) {',
    // only inside the portal (the stars, the runes, the orbs come with the purple)
    '        open *= 1.0 - smoothstep(r - ' + f(PORTAL.soft) + ', r, length(p - u_portal.xy));',
    // stars twinkling on the body (outside the bezel)
    '        float out_ = 1.0 - step(' + f(G.BEZEL[0] - 6) + ', p.x) * step(p.x, ' + f(G.BEZEL[2] + 6) + ') * step(' + f(G.BEZEL[1] - 6) + ', p.y) * step(p.y, ' + f(G.BEZEL[3] + 6) + ');',
    '        vec2 sc = floor(p / 18.0);',
    '        float tw = step(0.965, h2(sc)) * (0.5 + 0.5 * sin(t * (2.0 + 4.0 * h2(sc + 7.0)) + h2(sc + 3.0) * 6.28));',
    '        vec2 sd = abs(p - (sc + 0.5) * 18.0);',
    '        float star = step(max(sd.x, sd.y), 2.0) + step(sd.x, 1.0) * step(sd.y, 6.0) * step(0.5, tw) + step(sd.y, 1.0) * step(sd.x, 6.0) * step(0.5, tw);',
    '        o = mix(o, vec4(0.95, 0.85, 1.0, 1.0), clamp(star, 0.0, 1.0) * tw * out_ * open);',
    // a circle of runes round his window, turning
    '        float rn = runes(pq - vec2(' + f(WIN_C[0]) + ', ' + f(WIN_C[1]) + '), 196.0, 32.0, t * 0.35);',
    '        o = mix(o, vec4(0.85, 0.55, 1.0, 1.0), rn * 0.55 * open);',
    // glowing orbs drifting round the console
    '        for (int i = 0; i < 6; i++) {',
    '            float fi = float(i);',
    '            float a = hsh(fi * 4.1) * 6.2832 + t * (0.18 + 0.10 * hsh(fi * 2.3)) * (mod(fi, 2.0) < 0.5 ? 1.0 : -1.0);',
    '            vec2 c = vec2(960.0 + 830.0 * cos(a), 330.0 + 250.0 * sin(a * 1.0 + fi));',
    '            float L = length(pq - c);',
    '            vec3 oc = fi < 2.0 ? vec3(1.0, 0.45, 0.90) : fi < 4.0 ? vec3(0.55, 0.85, 1.0) : vec3(0.80, 0.55, 1.0);',
    // a white heart, a coloured orb round it and a soft glow, pulsing
    '            float pr = 1.0 + 0.15 * sin(t * 3.0 + fi * 1.7);',
    '            float heart = step(L, 6.0 * pr), orb = step(L, 16.0 * pr), halo = exp(-L * L / (1800.0 * pr)) * 0.7;',
    '            vec3 col = mix(oc, vec3(1.0), heart);',
    '            o = mix(o, vec4(col, 1.0), clamp(orb + halo, 0.0, 1.0) * open);',
    '        }',
    '    }',
    '    gl_FragColor = o;',
    '}',
]).join('\n');

// --- the HUD's portal (a gbsfx with "hud": true in hudw/layouts gbs and gbs_sport) ----------------------------------------
// The same portal on the HUD, round the gear box: in Sport a ring of gold and violet sparks sweeps out over the HUD (as its
// theme turns violet), then orbs circle the readout, stars twinkle and a circle of runes turns round the gear; back in as it
// closes. Its layer stays inside the HUD layout's own box, so it moves with it and never covers the Waze window.
const HUD_PORTAL = { x: 430, y: 298, r: 460 };
const HUD_FX_FS = HEAD.concat([
    'uniform vec4 u_portal;',
    'void main() {',
    '    vec2 p = v_uv * u_size.xy + u_size.zw;',
    '    float t = u_clock, open = u_portal.w, r = u_portal.z;',
    '    vec2 pq = floor(p / 4.0) * 4.0 + 2.0;',
    '    vec4 o = vec4(0.0);',
    '    vec2 d = pq - u_portal.xy; float L = length(d), a = atan(d.y, d.x);',
    '    if (r > 4.0 && r < ' + f(HUD_PORTAL.r - 10) + ') {',
    '        float band = exp(-pow((L - r) / 8.0, 2.0));',
    '        float sp = step(0.5, h2(vec2(floor(a * 40.0 + t * 9.0), floor((L - r) / 6.0))));',
    '        float glow = band * (0.55 + 0.45 * sin(a * 18.0 - t * 18.0));',
    '        vec3 c = mix(vec3(1.0, 0.72, 0.20), vec3(0.78, 0.40, 1.0), smoothstep(-12.0, 12.0, L - r));',
    '        o = vec4(c, 1.0) * clamp(glow + band * sp * 0.8, 0.0, 1.0);',
    '    }',
    '    if (open > 0.01) {',
    '        open *= 1.0 - smoothstep(r - 24.0, r, L);',
    '        vec2 sc = floor(p / 16.0);',
    '        float tw = step(0.95, h2(sc)) * (0.5 + 0.5 * sin(t * (2.0 + 4.0 * h2(sc + 7.0)) + h2(sc + 3.0) * 6.28));',
    '        vec2 sd = abs(p - (sc + 0.5) * 16.0);',
    '        float star = step(max(sd.x, sd.y), 1.5) + (step(sd.x, 1.0) * step(sd.y, 5.0) + step(sd.y, 1.0) * step(sd.x, 5.0)) * step(0.5, tw);',
    '        o = mix(o, vec4(0.95, 0.85, 1.0, 1.0), clamp(star, 0.0, 1.0) * tw * 0.8 * open);',
    '        float rn = runes(d, 92.0, 24.0, t * 0.6);',
    '        o = mix(o, vec4(0.85, 0.55, 1.0, 1.0), rn * 0.6 * open);',
    '        for (int i = 0; i < 4; i++) {',
    '            float fi = float(i);',
    '            float b = hsh(fi * 4.1) * 6.2832 + t * (0.35 + 0.15 * hsh(fi * 2.3)) * (mod(fi, 2.0) < 0.5 ? 1.0 : -1.0);',
    '            vec2 c = vec2(400.0 + 250.0 * cos(b), 250.0 + 110.0 * sin(b + fi));',
    '            float l = length(pq - c), pr = 1.0 + 0.15 * sin(t * 3.0 + fi * 1.7);',
    '            vec3 oc = fi < 1.0 ? vec3(1.0, 0.45, 0.90) : fi < 2.0 ? vec3(0.55, 0.85, 1.0) : vec3(0.80, 0.55, 1.0);',
    '            float heart = step(l, 4.0 * pr), orb = step(l, 10.0 * pr), halo = exp(-l * l / (700.0 * pr)) * 0.7;',
    '            o = mix(o, vec4(mix(oc, vec3(1.0), heart), 1.0), clamp(orb + halo, 0.0, 1.0) * open);',
    '        }',
    '    }',
    '    gl_FragColor = o;',
    '}',
]).join('\n');

/**
 * The portal (hud.js _gbsFx): opens in Sport (from his shield out across the cluster, PORTAL.openS s; its radius grows as
 * the square of the time so it starts as a small ring and sweeps), closes in Comfort and Eco Pro (PORTAL.closeS s).
 * prog 0..1; returns the radius.
 */
function radius(prog) { return PORTAL.r * prog * prog; }

module.exports = { gbspic: PIC_FS, gbsfx: FX_FS, gbsfxHud: HUD_FX_FS, radius, layout: { PORTAL, WIN_C, HUD_PORTAL } };
