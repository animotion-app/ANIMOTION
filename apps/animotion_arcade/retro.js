'use strict';
/**
 * retro.js - the Arcade's Retro section (step 1, Dec 13 2026): NES and Game Boy / Game Boy Color games, played on the
 * centre screen with phones as gamepads. Like G's Games, no games come with it: players send their own from their
 * phone (the Arcade's phone page, "Add a game"), and they are kept on the car.
 *
 *   data/retro/library.json   [{ id, name, sys ('nes' | 'gb'), colour, size, added, played }]
 *   data/retro/roms/<id>      the game files (id: the first 12 hex of the file's SHA-1, so one game is kept once)
 *   data/retro/saves/<id>.json "where you left off": the whole machine, written on quitting, on leaving the screen and
 *                              when the car moves; <id>.sram.json a Game Boy cartridge's own saved games
 *
 * Uploads come through the game room as pieces: romstart { u, name, size }, rom { u, i, d (base64, 32 KB) }, romend { u }.
 * The car answers that phone with romprog { pct } and romdone { ok, msg }. A file must be a real NES (iNES) or Game Boy
 * cartridge (header checks in retro_core.js), at most 4 MB; the library at most 120 MB.
 * Players: the first phone in the room is controller 1, the second controller 2 (NES only); others watch.
 * Sound is off (step 1). Plain Node 8.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const R = require('./kit/record');
const A = require('./art');
const RetroCore = require('./retro_core');

const MAX_ROM = 4 * 1024 * 1024, MAX_LIB = 120 * 1024 * 1024;
const IMG = 0x52545230;                  // the pixel image id of the game's picture ('RTR0')
const SYS_NAME = { nes: 'NES', gb: 'Game Boy', gbc: 'Game Boy Color' };
const SYS_COL = { nes: '#ff4d5e', gb: '#9bbc0f', gbc: '#39d2ff' };
const PER_PAGE = 8;
const COVER_AT = [3, 5, 7, 9, 12];      // seconds into a new game where a cover is tried; the busiest picture wins
const VIEWS = ['fit', 'wide', 'full'];
const VIEW_NAME = { fit: 'ORIGINAL', wide: 'WIDE', full: 'FULL' };

function mkdirs(d) { d.split(path.sep).reduce((a, part) => { const p = a ? path.join(a, part) : (part || path.sep); try { fs.mkdirSync(p); } catch (e) { /* there */ } return p; }, ''); }

class Retro {
    constructor(arcade) {
        this.arcade = arcade; this.ctx = arcade.ctx; this.log = arcade.log;
        this.dir = path.join(this.ctx.dataDir, 'retro');
        mkdirs(path.join(this.dir, 'roms')); mkdirs(path.join(this.dir, 'saves'));
        this.lib = [];
        try { this.lib = JSON.parse(fs.readFileSync(path.join(this.dir, 'library.json'), 'utf8')).filter((g) => g && g.id && fs.existsSync(path.join(this.dir, 'roms', g.id))); } catch (e) { /* none yet */ }
        this.page = 0; this.confirm = null;
        this.uploads = {};                   // phone slot -> { u, name, size, parts: [], have }
        this.game = null; this.core = null; this.acc = 0; this.frames = 0; this.restartAsk = false;
        this.saveMsg = ''; this.saveMsgAt = 0;
        mkdirs(path.join(this.dir, 'covers'));
        this.covers = {};                    // id -> { img, w, h } once loaded
        this.coverJob = null;                // a game being played in the background for its cover
        this.coverImgSeq = 0;
        this.view = 'fit'; this.menuUntil = 0;
        try { const v = JSON.parse(fs.readFileSync(path.join(this.dir, 'view.json'), 'utf8')).view; if (VIEWS.indexOf(v) >= 0) this.view = v; } catch (e) { /* default */ }
    }

