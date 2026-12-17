'use strict';
/**
 * Attack on Titan cluster theme (Dec 17 2026), from the owner's two pictures (art-src/aot, tools/bake_aot_art.py): "i want
 * to use these and make a new cluster ... i want it to fit the theme and look amazing on the cluster"; "one is comfort one
 * is for sport+ maybe add more destruction for sport+ maybe another giant maybe one through the wall keep it on track with
 * the show".
 *
 *   Comfort (and Sport, hotter): Levi on the battlements at sunset, the Attack Titan over the wall. The speed carved on the
 *   wall's face; the revs as the wall's signal fires, lit one by one along its top from the left (the last three red); the
 *   gear, the drive mode, the revs, fuel and oil along the bottom left, on the stone and his gear. His cloak and the Survey
 *   Corps flag flap, the clouds drift, the smoke over the town rises, the Titan's hair streams and its eye glows green, a
 *   glint runs down his blade, embers rise; Sport: a hotter sunset, more embers, the town's fires lit.
 *   Sport Plus: Eren on the wall, the Colossal Titan behind it, and the wall falling: a breach kicked through it beside the
 *   Colossal with a titan coming through (a plain silhouette, rim-lit by the sunset), dust rolling out at its foot,
 *   boulders hurled over the wall one after another smashing into the town, fires in the streets, the Colossal's steam
 *   billowing and its heat pulsing. The same numbers in the same places.
 *   Into Sport Plus: the titan shift, a lightning bolt in a wall of steam rolling across from Eren; out of it Levi's blades,
 *   a slanting cut with two more behind it, sweeping across; the other picture and its numbers come in behind
 *   (hud.js _g5Wipe: the Gear 5 machinery, u_g5).
 *
 * aotsky: the whole panel above the bottom strip (1920 x 660), one R8 atlas (hud/art/aot-sky, packed as g5-sky).
 * Uniforms: u_ctex, u_clock (s), u_cm (Sport 0..1, speed 0..1, revs 0..1, 0), u_cb (the Waze window: 0..1 the swirl, 0..1
 * the window), u_nv (speed 0..1 of 160 mph, revs 0..1 of the redline, fuel 0..1, oil 0..1), u_g5 (the picture shown 0
 * Comfort / 1 Sport Plus, the sweep's front x (below -9000 none), the picture it brings, 0).
 * Motions are t * a constant. No loops. Texture reads: the codes and one picture point, and the breach's sky; none in a loop.
 */
const f = (v) => (Number.isInteger(v) ? v.toFixed(1) : String(v));
const v2 = (a) => 'vec2(' + f(a[0]) + ', ' + f(a[1]) + ')';
const LW = 1920, LH = 660, CH = 242, AT_H = 1320 + 3 * CH;
// the wall's top (panel y at x: y0 - (x - x0) * k) in each picture, and the signal fires along it (from x, to x)
const TOP = { c: [343, 1000, 0.027], s: [292, 740, 0.0165] };
const FIRES = { c: [1040, 1880], s: [760, 1440], n: 16 };
const SUN = { c: [1670, 300], s: [1720, 240] };
const EYE = [1560, 62];                               // the Attack Titan's eye (Comfort)
const COLOSSAL = [1410, 140];                         // the Colossal's head (Sport Plus)
const BREACH = [1590, 440, 118, 72];                  // Sport Plus: the breach's middle x, its foot y, half its width at the top, at the foot
const BOULDERS = 3;                                   // Sport Plus: the boulders hurled over the wall, one at a time in turn
const MAP_RECT = [1460, 350, 450, 304];               // the Waze window: over the town, under the sun
// the numbers (centres, panel px; tools/gen_aot_cluster.js): the speed on the wall's face in each picture, the rest along the
// bottom left in both
const ROW = { gear: [86, 604], mode: [150, 604], rpm: [378, 622], rpmL: [378, 586], fuel: [492, 622], fuelL: [492, 586], oil: [598, 622], oilL: [598, 586] };
const SPOT = {
    c: Object.assign({ speed: [1125, 398], unit: [1125, 466] }, ROW),
    s: Object.assign({ speed: [1062, 362], unit: [1062, 428] }, ROW),
};
const top = (k) => f(TOP[k][0]) + ' - (X - ' + f(TOP[k][1]) + ') * ' + f(TOP[k][2]);

