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
const http = require('http');
const https = require('https');
const net = require('net');
const tls = require('tls');
const dgram = require('dgram');
const dns = require('dns');
const crypto = require('crypto');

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

/** 0.10.7: can a phone on the car's own Wi-Fi reach the app straight (no internet between them: the game's sound and
 *  the controls a fraction of the delay)? Only a phone can tell: a tiny page on the car's network addresses for
 *  2 minutes, the phone page shows links to it, and a phone that opens one is logged. Started only by the Car check. */
let wifiServer = null;
function wifiTest(log, done) {
    const addrs = [];
    const ifs = os.networkInterfaces() || {};
    Object.keys(ifs).forEach((name) => (ifs[name] || []).forEach((a) => { if (a.family === 'IPv4' && !a.internal) addrs.push({ name, ip: a.address }); }));
    const lines = ['Network: ' + (addrs.map((a) => a.name + ' ' + a.ip).join(', ') || 'no addresses')];
    if (wifiServer) { try { wifiServer.close(); } catch (e) { /* closed */ } wifiServer = null; }
    let srv;
    try {
        srv = http.createServer((req, res) => {
            const who = (req.socket && req.socket.remoteAddress) || '?', at = req.headers.host || '?';
            if (log) log('car check: a phone reached the car straight over its network: ' + who + ' opened http://' + at + req.url);
            res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
            res.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font:18px sans-serif;background:#0d0820;color:#fff;padding:24px">'
                + '<h2 style="color:#5dff6a">This phone reached the car directly</h2><p>Over the car\'s own network (' + at + '), no internet in between.</p>'
                + '<p>Go back to the Arcade and download the log for the developer.</p></body>');
        });
        srv.on('error', (e) => { lines.push('Wi-Fi test: the app can\'t listen (' + (e.code || e.message) + ')'); wifiServer = null; done(lines, []); });
        srv.listen(0, '0.0.0.0', () => {
            wifiServer = srv;
            const port = srv.address().port, links = addrs.map((a) => 'http://' + a.ip + ':' + port + '/car-test');
            lines.push('Wi-Fi test: the app listens on port ' + port + ' for 2 minutes. On the car\'s Wi-Fi, open one of the links below on this phone: if it loads, a direct link can work');
            setTimeout(() => { if (wifiServer === srv) { try { srv.close(); } catch (e) { /* closed */ } wifiServer = null; } }, 120000);
            done(lines, links);
        });
    } catch (e) { lines.push('Wi-Fi test: ' + e.message); done(lines, []); }
}

/** 0.10.8 (the owner, Dec 16 2026: Xbox Cloud Gaming, then "can we get this same setup natively on the arcade", a PS
 *  Remote Play client): can a game be streamed to this car? Three things, read only:
 *  - the hardware video decoder (Maps on cluster decodes CarPlay's H.264 with Intel's on /dev/dri/renderD128, as root):
 *    may this app open it, and which VA-API / Media SDK drivers and libraries are there;
 *  - what draws the main screen (a compositor's sockets, its processes), to see whether a program could show video on it;
 *  - the car's browser (mgu-browser): which engine and version, for xbox.com/play. */
