'use strict';
/**
 * Game Boi Charizard cluster theme: the Game Boi console (shared/gbdash.js geometry, same placement, so nothing sits under
 * the camera notch, BMW's gear letter or the bottom strip) with an amber LCD in every drive mode and two pixel dragons
 * from the owner's pictures in the window on the right. Two kinds of effect layer (GLSL ES 1.00):
 *
 *   gbcdash  the console and its LCD in one layer, as gbdash draws it, plus heat:
 *            Sport / Sport Plus (Big D): the window's frame and the screen under it sag and drip, the frame glows red-hot,
 *            the air round him shimmers and glows, the A and B buttons sag and drip, and the car melts (droops and glows)
 *            as it drives up to him.
 *            Comfort / Eco Pro (Small D): his tail's heat ripples the window's right edge, which glows a dull red, with a
 *            few small drips at its bottom corner.
 *            The car sits on the road where the speed puts it (0 mph left, 120 mph and up next to the window) and the
 *            road's dashes run past faster the faster we go.
 *   gbcpic   the picture window: one per drive mode (hud/art/gbc-comfort.json Small D, gbc-sport.json Big D, the tail fire
 *            taken out by tools/bake_gbc_pictures.py), with a pixel fire on the tail drawn here that flickers, faster with
 *            the revs; Small D also gives off rising heat lines.
 *
 * gbcdash uniforms: as gbdash (u_d rpm, oil 0..1, fuel 0..1, the car's x on the road; u_e red zone, flash, oil hot, fuel
 *   low; u_lcd, u_off), plus u_m (sport 0/1, the car's melt 0..1, the dashes' offset px, 0) and u_clock (s).
 * gbcpic uniforms: u_tex, u_art (w, h), u_clock, u_s (sport 0/1, revs 0..1), u_pic (the picture's box in the layer),
 *   u_size, u_fire (the fire's box in the layer: x, y, w, h), u_fx (its cell px, heat lines 0/1, 0, 0).
 */
const GB = require('./gbdash');
const { LW, LH, G } = GB.layout;

const f = (n) => (+n).toFixed(4);
const v3 = (c) => 'vec3(' + c.map((x) => f(x / 255)).join(', ') + ')';
const INK = [16, 24, 10];
const LCD = GB.LCDS.amber;

// where the heat is (panel px)
const [PX0, PY0, PX1, PY1] = G.PANEL;
const DRIPS = [  // the window's bottom edge: x, half width, length, phase
    [PX0 + 14, 7, 22, 0.0], [PX0 + 46, 10, 38, 1.7], [PX0 + 80, 6, 18, 3.1], [PX0 + 118, 11, 42, 4.4],
    [PX0 + 156, 7, 26, 2.2], [PX0 + 194, 9, 34, 5.3], [PX0 + 232, 6, 20, 0.9],
];
const BTN_DRIPS = [-0.62, -0.2, 0.24, 0.64];  // under each button, as a share of its radius
const BIG_D = [(PX0 + PX1) / 2, PY0 + 180];   // the hot middle (Big D's chest)

const COMMON = [
    'float cv(float d) { return clamp(0.5 - d, 0.0, 1.0); }',
    'float sdBox(vec2 p, vec2 c, vec2 h, float r) { vec2 d = abs(p - c) - (h - vec2(r)); return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r; }',
    'float bitAt(float row, float col, float width) { float k = clamp(col, 0.0, width - 1.0); return mod(floor(row / exp2(width - 1.0 - k)), 2.0) * step(0.0, col) * step(col, width - 1.0); }',
    'float gs(float x, float c, float w) { float d = (x - c) / w; return exp(-d * d); }',
];
const rbox = (b) => 'sdBox(p, vec2(' + f((b[0] + b[2]) / 2) + ', ' + f((b[1] + b[3]) / 2) + '), vec2(' + f((b[2] - b[0]) / 2) + ', ' + f((b[3] - b[1]) / 2) + '), ' + f(b[4] || 0) + ')';
const rowFn = (name, rows) => {
    const s = ['float ' + name + '(float r) {'];
    rows.forEach((v, i) => s.push('    ' + (i ? 'else ' : '') + 'if (r < ' + f(i + 0.5) + ') return ' + f(v) + ';'));
    s.push('    return 0.0;', '}');
    return s;
};
const CAR_ROWS = [
    '......kkkkkkkk........', '.....kk..kk..kk.......', '....kk...kk...kk......', '..kkkkkkkkkkkkkkkkkk..', '.kk................kk.',
    '.k..................k.', '.kkkkkkkkkkkkkkkkkkkk.', '...kkkk.......kkkk....', '..kk..kk.....kk..kk...', '...kkkk.......kkkk....',
].map((r) => parseInt(r.replace(/k/g, '1').replace(/\./g, '0'), 2));

