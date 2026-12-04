'use strict';
/**
 * oem_tint.js - "BMW dash colour" (Custom Clusters, the oemTint setting and the BMW colour tab's wheel).
 *
 * With the cluster theme Off (BMW's own cluster), BMW's own dash in a colour: one effect layer over the whole panel, blended
 * with "min" (cluster-render render state, hello render_state 1): each channel becomes the smaller of ours and BMW's. Ours is
 * the colour over the speed and rev scales (their outlines, ticks, numbers, the big speed and gear) and the small fuel and
 * oil scales, so BMW's white turns that colour, grey a darker shade of it, and black stays black; everywhere else ours is
 * white, which changes nothing. Kept white too (so they keep their colour): around each needle (where it is now, from the
 * speed and revs), the rev counter's red zone, the low ends of the small scales (reserve, cold), the window in the middle
 * (the map, or the picture of oem_picture.js), and the bottom strip and the warning lights at the edges.
 * The shapes are Showcase's (showcase.js GEO), traced from the G-series Live Cockpit's M view; the masks are wide, so BMW's
 * own lines need not match them to the pixel.
 *
 * While this layer is up the panel target is shown, so the cluster takes BMW's media widget (slot 0x200) off screen, as
 * with any theme. Connection <app id>_tint. Plain Node 8 (the car's 8.16.2).
 */
const { ClusterRender } = require('./cluster_render_client');
const SC = require('./showcase');

const W = 1920, H = 720;
// BMW's own M view, measured from a straight photo of the car's cluster (Dec 2026, the whole 1920 x 720 panel): its scales
// reach lower than Showcase's (the bottom at 604, the corner round from y 328), its small scales sit on a wider arc (369 px
// round the bottom corner's centre), and its middle window is taller (140 to 592)
const TG = SC.makeGeo({ L: 110, T: 42, B: 604, rTL: 262, rBL: 276, x0: 452, x1: 716, small: 369 });
const TWIN = [600, 140, 720, 452], TLEAN = 156;
const SYNC_MS = 1000;
const TINT_FS = `precision highp float;
varying vec2 v_uv;
uniform vec4 u_tcol;
uniform vec4 u_tval;
uniform vec4 u_tsm;
${SC.geoGlsl(TG, TWIN, TLEAN)}
// 1 where BMW's lines, ticks and numbers are to take the colour (one side's geometry: the right side mirrored onto it)
float side(vec2 p, float val, float red, float isRev, float small) {
    float sd = sdo(p), s = spar(p), f = s / S;
    // the scale's band: from outside its outline in to just past its numbers (not BMW's grey panels inside them), soft at
    // both edges; at its top end it stops by the camera, at its bottom end it runs on along BMW's line under the dial
    float m = smoothstep(46.0, 22.0, sd) * smoothstep(-128.0, -98.0, sd) * smoothstep(S + 60.0, S + 20.0, s);
    float bottom = step(s, 0.0) * smoothstep(26.0, 12.0, abs(p.y - ${(TG.B - 4).toFixed(1)})) * smoothstep(880.0, 840.0, p.x);
    m = max(m * smoothstep(-24.0, 0.0, s), bottom);
    // the needle where it is now: BMW's red bar, kept narrow so the numbers next to it still take the colour
    float nd = abs(s - val * S);
    m *= smoothstep(14.0, 26.0, nd) + step(sd, -75.0);
    // the red zone: theirs
    m *= 1.0 - isRev * smoothstep(red - 0.17, red - 0.12, f) * smoothstep(-70.0, -40.0, sd);
    // the small scale in the corner (fuel left, oil right): its outline, ticks and numbers, not its low end or its needle
    vec2 d = p - vec2(${TG.cBL[0].toFixed(1)}, ${TG.cBL[1].toFixed(1)});
    float r = length(d), a = atan(d.y, -d.x) * 180.0 / PI, fs = (50.0 - a) / 34.0;
    float sm = smoothstep(${(TG.small + 50).toFixed(1)}, ${(TG.small + 28).toFixed(1)}, r) * smoothstep(${(TG.small - 84).toFixed(1)}, ${(TG.small - 62).toFixed(1)}, r);
    sm *= smoothstep(0.02, 0.12, fs) * smoothstep(1.35, 1.15, fs);
    sm *= smoothstep(0.035, 0.075, abs(fs - small)) + step(r, ${(TG.small - 40).toFixed(1)});
    return max(m, sm);
}
void main() {
    vec2 p = v_uv * vec2(${W.toFixed(1)}, ${H.toFixed(1)});
    vec2 q = vec2(${W.toFixed(1)} - p.x, p.y);
    float m = p.x < ${(W / 2).toFixed(1)} ? side(p, u_tval.x, 2.0, 0.0, u_tval.w) : side(q, u_tval.y, u_tval.z, 1.0, u_tsm.x);
    // not the window in the middle (the map, or the picture), the bottom strip, or the warning lights by the top corners
    float wl = winL(p.y);
    float inWin = smoothstep(wl - 30.0, wl + 10.0, p.x) * smoothstep(${W.toFixed(1)} - wl + 30.0, ${W.toFixed(1)} - wl - 10.0, p.x)
        * smoothstep(${(TWIN[1] - 40).toFixed(1)}, ${TWIN[1].toFixed(1)}, p.y) * smoothstep(${(TWIN[1] + TWIN[3] + 26).toFixed(1)}, ${(TWIN[1] + TWIN[3] + 6).toFixed(1)}, p.y);
    m *= 1.0 - inWin;
    m *= smoothstep(634.0, 620.0, p.y);
    m *= smoothstep(44.0, 66.0, length(vec2(min(p.x, q.x), p.y) - vec2(40.0, 242.0)));
    // BMW's speed limit sign (bottom left, on the line under the speed): its red ring stays red
    m *= smoothstep(46.0, 64.0, length(p - vec2(524.0, 589.0)));
    gl_FragColor = vec4(mix(vec3(1.0), u_tcol.rgb, m * u_tcol.a), 1.0);
}
`;

