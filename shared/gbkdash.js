'use strict';
/**
 * Game Boi Batman (layout gbk, the owner Dec 14 2026: "a new gameboi cluster ... a black theme, the man on the right with an
 * animated cape and a small bob, pixel bats hanging from the top and every so often they fly around the whole cluster for
 * sports, plus a design effect"). The console is Game Boi's (gbdash) in its black skin (shared/gbdash.js SKINS.bat: a black
 * body, a black LCD, yellow ink). Three effect layers of its own (GLSL ES 1.00, no texture reads in loops):
 *
 *   gbkpic   (a gbpic with "fx": "bat") the owner's pixel Batman in the window, read 1:1 at its own 6 px cells
 *            (tools/bake_gbk_picture.py): the art over a mask (r cape, g the eyes' halo, b the eye cells), so each pixel reads
 *            the texture exactly twice, straight. A small bob; the cape swings by whole cells, row by row (calm in Comfort;
 *            in Sport it flares out, faster with the revs); in Sport the eyes glow white; lightning rim-lights him.
 *   gbbats   pixel bats (original art, grey with yellow eyes), a small layer each: eight hang upside down along the top
 *            (between the glass corners, clear of the cowl), swaying and blinking; now and then they fly from their perches
 *            round the whole cluster and back (every 45 to 90 s; in Sport every 30 to 60 s and when the revs pass 5000;
 *            hud.js _gbkFx moves each bat's layer along its path every frame).
 *   gbstorm  over the LCD, under the numbers and the picture: rain (pixel streaks, light in Comfort, heavier in Sport), a
 *            bat-signal in the picture window's sky behind him (a beam and a lit oval with a bat, original art; dim in Comfort,
 *            bright in Sport, now and then), lightning in Sport (the LCD flashes, a bolt in the window's sky) and, past
 *            5000 rpm in Sport, LCD glitch: yellow tears and flicker.
 *
 * Uniforms (all layers): u_size (w, h, the layer's x, y on the panel), u_clock (s, the theme clock).
 *   gbkpic   u_tex, u_art (the art's w, h: the texture is twice as high), u_pic (x, y, w, h in the layer), u_k (sport 0/1,
 *            energy 0..1 (speed in Comfort, revs in Sport), eye glow 0..1, lightning 0..1)
 *   gbbats   u_size.z the bat's number (its sway and blink), u_f (flying 0/1, wings down 0/1, facing left 0/1, on the HUD 0/1)
 *   gbstorm  u_k (sport 0..1, glitch 0..1, lightning 0..1, rain 0..1), u_sig (the bat-signal's start on the clock (or -100),
 *            its strength 0..1, the strike's seed 0..1, 0)
 */
const GB = require('./gbdash');
const { COMMON, rowFn, f, BOLT_INK, BOLT_FILL } = GB.util;
const { G } = GB.layout;

const CELL = 6;                      // the picture's cell (tools/bake_gbk_picture.py CELL)
const FLY_S = 6.0;                   // a flight's length (s)
const BAT_PX = 4;                    // the bats' cell (px)
// where they hang (panel px; the bat's layer's top-left): along the top, each with its feet on the hood's edge where it
// hangs (shared/visible.js hoodY: the panel's first visible row there), clear of the cowl and the camera (x 730..1190), a
// row or two apart so the line looks hand-placed
const { hoodY } = require('./visible');
const PERCH = [[436, 0], [494, 2], [560, 0], [636, 1], [1240, 1], [1306, 0], [1372, 2], [1430, 0]]
    .map(([x, dy]) => [x, Math.ceil(Math.max(hoodY(x), hoodY(x + 64))) + dy]);
const BAT_W = 64, BAT_H = 40;       // a bat's layer
// the storm layer: the LCD; the picture window inside it
const LCD = [G.LCD[0], G.LCD[1], G.LCD[2] - G.LCD[0], G.LCD[3] - G.LCD[1]];
const WIN = [G.PANEL[0] - G.LCD[0], G.PANEL[1] - G.LCD[1], G.PANEL[2] - G.PANEL[0], G.PANEL[3] - G.PANEL[1]];

