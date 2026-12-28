'use strict';
/**
 * m_stripes.js - BMW's M stripes over the change between BMW's clusters (the owner, Dec 28 2026: "we need to add the m stripe
 * animation when switching between oem clusters", and of the first one, whose stripes stood in the middle with the last cluster
 * still showing beside them: "the animation needs to be a cover while the next cluster loads so it looks smooth and complete").
 *
 * Two doors: on a pick each half of the three stripes (light blue, dark blue, red, slanting as BMW's) comes in from its side, black
 * behind it, until they meet in the middle and nothing of the cluster shows. The next one is made under them (its picture, its
 * page, Waze's map), a light running up the stripes meanwhile; then the doors slide apart again on the whole of it.
 *
 * One effect layer on a connection of its own (<app id>_mst), over everything of ours but the curtain, made while a BMW cluster
 * shows and kept hidden, so a pick has nothing to wait for. u_st: x how far the doors are open (1 gone .. 0 shut), z the light's
 * place (0..1). The service moves both on its own clock (animate); from here for one that won't. Plain Node 8. Never throws.
 */
const { ClusterRender } = require('./cluster_render_client');

const W = 1920, H = 660;                 // clear of BMW's bottom strip
const SHUT_MS = 420, OPEN_MS = 620;      // the doors shutting, opening
const GLINT_MS = 1100;                   // the light's run up the stripes
const TRAVEL = 1290;                     // px each door goes, measured along x: out of the panel at both sides
const SLOPE = 0.507;                     // px across for each px up, as BMW's
const KEYS = 10;                         // a move's steps as the service is told them (it runs between them)
const ease = (f) => (f < 0.5 ? 2 * f * f : 1 - Math.pow(-2 * f + 2, 2) / 2);
const FS = `precision highp float;
varying vec2 v_uv;
uniform vec4 u_st;
float band(float q, float a, float b) { return smoothstep(a - 1.0, a + 1.0, q) * smoothstep(b + 1.0, b - 1.0, q); }
void main() {
    vec2 p = v_uv * vec2(${W}.0, ${H}.0);
    float q = p.x - ${(W / 2).toFixed(1)} + ${SLOPE.toFixed(3)} * (p.y - ${(H / 2).toFixed(1)}), m = abs(q) - u_st.x * ${TRAVEL}.0;
    float a = u_st.x < 0.0005 ? 1.0 : smoothstep(-1.0, 1.0, m);
    if (a < 0.003) { gl_FragColor = vec4(0.0); return; }
    float x = q < 0.0 ? -m : m;                         // where it is with the two doors shut
    vec3 col = vec3(0.0);
    if (m < 152.0) {
        float gl = (1.0 - v_uv.y - (u_st.z * 1.7 - 0.35)) / 0.16;
        col = (vec3(0.06, 0.53, 1.0) * band(x, -150.0, -50.0) + vec3(0.10, 0.15, 0.46) * band(x, -50.0, 50.0) + vec3(0.86, 0.12, 0.24) * band(x, 50.0, 150.0))
            * (1.08 - 0.30 * abs(v_uv.y - 0.4) + 0.55 * exp(-gl * gl) * step(0.001, u_st.z));
    }
    gl_FragColor = vec4(min(col, vec3(1.0)), a);
}`;

class MStripes {
    /** o: id, socketPath, log, fs (the shader with BMW's own windows in it: hud.js bmwShader) */
    constructor(o) { this.o = o; this.log = o.log; this.c = null; this.ref = 0; this.anim = 0; this.t = null; this.byHand = false; this.bad = false; this.win = [0, 0, 1, 0]; this._idle(); }
    _idle() { this.phase = ''; this.at = 0; this.from = 1; this.to = 1; this.ms = 1; }
    _guard(f) { try { return f.call(this); } catch (e) { this.log.warn('m stripes: ' + (e && e.message || e)); return undefined; } }

