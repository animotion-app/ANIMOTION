'use strict';
/**
 * The bottom bar of Fallout and Wasteland (Dec 28 2026, the owner: "add the fill bmw bottom back setting back and test on just
 * these two make the bottom bar fill and add our own things on the bottom bar such as time etc in the matching themes design").
 * Setting "stripFill", off by default. Over BMW's strip (y 660..720) the theme draws its own bar with the time, this trip's
 * distance, the range, the average speed, the oil's heat and the outside temperature.
 *
 * Two layers, one either side of BMW's gear letter: nothing of ours, not even a see-through layer, may reach over it, or BMW
 * draws black boxes on its dash until the next gear change (car test, Nov 14 2026; M cars and a G22 still drew them with the
 * letter clear, issues #1 and #11, so this is to be tried on a car before anyone gets it).
 *
 * stripbar: "skin" wl | fo. Uniforms: u_box (the layer's x, y, w, h on the panel), u_lk (the look 0 Electric .. 1 Hybrid .. 2
 * Sport, eased). No clock, no texture, no loop. Layouts: tools/gen_wl_cluster.js, tools/gen_fo_cluster.js through widgets().
 */
const Y0 = 660, H = 60;
const SIDES = { l: [0, 1374], r: [1506, 1920] };            // the gear letter's window between them (visible.js GEAR_LETTER 1380..1500)
// the slots, clear of BMW's seat-belt light (x 587..626) and of the red lamps beside it (from x 545 on a customer's 530e)
const SLOTS = [
    { id: 'Time', x: [60, 270], side: 'l', text: '{{time}}' },
    { id: 'Trip', x: [286, 532], side: 'l', text: '{{tripDist}} {{u:distLc}}' },
    { id: 'Range', x: [650, 918], side: 'l', text: '{{range}} {{u:distLc}}' },
    { id: 'Avg', x: [932, 1152], side: 'l', text: '{{avgSpeed}}', unit: '{{u:speedLc}}' },
    { id: 'Oil', x: [1166, 1356], side: 'l', text: '{{oil}} {{u:temp}}' },
    { id: 'Outside', x: [1554, 1836], side: 'r', text: '{{ambientH}} {{u:temp}}' },
];
const f = (n) => (+n).toFixed(4);

const HEAD = [
    'precision highp float;', 'uniform vec4 u_box;', 'uniform float u_lk;', 'varying vec2 v_uv;',
    'float hs(vec2 q) { return fract(sin(dot(q, vec2(12.9898, 78.233))) * 43758.5453); }',
    'float ns(vec2 q) { vec2 i = floor(q), u = fract(q); u = u * u * (3.0 - 2.0 * u); return mix(mix(hs(i), hs(i + vec2(1.0, 0.0)), u.x), mix(hs(i + vec2(0.0, 1.0)), hs(i + vec2(1.0, 1.0)), u.x), u.y); }',
];
/** The distance to the nearest slot: a box with round corners r, leaning by `lean` px a px. */
const slotSdf = (y0, y1, r, lean) => 'float sd(vec2 p) { float q = p.x + (p.y - 690.0) * ' + f(lean) + ', m = 1e3;\n' + SLOTS.map((s) =>
    '    m = min(m, abs(q - ' + f((s.x[0] + s.x[1]) / 2) + ') - ' + f((s.x[1] - s.x[0]) / 2) + ');').join('\n') +
    '\n    vec2 d = vec2(m, abs(p.y - ' + f((y0 + y1) / 2) + ') - ' + f((y1 - y0) / 2) + ') + ' + f(r) + '; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - ' + f(r) + '; }';

// Wasteland: the plain runs on into the dark, a lit line along the top as over the drive modes, a leaning glass plate per value
const WL_FS = HEAD.concat([
    slotSdf(668, 712, 7, 0.45),
    'void main() {',
    '    vec2 p = u_box.xy + v_uv * u_box.zw;',
    '    float sp = clamp(u_lk - 1.0, 0.0, 1.0), hy = clamp(u_lk, 0.0, 1.0) * (1.0 - sp);',
    '    vec3 acc = mix(mix(vec3(0.40, 1.0, 0.27), vec3(0.34, 0.96, 0.46), hy), vec3(1.0, 0.33, 0.12), sp);',
    '    float h = (p.y - 660.0) / 60.0, side = smoothstep(0.0, 70.0, p.x) * smoothstep(1920.0, 1850.0, p.x);',
    '    vec3 col = acc * (0.022 + 0.020 * ns(p * vec2(0.012, 0.05))) * (1.0 - 0.5 * h);',
    '    col += acc * side * (smoothstep(1.7, 0.6, abs(p.y - 662.0)) * 0.75 + exp(-abs(p.y - 662.0) / 6.0) * 0.14);',
    '    float d = sd(p);',
    '    col = mix(col, acc * 0.012, smoothstep(0.6, -0.6, d));',
    '    col += acc * (smoothstep(1.4, 0.4, abs(d)) * 0.50 + exp(-abs(d) / 5.0) * 0.07 + smoothstep(0.5, -0.5, d) * 0.045 * h);',
    '    gl_FragColor = vec4(col, 1.0);',
    '}',
]).join('\n');

