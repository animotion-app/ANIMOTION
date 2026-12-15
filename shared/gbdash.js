'use strict';
/**
 * Game Boi cluster theme: a retro handheld console on the instrument cluster. Two kinds of effect layer (GLSL ES 1.00):
 *
 *   gbdash  the console and its LCD in one layer: grey body, d-pad, A / B, SELECT / START, speaker slots, the power light
 *           (it blinks past the redline), the slate bezel, the LCD with the rpm, oil and fuel bars, the gear box, the road and
 *           a car that drives along it, faster the faster we go (it stops where it is when we stop). The LCD is lime in
 *           Comfort / Eco Pro and amber in Sport.
 *   gbpic   the picture window on the right: one per drive mode, each with its own picture (hud/art/gb-comfort.json and
 *           gb-sport.json, tools/bake_gb_pictures.py). Comfort: the picture bobs and pixel Zs float up from it (sleeping).
 *           Sport: the picture shakes (harder past 6000 rpm), pixel lightning bolts flicker round it and the frame flashes red.
 *
 * Numbers and labels are text widgets in our own pixel font (tools/bake_lcd_font.py, gb_* sizes) placed by
 * tools/gen_gb_cluster.js from the geometry below. Original artwork (the car, the bolts, the Zs, the console).
 *
 * gbdash uniforms:
 *   u_d   rpm, oil 0..1, fuel 0..1, the car's x on the road (px from the road's start)
 *   u_e   rpm red zone from, flash (0/1, the power light and rpm bar past the redline), oil hot (0/1), fuel low (0/1)
 *   u_lcd u_off  the LCD's light shade and its unlit segments (rgb 0..1)
 * gbpic uniforms:
 *   u_tex the picture (RGBA, straight alpha), u_art (its w, h), u_clock (s, sent by hud.js like the Mario ghosts' clock),
 *   u_s (mode 0 comfort / 1 sport; shake 0 Sport, 0.6 Sport Plus, 1 past 6000 rpm)
 *   u_pic the picture's box in the layer (x, y, w, h; fitted inside, aspect kept)
 *   u_fx  1: Game Boi Goku's effects ("fx": "saiyan": bop, hair sway, flame hair, flames, sparks; no Zs or lightning),
 *         u_hair (where the hair ends, 0..1 down the picture: fully hair above x, none below y)
 */

// the layer: 1920 x 660 from the panel's top-left (BMW keeps the bottom strip)
const LW = 1920, LH = 660;
// geometry, in panel pixels (measured so nothing sits under the camera notch, BMW's gear area or the bottom strip)
// DX centres the console on the panel (its bezel spans 330..1406 before it, 422..1498 after: centre 960); the buttons on the
// right move in by BX so the body is symmetric too (d-pad 60 px from the left edge, A 60 px from the right)
const DX = 92, BX = -40;
const sh = (b, d) => b.map((v, i) => (i % 2 === 0 && i < 4 ? v + d : v));
const G = {
    BEZEL: sh([330, 152, 1406, 600, 30], DX), LCD: sh([470, 166, 1390, 550, 14], DX),
    LED: [401 + DX, 313, 13],
    DPAD: { cx: 180, cy: 365, len: 240, thick: 80, r: 12 },
    BTN_A: [1840 + BX, 330, 60], BTN_B: [1725 + BX, 412, 55],
    PILLS: [sh([720, 603, 810, 619], DX), sh([920, 603, 1010, 619], DX)],
    GRILL: { x: 1690 + BX, y: 590, step: 30, n: 6, w: 8, h: 80 },
    RPM_BAR: [590 + DX, 182, 380, 36, 16], OIL_BAR: [600 + DX, 388, 190, 28, 12], FUEL_BAR: [600 + DX, 436, 190, 28, 12],
    GEAR_BOX: [930 + DX, 236, 1110 + DX, 392, 5],
    ROAD: { x0: 495 + DX, x1: 1105 + DX, line: 522, dash: 536, dashW: 28, dashStep: 48 },
    CAR: { y: 470, px: 5, travel: 510 },            // the car is 22 x 10 cells of 5 px; it drives x0 .. x0 + 510
    PANEL: sh([1120, 180, 1370, 530, 12], DX),
};
// the Waze window (Custom Clusters 1.21.0): the console widens, split at x SPLIT between the gear box and the picture
// window: everything left of it slides left SHIFT px and everything right of it slides right (the d-pad and A / B off the
// panel), the middle filled by the console as it is at SPLIT (bezel, LCD), and the map shows in RECT, in the widened LCD
const MAP = { SPLIT: 1207, SHIFT: 380, RECT: [846, 184, 722, 348] };
// the console's x widened by s px each way (GLSL: the point to draw from, for x on the panel)
const widen = (x, s) => x + ' = ' + x + ' < ' + f(MAP.SPLIT) + ' - ' + s + ' ? ' + x + ' + ' + s + ' : (' + x + ' > ' + f(MAP.SPLIT) + ' + ' + s + ' ? ' + x + ' - ' + s + ' : ' + f(MAP.SPLIT) + ');';
// the picture boxes inside the panel layer (x, y, w, h, relative to the panel's top-left)
const PIC = { comfort: [7, 172, 236, 151], sport: [15, 20, 220, 310] };
// two LCD colours: [light, unlit segment]
const LCDS = {
    lime:  [[186, 218, 76], [163, 194, 61]],
    amber: [[242, 178, 58], [211, 150, 40]],
    grey:  [[178, 186, 182], [152, 160, 157]],     // Game Boi Goku in Comfort
    blue:  [[102, 186, 255], [78, 156, 226]],      // Game Boi Goku in Sport
    bat:   [[9, 9, 8], [44, 38, 14]],
    mystic: [[10, 8, 16], [52, 36, 14]],           // Game Boi Doctor Strange in Comfort (its portal brings its own purple)               // Game Boi Batman: a black LCD, its unlit segments dim yellow (its ink is yellow)
};
const INK = [16, 24, 10];
const f = (n) => (+n).toFixed(4);
const v3 = (c) => 'vec3(' + c.map((x) => f(x / 255)).join(', ') + ')';

