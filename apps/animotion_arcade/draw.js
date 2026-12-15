'use strict';
/**
 * draw.js - Draw & Guess: one player draws a secret word on their phone, it appears on the car's screen as they draw,
 * and the others type guesses on theirs. A right guess scores more the sooner it comes, and the artist scores for
 * every player who gets it. Everyone draws once (twice with two players). Needs two phones.
 *
 * Game interface: see kart.js. From the artist's phone: stroke { id, c, w, at, pts } (points 0..1000 across, 0..750
 * down, "at": the stroke's point count before these), undo, clear. From the others: guess { text }. Plain Node 8.
 */
const A = require('./art');
const WORDS = require('./words');

const INTRO = 3, REVEAL = 5;
const MAX_STROKE_PTS = 3000, MAX_ROUND_PTS = 12000;
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z]/g, '');
function close(a, b) {
    // one letter wrong, missing or extra
    if (Math.abs(a.length - b.length) > 1 || b.length < 4) return false;
    let i = 0, j = 0, edits = 0;
    while (i < a.length && j < b.length) {
        if (a[i] === b[j]) { i++; j++; continue; }
        if (++edits > 1) return false;
        if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
    }
    return edits + (a.length - i) + (b.length - j) <= 1;
}

class Draw {
    constructor(api, players) {
        this.api = api;
        this.secs = Number(api.setting('drawSecs')) || 80;
        this.people = {};
        players.forEach((pl) => { this.people[pl.p] = { p: pl.p, name: pl.name, color: pl.color, score: 0 }; });
        const order = players.map((pl) => pl.p);
        this.queue = order.length <= 2 ? order.concat(order) : order.slice();
        this.used = {};
        this.round = 0; this.feed = []; this.state = 'intro';
        this._next();
    }

    _pickWord() {
        const free = WORDS.filter((w) => !this.used[w]);
        const w = (free.length ? free : WORDS)[Math.floor(Math.random() * (free.length || WORDS.length))];
        this.used[w] = true;
        return w;
    }

    _next() {
        // the next artist still here
        while (this.queue.length && !this.people[this.queue[0]]) this.queue.shift();
        if (!this.queue.length) { this.state = 'over'; this.t = 0; this._toAll(); return; }
        this.drawer = this.queue.shift();
        this.round++;
        this.word = this._pickWord(); this.key = norm(this.word);
        this.revealed = {};
        this.strokes = []; this.byId = {}; this.pts = 0; this.ver = 0; this.built = null; this.builtAt = -1;
        this.dispose();
        this.got = {}; this.gotN = 0;
        this.state = 'intro'; this.t = 0; this.lastTimer = null;
        this.feed = [];
        this._toAll();
    }

    hint() {
        // the word's shape: a line per letter, the letters given away so far, spaces kept
        return this.word.split('').map((ch, i) => (ch === ' ' ? ' ' : this.revealed[i] ? ch.toUpperCase() : '_')).join(' ');
    }
    _reveal() {
        const idx = [];
        this.word.split('').forEach((ch, i) => { if (ch !== ' ' && !this.revealed[i]) idx.push(i); });
        if (idx.length > 2) { this.revealed[idx[Math.floor(Math.random() * idx.length)]] = true; this._toGuessers(); }
    }

    phoneMode(p) {
        if (this.state === 'over') return { mode: 'wait', text: 'Game over', sub: '' };
        if (!this.people[p]) return { mode: 'wait', text: 'Draw & Guess is on', sub: 'You join in a moment.' };
        if (this.state === 'reveal') return { mode: 'wait', text: 'The word was ' + this.word.toUpperCase(), sub: this._scoreLine() };
        const by = this.people[this.drawer] ? this.people[this.drawer].name : '';
        if (p === this.drawer) return { mode: 'draw', word: this.word.toUpperCase(), round: this.round };
        if (this.got[p]) return { mode: 'guess', hint: this.word.toUpperCase(), drawer: by, round: this.round, done: 'You got it!' };
        return { mode: 'guess', hint: this.hint(), drawer: by, round: this.round };
    }
    _toAll() { Object.keys(this.people).forEach((p) => this.api.mode(Number(p))); }
    _toGuessers() { Object.keys(this.people).forEach((p) => { p = Number(p); if (p !== this.drawer && !this.got[p]) this.api.mode(p); }); }
    _scoreLine() { return this._ranked().map((x) => x.name + ' ' + x.score).join('   '); }
    _ranked() { return Object.keys(this.people).map((p) => this.people[p]).sort((a, b) => b.score - a.score); }