const bits = (rows, ch) => rows.map((r) => parseInt(r.split('').map((c) => (ch.indexOf(c) >= 0 ? '1' : '0')).join(''), 2));
// a bat hanging upside down (7 x 9): feet at the top, ears at the bottom; e its eyes
const HANG_ROWS = ['..k.k..', '..kkk..', '.kkkkk.', 'kkkkkkk', 'kkkkkkk', 'kkekekk', '.kkkkk.', '.kk.kk.', '.k...k.'];
// a bat flying (15 x 7), wings up and wings down
const FLY_A = ['k.............k', 'kk...........kk', '.kk...k.k...kk.', '.kkk.kkkkk.kkk.', '..kkkkekekkkk..', '....kkkkkkk....', '......kkk......'];
const FLY_B = ['......k.k......', '....kkkkkkk....', '..kkkkekekkkk..', '.kkkk.kkk.kkkk.', 'kkk...kkk...kkk', 'kk.....k.....kk', 'k.............k'];
// the bat in the signal's oval (17 x 7)
const SIG_ROWS = ['k...............k', 'kk.....k.k.....kk', 'kkk...kkkkk...kkk', 'kkkkkkkkkkkkkkkkk', 'kkkkkkkkkkkkkkkkk', '.kkk.kkkkkkk.kkk.', '..k...kk.kk...k..'];

const HEAD = [
    'precision highp float;',
    'uniform vec4 u_size;', 'uniform float u_clock;',
    'varying vec2 v_uv;',
].concat(COMMON, ['float hsh(float x) { return fract(sin(x * 12.9898) * 43758.5453); }']);

// --- the picture --------------------------------------------------------------------------------------------------------
const PIC_FS = HEAD.concat([
    'uniform sampler2D u_tex;', 'uniform vec2 u_art;', 'uniform vec4 u_pic;', 'uniform vec4 u_k;',
    'float inside(vec2 uv) { return step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0); }',
    'void main() {',
    '    vec2 p = v_uv * u_size.xy;',
    '    float t = u_clock, sport = u_k.x, en = u_k.y;',
    // a small bob, in whole px: slow in Comfort, quicker in Sport
    '    float bobA = mix(3.0, 4.0, sport), bobW = mix(2.1, 6.5, sport);',
    '    float bob = floor(bobA * (0.5 - 0.5 * cos(t * bobW)) + 0.5);',
    '    vec2 q = p - u_pic.xy - vec2(0.0, bob);',
    '    vec2 cl = floor(q / ' + f(CELL) + ');',
    '    vec2 dim = u_art;',
    // read 1: the mask, at this cell's middle (bottom half of the texture)
    '    vec2 muv = (cl + 0.5) * ' + f(CELL) + ' / dim;',
    '    vec4 m = texture2D(u_tex, vec2(clamp(muv.x, 0.0, 1.0), 0.5 + clamp(muv.y, 0.0, 1.0) * 0.5)) * inside(muv);',
    // the cape: each row of cells moves sideways by whole cells; Comfort sways, Sport flares out (each side outwards)
    '    float sp = mix(2.2, 5.0 + 3.0 * en, sport);',
    '    float wv = sin(t * sp + cl.y * 0.55) + 0.6 * sin(t * sp * 1.63 + cl.y * 1.1 + 1.7);',
    '    float side = sign(cl.x + 0.5 - 0.5 * dim.x / ' + f(CELL) + ');',
    '    float amp = mix(0.9 + 0.6 * en, 1.6 + 1.4 * en, sport);',
    '    float off = m.r * amp * mix(wv * 0.8, (0.75 + 0.45 * wv) * side, sport);',
    '    off = floor(off + 0.5);',
    // read 2: the art, from where the cape's swing brings it
    '    vec2 uv = (q - vec2(off * ' + f(CELL) + ', 0.0)) / dim;',
    '    vec4 tx = texture2D(u_tex, vec2(clamp(uv.x, 0.0, 1.0), clamp(uv.y, 0.0, 1.0) * 0.5)) * inside(uv);',
    '    vec4 o = vec4(tx.rgb * tx.a, tx.a);',
    // Sport: the eyes glow white, with a pulsing halo round them
    // (pixel style: the eye cells go white, the cells round them light up pale yellow in two steps, pulsing)
    '    float pulse = 0.7 + 0.3 * sin(t * 7.0);',
    '    float ring = (step(0.55, m.g) * 0.5 + step(0.80, m.g) * 0.4) * (1.0 - m.b) * u_k.z * pulse;',
    '    o = mix(o, vec4(1.0, 0.96, 0.72, 1.0), ring);',
    '    o = mix(o, vec4(1.0, 1.0, 1.0, 1.0), m.b * u_k.z);',
    // lightning lights him up
    '    o.rgb += vec3(1.0, 0.95, 0.75) * o.a * u_k.w * 0.45;',
    '    gl_FragColor = vec4(min(o.rgb, vec3(1.0)), min(o.a, 1.0));',
    '}',
]).join('\n');

