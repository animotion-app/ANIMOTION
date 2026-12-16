'use strict';
/**
 * One Piece Gear 5 cluster theme (Dec 16 2026), from the owner's two pictures (art-src/g5, tools/bake_g5_art.py): "can we
 * make a new cluster using these add animations effect and a natural way to add clusters speed rpm oil and fuel"; "the
 * purple image will be sports+ and the red will be comfort".
 *
 *   Comfort (and Sport, hotter): Luffy on the ramparts at sunset over Enies Lobby. The speed in the setting sun, with a
 *   crown of rays round it that lights up with the speed; the revs as the sunset light through the bridge's arches,
 *   from the left; fuel and oil in the castle's two green banners, filling with light from the bottom; the gear and the
 *   drive mode carved in the stone Luffy sits on. The clouds drift, his shirt and the Jolly Roger flap, the sea swells
 *   and the sun glitters on it, the spray bursts at the castle's rocks, embers rise; Sport: a deeper sun, more spray and
 *   embers, the sea rougher.
 *   Sport Plus: Gear 5 Luffy laughing at Egghead. The speed on the EGGHEAD laboratory's sign, the revs in its neon ring
 *   (cyan to violet, the last two red), fuel and oil in two holo bars under the sign, the gear on the tower's "01" plate.
 *   His white Gear 5 clouds and hair stream, the drums of liberation beat out from his chest, the neon flickers, the
 *   waterfalls fall, the clouds drift, the sea swells, the Thousand Sunny bobs.
 *   Into and out of Sport Plus: the clouds of Gear 5 (white and violet; out of it, the sunset's fire) burst from Luffy and
 *   sweep across the panel from the left; the other picture, and its numbers, are behind them (hud.js _g5Wipe).
 *
 * g5sky: the whole panel above the bottom strip (1920 x 660), one R8 atlas (hud/art/g5-sky, tools/bake_g5_art.py).
 * Uniforms: u_ctex, u_clock (s), u_cm (Sport 0/1, speed 0..1, revs 0..1, 0: as every sky), u_cb (the Waze window: 0..1
 * the swirl, 0..1 the window), u_nv (speed 0..1 of 160 mph, revs 0..1 of the redline, fuel 0..1, oil 0..1), u_g5 (the
 * picture shown 0 Comfort / 1 Sport Plus, the sweep's front x (below -9000 none), the picture it brings, 0).
 * Motions are t * a constant (no t * a changing rate). One read per picture point, none in a loop.
 */
const LW = 1920, LH = 660, CH = 242, AT_H = 1320 + 3 * CH;    // the colour and the codes 960 x 242 (an asset is at most 2048 a side)
const SUN = [1105, 388, 72];                         // the sun: centre, radius
const RAYS = [86, 112, 30, 3.67, -0.52];              // its crown: inner, outer radius, rays, from angle, to angle (rad)
const FUEL = [1490, 332, 66, 132];                    // the castle's green banners: x, y, w, h (fill from the bottom)
const OIL = [1752, 294, 86, 162];
const SIGN = [1240, 236, 172, 62];                    // Sport Plus: the EGGHEAD sign (speed), its neon ring (revs) above it
const RING = [1326, 272, 112, 58, 14];                // ellipse centre, radii, segments (its upper half, arching over the sign, left to right)
const BARS = [1262, 306, 128, 8, 18, 10];             // the holo bars: x, y (fuel), w, h, oil below by, segments
const HEART = [430, 236];                             // Gear 5 Luffy's chest (the drums of liberation)
const MAP_RECT = [1440, 480, 470, 174];               // the Waze window: the sea under the castle / by the Sunny
// the numbers (centres, panel px): Comfort's c, Sport Plus's s (tools/gen_g5_cluster.js)
const SPOT = {
    c: { speed: [1105, 378], unit: [1105, 426], rpm: [900, 396], rpmL: [900, 428], gear: [300, 612], mode: [452, 614],
        fuel: [1612, 458], fuelL: [1612, 434], oil: [1700, 458], oilL: [1700, 434] },
    s: { speed: [1326, 260], unit: [1326, 288], rpm: [1311, 186], rpmL: [1372, 186], gear: [907, 262], mode: [907, 318],
        fuel: [1412, 310], fuelL: [1244, 310], oil: [1412, 328], oilL: [1244, 328] },
};