// 22 x 10 pixel car, 1 = ink (rows top to bottom, written as numbers: bit 21 is the left column)
const CAR_ROWS = [
    '......kkkkkkkk........', '.....kk..kk..kk.......', '....kk...kk...kk......', '..kkkkkkkkkkkkkkkkkk..', '.kk................kk.',
    '.k..................k.', '.kkkkkkkkkkkkkkkkkkkk.', '...kkkk.......kkkk....', '..kk..kk.....kk..kk...', '...kkkk.......kkkk....',
].map((r) => parseInt(r.replace(/k/g, '1').replace(/\./g, '0'), 2));
// a pixel Z, 7 x 7, and its outline (9 x 9: the Z grown by one cell)
const Z_ROWS = ['1111111', '0000011', '0000110', '0001100', '0011000', '0110000', '1111111'];
const zCore = [], zEdge = [];
for (let y = 0; y < 9; y++) {
    let core = 0, edge = 0;
    for (let x = 0; x < 9; x++) {
        const on = (yy, xx) => yy >= 0 && yy < 7 && xx >= 0 && xx < 7 && Z_ROWS[yy][xx] === '1';
        const c = on(y - 1, x - 1);
        let e = false;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (on(y - 1 + dy, x - 1 + dx)) e = true;
        core = core * 2 + (c ? 1 : 0); edge = edge * 2 + (e ? 1 : 0);
    }
    zCore.push(core); zEdge.push(edge);
}
// a lightning bolt, 8 x 12: k = ink outline, y = fill
const BOLT = ['....kkkk', '...kyyk.', '..kyyk..', '.kyyk...', 'kyykkkk.', 'kyyyyyk.', '.kkkyyk.', '..kyyk..', '..kyk...', '.kyk....', '.kk.....', 'k.......'];
const boltInk = BOLT.map((r) => parseInt(r.replace(/k/g, '1').replace(/[.y]/g, '0'), 2));
const boltFill = BOLT.map((r) => parseInt(r.replace(/y/g, '1').replace(/[.k]/g, '0'), 2));

// a row lookup as an if-chain (GLSL ES 1.00 has no constant arrays)
const rowFn = (name, rows) => {
    const s = ['float ' + name + '(float r) {'];
    rows.forEach((v, i) => s.push('    ' + (i ? 'else ' : '') + 'if (r < ' + f(i + 0.5) + ') return ' + f(v) + ';'));
    s.push('    return 0.0;', '}');
    return s;
};

const COMMON = [
    'float cv(float d) { return clamp(0.5 - d, 0.0, 1.0); }',
    'float sdBox(vec2 p, vec2 c, vec2 h, float r) { vec2 d = abs(p - c) - (h - vec2(r)); return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r; }',
    'float bitAt(float row, float col, float width) { float k = clamp(col, 0.0, width - 1.0); return mod(floor(row / exp2(width - 1.0 - k)), 2.0) * step(0.0, col) * step(col, width - 1.0); }',
];
// a box round a part of the console (x0, y0, x1, y1, layer px): its drawing runs only inside it (the GPU skips it elsewhere,
// where it always came out as the body: the same picture for a fraction of the work, the owner Dec 10 2026: lighter for weak
// ID7s). /*@area*/ tells tools/shader_budget.js the share of the layer's pixels that run it.
// the bezel's box with room for its edge and anti-aliasing (everything from the bezel inwards is inside it)
const BZ = [G.BEZEL[0] - 4, G.BEZEL[1] - 4, G.BEZEL[2] + 4, G.BEZEL[3] + 4];
const inBox = (b, parent) => '/*@area ' + (((b[2] - b[0]) * (b[3] - b[1])) / (parent ? (parent[2] - parent[0]) * (parent[3] - parent[1]) : LW * LH)).toFixed(4) + '*/ if (p.x > ' + f(b[0]) + ' && p.x < ' + f(b[2]) + ' && p.y > ' + f(b[1]) + ' && p.y < ' + f(b[3]) + ')';
const rbox = (b) => 'sdBox(p, vec2(' + f((b[0] + b[2]) / 2) + ', ' + f((b[1] + b[3]) / 2) + '), vec2(' + f((b[2] - b[0]) / 2) + ', ' + f((b[3] - b[1]) / 2) + '), ' + f(b[4] || 0) + ')';

