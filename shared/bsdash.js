'use strict';
/**
 * Beerus Space cluster theme: the owner's two Beerus pictures (the normal one in Comfort / Eco Pro, the purple one in
 * Sport) as a living space background, and two planets as the dials. Ported from the owner's idv7lol theme
 * beerus-space (v7). Two kinds of effect layer (GLSL ES 1.00):
 *
 *   bssky     the whole panel above the bottom strip (1920 x 660): the picture of the drive mode (brightness + half-size
 *             colour, hud/art/bs-y / bs-c, tools/bake_bs_art.py), and over it, all drawn here: twinkling stars, four
 *             shooting stars, two spinning spiral galaxies, nebulae that brighten and fade, a small planet that drifts,
 *             and in Sport the fire round Beerus (its inner fire and outer flare pulsing on opposite beats, the lightning
 *             flickering, ten flames licking up off it; hud/art/bs-aura).
 *   bsplanet  one dial planet (760 x 480 round its centre): the lit disc (hud/art/bs-ply / bs-plc: a ringed gas giant for
 *             the speed, a world with clouds and city lights in Comfort or a lava world in Sport for the revs), its
 *             halo, the speed planet's tilted rings (in front over the top, behind underneath), a moon going round it
 *             (in front over the top, hidden behind it underneath), the glowing segmented ring that fills with the
 *             value (rpm: amber then red near the limit, a red redline mark), and the fuel / oil bar at its foot. In
 *             Sport past 6000 rpm the planet pulses.
 *
 * The numbers and words are text widgets in the owner's cartoon font (two-tone, hud/fonts/bs_*), placed by
 * tools/gen_bs_cluster.js from the geometry below. Motion follows u_clock (seconds): a shared value cluster-render itself
 * animates, so it advances on every frame drawn (hud.js falls back to sending it 60 times a second), and every movement
 * is a smooth function of time, never a step.
 *
 * One sampler per layer (u_bstex, an R8 atlas: hud/art/bs-sky for the sky and the fire, bs-pl for the planets): the car's
 * cluster-render refused two or three with "effect did not compile" (Dec 3 2026), and every theme that runs there has one.
 * bssky uniforms:  u_bstex, u_clock, u_bsmode (sport 0/1, Sport Plus 0/1, 0, 0), u_cb (the Waze window opening: Beerus
 *                  moving aside 0..1, the window 0..1, 0, 0; hud.js _mapStep)
 * bsaura:          u_bstex, u_clock, u_bswisp[5] (the ten flames' feet, two per vec4, panel px), u_cb (as the sky's)
 *
 * The Waze window (the owner, Dec 11 2026: "animate Beerus to move to the left and a nice animation for the maps open on
 * the right"): first the picture glides PAN px left (Beerus with it; right of PAN_X0 it moves less and less, so the
 * picture's right edge stays put: no seam) while an orb of energy gathers where the map will open; then the window bursts
 * open from it on the right (WIN) with a hot rim throwing sparks, which settles into a soft glow round it. Ice blue in
 * Comfort, purple in Sport. The stars, galaxies and the drifting planet drawn over the picture stay where they are.
 * bsplanet:        u_bstex, u_clock, u_bsplan (disc 0..3, rings 0/1, pulse 0/1, moon radius px),
 *                  u_bsval (ring fill 0..1, bar fill 0..1, bar blink 0/1, 0), u_bszone (amber from, red from, redline from (0: none),
 *                  0), u_bsbar (bar red from, bar red to, 0, 0: fractions), u_bsorb (orbit a, b px, direction +-1, period s),
 *                  colours u_bslit u_bstrk u_bshalo u_bsamb u_bsred u_bsmlt u_bsmdk u_bsr0 u_bsr1 (rgb 0..1, a unused)
 */

const LW = 1920, LH = 660;
// geometry, panel px. Planets: centre and the 760 x 480 layer round it (rings and moons need the room)
const PLANET = { speed: [450, 380], rpm: [1470, 380] };
const PW = 760, PH = 480, PR = 208;
const RING = { r: 226, w: 12, segs: 44, gap: 3 };      // the segmented gauge ring
const BAR = [-60, 188, 120, 16];                       // the fuel / oil bar, relative to the planet's centre: x, y, w, h
const AURA = [740, 112, 450, 548];                     // Sport's fire masks (tools/bake_bs_art.py AURA)
// the Waze window: Beerus (x 830..1074) glides PAN px left, the window opens right of him, clear of the gear and revs
const PAN = 170, PAN_X0 = 1090;
const WIN = [940, 150, 360, 460];      // its top under the driver camera's housing (the owner's photo, Dec 11 2026: at y 112 it was cut)
const AURA_L = [AURA[0] - PAN, AURA[1], AURA[2] + PAN, AURA[3]];   // the fire's layer: room for it to go with him
// the flames' feet (printed by tools/bake_bs_art.py)
const WISPS = [[859, 402], [808, 347], [865, 299], [839, 192], [1088, 195], [1091, 285], [1110, 347], [1073, 403], [845, 495], [1083, 493]];
const ORBIT = { rpm: [300, 190, 1, 26, 28], speed: [335, 200, -1, 34, 22] };   // a, b, direction, period s, moon radius

