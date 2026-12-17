'use strict';
/**
 * cloudview.js - the Arcade's Cloud Gaming section on the car's screen (0.10.28, the owner: "a new section on the
 * arcade called cloud gaming where we can display everything ... on the car", laid out like the Xbox app he showed:
 * Home, Library, Search). Everything about the games is chosen on the car (touch or the iDrive controller); a phone is
 * still the controller and the speaker (the car's Bluetooth and speakers are closed to apps).
 *
 *   Home      Jump back in (played lately), Your games, More with Game Pass: rows of covers, each paged on its own
 *   Library   Recently played / My games; All, Owned, Game Pass; A to Z (a letter jumps there); a grid, paged
 *   Search    a keyboard on the screen, the games whose names hold what's typed
 *   a game    its cover large, Yours or Game Pass, Play (xcloud.js play), Back
 *
 * Covers: the catalogue's pictures (Image_Poster), fetched at the size they're drawn (the URL's w=), read by
 * imgdec.js (the car has no image decoder for apps), at most 64 kept (their image ids used again), one read at a time.
 * Sign-in is xcloud.js's (the code and its QR on this screen); the games list is xcloud.js's too.
 *
 * Plain Node 8.
 */
const A = require('./art');
const R = require('./kit/record');
const imgdec = require('./imgdec');

const IMG0 = 0x58434f00;                  // the covers' image ids ('XCO' + slot)
const SLOTS = 40;                        // 0.10.46: 64 went past the renderer's 64 pictures an app (the car's log: "an app holds at most 64 pictures")
const GREEN = '#107c10', GREEN2 = '#3ccf4e', CARD = '#141a16', CARD2 = '#1d2620', DIM = '#9aa79b';
const KEYS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const LETTERS = '#ABCDEFGHIJKLMNOPQRSTUVWXYZ';

class CloudView {
    constructor(xcloud, arcade) {
        this.xc = xcloud; this.arcade = arcade; this.log = arcade.log;
        this.tab = 'home'; this.libList = 'mine'; this.libFilter = 'play'; this.genre = ''; this.genrePick = false; this.libPage = 0; this.rowAt = {}; this.q = ''; this.qPage = 0;
        this.sel = null; this.letters = false; this.qrShow = false; this.signOutAsk = 0;
        this.covers = new Map();            // url -> { slot, w, h, state: 'wait'|'get'|'ok'|'bad', used }
        this.slots = new Array(SLOTS).fill(null);
        this.queue = []; this.busy = false; this.stats = { ok: 0, bad: 0, kinds: {} };
    }

