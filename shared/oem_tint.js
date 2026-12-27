'use strict';
/**
 * oem_tint.js - "BMW dash colour" (Custom Clusters, the oemTint setting and the BMW colour tab's wheel).
 *
 * With the cluster theme Off (BMW's own cluster), BMW's own dash in a colour: one effect layer over the whole panel, blended
 * with "min" (cluster-render render state, hello render_state 1): each channel becomes the smaller of ours and BMW's. Ours is
 * the colour exactly over BMW's own white line art (its outlines, ticks, numbers, small fuel and oil scales, bottom lines and
 * their glow), white everywhere else (which changes nothing), so BMW's white turns that colour and nothing else changes.
 * Where the line art is comes from a photo of the car's own cluster flattened to the panel (oem_tint_mask.js, made by
 * tools/gen_tint_mask.py: fitted to the display's edges to 2 px, a second photo agreeing to 1 px), sampled as an R8 asset.
 * Coloured things stay out of it by their colour (needles, red zone, warning lights, the cold zone), and the middle, the
 * bottom strip, the big speed and gear letter and the speed limit sign are cut out; the moving needles are kept clear
 * where they are now (along the numbers' path, from the speed and revs).
 *
 * The "M fade" style (oemStyle) adds a glowing band inside each dial's ring, amber to red, and takes the ticks there from
 * yellow to red (oem_style_map.js): a second layer under the colour, blended max.
 *
 * An owner whose dash differs from ours (other scales, another model) sends their own mask from a photo of it (the phone
 * page's Dash colour tab, oem_tint_custom.js): used in place of the built-in one, with its own needles' path.
 *
 * While this layer is up the panel target is shown, so the cluster takes BMW's media widget (slot 0x200) off screen, as
 * with any theme. Connection <app id>_tint. Plain Node 8 (the car's 8.16.2).
 */
const { ClusterRender } = require('./cluster_render_client');

const W = 1920, H = 720;
// the layer stops above BMW's bottom strip (y 660), as every theme does: a layer over the strip's gear letter makes BMW
// black out its gear box on the right (visible.js); the mask leaves the strip out anyway (Dec 9 2026)
const LH = 660;
const SYNC_MS = 1000;
const MK = require('./oem_tint_mask');
// BMW's own line art from a photo of the car's cluster (tools/gen_tint_mask.py): where the colour goes, an R8 asset sampled
// over the panel; the moving needles kept clear (their place from the speed and revs along the numbers' path)
const TINT_FS = `precision highp float;
varying vec2 v_uv;
uniform sampler2D u_tmask;
uniform vec4 u_tcol;
uniform vec4 u_nd1;
uniform vec4 u_nd2;
uniform vec4 u_n1a;
uniform vec4 u_n1b;
uniform vec4 u_n2a;
uniform vec4 u_n2b;
uniform vec4 u_ico;
// the needle's keep-clear strip: square at its inner end (nothing kept clear behind it), so the number the needle rests
// by keeps its colour (the owner's photos, Dec 18 2026: the 0 mph and the 1 of the revs stayed white at rest)
float seg(vec2 p, vec4 s) {
    vec2 pa = p - s.xy, ba = s.zw - s.xy;
    float t = dot(pa, ba) / max(dot(ba, ba), 1.0);
    if (t < 0.0) return 1e4;
    return length(pa - ba * min(t, 1.0));
}
// inside a number's box (centre, half size): the strip never cuts a number (the owner, Dec 24 2026: the 1 of the revs was
// half white at idle, the 20 at 12 mph)
float inBox(vec2 p, vec4 b) {
    vec2 d = abs(p - b.xy) - b.zw;
    return 1.0 - smoothstep(0.0, 3.0, max(d.x, d.y));
}
void main() {
    vec2 p = v_uv * vec2(${W.toFixed(1)}, ${LH.toFixed(1)});
    float m = texture2D(u_tmask, vec2(v_uv.x, v_uv.y * ${(LH / H).toFixed(6)})).r;
    // each dial has its own half of the panel: its needle, and the two numbers the needle is between
    float k = step(960.0, p.x);
    float clear = smoothstep(13.0, 24.0, seg(p, mix(u_nd1, u_nd2, k)));
    clear = max(clear, max(inBox(p, mix(u_n1a, u_n2a, k)), inBox(p, mix(u_n1b, u_n2b, k))));
    vec2 id = abs(p - u_ico.xy) - u_ico.zw;
    clear = max(clear, smoothstep(636.0, 640.0, p.y));      // BMW's line along the bottom: the needles end above it
    m *= clear * smoothstep(2.0, 8.0, max(id.x, id.y));
    gl_FragColor = vec4(mix(vec3(1.0), u_tcol.rgb, m * u_tcol.a), 1.0);
}
`;

// the "M fade" style (oem_style_map.js, tools/gen_oem_style.py; the owner, Dec 20 2026, a photo of an M dash: "can we have
// the Red / Yellow fades on the dials style"): inside each dial's ring a glowing band, amber at the dial's 0 to red at its
// top, and the ticks in that strip from yellow to red; the numbers and the rest keep the colour picked (or BMW's white).
// The ticks: in the colour layer (min), from the map's tick zone (b) and place along the dial (g)
// The fade's colours are uniforms (u_t0..u_t2 the ticks' three stops, u_b0, u_bm, u_b1 the band's), so the "Hue" style
// (the owner, Dec 22 2026: "the same effect as m fade but able for all colours and be able to mix colours") is the same
// layers with the owner's two colours: fadeColours()
const TICK_GRAD = `uniform vec4 u_t0;
uniform vec4 u_t1;
uniform vec4 u_t2;
vec3 tickCol(float s) {
    return mix(mix(u_t0.rgb, u_t1.rgb, smoothstep(0.25, 0.6, s)), u_t2.rgb, smoothstep(0.6, 0.95, s));
}`;
const TINT_STYLE_FS = TINT_FS.replace('uniform vec4 u_nd2;', 'uniform vec4 u_nd2;\nuniform sampler2D u_smap;\n' + TICK_GRAD)
    .replace('gl_FragColor = vec4(mix(vec3(1.0), u_tcol.rgb, m * u_tcol.a), 1.0);',
        `vec4 sm = texture2D(u_smap, vec2(v_uv.x, v_uv.y * ${(LH / H).toFixed(6)}));
    vec3 col = mix(u_tcol.rgb, tickCol(sm.g), sm.b);
    gl_FragColor = vec4(mix(vec3(1.0), col, m), 1.0);`);