const zlib = require('zlib');
// colours (rgb 0..255): the ring's lit and unlit segments, the halo, the moon's light and dark, the rings' edge and middle
const PAL = {
    comfort: { lit: [111, 208, 255], trk: [34, 53, 90],
        speed: { halo: [120, 200, 255], mlt: [190, 230, 255], mdk: [70, 110, 150], r0: [120, 150, 190], r1: [200, 220, 245] },
        rpm: { halo: [130, 210, 255], mlt: [210, 215, 225], mdk: [90, 95, 110], r0: [0, 0, 0], r1: [0, 0, 0] } },
    sport: { lit: [215, 123, 255], trk: [66, 34, 92],
        speed: { halo: [220, 120, 255], mlt: [240, 190, 250], mdk: [110, 50, 120], r0: [150, 100, 200], r1: [235, 190, 255] },
        rpm: { halo: [225, 120, 255], mlt: [215, 185, 235], mdk: [80, 55, 100], r0: [0, 0, 0], r1: [0, 0, 0] } },
};
const v4 = (c) => [c[0] / 255, c[1] / 255, c[2] / 255, 1];
const COLORS = { amber: v4([255, 176, 32]), red: v4([255, 59, 92]) };
/** The uniforms' colours for a planet ('speed' | 'rpm') in Comfort or Sport: { lit, trk, halo, mlt, mdk, r0, r1 } as vec4. */
function palette(planet, sport) {
    const m = PAL[sport ? 'sport' : 'comfort'], q = m[planet] || m.rpm;
    return { lit: v4(m.lit), trk: v4(m.trk), halo: v4(q.halo), mlt: v4(q.mlt), mdk: v4(q.mdk), r0: v4(q.r0), r1: v4(q.r1) };
}
/** A picture or mask from hud/art (tools/bake_bs_art.py): { w, h, fmt 'r8' | 'rgba8', buf }, null if missing. */
/** Its size alone, nothing unpacked (2.7 MB, each time it was asked). */
function artSize(data, name) { const j = data.json('art/' + name + '.json'); return j && j.z ? { w: j.w, h: j.h } : null; }
function art(data, name) {
    const j = data.json('art/' + name + '.json');
    if (!j || !j.z) return null;
    const buf = zlib.inflateSync(Buffer.from(j.z, 'base64')), fmt = j.fmt === 'r8' ? 'r8' : 'rgba8';
    return buf.length === j.w * j.h * (fmt === 'r8' ? 1 : 4) ? { w: j.w, h: j.h, fmt, buf } : null;
}

const f = (n) => (+n).toFixed(4);
const v2 = (a) => 'vec2(' + f(a[0]) + ', ' + f(a[1]) + ')';

// where the picture's pixel at panel x comes from while Beerus moves aside (e 0..1): PAN px to the right of it, less and
// less from PAN_X0 to the edge
const PANX = 'float panx(float x, float e) { return x + ' + f(PAN) + ' * e * (1.0 - smoothstep(' + f(PAN_X0) + ', 1920.0, x)); }';
const COMMON = [
    PANX,
    'float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
    'float vnoise(vec2 p) {',
    '    vec2 i = floor(p), q = fract(p);',
    '    q = q * q * (3.0 - 2.0 * q);',
    '    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), q.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), q.x), q.y);',
    '}',
    // premultiplied "over"
    'vec4 over(vec4 o, vec3 c, float a) { float k = clamp(a, 0.0, 1.0); return vec4(c * k, k) + o * (1.0 - k); }',
    'vec3 ycc(float y, float cb, float cr) {',
    '    return clamp(vec3(y + 1.402 * (cr - 0.5), y - 0.344136 * (cb - 0.5) - 0.714136 * (cr - 0.5), y + 1.772 * (cb - 0.5)), 0.0, 1.0);',
    '}',
].join('\n');

