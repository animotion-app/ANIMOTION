'use strict';
/**
 * cluster_fx.js - the cluster themes' welcome and goodbye animations and the weather in the theme (ANIMOTION 1.7.0).
 *
 * Its own connection to cluster-render (<app id>_fx, as oem_tint.js has), so it costs none of a theme's 8 layers per
 * connection, and two effect layers at most, each only while it is needed:
 *
 *   - the curtain (class overlay, z 90, 1920x660: above the theme, clear of BMW's bottom strip and its gear letter): it
 *     covers the theme while the theme's layers are made, then opens in the theme's own style (the welcome), or closes
 *     over it when the car is put in Park after a drive (the goodbye). u_ph: x 0 covered .. 1 open, y seconds since it
 *     started. Dropped once open, so nothing is drawn while the theme runs.
 *   - the weather (class content, at the z the theme gives it: over its backdrop, under its gauges and numbers): rain,
 *     a storm, snow, fog, shooting stars on a clear night or a sunset glow. u_wx: x strength, y slant (with the speed),
 *     z the lightning flash, w the pixel size (the Game Boi window). Made again only when the kind changes.
 *
 * Styles (look().style): 'searchlight' (Batman), 'ghosts' (Mario), 'warp' (Beerus Space), 'boot' (the Game Boi
 * consoles: a CRT powering on and off), 'stripes' (BMW's own clusters: the M stripes), 'spots' (Joker: the helicopters' searchlights), and 'iris' for any other theme (a ring of the theme's colour). A layout may
 * carry its own: "intro": { "style", "color" } and "weather": { "rect": [x, y, w, h], "z", "pixel", "color" }.
 *
 * The clock is ours (16 ms while something moves): the renderer's u_time didn't move effects on the car (mario.js).
 * No new layer while the car switches on or off: the owner's wanted() says so, and while it is false the connection is
 * closed (vehicle_state.js). Plain Node 8 (the car's 8.16.2). Never throws out of its methods.
 */
const { ClusterRender } = require('./cluster_render_client');

const W = 1920, CH = 660;                 // the curtain: the panel above BMW's bottom strip
const OPEN_MS = 2600, CLOSE_MS = 2200;    // welcome, goodbye
const SHUT_MS = 12000;                    // a goodbye that isn't followed by the car switching off opens again
const TICK_MS = 16;
const STYLE_MS = { stripes: [1150, 1150] };                 // a style's own welcome and goodbye
const STRIPES_STEP_MS = 60;           // the most they move on in one step
const STRIPES_IN_MS = 480, STRIPES_HOLD_MS = 700;           // the stripes run up as the curtain covers; how long they stay after a goodbye

// per theme (the layout's key); anything else: the iris in the theme's accent
const LOOKS = {
    city: { style: 'searchlight', color: [1.0, 0.82, 0.45], weather: { rect: [0, 0, 1920, 660], z: 1 } },
    spider: { style: 'web', color: [0.92, 0.95, 1.0], weather: { rect: [0, 0, 1920, 660], z: 1 } },
    nt: { style: 'iris', color: [1.0, 0.55, 0.22], weather: { rect: [0, 0, 1920, 660], z: 1 } },
    dark: { style: 'spots', color: [0.84, 0.89, 1.0], weather: { rect: [0, 0, 1920, 660], z: 1 } },
    mario: { style: 'ghosts', color: [1.0, 1.0, 1.0], weather: { rect: [0, 0, 1920, 660], z: 25 } },
    bs: { style: 'warp', color: [0.72, 0.36, 1.0], weather: { rect: [0, 0, 1920, 660], z: 1, color: [0.75, 0.6, 1.0] } },
    gb: { style: 'boot', color: [0.61, 0.74, 0.06], weather: { rect: [1212, 180, 250, 350], z: 7, pixel: 5, color: [0.06, 0.22, 0.06], mapSide: 1 } },
    gbc: { style: 'boot', color: [1.0, 0.69, 0.13], weather: { rect: [1212, 180, 250, 350], z: 7, pixel: 5, color: [0.32, 0.12, 0.03], mapSide: 1 } },
    gbb: { style: 'boot', color: [0.4, 0.73, 1.0], weather: { rect: [1212, 180, 250, 350], z: 7, pixel: 5, color: [0.06, 0.14, 0.32], mapSide: 1 } },
    gbs: { style: 'boot', color: [0.84, 0.59, 1.0], weather: { rect: [1212, 180, 250, 350], z: 7, pixel: 5, color: [0.5, 0.3, 0.7], mapSide: 1 } },
    gbk: { style: 'boot', color: [1.0, 0.83, 0.2], weather: { rect: [1212, 180, 250, 350], z: 7, pixel: 5, color: [0.55, 0.45, 0.12], mapSide: 1 } },
};
// BMW's own clusters (the OEM section): the owner, Dec 27 2026: "can we change the start up animation to the m
// stripes and then they move away and the cluster appears right now its a small hole which then opens the screen"
['ms', 'trk', 'm7'].forEach((k) => { LOOKS[k] = { style: 'stripes', color: [0.06, 0.53, 1.0], weather: { rect: [0, 0, 1920, 660], z: 1 } }; });
const DEFAULT_LOOK = { style: 'iris', color: [0.55, 0.75, 1.0], weather: { rect: [0, 0, 1920, 660], z: 1 } };

