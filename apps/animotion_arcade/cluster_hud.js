'use strict';
/**
 * cluster_hud.js - the Arcade on the car's other screens (0.10.0): while a game is played, a scoreboard on the
 * instrument cluster, and the big moments ("ABBAS WINS ROUND 2", "HIT!", "HOLE IN ONE!") flashed on the head-up
 * display. The centre screen stays the game; this is the extra that no phone or console has.
 *
 * Its own connection to cluster-render (animotion_arcade_screens), separate from ANIMOTION's: two image layers at
 * most, drawn over whatever is on those screens (an ANIMOTION theme or BMW's own), class overlay:
 *   - the scoreboard: target panel, 640x168 at x 640 y 170 (clear of the hood line, the camera notch and BMW's bottom
 *     strip: shared/visible.js), drawn again only when what it says changes, and then only the rows that changed;
 *   - the flash: target hud, 500x124 in the part of the HUD seen through the windscreen, clear of BMW's speed and
 *     limit sign (480x240 HUDs: 440x104 at the top), for 3.5 s (the game's winner 5 s), then dropped.
 * cluster-render allows 32 layers across every app and an ANIMOTION theme with its HUD and Waze uses about 28, and
 * every image takes twice its bytes of its 16 MiB: so both are dropped whenever they are not shown, and the
 * connection closed 10 s after.
 *
 * Only while the car is really parked: P and under 3 km/h (either one where only one is known), whatever the
 * "Only while parked" setting says, so nothing of a game ever shows in front of a driver on the move. The setting
 * "Scores on the cluster and HUD" turns it off. A car without a target (dials, no HUD) or a refusal leaves it out
 * for that screen; nothing here throws out of its methods.
 *
 * A game says what its board shows through board() -> { note, rows: [{ name, color, big, small, on, out }] } and
 * calls api.flash(text, color, sub) at its big moments; the Arcade flashes the result of a game itself.
 * Plain Node 8 (the car's 8.16.2).
 */
const { ClusterRender } = require('./cluster_render_client');
const { Canvas } = require('./kit/canvas');

const SOCKET = process.env.MGU_CLUSTER_SOCKET || process.env.HUD_CLUSTER_SOCKET || '/dev/shm/cluster-render/render.sock';
const BOARD = { x: 640, y: 170, w: 640, h: 168 };
const FLASH_STD = { x: 150, y: 108, w: 500, h: 124 };    // 800x480: inside the window seen through the windscreen
const FLASH_SMALL = { x: 20, y: 16, w: 440, h: 104 };     // 480x240 (the F Series HUD)
const FLASH_MS = 3500, WIN_MS = 5000, QUEUE = 2;
const BOARD_MS = 400;                                     // the scoreboard drawn again at most this often
const CLOSE_MS = 10000, RETRY_MS = 60000;
const C = { bg: '#0d0820ea', edge: '#3a2a6e', title: '#ff3fa4', txt: '#f4efff', dim: '#a99bd6', cell: '#1a1236', on: '#2a1a58' };
const T = (o) => Object.assign({ literal: true }, o || {});

/** "hud:480x240", "hud" or { hud: [w, h] } -> [w, h] of a target, [] when the service has no such target, null when it doesn't say. */
function sizeOf(targets, name) {
    if (!targets) return null;
    if (typeof targets === 'string') {
        const part = targets.split(',').map((x) => x.trim()).find((x) => x.split(':')[0] === name);
        if (!part) return [];
        const m = /(\d+)x(\d+)/.exec(part);
        return m ? [Number(m[1]), Number(m[2])] : null;
    }
    const v = targets[name];
    if (!v) return [];
    return Array.isArray(v) && v.length >= 2 ? [v[0], v[1]] : null;
}

class ClusterHud {
    /** car: the kit's Car (speed and gear), for the parked check. */
    constructor(ctx, car) {
        this.ctx = ctx; this.log = ctx.log; this.car = car;
        this.c = null; this.closeT = 0; this.boardL = 0;
        this.board = null; this.boardKey = ''; this.boardAt = 0; this.boardPx = null;
        this.flashes = []; this.flashL = null; this.flashUntil = 0;
        this.hudSize = [800, 480];
        this.failed = {};                // target -> time it was refused (not asked again for a minute)
        this.said = {};
    }

    /** P and under 3 km/h; only one of them where only one is known; a bench without a car: parked. */
    _reallyParked() {
        const d = this.car.data();
        if (typeof d.speed === 'number' && !(d.speed < 3)) return false;
        if (d.stage && d.stage !== 'P') return false;
        return true;
    }
    _enabled() { return this.ctx.settings.get('bigScreens') !== false; }

