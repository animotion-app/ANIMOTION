'use strict';
/**
 * golf.js - Mini Golf: six neon holes with walls, round bumpers, sand (slows the ball) and water (back to where the shot
 * was taken, one stroke added). Players take turns; on your turn your phone is a slingshot: pull back from where you
 * touch, the further the harder, let go to putt. The car shows the aim as you pull. Fewest strokes over the six holes
 * wins; a hole stops counting at 7 strokes. A turn left for 45 s is a gentle tap towards the cup.
 *
 * Game interface: see kart.js. From the phone: in { a: angle (radians, screen: 0 = right, + = down), p: 0..1 } while
 * pulling, putt { a, p }. Plain Node 8.
 */
const A = require('./art');

const BALL = 9, CUP = 15, VMAX = 950, DRAG = 1.15, DECEL = 55, SAND = 4.5, MAX_STROKES = 7, TURN_S = 45;
// holes in the play area as shares of it (0..1 across and down): walls [x, y, w, h], bumpers [x, y, r (of the height)],
// sand and water [x, y, w, h], the tee and the cup
const HOLES = [
    { par: 2, tee: [0.1, 0.5], cup: [0.88, 0.5], walls: [], bumpers: [], sand: [], water: [] },
    { par: 3, tee: [0.1, 0.8], cup: [0.88, 0.2], walls: [[0.47, 0.0, 0.04, 0.62]], bumpers: [], sand: [[0.7, 0.55, 0.14, 0.3]], water: [] },
    { par: 4, tee: [0.1, 0.2], cup: [0.12, 0.8], walls: [[0.0, 0.47, 0.72, 0.05]], bumpers: [[0.86, 0.5, 0.08]], sand: [], water: [] },
    { par: 3, tee: [0.08, 0.5], cup: [0.9, 0.5], walls: [], bumpers: [[0.35, 0.3, 0.07], [0.35, 0.7, 0.07], [0.6, 0.5, 0.09]], sand: [[0.72, 0.15, 0.1, 0.2]], water: [[0.45, 0.0, 0.08, 0.22], [0.45, 0.78, 0.08, 0.22]] },
    { par: 4, tee: [0.08, 0.15], cup: [0.92, 0.85], walls: [[0.25, 0.0, 0.04, 0.7], [0.5, 0.3, 0.04, 0.7], [0.75, 0.0, 0.04, 0.7]], bumpers: [], sand: [], water: [] },
    { par: 3, tee: [0.1, 0.5], cup: [0.72, 0.5], walls: [[0.62, 0.3, 0.2, 0.04], [0.62, 0.66, 0.2, 0.04], [0.8, 0.3, 0.04, 0.4]], bumpers: [[0.45, 0.25, 0.07], [0.45, 0.75, 0.07]], sand: [], water: [[0.3, 0.42, 0.08, 0.16]] },
];

const inRect = (x, y, r) => x >= r[0] && x <= r[0] + r[2] && y >= r[1] && y <= r[1] + r[3];

class Golf {
    constructor(api, players) {
        this.api = api;
        this.pl = players.slice(0, 4).map((p) => ({ p: p.p, name: p.name, color: p.color, total: 0, cards: [] }));
        this.hole = -1; this.box = null; this.layerL = null; this.layerFor = null;
        this._next();
    }

    _next() {
        this.hole++;
        if (this.hole >= HOLES.length) { this.state = 'over'; this.t = 0; this._all(); return; }
        this.H = null;                                     // laid out at the next draw (the play area's size)
        this.pl.forEach((x) => { x.strokes = 0; x.done = false; x.ball = null; x.v = [0, 0]; x.aim = { a: 0, p: 0 }; });
        this.order = 0; this.turn = 0;
        this.state = 'intro'; this.t = 0;
        this._all();
    }
    _all() { this.pl.forEach((x) => this.api.mode(x.p)); }