    _saveLib() { try { fs.writeFileSync(path.join(this.dir, 'library.json'), JSON.stringify(this.lib)); } catch (e) { this.log.warn('retro: library not saved: ' + e.message); } }
    _libBytes() { return this.lib.reduce((a, g) => a + (g.size || 0), 0); }
    sorted() { return this.lib.slice().sort((a, b) => (b.played || b.added || 0) - (a.played || a.added || 0)); }
    last() { const s = this.sorted().filter((g) => g.played && fs.existsSync(this._savePath(g.id))); return s[0] || null; }
    _savePath(id) { return path.join(this.dir, 'saves', id + '.json'); }
    _sramPath(id) { return path.join(this.dir, 'saves', id + '.sram.json'); }

    /* ---------- uploads from a phone ---------- */
    message(p, m) {
        const reply = (o) => this.arcade.link.send(Object.assign({ to: p }, o));
        if (m.t === 'romstart') {
            const size = Number(m.size);
            if (!(size > 0x150 && size <= MAX_ROM)) { reply({ t: 'romdone', ok: false, msg: size > MAX_ROM ? 'Too big: 4 MB at most' : 'That isn\'t a game file' }); return; }
            if (this._libBytes() + size > MAX_LIB) { reply({ t: 'romdone', ok: false, msg: 'The car\'s game space is full: delete a game first' }); return; }
            this.uploads[p] = { u: String(m.u), name: String(m.name || '').slice(0, 80), size, parts: [], have: 0 };
            reply({ t: 'romprog', pct: 0 });
            return;
        }
        const up = this.uploads[p];
        if (!up || String(m.u) !== up.u) return;
        if (m.t === 'rom') {
            let b;
            try { b = Buffer.from(String(m.d || ''), 'base64'); } catch (e) { return; }
            if (Number(m.i) !== up.parts.length || up.have + b.length > up.size) { delete this.uploads[p]; reply({ t: 'romdone', ok: false, msg: 'A piece went missing: send it again' }); return; }
            up.parts.push(b); up.have += b.length;
            const pct = Math.floor(up.have / up.size * 100);
            if (pct >= (up.lastPct || 0) + 10) { up.lastPct = pct; reply({ t: 'romprog', pct }); }
            return;
        }
        if (m.t === 'romend') {
            delete this.uploads[p];
            if (up.have !== up.size) { reply({ t: 'romdone', ok: false, msg: 'Not all of it arrived: send it again' }); return; }
            const r = this._add(up.name, Buffer.concat(up.parts));
            reply({ t: 'romdone', ok: !r.why, msg: r.why || ('Added ' + r.name + ' (' + SYS_NAME[r.colour ? 'gbc' : r.sys] + ')') });
            this.arcade._lobbyAll();
        }
    }
    _add(fileName, buf) {
        const sys = RetroCore.sysOf(fileName, buf);
        if (!sys) return { why: 'Not a NES or Game Boy game file' };
        const id = crypto.createHash('sha1').update(buf).digest('hex').slice(0, 12);
        const old = this.lib.find((g) => g.id === id);
        if (old && fs.existsSync(path.join(this.dir, 'roms', id))) return { name: old.name, sys: old.sys, colour: old.colour };
        if (old) this.lib = this.lib.filter((g) => g.id !== id);       // its file had gone: kept again below
        mkdirs(path.join(this.dir, 'roms')); mkdirs(path.join(this.dir, 'saves'));
        let name = String(fileName || '').replace(/\.[^.]*$/, '').replace(/[_]+/g, ' ').replace(/\s*[([].*?[)\]]/g, '').trim();
        if (!name && sys === 'gb') name = RetroCore.gbTitle(buf);
        name = (name || 'Game').slice(0, 40);
        try { fs.writeFileSync(path.join(this.dir, 'roms', id), buf); } catch (e) { return { why: 'The car couldn\'t keep it: ' + e.message }; }
        const g = { id, name, sys, colour: sys === 'gb' && RetroCore.isColour(buf), size: buf.length, added: Date.now(), played: 0 };
        this.lib.push(g); this._saveLib();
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
        delete this.covers[id];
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
        const j = this.coverJob, fps = j.g.sys === 'gb' ? 59.73 : 60.1, last = Math.round(COVER_AT[COVER_AT.length - 1] * fps);
        try {
            const t0 = Date.now();
            for (let k = 0; k < 40 && j.f <= last && (k < 2 || Date.now() - t0 < 4); k++, j.f++) {
                j.core.frame();
                if (COVER_AT.some((s) => Math.round(s * fps) === j.f)) {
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
        this.confirm = null;
        this.arcade._lobbyAll();
    }

    /* ---------- playing ---------- */
    play(id, fresh) {
        const g = this.lib.find((x) => x.id === id);
        if (!g) return false;
        try {
            const rom = fs.readFileSync(path.join(this.dir, 'roms', id));
            let sram = null;
            if (g.sys === 'gb') { try { sram = JSON.parse(fs.readFileSync(this._sramPath(id), 'utf8')); } catch (e) { /* none */ } }
            const core = RetroCore.open(g.sys, rom, sram && sram.length ? sram : null);
            if (!fresh) { try { core.load(JSON.parse(fs.readFileSync(this._savePath(id), 'utf8'))); } catch (e) { /* no save: from the start */ } }
            this.core = core; this.game = g; this.acc = 0; this.frames = 0; this.restartAsk = false;
            g.played = Date.now(); this._saveLib();
            this.log.info('retro: playing ' + g.name + (fresh ? ' from the start' : ''));
            return true;
        } catch (e) {
            this.log.error('retro: ' + g.name + ' would not start: ' + (e && e.stack || e));
            this.core = null; this.game = null;
            this.saveMsg = g.name + ' would not start'; this.saveMsgAt = Date.now();
            return false;
        }
    }
    /** Where you left off, kept now (quitting, the car moving, the app going). */
    save(why) {
        if (!this.core || !this.game) return;
        try {
            fs.writeFileSync(this._savePath(this.game.id), JSON.stringify(this.core.save()));
            if (this.core.sram) { const s = this.core.sram(); if (s && s.length) fs.writeFileSync(this._sramPath(this.game.id), JSON.stringify(s)); }
            this.saveMsg = 'Saved'; this.saveMsgAt = Date.now();
            this.log.info('retro: saved ' + this.game.name + (why ? ' (' + why + ')' : ''));
        } catch (e) { this.log.warn('retro: save failed: ' + e.message); }
    }
    stop() { this.save('closing'); this.core = null; this.game = null; }
    restart() { if (this.game) { const id = this.game.id; this.core = null; this.play(id, true); } }

    /** Controller 1 and 2: the first two phones in the room. */
    controllerOf(p) { const on = this.arcade._on(); const i = on.findIndex((x) => x.p === p); return i >= 0 && i < (this.game && this.game.sys === 'nes' ? 2 : 1) ? i + 1 : 0; }
    input(p, d) {
        if (!this.core || !d) return;
        const c = this.controllerOf(p), bits = Number(d.b) & 255;
        if (c) this.core.buttons(c, bits);
    }
    phoneMode(p) {
        if (!this.game) return null;
        const c = this.controllerOf(p);
        if (!c) return { mode: 'wait', text: 'Watching ' + this.game.name, sub: this.game.sys === 'nes' ? 'Two players can play at once.' : 'The Game Boy has one player.' };
        return { mode: 'pad', sys: this.game.sys, text: this.game.name, sub: 'Player ' + c };
    }

    /** The console's clock: about 60 frames a second, frozen while the car moves. */
    tick(dt, moving) {
        if (!this.core) return;
        if (moving) { if (!this.pausedSaved) { this.pausedSaved = true; this.save('the car moved'); } this.acc = 0; return; }
        this.pausedSaved = false;
        const per = this.game.sys === 'gb' ? 1 / 59.7275 : 1 / 60.0988;
        this.acc += dt;
        let n = 0;
        while (this.acc >= per && n < 3) {
            try { this.core.frame(); } catch (e) { this.log.error('retro: the game stopped: ' + (e && e.message || e)); this.core = null; this.saveMsg = 'The game stopped'; this.saveMsgAt = Date.now(); return; }
            this.acc -= per; n++; this.frames++;
        }
        if (this.acc > per * 3) this.acc = 0;          // a slow moment: carry on from now, not race to catch up
        if (n) R.setImage(IMG, this.core.w, this.core.h, this.core.rgba);
    }

    /* ---------- drawing ---------- */
    /** The game across the middle, its name and controllers on the left, its buttons on the right. */
    render(cv, box) {
        cv.fillRect(box.x - 14, box.y - 44, 1600, box.h + 100, '#05030d');
        const g = this.game;
        if (!this.core) { A.banner(cv, box.x + box.w / 2, box.y + box.h / 2, 'GAME STOPPED', A.C.red, this.saveMsg || ''); this._sideButtons(cv, box); return; }
        // the picture: Original (the console's own shape: the NES as a TV showed it, 4:3; the Game Boy 10:9), Wide (16:9)
        // or Full (the whole screen, the buttons hidden until Menu is tapped)
        const full = this.view === 'full', panels = !full || Date.now() < this.menuUntil;
        const aspect = this.view === 'wide' ? 16 / 9 : full ? box.w / box.h : (g.sys === 'nes' ? 4 / 3 : 10 / 9);
        let h = box.h, w = h * aspect;
        const maxW = full ? box.w : box.w - 520;
        if (w > maxW) { w = maxW; h = Math.min(box.h, w / aspect); }
        const x = box.x + (box.w - w) / 2, y = box.y + (box.h - h) / 2;
        if (!full) cv.roundRect(x - 10, y - 10, w + 20, h + 20, 14, '#1a1236');
        if (this.frames) cv.image(IMG, x, y, w, h);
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
        const lx = box.x + 10, sysK = g.sys === 'gb' && g.colour ? 'gbc' : g.sys;
        cv.roundRect(lx, box.y + 10, 90, 28, 14, SYS_COL[sysK]);
        cv.text(sysK === 'gbc' ? 'GBC' : sysK === 'gb' ? 'GB' : 'NES', lx + 45, box.y + 30, 17, '#0d0820', A.T({ font: 'bold', align: 'center' }));
        const nameLines = this._wrap(cv, g.name, 230, 26);
        nameLines.forEach((ln, i) => cv.text(ln, lx, box.y + 78 + i * 32, 26, A.C.txt, A.T({ font: 'bold' })));
        const on = this.arcade._on(), slots = g.sys === 'nes' ? 2 : 1;
        for (let i = 0; i < slots; i++) {
            const pl = on[i], yy = box.y + 150 + nameLines.length * 32 + i * 46;
            cv.roundRect(lx, yy, 230, 38, 19, pl ? '#24184a' : '#140c2e');
            cv.circle(lx + 20, yy + 19, 9, pl ? pl.color : '#2a2050');
            cv.text(pl ? 'P' + (i + 1) + '  ' + A.fit(cv, pl.name, 150, 18) : 'P' + (i + 1) + '  scan to play', lx + 38, yy + 25, 18, pl ? A.C.txt : '#6a5f90', A.T());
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
    library(cv, area) {
        const list = this.sorted(), pages = Math.max(1, Math.ceil(list.length / PER_PAGE));
        if (this.page >= pages) this.page = pages - 1;
        if (!list.length) {
            cv.roundRect(area.x, area.y, area.w, area.h, 20, A.C.card);
            cv.text('No games yet', area.x + 40, area.y + 70, 32, A.C.txt, A.T({ font: 'bold' }));
            const lines = ['On your phone, scan the code and tap "Add a game".', 'Send your own NES (.nes) or Game Boy (.gb, .gbc) game files.', 'No games come with the Arcade, and it downloads none.', 'Games play only while the car is parked; there\'s no sound yet.'];
            lines.forEach((l, i) => cv.text(l, area.x + 40, area.y + 120 + i * 34, 21, A.C.dim, A.T()));
            return;
        }
        const cols = 4, gap = 14, cw = (area.w - gap * (cols - 1)) / cols, ch = Math.min(200, (area.h - 44 - gap) / 2);
        list.slice(this.page * PER_PAGE, this.page * PER_PAGE + PER_PAGE).forEach((g, i) => {
            const x = area.x + (i % cols) * (cw + gap), y = area.y + Math.floor(i / cols) * (ch + gap);
            const sysK = g.sys === 'gb' && g.colour ? 'gbc' : g.sys, saved = fs.existsSync(this._savePath(g.id));
            cv.roundRect(x, y, cw, ch, 16, A.C.card);
            // the cover: the game's own picture, filling the top of the card
            const ph = ch - 52, c = this.cover(g.id);
            cv.roundRect(x + 6, y + 6, cw - 12, ph, 12, '#05030d');
            if (c) {
                const k = Math.min((cw - 12) / c.w, ph / c.h), iw = c.w * k, ih = c.h * k;
                cv.image(c.img, x + 6 + (cw - 12 - iw) / 2, y + 6 + (ph - ih) / 2, iw, ih);
            } else {
                cv.text(sysK === 'gbc' ? 'GBC' : sysK === 'gb' ? 'GB' : 'NES', x + cw / 2, y + 6 + ph / 2 + 4, 34, SYS_COL[sysK] + '88', A.T({ font: 'bold', align: 'center' }));
                cv.text(this.coverJob && this.coverJob.g.id === g.id ? 'making its cover…' : '', x + cw / 2, y + 6 + ph / 2 + 30, 14, A.C.dim, A.T({ align: 'center' }));
            }
            cv.strokeRoundRect(x, y, cw, ch, 16, 2, A.C.line);
            cv.roundRect(x + 12, y + 12, 46, 20, 10, SYS_COL[sysK]);
            cv.text(sysK === 'gbc' ? 'GBC' : sysK === 'gb' ? 'GB' : 'NES', x + 35, y + 27, 13, '#0d0820', A.T({ font: 'bold', align: 'center' }));
            cv.text(A.fit(cv, g.name, cw - 20, 19), x + 10, y + ch - 26, 19, A.C.txt, A.T({ font: 'bold' }));
            cv.text(saved ? 'Carry on where you left off' : 'New', x + 10, y + ch - 8, 13, saved ? A.C.green : A.C.dim, A.T());
            cv.target(x, y + 40, cw, ch - 40, () => this.arcade.retroPlay(g.id), 'retro:play:' + g.id, 16);
            // delete: a tap asks, a second tap deletes
            const dx = x + cw - 42, dy = y + 10;
            const asking = this.confirm === g.id;
            cv.roundRect(dx, dy, 32, 28, 10, asking ? A.C.red : '#0d0820cc');
            cv.text(asking ? '✓' : '×', dx + 16, dy + 21, 19, asking ? '#0d0820' : A.C.txt, A.T({ font: 'bold', align: 'center' }));
            cv.target(dx - 6, dy - 6, 44, 40, () => { if (asking) this.remove(g.id); else { this.confirm = g.id; setTimeout(() => { if (this.confirm === g.id) this.confirm = null; }, 4000); } }, 'retro:del:' + g.id, 10);
            if (asking) { cv.roundRect(dx - 84, dy, 78, 28, 10, '#0d0820dd'); cv.text('Delete?', dx - 45, dy + 20, 15, A.C.red, A.T({ align: 'center' })); }
        });
        if (pages > 1) {
            const py = area.y + area.h - 34;
            cv.text('Page ' + (this.page + 1) + ' of ' + pages, area.x + area.w / 2, py + 24, 17, A.C.dim, A.T({ align: 'center' }));
            const arrow = (x, dir) => { cv.roundRect(x, py, 80, 34, 17, '#2a2050'); cv.text(dir < 0 ? '←' : '→', x + 40, py + 25, 22, A.C.txt, A.T({ align: 'center' })); cv.target(x, py, 80, 34, () => { this.page = (this.page + dir + pages) % pages; }, 'retro:page' + dir, 17); };
            arrow(area.x + area.w / 2 - 170, -1); arrow(area.x + area.w / 2 + 90, 1);
        }
    }
}

Retro.SYS_NAME = SYS_NAME;
module.exports = Retro;
