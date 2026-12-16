'use strict';
/**
 * retro.js - the Arcade's Retro section (Dec 13 2026): NES, Game Boy / Game Boy Color (step 1), Game Boy Advance and
 * SNES (step 2) games, played on the centre screen with phones as gamepads. Like G's Games, no games come with it: players send their own from their
 * phone (the Arcade's phone page, "Add a game"), and they are kept on the car.
 *
 *   data/retro/library.json   [{ id, name, sys ('nes' | 'gb' | 'gba' | 'snes'), colour, size, added, played }]
 *   data/retro/roms/<id>      the game files (id: the first 12 hex of the file's SHA-1, so one game is kept once)
 *   data/retro/saves/<id>.json "where you left off": the whole machine, written on quitting, on leaving the screen and
 *                              when the car moves; <id>.sram.json a cartridge's own saved games (its battery memory)
 *
 * Uploads come through the game room as pieces: romstart { u, name, size }, rom { u, i, d (base64, 32 KB) }, romend { u }.
 * The car answers that phone with romprog { pct } and romdone { ok, msg }. The pieces go straight to a file as they
 * come (a big GBA game isn't held in memory twice). A file must be a real NES (iNES), Game Boy, Game Boy Advance or
 * SNES game (header checks in retro_core.js), at most 32 MB; the library at most 256 MB.
 * Players: the first phone in the room is controller 1, the second controller 2 (NES and SNES); others watch.
 * Sound is off. Plain Node 8.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const R = require('./kit/record');
const A = require('./art');
const RetroCore = require('./retro_core');
/** 0.10.7: the garbage collector, once things have settled after a heavy moment (a game added from a phone, a game
 *  started or ended): the car closed the app twice as games started (the log of 0.10.5: the app 88-118 MB, a game's
 *  process up to 151 MB), and what Node hasn't cleaned up yet counts. global.gc where the app has it, else switched on. */
let gcFn = null;
function tidySoon() {
    setTimeout(() => {
        if (!gcFn) {
            if (typeof global.gc === 'function') gcFn = global.gc;
            else { try { require('v8').setFlagsFromString('--expose_gc'); gcFn = require('vm').runInNewContext('gc'); } catch (e) { gcFn = () => {}; } }
        }
        try { gcFn(); } catch (e) { /* ignore */ }
    }, 1500);
}
const SND_CHUNK = 2560;            // samples a chunk of sound for the phone: 0.16 s at 16 kHz (about 6 messages a second)
const SND_CHUNK_FAST = 960;        // 0.06 s, on the kept-open line to the room (link.fast(): 0.10.7)
const RemoteCore = require('./retro_remote');
const Unzip = require('./unzip');
const GAME_EXTS = ['nes', 'gb', 'gbc', 'gba', 'agb', 'sfc', 'smc', 'sms', 'gg'];

const MAX_ROM = 32 * 1024 * 1024, MAX_LIB = 256 * 1024 * 1024;
const IMG = 0x52545230;                  // the pixel image id of the game's picture ('RTR0')
const BACK = 0x52545231;                 // the game again, blurred and dimmed, filling the screen behind it ('RTR1')
// 0.10.11: the game's picture as a video ('RTR2'): its process writes each frame to this file (retro_video.js) and the
// Store's renderer shows the newest at every refresh, without the app; pictures still come to the app, as few as the
// backdrop and the cluster need. Only on a renderer with video (mgu-render 1.2), and a game in its own process.
const VID = 0x52545232, VID_PATH = '/dev/shm/mgu-video-animotion-arcade';
const BACK_H = 40, BACK_MS = 1000;        // its height in pixels (the width follows the screen's shape); redone once a second (0.10.4: 8 a second, but it is only a backdrop)
const SYS = RetroCore.SYS;
const SYS_NAME = {}, SYS_COL = {};
Object.keys(SYS).forEach((k) => { SYS_NAME[k] = SYS[k].name; SYS_COL[k] = SYS[k].col; });
const KIND = RetroCore.kindOf;
const SLOW_MS = 11;                      // while skipping, a drawn frame under 60% of this: draw every frame again
const PER_PAGE = 8;
const FORMATS = 'Add from your phone: NES .nes · Game Boy .gb .gbc · GBA .gba · SNES .sfc .smc · Master System .sms · Game Gear .gg · or a .zip of one · up to 32 MB';

/** 1.2 GB / 48.3 MB / 6.4 MB / 640 KB */
/** For the perf line (0.10.3: the car closed the app twice while a game played, at 127 and 146 MB): the app's
 *  memory, its JavaScript heap and buffers, and the game's process. */
function memLine(childRss) {
    const m = process.memoryUsage(), mb = (v) => Math.round(v / 1048576);
    return 'app ' + mb(m.rss) + ' MB (heap ' + mb(m.heapUsed) + ', buffers ' + mb(m.external) + ')' + (childRss ? ', game ' + mb(childRss) + ' MB' : '');
}
/** Why a game would not start, short, for the car's screen: a SNES cartridge's missing chip (RetroCore.snesCart). */
function whyNot(err) {
    const m = /It (needs [^,]+|is an ExHiROM cartridge|is over 4 MB)/.exec(String(err || ''));
    return m ? ': it ' + m[1] : '';
}
function fmtSize(n) {
    if (n >= 1073741824) return (n / 1073741824).toFixed(1) + ' GB';
    if (n >= 10485760) return Math.round(n / 1048576) + ' MB';
    if (n >= 1048576) return (n / 1048576).toFixed(1) + ' MB';
    return Math.max(n > 0 ? 1 : 0, Math.round(n / 1024)) + ' KB';
}
/** never played / played today / yesterday / 3 days ago / 5 weeks ago */
function ago(t) {
    if (!t) return 'never played';
    const d = Math.floor((Date.now() - t) / 86400000);
    if (d <= 0) return 'played today';
    if (d === 1) return 'played yesterday';
    if (d < 14) return 'played ' + d + ' days ago';
    return 'played ' + Math.floor(d / 7) + ' weeks ago';
}
const COVER_AT = [3, 5, 7, 9, 12];      // seconds into a new game where a cover is tried; the busiest picture wins
const VIEWS = ['fit', 'wide', 'full'];
const VIEW_NAME = { fit: 'ORIGINAL', wide: 'WIDE', full: 'FULL' };

function mkdirs(d) { d.split(path.sep).reduce((a, part) => { const p = a ? path.join(a, part) : (part || path.sep); try { fs.mkdirSync(p); } catch (e) { /* there */ } return p; }, ''); }

class Retro {
    constructor(arcade) {
        this.arcade = arcade; this.ctx = arcade.ctx; this.log = arcade.log;
        RetroCore.log = (m) => this.log.info(m);          // (mGBA's own few words)
        this.dir = path.join(this.ctx.dataDir, 'retro');
        mkdirs(path.join(this.dir, 'roms')); mkdirs(path.join(this.dir, 'saves'));
        this.lib = [];
        try { this.lib = JSON.parse(fs.readFileSync(path.join(this.dir, 'library.json'), 'utf8')).filter((g) => g && g.id && fs.existsSync(path.join(this.dir, 'roms', g.id))); } catch (e) { /* none yet */ }
        this.page = 0; this.confirm = null;
        this.manage = false; this.mpage = 0; this.useDirty = true; this.use = null;
        this.uploads = {};                   // phone slot -> { u, name, size, parts: [], have }
        this.game = null; this.core = null; this.acc = 0; this.frames = 0; this.restartAsk = false;
        this.saveMsg = ''; this.saveMsgAt = 0;
        this.tally = {}; this.tallyGame = '';       // the wins counted from the phones for the game played (tallyAdd)
        mkdirs(path.join(this.dir, 'covers')); mkdirs(path.join(this.dir, 'incoming'));
        try { fs.readdirSync(path.join(this.dir, 'incoming')).forEach((f) => fs.unlinkSync(path.join(this.dir, 'incoming', f))); } catch (e) { /* none */ }
        this.cost = 0; this.skip = false; this.win = null; this.skipAt = 0; this.skipOdd = false;
        this.backAt = 0; this.backOk = false; this.backAspect = 1600 / 690; this.back = null; this.backTmp = null;
        this.covers = {};                    // id -> { img, w, h } once loaded
        this.coverJob = null;                // a game being played in the background for its cover
        this.coverImgSeq = 0;
        this.view = 'fit'; this.menuUntil = 0;
        try { const v = JSON.parse(fs.readFileSync(path.join(this.dir, 'view.json'), 'utf8')).view; if (VIEWS.indexOf(v) >= 0) this.view = v; } catch (e) { /* default */ }
    }

