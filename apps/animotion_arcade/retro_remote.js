'use strict';
/**
 * retro_remote.js - the app's end of a Retro game running in its own process (retro_worker.js).
 *
 *   const c = new RemoteCore({ sys, rom, sram, state, fresh }, log, on)
 *     on(ev): 'started' (c.w, c.h, c.engine, c.why), 'failed' (c.err; c.spawnFailed when the process itself
 *     could not run: then play the game in the app's own process instead), 'saved' {why, ok, err}, 'perf' {...}
 *   c.frame            a new picture has come (c.rgba, c.w x c.h); take it, then c.ack() (or c.take(), and c.askPic()
 *                      when the next is wanted: with the video on, 0.10.11)
 *   c.video(path, a)   every frame straight to the renderer's frame file (retro_video.js): 'video' {ok, w, h, err}
 *   c.buttons(player, bits)   c.pause(on, why)   c.saveNow(why)   c.close(why)   (why: save first)
 *
 * Pictures come on the child's fd 4 as raw RGBA, w*h*4 bytes each; the child draws the next one once the app has
 * taken the last for the screen (ack). 0.10.1 had it draw as soon as this end had the last whole: 60 pictures a
 * second through the pipe for the ~30 the car shows, and on the car the app's loop took 6-10 ms a frame in place of
 * 2-4, the games ran slower and the app was closed twice by the car while playing (0.10.2's log): back (0.10.3).
 * Three buffers: the one the screen shows (it keeps a reference until it has uploaded it), the newest whole one,
 * and the one filling.
 */
const path = require('path');
const cp = require('child_process');

class RemoteCore {
    constructor(o, log, on) {
        this.remote = true; this.log = log; this.on = on;
        this.w = 0; this.h = 0; this.rgba = null; this.frame = false; this.started = false; this.gone = false;
        this.engine = ''; this.why = ''; this.err = ''; this.spawnFailed = false;
        this.bufs = null; this.fill = 0; this.into = 0; this.newest = -1; this.shown = -1; this.stderr = '';
        let child;
        try {
            child = cp.fork(path.join(__dirname, 'retro_worker.js'), [], { stdio: ['ignore', 'ignore', 'pipe', 'ipc', 'pipe'], execArgv: ['--expose-gc'] });   // (its tidy(): retro_worker.js)
        } catch (e) { this._fail('could not start: ' + (e && e.message || e), true); return; }
        this.child = child;
        child.on('error', (e) => { if (!this.started) this._fail('could not start: ' + (e && e.message || e), true); });
        child.stderr.on('data', (d) => { this.stderr = (this.stderr + d).slice(-2000); });
        child.on('exit', (code, sig) => {
            this.gone = true;
            if (this.closing) return;
            const why = 'its process ended (' + (sig || code) + ')' + (this.stderr ? ': ' + this.stderr.trim().split('\n').slice(-3).join(' | ') : '');
            this._fail(why, !this.started && !this.err);
        });
        child.on('message', (m) => this._msg(m));
        child.stdio[4].on('data', (d) => this._data(d));
        child.stdio[4].on('error', () => { /* the child went */ });
        // a child that says nothing at all in 8 s (a car that holds it back): the app plays the game itself
        this.wait = setTimeout(() => { if (!this.started && !this.err) { this._fail('no word from its process in 8 s', true); this.close(); } }, 8000);
        try { child.send(Object.assign({ t: 'open' }, o)); } catch (e) { this._fail('could not start: ' + e.message, true); }
    }
    _fail(err, spawn) {
        if (this.err) return;
        this.err = err; this.spawnFailed = !!spawn;
        clearTimeout(this.wait);
        setImmediate(() => this.on('failed'));       // never from inside the constructor: the app has not kept it yet
    }
    _msg(m) {
        if (!m || !m.t) return;
        if (m.t === 'started') {
            clearTimeout(this.wait);
            this.started = true; this.w = m.w; this.h = m.h; this.engine = m.engine; this.why = m.why;
            const n = m.w * m.h * 4;
            this.bufs = [new Uint8Array(n), new Uint8Array(n), new Uint8Array(n)]; this.fill = 0; this.into = 0; this.newest = -1; this.shown = -1;
            this.on('started');
        } else if (m.t === 'failed') this._fail(m.err, false);
        else if (m.t === 'log') this.log.info(m.l);
        else this.on(m.t, m);
    }
    /** picture bytes: filled into a buffer neither on screen nor the newest; a whole one becomes this.rgba, and the
     *  child may draw the next at once */
    _data(d) {
        if (!this.bufs) return;
        const n = this.bufs[0].length;
        let off = 0;
        while (off < d.length) {
            const take = Math.min(n - this.fill, d.length - off);
            this.bufs[this.into].set(d.subarray(off, off + take), this.fill);
            this.fill += take; off += take;
            if (this.fill === n) {
                this.fill = 0; this.newest = this.into; this.rgba = this.bufs[this.newest]; this.frame = true;
                this.into = [0, 1, 2].find((i) => i !== this.newest && i !== this.shown);
            }
        }
    }
    _send(m) { if (this.child && !this.gone) { try { this.child.send(m); } catch (e) { /* gone */ } } }
    /** the app has taken this.rgba for the screen */
    ack() { this.take(); this.askPic(); }
    /** this.rgba taken (kept: the buffer isn't filled again while it is the one shown) */
    take() {
        this.frame = false; this.shown = this.newest;
        if (this.into === this.shown) this.into = [0, 1, 2].find((i) => i !== this.newest && i !== this.shown);
    }
    /** the next picture on fd 4 may come */
    askPic() { this._send({ t: 'ack' }); }
    /** 0.10.11: every frame to the renderer's frame file too (path; null: no more), shaped a (w / h): 'video' { ok, w, h, err } */
    video(path, a) { this._send({ t: 'video', path: path || null, a }); }
    vshape(a) { this._send({ t: 'vshape', a }); }
    buttons(c, b) { this._send({ t: 'keys', c, b }); }
    pause(on, why) { this._send({ t: 'pause', on: !!on, why: why || '' }); }
    /** the game's sound for a phone (0.10.6): chunks come back as 'aud' */
    sound(on, chunk) { this._send({ t: 'sound', on: !!on, chunk: chunk || 0 }); }
    saveNow(why) { this._send({ t: 'save', why }); }
    /** the game ends: saved first (why), then the process goes; stopped by force if it hangs */
    close(why) {
        if (this.closing) return;
        this.closing = true; clearTimeout(this.wait);
        if (!this.child || this.gone) return;
        this._send({ t: 'quit', why: why || '' });
        const ch = this.child;
        setTimeout(() => { if (!this.gone) { try { ch.kill('SIGKILL'); } catch (e) { /* gone */ } } }, 3000);
    }
}
module.exports = RemoteCore;
