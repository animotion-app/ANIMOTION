'use strict';
/**
 * admin.js - ANIMOTION Arcade's admin unlock, for testing on the arcade branch (the owner, Dec 13 2026): a six-digit
 * admin code opens the Arcade. Since 0.6.0 it is the only way in: the app opens on this number pad (render with
 * { gate: true }) until the code is entered.
 * The code is kept only as a SHA-256 hash here (the repo is public), the unlock is kept in data/admin.json until the
 * app's data is cleared, and five wrong tries lock the pad for a minute.
 * NOT FOR RELEASE: take this file and its use in main.js out before the Arcade goes to own-pack.
 * Plain Node 8.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const A = require('./art');

const HASH = '88e5d8d5a94b398d85b39b1e7c52668bf2facb51c9a126132a3bce6386e93269';
const LEN = 6, TRIES = 5, LOCK_MS = 60000;
const PILL = [1416, 0, 150, 40];        // y set from the page's bottom

class Admin {
    constructor(ctx) {
        this.ctx = ctx; this.file = path.join(ctx.dataDir, 'admin.json');
        this.open = false; this.typed = ''; this.msg = ''; this.wrong = 0; this.lockedTo = 0;
        this.unlocked = false;
        try { this.unlocked = JSON.parse(fs.readFileSync(this.file, 'utf8')).admin === true; } catch (e) { /* not unlocked */ }
    }

    /** The "Admin" pill, drawn over the activation screen. */
    pill(cv, bottom) {
        const [x, , w, h] = PILL, y = bottom - h - 14;
        cv.roundRect(x, y, w, h, h / 2, '#1a1236');
        cv.strokeRoundRect(x, y, w, h, h / 2, 1.5, '#3a2a6e');
        cv.text('Admin', x + w / 2, y + 27, 18, '#a99bd6', A.T({ align: 'center' }));
        cv.target(x, y, w, h, () => { this.open = true; this.typed = ''; this.msg = ''; }, 'admin:open', h / 2);
    }

    press(k, onUnlock) {
        const now = Date.now();
        if (now < this.lockedTo) { this.msg = 'Too many tries: wait ' + Math.ceil((this.lockedTo - now) / 1000) + ' s'; return; }
        if (k === 'DEL') { this.typed = this.typed.slice(0, -1); this.msg = ''; return; }
        if (k === 'OK') {
            const h = crypto.createHash('sha256').update('animotion-arcade-admin:' + this.typed).digest('hex');
            if (this.typed.length === LEN && h === HASH) {
                this.unlocked = true; this.open = false; this.wrong = 0;
                try { fs.writeFileSync(this.file, JSON.stringify({ admin: true, at: new Date().toISOString() })); } catch (e) { /* kept for this run */ }
                this.ctx.log.info('arcade: admin unlock (testing)');
                onUnlock();
                return;
            }
            this.typed = '';
            if (++this.wrong >= TRIES) { this.wrong = 0; this.lockedTo = now + LOCK_MS; this.msg = 'Too many tries: wait a minute'; }
            else this.msg = 'Wrong admin code';
            this.ctx.log.info('arcade: wrong admin code');
            return;
        }
        if (this.typed.length < LEN) { this.typed += k; this.msg = ''; }
    }

    /** The number pad, in place of the activation screen while open. */
    render(onUnlock, o) {
        const gate = !!(o && o.gate);
        const ctx = this.ctx, cv = ctx.canvas(1600, 520);
        const G = require('./kit/gauges');
        const bottom = G.pageBottom(cv);
        cv.fillRect(0, 0, 1600, bottom + (cv.extra || 0), A.C.bg0);
        cv.text(gate ? 'ANIMOTION ARCADE · TESTING BUILD' : 'ADMIN', 120, 110, 22, A.C.yellow, A.T({ font: 'bold', spacing: 2 }));
        cv.text(gate ? 'Enter the admin code' : 'Admin code (testing)', 120, 150, 30, A.C.txt, A.T({ font: 'bold' }));
        for (let i = 0; i < LEN; i++) cv.circle(140 + i * 52, 220, 16, i < this.typed.length ? A.C.pink : '#2a2050');
        if (this.msg) cv.text(this.msg, 120, 290, 22, A.C.red, A.T());
        if (!gate) {
            const back = [120, 340, 220, 60];
            A.button(cv, back[0], back[1], back[2], back[3], 'BACK', { color: A.C.cyan, size: 22 });
            cv.target(back[0], back[1], back[2], back[3], () => { this.open = false; }, 'admin:back', 30);
        } else cv.text('Not for customers yet: the Arcade is being tested.', 120, 360, 19, A.C.dim, A.T());
        const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'DEL', '0', 'OK'];
        const kw = 150, kh = 76, gap = 14, x0 = 760, y0 = 64;
        keys.forEach((k, i) => {
            const x = x0 + (i % 3) * (kw + gap), y = y0 + Math.floor(i / 3) * (kh + gap);
            const ok = k === 'OK';
            cv.roundRect(x, y, kw, kh, 18, ok ? A.C.pink : '#24184a');
            cv.text(k === 'DEL' ? 'Delete' : ok ? 'Unlock' : k, x + kw / 2, y + kh / 2 + (k.length > 1 ? 9 : 14), k.length > 1 ? 24 : 38, ok ? '#0d0820' : A.C.txt, A.T({ font: 'bold', align: 'center' }));
            cv.target(x, y, kw, kh, () => this.press(k, onUnlock), 'admin:' + k, 18);
        });
        return ctx.ui.image('MAIN_GFX', cv);
    }
}

module.exports = { Admin };