    _saveLib() { try { fs.writeFileSync(path.join(this.dir, 'library.json'), JSON.stringify(this.lib)); } catch (e) { this.log.warn('retro: library not saved: ' + e.message); } }
    /** Space used, per game: its file, its saves (where you left off + its own battery saves) and its cover. Read from the
     *  disk when something changed (added, deleted, saved), not every frame. */
    usage() {
        if (this.use && !this.useDirty) return this.use;
        const size = (f) => { try { return fs.statSync(f).size; } catch (e) { return 0; } };
        const per = {};
        let total = 0;
        this.lib.forEach((g) => {
            const u = { game: g.size || size(path.join(this.dir, 'roms', g.id)), save: size(this._savePath(g.id)) + size(this._sramPath(g.id)), cover: size(this._coverPath(g.id)) };
            u.all = u.game + u.save + u.cover; per[g.id] = u; total += u.all;
        });
        this.use = { per, total, max: MAX_LIB, free: Math.max(0, MAX_LIB - total) };
        this.useDirty = false;
        return this.use;
    }
    _changed() { this.useDirty = true; }
    _libBytes() { return this.usage().total; }
    sorted() { return this.lib.slice().sort((a, b) => (b.played || b.added || 0) - (a.played || a.added || 0)); }
    last() { const s = this.sorted().filter((g) => g.played && fs.existsSync(this._savePath(g.id))); return s[0] || null; }
    _savePath(id) { return path.join(this.dir, 'saves', id + '.json'); }
    _sramPath(id) { return path.join(this.dir, 'saves', id + '.sram.json'); }

    /* ---------- uploads from a phone ---------- */
    message(p, m) {
        const reply = (o) => this.arcade.link.send(Object.assign({ to: p }, o));
        if (m.t === 'romstart') {
            const size = Number(m.size);
            if (!(size > 0x150 && size <= MAX_ROM)) { reply({ t: 'romdone', ok: false, msg: size > MAX_ROM ? 'Too big: 32 MB at most' : 'That isn\'t a game file' }); return; }
            if (this._libBytes() + size > MAX_LIB) { reply({ t: 'romdone', ok: false, msg: 'The car\'s game space is full: delete a game first' }); return; }
            this._dropUpload(p);
            const file = path.join(this.dir, 'incoming', 'p' + p);
            try { fs.writeFileSync(file, Buffer.alloc(0)); } catch (e) { reply({ t: 'romdone', ok: false, msg: 'The car couldn\'t take it: ' + e.message }); return; }
            this.uploads[p] = { u: String(m.u), name: String(m.name || '').slice(0, 80), size, file, n: 0, have: 0 };
            reply({ t: 'romprog', pct: 0 });
            return;
        }
        const up = this.uploads[p];
        if (!up || String(m.u) !== up.u) return;
        if (m.t === 'rom') {
            let b;
            try { b = Buffer.from(String(m.d || ''), 'base64'); } catch (e) { return; }
            if (Number(m.i) !== up.n || up.have + b.length > up.size) { this._dropUpload(p); reply({ t: 'romdone', ok: false, msg: 'A piece went missing: send it again' }); return; }
            try { fs.appendFileSync(up.file, b); } catch (e) { this._dropUpload(p); reply({ t: 'romdone', ok: false, msg: 'The car couldn\'t take it: ' + e.message }); return; }
            up.n++; up.have += b.length;
            if (up.n % 8 === 0) reply({ t: 'romack', u: up.u, i: up.n });     // the phone keeps at most 16 pieces in flight
            const pct = Math.floor(up.have / up.size * 100);
            if (pct >= (up.lastPct || 0) + 10) { up.lastPct = pct; reply({ t: 'romprog', pct }); }
            return;
        }
        if (m.t === 'romend') {
            let buf = null;
            if (up.have === up.size) { try { buf = fs.readFileSync(up.file); } catch (e) { /* below */ } }
            this._dropUpload(p);
            if (!buf || buf.length !== up.size) { reply({ t: 'romdone', ok: false, msg: 'Not all of it arrived: send it again' }); return; }
            const r = this._add(up.name, buf);
            reply({ t: 'romdone', ok: !r.why, msg: r.why || ('Added ' + r.name + ' (' + SYS_NAME[KIND(r)] + ')') });
            this.arcade._lobbyAll();
            buf = null; tidySoon();                     // (the game's bytes, and its pieces as they came: 0.10.7)
        }
    }
    _dropUpload(p) { const up = this.uploads[p]; delete this.uploads[p]; if (up && up.file) { try { fs.unlinkSync(up.file); } catch (e) { /* gone */ } } }
    _add(fileName, buf) {
        if (Unzip.isZip(buf)) {
            // a zipped game: the biggest game file inside (the zip itself is not kept)
            const z = Unzip.pick(buf, GAME_EXTS, MAX_ROM);
            if (z.why) return { why: z.why };
            if (this._libBytes() + z.data.length > MAX_LIB) return { why: 'The car\'s game space is full: delete a game first' };
            fileName = z.name; buf = z.data;
        }
        const sys = RetroCore.sysOf(fileName, buf);
        if (!sys) return { why: 'Not a game file the Arcade can play (NES, Game Boy, GBA, SNES, Master System, Game Gear)' };
        const id = crypto.createHash('sha1').update(buf).digest('hex').slice(0, 12);
        const old = this.lib.find((g) => g.id === id);
        if (old && fs.existsSync(path.join(this.dir, 'roms', id))) return { name: old.name, sys: old.sys, colour: old.colour };
        if (old) this.lib = this.lib.filter((g) => g.id !== id);       // its file had gone: kept again below
        mkdirs(path.join(this.dir, 'roms')); mkdirs(path.join(this.dir, 'saves'));
        let name = String(fileName || '').replace(/\.[^.]*$/, '').replace(/[_]+/g, ' ').replace(/\s*[([].*?[)\]]/g, '').trim();
        if (!name) name = RetroCore.title(sys, buf);
        name = (name || 'Game').slice(0, 40);
        try { fs.writeFileSync(path.join(this.dir, 'roms', id), buf); } catch (e) { return { why: 'The car couldn\'t keep it: ' + e.message }; }
        const cart = sys === 'snes' ? RetroCore.snesCart(buf) : null;
        if (cart && cart.needs) { this.log.info('retro: not added ' + name + ': SNES cartridge ' + cart.text); return { why: name + ': ' + cart.needs }; }
        const g = { id, name, sys, colour: sys === 'gb' && RetroCore.isColour(buf), size: buf.length, added: Date.now(), played: 0 };
        this.lib.push(g); this._saveLib(); this._changed();
        try { fs.unlinkSync(this._coverPath(id)); } catch (e) { /* none */ } delete this.covers[id];
        this.log.info('retro: added ' + name + ' (' + sys + ', ' + Math.round(buf.length / 1024) + ' KB)');
        return g;
    }
    /* ---------- covers: a picture of the game for its card ---------- */
    _coverPath(id) { return path.join(this.dir, 'covers', id + '.rgba'); }
    /** A game's cover as a pixel image, read once ({ img, w, h }), or null while it has none. */
    cover(id) {
        if (this.covers[id] !== undefined) return this.covers[id];
        let c = null;
        try {
            const b = fs.readFileSync(this._coverPath(id)), w = b.readUInt16LE(0), h = b.readUInt16LE(2);
            if (b.length === 4 + w * h * 4) { c = { img: 0x52540000 + (++this.coverImgSeq), w, h }; R.setImage(c.img, w, h, new Uint8Array(b.buffer, b.byteOffset + 4, w * h * 4)); }
        } catch (e) { /* none yet */ }
        this.covers[id] = c;
        return c;
    }
    _keepCover(id, w, h, rgba) {
        const b = Buffer.alloc(4 + w * h * 4);
        b.writeUInt16LE(w, 0); b.writeUInt16LE(h, 2); Buffer.from(rgba.buffer, rgba.byteOffset, w * h * 4).copy(b, 4);
        try { fs.writeFileSync(this._coverPath(id), b); } catch (e) { this.log.warn('retro: cover not kept: ' + e.message); return; }
        delete this.covers[id]; this._changed();
    }
    /** How much is going on in a picture: distinct colours and how far they spread (a blank or black screen scores 0). */
    _busy(rgba) {
        const seen = {}; let n = 0, sum = 0, sum2 = 0, k = 0;
        for (let i = 0; i < rgba.length; i += 16) {
            const v = (rgba[i] << 16) | (rgba[i + 1] << 8) | rgba[i + 2];
            if (!seen[v]) { seen[v] = 1; n++; }
            const l = rgba[i] * 0.3 + rgba[i + 1] * 0.59 + rgba[i + 2] * 0.11; sum += l; sum2 += l * l; k++;
        }
        const mean = sum / k, sd = Math.sqrt(Math.max(0, sum2 / k - mean * mean));
        return Math.min(n, 24) * 4 + sd;
    }
    /** The next game without a cover: played in the background a few frames each tick (never all at once: the car's
     *  screen keeps drawing), the busiest of its pictures at COVER_AT kept. */
    _coverWork() {
        if (!this.coverJob) {
            const g = this.lib.find((x) => !fs.existsSync(this._coverPath(x.id)) && !(this.coverFailed || {})[x.id]);
            if (!g) return;
            try {
                const core = RetroCore.open(g.sys, fs.readFileSync(path.join(this.dir, 'roms', g.id)));
                this.coverJob = { g, core, f: 0, best: -1, pic: null };
            } catch (e) { (this.coverFailed = this.coverFailed || {})[g.id] = true; return; }
        }
        const j = this.coverJob, fps = SYS[j.g.sys].fps, last = Math.round(COVER_AT[COVER_AT.length - 1] * fps);
        try {
            const t0 = Date.now();
            for (let k = 0; k < 40 && j.f <= last && (k < 1 || Date.now() - t0 < 4); k++, j.f++) {
                const at = COVER_AT.some((s) => Math.round(s * fps) === j.f);
                j.core.frame(at);
                if (at) {
                    const b = this._busy(j.core.rgba);
                    if (b > j.best) { j.best = b; j.pic = Uint8Array.from(j.core.rgba); }
                }
            }
        } catch (e) { (this.coverFailed = this.coverFailed || {})[j.g.id] = true; this.coverJob = null; return; }
        if (j.f > last) {
            if (j.pic && j.best > 0) { this._keepCover(j.g.id, j.core.w, j.core.h, j.pic); this.log.info('retro: cover made for ' + j.g.name); }
            else (this.coverFailed = this.coverFailed || {})[j.g.id] = true;
            this.coverJob = null;
        }
    }
    /** While playing: the picture on screen now becomes the game's cover. */
    useAsCover() {
        if (!this.core || !this.game || !this.frames) return;
        this._keepCover(this.game.id, this.core.w, this.core.h, this.core.rgba);
        this.saveMsg = 'Cover saved'; this.saveMsgAt = Date.now();
    }
    /** Background work while nothing is being played (the lobby): covers. */
    idle() { if (!this.core) this._coverWork(); }

