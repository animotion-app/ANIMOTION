'use strict';
/**
 * Night Tree cluster theme (Dec 15 2026), ported from the owner's idv7lol theme "Dark_treer": his picture (a red maple
 * over a shrine on a rocky shore, a paper lantern, a man in a red cape sitting on the rocks, the full moon, a ship on the
 * sea) carried out to the whole panel, with a second maple painted in on the right (tools/bake_nt_art.py), growing from
 * the rocks there, with four paper lanterns hanging from it that are the gauges: speed (from the trunk's crook), revs and
 * gear (from the long bough over the top), fuel and oil (from the low bough). The owner: "the tree the leaves the waves
 * the boat need to be animated ... a small gust of wind is hitting everything in frame ... the man on the left ... cape
 * moving. can the moon the back have a glow".
 *
 *   ntsky   the whole panel above the bottom strip (1920 x 660), one R8 atlas (hud/art/nt-sky): the picture (brightness +
 *           half-size colour) with, drawn over it here, all on one wind: gusts that cross the panel from the right to
 *           the left now and then (more and stronger in Sport, and with the speed) over a light steady breeze. The two
 *           maples' leaves and twigs sway in it (the wind map, how much each point gives), red leaves blow across the
 *           panel with the gusts, the man's cape (lifted off: the shore behind it filled in) ripples out to the left, the
 *           sea's swell rolls and the moon's path glitters on it, the foam bursts at the rocks on the right, the ship rides
 *           the swell (lifted off too), the lanterns flicker and the moon glows. The four gauge lanterns: their bands of
 *           paper (one between two ribs) light up from the bottom with the value (bright, warm), the rest stay dimly lit;
 *           the revs' top bands and low fuel / hot oil red. Sport: a blood-red moon glow, the gauge lanterns' light
 *           deeper red, the wind stronger. The Waze window (BC button): a swirl of leaves round where it opens.
 *
 * The numbers are text widgets in the owner's font (traced from his font sheet: hud/fonts/nt_*), in dark ink on the
 * lantern paper as the kanji on his lantern. Placed by tools/gen_nt_cluster.js from the geometry below.
 *
 * Atlas (R8, 1920 x AT_H): rows 0..659 brightness; 660..989 colour (Cb | Cr, half size); WROW..WROW+329 the wind's map
 * (half size; left the sway 0..1, right the sea: 128..255 water, 1..127 foam by its phase); from R0 the cape (Y | A |
 * Cb Cr) and the ship (Y | A | Cb Cr).
 * uniforms: u_ctex, u_clock (s), u_cm (sport 0..1, speed 0..1, revs 0..1, 0), u_cb (the Waze window: its swirl 0..1, the
 * window 0..1, 0, 0), u_nv (the lanterns' values 0..1: speed, revs, fuel, oil)
 */

const LW = 1920, LH = 660;
const AT_H = 1320, WROW = 990;
const PIC = [0.9375, 0, -20];                                   // the picture (2048 x 768) on the panel: scale, x, y
// the gauge lanterns: centre x, y, half width, half height, bands (gauge segments), where the cord hangs from (y)
const LAMPS = { speed: [1790, 360, 92, 112, 10, 150], rpm: [1535, 168, 70, 86, 10, 34], fuel: [1466, 566, 46, 56, 6, 474], oil: [1614, 566, 46, 56, 6, 470] };
// the owner's own lantern by the shrine (it flickers) and the moon
const OLD_LAMP = [478, 296, 40, 58];
const MOON = [1068, 130, 108];
// the right maple's boughs (panel px): cubic / quadratic beziers and their width at either end (tools/bake_nt_art.py)
const TREE = {
    boughs: [
        { p: [[1868, 720], [1940, 490], [1826, 300], [1806, 118]], w: [80, 30] },            // the trunk, up from the rocks
        { p: [[1866, 690], [1810, 650], [1748, 650]], w: [36, 8] },                           // a root over the rocks
        { p: [[1812, 150], [1726, 52], [1566, 14], [1396, 70]], w: [30, 7] },                  // the long bough over the top
        { p: [[1700, 46], [1664, 6], [1604, -14]], w: [10, 3] },
        { p: [[1470, 46], [1436, 14], [1380, 4]], w: [8, 2] },
        { p: [[1586, 24], [1560, 70], [1500, 92]], w: [7, 2] },
        { p: [[1830, 250], [1806, 186], [1770, 146]], w: [18, 6] },                           // the crook the speed lantern hangs from
        { p: [[1888, 488], [1780, 454], [1640, 466], [1404, 474]], w: [28, 6] },               // the low bough under the gear box
        { p: [[1660, 462], [1620, 500], [1572, 508]], w: [6, 2] },
        { p: [[1850, 118], [1880, 60], [1930, 30]], w: [14, 4] },
    ],
};
// the moving parts: their boxes on the panel, and where they sit in the atlas
const CAPE = [370, 360, 390, 230];
const SHIP = [1118, 320, 142, 200];
const HORIZON = 500;                                            // the sea's horizon on the panel
// the Waze window: a treasure map over the sea between the man and the lanterns (hud.js "scroll": parchment, rollers top
// and foot), 560 x 320 since Dec 17 2026 (the owner: "have it a decent size"; it was 300 x 300 in a glow)
const MAP_RECT = [815, 160, 560, 320];
// the text on the lanterns (centres, panel px)
const SPOT = { speed: [1790, 342], unit: [1790, 420], rpm: [1535, 214], gear: [1535, 150], fuel: [1466, 553], fuelL: [1466, 590], oil: [1614, 553], oilL: [1614, 590] };