const HEAD = `precision highp float;
varying vec2 v_uv;
uniform vec4 u_ph;
uniform vec4 u_col;
float h1(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
`;
// each style: covered (0..1) and the colour of what shows, at p (px) for phase ph and time t
const CURTAIN = {
    // BMW's clusters: the three M stripes (light blue, dark blue, red, slanting as BMW's) run up one after another on black
    // (u_ph.w, 0..1), then slide apart, the light blue to the left and the red to the right, the cluster between them
    stripes: `
float band(float q, float a, float b) { return smoothstep(a - 1.0, a + 1.0, q) * smoothstep(b + 1.0, b - 1.0, q); }
float up(float i) { float r = clamp(u_ph.w * 1.5 - i * 0.25, 0.0, 1.0); return smoothstep(r * 1.12 - 0.12, r * 1.12 - 0.0001, 1.0 - v_uv.y); }
void main() {
    vec2 p = v_uv * vec2(${W}.0, ${CH}.0);
    float q = p.x - 960.0 + 0.507 * (p.y - 330.0), o = u_ph.x * 1290.0, m = abs(q) - o;
    float a = u_ph.x < 0.0005 ? 1.0 : smoothstep(-1.0, 1.0, m);
    if (a < 0.003) { gl_FragColor = vec4(0.0); return; }
    float x = q < 0.0 ? -m : m;                         // where it is with the two halves pushed together again
    float lb = band(x, -150.0, -50.0) * (1.0 - up(0.0)), db = band(x, -50.0, 50.0) * (1.0 - up(1.0)), rd = band(x, 50.0, 150.0) * (1.0 - up(2.0));
    float sh = 1.08 - 0.30 * abs(v_uv.y - 0.4);         // a little brighter in the upper middle
    vec3 col = (vec3(0.06, 0.53, 1.0) * lb + vec3(0.10, 0.15, 0.46) * db + vec3(0.86, 0.12, 0.24) * rd) * sh;
    gl_FragColor = vec4(min(col, vec3(1.0)), a);
}`,
    iris: `
void main() {
    vec2 p = v_uv * vec2(${W}.0, ${CH}.0);
    float ph = u_ph.x, d = length(p - vec2(960.0, 330.0)), r = ph * ph * 1150.0;
    float cover = smoothstep(r - 24.0, r + 24.0, d);
    float ring = exp(-pow((d - r) / 16.0, 2.0)) * step(0.002, ph) * (1.0 - ph * 0.7);
    float a = max(cover, ring);
    if (a < 0.003) { gl_FragColor = vec4(0.0); return; }
    gl_FragColor = vec4(u_col.rgb * ring / a, a);
}`,
    // Batman: the left skyscraper's searchlight sweeps across the dark city and uncovers it behind its beam
    searchlight: `
void main() {
    vec2 p = v_uv * vec2(${W}.0, ${CH}.0);
    float ph = u_ph.x;
    vec2 L = vec2(352.0, 121.0), d = p - L;
    float ang = degrees(atan(d.y, d.x)), dist = length(d);
    float sweep = mix(-85.0, 165.0, smoothstep(0.0, 0.78, ph));
    float cover = smoothstep(sweep - 3.0, sweep + 3.0, ang) * (1.0 - smoothstep(0.72, 1.0, ph));
    float beam = exp(-pow((ang - sweep) / 3.2, 2.0)) * exp(-dist / 1400.0) * step(0.002, ph) * (1.0 - smoothstep(0.8, 1.0, ph));
    float lamp = exp(-dist / 26.0) * step(0.002, ph) * (1.0 - smoothstep(0.85, 1.0, ph));
    float glow = clamp(beam + lamp, 0.0, 1.0);
    float a = max(cover, glow);
    if (a < 0.003) { gl_FragColor = vec4(0.0); return; }
    vec3 night = vec3(0.012, 0.016, 0.04) + vec3(0.02, 0.03, 0.07) * (1.0 - v_uv.y);
    gl_FragColor = vec4(mix(night * cover, u_col.rgb, glow / a), a);
}`,
    // Joker: the two helicopters' searchlights switch on, their beams reach down to the pools, and the city opens out
    // from the two pools of light until they meet
    spots: `
float seg(vec2 p, vec2 a, vec2 b, float w0, float w1) {
    vec2 v = b - a; float t = clamp(dot(p - a, v) / dot(v, v), 0.0, 1.0);
    return exp(-pow(length(p - a - t * v) / mix(w0, w1, t), 2.0)) * step(0.0, dot(p - a, v));
}
void main() {
    vec2 p = v_uv * vec2(${W}.0, ${CH}.0);
    float ph = u_ph.x;
    vec2 A = vec2(612.0, 430.0), B = vec2(1240.0, 430.0);
    float reach = smoothstep(0.02, 0.3, ph);
    float on = step(0.002, ph) * (1.0 - smoothstep(0.75, 1.0, ph));
    float beam = (seg(p, vec2(400.0, 200.0), mix(vec2(400.0, 200.0), A, reach), 4.0, 60.0) + seg(p, vec2(1480.0, 200.0), mix(vec2(1480.0, 200.0), B, reach), 4.0, 60.0)) * 0.55 * on;
    float r = pow(smoothstep(0.25, 1.0, ph), 1.5) * 1250.0;
    float d = min(length(p - A), length(p - B));
    float cover = smoothstep(r - 26.0, r + 26.0, d);
    float rim = exp(-pow((d - r) / 14.0, 2.0)) * step(0.25, ph) * (1.0 - smoothstep(0.8, 1.0, ph));
    float lamp = (exp(-length(p - vec2(400.0, 200.0)) / 5.0) + exp(-length(p - vec2(1480.0, 200.0)) / 5.0)) * on;
    float glow = clamp(beam + rim + lamp, 0.0, 1.0);
    float a = max(cover, glow);
    if (a < 0.003) { gl_FragColor = vec4(0.0); return; }
    vec3 night = vec3(0.012, 0.012, 0.04) + vec3(0.03, 0.02, 0.07) * (1.0 - v_uv.y);
    gl_FragColor = vec4(mix(night * cover, u_col.rgb, glow / a), a);
}`,
    // SpiderMan: a web spreads out from the middle over the dark city (spokes, then rings), and the city opens inside it
    web: `
void main() {
    vec2 p = v_uv * vec2(${W}.0, ${CH}.0);
    float ph = u_ph.x;
    vec2 d = p - vec2(960.0, 330.0);
    float r = length(d), ang = atan(d.y, d.x);
    float grow = smoothstep(0.0, 0.5, ph) * 1150.0;
    float spoke = exp(-pow(abs(fract(ang * 1.90986 + 0.5) - 0.5) * r * 0.5236 / 1.6, 2.0));
    float ring = exp(-pow(abs(fract(r / 46.0 + 0.5) - 0.5) * 46.0 / 1.4, 2.0)) * step(r, grow * 0.92);
    float web = max(spoke, ring) * step(r, grow) * step(0.002, ph) * (1.0 - smoothstep(0.82, 1.0, ph));
    float open = pow(smoothstep(0.4, 1.0, ph), 1.4) * 1150.0;
    float cover = smoothstep(open - 30.0, open + 30.0, r);
    float a = max(cover, web);
    if (a < 0.003) { gl_FragColor = vec4(0.0); return; }
    vec3 night = vec3(0.02, 0.025, 0.07) + vec3(0.03, 0.04, 0.10) * (1.0 - v_uv.y);
    gl_FragColor = vec4(mix(night * cover, u_col.rgb, web / a), a);
}`,
    // Mario: three ghosts fly across the night and wipe it away behind them, a wavy edge following them
    ghosts: `
float ghost(vec2 p, vec2 c, float t) {
    vec2 q = p - c;
    float body = smoothstep(40.0, 37.0, length(q * vec2(1.0, 0.9)));
    float skirt = step(0.0, q.y) * step(abs(q.x), 38.0) * step(q.y, 30.0 + 8.0 * sin(q.x * 0.25 + t * 9.0));
    return max(body * step(q.y, 4.0), skirt * smoothstep(40.0, 30.0, abs(q.x)));
}
float eye(vec2 p, vec2 c) { return smoothstep(8.0, 6.0, length(p - c)); }
void main() {
    vec2 p = v_uv * vec2(${W}.0, ${CH}.0);
    float ph = u_ph.x, t = u_ph.y;
    float edge = ph * 2400.0 - 240.0 + 46.0 * sin(p.y * 0.018 + t * 3.0);
    float cover = smoothstep(edge - 18.0, edge + 18.0, p.x);
    vec3 sky = mix(vec3(0.03, 0.06, 0.18), vec3(0.01, 0.02, 0.07), v_uv.y);
    float st = step(0.9975, h1(floor(p / 3.0))) * (0.5 + 0.5 * sin(t * 4.0 + h1(floor(p / 3.0) + 3.0) * 30.0));
    vec3 col = sky + vec3(st);
    float g = 0.0, e = 0.0;
    for (int i = 0; i < 3; i++) {
        float fi = float(i);
        vec2 c = vec2(edge + 40.0 - fi * 120.0, 150.0 + fi * 170.0 + 26.0 * sin(t * 5.0 + fi * 2.0));
        float gi = ghost(p, c, t + fi);
        g = max(g, gi);
        e = max(e, (eye(p, c + vec2(-12.0, -8.0)) + eye(p, c + vec2(14.0, -8.0))) * gi);
    }
    g *= step(0.002, ph) * (1.0 - smoothstep(0.92, 1.0, ph));
    float a = max(cover, g);
    if (a < 0.003) { gl_FragColor = vec4(0.0); return; }
    vec3 gc = mix(u_col.rgb, vec3(0.05, 0.05, 0.12), e);
    gl_FragColor = vec4(mix(col, gc, g / a), a);
}`,
    // Beerus Space: stars stream out from the middle (a jump to light speed), a purple flash, space opens from the centre
    warp: `
void main() {
    vec2 p = v_uv * vec2(${W}.0, ${CH}.0);
    float ph = u_ph.x, t = u_ph.y;
    vec2 d = p - vec2(960.0, 330.0);
    float r = length(d), ang = atan(d.y, d.x);
    float k = floor((ang + 3.14159) * 60.0), hk = h1(vec2(k, 7.0));
    float head = fract(hk + t * (0.9 + hk)) * 1300.0, len = 40.0 + 260.0 * smoothstep(0.0, 0.5, ph);
    float streak = step(0.55, hk) * smoothstep(len, 0.0, head - r) * step(r, head) * smoothstep(0.0, 120.0, r);
    float open = pow(smoothstep(0.35, 1.0, ph), 1.5) * 1150.0;
    float cover = smoothstep(open - 30.0, open + 30.0, r);
    float flash = exp(-pow((ph - 0.42) / 0.07, 2.0)) * 0.85;
    float edge = exp(-pow((r - open) / 22.0, 2.0)) * step(0.36, ph) * (1.0 - ph);
    vec3 bg = vec3(0.04, 0.0, 0.08) + vec3(0.25, 0.08, 0.4) * exp(-r / 500.0);
    vec3 col = bg + vec3(0.85, 0.8, 1.0) * streak + u_col.rgb * flash;
    float a = max(cover, max(edge, flash));
    if (a < 0.003) { gl_FragColor = vec4(0.0); return; }
    gl_FragColor = vec4(mix(col, u_col.rgb, clamp(edge / a, 0.0, 1.0)), a);
}`,
    // the Game Boi consoles: a CRT powering on (a line, then the picture opens up and down), off the other way
    boot: `
void main() {
    vec2 p = v_uv * vec2(${W}.0, ${CH}.0);
    float ph = u_ph.x;
    float dy = abs(p.y - 330.0), dx = abs(p.x - 960.0);
    float wide = smoothstep(0.0, 0.3, ph) * 980.0;
    float tall = smoothstep(0.3, 0.8, ph) * 345.0;
    float lineOn = step(dx, wide) * step(ph, 0.995);
    float band = 1.0 - smoothstep(tall - 3.0, tall + 3.0, dy);
    float cover = 1.0 - band * step(0.3, ph) * lineOn;
    float edgeL = exp(-pow((dy - tall) / 3.0, 2.0)) * lineOn * (1.0 - smoothstep(0.8, 1.0, ph));
    float scan = band * step(0.3, ph) * (1.0 - smoothstep(0.8, 1.0, ph)) * 0.35 * step(0.5, fract(p.y / 4.0));
    float a = max(cover, max(edgeL, scan));
    if (ph >= 0.999 || a < 0.003) { gl_FragColor = vec4(0.0); return; }
    vec3 col = u_col.rgb * max(edgeL, scan) / a;
    gl_FragColor = vec4(col, a);
}`,
};