const segBar = (b, frac, hot) => {
    const [x, y, w, h, n] = b, gap = 5, sw = (w - gap * (n - 1)) / n;
    return [
        '    {',
        '        float dx = p.x - ' + f(x) + ';',
        '        float i = floor(dx / ' + f(sw + gap) + ');',
        '        float m = step(0.0, dx) * step(dx, ' + f(w) + ') * step(mod(dx, ' + f(sw + gap) + '), ' + f(sw) + ') * step(' + f(y) + ', p.y) * step(p.y, ' + f(y + h) + ');',
        '        float on = step(i + 0.5, floor(clamp(' + frac + ', 0.0, 1.0) * ' + f(n) + ' + 0.5));',
        '        vec3 lit = mix(INK, u_off.rgb, ' + hot + ');',
        '        c = mix(c, mix(u_off.rgb, lit, on), m);',
        '    }',
    ];
};

// the drip field: how far down (px) the picture is pulled at p; sport 1 for Big D, 0 for Small D's small corner drips
const dripTerms = DRIPS.map(([x, w, l, ph]) => '        a += ' + f(l) + ' * (0.72 + 0.28 * sin(t * 1.3 + ' + f(ph) + ')) * gs(p.x, ' + f(x) + ', ' + f(w) + ');');
const btnTerms = [G.BTN_A, G.BTN_B].map(([bx, by, r], k) => [
    '        {',
    '            float sy = smoothstep(' + f(by) + ', ' + f(by + r) + ', p.y) * (1.0 - smoothstep(' + f(by + r + 60) + ', ' + f(by + r + 100) + ', p.y));',
    '            float hx = 1.0 - smoothstep(' + f(r) + ', ' + f(r + 14) + ', abs(p.x - ' + f(bx) + '));',
    '            float b = 4.0;',
].concat(BTN_DRIPS.map((s, i) => '            b += ' + f(12 + 7 * ((i + k) % 3)) + ' * (0.72 + 0.28 * sin(t * 1.1 + ' + f(i * 1.9 + k) + ')) * gs(p.x, ' + f(bx + s * r) + ', ' + f(0.13 * r) + ');'), [
    '            d = max(d, b * sy * hx);',
    '        }',
])).reduce((a, b) => a.concat(b), []);