    join(pl) {
        if (!this.people[pl.p]) { this.people[pl.p] = { p: pl.p, name: pl.name, color: pl.color, score: 0 }; this.queue.push(pl.p); }
        else this.people[pl.p].name = pl.name;
    }
    leave(p) {
        // a player gone for good keeps their score on the board; the round ends if the artist left
        if (p === this.drawer && (this.state === 'draw' || this.state === 'intro')) { this.state = 'reveal'; this.t = 0; this.feed.push({ text: 'The artist left', color: A.C.dim }); this._toAll(); return; }
        // the last guesser who hadn't got it left: the round is done
        if (this.state === 'draw' && this.gotN && this._allGot()) { this.state = 'reveal'; this.t = 0; this._toAll(); }
    }
    input() { /* no controller in this game */ }

    message(p, m) {
        if (m.t === 'guess') return this._guess(p, m.text);
        if (p !== this.drawer || (this.state !== 'draw' && this.state !== 'intro')) return;
        if (m.t === 'clear') { this.strokes = []; this.byId = {}; this.pts = 0; this.ver++; this.built = null; return; }
        if (m.t === 'undo') { const s = this.strokes.pop(); if (s) { delete this.byId[s.id]; this.pts -= s.pts.length / 2; this.ver++; this.built = null; } return; }
        if (m.t !== 'stroke' || !Array.isArray(m.pts)) return;
        let s = this.byId[m.id];
        if (!s) {
            if (typeof m.id !== 'number' || !COLOR_RE.test(String(m.c))) return;
            s = { id: m.id, c: m.c, w: Math.max(2, Math.min(40, Number(m.w) || 6)), pts: [] };
            this.byId[m.id] = s; this.strokes.push(s);
        }
        const at = Number(m.at) || 0;
        if (at * 2 !== s.pts.length) return;                 // a piece out of order: drop it (the next one fits again)
        for (let i = 0; i + 1 < m.pts.length; i += 2) {
            if (s.pts.length / 2 >= MAX_STROKE_PTS || this.pts >= MAX_ROUND_PTS) break;
            const x = Number(m.pts[i]), y = Number(m.pts[i + 1]);
            if (!isFinite(x) || !isFinite(y)) continue;
            s.pts.push(Math.max(0, Math.min(1000, x)), Math.max(0, Math.min(750, y)));
            this.pts++;
        }
        this.ver++;
    }

    /** Every guesser still here has it (a player who has gone away doesn't hold the round up). */
    _allGot() {
        const g = Object.keys(this.people).map(Number).filter((q) => q !== this.drawer && this.api.online(q));
        return g.length > 0 && g.every((q) => this.got[q]);
    }
    _guess(p, text) {
        if (this.state !== 'draw' || p === this.drawer || this.got[p] || !this.people[p]) return;
        const g = norm(text).slice(0, 30), who = this.people[p];
        if (!g) return;
        if (g === this.key || g === this.key + 's' || g + 's' === this.key) {
            const left = Math.max(0, this.secs - this.t);
            const pts = 50 + Math.round(50 * left / this.secs) + (this.gotN === 0 ? 20 : 0);
            who.score += pts; this.gotN++; this.got[p] = true;
            if (this.gotN === 1) this.api.flash(who.name + ' got it!', who.color, 'Draw & Guess · round ' + this.round + '  ·  +' + pts);
            if (this.people[this.drawer]) this.people[this.drawer].score += 20;
            this.feed.push({ text: who.name + ' got it!  +' + pts, color: A.C.green });
            this.api.send(p, { t: 'guessed', text: this.word.toUpperCase() + '  +' + pts, ok: true });
            this.api.buzz(p, 120);
            this.api.sfx(p, 'correct');
            if (this.people[this.drawer]) this.api.sfx(this.drawer, 'ding');
            this.api.mode(p);
            if (this._allGot()) { this.state = 'reveal'; this.t = 0; this._toAll(); }
            return;
        }
        const near = close(g, this.key);
        this.feed.push({ text: who.name + ': ' + String(text).slice(0, 24), color: A.C.txt });
        this.api.send(p, { t: 'guessed', text: String(text).slice(0, 24) + (near ? '  (so close!)' : ''), close: near });
    }

