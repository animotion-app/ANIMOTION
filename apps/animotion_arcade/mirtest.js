'use strict';
/**
 * mirtest.js (0.10.48) - the Screen Mirroring test: does the owner's iPhone list the car under Screen Mirroring, and
 * can it reach the car when he taps it?
 *
 * The owner wants his iPhone's screen on the centre screen. Before a receiver is built, the video helper (0.2.13,
 * mirror.c) shows the car on the phone's network as "ANIMOTION" for 10 minutes and reports what reaches it: the
 * phone's questions (multicast DNS) and the phone connecting when he taps the name (it will then say it couldn't
 * connect: nothing is shown yet). No Park check for now (the owner, Dec 25: leave that setting out until he asks).
 *
 * 0.10.49 (helper 0.2.14): his first try (Dec 25) showed ANIMOTION in the list, but tapping it failed with nothing
 * reaching the car. Now the test also logs the head unit's firewall rules (in full) and every port it listens on, and
 * puts what concerns the phone's networks (wlan_bridge, the car's own Wi-Fi; wlan1, the phone's hotspot) in the box.
 *
 * 0.10.50 (helper 0.2.15): log 4 showed why: on the car's Wi-Fi the firewall lets a phone in on a few ports only (7000
 * is BMW's), and our answers could only leave over his hotspot, with the hotspot's address. Now the helper waits on a
 * port the car's Wi-Fi allows (5000 first), gives phones the car's Wi-Fi address, and also asks the head unit's own
 * announcer to show "ANIMOTION Wi-Fi". The box says which of the car's addresses the phone reached.
 *
 * From a phone: { t:'mir' } starts it, or sends the lines so far if it runs; { t:'mir', stop:1 } ends it. The lines go
 * to that phone's Car check box ({ t:'probe' }) and to the log.
 */
const fs = require('fs');
const net = require('net');

const SOCK = process.env.ARCADE_XSTREAM_SOCK || '/run/animotion-xstream/xstream.sock';
const MINS = 10;

class MirTest {
    constructor(arcade) { this.arcade = arcade; this.log = arcade.log; this.sock = null; this.lines = []; this.p = 0; }
    get running() { return !!this.sock; }

    on(p, m) {
        if (m.stop) { this.stop('stopped from the phone'); return; }
        if (this.sock) { this.p = p; this._send(); return; }
        const busy = (this.arcade.xcloud && this.arcade.xcloud.session) ? 'an Xbox game is on (stop it first)'
            : this.arcade.xtest && this.arcade.xtest.running ? 'the video test is running'
                : this.arcade.dltest && this.arcade.dltest.running ? 'the Direct link test is running' : '';
        if (busy) { this._phone(p, 'Not now: ' + busy + '.'); return; }
        this.start(p);
    }

