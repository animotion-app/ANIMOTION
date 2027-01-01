'use strict';
/**
 * waze_card.js - Waze's turn card and arrival box off the centre screen, for ID8 and ID8 Track (route_cards.js draws them). The owner,
 * Dec 30 2026: "how can we make waze work i dont use apple maps"; his photo of Jan 1 2027 has where they stand.
 *
 * Waze gives the car no turns. The Store's tool animotion-screen (native/screen) hands over grey levels of the two places where CarPlay
 * stands them, while Waze guides and this asks. What comes is a picture, not words: it is not read, only checked to be that card (a flat
 * dark or light one with its edge, an arrow first, an arrival box of two lines under it) and shown white on black as Waze draws it, so
 * any arrow, roundabout or unit is right. With another app on the centre screen there is no card, and nothing shows.
 *
 *   const c = new WazeCard({ log });   c.want(on);   c.get() -> null or { turn, trip, turnN, tripN (new with each change) }     // pictures { w, h, a (0..255) } (turn: + head, the first line)
 *
 * Without the tool nothing happens (one line in the log). Never throws. Plain Node 8.
 */
const net = require('net');

const SOCK = process.env.ANIMOTION_SCREEN || '/run/animotion-screen/screen.sock';
const FPS = 2, STALE_MS = 3000, KEEP_MS = 1300, AGAIN_MS = 30000;
// right-hand drive (the owner's X3 M, 1920 x 720): the two parts asked for, and where the card's left edge and the text's stand in them
const CARD = { x: 1212, y: 0, w: 580, h: 290 }, TRIP = { x: 1230, y: 560, w: 560, h: 156 };
const EDGE = [4, 50], INK = [26, 64];          // (x in the part: the edge; how far past the edge, or into the box's part, the text starts)

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
/** The level under which share q of the picked pixels lie. */
function share(g, w, x0, y0, x1, y1, q) {
    const n = new Uint32Array(256); let k = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { n[g[y * w + x]]++; k++; }
    let s = 0; for (let v = 0; v < 256; v++) { s += n[v]; if (s >= k * q) return v; }
    return 255;
}
/** Rows holding ink, as [from, to) with gaps up to `gap` closed. */
function bands(a, w, h, x0, x1, gap) {
    const out = [];
    for (let y = 0; y < h; y++) {
        let n = 0;
        for (let x = x0; x < x1; x++) if (a[y * w + x] > 90) n++;
        if (n < 2) continue;
        const l = out[out.length - 1];
        if (l && y - l[1] <= gap) l[1] = y + 1; else out.push([y, y + 1]);
    }
    return out.filter((b) => b[1] - b[0] >= 5);
}
/** a's part that has ink, between rows y0 and y1, cut out. */
function cut(a, w, x0, y0, x1, y1) {
    let l = x1, r = x0, t = y1, b = y0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (a[y * w + x] > 90) { if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; if (y > b) b = y; }
    if (r < l) return null;
    l = Math.max(x0, l - 1); t = Math.max(y0, t - 1); r = Math.min(x1 - 1, r + 1); b = Math.min(y1 - 1, b + 1);
    const o = { x: l, y: t, w: r - l + 1, h: b - t + 1, a: null };
    o.a = new Uint8Array(o.w * o.h);
    for (let y = 0; y < o.h; y++) for (let x = 0; x < o.w; x++) o.a[y * o.w + x] = a[(t + y) * w + l + x];
    return o;
}