const f = (n) => (+n).toFixed(4);
// the lanterns' swing (radians; + turns the lantern's foot to the left), the same in the shader (SWAY_GLSL) and in hud.js,
// which moves the lantern's numbers with it: no hash (the GPU's would differ), only sin / exp of the clock. storm: Comfort
// 0, Sport 0.45, Sport Plus 1 (the owner, Dec 15 2026: "for sports plus can the wind be much stronger ... laterns swaying
// harder"); a lantern swings on its own beat and is pushed left as a gust goes by.
const ORDER = ['speed', 'rpm', 'fuel', 'oil'];
const gustS = (x, tG) => { const d = (x - (2300 - (tG - Math.floor(tG)) * 3400)) / 520; return Math.exp(-d * d); };
function sway(i, t, tS, tG, st) {
    const L = LAMPS[ORDER[i]], A = 0.012 + (0.11 - 0.012) * st, a = (1.3 * t + 1.1 * tS) * (1 + 0.13 * i), ph = i * 1.9;
    return A * (Math.sin(a + ph) + 0.45 * Math.sin(a * 1.83 + ph * 2.1)) + (0.02 + 0.08 * st) * gustS(L[0], tG);
}
const SWAY_GLSL = [
    'float gustS(float x, float tG) { float d = (x - (2300.0 - fract(tG) * 3400.0)) / 520.0; return exp(-d * d); }',
    'float sway(float i, float x, float t, float tS, float tG, float st) {',
    '    float A = 0.012 + 0.098 * st, a = (1.3 * t + 1.1 * tS) * (1.0 + 0.13 * i), ph = i * 1.9;',
    '    return A * (sin(a + ph) + 0.45 * sin(a * 1.83 + ph * 2.1)) + (0.02 + 0.08 * st) * gustS(x, tG);',
    '}',
].join('\n');
const v2 = (a) => 'vec2(' + f(a[0]) + ', ' + f(a[1]) + ')';
const LANTERN = (k, i) => {
    const L = LAMPS[k];
    return '    col = lantern(col, p, vec4(' + f(L[0]) + ', ' + f(L[1]) + ', ' + f(L[2]) + ', ' + f(L[3]) + '), vec2(' + f(L[4]) + ', ' + f(L[5]) + '), u_nv.' + 'xyzw'[i] + ', ' + (k === 'rpm' ? '2.0' : k === 'fuel' ? '-1.0' : k === 'oil' ? '1.0' : '0.0') + ', sport, t, u_ns.y * sway(' + f(i) + ', ' + f(L[0]) + ', t, tS, tG, st));';
};

