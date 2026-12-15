'use strict';
/**
 * tank.js - Tank Duel: two tanks on rolling hills take turns firing shells at each other. Each player sets the barrel's
 * angle and the shot's power on their phone and presses FIRE; the shell flies on the car's screen under gravity and
 * the wind, which changes every turn (an arrow and a number show it). A shell that lands near a tank is a hit; every
 * shell digs a crater, and a tank on the edge of one slides down into it. Three hits destroy a tank and win.
 * A turn left for 40 s fires with whatever is set. Anyone else in the room watches.
 *
 * Game interface: see kart.js. From the phone: in { a: angle 0..180 (0 = right), p: power 0..1 } while aiming,
 * fire { a, p }. Plain Node 8.
 */
const A = require('./art');

const HITS = 3, TURN_S = 40, STEP_X = 4;
const GRAV = 380, VMIN = 180, VMAX = 760, WIND_MAX = 70;       // px/s², px/s, px/s² of wind at its strongest
const BLAST = 34, HIT_R = 36;

class Tank {
    constructor(api, players) {
        this.api = api;
        this.pl = players.slice(0, 2).map((p, i) => ({ p: p.p, name: p.name, color: i === 0 ? p.color : (p.color === players[0].color ? A.C.cyan : p.color),
            hits: 0, a: i === 0 ? 45 : 135, pw: 0.6 }));
        this.watch = players.slice(2).map((p) => p.p);
        this.box = null; this.ground = null; this.gver = 0; this.layerL = null; this.layerVer = -1;
        this.turn = Math.random() < 0.5 ? 0 : 1;
        this.state = 'aim'; this.t = 0; this.shell = null; this.boom = null; this.wind = 0; this.trail = [];
        this._wind();
    }

    _wind() { this.wind = Math.round((Math.random() * 2 - 1) * WIND_MAX); }
    _all() { this.pl.forEach((x) => this.api.mode(x.p)); this.watch.forEach((p) => this.api.mode(p)); }

    /** The hills, the first time the play area is known. */
    _place(box) {
        if (this.box) return;
        const pw = 236, aw = box.w - pw - 10;
        this.box = { x: box.x, y: box.y, w: aw, h: box.h };
        const n = Math.ceil(aw / STEP_X) + 1, base = box.h * 0.62;
        const f = [Math.random() * 6, Math.random() * 6, Math.random() * 6];
        this.ground = [];
        for (let i = 0; i < n; i++) {
            const u = i / (n - 1);
            const h = base + Math.sin(u * 5.1 + f[0]) * box.h * 0.09 + Math.sin(u * 11.3 + f[1]) * box.h * 0.04 + Math.sin(u * 2.2 + f[2]) * box.h * 0.07
                - Math.sin(u * Math.PI) * box.h * 0.12;                 // a hill in the middle between the tanks
            this.ground.push(Math.max(box.h * 0.3, Math.min(box.h - 40, h)));
        }
        this.pl.forEach((x, i) => { x.gx = Math.round((i === 0 ? 0.1 : 0.9) * aw); });
        // flatten a little pad under each tank
        this.pl.forEach((x) => { const k = Math.round(x.gx / STEP_X), h = this.ground[k]; for (let j = k - 6; j <= k + 6; j++) if (this.ground[j] !== undefined) this.ground[j] = h; });
        this.gver++;
        this._all();
    }
    _h(x) {
        const g = this.ground, i = Math.max(0, Math.min(g.length - 1.001, x / STEP_X)), k = Math.floor(i), f = i - k;
        return g[k] * (1 - f) + g[k + 1] * f;
    }
    _tankY(x) { return this._h(x.gx); }

    phoneMode(p) {
        const i = this.pl.findIndex((x) => x.p === p);
        if (i < 0) return { mode: 'wait', text: 'Tank Duel', sub: this.pl[0].name + ' vs ' + this.pl[1].name + '. You can play the winner next.' };
        if (this.state === 'over') return { mode: 'wait', text: this.winner.name + ' wins!', sub: this._score() };
        const me = this.pl[i], mine = this.turn === i && this.state === 'aim';
        return { mode: 'tank', turn: mine, color: me.color, a: me.a, p: me.pw, wind: this.wind, left: i === 0,
            text: mine ? 'Your shot' : this.state === 'aim' ? this.pl[this.turn].name + ' is aiming' : 'Shell in the air…', sub: this._score() };
    }
    _score() { return this.pl[0].name + ' ' + (HITS - this.pl[1].hits) + ' hp  ·  ' + this.pl[1].name + ' ' + (HITS - this.pl[0].hits) + ' hp'; }