    /* ---------- the picture's shape ---------- */
    nextView() {
        this.view = VIEWS[(VIEWS.indexOf(this.view) + 1) % VIEWS.length];
        this.menuUntil = this.view === 'full' ? Date.now() + 3000 : 0;
        try { fs.writeFileSync(path.join(this.dir, 'view.json'), JSON.stringify({ view: this.view })); } catch (e) { /* kept for now */ }
    }

    remove(id) {
        if (this.game && this.game.id === id) return;
        this.lib = this.lib.filter((g) => g.id !== id); this._saveLib();
        [path.join(this.dir, 'roms', id), this._savePath(id), this._sramPath(id), this._coverPath(id)].forEach((f) => { try { fs.unlinkSync(f); } catch (e) { /* gone */ } });
        this.confirm = null; this._changed();
        this.arcade._lobbyAll();
    }

    /** Forget where a game was left off (and its own battery saves): it starts afresh next time. */
    removeSave(id) {
        if (this.game && this.game.id === id) return;
        [this._savePath(id), this._sramPath(id)].forEach((f) => { try { fs.unlinkSync(f); } catch (e) { /* gone */ } });
        this.confirm = null; this._changed();
        this.arcade._lobbyAll();
    }
    /** A tap asks, a second tap (within 4 s) does it. */
    _ask(key, fn) {
        if (this.confirm === key) { this.confirm = null; fn(); return; }
        this.confirm = key; setTimeout(() => { if (this.confirm === key) this.confirm = null; }, 4000);
    }

