'use strict';
/**
 * retro_worker.js - a Retro game in its own process (on another of the car's four cores), started by
 * retro_remote.js. The app's own loop then only puts pictures on the screen: on the car the SNES costs ~15 ms a frame
 * and a heavy GBA scene ~14 ms, a whole core at 60 a second, which in one process left time to show only 6-12 frames
 * a second (0.9.7's log).
 *
 * It runs the console by its own clock (about 60 frames a second), draws a frame only when the app has taken the last
 * one ('ack'), and writes the picture's RGBA bytes on fd 4. It keeps the game's saves itself, so they are written even
 * when the app goes away without warning ('disconnect').
 *
 * Messages from the app (IPC):
 *   { t:'open', sys, rom, sram, state, fresh }   rom: the game file; sram / state: where its saves live
 *   { t:'keys', c, b }   { t:'ack' }   { t:'pause', on, why }   { t:'save', why }   { t:'quit', why }
 *   { t:'sound', on }    (0.10.6) the game's sound for a phone: { t:'aud', d, n, sp } to the app every SND_CHUNK samples
 *   { t:'video', path, a }   (0.10.11) every frame also written to the renderer's frame file `path` (retro_video.js),
 *                        shaped a (w / h); answered { t:'video', ok, w, h, err }. path null: no more. Pictures on fd 4
 *                        then only when the app asks for one (ack): the blurred backdrop and the cluster use them.
 *   { t:'vshape', a }    the shape it is shown at changed
 * To the app:
 *   { t:'started', w, h, engine, why }   { t:'failed', err }   { t:'saved', why, ok, err }   { t:'log', l }
 *   { t:'perf', ran, drawn, cost, span }   (every 10 s: frames run and drawn, ms a frame)
 */
const fs = require('fs');
const net = require('net');
const RetroCore = require('./retro_core');
const { VideoOut } = require('./retro_video');

let core = null, opt = null, per = 1000 / 60, paused = false, ready = true, out = null;
let t0 = 0, n = 0, timer = null, sinceSave = 0, wantSound = false, pics = null, picI = 0;
/** The garbage collector now (this process is started with --expose-gc: retro_remote.js), after the heavy moments: the
 *  game loaded, its saves written. Memory freed then isn't counted against the app while Node waits to get round to it. */
function tidy() { if (typeof global.gc === 'function') { try { global.gc(); } catch (e) { /* ignore */ } } }
let SND_CHUNK = 2560;              // samples a chunk, already as text (the app only passes it on): the app sets it,
                                   // 960 (0.06 s) on the kept-open line to the room, 2560 (0.16 s) when messages are requests
const pf = { at: Date.now(), ran: 0, drawn: 0, cost: 0, vid: 0 };
// 0.10.11: the renderer's frame file (null: pictures go to the app); vA its shape. A game that falls behind with it (two
// 2 s spells in a row under 93% of its speed, vBehind) first gets the plain height (vSmall), then every other frame
// drawn (vHalf), as the app's own loop did before
let vout = null, vA = 4 / 3, vSmall = false, vHalf = false, vBehind = 0, vAt = 0;
function videoOn(m) {
    if (vout) { vout.close(); vout = null; }
    if (!m.path) { send({ t: 'video', ok: true, off: true }); return; }
    try {
        vA = Number(m.a) > 0.2 && Number(m.a) < 8 ? Number(m.a) : 4 / 3;
        vout = new VideoOut(String(m.path)); vAt = Date.now(); vBehind = 0;
        const o = vout.size(core.w, core.h, vA, vSmall);
        if (core.rgba) vout.put(core.rgba);              // (the renderer shows nothing before a first frame)
        send({ t: 'video', ok: true, w: o.w, h: o.h });
    } catch (e) {
        if (vout) { vout.close(); vout = null; }
        send({ t: 'video', ok: false, err: String(e && e.message || e) });
    }
}

function send(m) { try { process.send(m); } catch (e) { /* the app is gone */ } }
RetroCore.log = (l) => send({ t: 'log', l });

function save(why) {
    if (!core || !opt) return;
    try {
        fs.writeFileSync(opt.state, JSON.stringify(core.save()));
        if (core.sram) { const s = core.sram(); if (s && s.length) fs.writeFileSync(opt.sram, JSON.stringify(s)); }
        send({ t: 'saved', why, ok: true });
        tidy();
    } catch (e) { send({ t: 'saved', why, ok: false, err: String(e && e.message || e) }); }
}

