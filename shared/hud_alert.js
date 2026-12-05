'use strict';
/**
 * hud_alert.js - a short alert on the HUD from an app that has no HUD theme of its own (Live View's "light changed").
 *
 * Its own connection to cluster-render (<app id>_hudalert) with one effect layer on the "hud" target: a green ring with an
 * upward arrow, pulsing for a few seconds, then hidden. Hidden it asks nothing of the HUD (no content: the slot is let go),
 * so it lives alongside a Custom HUD theme or BMW's own HUD. Drawn with shapes only (no fonts). The HUD is a projector:
 * black is nothing, so the layer is black around the sign. Where: inside the HUD's visible window (visible.js HUD_WINDOW
 * 120,100 560x280), top right, clear of BMW's own speed in the bottom left. Plain Node 8.
 */
const { ClusterRender } = require('./cluster_render_client');

const RECT = [500, 112, 150, 150];
// the small traffic light: a signal head at the right edge of the HUD's window (x 120..680, y 100..380), top right,
// clear of BMW's own speed (bottom left); hidden while the green alert shows (it sits beside it)
const LIGHT_RECT = [632, 108, 44, 118];
const LIGHT_FS = `precision mediump float;
varying vec2 v_uv;
uniform vec4 u_l;
float cv(float d) { return clamp(0.5 - d, 0.0, 1.0); }
float lamp(vec2 p, float cy, float on) {
    float r = length(p - vec2(22.0, cy));
    return max(cv(r - 13.0) * on, cv(abs(r - 13.0) - 0.8) * 0.18);    // lit, or a faint ring when off
}
void main() {
    vec2 p = v_uv * vec2(44.0, 118.0);            // y down: red at the top
    // the housing: a faint rounded outline (the HUD is a projector: black shows nothing)
    vec2 q = abs(p - vec2(22.0, 59.0)) - vec2(19.0, 56.0) + 8.0;
    float box = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 8.0;
    float edge = cv(abs(box) - 0.8) * 0.22;
    float r = lamp(p, 20.0, u_l.x), a = lamp(p, 59.0, u_l.y), g = lamp(p, 98.0, u_l.z);
    float glowR = exp(-max(length(p - vec2(22.0, 20.0)) - 13.0, 0.0) / 4.0) * u_l.x * 0.5;
    float glowA = exp(-max(length(p - vec2(22.0, 59.0)) - 13.0, 0.0) / 4.0) * u_l.y * 0.5;
    float glowG = exp(-max(length(p - vec2(22.0, 98.0)) - 13.0, 0.0) / 4.0) * u_l.z * 0.5;
    vec3 c = vec3(0.6) * edge
           + vec3(1.0, 0.16, 0.12) * max(r, glowR)
           + vec3(1.0, 0.62, 0.05) * max(a, glowA)
           + vec3(0.12, 1.0, 0.38) * max(g, glowG);
    gl_FragColor = vec4(c * u_l.w, 1.0);
}
`;
// the camera's colour (Live View: 0 red, 1 amber, 2 green, 3 red and amber) -> which lamps are lit
const LAMPS = { 0: [1, 0, 0], 1: [0, 1, 0], 2: [0, 0, 1], 3: [1, 1, 0] };
const FS = `precision mediump float;
varying vec2 v_uv;
uniform vec4 u_al;
float cv(float d) { return clamp(0.5 - d, 0.0, 1.0); }
void main() {
    vec2 p = (v_uv - 0.5) * 150.0;
    p.y = -p.y;                                   // y up
    float r = length(p);
    float a = u_al.x, pulse = u_al.y;
    vec3 g = vec3(0.15, 1.0, 0.35);
    // the ring, its glow growing with the pulse
    float ring = cv(abs(r - 58.0) - 5.0);
    float glow = exp(-abs(r - 58.0) / (6.0 + 10.0 * pulse)) * 0.5;
    // an upward arrow: a stem, and a head with its tip at the top
    float stem = cv(max(abs(p.x) - 7.0, abs(p.y + 12.0) - 22.0));
    float head = cv(max(8.0 - p.y, p.y - (40.0 - abs(p.x) * 32.0 / 28.0)));
    float m = max(max(ring, stem), head);
    vec3 c = g * (m + glow);
    gl_FragColor = vec4(c * a, 1.0);
}
`;

