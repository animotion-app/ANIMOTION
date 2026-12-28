'use strict';
/**
 * oem_menu.js - our right-hand menu on BMW's own cluster while BMW colour is on (the owner, Dec 18 2026).
 *
 * Any layer of ours on the cluster makes BMW take its own right-hand menu off screen (the media widget, slot 0x200), so
 * with BMW colour on (oem_tint.js) that menu was gone. This puts one of ours in its place (oem_menu_paint.js: BMW's own
 * pages, in BMW's places): a short press of the BC button steps to the next page (hud.js _bc), as BMW's own does; the
 * page is kept (oem_menu.json in the data folder). Without the colour BMW's own menu and BC are left alone.
 *
 * Two image layers on a connection of its own (<app id>_menu): the page (repainted only when what it shows changes, and
 * only the rows and columns that changed are sent), and the g-meter's dot, moved rather than repainted.
 * Also M Hybrid's right-hand menu (Dec 25 2026), with its hybrid pages on a plug-in hybrid (opts.pages), and M Sport's centre
 * plate (Dec 26 2026: Waze and the pages in turn, BC stepping them; opts.at places it; page 'waze' draws nothing).
 * Plain Node 8 (the car's 8.16.2).
 */
const fs = require('fs');
const path = require('path');
const { ClusterRender } = require('./cluster_render_client');
const P = require('./oem_menu_paint');

const TICK_MS = 100;

