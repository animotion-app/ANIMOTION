'use strict';
/**
 * retro_core.js - one face for the Retro section's emulators: NES (nes_core.js, jsnes) and Game Boy / Game Boy Color
 * (gb_core.js, GameBoy-Online). Sound is off in both (step 1: the car's sound path is still to be found).
 *
 *   const c = RetroCore.open(sys, romBuffer)      sys: 'nes' | 'gb' (a .gbc is 'gb': the core picks colour itself)
 *   c.w, c.h, c.rgba                              the picture (RGBA, opaque), updated by frame()
 *   c.frame()                                     one frame (about 1/60 s of the console)
 *   c.buttons(player, bits)                       player 1 | 2 (the Game Boy has one), bits: BTN below
 *   c.save() -> object (JSON) ; c.load(object)    the whole machine, for "where you left off"
 *   RetroCore.sysOf(name, buf)                    'nes' | 'gb' | null, from the file's own header
 *
 * Plain Node 8.
 */
const BTN = { up: 1, down: 2, left: 4, right: 8, a: 16, b: 32, start: 64, select: 128 };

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
        const was = this.held[player] || 0, K = this.K;
        const map = [[BTN.up, K.BUTTON_UP], [BTN.down, K.BUTTON_DOWN], [BTN.left, K.BUTTON_LEFT], [BTN.right, K.BUTTON_RIGHT], [BTN.a, K.BUTTON_A], [BTN.b, K.BUTTON_B], [BTN.start, K.BUTTON_START], [BTN.select, K.BUTTON_SELECT]];
        map.forEach(([bit, key]) => {
            if ((bits & bit) && !(was & bit)) this.nes.buttonDown(player, key);
            else if (!(bits & bit) && (was & bit)) this.nes.buttonUp(player, key);
        });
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
        const was = this.bits;
        // GameBoy-Online's keys: right 0, left 1, up 2, down 3, A 4, B 5, select 6, start 7
        const map = [[BTN.right, 0], [BTN.left, 1], [BTN.up, 2], [BTN.down, 3], [BTN.a, 4], [BTN.b, 5], [BTN.select, 6], [BTN.start, 7]];
        map.forEach(([bit, key]) => { if ((bits & bit) !== (was & bit)) this.gb.JoyPadEvent(key, !!(bits & bit)); });
        this.bits = bits;
    }
    save() { return { sys: 'gb', s: this.gb.saveState() }; }
    load(o) { if (o && o.sys === 'gb' && Array.isArray(o.s)) { this.gb.returnFromState(o.s); this.gb.stopEmulator &= 1; } }
    /** the cartridge's battery memory (saved games inside the game), [] when it has none */
    sram() { try { return this.gb.saveSRAMState(); } catch (e) { return []; } }
}

const RetroCore = {
    BTN,
    open(sys, rom, sram) { return sys === 'nes' ? new NesCore(rom) : new GbCore(rom, sram); },
    /** What a file is, from its header: an iNES header, or a Game Boy cartridge header with a right checksum. */
    sysOf(name, buf) {
        if (!buf || buf.length < 0x150) return null;
        if (buf[0] === 0x4E && buf[1] === 0x45 && buf[2] === 0x53 && buf[3] === 0x1A) return 'nes';
        let x = 0;
        for (let i = 0x134; i <= 0x14C; i++) x = (x - buf[i] - 1) & 0xFF;
        if (x === buf[0x14D]) return 'gb';
        return null;
    },
    /** A colour Game Boy game (0x143 = 0x80 or 0xC0): shown as GBC in the library. */
    isColour(buf) { return !!buf && buf.length > 0x143 && (buf[0x143] === 0x80 || buf[0x143] === 0xC0); },
    /** The title in a Game Boy header (up to 16 letters), or '' */
    gbTitle(buf) { let s = ''; for (let i = 0x134; i < 0x144; i++) { const c = buf[i]; if (!c || c > 126) break; if (c >= 32) s += String.fromCharCode(c); } return s.trim(); },
};

module.exports = RetroCore;