    input(p, d) {
        const i = this.pl.findIndex((x) => x.p === p);
        if (i !== this.turn || this.state !== 'aim' || !d) return;
        const a = Number(d.a), pw = Number(d.p);
        if (isFinite(a)) this.pl[i].a = Math.max(0, Math.min(180, a));
        if (isFinite(pw)) this.pl[i].pw = Math.max(0, Math.min(1, pw));
    }
    message(p, m) {
        if (m.t !== 'fire') return;
        const i = this.pl.findIndex((x) => x.p === p);
        if (i !== this.turn || this.state !== 'aim' || !this.box) return;
        this.input(p, m);
        this._fire();
    }
    _fire() {
        const me = this.pl[this.turn], rad = me.a * Math.PI / 180, v = VMIN + (VMAX - VMIN) * me.pw;
        const tx = me.gx, ty = this._tankY(me) - 16;
        this.shell = { x: tx + Math.cos(rad) * 26, y: ty - Math.sin(rad) * 26, vx: Math.cos(rad) * v, vy: -Math.sin(rad) * v, t: 0 };
        this.trail = [];
        this.state = 'fly'; this.t = 0;
        this.api.buzz(me.p, 60);
        this.api.sfxAll('fire');
        this._all();
    }
    leave() { /* its turns time out meanwhile (TURN_S) */ }
    join() { this._all(); }

    step(dt) {
        if (!this.box) return;
        this.t += dt;
        if (this.boom) { this.boom.t += dt; if (this.boom.t > 0.7) this.boom = null; }
        // tanks slide down into a crater
        this.pl.forEach((x) => { if (x.fallV === undefined) x.fallV = 0; });
        if (this.state === 'aim' && this.t > TURN_S) this._fire();
        else if (this.state === 'fly') {
            const s = this.shell;
            for (let k = 0; k < 4 && this.state === 'fly'; k++) {           // small steps: no shell through a thin hill
                const h = dt / 4;
                s.vx += this.wind * h; s.vy += GRAV * h;
                s.x += s.vx * h; s.y += s.vy * h; s.t += h;
                if (s.x < -200 || s.x > this.box.w + 200 || s.y > this.box.h + 50) { this._land(null); break; }
                if (s.x >= 0 && s.x <= this.box.w && s.y >= this._h(s.x)) { this._land([s.x, s.y]); break; }
                // straight into a tank
                for (let i = 0; i < 2; i++) { const x = this.pl[i]; if (s.t > 0.15 && Math.hypot(s.x - x.gx, s.y - (this._tankY(x) - 10)) < 18) { this._land([s.x, s.y]); break; } }
            }
            if (this.state === 'fly' && Math.floor(s.t * 30) !== this.trail.length) this.trail.push([s.x, s.y]);
        } else if (this.state === 'hit' && this.t > 1.6) {
            if (this.pl.some((x) => x.hits >= HITS)) { this.state = 'over'; this.t = 0; this._all(); return; }
            this.turn = 1 - this.turn; this._wind();
            this.state = 'aim'; this.t = 0;
            this._all();
        }
    }
    _land(at) {
        this.shell = null;
        let hit = null;
        if (at) {
            const [x, y] = at;
            this.boom = { x, y, t: 0 };
            // the crater
            for (let i = 0; i < this.ground.length; i++) {
                const gx = i * STEP_X, d = Math.abs(gx - x);
                if (d < BLAST) { const deep = y + Math.sqrt(BLAST * BLAST - d * d); if (deep > this.ground[i]) this.ground[i] = Math.min(this.box.h - 8, deep); }
            }
            this.gver++;
            this.pl.forEach((tk, i) => {
                if (Math.hypot(tk.gx - x, (this._tankY(tk) - 10) - y) < HIT_R) {
                    // the shooter's own tank can be hit too
                    this.pl[1 - i].hits++; hit = tk;
                    this.api.buzz(tk.p, 300);
                    this.api.sfx(tk.p, 'boom');
                }
            });
        }
        this.lastHit = hit;
        this.pl.forEach((tk) => { if (tk !== hit) this.api.sfx(tk.p, hit ? 'hit' : 'thud'); });
        this.winner = this.pl.find((x) => x.hits >= HITS) || null;
        if (hit && !this.winner) { const by = this.pl[1 - this.pl.indexOf(hit)]; this.api.flash('Hit!', by.color, hit.name + ': ' + (HITS - by.hits) + ' hp left'); }
        this.state = 'hit'; this.t = 0;
    }

