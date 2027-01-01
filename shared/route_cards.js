'use strict';
/**
 * route_cards.js - the route on ID8 and ID8 Track (the owner, Dec 30 2026):
 *   - the next turn in the black above Track's oil and fuel ("is there any way we can display waze information", with a photo of
 *     CarPlay's own card): the arrow, how far, the road; the lanes under it when the car names them
 *   - under the map, on both: when it arrives, the time and the miles left ("a small section under it where it shows eta hrs miles")
 *
 * Both from what the car itself is told (nav.js: BMW's guidance service). Over CarPlay that is up to the app on the phone: in the
 * owner's log of that day, 11:19 to 11:22, the car was given nothing for one route (Waze, its map on the cluster) and turns, lanes,
 * arrival, minutes and miles for another (projectedGuidanceMetadataAvailable true). With nothing given, Waze's own
 * card off the centre screen stands in the same places (waze_card.js: data().waze), or its pop-up alone in the map, else nothing shows.
 *
 * One connection of its own (as oem_menu.js), opened with the first turn and closed when the route is over; each card is a layer
 * only while it shows, so with no route none of the renderer's picture memory is taken. Plain Node 8.
 */
const { ClusterRender } = require('./cluster_render_client');
const textRaster = require('./hud_text');
const Pic = require('./hud_nav');
const WAZE = require('./waze_card').BOX;
const { Canvas } = require('./kit/canvas');

const TICK_MS = 200, IDLE_MS = 20000;
const WHITE = [240, 241, 243, 255], DIM = [150, 158, 168, 255], ROADS = [70, 78, 88, 255];
const BLUE = [0, 92, 175, 255], GREEN = [0, 104, 71, 255], YELLOW = [255, 214, 72, 255];
// where they go: Track's turn right of the rev band's numbers, over the gauges (y 430 on); the arrival under each map's lower edge,
// clear of BMW's speed limit sign and its SET (x 438 on) and of BMW's message (y 602 on)
const TURN = { trk: { x: 1586, y: 176, w: 300, h: 214 } };
const TRIP = { trk: { x: 150, y: 585, w: 282, h: 36 }, ms: { x: 760, y: 564, w: 400, h: 36 } };

const FONT = 'trk_unit';          // (Track's own small letters: all of ASCII, a comma too)
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function over(buf, i, c, a) {
    const sa = (c[3] / 255) * a, da = buf[i + 3] / 255, oa = sa + da * (1 - sa);
    if (sa <= 0) return;
    for (let k = 0; k < 3; k++) buf[i + k] = Math.round((c[k] * sa + buf[i + k] * da * (1 - sa)) / oa);
    buf[i + 3] = Math.round(oa * 255);
}
const width = (s, font) => Math.ceil(textRaster.measure(s, font, 0));
/** Text, its cell centred on cy, its left at x; returns its width. */
function text(buf, W, H, s, font, x, cy, c) {
    const top = Math.round(cy - textRaster.loadFont(font).metrics.cellHeight / 2);
    const m = textRaster.mask(W, H, s, { font, align: 'left', offsetY: top, x: Math.round(x), spacing: 0 });
    for (let i = 0; i < m.length; i++) if (m[i]) over(buf, i * 4, c, m[i] / 255);
    return width(s, font);
}
function box(buf, W, H, x, y, w, h, r, fill, line) {
    for (let j = Math.max(0, Math.floor(y)); j < Math.min(H, y + h); j++) {
        for (let i = Math.max(0, Math.floor(x)); i < Math.min(W, x + w); i++) {
            const qx = Math.abs(i + 0.5 - x - w / 2) - w / 2 + r, qy = Math.abs(j + 0.5 - y - h / 2) - h / 2 + r;
            const d = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r, o = (j * W + i) * 4;
            over(buf, o, fill, clamp(0.5 - d, 0, 1));
            if (line) over(buf, o, line, clamp(1.25 - Math.abs(d + 2.5), 0, 1));
        }
    }
}
/** Letters the fonts have. */
function plain(s) {
    let t = String(s || '');
    if (t.normalize) t = t.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return t.replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, '-').replace(/[^\x20-\x7e]/g, ' ').replace(/\s+/g, ' ').trim();
}
/** A road's number as its sign: a motorway blue; an A road green in a car that counts miles (the UK's), else blue (the Autobahn's). */
function signOf(word, miles) {
    if (/^(M\d{1,3}|A\d{1,3}\(M\)|M\d{1,3}\([A-Z]\)),?$/.test(word)) return { s: word.replace(',', ''), fill: BLUE, ink: WHITE };
    if (/^A\d{1,4},?$/.test(word)) return miles ? { s: word.replace(',', ''), fill: GREEN, ink: YELLOW } : { s: word.replace(',', ''), fill: BLUE, ink: WHITE };
    return null;
}
/** The road on up to `lines` lines, its numbers as signs; cut with "..." where it doesn't fit. */
function layRoad(road, font, maxW, lines, miles) {
    const sp = width(' ', font), rows = [[]];
    let x = 0, cut = false;
    const words = plain(road).split(' ').filter(Boolean);
    for (let i = 0; i < words.length; i++) {
        const sign = signOf(words[i], miles), s = sign ? sign.s : words[i], w = width(s, font) + (sign ? 14 : 0);
        if (x > 0 && x + w > maxW) {
            if (rows.length >= lines) { cut = true; break; }
            rows.push([]); x = 0;
        }
        rows[rows.length - 1].push({ s, sign, x, w });
        x += w + sp;
    }
    const last = rows[rows.length - 1];
    const fits = (t, x0) => x0 + width(t, font) <= maxW;
    const e = last[last.length - 1];
    if (e && !e.sign && (cut || !fits(e.s, e.x))) { let t = e.s; while (t.length > 1 && !fits(t + '...', e.x)) t = t.slice(0, -1); e.s = t.replace(/[,\s]+$/, '') + '...'; }
    return rows.filter((r) => r.length);
}
function drawRoad(buf, W, H, rows, font, x, cy, step) {
    rows.forEach((r, i) => r.forEach((p) => {
        const y = cy + i * step;
        if (p.sign) { box(buf, W, H, x + p.x, y - 15, p.w, 30, 5, p.sign.fill, p.sign.ink); text(buf, W, H, p.s, font, x + p.x + 7, y, p.sign.ink); }
        else text(buf, W, H, p.s, font, x + p.x, y, WHITE);
    }));
}

