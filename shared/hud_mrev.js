'use strict';
/**
 * hud_mrev.js - BMW's own HUD in Sport Plus: an M style rev counter of ours over it (the owner, Dec 18 2026: "in bmw own
 * hud for sports + can we add a rev counter same style as oem", with a photo of BMW's M HUD: its curved tachometer bar).
 *
 * As BMW's M HUD draws it: a bar of cells rising from 0 at the bottom left, bending, and running flat to the top of the
 * scale, the even thousands numbered under it. Lit cells cream, the cells past the redline red, all of it flashing at the
 * shift point (redline - shiftBefore). Right of BMW's own speed, limit sign and Sport rev band (visible.js HUD_BMW: x
 * 120..350), inside the part of the HUD the driver sees (HUD_WINDOW 120..680 x 100..380), so nothing of BMW's is covered.
 *
 * Its own connection on the HUD target (<app id>_mrev): one effect layer (the bar, driven by uniforms: nothing repainted
 * as the revs move) and one image layer (the numbers, drawn once).
 *
 * Waze's map on BMW's own HUD (1.9.108, the owner: "put the waze in a window on the hud right now its overlapping our rev
 * counter"): hud.js asks Maps on cluster for its map in a window right of BMW's own items (WIN, 40 % of the HUD's width),
 * under the rev counter, which moves up by WIN_LIFT; this draws the window's frame (a third layer, the counter's cream).
 * Plain Node 8 (the car's 8.16.2).
 */
const { ClusterRender } = require('./cluster_render_client');
const textRaster = require('./hud_text');

// the layer on the 800 x 480 HUD target, and the bar's centre line in it: from 0 (bottom left) up to the bend, then flat
const X = 360, Y = 150, W = 320, H = 130;
const P0 = [26, 96], P1 = [86, 34], P2 = [306, 34];
const BAR_W = 16, CELLS = 32, MAX_RPM = 8000;
// Waze's map window on BMW's own HUD: 40 % of the HUD's width (Waze's 1088 x 480 shape: 320 x 141), right of BMW's items;
// under the rev counter in Sport Plus (the counter WIN_LIFT px higher), else higher up. FRAME px of frame round it.
const WIN = { pct: 40, x: 360, w: 320, h: 141, yRev: 239, yAlone: 170 }, WIN_LIFT = 54, FRAME = 4;
const FRAME_FS = `precision highp float;
varying vec2 v_uv;
uniform vec2 u_size;
void main() {
    vec2 p = v_uv * u_size, h = u_size * 0.5;
    vec2 q = abs(p - h) - (h - vec2(12.0));
    float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 12.0;      // < 0 inside the rounded box
    float a = clamp(1.0 - abs(d + 1.5), 0.0, 1.0);
    gl_FragColor = vec4(0.97, 0.95, 0.84, a * 0.9);
}
`;
/** The window's rect on the HUD: under the rev counter (rev) or higher up. */
function winRect(rev) { return { x: WIN.x, y: rev ? WIN.yRev : WIN.yAlone, w: WIN.w, h: WIN.h, pct: WIN.pct }; }
const TICK_MS = 33;

