'use strict';
/**
 * retro_core.js - one face for the Retro section's emulators:
 *   NES                         nes_core.js  (jsnes, Apache-2.0)
 *   Game Boy / Game Boy Color   gb_core.js   (GameBoy-Online, MIT; a .gbc is 'gb': the core picks colour itself)
 *   Game Boy Advance            gba_core.js  (IodineGBA, MIT) with gba_bios.js (the Cult-of-GBA open BIOS, MIT)
 *   SNES                        snes_core.js (SnesJs, MIT; no add-on chips: Super FX, DSP-1 and the like don't run)
 * Sound is off in all of them (the car's sound path is still to be found).
 *
 *   const c = RetroCore.open(sys, romBuffer, sram)  sys: 'nes' | 'gb' | 'gba' | 'snes'
 *   c.w, c.h, c.rgba                              the picture (RGBA, opaque), updated by frame()
 *   c.frame(draw)                                 one frame (about 1/60 s of the console); draw false: the picture may be
 *                                                 left as it was (the SNES then skips its drawing: the game runs on)
 *   c.buttons(player, bits)                       player 1 | 2, bits: BTN below
 *   c.save() -> object (JSON) ; c.load(object)    the whole machine, for "where you left off"
 *   c.sram() -> array                             the cartridge's battery memory (saved games inside the game)
 *   RetroCore.SYS[sys]                            what the library and the phone need to know about each console
 *   RetroCore.sysOf(name, buf)                    'nes' | 'gb' | 'gba' | 'snes' | null, from the file's own header
 *
 * Plain Node 8.
 */
const Snap = require('./snap');

const BTN = { up: 1, down: 2, left: 4, right: 8, a: 16, b: 32, start: 64, select: 128, x: 256, y: 512, l: 1024, r: 2048 };

/** label: the library's badge; players: controllers at once; fps: the console's frame rate; aspect: its picture's shape
 *  on a TV of its day (Original view); pad: the phone gamepad's extra buttons. */
const SYS = {
    nes: { label: 'NES', name: 'NES', players: 2, fps: 60.0988, aspect: 4 / 3, pad: '', col: '#ff4d5e' },
    gb: { label: 'GB', name: 'Game Boy', players: 1, fps: 59.7275, aspect: 10 / 9, pad: '', col: '#9bbc0f' },
    gbc: { label: 'GBC', name: 'Game Boy Color', players: 1, fps: 59.7275, aspect: 10 / 9, pad: '', col: '#39d2ff' },
    gba: { label: 'GBA', name: 'Game Boy Advance', players: 1, fps: 59.7275, aspect: 3 / 2, pad: 'lr', col: '#a77bff' },
    snes: { label: 'SNES', name: 'SNES', players: 2, fps: 60.0988, aspect: 4 / 3, pad: 'xylr', col: '#ffd23f' },
};

function changed(was, bits, map, fn) { map.forEach(([bit, key]) => { if ((bits & bit) !== (was & bit)) fn(key, !!(bits & bit)); }); }

class NesCore {
    constructor(rom) {
        const jsnes = require('./nes_core');
        this.sys = 'nes'; this.w = 256; this.h = 240;
        this.rgba = new Uint8Array(256 * 240 * 4);
        const out = new Uint32Array(this.rgba.buffer);
        this.nes = new jsnes.NES({ emulateSound: false, onFrame: (buf) => {
            // jsnes: 0xBBGGRR per pixel; RGBA bytes on a little-endian machine are 0xAABBGGRR as one word
            for (let i = 0; i < 61440; i++) out[i] = 0xFF000000 | buf[i];
        } });
        this.nes.loadROM(rom.toString('latin1'));
        this.held = { 1: 0, 2: 0 };
        this.K = jsnes.Controller;
    }
    frame() { this.nes.frame(); }
    buttons(player, bits) {
        const K = this.K;
        changed(this.held[player] || 0, bits, [[BTN.up, K.BUTTON_UP], [BTN.down, K.BUTTON_DOWN], [BTN.left, K.BUTTON_LEFT], [BTN.right, K.BUTTON_RIGHT], [BTN.a, K.BUTTON_A], [BTN.b, K.BUTTON_B], [BTN.start, K.BUTTON_START], [BTN.select, K.BUTTON_SELECT]],
            (key, down) => { if (down) this.nes.buttonDown(player, key); else this.nes.buttonUp(player, key); });
        this.held[player] = bits;
    }
    save() { return { sys: 'nes', s: this.nes.toJSON() }; }
    load(o) { if (o && o.sys === 'nes' && o.s) this.nes.fromJSON(o.s); }
}

