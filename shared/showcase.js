'use strict';
/**
 * Showcase cluster theme (layout sc.json): BMW's own M dash in one colour, with the driver's own picture, or a short video
 * clip, in the trapezoid window in the middle.
 *
 * The picture and the clip come from the phone page (cluster-phone, through relay.js). The phone's browser does all the
 * decoding, so the head unit needs none:
 *   - a picture: cropped and scaled to PW x PH and sent as raw RGBA (an image layer);
 *   - a clip: the phone seeks through the video it picked and sends CLIP_FPS frames a second, each scaled to VW x VH and
 *     turned into cluster-render's 4:2:0 atlas (PROTOCOL.md: Y w x h, then U and V side by side, w/2 each, in h/2 rows;
 *     full-range BT.601, as cluster-render's own shader turns it back), CLIP_MAX_S seconds at most. Stored as one file and
 *     played in a loop on a video layer, scaled up to the window. The clip plays only while the car is parked (the gear in
 *     P, or still with no gear known): driving, the picture shows (or the clip's first frame, without one).
 */
const fs = require('fs');
const path = require('path');

// the window, in panel px (the hood line hides the top corners, the camera sits over the top middle, BMW's strip is below 660)
const RADIUS = 0;
const PW = 720, PH = 404;                       // the picture, at the window's size
const QR = [230, 14, 260];                      // without a picture or clip: the phone link's QR code in the window (x, y, size), top centre
const VW = 640, VH = 360;                       // a clip's frames (scaled up 1.5x to the window): 345,600 bytes each
const FB = VW * VH * 3 / 2;
const CLIP_FPS = 12, CLIP_MAX_S = 10, CLIP_MAX_FRAMES = CLIP_FPS * CLIP_MAX_S;
// the picture's (pw x ph) and a clip's frames' (vw x vh) size on each screen; the phone page has the same table
const TARGETS = {
    cluster: { pw: PW, ph: PH, vw: VW, vh: VH },
    hud: { pw: 320, ph: 180, vw: 320, vh: 180 },
    screen: { pw: 1600, ph: 560, vw: 640, vh: 360 },
};

class MediaStore {
    /** dims: { pw, ph, vw, vh } (TARGETS: the cluster's, the HUD's, the centre screen's); the cluster's by default. */
    constructor(dataDir, log, dims) {
        this.dir = dataDir || '.';
        this.log = log;
        const d = dims || TARGETS.cluster;
        this.pw = d.pw; this.ph = d.ph; this.vw = d.vw; this.vh = d.vh; this.fb = d.vw * d.vh * 3 / 2;
        this.picFile = path.join(this.dir, 'showcase_picture.rgba');
        this.clipFile = path.join(this.dir, 'showcase_clip.yuv');
        this.version = 0;          // changes with every new or removed picture or clip
        this.pic = null;
        this.frames = 0;
        this.fd = null;
        this._load();
    }
    _load() {
        try { const b = fs.readFileSync(this.picFile); this.pic = b.length === this.pw * this.ph * 4 ? b : null; } catch (e) { this.pic = null; }
        this._openClip();
        this.version++;
    }
    _openClip() {
        if (this.fd !== null) { try { fs.closeSync(this.fd); } catch (e) { /* closed */ } }
        this.fd = null; this.frames = 0;
        try {
            const n = Math.floor(fs.statSync(this.clipFile).size / this.fb);
            if (n > 0) { this.fd = fs.openSync(this.clipFile, 'r'); this.frames = Math.min(n, CLIP_MAX_FRAMES); }
        } catch (e) { /* none */ }
    }
    hasPicture() { return !!this.pic; }
    hasClip() { return this.frames > 0; }
    /** Frame i of the clip (0..frames-1) into buf (FB bytes); false when it can't be read. */
    readFrame(i, buf) {
        if (this.fd === null) return false;
        try { return fs.readSync(this.fd, buf, 0, this.fb, (i % this.frames) * this.fb) === this.fb; } catch (e) { return false; }
    }
    savePicture(buf) {
        if (!Buffer.isBuffer(buf) || buf.length !== this.pw * this.ph * 4) return false;
        const out = Buffer.from(buf);
        for (let i = 3; i < out.length; i += 4) out[i] = 255;      // opaque: the frame's edge draws the corners
        try { fs.writeFileSync(this.picFile, out); } catch (e) { this.log.warn('showcase: cannot save the picture: ' + e); return false; }
        this.pic = out; this.version++;
        return true;
    }
    /** A clip arrived in tmp (its frames one after another): kept when whole, else thrown away. */
    takeClip(tmp) {
        let n = 0;
        try { const sz = fs.statSync(tmp).size; n = sz % this.fb === 0 ? sz / this.fb : 0; } catch (e) { n = 0; }
        if (n < 1 || n > CLIP_MAX_FRAMES) { try { fs.unlinkSync(tmp); } catch (e) { /* gone */ } return false; }
        try { fs.renameSync(tmp, this.clipFile); } catch (e) { this.log.warn('showcase: cannot save the clip: ' + e); return false; }
        this._openClip(); this.version++;
        this.log.info('showcase: clip of ' + n + ' frames (' + (n / CLIP_FPS).toFixed(1) + ' s)');
        return true;
    }
    clear(what) {
        if (what !== 'clip') { try { fs.unlinkSync(this.picFile); } catch (e) { /* none */ } this.pic = null; }
        if (what !== 'picture') { if (this.fd !== null) { try { fs.closeSync(this.fd); } catch (e) { /* closed */ } } this.fd = null; this.frames = 0; try { fs.unlinkSync(this.clipFile); } catch (e) { /* none */ } }
        this.version++;
    }
}