/** The turn card in its part: { turn } or { why }. */
function findCard(g, w, h) {
    // its ground: most of the middle, near black or near white
    const bg = share(g, w, 110, 30, 550, 190, 0.5), near = (v) => Math.abs(v - bg) <= 9;
    let flat = 0, all = 0;
    for (let y = 30; y < 190; y += 2) for (let x = 110; x < 550; x += 2) { all++; if (near(g[y * w + x])) flat++; }
    if ((bg > 60 && bg < 200) || flat < all * 0.6) return { why: 'no flat card (ground ' + bg + ', ' + Math.round(100 * flat / all) + ' % of it)' };
    // its left edge: the map before it, the ground after
    const col = (x) => { let n = 0; for (let y = 50; y < 120; y++) if (near(g[y * w + x])) n++; return n / 70; };
    let left = -1;
    for (let x = EDGE[0]; x <= EDGE[1] && left < 0; x++) if (col(x) > 0.96 && col(x + 1) > 0.96 && col(x + 3) > 0.96) left = x;
    if (left < 0) return { why: 'no left edge' };
    if (left === EDGE[0] || col(left - 4) > 0.6) return { why: 'nothing beside its edge (a dark page?)' };
    // its foot: under the text's margin, past the thin line across it (rows that line takes: no ink)
    const line = new Uint8Array(h), own = (y) => { let n = 0; for (let x = left + 6; x < left + 18; x++) if (near(g[y * w + x])) n++; return n > 9; };
    let foot = h;
    for (let y = 100; y < h - 4 && foot === h; y++) { if (!own(y) && !own(y + 1) && !own(y + 2) && !own(y + 3) && !own(y + 4)) foot = y; else if (!own(y)) line[y] = 1; }
    let top = 0;
    for (let y = 40; y > 1; y--) if (!own(y)) { top = y + 1; break; }
    let strong = 0;
    for (let y = top; y < foot; y++) for (let x = left + 20; x < w - 16; x++) { const d = Math.abs(g[y * w + x] - bg); if (d > strong) strong = d; }
    if (strong < 110) return { why: 'an empty card' };
    const a = new Uint8Array(w * h);
    for (let y = Math.max(top, 8); y < foot - 2; y++) {
        if (line[y] || line[y - 1] || line[y + 1]) continue;
        for (let x = left + 20; x < w - 16; x++) { const d = Math.abs(g[y * w + x] - bg); if (d > 16) a[y * w + x] = clamp(Math.round(255 * (d - 10) / (strong * 0.94 - 10)), 0, 255); }
    }
    const B = bands(a, w, h, left + 20, w - 16, 5);
    if (!B.length) return { why: 'an empty card' };
    const turn = cut(a, w, left + 20, B[0][0], w - 16, B[B.length - 1][1]), head = cut(a, w, left + 20, B[0][0], w - 16, B[0][1]);
    if (!turn || !head || head.h < 24 || head.h > 120 || head.x - left < INK[0] || head.x - left > INK[1]) return { why: 'no arrow where it stands (' + (head ? head.x + ',' + head.y + ' ' + head.w + 'x' + head.h : 'none') + ')' };
    turn.head = head;
    return { turn, at: left + ',' + top + ' to ' + foot + ', ground ' + bg + ', ink ' + strong };
}
/** The arrival box in its part: { trip: [the first line, the second] } or { why }. Its glass shows the map behind it, blurred. */
function findTrip(g, w, h) {
    const x0 = 24, x1 = w - 30, y0 = 22, y1 = h - 10;
    const mid = share(g, w, x0, y0, x1, y1, 0.5), hi = share(g, w, x0, y0, 360, y1, 0.985), lo = share(g, w, x0, y0, 360, y1, 0.015);
    const up = hi - mid >= mid - lo, far = up ? hi - mid : mid - lo;
    if (far < 55) return { why: 'no writing in the arrival box (' + [lo, mid, hi].join(' ') + ')' };
    const a = new Uint8Array(w * h);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const d = up ? g[y * w + x] - mid : mid - g[y * w + x]; a[y * w + x] = clamp(Math.round(255 * (d / far - 0.45) / 0.42), 0, 255); }
    const B = bands(a, w, h, x0, x1, 2);
    if (B.length !== 2) return { why: B.length + ' lines in the arrival box' };
    const t = B.map((b) => cut(a, w, x0, b[0], x1, b[1]));
    if (t.some((r) => !r || r.x < INK[0] || r.x > INK[1] || r.w < 50 || r.h > 52) || Math.abs(t[0].x - t[1].x) > 9 || t[1].y - t[0].y > 70) return { why: 'the arrival box\'s lines ' + t.map((r) => (r ? r.x + ',' + r.y + ' ' + r.w + 'x' + r.h : '-')).join(', ') };
    return { trip: t };
}
/** Two pictures the same but for a shimmer. */
function same(p, q) {
    if (!p || !q || Math.abs(p.w - q.w) > 1 || Math.abs(p.h - q.h) > 1 || Math.abs(p.x - q.x) > 1 || Math.abs(p.y - q.y) > 1) return false;
    let n = 0;
    for (let y = 0; y < Math.min(p.h, q.h); y++) for (let x = 0; x < Math.min(p.w, q.w); x++) {
        const qx = x + p.x - q.x, qy = y + p.y - q.y;
        if (qx < 0 || qy < 0 || qx >= q.w || qy >= q.h) continue;
        if (Math.abs(p.a[y * p.w + x] - q.a[qy * q.w + qx]) > 110 && ++n > 6) return false;
    }
    return true;
}
/** 20 px a cell, 16 levels: where things stand, nothing that can be read. */
function levels(g, w, h) {
    const out = [];
    for (let y = 0; y + 20 <= h; y += 20) { let l = ''; for (let x = 0; x + 20 <= w; x += 20) { let s = 0; for (let j = 0; j < 20; j += 2) for (let i = 0; i < 20; i += 2) s += g[(y + j) * w + x + i]; l += Math.min(15, Math.floor(s / 1600)).toString(16); } out.push(l); }
    return out.join('/');
}