function open(m) {
    opt = m;
    try {
        out = new net.Socket({ fd: 4, readable: false, writable: true });
        out.on('error', () => { out = null; });
        let sram = null;
        try { sram = JSON.parse(fs.readFileSync(m.sram, 'utf8')); } catch (e) { /* none */ }
        // 0.10.7: a GBA game goes from its file straight into mGBA's memory (no copy of it in this process: the car
        // closed the app with the game's process at 151 MB as Final Fantasy 6 started); the other consoles' cores
        // take the file's bytes
        core = RetroCore.openFile(m.sys, m.rom, sram && sram.length ? sram : null);
        sram = null;
        if (!m.fresh) { try { core.load(JSON.parse(fs.readFileSync(m.state, 'utf8'))); } catch (e) { /* no save: from the start */ } }
        const before = process.memoryUsage().rss;
        tidy();
        send({ t: 'log', l: 'retro: the game\'s process at ' + Math.round(before / 1048576) + ' MB after loading, ' + Math.round(process.memoryUsage().rss / 1048576) + ' MB tidied' });
        per = 1000 / RetroCore.SYS[m.sys].fps;
        if (wantSound && core.sound) core.sound(true);
        send({ t: 'started', w: core.w, h: core.h, engine: core.engine || '', why: RetroCore.gbaWhy || '' });
        t0 = Date.now(); n = 0;
        step();
    } catch (e) {
        send({ t: 'failed', err: String(e && e.stack || e) });
        setTimeout(() => process.exit(1), 50);
    }
}

/** 0.10.6: how fast the game ran over its last ~2 s of sound (1 = its console's speed): the phone plays the sound that
 *  much slower (down to 85%), so a game the car can't run at full speed is heard slowed, not broken up by gaps. */
let sndHist = [];
function sndSpeed(n) {
    const now = Date.now();
    sndHist.push([now, n]);
    if (sndHist.length > 13) sndHist.shift();
    if (sndHist.length < 4) return 1;
    let sum = 0; for (let i = 1; i < sndHist.length; i++) sum += sndHist[i][1];
    const sp = sum / 16000 / Math.max(0.05, (now - sndHist[0][0]) / 1000);
    return Math.round(Math.max(0.5, Math.min(1.1, sp)) * 1000) / 1000;
}

/** One turn of the clock: the frames due (at most 3; further behind, it carries on from now), the last one drawn
 *  when the app is ready for it. */
/** 0.10.2: a SNES game whose picture stays one colour for 15 s: once a game, where the CPU is and where it ended
 *  its last frames (a game stuck in a loop waits at one or two places) for the log ('diag'). */
let diagSaid = false, oneSince = 0, pcs = new Set();
const pace = { at: Date.now(), ran: 0 };
function oneColour() {
    const p = core.rgba, w = core.w, h = core.h, first = p[0] | (p[1] << 8) | (p[2] << 16);
    for (let k = 1; k < 64; k++) {
        const i = ((((k >> 3) + 0.5) * h / 8 | 0) * w + (((k & 7) + 0.5) * w / 8 | 0)) * 4;
        if ((p[i] | (p[i + 1] << 8) | (p[i + 2] << 16)) !== first) { diagSaid = true; return; }
    }
    const now = Date.now();
    if (!oneSince) oneSince = now;
    if (now - oneSince < 15000) { if (pcs.size > 4096) pcs = new Set(); return; }
    diagSaid = true;
    const list = Array.from(pcs).sort((a, b) => a - b), h6 = (v) => '$' + ('00000' + v.toString(16)).slice(-6);
    let text = '';
    try { text = core.diag(); } catch (e) { text = 'no state: ' + e.message; }
    send({ t: 'diag', text: text + '; frames ended at ' + list.length + ' place' + (list.length === 1 ? '' : 's') + (list.length ? ' (' + list.slice(0, 6).map(h6).join(' ') + (list.length > 6 ? ' ... ' + h6(list[list.length - 1]) : '') + ')' : '') });
}

