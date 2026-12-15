'use strict';
/**
 * retro_core.js - one face for the Retro section's emulators:
 *   NES                         nes_core.js  (jsnes, Apache-2.0)
 *   Game Boy / Game Boy Color   gb_core.js   (GameBoy-Online, MIT; a .gbc is 'gb': the core picks colour itself)
 *   Game Boy Advance            gba_wasm.js + gba.wasm (mGBA 0.10.5's GBA core in WebAssembly, MPL-2.0; its own BIOS
 *                               replacement); if WebAssembly can't run, gba_core.js (IodineGBA, MIT) with gba_bios.js
 *                               (the Cult-of-GBA open BIOS, MIT)
 *   SNES                        snes_core.js (SnesJs, MIT; no add-on chips: Super FX, DSP-1 and the like don't run)
 *   Master System / Game Gear   sms_core.js  (JSMoo's sms_gg, MIT; started straight from the cartridge: no Sega BIOS)
 * Sound (0.10.6): off until c.sound(on); then each frame's samples go to c.snd (retro_sound.js), for a phone to play.
 *
 *   const c = RetroCore.open(sys, romBuffer, sram)  sys: 'nes' | 'gb' | 'gba' | 'snes' | 'sms' | 'gg'
 *   c.w, c.h, c.rgba                              the picture (RGBA, opaque), updated by frame()
 *   c.frame(draw)                                 one frame (about 1/60 s of the console); draw false: the picture may be
 *                                                 left as it was (the SNES then skips its drawing: the game runs on)
 *   c.buttons(player, bits)                       player 1 | 2, bits: BTN below
 *   c.save() -> object (JSON) ; c.load(object)    the whole machine, for "where you left off"
 *   c.sram() -> array                             the cartridge's battery memory (saved games inside the game)
 *   c.sound(on)                                   the game's sound on (c.snd: a retro_sound.js Sound at 16 kHz) or off
 *   RetroCore.SYS[sys]                            what the library and the phone need to know about each console
 *   RetroCore.sysOf(name, buf)                    'nes' | 'gb' | 'gba' | 'snes' | 'sms' | 'gg' | null, from the file's
 *                                                 own header (and, for the SNES, Master System and Game Gear, its name)
 *
 * Plain Node 8.
 */
const Snap = require('./snap');
const { Sound } = require('./retro_sound');

const BTN = { up: 1, down: 2, left: 4, right: 8, a: 16, b: 32, start: 64, select: 128, x: 256, y: 512, l: 1024, r: 2048 };

/** label: the library's badge; players: controllers at once; fps: the console's frame rate; aspect: its picture's shape
 *  on a TV of its day (Original view); pad: the phone gamepad's extra buttons. */
const SYS = {
    nes: { label: 'NES', name: 'NES', players: 2, fps: 60.0988, aspect: 4 / 3, pad: '', col: '#ff4d5e' },
    gb: { label: 'GB', name: 'Game Boy', players: 1, fps: 59.7275, aspect: 10 / 9, pad: '', col: '#9bbc0f' },
    gbc: { label: 'GBC', name: 'Game Boy Color', players: 1, fps: 59.7275, aspect: 10 / 9, pad: '', col: '#39d2ff' },
    gba: { label: 'GBA', name: 'Game Boy Advance', players: 1, fps: 59.7275, aspect: 3 / 2, pad: 'lr', col: '#a77bff' },
    snes: { label: 'SNES', name: 'SNES', players: 2, fps: 60.0988, aspect: 4 / 3, pad: 'xylr', col: '#ffd23f' },
    // JSMoo reads only the first Master System pad; the phone's B is button 1, A button 2, Start the Master System's
    // Pause button (on the console itself) and the Game Gear's Start
    sms: { label: 'SMS', name: 'Master System', players: 1, fps: 59.9227, aspect: 4 / 3, pad: '', col: '#ff7a3d' },
    gg: { label: 'GG', name: 'Game Gear', players: 1, fps: 59.9227, aspect: 10 / 9, pad: '', col: '#5dff6a' },
};

function changed(was, bits, map, fn) { map.forEach(([bit, key]) => { if ((bits & bit) !== (was & bit)) fn(key, !!(bits & bit)); }); }

