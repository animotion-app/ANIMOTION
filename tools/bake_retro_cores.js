#!/usr/bin/env node
'use strict';
/**
 * The ANIMOTION Arcade's Retro section's emulator cores, made into app files (apps/animotion_arcade/nes_core.js,
 * gb_core.js, gba_core.js + gba_bios.js, snes_core.js and sms_core.js) from their upstream checkouts. All are plain JavaScript (no
 * native code, no WebAssembly) and run on the car's Node 8. Licences: jsnes Apache-2.0; GameBoy-Online, IodineGBA,
 * the Cult-of-GBA BIOS, SnesJs and JSMoo MIT; all allow use in a paid app (NOTICE lists them).
 *
 *   git clone https://github.com/bfirsh/jsnes          (pinned: 76366868000770add5354dc419c9b9bdab19c30f)
 *   git clone https://github.com/taisel/GameBoy-Online (pinned: 47f9f638a8a9445aaa75050f634e437baa34aae0)
 *   git clone https://github.com/taisel/IodineGBA      (pinned: a6aa38941739701f85b5a4e589c9fdd4b5008ad0)
 *   git clone https://github.com/Cult-of-GBA/BIOS      (pinned: 61158c3ca38e5742425c65ae3d7080c02f59df57)
 *   git clone https://github.com/angelo-wf/SnesJs      (pinned: b904fdb63be15dc0470b69091622ba5b1bde7275)
 *   git clone https://github.com/raddad772/jsmoo       (pinned: 359d18e6ea8a8c1e275954d097071b83e6fdbd24)
 *   node tools/bake_retro_cores.js <jsnes dir> <GameBoy-Online dir> [<IodineGBA dir> <Cult-of-GBA BIOS dir> <SnesJs dir> [<jsmoo dir>]]
 *
 * jsnes is ES modules and newer syntax: bundled to one CommonJS file for ES2017 with esbuild (npx esbuild, or
 * $ESBUILD). GameBoy-Online is a browser script: wrapped with stand-ins for the few browser things it touches (its
 * settings, its log, a canvas that draws nothing: the frame is taken from its buffer instead) and sound off.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const [nesDir, gbDir, gbaDir, biosDir, snesDir, mooDir] = process.argv.slice(2);
if (!nesDir || !gbDir) { console.error('usage: node tools/bake_retro_cores.js <jsnes dir> <GameBoy-Online dir>'); process.exit(1); }
const OUT = path.join(__dirname, '..', 'apps', 'animotion_arcade');
const rev = (d) => { try { return execFileSync('git', ['-C', d, 'rev-parse', 'HEAD']).toString().trim(); } catch (e) { return 'unknown'; } };

/* ---- NES: jsnes ---- */
const esbuild = process.env.ESBUILD || 'esbuild';
const tmp = path.join(require('os').tmpdir(), 'jsnes_bundle.js');
execFileSync(esbuild, [path.join(nesDir, 'src', 'index.js'), '--bundle', '--format=cjs', '--platform=node', '--target=es2017', '--legal-comments=inline', '--outfile=' + tmp], { stdio: 'inherit' });
const nesHead = '/* nes_core.js: jsnes (https://github.com/bfirsh/jsnes, ' + rev(nesDir) + '), bundled for Node 8 by tools/bake_retro_cores.js.\n'
    + ' * Copyright the jsnes authors (AUTHORS.md upstream). Licensed under the Apache License, Version 2.0; the licence text is in NOTICE.\n'
    + ' * Unmodified apart from the bundling. */\n';
fs.writeFileSync(path.join(OUT, 'nes_core.js'), nesHead + fs.readFileSync(tmp, 'utf8'));

