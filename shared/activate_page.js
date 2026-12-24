'use strict';
/**
 * The activation screen (ANIMOTION): shown on the centre screen in place of the app's page until the car has a licence
 * (licence.js). A code box (ANIM-XXXX-XXXX), a keypad of the code's 32 letters and digits, Activate, the car's status
 * (VIN read, online), and a QR code to get a code. Same retro look as page.js.
 *
 *   const gate = new ActivatePage(ctx, licence, () => openTheApp());
 *   gate.start();                 // its own loop on screen MAIN
 *   gate.main = page;             // after activation: the app's page, drawn through this loop (page cfg.host = gate)
 *
 * Plain Node 8 (the car's 8.16.2).
 */
const G = require('./kit/gauges');
const qr = require('./qr');
const { ALPHABET } = require('./licence');

const W = 1600, H = 520;
const C = { bg: '#0d0820', glow: '#2a1050', text: '#f4eeff', dim: '#a596cc', gold: '#ffcc33', pink: '#ff3fa4', pinkHi: '#ff7ac4',
    cell: '#1a1233', cell2: '#2a1f4d', line: '#3b2f66', live: '#39ff88', warn: '#e0a340' };
const KEY = { x: 640, y: 64, w: 104, h: 58, gap: 10, cols: 8 };

class ActivatePage {
    constructor(ctx, licence, onActivated) {
        this.ctx = ctx; this.lic = licence; this.onActivated = onActivated;
        this.typed = '';           // up to 8 characters, without ANIM- and dashes
        this.main = null;
        this.loop = null;
        this.qrM = null;
    }
    start() {
        this.loop = this.ctx.loop('MAIN', 10, () => this.render());
        this.ctx.onLayout(() => this.kick());
        this.lic.onChange(() => this.kick());
        this.render();
    }
    kick() { if (this.loop && this.loop.kick) this.loop.kick(); }

    press(ch) {
        if (this.lic.busy) return;
        if (ch === 'DEL') this.typed = this.typed.slice(0, -1);
        else if (ch === 'CLR') this.typed = '';
        else if (this.typed.length < 8) this.typed += ch;
        this.lic.why = '';
        this.kick();
    }
    go() {
        if (this.lic.busy) return;
        this.lic.activate(this.typed, (err) => {
            if (!err && this.onActivated) { try { this.onActivated(); } catch (e) { this.ctx.log.error('after activation: ' + (e && e.stack || e)); } }
            this.kick();
        });
        this.kick();
    }

    render() {
        if (this.main) return this.main.render();
        const cv = this.ctx.canvas(W, H);
        const bottom = G.pageBottom(cv);
        cv.clear(C.bg);
        cv.gradientRect(0, 0, W, bottom + 8, [[0, C.glow], [0.45, C.bg], [1, C.bg]]);
        for (let sy = 0; sy < bottom + 8; sy += 6) cv.fillRect(0, sy, W, 2, '#ffffff05');
        const t = Object.assign({}, this.ctx.theme(), { bg: C.bg, accent: C.pink, sel: C.pink, selText: '#ffffff', dim: C.dim });
        G.frame(cv, t, [], -1, [{ text: this.lic.off ? 'CODE SWITCHED OFF' : 'NOT ACTIVATED', color: C.warn }]);
        this.left(cv, bottom);
        this.keypad(cv, bottom);
        return this.ctx.ui.image('MAIN_GFX', cv);
    }