    /* ---------- playing ---------- */
    play(id, fresh) {
        const g = this.lib.find((x) => x.id === id);
        if (!g) return false;
        this._vidStop();
        if (this.core && this.core.remote) this.core.close('');
        if (!this.inProc && !process.env.ARCADE_INPROC) return this._playRemote(g, fresh);
        return this._playHere(g, fresh);
    }
    /** The game in its own process (retro_worker.js) on another core: this app only shows its pictures. If that
     *  process can't run on this car, the game plays here instead (and so do the next ones). */
    _playRemote(g, fresh) {
        const id = g.id;
        const core = new RemoteCore({ sys: g.sys, rom: path.join(this.dir, 'roms', id), sram: this._sramPath(id), state: this._savePath(id), fresh: !!fresh },
            this.log, (ev, m) => {
                if (ev === 'saved') {                           // (also after quitting: its process saves, then goes)
                    if (m.ok) { if (this.core === core) { this.saveMsg = 'Saved'; this.saveMsgAt = Date.now(); this._changed(); } this.log.info('retro: saved ' + g.name + (m.why ? ' (' + m.why + ')' : '')); }
                    else this.log.warn('retro: save failed: ' + m.err);
                    return;
                }
                if (this.core !== core) return;
                if (ev === 'aud') { this._aud(m); return; }
                if (ev === 'started') {
                    this.sndOn = null; this.soundCheck(true); tidySoon();
                    this.log.info('retro: playing ' + g.name + (fresh ? ' from the start' : '') + ' (own process'
                        + (g.sys === 'gba' ? (core.engine === 'mgba' ? ', mGBA' : ', the JavaScript GBA core: ' + (core.why || '?')) : '') + ')');
                } else if (ev === 'failed') {
                    if (core.spawnFailed) {
                        this.log.warn('retro: the game\'s own process ' + core.err + '; playing it in the app');
                        this.inProc = true; core.close('');
                        this.core = null; this._playHere(g, fresh); this._changed();
                    } else {
                        this.log.error('retro: ' + g.name + (core.started ? ' stopped: ' : ' would not start: ') + core.err);
                        core.close('');
                        this.core = null; this.saveMsg = core.started ? 'The game stopped' : g.name + ' would not start' + whyNot(core.err); this.saveMsgAt = Date.now() + 6000; this._changed();
                    }
                } else if (ev === 'video') {
                    const v = this.vid;
                    if (!v || m.off) return;
                    if (m.ok) {
                        v.on = true; v.w = m.w; v.h = m.h; R.setVideo(VID, VID_PATH); this._changed();
                        if (!this.vidSaid) { this.vidSaid = true; this.log.info('retro: the game\'s picture straight to the screen (a ' + m.w + 'x' + m.h + ' video from its process)'); }
                    } else { this.vidOff = true; this._vidStop(m.err); this.log.warn('retro: no video for the screen (' + m.err + '): its pictures through the app'); }
                } else if (ev === 'perf') { this.rperf = m; this._perfLine(); }
                else if (ev === 'diag') this.log.warn('retro: ' + g.name + ' still one colour after 15 s: ' + m.text);
                else if (ev === 'pace' && this.core === core) this.arcade.screens.pace(m.ran / Math.max(0.5, m.span), SYS[g.sys].fps);
            });
        this.core = core; this.game = g; this.acc = 0; this.frames = 0; this.restartAsk = false; this.backOk = false; this.backAt = 0; this.perf = null; this.dtAvg = 0;
        this.cost = 0; this.skip = false; this.win = null; this.skipAt = 0; this.rperf = null; this.wasMoving = false; this.oneSaid = false; this.oneFrom = 0; this.vidSaid = false; this.picWait = false;
        if (this.tallyGame !== g.id) { this.tally = {}; this.tallyGame = g.id; }
        g.played = Date.now(); this._saveLib();
        return true;
    }
    _playHere(g, fresh) {
        const id = g.id;
        try {
            const rom = fs.readFileSync(path.join(this.dir, 'roms', id));
            let sram = null;
            try { sram = JSON.parse(fs.readFileSync(this._sramPath(id), 'utf8')); } catch (e) { /* none */ }
            const core = RetroCore.open(g.sys, rom, sram && sram.length ? sram : null);
            if (!fresh) { try { core.load(JSON.parse(fs.readFileSync(this._savePath(id), 'utf8'))); } catch (e) { /* no save: from the start */ } }
            this.core = core; this.game = g; this.acc = 0; this.frames = 0; this.restartAsk = false; this.backOk = false; this.backAt = 0; this.perf = null; this.dtAvg = 0;
            this.cost = 0; this.skip = false; this.oneSaid = false; this.oneFrom = 0;
            if (this.tallyGame !== g.id) { this.tally = {}; this.tallyGame = g.id; }
            g.played = Date.now(); this._saveLib();
            this.sndOn = null; this.soundCheck(true);
            this.log.info('retro: playing ' + g.name + (fresh ? ' from the start' : '') + (this.inProc ? ' (in the app)' : '') + (g.sys === 'gba' ? (core.engine === 'mgba' ? ' (mGBA)' : ' (the JavaScript GBA core: ' + (RetroCore.gbaWhy || '?') + ')') : ''));
            return true;
        } catch (e) {
            this.log.error('retro: ' + g.name + ' would not start: ' + (e && e.stack || e));
            this.core = null; this.game = null;
            this.saveMsg = g.name + ' would not start' + whyNot(e && e.message); this.saveMsgAt = Date.now() + 6000;
            return false;
        }
    }
    /** 0.10.6 (the owner: "i want retro audio"): the game's sound goes to one phone, as its speaker: the one that asked
     *  last ("Play sound here" over its gamepad, 'sndhere'), else the first player's, of those with their speaker button
     *  on; none, and the game makes no sound at all (it costs its process a little: 0.1 ms a frame on the GBA, 1.5 on the
     *  Master System). The phone plays it a quarter of a second behind (the line to it, and a little kept in hand). */
    soundTo() {
        const on = this.arcade._on().filter((pl) => pl.snd !== false);
        if (!on.length) return 0;
        if (this.sndWant && on.some((pl) => pl.p === this.sndWant)) return this.sndWant;
        return on[0].p;
    }
    soundCheck(force) {
        const p = this.game && this.core ? this.soundTo() : 0;
        if (!force && p === this.sndP && (p > 0) === this.sndOn) return;
        const was = this.sndP;
        this.sndP = p;
        if (this.core && this.core.sound && (force || (p > 0) !== this.sndOn)) { this.sndFast = this.arcade.link.fast(); this.core.sound(p > 0, this._chunk()); this.sndOn = p > 0; }
        if (p !== was) {
            const pl = this.arcade.players[p];
            if (this.game) this.log.info('retro: sound ' + (p ? 'to ' + (pl ? pl.name : 'P' + p) + '\'s phone' : 'off (no phone with its speaker on)'));
            [was, p].forEach((x) => { if (x && this.arcade.view === 'retro') this.arcade._phoneMode(x); });
            this.sndSent = 0; this.sndAt = Date.now();
        }
    }
    /** samples a chunk of sound: small on the kept-open line to the room (sent at once: less to wait for), bigger when
     *  each message is a request (0.10.7) */
    _chunk() { return this.sndFast ? SND_CHUNK_FAST : SND_CHUNK; }
    soundHere(p) { this.sndWant = p; const pl = this.arcade.players[p]; if (pl) pl.snd = true; this.soundCheck(); }
    _aud(m) {
        if (!this.sndP || !m || !m.d) return;
        this.arcade.link.send({ to: this.sndP, t: 'aud', d: m.d, n: m.n, sp: m.sp || 1 });
        this.sndSent = (this.sndSent || 0) + m.d.length;
    }

    /** Where you left off, kept now (quitting, the car moving, the app going). */
    save(why) {
        if (!this.core || !this.game) return;
        if (this.core.remote) { this.core.saveNow(why); return; }       // its process writes them ('saved')
        try {
            fs.writeFileSync(this._savePath(this.game.id), JSON.stringify(this.core.save()));
            if (this.core.sram) { const s = this.core.sram(); if (s && s.length) fs.writeFileSync(this._sramPath(this.game.id), JSON.stringify(s)); }
            this.saveMsg = 'Saved'; this.saveMsgAt = Date.now(); this._changed();
            this.log.info('retro: saved ' + this.game.name + (why ? ' (' + why + ')' : ''));
        } catch (e) { this.log.warn('retro: save failed: ' + e.message); }
    }
    stop() { tidySoon(); this._vidStop(); if (this.core && this.core.remote) this.core.close('closing'); else this.save('closing'); this.core = null; this.game = null; this.sndP = 0; this.sndOn = null; }
    /** Back to the lobby: where the game was kept first. */
    quit() { tidySoon(); this._vidStop(); if (this.core && this.core.remote) this.core.close('quit'); else this.save('quit'); this.core = null; this.game = null; this.sndP = 0; this.sndOn = null; }
    restart() { if (this.game) { const id = this.game.id; this._vidStop(); if (this.core && this.core.remote) this.core.close(''); this.core = null; this.play(id, true); } }

    /** Controller 1 and 2: the first two phones in the room. */
    /** The cluster's scoreboard (cluster_hud.js): the game, and who holds which controller. */
    board() {
        if (!this.game) return null;
        const sy = SYS[KIND(this.game)] || {};
        return { title: 'Retro  ·  ' + (sy.name || ''), note: this.game.name, sys: sy.name || '', retro: true, aspect: this.aspect(),
            rows: this.arcade._on().map((pl) => { const c = this.controllerOf(pl.p), w = this.tally[pl.p] || 0;
                return { name: pl.name, color: pl.color, big: String(w), small: c ? 'P' + c : 'Watching', wins: w, on: c === 1 }; }) };
    }
    /** The wins counted from the phones while a game is played ("WON +1"): kept while the same game is played again,
     *  new for another game. d: +1 or -1. Each phone is told its own. */
    tallyAdd(p, d) {
        if (!this.game || !this.arcade.players[p]) return;
        const w = Math.max(0, Math.min(99, (this.tally[p] || 0) + (Number(d) < 0 ? -1 : 1)));
        if (w === (this.tally[p] || 0)) return;
        this.tally[p] = w;
        this.log.info('retro: ' + this.arcade.players[p].name + ' ' + (Number(d) < 0 ? 'takes a win back' : 'won') + ': ' + w);
        if (Number(d) > 0) this.arcade.screens.flash(this.arcade.players[p].name + ' wins', this.arcade.players[p].color, this.game.name + '  ·  ' + w + (w === 1 ? ' win' : ' wins'));
        this.arcade.api.send(p, { t: 'tally', wins: w });
    }
    /** The shape the game is shown at on the cluster: its console's own (the NES as a TV showed it, 4:3 ...). */
    aspect() { return this.game ? SYS[this.game.sys].aspect : 4 / 3; }
    controllerOf(p) { const on = this.arcade._on(); const i = on.findIndex((x) => x.p === p); return i >= 0 && this.game && i < SYS[this.game.sys].players ? i + 1 : 0; }
    input(p, d) {
        if (!this.core || !d) return;
        const c = this.controllerOf(p), bits = Number(d.b) & 4095;
        if (c) this.core.buttons(c, bits);
    }
    phoneMode(p) {
        if (!this.game) return null;
        const c = this.controllerOf(p);
        const sy = SYS[KIND(this.game)];
        if (!c) return { mode: 'wait', text: 'Watching ' + this.game.name, sub: sy.players > 1 ? 'Two players can play at once.' : 'The ' + sy.name + ' has one player.', snd: this.sndP === p ? 1 : 0 };
        return { mode: 'pad', sys: this.game.sys, kind: KIND(this.game), pad: sy.pad, text: this.game.name, sub: 'Player ' + c, wins: this.tally[p] || 0, snd: this.sndP === p ? 1 : 0 };
    }