/* ---- Game Boy / Game Boy Color: GameBoy-Online ---- */
const core = fs.readFileSync(path.join(gbDir, 'js', 'GameBoyCore.js'), 'utf8');
const gbHead = `/* gb_core.js: GameBoyCore.js of GameBoy-Online (https://github.com/taisel/GameBoy-Online, ${rev(gbDir)}) by Grant Galitz
 * (taisel), MIT licence (text in NOTICE). Wrapped by tools/bake_retro_cores.js for Node: the stand-ins below take the place of
 * the page it was written for; the core itself is unmodified. */
// (not strict mode: the core was written for a sloppy-mode page)
// GameBoyIO.js's settings: sound off, no boot ROM, Game Boy Color mode first, colourised original Game Boy games, typed
// arrays, one emulator iteration per frame (1000 / 59.7275 ms), browser scaling (none here), no smoothing
var settings = [false, false, false, 1, true, false, 16.7427, 10, 20, false, false, false, false, false, [true, true, true, true]];   // [14]: the four sound channels (0.10.6: on; only heard when retro_core.js asks for the sound)
var cout = function () {};
var pause = function () {};
var initNewCanvas = function () {};      // GameBoyIO.js resizes its page's canvas here
var window = {};                          // no browser: none of its frame or audio hooks
var navigator = { userAgent: 'node' };
function fakeCanvas() {
    var ctx = { createImageData: function (w, h) { return { data: new Uint8ClampedArray(w * h * 4) }; }, getImageData: function (x, y, w, h) { return { data: new Uint8ClampedArray(w * h * 4) }; }, putImageData: function () {}, drawImage: function () {} };
    return { width: 160, height: 144, style: {}, getContext: function () { return ctx; }, setAttribute: function () {}, getAttribute: function () { return ''; } };
}
var document = { createElement: function () { return fakeCanvas(); } };
var XAudioServer = function () { throw new Error('no sound'); };
`;
fs.writeFileSync(path.join(OUT, 'gb_core.js'), gbHead + core + '\nGameBoyCore.fakeCanvas = fakeCanvas;\nmodule.exports = GameBoyCore;\n');
console.log('wrote nes_core.js and gb_core.js to ' + OUT);
if (!gbaDir) process.exit(0);

