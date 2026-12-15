'use strict';
/**
 * kart.js - Kart Racer: a top-down race round a neon circuit, up to four karts. Each phone steers one (hold left /
 * right or tilt the phone, GAS and BRAKE); a kart with no phone is driven by the car. Three laps, two boost pads.
 *
 * Game interface (arcade.js): new Kart(api, players) ; input(p, d) ; leave(p) ; step(dt) ; draw(cv, box) ;
 * phoneMode(p) ; result() once over. Phones send d = { s: -1..1 (steer), g: 0|1 (gas), b: 0|1 (brake) }.
 * Plain Node 8.
 */
const G = require('./kit/gauges');
const A = require('./art');

const N = 220;                       // samples round the track's centre line
const HW = 30;                       // half the track's width (px)
const VMAX = 255, ACC = 230, COAST = 110, BRAKE = 420, TURN = 3.1, R = 12;
const LAPS_DEFAULT = 3;
// the circuit in the track box (0..1 across and down), clockwise; a Catmull-Rom loop through these
const PTS = [[0.10, 0.62], [0.10, 0.30], [0.19, 0.12], [0.36, 0.12], [0.45, 0.32], [0.53, 0.55], [0.63, 0.34], [0.76, 0.13], [0.90, 0.22], [0.91, 0.55], [0.80, 0.86], [0.56, 0.88], [0.30, 0.88], [0.15, 0.82]];
const BOOSTS = [0.30, 0.74];          // where the boost pads are, as a share of the lap
const CPU_NAMES = ['Turbo', 'Nitro', 'Drift', 'Blaze'];
const ORD = ['1st', '2nd', '3rd', '4th'];

