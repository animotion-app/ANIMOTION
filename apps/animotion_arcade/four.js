'use strict';
/**
 * four.js - Four in a Row: two players take turns dropping counters into a 7 x 6 grid on the car's screen; four in a
 * line (across, down or diagonal) wins the game, first to two games wins. Each player taps a column on their phone;
 * anyone else in the room watches. A turn left for 45 s drops in a column at random, so the game never stalls.
 *
 * Game interface: see kart.js. From the phone: drop { c: 0..6 }. Plain Node 8.
 */
const A = require('./art');

const COLS = 7, ROWS = 6, WINS = 2, TURN_S = 45;

class Four {
    constructor(api, players) {
        this.api = api;
        this.pl = players.slice(0, 2).map((p, i) => ({ p: p.p, name: p.name, color: i === 0 ? p.color : (p.color === players[0].color ? A.C.cyan : p.color), wins: 0 }));
        this.watch = players.slice(2).map((p) => p.p);
        this.game = 0; this.first = 0;
        this._newGame();
    }

    _newGame() {
        this.game++;
        this.grid = [];
        for (let c = 0; c < COLS; c++) this.grid.push([]);       // each column bottom-up: player index 0 / 1
        this.turn = this.first; this.first = 1 - this.first;
        this.state = 'play'; this.t = 0; this.line = null; this.drop = null; this.winner = null; this.endT = 0;
        this._all();
    }
    _all() { this.pl.forEach((x) => this.api.mode(x.p)); this.watch.forEach((p) => this.api.mode(p)); }

    phoneMode(p) {
        const i = this.pl.findIndex((x) => x.p === p);
        if (i < 0) return { mode: 'wait', text: 'Four in a Row', sub: this.pl[0].name + ' vs ' + this.pl[1].name + '. You can play the winner next.' };
        if (this.state !== 'play') return { mode: 'wait', text: this.winner ? this.winner.name + ' wins game ' + this.game : 'A draw', sub: this._score() };
        const mine = this.turn === i;
        return { mode: 'four', turn: mine, color: this.pl[i].color, full: this.grid.map((col) => col.length >= ROWS),
            text: mine ? 'Your turn: tap a column' : this.pl[this.turn].name + '\'s turn', sub: this._score() };
    }
    _score() { return this.pl[0].name + ' ' + this.pl[0].wins + ' - ' + this.pl[1].wins + ' ' + this.pl[1].name; }

    input() { /* turns come as "drop" messages */ }
    message(p, m) {
        if (m.t !== 'drop' || this.state !== 'play' || this.drop) return;
        const i = this.pl.findIndex((x) => x.p === p);
        if (i !== this.turn) return;
        this._drop(Number(m.c));
    }
    _drop(c) {
        if (!(c >= 0 && c < COLS) || this.grid[c].length >= ROWS) return;
        const row = this.grid[c].length;
        this.grid[c].push(this.turn);
        this.drop = { c, row, who: this.turn, y: -1, v: 0 };          // y in rows from the top, falling
        this.api.buzz(this.pl[this.turn].p, 25);
        this.api.sfxAll('drop');
    }
    leave() { /* a phone that drops can come back; its turns time out meanwhile (TURN_S) */ }
    join() { this._all(); }

    step(dt) {
        this.t += dt;
        if (this.state === 'play') {
            if (this.drop) {
                const d = this.drop, target = ROWS - 1 - d.row;
                d.v += 40 * dt; d.y += d.v * dt;
                if (d.y >= target) { d.y = target; this._landed(d); }
            } else if (this.t > TURN_S) {
                const free = [];
                for (let c = 0; c < COLS; c++) if (this.grid[c].length < ROWS) free.push(c);
                this._drop(free[Math.floor(Math.random() * free.length)]);
            }
        } else if (this.state === 'end' && this.t > 3.5) this._newGame();
    }
    _landed(d) {
        this.drop = null;
        const line = this._four(d.c, d.row, d.who);
        if (line) { this.line = line; this._won(d.who, line); return; }
        if (this.grid.every((col) => col.length >= ROWS)) { this.state = 'end'; this.t = 0; this.winner = null; this.api.flash('Draw!', '#ffd23f', 'Four in a Row · the board is full'); this.api.sfxAll('over'); this._all(); return; }
        this.turn = 1 - this.turn; this.t = 0;
        this.api.sfx(this.pl[this.turn].p, 'turn');
        this._all();
    }
    _won(i, line) {
        this.winner = this.pl[i]; this.winner.wins++;
        this.api.buzz(this.winner.p, 200);
        this.state = this.winner.wins >= WINS ? 'over' : 'end'; this.t = 0; this.line = line;
        if (this.state === 'end') this.pl.forEach((x) => this.api.sfx(x.p, x === this.winner ? 'win' : 'lose'));
        if (this.state === 'end') this.api.flash(this.winner.name + ' wins game ' + this.game, this.winner.color, 'Four in a Row · ' + this._score());
        this._all();
    }
    _at(c, r) { return c >= 0 && c < COLS && r >= 0 && r < ROWS && this.grid[c].length > r ? this.grid[c][r] : -1; }
    _four(c, r, who) {
        const dirs = [[1, 0], [0, 1], [1, 1], [1, -1]];
        for (const [dc, dr] of dirs) {
            const cells = [[c, r]];
            for (let k = 1; k < 4 && this._at(c + dc * k, r + dr * k) === who; k++) cells.push([c + dc * k, r + dr * k]);
            for (let k = 1; k < 4 && this._at(c - dc * k, r - dr * k) === who; k++) cells.unshift([c - dc * k, r - dr * k]);
            if (cells.length >= 4) return cells;
        }
        return null;
    }