/**
 * A hue (0..359) as rgb 0..1: BMW's white becomes exactly this. 15 % white in it, so BMW's dark navy and greys keep
 * most of their tone (a pure colour's zero channels would take theirs away).
 */
function hueRgb(h) {
    const f = (n) => { const k = (n + h / 60) % 6; return 1 - Math.max(0, Math.min(k, 4 - k, 1)); };
    return [f(5), f(3), f(1)].map((v) => 0.15 + 0.85 * v);
}

class OemTint {
    /** opts: { id, socketPath, log, hue () => -1 (off) or 0..359, wanted () => bool (the theme off), values () => [speed, rpm, red, fuel, oil] 0..1 } */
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
        if (!this.c) {
            this.c = new ClusterRender(this.o.id + '_tint', this.o.socketPath);
            this.c.on('ready', () => {
                if (!this.c.renderState) { this.state = 'old'; this.log.warn('bmw colour: this cluster-render has no render state (blend min): update it'); return; }
                this.hue = -1; this.ref = 0; this.sync();
            });
            this.c.on('target', (target, st) => { if (target === 'panel' && this.state !== 'old') this.state = st === 'shown' || st === 'lingering' ? 'showing' : 'waiting'; });
            this.c.on('disconnected', () => { this.ref = 0; this.hue = -1; });
            this.c.connect();
            this.state = 'waiting';
            return;
        }
        if (!this.c.ready || this.state === 'old') return;
        if (!this.ref) {
            this.ref = this.c.effect({ target: 'panel', klass: 'overlay', z: 50, x: 0, y: 0, w: W, h: H, fs: TINT_FS, blend: 'min' });
            if (!this.ref) { this.log.warn('bmw colour: layer refused'); return; }
            this.last = '';
            this.log.info('bmw colour: on, over BMW\'s own dash (blend min)');
        }
        if (h !== this.hue) {
            this.hue = h;
            const c = h >= 360 ? [1, 1, 1] : hueRgb(h);
            this.c.uniform(this.ref, 'u_tcol', [c[0], c[1], c[2], 1], { type: 'vec4' });
            this._values(true);
        }
    }
    _values(force) {
        if (!this.ref || !this.c || !this.c.ready) return;
        const v = this.o.values().map((x) => Math.round(Math.max(0, Math.min(1, x || 0)) * 200) / 200);
        const key = v.join(',');
        if (!force && key === this.last) return;
        this.last = key;
        this.c.uniform(this.ref, 'u_tval', [v[0], v[1], v[2] || 0.875, v[3] || 0], { type: 'vec4' });
        this.c.uniform(this.ref, 'u_tsm', [v[4] || 0, 0, 0, 0], { type: 'vec4' });
    }
    _off() {
        if (this.c) { try { this.c.close(); } catch (e) { /* gone */ } this.log.info('bmw colour: off'); }
        this.c = null; this.ref = 0; this.hue = -1; this.state = 'off';
    }
}

module.exports = { OemTint, hueRgb, TINT_FS };