// --- the bats ------------------------------------------------------------------------------------------------------------
// One small layer per bat (BAT_W x BAT_H, its perch's top-left at PERCH): perched, it hangs there upside down, sways and
// blinks; in a flight hud.js moves the layer along the bat's path each frame (flight below) and it flaps. Tiny layers
// moved, not a whole-cluster layer: the GPU draws a few thousand pixels a bat, not the panel.
const BATS_FS = HEAD.concat(rowFn('hangK', bits(HANG_ROWS, 'ke')), rowFn('hangE', bits(HANG_ROWS, 'e')),
    rowFn('flyAK', bits(FLY_A, 'ke')), rowFn('flyAE', bits(FLY_A, 'e')), rowFn('flyBK', bits(FLY_B, 'ke')), rowFn('flyBE', bits(FLY_B, 'e')), [
    'uniform vec4 u_f;',
    'const vec3 BODY = vec3(0.34, 0.34, 0.40);',
    'const vec3 EYE = vec3(1.0, 0.83, 0.20);',
    'void main() {',
    '    vec2 p = v_uv * u_size.xy;',
    '    float t = u_clock, seed = u_size.z;',
    '    float k = 0.0, e = 0.0;',
    '    if (u_f.x < 0.5) {',
    // perched: hangs from the layer's top middle, sways by a cell now and then, blinks
    '        vec2 c = floor((p - vec2(' + f((BAT_W - 7 * BAT_PX) / 2) + ' + floor(sin(t * 0.9 + seed * 1.7) * 1.4 + 0.5) * ' + f(BAT_PX) + ', 0.0)) / ' + f(BAT_PX) + ');',
    '        if (c.x >= 0.0 && c.y >= 0.0 && c.x <= 6.0 && c.y <= 8.0) {',
    '            k = bitAt(hangK(c.y), c.x, 7.0);',
    '            e = bitAt(hangE(c.y), c.x, 7.0) * step(0.08, fract(t * 0.23 + hsh(seed)));',
    '        }',
    '    } else {',
    // flying: wings up or down (u_f.y), facing left (u_f.z) or right
    '        vec2 c = floor((p - vec2(' + f((BAT_W - 15 * BAT_PX) / 2) + ', ' + f((BAT_H - 7 * BAT_PX) / 2) + ')) / ' + f(BAT_PX) + ');',
    '        if (c.x >= 0.0 && c.y >= 0.0 && c.x <= 14.0 && c.y <= 6.0) {',
    '            float cx = u_f.z > 0.5 ? 14.0 - c.x : c.x;',
    '            k = mix(bitAt(flyAK(c.y), cx, 15.0), bitAt(flyBK(c.y), cx, 15.0), u_f.y);',
    '            e = mix(bitAt(flyAE(c.y), cx, 15.0), bitAt(flyBE(c.y), cx, 15.0), u_f.y);',
    '        }',
    '    }',
    // on the HUD (u_f.w 1) a yellow bat with see-through eyes: dark shows faint on the glass
    '    vec4 c = u_f.w > 0.5 ? vec4(1.0, 0.83, 0.20, 1.0) * (1.0 - e) : vec4(mix(BODY, EYE, e), 1.0);',
    '    gl_FragColor = c * k;',
    '}',
]).join('\n');

