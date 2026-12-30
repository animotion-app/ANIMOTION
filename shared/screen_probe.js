'use strict';
/**
 * screen_probe.js - may this app take a picture of the centre screen? To the log alone (the owner, Dec 30 2026: "music works directions no").
 *
 * Waze gives the car no turns and draws no turn card on the cluster's page (his logs of that day); its card stands on the centre screen,
 * in CarPlay. The head unit has a program of its own that takes that picture (GRABBER). Before anything is built on it: whether an app
 * may run it, how long one picture takes, and where the card stands on this car (a right-hand drive car's differs).
 *
 *   const p = new ScreenProbe({ log });   p.guiding(on)   // on: the phone's app guides and gives the car nothing
 *
 * At AT s after the guiding starts, three pictures at most a start of the app, one at a time. Each goes to a file in memory (/dev/shm),
 * is read once and deleted; the log gets its size, the time and COLS x ROWS grey levels (30 px a cell: where things stand, nothing
 * that can be read). Nothing is kept or sent. Never throws. Plain Node 8.
 */
const fs = require('fs');
const { execFile } = require('child_process');

const GRABBER = process.env.SCREEN_GRABBER || '/usr/bin/winston-grabber', WAYLAND = process.env.SCREEN_WAYLAND || '/run/wayland';
const W = 1920, H = 720, COLS = 64, ROWS = 24, AT = [10, 40, 100], LONGEST_MS = 6000;

/** BGRA, W x H -> ROWS lines of COLS levels 0 to f. */
function levels(b) {
    const cw = W / COLS, ch = H / ROWS, out = [];
    for (let r = 0; r < ROWS; r++) {
        let l = '';
        for (let c = 0; c < COLS; c++) {
            let s = 0, n = 0;
            for (let y = r * ch + 3; y < (r + 1) * ch; y += 6) for (let x = c * cw + 3; x < (c + 1) * cw; x += 6) { const p = (y * W + x) * 4; s += b[p] * 0.114 + b[p + 1] * 0.587 + b[p + 2] * 0.299; n++; }
            l += Math.min(15, Math.floor(s / n / 16)).toString(16);
        }
        out.push(l);
    }
    return out;
}

class ScreenProbe {
    constructor(o) { this.log = o.log; this.on = false; this.n = 0; this.busy = false; this.said = false; this.no = false; }
    guiding(on) {
        if (on === this.on) return;
        this.on = on; clearTimeout(this.t);
        if (on) this._next();
    }
    stop() { this.on = false; clearTimeout(this.t); }
    _next() { clearTimeout(this.t); if (this.on && !this.no && this.n < AT.length) this.t = setTimeout(() => this._take(), (AT[this.n] - (this.n ? AT[this.n - 1] : 0)) * 1000); }
    _may() {
        if (this.said) return;
        this.said = true;
        const about = (p, m) => { let s; try { const st = fs.statSync(p); s = (st.mode & 0o7777).toString(8) + ' ' + st.uid + ':' + st.gid; } catch (e) { return p + ' ' + e.code; } try { fs.accessSync(p, m); s += ' open to us'; } catch (e) { s += ' ' + e.code; } return p + ' ' + s; };
        let names = [];
        try { names = fs.readdirSync(WAYLAND).slice(0, 6); } catch (e) { names = []; }
        const X = fs.constants.X_OK;
        this.log.info('screen picture: we are ' + process.getuid() + ':' + process.getgid() + ' in ' + process.getgroups().join(',') + '; ' + [about(GRABBER, X), about(WAYLAND, X)].concat(names.map((f) => about(WAYLAND + '/' + f, fs.constants.W_OK))).join('; '));
    }
    _take() {
        if (this.busy || !this.on) return;
        this.busy = true; this.n++;
        const file = '/dev/shm/animotion-screen-' + process.pid, at = Date.now();
        const end = (said) => {
            fs.unlink(file, () => { /* it may not be there */ });
            this.busy = false;
            this.log.info('screen picture ' + this.n + ': ' + said);
            this._next();
        };
        try {
            this._may();
            execFile(GRABBER, ['--screen=center', '--geometry=' + W + 'x' + H, '--fps=4', '--num-frames=1', '--pipeline=rgb,file', file],
                { timeout: LONGEST_MS, killSignal: 'SIGKILL', maxBuffer: 65536, env: Object.assign({}, process.env, { XDG_RUNTIME_DIR: WAYLAND }) }, (err, out, errs) => {
                    const ms = Date.now() - at, words = String(errs || out || '').replace(/[^\x20-\x7e]+/g, ' ').trim().slice(-160);
                    if (err && (err.code === 'EACCES' || err.code === 'ENOENT' || err.code === 'EPERM')) { this.no = true; end('not for us (' + err.code + ')'); return; }
                    fs.readFile(file, (e, b) => {
                        if (e || b.length < W * H * 4) { end('none after ' + ms + ' ms (' + (e ? e.code : b.length + ' bytes') + (err ? ', ended ' + (err.signal || err.code) : '') + ') ' + words); return; }
                        const l = levels(b.slice(b.length - W * H * 4));
                        // (two lines: a long one may be cut in the log)
                        this.log.info('screen picture ' + this.n + ', top: ' + l.slice(0, ROWS / 2).join('/'));
                        end(b.length + ' bytes after ' + ms + ' ms, bottom: ' + l.slice(ROWS / 2).join('/'));
                    });
                });
        } catch (e) { this.no = true; end('failed (' + e.message.slice(0, 100) + ')'); }
    }
}

module.exports = { ScreenProbe };
