'use strict';
/**
 * gba_wasm.js - the Game Boy Advance in WebAssembly: mGBA 0.10.5's GBA core (c) Jeffrey Pfau and contributors, Mozilla
 * Public License 2.0, built for the car by tools/gba_wasm/build.sh into gba.wasm (its source unchanged; our front end is
 * tools/gba_wasm/gba_wasm.c). Lighter than the JavaScript core (gba_core.js; on the bench 1.4-1.7x a drawn frame, 2.2x when
 * every other frame is drawn: mGBA can skip drawing one), which stays as the fallback.
 *
 *   const G = require('./gba_wasm');
 *   G.available()                 -> true when this Node can run it (WebAssembly, and gba.wasm is there)
 *   const c = new G.Core(romBuffer, sram)    the same face as retro_core.js's cores:
 *   c.w, c.h, c.rgba, c.frame(draw), c.buttons(player, bits), c.save(), c.load(o), c.sram()
 *
 * The module is the oldest WebAssembly (no sign extension, bulk memory or the like): the car's Node is 8.16. It asks for
 * a few WASI calls; only the clock and writes to the log are real here (and they never pass 64-bit numbers to us, which
 * that Node can't), the rest say "not here". Plain Node 8.
 */
const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, 'gba.wasm');
let compiled = null;

function available() {
    try { return typeof WebAssembly === 'object' && fs.existsSync(FILE); } catch (e) { return false; }
}

/** One instance per game: its own memory, so a game can't see the one before. */
function instantiate(log) {
    if (!compiled) compiled = new WebAssembly.Module(fs.readFileSync(FILE));
    let mem = null;
    const u32 = () => new Uint32Array(mem.buffer);
    const NOSYS = 52, BADF = 8;
    let text = '';
    const env = {
        environ_get: () => 0,
        environ_sizes_get: (count, size) => { const v = u32(); v[count >> 2] = 0; v[size >> 2] = 0; return 0; },
        clock_time_get: () => NOSYS,                       // (its 64-bit argument: never called, see gba_wasm.c)
        fd_close: () => BADF,
        fd_fdstat_get: () => BADF,
        fd_prestat_get: () => BADF,                        // no folders: the module only ever sees memory
        fd_prestat_dir_name: () => BADF,
        fd_seek: () => NOSYS,
        fd_write: (fd, iovs, n, written) => {
            const v = u32(), b = new Uint8Array(mem.buffer);
            let total = 0;
            for (let i = 0; i < n; i++) {
                const p = v[(iovs >> 2) + i * 2], len = v[(iovs >> 2) + i * 2 + 1];
                text += Buffer.from(b.buffer, b.byteOffset + p, len).toString('utf8'); total += len;
            }
            v[written >> 2] = total;
            // whole lines from mGBA go to the app's log (only its errors, at most 40 a game: gba_wasm.c)
            let nl;
            while ((nl = text.indexOf('\n')) >= 0) { const line = text.slice(0, nl); text = text.slice(nl + 1); if (log && line) log('gba: ' + line); }
            return 0;
        },
        poll_oneoff: () => NOSYS,
        proc_exit: (code) => { throw new Error('the Game Boy Advance stopped (' + code + ')'); },
    };
    const inst = new WebAssembly.Instance(compiled, { wasi_snapshot_preview1: env, env: { now_ms: () => Date.now() } });
    mem = inst.exports.memory;
    inst.exports._initialize();
    return inst.exports;
}

// our buttons (retro_core.js BTN) -> the GBA's keys: A 0, B 1, Select 2, Start 3, Right 4, Left 5, Up 6, Down 7, R 8, L 9
const MAP = [[16, 0], [32, 1], [128, 2], [64, 3], [8, 4], [4, 5], [1, 6], [2, 7], [2048, 8], [1024, 9]];