// --- the swoop into Sport (gbswarm) and the HUD's roaming bats (gbroam) -------------------------------------------------
// gbswarm: a flock of bats sweeping right to left across the layer as the theme goes into Sport (hud.js _driveMode holds the
// Sport look until they cover the middle; on the HUD the Sport layout comes in under them). No loop: the flock is a band
// of cells, each holding a bat or not (more in its middle), so the layer costs the same however many bats it shows.
// u_sw: progress 0..1, on the HUD 1 (yellow bats), the bats' cell px, 0.
// (ANIMOTION_SWOOP_S slows it for the bench's screenshots, like ANIMOTION_PORTAL_S)
const SWOOP_S = Number(process.env.ANIMOTION_SWOOP_S) || 1.6;     // the flock's crossing (s)
const SWOOP_HOLD = Math.round(SWOOP_S * 470);                       // the cluster turns Sport this long after it sets off (ms), as it covers the middle
const FLYROWS = [rowFn('flyAK', bits(FLY_A, 'ke')), rowFn('flyAE', bits(FLY_A, 'e')), rowFn('flyBK', bits(FLY_B, 'ke')), rowFn('flyBE', bits(FLY_B, 'e'))];
const SPRITE = [
    'vec2 batAt(vec2 c, float wing, float left) {',   // ink, eye of the flying bat at cell c (15 x 7)
    '    if (c.x < 0.0 || c.y < 0.0 || c.x > 14.0 || c.y > 6.0) return vec2(0.0);',
    '    float cx = left > 0.5 ? 14.0 - c.x : c.x;',
    '    return vec2(mix(bitAt(flyAK(c.y), cx, 15.0), bitAt(flyBK(c.y), cx, 15.0), wing), mix(bitAt(flyAE(c.y), cx, 15.0), bitAt(flyBE(c.y), cx, 15.0), wing));',
    '}',
    'vec4 batCol(vec2 ke, float hud) {',
    '    vec4 c = hud > 0.5 ? vec4(1.0, 0.83, 0.20, 1.0) * (1.0 - ke.y) : vec4(mix(vec3(0.34, 0.34, 0.40), vec3(1.0, 0.83, 0.20), ke.y), 1.0);',
    '    return c * ke.x;',
    '}',
];
const SWARM_FS = HEAD.concat(FLYROWS[0], FLYROWS[1], FLYROWS[2], FLYROWS[3], SPRITE, [
    'uniform vec4 u_sw;', 'uniform vec4 u_keep;',
    'void main() {',
    '    vec2 p = v_uv * u_size.xy;',
    '    float t = u_clock, px = u_sw.z, W = u_size.x, BW = W * 0.7 + 120.0;',
    '    float qx = p.x - (W - u_sw.x * (W + BW));',
    '    vec4 o = vec4(0.0);',
    '    if (qx >= 0.0 && qx <= BW) {',
    '        vec2 CS = vec2(18.0, 11.0) * px, q = vec2(qx, p.y);',
    '        vec2 id = floor(q / CS);',
    '        float h = hsh(id.x * 7.13 + id.y * 31.7 + 3.1), dens = sin(3.1416 * clamp((id.x + 0.5) * CS.x / BW, 0.0, 1.0));',
    '        if (h > 1.0 - 0.8 * dens) {',
    '            vec2 off = vec2(floor(hsh(h * 7.3) * 3.0), 1.0 + floor(hsh(h * 9.1) * 2.0) + floor(sin(t * 7.0 + h * 20.0) + 0.5)) * px;',
    '            vec2 c = floor((q - id * CS - off) / px);',
    '            o = batCol(batAt(c, step(0.5, fract(t * 5.0 + h)), 1.0), u_sw.y);',
    '        }',
    '    }',
    '    o *= 1.0 - step(0.5, u_keep.z) * step(u_keep.x, p.x) * step(p.x, u_keep.x + u_keep.z) * step(u_keep.y, p.y) * step(p.y, u_keep.y + u_keep.w);',
    '    gl_FragColor = o;',
    '}',
]).join('\n');
// gbroam: a few small bats flitting round the layer (the Batman HUD, setting "HUD: Bats flying round the Batman HUD")
// u_r: how many (1..3), their cell px. Both: u_keep, a box in layer px the bats stay out of ("keep" in target px: BMW's own
// speed readout on the HUD), w 0 for none
const ROAM_FS = HEAD.concat(FLYROWS[0], FLYROWS[1], FLYROWS[2], FLYROWS[3], SPRITE, [
    'uniform vec4 u_r;', 'uniform vec4 u_keep;',
    'void main() {',
    '    vec2 p = v_uv * u_size.xy;',
    '    float t = u_clock, px = u_r.y;',
    '    vec2 range = u_size.xy - vec2(15.0, 7.0) * px;',
    '    vec4 o = vec4(0.0);',
    '    for (int i = 0; i < 3; i++) {',
    '        float fi = float(i);',
    '        if (fi >= u_r.x) continue;',
    '        float sp = 0.32 + 0.18 * hsh(fi * 3.1 + u_size.z), ph = fi * 2.1 + u_size.z;',
    '        vec2 pos = floor(vec2(0.5 + 0.5 * sin(t * sp + ph), 0.5 + 0.5 * sin(t * sp * 1.7 + fi * 4.3)) * range / px) * px;',
    '        vec2 ke = batAt(floor((p - pos) / px), step(0.5, fract(t * 4.5 + hsh(fi))), step(cos(t * sp + ph), 0.0));',
    '        o = max(o, batCol(ke, 1.0));',
    '    }',
    '    o *= 1.0 - step(0.5, u_keep.z) * step(u_keep.x, p.x) * step(p.x, u_keep.x + u_keep.z) * step(u_keep.y, p.y) * step(p.y, u_keep.y + u_keep.w);',
    '    gl_FragColor = o;',
    '}',
]).join('\n');

