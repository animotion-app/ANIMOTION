'use strict';
/**
 * dltest.js (0.10.35) - the Direct link test: can a phone reach the car without the internet in between?
 *
 * The controller reaches the car through the game room (on the internet). On the owner's car, on his iPhone's hotspot,
 * a press goes up to the internet and back down to the same phone before the car has it: 65 to 116 ms there and back,
 * peaks of 650. A direct link would be a few milliseconds. The car's firewall lets nothing in that the car didn't
 * start, so the link is WebRTC (a data channel) made by the video helper (0.2.6, peer.c), as Xbox's is.
 *
 * The phone sends { t:'dl', a:'offer', sdp } (its offer, every candidate in it); this asks the helper ("peer", then
 * "offer <base64>"), sends back { t:'dl', a:'answer', sdp } and { t:'dl', a:'car', text } lines, and logs the phone's
 * { t:'dl', a:'result', ... }. Only while no Xbox game or video test has the helper (it takes one app at a time).
 */
const fs = require('fs');
const net = require('net');

const SOCK = process.env.ARCADE_XSTREAM_SOCK || '/run/animotion-xstream/xstream.sock';

class DlTest {
    constructor(arcade) { this.arcade = arcade; this.log = arcade.log; this.sock = null; this.p = 0; }
    get running() { return !!this.sock; }

    on(p, m) {
        if (m.a === 'offer') this._start(p, m.sdp);
        else if (m.a === 'result') this._result(p, m);
        else if (m.a === 'stop') this._stop('stopped from the phone');
    }

    _start(p, sdp) {
        const busy = (this.arcade.xcloud && this.arcade.xcloud.session) ? 'an Xbox game is on (stop it first)'
            : this.arcade.xtest && this.arcade.xtest.running ? 'the video test is running' : this.arcade.mirtest && this.arcade.mirtest.running ? 'the Screen Mirroring test is running' : this.arcade.mirror && this.arcade.mirror.running ? 'Screen Mirroring is on' : this.sock ? 'a test is already running' : '';
        if (busy) { this._car(p, 'Not now: ' + busy + '.', true); return; }
        if (typeof sdp !== 'string' || sdp.length < 20 || sdp.length > 30000) { this._car(p, 'The phone\'s offer did not come through.', true); return; }
        if (!fs.existsSync(SOCK)) { this._car(p, 'The video helper is not running on this car (the Video test says why).', true); return; }
        this.p = p;
        this.log.info('direct link: test from P' + p + ' (' + (sdp.match(/a=candidate:/g) || []).length + ' candidates from the phone: '
            + ((sdp.match(/ typ (host|srflx|relay|prflx)/g) || []).map((x) => x.slice(5)).join(', ') || 'none') + ')');
        const s = this.sock = net.createConnection(SOCK);
        let buf = '';
        s.setEncoding('utf8');
        // the offer once the helper is in its peer mode (sent with 'peer', the helper's first read could take part of it)
        this.offer = Buffer.from(sdp, 'utf8').toString('base64');
        s.on('connect', () => { s.write('peer\n'); });
        s.on('data', (d) => {
            buf += d;
            let i;
            while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); let e = null; try { e = JSON.parse(l); } catch (x) { /* not ours */ } if (e) this._ev(e); }
        });
        s.on('error', (e) => { this._car(this.p, 'The helper: ' + e.message, true); });
        s.on('close', () => { if (this.sock === s) { this.sock = null; clearTimeout(this.guard); } });
        this.guard = setTimeout(() => this._stop('no end after 60 s'), 60000);
    }
    _ev(e) {
        const p = this.p;
        switch (e.ev) {
        case 'peer_ready': this._car(p, 'The car\'s helper ' + e.version + ' is listening.'); if (this.sock && this.offer) { this.sock.write('offer ' + this.offer + '\n'); this.offer = null; } break;
        case 'unknown': case 'error':
            this._car(p, 'Helper: ' + (e.text || 'error') + (/unknown/.test(e.text || '') ? ' (it is older than 0.2.6: update ANIMOTION Video helper in the Store and restart the car)' : ''), true);
            if (/unknown/.test(e.text || '')) this._stop();
            break;
        case 'peer_guess': this._car(p, 'The car\'s networks: ' + (e.ifs || '?') + '. Hidden phone addresses ' + e.hidden + ', tried at ' + (e.tries || []).join(', ') + ' (' + e.made + ' tries), ' + e.kept + ' others.'); break;
        case 'peer_answer': this.arcade.api.send(p, { t: 'dl', a: 'answer', sdp: Buffer.from(e.sdp, 'base64').toString('utf8') }); this._car(p, 'The car answered after ' + e.after.toFixed(1) + ' s.'); break;
        case 'peer_state': this._car(p, 'The car\'s side: ' + e.state + ' (' + e.after.toFixed(1) + ' s).'); break;
        case 'peer_open': this._car(p, 'Open on the car\'s side: ' + e.local + ' <-> ' + e.remote + ' (' + e.after.toFixed(1) + ' s).'); break;
        case 'peer_end': this.log.info('direct link: the helper ended (' + e.why + ', ' + e.echoes + ' echoes)'); break;
        default: break;
        }
    }
    _result(p, m) {
        const n = (v) => (typeof v === 'number' ? Math.round(v) : '?');
        this.log.info('direct link: ' + (m.ok ? 'WORKS: round trip ' + n(m.med) + ' ms (min ' + n(m.min) + ', max ' + n(m.max) + ', ' + m.got + ' of ' + m.sent + ' back) over ' + (m.pair || '?')
            : 'no link: ' + String(m.why || '?').slice(0, 200)) + (m.room ? '; the game room: ' + n(m.room) + ' ms' : '') + (m.phone ? ' [phone: ' + String(m.phone).slice(0, 300) + ']' : ''));
        this._stop();
    }
    _stop(why) {
        if (!this.sock) return;
        if (why) this.log.info('direct link: ' + why);
        const s = this.sock;
        try { s.write('stop\n'); } catch (e) { /* gone */ }
        setTimeout(() => { try { s.destroy(); } catch (e) { /* gone */ } }, 2000);
    }
    _car(p, text, end) {
        this.log.info('direct link: ' + text);
        if (p) this.arcade.api.send(p, { t: 'dl', a: 'car', text, end: !!end });
    }
}
module.exports = { DlTest };