    start(p) {
        this.p = p; this.lines = []; this.n = { q: 0, c: 0 }; this.port = 0; this.fw = [];
        this._line('Screen Mirroring test: for ' + MINS + ' minutes the car shows itself to phones on its network as "ANIMOTION".');
        if (!fs.existsSync(SOCK)) { this._line('The video helper is not running on this car (the Video test says why).'); this._send(); return; }
        const s = this.sock = net.createConnection(SOCK);
        let buf = '';
        s.setEncoding('utf8');
        s.on('connect', () => { s.write('mirror mins=' + MINS + '\n'); });
        s.on('data', (d) => {
            buf += d;
            let i;
            while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); let e = null; try { e = JSON.parse(l); } catch (x) { /* not ours */ } if (e) this._ev(e); }
        });
        s.on('error', (e) => { this._line('The helper: ' + e.message); this._send(); });
        s.on('close', () => { if (this.sock === s) { this.sock = null; clearTimeout(this.guard); this.log.info('mirroring test: ended'); } });
        this.guard = setTimeout(() => { if (this.sock === s) { this._line('No end from the helper: stopped.'); this.stop(); } }, (MINS + 1) * 60000);
        this.log.info('mirroring test: started from P' + p);
    }
    stop(why) {
        if (!this.sock) return;
        if (why) this._line('Stopped: ' + why + '.');
        const s = this.sock;
        try { s.write('stop\n'); } catch (e) { /* gone */ }
        setTimeout(() => { if (this.sock === s) s.destroy(); }, 3000);
    }

    _ev(e) {
        switch (e.ev) {
        case 'mir_ready':
            this.log.info('mirroring test: helper ' + e.version);
            if (/^0\.2\.1[34]$/.test(e.version)) this._line('(Video helper ' + e.version + ': update it to 0.2.15 in the Store for the car\'s Wi-Fi port.)');
            else return;
            break;
        case 'mir_ports': {
            this.log.info('mirroring test: listening on the head unit, TCP: ' + (e.tcp || 'none'));
            this.log.info('mirroring test: open on the head unit, UDP: ' + (e.udp || 'none'));
            const own = (e.tcp || '').split(', ').filter((x) => /:700\d /.test(x));
            this._line('Ports the head unit already listens on: ' + (e.tcp || '').split(', ').filter(Boolean).length + ' (in the log)' + (own.length ? '; near 7000: ' + own.join(', ') : '') + '.');
            break;
        }
        case 'mir_fw': {
            this.fw[e.part - 1] = e.text;
            if (this.fw.filter(Boolean).length < e.of) return;
            const t = Buffer.from(this.fw.join(''), 'base64').toString('utf8'); this.fw = [];
            t.split('\n').forEach((l) => { if (l.trim()) this.log.info('mirroring test: fw| ' + l); });
            const rules = t.split('\n').filter((l) => /^-A |^:[A-Z]/.test(l) || /\b(iif|iifname|policy)\b/.test(l));
            const pol = rules.filter((l) => /^:(INPUT|FORWARD)\s/.test(l)).map((l) => l.split(' ').slice(0, 2).join(' ').slice(1));
            const ours = rules.filter((l) => /wlan_bridge|wlan1|wlan\+/.test(l));
            this._line('The car\'s firewall (' + (e.how || '?') + ', ' + t.length + ' characters, all in the log): ' + (pol.length ? 'incoming ' + pol.join(', ') : 'no iptables policy read') + '; '
                + ours.length + ' rules name the phone\'s networks' + (ours.length ? ':\n  ' + ours.slice(0, 12).join('\n  ') + (ours.length > 12 ? '\n  … ' + (ours.length - 12) + ' more' : '') : '.'));
            if (!rules.length) this._line('The firewall said: ' + t.replace(/\s+/g, ' ').slice(0, 300));
            break;
        }
        case 'mir_net': this._line((e.changed ? 'The car\'s networks changed: ' : 'The car\'s networks: ') + (e.ifs || 'none') + '.'); break;
        case 'mir_sys': this.log.info('mirroring test: the head unit\'s own mDNS: library ' + (e.lib || 'none') + ', mDNSResponder ' + (e.mdnsd ? 'yes' : 'no') + ', Avahi ' + (e.avahi ? 'yes' : 'no') + (e.paths ? '; its paths: ' + e.paths : '')); return;
        case 'mir_listen':
            this.port = e.port;
            this._line(e.ok ? 'Waiting for the phone on port ' + e.port + (e.taken ? ' (' + e.taken + ' already in use on the head unit)' : '') + '.' : 'Could not wait for the phone: ' + (e.err || '?') + '.');
            break;
        case 'mir_mdns':
            if (e.how === 'system') {
                if (e.ok && /_raop/.test(e.type || '')) { this.log.info('mirroring test: the head unit\'s announcer took ' + e.name); return; }
                if (e.ok) { this.sysName = e.name; this._line('Also showing "' + e.name + '" through the head unit\'s own announcer (the one CarPlay uses).'); break; }
                this._line('The head unit\'s own announcer said no (' + (e.err || '?') + '): only "ANIMOTION" will show.');
                break;
            }
            if (e.ok) {
                this._line('Showing "' + (e.name || 'ANIMOTION') + '" on the car\'s networks' + (e.addr && e.addr !== 'per network' ? ', with the car\'s Wi-Fi address (' + e.addr + ')' : '') + '.');
                this._line('On the iPhone: open Control Centre, tap Screen Mirroring and look for ANIMOTION (there may be two: ANIMOTION and ANIMOTION Wi-Fi). Tap one, wait for it to fail, then tap the other. The phone will say it could not connect, which is expected for now. Then come back to this page and say which ones showed.');
            } else this._line('Could not show the name: ' + (e.err || '?') + '.');
            break;
        case 'mir_query':
            this.n.q = e.n;
            if (e.n === 1) this._line('A phone is looking for receivers: its question reached the car (from ' + e.from + ').');
            else { this.log.info('mirroring test: question ' + e.n + ' from ' + e.from + ' (' + e.q + ')'); return; }
            break;
        case 'mir_conn':
            this.n.c = e.n;
            this._line('The phone connected to the car' + (e.to ? ' at ' + e.to : '') + ' from ' + e.from + ' on port ' + e.port + ' (it asked "' + (e.line || '?') + '"' + (e.ua ? ', ' + e.ua : '') + ').');
            break;
        case 'mir_end': {
            const why = { stopped: 'stopped', 'time up': MINS + ' minutes up', 'the app went': 'the Arcade closed', 'nothing to announce with': 'nothing to show the name with' }[e.why] || e.why;
            const pl = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
            this._line('Done (' + why + '): shown ' + pl(e.announces, 'time') + ', ' + pl(e.queries, 'question') + ' from phones, ' + pl(e.conns, 'connection') + '.');
            if (e.conns > 0) this._line('Result: your iPhone can reach the car, so the car can become its Screen Mirroring receiver.');
            else if (e.queries > 0) this._line('Result: the phone\'s questions reach the car, but it never connected. Did ANIMOTION show in the list, and did you tap it?');
            else if (e.announces > 0) this._line('Result: nothing from the phone reached the car. Please say whether ANIMOTION showed in the Screen Mirroring list.');
            this._send();
            if (this.sock) this.sock.end();
            return;
        }
        case 'error':
            this._line(/unknown/.test(e.text || '') ? 'The video helper is older than 0.2.13: update ANIMOTION Video helper in the Store and restart the car once.' : 'Helper: ' + e.text);
            if (/unknown/.test(e.text || '') && this.sock) this.sock.end();
            break;
        default: return;
        }
        this._send();
    }
    _line(t) { this.lines.push(t); this.log.info('mirroring test: ' + t); }
    _send() { if (this.p) this.arcade.api.send(this.p, { t: 'mirror', text: this.lines.join('\n'), on: this.running, end: !this.running }); }   // (0.10.52: its own box on the phone)
    _phone(p, t) { this.arcade.api.send(p, { t: 'mirror', text: t, end: true }); }
}
module.exports = { MirTest };