const segBar = (b, frac, hot, off) => {
    off = off || 'u_off.rgb';
    const [x, y, w, h, n] = b, gap = 5, sw = (w - gap * (n - 1)) / n;
    return [
        '    {',
        '        float dx = p.x - ' + f(x) + ';',
        '        float i = floor(dx / ' + f(sw + gap) + ');',
        '        float m = step(0.0, dx) * step(dx, ' + f(w) + ') * step(mod(dx, ' + f(sw + gap) + '), ' + f(sw) + ') * step(' + f(y) + ', p.y) * step(p.y, ' + f(y + h) + ');',
        '        float on = step(i + 0.5, floor(clamp(' + frac + ', 0.0, 1.0) * ' + f(n) + ' + 0.5));',
        '        vec3 lit = mix(INK, ' + off + ', ' + hot + ');',
        '        c = mix(c, mix(' + off + ', lit, on), m);',
        '    }',
    ];
};

// the console's colours (GLSL vec3s): Game Boi's grey handheld; SKINS.bat is Game Boi Batman's black one, its LCD dark and
// its ink (the lit segments, the frames, the road and the car) yellow
const SKIN_GREY = {
    ink: v3(INK), body: 'vec3(0.847, 0.847, 0.831)', dpadShadow: 'vec3(0.612, 0.612, 0.596)', dpad: 'vec3(0.184, 0.184, 0.208)',
    btnShadow: 'vec3(0.612, 0.612, 0.596)', btn: 'vec3(0.659, 0.196, 0.369)', btnRim: 'vec3(0.431, 0.122, 0.239)', pill: 'vec3(0.706, 0.706, 0.722)',
    grill: 'vec3(0.184, 0.184, 0.208)', bezel: 'vec3(0.294, 0.294, 0.341)', bezelRim: 'vec3(0.165, 0.165, 0.188)',
};
const SKINS = {
    grey: SKIN_GREY,
    bat: {
        ink: v3([255, 212, 51]), body: v3([20, 20, 24]), dpadShadow: v3([4, 4, 6]), dpad: v3([54, 54, 62]),
        btnShadow: v3([4, 4, 6]), btn: v3([255, 204, 40]), btnRim: v3([168, 124, 10]), pill: v3([58, 58, 66]),
        grill: v3([4, 4, 6]), bezel: v3([40, 40, 46]), bezelRim: v3([10, 10, 12]),
    },
};
// A skin with "portal": two palettes, its colours mixed per pixel by how far the point is inside u_portal (x, y, radius, soft
// edge; panel px): Game Boi Doctor Strange's portal turns the console from one to the other as it opens (shared/gbsdash.js)
const portalSkin = (A, B) => {
    const mixed = {};
    Object.keys(A).forEach((k) => { mixed[k] = 'mix(' + A[k] + ', ' + B[k] + ', pw)'; });
    mixed.portal = true;
    return mixed;
};
const dashFs = (K) => [
    'precision highp float;',
    'uniform vec4 u_d;', 'uniform vec4 u_e;', 'uniform vec4 u_lcd;', 'uniform vec4 u_off;',
].concat(K.portal ? ['uniform vec4 u_portal;'] : [], [
    'varying vec2 v_uv;',
    K.portal ? 'vec3 INK;' : 'const vec3 INK = ' + K.ink + ';',
]).concat(COMMON, rowFn('carRow', CAR_ROWS), [
    'void main() {',
    '    vec2 p = v_uv * vec2(' + f(LW) + ', ' + f(LH) + ');',
    '    ' + widen('p.x', 'u_e.x'),                                                 // widened for the Waze window
].concat(K.portal ? [
    '    float pw = 1.0 - smoothstep(u_portal.z - u_portal.w, u_portal.z, length(p - u_portal.xy));',
    '    INK = ' + K.ink + ';',
] : [], [
    '    vec3 c = ' + K.body + ';',                                     // the body
    // the d-pad: a shadow, then the cross (only round it)
    '    ' + inBox([G.DPAD.cx - G.DPAD.len / 2 - 8, G.DPAD.cy - G.DPAD.len / 2 - 8, G.DPAD.cx + G.DPAD.len / 2 + 10, G.DPAD.cy + G.DPAD.len / 2 + 10]) + ' {',
    '    for (int k = 0; k < 2; k++) {',
    '        vec2 o = k == 0 ? vec2(6.0) : vec2(0.0);',
    '        vec2 dc = vec2(' + f(G.DPAD.cx) + ', ' + f(G.DPAD.cy) + ') + o;',
    '        float d = min(sdBox(p, dc, vec2(' + f(G.DPAD.thick / 2) + ', ' + f(G.DPAD.len / 2) + '), ' + f(G.DPAD.r) + '), sdBox(p, dc, vec2(' + f(G.DPAD.len / 2) + ', ' + f(G.DPAD.thick / 2) + '), ' + f(G.DPAD.r) + '));',
    '        c = mix(c, k == 0 ? ' + K.dpadShadow + ' : ' + K.dpad + ', cv(d));',
    '    }',
    '    }',
    // A and B: shadow, button, darker rim (only round them)
    '    ' + inBox([G.BTN_B[0] - G.BTN_B[2] - 8, G.BTN_A[1] - G.BTN_A[2] - 8, G.BTN_A[0] + G.BTN_A[2] + 10, G.BTN_B[1] + G.BTN_B[2] + 12]) + ' {',
    '    for (int k = 0; k < 2; k++) {',
    '        vec3 b = k == 0 ? vec3(' + G.BTN_A.map(f).join(', ') + ') : vec3(' + G.BTN_B.map(f).join(', ') + ');',
    '        c = mix(c, ' + K.btnShadow + ', cv(length(p - b.xy - vec2(4.0, 6.0)) - b.z));',
    '        float d = length(p - b.xy) - b.z;',
    '        c = mix(c, ' + K.btn + ', cv(d));',
    '        c = mix(c, ' + K.btnRim + ', cv(abs(d + 2.0) - 2.0));',
    '    }',
    '    }',
    // SELECT / START
    '    c = mix(c, ' + K.pill + ', cv(' + rbox(G.PILLS[0].concat([8])) + '));',
    '    c = mix(c, ' + K.pill + ', cv(' + rbox(G.PILLS[1].concat([8])) + '));',
    // the speaker slots: six bars leaning 30 degrees (only round them)
    '    ' + inBox([G.GRILL.x - 28, G.GRILL.y - 41, G.GRILL.x + (G.GRILL.n - 1) * G.GRILL.step + 28, G.GRILL.y + 41]) + ' {',
    '    for (int k = 0; k < ' + G.GRILL.n + '; k++) {',
    '        vec2 q = p - vec2(' + f(G.GRILL.x) + ' + float(k) * ' + f(G.GRILL.step) + ', ' + f(G.GRILL.y) + ');',
    '        q = vec2(0.8660 * q.x + 0.5 * q.y, -0.5 * q.x + 0.8660 * q.y);',
    '        c = mix(c, ' + K.grill + ', cv(sdBox(q, vec2(0.0), vec2(' + f(G.GRILL.w / 2) + ', ' + f(G.GRILL.h / 2) + '), 4.0)));',
    '    }',
    '    }',
    // the bezel and everything in it (only inside its box: outside it all of this left the body as it was)
    '    ' + inBox(BZ) + ' {',
    '    float sb = ' + rbox(G.BEZEL) + ';',
    '    c = mix(c, ' + K.bezel + ', cv(sb));',
    '    c = mix(c, ' + K.bezelRim + ', cv(abs(sb + 2.0) - 2.0));',
    '    float led = length(p - vec2(' + f(G.LED[0]) + ', ' + f(G.LED[1]) + ')) - ' + f(G.LED[2]) + ';',
    '    c = mix(c, mix(vec3(0.910, 0.200, 0.169), vec3(0.478, 0.165, 0.149), u_e.y), cv(led));',
    // the LCD with its ink frame
    '    float sl = ' + rbox(G.LCD) + ';',
    '    c = mix(c, ' + (K.lcd || 'u_lcd.rgb') + ', cv(sl));',
    '    c = mix(c, INK, cv(abs(sl + 3.0) - 3.0));',
    // bars: rpm (dark segments; all of them pale while flashing), oil and fuel (pale while their warning is on)
].concat(
    segBar(G.RPM_BAR, 'u_d.x / 8000.0', 'u_e.y', K.off),
    segBar(G.OIL_BAR, 'u_d.y', 'u_e.z', K.off),
    segBar(G.FUEL_BAR, 'u_d.z', 'u_e.w', K.off),
    [
        // the gear box, the picture panel's frame (its picture is another layer)
        '    float gb = ' + rbox(G.GEAR_BOX.slice(0, 4).concat([0])) + ';',
        '    c = mix(c, INK, cv(abs(gb + ' + f(G.GEAR_BOX[4] / 2) + ') - ' + f(G.GEAR_BOX[4] / 2) + '));',
        '    float pf = ' + rbox(G.PANEL) + ';',
        '    c = mix(c, INK, cv(abs(pf + 3.0) - 3.0));',
        // the road: a line, dashes, the car
        '    float rd = step(' + f(G.ROAD.x0) + ', p.x) * step(p.x, ' + f(G.ROAD.x1) + ');',
        '    c = mix(c, INK, rd * step(' + f(G.ROAD.line) + ', p.y) * step(p.y, ' + f(G.ROAD.line + 5) + '));',
        '    c = mix(c, INK, rd * step(mod(p.x - ' + f(G.ROAD.x0) + ', ' + f(G.ROAD.dashStep) + '), ' + f(G.ROAD.dashW) + ') * step(' + f(G.ROAD.dash) + ', p.y) * step(p.y, ' + f(G.ROAD.dash + 5) + '));',
        '    ' + inBox([G.ROAD.x0 - 2, G.CAR.y - 2, G.ROAD.x0 + G.CAR.travel + 22 * G.CAR.px + 2, G.CAR.y + 10 * G.CAR.px + 2], BZ) + ' {',
        '    float cx = floor((p.x - ' + f(G.ROAD.x0) + ' - u_d.w) / ' + f(G.CAR.px) + ');',
        '    float cy = floor((p.y - ' + f(G.CAR.y) + ') / ' + f(G.CAR.px) + ');',
        '    float fade = smoothstep(0.0, 30.0, u_d.w) * smoothstep(' + f(G.CAR.travel) + ', ' + f(G.CAR.travel - 30) + ', u_d.w);',
        '    float car = bitAt(carRow(cy), cx, 22.0) * step(0.0, cx) * step(cx, 21.0) * step(0.0, cy) * step(cy, 9.0);',
        '    c = mix(c, INK, car * max(fade, step(u_d.w, 0.5)));',
        '    }',
        '    }',
        '    gl_FragColor = vec4(c, 1.0);',
        '}',
    ]))).join('\n');
