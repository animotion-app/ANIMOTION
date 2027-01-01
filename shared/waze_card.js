'use strict';
/**
 * waze_card.js - Waze's turn card and arrival box off the centre screen, for ID8 and ID8 Track (route_cards.js shows them). The owner,
 * Dec 30 2026: "how can we make waze work i dont use apple maps".
 *
 * Waze gives the car no turns. The Store's tool animotion-screen (native/screen) finds its card on the centre screen while Waze guides
 * and this asks, and hands over two pictures ready to show: the turn (Track) and the arrival line. All the work is the tool's: done here
 * (1.9.185) it held the clusters up by 0.3 to 0.9 s again and again in the owner's car (log of Jan 1 2027). With another app on the
 * centre screen (Spotify) there is no card; then Waze's pop-ups over it show, turns and warnings, as long as they are up (1.9.188, the
 * tool's 0.5.0: the owner, Jan 1 2027, "it sends a notification style pop up for details can we use this"). Other apps' never do.
 *
 *   const c = new WazeCard({ log });   c.want(name)   // 'trk', 'ms', or '' (off)
 *   c.get(name) -> null or { turn, trip (RGBA buffers of BOX[name]'s sizes, both null with a pop-up alone), note (or null), turnN, tripN, noteN (new with each change) }
 *
 * Without the tool nothing happens (one line in the log). Never throws. Plain Node 8.
 */
const net = require('net');

const SOCK = process.env.ANIMOTION_SCREEN || '/run/animotion-screen/screen.sock';
const FPS = 2, STALE_MS = 3000, KEEP_MS = 1300, AGAIN_MS = 30000, MOST = 640 * 300 * 4;
/** Where they stand on each cluster: Track's turn over its gauges, the arrival under the map (on ID8 with the arrow and the distance), Waze's
 *  warnings (a speed camera, an obstruction: the owner, Jan 1 2027) in the map, under the car's arrow; there too its pop-ups over
 *  another app (56 px high in the middle, all of it with a long turn on two lines). */
const BOX = {
    trk: { turn: { x: 1586, y: 176, w: 300, h: 214 }, trip: { x: 150, y: 585, w: 282, h: 36 }, note: { x: 186, y: 496, w: 330, h: 68 } },
    ms: { turn: null, trip: { x: 652, y: 564, w: 498, h: 36 }, note: { x: 724, y: 486, w: 330, h: 68 } },
};

class WazeCard {
    constructor(o) { this.log = o.log; this.name = ''; this.turnN = 0; this.tripN = 0; this.noteN = 0; this.lines = 0; this._clear(); }
    want(name) {
        name = BOX[name] ? name : '';
        if (name === this.name) return;
        this.name = name; this._clear();
        if (!name) this._close(); else if (this.s && this.up) this._ask(); else this._open();
    }
    stop() { this.want(''); }
    /** What shows now; nothing once the pictures stop, or a moment after the card has gone. */
    get(name) {
        const t = Date.now(), b = BOX[this.name];
        if (!b || name !== this.name || t - this.beat > STALE_MS) return null;
        const card = t - this.seen <= KEEP_MS && !!this.trip && (!b.turn || !!this.turn);
        if (!card && !this.note) return null;
        return { turn: card ? this.turn : null, trip: card ? this.trip : null, note: this.note, turnN: this.turnN, tripN: this.tripN, noteN: this.noteN };
    }
    _say(s) { if (this.lines++ < 40) this.log.info('waze card: ' + s); }
    _clear() { this.turn = this.trip = this.note = null; this.seen = this.beat = 0; }
    _ask() { const b = BOX[this.name], size = (r) => (r ? r.w + 'x' + r.h : '0x0'); this.s.write('show ' + FPS + ' ' + size(b.turn) + ' ' + size(b.trip) + ' ' + (b.turn ? 0 : 1) + ' ' + size(b.note) + '\n'); }
    _open() {
        clearTimeout(this.again);
        if (!this.name || this.s) return;
        const s = this.s = net.connect(SOCK);
        let pic = null, buf = Buffer.alloc(0);
        this.up = false;
        s.on('connect', () => { if (this.s === s) { this.up = true; this.err = ''; this._ask(); } });
        s.on('data', (d) => {
            if (this.s !== s) return;
            // (a picture's bytes straight to their place: no long joining)
            while (d.length) {
                if (pic) {
                    const n = d.copy(pic.b, pic.n); pic.n += n; d = d.slice(n);
                    if (pic.n < pic.b.length) return;
                    this._pic(pic); pic = null; continue;
                }
                const e = d.indexOf(10);
                if (e < 0) { buf = Buffer.concat([buf, d]); if (buf.length > 4096) s.destroy(); return; }
                const l = Buffer.concat([buf, d.slice(0, e)]).toString('latin1'), f = l.split(' ');
                buf = Buffer.alloc(0); d = d.slice(e + 1);
                if (l === 'note 0 0') this.note = null; else if (f[0] === 'turn' || f[0] === 'trip' || f[0] === 'note') {
                    const w = +f[1], h = +f[2];
                    if (!(w > 0 && h > 0 && w * h * 4 <= MOST)) { s.destroy(); return; }
                    pic = { what: f[0], w, h, b: Buffer.alloc(w * h * 4), n: 0 };
                } else if (f[0] === 'seen') { this.beat = Date.now(); if (f[1] === '1') this.seen = this.beat; } else if (l === 'no such command') this._say('the Waze helper is an older one: update it in the Store, then restart the head unit'); else this._say(l.replace(/^log /, '').slice(0, 720));
            }
        });
        s.on('error', (e) => { if (this.err !== e.code) { this.err = e.code; this._say(e.code === 'ENOENT' ? 'the Waze helper is not installed, or the head unit has not restarted since (' + SOCK + ')' : 'the Waze helper: ' + e.code); } });
        s.on('close', () => { if (this.s !== s) return; this.s = null; this.up = false; this._clear(); if (this.name) this.again = setTimeout(() => this._open(), AGAIN_MS); });
    }
    _close() { clearTimeout(this.again); const s = this.s; this.s = null; this.up = false; if (s) s.destroy(); }
    /** (A picture of the cluster before, still on its way when that changed: not this one's size, left out.) */
    _pic(p) {
        const b = BOX[this.name], r = b && b[p.what];
        if (!r || r.w !== p.w || r.h !== p.h) return;
        this[p.what] = p.b; this[p.what + 'N']++;
    }
}

module.exports = { WazeCard, BOX };