const FS = `precision highp float;
varying vec2 v_uv;
uniform float u_rpm;     // 0..1 of the scale
uniform float u_red;     // where the red cells start, 0..1
uniform float u_flash;   // 1: the shift point (all lit cells flash)
const vec2 S = vec2(${W.toFixed(1)}, ${H.toFixed(1)});
const vec2 A = vec2(${P0[0].toFixed(1)}, ${P0[1].toFixed(1)});
const vec2 B = vec2(${P1[0].toFixed(1)}, ${P1[1].toFixed(1)});
const vec2 C = vec2(${P2[0].toFixed(1)}, ${P2[1].toFixed(1)});
// distance to segment a-b and how far along it (0..1)
vec2 seg(vec2 p, vec2 a, vec2 b) {
    vec2 pa = p - a, ba = b - a;
    float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
    return vec2(length(pa - ba * h), h);
}
void main() {
    vec2 p = v_uv * S;
    float l1 = length(B - A), l2 = length(C - B), L = l1 + l2;
    vec2 s1 = seg(p, A, B), s2 = seg(p, B, C);
    float d = min(s1.x, s2.x);
    float t = s1.x < s2.x ? s1.y * l1 / L : (l1 + s2.y * l2) / L;     // how far along the scale, 0..1
    float hw = ${(BAR_W / 2).toFixed(1)};
    float inside = clamp(hw + 0.5 - d, 0.0, 1.0);
    // cells: a gap between each, its sides square across the bar
    float c = t * ${CELLS.toFixed(1)}, f = fract(c), cell = floor(c);
    float gap = clamp((f - 0.10) * 40.0, 0.0, 1.0) * clamp((0.96 - f) * 40.0, 0.0, 1.0);
    float lit = step(cell + 0.5, u_rpm * ${CELLS.toFixed(1)});
    float red = step(u_red * ${CELLS.toFixed(1)}, cell + 0.01);
    vec3 cream = vec3(0.97, 0.95, 0.84), hot = vec3(0.92, 0.16, 0.12), dim = vec3(0.62, 0.62, 0.56);
    vec3 col = red > 0.5 ? hot : cream;
    float a = lit > 0.5 ? mix(1.0, 0.25, u_flash) : (red > 0.5 ? 0.45 : 0.22);
    vec3 rgb = lit > 0.5 ? col : (red > 0.5 ? hot : dim);
    // a thin outline along the bar's edges (BMW's cells sit in a frame)
    float edge = clamp(1.5 - abs(d - hw), 0.0, 1.0) * 0.55;
    float alpha = max(inside * gap * a, edge * step(d, hw + 1.0));
    gl_FragColor = vec4(mix(dim, rgb, step(edge, inside * gap * a)), alpha);
}
`;

/** The numbers under the bar: 0 under its start, then 2, 4, 6, 8 under the flat part (straight RGBA). */
function labels(font) {
    const buf = Buffer.alloc(W * H * 4, 0);
    const l1 = Math.hypot(P1[0] - P0[0], P1[1] - P0[1]), l2 = P2[0] - P1[0], L = l1 + l2;
    [0, 2, 4, 6, 8].forEach((n) => {
        const t = n / (MAX_RPM / 1000), s = t * L;
        let x, y;
        if (n === 0) { x = P0[0] - 14; y = P0[1] + 12; }      // under the bar's start, left (BMW's)
        else if (s <= l1) {
            // on the rising part: out to the bar's lower right side, square to it
            const ux = (P1[0] - P0[0]) / l1, uy = (P1[1] - P0[1]) / l1, cell = textRaster.loadFont(font).metrics.cellHeight;
            x = P0[0] + ux * s - uy * 24; y = P0[1] + uy * s + ux * 24 - cell / 2;
        } else { x = P1[0] + (s - l1); y = P1[1] + 16; }
        const str = String(n), tw = Math.ceil(textRaster.measure(str, font, 0));
        const m = textRaster.mask(W, H, str, { font, align: 'left', x: Math.round(x - tw / 2), offsetY: Math.round(y), spacing: 0 });
        for (let i = 0; i < m.length; i++) {
            if (!m[i]) continue;
            buf[i * 4] = 246; buf[i * 4 + 1] = 242; buf[i * 4 + 2] = 220; buf[i * 4 + 3] = m[i];
        }
    });
    return buf;
}