const SKY_FS = [
    'precision highp float;',
    'uniform sampler2D u_ctex;', 'uniform float u_clock;', 'uniform vec4 u_cm;', 'uniform vec4 u_cb;', 'uniform vec4 u_nv;', 'uniform vec4 u_g5;',
    'varying vec2 v_uv;',
    'float tx(vec2 px) { return texture2D(u_ctex, px / vec2(' + f(LW) + ', ' + f(AT_H) + ')).r; }',
    'vec3 ycc(float y, float cb, float cr) { cb -= 0.5; cr -= 0.5; return vec3(y + 1.402 * cr, y - 0.344136 * cb - 0.714136 * cr, y + 1.772 * cb); }',
    'float hs(float v) { return fract(sin(v * 12.9898) * 43758.5453); }',
    'vec3 pic(vec2 q, float sc) {',
    '    q = clamp(q, vec2(0.5), vec2(' + f(LW - 0.5) + ', ' + f(LH - 0.5) + '));',
    '    vec2 h = clamp(q * vec2(0.5, ' + f(CH / LH) + '), vec2(0.5), vec2(959.5, ' + f(CH - 0.5) + '));',
    '    float r = 1320.0 + ' + f(CH) + ' * sc + h.y;',
    '    return ycc(tx(vec2(q.x, q.y + 660.0 * sc)), tx(vec2(h.x, r)), tx(vec2(960.0 + h.x, r)));',
    '}',
    'float topY(float X, float sc) { return sc > 0.5 ? ' + top('s') + ' : ' + top('c') + '; }',
    // a fire's flame (d from its base, w half its width, h its height): alpha, and how far up it (0 base .. 1 tip)
    'vec2 flame(vec2 d, float w, float h, float s, float t) {',
    '    float dx = d.x / w, up = -d.y;',
    '    float hh = h * max(1.0 - dx * dx, 0.0) * (0.5 + 0.3 * sin(dx * 9.0 + t * 9.0 + s) + 0.2 * sin(dx * 17.0 - t * 14.0 + s * 2.3));',
    '    return vec2(smoothstep(0.0, 2.5, hh - up) * smoothstep(-3.0, 0.0, up), clamp(up / max(hh, 1.0), 0.0, 1.0));',
    '}',
    'float cap(vec2 p, vec2 a, vec2 b, float r) { vec2 pa = p - a, ba = b - a; return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0)) - r; }',
    // the titan in the breach: a plain silhouette (head, shoulders, body, two arms gripping the broken edges), swaying
    'float el(vec2 p, vec2 c, vec2 r) { return length((p - c) / r) * min(r.x, r.y) - min(r.x, r.y); }',
    'float sm(float a, float b) { float h = clamp(0.5 + 0.5 * (b - a) / 16.0, 0.0, 1.0); return mix(b, a, h) - 16.0 * h * (1.0 - h); }',
    // the titan in the breach: a plain silhouette, its parts flowing into each other; hunched, one hand on the broken edge,
    // the other arm hanging; swaying
    'float giant(vec2 p, float t) {',
    '    vec2 g = p - vec2(' + f(BREACH[0]) + ' + 4.0 * sin(t * 0.45), 3.0 * sin(t * 0.9));',
    '    float hx = 5.0 * sin(t * 0.33);',
    '    float d = el(g, vec2(hx, 256.0), vec2(25.0, 30.0)) - 2.0 * step(g.y, 236.0) * max(sin(g.x * 0.6 + 1.0), 0.0);',
    '    d = sm(d, el(g, vec2(0.0, 318.0), vec2(80.0, 28.0)));',
    '    d = sm(d, el(g, vec2(0.0, 380.0), vec2(46.0, 74.0)));',
    '    float a = sm(cap(g, vec2(-64.0, 320.0), vec2(-100.0, 350.0), 15.0), cap(g, vec2(-100.0, 350.0), vec2(-117.0 + 3.0 * sin(t * 0.7), 290.0), 11.0));',
    '    a = sm(a, el(g, vec2(-120.0 + 3.0 * sin(t * 0.7), 283.0), vec2(14.0, 10.0)));',
    '    float b = sm(cap(g, vec2(66.0, 322.0), vec2(90.0, 382.0), 14.0), cap(g, vec2(90.0, 382.0), vec2(100.0, 440.0), 11.0));',
    '    return min(sm(d, a), sm(d, b));',
    '}',
    'void main() {',
    '    vec2 p = v_uv * vec2(' + f(LW) + ', ' + f(LH) + ');',
    '    float t = u_clock, sp = u_cm.x, front = u_g5.y, to = u_g5.z;',
    // the sweep's edge: the steam's rolling edge into Sport Plus, Levi's slanting cut out of it
    '    float n = sin(p.y * 0.045 + t * 2.0) * 0.5 + sin(p.y * 0.11 - t * 3.1) * 0.3 + sin(p.y * 0.21 + t * 5.0) * 0.2;',
    '    float d = p.x - front - (to > 0.5 ? -30.0 * n : (p.y - 330.0) * 0.25);',
    '    float sc = front > -9000.0 ? (d < 0.0 ? to : 1.0 - to) : u_g5.x;',
    '    vec2 h = floor(p * vec2(0.5, ' + f(CH / LH) + ')) + 0.5;',
    '    float cd = floor(tx(vec2(960.0 * sc + h.x, ' + f(1320 + 2 * CH) + ' + h.y)) * 255.0 + 0.5);',
    '    float cat = cd < 0.5 ? 0.0 : min(ceil(cd / 40.0), 6.0);',
    '    float a = cat > 5.5 ? (cd - 201.0) / 53.0 : (cd - (cat - 1.0) * 40.0 - 1.0) / 39.0;',
    '    float wind = 1.0 + 0.6 * max(sp, sc);',
    '    vec2 q = p;',
    // the cloak and the flag flap, the clouds drift, the smoke rises and curls
    '    if (cat == 1.0) q += a * wind * vec2(5.0 * sin(t * 3.0 - p.x * 0.025 + p.y * 0.02), 3.5 * sin(t * 2.4 + p.x * 0.03 - p.y * 0.012));',
    '    if (cat == 2.0) q += a * wind * vec2(2.5, 4.5) * sin(t * 3.8 - p.x * 0.04 + p.y * 0.02);',
    '    if (cat == 3.0) q += a * vec2(4.0 * sin(p.y * 0.03 + p.x * 0.004 - t * 0.35), 1.5 * sin(p.x * 0.02 - t * 0.3));',
    '    if (cat == 4.0) q += a * wind * vec2(3.0 * sin(p.y * 0.05 - t * 1.3 + p.x * 0.01), 5.0 * sin(p.x * 0.04 + p.y * 0.03 - t * 1.7));',
    '    vec2 cq = p - ' + v2(COLOSSAL) + ';',
    // the Attack Titan's hair streams (Comfort); the Colossal's steam billows out from it (Sport Plus)
    '    if (cat == 5.0) q += sc < 0.5 ? a * vec2(4.0 * sin(t * 1.6 + p.y * 0.04), 2.5 * sin(t * 1.3 + p.x * 0.03)) : -normalize(cq) * a * (5.0 + 5.0 * sin(t * 0.9 - length(cq) * 0.03)) + a * vec2(2.0 * sin(t * 0.7 + p.y * 0.05), 0.0);',
    '    vec3 col = pic(q, sc);',
    '    float X = p.x, wt = topY(X, sc);',
    '    if (sc < 0.5) {',
    // a glint runs down Levi's blade; the Titan's eye glows; a hotter sunset in Sport
    '        if (cat == 6.0) col += exp(-pow((p.y - 380.0 - 330.0 * fract(t * 0.28)) / 10.0, 2.0)) * vec3(1.0, 0.97, 0.9) * 0.75;',
    '        float el = length(p - ' + v2(EYE) + ');',
    '        col += vec3(0.4, 1.0, 0.6) * (exp(-el / 6.0) * 0.9 + exp(-el / 30.0) * (0.22 + 0.15 * sp)) * (0.75 + 0.25 * sin(t * 2.3));',
    '        col *= mix(vec3(1.0), vec3(1.1, 0.94, 0.85), sp);',
    '    } else {',
    // the Colossal's heat pulses
    '        if (cat == 6.0) col += a * vec3(0.35, 0.08, 0.02) * (0.5 + 0.5 * sin(t * 1.4));',
    '        col += vec3(1.0, 0.4, 0.15) * exp(-length(cq) / 170.0) * 0.12 * (0.7 + 0.3 * sin(t * 1.3));',
    // the breach: the sky beyond it (the sky over the wall, glowing low with fire and dust), its broken edge
    '        float hw = mix(' + f(BREACH[2]) + ', ' + f(BREACH[3]) + ', clamp((p.y - wt) / (' + f(BREACH[1]) + ' - wt), 0.0, 1.0)) + 16.0 * (hs(floor(p.y / 9.0) + sign(p.x - ' + f(BREACH[0]) + ') * 31.0) - 0.5) + 4.0 * sin(p.y * 0.37);',
    '        float ed = abs(p.x - ' + f(BREACH[0]) + ') - hw;',
    '        float inB = step(wt - 2.0, p.y) * step(p.y, ' + f(BREACH[1] + 4) + ') * step(ed, 0.0);',
    '        if (inB > 0.5) {',
    '            col = pic(vec2(p.x, wt - 8.0 - (p.y - wt) * 0.35), 1.0);',
    '            col = mix(col, vec3(1.0, 0.5, 0.2), smoothstep(wt, ' + f(BREACH[1]) + ', p.y) * 0.55);',
    '        } else if (p.y > wt && p.y < ' + f(BREACH[1] + 4) + ') col = mix(col, col * 1.7 + vec3(0.12, 0.06, 0.03), smoothstep(7.0, 0.0, ed) * 0.6);',
    // the titan coming through it: seen in the breach and over the wall, its arms in front; rim-lit from the sun
    '        if (abs(p.x - ' + f(BREACH[0]) + ') < 150.0 && p.y > 190.0 && p.y < ' + f(BREACH[1] + 4) + ') {',
    '            float gd = giant(p, t);',
    '            float arm = step(80.0, abs(p.x - ' + f(BREACH[0]) + '));',
    '            float vis = max(max(inB, step(p.y, wt)), arm);',
    '            float body = smoothstep(1.0, -1.0, gd) * vis;',
    '            float lt = smoothstep(-30.0, 50.0, p.x - ' + f(BREACH[0]) + ' + (330.0 - p.y) * 0.5);',
    '            vec3 gc = vec3(0.07, 0.035, 0.03) + vec3(1.0, 0.62, 0.3) * smoothstep(-7.0, -0.5, gd) * (0.25 + 0.75 * lt);',
    '            col = mix(col + vec3(1.0, 0.55, 0.25) * exp(-max(gd, 0.0) / 7.0) * 0.4 * vis, gc, body);',
    '        }',
    // dust rolling out at its foot
    '        float dd = length((p - vec2(' + f(BREACH[0]) + ', ' + f(BREACH[1] + 14) + ')) / vec2(250.0, 96.0));',
    '        col = mix(col, vec3(0.6, 0.42, 0.32), smoothstep(1.0, 0.15, dd) * (0.7 + 0.2 * sin(p.x * 0.03 - t * 0.8 + 2.0 * sin(p.y * 0.08 + t * 0.6))));',
    // boulders hurled over the wall from beyond it, smashing into the town (a flash, a ring of dust)
    '        {',
    '            float fi = mod(floor(t / 2.6), ' + f(BOULDERS) + '), u = fract(t / 2.6);',
    '            vec2 S = vec2(1990.0, 120.0 + 50.0 * fi), E = vec2(1240.0 - 190.0 * fi + 60.0 * hs(floor(t / 7.8)), 575.0 + 15.0 * fi);',
    '            if (u < 0.8) {',
    '                float v = u / 0.8, r = 9.0 + 14.0 * v;',
    '                vec2 bp = mix(S, E, v) - vec2(0.0, 160.0 * sin(3.14159 * v)), bd = p - bp;',
    '                vec2 dv = normalize(E - S - vec2(0.0, 502.65 * cos(3.14159 * v)));',
    '                float al = -dot(bd, dv), ac = dot(bd, vec2(-dv.y, dv.x));',
    '                col = mix(col, vec3(0.45, 0.35, 0.3), step(0.0, al) * exp(-al / 55.0) * exp(-ac * ac / (r * r * 0.7)) * 0.5);',
    '                float rr = length(bd) + 1.6 * sin(atan(bd.y, bd.x) * 5.0 + t * 4.0 + fi);',
    '                col = mix(col, vec3(0.16, 0.11, 0.09) + vec3(0.55, 0.25, 0.08) * smoothstep(r - 5.0, r, rr) * max(bd.y / r, 0.0), smoothstep(r + 1.0, r - 1.0, rr));',
    '            } else {',
    '                float k = (u - 0.8) / 0.2, id = length((p - E) / vec2(1.0, 0.6));',
    '                col += vec3(1.0, 0.7, 0.35) * exp(-id / 30.0) * (1.0 - k) * (1.0 - k) * 1.2;',
    '                float dc = length((p - E + vec2(0.0, 30.0 * k)) / vec2(1.0, 0.75)) + 6.0 * sin(atan(p.y - E.y, p.x - E.x) * 7.0 + fi);',
    '                col = mix(col, vec3(0.62, 0.5, 0.42), smoothstep(16.0 + 80.0 * k, 4.0 + 30.0 * k, dc) * 0.55 * (1.0 - k));',
    '            }',
    '        }',
    '    }',
    // the town's fires: Sport Plus's streets burn; in Sport a few under the smoke
    '    float fw = sc > 0.5 ? 1.0 : 0.45 * sp;',
    '    if (fw > 0.0 && p.y > wt + 120.0) {',
    '        float x0 = sc > 0.5 ? 760.0 : 1000.0, c = floor((p.x - x0) / 170.0);',
    '        vec2 F = vec2(x0 + c * 170.0 + 40.0 + hs(c) * 90.0, (sc > 0.5 ? 520.0 : 545.0) + hs(c + 7.0) * 70.0);',
    '        float on = step(0.3, hs(c + 3.0)) * step(0.0, c) * fw;',
    '        vec2 fl = flame(p - F, 20.0 + 8.0 * hs(c + 5.0), 34.0 + 14.0 * hs(c + 9.0), c, t);',
    '        col += vec3(1.0, 0.42, 0.1) * exp(-length((p - F) / vec2(1.0, 1.4)) / 46.0) * (0.42 + 0.12 * sin(t * 13.0 + c)) * on;',
    '        col = mix(col, mix(vec3(1.0, 0.92, 0.6), vec3(0.95, 0.25, 0.04), fl.y), fl.x * (1.0 - 0.5 * fl.y) * on);',
    '    }',
    // the sun's glow
    '    vec2 so = p - (sc > 0.5 ? ' + v2(SUN.s) + ' : ' + v2(SUN.c) + ');',
    '    col += mix(vec3(1.0, 0.75, 0.4), vec3(1.0, 0.45, 0.2), max(sp, sc)) * exp(-max(length(so) - 40.0, 0.0) / 70.0) * (0.16 + 0.05 * sin(t * 0.8)) * (1.0 + 0.4 * sp);',
    // the revs: the wall's signal fires, lit from the left (the last three red; all flare at the redline)
    '    float fx0 = sc > 0.5 ? ' + f(FIRES.s[0]) + ' : ' + f(FIRES.c[0]) + ', fst = ((sc > 0.5 ? ' + f(FIRES.s[1]) + ' : ' + f(FIRES.c[1]) + ') - fx0) / ' + f(FIRES.n - 1) + ';',
    '    float k = floor((p.x - fx0) / fst + 0.5);',
    '    if (k > -0.5 && k < ' + f(FIRES.n - 0.5) + ' && abs(p.y - wt) < 60.0) {',
    '        vec2 bd = p - vec2(fx0 + k * fst, topY(fx0 + k * fst, sc) - 3.0);',
    '        float lit = step(k + 0.5, u_nv.y * ' + f(FIRES.n) + ' + 0.5) * (u_nv.y > 0.96 ? 0.6 + 0.4 * step(0.5, fract(t * 6.0)) : 1.0);',
    '        float red = step(' + f(FIRES.n - 3.5) + ', k);',
    '        vec2 fl = flame(bd, 9.0, 24.0, k * 1.7, t);',
    '        vec3 fc = mix(mix(vec3(1.0, 0.95, 0.6), vec3(1.0, 0.4, 0.06), fl.y), mix(vec3(1.0, 0.8, 0.72), vec3(0.95, 0.06, 0.04), fl.y), red);',
    '        col = mix(col, fc, fl.x * lit);',
    '        col += mix(vec3(1.0, 0.5, 0.15), vec3(1.0, 0.15, 0.08), red) * exp(-length(bd) / 22.0) * 0.45 * lit;',
    '        col += vec3(1.0, 0.3, 0.1) * exp(-length(bd) / 3.0) * 0.55 * (1.0 - lit);',
    '    }',
    // fuel low, oil hot: an ember glow under their numbers
    '    float lo = step(u_nv.z, 0.125) * step(0.001, u_nv.z), hot = step(0.82, u_nv.w), pu = 0.6 + 0.4 * sin(t * 6.0);',
    '    col += vec3(1.0, 0.1, 0.05) * pu * (lo * exp(-length(p - ' + v2(ROW.fuel) + ') / 26.0) + hot * exp(-length(p - ' + v2(ROW.oil) + ') / 26.0)) * 0.6;',
    // embers rising (more in Sport and Sport Plus)
    '    vec2 eq = p + vec2(18.0 * sin(t * 0.6 + p.y * 0.01), 40.0 * t);',
    '    vec2 ec = floor(eq / 70.0), er = eq - ec * 70.0 - 35.0 - 18.0 * vec2(hs(ec.x + ec.y * 7.0) - 0.5, hs(ec.y + ec.x * 3.0) - 0.5);',
    '    col += step(0.8 - 0.14 * max(sp, sc), hs(ec.x * 5.3 + ec.y * 1.9)) * smoothstep(2.2, 0.6, length(er)) * vec3(1.0, 0.55, 0.18) * (0.6 + 0.4 * sin(t * 5.0 + ec.x));',
    // the sweep: into Sport Plus the titan shift (a wall of steam rolling from Eren, a lightning bolt in it, a flash);
    // out of it Levi's cut (a slanting bright line, two fainter behind it)
    '    if (front > -9000.0) {',
    '        if (to > 0.5) {',
    '            float pf = 0.6 * sin(p.x * 0.05 + 2.0 * sin(p.y * 0.031 + t * 1.7)) * sin(p.y * 0.043 - t * 2.3 + 1.7 * sin(p.x * 0.027 + t)) + 0.4 * sin(p.x * 0.11 + p.y * 0.07 - t * 3.0) * sin(p.y * 0.13 + t * 2.1);',
    '            float body = smoothstep(130.0, 30.0, abs(d + 50.0 + 26.0 * pf)), rim = smoothstep(130.0, 100.0, abs(d + 50.0 + 26.0 * pf)) - body;',
    '            vec3 stc = mix(vec3(1.0, 0.6, 0.3), vec3(1.0, 0.95, 0.9), smoothstep(-0.6, 0.7, pf));',
    '            col = mix(col, stc, body * 0.95) + stc * rim * 0.5;',
    '            float bx = front + 18.0 + 22.0 * sin(p.y * 0.05 + floor(t * 14.0) * 1.7) + 10.0 * sin(p.y * 0.17 + floor(t * 14.0) * 2.3);',
    '            float on = step(0.25, hs(floor(t * 20.0)));',
    '            col += on * (vec3(1.0, 0.95, 0.7) * smoothstep(3.0, 0.5, abs(p.x - bx)) + vec3(1.0, 0.75, 0.3) * exp(-abs(p.x - bx) / 14.0) * 0.6);',
    '            col += vec3(1.0, 0.9, 0.6) * exp(-(front + 300.0) / 70.0) * 0.7;',
    '        } else {',
    '            float cut = exp(-d * d / 14.0) + 0.6 * exp(-pow(d + 34.0, 2.0) / 6.0) + 0.4 * exp(-pow(d + 68.0, 2.0) / 4.0);',
    '            col = mix(col, vec3(0.02, 0.03, 0.04), smoothstep(-90.0, -2.0, d) * smoothstep(8.0, -2.0, d) * 0.35);',
    '            col += vec3(0.9, 0.97, 1.0) * cut + vec3(0.55, 0.8, 1.0) * exp(-abs(d) / 26.0) * 0.6;',
    '        }',
    '    }',
    // the Waze window opening: a ring of fire round where it opens
    '    if (u_cb.x > 0.004) {',
    '        vec2 mq = (p - ' + v2([MAP_RECT[0] + MAP_RECT[2] / 2, MAP_RECT[1] + MAP_RECT[3] / 2]) + ') / ' + v2([MAP_RECT[2] / 2 + 26, MAP_RECT[3] / 2 + 26]) + ';',
    '        col += vec3(1.0, 0.5, 0.15) * smoothstep(0.08, 0.0, abs(max(abs(mq.x), abs(mq.y)) - 1.0)) * u_cb.x * (0.6 + 0.4 * sin(t * 6.0 + p.x * 0.05 + p.y * 0.05));',
    '    }',
    '    gl_FragColor = vec4(col, 1.0);',
    '}',
].join('\n');

