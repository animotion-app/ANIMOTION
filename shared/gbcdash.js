'use strict';
/**
 * Game Boi Charizard cluster theme: the Game Boi console (shared/gbdash.js geometry, same placement, so nothing sits under
 * the camera notch, BMW's gear letter or the bottom strip) with an amber LCD in every drive mode and two pixel dragons
 * from the owner's pictures in the window on the right. The console itself is gbdash, unchanged (the shader the car is
 * known to draw; the layout asks it for the amber LCD in every mode and the car placed by the speed: 0 mph left, 120 mph and
 * up next to the window). This file adds effect layers (GLSL ES 1.00):
 *
 *   gbcheat  the heat, over the console on a layer of its own, only shapes (an earlier version bent the whole console in one
 *            layer and the car refused it, Dec 5 2026): Sport / Sport Plus (Big D): a warm glow, the window's frame red-hot,
 *            the screen dripping out under the window over the bezel, the A and B buttons dripping, and the car redrawn
 *            melting (drooping and glowing) as it drives up to him. Comfort / Eco Pro (Small D): the window's right edge
 *            glowing a dull red by his tail, a few small drips at its bottom corner.
 *   gbcpic   the picture window: one per drive mode (hud/art/gbc-comfort.json Small D, gbc-sport.json Big D, the tail fire
 *            taken out by tools/bake_gbc_pictures.py), with a pixel fire on the tail drawn here that flickers, faster with
 *            the revs; Small D also gives off rising heat lines.
 *
 * gbcheat uniforms (never u_m, u_v or u_p: the car's renderer has its own, Custom Clusters 1.6.3): u_size (w, h, the layer's x, y on the panel), u_gbm (sport 0/1, the car's melt 0..1, the car's x on the
 *   road, 0), u_lcd (the LCD colour), u_clock (s).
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

// the pictures' boxes inside the panel layer (x, y, w, h) and their fires' boxes, from tools/bake_gbc_pictures.py
const PIC = {
    comfort: { pic: [40, 90, 170, 213], fire: [166, 130, 45, 78], cell: 4, lines: 1 },
    sport: { pic: [10, 56, 230, 259], fire: [78, 40, 64, 84], cell: 3, lines: 0 },
};


// The Game Boi Charizard HUD (Custom HUDs, layouts gbc / gbc_sport): the Game Boi HUD's parts in amber, melting.
//   gbchud  part 0: the gear box, its frame sagging with drips hanging from its bottom edge and its sides rippling;
//           part 1: the rpm bar, each lit segment dripping (longer the higher the revs), red near the redline.
//   u_size (w, h of the layer: the part's box plus room under it for the drips), u_d (rpm, red zone from, flash 0/1, part),
//   u_c / u_dim (lit and faint colour), u_bar (segments, gap, frame thickness, melt 0..1), u_gbm (the part's own height, 0, 0, 0),
//   u_clock (s)
const HUD_FS = [
    'precision mediump float;',
    'uniform vec2 u_size;', 'uniform vec4 u_d;', 'uniform vec4 u_c;', 'uniform vec4 u_dim;', 'uniform vec4 u_bar;', 'uniform vec4 u_gbm;', 'uniform float u_clock;',
    'varying vec2 v_uv;',
    'float gs(float x, float c, float w) { float d = (x - c) / w; return exp(-d * d); }',
    'void main() {',
    '    vec2 p = v_uv * u_size;',
    '    float t = u_clock, melt = u_bar.w, H = u_gbm.x, W = u_size.x;',
    '    vec4 o = vec4(0.0);',
    '    if (u_d.w < 0.5) {',
    // the box: drips along the bottom, the sides ripple, the bottom sags a little in the middle
    '        float d = 2.0 * gs(p.x, 0.5 * W, 0.35 * W);',
    '        d += 17.0 * (0.7 + 0.3 * sin(t * 1.3)) * gs(p.x, 0.16 * W, 6.0);',
    '        d += 13.0 * (0.7 + 0.3 * sin(t * 1.7 + 2.0)) * gs(p.x, 0.38 * W, 5.0);',
    '        d += 19.0 * (0.7 + 0.3 * sin(t * 1.1 + 4.0)) * gs(p.x, 0.61 * W, 7.0);',
    '        d += 15.0 * (0.7 + 0.3 * sin(t * 1.5 + 1.0)) * gs(p.x, 0.84 * W, 5.5);',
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
    '        float hz2 = fract(sin(i * 78.233) * 12543.531);',
    // two drips a segment, long, growing with the revs; the segment itself sags a little
    '        float grow = melt * lit * (0.5 + 0.5 * frac);',
    '        float l1 = grow * (8.0 + 24.0 * hz) * (0.65 + 0.35 * sin(t * 1.4 + i));',
    '        float l2 = grow * (4.0 + 14.0 * hz2) * (0.65 + 0.35 * sin(t * 1.9 + i * 2.3));',
    '        float d = 2.0 * grow + l1 * gs(fx, 0.3 * sw + 0.2 * hz * sw, 0.17 * sw) + l2 * gs(fx, 0.72 * sw, 0.13 * sw);',
    '        d *= smoothstep(0.2 * H, H, p.y);',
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
const HUD = { BOX: GB.layout.HUD.BOX, BAR: GB.layout.HUD.BAR, SPEED: GB.layout.HUD.SPEED, DRIP: 20, BAR_DRIP: 34 };

// ---- gbcdash: the console with the heat bending it (the idv7lol Studio theme's melt): the Game Boi console as gbdash draws
// it, its picture pulled about before it is drawn. Sport (Big D): the window, the screen and the bezel under it sag into
// long drips, the gear box and road next to it droop, the frame and every dark line near him glow red-hot, the air round
// him shimmers, A and B sag and drip, and the car droops and glows as it nears him. Comfort (Small D): heat haze rising
// from his tail ripples the window's edge and the screen round it, the edge glows, and its bottom corner drips.
// Uniforms: as gbdash (u_d, u_e, u_lcd, u_off) plus u_gbm (sport 0/1, the car's melt 0..1, 0, 0) and u_clock. Never name a
// uniform u_m, u_v or u_p: the car's renderer has its own and refuses the shader (Custom Clusters 1.6.3, 1.16.3).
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
// Big D's drips: along the window's bottom and past it, longer than the overlay's (x, half width, length, phase)
const SDRIPS = [
    [PX0 - 30, 6, 30, 0.4], [PX0 + 4, 8, 48, 0.0], [PX0 + 34, 11, 70, 1.7], [PX0 + 64, 6, 34, 3.1], [PX0 + 96, 12, 78, 4.4],
    [PX0 + 128, 7, 44, 2.2], [PX0 + 160, 10, 64, 5.3], [PX0 + 192, 7, 40, 0.9], [PX0 + 222, 11, 58, 3.8], [PX0 + 246, 6, 30, 1.1],
];
const FIRE_C = [PX0 + PIC.comfort.fire[0] + PIC.comfort.fire[2] / 2, PY0 + PIC.comfort.fire[1] + PIC.comfort.fire[3] / 2];
// a box round a part of the console: drawn only inside it (as gbdash.js inBox; the same picture, far less work). Tested on
// the bent position p the drawing uses, so the heat's bending keeps working exactly as before.
const BZ = [G.BEZEL[0] - 4, G.BEZEL[1] - 4, G.BEZEL[2] + 4, G.BEZEL[3] + 4];
const inBox = (b, parent) => '/*@area ' + (((b[2] - b[0]) * (b[3] - b[1])) / (parent ? (parent[2] - parent[0]) * (parent[3] - parent[1]) : LW * LH)).toFixed(4) + '*/ if (p.x > ' + f(b[0]) + ' && p.x < ' + f(b[2]) + ' && p.y > ' + f(b[1]) + ' && p.y < ' + f(b[3]) + ')';
const DASH = [];
const add = (x) => { (Array.isArray(x) ? x : [x]).forEach((l) => DASH.push(l)); };
add([
    'precision highp float;',
    'uniform vec4 u_d;', 'uniform vec4 u_e;', 'uniform vec4 u_lcd;', 'uniform vec4 u_off;', 'uniform vec4 u_gbm;', 'uniform float u_clock;',
    'varying vec2 v_uv;',
    'const vec3 INK = ' + v3(INK) + ';',
]);
add(COMMON); add(rowFn('carRow', CAR_ROWS));
add([
    'void main() {',
    '    vec2 p0 = v_uv * vec2(' + f(LW) + ', ' + f(LH) + ');',
    '    ' + GB.widen('p0.x', 'u_gbm.z'),                     // widened for the Waze window (u_gbm.z px each way)
    '    vec2 p = p0;',
    '    float t = u_clock, sport = u_gbm.x;',
    '    float hot = 0.0, d = 0.0;',
    '    vec2 gq = (p0 - vec2(' + f(BIG_D[0]) + ', ' + f(BIG_D[1]) + ')) / vec2(230.0, 260.0);',
    '    float glow = sport * exp(-dot(gq, gq));',
    // heat shimmer round Big D: the picture wavers sideways and up and down
    '    p.x += glow * (3.0 * sin(p0.y / 8.0 + t * 7.0) + 1.5 * sin(p0.y / 3.5 - t * 11.0));',
    '    p.y += glow * 1.6 * sin(p0.x / 9.0 + t * 5.0);',
    '    /*@area ' + (((LW - (PX0 - 170)) * (LH - (PY0 - 10))) / (LW * LH)).toFixed(4) + '*/ if (p0.x > ' + f(PX0 - 170) + ' && p0.y > ' + f(PY0 - 10) + ') {',
    '        if (sport > 0.5) {',
    '            float a = 9.0 * gs(p.x, ' + f((PX0 + PX1) / 2) + ', ' + f((PX1 - PX0) * 0.7) + ');',
]);
add(SDRIPS.map(([x, w, l, ph]) => '            a += ' + f(l) + ' * (0.68 + 0.32 * sin(t * 1.3 + ' + f(ph) + ')) * gs(p.x, ' + f(x) + ', ' + f(w) + ');'));
add([
    // the window, the screen and the bezel below it sag; the gear box and road to its left droop a little
    '            float hx = smoothstep(' + f(PX0 - 160) + ', ' + f(PX0 - 20) + ', p.x) * (1.0 - smoothstep(' + f(PX1 + 10) + ', ' + f(PX1 + 40) + ', p.x));',
    '            float sy = smoothstep(' + f(PY0 + 60) + ', ' + f(PY1) + ', p.y) * (1.0 - smoothstep(' + f(G.BEZEL[3] + 24) + ', ' + f(LH - 2) + ', p.y));',
    '            d = a * sy * hx;',
]);
[G.BTN_A, G.BTN_B].forEach(([bx, by, r], k) => add([
    '            {',
    '                float bsy = smoothstep(' + f(by - 0.3 * r) + ', ' + f(by + r) + ', p.y) * (1.0 - smoothstep(' + f(by + r + 80) + ', ' + f(by + r + 120) + ', p.y));',
    '                float bhx = 1.0 - smoothstep(' + f(r) + ', ' + f(r + 16) + ', abs(p.x - ' + f(bx) + '));',
    '                float b = 7.0;',
].concat(BTN_DRIPS.map((s, i) => '                b += ' + f(18 + 10 * ((i + k) % 3)) + ' * (0.68 + 0.32 * sin(t * 1.1 + ' + f(i * 1.9 + k) + ')) * gs(p.x, ' + f(bx + s * r) + ', ' + f(0.14 * r) + ');'), [
    '                d = max(d, b * bsy * bhx);',
    '            }',
])));
add([
    '            hot = hx * smoothstep(' + f(PY0 - 30) + ', ' + f(PY1) + ', p0.y) + 0.7 * glow;',
    '        } else {',
    // Small D: heat haze rising from his tail ripples the screen round it and the window's right edge
    '            vec2 hq = (p0 - vec2(' + f(FIRE_C[0]) + ', ' + f(FIRE_C[1] - 60) + ')) / vec2(70.0, 120.0);',
    '            float haze = exp(-dot(hq, hq));',
    '            vec2 nq = (p0 - vec2(' + f(PX1) + ', ' + f(PY0 + 170) + ')) / vec2(26.0, 130.0);',
    '            float near = exp(-dot(nq, nq));',
    '            p.x += 2.6 * sin(p0.y / 7.0 + t * 6.0) * haze + 3.2 * sin(p0.y / 15.0 + t * 2.2) * near;',
    '            p.y += 1.4 * sin(p0.x / 6.0 + t * 5.0) * haze;',
    '            float cd = gs(p.x, ' + f(PX1 - 70) + ', 3.0) * (8.0 + 4.0 * sin(t * 1.2 + 1.0)) + gs(p.x, ' + f(PX1 - 50) + ', 4.0) * (14.0 + 5.0 * sin(t * 1.4))'
        + ' + gs(p.x, ' + f(PX1 - 30) + ', 3.0) * (10.0 + 4.0 * sin(t * 1.7 + 2.0)) + gs(p.x, ' + f(PX1 - 12) + ', 3.0) * (12.0 + 4.0 * sin(t * 1.2 + 4.0));',
    '            d = (cd + 3.0 * gs(p.x, ' + f(PX1 - 40) + ', 34.0)) * smoothstep(' + f(PY1 - 40) + ', ' + f(PY1) + ', p.y) * (1.0 - smoothstep(' + f(G.LCD[3] + 10) + ', ' + f(G.BEZEL[3] + 6) + ', p.y));',
    '            hot = 1.2 * near + 0.5 * haze + 0.9 * gs(p.x, ' + f(PX1 - 40) + ', 50.0) * gs(p0.y, ' + f(PY1) + ', 26.0);',
    '        }',
    '        p.y -= d;',
    '    }',
    '    vec3 c = vec3(0.847, 0.847, 0.831);',
    '    ' + inBox([G.DPAD.cx - G.DPAD.len / 2 - 8, G.DPAD.cy - G.DPAD.len / 2 - 8, G.DPAD.cx + G.DPAD.len / 2 + 10, G.DPAD.cy + G.DPAD.len / 2 + 10]) + ' {',
    '    for (int k = 0; k < 2; k++) {',
    '        vec2 o = k == 0 ? vec2(6.0) : vec2(0.0);',
    '        vec2 dc = vec2(' + f(G.DPAD.cx) + ', ' + f(G.DPAD.cy) + ') + o;',
    '        float dd = min(sdBox(p, dc, vec2(' + f(G.DPAD.thick / 2) + ', ' + f(G.DPAD.len / 2) + '), ' + f(G.DPAD.r) + '), sdBox(p, dc, vec2(' + f(G.DPAD.len / 2) + ', ' + f(G.DPAD.thick / 2) + '), ' + f(G.DPAD.r) + '));',
    '        c = mix(c, k == 0 ? vec3(0.612, 0.612, 0.596) : vec3(0.184, 0.184, 0.208), cv(dd));',
    '    }',
    '    }',
    '    float pink = 0.0;',
    '    ' + inBox([G.BTN_B[0] - G.BTN_B[2] - 8, G.BTN_A[1] - G.BTN_A[2] - 8, G.BTN_A[0] + G.BTN_A[2] + 10, G.BTN_B[1] + G.BTN_B[2] + 12]) + ' {',
    '    for (int k = 0; k < 2; k++) {',
    '        vec3 bb = k == 0 ? vec3(' + G.BTN_A.map(f).join(', ') + ') : vec3(' + G.BTN_B.map(f).join(', ') + ');',
    '        c = mix(c, vec3(0.612, 0.612, 0.596), cv(length(p - bb.xy - vec2(4.0, 6.0)) - bb.z));',
    '        float bd = length(p - bb.xy) - bb.z;',
    '        c = mix(c, vec3(0.659, 0.196, 0.369), cv(bd));',
    '        c = mix(c, vec3(0.431, 0.122, 0.239), cv(abs(bd + 2.0) - 2.0));',
    '        pink = max(pink, cv(bd));',
    '    }',
    '    }',
    '    c = mix(c, vec3(0.706, 0.706, 0.722), cv(' + rbox(G.PILLS[0].concat([8])) + '));',
    '    c = mix(c, vec3(0.706, 0.706, 0.722), cv(' + rbox(G.PILLS[1].concat([8])) + '));',
    '    ' + inBox([G.GRILL.x - 28, G.GRILL.y - 41, G.GRILL.x + (G.GRILL.n - 1) * G.GRILL.step + 28, G.GRILL.y + 41]) + ' {',
    '    for (int k = 0; k < ' + G.GRILL.n + '; k++) {',
    '        vec2 q = p - vec2(' + f(G.GRILL.x) + ' + float(k) * ' + f(G.GRILL.step) + ', ' + f(G.GRILL.y) + ');',
    '        q = vec2(0.8660 * q.x + 0.5 * q.y, -0.5 * q.x + 0.8660 * q.y);',
    '        c = mix(c, vec3(0.184, 0.184, 0.208), cv(sdBox(q, vec2(0.0), vec2(' + f(G.GRILL.w / 2) + ', ' + f(G.GRILL.h / 2) + '), 4.0)));',
    '    }',
    '    }',
    '    ' + inBox(BZ) + ' {',
    '    float sb = ' + rbox(G.BEZEL) + ';',
    '    c = mix(c, vec3(0.294, 0.294, 0.341), cv(sb));',
    '    c = mix(c, vec3(0.165, 0.165, 0.188), cv(abs(sb + 2.0) - 2.0));',
    '    float led = length(p - vec2(' + f(G.LED[0]) + ', ' + f(G.LED[1]) + ')) - ' + f(G.LED[2]) + ';',
    '    c = mix(c, mix(vec3(0.910, 0.200, 0.169), vec3(0.478, 0.165, 0.149), u_e.y), cv(led));',
    '    float sl = ' + rbox(G.LCD) + ';',
    '    c = mix(c, u_lcd.rgb, cv(sl));',
    '    c = mix(c, INK, cv(abs(sl + 3.0) - 3.0));',
]);
add(segBar(G.RPM_BAR, 'u_d.x / 8000.0', 'u_e.y')); add(segBar(G.OIL_BAR, 'u_d.y', 'u_e.z')); add(segBar(G.FUEL_BAR, 'u_d.z', 'u_e.w'));
add([
    '    float gbx = ' + rbox(G.GEAR_BOX.slice(0, 4).concat([0])) + ';',
    '    c = mix(c, INK, cv(abs(gbx + ' + f(G.GEAR_BOX[4] / 2) + ') - ' + f(G.GEAR_BOX[4] / 2) + '));',
    '    float pf = ' + rbox(G.PANEL) + ';',
    '    c = mix(c, INK, cv(abs(pf + 3.0) - 3.0));',
    '    float rd = step(' + f(G.ROAD.x0) + ', p.x) * step(p.x, ' + f(G.ROAD.x1) + ');',
    '    c = mix(c, INK, rd * step(' + f(G.ROAD.line) + ', p.y) * step(p.y, ' + f(G.ROAD.line + 5) + '));',
    '    c = mix(c, INK, rd * step(mod(p.x - ' + f(G.ROAD.x0) + ', ' + f(G.ROAD.dashStep) + '), ' + f(G.ROAD.dashW) + ') * step(' + f(G.ROAD.dash) + ', p.y) * step(p.y, ' + f(G.ROAD.dash + 5) + '));',
    '    ' + inBox([G.ROAD.x0 - 2, G.CAR.y - 2, G.ROAD.x0 + G.CAR.travel + 22 * G.CAR.px + 2, G.CAR.y + 10 * G.CAR.px + 32], BZ) + ' {',
    '    float cx = floor((p.x - ' + f(G.ROAD.x0) + ' - u_d.w) / ' + f(G.CAR.px) + ');',
    '    float melt = u_gbm.y;',
    '    float droop = melt * (6.0 + 22.0 * fract(sin(cx * 12.9898) * 43758.5453) * (0.8 + 0.2 * sin(t * 1.5 + cx))) * clamp((p.y - ' + f(G.CAR.y) + ') / 50.0, 0.0, 1.0);',
    '    float cy = floor((p.y - droop - ' + f(G.CAR.y) + ') / ' + f(G.CAR.px) + ');',
    '    float car = bitAt(carRow(cy), cx, 22.0) * step(0.0, cx) * step(cx, 21.0) * step(0.0, cy) * step(cy, 9.0);',
    '    c = mix(c, mix(INK, mix(vec3(0.62, 0.08, 0.02), vec3(0.95, 0.32, 0.05), clamp((p.y - ' + f(G.CAR.y) + ') / 60.0, 0.0, 1.0)), melt), car);',
    '    }',
    '    }',
    // the heat's colours: dark lines glow, molten drips glow at their tips, the buttons warm, the air round Big D glows
    '    float lum = dot(c, vec3(0.299, 0.587, 0.114));',
    '    float dark = 1.0 - smoothstep(0.12, 0.30, lum);',
    '    float pulse = 0.5 + 0.5 * sin(t * 3.0);',
    '    vec3 red = mix(vec3(0.75, 0.2, 0.05), vec3(1.0, 0.38, 0.06), sport);',
    '    c = mix(c, red, clamp(dark * hot * (0.55 + 0.3 * pulse), 0.0, 1.0));',
    '    c = mix(c, vec3(1.0, 0.45, 0.08), clamp(d / 40.0, 0.0, 1.0) * step(' + f(PY1 + 6) + ', p0.y) * step(p0.x, ' + f(PX1 + 40) + ') * 0.55);',
    '    c = mix(c, vec3(1.0, 0.43, 0.12), sport * pink * (0.2 + 0.15 * pulse) * clamp(1.0 - (p0.x - ' + f(G.BTN_B[0] - 60) + ') / 220.0, 0.2, 1.0));',
    '    c = 1.0 - (1.0 - c) * (1.0 - glow * (0.24 + 0.12 * pulse) * vec3(1.0, 0.47, 0.16));',
    '    gl_FragColor = vec4(c, 1.0);',
    '}',
]);
const DASH_FS = DASH.join('\n');