class HudMRev {
    /** opts: { id, socketPath, log, wanted () => { rev: bool, win: rect or null }, values () => { rpm, redline, shiftBefore }, font } */
    constructor(opts) {
        this.o = opts;
        this.log = opts.log;
        this.c = null;
        this.bar = 0;
        this.num = 0;
        this.frame = 0;
        this.last = '';
        this.lay = '';
        this.t = null;
    }
    start() { if (!this.t) this.t = setInterval(() => this._guard(() => this.tick()), TICK_MS); }
    stop() { clearInterval(this.t); this.t = null; this._off(); }
    _guard(f) { try { f(); } catch (e) { this.log.warn('hud rev counter: ' + (e && e.message)); } }
    info() { const w = this.c ? this.o.wanted() : null; return !w ? '' : [w.rev ? 'M rev counter on (Sport Plus)' : '', w.win ? 'Waze in a window' : ''].filter(Boolean).join(', '); }
    /** The rev counter is drawn now. */
    active() { return !!this.c; }
    tick() {
        const want = this.o.wanted() || {};
        if (!want.rev && !want.win) { this._off(); return; }
        if (!this.c) {
            this.c = new ClusterRender(this.o.id + '_mrev', this.o.socketPath);
            this.c.on('ready', () => { this.bar = 0; this.num = 0; this.frame = 0; });
            this.c.on('disconnected', () => { this.bar = 0; this.num = 0; this.frame = 0; });
            this.c.connect();
            this.log.info('hud rev counter: on (BMW\'s own HUD' + (want.rev ? ', Sport Plus' : '') + (want.win ? ', Waze in a window' : '') + ')');
            return;
        }
        if (!this.c.ready) return;
        if (!this.bar) {
            this.bar = this.c.effect({ target: 'hud', klass: 'overlay', z: 40, x: X, y: Y, w: W, h: H, fs: FS, visible: false });
            this.num = this.c.image({ target: 'hud', klass: 'overlay', z: 41, x: X, y: Y, w: W, h: H, iw: W, ih: H, visible: false });
            const r = winRect(true);
            this.frame = this.c.effect({ target: 'hud', klass: 'overlay', z: 42, x: r.x - FRAME, y: r.y - FRAME, w: r.w + 2 * FRAME, h: r.h + 2 * FRAME, fs: FRAME_FS, visible: false });
            if (!this.bar) { this.log.warn('hud rev counter: layer refused'); return; }
            if (this.num) this.c.pixels(this.num, null, labels(this.o.font || 'mid'));
            this.last = ''; this.lay = '';
        }
        // what shows where: the counter (up WIN_LIFT under a window), the window's frame
        const lay = (want.rev ? 'r' : '') + (want.win ? want.win.x + ',' + want.win.y + ',' + want.win.w + ',' + want.win.h : '');
        if (lay !== this.lay) {
            this.lay = lay;
            const y = want.win ? Y - WIN_LIFT : Y;
            this.c.set(this.bar, { visible: !!want.rev, y });
            if (this.num) this.c.set(this.num, { visible: !!want.rev, y });
            if (this.frame) {
                if (want.win) {
                    const r = want.win;
                    this.c.set(this.frame, { visible: true, x: r.x - FRAME, y: r.y - FRAME, w: r.w + 2 * FRAME, h: r.h + 2 * FRAME });
                    this.c.uniform(this.frame, 'u_size', [r.w + 2 * FRAME, r.h + 2 * FRAME]);
                } else this.c.set(this.frame, { visible: false });
            }
            this.log.info('hud rev counter: ' + (want.rev ? 'the counter' + (want.win ? ' over ' : '') : '') + (want.win ? 'Waze\'s map in a window at ' + want.win.x + ',' + want.win.y + ' ' + want.win.w + 'x' + want.win.h : ''));
        }
        if (!want.rev) return;
        const v = this.o.values(), rpm = Number(v.rpm) || 0, red = Number(v.redline) || 7000, before = Number(v.shiftBefore) || 0;
        const r = Math.max(0, Math.min(1, rpm / MAX_RPM)), rr = Math.max(0, Math.min(1, red / MAX_RPM));
        const flash = rpm >= red - before && rpm > 1000 ? (Math.floor(Date.now() / 90) % 2) : 0;
        const key = Math.round(r * 400) + '|' + Math.round(rr * 400) + '|' + flash;
        if (key === this.last) return;
        this.last = key;
        this.c.uniform(this.bar, 'u_rpm', [r]);
        this.c.uniform(this.bar, 'u_red', [rr]);
        this.c.uniform(this.bar, 'u_flash', [flash]);
    }
    _off() {
        if (this.c) { try { this.c.close(); } catch (e) { /* gone */ } this.log.info('hud rev counter: off'); }
        this.c = null; this.bar = 0; this.num = 0; this.frame = 0; this.last = ''; this.lay = '';
    }
}

module.exports = { HudMRev, FS, labels, winRect, X, Y, W, H, WIN };