function procs() {
    const out = [];
    try {
        fs.readdirSync('/proc').forEach((d) => {
            if (!/^\d+$/.test(d)) return;
            let c = '';
            try { c = fs.readFileSync('/proc/' + d + '/cmdline', 'utf8').split('\0').filter(Boolean).join(' '); } catch (e) { return; }
            if (!c) { try { c = '[' + fs.readFileSync('/proc/' + d + '/comm', 'utf8').trim() + ']'; } catch (e) { return; } }
            out.push(c);
        });
    } catch (e) { /* none */ }
    return out;
}
// names matching re under dirs (3 folders deep, 4000 folders at most), each file once (/lib and /usr/lib can be one)
function findFiles(dirs, re, max, dirsOnly) {
    const hit = [], seen = new Set();
    let visits = 0;
    const walk = (d, depth) => {
        if (hit.length >= max || depth > 3 || ++visits > 4000) return;
        let real; try { real = fs.realpathSync(d); } catch (e) { return; }
        if (seen.has(real)) return; seen.add(real);
        let names; try { names = fs.readdirSync(d); } catch (e) { return; }
        names.forEach((n) => {
            if (hit.length >= max) return;
            const f = path.join(d, n);
            let st; try { st = fs.lstatSync(f); } catch (e) { return; }
            const dir = st.isDirectory() && !st.isSymbolicLink();
            if (re.test(n) && (!dirsOnly || dir)) { let r = f; try { r = fs.realpathSync(f); } catch (e) { /* as is */ } if (!seen.has('f:' + r)) { seen.add('f:' + r); hit.push(f); } }
            if (dir) walk(f, depth + 1);
        });
    };
    dirs.forEach((d) => walk(d, 0));
    return hit;
}
function streamCheck(L) {
    // 1. the hardware video decoder
    L.push('--- streaming: the video decoder');
    L.push('/dev/dri: ' + list('/dev/dri'));
    ['/dev/dri/renderD128', '/dev/dri/card0'].forEach((f) => {
        if (!exists(f)) return;
        let st = null; try { st = fs.statSync(f); } catch (e) { /* none */ }
        let open = 'no';
        try { const fd = fs.openSync(f, 'r+'); fs.closeSync(fd); open = 'yes'; } catch (e) { open = 'no (' + (e.code || e.message) + ')'; }
        L.push(path.basename(f) + ': uid ' + (st && st.uid) + ' gid ' + (st && st.gid) + ' mode ' + (st ? (st.mode & 0o777).toString(8) : '?') + ', this app can open it: ' + open);
    });
    const libs = findFiles(['/usr/lib', '/usr/lib64', '/opt'], /^(libva(-drm|-wayland)?\.so\.\d+$|iHD_drv_video\.so|i965_drv_video\.so|libmfx\.so\.\d+$|libmfxhw64\.so\.\d+$|libvpl\.so\.\d+$|libavcodec\.so\.\d+$|libgstvaapi\.so|libgstmsdk\.so|libopus\.so\.\d+$)/, 20);
    L.push('Video libraries: ' + (libs.map((f) => f.replace(/^\/usr\/lib(64)?\/(x86_64-linux-gnu\/)?/, '')).join(' ') || 'none found'));
    try { L.push('This app\'s groups: ' + (process.getgroups ? process.getgroups().join(',') : '?')); } catch (e) { /* none */ }

    // 2. what draws the main screen
    L.push('--- streaming: the main screen');
    ['WAYLAND_DISPLAY', 'XDG_RUNTIME_DIR', 'DISPLAY', 'QT_QPA_PLATFORM'].forEach((k) => { if (process.env[k]) L.push(k + '=' + process.env[k]); });
    const socks = [];
    ['/run', '/tmp', '/run/user', '/run/platform', '/var/run'].forEach((d) => { try { fs.readdirSync(d).forEach((n) => { if (/wayland|weston|layermanager|ilm|compositor|screen|display/i.test(n)) socks.push(path.join(d, n)); }); } catch (e) { /* none */ } });
    try { fs.readdirSync('/run/user').forEach((u) => { try { fs.readdirSync('/run/user/' + u).forEach((n) => { if (/wayland/i.test(n)) socks.push('/run/user/' + u + '/' + n); }); } catch (e) { /* none */ } }); } catch (e) { /* none */ }
    socks.slice(0, 12).forEach((f) => {
        let st = null; try { st = fs.statSync(f); } catch (e) { /* none */ }
        L.push('Socket ' + f + (st ? ': uid ' + st.uid + ' gid ' + st.gid + ' mode ' + (st.mode & 0o777).toString(8) + ', this app may write: ' + can(f, fs.constants ? fs.constants.W_OK : 2) : ''));
    });
    if (!socks.length) L.push('No compositor sockets found in /run, /tmp, /run/user');
    L.push('/dev/fb: ' + (list('/dev').split(' ').filter((n) => /^fb\d/.test(n)).join(' ') || 'none'));
    const ps = procs();
    const gfx = ps.filter((c) => /wayland|weston|layermanager|ilm|compositor|kanzi|hmi|mainapp|qtwebengine|chrom|webkit|wpe|cog|browser|carplay|aapd|surface|display|gfx|graphics/i.test(c));
    L.push('Processes that draw or show video (' + gfx.length + ' of ' + ps.length + '):');
    gfx.slice(0, 25).forEach((c) => L.push('  ' + c.slice(0, 160)));

    // 3. the car's browser
    L.push('--- streaming: the browser');
    const here = path.resolve(__dirname), appsDir = path.dirname(path.dirname(here));
    L.push('This app: ' + here + ' | apps beside it: ' + list(path.dirname(here)).slice(0, 300));
    const bdirs = findFiles([path.dirname(here), appsDir, '/opt', '/usr/share', '/run/mgu-browser'], /browser/i, 8, true);
    L.push('Browser folders: ' + (bdirs.join(' ') || 'none found'));
    const engines = findFiles(bdirs.concat(['/usr/lib', '/usr/lib64', '/opt']), /^(libQt5WebEngineCore\.so.*|libQt6WebEngineCore\.so.*|QtWebEngineProcess|libWPEWebKit.*\.so.*|libwebkit2gtk.*\.so.*|libcef\.so|chrome|chromium|cog|libEGL\.so)$/, 15);
    L.push('Browser engines: ' + (engines.join(' ') || 'none found'));
    bdirs.forEach((d) => ['app.json', 'package.json', 'manifest.json', 'VERSION', 'version.txt'].forEach((n) => { const f = path.join(d, n); if (exists(f)) L.push(f + ': ' + read(f, 300).replace(/\s+/g, ' ')); }));
    const qtw = engines.filter((f) => /WebEngineCore/.test(f))[0];
    if (qtw) L.push('Qt WebEngine: ' + path.basename(fs.realpathSync(qtw)));
}