    /** The console's clock: about 60 frames a second, frozen while the car moves. Only the last frame of a tick is
     *  drawn; when the console costs too much to draw every frame (the SNES on a slow day), every other one is. */
    tick(dt, moving) {
        if (!this.core) return;
        if (this.sndOn && this.core.sound && this.arcade.link.fast() !== this.sndFast) { this.sndFast = this.arcade.link.fast(); this.core.sound(true, this._chunk()); }
        if (this.core.remote) {
            const c = this.core;
            if (moving !== this.wasMoving) { this.wasMoving = moving; c.pause(moving, moving ? 'the car moved' : ''); }
            this._perfTick(dt, 0);
            const now = Date.now(), vid = !!(this.vid && this.vid.on);
            if (c.frame && c.rgba) {
                this.perf.shown++; this.frames++;              // (pictures shown: its process keeps its own count and saves)
                R.setImage(IMG, c.w, c.h, c.rgba);
                // with the video on, the next picture only when the backdrop or the cluster wants one
                if (vid) { c.take(); this.picAt = now; this.picWait = true; } else { c.ack(); this.picWait = false; }
                if (now - this.backAt >= BACK_MS) { this.backAt = now; this._blurBack(); }
            }
            if (this.picWait && (!vid || now - this.picAt >= this._picMs())) { this.picWait = false; c.askPic(); }
            this._vidSync();
            return;
        }
        if (moving) { if (!this.pausedSaved) { this.pausedSaved = true; this.save('the car moved'); } this.acc = 0; return; }
        this.pausedSaved = false;
        const per = 1 / SYS[this.game.sys].fps;
        this.acc += dt;
        let n = 0, drew = false, want;
        // in step with the screen: when this tick came about one console frame after the last (the renderer's 60 a
        // second), run exactly one, so the picture moves the same amount every time instead of 0, 1, 2 frames
        // (the judder of a loop whose ticks wobble round 16.7 ms); otherwise catch up by the clock, up to 3
        // (only while the loop's own pace is that of the console: on a slower loop this would slow the game down)
        this.dtAvg = this.dtAvg ? this.dtAvg * 0.9 + dt * 0.1 : dt;
        if (Math.abs(this.dtAvg - per) < per * 0.12 && this.acc > per * 0.5 && this.acc < per * 1.5) { want = 1; this.acc = per + Math.max(-per * 0.5, Math.min(per * 0.5, this.acc - per)); }
        else want = Math.min(3, Math.floor(this.acc / per));
        this._perfTick(dt, want);
        while (n < want) {
            const draw = n === want - 1 && !(this.skip && (this.skipOdd = !this.skipOdd));
            const t0 = Date.now();
            try { this.core.frame(draw); } catch (e) { this.log.error('retro: the game stopped: ' + (e && e.message || e)); this.core = null; this.saveMsg = 'The game stopped'; this.saveMsgAt = Date.now(); return; }
            if (this.core.snd && this.core.snd.avail() >= this._chunk()) { const k = this.core.snd.take(); if (k) this._aud(k); }
            if (draw) { drew = true; this.cost = this.cost * 0.95 + (Date.now() - t0) * 0.05; }
            this.acc -= per; n++; this.frames++;
        }
        if (this.acc > per * 3) this.acc = 0;          // a slow moment: carry on from now, not race to catch up
        // every other frame is drawn only when the game falls behind (under 93% of its frames a second over 2 s), not
        // because a frame looks dear: mGBA's ~10 ms a frame on the car is nearly all the game itself and it kept up
        // (59.7 a second), so halving the drawing only halved what was shown (37 -> 20 a second; 0.9.7's log).
        // While skipping and keeping up, drawing every frame is tried again after 20 s (or at once when drawing is cheap).
        const nowW = Date.now(), w = this.win || (this.win = { at: nowW, ran: 0 });
        w.ran += n;
        if (nowW - w.at >= 2000) {
            const rate = w.ran * 1000 / (nowW - w.at), fps = SYS[this.game.sys].fps, behind = rate < fps * 0.93, was = this.skip;
            this.arcade.screens.pace(rate, fps);
            if (!this.skip && behind && this.frames > 120) { this.skip = true; this.skipAt = nowW; }
            else if (this.skip && !behind && (this.cost < SLOW_MS * 0.6 || nowW - this.skipAt > 20000)) this.skip = false;
            if (was !== this.skip) this.log.info('retro: ' + (this.skip ? 'drawing every other frame' : 'drawing every frame') + ' (' + rate.toFixed(1) + ' frames a second, ' + this.cost.toFixed(1) + ' ms a drawn frame)');
            this.win = { at: nowW, ran: 0 };
        }
        if (drew) {
            this.perf.shown++;
            R.setImage(IMG, this.core.w, this.core.h, this.core.rgba);
            const now = Date.now();
            if (now - this.backAt >= BACK_MS) { this.backAt = now; this._blurBack(); }
        }
    }
    /** ms between the pictures the app takes while the video is on: the cluster's rate when it shows the game,
     *  else the backdrop's (once a second) */
    _picMs() {
        const m = this.arcade.screens && this.arcade.screens.picMs ? this.arcade.screens.picMs() : 0;
        return m > 0 ? Math.min(m, BACK_MS) : BACK_MS;
    }
    /** 0.10.11: the video wanted: a game in its own process, started, on a renderer that shows videos */
    _vidWanted() {
        const c = this.core;
        if (!c || !c.remote || !c.started || c.gone || c.err || this.vidOff || process.env.ARCADE_NO_VIDEO) return false;
        const d = this.ctx.display, g = d && d.gpu;
        return !!(g && g.canVideo && g.canVideo());
    }
    _vidSync() {
        const want = this._vidWanted(), v = this.vid;
        if (want && !v) {
            const g = this.ctx.display.gpu;
            if (this.vidGpu !== g) {
                this.vidGpu = g;
                g.on('fault', (text) => {
                    if (this.vidGpu !== g || !this.vid || !/^video/i.test(text)) return;
                    this.vidOff = true; this._vidStop('the renderer: ' + text);
                });
            }
            this.vid = { on: false, a: this.vidA || this.aspect() };
            this.core.video(VID_PATH, this.vid.a);
            return;
        }
        if (!want && v) { this._vidStop(); return; }
        if (v && this.vidA && Math.abs(v.a - this.vidA) > 1e-3) { v.a = this.vidA; this.core.vshape(v.a); }
    }
    /** pictures through the app again (the game stopped, the renderer went or would not take it: why) */
    _vidStop(why) {
        const v = this.vid;
        if (!v) return;
        this.vid = null;
        R.setVideo(VID, null);
        const g = this.ctx.display && this.ctx.display.gpu;
        if (g && g.dropVideo) g.dropVideo(VID);
        const c = this.core;
        if (c && c.remote && !c.gone && !c.closing) { c.video(null); this.picWait = false; c.askPic(); }
        if (v.on && why) this.log.info('retro: the game\'s picture through the app again (' + why + ')');
        this._changed();
    }

