'use strict';
/**
 * SpiderMan cluster theme (Dec 9 2026): the owner's sunset-city picture with a swinging man in the middle, carried out to
 * the whole panel, with four skyscrapers painted in as the gauges. Ported from the owner's idv7lol theme "Swing Man".
 * Comfort / Eco Pro show the city at sunset; Sport the same city at night: the moon where the sun was, stars, lit windows
 * (some flash on and off) and the man lit by the moon. Two kinds of effect layer (GLSL ES 1.00), plus the City theme's
 * window columns (citywin, shared/citydash.js) for the gauges:
 *
 *   spidersky  the whole panel above the bottom strip (1920 x 660): the picture by day (brightness + half-size colour,
 *              hud/art/spider-sky, tools/bake_spider_art.py) with the man and his webs lifted off; in Sport graded to
 *              moonlit night, with the moon, the stars and the windows from the atlas's light map; red aircraft lights
 *              blink on the rooftops in every mode. The Waze window (BC button): the man shoots a web line to the middle,
 *              a web spreads there and the window opens in it.
 *   spiderfig  the man and his two web lines, over the sky: he sways from his shooting hand and bobs; the web lines ripple
 *              in the wind, faster with the speed. At night he is moonlit (a cool rim from the moon below him and a
 *              soft pulsing glow) and the webs glow pale blue. He steps out of the way while the Waze window is open.
 *
 * The numbers and words are text widgets in a font traced from the owner's font sheet (hud/fonts/sp_*), placed by
 * tools/gen_spider_cluster.js from the geometry below. Motion follows u_clock (seconds, the Mario ghosts' clock); speed and
 * mode only blend between fixed rates (as Batman's cape), so nothing jumps.
 *
 * One sampler a layer (u_ctex), two R8 atlases. spidersky's (hud/art/spider-sky, 1920 x AT_H): rows 0..659 the day
 * picture's brightness, 660..989 its colour (Cb | Cr, half size), 990..1649 the night lights (1..127 a window id,
 * 128..255 a star). spiderfig's (hud/art/spider-fig, 1920 x FIG_H): the man's brightness, alpha and short web's alpha
 * (370 x 180 each), his Cb, Cr and glow (half size), the long web's alpha (422 x 276, at x 1480) and its glow (a quarter,
 * under the man). Two atlases, not one, so each layer can sit on its own connection (an asset is per connection).
 * spidersky uniforms: u_ctex, u_clock, u_cm (sport 0..1, speed 0..1, revs 0..1, 0), u_cb (the web shot 0..1, the window 0..1, 0, 0)
 * spiderfig: the same.
 */

const LW = 1920, LH = 660;
const AT_H = 1650, LROW = 990, FIG_H = 276;               // the two atlases' heights (tools/bake_spider_art.py)
const R0 = 0;                                             // the moving parts' rows in their own atlas
const MAN = [840, 150, 370, 180];                         // the man's box on the panel (and in the atlas)
const HAND = [173.5, 44.4];                               // his shooting hand in that box: he sways about it
const WEB = [580, 352, 422, 276];                         // the long web line's box (atlas x 1480)
const FIG = [580, 150, 630, 478];                         // the spiderfig layer: both boxes
const BUILDING_C = 593;                                   // the long web goes behind building C left of this
const MOON = [971.33, 347.66, 27];                        // where the sun is in the picture
const BEACONS = [[190, 150], [1808, 150], [418, 290], [550, 290]];
// the Waze window (the layout's mapWin) and its middle, where the web goes
const MAP_RECT = [596, 190, 660, 420], MAP_MID = [926, 400];
// the skyscrapers' window columns, sign panels and plaques (panel px; tools/spider_art/panel.py paints them)
const WIN = {
    speed: { x: 99, y: 340, w: 182, h: 280, cols: 3, colGap: 22, segs: 16, gap: 5 },
    rpm: { x: 1730, y: 340, w: 156, h: 280, cols: 3, colGap: 18, segs: 16, gap: 5 },
    fuel: { x: 430, y: 460, w: 114, h: 160, cols: 2, colGap: 26, segs: 10, gap: 5 },
    oil: { x: 1298, y: 406, w: 92, h: 214, cols: 2, colGap: 16, segs: 10, gap: 5 },
};
const PANEL = { speed: [98, 252, 282, 322], rpm: [1726, 252, 1892, 322], fuel: [414, 414, 556, 446], oil: [1268, 358, 1400, 392],
    gear: [420, 296, 548, 372] };

