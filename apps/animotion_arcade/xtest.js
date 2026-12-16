'use strict';
/**
 * xtest.js - the Xbox test (0.10.12): can this car decode a game stream in hardware and show it on the main screen?
 *
 * Xbox Cloud Gaming sends one H.264 video (720p, 60 frames a second) over WebRTC. Before any of that is built, this asks
 * ANIMOTION's video helper (native/xstream, a Store tool: a root service, since the head unit's video decoder is closed
 * to apps) to decode a test clip of that kind: first as fast as it can with the hardware decoder (Intel's Media SDK, as
 * the car's own map does) and with the software one (FFmpeg's, 4 threads), then the faster one at 60 a second for 20 s,
 * every frame written to the renderer's frame file. The app shows that file full screen (record.js video(), op 19) with
 * the numbers over it, and sends every line to the phone that asked (its Car check box) and to the log.
 *
 * From a phone: { t:'xtest' } starts it (parked, from the lobby); { t:'xtest', stop:1 } ends it. Back on the screen too.
 */
const fs = require('fs');
const net = require('net');
const R = require('./kit/record');
const A = require('./art');

const SOCK = process.env.ARCADE_XSTREAM_SOCK || '/run/animotion-xstream/xstream.sock';
const XVID = 0x58535430;                 // the helper's frames as a video ('XST0')
const SECS = 20;                         // on screen this long

class XTest {
    constructor(arcade) { this.arcade = arcade; this.log = arcade.log; this.sock = null; this.lines = []; this.vid = null; this.stats = null; this.p = 0; }
    get running() { return !!this.sock; }

