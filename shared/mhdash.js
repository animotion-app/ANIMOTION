'use strict';
/**
 * M Hybrid (Dec 25 2026): the owner's own X3 M cluster, like for like, made to work on a plug-in hybrid (the owner: "use my
 * x3 mask make it like for like dont change any shapes keep it exactly exactly the same", for a customer with a hybrid). The
 * lines are where BMW colour's mask of his dash has them (tools/bake_mh_art.py, shared/mh_geo.js); widths, the glow inside
 * the rings, the panels and their dots measured on his photo of the same dash. No M logo (BMW's trademark).
 *
 *   Left: the speed, BMW's red needle along the ring towards the numbers, the red dotted glow on the panel by it.
 *   Right: the revs while the engine runs; with the engine off (driving on electricity, or ready) BMW's power meter: CHARGE
 *   below READY, eDRIVE above, on the same scale, the needle and the glow blue. The rev numbers make way for the power
 *   meter's words (layout "showWhen": "mh:revs" / "mh:power").
 *   Small gauges: fuel on the left (as BMW's), the battery on the right in the oil temperature's place (a car without a
 *   high-voltage battery keeps the oil temperature there).
 *
 * mhsky: the whole panel above BMW's strip (1920 x 660), one R8 atlas (hud/art/mh-sky): rows 0..659 the lines and the rings'
 * glow, 660..1319 the numbers and words (the other set moved aside), 1320..1649 at half size the panels | the coloured marks'
 * scale value, 1650..1814 at a quarter size where each pixel is along its scale | the default numbers' zone | the others'. Uniforms: u_ctex, u_clock (s), u_cm, u_cb (as every
 * sky; unused but kept), u_ns / u_nr / u_nf / u_nb the needles (the speed's, the right dial's, the fuel's, the battery's or
 * oil's: ring x, y, end x, y on the panel), u_mh (the right dial a power meter 0..1, its needle charging 0 / driving 1, the
 * rev scale's red from 0..1, yellow from 0..1), u_mg (the right gauge the battery 0 / 1, km/h 0 / 1, the right-hand menu showing a page 0 / 1, -), u_ta / u_tb / u_tc
 * BMW colour (rgb; u_ta.w: 0 one colour, 1 a fade of two, 2 of three; white is BMW's own). No loops.
 */
const LW = 1920, LH = 660, AT_H = 1815;
const ALT = require('./mh_geo').alt;                     // where the other numbers were moved to in the atlas (tools/bake_mh_art.py)
const MAP_RECT = [540, 118, 840, 524];                     // the Waze map as BMW's on the owner's dash: the whole middle, the panels over its sides,
                                                           // its top and foot fading into the black (WZ_FEATHER px); the big speed and the gear over it
const BADGE = [860, 145, 210, 48];
const WZ_FEATHER = 44;                         // where BMW's model badge sits on the owner's dash (his photo): left empty, nothing of ours drawn there

const f = (n) => (+n).toFixed(4);