// The heat, drawn over the Game Boi console (gbdash, which runs unchanged: its shader is the one the car is known to draw)
// on a layer of its own, OVER = [x, y, w, h] in panel px. Only shapes, nothing bent, so it stays small and plain:
//   Sport (Big D): a warm glow round him, the window's frame glowing red-hot, the screen dripping out under the window over
//   the bezel, the A and B buttons dripping, and the car redrawn melting (drooping and glowing) as it nears him.
//   Comfort (Small D): the window's right edge glowing a dull red by his tail and a few small drips at its bottom corner.
const OVER = [960, 160, 940, 500];
// one drip: dr.x its rim (a ring 2.5 px wide round it), dr.y its inside
const tongue = (x, y0, w, len, fill, rim) => [
    '    dr = drip(p, ' + f(x) + ', ' + f(y0) + ', ' + f(w) + ', ' + len + ');',
    '    o = mix(mix(o, vec4(' + rim + ', 1.0), dr.x), vec4(' + fill + ', 1.0), dr.y);',
];
const swayL = (l, i, sp) => f(l) + ' * (0.72 + 0.28 * sin(t * ' + f(sp) + ' + ' + f(i * 1.9) + '))';
const HEAT = [];
const put = (x) => { (Array.isArray(x) ? x : [x]).forEach((l) => HEAT.push(l)); };
put([
    'precision highp float;',
    'uniform vec4 u_size;', 'uniform vec4 u_gbm;', 'uniform vec4 u_lcd;', 'uniform float u_clock;',
    'varying vec2 v_uv;',
    'float cv(float d) { return clamp(0.5 - d, 0.0, 1.0); }',
    'float sdBox(vec2 p, vec2 c, vec2 h, float r) { vec2 d = abs(p - c) - (h - vec2(r)); return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r; }',
    'float bitAt(float row, float col, float width) { float k = clamp(col, 0.0, width - 1.0); return mod(floor(row / exp2(width - 1.0 - k)), 2.0) * step(0.0, col) * step(col, width - 1.0); }',
    // a drip hanging from y0 at x: w wide at the top, narrowing, ending in a round bead; x: within its rim, y: inside it
    'vec2 drip(vec2 p, float x, float y0, float w, float len) {',
    '    float y = p.y - y0;',
    '    float hw = 0.5 * w * (1.0 - 0.4 * clamp(y / max(len, 1.0), 0.0, 1.0));',
    '    float d = min(max(abs(p.x - x) - hw, max(-y, y - len)), length(vec2(p.x - x, y - len)) - 0.42 * w);',
    '    return vec2(step(d, 2.5), step(d, 0.0));',
    '}',
]);
put(rowFn('carRow', CAR_ROWS));
put([
    'void main() {',
    '    vec2 p = u_size.zw + v_uv * u_size.xy;',
    '    ' + GB.widen('p.x', 'u_gbm.w'),
    '    float t = u_clock, pulse = 0.5 + 0.5 * sin(t * 3.0);',
    '    vec4 o = vec4(0.0);',
    '    vec2 dr = vec2(0.0);',
    '    float pf = ' + rbox(G.PANEL) + ';',
    '    vec3 rim = vec3(0.62, 0.16, 0.04);',
    '    vec3 tip = mix(u_lcd.rgb, vec3(1.0, 0.42, 0.08), clamp((p.y - ' + f(PY1) + ') / 50.0, 0.0, 1.0));',
    '    float g = 0.0;',
    '    if (u_gbm.x > 0.5) {',
    '        vec2 gq = (p - vec2(' + f(BIG_D[0]) + ', ' + f(BIG_D[1]) + ')) / vec2(170.0, 210.0);',
    '        g = 0.22 * exp(-dot(gq, gq)) * (0.7 + 0.3 * pulse) * smoothstep(' + f(OVER[1]) + ', ' + f(OVER[1] + 90) + ', p.y);',
    '        o = mix(o, vec4(1.0, 0.38, 0.06, 1.0), cv(abs(pf + 3.0) - 3.5) * (0.55 + 0.3 * pulse));',
]);
DRIPS.filter((_, i) => i !== 2).forEach(([x, w, l, ph], i) => put(tongue(x, PY1 - 3, 1.4 * w, swayL(l * 1.3, i, 1.3), 'tip', 'rim').map((s) => '    ' + s)));
[G.BTN_A, G.BTN_B].forEach(([bx, by, r], j) => [-0.5, 0.05, 0.55].forEach((k, i) => put(
    tongue(bx + k * r, by + r * Math.sqrt(1 - k * k) - 5, 0.26 * r, swayL(14 + 8 * ((i + j) % 3), i + 4 * j, 1.1), 'vec3(0.659, 0.196, 0.369)', 'vec3(0.431, 0.122, 0.239)').map((s) => '    ' + s))));