const f = (n) => (+n).toFixed(4);
const v2 = (a) => 'vec2(' + f(a[0]) + ', ' + f(a[1]) + ')';

const SKY_FS = [
    'precision highp float;',
    'uniform sampler2D u_ctex;', 'uniform float u_clock;', 'uniform vec4 u_cm;', 'uniform vec4 u_cb;', 'uniform vec4 u_nv;', 'uniform vec4 u_g5;',
    'varying vec2 v_uv;',
    'float tx(vec2 px) { return texture2D(u_ctex, px / vec2(' + f(LW) + ', ' + f(AT_H) + ')).r; }',
    'vec3 ycc(float y, float cb, float cr) { cb -= 0.5; cr -= 0.5; return vec3(y + 1.402 * cr, y - 0.344136 * cb - 0.714136 * cr, y + 1.772 * cb); }',
    'float hs(float v) { return fract(sin(v * 12.9898) * 43758.5453); }',
    // a picture (sc 0 Comfort, 1 Sport Plus): its brightness, its colour at half size
    'vec3 pic(vec2 q, float sc) {',
    '    q = clamp(q, vec2(0.5), vec2(' + f(LW - 0.5) + ', ' + f(LH - 0.5) + '));',
    '    vec2 h = clamp(q * vec2(0.5, ' + f(CH / LH) + '), vec2(0.5), vec2(959.5, ' + f(CH - 0.5) + '));',
    '    float r = 1320.0 + ' + f(CH) + ' * sc + h.y;',
    '    return ycc(tx(vec2(q.x, q.y + 660.0 * sc)), tx(vec2(h.x, r)), tx(vec2(960.0 + h.x, r)));',
    '}',
    // a bar's segment lit to v (from the bottom or the left): 1 lit, 0 not; n segments, u 0..1 along it
    'float seg(float u, float v, float n) { return step(floor(u * n) + 1.0, v * n + 0.5); }',
    'void main() {',
    '    vec2 p = v_uv * vec2(' + f(LW) + ', ' + f(LH) + ');',
    '    float t = u_clock, sp = u_cm.x, front = u_g5.y;',
    '    float sc = front > -9000.0 ? (p.x < front ? u_g5.z : 1.0 - u_g5.z) : u_g5.x;',
    '    vec2 h = floor(p * vec2(0.5, ' + f(CH / LH) + ')) + 0.5;',
    '    float cd = floor(tx(vec2(960.0 * sc + h.x, ' + f(1320 + 2 * CH) + ' + h.y)) * 255.0 + 0.5);',
    '    float cat = cd < 0.5 ? 0.0 : ceil(cd / 40.0);',
    '    cat = min(cat, 6.0);',
    '    float a = cat > 5.5 ? (cd - 201.0) / (sc > 0.5 ? 29.0 : 53.0) : (cd - (cat - 1.0) * 40.0 - 1.0) / 39.0;',
    '    vec2 q = p;',
    // the clouds drift (both pictures); the sea swells, rougher in Sport (both)
    '    if (cat == 3.0) q += a * vec2(4.0 * sin(p.y * 0.03 + p.x * 0.004 - t * 0.35), 1.5 * sin(p.x * 0.02 - t * 0.3));',
    '    if (cat == 5.0) q += (0.3 + 0.5 * a) * (1.0 + 0.6 * sp * (1.0 - sc)) * vec2(1.6 * sin(p.y * 0.35 - t * 1.7 + p.x * 0.005), 0.8 * sin(p.x * 0.03 + t * 1.3));',
    '    if (sc < 0.5) {',
    // Comfort: the shirt's tail and the Jolly Roger flap
    '        if (cat == 1.0) q += a * (1.0 + 0.6 * sp) * vec2(3.5 * sin(t * 5.0 - p.x * 0.05 + p.y * 0.03), 2.0 * sin(t * 4.1 + p.x * 0.04));',
    '        if (cat == 2.0) q += a * (1.0 + 0.6 * sp) * vec2(2.0, 4.0) * sin(t * 3.6 - p.x * 0.035 + p.y * 0.02);',
    '    } else {',
    // Sport Plus: the Gear 5 clouds and hair stream; the waterfalls fall; the Sunny bobs
    '        if (cat == 1.0) q += a * vec2(6.0 * sin(t * 1.7 + p.y * 0.022 + p.x * 0.006), 5.0 * sin(t * 1.3 - p.x * 0.02 + p.y * 0.012));',
    '        if (cat == 4.0) q.y -= a * 9.0 * fract(t * 1.6 + hs(floor(p.x / 3.0)));',
    '        if (cat == 6.0) q += a * vec2(1.2 * sin(t * 0.7), 2.8 * sin(t * 1.1));',
    '    }',
    '    vec3 col = pic(q, sc);',
    '    vec2 gc = floor(p / vec2(9.0, 5.0)), gr = (p - gc * vec2(9.0, 5.0) - vec2(4.5, 2.5)) / vec2(3.2, 1.4);',
    '    float glit = step(0.9, hs(gc.x * 7.1 + gc.y * 13.7 + floor(t * 5.0 + hs(gc.x + gc.y * 3.0) * 4.0))) * smoothstep(1.0, 0.2, length(gr)) * smoothstep(0.35, 0.7, dot(col, vec3(0.299, 0.587, 0.114)));',
    '    if (sc < 0.5) {',
    // Comfort: the sun's glow (deeper in Sport) and its crown of rays: the speed, lit from the left over the top
    '        vec2 so = p - ' + v2(SUN) + ';',
    '        float sd = length(so);',
    '        vec3 sunc = mix(vec3(1.0, 0.78, 0.35), vec3(1.0, 0.36, 0.12), sp);',
    '        col += sunc * (exp(-max(sd - ' + f(SUN[2]) + ', 0.0) / 60.0) * (0.22 + 0.06 * sin(t * 0.8)) * step(' + f(SUN[2] - 4) + ', sd)) * (1.0 - col * 0.5);',
    '        if (sd > ' + f(RAYS[0] - 2) + ' && sd < ' + f(RAYS[1] + 2) + ') {',
    '            float an = atan(-so.y, so.x), u = (' + f(RAYS[3]) + ' - an) / ' + f(RAYS[3] - RAYS[4]) + ';',
    '            float k = floor(u * ' + f(RAYS[2]) + '), fk = fract(u * ' + f(RAYS[2]) + ');',
    '            float ray = step(0.0, u) * step(u, 1.0) * smoothstep(0.5, 0.32, abs(fk - 0.5)) * smoothstep(' + f(RAYS[0] - 2) + ', ' + f(RAYS[0] + 3) + ', sd) * smoothstep(' + f(RAYS[1] + 2) + ', ' + f(RAYS[1] - 4) + ', sd);',
    '            float lit = step(k + 0.5, u_nv.x * ' + f(RAYS[2]) + ' + 0.5);',
    '            vec3 rc = mix(vec3(1.0, 0.86, 0.42), vec3(1.0, 0.25, 0.1), smoothstep(0.6, 1.0, u));',
    '            col = mix(col, mix(col * 0.55, rc * (0.95 + 0.05 * sin(t * 6.0 + k)), lit), ray * 0.9);',
    '        }',
    // the spray at the rocks bursts along the shore, the sun glitters on the sea
    '        if (cat == 6.0) {',
    '            float ph = (p.x - 1150.0) / 260.0;',
    '            float b = pow(max(sin(0.95 * t - ph * 3.5), 0.0), 5.0 - 2.5 * sp) + 0.6 * pow(max(sin(0.95 * t - ph * 3.5 - 2.2), 0.0), 8.0);',
    '            float foam = smoothstep(0.4, 0.8, dot(col, vec3(0.299, 0.587, 0.114)));',
    '            col = mix(col, min(col * 1.35 + 0.12, vec3(1.0)), clamp(b, 0.0, 1.0) * foam * 0.85);',
    '        }',
    '        if (cat == 5.0) col += glit * exp(-pow((p.x - ' + f(SUN[0]) + ') / (80.0 + 120.0 * a), 2.0)) * vec3(1.0, 0.8, 0.45) * 0.5;',
    // fuel and oil: the castle's banners fill with light from the bottom (fuel gold, oil ember); low fuel / hot oil red
    '        vec4 B = p.x < 1650.0 ? vec4(' + FUEL.map(f).join(', ') + ') : vec4(' + OIL.map(f).join(', ') + ');',
    '        vec2 bu = (p - B.xy) / B.zw;',
    '        if (bu.x > 0.0 && bu.x < 1.0 && bu.y > 0.0 && bu.y < 1.0) {',
    '            float fu = p.x < 1650.0 ? 1.0 : 0.0, v = fu > 0.5 ? u_nv.z : u_nv.w;',
    '            float tail = 1.0 - 0.14 * (1.0 - abs(bu.x * 2.0 - 1.0));',
    '            float cloth = smoothstep(0.0, 4.0 / B.z, bu.x) * smoothstep(0.0, 4.0 / B.z, 1.0 - bu.x) * smoothstep(tail, tail - 0.02, bu.y);',
    '            float lit = seg(1.0 - bu.y, v, 8.0) * mix(0.55, 1.0, smoothstep(0.0, 0.05, fract((1.0 - bu.y) * 8.0)));',
    '            vec3 lc = fu > 0.5 ? vec3(1.0, 0.78, 0.25) : vec3(1.0, 0.45, 0.12);',
    '            float warn = fu > 0.5 ? step(v, 0.125) * step(0.5, fract(t * 1.2)) : step(0.82, v);',
    '            lc = mix(lc, vec3(1.0, 0.15, 0.1), warn);',
    '            float fold = 0.82 + 0.18 * sin(bu.x * 18.85 + 0.6 * sin(t * 1.3 + bu.y * 4.0));',
    '            vec3 on = min(lc * (0.35 + 1.7 * dot(col, vec3(0.299, 0.587, 0.114))) * fold * (0.92 + 0.08 * sin(t * 3.0 + bu.y * 9.0)), vec3(1.0));',
    '            col = mix(col, on, lit * cloth * 0.88);',
    '        }',
    // embers rising in the sunset (more in Sport)
    '        vec2 eq = p + vec2(18.0 * sin(t * 0.6 + p.y * 0.01), 40.0 * t);',
    '        vec2 ec = floor(eq / 70.0), er = eq - ec * 70.0 - 35.0 - 18.0 * vec2(hs(ec.x + ec.y * 7.0) - 0.5, hs(ec.y + ec.x * 3.0) - 0.5);',
    '        float eo = step(0.78 - 0.18 * sp, hs(ec.x * 5.3 + ec.y * 1.9)) * smoothstep(2.2, 0.6, length(er));',
    '        col += eo * vec3(1.0, 0.55, 0.18) * (0.6 + 0.4 * sin(t * 5.0 + ec.x));',
    '    } else {',
    // Sport Plus: neon flickers, the clouds of Gear 5 glow, the drums of liberation beat out from his chest
    '        if (cat == 2.0) col *= 1.0 + a * (0.18 * sin(t * 9.0 + hs(floor(p.x / 40.0)) * 6.0) - 0.35 * step(0.985, hs(floor(t * 12.0) + floor(p.x / 120.0))));',
    '        if (cat == 1.0) col += a * vec3(0.55, 0.35, 0.95) * 0.14 * (0.5 + 0.5 * sin(t * 2.2 + p.y * 0.02 - p.x * 0.01));',
    '        float hd = length(p - ' + v2(HEART) + '), bt = fract(t * 0.55);',
    '        col += vec3(0.75, 0.55, 1.0) * exp(-pow((hd - bt * 520.0) / 22.0, 2.0)) * (1.0 - bt) * 0.28;',
    '        if (cat == 5.0) col += glit * vec3(0.7, 0.8, 1.0) * 0.35;',
    // the speed's sign: a holo screen, dark with scan lines
    '        vec2 su = (p - ' + v2(SIGN) + ') / ' + v2([SIGN[2], SIGN[3]]) + ';',
    '        if (su.x > 0.0 && su.x < 1.0 && su.y > 0.0 && su.y < 1.0) {',
    '            float e = min(min(su.x, 1.0 - su.x) * ' + f(SIGN[2]) + ', min(su.y, 1.0 - su.y) * ' + f(SIGN[3]) + ');',
    '            col = mix(col, col * 0.45 + vec3(0.02, 0.05, 0.14) * (0.8 + 0.2 * sin(p.y * 1.6 - t * 8.0)), smoothstep(0.0, 8.0, e) * 0.75);',
    '            col += vec3(0.3, 0.6, 1.0) * smoothstep(3.0, 0.0, abs(e - 1.5)) * 0.45;',
    '        }',
    // the revs: the sign's neon ring, its upper half lit from the left, cyan to violet, the last two red
    '        vec2 ro = (p - ' + v2(RING) + ') / ' + v2([RING[2], RING[3]]) + ';',
    '        float rr = length(ro);',
    '        float rd = (rr - 1.0) / max(length(ro / ' + v2([RING[2], RING[3]]) + ') / max(rr, 0.001), 0.0001);',
    '        if (abs(rd) < 14.0 && ro.y < 0.15) {',
    '            float u = acos(clamp(-ro.x / max(rr, 0.001), -1.0, 1.0)) / 3.14159;',
    '            float w = smoothstep(4.5, 2.0, abs(rd)) * smoothstep(0.5, 0.36, abs(fract(u * ' + f(RING[4]) + ') - 0.5));',
    '            float lit = seg(u, u_nv.y, ' + f(RING[4]) + ');',
    '            vec3 rc = mix(vec3(0.25, 0.95, 1.0), vec3(0.85, 0.35, 1.0), u);',
    '            rc = mix(rc, vec3(1.0, 0.2, 0.25), step(' + f((RING[4] - 2) / RING[4]) + ', floor(u * ' + f(RING[4]) + ') / ' + f(RING[4]) + '));',
    '            col = mix(col, mix(col * 0.6 + rc * 0.08, rc * (0.9 + 0.1 * sin(t * 7.0)), lit), w * 0.95);',
    '            col += rc * lit * exp(-pow(rd / 7.0, 2.0)) * 0.3;',
    '        }',
    // fuel and oil: two holo bars under the sign (fuel cyan, oil violet; low fuel / hot oil red)
    '        vec2 bq = p - ' + v2(BARS) + ';',
    '        float row = bq.y < ' + f(BARS[4] - 4) + ' ? 0.0 : 1.0;',
    '        bq.y -= row * ' + f(BARS[4]) + ';',
    '        if (bq.x > -3.0 && bq.x < ' + f(BARS[2] + 3) + ' && bq.y > -3.0 && bq.y < ' + f(BARS[3] + 3) + ') {',
    '            float u = bq.x / ' + f(BARS[2]) + ', v = row < 0.5 ? u_nv.z : u_nv.w;',
    '            float inb = step(0.0, bq.x) * step(bq.x, ' + f(BARS[2]) + ') * step(0.0, bq.y) * step(bq.y, ' + f(BARS[3]) + ') * step(0.14, fract(u * ' + f(BARS[5]) + '));',
    '            vec3 bc = row < 0.5 ? vec3(0.3, 0.95, 1.0) : vec3(0.85, 0.45, 1.0);',
    '            float warn = row < 0.5 ? step(v, 0.125) * step(0.5, fract(t * 1.2)) : step(0.82, v);',
    '            bc = mix(bc, vec3(1.0, 0.2, 0.25), warn);',
    '            col = mix(col * 0.55 + vec3(0.01, 0.02, 0.06), mix(bc * 0.16, bc, seg(u, v, ' + f(BARS[5]) + ')), inb * 0.95 + (1.0 - inb) * 0.6);',
    '        }',
    '    }',
    // the sweep into / out of Sport Plus: the clouds of Gear 5 (white and violet), or the sunset's fire, from the left
    '    if (front > -9000.0) {',
    '        float n = sin(p.y * 0.045 + t * 2.0 + p.x * 0.01) * 0.5 + sin(p.y * 0.11 - t * 3.1 + p.x * 0.03) * 0.3 + sin(p.y * 0.21 + p.x * 0.07 + t * 5.0) * 0.2;',
    '        float d = p.x - front + 55.0 * n;',
    '        float body = smoothstep(150.0, 40.0, abs(d)), rim = smoothstep(150.0, 110.0, abs(d)) - body;',
    '        vec3 cc = u_g5.z > 0.5 ? mix(vec3(0.78, 0.62, 1.0), vec3(1.0, 0.98, 1.0), smoothstep(-0.4, 0.6, n)) : mix(vec3(0.9, 0.22, 0.05), vec3(1.0, 0.82, 0.35), smoothstep(-0.4, 0.6, n));',
    '        col = mix(col, cc, body * 0.96);',
    '        col += cc * rim * 0.6;',
    '    }',
    // the Waze window opening: a ring of sunset embers, or of violet light, round where it opens
    '    if (u_cb.x > 0.004) {',
    '        vec2 mq = (p - ' + v2([MAP_RECT[0] + MAP_RECT[2] / 2, MAP_RECT[1] + MAP_RECT[3] / 2]) + ') / ' + v2([MAP_RECT[2] / 2 + 26, MAP_RECT[3] / 2 + 26]) + ';',
    '        float md = abs(max(abs(mq.x), abs(mq.y)) - 1.0);',
    '        vec3 mc = sc > 0.5 ? vec3(0.8, 0.5, 1.0) : vec3(1.0, 0.55, 0.15);',
    '        col += mc * smoothstep(0.08, 0.0, md) * u_cb.x * (0.6 + 0.4 * sin(t * 6.0 + p.x * 0.05 + p.y * 0.05));',
    '    }',
    '    gl_FragColor = vec4(col, 1.0);',
    '}',
].join('\n');