const DASH_FS = dashFs(SKIN_GREY);
// Game Boi Doctor Strange: dark indigo with gold ink (Comfort); inside the portal (Sport) deep purple with violet ink and
// pink buttons, the LCD purple-black
SKINS.mysticA = {
    ink: v3([255, 180, 58]), body: v3([22, 20, 30]), dpadShadow: v3([6, 5, 10]), dpad: v3([52, 48, 66]),
    btnShadow: v3([6, 5, 10]), btn: v3([255, 170, 40]), btnRim: v3([170, 96, 10]), pill: v3([56, 52, 70]),
    grill: v3([6, 5, 10]), bezel: v3([38, 34, 52]), bezelRim: v3([12, 10, 18]), lcd: 'u_lcd.rgb', off: 'u_off.rgb',
};
SKINS.mysticB = {
    ink: v3([214, 150, 255]), body: v3([40, 14, 70]), dpadShadow: v3([16, 4, 30]), dpad: v3([90, 40, 140]),
    btnShadow: v3([16, 4, 30]), btn: v3([255, 90, 230]), btnRim: v3([150, 30, 130]), pill: v3([80, 36, 120]),
    grill: v3([16, 4, 30]), bezel: v3([60, 22, 100]), bezelRim: v3([20, 6, 36]), lcd: v3([16, 4, 30]), off: v3([62, 30, 92]),
};
SKINS.mystic = portalSkin(SKINS.mysticA, SKINS.mysticB);