const { FLIP } = require('./citydash');
const f = (n) => (+n).toFixed(4);
const TEX = 'float tx(vec2 px) { return texture2D(u_ctex, px / vec2(' + f(LW) + ', ' + f(AT_H) + ')).r; }';
const TEX_FIG = 'float tx(vec2 px) { return texture2D(u_ctex, px / vec2(' + f(LW) + ', ' + f(FIG_H) + ')).r; }';
const YCC = 'vec3 ycc(float y, float cb, float cr) { cb -= 0.5; cr -= 0.5; return vec3(y + 1.402 * cr, y - 0.344136 * cb - 0.714136 * cr, y + 1.772 * cb); }';
const HASH = 'float hs(float v) { return fract(sin(v * 12.9898) * 43758.5453); }';

const SKY_FS = [
    'precision highp float;',
    'uniform sampler2D u_ctex;', 'uniform float u_clock;', 'uniform vec4 u_cm;', 'uniform vec4 u_cb;',
    'varying vec2 v_uv;',
    TEX, YCC, HASH, FLIP,
    'void main() {',
    '    vec2 p = v_uv * vec2(' + f(LW) + ', ' + f(LH) + ');',
    '    float t = u_clock, sport = u_cm.x;',
    '    vec2 h = clamp(p * 0.5, vec2(0.5), vec2(959.5, 329.5));',
    '    vec3 day = ycc(tx(p), tx(vec2(h.x, 660.0 + h.y)), tx(vec2(960.0 + h.x, 660.0 + h.y)));',
    '    vec3 col = day;',
    '    if (sport > 0.004) {',
    // night: the day's brightness through a moonlit blue ramp, a little of its own colour kept, darker towards the top
    '        float l = dot(day, vec3(0.30, 0.55, 0.15));',
    '        vec3 g = mix(vec3(0.0235, 0.0314, 0.0863), vec3(0.0863, 0.1098, 0.2431), clamp(l / 0.35, 0.0, 1.0));',
    '        g = mix(g, vec3(0.2118, 0.2667, 0.4784), clamp((l - 0.35) / 0.30, 0.0, 1.0));',
    '        g = mix(g, vec3(0.4392, 0.5176, 0.7451), clamp((l - 0.65) / 0.20, 0.0, 1.0));',
    '        g = mix(g, vec3(0.7843, 0.8392, 0.9608), clamp((l - 0.85) / 0.15, 0.0, 1.0));',
    '        vec3 n = g * 0.86 + day * vec3(0.077, 0.084, 0.126);',
    '        n = mix(n, vec3(0.039, 0.047, 0.133), 0.35 * clamp(1.0 - p.y / 380.0, 0.0, 1.0));',
    // the moon where the sun was: its glow, its disc and a few craters
    '        vec2 mq = p - vec2(' + f(MOON[0]) + ', ' + f(MOON[1]) + ');',
    '        float d2 = dot(mq, mq);',
    '        n += exp(-d2 / 18050.0) * vec3(0.140, 0.172, 0.215) + exp(-d2 / 1800.0) * vec3(0.188, 0.212, 0.235);',
    '        float disc = clamp(' + f(MOON[2] + 0.8) + ' - sqrt(d2), 0.0, 1.0);',
    '        if (disc > 0.0) {',
    '            float cr = 0.0;',
    '            cr += clamp(7.8 - length(mq - vec2(-8.0, -6.0)), 0.0, 1.0) * 0.071;',
    '            cr += clamp(5.8 - length(mq - vec2(9.0, 4.0)), 0.0, 1.0) * 0.055;',
    '            cr += clamp(4.8 - length(mq - vec2(-2.0, 12.0)), 0.0, 1.0) * 0.047;',
    '            cr += clamp(3.8 - length(mq - vec2(12.0, -10.0)), 0.0, 1.0) * 0.039;',
    '            n = mix(n, vec3(0.925, 0.941, 0.980) - cr, disc);',
    '        }',
    // the light map: windows 1..63 lit or dark for the night (by their id), 64..127 one window each that switches now and
    // then (Batman's rhythm, citydash FLIP: about five every 10 s, two or three in between); stars (twinkling a little)
    '        float v = floor(tx(vec2(p.x, ' + f(LROW) + ' + p.y)) * 255.0 + 0.5);',
    '        if (v > 0.5 && v < 127.5) {',
    '            float on = step(hs(v), 0.45);',
    '            if (v > 63.5) on = mod(step(hs(v), 0.5) + flipLight(v, t, 64.0), 2.0);',
    '            float k = floor(hs(v * 3.1) * 4.0);',
    '            vec3 wc = k < 0.5 ? vec3(1.0, 0.839, 0.471) : k < 1.5 ? vec3(1.0, 0.769, 0.376) : k < 2.5 ? vec3(1.0, 0.902, 0.627) : vec3(0.745, 0.863, 1.0);',
    '            n = mix(n, wc * (0.55 + 0.45 * hs(v * 7.7)), on);',
    '        } else if (v > 127.5) {',
    '            float b = (v - 128.0) / 127.0 * (0.75 + 0.25 * sin(t * 2.3 + p.x * 0.37));',
    '            n = max(n, vec3(b, b, b * 1.05));',
    '        }',
    '        col = mix(day, n, sport);',
    '    }',
    // red aircraft lights on the towers and the gear sign: on for half a second every 1.5 s (brighter at night)
    '    float bk = step(fract(t / 1.5), 0.33);',
    '    float bl = 0.0;',
].concat(BEACONS.map((b, i) => '    { vec2 bq = p - vec2(' + f(b[0]) + ', ' + f(b[1]) + '); float d = dot(bq, bq); bl += exp(-d / 6.0) + exp(-d / 90.0) * 0.55; }'), [
    '    col = mix(col, vec3(1.0, 0.22, 0.18), clamp(bl * bk * mix(0.7, 1.0, sport), 0.0, 1.0));',
    // the Waze window opening (u_cb.x 0..1, then the window grows: u_cb.y): a web line shoots from the man's hand to the
    // middle, a web spreads there (spokes and rings) and the window opens in it; closing plays it backwards
    '    if (u_cb.x > 0.001) {',
    '        vec2 S = vec2(' + f(MAN[0] + HAND[0]) + ', ' + f(MAN[1] + HAND[1]) + '), Cm = vec2(' + f(MAP_MID[0]) + ', ' + f(MAP_MID[1]) + ');',
    '        vec2 wv = mix(S, Cm, min(1.0, u_cb.x * 1.4)) - S;',
    '        float L2 = max(dot(wv, wv), 1.0), bu = dot(p - S, wv) / L2, bt = clamp(bu, 0.0, 1.0);',
    '        float line = exp(-pow(length(p - S - bt * wv) / 1.6, 2.0)) * step(0.0, bu);',
    '        vec2 wq = p - Cm;',
    '        float r = length(wq), R = (30.0 + 230.0 * u_cb.x) * smoothstep(0.6, 1.0, u_cb.x);',
    '        float ang = atan(wq.y, wq.x);',
    '        float spoke = exp(-pow(abs(fract(ang * 1.27324 + 0.5) - 0.5) * r * 0.785 / 1.4, 2.0));',
    '        float ring = exp(-pow(abs(fract(r / 34.0 + 0.5) - 0.5) * 34.0 / 1.3, 2.0));',
    '        float web = max(spoke, ring) * step(r, R) * smoothstep(R, R * 0.7, r) * (1.0 - u_cb.y);',
    '        float a = clamp(line * 0.95 + web * 0.8, 0.0, 0.95) * min(1.0, u_cb.x * 4.0);',
    '        col = mix(col, mix(vec3(1.0), vec3(0.84, 0.90, 1.0), sport), a);',
    '    }',
    '    gl_FragColor = vec4(col, 1.0);',
    '}',
]).join('\n');