class WazeCard {
    constructor(o) { this.log = o.log; this.on = false; this.turnN = 0; this.tripN = 0; this.turn = null; this.trip = null; this.turnAt = 0; this.tripAt = 0; this.beat = 0; this.lines = 0; this.whys = {}; }
    want(on) {
        if (on === this.on) return;
        this.on = on;
        if (on) this._open(); else this._close();
    }
    stop() { this.want(false); }
    /** What shows now; nothing once the pictures stop, or a moment after the card has gone. */
    get() {
        const t = Date.now();
        if (!this.on || t - this.beat > STALE_MS) return null;
        // (both or nothing: two lines of another app, a song and its artist, stand where the arrival does)
        return this.trip && this.turn && t - this.tripAt < KEEP_MS && t - this.turnAt < KEEP_MS ? { turn: this.turn, trip: this.trip, turnN: this.turnN, tripN: this.tripN } : null;
    }
    _say(s, most) { if (this.lines++ < (most || 40)) this.log.info('waze card: ' + s); }
    _open() {
        clearTimeout(this.again);
        if (!this.on || this.s) return;
        const s = this.s = net.connect(SOCK);
        let left = null, buf = Buffer.alloc(0);
        s.on('connect', () => s.write('watch ' + FPS + ' ' + [CARD, TRIP].map((r) => [r.x, r.y, r.w, r.h].join(',')).join(' ') + '\n'));
        s.on('data', (d) => {
            if (this.s !== s) return;
            try {
                buf = buf.length ? Buffer.concat([buf, d]) : d;
                for (;;) {
                    if (left) { const n = left.w * left.h; if (buf.length < n) return; this._part(left, buf.slice(0, n)); buf = buf.slice(n); left = null; continue; }
                    const e = buf.indexOf(10);
                    if (e < 0) { if (buf.length > 4096) s.destroy(); return; }
                    const l = buf.toString('latin1', 0, e), f = l.split(' ');
                    buf = buf.slice(e + 1);
                    if (f[0] === 'pic') { left = { i: +f[1], x: +f[2], y: +f[3], w: +f[4], h: +f[5] }; if (!(left.w > 0 && left.w <= 640 && left.h > 0 && left.h <= 300)) { s.destroy(); return; } } else if (f[0] === 'beat') this._beat(); else this._say(l.replace(/^log /, '').slice(0, 260));
                }
            } catch (err) { this._say('failed: ' + err.message); s.destroy(); }
        });
        s.on('error', (e) => { if (this.err !== e.code) { this.err = e.code; this._say(e.code === 'ENOENT' ? 'the screen helper is not installed, or the head unit has not restarted since (' + SOCK + ')' : 'the screen helper: ' + e.code); } });
        s.on('close', () => { if (this.s !== s) return; this.s = null; this._clear(); if (this.on) { this.again = setTimeout(() => this._open(), AGAIN_MS); } });
    }
    _close() { clearTimeout(this.again); const s = this.s; this.s = null; if (s) s.destroy(); this._clear(); }
    _clear() { this.turn = this.trip = null; this.turnOk = this.tripOk = false; this.beat = 0; }
    _why(what, r, g, w, h) {
        // (each kind of reason once: the numbers, and where things stand)
        const k = what + r.why.replace(/[\d-]+/g, '#');
        if (this.whys[k] || Object.keys(this.whys).length >= 8) return;
        this.whys[k] = 1; this._say('no ' + what + ': ' + r.why + '; ' + levels(g, w, h));
    }
    _part(p, g) {
        const t0 = Date.now();
        if (p.i === 0) {
            const r = findCard(g, p.w, p.h);
            this.turnOk = !!r.turn;
            if (!r.turn) { this._why('turn', r, g, p.w, p.h); return; }
            if (!this.saidTurn) { this.saidTurn = true; this._say('the turn card read (' + r.at + '), ' + r.turn.w + 'x' + r.turn.h + ' at ' + r.turn.x + ',' + r.turn.y + ', ' + (Date.now() - t0) + ' ms'); }
            if (!same(r.turn, this.turn)) { this.turn = r.turn; this.turnN++; }
        } else {
            const r = findTrip(g, p.w, p.h);
            this.tripOk = !!r.trip;
            if (!r.trip) { this._why('arrival', r, g, p.w, p.h); return; }
            if (!this.saidTrip) { this.saidTrip = true; this._say('the arrival read, ' + r.trip.map((b) => b.w + 'x' + b.h + ' at ' + b.x + ',' + b.y).join(' and ') + ', ' + (Date.now() - t0) + ' ms'); }
            if (!this.trip || !same(r.trip[0], this.trip[0]) || !same(r.trip[1], this.trip[1])) { this.trip = r.trip; this.tripN++; }
        }
    }
    _beat() { const t = this.beat = Date.now(); if (this.turnOk) this.turnAt = t; if (this.tripOk) this.tripAt = t; }
}