    over() { return this.state === 'over' && this.t > 3; }
    /** The cluster's scoreboard (cluster_hud.js): each tank's hit points, whose shot. */
    board() {
        return { note: 'FIRST TO ' + HITS + ' HITS',
            rows: this.pl.map((x, i) => { const on = this.state === 'aim' && this.turn === i;
                return { name: x.name, color: x.color, big: (HITS - this.pl[1 - i].hits) + ' HP', small: on ? 'Aiming' : '', on }; }) };
    }

    result() {
        const rows = this.pl.slice().sort((a, b) => b.hits - a.hits).map((x) => ({ p: x.p, name: x.name, color: x.color, score: x.hits + (x.hits === 1 ? ' hit' : ' hits') }));
        return { title: rows[0].name + ' wins!', rows, sub: 'Tank Duel · first to ' + HITS + ' hits', winner: rows[0].p };
    }

    /* ---------- drawing ---------- */
    draw(cv, box) {
        this._place(box);
        const b = this.box, ox = b.x, oy = b.y;
        // sky and hills: one cached picture, made again after a crater
        if (this.layerVer !== this.gver) {
            const g = this.ground.slice(), w = b.w, h = b.h;
            this.layerL = this.api.layer(w, h, (c) => {
                c.roundRect(0, 0, w, h, 18, '#1c1140');
                c.gradientRect(0, 0, w, h * 0.7, [[0, '#2a1258'], [1, '#120a2a']]);
                for (let i = 0; i < 30; i++) c.circle((i * 337) % w, (i * 157) % (h * 0.5), (i % 3) + 1, '#ffffff33');
                c.circle(w * 0.78, h * 0.18, 34, '#ffd23f22'); c.circle(w * 0.78, h * 0.18, 22, '#ffd23f88');
                const pts = g.map((y, i) => [i * STEP_X, y]);
                c.fillUnder(pts, h, '#3b1d6e');
                c.fillUnder(pts.map((p) => [p[0], p[1] + 10]), h, '#2a1450');
                c.polyline(pts, 3, '#ff3fa4');
            }, this.layerL);
            this.layerVer = this.gver;
        }
        cv.blit(this.layerL, ox, oy);
        // the tanks
        this.pl.forEach((tk, i) => {
            const x = ox + tk.gx, y = oy + this._tankY(tk), dead = tk.hits >= HITS && false;
            const lost = this.pl[1 - i].hits >= HITS;
            const col = lost ? '#55507a' : tk.color, rad = tk.a * Math.PI / 180;
            cv.line(x, y - 16, x + Math.cos(rad) * 28, y - 16 - Math.sin(rad) * 28, 6, lost ? '#55507a' : '#f4efff');
            cv.circle(x, y - 16, 11, col);
            cv.roundRect(x - 22, y - 14, 44, 14, 6, col);
            cv.roundRect(x - 24, y - 4, 48, 8, 4, '#1a1236');
            for (let w = -18; w <= 18; w += 9) cv.circle(x + w, y, 3, '#3a2a6e');
            if (dead) return;
            // health pips over the tank
            for (let k = 0; k < HITS; k++) cv.circle(x - 14 + k * 14, y - 46, 5, k < HITS - this.pl[1 - i].hits ? A.C.green : '#3a2a6e');
            A.tag(cv, x, y - 64, tk.name, tk.color);
        });
        // the shell and its trail
        this.trail.forEach((q, k) => cv.circle(ox + q[0], oy + q[1], 2, '#ffffff' + (k % 2 ? '55' : '99')));
        if (this.shell) {
            const s = this.shell;
            if (s.y >= 0) { cv.circle(ox + s.x, oy + s.y, 6, '#ffd23f'); cv.circle(ox + s.x, oy + s.y, 3, '#ffffff'); }
            else if (s.x >= 0 && s.x <= b.w) {
                // above the screen: a marker on the top edge, smaller the higher it is
                const k = Math.max(0.4, 1 - (-s.y) / 600), mx = ox + s.x, my = oy + 6;
                cv.quad([[mx - 9 * k, my + 14 * k], [mx, my], [mx, my], [mx + 9 * k, my + 14 * k]], '#ffd23f');
            }
        }
        if (this.boom) {
            const k = this.boom.t / 0.7;
            cv.circle(ox + this.boom.x, oy + this.boom.y, BLAST * (0.5 + k), '#ff7a1a' + (k < 0.5 ? 'cc' : '66'));
            cv.circle(ox + this.boom.x, oy + this.boom.y, BLAST * 0.6 * (1 - k), '#ffd23f');
        }
        // the wind
        const wx = ox + b.w / 2, wy = oy + 30, len = Math.abs(this.wind) / WIND_MAX * 90, dir = this.wind >= 0 ? 1 : -1;
        cv.roundRect(wx - 110, wy - 20, 220, 40, 20, '#0d0820cc');
        cv.text('WIND', wx - 92, wy + 6, 16, A.C.dim, A.T({ font: 'bold' }));
        if (len > 2) {
            cv.line(wx - dir * len / 2 + 20, wy, wx + dir * len / 2 + 20, wy, 4, A.C.cyan);
            cv.quad([[wx + dir * len / 2 + 20, wy - 8], [wx + dir * (len / 2 + 12) + 20, wy], [wx + dir * (len / 2 + 12) + 20, wy], [wx + dir * len / 2 + 20, wy + 8]], A.C.cyan);
        } else cv.text('calm', wx + 20, wy + 6, 16, A.C.cyan, A.T({ align: 'center' }));
        this._panel(cv, box);
        if (this.state === 'hit' && this.lastHit) A.banner(cv, ox + b.w / 2, oy + b.h / 2 - 40, 'HIT!', this.lastHit.color === this.pl[this.turn].color && this.lastHit === this.pl[this.turn] ? A.C.red : A.C.yellow, this.lastHit.name + ' takes a hit');
        if (this.state === 'over') A.banner(cv, ox + b.w / 2, oy + b.h / 2 - 40, this.winner.name.toUpperCase() + '!', this.winner.color, 'destroys the other tank');
    }
    _panel(cv, box) {
        const pw = 236, x = box.x + box.w - pw, y = box.y, h = box.h;
        A.panel(cv, x, y, pw, h);
        cv.text('TANK', x + pw / 2, y + 40, 28, A.C.yellow, A.T({ font: 'bold', align: 'center' }));
        cv.text('DUEL', x + pw / 2, y + 68, 22, A.C.txt, A.T({ font: 'bold', align: 'center' }));
        cv.text('first to ' + HITS + ' hits', x + pw / 2, y + 98, 17, A.C.dim, A.T({ align: 'center' }));
        this.pl.forEach((tk, i) => {
            const yy = y + 118 + i * 62, on = this.state === 'aim' && this.turn === i;
            cv.roundRect(x + 14, yy, pw - 28, 52, 14, on ? '#2a1a58' : '#1a1236');
            if (on) cv.strokeRoundRect(x + 14, yy, pw - 28, 52, 14, 2, tk.color);
            cv.circle(x + 40, yy + 26, 13, tk.color);
            cv.text(A.fit(cv, tk.name, 90, 20), x + 62, yy + 33, 20, A.C.txt, A.T());
            for (let k = 0; k < HITS; k++) cv.circle(x + pw - 74 + k * 20, yy + 26, 6, k < tk.hits ? A.C.yellow : '#3a2a6e');
        });
        if (this.state === 'aim') {
            const me = this.pl[this.turn], left = Math.max(0, Math.ceil(TURN_S - this.t));
            cv.text(me.name + ' aiming', x + pw / 2, y + 268, 18, me.color, A.T({ align: 'center' }));
            cv.text('Angle ' + Math.round(me.a <= 90 ? me.a : 180 - me.a) + '°   Power ' + Math.round(me.pw * 100), x + pw / 2, y + 296, 17, A.C.txt, A.T({ align: 'center' }));
            if (left <= 15) cv.text(left + ' s', x + pw / 2, y + 324, 18, A.C.red, A.T({ align: 'center' }));
        }
    }
}

Tank.ID = 'tank';
Tank.NAME = 'Tank Duel';
Tank.MIN = 2;
module.exports = Tank;