// ------------------------------------------------------------------------------------------------ the sky
const SKY_FS = [
    'precision highp float;',
    'uniform sampler2D u_bstex;',
    'uniform float u_clock;', 'uniform vec4 u_bsmode;', 'uniform vec4 u_cb;',
    'varying vec2 v_uv;',
    COMMON,
    'const vec2 SZ = vec2(' + f(LW) + ', ' + f(LH) + ');',
    'const float TAU = 6.28318;',
    // the picture: brightness at 3/4 size, colour at 3/8, the mode's half of each atlas
    // (one R8 atlas, 1440 x 1760: brightness rows 0..989, colour rows 990..1485, the fire's masks 1486..1759)
    'vec3 picture(vec2 p, float s) {',
    '    vec2 u = clamp(p / SZ, vec2(0.002), vec2(0.998));',
    '    float y = texture2D(u_bstex, vec2(u.x, (u.y + s) * 495.0 / 1760.0)).r;',
    '    vec2 c = vec2(u.x * 0.5, (990.0 + (u.y + s) * 248.0) / 1760.0);',
    '    return ycc(y, texture2D(u_bstex, c).r, texture2D(u_bstex, c + vec2(0.5, 0.0)).r);',
    '}',
    // a twinkling star in some of the 110 px cells, kept off the planets, Beerus and the strip
    'vec3 twinkle(vec2 p, float t, vec3 tint, float pe) {',
    '    vec2 cell = floor(p / 110.0);',
    '    if (hash(cell) > 0.42) return vec3(0.0);',
    '    vec2 c = (cell + 0.2 + 0.6 * vec2(hash(cell + 3.1), hash(cell + 7.7))) * 110.0;',
    '    vec2 d = p - c;',
    '    if (max(abs(d.x), abs(d.y)) > 17.0) return vec3(0.0);',
    '    if (length(c - ' + v2(PLANET.speed) + ') < 262.0 || length(c - ' + v2(PLANET.rpm) + ') < 262.0) return vec3(0.0);',
    '    if (c.x + pe > 790.0 && c.x + pe < 1140.0 && c.y > 110.0) return vec3(0.0);',
    '    if (c.y > 630.0 || c.y < 24.0) return vec3(0.0);',
    '    float sz = 9.0 + 7.0 * hash(cell + 1.3);',
    '    float tw = 0.5 + 0.5 * sin(t * (1.3 + 2.0 * hash(cell + 5.5)) + TAU * hash(cell + 9.9));',
    '    tw = tw * tw * tw;',
    '    float r = length(d) / sz;',
    '    float rays = exp(-abs(d.x) * 1.1) * max(0.0, 1.0 - abs(d.y) / sz) + exp(-abs(d.y) * 1.1) * max(0.0, 1.0 - abs(d.x) / sz);',
    '    float core = exp(-r * r * 16.0);',
    '    float a = clamp(rays * 0.9 + core, 0.0, 1.0) * tw;',
    '    return a * mix(tint, vec3(1.0), core);',
    '}',
    // a shooting star: its head goes from a to b over the first 16 % of each period, the tail fading behind it
    'float shoot(vec2 p, vec2 a, vec2 b, float per, float off, float t) {',
    '    float ph = fract((t + off) / per);',
    '    if (ph > 0.16) return 0.0;',
    '    float k = ph / 0.16;',
    '    vec2 dir = normalize(b - a);',
    '    vec2 d = p - mix(a, b, k);',
    '    float along = -dot(d, dir);',
    '    float perp = abs(d.x * dir.y - d.y * dir.x);',
    '    if (along < -8.0 || along > 140.0 || perp > 9.0) return 0.0;',
    '    float tt = clamp(along / 140.0, 0.0, 1.0);',
    '    float w = 0.7 + 2.4 * (1.0 - tt);',
    '    float tail = exp(-perp * perp / (w * w)) * pow(1.0 - tt, 1.6) * step(-1.0, along);',
    '    float head = exp(-dot(d, d) / 12.0) + 0.5 * exp(-dot(d, d) / 80.0);',
    '    return (tail + head) * smoothstep(0.0, 0.08, k) * (1.0 - smoothstep(0.72, 1.0, k));',
    '}',
    // a face-on spiral galaxy, turning
    'vec4 galaxy(vec2 p, vec2 c, float R, float rot, float arms, vec3 core, vec3 arm) {',
    '    vec2 d = (p - c) / R;',
    '    float r = length(d);',
    '    if (r > 1.0) return vec4(0.0);',
    '    float th = atan(d.y, d.x) - rot;',
    '    float s = pow(0.5 + 0.5 * cos(arms * (th - 3.2 * log(r + 0.002))), 3.0);',
    '    float disk = exp(-r * 3.0) * (1.0 - smoothstep(0.7, 1.0, r));',
    '    float grain = 0.6 + 0.8 * vnoise(d * 9.0 + rot);',
    '    float bulge = exp(-r * r * 40.0);',
    '    float dust = step(0.985, hash(floor((p - c) * 0.5))) * exp(-r * 2.0) * 0.9;',
    '    float a = clamp(s * disk * grain * 1.4 + bulge + dust, 0.0, 1.0);',
    '    return vec4(mix(arm, core, clamp(bulge * 1.5, 0.0, 1.0)) + dust, a);',
    '}',
    // a small planet, lit from the top left
    'vec4 orb(vec2 p, vec2 c, float R, vec3 lit, vec3 dark, vec3 glow) {',
    '    vec2 d = (p - c) / R;',
    '    float r = length(d);',
    '    if (r > 1.3) return vec4(0.0);',
    '    if (r > 1.0) { float h = 1.0 - (r - 1.0) / 0.3; h = h * h * 0.6; return vec4(glow, h); }',
    '    float z = sqrt(1.0 - r * r);',
    '    float lam = clamp(dot(vec3(d.x, d.y, z), normalize(vec3(-0.62, -0.5, 0.6))), 0.0, 1.0);',
    '    float n = vnoise(d * 4.0 + 3.0) * 0.6 + vnoise(d * 9.0) * 0.4;',
    '    vec3 col = mix(dark, lit, n) * (0.06 + 0.94 * lam);',
    '    return vec4(col, clamp((1.0 - r) * R, 0.0, 1.0));',
    '}',
    'void main() {',
    '    vec2 p = v_uv * SZ;',
    '    float t = u_clock, s = u_bsmode.x;',
    '    vec3 col = picture(vec2(panx(p.x, u_cb.x), p.y), s);',
    '    float lum = dot(col, vec3(0.299, 0.587, 0.114));',
    // nebulae breathing (the bright cloud patches at the top)
    '    float b1 = 0.5 + 0.5 * sin(t * TAU / 8.4), b2 = 0.5 + 0.5 * sin(t * TAU / 11.2 + 1.7);',
    '    vec2 n1 = mix(vec2(1430.0, 55.0), vec2(1385.0, 55.0), s), n2 = mix(vec2(570.0, 70.0), vec2(600.0, 75.0), s);',
    '    float e1 = 1.0 - smoothstep(0.6, 1.0, length((p - n1) / vec2(150.0, 62.0)));',
    '    float e2 = 1.0 - smoothstep(0.6, 1.0, length((p - n2) / vec2(150.0, 75.0)));',
    '    col += col * smoothstep(0.06, 0.35, lum) * 0.75 * (e1 * b1 + e2 * b2);',
    // a planet drifting between Beerus and the rev planet
    '    vec2 dc = vec2(1150.0 + 14.0 * sin(t * TAU / 32.0), 205.0 - 7.0 * sin(t * TAU / 32.0));',
    '    vec4 dp = orb(p, dc, 30.0, mix(vec3(0.47, 0.78, 0.75), vec3(0.98, 0.59, 0.47), s), mix(vec3(0.12, 0.27, 0.35), vec3(0.43, 0.16, 0.27), s),',
    '        mix(vec3(0.47, 0.86, 0.9), vec3(1.0, 0.51, 0.78), s));',
    '    col = mix(col, dp.rgb, dp.a);',
    // two galaxies turning (one each way)
    '    vec4 g1 = galaxy(p, vec2(640.0, 92.0), 75.0, t * TAU / 60.0, 2.0, mix(vec3(1.0, 0.92, 0.82), vec3(1.0, 0.88, 0.98), s),',
    '        mix(vec3(0.43, 0.63, 1.0), vec3(0.78, 0.35, 1.0), s));',
    '    col = mix(col, g1.rgb, g1.a);',
    '    vec4 g2 = galaxy(p, vec2(1300.0, 88.0), 55.0, -t * TAU / 45.0, 3.0, mix(vec3(1.0, 0.94, 0.88), vec3(1.0, 0.92, 0.98), s),',
    '        mix(vec3(0.63, 0.55, 1.0), vec3(1.0, 0.43, 0.82), s));',
    '    col = mix(col, g2.rgb, g2.a);',
    // twinkles and shooting stars on top of the sky
    '    vec3 tint = mix(vec3(0.67, 0.84, 1.0), vec3(0.92, 0.67, 1.0), s);',
    '    col += twinkle(p, t, tint, ' + f(PAN) + ' * u_cb.x);',
    '    float sh = shoot(p, vec2(560.0, 70.0), vec2(330.0, 160.0), 7.0, 0.6, t) + shoot(p, vec2(1400.0, 75.0), vec2(1235.0, 160.0), 9.5, 3.1, t)',
    '        + shoot(p, vec2(235.0, 330.0), vec2(45.0, 420.0), 12.0, 5.9, t) + shoot(p, vec2(1250.0, 510.0), vec2(1105.0, 575.0), 8.5, 8.2, t);',
    '    col = mix(col, mix(tint, vec3(1.0), 0.5), clamp(sh, 0.0, 1.0));',
    // the Waze window opening (u_cb.x: Beerus moving aside, u_cb.y: the window growing from its middle, as hud.js cuts it)
    '    if (u_cb.x > 0.001) {',
    '        vec3 ec = mix(vec3(0.42, 0.80, 1.0), vec3(0.84, 0.42, 1.0), s);',
    '        vec2 wc = ' + v2([WIN[0] + WIN[2] / 2, WIN[1] + WIN[3] / 2]) + ';',
    '        float e = u_cb.x, fo = u_cb.y;',
    // the seed: an orb of energy gathering where the map will open while Beerus moves aside, crackling
    '        if (fo < 0.999) {',
    '            float r0 = 4.0 + 26.0 * e, dd = length(p - wc);',
    '            float arcs = pow(0.5 + 0.5 * sin(atan(p.y - wc.y, p.x - wc.x) * 7.0 + t * 9.0 + 3.0 * sin(dd * 0.08 - t * 12.0)), 8.0) * exp(-dd / (r0 * 1.8));',
    '            col += ec * (exp(-dd * dd / (r0 * r0)) * 1.2 + exp(-dd / (r0 * 2.5)) * 0.35 + arcs * 0.8) * e * (1.0 - fo);',
    '        }',
    // the rim as it grows: hot while it opens, throwing sparks, then a soft glow round the open window
    '        if (fo > 0.001) {',
    '            vec2 hs = ' + v2([WIN[2] / 2, WIN[3] / 2]) + ' * fo;',
    '            float rr = min(44.0, min(hs.x, hs.y));',
    '            vec2 q = abs(p - wc) - (hs - vec2(rr));',
    '            float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - rr;',
    '            if (d > 0.0) {',
    '                float hot = (1.0 - fo) * smoothstep(0.0, 0.15, fo);',
    '                float glow = exp(-d / 14.0) * (0.25 + 1.6 * hot) + exp(-d / 46.0) * (0.12 + 0.5 * hot);',
    '                float sp = step(0.985, hash(floor(p / 5.0) + floor(t * 24.0))) * exp(-d / (18.0 + 60.0 * hot)) * hot * 2.0;',
    '                col += ec * glow + mix(ec, vec3(1.0), 0.6) * sp;',
    '            }',
    '        }',
    '    }',
    '    gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);',
    '}',
].join('\n');