const WX_HEAD = `precision highp float;
varying vec2 v_uv;
uniform vec4 u_wx;
uniform vec4 u_wt;
uniform vec4 u_wc;
float h1(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
`;
const pxOf = (W2, H2) => `vec2 pxAt() { vec2 p = v_uv * vec2(${W2}.0, ${H2}.0); return u_wx.w > 0.0 ? floor(p / u_wx.w) * u_wx.w : p; }`;
// weather kinds: a(p) the cover, the colour u_wc
const WEATHER = {
    rain: `
void main() {
    vec2 p = pxAt();
    float t = u_wt.x, a = 0.0;
    for (int i = 0; i < 3; i++) {
        float fi = float(i), sc = 1.0 + fi * 0.7;
        vec2 q = p / sc;
        q.x += q.y * (0.18 + u_wx.y);
        q.y -= t * (1100.0 - fi * 200.0) / sc;
        vec2 cell = vec2(16.0, 90.0), id = floor(q / cell), f = fract(q / cell);
        float r = h1(id + fi * 17.0);
        float on = step(1.0 - (0.18 + 0.32 * u_wx.x), r);
        float x = abs(f.x - (0.15 + 0.7 * fract(r * 13.0))) * cell.x;
        float lw = max(1.4, u_wx.w * 0.55);
        a += on * smoothstep(lw, lw * 0.15, x) * smoothstep(0.0, 0.5, f.y) * smoothstep(1.0, 0.7, f.y) * (0.5 - fi * 0.12) * (u_wx.w > 0.0 ? 1.25 : 1.0);
    }
    float fl = u_wx.z;
    a = clamp(a + fl * 0.55, 0.0, 1.0);
    if (a < 0.003) { gl_FragColor = vec4(0.0); return; }
    gl_FragColor = vec4(mix(u_wc.rgb, vec3(1.0), fl), a);
}`,
    snow: `
void main() {
    vec2 p = pxAt();
    float t = u_wt.x, a = 0.0;
    for (int i = 0; i < 3; i++) {
        float fi = float(i), sc = 1.0 + fi * 0.8;
        vec2 q = p / sc;
        q.y -= t * (60.0 + fi * 25.0);
        q.x += sin(q.y * 0.02 + t + fi) * 18.0 + q.y * u_wx.y * 0.5;
        vec2 cell = vec2(46.0), id = floor(q / cell), f = fract(q / cell) - 0.5;
        float r = h1(id + fi * 31.0);
        float on = step(1.0 - (0.25 + 0.45 * u_wx.x), r);
        vec2 c = vec2(fract(r * 7.0), fract(r * 11.0)) - 0.5;
        float s = (2.2 - fi * 0.5) * max(1.0, u_wx.w * 0.6) / cell.x;
        a += on * smoothstep(s, s * 0.3, length(f - c * 0.6)) * (0.85 - fi * 0.2);
    }
    a = clamp(a, 0.0, 1.0);
    if (a < 0.003) { gl_FragColor = vec4(0.0); return; }
    gl_FragColor = vec4(u_wc.rgb, a);
}`,
    fog: `
float n2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h1(i), h1(i + vec2(1.0, 0.0)), f.x), mix(h1(i + vec2(0.0, 1.0)), h1(i + 1.0), f.x), f.y); }
void main() {
    vec2 p = pxAt();
    float t = u_wt.x;
    float n = n2(p / 260.0 + vec2(t * 0.05, 0.0)) * 0.65 + n2(p / 110.0 - vec2(t * 0.09, 0.0)) * 0.35;
    float a = n * smoothstep(0.2, 1.0, v_uv.y) * (0.25 + 0.3 * u_wx.x);
    if (a < 0.003) { gl_FragColor = vec4(0.0); return; }
    gl_FragColor = vec4(u_wc.rgb, a);
}`,
    // a clear night: now and then a shooting star across the top of the sky
    stars: `
void main() {
    vec2 p = pxAt(), S = vec2(SW, SH);
    float t = u_wt.x, a = 0.0;
    for (int i = 0; i < 2; i++) {
        float fi = float(i), per = 7.0 + fi * 4.0, k = floor((t + fi * 3.0) / per), f = fract((t + fi * 3.0) / per);
        float r = h1(vec2(k, fi));
        vec2 s0 = vec2(S.x * (0.15 + 0.7 * r), S.y * (0.05 + 0.25 * fract(r * 7.0)));
        vec2 dir = normalize(vec2(fract(r * 3.0) > 0.5 ? 1.0 : -1.0, 0.45));
        float life = smoothstep(0.0, 0.03, f) * (1.0 - smoothstep(0.08, 0.14, f));
        vec2 head = s0 + dir * f * 3600.0;
        vec2 d = p - head;
        float along = dot(d, -dir), side = abs(dot(d, vec2(-dir.y, dir.x)));
        a += life * step(0.0, along) * smoothstep(220.0, 0.0, along) * smoothstep(2.2, 0.0, side);
    }
    a = clamp(a, 0.0, 1.0);
    if (a < 0.003) { gl_FragColor = vec4(0.0); return; }
    gl_FragColor = vec4(u_wc.rgb, a);
}`,
    // sunrise / sunset: a warm glow low in the sky
    dusk: `
void main() {
    float a = smoothstep(0.25, 1.0, v_uv.y) * (0.12 + 0.16 * u_wx.x) * (0.9 + 0.1 * sin(u_wt.x * 0.3));
    gl_FragColor = vec4(mix(vec3(1.0, 0.45, 0.25), vec3(1.0, 0.7, 0.35), v_uv.y), a);
}`,
};
const WX_COLOR = { rain: [0.72, 0.82, 1.0], snow: [1.0, 1.0, 1.0], fog: [0.75, 0.8, 0.9], stars: [1.0, 0.97, 0.88], dusk: [1.0, 0.6, 0.3] };
const MOVING = { rain: true, snow: true, stars: true, fog: true };