put([
    // the car melting as it nears him: its own square cleared to the LCD, then drawn drooping and red-hot
    '        if (u_gbm.y > 0.01) {',
    '            float x0 = ' + f(G.ROAD.x0) + ' + u_gbm.z;',
    '            float cx = floor((p.x - x0) / ' + f(G.CAR.px) + ');',
    '            float cy0 = floor((p.y - ' + f(G.CAR.y) + ') / ' + f(G.CAR.px) + ');',
    '            o = mix(o, vec4(u_lcd.rgb, 1.0), bitAt(carRow(cy0), cx, 22.0) * step(0.0, cx) * step(cx, 21.0) * step(0.0, cy0) * step(cy0, 9.0));',
    '            float droop = u_gbm.y * (4.0 + 14.0 * fract(sin(cx * 12.9898) * 43758.5453) * (0.8 + 0.2 * sin(t * 1.5 + cx))) * clamp((p.y - ' + f(G.CAR.y) + ') / 50.0, 0.0, 1.0);',
    '            float cy = floor((p.y - droop - ' + f(G.CAR.y) + ') / ' + f(G.CAR.px) + ');',
    '            float car = bitAt(carRow(cy), cx, 22.0) * step(0.0, cx) * step(cx, 21.0) * step(0.0, cy) * step(cy, 9.0);',
    '            vec3 hotc = mix(vec3(0.62, 0.08, 0.02), vec3(0.95, 0.32, 0.05), clamp((p.y - ' + f(G.CAR.y) + ') / 60.0, 0.0, 1.0));',
    '            o = mix(o, vec4(mix(' + v3(INK) + ', hotc, u_gbm.y), 1.0), car);',
    '        }',
    '    } else {',
    // Small D: a warm glow round his tail, the window's right edge glowing hot by it, drips at the bottom corner
    '        vec2 tq = (p - vec2(' + f(PX0 + PIC.comfort.fire[0] + PIC.comfort.fire[2] / 2) + ', ' + f(PY0 + PIC.comfort.fire[1] + PIC.comfort.fire[3] / 2) + ')) / vec2(85.0, 115.0);',
    '        g = 0.2 * exp(-dot(tq, tq)) * (0.7 + 0.3 * pulse);',
    '        vec2 nq = (p - vec2(' + f(PX1) + ', ' + f(PY0 + 170) + ')) / vec2(40.0, 150.0);',
    '        o = vec4(1.0, 0.38, 0.06, cv(abs(pf + 3.0) - 3.5) * min(1.0, 1.6 * exp(-dot(nq, nq))) * (0.6 + 0.3 * pulse));',
]);
[[PX1 - 78, 7, 14, 0], [PX1 - 54, 9, 26, 1], [PX1 - 32, 8, 20, 2], [PX1 - 12, 7, 16, 3]].forEach(([x, w, l, i]) => put(tongue(x, PY1 - 3, w, swayL(l, i, 1.3), 'tip', 'rim').map((s) => '    ' + s)));
put([
    '    }',
    // the glow over everything drawn here (premultiplied out)
    '    gl_FragColor = vec4(vec3(1.0, 0.47, 0.16) * g + o.rgb * o.a * (1.0 - g), g + o.a * (1.0 - g));',
    '}',
]);
const HEAT_FS = HEAT.join('\n');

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
    '        for (int i = 0; i < 4; i++) {',
    '            float fi = float(i);',
    '            float ph = fract(t / 2.2 + fi / 4.0);',
    '            float ly = u_fire.y - 4.0 - ph * 125.0;',
    '            float lx = u_fire.x + 0.5 * u_fire.z + (mod(fi, 2.0) - 0.5) * 22.0 + 6.0 * sin(t + fi);',
    '            float wave = ly + 4.5 * sin((p.x - lx) / 4.5 + t * 4.0 + fi);',
    '            float a = clamp(2.8 - abs(p.y - wave), 0.0, 1.0) * step(abs(p.x - lx), 13.0) * (1.0 - ph) * min(1.0, ph * 6.0);',
    '            o = mix(o, vec4(0.95, 0.30, 0.05, 1.0), a);',
    '        }',
    '    }',
    '    gl_FragColor = o;',
    '}',
]).join('\n');

module.exports = { gbcdash: DASH_FS, gbcheat: HEAT_FS, gbcpic: PIC_FS, gbchud: HUD_FS, LCD, layout: { LW, LH, G, PIC, HUD, OVER, DX: GB.layout.DX, BX: GB.layout.BX } };
