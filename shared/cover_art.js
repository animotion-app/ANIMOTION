'use strict';
/**
 * cover_art.js - the playing song's album cover, small, for the menu's media page (oem_menu_paint.js; the owner, Dec 30 2026: "for the
 * music menu item can we add album art per song"). CarPlay's own record of the song names the picture's file on the head unit's RAM disk
 * (COVER_FILE; the owner's log of that day: /tmp/mediaramdisk_hu/covers/cover_..._235.jpg, a new one for each song, open to this app).
 *
 *   const art = new CoverArt({ log, changed });
 *   art.want(file)     // the song's file, '' none: read and made small unless it is the one there; changed() once it is
 *   art.key            // '' or a key for the picture there now; get(key) -> { w, h, data (RGB) }, SIDE a side
 *
 * Read and decoded only while asked for, in slices of SLICE_MS with the app's own work between them. Nothing of it is kept on disk or
 * logged but its size and time. Never throws. Plain Node 8.
 */
const fs = require('fs');
const { decode } = require('./jpeg_small');

const SIDE = 150, SLICE_MS = 5, GAP_MS = 12, MOST = 4 * 1048576, KEEP = 4;
const kept = new Map();          // key -> picture (the last few songs')
const get = (key) => kept.get(key) || null;

/** The middle square of o (w x h, RGB) at SIDE x SIDE, each pixel the mean of what it covers. */
function square(o) {
    const s = Math.min(o.w, o.h), x0 = (o.w - s) / 2, y0 = (o.h - s) / 2, k = s / SIDE, data = new Uint8Array(SIDE * SIDE * 3);
    for (let y = 0; y < SIDE; y++) {
        const a = Math.floor(y0 + y * k), b = Math.max(a + 1, Math.min(o.h, Math.round(y0 + (y + 1) * k)));
        for (let x = 0; x < SIDE; x++) {
            const c = Math.floor(x0 + x * k), d = Math.max(c + 1, Math.min(o.w, Math.round(x0 + (x + 1) * k)));
            let r = 0, g = 0, l = 0, n = 0;
            for (let j = a; j < b; j++) for (let i = c; i < d; i++) { const p = (j * o.w + i) * 3; r += o.data[p]; g += o.data[p + 1]; l += o.data[p + 2]; n++; }
            const q = (y * SIDE + x) * 3; data[q] = r / n; data[q + 1] = g / n; data[q + 2] = l / n;
        }
    }
    return { w: SIDE, h: SIDE, data };
}

class CoverArt {
    constructor(o) { this.o = o; this.key = ''; this.file = ''; this.n = 0; this.lines = 0; }
    want(file) {
        file = file || '';
        if (file === this.file) return;
        this.file = file; this.key = ''; clearTimeout(this.t);
        const n = ++this.n;
        if (kept.has(file)) { this.key = file; this.o.changed(); return; }
        if (file) this._read(file, n, 0);
    }
    stop() { this.n++; clearTimeout(this.t); this.file = ''; }
    _say(s) { if (this.lines++ < 12) this.o.log.info('album cover: ' + s); }
    _read(file, n, again) {
        const failed = (why) => {
            if (n !== this.n) return;
            // (named a moment before it is all there: looked at again)
            if (again < 3) { this.t = setTimeout(() => this._read(file, n, again + 1), 400 * (again + 1)); return; }
            this._say('not shown (' + why + ')');
        };
        fs.stat(file, (e, st) => {
            if (n !== this.n) return;
            if (e || !st.isFile() || !st.size || st.size > MOST) { failed(e ? e.code : st.size + ' bytes'); return; }
            fs.readFile(file, (e2, buf) => {
                if (n !== this.n) return;
                if (e2) { failed(e2.code); return; }
                const at = Date.now();
                let it, ms = 0;
                const step = () => {
                    if (n !== this.n) return;
                    const t = Date.now();
                    try {
                        let s;
                        do { s = it.next(); } while (!s.done && Date.now() - t < SLICE_MS);
                        ms += Date.now() - t;
                        if (!s.done) { this.t = setTimeout(step, GAP_MS); return; }
                        kept.set(file, square(s.value));
                        while (kept.size > KEEP) kept.delete(kept.keys().next().value);
                        this.key = file;
                        this._say(Math.round(buf.length / 1024) + ' kB shown after ' + (Date.now() - at) + ' ms, ' + ms + ' ms of work');
                        this.o.changed();
                    } catch (err) { failed(err.message); }
                };
                it = decode(buf, SIDE);
                step();
            });
        });
    }
}

module.exports = { CoverArt, get, SIDE };