class Core {
    constructor(rom, sram, log) {
        this.sys = 'gba'; this.engine = 'mgba'; this.snd = null;
        const x = this.x = instantiate(log);
        // rom: the game's bytes, or { file } to read it straight into mGBA's memory (0.10.7: no copy of it in JavaScript)
        const romLen = Buffer.isBuffer(rom) ? rom.length : fs.statSync(rom.file).size;
        this.romPtr = x.gba_alloc(romLen);
        if (!this.romPtr) throw new Error('no memory for a ' + Math.round(romLen / 1024) + ' KB game');
        if (Buffer.isBuffer(rom)) new Uint8Array(x.memory.buffer, this.romPtr, romLen).set(rom);
        else {
            const fd = fs.openSync(rom.file, 'r'), into = Buffer.from(x.memory.buffer, this.romPtr, romLen);
            try { let got = 0; while (got < romLen) { const k = fs.readSync(fd, into, got, Math.min(1 << 20, romLen - got), got); if (k <= 0) break; got += k; } }
            finally { fs.closeSync(fd); }
        }
        // the game's own battery save, given before it starts (mGBA's, or the raw bytes the older core kept: the same)
        const d = sram && sram.d ? Buffer.from(sram.d, 'base64') : null;
        let sp = 0;
        if (d && d.length) { sp = x.gba_alloc(d.length); new Uint8Array(x.memory.buffer, sp, d.length).set(d); }
        const ok = x.gba_load(this.romPtr, romLen, sp, d ? d.length : 0);
        if (sp) x.gba_free(sp);                          // (mGBA keeps its own copy)
        if (!ok) throw new Error('the Game Boy Advance would not start this game');
        this.w = x.gba_width(); this.h = x.gba_height();
        this.rgba = new Uint8Array(this.w * this.h * 4);
        for (let i = 3; i < this.rgba.length; i += 4) this.rgba[i] = 255;
    }
    frame(draw) {
        const x = this.x;
        x.gba_frame(draw === false ? 0 : 1);          // not drawn: mGBA skips drawing the frame (the game runs on)
        if (this.snd) {
            const n = x.gba_audio_read();
            if (n) this.snd.pushI16(new Int16Array(x.memory.buffer, x.gba_audio(), n), n);
        }
        if (draw !== false) {
            const p = x.gba_video();
            this.rgba.set(new Uint8Array(x.memory.buffer, p, this.rgba.length));
        }
    }
    /** Sound (0.10.6): mGBA resamples to 16 kHz itself (gba_wasm.c); an older gba.wasm without it stays silent. */
    sound(on) {
        const x = this.x;
        if (!x.gba_sound) { this.snd = null; return; }
        x.gba_sound(on ? 1 : 0);
        this.snd = on ? new (require('./retro_sound').Sound)(16000, 1) : null;
    }
    buttons(player, bits) {
        if (player !== 1) return;
        let k = 0;
        for (let i = 0; i < MAP.length; i++) if (bits & MAP[i][0]) k |= 1 << MAP[i][1];
        this.x.gba_keys(k);
    }
    /** The whole machine (mGBA's own save state), for "carry on where you left off". */
    save() {
        const x = this.x, n = x.gba_state_size(), p = x.gba_alloc(n);
        try {
            if (!x.gba_state_save(p)) return null;
            return { sys: 'gba', engine: 'mgba', s: Buffer.from(new Uint8Array(x.memory.buffer, p, n)).toString('base64') };
        } finally { x.gba_free(p); }
    }
    load(o) {
        if (!(o && o.sys === 'gba' && o.engine === 'mgba' && o.s)) return;      // a save from the older core: start fresh
        const x = this.x, d = Buffer.from(o.s, 'base64'), p = x.gba_alloc(d.length);
        new Uint8Array(x.memory.buffer, p, d.length).set(d);
        x.gba_state_load(p);
        x.gba_free(p);
        x.gba_keys(0);
    }
    sram() {
        const x = this.x, out = x.gba_alloc(4);
        try {
            const n = x.gba_sram(out);
            if (!n) return [];
            const p = new Uint32Array(x.memory.buffer, out, 1)[0];
            return { engine: 'mgba', d: Buffer.from(new Uint8Array(x.memory.buffer, p, n)).toString('base64'), length: n };
        } finally { x.gba_free(out); }
    }
}

module.exports = { available, Core };