const DASH = [];
const add = (x) => { (Array.isArray(x) ? x : [x]).forEach((l) => DASH.push(l)); };
add([
    'precision highp float;',
    'uniform vec4 u_d;', 'uniform vec4 u_e;', 'uniform vec4 u_lcd;', 'uniform vec4 u_off;', 'uniform vec4 u_m;', 'uniform float u_clock;',
    'varying vec2 v_uv;',
    'const vec3 INK = ' + v3(INK) + ';',
]); add(COMMON); add(rowFn('carRow', CAR_ROWS)); add([
    'void main() {',
    '    vec2 p0 = v_uv * vec2(' + f(LW) + ', ' + f(LH) + ');',
    '    vec2 p = p0;',
    '    float t = u_clock, sport = u_m.x;',
    '    float hot = 0.0, near = 0.0;',
    '    vec2 gq = (p0 - vec2(' + f(BIG_D[0]) + ', ' + f(BIG_D[1]) + ')) / vec2(170.0, 210.0);',
    '    float glow = sport * exp(-dot(gq, gq));',
    '    p.x += 1.6 * sin(p0.y / 9.0 + t * 6.0) * glow;',
    // the heat bends the picture: only near the window and the buttons (the rest is drawn as gbdash draws it)
    '    if (p0.x > ' + f(PX0 - 60) + ' && p0.y > ' + f(PY0 + 40) + ') {',
    '        float d = 0.0;',
    '        if (sport > 0.5) {',
    '            float a = 5.0 * gs(p.x, ' + f((PX0 + PX1) / 2) + ', ' + f((PX1 - PX0) * 0.55) + ');',
]); add(dripTerms); add([
    '            float hx = smoothstep(' + f(PX0 - 40) + ', ' + f(PX0) + ', p.x) * (1.0 - smoothstep(' + f(PX1) + ', ' + f(PX1 + 30) + ', p.x));',
    '            float sy = smoothstep(' + f(PY1 - 230) + ', ' + f(PY1) + ', p.y) * (1.0 - smoothstep(' + f(G.BEZEL[3] + 10) + ', ' + f(LH - 6) + ', p.y));',
    '            d = a * sy * hx;',
]); add(btnTerms.map((s) => '    ' + s)); add([
    '            hot = hx * smoothstep(' + f(PY0 - 20) + ', ' + f(PY1) + ', p0.y) + 0.6 * glow;',
    '        } else {',
    // Small D: the tail's heat ripples the window's right edge, a few small drips at its bottom corner
    '            near = exp(-dot((p0 - vec2(' + f(PX1) + ', ' + f(PY0 + 160) + ')) / vec2(16.0, 85.0), (p0 - vec2(' + f(PX1) + ', ' + f(PY0 + 160) + ')) / vec2(16.0, 85.0)));',
    '            p.x += 1.8 * sin(p0.y / 16.0 + t * 2.0) * near;',
    '            float cd = gs(p.x, ' + f(PX1 - 34) + ', 3.0) * (7.0 + 3.0 * sin(t * 1.4)) + gs(p.x, ' + f(PX1 - 20) + ', 2.5) * (5.0 + 2.0 * sin(t * 1.7 + 2.0)) + gs(p.x, ' + f(PX1 - 50) + ', 2.5) * (4.0 + 2.0 * sin(t * 1.2 + 4.0));',
    '            d = (cd + 1.5 * gs(p.x, ' + f(PX1 - 34) + ', 26.0)) * smoothstep(' + f(PY1 - 30) + ', ' + f(PY1) + ', p.y) * (1.0 - smoothstep(' + f(G.LCD[3] - 4) + ', ' + f(G.BEZEL[3]) + ', p.y));',
    '            hot = near + 0.8 * gs(p.x, ' + f(PX1 - 34) + ', 45.0) * gs(p0.y, ' + f(PY1) + ', 24.0);',
    '        }',
    '        p.y -= d;',
    '    }',
    '    vec3 c = vec3(0.847, 0.847, 0.831);',
    '    for (int k = 0; k < 2; k++) {',
    '        vec2 o = k == 0 ? vec2(6.0) : vec2(0.0);',
    '        vec2 dc = vec2(' + f(G.DPAD.cx) + ', ' + f(G.DPAD.cy) + ') + o;',
    '        float dd = min(sdBox(p, dc, vec2(' + f(G.DPAD.thick / 2) + ', ' + f(G.DPAD.len / 2) + '), ' + f(G.DPAD.r) + '), sdBox(p, dc, vec2(' + f(G.DPAD.len / 2) + ', ' + f(G.DPAD.thick / 2) + '), ' + f(G.DPAD.r) + '));',
    '        c = mix(c, k == 0 ? vec3(0.612, 0.612, 0.596) : vec3(0.184, 0.184, 0.208), cv(dd));',
    '    }',
    '    float pink = 0.0;',
    '    for (int k = 0; k < 2; k++) {',
    '        vec3 b = k == 0 ? vec3(' + G.BTN_A.map(f).join(', ') + ') : vec3(' + G.BTN_B.map(f).join(', ') + ');',
    '        c = mix(c, vec3(0.612, 0.612, 0.596), cv(length(p - b.xy - vec2(4.0, 6.0)) - b.z));',
    '        float bd = length(p - b.xy) - b.z;',
    '        c = mix(c, vec3(0.659, 0.196, 0.369), cv(bd));',
    '        c = mix(c, vec3(0.431, 0.122, 0.239), cv(abs(bd + 2.0) - 2.0));',
    '        pink = max(pink, cv(bd));',
    '    }',
    '    c = mix(c, vec3(0.706, 0.706, 0.722), cv(' + rbox(G.PILLS[0].concat([8])) + '));',
    '    c = mix(c, vec3(0.706, 0.706, 0.722), cv(' + rbox(G.PILLS[1].concat([8])) + '));',
    '    for (int k = 0; k < ' + G.GRILL.n + '; k++) {',
    '        vec2 q = p - vec2(' + f(G.GRILL.x) + ' + float(k) * ' + f(G.GRILL.step) + ', ' + f(G.GRILL.y) + ');',
    '        q = vec2(0.8660 * q.x + 0.5 * q.y, -0.5 * q.x + 0.8660 * q.y);',
    '        c = mix(c, vec3(0.184, 0.184, 0.208), cv(sdBox(q, vec2(0.0), vec2(' + f(G.GRILL.w / 2) + ', ' + f(G.GRILL.h / 2) + '), 4.0)));',
    '    }',
    '    float sb = ' + rbox(G.BEZEL) + ';',
    '    c = mix(c, vec3(0.294, 0.294, 0.341), cv(sb));',
    '    c = mix(c, vec3(0.165, 0.165, 0.188), cv(abs(sb + 2.0) - 2.0));',
    '    float led = length(p - vec2(' + f(G.LED[0]) + ', ' + f(G.LED[1]) + ')) - ' + f(G.LED[2]) + ';',
    '    c = mix(c, mix(vec3(0.910, 0.200, 0.169), vec3(0.478, 0.165, 0.149), u_e.y), cv(led));',
    '    float sl = ' + rbox(G.LCD) + ';',
    '    c = mix(c, u_lcd.rgb, cv(sl));',
    '    c = mix(c, INK, cv(abs(sl + 3.0) - 3.0));',
]); add(segBar(G.RPM_BAR, 'u_d.x / 8000.0', 'u_e.y')); add(segBar(G.OIL_BAR, 'u_d.y', 'u_e.z')); add(segBar(G.FUEL_BAR, 'u_d.z', 'u_e.w'));
    add([
        '    float gbx = ' + rbox(G.GEAR_BOX.slice(0, 4).concat([0])) + ';',
        '    c = mix(c, INK, cv(abs(gbx + ' + f(G.GEAR_BOX[4] / 2) + ') - ' + f(G.GEAR_BOX[4] / 2) + '));',
        '    float pf = ' + rbox(G.PANEL) + ';',
        '    c = mix(c, INK, cv(abs(pf + 3.0) - 3.0));',
        // the road: a line, dashes that run past with the speed, the car (it droops and glows near Big D)
        '    float rd = step(' + f(G.ROAD.x0) + ', p.x) * step(p.x, ' + f(G.ROAD.x1) + ');',
        '    c = mix(c, INK, rd * step(' + f(G.ROAD.line) + ', p.y) * step(p.y, ' + f(G.ROAD.line + 5) + '));',
        '    c = mix(c, INK, rd * step(mod(p.x - ' + f(G.ROAD.x0) + ' + u_m.z, ' + f(G.ROAD.dashStep) + '), ' + f(G.ROAD.dashW) + ') * step(' + f(G.ROAD.dash) + ', p.y) * step(p.y, ' + f(G.ROAD.dash + 5) + '));',
        '    float cx = floor((p.x - ' + f(G.ROAD.x0) + ' - u_d.w) / ' + f(G.CAR.px) + ');',
        '    float melt = u_m.y;',
        '    float droop = melt * (4.0 + 14.0 * fract(sin(cx * 12.9898) * 43758.5453) * (0.8 + 0.2 * sin(t * 1.5 + cx))) * clamp((p.y - ' + f(G.CAR.y) + ') / 50.0, 0.0, 1.0);',
        '    float cy = floor((p.y - droop - ' + f(G.CAR.y) + ') / ' + f(G.CAR.px) + ');',
        '    float car = bitAt(carRow(cy), cx, 22.0) * step(0.0, cx) * step(cx, 21.0) * step(0.0, cy) * step(cy, 9.0);',
        '    c = mix(c, mix(INK, mix(vec3(0.62, 0.08, 0.02), vec3(0.95, 0.32, 0.05), clamp((p.y - ' + f(G.CAR.y) + ') / 60.0, 0.0, 1.0)), melt), car);',
        // the heat's colours: dark lines glow, the buttons warm up, the air round Big D glows
        '    float lum = dot(c, vec3(0.299, 0.587, 0.114));',
        '    float dark = 1.0 - smoothstep(0.12, 0.30, lum);',
        '    float pulse = 0.5 + 0.5 * sin(t * 3.0);',
        '    vec3 red = mix(vec3(0.62, 0.16, 0.04), vec3(1.0, 0.38, 0.06), sport);',
        '    c = mix(c, red, clamp(dark * hot * (0.45 + 0.3 * pulse), 0.0, 1.0));',
        '    c = mix(c, vec3(1.0, 0.43, 0.12), sport * pink * (0.18 + 0.14 * pulse) * clamp(1.0 - (p0.x - ' + f(G.BTN_B[0] - 60) + ') / 220.0, 0.2, 1.0));',
        '    c = 1.0 - (1.0 - c) * (1.0 - glow * (0.2 + 0.1 * pulse) * vec3(1.0, 0.47, 0.16));',
        '    gl_FragColor = vec4(c, 1.0);',
        '}',
    ]);