/* ---- Game Boy Advance: IodineGBA, with the Cult-of-GBA BIOS (an open replacement for the console's own) ---- */
// the core's files in the order its page loads them, less the page's worker files (no threads here: drawn in line)
const page = fs.readFileSync(path.join(gbaDir, 'index.html'), 'utf8');
const gbaFiles = (page.match(/src="IodineGBA\/[^"]+\.js"/g) || []).map((m) => m.slice(5, -1)).filter((f) => !/graphics\/Worker\.js$|core\/Worker\.js$/.test(f));
if (gbaFiles.length < 40) { console.error('IodineGBA: its page lists ' + gbaFiles.length + ' files; expected 44'); process.exit(1); }
const gbaHead = `/* gba_core.js: IodineGBA (https://github.com/taisel/IodineGBA, ${rev(gbaDir)}) by Grant Galitz (taisel), MIT licence (text in
 * NOTICE). Joined into one file by tools/bake_retro_cores.js; each file's "use strict" line is taken off (they were
 * separate scripts on a page), nothing else in them is changed. */
var self = {};        // the page's worker test: no workers here
var window = {};
`;
fs.writeFileSync(path.join(OUT, 'gba_core.js'), gbaHead + gbaFiles.map((f) => '// ---- ' + f + '\n' + fs.readFileSync(path.join(gbaDir, f), 'utf8').replace(/^\uFEFF?"use strict";/, '')).join('\n') + '\nmodule.exports = GameBoyAdvanceEmulator;\n');
const bios = fs.readFileSync(path.join(biosDir, 'bios.bin'));
if (bios.length !== 16384) { console.error('Cult-of-GBA BIOS: bios.bin is ' + bios.length + ' bytes; expected 16384'); process.exit(1); }
// as a .js file (the app's build packs .js files): the 16 KB BIOS as base64
fs.writeFileSync(path.join(OUT, 'gba_bios.js'), '/* gba_bios.js: the Cult-of-GBA BIOS (https://github.com/Cult-of-GBA/BIOS, ' + rev(biosDir) + '), an open\n'
    + ' * replacement for the Game Boy Advance\'s own BIOS by DenSinH and fleroviux, MIT licence (text in NOTICE); bios.bin as base64. */\n'
    + "'use strict';\nmodule.exports = Buffer.from('" + bios.toString('base64') + "', 'base64');\n");

/* ---- SNES: SnesJs ---- */
const snesFiles = ['cart.js', 'dsp.js', 'spc.js', 'apu.js', 'pipu.js', 'cpu.js', 'snes.js'];
const snesHead = `/* snes_core.js: SnesJs (https://github.com/angelo-wf/SnesJs, ${rev(snesDir)}) by angelo_wf, MIT licence (text in NOTICE).
 * Joined into one file by tools/bake_retro_cores.js with the few page helpers it uses (from its js/main.js); the
 * emulator's own files are unchanged. */
var header;                                   // its loadRom keeps the header here
function log() {}
function getByteRep(val) { return ("0" + val.toString(16)).slice(-2).toUpperCase(); }
function getWordRep(val) { return ("000" + val.toString(16)).slice(-4).toUpperCase(); }
function getLongRep(val) { return ("00000" + val.toString(16)).slice(-6).toUpperCase(); }
function clearArray(arr) { for (let i = 0; i < arr.length; i++) arr[i] = 0; }
`;
fs.writeFileSync(path.join(OUT, 'snes_core.js'), snesHead + snesFiles.map((f) => '// ---- snes/' + f + '\n' + fs.readFileSync(path.join(snesDir, 'snes', f), 'utf8')).join('\n') + '\nmodule.exports = Snes;\n');
console.log('wrote gba_core.js, gba_bios.js and snes_core.js to ' + OUT);
if (!mooDir) process.exit(0);

/* ---- Master System / Game Gear: JSMoo's sms_gg machine and the parts it uses (its Z80, SN76489, pad, helpers) ---- */
const mooFiles = ['helpers.js', 'helpers/machine_description.js', 'debugging.js',
    'component/cpu/z80/z80_opcodes.js', 'component/cpu/z80/z80_generated_opcodes.js', 'component/cpu/z80/z80.js',
    'component/audio/sn76489/sn76489.js', 'component/controller/sms_joypad.js',
    'system/sms_gg/sms_gg.js', 'system/sms_gg/sms_gg_io.js', 'system/sms_gg/sms_gg_mapper_sega.js', 'system/sms_gg/sms_gg_vdp.js'];
// (its helpers/serialization_service.js is left out: only JSMoo's own save code uses it, and the Arcade saves with snap.js)
const mooRaw = `var window = {};                 // stand-ins for the web page JSMoo was written for
var document = undefined;
function alert() {}
var console = { log: function () {}, warn: function () {}, error: function () {} };   // it logs as it loads a game
var SharedArrayBuffer = global.SharedArrayBuffer || ArrayBuffer;                   // the picture's buffers (no threads here)
` + mooFiles.map((f) => '// ---- ' + f + '\n' + fs.readFileSync(path.join(mooDir, f), 'utf8').replace(/^\uFEFF?"use strict";/, '')).join('\n')
    + '\nmodule.exports = { SMSGG: SMSGG, SMSGG_variants: SMSGG_variants, Z80_fetch_decoded: Z80_fetch_decoded, Z80_S_DECODE: Z80_S_DECODE };\n';
const mooTmp = path.join(require('os').tmpdir(), 'sms_core_raw.js');
fs.writeFileSync(mooTmp, mooRaw);
// JSMoo uses class fields (newer than Node 8): esbuild turns them into constructor assignments, nothing else changes
execFileSync(esbuild, [mooTmp, '--target=node8', '--outfile=' + mooTmp + '.out.js', '--log-level=warning'], { stdio: 'inherit' });
fs.writeFileSync(path.join(OUT, 'sms_core.js'), `/* sms_core.js: the Master System / Game Gear machine of JSMoo (https://github.com/raddad772/jsmoo, ${rev(mooDir)}) by
 * raddad772, MIT licence (text in NOTICE), with the parts it uses. Joined into one file by tools/bake_retro_cores.js with
 * stand-ins for the web page (above the first file) and lowered to Node 8 by esbuild; the emulator is not modified. */
` + fs.readFileSync(mooTmp + '.out.js', 'utf8'));
console.log('wrote sms_core.js to ' + OUT);