// --- the storm -----------------------------------------------------------------------------------------------------------
const STORM_FS = HEAD.concat(rowFn('sigRow', bits(SIG_ROWS, 'k')), rowFn('boltInk', BOLT_INK), rowFn('boltFill', BOLT_FILL), [
    'uniform vec4 u_k;', 'uniform vec4 u_sig;',
    'const vec4 WIN = vec4(' + WIN.map(f).join(', ') + ');',
    'void main() {',
    '    vec2 p = v_uv * u_size.xy;',
    '    float t = u_clock, sport = u_k.x;',
    '    vec2 pq = floor(p / 3.0);',                       // a 3 px pixel grid
    '    vec4 o = vec4(0.0);',
    '    float inWin = step(WIN.x, p.x) * step(p.x, WIN.x + WIN.z) * step(WIN.y, p.y) * step(p.y, WIN.y + WIN.w);',
    // the bat-signal, in the window's sky behind him: a beam from the bottom corner to a lit oval with a bat in it
    '    float st = t - u_sig.x;',
    '    float sg = u_sig.y * smoothstep(0.0, 1.2, st) * (1.0 - smoothstep(6.5, 8.0, st)) * step(0.0, st);',
    '    if (sg > 0.001 && inWin > 0.5) {',
    '        vec2 w = pq * 3.0 + 1.5 - WIN.xy;',
    '        vec2 sc = vec2(62.0 + 18.0 * sin(st * 0.55), 44.0 + 5.0 * sin(st * 0.9));',
    '        vec2 src = vec2(WIN.z + 20.0, WIN.w + 10.0);',
    '        vec2 ax = sc - src; float L = length(ax); vec2 dn = ax / L;',
    '        float along = dot(w - src, dn), across = abs(dot(w - src, vec2(-dn.y, dn.x)));',
    '        float beam = step(0.0, along) * step(along, L) * step(across, 6.0 + 26.0 * along / L);',
    '        vec2 d = (w - sc) / vec2(44.0, 24.0);',
    '        float oval = step(dot(d, d), 1.0);',
    '        vec2 bc = floor((w - sc + vec2(25.5, 10.5)) / 3.0);',
    '        float bat = bitAt(sigRow(bc.y), bc.x, 17.0) * step(0.0, bc.y) * step(bc.y, 6.0);',
    '        float lit = max(beam * 0.20, oval * (1.0 - bat) * 0.80);',
    '        o = vec4(vec3(1.0, 0.92, 0.55), 1.0) * lit * sg;',
    '        o = mix(o, vec4(0.02, 0.02, 0.02, 1.0) * sg, oval * bat * 0.9);',
    '    }',
    // rain: thin pixel streaks slanting down (lighter in Comfort)
    '    if (u_k.w > 0.001) {',
    '        float sx = pq.x + floor(pq.y * 0.25);',
    '        float col = floor(sx / 7.0), hc = hsh(col * 1.37);',
    '        float on = step(0.35, hc) * step(mod(sx, 6.0), 0.5);',
    '        float spd = 70.0 + 50.0 * hsh(col * 2.9) + 50.0 * sport;',
    '        float per = 34.0 + 30.0 * hsh(col * 4.1);',
    '        float dy = mod(pq.y - t * spd - hc * 400.0, per);',
    '        float len = 5.0 + 2.0 * sport;',
    '        float r = on * step(dy, len) * (0.35 + 0.65 * dy / len);',
    '        o = o + vec4(vec3(0.85, 0.72, 0.25), 1.0) * r * u_k.w * (0.50 + 0.15 * sport) * (1.0 - o.a);',
    '    }',
    // lightning: the LCD flashes and a bolt cracks across the window's sky
    '    if (u_k.z > 0.001) {',
    '        vec2 bo = WIN.xy + vec2(18.0 + 150.0 * u_sig.z, 16.0);',
    '        vec2 bq = floor((p - bo) / 6.0);',
    '        float ink = bitAt(boltInk(bq.y), bq.x, 8.0) * step(0.0, bq.y) * step(bq.y, 11.0);',
    '        float fill = bitAt(boltFill(bq.y), bq.x, 8.0) * step(0.0, bq.y) * step(bq.y, 11.0);',
    '        o = o + vec4(vec3(1.0, 0.95, 0.75), 1.0) * 0.30 * u_k.z * (1.0 - o.a);',
    '        o = mix(o, vec4(1.0, 1.0, 0.94, 1.0), max(ink, fill) * inWin * step(0.4, u_k.z));',
    '    }',
    // glitch: yellow tears across the LCD and a flicker, past 5000 rpm in Sport (and as lightning strikes)
    '    if (u_k.y > 0.001) {',
    '        float band = floor(p.y / 4.0), tick = floor(t * 14.0);',
    '        float r = hsh(band * 13.1 + tick * 7.7);',
    '        float x0 = hsh(band * 3.3 + tick * 1.9) * u_size.x, ln = 60.0 + 200.0 * hsh(band * 5.7 + tick);',
    '        float tear = step(r, 0.06 * u_k.y) * step(x0, p.x) * step(p.x, x0 + ln);',
    '        float flick = step(0.82, hsh(tick * 3.1)) * 0.06 * u_k.y;',
    '        o = o + vec4(vec3(1.0, 0.83, 0.2), 1.0) * (tear * 0.55 + flick) * (1.0 - o.a);',
    '    }',
    '    gl_FragColor = o;',
    '}',
]).join('\n');