    _layout(box) {
        const pw = 236, aw = box.w - pw - 10;
        const f = { x: box.x + 30, y: box.y + 30, w: aw - 60, h: box.h - 60 };
        if (this.H && this.Hfor === this.hole && this.field && this.field.w === f.w) return;
        const h = HOLES[this.hole], X = (u) => f.x + u * f.w, Y = (v) => f.y + v * f.h;
        this.field = f; this.Hfor = this.hole;
        this.H = {
            par: h.par, tee: [X(h.tee[0]), Y(h.tee[1])], cup: [X(h.cup[0]), Y(h.cup[1])],
            walls: h.walls.map((r) => [X(r[0]), Y(r[1]), r[2] * f.w, r[3] * f.h]),
            bumpers: h.bumpers.map((b) => [X(b[0]), Y(b[1]), b[2] * f.h]),
            sand: h.sand.map((r) => [X(r[0]), Y(r[1]), r[2] * f.w, r[3] * f.h]),
            water: h.water.map((r) => [X(r[0]), Y(r[1]), r[2] * f.w, r[3] * f.h]),
        };
        this.pl.forEach((x, i) => { if (!x.ball) { x.ball = [this.H.tee[0], this.H.tee[1] + (i - (this.pl.length - 1) / 2) * 4]; x.from = x.ball.slice(); } });
    }

    _cur() { return this.pl[this.turn]; }
    phoneMode(p) {
        const i = this.pl.findIndex((x) => x.p === p);
        if (i < 0) return { mode: 'wait', text: 'Mini Golf', sub: 'You can join the next round.' };
        if (this.state === 'over') return { mode: 'wait', text: 'Round over', sub: this._score() };
        const me = this.pl[i], mine = this.state === 'aim' && this.turn === i;
        const text = this.state === 'intro' ? 'Hole ' + (this.hole + 1) + '  ·  par ' + HOLES[this.hole].par
            : me.done ? 'In the cup in ' + me.strokes + '!' : mine ? 'Your putt: pull back and let go' : this._cur().name + '\'s putt';
        return { mode: 'golf', turn: mine, color: me.color, text, sub: 'Hole ' + (this.hole + 1) + '/' + HOLES.length + '  ·  your strokes ' + (me.total + me.strokes) };
    }
    _score() { return this.pl.slice().sort((a, b) => a.total - b.total).map((x) => x.name + ' ' + x.total).join('   '); }

    input(p, d) {
        const me = this._cur();
        if (!me || me.p !== p || this.state !== 'aim' || !d) return;
        const a = Number(d.a), pw = Number(d.p);
        me.aim = { a: isFinite(a) ? a : 0, p: isFinite(pw) ? Math.max(0, Math.min(1, pw)) : 0 };
    }
    message(p, m) {
        if (m.t !== 'putt') return;
        const me = this._cur();
        if (!me || me.p !== p || this.state !== 'aim') return;
        this.input(p, m);
        if (me.aim.p < 0.03) return;
        this._putt(me);
    }
    _putt(me) {
        const v = 60 + VMAX * me.aim.p * me.aim.p * 0.8 + VMAX * me.aim.p * 0.2;
        me.v = [Math.cos(me.aim.a) * v, Math.sin(me.aim.a) * v];
        me.from = me.ball.slice(); me.strokes++;
        this.state = 'roll'; this.t = 0;
        this.api.buzz(me.p, 40);
        this.api.sfx(me.p, 'putt');
        this._all();
    }
    leave() { /* turns time out (TURN_S) */ }
    join() { this._all(); }