    /** Every 10 s while a game plays, one log line: how many console frames ran and were shown a second, what one
     *  costs, how evenly the loop ticks, and the phones' round trips (the delay meter): what a car log needs to tell
     *  slow drawing from a slow line. */
    _perfTick(dt, want) {
        const pf = this.perf || (this.perf = { at: Date.now(), ran: 0, shown: 0, gaps: 0, gapSum: 0, gapMax: 0, costMax: 0 });
        pf.ran += want; pf.gaps++; pf.gapSum += dt; if (dt > pf.gapMax) pf.gapMax = dt;
        if (this.core && this.core.remote) return;           // its line is written when its process reports (_perfLine)
        const now = Date.now(), span = (now - pf.at) / 1000;
        if (span < 10) return;
        const lat = this.arcade.latReport ? this.arcade.latReport() : '';
        this.log.info('retro perf: ' + SYS[KIND(this.game)].label + ' ' + (pf.ran / span).toFixed(1) + ' frames a second run, ' + (pf.shown / span).toFixed(1) + ' shown'
            + ' (a shown frame ' + this.cost.toFixed(1) + ' ms' + (this.skip ? ', every other frame' : '') + '), loop every ' + (pf.gapSum / Math.max(1, pf.gaps) * 1000).toFixed(1) + ' ms (longest ' + Math.round(pf.gapMax * 1000) + ')'
            + (lat ? ', phone round trip ' + lat : '') + ', memory ' + memLine());
        this.perf = { at: now, ran: 0, shown: 0, gaps: 0, gapSum: 0, gapMax: 0, costMax: 0 };
    }
    /** A game in its own process: every 10 s it says what it ran and what a frame cost; with what this app showed and
     *  how its loop ticked, that is the line. */
    _perfLine() {
        const r = this.rperf, pf = this.perf;
        if (!r || !pf || !this.game) return;
        const now = Date.now(), span = Math.max(0.5, (now - pf.at) / 1000), lat = this.arcade.latReport ? this.arcade.latReport() : '';
        this.log.info('retro perf: ' + SYS[KIND(this.game)].label + ' (own process) ' + (r.ran / r.span).toFixed(1) + ' frames a second run (a frame ' + r.cost.toFixed(1) + ' ms), '
            + (r.video ? (r.drawn / r.span).toFixed(1) + ' to the screen as a ' + r.video.w + 'x' + r.video.h + ' video (' + r.video.ms.toFixed(1) + ' ms a frame), ' + (pf.shown / span).toFixed(1) + ' pictures to the app'
                : (pf.shown / span).toFixed(1) + ' shown') + ', loop every ' + (pf.gapSum / Math.max(1, pf.gaps) * 1000).toFixed(1) + ' ms (longest ' + Math.round(pf.gapMax * 1000) + ')'
            + (lat ? ', phone round trip ' + lat : '') + ', memory ' + memLine(r.rss)
            + (this.sndP ? ', sound to P' + this.sndP + ' ' + Math.round((this.sndSent || 0) / 1024 / Math.max(1, (now - (this.sndAt || now)) / 1000)) + ' KB/s' : ', no sound'));
        this.perf = { at: now, ran: 0, shown: 0, gaps: 0, gapSum: 0, gapMax: 0, costMax: 0 };
    }
    /** For the log: a game whose picture stays one colour for 15 s after it starts (a black screen: a game this
     *  player can't run, or one waiting for a button), said once a game. 64 samples, about 8 times a second. */
    _oneColour(src, w, h) {
        if (this.oneSaid || !src || !w || !h) return;
        const now = Date.now();
        if (!this.oneFrom) this.oneFrom = now;
        let same = true;
        const first = src[0] | (src[1] << 8) | (src[2] << 16);
        for (let k = 1; k < 64 && same; k++) {
            const i = ((((k >> 3) + 0.5) * h / 8 | 0) * w + (((k & 7) + 0.5) * w / 8 | 0)) * 4;
            if ((src[i] | (src[i + 1] << 8) | (src[i + 2] << 16)) !== first) same = false;
        }
        if (!same) { this.oneSaid = true; return; }          // a real picture: nothing to say for this game
        if (now - this.oneFrom >= 15000) {
            this.oneSaid = true;
            const hex = '#' + [src[0], src[1], src[2]].map((v) => (v < 16 ? '0' : '') + v.toString(16)).join('');
            this.log.warn('retro: ' + (this.game ? this.game.name : 'the game') + '\'s picture has been one colour (' + hex + ') for 15 s since it started'
                + (this.arcade._on().length ? '' : ' (no phone is connected to press a button)'));
        }
    }
    /** The picture behind the game: the middle of the game's picture, shaped like the screen, shrunk to BACK_H rows,
     *  blurred (two box blurs each way) and dimmed. A small picture, scaled up by the screen: under a millisecond. */
    _blurBack() {
        const core = this.core, sw = core.w, sh = core.h, src = core.rgba;
        this._oneColour(src, sw, sh);
        const bh = BACK_H, bw = Math.max(8, Math.min(160, Math.round(bh * this.backAspect)));
        if (!this.back || this.back.length !== bw * bh * 4) { this.back = new Uint8Array(bw * bh * 4); this.backTmp = new Float32Array(bw * bh * 3); }
        const out = this.back, t = this.backTmp;
        // the part of the game picture shaped like the screen (its middle), averaged into bw x bh blocks (4 samples each)
        let cw = sw, ch = sw * bh / bw;
        if (ch > sh) { ch = sh; cw = sh * bw / bh; }
        const ox = (sw - cw) / 2, oy = (sh - ch) / 2, kx = cw / bw, ky = ch / bh;
        for (let y = 0; y < bh; y++) {
            for (let x = 0; x < bw; x++) {
                let r = 0, g = 0, b = 0;
                for (let s2 = 0; s2 < 4; s2++) {
                    const px = Math.min(sw - 1, (ox + (x + 0.25 + (s2 & 1) * 0.5) * kx) | 0), py = Math.min(sh - 1, (oy + (y + 0.25 + (s2 >> 1) * 0.5) * ky) | 0);
                    const i = (py * sw + px) * 4;
                    r += src[i]; g += src[i + 1]; b += src[i + 2];
                }
                const o = (y * bw + x) * 3;
                t[o] = r / 4; t[o + 1] = g / 4; t[o + 2] = b / 4;
            }
        }
        if (!this.backLine || this.backLine.length < Math.max(bw, bh) * 3) this.backLine = new Float32Array(Math.max(bw, bh) * 3);
        const line = this.backLine;
        const blur = (n, stride, start) => {          // a box blur (radius 2) along one row or column of t, in place
            for (let i = 0; i < n; i++) { const o = (start + i * stride) * 3; line[i * 3] = t[o]; line[i * 3 + 1] = t[o + 1]; line[i * 3 + 2] = t[o + 2]; }
            for (let i = 0; i < n; i++) {
                let r = 0, g = 0, b = 0, c = 0;
                for (let k = -2; k <= 2; k++) { const j = i + k; if (j < 0 || j >= n) continue; r += line[j * 3]; g += line[j * 3 + 1]; b += line[j * 3 + 2]; c++; }
                const o = (start + i * stride) * 3; t[o] = r / c; t[o + 1] = g / c; t[o + 2] = b / c;
            }
        };
        for (let pass = 0; pass < 2; pass++) {
            for (let y = 0; y < bh; y++) blur(bw, 1, y * bw);
            for (let x = 0; x < bw; x++) blur(bh, bw, x);
        }
        // dimmed to 45% and tinted toward the Arcade's purple, so the game and the buttons stay what you look at
        for (let i = 0, o = 0; i < bw * bh; i++, o += 4) {
            out[o] = t[i * 3] * 0.45 + 13 * 0.55; out[o + 1] = t[i * 3 + 1] * 0.45 + 8 * 0.55; out[o + 2] = t[i * 3 + 2] * 0.45 + 32 * 0.55; out[o + 3] = 255;
        }
        R.setImage(BACK, bw, bh, out);
        this.backOk = true;
    }