class GbCore {
    constructor(rom, sram) {
        const GameBoyCore = require('./gb_core');
        this.sys = 'gb'; this.w = 160; this.h = 144;
        this.rgba = new Uint8Array(160 * 144 * 4);
        for (let i = 3; i < this.rgba.length; i += 4) this.rgba[i] = 255;
        const gb = this.gb = new GameBoyCore(GameBoyCore.fakeCanvas(), rom.toString('latin1'));
        // the picture: taken from the core's RGB buffer instead of a canvas
        gb.processDraw = (rgb) => {
            const o = this.rgba;
            for (let i = 0, j = 0; i < 69120; i += 3, j += 4) { o[j] = rgb[i]; o[j + 1] = rgb[i + 1]; o[j + 2] = rgb[i + 2]; }
            gb.drewFrame = false;
        };
        if (sram) gb.openMBC = () => sram;
        gb.start();
        gb.stopEmulator &= 1;
        this.bits = 0;
    }
    frame() {
        const gb = this.gb;
        gb.stopEmulator &= 1;                  // as GameBoyIO.js's loop does before each run
        gb.run();
    }
    buttons(player, bits) {
        if (player !== 1) return;
        // GameBoy-Online's keys: right 0, left 1, up 2, down 3, A 4, B 5, select 6, start 7
        changed(this.bits, bits, [[BTN.right, 0], [BTN.left, 1], [BTN.up, 2], [BTN.down, 3], [BTN.a, 4], [BTN.b, 5], [BTN.select, 6], [BTN.start, 7]], (key, down) => this.gb.JoyPadEvent(key, down));
        this.bits = bits;
    }
    save() { return { sys: 'gb', s: this.gb.saveState() }; }
    load(o) { if (o && o.sys === 'gb' && Array.isArray(o.s)) { this.gb.returnFromState(o.s); this.gb.stopEmulator &= 1; } }
    /** the cartridge's battery memory (saved games inside the game), [] when it has none */
    sram() { try { return this.gb.saveSRAMState(); } catch (e) { return []; } }
}

/** Game Boy Advance: IodineGBA, run one frame's worth of the console's clock at a time, drawn in line (no threads). */
class GbaCore {
    constructor(rom, sram) {
        const Emulator = require('./gba_core');
        this.sys = 'gba'; this.w = 240; this.h = 160;
        this.rgba = new Uint8Array(240 * 160 * 4);
        for (let i = 3; i < this.rgba.length; i += 4) this.rgba[i] = 255;
        const emu = this.emu = new Emulator();
        emu.settings.offthreadGfxEnabled = false;
        emu.settings.SKIPBoot = true;                    // straight into the game (the open BIOS has its own intro)
        emu.attachGraphicsFrameHandler({ copyBuffer: (rgb) => {
            const o = this.rgba;
            for (let i = 0, j = 0; i < 115200; i += 3, j += 4) { o[j] = rgb[i]; o[j + 1] = rgb[i + 1]; o[j + 2] = rgb[i + 2]; }
        } });
        emu.attachPlayStatusHandler(() => {});
        // the cartridge's battery memory: given back when it asks (it does as it starts), kept by sram()
        this.saved = sram && sram.d ? sram : null;
        emu.attachSaveImportHandler((name, load, none) => {
            if (name.indexOf('TYPE_') === 0) { if (this.saved) load([this.saved.type & 0xFF]); else none(); }
            else if (this.saved) load(Array.from(Buffer.from(this.saved.d, 'base64'))); else none();
        });
        emu.attachBIOS(new Uint8Array(require('./gba_bios')));
        emu.attachROM(new Uint8Array(rom.buffer, rom.byteOffset, rom.length));
        emu.setIntervalRate(16.74);                      // the GBA's own frame: 280896 clocks at 16.78 MHz
        emu.play();
        if ((emu.emulatorStatus & 0x1) !== 1) throw new Error('the Game Boy Advance would not start');
        this.t = 0; this.bits = 0;
    }
    frame() { this.t += 16.74; this.emu.timerCallback(this.t); }
    buttons(player, bits) {
        if (player !== 1) return;
        // IodineGBA's keys: A 0, B 1, select 2, start 3, right 4, left 5, up 6, down 7, R 8, L 9
        changed(this.bits, bits, [[BTN.a, 0], [BTN.b, 1], [BTN.select, 2], [BTN.start, 3], [BTN.right, 4], [BTN.left, 5], [BTN.up, 6], [BTN.down, 7], [BTN.r, 8], [BTN.l, 9]],
            (key, down) => { if (down) this.emu.keyDown(key); else this.emu.keyUp(key); });
        this.bits = bits;
    }
    _snapOpts() {
        const IO = this.emu.IOCore, r = IO.gfxRenderer && IO.gfxRenderer.renderer, c4 = IO.sound && IO.sound.channel4;
        return {
            skip: ['coreExposed'],
            // the game and the BIOS (a fresh core loads them), the noise tables (made the same each start), the picture
            drop: [IO.ROM, IO.BIOS, IO.memory.BIOS, IO.cartridge.ROM, c4 && c4.LSFR15Table, c4 && c4.LSFR7Table, r && r.frameBuffer, r && r.swizzledFrame],
        };
    }
    save() { return { sys: 'gba', s: Snap.save(this.emu.IOCore, this._snapOpts()) }; }
    load(o) { if (o && o.sys === 'gba' && o.s) { Snap.load(this.emu.IOCore, o.s, this._snapOpts()); this.bits = 0; for (let k = 0; k < 10; k++) this.emu.keyUp(k); } }
    sram() {
        try {
            const s = this.emu.IOCore.saves, d = s.exportSave();
            if (!d || !d.length) return [];
            return { type: s.exportSaveType() | 0, d: Buffer.from(d).toString('base64'), length: d.length };
        } catch (e) { return []; }
    }
}