    /** A moment for the HUD: text (short, upper case reads best), its colour, a line under it. win: the game's winner. */
    flash(text, color, sub, win) {
        if (!this._enabled() || !text) return;
        const f = { text: String(text).toUpperCase(), color: color || '#ffd23f', sub: sub ? String(sub) : '', ms: win ? WIN_MS : FLASH_MS };
        if (win) this.flashes = [];
        this.flashes.push(f);
        while (this.flashes.length > QUEUE) this.flashes.shift();
    }

    /** Every frame: board (what the scoreboard shows, or null) while a game is played. */
    update(board) {
        try { this._update(board); } catch (e) { this._say('err', 'cluster & HUD: ' + (e && e.message || e), 'warn'); }
    }

    _update(board) {
        const now = Date.now();
        const want = this._enabled() && this._reallyParked();
        if (!want) {
            this.flashes = [];
            this._dropBoard(); this._dropFlash();
            if (this.c && !this.closeT) this.closeT = now + CLOSE_MS;
            if (this.c && now >= this.closeT) { this.c.close(); this.c = null; this.closeT = 0; this.log.info('cluster & HUD: closed'); }
            return;
        }
        if (!board && !this.flashL && !this.flashes.length) {
            this._dropBoard();
            if (this.c && !this.closeT) this.closeT = now + CLOSE_MS;
            if (this.c && now >= this.closeT) { this.c.close(); this.c = null; this.closeT = 0; }
            return;
        }
        this.closeT = 0;
        if (!this._conn()) return;
        // the scoreboard
        if (board) {
            const key = JSON.stringify(board);
            if (key !== this.boardKey && now - this.boardAt >= BOARD_MS) { this.boardKey = key; this.boardAt = now; this._showBoard(board); }
        } else this._dropBoard();
        // the HUD's moment
        if (this.flashL && now >= this.flashUntil) this._dropFlash();
        if (!this.flashL && this.flashes.length) this._showFlash(this.flashes.shift(), now);
    }

    _conn() {
        if (this.c) return this.c.ready;
        this.c = new ClusterRender((this.ctx.spec && this.ctx.spec.id || 'animotion_arcade') + '_screens', SOCKET);
        this.c.on('ready', () => {
            const hud = sizeOf(this.c.targets, 'hud');
            if (hud && hud.length && (hud[0] !== this.hudSize[0] || hud[1] !== this.hudSize[1])) { this.hudSize = hud; this._dropFlash(); }
            this._say('ready', 'cluster & HUD: connected (' + (this.c.targets || 'targets not given') + ')');
        });
        this.c.on('refused', (op, ref, reason) => {
            const t = ref && ref === this.boardL ? 'panel' : ref && ref === this.flashL ? 'hud' : op;
            this.failed[t] = Date.now();
            this.log.warn('cluster & HUD: ' + t + ' refused: ' + reason + ' (not asked again for a minute)');
            if (t === 'panel') { this.boardL = 0; this.boardPx = null; }
            if (t === 'hud') { this.flashL = 0; }
        });
        this.c.connect();
        this.log.info('cluster & HUD: connecting');
        return false;
    }

    _can(target) {
        const sz = sizeOf(this.c.targets, target);
        if (sz && !sz.length) { this._say('no' + target, 'cluster & HUD: this car has no ' + target + ' screen to draw on'); return false; }
        return !(this.failed[target] && Date.now() - this.failed[target] < RETRY_MS);
    }

    /* ---------- the scoreboard ---------- */
    _showBoard(b) {
        if (!this._can('panel')) return;
        const cv = new Canvas(BOARD.w, BOARD.h);
        drawBoard(cv, b);
        const px = Buffer.from(cv.d.buffer, cv.d.byteOffset, cv.d.length);
        if (!this.boardL) {
            this.boardL = this.c.image({ target: 'panel', klass: 'overlay', z: 900, x: BOARD.x, y: BOARD.y, w: BOARD.w, h: BOARD.h });
            if (!this.boardL) return;
            this.c.pixels(this.boardL, null, px);
            this.boardPx = Buffer.from(px);
            this.log.info('cluster & HUD: scoreboard on the cluster (' + b.title + ')');
            return;
        }
        // only the rows that changed: one band, top to bottom
        const old = this.boardPx, row = BOARD.w * 4;
        let y0 = -1, y1 = -1;
        for (let y = 0; y < BOARD.h; y++) if (px.compare(old, y * row, (y + 1) * row, y * row, (y + 1) * row) !== 0) { if (y0 < 0) y0 = y; y1 = y; }
        if (y0 < 0) return;
        this.c.pixels(this.boardL, [{ x: 0, y: y0, w: BOARD.w, h: y1 - y0 + 1 }], px.slice(y0 * row, (y1 + 1) * row));
        px.copy(this.boardPx);
    }
    _dropBoard() {
        if (this.boardL && this.c) { this.c.drop(this.boardL); this.log.info('cluster & HUD: scoreboard off'); }
        this.boardL = 0; this.boardPx = null; this.boardKey = '';
    }