// Fallout: the dash's painted steel, worn to rust at the edges, bolted on; each value in a black window with a brass rim
const FO_FS = HEAD.concat([
    slotSdf(669, 713, 9, 0),
    'void main() {',
    '    vec2 p = u_box.xy + v_uv * u_box.zw;',
    '    float sp = clamp(u_lk - 1.0, 0.0, 1.0), el = 1.0 - clamp(u_lk, 0.0, 1.0);',
    '    vec3 acc = mix(mix(vec3(1.0, 0.70, 0.20), vec3(0.30, 0.86, 1.0), el), vec3(1.0, 0.28, 0.10), sp);',
    '    float d = sd(p), n = ns(p * vec2(0.045, 0.09)) * 0.6 + ns(p * vec2(0.17, 0.31)) * 0.4, g = ns(p * vec2(0.6, 1.1));',
    '    float e = min(p.y - 660.0, 720.0 - p.y);',
    '    vec3 col = mix(vec3(0.045, 0.062, 0.082), vec3(0.085, 0.112, 0.135), n) * (0.80 + 0.35 * g);',
    '    float rust = smoothstep(0.52, 0.78, n + 0.30 * exp(-e / 7.0) + 0.26 * exp(-max(d, 0.0) / 6.0) - 0.05);',
    '    col = mix(col, mix(vec3(0.20, 0.095, 0.035), vec3(0.36, 0.20, 0.08), g), rust * 0.75);',
    '    col += vec3(0.30, 0.22, 0.13) * smoothstep(1.6, 0.4, abs(p.y - 662.0)) * (0.35 + 0.5 * n);',
    '    col *= smoothstep(-0.5, 2.0, p.y - 660.0) * smoothstep(0.0, 10.0, 720.0 - p.y);',
    // the bolts between the windows
    '    vec2 b = vec2(min(min(abs(p.x - 28.0), abs(p.x - 1893.0)), min(abs(p.x - 1533.0), abs(p.x - 1858.0))), p.y - 690.0);',
    '    float r = length(b);',
    '    col = mix(col, vec3(0.26, 0.17, 0.09) * (0.75 - 0.45 * b.y / 7.0), smoothstep(7.0, 6.0, r));',
    '    col = mix(col, vec3(0.03), smoothstep(2.0, 0.5, abs(r - 8.0)) * 0.7);',
    // the windows
    '    col = mix(col, vec3(0.016, 0.012, 0.008), smoothstep(0.7, -0.7, d));',
    '    col = mix(col, mix(vec3(0.34, 0.21, 0.09), vec3(0.58, 0.39, 0.17), smoothstep(713.0, 669.0, p.y)) * (0.65 + 0.5 * g), smoothstep(1.9, 0.9, abs(d - 1.0)));',
    '    col += acc * smoothstep(0.0, -2.0, d) * exp(d / 7.0) * 0.10;',
    '    gl_FragColor = vec4(col, 1.0);',
    '}',
]).join('\n');

const FS = { wl: WL_FS, fo: FO_FS };

/**
 * The layout's widgets: the two layers and the texts. o: skin, cell (font -> cell height), adv (font, text -> px), label and
 * value (the fonts), name (a slot's id -> what it is called), look: { label, value } as [colour, outline, Sport's colour, Sport's outline].
 */
function widgets(o) {
    const out = [], on = { toggle: 'stripFill' };
    Object.keys(SIDES).forEach((k) => out.push(Object.assign({ id: 'strip_' + k, type: 'stripbar', skin: o.skin, class: 'content', z: 0, x: SIDES[k][0], y: Y0, w: SIDES[k][1] - SIDES[k][0], h: H, stripRow: k }, on)));
    const text = (id, side, x, w, font, txt, c, align) => out.push(Object.assign({ id, type: 'text', z: 10, x: Math.round(x), y: Math.round(691 - o.cell(font) / 2), w: Math.round(w), h: o.cell(font), text: txt,
        font, color: c[0], outline: c[1], sportColor: c[2], sportOutline: c[3], glow: false, align, stripRow: side }, on));
    SLOTS.forEach((s) => {
        // the name at the slot's left, the value at its right (its unit after it where the value's font has no "/")
        const nm = o.name(s.id), nw = o.adv(o.label, nm) + 10, x0 = s.x[0] + 16, uw = s.unit ? 66 : 0, x1 = s.x[1] - 14 - uw;
        text('strip' + s.id + 'N', s.side, x0, nw, o.label, nm, o.look.label, 'left');
        text('strip' + s.id, s.side, x0 + nw + 2, x1 - x0 - nw - 2, o.value, s.text, o.look.value, 'right');
        if (s.unit) text('strip' + s.id + 'U', s.side, x1 + 4, uw, o.label, s.unit, o.look.value, 'left');
    });
    return out;
}

module.exports = { FS, SIDES, SLOTS, widgets };