// Showcase's frame (the "scframe" layer, 1920 x 660): BMW's own M dash (G-series Live Cockpit, 2019 on) drawn in one colour. Two
// big scales hug the screen's sides, each a rounded outline running from the bottom up and round into the top edge (speed on
// the left, 0 at the bottom; revs on the right, mirrored), the numbers inside it, a red needle; a grey mesh panel inside each
// with the big speed or gear on it; small fuel and oil scales in the bottom corners; the picture in the trapezoid window in
// the middle (see-through here: the picture and clip layers are under this one).
//   u_sccol  the colour (rgb); u_scbar  speed 0..1, rpm 0..1 (of 8000), red zone 0..1, shift flash; u_scaux  fuel 0..1, oil 0..1
/** A scale's shape, its corner centres, segment lengths and total length worked out. */
function makeGeo(g) {
    g = Object.assign({}, g);
    g.cTL = [g.L + g.rTL, g.T + g.rTL];
    g.cBL = [g.L + g.rBL, g.B - g.rBL];
    g.seg = [g.x0 - g.cBL[0], Math.PI / 2 * g.rBL, g.cBL[1] - g.cTL[1], Math.PI / 2 * g.rTL, g.x1 - g.cTL[0]];
    g.S = g.seg.reduce((a, b) => a + b, 0);
    return g;
}
const GEO = makeGeo({ L: 108, T: 60, B: 584, rTL: 258, rBL: 260, x0: 470, x1: 716, small: 322 });
// the window: a trapezoid, wide at the top (x, y, width at the top, height; the sides lean in by WIN_LEAN px over its height)
const WIN = [600, 110, 720, 404], WIN_LEAN = 135;
/** The point on the left scale's outline at f (0 bottom end .. 1 top end), moved `inset` px inwards: [x, y]. */
function scalePoint(f, inset) {
    const g = GEO, s0 = g.seg;
    let s = Math.max(0, Math.min(1, f)) * g.S;
    if (s <= s0[0]) return [g.x0 - s, g.B - inset];
    s -= s0[0];
    if (s <= s0[1]) { const a = Math.PI / 2 - s / g.rBL, r = g.rBL - inset; return [g.cBL[0] - r * Math.cos(a), g.cBL[1] + r * Math.sin(a)]; }
    s -= s0[1];
    if (s <= s0[2]) return [g.L + inset, g.cBL[1] - s];
    s -= s0[2];
    if (s <= s0[3]) { const a = s / g.rTL, r = g.rTL - inset; return [g.cTL[0] - r * Math.cos(a), g.cTL[1] - r * Math.sin(a)]; }
    s -= s0[3];
    return [g.cTL[0] + s, g.T + inset];
}
/** A small corner scale's point (fuel left, oil right) at f (0 .. 1, bottom to top), at radius r from the corner's centre. */
function smallPoint(f, r) { const a = (50 - 34 * f) * Math.PI / 180; return [GEO.cBL[0] - r * Math.cos(a), GEO.cBL[1] + r * Math.sin(a)]; }
const n1 = (v) => v.toFixed(1);
// the dash's geometry in GLSL: cv() coverage, sdo() distance to the scale's outline, spar() how far along it, winL() the window's
// left edge (shared with oem_tint.js, which tints BMW's own dash by the same shapes)
/** The geometry's GLSL for a given shape (GEO-like: L, T, B, rTL, rBL, x0, x1, cTL, cBL, seg, S) and window. */
function geoGlsl(GEO, WIN, WIN_LEAN) {
    return `const float PI = 3.14159265;
const float S = ${n1(GEO.S)};
float cv(float d) { return clamp(0.5 - d, 0.0, 1.0); }
// distance to the scale's rounded outline (< 0 inside it), the left one's geometry (the right one mirrored)
float sdo(vec2 p) {
    vec2 c = vec2(${n1(GEO.L + 1000)}, ${n1((GEO.T + GEO.B) / 2)});
    vec2 b = vec2(1000.0, ${n1((GEO.B - GEO.T) / 2)});
    vec2 d = p - c;
    float r = d.x < 0.0 ? (d.y < 0.0 ? ${n1(GEO.rTL)} : ${n1(GEO.rBL)}) : 0.0;
    vec2 q = abs(d) - b + vec2(r);
    return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
}
// how far along the outline (px from its bottom end) the point nearest p is
float spar(vec2 p) {
    float mid = ${n1((GEO.cTL[1] + GEO.cBL[1]) / 2)};
    if (p.y >= mid && p.x >= ${n1(GEO.cBL[0])}) return ${n1(GEO.x0)} - p.x;
    if (p.y >= ${n1(GEO.cBL[1])}) return ${n1(GEO.seg[0])} + ${n1(GEO.rBL)} * (PI * 0.5 - atan(p.y - ${n1(GEO.cBL[1])}, ${n1(GEO.cBL[0])} - p.x));
    if (p.y >= ${n1(GEO.cTL[1])} && p.x < ${n1(GEO.cTL[0])}) return ${n1(GEO.seg[0] + GEO.seg[1])} + ${n1(GEO.cBL[1])} - p.y;
    if (p.x < ${n1(GEO.cTL[0])}) return ${n1(GEO.seg[0] + GEO.seg[1] + GEO.seg[2])} + ${n1(GEO.rTL)} * atan(${n1(GEO.cTL[1])} - p.y, ${n1(GEO.cTL[0])} - p.x);
    return ${n1(GEO.seg[0] + GEO.seg[1] + GEO.seg[2] + GEO.seg[3])} + p.x - ${n1(GEO.cTL[0])};
}
float winL(float y) { return ${n1(WIN[0])} + (y - ${n1(WIN[1])}) * ${(WIN_LEAN / WIN[3]).toFixed(5)}; }
`;
}
const GEO_GLSL = geoGlsl(GEO, WIN, WIN_LEAN);
const SCFRAME = `precision highp float;
varying vec2 v_uv;
uniform vec2 u_scsize;
uniform vec4 u_sccol;
uniform vec4 u_scbar;
uniform vec4 u_scaux;
${GEO_GLSL}vec3 scale(vec3 c, vec2 p, float val, float steps, float majEvery, float red, float flash, vec3 col) {
    float sd = sdo(p), s = spar(p);
    float on = step(-6.0, s) * step(s, S + 6.0);
    vec3 RED = vec3(1.0, 0.13, 0.08);
    vec3 lc = mix(col, vec3(1.0), 0.18 + flash * 0.5);
    // the outline: a bright line with its glow, both sides
    c = mix(c, lc, cv(abs(sd) - 1.8) * on);
    c += col * exp(-abs(sd) / 9.0) * 0.32 * on;
    // the lit trail behind the needle, just inside the line
    float sv = val * S;
    c += col * 0.28 * step(0.0, s) * step(s, sv) * step(-14.0, sd) * step(sd, 0.0) * smoothstep(-14.0, -2.0, sd);
    // the ticks: long ones at the numbers, short between
    float u = s / S * steps, k = floor(u + 0.5), off = (u - k) * S / steps;
    float maj = step(abs(mod(k, majEvery)), 0.1);
    float len = mix(15.0, 30.0, maj), wid = mix(0.9, 1.7, maj);
    float tick = cv(abs(off) - wid) * step(-len, sd) * step(sd, 0.0) * step(-0.3, u) * step(u, steps + 0.3);
    c = mix(c, mix(lc, RED, step(red, k / steps) * 0.85), tick);
    // the red zone: a band outside the line from the red mark up, amber for the last 1000 rpm before it
    float band = step(4.0, sd) * step(sd, 14.0) * step(s, S);
    float fr = s / S;
    c = mix(c, RED, band * step(red, fr));
    c = mix(c, vec3(1.0, 0.62, 0.12), band * step(red - 0.125, fr) * step(fr, red));
    // the needle: a red bar across the line with a red glow inside it
    float pe = abs(s - sv);
    float bar = cv(pe - 2.2) * step(-58.0, sd) * step(sd, 5.0);
    c = mix(c, vec3(1.0, 0.25, 0.18), bar);
    c += RED * exp(-pe / 16.0) * smoothstep(-90.0, -4.0, sd) * step(sd, 0.0) * 0.55 * step(-0.01, val);
    return c;
}
vec3 small(vec3 c, vec2 p, float val, vec3 col) {
    vec2 d = p - vec2(${n1(GEO.cBL[0])}, ${n1(GEO.cBL[1])});
    float r = length(d), a = atan(d.y, -d.x) * 180.0 / PI;     // 0 to the left, 90 down
    float f = (50.0 - a) / 34.0;
    float on = step(-0.02, f) * step(f, 1.02);
    float R = ${n1(GEO.small)};
    c = mix(c, mix(col, vec3(1.0), 0.18), cv(abs(r - R) - 1.3) * on);
    c += col * exp(-abs(r - R) / 8.0) * 0.25 * on;
    float k = floor(f * 2.0 + 0.5), off = (f * 2.0 - k) * 17.0 * PI / 180.0 * R;
    c = mix(c, col, cv(abs(off) - 1.1) * step(R - 14.0, r) * step(r, R) * step(-0.1, f) * step(f, 1.1));
    float pe = abs(f - val) * 34.0 * PI / 180.0 * R;
    c = mix(c, vec3(1.0, 0.25, 0.18), cv(pe - 2.0) * step(R - 24.0, r) * step(r, R + 4.0));
    // the low end in red (fuel: reserve; oil: cold)
    c = mix(c, vec3(1.0, 0.13, 0.08), step(R + 4.0, r) * step(r, R + 11.0) * step(-0.02, f) * step(f, 0.12));
    return c;
}
vec3 panel(vec3 c, vec2 p, float y) {
    float sd = sdo(p);
    float e = max(max(sd + 96.0, p.x - (winL(y) - 22.0)), max(118.0 - y, y - 512.0));
    float a = smoothstep(1.0, -1.0, e);
    vec2 g = fract(p / 4.0) - 0.5;
    float mesh = 0.035 * step(length(g), 0.3);
    vec3 pc = vec3(0.105, 0.115, 0.14) + mesh + vec3(0.03) * (1.0 - clamp((y - 118.0) / 394.0, 0.0, 1.0));
    return mix(c, pc, a * 0.92);
}
void main() {
    vec2 p = v_uv * u_scsize;
    vec3 col = u_sccol.rgb;
    float y = p.y;
    // the background: a deep navy, a little lighter in the middle
    vec3 c = vec3(0.025, 0.03, 0.055) + vec3(0.02, 0.025, 0.05) * (1.0 - clamp(abs(p.x - 960.0) / 960.0, 0.0, 1.0));
    vec2 q = vec2(1920.0 - p.x, p.y);           // the right half, mirrored onto the left geometry
    c = panel(c, p.x < 960.0 ? p : q, y);
    // the lines across the panels (under the speed and the gear), bright towards the outside
    float lx = p.x < 960.0 ? p.x : q.x;
    float ln = cv(abs(y - 352.0) - 1.0) * step(232.0, lx) * step(lx, winL(352.0) - 34.0);
    c = mix(c, mix(col, vec3(1.0), 0.5), ln * (0.35 + 0.65 * smoothstep(380.0, 240.0, lx)));
    if (p.x < 960.0) {
        c = scale(c, p, u_scbar.x, 20.0, 2.0, 2.0, 0.0, col);
        c = small(c, p, u_scaux.x, col);
    } else {
        c = scale(c, q, u_scbar.y, 16.0, 2.0, u_scbar.z, u_scbar.w, col);
        c = small(c, q, u_scaux.y, col);
    }
    // the window: see-through inside, a thin edge in the colour
    float wl = winL(y), wr = 1920.0 - wl;
    float dw = max(max(wl - p.x, p.x - wr), max(${n1(WIN[1])} - y, y - ${n1(WIN[1] + WIN[3])}));
    c = mix(c, mix(col, vec3(1.0), 0.3), cv(abs(dw - 1.0) - 0.8) * 0.55);
    c += col * exp(-max(dw, 0.0) / 14.0) * step(0.0, dw) * 0.10;
    float inside = smoothstep(0.6, -0.6, dw);
    gl_FragColor = vec4(c, 1.0 - inside * (1.0 - cv(abs(dw - 1.0) - 0.8) * 0.55));
}
`;

const ACCENT = { comfort: [60, 170, 255], eco: [70, 220, 150], sport: [255, 70, 55] };
// the "scColor" choices (beside 'mode': the drive mode's ACCENT)
const COLORS = { blue: [60, 150, 255], cyan: [40, 220, 255], green: [60, 235, 110], lime: [170, 240, 60], yellow: [255, 214, 40], orange: [255, 140, 30],
    red: [255, 55, 45], pink: [255, 80, 170], purple: [170, 90, 255], white: [235, 240, 250] };


module.exports = { TARGETS, GEO, GEO_GLSL, geoGlsl, makeGeo, scalePoint, smallPoint, WIN_LEAN, COLORS, WIN, RADIUS, PW, PH, QR, VW, VH, FB, CLIP_FPS, CLIP_MAX_S, ACCENT, MediaStore, scframe: SCFRAME };