    start(p) {
        if (this.sock) { this._phone(p, 'The video test is already running.'); return false; }
        this.p = p; this.lines = []; this.vid = null; this.stats = null; this.found = {}; this.endAt = 0;
        const gpu = this._gpu(), can = !!(gpu && gpu.canVideo && gpu.canVideo()), nv12 = !!(can && gpu.info && gpu.info.videoNv12);
        this.can = can;
        this._line('Video test (for Xbox Cloud Gaming): a 1280x720 H.264 clip at 60 frames a second, as Xbox streams it.');
        if (!can) this._line('The screen\'s renderer takes no video here (an older renderer, or not connected): the decoder is tested without showing it.');
        if (!fs.existsSync(SOCK)) {
            this._line('The video helper is not running on this car.');
            this._why().forEach((l) => this._line(l));
            this._send(); return false;
        }
        const s = this.sock = net.createConnection(SOCK);
        let buf = '';
        s.setEncoding('utf8');
        s.on('connect', () => { s.write('test ' + (nv12 ? 'nv12 ' : '') + 'secs=' + SECS + '\n'); this._line('Asked the helper' + (nv12 ? ' (NV12 frames: the renderer takes them)' : '') + '…'); this._send(); });
        s.on('data', (d) => {
            buf += d;
            let i;
            while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); let m = null; try { m = JSON.parse(l); } catch (e) { /* not ours */ } if (m) this._ev(m); }
        });
        s.on('error', (e) => { this._line('The helper: ' + e.message + (e.code === 'EACCES' ? ' (this app may not open its socket)' : '')); });
        s.on('close', () => { if (this.sock === s) { this.sock = null; this._end(); } });
        this.guard = setTimeout(() => { if (this.sock === s) { this._line('No end from the helper after 90 s: stopped.'); s.destroy(); } }, 90000);
        this.arcade.view = 'xtest';
        this.log.info('xbox test: started from P' + p);
        return true;
    }
    stop(why) {
        if (!this.sock) return;
        if (why) this._line('Stopped: ' + why + '.');
        try { this.sock.write('stop\n'); } catch (e) { /* gone */ }
        const s = this.sock;
        setTimeout(() => { if (this.sock === s) s.destroy(); }, 3000);
    }
    /** 0.10.13: why the helper's socket isn't there, from what an app can see: installed (the Store puts a tool in
     *  /var/opt/<id>, its unit in /etc/systemd/system), since when against the car's last start, running or not */
    _why() {
        const T = '/var/opt/animotion-xstream', U = '/etc/systemd/system/animotion-xstream.service', out = [];
        const at = (f) => { try { return fs.lstatSync(f); } catch (e) { return null; } };
        const cur = at(T + '/current'), bin = at(T + '/current/animotion-xstream'), unit = at(U), wants = at('/etc/systemd/system/multi-user.target.wants/animotion-xstream.service');
        let vers = [];
        try { vers = fs.readdirSync(T + '/versions'); } catch (e) { /* none */ }
        let running = false;
        try { running = fs.readdirSync('/proc').some((d) => /^\d+$/.test(d) && (() => { try { return fs.readFileSync('/proc/' + d + '/comm', 'utf8').trim() === 'animotion-xstre'; } catch (e) { return false; } })()); } catch (e) { /* no /proc */ }
        let up = 0;
        try { up = Number(fs.readFileSync('/proc/uptime', 'utf8').split(' ')[0]); } catch (e) { /* none */ }
        const boot = up ? Date.now() - up * 1000 : 0;
        const when = (st) => (st ? new Date(st.mtimeMs || st.mtime).toISOString().replace('T', ' ').slice(0, 16) + ' UTC' : '?');
        out.push('Check: helper installed ' + (bin ? 'yes (' + (vers.join(', ') || '?') + ', ' + when(cur || bin) + ')' : cur || vers.length ? 'partly (folder there, program missing)' : 'no')
            + '; service file ' + (unit ? 'yes' : 'no') + ', enabled ' + (wants ? 'yes' : 'no') + '; running ' + (running ? 'yes' : 'no')
            + '; car last started ' + (boot ? new Date(boot).toISOString().replace('T', ' ').slice(0, 16) + ' UTC' : '?') + '.');
        if (!bin && !unit) out.push('So: it is not installed. In the MGU Store, open Tools, install "ANIMOTION Video helper" (from the testing branch), restart the car once, then try again.');
        else if (bin && boot && cur && (cur.mtimeMs || 0) > boot) out.push('So: it was installed after the car last started. Restart the car once (the head unit starts a new tool\'s service at its next start), then try again.');
        else if (bin && running) out.push('So: it runs but has no socket at ' + SOCK + ': please send me this text.');
        else if (bin) out.push('So: it is installed and the car has restarted since, but it is not running: it may stop at start. Please send me this text and the Store\'s log for ANIMOTION Video helper.');
        else out.push('So: only part of it is there; reinstall "ANIMOTION Video helper" from the Store, restart the car, then try again.');
        return out;
    }
    _gpu() { const d = this.arcade.ctx.display; return d && d.gpu; }

    /** one line from the helper, as words for the phone and the log */
    _ev(m) {
        const k = (v, n) => (typeof v === 'number' ? v.toFixed(n || 0) : '?');
        switch (m.ev) {
        case 'info': this._line('Helper ' + m.version + ' (as uid ' + m.uid + '), clip ' + Math.round(m.clip / 1024) + ' KB'); break;
        case 'decoder': this.found[m.dec] = m.ok; this._line(m.ok ? 'Decoder (' + m.dec + '): ' + m.what : 'No decoder (' + m.dec + '): ' + m.err); break;
        case 'bench': {
            this._line(m.ok ? 'Decoder (' + m.dec + '), as fast as it goes: ' + k(m.fps, 1) + ' frames a second, ' + k(1000 / m.fps, 1) + ' ms a frame (' + m.w + 'x' + m.h + '; CPU ' + k(m.cpu) + '% of one core). Xbox needs 60.'
                : 'Decoder (' + m.dec + ') stopped after ' + m.frames + ' frames: ' + m.err);
            const key = /^hardware/.test(m.dec) ? 'hardwareFps' : 'softwareFps';
            if (m.ok && !(this.found[key] >= m.fps)) this.found[key] = m.fps;
            break;
        }
        case 'video':
            this.vid = m;
            this._line('On the screen: decoder (' + m.dec + ') at 60 a second for ' + SECS + ' s (' + m.w + 'x' + m.h + (m.nv12 ? ', NV12' : ', I420') + ').');
            if (this.can) { R.setVideo(XVID, m.path); this.arcade.view = 'xtest'; }
            break;
        case 'stats': this.stats = m; this.log.info('xbox test: ' + m.dec + ' ' + k(m.fps, 1) + ' frames a second, ' + m.late + ' late, ' + k(m.ms, 2) + ' ms a frame (longest ' + k(m.max, 1) + '), CPU ' + k(m.cpu) + '%'); return;
        case 'played': this._line('Played ' + m.frames + ' frames in ' + k(m.secs, 1) + ' s: ' + k(m.fps, 1) + ' a second, ' + m.late + ' times more than a frame behind' + (this.stats ? '; the last 2 s: ' + k(this.stats.ms, 2) + ' ms a frame, CPU ' + k(this.stats.cpu) + '% of one core' : '') + '.'); break;
        case 'error': this._line('Helper: ' + m.text); break;
        case 'done': {
            const hw = this.found.hardwareFps, sw = this.found.softwareFps;
            this._line(m.ok ? 'Done. ' + (hw >= 60 ? 'The hardware decoder keeps up with Xbox Cloud Gaming (' + hw.toFixed(0) + ' a second).' : hw ? 'The hardware decoder managed ' + hw.toFixed(0) + ' a second.' : 'No hardware decoding.')
                + (sw ? ' Software: ' + sw.toFixed(0) + ' a second.' : '') : 'Done: no decoder worked.');
            this._send();
            if (this.sock) this.sock.end();             // (the helper waits for the next command: the screen goes back once it closes)
            return;
        }
        default: return;
        }
        this._send();
    }
    _end() {
        clearTimeout(this.guard);
        R.setVideo(XVID, null);
        const g = this._gpu(); if (g && g.dropVideo) g.dropVideo(XVID);
        this.vid = null;
        this.log.info('xbox test: ended');
        this._send();
        if (this.arcade.view === 'xtest') { this.arcade.view = 'lobby'; if (this.arcade._lobbyAll) this.arcade._lobbyAll(); }
    }
    _line(t) { this.lines.push(t); this.log.info('xbox test: ' + t); }
    _send() { if (this.p) this.arcade.api.send(this.p, { t: 'probe', text: this.lines.join('\n'), links: [] }); }
    _phone(p, t) { this.arcade.api.send(p, { t: 'probe', text: t, links: [] }); }

    /** the clip full screen (its shape kept by the renderer), the numbers over it, Stop */
    render(cv, box) {
        cv.fillRect(box.x, box.y, box.w, box.h, '#000000');
        if (this.vid && this.can && cv.video) cv.video(XVID, box.x, box.y, box.w, box.h, 0);
        else A.banner(cv, box.x + box.w / 2, box.y + box.h / 2, 'VIDEO TEST', A.C.cyan, this.lines.length ? this.lines[this.lines.length - 1].slice(0, 90) : '');
        const s = this.stats, v = this.vid;
        const line = v ? 'Video test · ' + v.dec + ' decoder · ' + (s ? s.fps.toFixed(1) + ' fps · ' + s.ms.toFixed(1) + ' ms a frame · CPU ' + s.cpu.toFixed(0) + '%' + (s.late ? ' · ' + s.late + ' late' : '') : 'starting…') : 'Video test · testing the decoders…';
        const tw = cv.textWidth(line, 20, A.T({}));
        cv.roundRect(box.x + 12, box.y + 12, tw + 28, 40, 20, '#000000b0');
        cv.text(line, box.x + 26, box.y + 39, 20, A.C.txt, A.T({}));
        const bx = box.x + box.w - 132, by = box.y + 12;
        cv.roundRect(bx, by, 120, 40, 20, '#2a2050');
        cv.text('Stop', bx + 60, by + 27, 18, A.C.txt, A.T({ align: 'center' }));
        cv.target(bx, by, 120, 40, () => this.stop('Stop pressed on the screen'), 'xtest:stop', 20);
    }
}
module.exports = XTest;