const SKY_FS = [
    'precision highp float;',
    'uniform sampler2D u_ctex;', 'uniform float u_clock;', 'uniform vec4 u_cm;', 'uniform vec4 u_cb;', 'uniform vec4 u_nv;', 'uniform vec4 u_ns;', 'uniform vec4 u_nw;',
    'varying vec2 v_uv;',
    'float tx(vec2 px) { return texture2D(u_ctex, px / vec2(' + f(LW) + ', ' + f(AT_H) + ')).r; }',
    'vec3 ycc(float y, float cb, float cr) { cb -= 0.5; cr -= 0.5; return vec3(y + 1.402 * cr, y - 0.344136 * cb - 0.714136 * cr, y + 1.772 * cb); }',
    'float hs(float v) { return fract(sin(v * 12.9898) * 43758.5453); }',
    'vec3 pic(vec2 q) {',
    '    q = clamp(q, vec2(0.5), vec2(' + f(LW - 0.5) + ', ' + f(LH - 0.5) + '));',
    '    vec2 h = clamp(q * 0.5, vec2(0.5), vec2(959.5, 329.5));',
    '    return ycc(tx(q), tx(vec2(h.x, 660.0 + h.y)), tx(vec2(960.0 + h.x, 660.0 + h.y)));',
    '}',
    // the wind at x: a light breeze, and a gust now and then crossing from the right to the left (two, out of step), each
    // its own strength; stronger in Sport and with the speed (u_cm)
    'float gust(float x, float k, float off) {',
    '    k += off; float n = floor(k);',
    '    float d = (x - (2300.0 - fract(k) * 3400.0)) / 520.0;',
    '    return exp(-d * d) * (0.55 + 0.45 * hs(n + off));',
    '}',
    'float wind(float x, float t, float tS, float tG, float st, float spd) {',
    '    return 0.22 + 0.55 * st + (0.10 + 0.2 * st) * sin(0.7 * t + 1.6 * tS + x * 0.002) + (gust(x, tG, 0.0) + 0.8 * gust(x, tG * 0.73, 0.37)) * (0.9 + 1.4 * st + 0.4 * spd);',
    '}',
    // a red maple leaf, r its size, a its turn: 0..1 inside
    'float leaf(vec2 q, float r, float a) {',
    '    float c = cos(a), s = sin(a); q = vec2(c * q.x - s * q.y, s * q.x + c * q.y) / r;',
    '    float rr = length(q), an = atan(q.y, q.x);',
    '    float lobe = 0.45 + 0.55 * pow(abs(cos(an * 2.5)), 0.8) * smoothstep(-1.2, 0.2, q.y);',
    '    return smoothstep(lobe, lobe - 0.18, rr) + step(abs(q.x), 0.07) * step(0.0, q.y) * step(q.y, 1.05);',
    '}',
    SWAY_GLSL,
    // a gauge lantern, drawn here (it swings): a barrel of paper on ribs as the owner's lantern, yellow-white where the flame
    // is, orange to deep red at the sides, dark caps, a cord up to its bough (pv: bands, the cord's top y), its light on what
    // is near; th its swing. Its bands light up from the bottom with v (the band v reaches partly); warn: 2 the top two
    // bands red (revs), -1 the bottom band red and blinking when low (fuel), 1 all red over 0.82 (oil)
    'vec3 lantern(vec3 col, vec2 p, vec4 L, vec2 pv, float v, float warn, float sport, float t, float th) {',
    '    vec2 o = p - vec2(L.x, pv.y);',
    '    float c = cos(th), s = sin(th);',
    '    vec2 r = vec2(c * o.x + s * o.y, -s * o.x + c * o.y) + vec2(L.x, pv.y);',
    '    vec2 g = (r - L.xy) / (L.zw * vec2(2.4, 2.1));',
    '    float gd = dot(g, g);',
    '    if (gd > 4.0) return col;',
    '    float fl = 0.94 + 0.04 * sin(t * 13.0 + L.x) + 0.03 * sin(t * 7.3 + L.y);',
    '    vec3 glowc = mix(vec3(1.0, 0.42, 0.12), vec3(1.0, 0.16, 0.08), sport);',
    '    col += glowc * exp(-gd) * smoothstep(4.0, 1.4, gd) * (0.34 + 0.26 * v) * fl * (1.0 - col * 0.7);',
    // the cord
    '    if (r.y > pv.y && r.y < L.y - L.w * 0.9) col = mix(col, vec3(0.05, 0.05, 0.06), smoothstep(1.6, 0.6, abs(r.x - L.x)));',
    '    vec2 q = (r - L.xy) / L.zw;',
    '    float hw = sqrt(max(1.0 - q.y * q.y * 0.9216, 0.0)) * 0.98 + 0.02;',
    // the caps, top and bottom: dark lacquer with a warm rim
    '    float capY = abs(abs(q.y) - 0.93) * L.w, capX = abs(q.x) * L.z;',
    '    if (capY < max(3.0, L.w * 0.075) && capX < L.z * 0.52) {',
    '        float rim = smoothstep(2.5, 0.5, abs(capY - max(3.0, L.w * 0.075) + 1.5));',
    '        return mix(vec3(0.04, 0.03, 0.02), vec3(0.45, 0.20, 0.07) * fl, rim * 0.8);',
    '    }',
    '    float inside = clamp((hw - abs(q.x)) * L.z / 1.2, 0.0, 1.0) * clamp((0.93 - abs(q.y)) * L.w / 1.2, 0.0, 1.0);',
    '    if (inside <= 0.0) return col;',
    '    float qq = clamp(abs(q.x) / hw, 0.0, 1.0);',
    '    float heat = clamp(1.0 - pow(qq, 1.6), 0.0, 1.0) * (0.78 + 0.22 * clamp(1.0 - abs(q.y + 0.15), 0.0, 1.0));',
    '    vec3 core = vec3(1.0, 0.88, 0.47), mid = vec3(0.965, 0.51, 0.12), edge = vec3(0.59, 0.16, 0.07);',
    '    vec3 pc = heat > 0.5 ? mix(mid, core, pow((heat - 0.5) / 0.5, 1.5)) : mix(edge, mid, heat / 0.5);',
    '    pc *= 0.93 + 0.08 * hs(floor(r.x) * 1.31 + floor(r.y) * 7.7) + 0.05 * hs(floor(r.x * 0.5) + 3.1);',
    '    float bnd = (0.93 - q.y) / 1.86 * pv.x, b = floor(bnd);',
    '    float rib = exp(-pow((bnd - floor(bnd + 0.5)) / 0.06, 2.0));',
    '    pc *= 1.0 - 0.32 * rib;',
    '    float lit = clamp(v * pv.x - b, 0.0, 1.0);',
    '    vec3 on = min(pc * vec3(1.16, 1.12, 1.0) * fl + vec3(0.06, 0.04, 0.0), vec3(1.0));',
    '    on = mix(on, on * vec3(1.12, 0.52, 0.36) + vec3(0.06, 0.0, 0.0), sport * 0.85);',
    '    float red = 0.0;',
    '    if (warn > 1.5) red = step(pv.x - 2.0, b);',
    '    else if (warn < -0.5) red = step(b, 0.0) * step(v, 0.125) * (0.6 + 0.4 * step(fract(t * 1.2), 0.5));',
    '    else if (warn > 0.5) red = step(0.82, v);',
    '    on = mix(on, vec3(1.0, 0.16, 0.10) * (0.75 + 0.25 * fl) + pc * 0.12, red * 0.85);',
    '    vec3 off = pc * vec3(0.70, 0.56, 0.44) * (0.92 + 0.08 * fl);',
    '    return mix(col, mix(off, on, lit), inside);',
    '}',
    'void main() {',
    '    vec2 p = v_uv * vec2(' + f(LW) + ', ' + f(LH) + ');',
    '    float t = u_clock, sport = u_cm.x, spd = u_cm.y, st = u_ns.x, tS = u_ns.z, tG = u_ns.w;',
    '    vec2 h = floor(p * 0.5) + 0.5;',
    '    float code = floor(tx(vec2(h.x, ' + f(WROW) + ' + h.y)) * 255.0 + 0.5);',
    '    float sea = floor(tx(vec2(960.0 + h.x, ' + f(WROW) + ' + h.y)) * 255.0 + 0.5);',
    '    float w = wind(p.x, t, tS, tG, st, spd);',
    '    vec2 q = p;',
    // the leaves and twigs: pushed left by the wind, fluttering (a little more where the wind is strong)
    '    if (code > 0.5 && code < 100.5) {',
    '        float a = code / 100.0;',
    '        float fx = sin(t * 3.1 + p.x * 0.021 + p.y * 0.033) + 0.6 * sin(t * 5.7 + p.y * 0.05);',
    '        q += a * vec2(min(5.5 * w, 11.0) + 1.4 * fx * min(0.4 + w, 1.6) * (1.0 + 1.2 * st), (1.6 + 2.0 * st) * sin(4.3 * t + 3.0 * tS + p.x * 0.047) * (0.3 + w) - 1.2 * w);',
    // the cape: a ripple running out along it to the tail (left), bigger in the gusts
    '    } else if (code > 100.5 && code < 200.5) {',
    '        float a = (code - 101.0) / 99.0;',
    '        float d = (700.0 - p.x) / 46.0 + (p.y - 420.0) / 70.0, wc = clamp(w, 0.0, 1.2);',
    // (its own speed, the storm only adding storm time: t x (a + b x wind) raced as the gusts came and went, 1.9.80)
    '        float ph = 4.4 * t + 2.2 * tS;',
    '        q += a * vec2((2.0 + 3.2 * wc) * sin(ph - d) + 0.9 * sin(2.0 * ph - 2.3 * d + 0.7), (0.5 + 0.7 * wc) * sin(ph - d + 1.3));',
    // the ship rides the swell: up and down and a slow roll
    '    } else if (code > 200.5) {',
    '        float a = (code - 201.0) / 54.0, r = (0.013 + 0.035 * st) * sin(0.83 * t + 0.6 * tS + 1.0);',
    '        vec2 o = p - vec2(1186.0, 505.0);',
    '        vec2 rot = vec2(cos(r) * o.x - sin(r) * o.y, sin(r) * o.x + cos(r) * o.y);',
    '        q += a * (o - rot + vec2(0.0, (2.6 + 4.5 * st) * sin(1.15 * t + 0.9 * tS)));',
    '    }',
    // the sea: the swell rolls (more toward the shore), the gusts ruffle it
    '    float wa = sea > 127.5 ? (sea - 128.0) / 127.0 : 0.0;',
    '    if (wa > 0.0) {',
    '        float dep = clamp((p.y - ' + f(HORIZON) + ') / 140.0, 0.0, 1.0);',
    '        q += wa * (0.4 + dep) * (1.0 + 1.3 * st) * vec2(2.4 * sin(p.y * 0.31 - (1.6 * t + 1.4 * tS) + p.x * 0.004) + 0.8 * w * sin(p.x * 0.05 - t * 3.0) + 1.6 * st * sin(p.x * 0.11 + p.y * 0.6 - t * 5.0), 1.3 * sin(p.x * 0.028 + t * 1.25 + p.y * 0.21) + 1.2 * st * sin(p.x * 0.09 - t * 4.2));',
    '    }',
    // the owner\'s lantern by the shrine swings on its cord too (harder in the storm)
    '    vec2 lo = p - ' + v2([OLD_LAMP[0], OLD_LAMP[1] - OLD_LAMP[3] - 4]) + ';',
    '    float lw = smoothstep(1.35, 0.95, length((p - ' + v2(OLD_LAMP) + ') / vec2(' + f(OLD_LAMP[2]) + ', ' + f(OLD_LAMP[3]) + ')));',
    '    if (lw > 0.0) {',
    '        float th = (0.02 + 0.09 * st) * (sin(1.2 * t + 1.0 * tS) + 0.4 * sin(t * 2.3 + 1.0)) + (0.02 + 0.06 * st) * gustS(' + f(OLD_LAMP[0]) + ', tG);',
    '        float c = cos(th), s = sin(th);',
    '        q = mix(q, vec2(c * lo.x + s * lo.y, -s * lo.x + c * lo.y) + ' + v2([OLD_LAMP[0], OLD_LAMP[1] - OLD_LAMP[3] - 4]) + ', lw);',
    '    }',
    '    vec3 col = pic(q);',
    '    if (wa > 0.0) {',
    // the moon's path on the water glitters
    '        float dep = clamp((p.y - ' + f(HORIZON) + ') / 140.0, 0.0, 1.0);',
    '        vec2 gc = floor(vec2(p.x / 6.0, p.y / 3.0));',
    '        float gl = step(0.93, hs(gc.x * 7.1 + gc.y * 13.7 + floor(t * 6.0 + hs(gc.x + gc.y * 3.0) * 6.0)));',
    '        float path = exp(-pow((p.x - ' + f(MOON[0] + 30) + ') / (70.0 + 90.0 * dep), 2.0));',
    '        col += wa * gl * path * vec3(1.0, 0.86, 0.6) * mix(0.55, 0.35, sport) * mix(vec3(1.0), vec3(1.0, 0.4, 0.3), sport);',
    // a gust darkens the water where it passes (cat\'s paws)
    '        col *= 1.0 - wa * 0.10 * clamp(w - 0.4, 0.0, 1.0) * (0.5 + 0.5 * sin(p.x * 0.09 + p.y * 0.4 - t * 6.0));',
    // the storm: whitecaps breaking on the crests, here and there
    '        if (st > 0.01) {',
    '            float crest = sin(p.x * 0.045 + p.y * 0.55 - t * 4.0 + sin(p.x * 0.013 + t) * 2.0);',
    '            vec2 wc = floor(vec2(p.x / 26.0, p.y / 7.0));',
    '            float cap = smoothstep(0.82, 0.98, crest) * step(0.55, hs(wc.x * 3.3 + wc.y * 9.1 + floor(t * 1.5 + hs(wc.x) * 3.0)));',
    '            col = mix(col, vec3(0.78, 0.82, 0.86) * (0.6 + 0.4 * dep), cap * wa * st * (0.35 + 0.5 * dep));',
    '        }',
    '    }',
    // the foam at the rocks: bursts that run along it, one wave after another
    '    if (sea > 0.5 && sea < 127.5) {',
    '        float ph = (sea - 1.0) / 126.0;',
    '        float a = 0.95 * t + 1.4 * tS, b = pow(max(sin(a - ph * 3.5), 0.0), 5.0 - 3.0 * st) + 0.6 * pow(max(sin(a - ph * 3.5 - 2.2), 0.0), 8.0 - 5.0 * st);',
    '        col = mix(col * 0.70, min(col * 1.45 + 0.18, vec3(1.0)), clamp(b, 0.0, 1.0));',
    '    }',
    // the moon glows (Sport: a blood moon)
    '    float md = length(p - ' + v2(MOON) + ');',
    '    float halo = exp(-max(md - ' + f(MOON[2] * 0.92) + ', 0.0) / 46.0) * 0.30 + exp(-max(md - ' + f(MOON[2]) + ', 0.0) / 170.0) * 0.16;',
    '    halo *= 0.88 + 0.12 * sin(t * 0.6);',
    '    vec3 mc = mix(vec3(1.0, 0.86, 0.58), vec3(1.0, 0.22, 0.12), sport);',
    '    col = mix(col, col * mix(vec3(1.0), vec3(1.25, 0.55, 0.42), sport * 0.8), smoothstep(' + f(MOON[2] + 4) + ', ' + f(MOON[2] - 8) + ', md));',
    '    col += mc * halo * step(' + f(MOON[2] * 0.9) + ', md) * (1.0 - col * 0.6);',
    // the owner\'s lantern by the shrine flickers, and glows on what is near
    '    vec2 ol = (p - ' + v2(OLD_LAMP) + ') / vec2(' + f(OLD_LAMP[2]) + ', ' + f(OLD_LAMP[3]) + ');',
    '    float olf = 0.9 + (0.07 + 0.06 * st) * sin(t * 11.0) + 0.05 * sin(t * 17.3 + 1.0) + 0.04 * sin(t * 3.1);',
    '    col *= mix(1.0, olf, smoothstep(1.1, 0.8, length(ol)));',
    '    col += vec3(1.0, 0.55, 0.2) * exp(-dot(ol, ol) / 6.0) * 0.06 * (olf - 0.85) * 6.0;',
    // the gauge lanterns
    // the gauge lanterns: the nearest one to this pixel is drawn (one call: the compiler inlines each call)
    '    vec4 GL = vec4(0.0); vec2 GP = vec2(0.0); float GV = 0.0, GW = 0.0, GI = 0.0, gbest = 1e9, gd;',
    '    gd = length((p - ' + v2(LAMPS.speed) + ') / vec2(' + f(LAMPS.speed[2]) + ', ' + f(LAMPS.speed[3]) + '));',
    '    if (gd < gbest) { gbest = gd; GL = vec4(' + LAMPS.speed.slice(0, 4).map(f).join(', ') + '); GP = vec2(' + f(LAMPS.speed[4]) + ', ' + f(LAMPS.speed[5]) + '); GV = u_nv.x; GW = 0.0; GI = 0.0; }',
    '    gd = length((p - ' + v2(LAMPS.rpm) + ') / vec2(' + f(LAMPS.rpm[2]) + ', ' + f(LAMPS.rpm[3]) + '));',
    '    if (gd < gbest) { gbest = gd; GL = vec4(' + LAMPS.rpm.slice(0, 4).map(f).join(', ') + '); GP = vec2(' + f(LAMPS.rpm[4]) + ', ' + f(LAMPS.rpm[5]) + '); GV = u_nv.y; GW = 2.0; GI = 1.0; }',
    '    gd = length((p - ' + v2(LAMPS.fuel) + ') / vec2(' + f(LAMPS.fuel[2]) + ', ' + f(LAMPS.fuel[3]) + '));',
    '    if (gd < gbest) { gbest = gd; GL = vec4(' + LAMPS.fuel.slice(0, 4).map(f).join(', ') + '); GP = vec2(' + f(LAMPS.fuel[4]) + ', ' + f(LAMPS.fuel[5]) + '); GV = u_nv.z; GW = -1.0; GI = 2.0; }',
    '    gd = length((p - ' + v2(LAMPS.oil) + ') / vec2(' + f(LAMPS.oil[2]) + ', ' + f(LAMPS.oil[3]) + '));',
    '    if (gd < gbest) { gbest = gd; GL = vec4(' + LAMPS.oil.slice(0, 4).map(f).join(', ') + '); GP = vec2(' + f(LAMPS.oil[4]) + ', ' + f(LAMPS.oil[5]) + '); GV = u_nv.w; GW = 1.0; GI = 3.0; }',
    '    if (gbest < 4.6) col = lantern(col, p, GL, GP, GV, GW, sport, t, u_ns.y * sway(GI, GL.x, t, tS, tG, st));',
    // leaves blowing across in the gusts (right to left, tumbling), more of them where the wind is strong
    '    if (p.y < 640.0) {',
    '        vec2 fq = p + vec2(150.0 * t + 380.0 * tS, -(34.0 * t + 60.0 * tS));',
    '        vec2 c = floor(fq / 92.0), r = fq - c * 92.0;',
    '        float hv = hs(c.x * 3.7 + c.y * 17.3);',
    '        float there = smoothstep(0.0, 0.25, w - 0.35 - hv * 0.9) * step(0.55 - 0.3 * st, hs(c.x * 5.1 + c.y * 1.7));',
    '        if (there > 0.0) {',
    '            vec2 lc = vec2(20.0 + 52.0 * hs(hv * 9.1), 20.0 + 52.0 * hs(hv * 4.3)) + vec2(6.0 * sin(t * 2.3 + hv * 6.0), 8.0 * sin(t * 1.7 + hv * 9.0));',
    '            float lf = leaf(r - lc, 6.0 + 4.0 * hs(hv * 2.2), (2.0 + 3.0 * hv) * (t + 2.0 * tS) + hv * 6.0);',
    '            col = mix(col, mix(vec3(0.55, 0.04, 0.03), vec3(0.95, 0.16, 0.08), hs(hv * 7.7)), clamp(lf, 0.0, 1.0) * there * 0.95);',
    '        }',
    '    }',
    // the drive mode changes (u_nw.x the gust's progress 0..1, -1 none; hud.js _driveMode): a flurry of the right maple's
    // leaves blows off it and brushes across the whole panel from the right to the left, big and close, tumbling
    '    if (u_nw.x >= 0.0) {',
    '        float fx = p.x - (2050.0 - u_nw.x * 3300.0);',
    '        float dens = smoothstep(0.0, 220.0, fx) * smoothstep(1250.0, 700.0, fx);',
    '        if (dens > 0.0) {',
    '            vec2 lq = vec2(fx, p.y + 26.0 * sin(fx * 0.006 + t * 1.3));',
    '            vec2 c = floor(lq / vec2(92.0, 84.0)), r = lq - c * vec2(92.0, 84.0);',
    '            float hv = hs(c.x * 7.3 + c.y * 13.1 + 2.0);',
    '            if (hv < 0.3 + 0.7 * dens) {',
    '                vec2 lc = vec2(30.0 + 32.0 * hs(hv * 5.3), 28.0 + 28.0 * hs(hv * 8.9));',
    '                float lf = leaf(r - lc, 18.0 + 16.0 * hs(hv * 3.7), t * (5.0 + 4.0 * hv) + hv * 9.0);',
    '                vec3 lcol = mix(vec3(0.62, 0.05, 0.03), vec3(1.0, 0.30, 0.08), hs(hv * 11.3));',
    '                col = mix(col, lcol, clamp(lf, 0.0, 1.0) * 0.97);',
    '            }',
    '        }',
    '    }',
    // the Waze window opening (BC): a swirl of red leaves round where it opens, gone once it is open
    // as it opens only: the swirl grows with the widening (u_cb.x) and goes as the scroll unrolls (u_cb.y), the same back
    // when it shuts (the owner, Dec 17 2026: "luffy keeps his opening waze animation running": it ran all the map was open)
    '    float sw = u_cb.x * (1.0 - u_cb.y);',
    '    if (sw > 0.004) {',
    '        vec2 mq = p - ' + v2([MAP_RECT[0] + MAP_RECT[2] / 2, MAP_RECT[1] + MAP_RECT[3] / 2]) + ';',
    '        vec2 rq = vec2(cos(t * 1.8), sin(t * 1.8));',
    '        vec2 mr = vec2(mq.x * rq.x + mq.y * rq.y, -mq.x * rq.y + mq.y * rq.x);',
    '        float rr = length(mq), k = floor(atan(mr.y, mr.x) / 0.3491), a0 = (k + 0.5) * 0.3491;',
    // round the scroll (its rollers included), not a circle: the border along the leaf's own direction, a little out
    '        float aw = a0 + t * 1.8;',
    '        vec2 cs = abs(vec2(cos(aw), sin(aw))) + 0.001;',
    '        float R = min(' + f(MAP_RECT[2] / 2 + 42) + ' / cs.x, ' + f(MAP_RECT[3] / 2 + 34) + ' / cs.y) + 26.0 + 16.0 * sin(k * 1.7 + t);',
    '        vec2 d = mr - vec2(cos(a0), sin(a0)) * R;',
    '        float lf = leaf(d, 9.0, t * 4.0 + k);',
    '        col = mix(col, vec3(0.9, 0.12, 0.07), clamp(lf, 0.0, 1.0) * sw * step(abs(rr - R), 40.0));',
    '    }',
    '    gl_FragColor = vec4(col, 1.0);',
    '}',
].join('\n');

