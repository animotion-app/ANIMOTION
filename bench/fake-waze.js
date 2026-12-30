'use strict';
/**
 * fake-waze.js - a stand-in for waze-on-cluster on the Mac bench, to test shared/waze.js ("Show Waze map inside
 * the theme"). It writes <dir>/status.json once a second like the real tool ({ state, target, ... }, 0644, by
 * rename) and listens on <dir>/ctl.sock for its newline JSON commands, logging each one. Like the real control
 * socket it has one owner: with --busy N the first N connections get the "busy" status and are closed.
 *
 *   node bench/fake-waze.js bench/.data/waze [--state showing|idle] [--target map|panel] [--busy N]
 *   kill -USR1 <pid>   flips the state between showing and idle (the phone's map coming and going)
 *   then run the bench with WAZE_STATUS=<dir>/status.json WAZE_CTL=<dir>/ctl.sock
 * Hosting (waze-on-cluster 0.14.5): with BENCH_HOST_LAYERS=1 the bench writes <dir>/hosted (1 or 0) as cluster-render's
 * "host" event says, and the status says "hosted": 1 while it is 1, as the real tool does once its map is in a theme.
 * The map on the HUD (its app's "Show on: HUD"): --hud on starts with it on (kill -USR2 <pid> turns it on and off), and the
 * status says "hud", "hud_state" (showing while the phone's map shows), "hud_width_pct", "hud_x" and "hud_y" as the real
 * tool's does; the owner's {"cmd":"hud",...} commands change them as they do it. The bench draws the map on the HUD where
 * they put it (server.js, "Waze's map on the HUD").
 * Bench only; never on the car.
 */
const fs = require('fs');
const net = require('net');
const path = require('path');

const args = process.argv.slice(2);
const dir = path.resolve(args[0] || 'bench/.data/waze');
const opt = (k, d) => { const i = args.indexOf('--' + k); return i > 0 ? args[i + 1] : d; };
let state = opt('state', 'showing'), target = opt('target', 'map'), busyLeft = Number(opt('busy', 0));
// the HUD map: on or off, its width in % of the HUD's (0: the tool's own box), its move from the centre
const hud = { on: opt('hud', 'off') === 'on', pct: Number(opt('hud-pct', 0)) || 0, x: 0, y: 0 };
const log = (s) => console.log(new Date().toISOString().slice(11, 19) + ' fake-waze: ' + s);

fs.mkdirSync(dir, { recursive: true });
const sockPath = path.join(dir, 'ctl.sock'), statusPath = path.join(dir, 'status.json');
try { fs.unlinkSync(sockPath); } catch (e) { /* none */ }

function hosted() { try { return fs.readFileSync(path.join(dir, 'hosted'), 'utf8').trim() === '1'; } catch (e) { return false; } }
let wasHosted = false;
function writeStatus() {
    const s = { state, target, page: state === 'showing' ? 'Waze map, 15 frames/s' : null, reason: state === 'idle' ? 'Waiting for the phone\'s map' : null,
        cluster: 1, hud: hud.on ? 1 : 0, hud_state: !hud.on ? 'off' : state === 'showing' ? 'showing' : 'idle',
        hud_width_pct: hud.pct, hud_x: hud.x, hud_y: hud.y, hud_keep_shown: 0 };
    if (opt('card', '0') !== 'none') s.carplay_card = 0;          // (0.18's status: the phone's own directions can be asked for)
    const h = hosted();
    if (h) s.hosted = 1;
    if (h !== wasHosted) { wasHosted = h; log(h ? 'map hosted (status "hosted": 1)' : 'map on its own slot'); }
    fs.writeFileSync(statusPath + '.tmp', JSON.stringify(s) + '\n', { mode: 0o644 });
    fs.renameSync(statusPath + '.tmp', statusPath);
}
setInterval(writeStatus, 1000);
writeStatus();

let owner = null;
net.createServer((c) => {
    if (owner || busyLeft > 0) {
        if (busyLeft > 0) busyLeft--;
        log('second connection refused (busy)');
        c.end('{"ev":"status","state":"error","target":null,"page":null,"reason":"busy"}\n');
        return;
    }
    owner = c;
    let buf = '';
    c.setEncoding('utf8');
    c.on('data', (d) => {
        buf += d;
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
            const line = buf.slice(0, i); buf = buf.slice(i + 1);
            let m = null;
            try { m = JSON.parse(line); } catch (e) { log('malformed line, owner dropped: ' + line); c.destroy(); return; }
            log('command ' + JSON.stringify(m));
            if (m.cmd === 'start' && ['map', 'sail', 'panel'].indexOf(m.target) >= 0) { target = m.target === 'sail' ? 'map' : m.target; writeStatus(); }
            if (m.cmd === 'hud') {
                // values as strings, as the tool takes them (control.h); the tool's limits
                const num = (v, lo, hi) => { const n = Number(v); return isFinite(n) ? Math.max(lo, Math.min(hi, Math.round(n))) : null; };
                if (m.on !== undefined) hud.on = String(m.on) === '1';
                if (m.hud_width_pct !== undefined) { const p = num(m.hud_width_pct, 0, 100); if (p !== null) hud.pct = p && p < 20 ? 0 : Math.min(p, 85); }
                if (m.hud_x !== undefined) { const v = num(m.hud_x, -800, 800); if (v !== null) hud.x = v; }
                if (m.hud_y !== undefined) { const v = num(m.hud_y, -800, 800); if (v !== null) hud.y = v; }
                writeStatus();
            }
            const s = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
            c.write(JSON.stringify(Object.assign({ ev: 'status' }, s)) + '\n');
        }
    });
    c.on('close', () => { if (owner === c) owner = null; log('owner disconnected'); });
    c.on('error', () => {});
}).listen(sockPath, () => log('listening on ' + sockPath + ', state ' + state + ', target ' + target + (busyLeft ? ', busy for ' + busyLeft : '')));

process.on('SIGUSR1', () => { state = state === 'showing' ? 'idle' : 'showing'; log('state -> ' + state); writeStatus(); });
process.on('SIGUSR2', () => { hud.on = !hud.on; log('HUD map ' + (hud.on ? 'on' : 'off')); writeStatus(); });