    /* ---------- drawing ---------- */
    /** The game across the middle, its name and controllers on the left, its buttons on the right. */
    render(cv, box) {
        // behind the game: the game itself, blurred and dimmed, filling the space round it (plain dark until it has run)
        const ax = box.x - 14, ay = box.y - 44, aw = 1600, ah = box.h + 100;
        this.backAspect = aw / ah;
        if (this.core && this.frames && this.backOk) { cv.image(BACK, ax, ay, aw, ah); cv.fillRect(ax, ay, aw, ah, '#05030d40'); }
        else cv.fillRect(ax, ay, aw, ah, '#05030d');
        const g = this.game;
        if (!this.core) { A.banner(cv, box.x + box.w / 2, box.y + box.h / 2, 'GAME STOPPED', A.C.red, this.saveMsg || ''); this._sideButtons(cv, box); return; }
        // the picture: Original (the console's own shape: the NES as a TV showed it, 4:3; the Game Boy 10:9), Wide (16:9)
        // or Full (the whole screen, the buttons hidden until Menu is tapped)
        const full = this.view === 'full', panels = !full || Date.now() < this.menuUntil;
        const aspect = this.view === 'wide' ? 16 / 9 : full ? box.w / box.h : SYS[g.sys].aspect;
        let h = box.h, w = h * aspect;
        const maxW = full ? box.w : box.w - 520;
        if (w > maxW) { w = maxW; h = Math.min(box.h, w / aspect); }
        const x = box.x + (box.w - w) / 2, y = box.y + (box.h - h) / 2;
        this.vidA = Math.round(w / h * 1000) / 1000;          // (the video's shape: the renderer keeps it)
        if (!full) cv.roundRect(x - 10, y - 10, w + 20, h + 20, 14, '#1a1236');
        if (this.frames && this.vid && this.vid.on && cv.video) cv.video(VID, x, y, w, h, 0);
        else if (this.frames) cv.image(IMG, x, y, w, h);
        else cv.text('Starting…', x + w / 2, y + h / 2, 28, A.C.dim, A.T({ align: 'center' }));
        if (!panels) {
            // Full: a small Menu pill brings the buttons back for a few seconds
            cv.roundRect(box.x + 8, box.y + 8, 110, 40, 20, '#0d0820aa');
            cv.text('Menu', box.x + 63, box.y + 35, 18, A.C.txt, A.T({ align: 'center' }));
            cv.target(box.x, box.y, 130, 56, () => { this.menuUntil = Date.now() + 5000; }, 'retro:menu', 20);
            return;
        }
        if (full) cv.fillRect(box.x - 14, box.y - 44, 270, box.h + 100, '#05030dcc'), cv.fillRect(box.x + box.w - 240, box.y - 44, 260, box.h + 100, '#05030dcc');
        // left: the game and who plays
        const lx = box.x + 10, sysK = KIND(g);
        cv.roundRect(lx, box.y + 10, 90, 28, 14, SYS_COL[sysK]);
        cv.text(SYS[sysK].label, lx + 45, box.y + 30, 17, '#0d0820', A.T({ font: 'bold', align: 'center' }));
        const nameLines = this._wrap(cv, g.name, 230, 26);
        nameLines.forEach((ln, i) => cv.text(ln, lx, box.y + 78 + i * 32, 26, A.C.txt, A.T({ font: 'bold' })));
        const on = this.arcade._on(), slots = SYS[g.sys].players;
        for (let i = 0; i < slots; i++) {
            const pl = on[i], yy = box.y + 150 + nameLines.length * 32 + i * 46;
            cv.roundRect(lx, yy, 230, 38, 19, pl ? '#24184a' : '#140c2e');
            cv.circle(lx + 20, yy + 19, 9, pl ? pl.color : '#2a2050');
            cv.text(pl ? 'P' + (i + 1) + '  ' + A.fit(cv, pl.name, 150, 18) : 'P' + (i + 1) + '  scan to play', lx + 38, yy + 25, 18, pl ? A.C.txt : '#6a5f90', A.T());
            if (pl && this.tally[pl.p]) cv.text(String(this.tally[pl.p]), lx + 218, yy + 25, 18, pl.color, A.T({ font: 'bold', align: 'right' }));
        }
        if (this.saveMsg && Date.now() - this.saveMsgAt < 2500) cv.text(this.saveMsg, lx, box.y + box.h - 20, 18, A.C.green, A.T());
        this._sideButtons(cv, box);
    }
    _sideButtons(cv, box) {
        const bx = box.x + box.w - 230, bw = 220, keep = () => { if (this.view === 'full') this.menuUntil = Date.now() + 5000; };
        const btn = (y, label, color, run, key) => { A.button(cv, bx, y, bw, 52, label, { color, size: 20 }); cv.target(bx, y, bw, 52, () => { keep(); run(); }, key, 26); };
        btn(box.y + 10, 'SAVE & QUIT', A.C.pink, () => this.arcade.retroQuit(), 'retro:quit');
        if (this.core) {
            btn(box.y + 72, 'SAVE', A.C.cyan, () => this.save('button'), 'retro:save');
            btn(box.y + 134, 'SCREEN: ' + VIEW_NAME[this.view], A.C.yellow, () => this.nextView(), 'retro:view');
            btn(box.y + 196, 'USE AS COVER', '#5dff6a', () => this.useAsCover(), 'retro:cover');
            if (!this.restartAsk) btn(box.y + 258, 'RESTART', '#8a7fb0', () => { this.restartAsk = true; setTimeout(() => { this.restartAsk = false; }, 5000); }, 'retro:restart');
            else btn(box.y + 258, 'SURE? RESTART', A.C.red, () => this.restart(), 'retro:restart2');
            const on = this.arcade.screens.anyOn();
            btn(box.y + 320, 'CLUSTER & HUD: ' + (on ? 'ON' : 'OFF'), on ? '#39d2ff' : '#6a5f90', () => this.arcade.screens.toggleAll(), 'retro:screens');
        }
        cv.text('No sound yet', bx + bw / 2, box.y + box.h - 20, 16, '#6a5f90', A.T({ align: 'center' }));
    }
    _wrap(cv, s, w, size) {
        const words = String(s).split(' '), out = [];
        let cur = '';
        words.forEach((wd) => { const t = cur ? cur + ' ' + wd : wd; if (cv.textWidth(t, size, A.T({ font: 'bold' })) > w && cur) { out.push(cur); cur = wd; } else cur = t; });
        if (cur) out.push(cur);
        return out.slice(0, 3);
    }

    /** The library, in the lobby's left part (area: x, y, w, h). */
    /** The library: the storage bar on top, then the games as cards (or, with Manage, as a list to tidy up). */
    library(cv, area) {
        const use = this.usage();
        this._storageBar(cv, { x: area.x, y: area.y, w: area.w, h: 36 }, use);
        // what a phone can send (the phone page lists it too)
        cv.text(A.fit(cv, FORMATS, area.w, 14), area.x, area.y + 58, 14, '#8a7fb0', A.T());
        const body = { x: area.x, y: area.y + 70, w: area.w, h: area.h - 70 };
        if (this.manage && this.lib.length) return this._manage(cv, body, use);
        this.manage = false;
        const list = this.sorted(), pages = Math.max(1, Math.ceil(list.length / PER_PAGE));
        if (this.page >= pages) this.page = pages - 1;
        if (!list.length) {
            cv.roundRect(body.x, body.y, body.w, body.h, 20, A.C.card);
            cv.text('No games yet', body.x + 40, body.y + 64, 32, A.C.txt, A.T({ font: 'bold' }));
            const lines = ['On your phone, scan the code and tap "Add a game".', 'Send your own NES, Game Boy, GBA, SNES, Master System or Game Gear games (zipped is fine).', 'No games come with the Arcade, and it downloads none.', 'Games play only while the car is parked; there\'s no sound yet.'];
            lines.forEach((l, i) => cv.text(l, body.x + 40, body.y + 110 + i * 34, 21, A.C.dim, A.T()));
            return;
        }
        const cols = 4, gap = 14, cw = (body.w - gap * (cols - 1)) / cols, ch = Math.min(200, (body.h - 44 - gap) / 2);
        list.slice(this.page * PER_PAGE, this.page * PER_PAGE + PER_PAGE).forEach((g, i) => {
            const x = body.x + (i % cols) * (cw + gap), y = body.y + Math.floor(i / cols) * (ch + gap);
            const sysK = KIND(g), saved = fs.existsSync(this._savePath(g.id)), u = use.per[g.id] || { all: g.size || 0 };
            cv.roundRect(x, y, cw, ch, 16, A.C.card);
            // the cover: the game's own picture, filling the top of the card
            const ph = ch - 52, c = this.cover(g.id);
            cv.roundRect(x + 6, y + 6, cw - 12, ph, 12, '#05030d');
            if (c) {
                const k = Math.min((cw - 12) / c.w, ph / c.h), iw = c.w * k, ih = c.h * k;
                cv.image(c.img, x + 6 + (cw - 12 - iw) / 2, y + 6 + (ph - ih) / 2, iw, ih);
            } else {
                cv.text(SYS[sysK].label, x + cw / 2, y + 6 + ph / 2 + 4, 34, SYS_COL[sysK] + '88', A.T({ font: 'bold', align: 'center' }));
                cv.text(this.coverJob && this.coverJob.g.id === g.id ? 'making its cover…' : '', x + cw / 2, y + 6 + ph / 2 + 30, 14, A.C.dim, A.T({ align: 'center' }));
            }
            cv.strokeRoundRect(x, y, cw, ch, 16, 2, A.C.line);
            cv.roundRect(x + 12, y + 12, 54, 20, 10, SYS_COL[sysK]);
            cv.text(SYS[sysK].label, x + 39, y + 27, 13, '#0d0820', A.T({ font: 'bold', align: 'center' }));
            cv.text(A.fit(cv, g.name, cw - 20, 19), x + 10, y + ch - 26, 19, A.C.txt, A.T({ font: 'bold' }));
            cv.text(saved ? 'Carry on where you left off' : 'New', x + 10, y + ch - 8, 13, saved ? A.C.green : A.C.dim, A.T());
            cv.text(fmtSize(u.all), x + cw - 10, y + ch - 8, 13, A.C.dim, A.T({ align: 'right' }));
            cv.target(x, y + 40, cw, ch - 40, () => this.arcade.retroPlay(g.id), 'retro:play:' + g.id, 16);
            // delete: a tap asks, a second tap deletes
            const dx = x + cw - 42, dy = y + 10;
            const asking = this.confirm === 'del:' + g.id;
            cv.roundRect(dx, dy, 32, 28, 10, asking ? A.C.red : '#0d0820cc');
            cv.text(asking ? '✓' : '×', dx + 16, dy + 21, 19, asking ? '#0d0820' : A.C.txt, A.T({ font: 'bold', align: 'center' }));
            cv.target(dx - 6, dy - 6, 44, 40, () => this._ask('del:' + g.id, () => this.remove(g.id)), 'retro:del:' + g.id, 10);
            if (asking) { cv.roundRect(dx - 84, dy, 78, 28, 10, '#0d0820dd'); cv.text('Delete?', dx - 45, dy + 20, 15, A.C.red, A.T({ align: 'center' })); }
        });
        this._pager(cv, body, pages, this.page, (n) => { this.page = n; }, 'retro:page');
    }