// BMW's blue rings (a plug-in hybrid in Hybrid and Electric mode; 1.9.123, a customer's 530e, Dec 24 2026). The colour can
// only darken what BMW draws, so blue never becomes another colour: with a mask that has the rings' own plane (u_lmask,
// oem_tint_custom.js), the colour layer takes them down to black, and a layer above it (LINE_FS, blended "max") draws them
// in the colour. Both off round the needle, as the colour is. Only on a car with such a mask: others keep the shaders above
const withLine = (fs_) => fs_.replace('uniform vec4 u_nd2;', 'uniform vec4 u_nd2;\nuniform sampler2D u_lmask;')
    .replace(/, 1\.0\);\s*\}\s*$/, `, 1.0);
    float ln = texture2D(u_lmask, vec2(v_uv.x, v_uv.y * ${(LH / H).toFixed(6)})).r;
    gl_FragColor.rgb *= 1.0 - smoothstep(0.1, 0.4, ln) * clear;
}
`);
const LINE_FS = `precision highp float;
varying vec2 v_uv;
uniform sampler2D u_lmask;
uniform vec4 u_tcol;
uniform vec4 u_nd1;
uniform vec4 u_nd2;
float seg(vec2 p, vec4 s) {
    vec2 pa = p - s.xy, ba = s.zw - s.xy;
    float t = dot(pa, ba) / max(dot(ba, ba), 1.0);
    if (t < 0.0) return 1e4;
    return length(pa - ba * min(t, 1.0));
}
void main() {
    vec2 p = v_uv * vec2(${W.toFixed(1)}, ${LH.toFixed(1)});
    float ln = texture2D(u_lmask, vec2(v_uv.x, v_uv.y * ${(LH / H).toFixed(6)})).r;
    float k = smoothstep(0.45, 0.85, ln) * smoothstep(13.0, 24.0, seg(p, mix(u_nd1, u_nd2, step(960.0, p.x))));
    gl_FragColor = vec4(u_tcol.rgb * k, 1.0);
}
`;
const TINT_LINE_FS = withLine(TINT_FS), TINT_STYLE_LINE_FS = withLine(TINT_STYLE_FS);
// the band: its own layer under the colour, blended "max" (black adds nothing; over BMW's dark dial it glows), kept off the
// needles as the colour is. Its colours never above the ticks' (the colour layer's min would cut them): fadeColours
const BAND_FS = `precision highp float;
varying vec2 v_uv;
uniform sampler2D u_smap;
uniform vec4 u_nd1;
uniform vec4 u_nd2;
uniform vec4 u_b0;
uniform vec4 u_bm;
uniform vec4 u_b1;
uniform vec4 u_ico;
float seg(vec2 p, vec4 s) {
    vec2 pa = p - s.xy, ba = s.zw - s.xy;
    float t = dot(pa, ba) / max(dot(ba, ba), 1.0);
    if (t < 0.0) return 1e4;
    return length(pa - ba * min(t, 1.0));
}
void main() {
    vec2 p = v_uv * vec2(${W.toFixed(1)}, ${LH.toFixed(1)});
    vec4 sm = texture2D(u_smap, vec2(v_uv.x, v_uv.y * ${(LH / H).toFixed(6)}));
    float k = sm.r * smoothstep(13.0, 24.0, seg(p, u_nd1)) * smoothstep(13.0, 24.0, seg(p, u_nd2));
    vec2 id = abs(p - u_ico.xy) - u_ico.zw;
    k *= smoothstep(0.0, 26.0, length(max(id, 0.0)));
    vec3 band = mix(mix(u_b0.rgb, u_bm.rgb, smoothstep(0.3, 0.575, sm.g)), u_b1.rgb, smoothstep(0.575, 0.85, sm.g));
    gl_FragColor = vec4(band * k * 0.92, 1.0);
}
`;
/**
 * The fade's colours: { t0, t1, t2, b0, bm, b1 } (rgb 0..1). M fade: amber to red (the owner's M photo). Hue: from colour
 * a (hue, at each dial's 0) to colour b (at its top), the middle the hue half way round the shorter way; the band in the
 * colours themselves, the ticks a little lighter (so never under the band, as the min needs).
 */
/**
 * The Presets (oemStyle 'mfade', oemPreset; the owner, Dec 22 2026: "renam m fade to presets ... add the made as a preset
 * clickable and create more presets of colour scheme you think look good and name them all create 5"): the band's three
 * colours from each dial's 0 to its top (b0, bm, b1) and the ticks' (t0, t1, t2, lighter). M fade is the first (the owner's
 * M photo); the others are three-stop fades picked to read well on BMW's dark dash.
 */