class HudAlert {
    constructor(opts) { this.o = opts; this.log = opts.log; this.c = null; this.ref = 0; this.lref = 0; this.lcol = null; this.lshown = false; this.until = 0; this.t = null; }
    start() {
        if (this.c) return;
        this.c = new ClusterRender(this.o.id + '_hudalert', this.o.socketPath || undefined);
        this.c.on('ready', () => { this.ref = 0; this.lref = 0; this.lshown = false; this._make(); if (this.lcol !== null) this.light(this.lcol); });
        this.c.connect();
    }
    stop() { clearInterval(this.t); this.t = null; if (this.c) { try { this.c.close(); } catch (e) { /* gone */ } } this.c = null; this.ref = 0; this.lref = 0; this.lshown = false; }
    _make() {
        if (!this.c || !this.c.ready || this.ref) return;
        this.ref = this.c.effect({ target: 'hud', klass: 'alert', z: 90, x: RECT[0], y: RECT[1], w: RECT[2], h: RECT[3], fs: FS, visible: 0 });
        if (!this.ref) { this.log.warn('hud alert: layer refused'); return; }
        this.c.uniform(this.ref, 'u_al', [0, 0, 0, 0], { type: 'vec4' });
    }
    _makeLight() {
        if (!this.c || !this.c.ready || this.lref) return;
        this.lref = this.c.effect({ target: 'hud', klass: 'alert', z: 89, x: LIGHT_RECT[0], y: LIGHT_RECT[1], w: LIGHT_RECT[2], h: LIGHT_RECT[3], fs: LIGHT_FS, visible: 0 });
        if (!this.lref) { this.log.warn('hud light: layer refused'); return; }
        this.c.uniform(this.lref, 'u_l', [0, 0, 0, 0], { type: 'vec4' });
    }
    /** The small traffic light: the camera's colour (0 red, 1 amber, 2 green, 3 red and amber), or null to hide it.
     *  Sends only when something changed (the camera repeats itself many times a second). */
    light(col) {
        const lamps = col === null || col === undefined ? null : LAMPS[col] || null;
        this.lcol = lamps ? col : null;
        if (!this.c) { if (!lamps) return; this.start(); }
        this._makeLight();
        if (!this.lref) return;
        const show = !!lamps && !this.t;                 // the green alert, while it pulses, stands for the light
        const key = show ? lamps.join('') : '';
        if (key === this._lkey) return;
        this._lkey = key;
        if (show) { this.c.uniform(this.lref, 'u_l', [lamps[0], lamps[1], lamps[2], 1], { type: 'vec4' }); if (!this.lshown) { this.c.set(this.lref, { visible: 1 }); this.lshown = true; } }
        else if (this.lshown) { this.c.uniform(this.lref, 'u_l', [0, 0, 0, 0], { type: 'vec4' }); this.c.set(this.lref, { visible: 0 }); this.lshown = false; }
    }
    /** Show it for ms (3 s by default), pulsing. */
    show(ms) {
        if (!this.c) this.start();
        this._make();
        if (!this.ref) return false;
        const t0 = Date.now();
        this.until = t0 + (ms || 3000);
        this.c.set(this.ref, { visible: 1 });
        clearInterval(this.t);
        if (this.lshown) { this.c.set(this.lref, { visible: 0 }); this.lshown = false; this._lkey = ''; }
        this.t = setInterval(() => {
            const now = Date.now();
            if (now >= this.until || !this.c || !this.ref) {
                clearInterval(this.t); this.t = null;
                if (this.c && this.ref) { this.c.uniform(this.ref, 'u_al', [0, 0, 0, 0], { type: 'vec4' }); this.c.set(this.ref, { visible: 0 }); }
                if (this.lcol !== null) this.light(this.lcol);   // the light back
                return;
            }
            const k = (now - t0) / 1000, fade = Math.min(1, (this.until - now) / 400, k / 0.15);
            this.c.uniform(this.ref, 'u_al', [Math.round(fade * 100) / 100, Math.round((0.5 + 0.5 * Math.sin(k * 9)) * 100) / 100, 0, 0], { type: 'vec4' });
        }, 66);
        return true;
    }
}

module.exports = { HudAlert, RECT, LIGHT_RECT, LAMPS };