/** 0.10.9 (the owner: "xbox cloud gaming is mainly what i want to focus on"): Xbox Cloud Gaming is one WebRTC
 *  connection (H.264 video, Opus sound, the controller on a data channel) straight to Microsoft's server over UDP, with
 *  no relay (xbox-xcloud-player: no ICE servers; the server's candidates come over HTTPS). So, from the car's own
 *  connection: does UDP get out (STUN to two servers from one socket: their replies, and whether both saw the same
 *  outside port, which a direct connection needs), how long a connection to Xbox's UK server takes (TCP only: no
 *  sign-in, nothing sent), and how fast a 3 MB download comes (Cloudflare's speed test). About 3 MB of data. */
function stun(lookup, servers, done) {
    const sock = dgram.createSocket('udp4'), out = {}, ids = {};
    let left = servers.length, fin = false;
    const end = () => { if (fin) return; fin = true; clearTimeout(t); try { sock.close(); } catch (e) { /* closed */ } done(out); };
    const t = setTimeout(end, 4000);
    sock.on('error', (e) => { out.err = e.code || e.message; end(); });
    sock.on('message', (m) => {
        if (m.length < 20 || m.readUInt16BE(0) !== 0x0101) return;
        const id = m.slice(8, 20).toString('hex'), s = ids[id];
        if (!s || out[s.name]) return;
        let off = 20, port = 0, ip = '';
        while (off + 4 <= m.length) {
            const type = m.readUInt16BE(off), len = m.readUInt16BE(off + 2), v = off + 4;
            if ((type === 0x0020 || type === 0x0001) && m[v + 1] === 1) {
                const x = type === 0x0020;
                port = m.readUInt16BE(v + 2) ^ (x ? 0x2112 : 0);
                const a = m.readUInt32BE(v + 4) ^ (x ? 0x2112A442 : 0);
                ip = [a >>> 24, (a >>> 16) & 255, (a >>> 8) & 255, a & 255].join('.');
                if (x) break;
            }
            off = v + len + ((4 - (len % 4)) % 4);
        }
        out[s.name] = { ms: Date.now() - s.at, port, ip };
        if (--left <= 0) end();
    });
    sock.bind(0, () => {
        out.local = sock.address().port;
        servers.forEach((sv) => {
            const go = (addr) => {
                const id = crypto.randomBytes(12), req = Buffer.alloc(20);
                req.writeUInt16BE(1, 0); req.writeUInt16BE(0, 2); req.writeUInt32BE(0x2112A442, 4); id.copy(req, 8);
                const s = ids[id.toString('hex')] = { name: sv.host, at: Date.now() };
                [0, 600, 1600].forEach((d) => setTimeout(() => { if (!out[sv.host] && !fin) { if (d === 0) s.at = Date.now(); try { sock.send(req, 0, 20, sv.port, addr); } catch (e) { /* closed */ } } }, d));
            };
            (lookup || dns.lookup)(sv.host, {}, (err, addr) => { if (err || !addr) { out[sv.host] = { err: 'no address' }; if (--left <= 0) end(); return; } go(addr); });
        });
    });
}
function tcpTime(lookup, host, port, tries, done) {
    const times = [];
    const one = () => {
        if (times.length >= tries) { done(times); return; }
        const at = Date.now();
        let fin = false;
        const s = net.connect({ host, port, lookup: lookup || undefined });
        const end = (ok) => { if (fin) return; fin = true; s.destroy(); times.push(ok ? Date.now() - at : null); one(); };
        s.setTimeout(5000, () => end(false));
        s.on('connect', () => end(true));
        s.on('error', () => end(false));
    };
    // the name first (not counted), then each connection's handshake
    (lookup || dns.lookup)(host, {}, (err, addr) => { if (err || !addr) { done(null, err ? err.code || err.message : 'no address'); return; } host = addr; lookup = null; one(); });
}
function download(lookup, done) {
    const at = Date.now();
    let first = 0, bytes = 0, fin = false;
    const end = (err) => { if (fin) return; fin = true; done({ err, bytes, first: first - at, secs: (Date.now() - (first || at)) / 1000 }); };
    try {
        const req = https.get({ host: 'speed.cloudflare.com', path: '/__down?bytes=3000000', lookup: lookup || undefined, timeout: 15000, headers: { 'User-Agent': 'animotion-arcade-carcheck' } }, (res) => {
            res.on('data', (c) => { if (!first) first = Date.now(); bytes += c.length; });
            res.on('end', () => end(res.statusCode === 200 ? null : 'answered ' + res.statusCode));
            res.on('error', (e) => end(e.message));
        });
        req.on('timeout', () => { req.abort(); end('timed out'); });
        req.on('error', (e) => end(e.code || e.message));
    } catch (e) { end(e.message); }
}
function netCheck(L, lookup, done) {
    L.push('--- streaming: the network (Xbox Cloud Gaming: video straight from Microsoft\'s server over UDP, no relay)');
    let left = 3;
    const res = {};
    const fin = () => {
        if (--left > 0) return;
        const st = res.stun || {}, a = st['stun.cloudflare.com'] || {}, b = st['stun.l.google.com'] || {};
        const mask = (ip) => (ip ? 'x.x.x.' + ip.split('.').pop() : '?');
        if (st.err) L.push('UDP: no socket (' + st.err + ')');
        else if (a.err && b.err) L.push('UDP: the test servers\' names could not be looked up (no internet?)')
        else if (!a.port && !b.port) L.push('UDP: no reply from either server in 4 s: UDP looks blocked on this connection (Xbox Cloud Gaming would not connect)');
        else {
            L.push('UDP: ' + [['Cloudflare', a], ['Google', b]].map(([n, x]) => n + (x.port ? ' replied in ' + x.ms + ' ms' : ' no reply')).join(', ')
                + '; outside address ' + mask(a.ip || b.ip) + (a.port && b.port ? (a.port === b.port ? ', the same outside port for both (good: a direct connection should work)' : ', a different outside port for each (strict NAT: a direct connection may fail)') : '')
                + (a.port || b.port ? (((a.port || b.port) === st.local) ? ', port kept' : ', port changed') : ''));
        }
        const x = res.xbox;
        if (!x || x.err) L.push('Xbox\'s UK server (uks.core.gssv-play-prod.xboxlive.com): ' + (x ? x.err : 'no answer'));
        else { const ok = x.times.filter((v) => v !== null); L.push('Xbox\'s UK server (uks.core.gssv-play-prod.xboxlive.com): ' + (ok.length ? 'connects in ' + Math.min.apply(null, ok) + ' ms (best of ' + x.times.length + ': ' + x.times.map((v) => (v === null ? 'failed' : v)).join(', ') + ')' : 'no connection')); }
        const d = res.dl || {};
        if (d.err && !d.bytes) L.push('Download: ' + d.err);
        else L.push('Download: ' + (d.bytes / 1e6).toFixed(1) + ' MB in ' + d.secs.toFixed(1) + ' s = ' + (d.bytes * 8 / 1e6 / Math.max(0.05, d.secs)).toFixed(1) + ' Mbit/s (first byte after ' + d.first + ' ms)' + (d.err ? ', ' + d.err : '') + ': Xbox Cloud Gaming wants 10-20 for 720p');
        done();
    };
    stun(lookup, [{ host: 'stun.cloudflare.com', port: 3478 }, { host: 'stun.l.google.com', port: 19302 }], (o) => { res.stun = o; fin(); });
    tcpTime(lookup, 'uks.core.gssv-play-prod.xboxlive.com', 443, 3, (times, err) => { res.xbox = err ? { err } : { times }; fin(); });
    download(lookup, (o) => { res.dl = o; fin(); });
}