    step(dt) {
        this.t += dt;
        if (this.feed.length > 7) this.feed.splice(0, this.feed.length - 7);
        if (this.state === 'intro' && this.t >= INTRO) { this.state = 'draw'; this.t = 0; }
        else if (this.state === 'draw') {
            const left = Math.ceil(this.secs - this.t);
            if (left !== this.lastTimer && (left % 5 === 0 || left <= 10)) { this.lastTimer = left; this.api.send(0, { t: 'timer', s: left }); }
            if (this.word.replace(/ /g, '').length >= 4 && ((this.t > this.secs * 0.45 && Object.keys(this.revealed).length < 1) || (this.t > this.secs * 0.7 && Object.keys(this.revealed).length < 2))) this._reveal();
            if (this.t >= this.secs) { this.state = 'reveal'; this.t = 0; this._toAll(); }
        } else if (this.state === 'reveal' && this.t >= REVEAL) this._next();
    }
    tick() { /* rounds move on in step() */ }
    /** The game is over or quit: its cached drawing goes. */
    dispose() { if (this.lastL) { this.api.layer(0, 0, null, this.lastL); this.lastL = null; } }
    over() { return this.state === 'over'; }

    /** The cluster's scoreboard (cluster_hud.js): the points, who draws, who has guessed. */
    board() {
        return { note: 'ROUND ' + this.round,
            rows: this._ranked().map((x) => ({ name: x.name, color: x.color, big: x.score + ' PTS', small: x.p === this.drawer && this.state !== 'over' ? 'Drawing' : this.got[x.p] ? 'Got it' : '', on: x.p === this.drawer })) };
    }

    result() {
        const rows = this._ranked().map((x) => ({ p: x.p, name: x.name, color: x.color, score: x.score + ' pts' }));
        return { title: rows.length ? rows[0].name + ' wins!' : 'Game over', rows, sub: 'Draw & Guess · ' + this.round + ' rounds', winner: rows.length ? rows[0].p : 0 };
    }

    /* ---------- drawing ---------- */
    draw(cv, box) {
        const pw = 520, cw = Math.min(box.w - pw - 20, Math.round((box.h - 20) * 4 / 3)), ch = Math.round(cw * 3 / 4);
        const x0 = box.x + 6, y0 = box.y + Math.round((box.h - ch) / 2);
        cv.roundRect(x0 - 6, y0 - 6, cw + 12, ch + 12, 16, A.C.line);
        cv.roundRect(x0, y0, cw, ch, 12, '#ffffff');
        this._paint(cv, x0, y0, cw, ch);
        const by = this.people[this.drawer];
        if (this.state === 'intro') A.banner(cv, x0 + cw / 2, y0 + ch / 2, by ? by.name + ' draws' : 'Next round', by ? by.color : A.C.pink, 'Round ' + this.round + '  ·  guess on your phone');
        if (this.state === 'reveal') A.banner(cv, x0 + cw / 2, y0 + ch / 2, this.word.toUpperCase(), A.C.yellow, 'was the word');
        this._panel(cv, x0 + cw + 18, box.y, box.x + box.w - (x0 + cw + 18), box.h, by);
    }