/** The turn's picture: m is nav.js's object. */
function paintTurn(W, H, m) {
    const cv = new Canvas(W, H);
    cv.clear();
    const lanes = m.lanes && m.lanes.lanes && m.lanes.lanes.length ? m.lanes : null, miles = m.unit === 'mi' || m.unit === 'yd' || m.unit === 'ft';
    Pic.drawArrow(cv, m, 46, 48, 1.05, WHITE, ROADS);
    let ly = 0;
    if (lanes) {
        // the lanes: the ones to take white, the rest dim, a thin line between them
        const L = Pic.laneWindow(lanes), n = L.lanes.length, cw = Math.min(46, Math.floor((W - 8) / n));
        ly = H - 26;
        L.lanes.forEach((l, i) => {
            Pic.drawLaneArrows(cv, l, 4 + cw * (i + 0.5), ly, 1.35, WHITE, ROADS);
            if (i) cv.fillRect(4 + cw * i, ly - 16, 1.5, 32, ROADS);
        });
    }
    const buf = Buffer.from(cv.d);
    // the pixels under the text helper: straight alpha, as the canvas keeps them
    const tx = 92;
    if (m.dist) {
        const d = String(m.dist), w = text(buf, W, H, d, 'om_title', tx, 48, WHITE);
        text(buf, W, H, m.unit || '', 'om_text', tx + w + 8, 52, DIM);
    }
    const road = m.road ? layRoad(m.road, FONT, W - 8, lanes ? 2 : 3, miles) : [];
    drawRoad(buf, W, H, road, FONT, 4, 112, 36);
    return buf;
}
const turnKey = (m) => [m.kind, m.dir, m.geom, m.exit, m.exitAngle, m.side, m.flag, m.stop, m.dist, m.unit, m.road, m.lanes ? JSON.stringify([m.lanes.lanes, m.lanes.rec]) : ''].join('|');

/** "2 h 13", "48 min". */
function leftText(secs) {
    const min = Math.max(1, Math.round(secs / 60));
    return min < 60 ? [String(min), 'min'] : [Math.floor(min / 60) + ' h ' + ('0' + (min % 60)).slice(-2), ''];
}
/** The arrival line: a { hour, minute, secs, dist, unit }; h24: a 24 hour clock. */
function tripParts(a, h24) {
    const h = h24 ? a.hour : a.hour % 12 || 12, out = [['ETA', DIM, FONT, 8], [h + ':' + ('0' + a.minute).slice(-2), WHITE, FONT, 0]];
    const l = leftText(a.secs);
    out.push(null, [l[0], WHITE, FONT, l[1] ? 6 : 0]);
    if (l[1]) out.push([l[1], DIM, FONT, 0]);
    if (a.dist) out.push(null, [String(a.dist), WHITE, FONT, 6], [a.unit, DIM, FONT, 0]);
    return out;
}
function paintTrip(W, H, a, h24) {
    const buf = Buffer.alloc(W * H * 4), P = tripParts(a, h24);
    const solid = P.reduce((n, p) => n + (p ? width(p[0], p[2]) + p[3] : 0), 0), gaps = P.filter((p) => !p).length;
    const gap = clamp((W - 6 - solid) / Math.max(1, gaps), 8, 34);
    let x = Math.max(0, (W - solid - gap * gaps) / 2);
    P.forEach((p) => {
        if (!p) { const cx = Math.round(x + gap / 2); for (let y = Math.round(H / 2) - 9; y < H / 2 + 9; y++) over(buf, (y * W + cx) * 4, ROADS, 1); x += gap; return; }
        text(buf, W, H, p[0], p[2], x, H / 2, p[1]);
        x += width(p[0], p[2]) + p[3];
    });
    return buf;
}
const tripKey = (a, h24) => [a.hour, a.minute, Math.round(a.secs / 60), a.dist, a.unit, h24].join('|');