function check(dataDir, done, log, lookup) {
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
    // 0.10.5 (the owner, Dec 15 2026: "how can we add audio"): the Dec 13 check found the sound card but EACCES on
    // pcmC0D0p, no sound server and no player. Who may open it, what the store's apps that play sound (RideTube, the
    // browser) leave in /run, and which of the head unit's own services (its SOME/IP catalogue) name audio: read only.
    ['/dev/snd/pcmC0D0p', '/dev/snd/pcmC0D1p', '/dev/snd/controlC0'].forEach((f) => {
        try { const st = fs.statSync(f); L.push('Owner of ' + path.basename(f) + ': uid ' + st.uid + ' gid ' + st.gid + ' mode ' + (st.mode & 0o777).toString(8)); } catch (e) {}
    });
    L.push('/etc/asound.conf: ' + read('/etc/asound.conf', 300).replace(/\s+/g, ' '));
    L.push('/proc/asound/pcm: ' + read('/proc/asound/pcm', 400).replace(/\n/g, ' | '));
    ['/run/jap-ridetube-media', '/run/jap-ridetube-d', '/run/mgu-browser', '/run/mgu-renderd', '/run/mgu-render', '/run/hmi'].forEach((d) => {
        if (exists(d)) L.push(d + ': ' + list(d));
    });
    try {
        const db = JSON.parse(fs.readFileSync('/etc/oap/someip/someip-interfaces.json', 'utf8'));
        const hit = Object.keys((db && db.interfaces) || {}).filter((n) => /audio|sound|entertain|mediaplay|speech|tts|gong|chime|tone|volume|mixer/i.test(n));
        L.push('Car services naming audio (' + hit.length + '): ' + (hit.slice(0, 40).join(' ') || 'none'));
    } catch (e) { L.push('Car services: catalogue not readable (' + (e.code || e.message) + ')'); }
    L.push('App folder: ' + (dataDir || '?') + ' (writable ' + can(dataDir || '.', fs.constants.W_OK) + ')');
    run('uname', ['-a'], (u) => {
        L.push('Run a program (uname): ' + u);
        run('id', [], (i) => {
            L.push('Runs as: ' + i);
            try { streamCheck(L); } catch (e) { L.push('streaming checks: ' + e.message); }
            const rest = () => wifiTest(log, (lines, links) => { lines.forEach((l) => L.push(l)); done(L.join('\n'), links); });
            try { netCheck(L, lookup, rest); } catch (e) { L.push('network checks: ' + e.message); rest(); }
        });
    });
}

module.exports = { check };