class OemMenu {
    /** opts: { id, socketPath, log, dataDir, wanted () => bool, state () => paint state, aside () => hide for now, opened (page) => a page BC stepped to, g () => [x, y] drawn g or null,
     *  at () => [x, y] where the page goes on the panel (M Sport: its centre plate), else BMW's right-hand menu's place } */
    constructor(opts) {
        this.o = opts;
        this.log = opts.log;
        this.c = null;
        this.img = 0;
        this.dotRef = 0;
        this.hid = false;
        this.prev = null;
        this.key = '';
        this.dotAt = '';
        this.t = null;
        this.file = path.join(opts.dataDir || '.', 'oem_menu.json');
        this.page = 'media';
        this.pages0 = P.PAGES.concat(P.HYBRID_PAGES.filter((k) => P.PAGES.indexOf(k) < 0), ['waze', 'speedo']);
        try { const p = JSON.parse(fs.readFileSync(this.file, 'utf8')).page; if (this.pages0.indexOf(p) >= 0) this.page = p; } catch (e) { /* first run */ }
    }
    start() { if (!this.t) this.t = setInterval(() => this._guard(() => this.tick()), TICK_MS); this.tick(); }
    stop() { clearInterval(this.t); this.t = null; this._off(); }
    _guard(f) { try { f(); } catch (e) { this.log.warn('bmw menu: ' + (e && e.message)); } }
    /** The menu is on the cluster (BC steps its pages). */
    active() { return !!this.c && !this.hid; }
    info() { return this.c ? 'right-hand menu: ' + this.page : ''; }
    /** BC: the next page. */
    /** The pages BC steps through now: M Hybrid's on a plug-in hybrid, else BMW's own (opts.pages). */
    pages() { const l = this.o.pages && this.o.pages(); return Array.isArray(l) && l.length ? l : P.PAGES; }
    next() {
        const L = this.pages();
        this.page = L[(L.indexOf(this.page) + 1) % L.length];
        this.away = '';
        this.log.info('bmw menu: page ' + this.page);
        if (this.o.opened) this.o.opened(this.page);
        try { fs.writeFileSync(this.file, JSON.stringify({ page: this.page })); } catch (e) { this.log.warn('bmw menu: page not kept: ' + e.message); }
        this.key = '';
        this.tick();
    }
    /** The change between BMW's clusters (hud.js _reveal...): how far from the panel's middle the page's middle is, and the
     *  page gone as the opening passes it; the next tick after the change puts it in its new place. */
    fromMiddle() { return this.img ? Math.abs(this.ax + P.W / 2 - 960) : 0; }
    veil() { if (this.img && !this.veiled) { this.veiled = true; this.c.set(this.img, { visible: false }); if (this.dotRef) this.c.set(this.dotRef, { visible: false }); this.dotAt = ''; } }
    tick() {
        const held = !!(this.o.hold && this.o.hold());
        if (held && this.c) return;
        if (!this.o.wanted()) { this._off(); return; }
        if (!this.c) {
            this.c = new ClusterRender(this.o.id + '_menu', this.o.socketPath);
            // after a reconnect the client makes both layers again itself, with their pixels: making them again here too left
            // a copy frozen on the page it showed (1.9.110: the owner's photo, Dec 19 13:04, the gear page under the g page)
            this.c.on('ready', () => this.tick());
            this.c.connect();
            this.log.info('bmw menu: on (page ' + this.page + ')');
            return;
        }
        if (!this.c.ready) return;
        const at = (this.o.at && this.o.at()) || [P.PANEL_X, P.PANEL_Y];
        // another place (another theme): moved there, hidden until its page is painted for it
        if (this.img && (at[0] !== this.ax || at[1] !== this.ay)) {
            if (!this.veiled) this.veil();
            this.ax = at[0]; this.ay = at[1]; this.key = ''; this.dotAt = '';
            this.c.set(this.img, { x: at[0], y: at[1] });
        }
        if (!this.img) {
            this.ax = at[0]; this.ay = at[1];
            this.img = this.c.image({ target: 'panel', klass: 'overlay', z: 60, x: at[0], y: at[1], w: P.W, h: P.H, iw: P.W, ih: P.H });
            this.dotRef = this.c.image({ target: 'panel', klass: 'overlay', z: 61, x: at[0], y: at[1], w: P.G.dot, h: P.G.dot, iw: P.G.dot, ih: P.G.dot, visible: false });
            if (!this.img) { this.log.warn('bmw menu: layer refused'); return; }
            if (this.dotRef) this.c.pixels(this.dotRef, null, P.dot());
            this.prev = null; this.key = ''; this.dotAt = ''; this.hid = false;
        }
        // aside for BMW's own list (oem_aside.js): hidden, not taken down; BC is BMW's own meanwhile (active())
        const hide = !!(this.o.aside && this.o.aside());
        if (hide !== this.hid) { this.hid = hide; this.dotAt = ''; this.c.set(this.img, { visible: !hide }); if (hide && this.dotRef) this.c.set(this.dotRef, { visible: false }); }
        if (hide) return;
        const L = this.pages();
        // a page the other list has: its first here, and back to it with a list that has it, unless BC has stepped on (the owner's
        // log, Dec 28 2026: Waze in ID8, M Hybrid, then ID8 again: on its music page, seven presses from Waze)
        if (this.away && L.indexOf(this.away) >= 0) { this.page = this.away; this.away = ''; }
        if (L.indexOf(this.page) < 0) { this.away = this.page; this.page = L[0]; }
        const st = this.o.state();
        const key = this.page + '|' + JSON.stringify(st);
        if (key !== this.key) {
            this.key = key;
            this._send(P.paint(this.page, st));
        }
        if (this.veiled) { this.veiled = false; this.c.set(this.img, { visible: true }); }
        this._dot();
    }
    /** The page's pixels: only the box round what changed since the last (all of it the first time). */
    _send(buf) {
        const prev = this.prev;
        this.prev = buf;
        if (!prev) { this.c.pixels(this.img, null, buf); return; }
        let x0 = P.W, y0 = P.H, x1 = -1, y1 = -1;
        for (let y = 0; y < P.H; y++) {
            const row = y * P.W * 4;
            if (buf.compare(prev, row, row + P.W * 4, row, row + P.W * 4) === 0) continue;
            if (y < y0) y0 = y;
            y1 = y;
            for (let x = 0; x < P.W; x++) {
                const i = row + x * 4;
                if (buf[i] !== prev[i] || buf[i + 1] !== prev[i + 1] || buf[i + 2] !== prev[i + 2] || buf[i + 3] !== prev[i + 3]) {
                    if (x < x0) x0 = x;
                    if (x > x1) x1 = x;
                }
            }
        }
        if (y1 < 0) return;
        const w = x1 - x0 + 1, h = y1 - y0 + 1, px = Buffer.alloc(w * h * 4);
        for (let y = 0; y < h; y++) buf.copy(px, y * w * 4, ((y0 + y) * P.W + x0) * 4, ((y0 + y) * P.W + x1 + 1) * 4);
        this.c.pixels(this.img, [{ x: x0, y: y0, w, h }], px);
    }
    /** The g-meter's dot: shown on the g page, moved with the g (to the 1.2 g ring at most). */
    _dot() {
        if (!this.dotRef) return;
        const g = this.page === 'g' ? this.o.g() : null;
        let at = 'hidden', x = 0, y = 0;
        if (g) {
            let gx = g[0], gy = g[1];
            const n = Math.hypot(gx, gy);
            if (n > 1.25) { gx *= 1.25 / n; gy *= 1.25 / n; }
            x = Math.round(this.ax + P.G.cx + gx * P.G.pxPerG - P.G.dot / 2);
            y = Math.round(this.ay + P.G.cy + gy * P.G.pxPerG - P.G.dot / 2);
            at = x + ',' + y;
        }
        if (at === this.dotAt) return;
        this.dotAt = at;
        this.c.set(this.dotRef, g ? { visible: true, x, y } : { visible: false });
    }
    _off() {
        if (this.c) { try { this.c.close(); } catch (e) { /* gone */ } this.log.info('bmw menu: off'); }
        this.c = null; this.img = 0; this.dotRef = 0; this.prev = null; this.key = ''; this.dotAt = ''; this.hid = false; this.veiled = false;
    }
}

module.exports = { OemMenu };
