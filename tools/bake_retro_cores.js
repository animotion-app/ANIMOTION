#!/usr/bin/env node
'use strict';
/**
 * The ANIMOTION Arcade's Retro section's emulator cores, made into app files (apps/animotion_arcade/nes_core.js and
 * gb_core.js) from their upstream checkouts. Both are plain JavaScript (no native code, no WebAssembly) and run on the
 * car's Node 8. Licences: jsnes Apache-2.0, GameBoy-Online MIT; both allow use in a paid app (NOTICE lists them).
 *
 *   git clone https://github.com/bfirsh/jsnes          (pinned: 76366868000770add5354dc419c9b9bdab19c30f)
 *   git clone https://github.com/taisel/GameBoy-Online (pinned: 47f9f638a8a9445aaa75050f634e437baa34aae0)
 *   node tools/bake_retro_cores.js <jsnes dir> <GameBoy-Online dir>
 *
 * jsnes is ES modules and newer syntax: bundled to one CommonJS file for ES2017 with esbuild (npx esbuild, or
 * $ESBUILD). GameBoy-Online is a browser script: wrapped with stand-ins for the few browser things it touches (its
 * settings, its log, a canvas that draws nothing: the frame is taken from its buffer instead) and sound off.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const [nesDir, gbDir] = process.argv.slice(2);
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
var settings = [false, false, false, 1, true, false, 16.7427, 10, 20, false, false, false, false, false, [false, false, false, false]];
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
