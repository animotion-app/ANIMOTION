'use strict';
/**
 * retro_remote.js - the app's end of a Retro game running in its own process (retro_worker.js).
 *
 *   const c = new RemoteCore({ sys, rom, sram, state, fresh }, log, on)
 *     on(ev): 'started' (c.w, c.h, c.engine, c.why), 'failed' (c.err; c.spawnFailed when the process itself
 *     could not run: then play the game in the app's own process instead), 'saved' {why, ok, err}, 'perf' {...}
 *   c.frame            a new picture has come (c.rgba, c.w x c.h); take it, then c.ack() for the next one
 *   c.buttons(player, bits)   c.pause(on, why)   c.saveNow(why)   c.close(why)   (why: save first)
 *
 * Pictures come on the child's fd 4 as raw RGBA, w*h*4 bytes each, one at a time (the child sends the next only after
 * ack), into two buffers used in turn: the screen keeps a reference to the one it shows until it has uploaded it.
 */
const path = require('path');
const cp = require('child_process');

class RemoteCore {
    constructor(o, log, on) {
        this.remote = true; this.log = log; this.on = on;
        this.w = 0; this.h = 0; this.rgba = null; this.frame = false; this.started = false; this.gone = false;
        this.engine = ''; this.why = ''; this.err = ''; this.spawnFailed = false;
        this.bufs = null; this.fill = 0; this.cur = 0; this.stderr = '';
        let child;
        try {
            child = cp.fork(path.join(__dirname, 'retro_worker.js'), [], { stdio: ['ignore', 'ignore', 'pipe', 'ipc', 'pipe'], execArgv: [] });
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
            this.bufs = [new Uint8Array(n), new Uint8Array(n)]; this.fill = 0; this.cur = 0;
            this.on('started');
        } else if (m.t === 'failed') this._fail(m.err, false);
        else if (m.t === 'log') this.log.info(m.l);
        else this.on(m.t, m);
    }
    /** picture bytes: filled into the buffer not on screen; a whole one becomes this.rgba */
    _data(d) {
        if (!this.bufs) return;
        const n = this.bufs[0].length;
        let off = 0;
        while (off < d.length) {
            const into = this.bufs[this.cur ^ 1], take = Math.min(n - this.fill, d.length - off);
            into.set(d.subarray(off, off + take), this.fill);
            this.fill += take; off += take;
            if (this.fill === n) { this.fill = 0; this.cur ^= 1; this.rgba = this.bufs[this.cur]; this.frame = true; }
        }
    }
    _send(m) { if (this.child && !this.gone) { try { this.child.send(m); } catch (e) { /* gone */ } } }
    ack() { this.frame = false; this._send({ t: 'ack' }); }
    buttons(c, b) { this._send({ t: 'keys', c, b }); }
    pause(on, why) { this._send({ t: 'pause', on: !!on, why: why || '' }); }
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