const { PRESETS, PRESET_ORDER } = require('./oem_presets');
function fadeColours(style, a, b, preset) {
    if (style !== 'hue') { const P = PRESETS[preset] || PRESETS.mfade; return { t0: P.t0, t1: P.t1, t2: P.t2, b0: P.b0, bm: P.bm, b1: P.b1 }; }
    const d = ((b - a + 540) % 360) - 180, mid = (a + d / 2 + 360) % 360;
    const pure = (h) => { const f = (n) => { const k = (n + h / 60) % 6; return 1 - Math.max(0, Math.min(k, 4 - k, 1)); }; return [f(5), f(3), f(1)]; };
    const light = (c) => c.map((v) => v + (1 - v) * 0.35);
    const A = pure(a), M = pure(mid), B = pure(b);
    return { t0: light(A), t1: light(M), t2: light(B), b0: A, bm: M, b1: B };
}

/**
 * Where a needle is at `f` (0..1 of its scale) along the numbers' path `pts` ([f, x, y]): BMW's needle is a short bar that
 * points away from a pivot inside the dial, from just outside the number out across the outline (measured on the photo:
 * at 0 mph it runs from the 0 down and left), so the bar from there outwards is kept clear and the number keeps the colour.
 */
function needleAt(pts, f, pivot) {
    f = Math.max(0, Math.min(1, f));
    let i = 1;
    while (i < pts.length - 1 && pts[i][0] < f) i++;
    const a = pts[i - 1], b = pts[i], t = Math.max(0, Math.min(1, (f - a[0]) / ((b[0] - a[0]) || 1)));
    const x = a[1] + (b[1] - a[1]) * t, y = a[2] + (b[2] - a[2]) * t;
    let nx = x - pivot[0], ny = y - pivot[1];
    const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l;
    return [x + nx * 26, y + ny * 26, x + nx * 120, y + ny * 120];      // from just past the number (1.9.108: was 20, round-ended)
}
const SPEED_MID = [600, 470], REV_MID = [1320, 470];
/**
 * The dash of a 118i (F40) customer, Dec 25 2026 (1.9.155; "only a few small sections of the lower outlines remain white"),
 * and of others laid out as his: a speedo of eight numbers (0 to 260 km/h, 0 to 160 mph), a rev counter to 7. Its needles don't
 * point from needleAt()'s pivots: the strip kept clear for them lay some 25 px off, a white piece in the outline. Read off his
 * Sport photo, put on the panel by its 16 numbers (3 px): each number's tick, [x, y] where it meets the outline and the way it
 * points. The needle points the same way and ends just inside the outline, so the outline keeps its colour whole. nums: where
 * the numbers are, to know such a dash by (docs/phone/dashmask.js PRESETS); a dash that isn't one keeps needleAt().
 */
const LIKE = {
    speed: { nums: [[390, 586], [286, 558], [204, 457], [160, 338], [249, 225], [368, 141], [527, 107], [699, 94]],
        ticks: [[360, 645, -20, 10], [227, 597, -21, 6], [138, 475, -24, 2], [85, 335, -22, -2], [176, 195, -23, -3], [316, 96, -25, -9], [500, 59, -17, -7], [694, 41, -16, -14]] },
    rev: { nums: [[1528, 597], [1646, 560], [1719, 451], [1768, 335], [1677, 217], [1545, 137], [1377, 102], [1199, 88]],
        ticks: [[1558, 647, 16, 11], [1695, 598, 23, 4], [1778, 478, 23, 1], [1832, 344, 26, 0], [1740, 203, 26, 1], [1598, 101, 26, -8], [1411, 62, 15, -10], [1222, 40, 19, -17]] },
};
/**
 * The owner's X3 M (1.9.157, his photo in the dark, Dec 27 2026, put on the panel to 3 px): the same for the standard mask's
 * dash, its needles longer (from under the number). `len` how far back from the tick the strip starts.
 */
const OWN = {
    len: 105,
    speed: { ticks: [[355, 641, -70, 33], [268, 630, -64, 30], [185, 549, -75, 22], [127, 450, -70, 10], [92, 343, -70, -1], [145, 242, -72, -10], [232, 157, -57, -19], [338, 96, -41, -21], [458, 69, -75, -66], [584, 58, -51, -86], [708, 47, -10, -99]] },
    rev: { ticks: [[1572, 638, 69, 34], [1688, 601, 66, 29], [1776, 478, 79, 14], [1828, 343, 80, 0], [1756, 221, 64, -12], [1644, 130, 88, -47], [1508, 76, 63, -78], [1364, 57, 34, -94], [1218, 47, 10, -99]] },
};
/** Is a dial (its numbers' path, [f, x, y]) laid out as that dash's? Every number within 24 px of its place. */
function dialLike(which, pts) {
    const L = LIKE[which];
    return !!pts && pts.length === L.nums.length && pts.every((q, i) => Math.hypot(q[1] - L.nums[i][0], q[2] - L.nums[i][1]) < 24);
}
/** How far along a line of points [x, y] the place on it nearest to p is; and the point `at` along it. */
function alongOf(R, p) {
    let best = 1e9, at = 0, sum = 0;
    for (let i = 1; i < R.length; i++) {
        const a = R[i - 1], dx = R[i][0] - a[0], dy = R[i][1] - a[1], l = Math.hypot(dx, dy), t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (l * l)));
        const d = Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t);
        if (d < best) { best = d; at = sum + l * t; }
        sum += l;
    }
    return at;
}
function pointAt(R, at) {
    for (let i = 1; i < R.length; i++) {
        const l = Math.hypot(R[i][0] - R[i - 1][0], R[i][1] - R[i - 1][1]);
        if (at <= l || i === R.length - 1) { const t = Math.min(1, at / l); return [R[i - 1][0] + (R[i][0] - R[i - 1][0]) * t, R[i - 1][1] + (R[i][1] - R[i - 1][1]) * t]; }
        at -= l;
    }
    return R[0];
}
/** The strip kept clear on such a dash for the needle at `f`: from past the numbers to just inside the outline. */
function needleLike(which, pts, f, set) {
    const S = set || LIKE, i = between(pts, f), a = S[which].ticks[i[0]], b = S[which].ticks[i[1]], len = S.len || 74, R = MASK_RINGS[which === 'speed' ? 0 : 1];
    const t = Math.max(0, Math.min(1, (Math.max(0, Math.min(1, f)) - pts[i[0]][0]) / ((pts[i[1]][0] - pts[i[0]][0]) || 1)));
    // along the outline from tick to tick, each tick's own few px off the ring's line eased between them
    const sa = alongOf(R, a), sb = alongOf(R, b), pa = pointAt(R, sa), pb = pointAt(R, sb), p = pointAt(R, sa + (sb - sa) * t);
    const x = p[0] + (a[0] - pa[0]) * (1 - t) + (b[0] - pb[0]) * t, y = p[1] + (a[1] - pa[1]) * (1 - t) + (b[1] - pb[1]) * t;
    const la = Math.hypot(a[2], a[3]), lb = Math.hypot(b[2], b[3]);
    let dx = a[2] / la * (1 - t) + b[2] / lb * t, dy = a[3] / la * (1 - t) + b[3] / lb * t;
    const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
    return [x - dx * len, y - dy * len, x - dx * 31, y - dy * 31];      // (the shader's strip reaches 13 to 24 px past its end)
}
/**
 * The lines along the bottom of that dash, from the rings to the middle: BMW's own, always in the same place, so filled in on
 * the car (the photo's mask had missed the right one, and leaves out the left one's tip with the warning lights under it).
 * [x from, x to, y at each end, half the height]. The speed limit sign stays clear, and the check-control triangle, which stands just above the right
 * one (as on the owner's X3 M): that line whole below it (1.9.158, the owner: "colour it").
 */