    /** A BMW cluster shows (and the car is on): the layer is there, hidden; else the connection goes. */
    want(on) {
        this._guard(() => {
            if (!on || this.bad) { if (this.c) this.close(); return; }
            if (this.c) return;
            this.c = new ClusterRender(this.o.id + '_mst', this.o.socketPath);
            this.c.on('ready', () => this._guard(() => {
                if (this.ref) return;               // (after a reconnect the client makes it again itself)
                this.ref = this.c.effect({ target: 'panel', klass: 'overlay', z: 88, x: 0, y: 0, w: W, h: H, fs: this.o.fs || FS, visible: false, prewarm: true });
                if (!this.ref) return;
                this.c.uniform(this.ref, 'u_st', [1, 0, 0, 0], { type: 'vec4' });
                if (this.o.fs) this.c.uniform(this.ref, 'u_bw', this.win, { type: 'vec4' });
            }));
            this.c.on('disconnected', () => this._guard(() => this.off()));
            this.c.on('refused', (op, ref, reason) => this._guard(() => {
                if (op === 'animate') { if (!this.byHand) this.log.info('m stripes: the service won\'t run them (' + reason + '); moved from here'); this.byHand = true; return; }
                if (op !== 'layer') return;
                this.log.warn('m stripes: refused (' + reason + '): the clusters change without them');
                this.bad = true; this.off(); setImmediate(() => this.close());
            }));
            this.c.connect();
        });
    }
    close() { const c = this.c; clearInterval(this.t); this.t = null; this.c = null; this.ref = 0; this.anim = 0; this._idle(); if (c) this._guard(() => c.close()); }
    get on() { return !!(this.ref && this.c && this.c.ready); }
    /** BMW's own message and speed sign keep showing through the doors (hud.js _bmwWin). */
    windows(v) { this.win = [v[0], v[1], 1, 0]; this._guard(() => { if (this.on && this.o.fs) this.c.uniform(this.ref, 'u_bw', this.win, { type: 'vec4' }); }); }

    /** How far open they are now. */
    gap(now) { return this.from + (this.to - this.from) * ease(Math.min(1, Math.max(0, (now - this.at) / this.ms))); }
    /** Shut from where they are now; false: not to be had. */
    shut() {
        return this._guard(() => {
            if (!this.on) return false;
            if (this.phase === 'shut') return true;
            const now = Date.now(), g = this.phase ? this.gap(now) : 1;
            this._move('shut', g, 0, Math.max(120, Math.round(SHUT_MS * Math.sqrt(g))));
            this.c.set(this.ref, { visible: true });
            return true;
        }) === true;
    }
    /** Nothing of the cluster shows (and the renderer has drawn it so). */
    covered(now) { return this.phase === 'shut' && now - this.at >= this.ms + 50; }
    /** Apart again; done() once they are gone. */
    open(done) {
        this._guard(() => {
            if (!this.on || this.phase !== 'shut') { this.off(); if (done) done(); return; }
            this.done = done || null;
            this._move('open', this.gap(Date.now()), 1, OPEN_MS);
        });
    }
    /** Gone at once, ready for the next. */
    off() {
        this._guard(() => {
            const was = this.phase;
            clearInterval(this.t); this.t = null; this.done = null; this._idle();
            if (!was || !this.on) return;
            this.c.set(this.ref, { visible: false });
            if (this.anim) { this.c.stop(this.ref, this.anim); this.anim = 0; }
            this.c.uniform(this.ref, 'u_st', [1, 0, 0, 0], { type: 'vec4' });
        });
    }
    _move(phase, from, to, ms) {
        const r3 = (v) => Math.round(v * 1000) / 1000, keys = [];
        this.phase = phase; this.at = Date.now(); this.from = from; this.to = to; this.ms = ms; this.glint = 0;
        for (let i = 0; i <= KEYS; i++) keys.push([Math.round(i * ms / KEYS), r3(from + (to - from) * ease(i / KEYS)), 0, 0, 0]);
        this._run(keys);
        if (!this.t) this.t = setInterval(() => this._guard(() => this._tick()), 33);
    }
    _tick() {
        const now = Date.now(), over = now - this.at - this.ms;
        if (this.phase === 'open' && over >= 60) { const d = this.done; this.off(); if (d) d(); return; }       // (a little over: the service began a moment later)
        // shut, waiting: the light runs up the stripes, again and again
        const n = this.phase === 'shut' && over > 60 ? 1 + Math.floor((over - 60) / GLINT_MS) : 0;
        if (this.byHand) { if (this.on) this.c.uniform(this.ref, 'u_st', [this.gap(now), 0, n ? ((over - 60) % GLINT_MS) / GLINT_MS : 0, 0], { type: 'vec4' }); return; }
        if (n && n !== this.glint && this.on) { this.glint = n; this._run([[0, 0, 0, 0, 0], [GLINT_MS - 40, 0, 0, 1, 0]]); }
    }
    _run(keys) {
        if (this.byHand || !this.on) return;
        this.anim = this.c.animate(this.ref, { property: 'uniform', name: 'u_st', keys, interp: 'linear', anim: this.anim }) || 0;
    }
}

module.exports = { MStripes, FS, SHUT_MS, OPEN_MS, TRAVEL, SLOPE };