function curtainFs(style) { return HEAD + (CURTAIN[style] || CURTAIN.iris); }
function weatherFs(kind, w, h) {
    const body = (WEATHER[kind] || WEATHER.rain).replace('vec2(SW, SH)', 'vec2(' + w + '.0, ' + h + '.0)');
    return WX_HEAD + pxOf(w, h) + '\n' + body;
}
/** A theme's look: the layout's own "intro" / "weather" first, then LOOKS by its key, then the default. */
function lookOf(key, layout) {
    const base = LOOKS[key] || DEFAULT_LOOK, L = layout || {};
    const intro = L.intro && typeof L.intro === 'object' ? L.intro : {}, wx = L.weather && typeof L.weather === 'object' ? L.weather : {};
    return {
        style: CURTAIN[intro.style] ? intro.style : base.style,
        color: Array.isArray(intro.color) && intro.color.length >= 3 ? intro.color : base.color,
        weather: Object.assign({}, base.weather, wx),
    };
}
const ease = (x) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2);

class ClusterFx {
    /**
     * o: id, socketPath, log, wanted() (a theme of ours shows and the car is on), look() ({ key, layout } of the theme),
     * weather() ({ kind, strength } or null: none now), speed() (km/h or null).
     */
    constructor(o) {
        this.o = o; this.log = o.log;
        this.c = null; this.curRef = 0; this.wxRef = 0; this.wxKind = ''; this.wxKey = '';
        this.mode = 'idle';            // idle | covered | opening | closing | shut
        this.ph = 1; this.t0 = 0; this.from = 1; this.to = 1; this.dur = 1; this.shutAt = 0;
        this.timer = null; this.flash = 0; this.nextFlash = 0;
        this.sync = this.sync.bind(this);
        this.syncT = setInterval(() => this._guard(this.sync), 500);
    }
    _guard(f) { try { f.call(this); } catch (e) { this.log.warn('fx: ' + (e && e.stack || e)); } }
    stop() { clearInterval(this.syncT); this.syncT = null; this._off(); }