// --- the Attack on Titan HUD (hudw/layouts/aot, tools/gen_aot_hud.js) ------------------------------------------------------
// aothud, one layer, as the cluster's: a stretch of the wall in faint stone lines under the speed, its signal fires the revs
// (lit from the left, the last three red, all flaring at the redline), embers rising in Sport; in Sport Plus the wall
// breached (a red glow through the gap, cracks out from it), the fires taller and hotter, more embers, now and then a flash
// of lightning beyond the wall. Between them the cluster's sweeps: the titan shift (steam, a bolt in it) into Sport Plus,
// Levi's cut back. u_size: w, h, the wall's middle and top (layer px). u_h: the picture shown (0 Comfort, 1 Sport Plus), the
// revs 0..1 of the redline, Sport's heat 0..1, the sweep's front (layer px; < -9000 none). u_w.x: the picture the sweep
// brings. Premultiplied colour on the HUD's black (clear). No loops, no textures.
const HUD_WALL = [132, 26, 22, 12];   // the wall's half length, its height, a merlon's period, the fires (one on each merlon)
const HUD_FS = [
    'precision highp float;',
    'uniform float u_clock;', 'uniform vec4 u_size;', 'uniform vec4 u_h;', 'uniform vec4 u_w;',
    'varying vec2 v_uv;',
    'float hs(float v) { return fract(sin(v * 12.9898) * 43758.5453); }',
    'vec4 over(vec4 o, vec3 c, float a) { return vec4(c * a, a) + o * (1.0 - a); }',
    'vec2 flame(vec2 d, float w, float h, float s, float t) {',
    '    float dx = d.x / w, up = -d.y;',
    '    float hh = h * max(1.0 - dx * dx, 0.0) * (0.5 + 0.3 * sin(dx * 9.0 + t * 9.0 + s) + 0.2 * sin(dx * 17.0 - t * 14.0 + s * 2.3));',
    '    return vec2(smoothstep(0.0, 2.0, hh - up) * smoothstep(-2.0, 0.0, up), clamp(up / max(hh, 1.0), 0.0, 1.0));',
    '}',
    'void main() {',
    '    vec2 S = u_size.xy, p = v_uv * S, A = u_size.zw, q = p - A;',
    '    float t = u_clock, revs = u_h.y, heat = u_h.z, front = u_h.w, to = u_w.x;',
    '    float n = sin(p.y * 0.06 + t * 2.0) * 0.5 + sin(p.y * 0.15 - t * 3.1) * 0.3 + sin(p.y * 0.29 + t * 5.0) * 0.2;',
    '    float d = p.x - front - (to > 0.5 ? -18.0 * n : (p.y - A.y) * 0.2);',
    '    float sc = front > -9000.0 ? (d < 0.0 ? to : 1.0 - to) : u_h.x;',
    '    float L = ' + f(HUD_WALL[0]) + ', H = ' + f(HUD_WALL[1]) + ', P = ' + f(HUD_WALL[2]) + ';',
    '    float ends = smoothstep(L, L - 40.0, abs(q.x));',
    // the breach (Sport Plus): a gap right of the middle, ragged
    '    float bx = q.x - 70.0, gap = sc * step(abs(bx), 17.0 + 5.0 * hs(floor(q.y / 5.0)) - max(q.y, 0.0) * 0.2);',
    '    vec4 o = vec4(0.0);',
    // the wall: faint stone, its courses and joints, the merlons along its top
    // the wall drawn in light lines (the HUD shows only light): the battlements' outline, its courses and joints fainter
    '    float fu = fract((q.x + L) / P), mer = step(fu, 0.64);',
    '    float inW = step(abs(q.x), L) * step(-9.0, q.y) * step(q.y, H + 1.0) * (1.0 - gap);',
    '    float edge = max(smoothstep(1.3, 0.3, abs(q.y + 8.0 * mer)), smoothstep(1.3, 0.3, min(fu, abs(fu - 0.64)) * P) * step(-8.0, q.y) * step(q.y, 0.0));',
    '    float row = floor(q.y / 13.0), jd = (0.5 - abs(fract((q.x + L) / 26.0 + row * 0.5) - 0.5)) * 26.0;',
    '    float brick = max(max(smoothstep(1.2, 0.3, abs(q.y - 13.0)), smoothstep(1.2, 0.3, abs(q.y - H))), smoothstep(1.2, 0.3, jd)) * step(0.0, q.y);',
    '    vec3 stone = mix(vec3(1.0, 0.8, 0.55), vec3(1.0, 0.55, 0.35), sc);',
    '    o = over(o, stone, inW * ends * (0.6 * edge + 0.22 * brick + 0.03 * step(0.0, q.y)));',
    '    if (sc > 0.5) {',
    // through the breach: a red glow; cracks running out from it; now and then lightning beyond the wall
    '        float gl = exp(-length((p - A - vec2(70.0, 8.0)) / vec2(1.0, 1.5)) / 22.0);',
    '        o = over(o, vec3(1.0, 0.3, 0.1), gl * (0.55 + 0.15 * sin(t * 7.0)) * ends);',
    '        vec2 bf = flame(q - vec2(70.0, H), 15.0, 34.0, 3.0, t);',
    '        o = over(o, mix(vec3(1.0, 0.85, 0.45), vec3(1.0, 0.2, 0.05), bf.y), bf.x * 0.85);',
    '        float fl = step(0.86, hs(floor(t * 1.3))) * step(fract(t * 1.3), 0.12);',
    '        float lx = 104.0 + 10.0 * sin(q.y * 0.09 + floor(t * 1.3) * 3.1) + 5.0 * sin(q.y * 0.3 + floor(t * 1.3));',
    '        o = over(o, vec3(0.9, 0.85, 1.0), fl * step(q.y, -12.0) * smoothstep(-A.y, -A.y + 40.0, q.y) * (smoothstep(2.0, 0.4, abs(q.x - lx)) + exp(-abs(q.x - lx) / 10.0) * 0.4));',
    '    }',
    // the signal fires, the revs: one on each merlon, lit from the left
    '    float k = floor((q.x + L) / P), N = ' + f(HUD_WALL[3]) + ';',
    '    if (k >= 0.0 && k < N && q.y < 2.0 && q.y > -50.0) {',
    '        float fx = -L + (k + 0.32) * P;',
    '        vec2 bd = q - vec2(fx, -8.0);',
    '        float lit = step(k + 0.5, revs * N + 0.5) * (revs > 0.96 ? 0.6 + 0.4 * step(0.5, fract(t * 6.0)) : 1.0);',
    '        float red = step(N - 3.5, k), skip = sc * step(abs(fx - 70.0), 20.0);',
    '        vec2 fm = flame(bd, 7.0, mix(20.0, 28.0, max(sc, heat * 0.4)), k * 1.7, t);',
    '        vec3 fc = mix(mix(vec3(1.0, 0.95, 0.6), vec3(1.0, 0.42, 0.08), fm.y), mix(vec3(1.0, 0.8, 0.72), vec3(1.0, 0.1, 0.06), fm.y), max(red, sc * 0.35));',
    '        o = over(o, fc, fm.x * lit * (1.0 - skip) * (1.0 - 0.3 * fm.y));',
    '        o = over(o, mix(vec3(1.0, 0.5, 0.15), vec3(1.0, 0.15, 0.08), red), exp(-length(bd) / 12.0) * 0.3 * lit * (1.0 - skip));',
    '        o = over(o, vec3(1.0, 0.3, 0.1), exp(-length(bd) / 2.2) * 0.6 * (1.0 - lit) * (1.0 - skip));',
    '    }',
    // embers rising from the wall (Sport, Sport Plus)
    '    float em = max(heat, sc);',
    '    if (em > 0.0) {',
    '        vec2 eq = p + vec2(8.0 * sin(t * 0.7 + p.y * 0.03), 26.0 * t);',
    '        vec2 ec = floor(eq / 34.0), er = eq - ec * 34.0 - 17.0 - 10.0 * vec2(hs(ec.x + ec.y * 7.0) - 0.5, hs(ec.y + ec.x * 3.0) - 0.5);',
    '        o = over(o, vec3(1.0, 0.5, 0.16), step(0.78 - 0.1 * sc, hs(ec.x * 5.3 + ec.y * 1.9)) * smoothstep(1.8, 0.4, length(er)) * em * step(q.y, 10.0) * ends * (0.6 + 0.4 * sin(t * 5.0 + ec.x)));',
    '    }',
    // the sweep: the titan shift's steam and bolt, or Levi's cut, fading at the layer's edges
    '    if (front > -9000.0) {',
    '        float fade = smoothstep(0.0, 40.0, p.x) * smoothstep(S.x, S.x - 40.0, p.x) * exp(-pow((p.y - A.y + 60.0) / 140.0, 2.0));',
    '        if (to > 0.5) {',
    '            float pf = sin(p.x * 0.09 + 2.0 * sin(p.y * 0.06 + t * 1.7)) * sin(p.y * 0.08 - t * 2.3 + 1.5 * sin(p.x * 0.05 + t));',
    '            float body = smoothstep(56.0, 16.0, abs(d + 14.0 + 12.0 * pf)) * fade;',
    '            o = over(o, mix(vec3(1.0, 0.6, 0.3), vec3(1.0, 0.95, 0.9), smoothstep(-0.6, 0.7, pf)), body * 0.85);',
    '            float lb = front + 10.0 + 12.0 * sin(p.y * 0.08 + floor(t * 14.0) * 1.7) + 6.0 * sin(p.y * 0.25 + floor(t * 14.0) * 2.3);',
    '            o = over(o, vec3(1.0, 0.95, 0.7), step(0.25, hs(floor(t * 20.0))) * fade * (smoothstep(2.0, 0.4, abs(p.x - lb)) + exp(-abs(p.x - lb) / 9.0) * 0.5));',
    '        } else {',
    '            float cut = exp(-d * d / 6.0) + 0.6 * exp(-pow(d + 14.0, 2.0) / 3.0) + 0.4 * exp(-pow(d + 28.0, 2.0) / 2.0);',
    '            o = over(o, vec3(0.9, 0.97, 1.0), min(cut, 1.0) * fade);',
    '            o = over(o, vec3(0.55, 0.8, 1.0), exp(-abs(d) / 14.0) * 0.45 * fade);',
    '        }',
    '    }',
    '    gl_FragColor = o;',
    '}',
].join('\n');

module.exports = { aotsky: SKY_FS, aothud: HUD_FS, layout: { LW, LH, AT_H, TOP, FIRES, SUN, EYE, COLOSSAL, BREACH, MAP_RECT, SPOT, ROW, HUD_WALL } };