const PIC_FS = [
    'precision highp float;',
    'uniform sampler2D u_tex;', 'uniform vec2 u_art;', 'uniform float u_clock;', 'uniform vec2 u_s;', 'uniform vec4 u_pic;', 'uniform vec4 u_size;',
    'varying vec2 v_uv;',
    'const vec3 INK = ' + v3(INK) + ';',
].concat(COMMON, rowFn('zCore', zCore), rowFn('zEdge', zEdge), rowFn('boltInk', boltInk), rowFn('boltFill', boltFill), [
    // a pixel Z at o (top-left), k px a cell: 2 ink, 1 light outline, 0 none
    'float zAt(vec2 p, vec2 o, float k) {',
    '    vec2 q = floor((p - o) / k);',
    '    if (q.x < 0.0 || q.y < 0.0 || q.x > 8.0 || q.y > 8.0) return 0.0;',
    '    return bitAt(zCore(q.y), q.x, 9.0) * 2.0 + (1.0 - bitAt(zCore(q.y), q.x, 9.0)) * bitAt(zEdge(q.y), q.x, 9.0);',
    '}',
    // a bolt at o, k px a cell: 2 ink, 1 fill (yellow or white), 0 none
    'float boltAt(vec2 p, vec2 o, float k) {',
    '    vec2 q = floor((p - o) / k);',
    '    if (q.x < 0.0 || q.y < 0.0 || q.x > 7.0 || q.y > 11.0) return 0.0;',
    '    return bitAt(boltInk(q.y), q.x, 8.0) * 2.0 + bitAt(boltFill(q.y), q.x, 8.0);',
    '}',
    // flicker: on for some tenths of each period, by a seed
    'float flick(float t, float period, float seed) { float k = floor(t / period * 10.0); return step(0.62, fract(sin(k * 12.9898 + seed * 78.233) * 43758.5453)); }',
    'void main() {',
    '    vec2 p = v_uv * u_size.xy;',
    '    float t = u_clock, sport = u_s.x;',
    // the picture moves: Comfort bobs (6 px, 2.4 s), Sport shakes (3 px, harder and tilting past 6000 rpm)
    '    float amp = 4.0 + 8.0 * u_s.y;',
    '    vec2 sh = sport * amp * vec2(sin(t * 47.0) * 0.8 + sin(t * 83.0) * 0.4, sin(t * 59.0 + 1.3) * 0.7 + sin(t * 97.0) * 0.3);',
    '    vec2 bob = (1.0 - sport) * vec2(0.0, 3.0 - 3.0 * cos(t * 2.618));',
    '    vec2 q = p - sh - bob;',
    '    float ang = sport * u_s.y * 0.06 * sin(t * 31.0);',
    '    vec2 cen = u_pic.xy + 0.5 * u_pic.zw;',
    '    q = cen + mat2(cos(ang), -sin(ang), sin(ang), cos(ang)) * (q - cen);',
    // fit the picture inside its box, aspect kept
    '    float sc = min(u_pic.z / u_art.x, u_pic.w / u_art.y);',
    '    vec2 dim = u_art * sc;',
    '    vec2 uv = (q - (cen - 0.5 * dim)) / dim;',
    '    vec4 tx = texture2D(u_tex, clamp(uv, 0.0, 1.0)) * step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);',   // one straight read
    '    vec4 o = vec4(tx.rgb * tx.a, tx.a);',
    '    if (sport < 0.5) {',
    // three Zs take turns floating up from the head and fading
    '        for (int i = 0; i < 3; i++) {',
    '            float fi = float(i);',
    '            float ph = fract((t - fi * 1.2) / 3.6);',
    '            float k = 4.0 + 2.0 * fi;',
    '            vec2 base = vec2(138.0 + fi * 6.0, 140.0 - fi * 54.0);',
    '            vec2 zo = base + vec2(10.0 * sin(ph * 6.2832), 40.0 - 80.0 * ph);',
    '            float a = smoothstep(0.0, 0.15, ph) * (1.0 - smoothstep(0.45, 1.0, ph));',
    '            float z = zAt(p, zo, k);',
    '            vec4 zc = z > 1.5 ? vec4(INK, 1.0) : (z > 0.5 ? vec4(0.941, 0.973, 0.863, 1.0) : vec4(0.0));',
    '            o = mix(o, vec4(zc.rgb, 1.0), zc.a * a);',
    '        }',
    '    } else {',
    // five bolts flicker round the picture
    // five bolts flicker round the picture (written out, no loop)
    '        {',
    '            vec3 b = vec3(8.0, 10.0, 7.0);',
    '            float on = flick(t + 0.00, 0.45, 1.0);',
    '            float kk = floor((t + 0.00) / 0.45 * 10.0);',
    '            b.xy += vec2(fract(sin(kk * 7.13 + 0.0) * 91.7), fract(sin(kk * 3.71 + 0.0) * 57.3)) * 16.0 - 8.0;',
    '            b.z += step(0.5, fract(sin(kk * 1.93 + 0.0) * 31.1));',
    '            float v = boltAt(p, b.xy, b.z);',
    '            o = mix(o, vec4(mix(vec3(1.0, 0.886, 0.235), INK, step(1.5, v)), 1.0), step(0.5, v) * on);',
    '        }',
    '        {',
    '            vec3 b = vec3(192.0, 34.0, 7.0);',
    '            float on = flick(t + 0.37, 0.57, 2.0);',
    '            float kk = floor((t + 0.37) / 0.57 * 10.0);',
    '            b.xy += vec2(fract(sin(kk * 7.13 + 1.0) * 91.7), fract(sin(kk * 3.71 + 1.0) * 57.3)) * 16.0 - 8.0;',
    '            b.z += step(0.5, fract(sin(kk * 1.93 + 1.0) * 31.1));',
    '            float v = boltAt(p, b.xy, b.z);',
    '            o = mix(o, vec4(mix(vec3(1.0, 1.0, 0.941), INK, step(1.5, v)), 1.0), step(0.5, v) * on);',
    '        }',
    '        {',
    '            vec3 b = vec3(20.0, 240.0, 5.0);',
    '            float on = flick(t + 0.74, 0.69, 3.0);',
    '            float kk = floor((t + 0.74) / 0.69 * 10.0);',
    '            b.xy += vec2(fract(sin(kk * 7.13 + 2.0) * 91.7), fract(sin(kk * 3.71 + 2.0) * 57.3)) * 16.0 - 8.0;',
    '            b.z += step(0.5, fract(sin(kk * 1.93 + 2.0) * 31.1));',
    '            float v = boltAt(p, b.xy, b.z);',
    '            o = mix(o, vec4(mix(vec3(1.0, 0.886, 0.235), INK, step(1.5, v)), 1.0), step(0.5, v) * on);',
    '        }',
    '        {',
    '            vec3 b = vec3(186.0, 260.0, 7.0);',
    '            float on = flick(t + 1.11, 0.81, 4.0);',
    '            float kk = floor((t + 1.11) / 0.81 * 10.0);',
    '            b.xy += vec2(fract(sin(kk * 7.13 + 3.0) * 91.7), fract(sin(kk * 3.71 + 3.0) * 57.3)) * 16.0 - 8.0;',
    '            b.z += step(0.5, fract(sin(kk * 1.93 + 3.0) * 31.1));',
    '            float v = boltAt(p, b.xy, b.z);',
    '            o = mix(o, vec4(mix(vec3(1.0, 1.0, 0.941), INK, step(1.5, v)), 1.0), step(0.5, v) * on);',
    '        }',
    '        {',
    '            vec3 b = vec3(102.0, 6.0, 5.0);',
    '            float on = flick(t + 1.48, 0.93, 5.0);',
    '            float kk = floor((t + 1.48) / 0.93 * 10.0);',
    '            b.xy += vec2(fract(sin(kk * 7.13 + 4.0) * 91.7), fract(sin(kk * 3.71 + 4.0) * 57.3)) * 16.0 - 8.0;',
    '            b.z += step(0.5, fract(sin(kk * 1.93 + 4.0) * 31.1));',
    '            float v = boltAt(p, b.xy, b.z);',
    '            o = mix(o, vec4(mix(vec3(1.0, 0.886, 0.235), INK, step(1.5, v)), 1.0), step(0.5, v) * on);',
    '        }',
    // the frame flashes red (over the ink frame drawn by gbdash)
    '        float fr = sdBox(p, 0.5 * u_size.xy, 0.5 * u_size.xy, 12.0);',
    '        float edge = cv(abs(fr + 3.0) - 3.0) * flick(t, 1.5, 9.0);',
    '        o = mix(o, vec4(0.910, 0.200, 0.169, 1.0), edge);',
    '    }',
    '    gl_FragColor = o;',
    '}',
]).join('\n');