    left(cv, bottom) {
        const x = 40, lic = this.lic;
        cv.text('ACTIVATE ANIMOTION', x, 92, 15, C.gold, { font: 'bold', literal: true, spacing: 1.5 });
        cv.text('Type your activation code', x, 128, 26, C.text, { font: 'bold', literal: true });
        // the code box: ANIM- then two groups of four
        const bx = x, by = 148, bw = 560, bh = 70;
        cv.roundRect(bx, by, bw, bh, 16, C.cell);
        const t = this.typed, slot = (i) => (i < t.length ? t[i] : '_');
        const shown = 'ANIM-' + [0, 1, 2, 3].map(slot).join('') + '-' + [4, 5, 6, 7].map(slot).join('');
        cv.text(shown, bx + bw / 2, by + 48, 40, t.length === 8 ? C.live : C.text, { align: 'center', font: 'bold', literal: true, spacing: 3 });
        // what is going on
        const st = lic.busy ? [lic.why || 'Activating...', C.pinkHi] : lic.why ? [lic.why, C.warn]
            : !lic.vin ? ['Reading the car\'s VIN...', C.dim] : t.length === 8 ? ['Press Activate', C.live] : ['One code works on one car', C.dim];
        cv.text(st[0], x, by + bh + 36, 18, st[1], { literal: true });
        cv.text(lic.vin ? 'Car: ' + lic.vin.slice(0, 3) + '...' + lic.vin.slice(-6) : 'Car: reading...', x, by + bh + 66, 15, C.dim, { literal: true });
        // where to get a code
        const url = lic.shopUrl();
        if (url) {
            if (!this.qrM || this.qrM.url !== url) { try { this.qrM = { url, m: qr.encode(url) }; this.qrM.runs = qr.runs(this.qrM.m); } catch (e) { this.qrM = { url, m: null }; } }
            const side = Math.max(90, Math.min(130, bottom - (by + bh + 92))), qy = bottom - side - 6;
            cv.roundRect(x, qy, side, side, 12, '#ffffff');
            const m = this.qrM.m;
            if (m) { const s = (side - 16) / m.size; this.qrM.runs.forEach(([qx, qyy, n]) => cv.fillRect(x + 8 + qx * s, qy + 8 + qyy * s, n * s + 0.6, s + 0.6, '#000000')); }
            cv.text('No code yet, or lost it?', x + side + 20, qy + side / 2 - 6, 17, C.text, { font: 'bold', literal: true });
            cv.text('Scan with your phone. Needs internet: Store, Settings, Wi-Fi.', x + side + 20, qy + side / 2 + 20, 14, C.dim, { literal: true });
        }
    }

    keypad(cv, bottom) {
        const K = KEY, keys = ALPHABET.split('');
        keys.forEach((ch, i) => {
            const c = i % K.cols, r = Math.floor(i / K.cols);
            const x = K.x + c * (K.w + K.gap), y = K.y + r * (K.h + K.gap);
            cv.roundRect(x, y, K.w, K.h, 12, C.cell2);
            cv.text(ch, x + K.w / 2, y + 39, 28, C.text, { align: 'center', font: 'bold', literal: true });
            cv.target(x, y, K.w, K.h, () => this.press(ch), 'key:' + ch, 12);
        });
        const y = K.y + 4 * (K.h + K.gap), full = K.cols * (K.w + K.gap) - K.gap, h = Math.min(K.h + 6, bottom - y - 6);
        const small = 2 * K.w + K.gap;
        const btn = (x, w, text, color, fg, id, fn) => {
            cv.roundRect(x, y, w, h, h / 2, color);
            cv.text(text, x + w / 2, y + h / 2 + 8, 22, fg, { align: 'center', font: 'bold', literal: true });
            cv.target(x, y, w, h, fn, id, h / 2);
        };
        btn(K.x, small, 'Delete', C.cell, C.text, 'key:del', () => this.press('DEL'));
        btn(K.x + small + K.gap, small, 'Clear', C.cell, C.dim, 'key:clr', () => this.press('CLR'));
        const ready = this.typed.length === 8 && !this.lic.busy;
        btn(K.x + 2 * (small + K.gap), full - 2 * (small + K.gap), this.lic.busy ? 'Activating...' : 'Activate', ready ? C.pink : '#ffffff14', ready ? '#ffffff' : C.dim, 'activate', () => { if (ready) this.go(); });
    }
}

module.exports = ActivatePage;