const DASH_FS = DASH.join('\n');

// the fire's colours, coolest to hottest
const FIRE = [[150, 30, 8], [222, 52, 8], [240, 140, 24], [244, 200, 22], [255, 240, 140]];

const PIC_FS = [
    'precision highp float;',
    'uniform sampler2D u_tex;', 'uniform vec2 u_art;', 'uniform float u_clock;', 'uniform vec2 u_s;', 'uniform vec4 u_pic;', 'uniform vec4 u_size;',
    'uniform vec4 u_fire;', 'uniform vec4 u_fx;',
    'varying vec2 v_uv;',
].concat(COMMON, [
    'void main() {',
    '    vec2 p = v_uv * u_size.xy;',
    '    float t = u_clock, sport = u_s.x;',
    // the picture, fitted inside its box, aspect kept
    '    float sc = min(u_pic.z / u_art.x, u_pic.w / u_art.y);',
    '    vec2 dim = u_art * sc;',
    '    vec2 cen = u_pic.xy + 0.5 * u_pic.zw;',
    '    vec2 uv = (p - (cen - 0.5 * dim)) / dim;',
    '    vec4 tx = vec4(0.0);',
    '    if (uv.x >= 0.0 && uv.x <= 1.0 && uv.y >= 0.0 && uv.y <= 1.0) tx = texture2D(u_tex, uv);',
    '    vec4 o = vec4(tx.rgb * tx.a, tx.a);',
    // the tail fire: pixel cells, a teardrop that sways and flickers (12 steps a second, faster with the revs)
    '    float k = u_fx.x;',
    '    vec2 q = floor((p - u_fire.xy) / k);',
    '    vec2 n = vec2(u_fire.z / k, u_fire.w / k);',
    '    if (q.x >= -1.0 && q.y >= -2.0 && q.x <= n.x && q.y <= n.y) {',
    '        float tq = floor(t * (12.0 + 10.0 * u_s.y)) / 12.0;',
    '        float v = 1.0 - (q.y + 0.5) / n.y;',                                       // 0 at the base, 1 at the tip
    '        float u = ((q.x + 0.5) / n.x) * 2.0 - 1.0;',
    '        u -= 0.22 * v * sin(tq * 5.0 + v * 3.0);',
    '        float wv = 0.92 * pow(max(1.0 - v, 0.0), 0.55) * (0.88 + 0.12 * sin(tq * 9.0 + q.y));',
    '        float nz = 0.5 * sin(q.x * 1.7 + q.y * 0.9 - tq * 9.0) + 0.3 * sin(q.x * 0.8 - q.y * 1.3 + tq * 13.0) + 0.2 * sin(q.y * 1.9 + tq * 17.0);',
    '        float heat = (1.0 - abs(u) / max(wv, 0.01)) * (1.05 - 0.6 * v) * (1.0 + 0.3 * nz) + 0.12 * sport;',
    '        heat *= step(abs(u), wv);',
    // licks above the tip
    '        float lick = step(0.7, fract(sin(q.x * 7.13 + floor(tq * 12.0) * 3.7) * 91.7)) * step(1.0, v) * step(v, 1.25) * step(abs(u), 0.35);',
    '        heat = max(heat, 0.1 * lick);',
    '        vec3 col = ' + v3(FIRE[0]) + ';',
    '        col = mix(col, ' + v3(FIRE[1]) + ', step(0.2, heat));',
    '        col = mix(col, ' + v3(FIRE[2]) + ', step(0.42, heat));',
    '        col = mix(col, ' + v3(FIRE[3]) + ', step(0.62, heat));',
    '        col = mix(col, ' + v3(FIRE[4]) + ', step(0.82, heat));',
    '        o = mix(o, vec4(col, 1.0), step(0.04, heat));',
    '    }',
    // Small D: heat lines rising from the fire and fading
    '    if (u_fx.y > 0.5) {',
    '        for (int i = 0; i < 3; i++) {',
    '            float fi = float(i);',
    '            float ph = fract(t / 2.4 + fi / 3.0);',
    '            float ly = u_fire.y - 8.0 - ph * 90.0;',
    '            float lx = u_fire.x + 0.5 * u_fire.z + (fi - 1.0) * 12.0;',
    '            float wave = ly + 3.0 * sin((p.x - lx) / 4.0 + t * 4.0 + fi);',
    '            float a = clamp(1.8 - abs(p.y - wave), 0.0, 1.0) * step(abs(p.x - lx), 9.0) * (1.0 - ph) * min(1.0, ph * 5.0);',
    '            o = mix(o, vec4(0.886, 0.361, 0.078, 1.0), 0.8 * a);',
    '        }',
    '    }',
    '    gl_FragColor = o;',
    '}',
]).join('\n');