class NesCore {
    constructor(rom) {
        const jsnes = require('./nes_core');
        this.sys = 'nes'; this.w = 256; this.h = 240;
        this.rgba = new Uint8Array(256 * 240 * 4);
        const out = new Uint32Array(this.rgba.buffer);
        this.snd = null;
        this.nes = new jsnes.NES({ emulateSound: false, sampleRate: 16000, onAudioSample: (l, r) => { if (this.snd) this.snd.push((l + r) * 0.5); }, onFrame: (buf) => {
            // jsnes: 0xBBGGRR per pixel; RGBA bytes on a little-endian machine are 0xAABBGGRR as one word
            for (let i = 0; i < 61440; i++) out[i] = 0xFF000000 | buf[i];
        } });
        this.nes.loadROM(rom.toString('latin1'));
        this.held = { 1: 0, 2: 0 };
        this.K = jsnes.Controller;
    }
    frame() { this.nes.frame(); }
    sound(on) {
        const p = this.nes.papu;
        this.snd = on ? new Sound(16000, 2.5) : null;
        this.nes.opts.emulateSound = !!on; p.emulateSound = !!on; p.pendingAudioCycles = 0;
    }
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
        // sound: its mixer's samples (about 44 kHz, left and right packed in one number) to this.snd instead of a speaker
        this.snd = null;
        const self = this;
        gb.audioJIT = function () { if (self.snd) this.generateAudio(this.audioTicks); else this.generateAudioFake(this.audioTicks); this.audioTicks = 0; };
        gb.outputAudio = function () {
            const v = this.downsampleInput;
            self.snd.push(((v >>> 16) + (v & 0xFFFF)) * this.downSampleInputDivider * 0.5 - 1);
            this.downsampleInput = 0;
        };
    }
    sound(on) {
        const gb = this.gb;
        gb.audioIndex = 0; gb.downsampleInput = 0;
        this.snd = on ? new Sound(gb.clocksPerSecond / gb.audioResamplerFirstPassFactor, 0.9) : null;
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
    sound() { /* the JavaScript GBA core (only when WebAssembly can't run) stays silent */ }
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
        // what the cartridge is (0.10.1: a game needing a chip SnesJs lacks only showed a still picture)
        const cart = RetroCore.snesCart(data);
        if (RetroCore.log) RetroCore.log('retro: SNES cartridge "' + cart.name + '": ' + cart.text);
        if (cart.needs) throw new Error(cart.needs);
        const s = this.snes = new Snes();
        if (!s.loadRom(data, RetroCore.snesHiRom(data))) throw new Error('not a SNES game this player can run');
        s.reset(true);
        if (sram && sram.d && s.cart && s.cart.sram) s.cart.sram.set(Buffer.from(sram.d, 'base64').subarray(0, s.cart.sram.length));
        this.snd = null;
    }
    sound(on) { this.snd = on ? new Sound(32040, 1.0) : null; }
    frame(draw) {
        const s = this.snes;
        s.runFrame(draw === false);
        const d = s.apu && s.apu.dsp;
        if (d) {
            if (this.snd) { const L = d.samplesL, R = d.samplesR, n = d.sampleOffset; for (let i = 0; i < n; i++) this.snd.push((L[i] + R[i]) * 0.5); }
            d.sampleOffset = 0;
        }
        if (draw === false) return;
        const px = s.ppu.pixelOutput, o = this.rgba;
        for (let y = 0; y < 224; y++) {
            let i = (y + 1) * 1536, j = y * 1024;
            for (let x = 0; x < 256; x++, i += 6, j += 4) { o[j] = px[i]; o[j + 1] = px[i + 1]; o[j + 2] = px[i + 2]; }
        }
    }
    /** For the log when the picture stays one colour (0.10.2): where the CPU is, whether it has stopped or waits for
     *  an interrupt that never comes, whether the game has blanked the screen itself. */
    diag() {
        const s = this.snes, c = s.cpu, p = s.ppu, h = (v, n) => ('000' + (v >>> 0).toString(16)).slice(-n);
        return 'CPU at $' + h(c.r[1], 2) + ':' + h(c.br[4], 4) + (c.stopped ? ' stopped (STP)' : c.waiting ? ' waiting for an interrupt (WAI)' : '')
            + (c.e ? ', 6502 mode' : '') + ', screen ' + (p.forcedBlank ? 'blanked by the game' : 'on, brightness ' + p.brightness)
            + ', NMI ' + (s.nmiEnabled ? 'on' : 'off') + ', ' + this._romAt('code there', c.r[1], c.br[4], 8)
            + ', ' + this._romAt('reset vector', 0, 0xFFFC, 2) + ', ' + this._romAt('NMI vector', 0, 0xFFEA, 2);
    }
    /** 0.10.3, for the log: n bytes of the cartridge at bank:addr as a LoROM or HiROM game sees them (not the RAM). */
    _romAt(what, bank, addr, n) {
        const d = this.snes.cart && this.snes.cart.data;
        if (!d) return what + ' ?';
        const hi = RetroCore.snesHiRom(d), out = [];
        for (let i = 0; i < n; i++) {
            const a = addr + i, b = bank & 0x7F;
            const off = hi ? ((b & 0x3F) * 0x10000 + a) : (a >= 0x8000 ? b * 0x8000 + (a - 0x8000) : -1);
            out.push(off >= 0 ? ('0' + d[off % d.length].toString(16)).slice(-2) : '--');
        }
        return what + ' ' + out.join(' ');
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

/** Master System and Game Gear: JSMoo's sms_gg machine, started straight from the cartridge (as if the console's BIOS
 *  had handed over; no Sega BIOS is used or needed). Its picture: the Master System's 256 x 192, the Game Gear's
 *  160 x 144 middle of it. */
class SmsCore {
    constructor(rom, sys) {
        const M = require('./sms_core');
        this.sys = sys;
        const gg = sys === 'gg';
        this.w = gg ? 160 : 256; this.h = gg ? 144 : 192;
        this.rgba = new Uint8Array(this.w * this.h * 4);
        for (let i = 3; i < this.rgba.length; i += 4) this.rgba[i] = 255;
        const m = this.m = new M.SMSGG({ loaded: false, BIOS: null }, gg ? M.SMSGG_variants.GG : M.SMSGG_variants.SMS2, 0);
        m.sn76489.output.set_audio_params(179208, 48000, 800, 5);           // a sample every 1/800 of a frame (48 kHz)
        m.load_ROM_from_RAM('game', new Uint8Array(rom.buffer, rom.byteOffset, rom.length));
        this._cart();
        this.pad = m.controller1_in;
        if (gg) m.bus.gg_joymap.start = 1;                                   // Game Gear Start: 0 when pressed
        this.bits = 0;
        this.snd = null;
        const self = this, o = m.sn76489.output, plain = o.sample;
        o.sample = function (v) { if (!self.snd) return plain.call(this, v); this.next_buf_sample += this.clocks_per_sample; self.snd.push(v / 32768); };
    }
    sound(on) { this.snd = on ? new Sound(800 * SYS.sms.fps, 1.2) : null; }
    _cart() { const mp = this.m.bus.mapper; mp.enable_bios = 0; mp.enable_cart = 1; }
    frame(draw) {
        const m = this.m;
        m.run_frame();
        if (draw === false) return;
        const v = m.vdp, px = v.output[v.last_used_buffer], o = this.rgba;
        if (this.sys === 'gg') {
            const dy = Math.max(0, ((m.clock.timing.bottom_rendered_line + 1 - 144) >> 1));
            for (let y = 0, j = 0; y < 144; y++) {
                for (let x = 0, i = (y + dy) * 256 + 48; x < 160; x++, i++, j += 4) {
                    const c = px[i];
                    o[j] = (c & 15) * 17; o[j + 1] = ((c >> 4) & 15) * 17; o[j + 2] = ((c >> 8) & 15) * 17;
                }
            }
        } else {
            for (let i = 0, j = 0; i < 49152; i++, j += 4) {
                const c = px[i];
                o[j] = (c & 3) * 85; o[j + 1] = ((c >> 2) & 3) * 85; o[j + 2] = ((c >> 4) & 3) * 85;
            }
        }
    }
    buttons(player, bits) {
        if (player !== 1) return;
        const p = this.pad, m = this.m;
        p.up = bits & BTN.up ? 1 : 0; p.down = bits & BTN.down ? 1 : 0; p.left = bits & BTN.left ? 1 : 0; p.right = bits & BTN.right ? 1 : 0;
        p.b1 = bits & BTN.b ? 1 : 0; p.b2 = bits & BTN.a ? 1 : 0;
        if (this.sys === 'gg') m.bus.gg_joymap.start = bits & BTN.start ? 0 : 1;
        else p.start = bits & BTN.start ? 1 : 0;                              // the Master System's Pause (NMI)
        m.bus.update_inputs(p, null);
        this.bits = bits;
    }
    _snapOpts() {
        const m = this.m;
        // current_instruction: the Z80's entry in its shared opcode table: not saved (loading into it would change the
        // table), looked up again after loading, as JSMoo's own deserialize does
        return { skip: ['current_instruction', 'trace_peek'], drop: [m.bus.mapper.ROM, m.vdp.output && m.vdp.output[0], m.vdp.output && m.vdp.output[1]] };
    }
    save() { return { sys: this.sys, s: Snap.save(this.m, this._snapOpts()) }; }
    load(o) {
        if (!(o && o.sys === this.sys && o.s)) return;
        Snap.load(this.m, o.s, this._snapOpts());
        const M = require('./sms_core'), cpu = this.m.cpu;
        if (cpu.regs.IR !== M.Z80_S_DECODE) cpu.current_instruction = M.Z80_fetch_decoded(cpu.regs.IR, cpu.prefix_was);
        const v = this.m.vdp;
        v.cur_output = v.output[v.cur_output_num];                 // the picture buffer it draws into next (not saved)
        this.buttons(1, 0);
    }
}

function smsRegion(buf) {
    // "TMR SEGA" at 0x7FF0 (or 0x3FF0 / 0x1FF0 in smaller cartridges); the high nibble of the last header byte is the region:
    // 3 / 4 Master System, 5 / 6 / 7 Game Gear
    for (const o of [0x7FF0, 0x3FF0, 0x1FF0]) {
        if (buf.length < o + 16) continue;
        if (buf.toString('latin1', o, o + 8) !== 'TMR SEGA') continue;
        const r = buf[o + 15] >> 4;
        return r >= 5 && r <= 7 ? 'gg' : 'sms';
    }
    return null;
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
    /** As open(), from the game's file: a GBA game for mGBA is read straight into its memory (no copy of it here). */
    openFile(sys, file, sram) {
        if (sys === 'gba') {
            const G = require('./gba_wasm');
            if (G.available() && !process.env.ARCADE_GBA_JS) {
                try { return new G.Core({ file }, sram, RetroCore.log); } catch (e) { RetroCore.gbaWhy = String(e && e.message || e); }
            }
        }
        return RetroCore.open(sys, require('fs').readFileSync(file), sram);
    },
    open(sys, rom, sram) {
        if (sys === 'nes') return new NesCore(rom);
        if (sys === 'gba') {
            // mGBA in WebAssembly (several times lighter on the car); the JavaScript core if it can't run here
            const G = require('./gba_wasm');
            if (G.available() && !process.env.ARCADE_GBA_JS) {
                try { return new G.Core(rom, sram, RetroCore.log); } catch (e) { RetroCore.gbaWhy = String(e && e.message || e); }
            } else RetroCore.gbaWhy = 'WebAssembly is not available';
            return new GbaCore(rom, sram);
        }
        if (sys === 'snes') return new SnesCore(rom, sram);
        if (sys === 'sms' || sys === 'gg') return new SmsCore(rom, sys);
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
        // Master System / Game Gear: by the file's name (a Japanese cartridge often has no header), checked against the
        // header when there is one; at least 8 KB and a whole number of KB
        const smsName = /\.(sms|gg)$/i.exec(String(name || ''));
        if (smsName && buf.length >= 0x2000 && buf.length % 1024 === 0) return smsRegion(buf) || smsName[1].toLowerCase();
        return null;
    },
    /** What a SNES cartridge is, from its header: { name, text (for the log), needs } where needs says why this
     *  player (SnesJs: LoROM and HiROM, the console alone) can't run it: an extra chip in the cartridge (the header's
     *  byte 0x16: a low nibble of 3 or more has one, the high nibble says which), the ExHiROM layout of the biggest
     *  games, or over 4 MB. Only from a header that looks right (score 4+), so a home-made program is never refused. */
    snesCart(d) {
        if (d.length % 0x8000 === 512) d = d.subarray(512);
        const hi = RetroCore.snesHiRom(d), o = hi ? 0xFFC0 : 0x7FC0, sure = snesHeaderScore(d, o) >= 4;
        let name = '';
        for (let i = o; i < o + 21 && i < d.length; i++) { const c = d[i]; if (c >= 32 && c < 127) name += String.fromCharCode(c); }
        const map = d[o + 0x15], type = d[o + 0x16], kb = Math.round(d.length / 1024);
        const CHIP = { 0: 'a DSP chip (DSP-1 to 4)', 1: 'the Super FX chip', 2: 'the OBC-1 chip', 3: 'the SA-1 chip', 4: 'the S-DD1 chip',
            5: 'the S-RTC clock chip', 14: 'another console\'s hardware (Super Game Boy or Satellaview)', 15: 'a custom chip (Cx4, SPC7110 or ST010/011)' };
        let needs = null;
        if (sure && (type & 15) >= 3) needs = 'needs ' + (CHIP[type >> 4] || 'an extra chip') + ' in its cartridge';
        else if (sure && (map & 0xEF) === 0x25) needs = 'is an ExHiROM cartridge';
        else if (d.length > 0x400000) needs = 'is over 4 MB';
        const text = (hi ? 'HiROM' : 'LoROM') + ', ' + kb + ' KB, map 0x' + (map || 0).toString(16) + ', chips 0x' + (type || 0).toString(16)
            + (sure ? '' : ' (its header looks wrong: a home-made program?)') + (needs ? ': it ' + needs + ', which the Arcade\'s SNES player can\'t run' : '');
        return { name: name.trim(), text, needs: needs ? 'It ' + needs + ', which the Arcade\'s SNES player can\'t run yet' : null };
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