// Game Boi Goku's picture window (gbgoku; was gbpic's u_fx path). Its texture is the art over a flame mask the app makes
// when the theme is built (hud.js gbAura: the art's alpha smeared upward, weighted, in the lower half), so each pixel
// reads the texture exactly twice, straight, outside any loop or branch: Pikachu and Goku were the only themes that read a
// texture inside loops (the flame aura, six reads) and the only ones that crashed a friend's cluster (Dec 9 2026).
const GOKU_FS = [
    'precision highp float;',
    'uniform sampler2D u_tex;', 'uniform vec2 u_art;', 'uniform float u_clock;', 'uniform vec2 u_s;', 'uniform vec4 u_pic;', 'uniform vec4 u_size;',
    'uniform vec2 u_hair;',
    'varying vec2 v_uv;',
    'float hsh(float x) { return fract(sin(x * 12.9898) * 43758.5453); }',
    'float inside(vec2 uv) { return step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0); }',
    'void main() {',
    '    vec2 p = v_uv * u_size.xy;',
    '    float t = u_clock, sport = u_s.x, en = u_s.y;',
    '    float bobA = mix(3.0, 5.0, sport), bobW = mix(2.618, 7.0, sport);',
    '    vec2 q = p - vec2(0.0, bobA - bobA * cos(t * bobW));',
    '    vec2 cen = u_pic.xy + 0.5 * u_pic.zw;',
    '    float sc = min(u_pic.z / u_art.x, u_pic.w / u_art.y);',
    '    vec2 dim = u_art * sc;',
    '    vec2 uv = (q - (cen - 0.5 * dim)) / dim;',
    '    float hw = (1.0 - smoothstep(u_hair.x, u_hair.y, uv.y)) * step(-0.25, uv.y);',
    '    float wave = sin(t * (2.2 + 3.0 * sport) + uv.y * 9.0) + 0.5 * sin(t * (3.7 + 4.0 * sport) + uv.y * 17.0 + 1.3);',
    '    vec2 suv = uv + vec2((1.5 + 2.5 * en + 2.0 * sport) * hw * hw * wave / dim.x, 0.0);',
    '    suv.y += sport * hw * (2.0 + 4.0 * en) * (0.5 + 0.5 * sin(t * 11.0 + floor(uv.x * 24.0) * 1.7)) / dim.y;',
    // read 1: the art (top half of the texture)
    '    vec4 tx = texture2D(u_tex, vec2(clamp(suv.x, 0.0, 1.0), clamp(suv.y, 0.0, 1.0) * 0.5)) * inside(suv);',
    '    vec4 o = vec4(tx.rgb * tx.a, tx.a);',
    // the flame aura (Sport): read 2, the baked mask (bottom half), at the 3 px pixel grid, swaying
    '    vec2 pq = floor(q / 3.0) * 3.0 + 1.5;',
    '    vec2 fuv = (pq - (cen - 0.5 * dim)) / dim;',
    '    fuv.x += sin(t * 6.0 + fuv.y * 30.0) * 2.5 / dim.x;',
    '    float a = texture2D(u_tex, vec2(clamp(fuv.x, 0.0, 1.0), 0.5 + clamp(fuv.y, 0.0, 1.0) * 0.5)).a * inside(fuv);',
    '    float hr = 1.0 - smoothstep(u_hair.y, u_hair.y + 0.18, fuv.y);',
    '    float n = 0.55 + 0.45 * sin(t * 13.0 + fuv.x * 40.0 + fuv.y * 25.0);',
    '    float flame = sport * min(1.0, a * hr * n * (1.0 - tx.a) * (1.1 + 0.5 * en));',
    '    vec3 fc = mix(vec3(0.04, 0.22, 0.70), vec3(0.92, 0.99, 1.0), smoothstep(0.35, 0.9, a * n));',
    '    o += vec4(fc, 1.0) * flame * (1.0 - o.a);',
    // pixel sparks drifting up (no texture)
    '    for (int i = 0; i < 14; i++) {',
    '        float fi = float(i);',
    '        float ph = fract(t * (0.25 + 0.35 * hsh(fi * 3.1)) * (0.7 + 0.8 * en) + hsh(fi * 7.7));',
    '        vec2 sp = vec2(u_pic.x + hsh(fi * 1.3) * u_pic.z + sin(t * 2.0 + fi) * 6.0, u_pic.y + u_pic.w * (1.05 - ph * 1.15));',
    '        float k = 2.0 + 2.0 * step(0.6, hsh(fi * 5.3));',
    '        float on = sport * step(max(abs(pq.x - sp.x), abs(pq.y - sp.y)), k) * sin(ph * 3.1416);',
    '        vec3 col = mix(vec3(0.35, 0.80, 1.0), vec3(1.0), step(mod(fi, 3.0), 0.5));',
    '        o = mix(o, vec4(col, 1.0), on);',
    '    }',
    '    gl_FragColor = o;',
    '}',
].join('\n');