// ------------------------------------------------------------------------------------------------ Sport's fire
// over the sky in Sport only (hud.js hides it otherwise), its own small layer so the flames' loop runs only here
const AURA_FS = [
    'precision highp float;',
    'uniform sampler2D u_bstex;',
    'uniform float u_clock;', 'uniform vec4 u_bswisp[5];', 'uniform vec4 u_cb;',
    'varying vec2 v_uv;',
    COMMON,
    'const vec2 SZ = vec2(' + f(LW) + ', ' + f(LH) + ');',
    'const float TAU = 6.28318;',
    // the picture: brightness at 3/4 size, colour at 3/8, the mode's half of each atlas
    // (one R8 atlas, 1440 x 1760: brightness rows 0..989, colour rows 990..1485, the fire's masks 1486..1759)
    'vec3 picture(vec2 p, float s) {',
    '    vec2 u = clamp(p / SZ, vec2(0.002), vec2(0.998));',
    '    float y = texture2D(u_bstex, vec2(u.x, (u.y + s) * 495.0 / 1760.0)).r;',
    '    vec2 c = vec2(u.x * 0.5, (990.0 + (u.y + s) * 248.0) / 1760.0);',
    '    return ycc(y, texture2D(u_bstex, c).r, texture2D(u_bstex, c + vec2(0.5, 0.0)).r);',
    '}',
    // one flame tongue rising off the fire: foot f, its own period and start
    'vec4 flame(vec2 p, vec2 foot, float i, float t) {',
    '    float big = mod(i, 2.0) < 0.5 ? 1.0 : 0.0;',
    '    float w = mix(46.0, 60.0, big), h = mix(88.0, 112.0, big), rise = mix(36.0, 46.0, big);',
    '    float per = 0.9 + mod(i * 137.0, 500.0) / 1000.0;',
    '    float ph = fract((t + mod(i * 0.23, 1.0)) / per);',
    '    float e = 1.0 - (1.0 - ph) * (1.0 - ph);',
    '    vec2 base = foot + vec2((foot.x < 965.0 ? -10.0 : 10.0) * e, 20.0 - rise * e);',
    // the whole flame stays inside the layer (the two by the ears would reach past its top)
    '    base.y = max(base.y, ' + f(AURA[1]) + ' + h + 6.0);',
    '    vec2 q = p - base;',
    '    if (q.y > 0.0 || q.y < -h || abs(q.x) > w * 0.6) return vec4(0.0);',
    '    float tt = (q.y + h) / h;',
    '    float width = w * 0.46 * sqrt(tt) * pow(clamp((1.0 - tt) / 0.3, 0.0, 1.0), 0.6) + 1.0;',
    // it licks: the width ripples up the flame
    '    width *= 0.75 + 0.5 * vnoise(vec2(tt * 5.0 - t * 3.5, i * 3.7));',
    '    float sway = sin(tt * 4.0 + i * 1.7) * w * 0.1 * (1.0 - tt);',
    '    float dd = abs(q.x - sway) / width;',
    '    float core = exp(-dd * dd * 1.6) * clamp(tt * 2.5, 0.0, 1.0) * clamp((1.0 - tt) / 0.12, 0.0, 1.0);',
    '    float hot = exp(-dd * dd * 5.0) * clamp((tt - 0.35) * 2.0, 0.0, 1.0);',
    '    float op = ph < 0.2 ? ph / 0.2 : ph < 0.6 ? 1.0 - (ph - 0.2) * 0.5 : 0.8 * (1.0 - ph) / 0.4;',
    '    return vec4(mix(vec3(0.78, 0.32, 1.0), vec3(1.0, 0.72, 1.0), hot * 0.7), core * op);',
    '}',
    'void main() {',
    // the layer reaches PAN px left of the fire (AURA_L) so the fire goes with Beerus when he moves aside for the Waze
    // window: p is where the fire's own pixel comes from (as the sky's picture, panx), au its place in the masks
    '    vec2 pl = vec2(' + f(AURA_L[0]) + ', ' + f(AURA_L[1]) + ') + v_uv * vec2(' + f(AURA_L[2]) + ', ' + f(AURA_L[3]) + ');',
    '    vec2 p = vec2(panx(pl.x, u_cb.x), pl.y);',
    '    vec2 au = (p - vec2(' + f(AURA[0]) + ', ' + f(AURA[1]) + ')) / vec2(' + f(AURA[2]) + ', ' + f(AURA[3]) + ');',
    '    float inside = step(0.0, au.x) * step(au.x, 1.0);',
    '    float t = u_clock;',
    '    vec3 base = picture(p, 1.0);',
    '    vec3 col = base;',
    // the three masks: inner fire, outer flare, "not Beerus" (each 225 x 274 in the atlas, kept off each other's edges)
    '    vec2 mu = clamp(au, vec2(0.003), vec2(0.997)) * vec2(225.0, 274.0);',
    '    vec4 m = vec4(texture2D(u_bstex, vec2(mu.x / 1440.0, (1486.0 + mu.y) / 1760.0)).r,',
    '        texture2D(u_bstex, vec2((225.0 + mu.x) / 1440.0, (1486.0 + mu.y) / 1760.0)).r,',
    '        texture2D(u_bstex, vec2((450.0 + mu.x) / 1440.0, (1486.0 + mu.y) / 1760.0)).r, 1.0);',
    '    float beat = 0.5 - 0.5 * cos(t * TAU / 1.52);',
    // the outer flare and the inner fire, on opposite beats
    '    float kg = m.g * (0.9 - 0.85 * beat) * inside, kr = m.r * (0.2 + 0.8 * beat) * inside;',
    '    col = mix(col, vec3(0.75, 0.30, 1.0), kg);',
    '    col = mix(col, vec3(0.85, 0.40, 1.0), kr);',
    // the lightning: the picture's own saturated magenta and its pink-white cores, flickering
    '    float mx = max(base.r, max(base.g, base.b)), mn = min(base.r, min(base.g, base.b));',
    '    float sat = (mx - mn) / (mx + 0.0001);',
    '    float mag = clamp((base.r / (base.b + 0.0001) - 0.5) / 0.15, 0.0, 1.0);',
    '    float m1 = clamp((sat - 0.8) / 0.15, 0.0, 1.0) * clamp((mx - 0.45) / 0.4, 0.0, 1.0) * step(base.r * 0.95, base.b) * mag;',
    '    float m2 = clamp((base.r - 0.85) / 0.1, 0.0, 1.0) * clamp((base.b - 0.9) / 0.08, 0.0, 1.0);',
    '    float fl = 0.35 + 0.65 * clamp(abs(sin(t * 5.7)) * 0.7 + abs(sin(t * 13.1 + 1.3)) * 0.5 - 0.2, 0.0, 1.0);',
    '    vec3 hot = clamp(base * 1.25 + 0.15, 0.0, 1.0) * 0.6 + vec3(1.0, 0.75, 1.0) * 0.4;',
    '    float kc = max(m1, m2) * m.b * 0.95 * fl * inside;',
    '    col = mix(col, hot, kc);',
    // as premultiplied cover over the sky (which is this same picture): what is left of the picture is (1 - a)
    '    float a = 1.0 - (1.0 - kg) * (1.0 - kr) * (1.0 - kc);',
    '    vec4 o = vec4(max(col - base * (1.0 - a), 0.0), a);',
    // ten flames licking up off its edge
    '    for (int i = 0; i < 5; i++) {',
    '        vec4 ww = u_bswisp[i];',
    '        vec4 fa = flame(p, ww.xy, float(i * 2), t);',
    '        vec4 fb = flame(p, ww.zw, float(i * 2 + 1), t);',
    '        o = over(over(o, fa.rgb, fa.a), fb.rgb, fb.a);',
    '    }',
    '    gl_FragColor = o;',
    '}',
].join('\n');