// --- the One Piece Gear 5 HUD (hudw/layouts/g5, tools/gen_g5_hud.js) --------------------------------------------------------
// g5hud, one layer: Comfort and Sport the setting sun over the sea as the cluster's, its ring round the speed, its crown of
// rays the revs (lit from the left over the top, red at the top end), glints on the water under it, embers in Sport; Sport
// Plus Gear 5's ring of clouds round the speed, a neon crown for the revs (cyan to violet, the last two red), the drums of
// liberation beating out from it. Between them the same sweep as the cluster's: a band of Gear 5 clouds (or the sunset's
// fire, going back) crossing from the left. u_size: w, h, the sun's centre (layer px). u_h: the picture shown (0 sunset,
// 1 Gear 5), the revs 0..1 of the redline, Sport's heat 0..1, the sweep's front (layer px; < -9000 none). u_w.x: the
// picture the sweep brings. Premultiplied colour on the HUD's black (clear). No loops, no textures.
const HUD_R = 64, HUD_RAYS = [76, 104, 24];      // the ring's radius; the crown: inner and outer radius, rays (a third of the HUD's height)
const HUD_FS = [
    'precision highp float;',
    'uniform float u_clock;', 'uniform vec4 u_size;', 'uniform vec4 u_h;', 'uniform vec4 u_w;',
    'varying vec2 v_uv;',
    'float hs(float v) { return fract(sin(v * 12.9898) * 43758.5453); }',
    'vec4 over(vec4 o, vec3 c, float a) { return vec4(c * a, a) + o * (1.0 - a); }',
    'void main() {',
    '    vec2 S = u_size.xy, p = v_uv * S, q = p - u_size.zw;',
    '    float t = u_clock, revs = u_h.y, heat = u_h.z, front = u_h.w;',
    // the band's rolling centre line (also where one look gives way to the other, under its thickest part)
    '    float bn = sin(p.y * 0.06 + t * 2.0) * 0.5 + sin(p.y * 0.15 - t * 3.1) * 0.3 + sin(p.y * 0.29 + t * 5.0) * 0.2;',
    '    float bd = p.x - front + 22.0 * bn;',
    '    float sc = front > -9000.0 ? (bd < 0.0 ? u_w.x : 1.0 - u_w.x) : u_h.x;',
    '    float r = length(q), an = atan(q.x, -q.y), u = (an + 2.0944) / 4.1888;',
    '    float R = ' + f(HUD_R) + ', r0 = ' + f(HUD_RAYS[0]) + ', r1 = ' + f(HUD_RAYS[1]) + ', N = ' + f(HUD_RAYS[2]) + ';',
    '    float k = floor(u * N), fk = fract(u * N), lit = step(k + 0.5, revs * N + 0.5);',
    '    float inRays = step(0.0, u) * step(u, 1.0) * smoothstep(r0 - 2.0, r0 + 1.0, r) * smoothstep(r1 + 2.0, r1 - 1.0, r);',
    '    vec4 o = vec4(0.0);',
    '    if (sc < 0.5) {',
    '        vec3 sunc = mix(vec3(1.0, 0.72, 0.3), vec3(1.0, 0.4, 0.14), heat);',
    // the sun: a ring of light, its halo, a faint warm wash inside (the speed reads over it)
    '        float halo = exp(-pow((r - R) / 10.0, 2.0)) * (0.32 + 0.06 * sin(t * 0.8)) + step(r, R) * exp(-(R - r) / 26.0) * 0.12;',
    '        o = over(o, sunc, halo);',
    '        o = over(o, mix(sunc, vec3(1.0, 0.92, 0.7), 0.45), smoothstep(3.4, 1.2, abs(r - R)) * 0.95);',
    // its crown of rays: the revs
    '        if (inRays > 0.0) {',
    '            float ray = smoothstep(0.5, 0.3, abs(fk - 0.5)) * inRays;',
    '            vec3 rc = mix(vec3(1.0, 0.84, 0.4), vec3(1.0, 0.24, 0.1), smoothstep(0.62, 1.0, u));',
    '            o = over(o, rc * (0.94 + 0.06 * sin(t * 6.0 + k)), ray * mix(0.14 + 0.08 * heat, 0.95, lit));',
    '        }',
    // the sun's road on the sea under it: glints that come and go
    '        float sy = q.y - R - 8.0;',
    '        if (sy > 0.0 && sy < 26.0) {',
    '            float wdt = 64.0 - sy * 1.6, gc = floor(p.x / 9.0) + floor(sy / 4.0) * 17.0;',
    '            float g = step(0.55, hs(gc + floor(t * 3.0 + hs(gc) * 3.0))) * smoothstep(wdt, wdt - 10.0, abs(q.x)) * step(fract(sy / 4.0), 0.5);',
    '            o = over(o, sunc, g * (0.75 - sy / 40.0));',
    '        }',
    // Sport: embers rising round the sun
    '        if (heat > 0.0) {',
    '            vec2 eq = p + vec2(10.0 * sin(t * 0.7 + p.y * 0.02), 30.0 * t);',
    '            vec2 ec = floor(eq / 44.0), er = eq - ec * 44.0 - 22.0 - 12.0 * vec2(hs(ec.x + ec.y * 7.0) - 0.5, hs(ec.y + ec.x * 3.0) - 0.5);',
    '            float e = step(0.8, hs(ec.x * 5.3 + ec.y * 1.9)) * smoothstep(2.0, 0.5, length(er)) * step(R + 4.0, r);',
    '            o = over(o, vec3(1.0, 0.5, 0.16), e * heat * (0.6 + 0.4 * sin(t * 5.0 + ec.x)));',
    '        }',
    '    } else {',
    // Gear 5: a ring of clouds round the speed, rolling; violet light about it
    '        o = over(o, vec3(0.62, 0.42, 1.0), exp(-pow((r - R) / 16.0, 2.0)) * 0.3);',
    '        float bt = fract(t * 0.55), pr = R + 14.0 + bt * 96.0;',
    '        o = over(o, vec3(0.78, 0.56, 1.0), exp(-pow((r - pr) / 3.5, 2.0)) * (1.0 - bt) * 0.4 * step(R + 10.0, r));',
    '        float bump = 6.5 + 5.0 * abs(sin(an * 6.0 + t * 0.5)) + 2.5 * sin(an * 15.0 - t * 1.3);',
    '        float dd = r - R - 1.0, cl = smoothstep(bump, bump - 3.5, abs(dd));',
    '        vec3 cc = mix(vec3(0.7, 0.56, 1.0), vec3(1.0, 0.98, 1.0), smoothstep(-bump, bump * 0.4, dd + 2.0 * sin(an * 9.0 + t)));',
    '        o = over(o, cc, cl * 0.85);',
    // the neon crown: the revs
    '        if (inRays > 0.0) {',
    '            float seg = smoothstep(0.5, 0.36, abs(fk - 0.5)) * smoothstep(r0 + 4.0, r0 + 7.0, r) * smoothstep(r1 - 4.0, r1 - 7.0, r);',
    '            vec3 rc = mix(vec3(0.25, 0.95, 1.0), vec3(0.85, 0.35, 1.0), u);',
    '            rc = mix(rc, vec3(1.0, 0.2, 0.25), step(N - 2.0, k));',
    '            o = over(o, rc * (0.9 + 0.1 * sin(t * 7.0)), seg * mix(0.18, 0.95, lit));',
    '            o = over(o, rc, lit * inRays * exp(-pow((r - (r0 + r1) * 0.5) / 8.0, 2.0)) * 0.16);',
    '        }',
    '    }',
    // the sweep: the clouds of Gear 5 (white and violet), or the sunset's fire, from the left
    '    if (front > -9000.0) {',
    '        float n = bn, d = bd;',
    '        float fade = smoothstep(0.0, 46.0, p.x) * smoothstep(S.x, S.x - 46.0, p.x) * exp(-pow((p.y - u_size.w) / 150.0, 2.0));',
    '        float body = smoothstep(62.0, 18.0, abs(d)) * fade, rim = (smoothstep(62.0, 46.0, abs(d)) - smoothstep(62.0, 18.0, abs(d))) * fade;',
    '        vec3 bc = u_w.x > 0.5 ? mix(vec3(0.74, 0.58, 1.0), vec3(1.0, 0.98, 1.0), smoothstep(-0.4, 0.6, n)) : mix(vec3(0.95, 0.25, 0.06), vec3(1.0, 0.8, 0.35), smoothstep(-0.4, 0.6, n));',
    '        o = over(o, bc, body * 0.9);',
    '        o = over(o, bc, rim * 0.4);',
    '    }',
    '    gl_FragColor = o;',
    '}',
].join('\n');

// the sweep into / out of Sport Plus: how long it takes (env ANIMOTION_G5_S slows it for screenshots)
const WIPE_S = Number(process.env.ANIMOTION_G5_S) || 1.6;

module.exports = { g5sky: SKY_FS, g5hud: HUD_FS, WIPE_S, HUD_BAND: 70, layout: { LW, LH, AT_H, SUN, RAYS, FUEL, OIL, SIGN, RING, BARS, HEART, MAP_RECT, SPOT, HUD_R, HUD_RAYS } };
