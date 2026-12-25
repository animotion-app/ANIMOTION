'use strict';
/**
 * mirror.js (0.10.51) - Screen Mirroring: the owner's iPhone screen full screen on the centre screen.
 *
 * The video helper (0.3.0, "mirror_play") starts its receiver (animotion-mirror, GPL-3.0, from UxPlay), shows the car
 * to the iPhone as "ANIMOTION" (with the car's Wi-Fi address and a port its firewall lets in: the Screen Mirroring
 * test's findings) and decodes the iPhone's screen in hardware into the renderer's frame file, which this shows as a
 * video, as the Xbox's. Sound is a later stage.
 *
 * From a phone: { t:'mirror' } starts it (or sends the lines so far), { t:'mirror', stop:1 } ends it; Stop on the
 * screen too. No Park check (the owner, Dec 25: leave that setting out until he asks). The lines go to the phone that
 * asked (its Car check box) and to the log.
 */
const fs = require('fs');
const net = require('net');
const R = require('./kit/record');
const A = require('./art');

const SOCK = process.env.ARCADE_XSTREAM_SOCK || '/run/animotion-xstream/xstream.sock';
const XVID = 0x4d495230;                 // the helper's frames as a video ('MIR0')
// 0.10.53 (the owner: "see if we can get the screen to fill in more when turning sideways"): the shape asked of the
// iPhone is the centre screen's (1920x720, was 1920x1080: a sideways phone came as 1572x1080, a third of the screen
// black either side); the helper 0.3.1 also cuts off the black bars round the phone's screen
const SIZE = process.env.ARCADE_MIRROR_SIZE || '1920x720';
// 0.10.54: his phone (log 3) sends its own screen's shape, sideways 1048x720, with no bars to cut: to fill more of the
// screen the picture can be zoomed (the screen's shape cut from the middle: its top and bottom lost) or stretched;
// the Picture button on the screen goes Fit, Zoom, Stretch and is kept (mirror.json)
const FILLS = ['Fit', 'Zoom', 'Stretch'];
const path = require('path');

class Mirror {
    constructor(arcade) {
        this.arcade = arcade; this.log = arcade.log; this.sock = null; this.lines = []; this.p = 0; this.vid = null; this.st = null; this.who = '';
        this.file = path.join((arcade.ctx && arcade.ctx.dataDir) || '.', 'mirror.json'); this.fill = 0;
        try { const j = JSON.parse(fs.readFileSync(this.file, 'utf8')); this.fill = j.fill >= 0 && j.fill <= 2 ? j.fill : 0; this.carplay = false; /* (0.10.55: no more: iOS stops mirroring to a receiver that takes no sound) */ } catch (e) { /* none yet */ }
    }
    _keep() { try { fs.writeFileSync(this.file, JSON.stringify({ fill: this.fill, carplay: !!this.carplay })); } catch (e) { /* kept for now */ } }
    /** 0.10.54: the phone's sound left on wireless CarPlay (the car's speakers are BMW's: its AlsaRoutingAdapter holds the
     *  sound card, the speaker test found): the receiver says it takes no sound. A test; from the next start. */
    setCarplay(on) { this.carplay = !!on; this._keep(); this.log.info('mirror: phone sound ' + (on ? 'left on CarPlay (the receiver takes none)' : 'offered to the receiver')); }
    /** the box the picture goes in, as a w/h x1000 (the helper cuts or stretches to it) */
    _aspect() { const b = this.box || { w: 1572, h: 620 }; return Math.round(b.w / b.h * 1000); }
    setFill(f) {
        this.fill = ((f % 3) + 3) % 3;
        this._keep();
        if (this.sock) { try { this.sock.write('fill ' + this.fill + '\naspect ' + this._aspect() + '\n'); } catch (e) { /* gone */ } }
        this.log.info('mirror: picture ' + FILLS[this.fill]);
    }
    get running() { return !!this.sock; }