// ------------------------------------------------------------------------------------------------ a planet
const PLANET_FS = [
    'precision highp float;',
    'uniform sampler2D u_bstex;',
    'uniform float u_clock;', 'uniform vec4 u_bsplan;', 'uniform vec4 u_bsval;', 'uniform vec4 u_bszone;', 'uniform vec4 u_bsbar;', 'uniform vec4 u_bsorb;',
    'uniform vec4 u_bslit;', 'uniform vec4 u_bstrk;', 'uniform vec4 u_bshalo;', 'uniform vec4 u_bsamb;', 'uniform vec4 u_bsred;',
    'uniform vec4 u_bsmlt;', 'uniform vec4 u_bsmdk;', 'uniform vec4 u_bsr0;', 'uniform vec4 u_bsr1;',
    'varying vec2 v_uv;',
    COMMON,
    'const float R = ' + f(PR) + ';',
    'const float TAU = 6.28318;',
    // the tilted rings: density 0..1 at d (planet radii), and whether that point is the near side
    'vec2 rings(vec2 d) {',
    '    float c = cos(-0.33), sn = sin(-0.33);',
    '    float u = d.x * c - d.y * sn, v = (d.x * sn + d.y * c) / 0.27;',
    '    float tt = (sqrt(u * u + v * v) - 1.22) / 0.64;',
    '    if (tt < 0.0 || tt > 1.0) return vec2(0.0, 0.0);',
    '    float dens = 0.25 + 0.75 * clamp(0.5 + 0.3 * sin(tt * 37.0 + 1.0) + 0.2 * sin(tt * 91.0 + 2.0) + 0.15 * sin(tt * 173.0), 0.0, 1.0);',
    '    dens *= (tt > 0.62 && tt < 0.68) ? 0.1 : 1.0;',
    '    dens *= clamp(tt / 0.06, 0.0, 1.0) * clamp((1.0 - tt) / 0.06, 0.0, 1.0);',
    '    return vec2(dens * 0.85, v < 0.0 ? 1.0 : 0.0);',
    '}',
    'vec3 ringCol(vec2 d) {',
    '    float c = cos(-0.33), sn = sin(-0.33);',
    '    float u = d.x * c - d.y * sn, v = (d.x * sn + d.y * c) / 0.27;',
    '    float tt = clamp((sqrt(u * u + v * v) - 1.22) / 0.64, 0.0, 1.0);',
    '    return mix(u_bsr0.rgb, u_bsr1.rgb, 1.0 - abs(tt * 2.0 - 1.0));',
    '}',
    // the moon: colour and coverage at p (px from the planet centre), mp its centre
    'vec4 moon(vec2 p, vec2 mp, float mr) {',
    '    vec2 d = (p - mp) / mr;',
    '    float r = length(d);',
    '    if (r > 1.0) return vec4(0.0);',
    '    float z = sqrt(1.0 - r * r);',
    '    float lam = clamp(dot(vec3(d.x, d.y, z), normalize(vec3(-0.62, -0.5, 0.6))), 0.0, 1.0);',
    '    float sh = 0.75 + 0.25 * vnoise(d * 3.0 + 7.0);',
    '    sh -= 0.3 * smoothstep(0.55, 0.85, vnoise(d * 5.0 + 1.0));',
    '    vec3 c = mix(u_bsmdk.rgb, u_bsmlt.rgb, sh) * (0.05 + 0.95 * lam);',
    '    return vec4(c, clamp((1.0 - r) * mr, 0.0, 1.0));',
    '}',
    'void main() {',
    '    vec2 p = v_uv * vec2(' + f(PW) + ', ' + f(PH) + ') - vec2(' + f(PW / 2) + ', ' + f(PH / 2) + ');',
    '    float t = u_clock;',
    '    vec2 d = p / R;',
    '    float r = length(d);',
    '    float pulse = u_bsplan.z * (0.5 + 0.5 * sin(t * TAU / 1.4));',
    '    vec4 o = vec4(0.0);',
    // halo
    '    if (r > 1.0) { float h = clamp(1.0 - (r - 1.0) / 0.22, 0.0, 1.0); o = over(o, u_bshalo.rgb, h * h * (0.7 + 0.3 * pulse)); }',
    // the rings' far side, outside the disc
    '    vec2 rg = vec2(0.0);',
    '    if (u_bsplan.y > 0.5) { rg = rings(d); if (rg.y < 0.5 && r > 1.0) o = over(o, ringCol(d) * 0.8, rg.x); }',
    // the moon (hidden behind the disc on the far half of its orbit)
    '    float th = u_bsorb.z * TAU * t / u_bsorb.w;',
    '    vec2 mp = vec2(u_bsorb.x * cos(th), -u_bsorb.y * sin(th));',
    '    vec4 mo = moon(p, mp, u_bsplan.w);',
    '    bool front = sin(th) > 0.0;',
    '    if (!front) o = over(o, mo.rgb, mo.a);',
    // the disc
    '    if (r < 1.0) {',
    '        float i = u_bsplan.x;',
    '        vec2 q = d * 0.5 + 0.5;',
    // one R8 atlas, 832 x 1248: brightness (four 416 discs, rows 0..831), colour (Cb row, Cr row of 208 discs, 832..1247)
    '        vec2 ty = (vec2(mod(i, 2.0), floor(i / 2.0)) * 416.0 + clamp(q, 0.002, 0.998) * 416.0) / vec2(832.0, 1248.0);',
    '        vec2 tc = (vec2(i * 208.0, 832.0) + clamp(q, 0.004, 0.996) * 208.0) / vec2(832.0, 1248.0);',
    '        vec3 c = ycc(texture2D(u_bstex, ty).r, texture2D(u_bstex, tc).r, texture2D(u_bstex, tc + vec2(0.0, 208.0 / 1248.0)).r);',
    '        c *= 1.0 + 0.35 * pulse;',
    '        o = over(o, c, clamp((1.0 - r) * R, 0.0, 1.0));',
    '    }',
    // the rings' near side, over the disc (faint there, so the numbers read)
    '    if (u_bsplan.y > 0.5 && rg.y > 0.5) o = over(o, ringCol(d), rg.x * (r < 1.0 ? 0.42 : 1.0));',
    '    if (front) o = over(o, mo.rgb, mo.a);',
    // the gauge ring: segments from 7:30 round to 4:30, lit up to the value
    '    float ang = atan(p.x, -p.y);',
    '    float fr = (ang + 2.35619) / 4.71239;',
    '    float pr = length(p);',
    '    float band = 1.0 - smoothstep(' + f(RING.w / 2 - 0.8) + ', ' + f(RING.w / 2 + 0.8) + ', abs(pr - ' + f(RING.r) + '));',
    '    if (fr >= 0.0 && fr <= 1.0) {',
    '        float segL = 4.71239 * ' + f(RING.r) + ' / ' + f(RING.segs) + ';',
    '        float sp = fr * 4.71239 * ' + f(RING.r) + ';',
    '        float idx = floor(sp / segL);',
    '        float inSeg = smoothstep(0.0, 1.0, sp - idx * segL) * (1.0 - smoothstep(segL - ' + f(RING.gap) + ' - 1.0, segL - ' + f(RING.gap) + ', sp - idx * segL));',
    '        float mid = (idx + 0.5) / ' + f(RING.segs) + ';',
    '        float lit = step(mid, u_bsval.x);',
    '        vec3 lc = u_bslit.rgb;',
    '        if (u_bszone.x > 0.0 && mid >= u_bszone.x) lc = u_bsamb.rgb;',
    '        if (u_bszone.y > 0.0 && mid >= u_bszone.y) lc = u_bsred.rgb;',
    '        float glow = lit * exp(-pow(max(0.0, abs(pr - ' + f(RING.r) + ') - ' + f(RING.w / 2) + ') / 7.0, 2.0)) * 0.55 * inSeg;',
    '        o = over(o, lc, glow * (1.0 - band));',
    '        o = over(o, mix(u_bstrk.rgb, lc, lit), band * inSeg);',
    // the redline mark: a thin red arc just outside
    '        if (u_bszone.z > 0.0 && fr >= u_bszone.z) o = over(o, u_bsred.rgb, 1.0 - smoothstep(1.2, 2.4, abs(pr - ' + f(RING.r + RING.w / 2 + 5) + ')));',
    '    }',
    // the fuel / oil bar
    '    vec2 bq = p - vec2(' + f(BAR[0]) + ', ' + f(BAR[1]) + ');',
    '    if (bq.x >= 0.0 && bq.x <= ' + f(BAR[2]) + ' && bq.y >= 0.0 && bq.y <= ' + f(BAR[3]) + ') {',
    '        float slot = (' + f(BAR[2]) + ' + 3.0) / 10.0;',
    '        float k = floor(bq.x / slot);',
    '        float m = step(bq.x - k * slot, slot - 3.0);',
    '        float mid = (k + 0.5) / 10.0;',
    '        float lit = step(mid, u_bsval.y + 0.0001);',
    '        vec3 bc = (mid >= u_bsbar.x && mid <= u_bsbar.y) ? u_bsred.rgb : u_bslit.rgb;',
    '        if (u_bsval.z > 0.5) bc = u_bsred.rgb;',
    '        float rr = 3.0;',
    '        vec2 cq = clamp(bq, vec2(rr), vec2(' + f(BAR[2]) + ' - rr, ' + f(BAR[3]) + ' - rr));',
    '        float edge = 1.0 - smoothstep(rr - 1.0, rr, length(bq - cq));',
    '        o = over(o, mix(u_bstrk.rgb, bc, lit), m * edge);',
    '    }',
    '    gl_FragColor = o;',
    '}',
].join('\n');