/** SNES: SnesJs. The picture is its 256 x 224 middle (the lines a TV of its day showed), every other column of the
 *  core's 512-wide line (it draws each low-resolution pixel twice). */
class SnesCore {
    constructor(rom, sram) {
        const Snes = require('./snes_core');
        this.sys = 'snes'; this.w = 256; this.h = 224;
        this.rgba = new Uint8Array(256 * 224 * 4);
        for (let i = 3; i < this.rgba.length; i += 4) this.rgba[i] = 255;
        let data = new Uint8Array(rom.buffer, rom.byteOffset, rom.length);
        if (data.length % 0x8000 === 512) data = data.subarray(512);          // a copier's 512-byte header
        const s = this.snes = new Snes();
        if (!s.loadRom(data, RetroCore.snesHiRom(data))) throw new Error('not a SNES game this player can run');
        s.reset(true);
        if (sram && sram.d && s.cart && s.cart.sram) s.cart.sram.set(Buffer.from(sram.d, 'base64').subarray(0, s.cart.sram.length));
    }
    frame(draw) {
        const s = this.snes;
        s.runFrame(draw === false);
        if (draw === false) return;
        const px = s.ppu.pixelOutput, o = this.rgba;
        for (let y = 0; y < 224; y++) {
            let i = (y + 1) * 1536, j = y * 1024;
            for (let x = 0; x < 256; x++, i += 6, j += 4) { o[j] = px[i]; o[j + 1] = px[i + 1]; o[j + 2] = px[i + 2]; }
        }
    }
    buttons(player, bits) {
        // SnesJs's bits: B 0, Y 1, select 2, start 3, up 4, down 5, left 6, right 7, A 8, X 9, L 10, R 11
        const map = [[BTN.b, 0], [BTN.y, 1], [BTN.select, 2], [BTN.start, 3], [BTN.up, 4], [BTN.down, 5], [BTN.left, 6], [BTN.right, 7], [BTN.a, 8], [BTN.x, 9], [BTN.l, 10], [BTN.r, 11]];
        let v = 0;
        map.forEach(([bit, n]) => { if (bits & bit) v |= 1 << n; });
        if (player === 1) this.snes.joypad1State = v; else if (player === 2) this.snes.joypad2State = v;
    }
    _snapOpts() { const s = this.snes; return { drop: [s.cart && s.cart.data, s.ppu && s.ppu.pixelOutput] }; }
    save() { return { sys: 'snes', s: Snap.save(this.snes, this._snapOpts()) }; }
    load(o) { if (o && o.sys === 'snes' && o.s) { Snap.load(this.snes, o.s, this._snapOpts()); this.snes.joypad1State = 0; this.snes.joypad2State = 0; } }
    sram() {
        const c = this.snes.cart;
        if (!c || !c.hasSram || !c.sram || !c.sram.length) return [];
        return { d: Buffer.from(c.sram.buffer, c.sram.byteOffset, c.sram.length).toString('base64'), length: c.sram.length };
    }
}