    /* ---- the curtain ---- */
    /** Cover the theme now (its layers are about to be made): the welcome opens it. */
    cover(next) {
        this._guard(() => {
            // the theme about to be made: its own curtain from the start (the old theme's, for a moment, before Dec 27 2026)
            this.nextKey = next || this.nextKey || '';
            if (this.mode !== 'covered') this.coverAt = Date.now();
            this.mode = 'covered'; this.ph = 0; this.t0 = Date.now(); this.sync();
        });
    }
    /** The welcome: open (from covered, or straight away from where it is). */
    welcome() {
        this._guard(() => {
            // the curtain was made while the old theme still showed (cover() comes before the switch): opened in the
            // new theme's style, not the old one's (the owner, Dec 9 2026: Mario's ghosts opened Pikachu)
            this.nextKey = '';
            this.sync();
            this._run(this.mode === 'idle' ? 0 : this.ph, 1, (STYLE_MS[this._look().style] || [OPEN_MS])[0], 'opening');
        });
    }
    /** The goodbye: close over the theme, and hold it shut (SHUT_MS at most, then the welcome again). */
    goodbye() { this._guard(() => this._run(this.mode === 'idle' ? 1 : this.ph, 0, (STYLE_MS[this._look().style] || [0, CLOSE_MS])[1], 'closing')); }
    shut() { return this.mode === 'shut' || this.mode === 'closing'; }
    busy() { return this.mode !== 'idle'; }
    _run(from, to, ms, mode) {
        this.from = from; this.to = to; this.dur = ms; this.t0 = this.tickAt = Date.now(); this.mode = mode; this.ph = from;
        this.log.info('fx: ' + (mode === 'opening' ? 'welcome' : 'goodbye') + ' (' + this._look().style + ')');
        this.sync(); clearInterval(this.timer); this.timer = null; this._clock();
    }