// where bat i is (its middle, panel px), ft s into a flight: from its perch, round the cluster (each its own loop), back to
// its perch; and which way it faces and its wings (bf: 1 wings down, + 2 facing left). hud.js sends these once a frame.
const hsh = (x) => { const v = Math.sin(x * 12.9898) * 43758.5453; return v - Math.floor(v); };
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function flyPos(i, ft) {
    const home = [PERCH[i][0], PERCH[i][1]], dir = i % 2 === 0 ? 1 : -1;
    const a = hsh(i * 3.7) * 6.2832 + dir * ft * (1.15 + 0.35 * hsh(i * 5.1));
    const lx = 908 + 760 * Math.cos(a) * (0.78 + 0.22 * Math.sin(ft * 1.3 + i));
    const ly = 290 + 210 * Math.sin(a * 1.4 + i * 0.7) + 40 * Math.sin(ft * 3.1 + i);
    const e = smooth(0, 1.3, ft) * (1 - smooth(FLY_S - 1.5, FLY_S, ft));
    return [home[0] + (lx - home[0]) * e, home[1] + (ly - home[1]) * e];
}
// bat i, ft s into a flight (null when not flying): its layer's top-left, wings (1 down), facing left
function flight(i, ft) {
    if (!(ft >= 0 && ft <= FLY_S)) return null;
    const a = flyPos(i, ft), b = flyPos(i, ft + 0.05);
    return { x: Math.round(a[0]), y: Math.round(a[1]), wing: (ft * 4.5 + hsh(i * 2.3)) % 1 >= 0.5 ? 1 : 0, left: b[0] < a[0] ? 1 : 0 };
}

module.exports = { gbkpic: PIC_FS, gbbats: BATS_FS, gbstorm: STORM_FS, gbswarm: SWARM_FS, gbroam: ROAM_FS, flight, layout: { CELL, FLY_S, PERCH, BAT_W, BAT_H, LCD, WIN, BAT_PX, SWOOP_S, SWOOP_HOLD } };