const FIG_FS = [
    'precision highp float;',
    'uniform sampler2D u_ctex;', 'uniform float u_clock;', 'uniform vec4 u_cm;', 'uniform vec4 u_cb;',
    'varying vec2 v_uv;',
    TEX_FIG, YCC,
    // the long web's ripple at q (its box px) at phase ph: up and down along it, a little sideways
    'vec2 ripple(vec2 q, float ph) {',
    '    float amp = 2.0 + 3.5 * clamp((q.x - 60.0) / 200.0, 0.0, 1.0);',
    '    return vec2(2.0 * sin(q.y * 0.05712 - ph + 1.0), amp * sin(q.x * 0.04189 + q.y * 0.01496 - ph) + 1.2 * sin(q.x * 0.13368 - 2.0 * ph));',
    '}',
    // the short web from his hand: it follows the hand's bob near the hand and flaps in the wind towards its end
    'float flap(float x, float ph) {',
    '    float k = clamp((x - ' + f(HAND[0]) + ') / 150.0, 0.0, 1.0);',
    '    return k * (3.5 * sin(x * 0.06981 - 2.0 * ph) + 1.5 * sin(x * 0.16982 - 3.0 * ph));',
    '}',
    'void main() {',
    '    vec2 p = v_uv * vec2(' + f(FIG[2]) + ', ' + f(FIG[3]) + ') + vec2(' + f(FIG[0]) + ', ' + f(FIG[1]) + ');',
    '    float t = u_clock, sport = u_cm.x, wind = u_cm.y;',
    '    vec4 o = vec4(0.0);',
    '    vec3 webc = mix(vec3(1.0), vec3(0.80, 0.87, 1.0), sport);',
    // the long web line
    '    vec2 q = p - vec2(' + f(WEB[0]) + ', ' + f(WEB[1]) + ');',
    '    if (q.x > 0.0 && q.y > 0.0 && q.x < ' + f(WEB[2]) + ' && q.y < ' + f(WEB[3]) + ' && p.x > ' + f(BUILDING_C) + ') {',
    '        vec2 s = q - mix(ripple(q, t * 4.76), ripple(q, t * 12.4), wind);',
    '        s = clamp(s, vec2(0.5), vec2(' + f(WEB[2] - 0.5) + ', ' + f(WEB[3] - 0.5) + '));',
    '        float a = tx(vec2(1480.0, ' + f(R0) + ') + s);',
    '        float g = tx(vec2(0.0, ' + f(R0 + MAN[3]) + ') + clamp(s * 0.25, vec2(0.5), vec2(' + f(WEB[2] / 4 - 0.5) + ', ' + f(WEB[3] / 4 - 0.5) + '))) * 0.8 * sport;',
    '        float A = max(a, g);',
    '        o = vec4(mix(vec3(0.55, 0.72, 1.0), webc, a / max(A, 0.001)), A);',
    '    }',
    // the man (and the short web from his hand, behind him)
    '    vec2 m = p - vec2(' + f(MAN[0]) + ', ' + f(MAN[1]) + ');',
    '    if (m.x > 0.0 && m.y > 0.0 && m.x < ' + f(MAN[2]) + ' && m.y < ' + f(MAN[3]) + ') {',
    '        float th = t * 3.4148;',                           // a sway every 1.84 s
    '        float ang = 0.0698 * sin(th), bob = 3.0 * cos(th);',
    '        vec2 hd = vec2(' + f(HAND[0]) + ', ' + f(HAND[1]) + ');',
    '        vec2 d = m - vec2(0.0, bob) - hd;',
    '        float ca = cos(ang), sa = sin(ang);',
    '        vec2 s = vec2(ca * d.x + sa * d.y, -sa * d.x + ca * d.y) + hd;',
    '        float ins = step(0.5, s.x) * step(0.5, s.y) * step(s.x, ' + f(MAN[2] - 0.5) + ') * step(s.y, ' + f(MAN[3] - 0.5) + ');',
    '        s = clamp(s, vec2(0.5), vec2(' + f(MAN[2] - 0.5) + ', ' + f(MAN[3] - 0.5) + '));',
    '        vec2 sh = clamp(s * 0.5, vec2(0.5), vec2(' + f(MAN[2] / 2 - 0.5) + ', ' + f(MAN[3] / 2 - 0.5) + '));',
    '        float fa = tx(vec2(' + f(MAN[2]) + ', ' + f(R0) + ') + s) * ins;',
    '        vec3 fc = ycc(tx(vec2(0.0, ' + f(R0) + ') + s), tx(vec2(' + f(MAN[2] * 3) + ', ' + f(R0) + ') + sh), tx(vec2(' + f(MAN[2] * 3.5) + ', ' + f(R0) + ') + sh));',
    // at night: moonlit (cool, a rim of light on the edges facing the moon below him) with a soft glow that pulses
    '        if (sport > 0.004) {',
    '            float rim = clamp(fa - tx(vec2(' + f(MAN[2]) + ', ' + f(R0) + ') + clamp(s + vec2(0.0, 3.0), vec2(0.5), vec2(' + f(MAN[2] - 0.5) + ', ' + f(MAN[3] - 0.5) + '))), 0.0, 1.0);',
    '            vec3 nc = fc * vec3(0.70, 0.78, 1.0) + 0.06;',
    '            nc = mix(nc, vec3(0.82, 0.90, 1.0), rim * 0.75);',
    '            fc = mix(fc, nc, sport);',
    '        }',
    '        float wy = m.y - mix(bob, 0.0, clamp((m.x - ' + f(HAND[0]) + ') / 150.0, 0.0, 1.0)) - mix(flap(m.x, th), flap(m.x, t * 8.0), wind);',
    '        float wa = tx(vec2(' + f(MAN[2] * 2) + ', ' + f(R0) + ') + clamp(vec2(m.x, wy), vec2(0.5), vec2(' + f(MAN[2] - 0.5) + ', ' + f(MAN[3] - 0.5) + ')));',
    '        float gl = tx(vec2(' + f(MAN[2] * 3) + ', ' + f(R0 + MAN[3] / 2) + ') + sh) * ins * sport * (0.84 + 0.24 * sin(th)) * 0.7;',
    '        vec4 under = vec4(0.66, 0.80, 1.0, gl);',
    '        float wa2 = max(wa, wa * 0.0);',
    '        vec4 w = vec4(webc, wa2);',
    // premultiplied stack, straight alpha out: the glow, the short web, the man
    '        vec3 pc = o.rgb * o.a; float pa = o.a;',
    '        pc = under.rgb * under.a + pc * (1.0 - under.a); pa = under.a + pa * (1.0 - under.a);',
    '        pc = w.rgb * w.a + pc * (1.0 - w.a); pa = w.a + pa * (1.0 - w.a);',
    '        pc = fc * fa + pc * (1.0 - fa); pa = fa + pa * (1.0 - fa);',
    '        o = vec4(pc / max(pa, 0.001), pa);',
    '    }',
    // he steps out of the way while the Waze window opens (it opens where he swings)
    '    o.a *= 1.0 - smoothstep(0.0, 0.35, u_cb.y);',
    '    gl_FragColor = o;',
    '}',
].join('\n');

module.exports = { spidersky: SKY_FS, spiderfig: FIG_FS, layout: { LW, LH, MAN, HAND, WEB, FIG, MOON, BEACONS, WIN, PANEL, MAP_RECT, MAP_MID } };