    /* ---------- the lists ---------- */
    games() { return this.xc.games || []; }
    /* 0.10.43: only the games the account can play, unless "To buy" is chosen (the owner: "I only want to see my
     * playable games from my subscription and owned games"); a game's via: pass | owned | free | play (playable, not
     * told apart) | buy. Lists kept from before 0.10.43 have no via: own then means playable. */
    via(g) { return g.via || (g.own ? 'play' : 'buy'); }
    playable() { return this.games().filter((g) => this.via(g) !== 'buy'); }
    recent() { return this.playable().filter((g) => g.mru).sort((a, b) => a.mru - b.mru); }
    mine() { return this.playable().sort(byName); }
    told() { return this.games().some((g) => g.via === 'pass') && this.games().some((g) => g.via === 'owned'); }
    /** the list before the genre: the chosen kind */
    kindItems() {
        if (this.libList === 'recent') return this.recent();
        const f = this.libFilter, all = this.games().slice().sort(byName);
        return all.filter((g) => { const v = this.via(g); return f === 'buy' ? v === 'buy' : f === 'pass' ? v === 'pass' : f === 'owned' ? v === 'owned' || v === 'free' : v !== 'buy'; });
    }
    /** the genres of a list, most games first: [[name, count]] */
    genreList(list) {
        const m = new Map();
        list.forEach((g) => (g.gen || []).forEach((x) => m.set(x, (m.get(x) || 0) + 1)));
        return Array.from(m.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    }
    libItems() {
        const list = this.kindItems();
        return this.genre ? list.filter((g) => (g.gen || []).indexOf(this.genre) >= 0) : list;
    }
    /** the next or previous genre (dir), "All genres" between the last and the first */
    stepGenre(dir) {
        const names = [''].concat(this.genreList(this.kindItems()).map((x) => x[0]));
        const i = Math.max(0, names.indexOf(this.genre));
        this.genre = names[(i + dir + names.length) % names.length]; this.libPage = 0;
    }
    hits() {
        const q = this.q.toLowerCase().trim();
        if (!q) return [];
        const g = this.playable(), starts = [], has = [];
        g.forEach((x) => { const n = x.n.toLowerCase(); if (n.indexOf(q) === 0) starts.push(x); else if (n.indexOf(q) >= 0 || n.replace(/[^a-z0-9]/g, '').indexOf(q.replace(/[^a-z0-9]/g, '')) >= 0) has.push(x); });
        return starts.sort(byName).concat(has.sort(byName));
    }
    buyHits() { const q = this.q.toLowerCase().trim(); return q ? this.games().filter((g) => this.via(g) === 'buy' && g.n.toLowerCase().indexOf(q) >= 0).length : 0; }

    /* ---------- the covers ---------- */
    /** the picture for g at w x h logical px (drawn at the screen's scale), or null while it comes */
    cover(g, dw) {
        if (!g.img) return null;
        const url = g.img + (g.img.indexOf('?') < 0 ? '?' : '&') + 'w=' + dw;
        let c = this.covers.get(url);
        if (!c) { c = { url, state: 'wait', used: 0 }; this.covers.set(url, c); this.queue.push(c); }
        c.used = Date.now();
        if (c.state === 'ok' && this.slots[c.slot] === c) return c;
        if (c.state === 'ok') { c.state = 'wait'; this.queue.push(c); }    // its slot went to another: again
        return null;
    }
    /** one cover at a time (arcade.tick): fetch, read, into a slot */
    tick() {
        if (this.busy || !this.queue.length) return;
        // the ones drawn last first; those not drawn for 5 s wait
        const now = Date.now();
        this.queue = this.queue.filter((c) => c.state === 'wait' && now - c.used < 5000);
        this.queue.sort((a, b) => b.used - a.used);
        const c = this.queue.shift();
        if (!c) return;
        this.busy = true; c.state = 'get';
        this.xc.fetchImage(c.url).then((buf) => {
            const k = imgdec.kind(buf);
            this.stats.kinds[k || 'other'] = (this.stats.kinds[k || 'other'] || 0) + 1;
            const want = Number((/[?&]w=(\d+)/.exec(c.url) || [])[1]) || 200;
            const im = imgdec.shrink(imgdec.decode(buf), want);
            // the slot not drawn for the longest
            let s = this.slots.findIndex((x) => !x);
            if (s < 0) { let old = Infinity; this.slots.forEach((x, i) => { if (x.used < old) { old = x.used; s = i; } }); this.slots[s].state = 'wait'; }
            this.slots[s] = c; c.slot = s; c.w = im.w; c.h = im.h; c.state = 'ok';
            R.setImage(IMG0 + s, im.w, im.h, im.rgba);
            this.stats.ok++;
        }).catch((e) => {
            c.state = 'bad'; this.stats.bad++;
            if (this.stats.bad <= 3 || this.stats.bad % 50 === 0) this.log.warn('cloud: a cover (' + this.stats.bad + ' so far): ' + e.message);
        }).then(() => { this.busy = false; this.arcade.redraw && this.arcade.redraw(); });
    }
    logCovers() { if (this.stats.ok || this.stats.bad) this.log.info('cloud: covers ' + this.stats.ok + ' shown, ' + this.stats.bad + ' not (' + JSON.stringify(this.stats.kinds) + ')'); }

    /* ---------- drawing ---------- */
    render(cv, area) {
        const x0 = area.x, y0 = area.y, W = area.w, H = area.h;
        const st = this.xc.st, sc = (cv.place && cv.place.scale) || 1;
        this.sc = sc;
        cv.roundRect(x0, y0, W, H, 20, '#0a0d0b');
        // not signed in: sign in here
        if (!st.signed || st.phase === 'code') { this._signIn(cv, area); return; }
        if (!this.xc.games && !this.xc.busy && Date.now() - (this.askedAt || 0) > 30000) { this.askedAt = Date.now(); this.xc._games(); }
        // the side: Home, Library, Search; the account
        const nw = 170;
        [['home', 'Home'], ['library', 'Library'], ['search', 'Search']].forEach(([id, label], i) => {
            const y = y0 + 14 + i * 58, on = this.tab === id && !this.sel;
            if (on) cv.roundRect(x0 + 12, y, nw - 24, 48, 24, GREEN);
            this._icon(cv, id, x0 + 40, y + 24, on ? '#ffffff' : DIM);
            cv.text(label, x0 + 64, y + 31, 19, on ? '#ffffff' : DIM, A.T({ font: 'bold' }));
            cv.target(x0 + 12, y, nw - 24, 48, () => { this.tab = id; this.sel = null; this.letters = false; }, 'cloud:tab:' + id, 24);
        });
        const ay = y0 + H - 108;
        cv.circle(x0 + 34, ay + 18, 16, GREEN);
        cv.text(String(st.gt || '?').slice(0, 1).toUpperCase(), x0 + 34, ay + 25, 17, '#ffffff', A.T({ font: 'bold', align: 'center' }));
        cv.text(A.fit(cv, st.gt || '', nw - 70, 15), x0 + 58, ay + 23, 15, '#ffffff', A.T());
        const asking = Date.now() - this.signOutAsk < 4000;
        cv.roundRect(x0 + 16, ay + 42, nw - 32, 30, 15, asking ? A.C.red : CARD2);
        cv.text(asking ? 'Tap to sign out' : 'Sign out', x0 + nw / 2, ay + 62, 14, asking ? '#ffffff' : DIM, A.T({ align: 'center' }));
        cv.target(x0 + 16, ay + 42, nw - 32, 30, () => { if (asking) { this.signOutAsk = 0; this.xc.signOut(); } else this.signOutAsk = Date.now(); }, 'cloud:signout', 15);
        cv.text(A.fit(cv, this._count(), nw - 24, 12), x0 + 16, ay + 96, 12, '#6c786d', A.T());
        // the page
        const pa = { x: x0 + nw, y: y0 + 8, w: W - nw - 12, h: H - 16 };
        if (!this.xc.games) {
            cv.text(this.xc.busy ? 'Getting your cloud games…' : A.fit(cv, st.note || 'No games yet.', pa.w - 20, 20), pa.x + 10, pa.y + 50, 20, DIM, A.T());
            if (!this.xc.busy) this._btn(cv, pa.x + 10, pa.y + 80, 160, 44, 'Try again', GREEN, () => { this.askedAt = Date.now(); this.xc._games(true); }, 'cloud:retry');
        } else {
            // under a game or the letters, the page takes no taps (the first target found wins: it would be under them)
            const over = !!(this.sel || this.letters);
            if (over) cv.target = function () { return this; };
            try {
                if (this.tab === 'home') this._home(cv, pa);
                else if (this.tab === 'library') this._library(cv, pa);
                else this._search(cv, pa);
            } finally { if (over) delete cv.target; }
        }
        if (this.sel) this._game(cv, pa, this.sel);
        if (this.letters) this._letterPick(cv, pa);
        else if (this.genrePick) this._genrePick(cv, pa);
    }
    _count() { const g = this.playable(); return g.length ? g.length + ' games you can play' : ''; }

    /** a row: its title and count, the covers that fit, its own arrows */
    _row(cv, x, y, w, title, list, key, cw) {
        if (!list.length) return 0;
        const ch = Math.round(cw * 1.5), gap = 12, n = Math.max(1, Math.floor((w - 100 + gap) / (cw + gap)));
        let at = this.rowAt[key] || 0;
        if (at >= list.length) at = this.rowAt[key] = 0;
        cv.text(title, x, y + 22, 21, '#ffffff', A.T({ font: 'bold' }));
        cv.text(String(list.length), x + cv.textWidth(title, 21, A.T({ font: 'bold' })) + 10, y + 22, 15, DIM, A.T());
        const ty = y + 34;
        list.slice(at, at + n).forEach((g, i) => this._tile(cv, x + 46 + i * (cw + gap), ty, cw, ch, g, key));
        this._arrow(cv, x, ty + ch / 2 - 22, -1, at > 0, () => { this.rowAt[key] = Math.max(0, at - n); }, 'cloud:' + key + ':prev');
        this._arrow(cv, x + 46 + n * (cw + gap) - gap + 8, ty + ch / 2 - 22, 1, at + n < list.length, () => { this.rowAt[key] = at + n; }, 'cloud:' + key + ':next');
        return ty + ch - y;
    }
    _home(cv, pa) {
        const cw = 92, recent = this.recent();
        let y = pa.y + 4;
        const rows = [['Jump back in', recent, 'rec'], ['Your games', this.mine(), 'mine']].filter((r) => r[1].length);
        rows.slice(0, 2).forEach((r) => { y += this._row(cv, pa.x + 10, y, pa.w - 10, r[0], r[1], r[2], cw) + 18; });
        if (!rows.length) cv.text('No cloud games on this account.', pa.x + 20, pa.y + 60, 20, DIM, A.T());
    }
    _library(cv, pa) {
        const x = pa.x + 10;
        // Recently played | My games
        let cx = x;
        [['recent', 'Recently played'], ['mine', 'My games']].forEach(([id, label]) => {
            const w = cv.textWidth(label, 17, A.T({ font: 'bold' })) + 36, on = this.libList === id;
            cv.roundRect(cx, pa.y + 4, w, 38, 19, on ? '#e9efe9' : CARD2);
            cv.text(label, cx + w / 2, pa.y + 29, 17, on ? '#0b0f0c' : DIM, A.T({ font: 'bold', align: 'center' }));
            cv.target(cx, pa.y + 4, w, 38, () => { this.libList = id; this.libPage = 0; }, 'cloud:lib:' + id, 19);
            cx += w + 8;
        });
        if (this.libList === 'mine') {
            cx += 18;
            (this.told() ? [['play', 'Playable'], ['pass', 'Game Pass'], ['owned', 'Owned'], ['buy', 'To buy']] : [['play', 'Playable'], ['buy', 'To buy']]).forEach(([id, label]) => {
                const w = cv.textWidth(label, 16, A.T()) + 30, on = this.libFilter === id;
                if (on) cv.roundRect(cx, pa.y + 6, w, 34, 17, GREEN);
                cv.strokeRoundRect(cx, pa.y + 6, w, 34, 17, 1.5, on ? GREEN : '#3a4a3c');
                cv.text(label, cx + w / 2, pa.y + 29, 16, on ? '#ffffff' : DIM, A.T({ align: 'center' }));
                cv.target(cx, pa.y + 6, w, 34, () => { this.libFilter = id; this.libPage = 0; this.genre = ''; }, 'cloud:filter:' + id, 17);
                cx += w + 8;
            });
        }
        // 0.10.43: the genre, swapped with the arrows either side or picked from all of them (the middle)
        const gl = this.genreList(this.kindItems());
        if (gl.length) {
            cx += 14;
            const lab = this.genre || 'All genres', gw = Math.min(240, Math.max(150, cv.textWidth(lab, 16, A.T({ font: 'bold' })) + 40));
            this._chev(cv, cx, pa.y + 6, -1, () => this.stepGenre(-1), 'cloud:genre:prev');
            cv.roundRect(cx + 40, pa.y + 6, gw, 34, 17, this.genre ? GREEN : CARD2);
            cv.text(A.fit(cv, lab, gw - 24, 16, 'bold'), cx + 40 + gw / 2, pa.y + 29, 16, '#ffffff', A.T({ font: 'bold', align: 'center' }));
            cv.target(cx + 40, pa.y + 6, gw, 34, () => { this.genrePick = true; }, 'cloud:genre', 17);
            this._chev(cv, cx + 44 + gw, pa.y + 6, 1, () => this.stepGenre(1), 'cloud:genre:next');
            cx += gw + 84 + 8;
        }
        if (this.libList === 'mine') this._btn(cv, cx + 6, pa.y + 6, 80, 34, 'A–Z', CARD2, () => { this.letters = true; }, 'cloud:az', 16);
        const list = this.libItems();
        if (!list.length) { cv.text(this.genre ? 'No ' + this.genre + ' games here: the arrows swap the genre.' : this.libFilter === 'buy' ? 'Nothing to buy: every cloud game here is yours to play.' : 'No games here.', x + 46, pa.y + 90, 19, DIM, A.T()); return; }
        this.perLib = this._grid(cv, { x, y: pa.y + 52, w: pa.w - 10, h: pa.h - 52 }, list, 'lib', list.length + ' games' + (this.genre ? ' · ' + this.genre : '') + (this.libFilter === 'buy' ? ' · buy them in the Microsoft Store to play them here' : ''));
    }
    /** a grid of covers, paged: two rows */
    _grid(cv, r, list, key, note) {
        const cw = 92, ch = Math.round(cw * 1.5), gap = 12, cols = Math.max(1, Math.floor((r.w - 100 + gap) / (cw + gap))), rows = Math.max(1, Math.floor((r.h - 30 + gap) / (ch + gap))), per = cols * rows;
        const pages = Math.max(1, Math.ceil(list.length / per));
        const pk = key + 'Page';
        let pg = this[pk] || 0; if (pg >= pages) pg = this[pk] = pages - 1;
        list.slice(pg * per, pg * per + per).forEach((g, i) => this._tile(cv, r.x + 46 + (i % cols) * (cw + gap), r.y + Math.floor(i / cols) * (ch + gap), cw, ch, g, key));
        const my = r.y + (rows * (ch + gap) - gap) / 2 - 22;
        this._arrow(cv, r.x, my, -1, pg > 0, () => { this[pk] = pg - 1; }, 'cloud:' + key + ':prev');
        this._arrow(cv, r.x + 46 + cols * (cw + gap) - gap + 8, my, 1, pg < pages - 1, () => { this[pk] = pg + 1; }, 'cloud:' + key + ':next');
        cv.text((note ? note + ' · ' : '') + 'page ' + (pg + 1) + ' of ' + pages, r.x + 46, r.y + rows * (ch + gap) + 12, 14, DIM, A.T());
        return per;
    }
    _letterPick(cv, pa) {
        cv.roundRect(pa.x, pa.y, pa.w, pa.h, 18, '#000000e0');
        cv.text('Jump to', pa.x + 30, pa.y + 40, 22, '#ffffff', A.T({ font: 'bold' }));
        const list = this.libItems(), cols = 9, kw = 74, kh = 56, gx = pa.x + 30, gy = pa.y + 60;
        LETTERS.split('').forEach((L, i) => {
            const x = gx + (i % cols) * (kw + 10), y = gy + Math.floor(i / cols) * (kh + 10);
            const at = list.findIndex((g) => (L === '#' ? !/^[a-z]/i.test(g.n) : g.n.toUpperCase().indexOf(L) === 0));
            cv.roundRect(x, y, kw, kh, 14, at >= 0 ? CARD2 : '#0d110e');
            cv.text(L, x + kw / 2, y + 37, 24, at >= 0 ? '#ffffff' : '#3a4a3c', A.T({ font: 'bold', align: 'center' }));
            if (at >= 0) cv.target(x, y, kw, kh, () => { this.libPage = Math.floor(at / (this.perLib || 22)); this.letters = false; }, 'cloud:az:' + L, 14);
        });
        this._btn(cv, pa.x + pa.w - 160, pa.y + 16, 140, 40, 'Close', CARD2, () => { this.letters = false; }, 'cloud:az:close');
    }
    /** 0.10.43: every genre of the list, to pick one */
    _genrePick(cv, pa) {
        cv.roundRect(pa.x, pa.y, pa.w, pa.h, 18, '#000000e0');
        cv.text('Genre', pa.x + 30, pa.y + 40, 22, '#ffffff', A.T({ font: 'bold' }));
        const kinds = this.kindItems(), gl = [['', kinds.length]].concat(this.genreList(kinds));
        const cols = 4, bw = Math.floor((pa.w - 60 - (cols - 1) * 10) / cols), bh = 48, gx = pa.x + 30, gy = pa.y + 60;
        const rows = Math.max(1, Math.floor((pa.h - 70) / (bh + 10)));
        gl.slice(0, cols * rows).forEach(([name, n], i) => {
            const x = gx + (i % cols) * (bw + 10), y = gy + Math.floor(i / cols) * (bh + 10), on = this.genre === name;
            cv.roundRect(x, y, bw, bh, 14, on ? GREEN : CARD2);
            cv.text(A.fit(cv, name || 'All genres', bw - 70, 18, 'bold'), x + 16, y + 31, 18, '#ffffff', A.T({ font: 'bold' }));
            cv.text(String(n), x + bw - 14, y + 31, 15, on ? '#ffffff' : DIM, A.T({ align: 'right' }));
            cv.target(x, y, bw, bh, () => { this.genre = name; this.libPage = 0; this.genrePick = false; }, 'cloud:genre:' + (name || 'all'), 14);
        });
        this._btn(cv, pa.x + pa.w - 160, pa.y + 16, 140, 40, 'Close', CARD2, () => { this.genrePick = false; }, 'cloud:genre:close');
    }
    _chev(cv, x, y, dir, run, key) {
        cv.circle(x + 17, y + 17, 17, CARD2);
        const cx = x + 17 + dir * 2, cy = y + 17;
        cv.line(cx - dir * 4, cy - 7, cx + dir * 3, cy, 2.5, '#ffffff'); cv.line(cx + dir * 3, cy, cx - dir * 4, cy + 7, 2.5, '#ffffff');
        cv.target(x - 4, y - 6, 42, 46, run, key, 18);
    }
    _search(cv, pa) {
        // the field, the keyboard (left), the hits (right)
        const kx = pa.x + 10, kw = 54, kh = 46, cols = 6;
        cv.roundRect(kx, pa.y + 4, cols * (kw + 8) - 8, 44, 22, CARD2);
        cv.text(this.q ? A.fit(cv, this.q, cols * (kw + 8) - 50, 20) : 'Search games', kx + 20, pa.y + 33, 20, this.q ? '#ffffff' : '#6c786d', A.T());
        KEYS.split('').forEach((k, i) => {
            const x = kx + (i % cols) * (kw + 8), y = pa.y + 58 + Math.floor(i / cols) * (kh + 8);
            cv.roundRect(x, y, kw, kh, 12, CARD);
            cv.text(k, x + kw / 2, y + 31, 20, '#ffffff', A.T({ font: 'bold', align: 'center' }));
            cv.target(x, y, kw, kh, () => { if (this.q.length < 30) { this.q += k.toLowerCase(); this.qPage = 0; } }, 'cloud:key:' + k, 12);
        });
        const by = pa.y + 58 + 6 * (kh + 8);
        const kwAll = cols * (kw + 8) - 8;
        this._btn(cv, kx, by, kwAll * 0.5 - 4, 40, 'Space', CARD, () => { if (this.q && !/ $/.test(this.q)) this.q += ' '; }, 'cloud:key:space', 16);
        this._btn(cv, kx + kwAll * 0.5 + 4, by, kwAll * 0.25 - 4, 40, 'Delete', CARD, () => { this.q = this.q.slice(0, -1); this.qPage = 0; }, 'cloud:key:back', 20);
        this._btn(cv, kx + kwAll * 0.75 + 4, by, kwAll * 0.25 - 4, 40, 'Clear', CARD, () => { this.q = ''; this.qPage = 0; }, 'cloud:key:clear', 15);
        const rx = kx + kwAll + 24, r = { x: rx, y: pa.y + 4, w: pa.x + pa.w - rx, h: pa.h - 4 };
        if (!this.q.trim()) { cv.text('Type a few letters of a game', rx + 46, pa.y + 60, 20, DIM, A.T()); return; }
        const hits = this.hits();
        const nb = this.buyHits(), more = nb ? ' · ' + nb + ' more to buy (Library, To buy)' : '';
        if (!hits.length) { cv.text('Nothing you can play found for "' + this.q.trim() + '"' + more, rx + 46, pa.y + 60, 20, DIM, A.T()); return; }
        this._grid(cv, r, hits, 'q', hits.length + ' found' + more);
    }
    /** one game: its cover, its name under it, Game Pass marked; a tap opens it */
    _tile(cv, x, y, w, h, g, key) {
        const c = this.cover(g, Math.round(w * this.sc));
        cv.roundRect(x, y, w, h, 10, CARD2);
        if (c) {
            const k = Math.max(w / c.w, h / c.h), iw = c.w * k, ih = c.h * k;
            cv.clip(x, y, w, h); cv.image(IMG0 + c.slot, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih); cv.noclip();
        } else {
            // its name, until (or instead of) the cover
            const words = g.n.split(' '); let line = '', ly = y + 30; const lines = [];
            words.forEach((wd) => { if (cv.textWidth(line ? line + ' ' + wd : wd, 14, A.T({ font: 'bold' })) > w - 14 && line) { lines.push(line); line = wd; } else line = line ? line + ' ' + wd : wd; });
            if (line) lines.push(line);
            lines.slice(0, 5).forEach((l) => { cv.text(A.fit(cv, l, w - 12, 14, 'bold'), x + 7, ly, 14, '#dfe8df', A.T({ font: 'bold' })); ly += 18; });
        }
        const v = this.via(g);
        if (v === 'pass') { cv.roundRect(x + 4, y + h - 22, 62, 18, 5, '#000000c0'); cv.text('GAME PASS', x + 35, y + h - 9, 10, GREEN2, A.T({ font: 'bold', align: 'center' })); }
        else if (v === 'buy') { cv.roundRect(x, y, w, h, 10, '#000000a0'); cv.roundRect(x + 4, y + h - 22, 40, 18, 5, '#000000d0'); cv.text('BUY', x + 24, y + h - 9, 10, A.C.yellow, A.T({ font: 'bold', align: 'center' })); }
        cv.target(x, y, w, h, () => { this.sel = g; }, 'cloud:' + key + ':' + g.id, 10);
    }
    _game(cv, pa, g) {
        cv.roundRect(pa.x, pa.y, pa.w, pa.h, 18, '#060807f2');
        const ch = pa.h - 40, cw = Math.round(ch / 1.5), x = pa.x + 24, y = pa.y + 20;
        const c = this.cover(g, Math.round(cw * this.sc));
        cv.roundRect(x, y, cw, ch, 14, CARD2);
        if (c) { const k = Math.max(cw / c.w, ch / c.h), iw = c.w * k, ih = c.h * k; cv.clip(x, y, cw, ch); cv.image(IMG0 + c.slot, x + (cw - iw) / 2, y + (ch - ih) / 2, iw, ih); cv.noclip(); }
        const tx = x + cw + 34, tw = pa.x + pa.w - tx - 20;
        const v = this.via(g), buy = v === 'buy';
        cv.text({ pass: 'GAME PASS', owned: 'OWNED', free: 'FREE TO PLAY', play: 'YOURS TO PLAY', buy: 'TO BUY' }[v], tx, y + 30, 16, buy ? A.C.yellow : GREEN2, A.T({ font: 'bold' }));
        if (g.gen && g.gen.length) cv.text(A.fit(cv, g.gen.join(' · '), tw, 16), tx + cv.textWidth({ pass: 'GAME PASS', owned: 'OWNED', free: 'FREE TO PLAY', play: 'YOURS TO PLAY', buy: 'TO BUY' }[v], 16, A.T({ font: 'bold' })) + 18, y + 30, 16, DIM, A.T());
        const words = g.n.split(' '); let line = '', ly = y + 72; const lines = [];
        words.forEach((wd) => { if (cv.textWidth(line ? line + ' ' + wd : wd, 34, A.T({ font: 'bold' })) > tw && line) { lines.push(line); line = wd; } else line = line ? line + ' ' + wd : wd; });
        if (line) lines.push(line);
        lines.slice(0, 3).forEach((l) => { cv.text(l, tx, ly, 34, '#ffffff', A.T({ font: 'bold' })); ly += 42; });
        if (g.mru) cv.text('Played lately', tx, ly + 2, 17, DIM, A.T());
        // who plays: the phones in the room
        const on = this.arcade._on ? this.arcade._on() : [], ses = this.xc.session;
        const note = buy ? 'Not in your Game Pass or library: buy it in the Microsoft Store (xbox.com), then it plays here.' : ses ? ses.title + ' is starting or playing: stop it first.' : !this.arcade.parked() ? 'Park the car to play.'
            : on.length ? on.length + ' phone' + (on.length > 1 ? 's' : '') + ' in the room: ' + (on.length > 1 ? 'they are' : 'it is') + ' the controller; the sound plays on ' + (on.length > 1 ? 'one' : 'it') + '.'
                : 'No phone has joined: join with the code (the QR top right) to have a controller and the sound.';
        cv.text(A.fit(cv, note, tw, 17), tx, pa.y + pa.h - 110, 17, on.length && !ses ? DIM : A.C.yellow, A.T());
        const can = !ses && this.arcade.parked() && !buy;
        this._btn(cv, tx, pa.y + pa.h - 84, 220, 60, 'Play', can ? GREEN : '#2a332c', () => { if (can) { this.sel = null; this.xc.play(g.id); } }, 'cloud:play', 24);
        this._btn(cv, tx + 236, pa.y + pa.h - 84, 150, 60, 'Back', CARD2, () => { this.sel = null; }, 'cloud:back', 20);
    }
    _signIn(cv, area) {
        const st = this.xc.st, x = area.x + 40, y = area.y + 20;
        cv.roundRect(x, y + 6, 96, 32, 16, GREEN);
        cv.text('XBOX', x + 48, y + 29, 17, '#ffffff', A.T({ font: 'bold', align: 'center' }));
        cv.text('Cloud Gaming', x + 112, y + 32, 30, '#ffffff', A.T({ font: 'bold' }));
        if (st.phase === 'code' && st.code) {
            cv.text('On any phone or computer, open microsoft.com/link and enter:', x, y + 92, 21, DIM, A.T());
            cv.text(st.code, x, y + 160, 60, '#ffffff', A.T({ font: 'bold', spacing: 6 }));
            cv.text('then sign in with the Microsoft account that has Game Pass Ultimate.', x, y + 204, 19, DIM, A.T());
            this.xc._qr(cv, area.x + area.w - 280, area.y + 24, 240, st.link || 'https://www.microsoft.com/link');
            this._btn(cv, x, area.y + area.h - 74, 160, 50, 'Cancel', CARD2, () => this.xc.cancelSignIn(), 'cloud:cancel', 19);
            return;
        }
        const lines = ['Play your Xbox cloud games on the car\'s screen.', 'Sign in once with the Microsoft account that has Game Pass Ultimate.', 'Your phone is the controller (or a Bluetooth controller paired with it) and the speaker.'];
        lines.forEach((l, i) => cv.text(l, x, y + 90 + i * 32, 20, i ? DIM : '#ffffff', A.T()));
        if (st.note) cv.text(A.fit(cv, st.note, area.w - 80, 17), x, y + 200, 17, A.C.yellow, A.T());
        const busy = st.phase === 'xbox' || /Asking Microsoft/.test(st.note || '');
        this._btn(cv, x, area.y + area.h - 84, 220, 60, busy ? 'Signing in…' : 'Sign in', busy ? '#2a332c' : GREEN, () => { if (!busy) this.xc.signIn(); }, 'cloud:signin', 22);
    }
    _btn(cv, x, y, w, h, label, col, run, key, size) {
        cv.roundRect(x, y, w, h, h / 2, col);
        cv.text(label, x + w / 2, y + h / 2 + (size || 20) * 0.36, size || 20, '#ffffff', A.T({ font: 'bold', align: 'center' }));
        cv.target(x, y, w, h, run, key, h / 2);
    }
    _arrow(cv, x, y, dir, on, run, key) {
        cv.circle(x + 18, y + 22, 18, on ? CARD2 : '#0d110e');
        const col = on ? '#ffffff' : '#2f3a31', cx = x + 18 + dir * 2, cy = y + 22;     // a chevron (the font has no arrows)
        cv.line(cx - dir * 5, cy - 8, cx + dir * 4, cy, 3, col); cv.line(cx + dir * 4, cy, cx - dir * 5, cy + 8, 3, col);
        if (on) cv.target(x - 4, y - 8, 44, 60, run, key, 20);
    }
    _icon(cv, id, x, y, col) {
        if (id === 'home') { cv.line(x - 9, y, x, y - 9, 2.5, col); cv.line(x, y - 9, x + 9, y, 2.5, col); cv.roundRect(x - 7, y - 1, 14, 10, 2, col); }
        else if (id === 'library') { cv.fillRect(x - 9, y - 9, 4, 18, col); cv.fillRect(x - 3, y - 9, 4, 18, col); cv.fillRect(x + 4, y - 8, 4, 17, col); }
        else { cv.circle(x - 2, y - 2, 7, col); cv.circle(x - 2, y - 2, 4.5, '#0a0d0b'); cv.line(x + 3, y + 3, x + 9, y + 9, 3, col); }
    }
}
function byName(a, b) { return a.n.localeCompare(b.n); }

module.exports = CloudView;