    on(p, m) {
        if (m.stop) { this.stop('stopped from the phone'); return; }
        if (this.sock) { this.p = p; this._send(); return; }
        const a = this.arcade;
        const busy = (a.xcloud && a.xcloud.session) ? 'an Xbox game is on (stop it first)' : a.xtest && a.xtest.running ? 'the video test is running'
            : a.dltest && a.dltest.running ? 'the Direct link test is running' : a.mirtest && a.mirtest.running ? 'the Screen Mirroring test is running' : '';
        if (busy) { this._phone(p, 'Not now: ' + busy + '.'); return; }
        if (a.view !== 'lobby') { this._phone(p, 'Go back to the Arcade\'s lobby first (a game is on).'); return; }
        this.start(p);
    }

    start(p) {
        this.p = p; this.lines = []; this.vid = null; this.st = null; this.who = ''; this.at = Date.now(); this.seen = {}; this.lastErr = '';
        const gpu = this._gpu(); this.can = !!(gpu && gpu.canVideo && gpu.canVideo()); const nv12 = !!(this.can && gpu.info && gpu.info.videoNv12);
        this._line('Screen Mirroring: starting the car\'s receiver…');
        if (!this.can) this._line('This car\'s screen renderer takes no video (an older renderer): the picture can\'t be shown.');
        if (!fs.existsSync(SOCK)) { this._line('The video helper is not running on this car (the Video test says why).'); this._send(); return; }
        const s = this.sock = net.createConnection(SOCK);
        let buf = '';
        s.setEncoding('utf8');
        s.on('connect', () => { s.write('mirror_play size=' + SIZE + ' fill=' + this.fill + ' aspect=' + this._aspect() + '' + (nv12 ? ' nv12' : '') + '\n'); });
        s.on('data', (d) => {
            buf += d;
            let i;
            while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); let e = null; try { e = JSON.parse(l); } catch (x) { /* not ours */ } if (e) this._ev(e); }
        });
        s.on('error', (e) => { this._line('The helper: ' + e.message); this._send(); });
        s.on('close', () => { if (this.sock === s) { this.sock = null; this._end(); } });
        this.arcade.view = 'mirror';
        this.log.info('mirror: started from P' + p);
    }
    stop(why) {
        if (!this.sock) return;
        if (why) this._line('Stopped: ' + why + '.');
        const s = this.sock;
        try { s.write('stop\n'); } catch (e) { /* gone */ }
        setTimeout(() => { if (this.sock === s) s.destroy(); }, 5000);
    }

    _ev(e) {
        const k = (v, n) => (typeof v === 'number' ? v.toFixed(n || 0) : '?');
        switch (e.ev) {
        case 'mp_ready':
            this._line('Ready (helper ' + e.version + '). On your iPhone: open Control Centre, tap Screen Mirroring and choose ANIMOTION.');
            this.log.info('mirror: ports ' + e.tcp + ' (TCP), ' + e.udp + ' (UDP), key kept ' + e.key);
            break;
        case 'mp': {
            const m = e.m || {};
            if (m.ev === 'client') { this.who = (m.name || 'An iPhone') + (m.model ? ' (' + m.model + ')' : ''); this._line(this.who + ' is connecting…'); break; }
            if (m.ev === 'size') { this.log.info('mirror: the phone sends ' + m.w + 'x' + m.h + ' (' + m.codec + ', its screen ' + m.sw + 'x' + m.sh + ')'); return; }
            if (m.ev === 'mirror') { if (!m.on) { this.vid = null; this._line('The iPhone stopped mirroring. Choose ANIMOTION again to carry on.'); } else return; break; }
            if (m.ev === 'gone') { this.log.info('mirror: a connection closed (' + m.n + ' left)'); return; }
            if (m.ev === 'reset') { this.vid = null; this._line('The connection to the iPhone was lost: choose ANIMOTION again.'); break; }
            if (m.ev === 'log') {
                // (the same line again and again, as the phone's clock check the car's Wi-Fi won't let out every 3 s: the first 3, then every 50th)
                const key = String(m.text || '').slice(0, 40); this.seen = this.seen || {}; const n = this.seen[key] = (this.seen[key] || 0) + 1;
                if (n <= 3 || n % 50 === 0) this.log.info('mirror: receiver: ' + m.level + ' ' + String(m.text || '').slice(0, 300) + (n > 3 ? ' (' + n + ' times)' : ''));
                if (m.level === 'err') this.lastErr = m.text;
                return;
            }
            if (m.ev === 'conn' || m.ev === 'ready' || m.ev === 'stats' || m.ev === 'video_reset' || m.ev === 'end') { this.log.info('mirror: receiver ' + JSON.stringify(m).slice(0, 200)); return; }
            return;
        }
        case 'decoder': this.log.info('mirror: decoder ' + (e.dec || '') + (e.ok ? ' ' + (e.what || e.note || '') : ': ' + (e.err || ''))); return;
        case 'video': {
            const first = !this.vid; this.vid = e;
            if (this.can) R.setVideo(XVID, e.path);
            if (!first) { this.log.info('mirror: the picture is now ' + e.w + 'x' + e.h + ' (of ' + e.sw + 'x' + e.sh + ')'); return; }
            this._line('Your iPhone\'s screen is on the centre screen (' + e.w + 'x' + e.h + ', ' + e.dec + ' decoder).');
            break;
        }
        case 'crop': this.log.info('mirror: black bars cut off: ' + e.w + 'x' + e.h + ' of ' + e.of_w + 'x' + e.of_h + ' kept'); return;
        case 'mp_stats':
            this.st = e;
            if (Date.now() - (this.statAt || 0) > 10000 && e.shown) { this.statAt = Date.now(); this.log.info('mirror: ' + k(e.fps, 1) + ' frames a second, ' + k(e.kbps) + ' kbit/s, ' + e.bad + ' not decrypted, ' + e.dropped + ' dropped, decode ' + k(e.dec_ms, 1) + ' ms'); }
            return;
        case 'error': this._line('Helper: ' + e.text + (/unknown command/.test(e.text || '') ? ' (update ANIMOTION Video helper to 0.3.0 in the Store)' : '')); if (/unknown command/.test(e.text || '') && this.sock) this.sock.end(); break;
        case 'mp_end': {
            const why = { stopped: 'stopped', 'the app went': 'the Arcade closed', 'no receiver': 'the receiver is not installed (update ANIMOTION Video helper)', 'the receiver ended': 'the receiver stopped' }[e.why] || e.why;
            this._line('Screen Mirroring ended (' + why + ', ' + e.shown + ' frames shown).' + (this.lastErr && e.why === 'the receiver ended' ? ' Last error: ' + String(this.lastErr).slice(0, 160) : ''));
            this._send();
            if (this.sock) this.sock.end();
            return;
        }
        default: return;
        }
        this._send();
    }
    /** 0.10.53: the car's speakers: can the video helper (0.3.1, "sound_probe beep") play through them? The answer
     *  decides how Screen Mirroring's sound is done (stage 2). A quiet beep for a second if a way opens. */
    speakerTest(p) {
        if (this.sock || this.sndSock) { this._phone(p, 'Not now: Screen Mirroring or the speaker test is on.'); return; }
        if (!fs.existsSync(SOCK)) { this._phone(p, 'The video helper is not running on this car.'); return; }
        this.p = p; this.lines = []; this._line('Car speaker test: the helper looks at the car\'s sound card and, if it can, plays a quiet beep for a second.');
        this._send();
        const s = this.sndSock = net.createConnection(SOCK); let buf = '';
        s.setEncoding('utf8');
        s.on('connect', () => s.write('sound_probe beep\n'));
        s.on('data', (d) => {
            buf += d; let i;
            while ((i = buf.indexOf('\n')) >= 0) {
                const l = buf.slice(0, i); buf = buf.slice(i + 1); let e = null; try { e = JSON.parse(l); } catch (x) { /* not ours */ }
                if (!e) continue;
                if (e.text != null) String(e.text).split('\n').forEach((t) => { if (t.trim()) this.log.info('speaker test: ' + e.ev.slice(4) + ': ' + t); });
                const first = (t) => String(t || '').split('\n').filter((x) => x.trim())[0] || '';
                if (e.ev === 'snd_who') this._line('Helper: ' + first(e.text) + '.');
                else if (e.ev === 'snd_dev') this._line('Sound devices: ' + String(e.text || '').split('\n').filter((x) => /p /.test(x) || /^\//.test(x)).slice(0, 4).join('; '));
                else if (e.ev === 'snd_root') this._line('As root: ' + String(e.text || '').split('\n').filter((x) => x.trim()).slice(0, 4).join('; '));
                else if (e.ev === 'snd_alsa') this._line('Sound library: ' + String(e.text || '').split('\n').filter((x) => /^open/.test(x) || /^no /.test(x)).join('; '));
                else if (e.ev === 'snd_beep') this._line(e.ok ? 'BEEP played through "' + e.how + '" for a second. Did you hear it?' : 'No beep: ' + (e.err || '?') + '.');
                else if (e.ev === 'error') this._line('Helper: ' + e.text + (/unknown command/.test(e.text || '') ? ' (update ANIMOTION Video helper to 0.3.1 in the Store)' : ''));
                else if (e.ev === 'snd_done') { this._line('Done. Everything is in the Arcade\'s log.'); s.end(); }
                else continue;
                this._send();
            }
        });
        s.on('error', (e) => { this._line('The helper: ' + e.message); this._send(); });
        s.on('close', () => { this.sndSock = null; this._send(); });
        setTimeout(() => { if (this.sndSock === s) s.destroy(); }, 30000);
    }
    _end() {
        R.setVideo(XVID, null);
        const g = this._gpu(); if (g && g.dropVideo) g.dropVideo(XVID);
        this.vid = null;
        this.log.info('mirror: ended');
        this._send();
        if (this.arcade.view === 'mirror') { this.arcade.view = 'lobby'; if (this.arcade._lobbyAll) this.arcade._lobbyAll(); }
    }
    _gpu() { const d = this.arcade.ctx.display; return d && d.gpu; }
    _line(t) { this.lines.push(t); if (this.lines.length > 40) this.lines.shift(); this.log.info('mirror: ' + t); }
    _send() { if (this.p) this.arcade.api.send(this.p, { t: 'mirror', text: this.lines.join('\n'), on: this.running, end: !this.running }); }   // (0.10.52: its own box on the phone)
    _phone(p, t) { this._line(t); if (p) this.arcade.api.send(p, { t: 'mirror', text: t, end: true }); }

    /** the phone's screen full screen (its shape kept), a small Stop; the steps while nothing comes */
    render(cv, box) {
        this.box = box;
        cv.fillRect(box.x, box.y, box.w, box.h, '#000000');
        if (this.vid && this.can && cv.video) cv.video(XVID, box.x, box.y, box.w, box.h, 0);
        else {
            A.banner(cv, box.x + box.w / 2, box.y + box.h / 2 - 40, 'SCREEN MIRRORING', A.C.cyan, this.who ? this.who + ' is connecting…' : 'On your iPhone: Control Centre, Screen Mirroring, ANIMOTION');
            const l = this.lines.length ? this.lines[this.lines.length - 1] : '';
            cv.text(l.slice(0, 110), box.x + box.w / 2, box.y + box.h / 2 + 70, 18, A.C.txt, A.T({ align: 'center' }));
        }
        const bx = box.x + box.w - 112, by = box.y + 10;
        cv.roundRect(bx, by, 100, 36, 18, '#000000a0');
        cv.text('Stop', bx + 50, by + 24, 17, A.C.txt, A.T({ align: 'center' }));
        cv.target(bx, by, 100, 36, () => this.stop('Stop pressed on the screen'), 'mirror:stop', 20);
        const fx = bx, fy = by + 46, lab = FILLS[this.fill];                      // 0.10.54: Fit, Zoom, Stretch
        cv.roundRect(fx, fy, 100, 36, 18, '#000000a0');
        cv.text(lab, fx + 50, fy + 24, 17, A.C.txt, A.T({ align: 'center' }));
        cv.target(fx, fy, 100, 36, () => this.setFill(this.fill + 1), 'mirror:fill', 20);
    }
}
module.exports = { Mirror };
