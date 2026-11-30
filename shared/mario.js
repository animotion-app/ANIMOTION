'use strict';
/**
 * Mario theme shaders (GLSL ES 1.00 for cluster-render "effect" layers). Kept out of shaders.js so the upstream
 * file stays untouched; shaders.js re-exports them.
 *
 *   mariobar  the Mario rev bar: up to 32 slanted segments in a row, a ramp up over the first few, then flat.
 *             Lit segments are green, then coin gold from u_midAt, then red from u_highAt (fractions of the bar);
 *             unlit ones are a faint white. u_flash 1 = every segment red (hud.js blinks it: the shift cue).
 *             Geometry in the widget's own pixels:
 *               u_size    widget w, h
 *               u_geo     left (x of the first segment's left edge), pitch, flatCy (centre y of the flat part), rise (px per ramp step)
 *               u_seg     n, pw (segment width), h (segment height), rampSteps
 *               u_slant   shear (x shift per px of y)
 *               u_value   0..1 along the bar;  u_midAt, u_highAt 0..1
 *               u_low, u_mid, u_high rgb;  u_track rgba (straight alpha)
 */
const MARIOBAR = `precision highp float;
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec4 u_geo;
uniform vec4 u_seg;
uniform float u_slant;
uniform float u_value;
uniform float u_midAt;
uniform float u_highAt;
uniform vec3 u_low;
uniform vec3 u_mid;
uniform vec3 u_high;
uniform vec4 u_track;
uniform float u_flash;

void main() {
    vec2 p = v_uv * u_size;
    vec4 c = vec4(0.0);
    float n = u_seg.x;
    for (int i = 0; i < 32; i++) {
        float fi = float(i);
        if (fi >= n) break;
        float cy = u_geo.z + max(0.0, u_seg.w - fi) * u_geo.w;
        vec2 q = p - vec2(u_geo.x + u_geo.y * 0.5 + fi * u_geo.y, cy);
        q.x -= q.y * u_slant;
        vec2 e = abs(q) - vec2(u_seg.y * 0.5 - 2.0, u_seg.z * 0.5 - 2.0);
        float sd = length(max(e, 0.0)) + min(max(e.x, e.y), 0.0) - 2.0;
        float body = clamp(0.5 - sd, 0.0, 1.0);
        if (body <= 0.0) continue;
        float pos = (fi + 0.5) / n;
        float lit = step(fi / n, u_value - 0.0001);
        vec3 col = pos < u_midAt ? u_low : (pos < u_highAt ? u_mid : u_high);
        if (u_flash > 0.5) { col = u_high; lit = 1.0; }
        vec3 rgb = mix(u_track.rgb, col, lit);
        float shine = clamp(0.5 - abs(q.y + u_seg.z * 0.5 - 5.0), 0.0, 1.0) * clamp(u_seg.y * 0.5 - 4.0 - abs(q.x) + 0.5, 0.0, 1.0) * lit * 0.55;
        rgb += vec3(shine);
        float a = body * mix(u_track.a, 1.0, lit);
        c = vec4(rgb * a + c.rgb * (1.0 - a), a + c.a * (1.0 - a));
    }
    // c is premultiplied; the layer wants straight alpha
    gl_FragColor = c.a > 0.0 ? vec4(c.rgb / c.a, c.a) : vec4(0.0);
}
`;

module.exports = { mariobar: MARIOBAR };