    step(dt) {
        if (!this.H) return;
        this.t += dt;
        if (this.state === 'intro' && this.t > 2.2) { this.state = 'aim'; this.t = 0; this._pickTurn(true); return; }
        if (this.state === 'aim' && this.t > TURN_S) {
            const me = this._cur();
            me.aim = { a: Math.atan2(this.H.cup[1] - me.ball[1], this.H.cup[0] - me.ball[0]), p: 0.25 };
            this._putt(me);
        }
        if (this.state === 'roll') {
            const me = this._cur();
            for (let k = 0; k < 4; k++) this._move(me, dt / 4);
            const sp = Math.hypot(me.v[0], me.v[1]);
            if (me.done || sp < 4) {
                me.v = [0, 0];
                if (!me.done && me.strokes >= MAX_STROKES) { me.done = true; this.api.status(me.p, 'Hole over at ' + MAX_STROKES); }
                this.state = 'aim'; this.t = 0;
                this._pickTurn(false);
            }
        }
        if (this.state === 'holed' && this.t > 2.5) {
            this.pl.forEach((x) => { x.total += x.strokes; x.cards.push(x.strokes); });
            this._next();
        }
    }
    /** The next player whose ball is still out: the one furthest from the cup, as in golf. */
    _pickTurn(first) {
        const out = this.pl.map((x, i) => i).filter((i) => !this.pl[i].done);
        if (!out.length) { this.state = 'holed'; this.t = 0; this._all(); return; }
        if (first) this.turn = out[0];
        else {
            const c = this.H.cup;
            out.sort((a, b) => Math.hypot(this.pl[b].ball[0] - c[0], this.pl[b].ball[1] - c[1]) - Math.hypot(this.pl[a].ball[0] - c[0], this.pl[a].ball[1] - c[1]));
            this.turn = out[0];
        }
        this._all();
    }
    _move(me, dt) {
        const H = this.H, f = this.field, b = me.ball;
        const sand = H.sand.some((r) => inRect(b[0], b[1], r));
        const sp = Math.hypot(me.v[0], me.v[1]);
        if (sp > 0) {
            const k = Math.exp(-(DRAG + (sand ? SAND : 0)) * dt), d = Math.max(0, sp * k - DECEL * dt) / sp;
            me.v[0] *= d; me.v[1] *= d;
        }
        b[0] += me.v[0] * dt; b[1] += me.v[1] * dt;
        // the cup: in if slow enough over it, else it lips out
        const dc = Math.hypot(b[0] - H.cup[0], b[1] - H.cup[1]);
        if (dc < CUP && Math.hypot(me.v[0], me.v[1]) < 420) { me.done = true; b[0] = H.cup[0]; b[1] = H.cup[1]; me.v = [0, 0]; this.api.buzz(me.p, 200); this.api.sfx(me.p, me.strokes === 1 ? 'win' : 'cup'); this.api.status(me.p, 'In the cup in ' + me.strokes + '!'); if (me.strokes === 1) this.api.flash('Hole in one!', me.color, me.name + '  ·  hole ' + (this.hole + 1)); return; }
        // the edges and the walls (boxes): bounce
        const bounce = (r) => {
            const cx = Math.max(r[0], Math.min(b[0], r[0] + r[2])), cy = Math.max(r[1], Math.min(b[1], r[1] + r[3]));
            const dx = b[0] - cx, dy = b[1] - cy, d = Math.hypot(dx, dy);
            if (d >= BALL) return;
            const nx = d ? dx / d : 0, ny = d ? dy / d : -1;
            b[0] = cx + nx * BALL; b[1] = cy + ny * BALL;
            const vn = me.v[0] * nx + me.v[1] * ny;
            if (vn < 0) { me.v[0] -= 1.8 * vn * nx; me.v[1] -= 1.8 * vn * ny; }
        };
        if (b[0] < f.x + BALL) { b[0] = f.x + BALL; me.v[0] = Math.abs(me.v[0]) * 0.8; }
        if (b[0] > f.x + f.w - BALL) { b[0] = f.x + f.w - BALL; me.v[0] = -Math.abs(me.v[0]) * 0.8; }
        if (b[1] < f.y + BALL) { b[1] = f.y + BALL; me.v[1] = Math.abs(me.v[1]) * 0.8; }
        if (b[1] > f.y + f.h - BALL) { b[1] = f.y + f.h - BALL; me.v[1] = -Math.abs(me.v[1]) * 0.8; }
        H.walls.forEach(bounce);
        // bumpers: a lively kick
        H.bumpers.forEach((q) => {
            const dx = b[0] - q[0], dy = b[1] - q[1], d = Math.hypot(dx, dy);
            if (d >= q[2] + BALL || !d) return;
            const nx = dx / d, ny = dy / d;
            b[0] = q[0] + nx * (q[2] + BALL); b[1] = q[1] + ny * (q[2] + BALL);
            const vn = me.v[0] * nx + me.v[1] * ny;
            if (vn < 0) { me.v[0] -= 2.1 * vn * nx; me.v[1] -= 2.1 * vn * ny; }
        });
        // water: back to where the putt was taken, a stroke added
        if (H.water.some((r) => inRect(b[0], b[1], r))) {
            b[0] = me.from[0]; b[1] = me.from[1]; me.v = [0, 0]; me.strokes++;
            this.splash = { x: b[0], y: b[1], t: 0 };
            this.api.status(me.p, 'Splash! +1 stroke');
            this.api.buzz(me.p, 150);
            this.api.sfx(me.p, 'splash');
        }
    }