// the pictures' boxes inside the panel layer (x, y, w, h) and their fires' boxes, from tools/bake_gbc_pictures.py
const PIC = {
    comfort: { pic: [40, 90, 170, 213], fire: [166, 130, 45, 78], cell: 4, lines: 1 },
    sport: { pic: [10, 56, 230, 259], fire: [78, 40, 64, 84], cell: 3, lines: 0 },
};


// The Game Boi Charizard HUD (Custom HUDs, layouts gbc / gbc_sport): the Game Boi HUD's parts in amber, melting.
//   gbchud  part 0: the gear box, its frame sagging with drips hanging from its bottom edge and its sides rippling;
//           part 1: the rpm bar, each lit segment dripping (longer the higher the revs), red near the redline.
//   u_size (w, h of the layer: the part's box plus room under it for the drips), u_d (rpm, red zone from, flash 0/1, part),
//   u_c / u_dim (lit and faint colour), u_bar (segments, gap, frame thickness, melt 0..1), u_m (the part's own height, 0, 0, 0),
//   u_clock (s)
const HUD_FS = [
    'precision mediump float;',
    'uniform vec2 u_size;', 'uniform vec4 u_d;', 'uniform vec4 u_c;', 'uniform vec4 u_dim;', 'uniform vec4 u_bar;', 'uniform vec4 u_m;', 'uniform float u_clock;',
    'varying vec2 v_uv;',
    'float gs(float x, float c, float w) { float d = (x - c) / w; return exp(-d * d); }',
    'void main() {',
    '    vec2 p = v_uv * u_size;',
    '    float t = u_clock, melt = u_bar.w, H = u_m.x, W = u_size.x;',
    '    vec4 o = vec4(0.0);',
    '    if (u_d.w < 0.5) {',
    // the box: drips along the bottom, the sides ripple, the bottom sags a little in the middle
    '        float d = 2.0 * gs(p.x, 0.5 * W, 0.35 * W);',
    '        d += 14.0 * (0.7 + 0.3 * sin(t * 1.3)) * gs(p.x, 0.16 * W, 4.0);',
    '        d += 9.0 * (0.7 + 0.3 * sin(t * 1.7 + 2.0)) * gs(p.x, 0.38 * W, 3.0);',
    '        d += 17.0 * (0.7 + 0.3 * sin(t * 1.1 + 4.0)) * gs(p.x, 0.61 * W, 4.5);',
    '        d += 11.0 * (0.7 + 0.3 * sin(t * 1.5 + 1.0)) * gs(p.x, 0.84 * W, 3.5);',
    '        float sy = smoothstep(0.35 * H, H, p.y);',
    '        vec2 q = vec2(p.x + melt * 1.5 * sin(p.y / 7.0 + t * 2.0) * (gs(p.x, 0.0, 10.0) + gs(p.x, W, 10.0)), p.y - melt * d * sy);',
    '        float th = u_bar.z;',
    '        float inBox = step(0.0, q.x) * step(q.x, W) * step(0.0, q.y) * step(q.y, H);',
    '        float inside = step(th, q.x) * step(q.x, W - th) * step(th, q.y) * step(q.y, H - th);',
    '        float a = inBox * (1.0 - inside);',
    '        vec3 col = mix(u_c.rgb, vec3(1.0, 0.33, 0.12), clamp((p.y - H) / 18.0, 0.0, 1.0) * melt);',      // the drips' tips glow red
    '        o = vec4(col, u_c.a * a);',
    '    } else {',
    // the bar: each lit segment drips; the drips grow with the revs
    '        float n = u_bar.x, gap = u_bar.y;',
    '        float slot = (W + gap) / n;',
    '        float i = floor(p.x / slot);',
    '        float fx = p.x - i * slot;',
    '        float sw = slot - gap;',
    '        float frac = clamp(u_d.x / 8000.0, 0.0, 1.0);',
    '        float lit = step(i + 0.5, floor(frac * n + 0.5));',
    '        float hz = fract(sin(i * 12.9898) * 43758.5453);',
    '        float len = melt * lit * (4.0 + 15.0 * hz) * (0.45 + 0.55 * frac) * (0.7 + 0.3 * sin(t * 1.4 + i));',
    '        float d = len * gs(fx, 0.5 * sw + (hz - 0.5) * 0.4 * sw, 0.22 * sw) * smoothstep(0.3 * H, H, p.y);',
    '        float y = p.y - d;',
    '        float m = step(fx, sw) * step(0.0, i) * step(i, n - 1.0) * step(0.0, y) * step(y, H);',
    '        float hot = step(u_d.y / 8000.0, (i + 0.5) / n);',
    '        vec3 red = vec3(1.0, 0.165, 0.165);',
    '        vec3 col = mix(u_c.rgb, red, max(hot, u_d.z));',
    '        col = mix(col, vec3(1.0, 0.33, 0.12), clamp((p.y - H) / 14.0, 0.0, 1.0) * melt);',
    '        o = mix(vec4(u_dim.rgb, u_dim.a), vec4(col, 1.0), lit) * m;',
    '    }',
    '    gl_FragColor = o;',
    '}'].join('\n');
// HUD geometry: the Game Boi HUD's (shared/gbdash.js HUD), with room for drips under the box and the bar
const HUD = { BOX: GB.layout.HUD.BOX, BAR: GB.layout.HUD.BAR, SPEED: GB.layout.HUD.SPEED, DRIP: 20 };

module.exports = { gbcdash: DASH_FS, gbcpic: PIC_FS, gbchud: HUD_FS, LCD, layout: { LW, LH, G, PIC, HUD, DX: GB.layout.DX, BX: GB.layout.BX } };
