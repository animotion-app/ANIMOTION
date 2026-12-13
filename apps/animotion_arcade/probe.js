'use strict';
/**
 * probe.js - the "Car check" (testing build): what this car's head unit offers the Arcade's next steps, read only.
 * It changes nothing and writes nothing: it reads a few system files, lists a few folders and runs two harmless
 * commands (uname, id), each with a short time limit. The phone page shows the answer (and the app's log keeps it).
 *
 *   - processor, Node, memory: how heavy an emulator the car can take
 *   - WebAssembly: C emulators compiled to it would run inside the app (the kit's Doom does this)
 *   - can the app start a program of its own (a native helper)?
 *   - sound: sound cards (/proc/asound, /dev/snd), sound servers' sockets, player programs
 *
 * Plain Node 8.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');

function read(f, max) { try { return fs.readFileSync(f, 'utf8').slice(0, max || 600).trim(); } catch (e) { return '(' + (e.code || e.message) + ')'; } }
function list(d) { try { return fs.readdirSync(d).slice(0, 40).join(' ') || '(empty)'; } catch (e) { return '(' + (e.code || e.message) + ')'; } }
function can(f, mode) { try { fs.accessSync(f, mode); return 'yes'; } catch (e) { return 'no (' + (e.code || '') + ')'; } }
function exists(f) { try { fs.statSync(f); return true; } catch (e) { return false; } }

function run(cmd, args, done) {
    let out = '';
    try {
        cp.execFile(cmd, args, { timeout: 2000, maxBuffer: 16384 }, (err, so, se) => {
            out = err ? 'failed: ' + (err.code || err.message) : String(so || se || '').trim().slice(0, 200);
            done(out);
        });
    } catch (e) { done('failed: ' + (e.code || e.message)); }
}

function check(dataDir, done) {
    const L = [];
    const cpus = os.cpus() || [];
    L.push('Processor: ' + process.arch + ', ' + cpus.length + ' x ' + (cpus[0] ? cpus[0].model + ' @ ' + cpus[0].speed + ' MHz' : '?'));
    L.push('Node ' + process.version + ', memory ' + Math.round(os.totalmem() / 1048576) + ' MB (' + Math.round(os.freemem() / 1048576) + ' free), app uses ' + Math.round(process.memoryUsage().rss / 1048576) + ' MB');
    let wasm = 'no';
    try {
        // the smallest module there is (just the header): can this Node build and start one?
        const m = new WebAssembly.Module(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]));
        new WebAssembly.Instance(m, {}); wasm = 'yes';
    } catch (e) { wasm = 'no (' + e.message + ')'; }
    L.push('WebAssembly: ' + wasm);
    L.push('Sound cards: ' + read('/proc/asound/cards', 400).replace(/\s+/g, ' '));
    L.push('/dev/snd: ' + list('/dev/snd'));
    if (exists('/dev/snd')) { const f = (list('/dev/snd').split(' ').filter((x) => /^pcm.*p$/.test(x))[0]); if (f) L.push('Can open ' + f + ' to play: ' + can(path.join('/dev/snd', f), fs.constants.W_OK)); }
    const sockets = ['/run/pulse/native', '/var/run/pulse/native', '/run/user/0/pulse/native', '/tmp/pulse-socket', '/run/pipewire-0', '/run/user/0/pipewire-0', '/dev/shm'];
    L.push('Sound servers: ' + sockets.filter(exists).map((s) => s + (s === '/dev/shm' ? '' : ' (' + can(s, fs.constants.W_OK) + ')')).join(', '));
    const players = ['/usr/bin/aplay', '/bin/aplay', '/usr/bin/pacat', '/usr/bin/paplay', '/usr/bin/gst-launch-1.0', '/usr/bin/pw-play', '/usr/bin/speaker-test'];
    L.push('Players: ' + (players.filter(exists).join(' ') || 'none found'));
    L.push('/run: ' + list('/run'));
    L.push('App folder: ' + (dataDir || '?') + ' (writable ' + can(dataDir || '.', fs.constants.W_OK) + ')');
    run('uname', ['-a'], (u) => {
        L.push('Run a program (uname): ' + u);
        run('id', [], (i) => { L.push('Runs as: ' + i); done(L.join('\n')); });
    });
}

module.exports = { check };