function buildTrack(bx, by, bw, bh) {
    const P = PTS.map((p) => [bx + p[0] * bw, by + p[1] * bh]);
    const raw = [];
    const n = P.length, per = 40;
    for (let i = 0; i < n; i++) {
        const p0 = P[(i - 1 + n) % n], p1 = P[i], p2 = P[(i + 1) % n], p3 = P[(i + 2) % n];
        for (let k = 0; k < per; k++) {
            const t = k / per, t2 = t * t, t3 = t2 * t;
            const f = (a, b, c, d) => 0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
            raw.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
        }
    }
    // even spacing
    const cum = [0];
    for (let i = 1; i <= raw.length; i++) { const a = raw[i - 1], b = raw[i % raw.length]; cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
    const L = cum[raw.length], pts = [];
    let j = 0;
    for (let i = 0; i < N; i++) {
        const d = (i / N) * L;
        while (cum[j + 1] < d) j++;
        const a = raw[j], b = raw[(j + 1) % raw.length], f = (d - cum[j]) / ((cum[j + 1] - cum[j]) || 1);
        pts.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
    }
    const dir = pts.map((p, i) => { const q = pts[(i + 1) % N], a = Math.atan2(q[1] - p[1], q[0] - p[0]); return a; });
    return { pts, dir, len: L };
}

class Kart {
    constructor(api, players) {
        this.api = api;
        this.laps = Number(api.setting('kartLaps')) || LAPS_DEFAULT;
        this.box = null; this.track = null;
        this.state = 'count'; this.t = 0; this.raceT = 0; this.firstDone = null;
        this.order = [];
        // four karts; the players' first, the car's drivers in the rest
        this.karts = [];
        const humans = players.slice(0, 4);
        for (let i = 0; i < 4; i++) {
            const h = humans[i];
            this.karts.push({ i, p: h ? h.p : 0, name: h ? h.name : CPU_NAMES[i], color: h ? h.color : A.CPU_COLORS[i], cpu: !h,
                x: 0, y: 0, a: 0, v: 0, idx: 0, lap: 0, half: false, finished: null, inp: { s: 0, g: 0, b: 0 }, boostT: 0, offT: 0, hitT: 0,
                skill: 0.84 + 0.03 * i, wob: Math.random() * 6, said: '' });
        }
    }

    _place(box) {
        if (this.box && this.box.x === box.x && this.box.w === box.w && this.box.h === box.h) return;
        const old = this.track;
        this.box = { x: box.x, y: box.y, w: box.w, h: box.h };
        const tw = box.w - 250;
        this.tb = { x: box.x + 4, y: box.y + 6, w: tw - 8, h: box.h - 12 };
        this.track = buildTrack(this.tb.x, this.tb.y, this.tb.w, this.tb.h);
        if (!old) this._grid();
    }

    _grid() {
        const T = this.track;
        this.karts.forEach((k, i) => {
            const back = 4 + Math.floor(i / 2) * 5, j = (N - back) % N, a = T.dir[j];
            const side = (i % 2 ? 1 : -1) * HW * 0.45;
            k.x = T.pts[j][0] + Math.cos(a + Math.PI / 2) * side; k.y = T.pts[j][1] + Math.sin(a + Math.PI / 2) * side;
            k.a = a; k.v = 0; k.idx = j; k.lap = -1; k.half = true;      // behind the line: crossing it starts lap 0
        });
    }

    input(p, d) {
        const k = this.karts.find((x) => x.p === p && !x.cpu);
        if (!k || !d) return;
        const s = Number(d.s);
        k.inp = { s: isFinite(s) ? Math.max(-1, Math.min(1, s)) : 0, g: d.g ? 1 : 0, b: d.b ? 1 : 0 };
    }
    leave(p) {
        const k = this.karts.find((x) => x.p === p && !x.cpu);
        if (k) { k.cpu = true; k.name += ' (CPU)'; k.skill = 0.86; }
    }
    join(pl) {
        // back in the same race (a reload): the kart is theirs again
        const k = this.karts.find((x) => x.p === pl.p);
        if (k && k.cpu) { k.cpu = false; k.name = pl.name; }
    }

    step(dt) {
        if (!this.track) return;
        this.t += dt;
        if (this.state === 'count') {
            const left = Math.ceil(3.2 - this.t);
            const say = left > 0 ? String(left) : 'GO!';
            if (say !== this.saidAll) { this.saidAll = say; if (left <= 3) this.api.sfxAll(left > 0 ? 'tick' : 'go'); }
            this.karts.forEach((k) => { if (k.p && !k.cpu && k.said !== say) { k.said = say; this.api.status(k.p, say); } });
            if (this.t >= 3.2) { this.state = 'race'; this.t = 0; }
            return;
        }
        if (this.state === 'done') return;
        this.raceT += dt;
        const T = this.track;
        this.karts.forEach((k) => {
            if (k.finished !== null) { k.v *= Math.exp(-2 * dt); }
            const inp = k.cpu || k.finished !== null ? this._cpu(k) : k.inp;
            // speed
            const off = this._offTrack(k);
            const vmax = VMAX * (k.cpu ? k.skill : 1) * (off ? 0.45 : 1) * (k.boostT > 0 ? 1.55 : 1);
            if (inp.b) k.v -= BRAKE * dt; else if (inp.g) k.v += ACC * dt; else k.v -= COAST * dt;
            if (k.v > vmax) k.v = Math.max(vmax, k.v - (off ? 420 : 160) * dt);
            if (k.v < 0) k.v = 0;
            k.boostT = Math.max(0, k.boostT - dt); k.hitT = Math.max(0, k.hitT - dt);
            // steering: less at low speed
            k.a += inp.s * TURN * Math.min(1, k.v / 90) * dt;
            k.x += Math.cos(k.a) * k.v * dt; k.y += Math.sin(k.a) * k.v * dt;
            // off the track: a buzz going on to the grass
            if (off && !k.offT && k.p && !k.cpu) { this.api.buzz(k.p, 25); this.api.sfx(k.p, 'grass'); }
            k.offT = off ? k.offT + dt : 0;
            // never out of the box
            const b = this.tb;
            k.x = Math.max(b.x + R, Math.min(b.x + b.w - R, k.x)); k.y = Math.max(b.y + R, Math.min(b.y + b.h - R, k.y));
            // where on the lap
            const prev = k.idx;
            let best = prev, bd = 1e9;
            for (let d = -12; d <= 12; d++) {
                const j = (prev + d + N) % N, q = T.pts[j], dd = (q[0] - k.x) * (q[0] - k.x) + (q[1] - k.y) * (q[1] - k.y);
                if (dd < bd) { bd = dd; best = j; }
            }
            k.idx = best;
            if (prev > N * 0.85 && best < N * 0.15) { if (k.half) { k.lap++; k.half = false; this._lapDone(k); } }
            else if (prev < N * 0.15 && best > N * 0.85) k.half = false;          // backwards over the line
            if (best > N * 0.45 && best < N * 0.6) k.half = true;
            // boost pads
            BOOSTS.forEach((f) => { const j = Math.round(f * N); if (Math.abs(best - j) <= 1 && bd < (HW * 0.7) * (HW * 0.7) && k.boostT <= 0.2) { k.boostT = 1.1; k.v = Math.max(k.v, VMAX * 1.2); if (k.p && !k.cpu) { this.api.buzz(k.p, 60); this.api.sfx(k.p, 'boost'); } } });
        });
        // bumping
        for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) {
            const a = this.karts[i], b = this.karts[j], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
            if (d > 0 && d < R * 2) {
                const push = (R * 2 - d) / 2, nx = dx / d, ny = dy / d;
                a.x -= nx * push; a.y -= ny * push; b.x += nx * push; b.y += ny * push;
                const av = a.v; a.v = a.v * 0.85 + b.v * 0.1; b.v = b.v * 0.85 + av * 0.1;
                if (a.hitT <= 0 && a.p && !a.cpu) { this.api.buzz(a.p, 35); this.api.sfx(a.p, 'bump'); }
                if (b.hitT <= 0 && b.p && !b.cpu) { this.api.buzz(b.p, 35); this.api.sfx(b.p, 'bump'); }
                a.hitT = b.hitT = 0.4;
            }
        }
        this._standings();
        // the end: every player over the line, 15 s after the first, or four minutes
        const humans = this.karts.filter((k) => k.p && !k.cpu);
        const allIn = humans.length ? humans.every((k) => k.finished !== null) : this.karts.some((k) => k.finished !== null);
        if (allIn || (this.firstDone !== null && this.raceT - this.firstDone > 15) || this.raceT > 240) { this.state = 'done'; this.t = 0; }
    }

    _offTrack(k) {
        const q = this.track.pts[k.idx];
        return (q[0] - k.x) * (q[0] - k.x) + (q[1] - k.y) * (q[1] - k.y) > HW * HW;
    }
    _cpu(k) {
        const T = this.track, look = (k.idx + 10) % N, q = T.pts[look], a = T.dir[look];
        const off = Math.sin(this.raceT * 0.7 + k.wob) * HW * 0.35;
        const tx = q[0] + Math.cos(a + Math.PI / 2) * off, ty = q[1] + Math.sin(a + Math.PI / 2) * off;
        let d = Math.atan2(ty - k.y, tx - k.x) - k.a;
        while (d > Math.PI) d -= 2 * Math.PI;
        while (d < -Math.PI) d += 2 * Math.PI;
        return { s: Math.max(-1, Math.min(1, d * 2.6)), g: 1, b: Math.abs(d) > 0.9 && k.v > 140 ? 1 : 0 };
    }
    _lapDone(k) {
        // the HUD (cluster_hud.js): the leader onto the last lap, and the first over the line
        if (this.laps > 1 && k.lap === this.laps - 1 && !this.finalLap) { this.finalLap = true; this.api.flash('Final lap', '#ffd23f', k.name + ' leads'); this.api.sfxAll('lap'); }
        if (k.lap >= this.laps && k.finished === null) {
            k.finished = this.raceT;
            if (this.firstDone === null) { this.firstDone = this.raceT; this.api.flash(k.name + ' finishes 1st', k.color, 'Kart Racer · ' + fmtTime(k.finished)); }
            this.order.push(k.i);
            if (k.p && !k.cpu) { this.api.buzz(k.p, 200); this.api.sfx(k.p, this.order.length === 1 ? 'win' : 'finish'); }
        }
    }
    _standings() {
        const score = (k) => (k.finished !== null ? 1e6 - this.order.indexOf(k.i) * 1000 : (k.lap + 1) * N + k.idx);
        this.rank = this.karts.slice().sort((a, b) => score(b) - score(a));
        this.rank.forEach((k, r) => {
            if (!k.p || k.cpu) return;
            const say = k.finished !== null ? 'Finished ' + ORD[this.order.indexOf(k.i)] + '!' : 'Lap ' + Math.max(1, Math.min(this.laps, k.lap + 1)) + '/' + this.laps + '  ·  ' + ORD[r];
            if (say !== k.said) { k.said = say; this.api.status(k.p, say); }
        });
    }

    phoneMode(p) {
        const k = this.karts.find((x) => x.p === p && !x.cpu);
        if (!k) return { mode: 'wait', text: 'Race on!', sub: 'You join the next one.' };
        return { mode: 'kart', text: k.said || 'Get ready' };
    }

    over() { return this.state === 'done' && this.t > 2.5; }
    /** The cluster's scoreboard (cluster_hud.js): the places, and the lap. */
    board() {
        const list = this.rank || this.karts, lap = (k) => Math.max(1, Math.min(this.laps, k.lap + 1));
        return { note: 'LAP ' + lap(list[0]) + ' / ' + this.laps,
            rows: list.map((k, r) => ({ name: k.name, color: k.color, big: ORD[r], small: k.finished !== null ? 'Finished ' + fmtTime(k.finished) : 'Lap ' + lap(k) })) };
    }
    result() {
        const rows = (this.rank || this.karts).map((k, r) => {
            const fin = k.finished !== null;
            return { p: k.cpu ? 0 : k.p, name: k.name, color: k.color, score: fin ? fmtTime(k.finished) : 'DNF', place: r + 1 };
        });
        const w = rows[0];
        return { title: w.name + ' wins!', rows, sub: 'Kart Racer · ' + this.laps + ' laps', winner: w.p };
    }

    /* ---------- drawing ---------- */
    draw(cv, box) {
        this._place(box);
        const T = this.track, tb = this.tb;
        const L = G.layer('arcade-kart-track-' + tb.w + 'x' + tb.h, box.w - 246, box.h, (c) => this._drawTrack(c, box));
        cv.blit(L, box.x, box.y);
        // the karts
        this.karts.forEach((k) => {
            const ca = Math.cos(k.a), sa = Math.sin(k.a), hl = 15, hw = 9;
            const P = (fx, fy) => [k.x + ca * fx - sa * fy, k.y + sa * fx + ca * fy];
            cv.quad([P(-hl + 2, -hw + 3), P(hl + 2, -hw + 3), P(hl + 2, hw + 3), P(-hl + 2, hw + 3)], '#00000066');
            if (k.boostT > 0) { cv.circle(P(-hl - 6, 0)[0], P(-hl - 6, 0)[1], 7, '#ffd23fcc'); cv.circle(P(-hl - 12, 0)[0], P(-hl - 12, 0)[1], 5, '#ff7a1a99'); }
            cv.quad([P(-hl, -hw), P(hl, -hw * 0.8), P(hl, hw * 0.8), P(-hl, hw)], k.color);
            cv.quad([P(-hl + 2, -hw - 3), P(-hl + 9, -hw - 3), P(-hl + 9, hw + 3), P(-hl + 2, hw + 3)], '#111111');
            cv.quad([P(hl - 8, -hw - 2), P(hl - 2, -hw - 2), P(hl - 2, hw + 2), P(hl - 8, hw + 2)], '#111111');
            cv.circle(P(-1, 0)[0], P(-1, 0)[1], 5, '#ffffff');
            cv.circle(P(-1, 0)[0], P(-1, 0)[1], 3, '#1a1236');
        });
        // name tags over the players' karts
        this.karts.forEach((k) => { if (!k.cpu) A.tag(cv, k.x, k.y - 24, k.name, k.color); });
        this._panel(cv, box);
        if (this.state === 'count') A.countdown(cv, tb.x + tb.w / 2, tb.y + tb.h / 2, this.t, 3.2);
        if (this.state === 'done') A.banner(cv, tb.x + tb.w / 2, tb.y + tb.h / 2, 'FINISH!', '#ffd23f');
    }

    _drawTrack(c, box) {
        const T = this.track, ox = box.x, oy = box.y;
        const w = box.w - 246, h = box.h;
        c.gradientRect(0, 0, w, h, ['#0f3a24', '#0a2a1a']);
        for (let y = 0; y < h; y += 28) c.fillRect(0, y, w, 14, '#ffffff06');
        const P = T.pts.map((p) => [p[0] - ox, p[1] - oy]);
        const seg = (width, col, every) => {
            for (let i = 0; i < N; i++) {
                const a = P[i], b = P[(i + 1) % N], cc = typeof col === 'function' ? col(i) : col;
                if (every && i % every) continue;
                c.line(a[0], a[1], b[0], b[1], width, cc);
                c.circle(a[0], a[1], width / 2, cc);
            }
        };
        seg(HW * 2 + 26, '#00000055');
        seg(HW * 2 + 12, (i) => (Math.floor(i / 3) % 2 ? '#ff3fa4' : '#f4efff'));
        seg(HW * 2, '#2a2638');
        seg(HW * 2 - 14, '#322e44');
        // dashes down the middle
        for (let i = 0; i < N; i += 4) { const a = P[i], b = P[(i + 2) % N]; c.line(a[0], a[1], b[0], b[1], 3, '#ffffff40'); }
        // boost pads
        BOOSTS.forEach((f) => {
            const j = Math.round(f * N), q = P[j], a = T.dir[j], ca = Math.cos(a), sa = Math.sin(a);
            for (let s = -1; s <= 1; s++) {
                const cx = q[0] + ca * s * 9, cy = q[1] + sa * s * 9;
                const p = (fx, fy) => [cx + ca * fx - sa * fy, cy + sa * fx + ca * fy];
                c.quad([p(-4, -16), p(4, 0), p(4, 0), p(-4, 16)], '#ffd23f');
                c.quad([p(-4, -16), p(4, 0), p(-2, 0), p(-10, -16)], '#ffd23f');
                c.quad([p(-4, 16), p(4, 0), p(-2, 0), p(-10, 16)], '#ffd23f');
            }
        });
        // the start line: a chequered strip across the track
        const q = P[0], a = T.dir[0], ca = Math.cos(a), sa = Math.sin(a);
        for (let r = 0; r < 2; r++) for (let s = -5; s < 5; s++) {
            const cx = q[0] + ca * (r * 6 - 3), cy = q[1] + sa * (r * 6 - 3), y0 = s * (HW / 5), y1 = y0 + HW / 5;
            const p = (fx, fy) => [cx + ca * fx - sa * fy, cy + sa * fx + ca * fy];
            c.quad([p(-3, y0), p(3, y0), p(3, y1), p(-3, y1)], (r + s) % 2 ? '#111111' : '#ffffff');
        }
    }

    _panel(cv, box) {
        const x = box.x + box.w - 236, y = box.y, w = 236, h = box.h;
        A.panel(cv, x, y, w, h);
        cv.text('KART RACER', x + w / 2, y + 40, 26, '#ffd23f', { font: 'bold', literal: true, align: 'center' });
        const lead = this.rank ? this.rank[0] : this.karts[0];
        cv.text('LAP ' + Math.max(1, Math.min(this.laps, lead.lap + 1)) + ' / ' + this.laps, x + w / 2, y + 76, 22, '#f4efff', { font: 'bold', literal: true, align: 'center' });
        (this.rank || this.karts).forEach((k, r) => {
            const yy = y + 104 + r * 62;
            cv.roundRect(x + 14, yy, w - 28, 52, 14, k.finished !== null ? '#2a2050' : '#1a1236');
            cv.roundRect(x + 14, yy, 8, 52, 4, k.color);
            cv.text(ORD[r], x + 34, yy + 34, 22, k.color, { font: 'bold', literal: true });
            cv.text(A.fit(cv, k.name, 120, 20), x + 86, yy + 33, 20, '#f4efff', { font: 'label', literal: true });
            if (k.finished !== null) cv.text(fmtTime(k.finished), x + w - 22, yy + 33, 16, '#a99bd6', { literal: true, align: 'right' });
        });
        cv.text(fmtTime(this.raceT), x + w / 2, y + h - 86, 22, '#a99bd6', { font: 'bold', literal: true, align: 'center' });
    }
}

function fmtTime(s) { const m = Math.floor(s / 60), r = s - m * 60; return m + ':' + (r < 10 ? '0' : '') + r.toFixed(1); }

Kart.ID = 'kart';
Kart.NAME = 'Kart Racer';
Kart.MIN = 1;
module.exports = Kart;