    /* ---- the clock: the curtain while it moves, the weather while it does ---- */
    _clock() {
        if (this.timer) return;
        // as often as the theme's animation goes (o.period: 16, 33 or 50 ms; "Theme animation"), not always 60 a second
        // (the M stripes always 60: the cluster under them stands still meanwhile, hud.js _striped)
        const ms = this.mode === 'opening' && this._look().style === 'stripes' ? TICK_MS : Math.max(TICK_MS, (this.o.period && this.o.period()) || TICK_MS);
        this.timer = setInterval(() => this._guard(this._tick), ms);
    }
    /**
     * The theme's clock just went out (hud.js _marioClock): the weather moves in the same frame, so cluster-render draws
     * the two together instead of the weather's own ticks adding frames between the theme's (Dec 9 2026: rain made it
     * about 90 redraws a second, 60 of them the weather's). Its own timer then only runs the curtain.
     */
    frame() { this._guard(() => { if (this.wxRef && this.c && this.c.ready) this._wxStep(Date.now()); }); }
    _wxStep(now) {
        if (this.wxKind === 'rain' && this.wxStorm) this._lightning(now);
        const sp = this.o.speed(), slant = typeof sp === 'number' && isFinite(sp) ? Math.min(1, Math.max(0, sp) / 160) * 0.55 : 0;
        this.c.uniform(this.wxRef, 'u_wt', [((now - this.t0w) / 1000) % 3600, 0, 0, 0], { type: 'vec4' });
        const k = [this.wxStrength.toFixed(2), slant.toFixed(3), this.flash.toFixed(2)].join(',');
        if (k !== this.wxSent) { this.wxSent = k; this.c.uniform(this.wxRef, 'u_wx', [this.wxStrength, slant, this.flash, this.wxPixel], { type: 'vec4' }); }
    }
    _tick() {
        const now = Date.now();
        let moving = false;
        if (this.mode === 'opening' || this.mode === 'closing') {
            // the M stripes: with this loop held up they wait, they don't jump (as m_stripes.js)
            const gap = now - (this.tickAt || now);
            if (gap > STRIPES_STEP_MS && this._look().style === 'stripes') this.t0 += gap - STRIPES_STEP_MS;
            this.tickAt = now;
            const f = Math.min(1, (now - this.t0) / this.dur);
            this.ph = this.from + (this.to - this.from) * ease(f);
            if (f >= 1) {
                if (this.mode === 'opening') { this.mode = 'idle'; this.ph = 1; this._dropCurtain(); } else { this.mode = 'shut'; this.ph = 0; this.shutAt = now; }
            } else moving = true;
            this._sendCurtain(now);
        } else if (this.mode === 'shut' && now - this.shutAt > SHUT_MS) this.welcome();
        else if (this.mode === 'covered' && now - this.t0 > 8000) this.welcome();     // the theme never said it was up
        else if ((this.mode === 'covered' || this.mode === 'shut') && this.stripesIn(now) !== this.stripesSent) this._sendCurtain(now);     // the stripes run up, or go
        // the weather on this timer only while the theme's clock isn't driving it (o.driven: a theme at still, or none)
        if (this.wxRef && this.c && this.c.ready && !(this.o.driven && this.o.driven())) {
            this._wxStep(now);
            if (MOVING[this.wxKind] || this.flash > 0) moving = true;
        }
        if (!moving && this.mode !== 'shut' && this.mode !== 'covered') { clearInterval(this.timer); this.timer = null; }
    }
    _lightning(now) {
        if (!this.nextFlash) this.nextFlash = now + 4000 + Math.random() * 8000;
        if (now >= this.nextFlash) { this.flashAt = now; this.nextFlash = now + 6000 + Math.random() * 10000; }
        const e = this.flashAt ? now - this.flashAt : 1e9;
        // a double flicker: 0-90 ms, then 160-330 ms
        this.flash = e < 90 ? 1 : e < 160 ? 0.15 : e < 330 ? 0.8 * (1 - (e - 160) / 170) : 0;
    }

