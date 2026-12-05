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
    constructor(opts) { this.o = opts; this.log = opts.log; this.c = null; this.ref = 0; this.until = 0; this.t = null; }
    start() {
        if (this.c) return;
        this.c = new ClusterRender(this.o.id + '_hudalert', this.o.socketPath || undefined);
        this.c.on('ready', () => { this.ref = 0; this._make(); });
        this.c.connect();
    }
    stop() { clearInterval(this.t); this.t = null; if (this.c) { try { this.c.close(); } catch (e) { /* gone */ } } this.c = null; this.ref = 0; }
    _make() {
        if (!this.c || !this.c.ready || this.ref) return;
        this.ref = this.c.effect({ target: 'hud', klass: 'alert', z: 90, x: RECT[0], y: RECT[1], w: RECT[2], h: RECT[3], fs: FS, visible: 0 });
        if (!this.ref) { this.log.warn('hud alert: layer refused'); return; }
        this.c.uniform(this.ref, 'u_al', [0, 0, 0, 0], { type: 'vec4' });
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
        this.t = setInterval(() => {
            const now = Date.now();
            if (now >= this.until || !this.c || !this.ref) {
                clearInterval(this.t); this.t = null;
                if (this.c && this.ref) { this.c.uniform(this.ref, 'u_al', [0, 0, 0, 0], { type: 'vec4' }); this.c.set(this.ref, { visible: 0 }); }
                return;
            }
            const k = (now - t0) / 1000, fade = Math.min(1, (this.until - now) / 400, k / 0.15);
            this.c.uniform(this.ref, 'u_al', [Math.round(fade * 100) / 100, Math.round((0.5 + 0.5 * Math.sin(k * 9)) * 100) / 100, 0, 0], { type: 'vec4' });
        }, 66);
        return true;
    }
}

module.exports = { HudAlert, RECT };
