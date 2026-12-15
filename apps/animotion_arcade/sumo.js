'use strict';
/**
 * sumo.js - Sumo Bumpers: everyone on a round neon platform that shrinks; push the others off. Each phone is a
 * joystick and a DASH button (a burst of speed that hits twice as hard, every 2.2 s). Last one on wins the round,
 * first to two rounds wins. With fewer than two players the car adds bumpers of its own.
 *
 * Game interface: see kart.js. Phones send d = { x, y: -1..1 (the stick), d: 0|1 (dash) }. Plain Node 8.
 */
const A = require('./art');

const RAD = 25, MASS = 1, ACC = 980, DRAG = 2.0, VMAX = 330, DASH_V = 560, DASH_CD = 2.2, DASH_T = 0.28;
const WINS = 2, ROUND_COUNT = 2.5, SHRINK_FROM = 8, SHRINK_TO = 0.45, SHRINK_FOR = 40;
const CPU_NAMES = ['Bonk', 'Thud', 'Boing'];

class Sumo {
    constructor(api, players) {
        this.api = api;
        this.bodies = players.slice(0, 4).map((pl, i) => ({ i, p: pl.p, name: pl.name, color: pl.color, cpu: false, wins: 0 }));
        let n = 0;
        while (this.bodies.length < 2) { const i = this.bodies.length; this.bodies.push({ i, p: 0, name: CPU_NAMES[n++], color: A.CPU_COLORS[i], cpu: true, wins: 0 }); }
        this.round = 0; this.box = null;
        this._newRound();
    }

    _newRound() {
        this.round++;
        this.state = 'count'; this.t = 0; this.fight = 0; this.winner = null;
        const n = this.bodies.length;
        this.bodies.forEach((b, k) => {
            const a = -Math.PI / 2 + (k / n) * Math.PI * 2;
            b.ux = Math.cos(a) * 0.55; b.uy = Math.sin(a) * 0.55;       // where it starts, as a share of the radius
            b.x = null; b.vx = 0; b.vy = 0; b.out = false; b.fall = 0; b.cool = 0; b.dashT = 0;
            b.inp = { x: 0, y: 0, d: 0 }; b.dashHeld = false; b.trail = []; b.look = a + Math.PI;
            if (b.p) this.api.status(b.p, 'Round ' + this.round + '  ·  ' + this._score(b));
        });
    }
    _score(b) { return b.wins + (b.wins === 1 ? ' win' : ' wins'); }

    _arena(box) {
        const pw = 236;
        const cx = box.x + (box.w - pw) / 2, cy = box.y + box.h / 2;
        const r0 = Math.min((box.w - pw) / 2, box.h / 2) - 18;
        const k = this.fight < SHRINK_FROM ? 1 : Math.max(SHRINK_TO, 1 - (1 - SHRINK_TO) * Math.min(1, (this.fight - SHRINK_FROM) / SHRINK_FOR));
        return { cx, cy, r0, r: r0 * k };
    }

    input(p, d) {
        const b = this.bodies.find((x) => x.p === p && !x.cpu);
        if (!b || !d) return;
        const x = Number(d.x), y = Number(d.y);
        b.inp = { x: isFinite(x) ? Math.max(-1, Math.min(1, x)) : 0, y: isFinite(y) ? Math.max(-1, Math.min(1, y)) : 0, d: d.d ? 1 : 0 };
    }
    leave(p) { const b = this.bodies.find((x) => x.p === p && !x.cpu); if (b) { b.cpu = true; b.name += ' (CPU)'; } }
    join(pl) { const b = this.bodies.find((x) => x.p === pl.p); if (b && b.cpu) { b.cpu = false; b.name = pl.name; } }