    /* ---- the connection and its layers ---- */
    _look() {
        const l = this.o.look() || {};
        if (this.nextKey && this.nextKey !== l.key) return lookOf(this.nextKey, null);
        return lookOf(l.key, l.layout);
    }
    /** How far the M stripes have run up (0..1): as the curtain covers; there while it opens or closes; gone a little after a goodbye. */
    stripesIn(now) {
        if (this.mode === 'covered') return Math.min(1, Math.max(0, now - (this.coverAt || now)) / STRIPES_IN_MS);
        if (this.mode === 'shut') return 1 - Math.min(1, Math.max(0, now - this.shutAt - STRIPES_HOLD_MS) / STRIPES_IN_MS);
        return 1;
    }
    sync() {
        const want = this.o.wanted();
        if (!want) { if (this.c) this._off(); if (this.mode !== 'idle') { this.mode = 'idle'; this.ph = 1; } return; }
        const wx = this.o.weather(), needCurtain = this.mode !== 'idle';
        if (!needCurtain && !wx) { if (this.c) this._off(); return; }
        if (!this.c) {
            this.c = new ClusterRender(this.o.id + '_fx', this.o.socketPath);
            this.c.on('ready', () => { this.curRef = 0; this.wxRef = 0; this.wxKey = ''; this._guard(this.sync); });
            this.c.on('disconnected', () => { this.curRef = 0; this.wxRef = 0; this.wxKey = ''; });
            this.c.connect();
            return;
        }
        if (!this.c.ready) return;
        const look = this._look();
        // the curtain
        // the theme changed under the curtain: made again in the new theme's style and colour, where it is now
        const lookKey = look.style + '|' + look.color.join(',');
        if (needCurtain && this.curRef && this.curKey !== lookKey) this._dropCurtain();
        if (needCurtain && !this.curRef) {
            this.curKey = lookKey;
            this.curRef = this.c.effect({ target: 'panel', klass: 'overlay', z: 90, x: 0, y: 0, w: W, h: CH, fs: curtainFs(look.style) });
            if (!this.curRef) this.log.warn('fx: the curtain was refused');
            else { this.c.uniform(this.curRef, 'u_col', [look.color[0], look.color[1], look.color[2], 1], { type: 'vec4' }); this._sendCurtain(Date.now()); }
            this._clock();
        } else if (!needCurtain && this.curRef) this._dropCurtain();
        // the weather: made again when its kind or place changes
        const key = wx ? [wx.kind, look.weather.rect.join(','), look.weather.z, look.weather.pixel || 0].join('|') : '';
        if (key !== this.wxKey) {
            if (this.wxRef) { this.c.drop(this.wxRef); this.wxRef = 0; }
            this.wxKey = key;
            if (wx) {
                const r = look.weather.rect;
                this.wxRef = this.c.effect({ target: 'panel', klass: look.weather.klass || 'content', z: look.weather.z, x: r[0], y: r[1], w: r[2], h: r[3], fs: weatherFs(wx.kind, r[2], r[3]) });
                if (!this.wxRef) { this.log.warn('fx: the weather layer was refused'); return; }
                this.wxX = r[0]; this.wxSide = look.weather.mapSide || 0;
                if (this.wxSide && this.wxDx) this.c.set(this.wxRef, { x: r[0] + this.wxSide * this.wxDx });
                this.wxKind = wx.kind; this.wxStorm = !!wx.storm; this.wxPixel = look.weather.pixel || 0; this.t0w = Date.now(); this.wxSent = '';
                this.wxStrength = typeof wx.strength === 'number' ? wx.strength : 0.6;
                const col = look.weather.color && wx.kind !== 'dusk' ? look.weather.color : WX_COLOR[wx.kind] || [1, 1, 1];
                this.c.uniform(this.wxRef, 'u_wc', [col[0], col[1], col[2], 1], { type: 'vec4' });
                this.c.uniform(this.wxRef, 'u_wx', [this.wxStrength, 0, 0, this.wxPixel], { type: 'vec4' });
                this.c.uniform(this.wxRef, 'u_wt', [0, 0, 0, 0], { type: 'vec4' });
                this.log.info('fx: weather ' + wx.kind + (wx.storm ? ' (storm)' : '') + ' at ' + r.join(',') + ' z ' + look.weather.z);
                this._clock();
            }
        } else if (wx && this.wxRef && typeof wx.strength === 'number') this.wxStrength = wx.strength;
        // the theme's clock stopped driving the weather (still, or rebuilt): its own timer again
        if (this.wxRef && MOVING[this.wxKind] && !(this.o.driven && this.o.driven())) this._clock();
    }
    /**
     * The Waze window widened the console by dx (hud.js _mapStep): a weather area that sits in a sliding part (the Game Boi
     * picture window, "mapSide" in its look) slides with it, so the weather stays in its box (the owner's photo, Dec 10 2026).
     */
    slide(dx) {
        this.wxDx = dx || 0;
        this._guard(() => { if (this.wxRef && this.wxSide && this.c && this.c.ready) this.c.set(this.wxRef, { x: this.wxX + this.wxSide * this.wxDx }); });
    }
    _sendCurtain(now) {
        if (!this.curRef || !this.c || !this.c.ready) return;
        this.c.uniform(this.curRef, 'u_ph', [this.ph, (now - this.t0) / 1000, this.to > this.from ? 1 : -1, this.stripesSent = this.stripesIn(now)], { type: 'vec4' });
    }
    _dropCurtain() { if (this.curRef && this.c) { try { this.c.drop(this.curRef); } catch (e) { /* gone */ } } this.curRef = 0; }
    _off() {
        if (this.c) { try { this.c.close(); } catch (e) { /* gone */ } }
        this.c = null; this.curRef = 0; this.wxRef = 0; this.wxKey = '';
    }
    info() {
        if (this.mode === 'opening') return 'welcome';
        if (this.mode === 'closing' || this.mode === 'shut') return 'goodbye';
        return this.wxRef ? 'weather: ' + this.wxKind + (this.wxStorm ? ' (storm)' : '') : '';
    }
}

module.exports = { ClusterFx, lookOf, curtainFs, weatherFs, LOOKS, CURTAIN, WEATHER };