const LOW_LINES = { speed: [[585, 752, 633, 633, 8]], rev: [[1172, 1492, 633, 634, 8], [1492, 1522, 634, 648, 9], [1522, 1640, 648, 647, 9]] };
function lowLines(mask, which) { return fillLines(mask, LOW_LINES[which]); }
/**
 * BMW's lines under the big speed and the gear letter on the owner's X3 M (1.9.156, his photo, Dec 27 2026): the standard mask
 * and one from his photo coloured the one under the speed only part of the way, the rest white. Read off that photo and the
 * ID7 theme's picture. For the standard mask, and a mask of a dash laid out as his (its numbers where the standard one's are).
 */
const MID_LINES = {
    // and (1.9.157, "small bit missing on the bottom left") the lines along the bottom, whole to their ends by the middle
    speed: [[284, 706, 410, 410, 7], [262, 706, 648, 648, 8], [703, 760, 647, 622, 9], [757, 858, 622, 622, 6]],
    rev: [[1330, 1640, 411, 411, 7], [1070, 1182, 621, 621, 6], [1180, 1224, 622, 645, 10], [1222, 1640, 645, 645, 8]],          // (411: not further left, BMW's map can reach there)
};
// the speed limit sign and the check-control triangle on that dash ([x, y, r]): its line runs clear below the triangle
const OWN_SIGNS = [[544, 616, 46], [1265, 608, 22]], SIGNS = [[537, 607, 58], [1265, 606, 20]];
// the small gauges' thin outer lines [x, y] (white: a mask has only the inner ones), and the oil's symbol with its °C, whole
// (1.9.157, his close-up: "the oil logo on the right is messy": a photo's mask had half of its strokes): [x, y, w, h]
const OWN_RIMS = {
    speed: [[31, 447], [15, 470], [7.5, 492], [9.5, 512], [30, 560], [50, 595], [75, 627], [100, 646], [117, 652.5], [164, 653.5]],
    rev: [[1889, 442], [1910, 475], [1912.5, 490], [1909.5, 510], [1875, 580], [1860, 605], [1835, 630], [1820, 641], [1800, 646.5], [1757, 647]],
};
const OWN_BOX = { rev: [1864, 572, 55, 52] };
function midLines(mask, which) {
    const w = MK.W, h = MK.H, R = OWN_RIMS[which], b = OWN_BOX[which];
    fillLines(mask, MID_LINES[which], OWN_SIGNS);
    for (let i = 1; i < R.length; i++) {
        const a = R[i - 1], dx = R[i][0] - a[0], dy = R[i][1] - a[1], l2 = dx * dx + dy * dy;
        for (let y = Math.max(0, (Math.min(a[1], R[i][1]) - 6) >> 1); y <= Math.min(h - 1, (Math.max(a[1], R[i][1]) + 6) >> 1); y++) for (let x = Math.max(0, (Math.min(a[0], R[i][0]) - 6) >> 1); x <= Math.min(w - 1, (Math.max(a[0], R[i][0]) + 6) >> 1); x++) {
            const X = x * 2 + 1 - a[0], Y = y * 2 + 1 - a[1], t = Math.max(0, Math.min(1, (X * dx + Y * dy) / l2));
            if (Math.hypot(X - dx * t, Y - dy * t) <= 4.5) mask[y * w + x] = 255;
        }
    }
    if (b) for (let y = b[1] >> 1; y < (b[1] + b[3]) >> 1; y++) mask.fill(255, y * w + (b[0] >> 1), y * w + Math.min(w, (b[0] + b[2]) >> 1));
    return mask;
}
/** Is a dial (its numbers' path) laid out as the standard mask's, the owner's X3 M? */
function dialOwn(which, pts) {
    const L = which === 'speed' ? MK.SPEED : MK.REV;
    return !!pts && pts.length === L.length && pts.every((q, i) => Math.hypot(q[1] - L[i][1], q[2] - L[i][2]) < 24);
}
function fillLines(mask, lines, signs) {
    const w = MK.W;
    lines.forEach((q) => {
        for (let X = q[0]; X <= q[1]; X += 2) {
            const c = q[2] + (q[3] - q[2]) * (X - q[0]) / (q[1] - q[0]);
            for (let y = Math.round((c - q[4]) / 2); y * 2 + 1 <= c + q[4]; y++) {
                const Y = y * 2 + 1;
                if ((signs || SIGNS).some((g) => Math.hypot(X - g[0], Y - g[1]) < g[2])) continue;
                mask[y * w + (X >> 1)] = 255;
            }
        }
    });
    return mask;
}
/** BMW's battery in the Power % dial's band (that 118i in Comfort: "the colour gradient covers it"): [centre x, y, half width, height]. */
const POWER_ICON = [1705, 538, 15, 12];
const NO_BOX = [-9999, -9999, 1, 1];