    _paint(cv, x0, y0, cw, ch) {
        const k = cw / 1000;
        // the finished part as a cached picture, rebuilt at most about three times a second while drawing
        const now = this.t;
        if (this.ver && (this.built === null || (this.built.ver !== this.ver && now - this.builtAt > 0.3))) {
            const counts = this.strokes.map((s) => s.pts.length), ver = this.ver, list = this.strokes.slice();
            const L = this.api.layer(cw, ch, (c) => list.forEach((s, i) => this._stroke(c, s, 0, counts[i], k, 0, 0)), this.lastL);
            this.lastL = L;
            this.built = { ver, counts, n: list.length, L, cw }; this.builtAt = now;
        }
        cv.clip(x0, y0, cw, ch);
        if (this.built && this.built.cw === cw) {
            cv.blit(this.built.L, x0, y0);
            // what came since
            this.strokes.forEach((s, i) => { const from = i < this.built.n ? Math.max(0, this.built.counts[i] - 2) : 0; if (from < s.pts.length) this._stroke(cv, s, from, s.pts.length, k, x0, y0); });
        } else this.strokes.forEach((s) => this._stroke(cv, s, 0, s.pts.length, k, x0, y0));
        cv.noclip();
    }
    _stroke(c, s, from, to, k, ox, oy) {
        const p = s.pts, w = Math.max(1.5, s.w * k), round = w >= 4;
        if (to - from === 2 || p.length === 2) { if (from === 0) c.circle(ox + p[0] * k, oy + p[1] * k, w / 2, s.c); return; }
        for (let i = from + 2; i < to; i += 2) {
            const ax = ox + p[i - 2] * k, ay = oy + p[i - 1] * k, bx = ox + p[i] * k, by = oy + p[i + 1] * k;
            c.line(ax, ay, bx, by, w, s.c);
            if (round) c.circle(bx, by, w / 2, s.c);
        }
        if (round && from === 0) c.circle(ox + p[0] * k, oy + p[1] * k, w / 2, s.c);
    }

    _panel(cv, x, y, w, h, by) {
        A.panel(cv, x, y, w, h);
        cv.text('DRAW & GUESS', x + 24, y + 40, 26, A.C.cyan, A.T({ font: 'bold' }));
        cv.text('Round ' + this.round, x + w - 24, y + 40, 20, A.C.dim, A.T({ align: 'right' }));
        // the word as it stands: lines and letters
        const word = this.state === 'reveal' || this.state === 'over' ? this.word.toUpperCase().split('').join(' ') : this.hint();
        const ws = Math.min(40, (w - 40) / Math.max(6, word.length) * 1.7);
        cv.text(word, x + w / 2, y + 92, ws, A.C.txt, A.T({ font: 'bold', align: 'center' }));
        // time left
        const frac = this.state === 'draw' ? Math.max(0, 1 - this.t / this.secs) : this.state === 'intro' ? 1 : 0;
        cv.roundRect(x + 24, y + 112, w - 48, 12, 6, '#2a2050');
        if (frac > 0) cv.roundRect(x + 24, y + 112, Math.max(12, (w - 48) * frac), 12, 6, frac < 0.2 ? A.C.red : A.C.cyan);
        // the scores
        const ranked = this._ranked();
        ranked.forEach((pp, i) => {
            const yy = y + 140 + i * 40;
            cv.circle(x + 36, yy + 14, 9, pp.color);
            const mark = pp.p === this.drawer && this.state !== 'over' ? '  · drawing' : this.got[pp.p] ? '  ✓' : '';
            cv.text(A.fit(cv, pp.name, 230, 20) + mark, x + 56, yy + 21, 20, A.C.txt, A.T());
            cv.text(String(pp.score), x + w - 24, yy + 21, 22, A.C.yellow, A.T({ font: 'bold', align: 'right' }));
        });
        // the guesses as they come
        const fy = y + 150 + Math.max(2, ranked.length) * 40;
        cv.line(x + 24, fy - 12, x + w - 24, fy - 12, 1, A.C.line);
        const room = Math.max(1, Math.floor((y + h - fy) / 30));
        this.feed.slice(-room).forEach((f, i) => cv.text(A.fit(cv, f.text, w - 48, 19), x + 24, fy + 16 + i * 30, 19, f.color, A.T()));
        if (!this.feed.length && this.state === 'draw') cv.text('Type your guesses on your phone', x + 24, fy + 16, 18, A.C.dim, A.T());
    }
}

Draw.ID = 'draw';
Draw.NAME = 'Draw & Guess';
Draw.MIN = 2;
Draw.close = close;
module.exports = Draw;