const SKY_FS = [
    'precision highp float;',
    'uniform sampler2D u_ctex;', 'uniform float u_clock;', 'uniform vec4 u_cm;', 'uniform vec4 u_cb;',
    'uniform vec4 u_ns;', 'uniform vec4 u_nr;', 'uniform vec4 u_nf;', 'uniform vec4 u_nb;', 'uniform vec4 u_mh;', 'uniform vec4 u_mg;',
    'uniform vec4 u_ta;', 'uniform vec4 u_tb;', 'uniform vec4 u_tc;',
    'uniform vec4 u_wzw;', 'uniform vec4 u_wzc;',
    'varying vec2 v_uv;',
    'float tx(vec2 q) { return texture2D(u_ctex, q / vec2(' + f(LW) + ', ' + f(AT_H) + ')).r; }',
    // the half-size tiles (rows 1320..1649) and the quarter-size ones (rows 1650..1814): tile x0, the point p on the panel
    'float th(float x0, vec2 p) { return tx(vec2(x0, 1320.0) + clamp(p * 0.5, vec2(0.5), vec2(959.5, 329.5))); }',
    'float tq(float x0, vec2 p) { return tx(vec2(x0, 1650.0) + clamp(p * 0.25, vec2(0.5), vec2(479.5, 164.5))); }',
    // distance from p to the segment a..b, and how far along it (0..1)
    'vec2 seg(vec2 p, vec2 a, vec2 b) { vec2 ba = b - a; float h = clamp(dot(p - a, ba) / max(dot(ba, ba), 1.0), 0.0, 1.0); return vec2(length(p - a - ba * h), h); }',
    // a needle: BMW's tapered bar from the ring to just short of the number, w0 wide at the ring, w1 at its end
    'float needle(vec2 p, vec4 n, float w0, float w1) { vec2 s = seg(p, n.xy, n.zw); return clamp(mix(w0, w1, s.y) * 0.5 + 0.5 - s.x, 0.0, 1.0); }',
    'void main() {',
    '    vec2 p = v_uv * vec2(' + f(LW) + ', ' + f(LH) + ');',
    '    vec2 q = clamp(p, vec2(0.5), vec2(1919.5, 659.5));',
    '    float ln = tx(q), pan = th(0.0, q), band = th(960.0, q);',
    // the numbers: the default set, or the other in its place (km/h on the left; the power meter's words, the oil's numbers
    // on the right), each only in its own zone
    '    bool gauge = p.x > 1740.0 && p.y > 430.0;',
    '    float alt = p.x < 960.0 ? u_mg.y : gauge ? 1.0 - u_mg.x : u_mh.x;',
    '    vec2 off = p.x < 960.0 ? ' + 'vec2(' + f(ALT.L[0]) + ', ' + f(ALT.L[1]) + ')' + ' : gauge ? ' + 'vec2(' + f(ALT.G[0]) + ', ' + f(ALT.G[1]) + ')' + ' : ' + 'vec2(' + f(ALT.R[0]) + ', ' + f(ALT.R[1]) + ')' + ';',
    '    float na = tx(q + vec2(0.0, 660.0)) * smoothstep(0.2, 0.6, tq(480.0, q));',
    '    float nb2 = alt > 0.004 ? tx(clamp(q + off, vec2(0.5), vec2(1919.5, 659.5)) + vec2(0.0, 660.0)) * smoothstep(0.2, 0.6, tq(960.0, q)) : 0.0;',
    '    float nums = mix(na, nb2, alt);',
    // BMW colour (the colour wheel): the whites in one colour, or a fade from each dial's 0 to its top (Hue: two colours,
    // Presets: three); BMW's own white without one
    '    float sf = (tq(0.0, q) * 255.0 - 1.0) / 254.0;',
    '    vec3 tint = u_ta.rgb;',
    '    if (u_ta.w > 0.5 && sf >= 0.0) tint = u_ta.w > 1.5 ? (sf < 0.5 ? mix(u_ta.rgb, u_tb.rgb, sf * 2.0) : mix(u_tb.rgb, u_tc.rgb, sf * 2.0 - 1.0)) : mix(u_ta.rgb, u_tb.rgb, sf);',
    '    vec3 RED = vec3(0.93, 0.07, 0.08), YEL = vec3(1.0, 0.78, 0.10), BLUE = vec3(0.16, 0.52, 1.0), WHITE = vec3(0.93, 0.93, 0.90);',
    '    bool right = p.x > 960.0;',
    '    float pw = right ? u_mh.x : 0.0;',
    '    vec3 hot = mix(RED, mix(BLUE, vec3(0.55, 0.85, 1.0), u_mh.y), pw);',
    // (the small gauges' marks: the empty / cold end is the low one on the panel, the hot end the high one)
    // the panels: BMW's grey with fine rows and dots, a touch lighter towards the middle
    '    vec3 col = vec3(0.0);',
    '    if (pan > 0.002) {',
    '        float rows = step(mod(p.y, 3.0), 1.0), dots = step(mod(p.x, 4.0), 1.2) * step(mod(p.y, 4.0), 1.2);',
    '        float g = 0.235 + 0.03 * rows + 0.035 * dots + 0.03 * clamp(1.0 - abs(p.x - 960.0) / 700.0, 0.0, 1.0);',
    '        col = vec3(g, g, g * 1.03) * pan;',
    // the glow by the needle: a red grid on the panel, strongest round the needle's inner end (blue on the power meter)
    '        vec4 nd = right ? u_nr : u_ns;',
    '        vec2 nu = normalize(nd.zw - nd.xy + vec2(0.0001));',
    // BMW's glow: a bright red patch on the panel a little past the needle's end (the photo: about 110 x 55 px)
    '        vec2 gd = (p - nd.zw - nu * 40.0) / vec2(100.0, 42.0);',
    '        float gl = exp(-dot(gd, gd)) * 1.35;',
    '        float grid = max(step(mod(p.x, 7.0), 1.4), step(mod(p.y, 7.0), 1.4));',
    '        col = mix(col, hot * (0.55 + 0.45 * grid), clamp(gl, 0.0, 1.0) * pan);',
    '    }',
    // the lines and the rings' glow
    // the line under the gear goes with the gear letter while the right-hand menu shows a page (BMW's page is there)
    '    float under = u_mg.z * step(1328.0, p.x) * step(p.x, 1652.0) * step(399.0, p.y) * step(p.y, 422.0);',
    '    col = max(col, WHITE * tint * max(ln * (1.0 - under), nums));',
    // the coloured marks: red and yellow dashes outside the rev scale from the redline (not on the power meter); the small
    // gauges' red zones at their empty ends
    '    if (band > 0.002) {',
    '        float fv = (band * 255.0 - 1.0) / 254.0;',
    '        if (p.y < 220.0 && right) {',
    '            float dash = step(fract(fv * 24.0), 0.80) * step(u_mh.w, fv) * (1.0 - pw);',
    '            col = mix(col, fv >= u_mh.z ? RED : YEL, dash);',
    '        } else if (gauge && u_mg.x < 0.5) col = mix(col, p.y > 540.0 ? BLUE : RED, 0.95);',
    '        else if (!gauge || p.y > 540.0) col = mix(col, RED, 0.95);',
    '    }',
    // the needles
    '    float nb = right ? needle(p, u_nr, 7.0, 3.0) : needle(p, u_ns, 7.0, 3.0);',
    '    col = mix(col, right ? hot : RED, nb);',
    '    col += (right ? hot : RED) * 0.35 * exp(-seg(p, right ? u_nr.xy : u_ns.xy, right ? u_nr.zw : u_ns.zw).x / 6.0);',
    '    vec4 sg = right ? u_nb : u_nf;',
    '    vec3 sc = right && u_mg.x > 0.5 ? mix(RED, BLUE, 0.0) : RED;',
    '    col = mix(col, sc, needle(p, sg, 7.0, 3.0));',
    '    vec4 outc = vec4(min(col, vec3(1.0)), 1.0);',
    // the Waze window (hud.js mapWin, its rect in u_wzw, animated from the middle): see-through between the panels, its edges
    // fading as BMW's map does; the panels, the lines and the numbers stay over it
    '    if (u_wzw.z > 0.5) {',
    '        vec2 wd = abs(p - (u_wzw.xy + 0.5 * u_wzw.zw)) - 0.5 * u_wzw.zw;',
    '        float keep = smoothstep(-' + f(WZ_FEATHER) + ', 0.0, max(wd.x, wd.y));',
    '        keep = max(keep, max(pan, clamp(max(ln - 0.08, nums) * 2.5, 0.0, 1.0)));',
    '        outc *= keep;',
    '    }',
    '    gl_FragColor = outc;',
    '}',
].join('\n');

module.exports = { mhsky: SKY_FS, layout: { LW, LH, AT_H, MAP_RECT, BADGE, WZ_FEATHER } };