    step(dt) {
        if (!this.box) return;
        this.t += dt;
        const ar = this._arena(this.box);
        if (this.bodies.some((b) => b.x === null)) this.bodies.forEach((b) => { b.x = ar.cx + b.ux * ar.r0; b.y = ar.cy + b.uy * ar.r0; });
        if (this.state === 'count') {
            const left = Math.ceil(ROUND_COUNT - this.t);
            if (left !== this.saidAll && left > 0 && left <= 2) { this.saidAll = left; this.api.sfxAll('tick'); }
            if (this.t >= ROUND_COUNT) { this.state = 'fight'; this.t = 0; this.saidAll = 0; this.api.sfxAll('go'); }
            return;
        }
        if (this.state === 'end' || this.state === 'over') return;
        this.fight += dt;
        const live = this.bodies.filter((b) => !b.out);
        live.forEach((b) => {
            const inp = b.cpu ? this._cpu(b, ar) : b.inp;
            b.vx += inp.x * ACC * dt; b.vy += inp.y * ACC * dt;
            const k = Math.exp(-DRAG * dt);
            b.vx *= k; b.vy *= k;
            if (Math.abs(inp.x) + Math.abs(inp.y) > 0.15) b.look = Math.atan2(inp.y, inp.x);
            // dash: on the press, if cooled down
            b.cool = Math.max(0, b.cool - dt); b.dashT = Math.max(0, b.dashT - dt);
            if (inp.d && !b.dashHeld && b.cool <= 0) {
                let dx = inp.x, dy = inp.y, m = Math.hypot(dx, dy);
                if (m < 0.2) { dx = Math.cos(b.look); dy = Math.sin(b.look); m = 1; }
                b.vx += dx / m * DASH_V; b.vy += dy / m * DASH_V;
                b.cool = DASH_CD; b.dashT = DASH_T;
                if (b.p && !b.cpu) { this.api.send(b.p, { t: 'cool', ms: DASH_CD * 1000 }); this.api.buzz(b.p, 30); this.api.sfx(b.p, 'dash'); }
            }
            b.dashHeld = !!inp.d;
            const v = Math.hypot(b.vx, b.vy), vm = b.dashT > 0 ? VMAX * 2.2 : VMAX;
            if (v > vm) { b.vx *= vm / v; b.vy *= vm / v; }
            b.x += b.vx * dt; b.y += b.vy * dt;
            b.trail.push([b.x, b.y]); if (b.trail.length > 6) b.trail.shift();
        });
        // bumps: an elastic knock, a little livelier than real, a dash hits harder
        for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
            const a = live[i], b = live[j];
            const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
            if (d <= 0 || d >= RAD * 2) continue;
            const nx = dx / d, ny = dy / d, ov = RAD * 2 - d;
            const ma = MASS * (a.dashT > 0 ? 2.5 : 1), mb = MASS * (b.dashT > 0 ? 2.5 : 1);
            a.x -= nx * ov * mb / (ma + mb); a.y -= ny * ov * mb / (ma + mb);
            b.x += nx * ov * ma / (ma + mb); b.y += ny * ov * ma / (ma + mb);
            const rv = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
            if (rv < 0) {
                const e = 1.25, jimp = -(1 + e) * rv / (1 / ma + 1 / mb);
                a.vx -= jimp * nx / ma; a.vy -= jimp * ny / ma; b.vx += jimp * nx / mb; b.vy += jimp * ny / mb;
                const hard = Math.min(120, Math.round(-rv / 6));
                if (hard > 12) [a, b].forEach((x) => { if (x.p && !x.cpu) { this.api.buzz(x.p, hard); this.api.sfx(x.p, hard > 60 ? 'smash' : 'bump'); } });
            }
        }
        // off the edge
        live.forEach((b) => {
            if (Math.hypot(b.x - ar.cx, b.y - ar.cy) > ar.r + RAD * 0.35) { b.out = true; b.fall = 0; if (b.p && !b.cpu) { this.api.buzz(b.p, 250); this.api.sfx(b.p, 'fall'); this.api.status(b.p, 'Out!  ·  ' + this._score(b)); } }
        });
        this.bodies.forEach((b) => { if (b.out) b.fall += dt; });
        const still = this.bodies.filter((b) => !b.out);
        if (still.length <= 1) {
            this.winner = still[0] || null;
            if (this.winner) this.winner.wins++;
            this.bodies.forEach((b) => { if (b.p && !b.cpu) this.api.status(b.p, (b === this.winner ? 'You win the round!' : 'Round to ' + (this.winner ? this.winner.name : 'nobody')) + '  ·  ' + this._score(b)); });
            this.state = this.bodies.some((b) => b.wins >= WINS) ? 'over' : 'end';
            if (this.state === 'end') this.bodies.forEach((b) => { if (b.p && !b.cpu) this.api.sfx(b.p, b === this.winner ? 'win' : 'lose'); });
            this.t = 0;
            if (this.state === 'end') this.api.flash(this.winner ? this.winner.name + ' wins round ' + this.round : 'Nobody wins round ' + this.round, this.winner ? this.winner.color : '#ffd23f', 'Sumo Bumpers · first to ' + WINS);
        }
    }

    _cpu(b, ar) {
        const others = this.bodies.filter((o) => o !== b && !o.out);
        const dc = Math.hypot(b.x - ar.cx, b.y - ar.cy);
        let tx, ty;
        if (dc > ar.r - 70 || !others.length) { tx = ar.cx - b.x; ty = ar.cy - b.y; }
        else {
            let best = null, bd = 1e9;
            others.forEach((o) => { const d = Math.hypot(o.x - b.x, o.y - b.y); if (d < bd) { bd = d; best = o; } });
            tx = best.x - b.x; ty = best.y - b.y;
            const m = Math.hypot(tx, ty) || 1;
            const dash = bd < 140 && b.cool <= 0 && Math.random() < 0.04;
            return { x: tx / m * 0.75, y: ty / m * 0.75, d: dash ? 1 : 0 };
        }
        const m = Math.hypot(tx, ty) || 1;
        return { x: tx / m, y: ty / m, d: 0 };
    }

    phoneMode(p) {
        const b = this.bodies.find((x) => x.p === p && !x.cpu);
        if (!b) return { mode: 'wait', text: 'Bumpers on!', sub: 'You join the next game.' };
        return { mode: 'sumo', text: 'Round ' + this.round + '  ·  ' + this._score(b) };
    }

    over() { return this.state === 'over' && this.t > 3; }
    /** The cluster's scoreboard (cluster_hud.js): the rounds each has won, who is out. */
    board() {
        return { note: 'ROUND ' + this.round + '  ·  FIRST TO ' + WINS,
            rows: this.bodies.map((b) => ({ name: b.name, color: b.color, big: this._score(b).toUpperCase(), small: b.out ? 'Out' : b.cpu ? 'CPU' : '', out: b.out && this.state === 'fight' })) };
    }
    /** between rounds: called by step's caller (arcade.js) */
    tick() { if (this.state === 'end' && this.t > 3) this._newRound(); }

    result() {
        const rows = this.bodies.slice().sort((a, b) => b.wins - a.wins).map((b) => ({ p: b.cpu ? 0 : b.p, name: b.name, color: b.color, score: b.wins + (b.wins === 1 ? ' win' : ' wins') }));
        return { title: rows[0].name + ' wins!', rows, sub: 'Sumo Bumpers · first to ' + WINS, winner: rows[0].p };
    }

    /* ---------- drawing ---------- */
    draw(cv, box) {
        this.box = { x: box.x, y: box.y, w: box.w, h: box.h };
        const ar = this._arena(box);
        const pw = 236, aw = box.w - pw - 10;
        cv.roundRect(box.x, box.y, aw, box.h, 18, '#120a2a');
        // stars of the background, the same every frame
        for (let i = 0; i < 40; i++) { const sx = box.x + ((i * 977) % aw), sy = box.y + ((i * 571) % box.h); cv.circle(sx, sy, (i % 3) + 1, '#ffffff22'); }
        // the platform: where it was (danger) and where it is
        if (ar.r < ar.r0) cv.arc(ar.cx, ar.cy, ar.r, ar.r0, 0, 360, '#ff4d5e22');
        cv.circle(ar.cx, ar.cy, ar.r + 10, '#ff3fa433');
        cv.circle(ar.cx, ar.cy, ar.r, '#241a4e');
        cv.arc(ar.cx, ar.cy, ar.r - 5, ar.r, 0, 360, '#ff3fa4');
        cv.arc(ar.cx, ar.cy, ar.r * 0.62 - 2, ar.r * 0.62, 0, 360, '#ffffff22');
        cv.arc(ar.cx, ar.cy, ar.r * 0.25 - 2, ar.r * 0.25, 0, 360, '#ffffff22');
        if (this.fight > SHRINK_FROM - 2 && this.fight < SHRINK_FROM && Math.floor(this.fight * 4) % 2) cv.arc(ar.cx, ar.cy, ar.r - 10, ar.r, 0, 360, '#ffd23f');
        // the bumpers
        const order = this.bodies.slice().sort((a, b) => (a.out === b.out ? 0 : a.out ? -1 : 1));
        order.forEach((b) => {
            if (b.x === null) return;
            const k = b.out ? Math.max(0, 1 - b.fall / 0.7) : 1;
            if (k <= 0) return;
            const r = RAD * k;
            if (b.dashT > 0) b.trail.forEach((q, i) => cv.circle(q[0], q[1], r * (0.4 + i * 0.08), b.color + '33'));
            if (!b.out) cv.circle(b.x + 4, b.y + 6, r, '#00000066');
            cv.circle(b.x, b.y, r, b.color);
            cv.circle(b.x - r * 0.3, b.y - r * 0.35, r * 0.35, '#ffffff44');
            // eyes, looking where it goes
            const ex = Math.cos(b.look), ey = Math.sin(b.look), px = -ey, py = ex;
            [-1, 1].forEach((s) => {
                const cx = b.x + ex * r * 0.35 + px * s * r * 0.33, cy = b.y + ey * r * 0.35 + py * s * r * 0.33;
                cv.circle(cx, cy, r * 0.22, '#ffffff');
                cv.circle(cx + ex * r * 0.08, cy + ey * r * 0.08, r * 0.11, '#0d0820');
            });
            if (!b.out) A.tag(cv, b.x, b.y - RAD - 16, b.name, b.color);
            if (!b.out && b.cool > 0 && !b.cpu) cv.arc(b.x, b.y, RAD + 4, RAD + 7, 0, 360 * (1 - b.cool / DASH_CD), '#ffffff66');
        });
        this._panel(cv, box);
        const mid = box.x + aw / 2;
        if (this.state === 'count') A.countdown(cv, mid, box.y + box.h / 2, this.t, ROUND_COUNT);
        if (this.state === 'end' || this.state === 'over') A.banner(cv, mid, box.y + box.h / 2, this.winner ? this.winner.name.toUpperCase() + '!' : 'DRAW!', this.winner ? this.winner.color : A.C.yellow, this.state === 'over' ? 'wins the game' : 'takes round ' + this.round);
    }

    _panel(cv, box) {
        const pw = 236, x = box.x + box.w - pw, y = box.y, h = box.h;
        A.panel(cv, x, y, pw, h);
        cv.text('SUMO', x + pw / 2, y + 40, 28, A.C.pink, A.T({ font: 'bold', align: 'center' }));
        cv.text('BUMPERS', x + pw / 2, y + 68, 22, A.C.txt, A.T({ font: 'bold', align: 'center' }));
        cv.text('Round ' + this.round + '  ·  first to ' + WINS, x + pw / 2, y + 98, 17, A.C.dim, A.T({ align: 'center' }));
        this.bodies.forEach((b, i) => {
            const yy = y + 118 + i * 62;
            cv.roundRect(x + 14, yy, pw - 28, 52, 14, b.out ? '#120a24' : '#1a1236');
            cv.circle(x + 40, yy + 26, 13, b.out ? b.color + '55' : b.color);
            cv.text(A.fit(cv, b.name, 100, 20), x + 62, yy + 33, 20, b.out ? A.C.dim : A.C.txt, A.T());
            for (let w = 0; w < WINS; w++) cv.circle(x + pw - 60 + w * 22, yy + 26, 7, w < b.wins ? A.C.yellow : '#3a2a6e');
        });
        if (this.state === 'fight') {
            const left = SHRINK_FROM - this.fight;
            cv.text(left > 0 ? 'Ring shrinks in ' + Math.ceil(left) : 'Ring shrinking!', x + pw / 2, y + h - 86, 18, left > 0 ? A.C.dim : A.C.red, A.T({ align: 'center' }));
        }
    }
}

Sumo.ID = 'sumo';
Sumo.NAME = 'Sumo Bumpers';
Sumo.MIN = 1;
module.exports = Sumo;
