'use strict';
/**
 * retro_video.js - the game's picture as a video for the Store's renderer (mgu-render's protocol 4, "Video" in
 * mgu-store native/mgu-render/PROTOCOL.md), written by the game's own process (retro_worker.js). 0.10.11.
 *
 * The renderer reads the newest frame from a file in /dev/shm each time it draws the screen, and draws the app's last
 * frame again by itself when a newer picture is there. So a game frame no longer goes game process -> app (a pipe) ->
 * renderer (a socket, as a pixmap upload) with the app's loop in between: the game's process writes it, and the
 * screen shows it at its next refresh. The app sends frames only when its buttons or text change.
 *
 * The file: a 64-byte header, then NSLOT frames of w x h x 3/2 bytes, I420 (Y, then U, then V at half size each way),
 * full-range BT.601. The writer fills slot (slot + 1) % NSLOT, then sets slot, then seq + 1.
 *
 * The console's picture is scaled here, nearest pixel, to the shape the app shows it at (Original, Wide, Full: the
 * renderer keeps a video's own shape), twice its height where that stays small: then each console pixel is at least
 * 2 x 2, so the colour (kept at half size by I420) is exactly the console's, with no red fringe on a blue edge.
 */
const fs = require('fs');

const MAGIC = 0x4656474d, NSLOT = 3, HEAD = 64;
const BIG = 420000;                  // output pixels at most for the doubled height (the NES Wide: 854 x 480 = 410k)

/** The output size for a console picture sw x sh shown at aspect a (w / h): even, 16..2048. small: never the doubled
 *  height (the game's process falls behind with it: retro_worker.js). */
function shape(sw, sh, a, small) {
    const k = !small && (2 * sh) * (2 * sh) * a <= BIG ? 2 : 1;
    let h = sh * k, w = Math.round(h * a / 2) * 2;
    if (w > 2048) { w = 2048; h = Math.round(w / a / 2) * 2; }
    h = Math.max(16, Math.min(2048, h & ~1)); w = Math.max(16, w & ~1);
    return { w, h };
}