    /* ---------- the HUD ---------- */
    _showFlash(f, now) {
        if (!this._can('hud')) return;
        const small = this.hudSize[0] < 600, r = small ? FLASH_SMALL : FLASH_STD;
        const cv = new Canvas(r.w, r.h);
        drawFlash(cv, f, small);
        this.flashL = this.c.image({ target: 'hud', klass: 'overlay', z: 900, x: r.x, y: r.y, w: r.w, h: r.h });
        if (!this.flashL) return;
        this.c.pixels(this.flashL, null, Buffer.from(cv.d.buffer, cv.d.byteOffset, cv.d.length));
        this.flashUntil = now + f.ms;
        this.log.info('cluster & HUD: HUD shows "' + f.text + '"' + (f.sub ? ' (' + f.sub + ')' : ''));
    }
    _dropFlash() {
        if (this.flashL && this.c) this.c.drop(this.flashL);
        this.flashL = 0;
    }

    stop() { try { if (this.c) this.c.close(); } catch (e) { /* closing */ } this.c = null; }

    _say(key, text, level) { if (this.said[key] === text) return; this.said[key] = text; this.log[level || 'info'](text); }
}

/* ---------- drawing (plain RGBA, straight alpha) ---------- */

function fit(cv, s, w, size, font) {
    s = String(s);
    if (cv.textWidth(s, size, T({ font })) <= w) return s;
    while (s.length > 1 && cv.textWidth(s + '…', size, T({ font })) > w) s = s.slice(0, -1);
    return s + '…';
}

/** The scoreboard: the game and its note on top, a cell per player (up to four) under it. */
function drawBoard(cv, b) {
    const W = cv.w, H = cv.h;
    cv.roundRect(0, 0, W, H, 22, C.bg);
    cv.strokeRoundRect(1, 1, W - 2, H - 2, 21, 2, C.edge);
    cv.text(fit(cv, String(b.title || '').toUpperCase(), 300, 20, 'bold'), 22, 32, 20, C.title, T({ font: 'bold' }));
    if (b.note) cv.text(fit(cv, b.note, 300, 18), W - 22, 32, 18, C.dim, T({ align: 'right' }));
    const rows = (b.rows || []).slice(0, 4), n = Math.max(1, rows.length);
    const gap = 10, cw = (W - 28 - gap * (n - 1)) / n, cy = 48, ch = H - cy - 14;
    rows.forEach((r, i) => {
        const x = 14 + i * (cw + gap);
        cv.roundRect(x, cy, cw, ch, 14, r.on ? C.on : C.cell);
        if (r.on) cv.strokeRoundRect(x, cy, cw, ch, 14, 2, r.color);
        cv.roundRect(x, cy, 8, ch, 4, r.out ? '#4a3f6e' : r.color);
        const ink = r.out ? C.dim : C.txt;
        cv.text(fit(cv, r.name, cw - 30, 19), x + 20, cy + 28, 19, ink, T());
        cv.text(fit(cv, r.big === undefined ? '' : r.big, cw - 30, 40, 'bold'), x + 20, cy + 74, 40, r.out ? C.dim : r.color, T({ font: 'bold' }));
        if (r.small) cv.text(fit(cv, r.small, cw - 30, 15), x + 20, cy + 96, 15, C.dim, T());
    });
}

/** The HUD's moment: a dark box (it hides what is under it) with the words in the player's colour. */
function drawFlash(cv, f, small) {
    const W = cv.w, H = cv.h;
    cv.roundRect(0, 0, W, H, 20, '#000000e6');
    cv.strokeRoundRect(2, 2, W - 4, H - 4, 18, 3, f.color);
    const big = small ? 40 : 48;
    const ty = f.sub ? H / 2 + big * 0.18 : H / 2 + big * 0.36;
    cv.text(fit(cv, f.text, W - 36, big, 'bold'), W / 2, ty, big, f.color, T({ font: 'bold', align: 'center' }));
    if (f.sub) cv.text(fit(cv, f.sub, W - 36, small ? 18 : 22), W / 2, ty + (small ? 30 : 36), small ? 18 : 22, '#ffffff', T({ align: 'center' }));
}

module.exports = { ClusterHud, sizeOf, drawBoard, drawFlash, BOARD, FLASH_STD, FLASH_SMALL };