function snesHeaderScore(rom, o) {
    if (rom.length < o + 0x40) return -1;
    let score = 0;
    const sum = rom[o + 0x1E] | (rom[o + 0x1F] << 8), inv = rom[o + 0x1C] | (rom[o + 0x1D] << 8);
    if ((sum + inv) === 0xFFFF) score += 4;
    const map = rom[o + 0x15] & 0xEF;            // 0x20 LoROM, 0x21 HiROM (0x30/0x31 the fast kinds)
    if (map === 0x20 && o === 0x7FC0) score += 2;
    if (map === 0x21 && o === 0xFFC0) score += 2;
    let printable = 0;
    for (let i = 0; i < 21; i++) { const c = rom[o + i]; if (c >= 32 && c < 127) printable++; }
    if (printable >= 18) score += 1;
    const reset = rom[o + 0x3C] | (rom[o + 0x3D] << 8);
    if (reset >= 0x8000) score += 1;
    return score;
}

function gbaHeaderOk(buf) {
    if (buf.length < 0xC0 || buf[0xB2] !== 0x96) return false;
    let c = 0;
    for (let i = 0xA0; i <= 0xBC; i++) c = (c - buf[i]) & 0xFF;
    return ((c - 0x19) & 0xFF) === buf[0xBD];
}

const RetroCore = {
    BTN, SYS,
    open(sys, rom, sram) {
        if (sys === 'nes') return new NesCore(rom);
        if (sys === 'gba') return new GbaCore(rom, sram);
        if (sys === 'snes') return new SnesCore(rom, sram);
        return new GbCore(rom, sram);
    },
    /** What a file is, from its header: a Game Boy Advance header (fixed byte + checksum), an iNES header, a Game Boy
     *  cartridge header with a right checksum, or (for .sfc / .smc files) a SNES header that looks right. */
    sysOf(name, buf) {
        if (!buf || buf.length < 0x150) return null;
        if (gbaHeaderOk(buf)) return 'gba';
        // home-made GBA programs often skip the header's checksum: a .gba file that starts with an ARM branch is taken too
        if (/\.(gba|agb)$/i.test(String(name || '')) && buf[3] === 0xEA) return 'gba';
        if (buf[0] === 0x4E && buf[1] === 0x45 && buf[2] === 0x53 && buf[3] === 0x1A) return 'nes';
        let x = 0;
        for (let i = 0x134; i <= 0x14C; i++) x = (x - buf[i] - 1) & 0xFF;
        if (x === buf[0x14D]) return 'gb';
        if (/\.(sfc|smc|swc|fig)$/i.test(String(name || '')) && buf.length >= 0x8000) {
            const d = buf.length % 0x8000 === 512 ? buf.subarray(512) : buf;
            if (Math.max(snesHeaderScore(d, 0x7FC0), snesHeaderScore(d, 0xFFC0)) >= 4) return 'snes';
        }
        return null;
    },
    /** A SNES game's memory layout: HiROM when its header at 0xFFC0 looks better than the one at 0x7FC0. */
    snesHiRom(d) { return snesHeaderScore(d, 0xFFC0) > snesHeaderScore(d, 0x7FC0); },
    /** A colour Game Boy game (0x143 = 0x80 or 0xC0): shown as GBC in the library. */
    isColour(buf) { return !!buf && buf.length > 0x143 && (buf[0x143] === 0x80 || buf[0x143] === 0xC0); },
    /** The title in a cartridge's header, or '' */
    title(sys, buf) {
        const read = (a, n) => { let s = ''; for (let i = a; i < a + n && i < buf.length; i++) { const c = buf[i]; if (!c || c > 126) break; if (c >= 32) s += String.fromCharCode(c); } return s.trim(); };
        if (sys === 'gb') return read(0x134, 16);
        if (sys === 'gba') return read(0xA0, 12);
        if (sys === 'snes') { const d = buf.length % 0x8000 === 512 ? buf.subarray(512) : buf; return read(RetroCore.snesHiRom(d) ? 0xFFC0 : 0x7FC0, 21); }
        return '';
    },
    /** The library's key for a game: 'gbc' for a colour Game Boy game, else its console. */
    kindOf(g) { return g.sys === 'gb' && g.colour ? 'gbc' : g.sys; },
};

module.exports = RetroCore;