function step() {
    timer = null;
    if (!core) return;
    const now = Date.now();
    if (paused) { t0 = now; n = 0; if (core.snd) core.snd.take(); sndHist = []; timer = setTimeout(step, 50); return; }
    let due = Math.floor((now - t0) / per) - n;
    if (due > 3) { n = Math.floor((now - t0) / per) - 1; due = 1; }
    let ranNow = 0;
    for (let i = 0; i < due; i++) {
        const pic = ready && !!out, draw = i === due - 1 && (pic || (!!vout && !(vHalf && (n & 1))));
        const a = Date.now();
        try { core.frame(draw); } catch (e) { send({ t: 'failed', err: 'the game stopped: ' + String(e && e.message || e) }); core = null; return; }
        pf.cost += Date.now() - a; pf.ran++; n++; ranNow++;
        if (draw && vout) {
            const b = Date.now();
            try {
                if (core.w !== vout.sw || core.h !== vout.sh) vout.size(core.w, core.h, vA, vSmall);
                vout.put(core.rgba);
            } catch (e) { send({ t: 'video', ok: false, err: String(e && e.message || e) }); vout.close(); vout = null; }
            pf.vid += Date.now() - b; pf.drawn++;
        }
        if (draw && pic) {
            ready = false; if (!vout) pf.drawn++;
            // a copy (the core draws into its own buffer again), into one of two kept for it: one picture is in flight
            // at a time (the next waits for the app's 'ack'), so two never clash (0.10.7: was a new one every frame,
            // 5 MB a second for the garbage collector)
            if (!pics || pics[0].length !== core.rgba.length) pics = [Buffer.alloc(core.rgba.length), Buffer.alloc(core.rgba.length)];
            const pb = pics[picI ^= 1];
            pb.set(core.rgba);
            out.write(pb);
            if (core.diag && !diagSaid) oneColour();
        }
        if (core.diag && !diagSaid && core.snes && core.snes.cpu) pcs.add(core.snes.cpu.r[1] * 65536 + core.snes.cpu.br[4]);
        if (++sinceSave >= 3600) { sinceSave = 0; save('every minute'); }
    }
    if (core.snd && core.snd.avail() >= SND_CHUNK) { const k = core.snd.take(); if (k) send({ t: 'aud', d: k.d, n: k.n, sp: sndSpeed(k.n) }); }
    const t = Date.now();
    // 0.10.4: how fast the game ran, every 2 s, so the app gives the cluster's picture less while the game falls behind
    pace.ran += ranNow;          // (0.10.7: was n, the running total: the log's "the game ran 34275.6 of 59.7")
    if (t - pace.at >= 2000) {
        const span = (t - pace.at) / 1000;
        send({ t: 'pace', ran: pace.ran, span });
        // the game falling behind with the video at twice its height (4 s running): its plain height from now on
        if (vout && !vHalf && !paused && t - vAt > 6000) {
            vBehind = pace.ran / span < 0.93 * 1000 / per ? vBehind + 1 : 0;
            if (vBehind >= 2) {
                vBehind = 0; vAt = t;
                const was = (pace.ran / span).toFixed(1) + ' frames a second';
                if (!vSmall) {
                    vSmall = true; const o = vout.size(core.w, core.h, vA, true);
                    send({ t: 'log', l: 'retro: the game ran ' + was + ': its picture to the screen at ' + o.w + 'x' + o.h + ' from now on' });
                } else { vHalf = true; send({ t: 'log', l: 'retro: the game ran ' + was + ': every other frame to the screen from now on' }); }
            }
        }
        pace.at = t; pace.ran = 0;
    }
    if (t - pf.at >= 10000) {
        send({ t: 'perf', ran: pf.ran, drawn: pf.drawn, cost: pf.ran ? pf.cost / pf.ran : 0, span: (t - pf.at) / 1000, rss: process.memoryUsage().rss,
            video: vout ? { w: vout.w, h: vout.h, ms: pf.drawn ? pf.vid / pf.drawn : 0 } : null });
        pf.at = t; pf.ran = 0; pf.drawn = 0; pf.cost = 0; pf.vid = 0;
    }
    timer = setTimeout(step, Math.max(1, t0 + (n + 1) * per - Date.now()));
}

process.on('message', (m) => {
    if (!m || !m.t) return;
    if (m.t === 'open') open(m);
    else if (m.t === 'keys') { if (core) core.buttons(m.c, m.b); }
    else if (m.t === 'ack') ready = true;
    else if (m.t === 'sound') {
        if (m.chunk >= 320 && m.chunk <= 8000) SND_CHUNK = m.chunk | 0;
        if (!!m.on === wantSound && core && core.snd) return;          // (only the chunk changed)
        wantSound = !!m.on; sndHist = []; if (core && core.sound) core.sound(wantSound);
    }
    else if (m.t === 'video') { if (core) videoOn(m); else send({ t: 'video', ok: false, err: 'no game' }); }
    else if (m.t === 'vshape') {
        const a = Number(m.a);
        if (vout && a > 0.2 && a < 8 && Math.abs(a - vA) > 1e-3) { vA = a; try { vout.size(core.w, core.h, vA, vSmall); if (core.rgba) vout.put(core.rgba); } catch (e) { /* the next frame says */ } }
    }
    else if (m.t === 'pause') { const was = paused; paused = !!m.on; if (paused && !was && m.why) save(m.why); }
    else if (m.t === 'save') save(m.why);
    else if (m.t === 'quit') { if (m.why) save(m.why); core = null; if (vout) vout.close(); process.exit(0); }
});
// the app went (closed, or stopped without a word): keep where the game was, then go too
process.on('disconnect', () => { if (core) save('closing'); if (vout) vout.close(); process.exit(0); });