// The Game Boi HUD (Custom HUDs, layouts gb / gb_sport): one effect per part, in the theme's LCD colour on the black HUD.
//   gbhud  part 0: the gear box (a frame); part 1: the rpm bar (segments like the cluster's: lit in the LCD colour, the
//          last ones before the redline red, every one red while the shift light flashes, unlit ones faint)
//   u_size (w, h), u_d (rpm, red zone from (rpm), flash 0/1, part), u_c / u_dim (lit and faint colour, rgba 0..1)
//   u_bar (segments, gap, frame thickness)
const HUD_FS = [
    'precision mediump float;',
    'uniform vec2 u_size;', 'uniform vec4 u_d;', 'uniform vec4 u_c;', 'uniform vec4 u_dim;', 'uniform vec3 u_bar;',
    'varying vec2 v_uv;',
    'void main() {',
    '    vec2 p = v_uv * u_size;',
    '    vec4 o = vec4(0.0);',
    '    if (u_d.w < 0.5) {',
    '        float t = u_bar.z;',
    '        float inside = step(t, p.x) * step(p.x, u_size.x - t) * step(t, p.y) * step(p.y, u_size.y - t);',
    '        o = vec4(u_c.rgb, u_c.a * (1.0 - inside));',
    '    } else {',
    '        float n = u_bar.x, gap = u_bar.y;',
    '        float slot = (u_size.x + gap) / n;',
    '        float i = floor(p.x / slot);',
    '        float fx = p.x - i * slot;',
    '        float m = step(fx, slot - gap) * step(0.0, i) * step(i, n - 1.0);',
    '        float lit = step(i + 0.5, floor(clamp(u_d.x / 8000.0, 0.0, 1.0) * n + 0.5));',
    '        float hot = step(u_d.y / 8000.0, (i + 0.5) / n);',
    '        vec3 red = vec3(1.0, 0.165, 0.165);',
    '        vec3 col = mix(u_c.rgb, red, max(hot, u_d.z));',
    '        o = mix(vec4(u_dim.rgb, u_dim.a), vec4(col, 1.0), lit) * m;',
    '    }',
    '    gl_FragColor = o;',
    '}'].join('\n');
// HUD geometry (800 x 480 target; only x 120..680, y 100..380 shows, and BMW draws its speed at x 120..350, y 235..380)
const HUD = { BOX: [360, 236, 500, 360, 4], BAR: [140, 150, 520, 36, 20], SPEED: [510, 680] };

module.exports = { gbdash: DASH_FS, gbpic: PIC_FS, gbgoku: GOKU_FS, gbhud: HUD_FS, gbdashBat: dashFs(SKINS.bat), gbdashMystic: dashFs(SKINS.mystic), LCDS, SKINS, widen, util: { COMMON, rowFn, f, v3, BOLT_INK: boltInk, BOLT_FILL: boltFill }, layout: { LW, LH, G, PIC, HUD, DX, BX, MAP } };