class VideoOut {
    /** path: the frame file (made here, owned by the app's own user: the renderer takes one owned by the app) */
    constructor(path) {
        this.path = path; this.fd = -1; this.w = 0; this.h = 0; this.sw = 0; this.sh = 0;
        this.seq = 0; this.slot = 0; this.buf = null; this.hd = Buffer.alloc(HEAD);
        try { fs.unlinkSync(path); } catch (e) { /* none */ }
        this.fd = fs.openSync(path, 'w+', 0o644);
    }
    /** The picture from now on: console sw x sh, shown at aspect a. Returns the output { w, h }. */
    size(sw, sh, a, small) {
        const o = shape(sw, sh, a, small);
        if (o.w === this.w && o.h === this.h && sw === this.sw && sh === this.sh) return o;   // (small follows the size)
        const grew = o.w !== this.w || o.h !== this.h;
        this.small = o.h < 2 * sh;
        this.w = o.w; this.h = o.h; this.sw = sw; this.sh = sh;
        const w = o.w, h = o.h, cw = w >> 1, ch = h >> 1;
        // which console pixel each output column / row shows (its middle), and each chroma sample (the middle of its 2 x 2)
        this.xm = new Uint32Array(w); this.ym = new Uint32Array(h);
        for (let x = 0; x < w; x++) this.xm[x] = Math.min(sw - 1, ((x + 0.5) * sw / w) | 0);
        for (let y = 0; y < h; y++) this.ym[y] = Math.min(sh - 1, ((y + 0.5) * sh / h) | 0);
        this.cxm = new Uint32Array(cw); this.cym = new Uint32Array(ch);
        for (let x = 0; x < cw; x++) this.cxm[x] = Math.min(sw - 1, ((2 * x + 1) * sw / w) | 0);
        for (let y = 0; y < ch; y++) this.cym[y] = Math.min(sh - 1, ((2 * y + 1) * sh / h) | 0);
        this.yN = new Uint8Array(sw * sh); this.uN = new Uint8Array(sw * sh); this.vN = new Uint8Array(sw * sh);
        this.fsz = w * h * 3 / 2;
        this.buf = Buffer.alloc(this.fsz);
        if (grew) {
            // the file's new length first, then the header that says it (the renderer checks one against the other)
            fs.ftruncateSync(this.fd, HEAD + NSLOT * this.fsz);
            this.slot = 0;
            const hd = this.hd; hd.fill(0);
            [MAGIC, 1, w, h, this.seq, 0, NSLOT, 0, 1, 0].forEach((v, i) => hd.writeUInt32LE(v >>> 0, i * 4));
            fs.writeSync(this.fd, hd, 0, HEAD, 0);
        }
        return o;
    }
    /** A console picture (RGBA, sw x sh) as the next frame. */
    put(rgba) {
        if (this.fd < 0 || !this.buf) return;
        const sw = this.sw, sh = this.sh, n = sw * sh, Y = this.yN, U = this.uN, V = this.vN;
        for (let i = 0, j = 0; i < n; i++, j += 4) {
            const r = rgba[j], g = rgba[j + 1], b = rgba[j + 2];
            Y[i] = (77 * r + 150 * g + 29 * b) >> 8;
            U[i] = ((-43 * r - 85 * g + 128 * b) >> 8) + 128;
            V[i] = ((128 * r - 107 * g - 21 * b) >> 8) + 128;
        }
        const w = this.w, h = this.h, o = this.buf, xm = this.xm, ym = this.ym;
        let prev = -1;
        for (let y = 0; y < h; y++) {
            const sy = ym[y], d = y * w;
            if (sy === prev) { o.copy(o, d, d - w, d); continue; }        // the row above again (a doubled height)
            prev = sy;
            const s = sy * sw;
            for (let x = 0; x < w; x++) o[d + x] = Y[s + xm[x]];
        }
        const cw = w >> 1, ch = h >> 1, cxm = this.cxm, cym = this.cym, ub = w * h, vb = ub + cw * ch;
        if (this.small) {
            // the plain height: two console rows share each colour sample, so it is their average (a 1-pixel red and
            // blue pattern reads purple, not red light on blue and blue light on red)
            for (let y = 0; y < ch; y++) {
                const r0 = ym[2 * y] * sw, r1 = ym[2 * y + 1] * sw, d = y * cw;
                for (let x = 0; x < cw; x++) {
                    const x0 = xm[2 * x], x1 = xm[2 * x + 1];
                    o[ub + d + x] = (U[r0 + x0] + U[r0 + x1] + U[r1 + x0] + U[r1 + x1] + 2) >> 2;
                    o[vb + d + x] = (V[r0 + x0] + V[r0 + x1] + V[r1 + x0] + V[r1 + x1] + 2) >> 2;
                }
            }
            return this._write();
        }
        prev = -1;
        for (let y = 0; y < ch; y++) {
            const sy = cym[y], d = y * cw;
            if (sy === prev) { o.copy(o, ub + d, ub + d - cw, ub + d); o.copy(o, vb + d, vb + d - cw, vb + d); continue; }
            prev = sy;
            const s = sy * sw;
            for (let x = 0; x < cw; x++) { const k = s + cxm[x]; o[ub + d + x] = U[k]; o[vb + d + x] = V[k]; }
        }
        this._write();
    }
    /** the frame into the next slot, then the header: slot, then seq */
    _write() {
        const o = this.buf;
        const slot = (this.slot + 1) % NSLOT;
        fs.writeSync(this.fd, o, 0, this.fsz, HEAD + slot * this.fsz);
        this.slot = slot; this.seq = (this.seq + 1) >>> 0;
        const hd = this.hd;
        hd.writeUInt32LE(slot, 20); fs.writeSync(this.fd, hd, 20, 4, 20);
        hd.writeUInt32LE(this.seq, 16); fs.writeSync(this.fd, hd, 16, 4, 16);
    }
    close() {
        if (this.fd >= 0) { try { fs.closeSync(this.fd); } catch (e) { /* closed */ } this.fd = -1; }
        try { fs.unlinkSync(this.path); } catch (e) { /* gone */ }
    }
}

module.exports = { VideoOut, shape, NSLOT, MAGIC };