/**
 * Each number's box on the panel ([centre x, centre y, half width, half height]) read off a mask: the coloured cells joined
 * to the number's centre (its digits a cell or two apart), within a number's size. pad: how far past its strokes the mask
 * colours a number (cells), taken off again.
 */
function numberBoxes(mask, pts, pad) {
    const MW = MK.W, MH = MK.H, RX = 24, RY = 10, w = 2 * RX + 1;
    return pts.map((q) => {
        const cx = Math.round(q[1] / 2), cy = Math.round(q[2] / 2), seen = new Uint8Array(w * (2 * RY + 1)), st = [];
        const on = (i, j) => { const x = cx + i, y = cy + j; return x >= 0 && x < MW && y >= 0 && y < MH && mask[y * MW + x] > 127; };
        const push = (i, j) => { if (Math.abs(i) > RX || Math.abs(j) > RY) return; const k = (j + RY) * w + i + RX; if (!seen[k] && on(i, j)) { seen[k] = 1; st.push([i, j]); } };
        for (let j = -4; j <= 4; j++) for (let i = -6; i <= 6; i++) push(i, j);
        let x0 = 99, x1 = -99, y0 = 99, y1 = -99;
        while (st.length) {
            const c = st.pop();
            x0 = Math.min(x0, c[0]); x1 = Math.max(x1, c[0]); y0 = Math.min(y0, c[1]); y1 = Math.max(y1, c[1]);
            for (let j = -1; j <= 1; j++) for (let i = -3; i <= 3; i++) push(c[0] + i, c[1] + j);
        }
        if (x1 < x0) return NO_BOX;
        x0 += pad; x1 -= pad; y0 += pad; y1 -= pad;
        return [cx * 2 + x0 + x1 + 1, cy * 2 + y0 + y1 + 1, Math.max(4, x1 - x0 + 1), Math.max(4, y1 - y0 + 1)];
    });
}
/** The two numbers a needle at `f` is between: their places in pts. */
function between(pts, f) {
    f = Math.max(0, Math.min(1, f));
    let i = 1;
    while (i < pts.length - 1 && pts[i][0] < f) i++;
    return [i - 1, i];
}

/** The M fade map's pixels (RGBA for the asset), unpacked once. */
let styleMapPx = null;
function styleMapPixels() {
    if (!styleMapPx) {
        const SM = require('./oem_style_map'), rgb = require('zlib').inflateSync(Buffer.from(SM.MAP, 'base64'));
        styleMapPx = Buffer.alloc(SM.W * SM.H * 4);
        for (let i = 0, j = 0; i < rgb.length; i += 3, j += 4) { styleMapPx[j] = rgb[i]; styleMapPx[j + 1] = rgb[i + 1]; styleMapPx[j + 2] = rgb[i + 2]; styleMapPx[j + 3] = 255; }
    }
    return styleMapPx;
}

// the middle of each dial's ring on the panel (docs/phone/dashmask.js RINGS: the same on every dash seen)
const MASK_RINGS = [
  [[718, 48], [583, 62], [459, 74], [336, 99], [233, 162], [151, 236], [107, 295], [89, 343], [93, 391], [123, 453], [185, 542], [254, 620], [288, 641], [500, 645]],
  [[1204, 48], [1351, 60], [1495, 78], [1591, 103], [1666, 158], [1769, 244], [1817, 302], [1831, 343], [1824, 391], [1790, 459], [1731, 549], [1676, 620], [1645, 640], [1275, 643]]];
/**
 * The rings' colour carried EDGE px further out (1.9.127, a 1 Series customer and the owner's X3 M, Dec 25 2026: a pale edge
 * 5 to 6 px wide, 8 at most, along the outside of BMK.W's rings, too faint for the mask). Outwards only: inside are the red
 * zone and the fades' band. Where a ring has no colour (the red zone) none is added. The phone page does the same to the
 * masks it makes (docs/phone/dashmask.js ringEdge; `edge` in what it sends).
 */