    over() { return this.state === 'over' && this.t > 3; }
    /** The cluster's scoreboard (cluster_hud.js): the games each has won, whose turn. */
    board() {
        return { note: 'GAME ' + this.game + '  ·  FIRST TO ' + WINS,
            rows: this.pl.map((x, i) => { const on = this.state === 'play' && this.turn === i;
                return { name: x.name, color: x.color, big: x.wins + (x.wins === 1 ? ' WIN' : ' WINS'), small: on ? 'To play' : '', on }; }) };
    }

    result() {
        const rows = this.pl.slice().sort((a, b) => b.wins - a.wins).map((x) => ({ p: x.p, name: x.name, color: x.color, score: x.wins + (x.wins === 1 ? ' win' : ' wins') }));
        return { title: rows[0].name + ' wins!', rows, sub: 'Four in a Row · first to ' + WINS, winner: rows[0].p };
    }

    /* ---------- drawing ---------- */
    draw(cv, box) {
        const pw = 236, aw = box.w - pw - 10;
        cv.roundRect(box.x, box.y, aw, box.h, 18, '#120a2a');
        const cell = Math.min((aw - 60) / COLS, (box.h - 40) / ROWS), bw = cell * COLS, bh = cell * ROWS;
        const bx = box.x + (aw - bw) / 2, by = box.y + (box.h - bh) / 2 + 8, r = cell * 0.38;
        const cx = (c) => bx + cell * (c + 0.5), cy = (rowFromTop) => by + cell * (rowFromTop + 0.5);
        // the counters (behind the board's face) and the one falling
        for (let c = 0; c < COLS; c++) this.grid[c].forEach((who, row) => {
            if (this.drop && this.drop.c === c && this.drop.row === row) return;
            cv.circle(cx(c), cy(ROWS - 1 - row), r, this.pl[who].color);
            cv.circle(cx(c) - r * 0.25, cy(ROWS - 1 - row) - r * 0.3, r * 0.35, '#ffffff33');
        });
        if (this.drop) cv.circle(cx(this.drop.c), cy(this.drop.y), r, this.pl[this.drop.who].color);
        // the board: a neon frame with its holes outlined
        cv.strokeRoundRect(bx - 12, by - 12, bw + 24, bh + 24, 22, 4, A.C.cyan);
        for (let c = 0; c < COLS; c++) for (let q = 0; q < ROWS; q++) cv.arc(cx(c), cy(q), r, r + 4, 0, 360, '#3a2a6e');
        if (this.line) this.line.forEach(([c, row]) => cv.arc(cx(c), cy(ROWS - 1 - row), r - 4, r + 2, 0, 360, '#ffffff'));
        this._panel(cv, box);
        const mid = box.x + aw / 2;
        if (this.state === 'end' || this.state === 'over') A.banner(cv, mid, box.y + box.h / 2, this.winner ? this.winner.name.toUpperCase() + '!' : 'DRAW!', this.winner ? this.winner.color : A.C.yellow, this.state === 'over' ? 'wins the match' : this.winner ? 'wins game ' + this.game : 'the board is full');
    }
    _panel(cv, box) {
        const pw = 236, x = box.x + box.w - pw, y = box.y, h = box.h;
        A.panel(cv, x, y, pw, h);
        cv.text('FOUR', x + pw / 2, y + 40, 28, A.C.cyan, A.T({ font: 'bold', align: 'center' }));
        cv.text('IN A ROW', x + pw / 2, y + 68, 22, A.C.txt, A.T({ font: 'bold', align: 'center' }));
        cv.text('Game ' + this.game + '  ·  first to ' + WINS, x + pw / 2, y + 98, 17, A.C.dim, A.T({ align: 'center' }));
        this.pl.forEach((pp, i) => {
            const yy = y + 118 + i * 62, on = this.state === 'play' && this.turn === i;
            cv.roundRect(x + 14, yy, pw - 28, 52, 14, on ? '#2a1a58' : '#1a1236');
            if (on) cv.strokeRoundRect(x + 14, yy, pw - 28, 52, 14, 2, pp.color);
            cv.circle(x + 40, yy + 26, 13, pp.color);
            cv.text(A.fit(cv, pp.name, 100, 20), x + 62, yy + 33, 20, A.C.txt, A.T());
            for (let w = 0; w < WINS; w++) cv.circle(x + pw - 60 + w * 22, yy + 26, 7, w < pp.wins ? A.C.yellow : '#3a2a6e');
        });
        if (this.state === 'play') {
            const left = Math.max(0, Math.ceil(TURN_S - this.t));
            cv.text(this.pl[this.turn].name + ' to play', x + pw / 2, y + 268, 18, this.pl[this.turn].color, A.T({ align: 'center' }));
            if (!this.drop && left <= 15) cv.text(left + ' s', x + pw / 2, y + 296, 18, A.C.red, A.T({ align: 'center' }));
        }
    }
}

Four.ID = 'four';
Four.NAME = 'Four in a Row';
Four.MIN = 2;
module.exports = Four;