    over() { return this.state === 'over' && this.t > 0.5; }
    /** The cluster's scoreboard (cluster_hud.js): the strokes so far, whose turn. */
    board() {
        const hole = Math.max(0, Math.min(this.hole, HOLES.length - 1));
        return { note: 'HOLE ' + (hole + 1) + ' / ' + HOLES.length + '  ·  PAR ' + HOLES[hole].par,
            rows: this.pl.map((x, i) => { const on = this.state === 'aim' && this.turn === i;
                return { name: x.name, color: x.color, big: String(x.total + (x.strokes || 0)), small: on ? 'To putt' : x.strokes ? '+' + x.strokes + ' this hole' : '', on }; }) };
    }

    result() {
        const par = HOLES.reduce((a, h) => a + h.par, 0);
        const rows = this.pl.slice().sort((a, b) => a.total - b.total).map((x) => ({ p: x.p, name: x.name, color: x.color, score: x.total + ' (' + (x.total - par >= 0 ? '+' : '') + (x.total - par) + ')' }));
        return { title: rows[0].name + ' wins!', rows, sub: 'Mini Golf · ' + HOLES.length + ' holes, par ' + par, winner: rows[0].p };
    }

    /* ---------- drawing ---------- */
    draw(cv, box) {
        if (this.state === 'over') { this._panel(cv, box); return; }
        this._layout(box);
        const H = this.H, f = this.field, pw = 236, aw = box.w - pw - 10;
        const key = this.hole + ':' + f.w;
        if (this.layerFor !== key) {
            this.layerL = this.api.layer(aw, box.h, (c) => {
                const o = (r) => [r[0] - box.x, r[1] - box.y, r[2], r[3]];
                c.roundRect(0, 0, aw, box.h, 18, '#120a2a');
                c.roundRect(f.x - box.x - 8, f.y - box.y - 8, f.w + 16, f.h + 16, 22, '#ff3fa4');
                c.roundRect(f.x - box.x - 3, f.y - box.y - 3, f.w + 6, f.h + 6, 18, '#0d0820');
                c.roundRect(f.x - box.x, f.y - box.y, f.w, f.h, 16, '#155c3a');
                for (let x = 0; x < f.w; x += 40) c.fillRect(f.x - box.x + x, f.y - box.y, 20, f.h, '#ffffff07');
                H.sand.forEach((r) => { const q = o(r); c.roundRect(q[0], q[1], q[2], q[3], 22, '#d9b86a'); });
                H.water.forEach((r) => { const q = o(r); c.roundRect(q[0], q[1], q[2], q[3], 14, '#1f6fd1'); c.roundRect(q[0] + 4, q[1] + 4, q[2] - 8, q[3] - 8, 10, '#3d8ff0'); });
                H.walls.forEach((r) => { const q = o(r); c.roundRect(q[0], q[1], q[2], q[3], 6, '#39d2ff'); c.roundRect(q[0] + 3, q[1] + 3, q[2] - 6, q[3] - 6, 4, '#1a3d6e'); });
                H.bumpers.forEach((q) => { c.circle(q[0] - box.x, q[1] - box.y, q[2], '#ffd23f'); c.circle(q[0] - box.x, q[1] - box.y, q[2] * 0.7, '#ff7a1a'); });
                c.circle(H.tee[0] - box.x, H.tee[1] - box.y, 14, '#ffffff22');
                c.circle(H.cup[0] - box.x, H.cup[1] - box.y, CUP + 4, '#0f3a24');
                c.circle(H.cup[0] - box.x, H.cup[1] - box.y, CUP, '#05070a');
                c.line(H.cup[0] - box.x + 3, H.cup[1] - box.y, H.cup[0] - box.x + 3, H.cup[1] - box.y - 48, 3, '#f4efff');
                c.quad([[H.cup[0] - box.x + 4, H.cup[1] - box.y - 48], [H.cup[0] - box.x + 30, H.cup[1] - box.y - 40], [H.cup[0] - box.x + 30, H.cup[1] - box.y - 40], [H.cup[0] - box.x + 4, H.cup[1] - box.y - 32]], '#ff3fa4');
            }, this.layerL);
            this.layerFor = key;
        }
        cv.blit(this.layerL, box.x, box.y);
        // the aim: a dotted line as the player pulls back
        const me = this._cur();
        if (this.state === 'aim' && me && me.aim.p > 0.02) {
            const len = 30 + me.aim.p * 220;
            for (let k = 1; k <= 10; k++) { const s = (k / 10) * len; cv.circle(me.ball[0] + Math.cos(me.aim.a) * s, me.ball[1] + Math.sin(me.aim.a) * s, 3.5 - k * 0.2, me.color); }
        }
        // the balls (the one in play on top)
        this.pl.forEach((x, i) => {
            if (!x.ball || (x.done && x.ball[0] === H.cup[0] && i !== this.turn)) return;
            const on = i === this.turn;
            if (on && this.state === 'aim') cv.arc(x.ball[0], x.ball[1], BALL + 4, BALL + 7, 0, 360, x.color);
            cv.circle(x.ball[0] + 2, x.ball[1] + 3, BALL, '#00000055');
            cv.circle(x.ball[0], x.ball[1], BALL, on ? '#ffffff' : '#ffffffaa');
            cv.circle(x.ball[0], x.ball[1], BALL - 4, x.color);
        });
        if (this.splash) { this.splash.t += 1 / 30; const k = this.splash.t; cv.arc(this.splash.x, this.splash.y, 10 + k * 40, 13 + k * 40, 0, 360, '#8fc7ff'); if (k > 1) this.splash = null; }
        this._panel(cv, box);
        const mid = box.x + aw / 2;
        if (this.state === 'intro') A.banner(cv, mid, box.y + box.h / 2, 'HOLE ' + (this.hole + 1), A.C.yellow, 'par ' + H.par);
        if (this.state === 'holed') A.banner(cv, mid, box.y + box.h / 2, 'HOLE DONE', A.C.green, this.pl.map((x) => x.name + ' ' + x.strokes).join('   '));
    }
    _panel(cv, box) {
        const pw = 236, x = box.x + box.w - pw, y = box.y, h = box.h;
        A.panel(cv, x, y, pw, h);
        cv.text('MINI GOLF', x + pw / 2, y + 40, 26, A.C.green, A.T({ font: 'bold', align: 'center' }));
        const hole = Math.min(this.hole, HOLES.length - 1);
        cv.text('Hole ' + (hole + 1) + ' of ' + HOLES.length + '  ·  par ' + HOLES[hole].par, x + pw / 2, y + 70, 17, A.C.dim, A.T({ align: 'center' }));
        this.pl.forEach((pp, i) => {
            const yy = y + 90 + i * 62, on = this.state === 'aim' && this.turn === i;
            cv.roundRect(x + 14, yy, pw - 28, 52, 14, on ? '#2a1a58' : '#1a1236');
            if (on) cv.strokeRoundRect(x + 14, yy, pw - 28, 52, 14, 2, pp.color);
            cv.circle(x + 36, yy + 26, 11, pp.color);
            cv.text(A.fit(cv, pp.name, 96, 19), x + 54, yy + 32, 19, A.C.txt, A.T());
            cv.text(String(pp.total + (pp.strokes || 0)), x + pw - 26, yy + 33, 22, A.C.yellow, A.T({ font: 'bold', align: 'right' }));
            if (pp.strokes) cv.text('+' + pp.strokes, x + pw - 60, yy + 32, 15, A.C.dim, A.T({ align: 'right' }));
        });
        if (this.state === 'aim') {
            const left = Math.max(0, Math.ceil(TURN_S - this.t));
            if (left <= 15) cv.text(left + ' s', x + pw / 2, y + h - 86, 18, A.C.red, A.T({ align: 'center' }));
        }
    }
}

Golf.ID = 'golf';
Golf.NAME = 'Mini Golf';
Golf.MIN = 1;
module.exports = Golf;