const EDGE = 8;
// worked out each time in three small buffers and let go (1.9.128): kept as a table of lists it took 5 MB of heap and the app
// from 137 to 165 MB (the owner's log, Dec 25 2026; the car stops an app at 192)
function ringEdge(mask) {
    const w = MK.W, h = MK.H, far = 26, near = new Uint8Array(w * h), side = new Uint8Array(w * h), segs = [null];
    MASK_RINGS.forEach((R, d) => {
        const cx = d ? 1360 : 560, cy = 350;
        for (let i = 1; i < R.length - 1; i++) {                          // not the last piece: the line along the bottom
            const a = R[i - 1], b = R[i], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy);
            let nx = dy / l, ny = -dx / l;
            if (nx * ((a[0] + b[0]) / 2 - cx) + ny * ((a[1] + b[1]) / 2 - cy) < 0) { nx = -nx; ny = -ny; }
            segs.push([nx, ny]);
            const y1 = Math.min(h - 1, (Math.max(a[1], b[1]) + far) >> 1), x1 = Math.min(w - 1, (Math.max(a[0], b[0]) + far) >> 1);
            for (let y = Math.max(0, (Math.min(a[1], b[1]) - far) >> 1); y <= y1; y++) for (let x = Math.max(0, (Math.min(a[0], b[0]) - far) >> 1); x <= x1; x++) {
                const X = x * 2 + 1, Y = y * 2 + 1, t = Math.max(0, Math.min(1, ((X - a[0]) * dx + (Y - a[1]) * dy) / (l * l)));
                const ex = X - a[0] - dx * t, ey = Y - a[1] - dy * t, dist = Math.round(Math.sqrt(ex * ex + ey * ey) * 8), k = y * w + x;      // in eighths of a px
                if (dist > far * 8 || ex * nx + ey * ny < -10 || (side[k] && near[k] <= dist)) continue;
                near[k] = dist; side[k] = segs.length - 1;
            }
        }
    });
    const src = Buffer.from(mask);
    for (let k = 0; k < side.length; k++) {
        if (!side[k]) continue;
        const n = segs[side[k]], x = k % w, y = (k - x) / w;
        let v = src[k];
        for (let s = 1; s <= EDGE; s++) {
            const X = Math.round(x - n[0] * s / 2), Y = Math.round(y - n[1] * s / 2);
            if (X >= 0 && X < w && Y >= 0 && Y < h && src[Y * w + X] > v) v = src[Y * w + X];
        }
        mask[k] = v;
    }
    return mask;
}

/** The mask's pixels, unpacked once. */
let maskPx = null;
function maskPixels() {
    if (!maskPx) maskPx = ['speed', 'rev'].reduce(midLines, ringEdge(require('zlib').inflateSync(Buffer.from(MK.MASK, 'base64'))));
    return maskPx;
}

/**
 * A hue (0..359) as rgb 0..1: BMW's white becomes exactly this. 15 % white in it, so BMW's dark navy and greys keep
 * most of their tone (a pure colour's zero channels would take theirs away).
 */
function hueRgb(h) {
    const f = (n) => { const k = (n + h / 60) % 6; return 1 - Math.max(0, Math.min(k, 4 - k, 1)); };
    return [f(5), f(3), f(1)].map((v) => 0.15 + 0.85 * v);
}

