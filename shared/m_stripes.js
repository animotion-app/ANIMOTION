'use strict';
/**
 * m_stripes.js - BMW's M stripes over the change between BMW's clusters (the owner, Dec 28 2026: "we need to add the m stripe
 * animation when switching between oem clusters"; the start-up's own are cluster_fx.js's 'stripes').
 *
 * The three stripes (light blue, dark blue, red, slanting as BMW's) run up over the cluster that shows as soon as another is
 * picked, while that one is made; then they slide apart, the light blue to the left and the red to the right, and the next
 * cluster opens between them (hud.js _reveal...: both pictures are cut along the same slanting line, under the stripes).
 *
 * One effect layer on a connection of its own (<app id>_mst), over everything of ours but the curtain, made while a BMW cluster
 * shows and kept hidden, so a pick has nothing to wait for. u_st: x how far they have run up (0..1), y how far apart (0..1).
 * The service moves both on its own clock (animate); step() from here for one that won't. Plain Node 8. Never throws.
 */
const { ClusterRender } = require('./cluster_render_client');

const W = 1920, H = 660;                 // clear of BMW's bottom strip
const UP_MS = 360;                       // the run up
const TRAVEL = 1290;                     // px each half goes, measured along x: out of the panel at both sides
const SLOPE = 0.507;                     // px across for each px up, as BMW's
/** GLSL: how far p is from the slanting line through the middle, px along x (left of it below 0). */
const SLANT = '(p.x - ' + (W / 2).toFixed(1) + ' + ' + SLOPE.toFixed(3) + ' * (p.y - ' + (H / 2).toFixed(1) + '))';
const FS = `precision highp float;
varying vec2 v_uv;
uniform vec4 u_st;
float band(float q, float a, float b) { return smoothstep(a - 1.0, a + 1.0, q) * smoothstep(b + 1.0, b - 1.0, q); }
float up(float i) { float r = clamp(u_st.x * 1.5 - i * 0.25, 0.0, 1.0); return 1.0 - smoothstep(r * 1.12 - 0.12, r * 1.12 - 0.0001, 1.0 - v_uv.y); }
void main() {
    vec2 p = v_uv * vec2(${W}.0, ${H}.0);
    float q = ${SLANT}, m = abs(q) - u_st.y * ${TRAVEL}.0;
    if (m < -2.0 || m > 152.0 || u_st.x <= 0.0) { gl_FragColor = vec4(0.0); return; }
    float in0 = u_st.y < 0.0005 ? 1.0 : smoothstep(-1.0, 1.0, m), x = q < 0.0 ? -m : m;
    float lb = band(x, -150.0, -50.0) * up(0.0), db = band(x, -50.0, 50.0) * up(1.0), rd = band(x, 50.0, 150.0) * up(2.0);
    float sh = 1.08 - 0.30 * abs(v_uv.y - 0.4), a = clamp(lb + db + rd, 0.0, 1.0) * in0;
    if (a < 0.003) { gl_FragColor = vec4(0.0); return; }
    vec3 col = (vec3(0.06, 0.53, 1.0) * lb + vec3(0.10, 0.15, 0.46) * db + vec3(0.86, 0.12, 0.24) * rd) * sh / max(lb + db + rd, 0.001);
    gl_FragColor = vec4(min(col, vec3(1.0)), a);
}`;

class MStripes {
    /** o: id, socketPath, log */
    constructor(o) { this.o = o; this.log = o.log; this.c = null; this.ref = 0; this.anim = 0; this.upAt = 0; this.byHand = false; this.bad = false; }
    _guard(f) { try { return f.call(this); } catch (e) { this.log.warn('m stripes: ' + (e && e.message || e)); return undefined; } }

    /** A BMW cluster shows (and the car is on): the layer is there, hidden; else the connection goes. */
    want(on) {
        this._guard(() => {
            if (!on || this.bad) { if (this.c) this.close(); return; }
            if (this.c) return;
            this.c = new ClusterRender(this.o.id + '_mst', this.o.socketPath);
            this.c.on('ready', () => this._guard(() => {
                if (this.ref) return;               // (after a reconnect the client makes it again itself)
                this.ref = this.c.effect({ target: 'panel', klass: 'overlay', z: 88, x: 0, y: 0, w: W, h: H, fs: FS, visible: false, prewarm: true });
                if (this.ref) this.c.uniform(this.ref, 'u_st', [0, 0, 0, 0], { type: 'vec4' });
            }));
            this.c.on('disconnected', () => { this.upAt = 0; });
            this.c.on('refused', (op, ref, reason) => this._guard(() => {
                if (op === 'animate') { if (!this.byHand) this.log.info('m stripes: the service won\'t run them (' + reason + '); moved from here'); this.byHand = true; return; }
                if (op !== 'layer') return;
                this.log.warn('m stripes: refused (' + reason + '): the clusters change without them');
                this.bad = true; this.upAt = 0; setImmediate(() => this.close());
            }));
            this.c.connect();
        });
    }
    close() { const c = this.c; this.c = null; this.ref = 0; this.anim = 0; this.upAt = 0; if (c) this._guard(() => c.close()); }
    get on() { return !!(this.ref && this.c && this.c.ready); }
    /** Still running up: the change waits for them. */
    rising(now) { return this.upAt > 0 && now - this.upAt < UP_MS; }

    /** They run up over the cluster now. */
    up() {
        return this._guard(() => {
            if (!this.on) return false;
            if (this.upAt) return true;
            this.upAt = Date.now();
            this._run([[0, 0, 0, 0, 0], [UP_MS, 1, 0, 0, 0]]);
            this.c.set(this.ref, { visible: true });
            return true;
        });
    }
    /** They slide apart: keys [[ms, how far 0..1], ...], the opening's own. */
    open(keys) { this._guard(() => { if (this.on && this.upAt) { this.opened = true; this._run(keys.map((k) => [k[0], 1, k[1], 0, 0])); } }); }
    /** Each tick of the change, for a service that won't run them (h: how far the opening is). */
    step(now, h) {
        if (!this.byHand || !this.on || !this.upAt) return;
        this._guard(() => this.c.uniform(this.ref, 'u_st', [Math.min(1, (now - this.upAt) / UP_MS), h, 0, 0], { type: 'vec4' }));
    }
    /** Gone, ready for the next. */
    off() {
        this._guard(() => {
            if (!this.upAt) return;
            this.upAt = 0;
            if (!this.on) return;
            this.c.set(this.ref, { visible: false });
            this.c.uniform(this.ref, 'u_st', [0, 0, 0, 0], { type: 'vec4' });
            if (this.anim) { this.c.stop(this.ref, this.anim); this.anim = 0; }
        });
    }
    _run(keys) {
        if (this.byHand) return;
        this.anim = this.c.animate(this.ref, { property: 'uniform', name: 'u_st', keys, interp: 'linear', anim: this.anim }) || 0;
    }
}

module.exports = { MStripes, FS, UP_MS, TRAVEL, SLOPE };