// ------------------------------------------------------------------------------------------------ simpler versions
// The car's cluster-render refused the full shaders above with "effect did not compile" (Dec 3 2026) although the bench and
// ANGLE compile them. hud.js then steps a refused layer down through these, each simpler and closer to the shaders that run
// on the car, until one compiles, and says on the status line which level each layer runs at and the car's own message.
//   1: the sky without galaxies, twinkles, shooting stars or the drifting planet; the planets without moons or rings;
//      the fire without its flames.   2: the bare pictures and the gauge ring, mediump.   3: no texture at all.
const YCC = 'vec3 ycc(float y, float cb, float cr) { return clamp(vec3(y + 1.402 * (cr - 0.5), y - 0.344136 * (cb - 0.5) - 0.714136 * (cr - 0.5), y + 1.772 * (cb - 0.5)), 0.0, 1.0); }';
function skyAt(level) {
    if (!level) return SKY_FS;
    if (level >= 3) return [
        'precision mediump float;', 'uniform vec4 u_bsmode;', 'varying vec2 v_uv;',
        'void main() {',
        '    vec3 top = mix(vec3(0.02, 0.04, 0.10), vec3(0.07, 0.02, 0.12), u_bsmode.x);',
        '    vec3 low = mix(vec3(0.05, 0.12, 0.30), vec3(0.25, 0.06, 0.35), u_bsmode.x);',
        '    gl_FragColor = vec4(mix(top, low, v_uv.y * v_uv.y), 1.0);',
        '}'].join('\n');
    return [
        level >= 2 ? 'precision mediump float;' : 'precision highp float;',
        'uniform sampler2D u_bstex;', 'uniform float u_clock;', 'uniform vec4 u_bsmode;', 'uniform vec4 u_cb;', 'varying vec2 v_uv;',
        YCC, PANX,
        'void main() {',
        '    vec2 u = clamp(vec2(panx(v_uv.x * ' + f(LW) + ', u_cb.x) / ' + f(LW) + ', v_uv.y), vec2(0.002), vec2(0.998));',
        '    float s = u_bsmode.x;',
        '    float y = texture2D(u_bstex, vec2(u.x, (u.y + s) * 495.0 / 1760.0)).r;',
        '    vec2 c = vec2(u.x * 0.5, (990.0 + (u.y + s) * 248.0) / 1760.0);',
        '    vec3 col = ycc(y, texture2D(u_bstex, c).r, texture2D(u_bstex, c + vec2(0.5, 0.0)).r);',
    ].concat(level >= 2 ? [] : [
        '    vec2 p = v_uv * vec2(' + f(LW) + ', ' + f(LH) + ');',
        '    float t = u_clock;',
        '    float lum = dot(col, vec3(0.299, 0.587, 0.114));',
        '    float b1 = 0.5 + 0.5 * sin(t * 0.748), b2 = 0.5 + 0.5 * sin(t * 0.561 + 1.7);',
        '    vec2 n1 = mix(vec2(1430.0, 55.0), vec2(1385.0, 55.0), s), n2 = mix(vec2(570.0, 70.0), vec2(600.0, 75.0), s);',
        '    float e1 = 1.0 - smoothstep(0.6, 1.0, length((p - n1) / vec2(150.0, 62.0)));',
        '    float e2 = 1.0 - smoothstep(0.6, 1.0, length((p - n2) / vec2(150.0, 75.0)));',
        '    col += col * smoothstep(0.06, 0.35, lum) * 0.75 * (e1 * b1 + e2 * b2);',
    ]).concat(['    gl_FragColor = vec4(col, 1.0);', '}']).join('\n');
}
function auraAt(level) {
    if (!level) return AURA_FS;
    if (level >= 2) return null;             // no fire
    return [
        'precision highp float;', 'uniform sampler2D u_bstex;', 'uniform float u_clock;', 'uniform vec4 u_cb;', 'varying vec2 v_uv;', PANX,
        'void main() {',
        '    float px = panx(' + f(AURA_L[0]) + ' + v_uv.x * ' + f(AURA_L[2]) + ', u_cb.x);',
        '    vec2 au = vec2((px - ' + f(AURA[0]) + ') / ' + f(AURA[2]) + ', v_uv.y);',
        '    if (au.x < 0.0 || au.x > 1.0) { gl_FragColor = vec4(0.0); return; }',
        '    vec2 mu = clamp(au, vec2(0.003), vec2(0.997)) * vec2(225.0, 274.0);',
        '    float g = texture2D(u_bstex, vec2(mu.x / 1440.0, (1486.0 + mu.y) / 1760.0)).r;',
        '    float fl = texture2D(u_bstex, vec2((225.0 + mu.x) / 1440.0, (1486.0 + mu.y) / 1760.0)).r;',
        '    float beat = 0.5 - 0.5 * cos(u_clock * 4.1338);',
        '    float kg = fl * (0.9 - 0.85 * beat), kr = g * (0.2 + 0.8 * beat);',
        '    vec3 c = mix(vec3(0.75, 0.30, 1.0), vec3(0.85, 0.40, 1.0), kr / max(0.001, kg + kr));',
        '    float a = 1.0 - (1.0 - kg) * (1.0 - kr);',
        '    gl_FragColor = vec4(c * a, a);',
        '}'].join('\n');
}
function planetAt(level) {
    if (!level) return PLANET_FS;
    const head = [level >= 2 ? 'precision mediump float;' : 'precision highp float;'];
    if (level < 3) head.push('uniform sampler2D u_bstex;');
    head.push('uniform float u_clock;', 'uniform vec4 u_bsplan;', 'uniform vec4 u_bsval;', 'uniform vec4 u_bszone;', 'uniform vec4 u_bsbar;',
        'uniform vec4 u_bslit;', 'uniform vec4 u_bstrk;', 'uniform vec4 u_bshalo;', 'uniform vec4 u_bsamb;', 'uniform vec4 u_bsred;', 'varying vec2 v_uv;');
    const disc = level < 3 ? [
        '        vec2 q = d * 0.5 + 0.5;',
        '        float i = u_bsplan.x;',
        '        vec2 ty = (vec2(mod(i, 2.0), floor(i / 2.0)) * 416.0 + clamp(q, 0.002, 0.998) * 416.0) / vec2(832.0, 1248.0);',
        '        vec2 tc = (vec2(i * 208.0, 832.0) + clamp(q, 0.004, 0.996) * 208.0) / vec2(832.0, 1248.0);',
        '        vec3 c = ycc(texture2D(u_bstex, ty).r, texture2D(u_bstex, tc).r, texture2D(u_bstex, tc + vec2(0.0, 208.0 / 1248.0)).r);',
    ] : [
        '        float z = sqrt(max(0.0, 1.0 - r * r));',
        '        float lam = clamp(dot(vec3(d, z), vec3(-0.6, -0.5, 0.62)), 0.0, 1.0);',
        '        vec3 c = u_bshalo.rgb * (0.08 + 0.55 * lam);',
    ];
    return head.concat(level < 3 ? [YCC] : []).concat([
        'void main() {',
        '    vec2 p = v_uv * vec2(' + f(PW) + ', ' + f(PH) + ') - vec2(' + f(PW / 2) + ', ' + f(PH / 2) + ');',
        '    vec2 d = p / ' + f(PR) + ';',
        '    float r = length(d);',
        '    vec4 o = vec4(0.0);',
        '    if (r > 1.0) { float h = clamp(1.0 - (r - 1.0) / 0.22, 0.0, 1.0); h = h * h * 0.7; o = vec4(u_bshalo.rgb * h, h); }',
        '    if (r < 1.0) {',
    ]).concat(disc).concat([
        '        float k = clamp((1.0 - r) * ' + f(PR) + ', 0.0, 1.0);',
        '        o = vec4(c * k, k) + o * (1.0 - k);',
        '    }',
        '    float fr = (atan(p.x, -p.y) + 2.35619) / 4.71239;',
        '    float pr = length(p);',
        '    float band = 1.0 - smoothstep(' + f(RING.w / 2 - 0.8) + ', ' + f(RING.w / 2 + 0.8) + ', abs(pr - ' + f(RING.r) + '));',
        '    if (fr >= 0.0 && fr <= 1.0 && band > 0.0) {',
        '        float segL = 4.71239 * ' + f(RING.r) + ' / ' + f(RING.segs) + ';',
        '        float sp = fr * 4.71239 * ' + f(RING.r) + ';',
        '        float idx = floor(sp / segL);',
        '        float inSeg = step(sp - idx * segL, segL - ' + f(RING.gap) + ');',
        '        float mid = (idx + 0.5) / ' + f(RING.segs) + ';',
        '        vec3 lc = u_bslit.rgb;',
        '        if (u_bszone.x > 0.0 && mid >= u_bszone.x) lc = u_bsamb.rgb;',
        '        if (u_bszone.y > 0.0 && mid >= u_bszone.y) lc = u_bsred.rgb;',
        '        vec3 cc = mix(u_bstrk.rgb, lc, step(mid, u_bsval.x));',
        '        float k = band * inSeg;',
        '        o = vec4(cc * k, k) + o * (1.0 - k);',
        '    }',
        '    vec2 bq = p - vec2(' + f(BAR[0]) + ', ' + f(BAR[1]) + ');',
        '    if (bq.x >= 0.0 && bq.x <= ' + f(BAR[2]) + ' && bq.y >= 0.0 && bq.y <= ' + f(BAR[3]) + ') {',
        '        float slot = (' + f(BAR[2]) + ' + 3.0) / 10.0;',
        '        float kk = floor(bq.x / slot);',
        '        float m = step(bq.x - kk * slot, slot - 3.0);',
        '        float mid2 = (kk + 0.5) / 10.0;',
        '        vec3 bc = u_bslit.rgb;',
        '        if (mid2 >= u_bsbar.x && mid2 <= u_bsbar.y) bc = u_bsred.rgb;',
        '        if (u_bsval.z > 0.5) bc = u_bsred.rgb;',
        '        vec3 cc2 = mix(u_bstrk.rgb, bc, step(mid2, u_bsval.y + 0.0001));',
        '        o = vec4(cc2 * m, m) + o * (1.0 - m);',
        '    }',
        '    gl_FragColor = o;',
        '}']).join('\n');
}
const LEVELS = { bssky: [skyAt, 3], bsaura: [auraAt, 2], bsplanet: [planetAt, 3] };
/** The shader of a Beerus Space layer at a level (0 = full), null for none (the fire past its last level). */
function shaderAt(type, level) { const e = LEVELS[type]; return e ? e[0](Math.min(level || 0, e[1])) : null; }
const MAX_LEVEL = { bssky: 3, bsaura: 2, bsplanet: 3 };

module.exports = { bssky: SKY_FS, bsaura: AURA_FS, bsplanet: PLANET_FS, shaderAt, MAX_LEVEL, art, artSize, palette, COLORS, layout: { LW, LH, PLANET, PW, PH, PR, RING, BAR, AURA, AURA_L, WISPS, ORBIT, PAN, WIN } };