class OemTint {
    /**
     * opts: { id, socketPath, log, hue () => -1 (off) or 0..359 (360: white, for a style alone), style () => 'plain' | 'mfade' | 'hue',
     * fade () => [hue at the dials' 0, hue at their top] (the Hue style), wanted () => bool (the theme off), values () => [speed, rpm, red, fuel, oil] 0..1,
     * custom () => the owner's own mask from their photo (oem_tint_custom.js: { mask, speed, rev }) or null, customVersion () => a number that changes with it,
     * fades () => a drive mode's own setup has a fade, aside () => hide the layers for now (oem_aside.js),
     * hybrid () => a plug-in hybrid (its power meter has no battery mark),
     * hasLine () => one of the owner's masks has BMW's blue rings to draw over ({ line }) }
     */
    constructor(opts) {
        this.o = opts;
        this.log = opts.log;
        this.c = null;
        this.ref = 0;
        this.hue = -1;
        this.last = '';
        this.state = 'off';          // off | waiting | showing | old (the service has no render state)
        this.syncT = null;
        this.valT = null;
    }
    start() {
        if (!this.syncT) this.syncT = setInterval(() => this._guard(() => this.sync()), SYNC_MS);
        if (!this.valT) this.valT = setInterval(() => this._guard(() => this._values()), 100);
        this.sync();
    }
    stop() {
        clearInterval(this.syncT); this.syncT = null;
        clearInterval(this.valT); this.valT = null;
        this._off();
    }
    _guard(f) { try { f(); } catch (e) { this.log.warn('bmw colour: ' + (e && e.message)); } }
    info() {
        if (this.state === 'old') return 'BMW dash colour needs a newer cluster-render (render state)';
        if (this.state === 'off') return '';
        return this.state === 'showing' ? 'BMW dash colour on' : 'BMW dash colour: waiting for the cluster';
    }
    sync() {
        const h = this.o.wanted() ? this.o.hue() : -1;
        if (h < 0) { this._off(); return; }
        // the style is in the layers' shaders: another style, the layers made again. With a setup of its own for a drive mode
        // (oem_modes.js) and a fade in any of them, one colour is drawn by the fade's layers too (its ticks in the colour, its
        // band black): a change of drive mode is then new colours, not new layers, so BMW's white never shows between
        const look = this.o.style ? this.o.style() : 'plain';
        const style = look === 'plain' && this.o.fades && this.o.fades() ? 'mfade' : look;
        this.look = look;
        // so is drawing over BMW's blue rings (kept in place while the car has a mask with them, whatever the mode: a change of
        // drive mode is new pixels, not new layers)
        const line = !!(this.o.hasLine && this.o.hasLine());
        if (this.c && this.ref && ((style === 'plain') !== (this.style === 'plain') || line !== this.withLine)) { this._off(); }
        this.style = style;
        this.withLine = line;
        if (!this.c) {
            this.c = new ClusterRender(this.o.id + '_tint', this.o.socketPath);
            // after a reconnect the client makes the layer, the mask and its bind again itself, with its uniforms: making
            // them again here too left two (1.9.110: the owner's log, Dec 19 13:02, the cluster's renderer restarted; the copy
            // kept the needles' strips where they were)
            this.c.on('ready', () => {
                if (!this.c.renderState) { this.state = 'old'; this.log.warn('bmw colour: this cluster-render has no render state (blend min): update it'); return; }
                this.sync(); this._values(true);
            });
            this.c.on('target', (target, st) => { if (target === 'panel' && this.state !== 'old') this.state = st === 'shown' || st === 'lingering' ? 'showing' : 'waiting'; });
            this.c.connect();
            this.state = 'waiting';
            return;
        }
        if (!this.c.ready || this.state === 'old') return;
        if (!this.ref) {
            const cu = this._custom(), px = cu ? cu.mask : maskPixels();
            this.maskVer = this._customVer();
            this.mask = this.c.asset({ target: 'panel', format: 'r8', w: MK.W, h: MK.H, sampling: 'bilinear' });
            if (!this.mask) { this.log.warn('bmw colour: mask refused'); return; }
            this.c.pixels(this.mask, null, px);
            const mf = this.style === 'mfade' || this.style === 'hue';
            if (mf) {
                this.fadeKey = '';
                const SM = require('./oem_style_map');
                this.smap = this.c.asset({ target: 'panel', format: 'rgba8', w: SM.W, h: SM.H, sampling: 'bilinear' });
                if (this.smap) {
                    this.c.pixels(this.smap, null, styleMapPixels());
                    this.band = this.c.effect({ target: 'panel', klass: 'overlay', z: 49, x: 0, y: 0, w: W, h: LH, fs: BAND_FS, blend: 'max' });
                    if (this.band) this.c.bind(this.band, 'u_smap', this.smap); else this.log.warn('bmw colour: the M fade band refused');
                } else this.log.warn('bmw colour: the M fade map refused');
            }
            this.ref = this.c.effect({ target: 'panel', klass: 'overlay', z: 50, x: 0, y: 0, w: W, h: LH, fs: mf && this.smap ? (line ? TINT_STYLE_LINE_FS : TINT_STYLE_FS) : line ? TINT_LINE_FS : TINT_FS, blend: 'min' });
            if (!this.ref) { this.log.warn('bmw colour: layer refused'); return; }
            this.c.bind(this.ref, 'u_tmask', this.mask);
            if (line) {
                this.lmask = this.c.asset({ target: 'panel', format: 'r8', w: MK.W, h: MK.H, sampling: 'bilinear' });
                if (this.lmask) {
                    this.c.pixels(this.lmask, null, cu && cu.line || Buffer.alloc(MK.W * MK.H));
                    this.c.bind(this.ref, 'u_lmask', this.lmask);
                    this.lineRef = this.c.effect({ target: 'panel', klass: 'overlay', z: 51, x: 0, y: 0, w: W, h: LH, fs: LINE_FS, blend: 'max' });
                    if (this.lineRef) this.c.bind(this.lineRef, 'u_lmask', this.lmask);
                    else { this.log.warn('bmw colour: the rings\' layer refused'); this.c.pixels(this.lmask, null, Buffer.alloc(MK.W * MK.H)); }     // never black with nothing drawn over it
                } else this.log.warn('bmw colour: the rings\' mask refused');
            }
            if (mf && this.smap) this.c.bind(this.ref, 'u_smap', this.smap);
            this.last = ''; this.hid = false;
            this.log.info('bmw colour: on, over BMW\'s own dash (blend min)' + (look !== 'plain' ? (look === 'hue' ? ', a fade of the owner\'s colours on the dials' : ', a preset fade on the dials') : '') + (cu ? ', the owner\'s own mask' : ''));
        }
        if (this.smap && this.ref) {
            // the fade's colours: set when the layers are made and whenever the owner picks others
            const fa = this.o.fade ? this.o.fade() : [0, 0], pr = this.o.preset ? this.o.preset() : 'mfade', key = look === 'plain' ? 'plain:' + h : look + ':' + fa.join(',') + ':' + pr;
            if (key !== this.fadeKey) {
                this.fadeKey = key;
                const one = h >= 360 ? [1, 1, 1] : hueRgb(h), no = [0, 0, 0];
                const fc = look === 'plain' ? { t0: one, t1: one, t2: one, b0: no, bm: no, b1: no } : fadeColours(look, fa[0], fa[1], pr), v4 = (c) => [c[0], c[1], c[2], 1];
                ['t0', 't1', 't2'].forEach((k) => this.c.uniform(this.ref, 'u_' + k, v4(fc[k]), { type: 'vec4' }));
                if (this.band) ['b0', 'bm', 'b1'].forEach((k) => this.c.uniform(this.band, 'u_' + k, v4(fc[k]), { type: 'vec4' }));
                if (look === 'plain') this.log.info('bmw colour: one colour, no fade');
                else if (look === 'hue') this.log.info('bmw colour: the fade from hue ' + fa[0] + ' to ' + fa[1]);
                else this.log.info('bmw colour: preset ' + ((PRESETS[pr] || PRESETS.mfade).name));
            }
        }
        if (!this.ref) return;
        if (this._customVer() !== this.maskVer) {
            // the owner sent a mask from their photo, or went back to the standard one: the same asset, new pixels
            this.maskVer = this._customVer();
            const cu = this._custom();
            this.c.pixels(this.mask, null, cu ? cu.mask : maskPixels());
            if (this.lmask && this.lineRef) this.c.pixels(this.lmask, null, cu && cu.line || Buffer.alloc(MK.W * MK.H));
            this._values(true);
            this.log.info('bmw colour: ' + (cu ? 'the owner\'s own mask now' + (cu.name || '') + (cu.line ? ', with BMW\'s blue rings in the colour' : '') : 'the standard mask now'));
        }
        if (h !== this.hue) {
            this.hue = h;
            const c = h >= 360 ? [1, 1, 1] : hueRgb(h);
            this.c.uniform(this.ref, 'u_tcol', [c[0], c[1], c[2], 1], { type: 'vec4' });
            if (this.lineRef) this.c.uniform(this.lineRef, 'u_tcol', [c[0], c[1], c[2], 1], { type: 'vec4' });
            this._values(true);
        }
        // aside for BMW's own list (oem_aside.js): the layers hidden, not taken down, so nothing is sent again when they are back
        const hide = !!(this.o.aside && this.o.aside());
        if (hide !== this.hid) {
            this.hid = hide;
            if (!hide) this._values(true);
            [this.ref, this.band, this.lineRef].forEach((r) => { if (r) this.c.set(r, { visible: !hide }); });
        }
    }
    _values(force) {
        if (!this.ref || !this.c || !this.c.ready || (this.hid && !force)) return;
        const v = this.o.values(), cu = this._custom();
        // a hybrid's power meter on the right (an owner's mask with no rev numbers): its needle not kept clear, as the revs
        // don't drive it (a strip kept clear at the revs' place would wander over its lines)
        // no needle kept clear in Hybrid and Electric (a mask with the blue rings): BMW's needle there is a white line that takes
        // the colour, and a strip would leave a gap of blue in the ring
        const none = [-9999, -9999, -9999, -9998], n1 = cu && cu.line ? none : (cu && cu.likeSpeed ? needleLike('speed', cu.speed, v[0] || 0) : !cu || cu.ownSpeed ? needleLike('speed', cu ? cu.speed : MK.SPEED, v[0] || 0, OWN) : needleAt(cu ? cu.speed : MK.SPEED, v[0] || 0, SPEED_MID)).map(Math.round);
        const n2 = cu && !cu.rev ? none : (cu && cu.likeRev ? needleLike('rev', cu.rev, v[1] || 0) : !cu || cu.ownRev ? needleLike('rev', cu ? cu.rev : MK.REV, v[1] || 0, OWN) : needleAt(cu ? cu.rev : MK.REV, v[1] || 0, REV_MID)).map(Math.round);
        const b = this._boxes(cu), i1 = between(cu ? cu.speed : MK.SPEED, v[0] || 0), i2 = cu && !cu.rev ? null : between(cu ? cu.rev : MK.REV, v[1] || 0);
        const key = n1.join(',') + '|' + n2.join(',');
        if (!force && key === this.last) return;
        this.last = key;
        this.c.uniform(this.ref, 'u_nd1', n1, { type: 'vec4' });
        this.c.uniform(this.ref, 'u_nd2', n2, { type: 'vec4' });
        // BMW's battery in a petrol or diesel car's Power % dial: no colour over it (a plug-in hybrid's meter has none there)
        const ico = cu && !cu.rev && !cu.line && cu.likeSpeed && !(this.o.hybrid && this.o.hybrid()) ? POWER_ICON : NO_BOX;
        const bk = i1[0] + ',' + (i2 ? i2[0] : -1) + ',' + this.boxVer + ',' + ico[0];
        if (force || bk !== this.lastBox) {
            this.lastBox = bk;
            this.c.uniform(this.ref, 'u_ico', ico, { type: 'vec4' });
            if (this.band) this.c.uniform(this.band, 'u_ico', ico, { type: 'vec4' });
            this.c.uniform(this.ref, 'u_n1a', b.speed[i1[0]], { type: 'vec4' });
            this.c.uniform(this.ref, 'u_n1b', b.speed[i1[1]], { type: 'vec4' });
            this.c.uniform(this.ref, 'u_n2a', i2 ? b.rev[i2[0]] : NO_BOX, { type: 'vec4' });
            this.c.uniform(this.ref, 'u_n2b', i2 ? b.rev[i2[1]] : NO_BOX, { type: 'vec4' });
        }
        if (this.lineRef) { this.c.uniform(this.lineRef, 'u_nd1', n1, { type: 'vec4' }); this.c.uniform(this.lineRef, 'u_nd2', n2, { type: 'vec4' }); }
        if (this.band) { this.c.uniform(this.band, 'u_nd1', n1, { type: 'vec4' }); this.c.uniform(this.band, 'u_nd2', n2, { type: 'vec4' }); }
    }
    /** The numbers' boxes on the mask in use, worked out once for each mask. */
    _boxes(cu) {
        const ver = this._customVer();
        if (!this.box || this.boxVer !== ver) {
            const m = cu ? cu.mask : maskPixels(), pad = cu ? cu.pad || 0 : 0;
            this.box = { speed: numberBoxes(m, cu ? cu.speed : MK.SPEED, pad), rev: cu && !cu.rev ? null : numberBoxes(m, cu ? cu.rev : MK.REV, pad) };
            this.boxVer = ver;
        }
        return this.box;
    }
    _custom() { try { return this.o.custom ? this.o.custom() : null; } catch (e) { return null; } }
    _customVer() { try { return this.o.customVersion ? this.o.customVersion() : 0; } catch (e) { return 0; } }
    _off() {
        if (this.c) { try { this.c.close(); } catch (e) { /* gone */ } this.log.info('bmw colour: off'); }
        this.c = null; this.ref = 0; this.mask = 0; this.band = 0; this.smap = 0; this.lmask = 0; this.lineRef = 0; this.hue = -1; this.hid = false; this.state = 'off';
    }
}

module.exports = { OemTint, PRESETS, PRESET_ORDER, hueRgb, TINT_FS, TINT_STYLE_FS, TINT_LINE_FS, TINT_STYLE_LINE_FS, LINE_FS, BAND_FS, fadeColours, needleAt, needleLike, dialLike, dialOwn, lowLines, midLines, OWN, POWER_ICON, numberBoxes, between, maskPixels, ringEdge, styleMapPixels };