/** Alpha picture p into an RGBA buffer, scaled by k (to smaller, by area), its left top at (x, y), in colour c. */
function place(buf, W, H, p, x, y, k, c) {
    const w = Math.max(1, Math.round(p.w * k)), h = Math.max(1, Math.round(p.h * k)), sx = p.w / w, sy = p.h / h;
    x = Math.round(x); y = Math.round(y);
    for (let j = 0; j < h; j++) {
        if (y + j < 0 || y + j >= H) continue;
        for (let i = 0; i < w; i++) {
            if (x + i < 0 || x + i >= W) continue;
            let s = 0, n = 0;
            for (let v = j * sy; v < (j + 1) * sy - 1e-6; v = Math.floor(v) + 1) {
                const fy = Math.min(Math.floor(v) + 1, (j + 1) * sy) - v, row = Math.min(p.h - 1, Math.floor(v)) * p.w;
                for (let u = i * sx; u < (i + 1) * sx - 1e-6; u = Math.floor(u) + 1) { const f = fy * (Math.min(Math.floor(u) + 1, (i + 1) * sx) - u); s += p.a[row + Math.min(p.w - 1, Math.floor(u))] * f; n += f; }
            }
            const a = Math.round(s / n), o = ((y + j) * W + x + i) * 4;
            if (a > buf[o + 3]) { buf[o] = c[0]; buf[o + 1] = c[1]; buf[o + 2] = c[2]; buf[o + 3] = a; }
        }
    }
    return w;
}
const WHITE = [240, 241, 243];
/** The turn for Track, above its oil and fuel. */
function paintTurnPic(W, H, turn) {
    const buf = Buffer.alloc(W * H * 4), k = Math.min(0.86, (W - 6) / turn.w, (H - 16) / turn.h);
    place(buf, W, H, turn, 4, 14, k, WHITE);
    return buf;
}
/** The line under the map: with head, the turn's first line before it (ID8). */
function paintTripPic(W, H, trip, head) {
    const buf = Buffer.alloc(W * H * 4), hk = head ? Math.min(0.5, (H - 6) / head.h) : 0, hw = head ? head.w * hk + 32 : 0;
    const k = Math.min(0.62, (W - 10 - hw - 12) / (trip[0].w + trip[1].w)), base = Math.round(H / 2 + trip[0].h * k / 2), all = hw + (trip[0].w + trip[1].w) * k + 12;
    let x = Math.max(2, (W - all) / 2);
    if (head) { x += place(buf, W, H, head, x, (H - head.h * hk) / 2, hk, WHITE) + 16; for (let y = Math.round(H / 2) - 12; y < H / 2 + 12; y++) { const o = (y * W + Math.round(x)) * 4; buf[o] = 70; buf[o + 1] = 78; buf[o + 2] = 88; buf[o + 3] = 255; } x += 16; }
    x += place(buf, W, H, trip[0], x, base - Math.round(trip[0].h * k), k, WHITE) + 12;
    place(buf, W, H, trip[1], x, base - Math.round(trip[1].h * k), k, WHITE);
    return buf;
}

module.exports = { WazeCard, findCard, findTrip, paintTurnPic, paintTripPic, CARD, TRIP };