// --- the One Piece Luffy HUD (hudw/layouts/nt, nt_sport) -------------------------------------------------------------------
// nthud, one shader for two layers (u_size.z the part): 0 the lantern: a paper lantern as the cluster's, hanging from a maple
// twig with a few leaves, swinging in the wind, red leaves drifting down past it; 1 (Sport) the rev counter: a string of
// small lanterns across the top, lit from the left with the revs (u_h.y), the last two red. u_h: sport, revs 0..1, the
// storm (0 / 0.45 / 1, as the cluster's), the flurry of leaves on a change of mode (0..1, -1 none). Premultiplied colour on
// the HUD's black (clear). Motions: t * a, the storm only in how far things swing (no t * storm).
const HUD_FS = [
    'precision highp float;',
    'uniform float u_clock;', 'uniform vec4 u_size;', 'uniform vec4 u_h;',
    'varying vec2 v_uv;',
    'float hs(float n) { return fract(sin(n * 12.9898) * 43758.5453); }',
    'float leaf(vec2 q, float r, float a) {',
    '    float c = cos(a), s = sin(a); q = vec2(c * q.x - s * q.y, s * q.x + c * q.y) / r;',
    '    float rr = length(q), an = atan(q.y, q.x);',
    '    float lobe = 0.45 + 0.55 * pow(abs(cos(an * 2.5)), 0.8) * smoothstep(-1.2, 0.2, q.y);',
    '    return smoothstep(lobe, lobe - 0.22, rr);',
    '}',
    // a paper lantern centred at c (half w, half h), nb bands, lit: how many bands lit (from the bottom), red from band rb
    'vec4 lamp(vec2 p, vec2 c, vec2 hw, float nb, float lit, float rb, float sport, float t) {',
    '    vec2 q = (p - c) / hw;',
    '    float fl = 0.93 + 0.05 * sin(t * 13.0 + c.x) + 0.03 * sin(t * 7.3 + c.y);',
    '    float halo = exp(-dot(q, q) * 0.55) * (0.22 + 0.18 * min(lit, 1.0)) * fl;',
    '    vec3 glowc = mix(vec3(1.0, 0.5, 0.16), vec3(1.0, 0.2, 0.1), sport);',
    '    vec4 o = vec4(glowc * halo, halo);',
    '    float half_ = sqrt(max(1.0 - q.y * q.y * 0.92, 0.0)) * 0.98 + 0.02;',
    '    float inside = clamp((half_ - abs(q.x)) * hw.x / 1.2, 0.0, 1.0) * clamp((0.93 - abs(q.y)) * hw.y / 1.2, 0.0, 1.0);',
    '    float capY = abs(abs(q.y) - 0.93) * hw.y;',
    '    if (capY < max(2.0, hw.y * 0.08) && abs(q.x) < 0.52) return vec4(vec3(0.5, 0.24, 0.08) * fl, 1.0);',
    '    if (inside <= 0.0) return o;',
    '    float heat = clamp(1.0 - pow(clamp(abs(q.x) / half_, 0.0, 1.0), 1.6), 0.0, 1.0);',
    '    vec3 pc = heat > 0.5 ? mix(vec3(0.97, 0.53, 0.13), vec3(1.0, 0.9, 0.55), (heat - 0.5) * 2.0) : mix(vec3(0.62, 0.17, 0.07), vec3(0.97, 0.53, 0.13), heat * 2.0);',
    '    float bnd = (0.93 - q.y) / 1.86 * nb, b = floor(bnd);',
    '    pc *= 1.0 - 0.3 * exp(-pow((bnd - floor(bnd + 0.5)) / 0.07, 2.0));',
    '    vec3 on = mix(pc * fl, vec3(1.0, 0.18, 0.1) * fl, step(rb, b) * 0.85);',
    '    on = mix(on, on * vec3(1.1, 0.55, 0.4) + vec3(0.06, 0.0, 0.0), sport * 0.7);',
    '    vec3 off = pc * 0.32;',
    '    float on_ = clamp(lit - b, 0.0, 1.0);',
    '    vec3 col = mix(off, on, on_);',
    '    float a = mix(0.55, 1.0, on_) * inside;',
    '    return vec4(col * a, a) + o * (1.0 - a);',
    '}',
    'vec4 over(vec4 o, vec3 c, float a) { return vec4(c * a, a) + o * (1.0 - a); }',
    'void main() {',
    '    vec2 S = u_size.xy, p = v_uv * S;',
    '    float t = u_clock, sport = u_h.x, st = u_h.z;',
    '    vec4 o = vec4(0.0);',
    '    if (u_size.z < 0.5) {',
    // the twig across the top, its leaves, the cord and the lantern
    '        float cx = S.x * 0.42, top = 16.0;',
    '        float th = (0.035 + 0.12 * st) * (sin(t * 1.35) + 0.4 * sin(t * 2.47 + 1.0));',
    '        float ty = top + 7.0 * (p.x / S.x) * (p.x / S.x) - 6.0 * p.x / S.x;',
    '        o = over(o, vec3(0.42, 0.2, 0.09), smoothstep(3.4, 1.6, abs(p.y - ty)) * step(p.x, S.x * 0.9) * 0.9);',
    '        for (int i = 0; i < 3; i++) {',
    '            float fi = float(i), lx = S.x * (0.14 + 0.3 * fi);',
    '            vec2 lc = vec2(lx, top + 9.0 + 2.0 * sin(t * (1.7 + fi * 0.3) + fi));',
    '            o = over(o, mix(vec3(0.75, 0.08, 0.04), vec3(1.0, 0.32, 0.1), hs(fi + 3.0)), leaf(p - lc, 9.0, 3.1 + 0.25 * sin(t * 1.6 + fi * 2.0) * (1.0 + st)));',
    '        }',
    '        vec2 o2 = p - vec2(cx, top);',
    '        float c = cos(th), s = sin(th);',
    '        vec2 r = vec2(c * o2.x + s * o2.y, -s * o2.x + c * o2.y) + vec2(cx, top);',
    '        float ly = top + S.y * 0.5;',
    '        o = over(o, vec3(0.35, 0.18, 0.08), smoothstep(1.6, 0.6, abs(r.x - cx)) * step(top, r.y) * step(r.y, ly - S.y * 0.27));',
    '        vec4 L = lamp(r, vec2(cx, ly), vec2(S.x * 0.3, S.y * 0.3), 6.0, 6.0, 9.0, sport, t);',
    '        o = L + o * (1.0 - L.a);',
    // red leaves drifting down past it, more in the wind
    '        for (int i = 0; i < 3; i++) {',
    '            float fi = float(i), per = 7.0 - 2.0 * fi * 0.5, k = t / per + fi * 0.37, n = floor(k), f = fract(k);',
    '            if (hs(n * 3.1 + fi) > 0.45 + 0.5 * st) continue;',
    '            vec2 lc = vec2(S.x * (1.05 - f * (1.2 + 0.6 * hs(n + fi))) , S.y * (-0.05 + 1.1 * f) + 10.0 * sin(t * 2.0 + fi));',
    '            o = over(o, mix(vec3(0.85, 0.1, 0.05), vec3(1.0, 0.38, 0.12), hs(n + fi * 7.0)), leaf(p - lc, 7.0, t * (2.0 + fi) + n));',
    '        }',
    '    } else {',
    // the rev counter: a cord sagging across, a row of small lanterns hanging from it
    '        float n = 12.0, i = floor(p.x / (S.x / n)), cxi = (i + 0.5) * S.x / n;',
    '        float u = cxi / S.x * 2.0 - 1.0, cy = 8.0 + 12.0 * (1.0 - u * u);',
    '        float uu = p.x / S.x * 2.0 - 1.0;',
    '        o = over(o, vec3(0.42, 0.2, 0.09), smoothstep(2.4, 0.8, abs(p.y - (8.0 + 12.0 * (1.0 - uu * uu)))) * 0.9);',
    '        float th = (0.03 + 0.1 * st) * sin(t * 1.6 + i * 0.7);',
    '        vec2 o2 = p - vec2(cxi, cy), c2 = vec2(cos(th), sin(th));',
    '        vec2 r = vec2(c2.x * o2.x + c2.y * o2.y, -c2.y * o2.x + c2.x * o2.y) + vec2(cxi, cy);',
    '        float hh = S.y * 0.3, ly = cy + 6.0 + hh;',
    '        o = over(o, vec3(0.35, 0.18, 0.08), smoothstep(1.4, 0.5, abs(r.x - cxi)) * step(cy, r.y) * step(r.y, ly - hh * 0.9));',
    '        float lit = clamp(u_h.y * n - i, 0.0, 1.0) * 4.0;',
    '        vec4 L = lamp(r, vec2(cxi, ly), vec2(S.x / n * 0.3, hh), 4.0, lit, i >= n - 2.0 ? 0.0 : 9.0, sport, t);',
    '        o = L + o * (1.0 - L.a);',
    '    }',
    // the flurry of leaves on a change of mode, from the right to the left
    '    if (u_h.w >= 0.0) {',
    '        float fx = p.x - (S.x * 1.1 - u_h.w * S.x * 2.4);',
    '        float dens = smoothstep(0.0, 40.0, fx) * smoothstep(S.x * 0.9, S.x * 0.45, fx);',
    '        if (dens > 0.0) {',
    '            vec2 lq = vec2(fx, p.y + 8.0 * sin(fx * 0.03 + t * 2.0));',
    '            vec2 c = floor(lq / 34.0), r = lq - c * 34.0;',
    '            float hv = hs(c.x * 7.3 + c.y * 13.1 + 2.0);',
    '            if (hv < 0.25 + 0.7 * dens) o = over(o, mix(vec3(0.8, 0.08, 0.04), vec3(1.0, 0.36, 0.1), hs(hv * 11.3)), leaf(r - vec2(8.0 + 18.0 * hs(hv * 5.3), 8.0 + 18.0 * hs(hv * 8.9)), 7.0 + 5.0 * hs(hv * 3.7), t * 6.0 + hv * 9.0));',
    '        }',
    '    }',
    '    gl_FragColor = o;',
    '}',
].join('\n');

// the mode-change flurry: how long it takes to cross (env ANIMOTION_LEAF_S slows it for screenshots)
const LEAF_S = Number(process.env.ANIMOTION_LEAF_S) || 1.8;

module.exports = { ntsky: SKY_FS, nthud: HUD_FS, sway, ORDER, LEAF_S, layout: { LW, LH, AT_H, WROW, PIC, LAMPS, OLD_LAMP, MOON, TREE, CAPE, SHIP, HORIZON, MAP_RECT, SPOT } };