    _pager(cv, area, pages, page, go, key) {
        if (pages <= 1) return;
        const py = area.y + area.h - 34;
        cv.text('Page ' + (page + 1) + ' of ' + pages, area.x + area.w / 2, py + 24, 17, A.C.dim, A.T({ align: 'center' }));
        const arrow = (x, dir) => { cv.roundRect(x, py, 80, 34, 17, '#2a2050'); cv.text(dir < 0 ? '<' : '>', x + 40, py + 25, 22, A.C.txt, A.T({ align: 'center' })); cv.target(x, py, 80, 34, () => go((page + dir + pages) % pages), key + dir, 17); };
        arrow(area.x + area.w / 2 - 170, -1); arrow(area.x + area.w / 2 + 90, 1);
    }

    /** How much of the Arcade's game space is used: a bar coloured by console, the numbers, and Manage. */
    _storageBar(cv, b, use) {
        const bw = b.w - 150;
        const head = 'Storage  ' + fmtSize(use.total) + ' of ' + fmtSize(use.max) + ' used · ' + fmtSize(use.free) + ' free · ' + this.lib.length + (this.lib.length === 1 ? ' game' : ' games');
        cv.text(head, b.x, b.y + 16, 17, use.free < use.max * 0.1 ? A.C.yellow : A.C.dim, A.T());
        cv.roundRect(b.x, b.y + 24, bw, 12, 6, '#24184a');
        // one stretch per console, biggest first
        const by = {};
        this.lib.forEach((g) => { const k = KIND(g); by[k] = (by[k] || 0) + ((use.per[g.id] || {}).all || 0); });
        let x = b.x;
        Object.keys(by).sort((p, q) => by[q] - by[p]).forEach((k) => {
            const w = Math.max(by[k] > 0 ? 3 : 0, bw * by[k] / use.max);
            if (w > 0) { cv.fillRect(x, b.y + 24, Math.min(w, b.x + bw - x), 12, SYS_COL[k]); x += w; }
        });
        if (this.lib.length) {
            const mx = b.x + b.w - 136, on = this.manage;
            cv.roundRect(mx, b.y, 136, 36, 18, on ? A.C.cyan : '#24184a');
            cv.text(on ? 'DONE' : 'MANAGE', mx + 68, b.y + 25, 17, on ? '#0d0820' : A.C.txt, A.T({ font: 'bold', align: 'center' }));
            cv.target(mx, b.y, 136, 36, () => { this.manage = !this.manage; this.confirm = null; this.mpage = 0; }, 'retro:manage', 18);
        }
    }

    /** Manage: every game as a row, biggest first, with what it takes up and buttons to delete its save or the game. */
    _manage(cv, b, use) {
        const ROWS = 5, rh = 56, gap = 6;
        const list = this.lib.slice().sort((p, q) => ((use.per[q.id] || {}).all || 0) - ((use.per[p.id] || {}).all || 0));
        const pages = Math.max(1, Math.ceil(list.length / ROWS));
        if (this.mpage >= pages) this.mpage = pages - 1;
        list.slice(this.mpage * ROWS, this.mpage * ROWS + ROWS).forEach((g, i) => {
            const y = b.y + i * (rh + gap), u = use.per[g.id] || { game: g.size || 0, save: 0, cover: 0, all: g.size || 0 };
            const sysK = KIND(g), playing = this.game && this.game.id === g.id;
            cv.roundRect(b.x, y, b.w, rh, 14, A.C.card);
            // a small cover
            const c = this.cover(g.id), tw = 76, th = rh - 12;
            cv.roundRect(b.x + 6, y + 6, tw, th, 8, '#05030d');
            if (c) { const k = Math.min(tw / c.w, th / c.h); cv.image(c.img, b.x + 6 + (tw - c.w * k) / 2, y + 6 + (th - c.h * k) / 2, c.w * k, c.h * k); }
            const tx = b.x + 96;
            cv.roundRect(tx, y + 7, 54, 20, 10, SYS_COL[sysK]);
            cv.text(SYS[sysK].label, tx + 27, y + 22, 13, '#0d0820', A.T({ font: 'bold', align: 'center' }));
            cv.text(A.fit(cv, g.name, 330, 20), tx + 64, y + 24, 20, A.C.txt, A.T({ font: 'bold' }));
            const detail = 'Game ' + fmtSize(u.game) + (u.save ? ' · save ' + fmtSize(u.save) : ' · no save') + (u.cover ? ' · cover ' + fmtSize(u.cover) : '') + ' · ' + ago(g.played);
            cv.text(A.fit(cv, detail, 470, 15), tx, y + 46, 15, A.C.dim, A.T());
            cv.text(fmtSize(u.all), b.x + 640, y + 35, 22, A.C.txt, A.T({ font: 'bold', align: 'right' }));
            // buttons: delete the save, delete the game (a tap asks, a second tap does it)
            const btn = (x, w, label, key, fn, col) => {
                const asking = this.confirm === key;
                cv.roundRect(x, y + 10, w, 36, 18, asking ? A.C.red : '#24184a');
                cv.text(asking ? 'Tap to confirm' : label, x + w / 2, y + 34, 15, asking ? '#0d0820' : col, A.T({ font: 'bold', align: 'center' }));
                cv.target(x, y + 10, w, 36, () => this._ask(key, fn), 'retro:' + key, 18);
            };
            if (playing) cv.text('Playing now', b.x + b.w - 20, y + 35, 16, A.C.yellow, A.T({ align: 'right' }));
            else {
                if (u.save) btn(b.x + b.w - 330, 150, 'Delete save', 'dsave:' + g.id, () => this.removeSave(g.id), A.C.txt);
                btn(b.x + b.w - 168, 152, 'Delete game', 'del:' + g.id, () => this.remove(g.id), A.C.red);
            }
        });
        this._pager(cv, b, pages, this.mpage, (n) => { this.mpage = n; this.confirm = null; }, 'retro:mpage');
    }
}

Retro.SYS_NAME = SYS_NAME;
Retro.fmtSize = fmtSize;
module.exports = Retro;