class RouteCards {
    /** opts: { id, socketPath, log, where () => { name, turns, map, h24 } or null (nothing to show on now), data () => { turn, trip } } */
    constructor(opts) {
        this.o = opts; this.log = opts.log; this.c = null; this.t = null; this.quiet = 0; this.said = '';
        this.L = { turn: { ref: 0, key: '', at: '' }, trip: { ref: 0, key: '', at: '' }, note: { ref: 0, key: '', at: '' } };
    }
    start() { if (!this.t) { this.t = setInterval(() => this._guard(() => this.tick()), TICK_MS); if (this.t.unref) this.t.unref(); } }
    stop() { clearInterval(this.t); this.t = null; this._off(); }
    _guard(f) { try { return f(); } catch (e) { if (this.err !== e.message) { this.err = e.message; this.log.warn('route cards: ' + e.message); } } }
    /** Both off now (a change of cluster: their picture memory is wanted); back with the next tick that has them. */
    drop() { this._guard(() => { this._none('turn'); this._none('trip'); this._none('note'); }); }
    _none(k) { const l = this.L[k]; if (l.ref && this.c) this.c.drop(l.ref); l.ref = 0; l.key = ''; l.at = ''; }
    tick() {
        const w = this.o.where(), d = w ? this.o.data() : null;
        const z = d && !d.turn && !d.trip ? d.waze : null;
        const turnAt = w && w.turns && d && (d.turn || (z && z.trip)) ? (z ? WAZE[w.name].turn : TURN[w.name]) : null, tripAt = w && w.map && d && (d.trip || (z && z.trip)) ? (z ? WAZE[w.name].trip : TRIP[w.name]) : null;
        const noteAt = w && w.map && z && z.note ? WAZE[w.name].note : null;
        if (!turnAt && !tripAt && !noteAt) {
            this.drop();
            if (this.c && Date.now() - this.quiet > IDLE_MS) this._off();
            return;
        }
        this.quiet = Date.now();
        if (!this.c) {
            this.c = new ClusterRender(this.o.id + '_route', this.o.socketPath);
            this.c.on('refused', (op, ref, why) => { this.log.warn('route cards: refused ' + op + ' (' + why + ')'); if (op === 'layer') { this.L.turn.ref === ref && this._none('turn'); this.L.trip.ref === ref && this._none('trip'); this.L.note.ref === ref && this._none('note'); this.wait = Date.now() + 15000; } });
            this.c.connect();
        }
        if (!this.c.ready || (this.wait && Date.now() < this.wait)) return;
        if (z) {
            // (its own numbers for each card: the distance changes often, the arrival doesn't)
            this._card('turn', turnAt, 'waze' + z.turnN, () => z.turn);
            this._card('trip', tripAt, 'waze' + z.tripN, () => z.trip);
            this._card('note', noteAt, 'waze' + z.noteN, () => z.note);
            const said = 'waze ' + w.name + (z.trip ? '' : ' pop-up');
            if (this.said !== said) { this.said = said; this.log.info('route cards: ' + (z.trip ? 'Waze\'s own card on ' + w.name + (turnAt ? '' : ', the arrival line alone') : 'Waze\'s pop-up on ' + w.name)); }
            return;
        }
        this._none('note');
        this._card('turn', turnAt, turnAt ? turnKey(d.turn) : '', () => paintTurn(turnAt.w, turnAt.h, d.turn));
        this._card('trip', tripAt, tripAt ? tripKey(d.trip, w.h24) : '', () => paintTrip(tripAt.w, tripAt.h, d.trip, w.h24));
        const s = (turnAt ? 'the next turn' : '') + (turnAt && tripAt ? ' and ' : '') + (tripAt ? 'the arrival' : '');
        if (s !== this.said) { this.said = s; this.log.info('route cards: ' + s + ' on ' + w.name); }
    }
    _card(k, at, key, paint) {
        const l = this.L[k];
        if (!at) { this._none(k); return; }
        const pos = at.x + ',' + at.y;
        if (l.ref && l.at !== pos) this._none(k);
        if (l.ref && l.key === key) return;
        const buf = paint();
        if (!l.ref) {
            l.ref = this.c.image({ target: 'panel', klass: 'overlay', z: 58, x: at.x, y: at.y, w: at.w, h: at.h, iw: at.w, ih: at.h });
            if (!l.ref) return;
            l.at = pos;
        }
        l.key = key;
        this.c.pixels(l.ref, null, buf);
    }
    _off() {
        if (this.c) { try { this.c.close(); } catch (e) { /* gone */ } }
        this.c = null; this.said = '';
        ['turn', 'trip', 'note'].forEach((k) => { this.L[k] = { ref: 0, key: '', at: '' }; });
    }
}

module.exports = { RouteCards, paintTurn, paintTrip, layRoad, TURN, TRIP };
