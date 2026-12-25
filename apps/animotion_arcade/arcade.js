'use strict';
/**
 * arcade.js - ANIMOTION Arcade on the centre screen: the lobby (the QR code phones scan, who has joined, the games),
 * the game being played, the results; and the phones' side of it, through link.js and the game room.
 *
 * Games only run while the car is parked: in P (or, on a car that doesn't say, under 3 km/h). As soon as the car
 * moves the game freezes, the screen says PAUSED and the phones wait; parking again carries on.
 *
 * A game (kart.js, sumo.js, draw.js) gets an api: send(p, msg), status(p, text), buzz(p, ms), mode(p) (send that
 * phone its page again), setting(key). Plain Node 8 (the car's 8.16.2).
 */
const G = require('./kit/gauges');
const R = require('./kit/record');
const { listSheet } = require('./kit/sheet');
const Car = require('./kit/car');
const qr = require('./qr');
const A = require('./art');
const { Link } = require('./link');
const Kart = require('./kart');
const Sumo = require('./sumo');
const Draw = require('./draw');
const Golf = require('./golf');
const Four = require('./four');
const Tank = require('./tank');
const Retro = require('./retro');
const XTest = require('./xtest');
const { DlTest } = require('./dltest');
const { MirTest } = require('./mirtest');
const { Mirror } = require('./mirror');
const TAB_PX = 17, TAB_PAD = 30;          // the lobby's section pills (0.10.52: five, and Settings, fit before the room's panel)
const XCloud = require('./xcloud');
const CloudView = require('./cloudview');
const { ClusterHud } = require('./cluster_hud');

const GAMES = [Kart, Sumo, Draw, Golf, Four, Tank];
const PLAYERS = { kart: '1-4 players', sumo: '1-4 players', draw: '2-4 players', golf: '1-4 players', four: '2 players', tank: '2 players' };
const STEP = 1 / 60;
const AWAY_DROP_MS = 120000;    // a phone away this long, in the lobby, gives its place back
const RESULTS_HOLD = 30;            // seconds the results stay before the lobby comes back by itself
const ORD = ['1ST', '2ND', '3RD', '4TH'];

class Arcade {
    constructor(ctx, cfg) {
        this.ctx = ctx; this.log = ctx.log;
        this.players = {};                   // slot -> { p, name, color, on }
        this.pick = 'kart'; this.section = 'party'; this.game = null; this.Game = null; this.view = 'lobby'; this.result = null; this.resultAt = 0;
        this.acc = 0; this.last = Date.now(); this.frames = 0; this.lat = {};
        this.car = new Car(ctx, ['speed', 'gear']);
        this.wasMoving = false;
        const host = process.env.MGU_ARCADE_HOST || cfg.host;
        this.link = new Link({ dataDir: ctx.dataDir, log: ctx.log, host, insecure: !!process.env.MGU_ARCADE_HOST, on: (m) => this._event(m) });
        this.retro = new Retro(this);
        this.xcloud = new XCloud(this);        // Xbox Cloud Gaming (0.10.15): sign-in, the games, a session
        this.cloud = new CloudView(this.xcloud, this);      // 0.10.28: its section on the car's screen
        this.mirror = new Mirror(this);        // Screen Mirroring (0.10.51): the iPhone's screen on the centre screen
        this.mirtest = new MirTest(this);      // the Screen Mirroring test (0.10.48): does the iPhone list and reach the car?
        this.dltest = new DlTest(this);        // the Direct link test (0.10.35): phone to car without the internet in between
        this.xtest = new XTest(this);          // the Xbox test (0.10.12): the video helper decodes a test clip, shown full screen
        this.screens = new ClusterHud(ctx, this.car);       // the game and its score on the cluster, the score and big moments on the HUD
        this.link.start();
        this.api = {
            send: (p, m) => this.link.send(Object.assign({ to: p || 0 }, m)),
            status: (p, text) => this.link.send({ to: p, t: 'status', text }),
            buzz: (p, ms) => this.link.send({ to: p, t: 'buzz', ms }),
            // a sound on a player's phone (sfxAll: every phone), made there by its name (server/arcade/phone.html, SFX): a few
            // bytes, so each controller sounds its own moments, like a real controller's speaker
            sfx: (p, s) => { if (p >= 1) this.link.send({ to: p, t: 'sfx', s }); },
            sfxAll: (s) => this.link.send({ to: 0, t: 'sfx', s }),
            mode: (p) => this._phoneMode(p),
            setting: (k) => ctx.settings.get(k),
            online: (p) => !!(this.players[p] && this.players[p].on),
            // a big moment of the game on the HUD ("ABBAS WINS ROUND 2"): cluster_hud.js
            flash: (text, color, sub) => this.screens.flash(text, color, sub),
            // a cached picture that replaces the last one (old): the renderer keeps each as a texture, so a picture that
            // changes (Draw & Guess's drawing) mustn't pile up new ones
            layer: (w, h, draw, old) => {
                if (old) {
                    R.dropLayer(old);
                    try { if (ctx.display && ctx.display.gpu) ctx.display.gpu.dropLayer(old.layerId); } catch (e) { /* renderer gone */ }
                }
                return draw ? R.makeLayer(w, h, draw, 1) : null;
            },
        };
    }

    stop() { try { this.mirror.stop('the app closing'); this.mirtest.stop('the app closing'); this.xtest.stop(); this.xcloud.stop('the app closing'); } catch (e) { /* closing */ } try { this.retro.stop(); } catch (e) { /* closing */ } try { this.screens.stop(); } catch (e) { /* closing */ } this.link.stop(); }
    /** Frames a second the screen is drawn at: the Retro games want every frame of theirs. */
    drawFps() { return this.view === 'retro' ? 60 : 30; }

    /* ---------- the car ---------- */
    /** Parked: in P and standing (under 3 km/h); on a car that doesn't report the gear, under 3 km/h; no car at all
     *  (a bench): yes. Both have to agree where both are known, so one stale signal can't let a game run on the move. */
    parked() {
        if (this.ctx.settings.get('parkedOnly') === false) return true;
        return this.parkedReading();
    }
    /** what the car's own data says (0.10.16: logged on every change, whether the setting uses it or not, to find why
     *  the car read as moving in P) */
    parkedReading() {
        const d = this.car.data();
        const slow = typeof d.speed === 'number' ? d.speed < 3 : true;
        if (d.stage) return d.stage === 'P' && slow;
        return slow;
    }

    /* ---------- the room ---------- */
    _event(m) {
        if (m.t === 'hello') {
            // the room's own list is the truth (a new room after a restart of the server has nobody from the old one)
            const was = this.players;
            this.players = {};
            (m.players || []).forEach((pl) => { this.players[pl.p] = { p: pl.p, name: pl.name, color: pl.color, on: pl.on }; });
            Object.keys(was).forEach((p) => { if (!this.players[p] && this.game && this.game.leave) this.game.leave(Number(p)); });
            Object.keys(this.players).forEach((p) => this._phoneMode(Number(p)));
            return;
        }
        const p = Number(m.p);
        if (!(p >= 1 && p <= 4)) return;
        if (m.t === 'join') {
            const was = this.players[p];
            this.players[p] = { p, name: m.name, color: m.color, on: true, awayAt: 0, snd: was ? was.snd : undefined, opus: was ? was.opus : undefined };
            this.log.info('arcade: P' + p + ' ' + m.name + (m.back ? ' back' : ' joined'));
            if (this.game && this.game.join) this.game.join(this.players[p]);
            this._lobbyAll(); this._phoneMode(p); this.retro.soundCheck();
            return;
        }
        if (m.t === 'leave') {
            if (!this.players[p]) return;
            if (m.gone) delete this.players[p]; else { this.players[p].on = false; this.players[p].awayAt = Date.now(); }
            this.log.info('arcade: P' + p + (m.gone ? ' removed' : ' left'));
            if (this.game && this.game.leave) this.game.leave(p);
            this.xcloud.padGone(p);
            this._lobbyAll(); this.retro.soundCheck();
            return;
        }
        if (m.t === 'name') { if (this.players[p]) this.players[p].name = m.name; this._lobbyAll(); return; }
        if (!this.players[p]) return;
        // the delay meter: a phone pings the car every 2 s while playing and shows the round trip; it tells us its
        // last one for the log ('cping': the game room answers plain 'ping's itself)
        if (m.t === 'cping') {
            this.link.send({ to: p, t: 'cpong', k: m.k }, true);
            const r = Number(m.rtt);
            if (r > 0 && r < 10000) { const st = this.lat[p] || (this.lat[p] = { n: 0, sum: 0, max: 0 }); st.n++; st.sum += r; if (r > st.max) st.max = r; if (m.via) st.via = m.via; }
            return;
        }
        // the Arcade's log, for the developer: player 1's phone asks, the car sends the last ~240 KB in pieces
        if (m.t === 'log') {
            if (p !== this._leader()) { this.api.send(p, { t: 'logpart', err: 'Only player 1 can download the log.' }); return; }
            if (Date.now() - (this.loggedAt || 0) < 8000) return;
            this.loggedAt = Date.now();
            this._sendLog(p);
            return;
        }
        // 0.10.6: the phone's speaker button ('snd': on or off), and "Play sound here" over a Retro gamepad ('sndhere'):
        // a Retro game's sound goes to one phone (retro.js soundCheck)
        if (m.t === 'snd') { this.players[p].snd = !!m.on; this.retro.soundCheck(); return; }
        if (m.t === 'sndhere') { this.retro.soundHere(p); return; }
        // 0.10.27: what the phone's page can play: Opus itself (WebCodecs), for an Xbox game's sound
        if (m.t === 'acap') { this.players[p].opus = !!m.opus; return; }
        // 0.10.34: a phone put in pocket mode (black screen, touches ignored: its controller and sound carry on)
        if (m.t === 'pocket') { this.log.info((this.players[p].name || ('P' + (p + 1))) + '\'s phone ' + (m.on ? 'in pocket mode' : 'out of pocket mode')); return; }
        // a Retro win counted from a phone ("WON +1" / "−" over its gamepad): the score on the cluster and the HUD
        if (m.t === 'tally') { if (this.view === 'retro') this.retro.tallyAdd(p, m.d); return; }
        // 0.10.26: an Xbox game streaming: the phones' gamepads (touch) and controllers (Bluetooth, read by the phone)
        if ((m.t === 'in' || m.t === 'xpad') && this.view === 'xcloud') { try { this.xcloud.inputMsg(p, m, 'room'); } catch (e) { this.log.warn('xbox: a controller message: ' + (e && e.message)); } return; }
        if (m.t === 'in') {
            if (this.view === 'retro') { if (this.parked()) this.retro.input(p, m.d); return; }
            if (this.game && this.view === 'game' && this.parked()) this.game.input(p, m.d);
            return;
        }
        // games sent from a phone for the Retro section (any time)
        if (m.t === 'romstart' || m.t === 'rom' || m.t === 'romend') { this.retro.message(p, m); return; }
        // the Car check (testing build): read only; the answer goes to that phone and the log
        if (m.t === 'probe') {
            if (Date.now() - (this.probedAt || 0) < 5000) return;
            this.probedAt = Date.now();
            require('./probe').check(this.ctx.dataDir, (text, links) => { this.log.info('car check:\n' + text); this.api.send(p, { t: 'probe', text, links: links || [] }); }, (l) => this.log.info(l), this.link && this.link._lookup ? this.link._lookup() : undefined);
            return;
        }
        // Xbox Cloud Gaming (0.10.15): sign-in, games and sessions (xcloud.js); a game starts only parked, from the lobby
        if (m.t === 'xbox') {
            if (m.a === 'play' && this.view !== 'lobby' && this.view !== 'xcloud') { this.api.send(p, { t: 'xbox', st: Object.assign({}, this.xcloud.st, { note: 'Go back to the Arcade\'s lobby first (a game is on).' }) }); return; }
            if (m.a === 'play' && this.mirtest.running) this.mirtest.stop('an Xbox game started');
            if (m.a === 'play' && this.mirror.running) { this.api.send(p, { t: 'xbox', st: Object.assign({}, this.xcloud.st, { note: 'Stop Screen Mirroring first.' }) }); return; }   // (the helper takes one app at a time)
            if (m.a === 'signin' && (this.view === 'lobby' || this.view === 'xcloud')) this.view = 'xcloud';
            this.xcloud.on(p, m);
            return;
        }
        // the Direct link test (0.10.35): the phone's WebRTC offer, through the video helper
        // 0.10.36: { use: true }: the phone's link for the controls during an Xbox game (xcloud.js, the helper's dpeer)
        // the Screen Mirroring test (0.10.48): { t:'mir' } starts it (or resends its lines), { stop: 1 } ends it
        if (m.t === 'mir') { if (!m.stop && this.mirror.running) { this.api.send(p, { t: 'mirror', text: 'Not now: Screen Mirroring is on.' }); return; } this.mirtest.on(p, m); return; }
        // Screen Mirroring (0.10.51): { t:'mirror' } starts it, { stop: 1 } ends it (mirror.js)
        if (m.t === 'mirror') { this.mirror.on(p, m); return; }
        if (m.t === 'sndtest') { this.mirror.speakerTest(p); return; }   // 0.10.53: the car speaker test (mirror.js)
        if (m.t === 'dl') { if (m.use) this.xcloud.dlOn(p, m); else this.dltest.on(p, m); return; }
        // the Xbox test (0.10.12): parked, from the lobby; { stop: 1 } ends it
        if (m.t === 'xtest') {
            if (m.stop) { this.xtest.stop('stopped from the phone'); return; }
            if (this.xtest.running) { this.api.send(p, { t: 'probe', text: 'The video test is already running.', links: [] }); return; }
            if (this.mirtest.running || this.mirror.running) { this.api.send(p, { t: 'probe', text: 'Not now: Screen Mirroring' + (this.mirtest.running ? ' test' : '') + ' is on.', links: [] }); return; }
            if (!this.parked()) { this.api.send(p, { t: 'probe', text: 'Park the car first: the video test shows on the car\'s screen.', links: [] }); return; }
            if (this.view !== 'lobby') { this.api.send(p, { t: 'probe', text: 'Go back to the Arcade\'s lobby first (a game is on).', links: [] }); return; }
            this.xtest.start(p);
            return;
        }
        if (m.t === 'start') { if (p === this._leader()) this.start(); return; }
        if (this.game && this.game.message && this.view === 'game' && this.parked()) this.game.message(p, m);
    }

    /** The last ~240 KB of the app's log (with the one before it if this one is short), to one phone, in pieces. */
    _sendLog(p) {
        const fs = require('fs'), path = require('path');
        const spec = this.ctx.spec || {}, file = path.join(this.ctx.dataDir || '.', (spec.id || 'animotion_arcade') + '.log');
        const KEEP = 240 * 1024, PIECE = 30000;
        let text = '';
        try { text = fs.readFileSync(file, 'utf8'); } catch (e) { /* none yet */ }
        if (text.length < KEEP) { try { text = fs.readFileSync(file + '.1', 'utf8') + text; } catch (e) { /* none */ } }
        if (text.length > KEEP) { text = text.slice(text.length - KEEP); text = text.slice(text.indexOf('\n') + 1); }
        const latest = Object.keys(this.lat).map((k) => 'P' + k + ' ' + Math.round(this.lat[k].sum / Math.max(1, this.lat[k].n)) + ' ms (max ' + Math.round(this.lat[k].max) + ')' + (this.lat[k].via === 'direct' ? ' on the direct link' : '')).join(', ');
        text = 'ANIMOTION Arcade ' + (spec.version || '') + ' log, sent ' + new Date().toISOString() + (latest ? '\nlink round trip since the last report: ' + latest : '') + '\n\n' + text;
        const n = Math.max(1, Math.ceil(text.length / PIECE));
        for (let i = 0; i < n; i++) this.api.send(p, { t: 'logpart', i, n, text: text.slice(i * PIECE, (i + 1) * PIECE) });
        this.log.info('arcade: log sent to P' + p + ' (' + Math.round(text.length / 1024) + ' KB in ' + n + ' pieces)');
    }
    /** The phones' round trips since the last call, for Retro's report: 'P1 92 ms (max 180)' (and starts again). */
    latReport() {
        const out = Object.keys(this.lat).filter((k) => this.lat[k].n).map((k) => 'P' + k + ' ' + Math.round(this.lat[k].sum / this.lat[k].n) + ' ms (max ' + Math.round(this.lat[k].max) + ')').join(', ');
        this.lat = {};
        return out;
    }

    _on() { return Object.keys(this.players).map((k) => this.players[k]).filter((pl) => pl.on).sort((a, b) => a.p - b.p); }
    _leader() { const on = this._on(); return on.length ? on[0].p : 0; }
    canStart() {
        const G0 = GAMES.find((g) => g.ID === this.pick);
        return this.link.state === 'on' && this._on().length >= G0.MIN && this.parked();
    }

    _phoneMode(p) {
        if (!this.players[p]) return;
        let m;
        if (!this.parked() && (this.view === 'game' || this.view === 'retro')) m = { mode: 'wait', text: 'Paused', sub: 'The game carries on when the car is parked.' };
        else if (this.view === 'retro') m = this.retro.phoneMode(p) || { mode: 'wait', text: 'Retro', sub: '' };
        else if (this.view === 'game' && this.game) m = this.game.phoneMode(p);
        else if (this.view === 'xcloud' && this.xcloud.playing()) m = { mode: 'pad', kind: 'xbox', text: 'Xbox · ' + this.xcloud.session.title, sub: 'Controller 1', pad: 'lr xy xbox', snd: this.retro.soundTo() === p };
        else if (this.view === 'results' && this.result) m = { mode: 'results', title: this.result.title, rows: this.result.rows.map((r) => ({ name: r.name, color: r.color, score: String(r.score) })), sub: this.result.sub };
        else {
            const G0 = GAMES.find((g) => g.ID === this.pick);
            m = { mode: 'lobby', game: this.pick, gameName: G0.NAME, players: this._on().map((pl) => ({ p: pl.p, name: pl.name, color: pl.color, on: pl.on })),
                canStart: this.section === 'party' && this.canStart(), leader: this._leader(), retro: this.section === 'retro', store: this.section === 'retro' ? this._store() : null,
                hint: this.section === 'cloud' ? 'Cloud Gaming: pick a game on the car\'s screen. This phone is the controller and the speaker.' : this.section === 'retro' ? 'Retro: pick a game on the car\'s screen, or add one of yours below.' : this.canStart() ? 'Start it here or on the car\'s screen.' : this._on().length < G0.MIN ? G0.NAME + ' needs ' + G0.MIN + ' phones.' : !this.parked() ? 'Park the car to play.' : 'Pick a game on the car\'s screen.' };
        }
        this.link.send(Object.assign({ to: p, t: 'mode', keep: true }, m));
    }
    /** The Retro section's storage, for the phone page: "48 MB of 256 MB used · 7 games" */
    _store() { const u = this.retro.usage(), F = this.retro.constructor.fmtSize; return F(u.total) + ' of ' + F(u.max) + ' used · ' + F(u.free) + ' free · ' + this.retro.lib.length + (this.retro.lib.length === 1 ? ' game' : ' games'); }
    _lobbyAll() { if (this.view !== 'game' && this.view !== 'retro') Object.keys(this.players).forEach((p) => this._phoneMode(Number(p))); }

    /* ---------- games ---------- */
    choose(id) { if (this.pick !== id) { this.pick = id; this._lobbyAll(); } }
    start() {
        if (!this.canStart() || this.view === 'game') return;
        const G0 = GAMES.find((g) => g.ID === this.pick);
        this.Game = G0;
        this.game = new G0(this.api, this._on());
        this.view = 'game'; this.acc = 0;
        this.log.info('arcade: ' + G0.NAME + ' with ' + this._on().map((x) => x.name).join(', '));
        Object.keys(this.players).forEach((p) => this._phoneMode(Number(p)));
    }
    _end() { if (this.game && this.game.dispose) { try { this.game.dispose(); } catch (e) { /* gone */ } } this.game = null; }
    quit() { this._end(); this.view = 'lobby'; this._lobbyAll(); }
    again() { this.view = 'lobby'; this.result = null; this.start(); if (this.view !== 'game') this._lobbyAll(); }
    /** The lobby's two sections: the party games, and Retro (the console games). */
    section_(id) { if (this.section !== id) { this.section = id; this._lobbyAll(); } }
    retroPlay(id) {
        if (!this.parked() || this.view === 'game') return;
        if (this.retro.play(id)) { this.view = 'retro'; this.last = Date.now(); Object.keys(this.players).forEach((p) => this._phoneMode(Number(p))); }
    }
    retroQuit() { this.retro.quit(); this.view = 'lobby'; this.section = 'retro'; this._lobbyAll(); }
    newRoom() { this.link.newRoom(); this.players = {}; }

    /** Called every frame before drawing: the game's clock, paused while the car moves; then the cluster and the HUD. */
    tick() {
        this._tick();
        if (this.view === 'lobby' && this.section === 'cloud') {
            try { this.cloud.tick(); } catch (e) { this.log.warn('cloud: ' + e.message); }
            if (Date.now() - (this.cloudLogAt || 0) > 120000) { this.cloudLogAt = Date.now(); this.cloud.logCovers(); }
        }
        let info = null;
        try {
            const b = this._board();
            if (b) {
                info = { board: b, video: null };
                const r = this.retro, c = r.core;
                if (this.view === 'retro' && c && r.frames > 0 && c.rgba && c.w) info.video = { rgba: c.rgba, w: c.w, h: c.h, aspect: r.aspect(), n: r.frames };
            }
            // 0.10.25: an Xbox game streaming: its picture's small copy (and the backdrop) each frame, on the cluster when on
            const xi = this.xcloud && this.xcloud.session ? this.xcloud.tick(Date.now()) : null;
            if (xi && this.view === 'xcloud') info = xi;
        } catch (e) { info = null; }
        this.screens.update(info);
    }

    /** What the cluster's scoreboard shows now, or null (nothing on the cluster). */
    _board() {
        if (this.view === 'game' && this.game && this.game.board) return Object.assign({ title: this.Game.NAME }, this.game.board());
        if (this.view === 'results' && this.result && this.result.rows && this.result.rows.length) {
            return { title: 'Results', note: this.result.sub || '', rows: this.result.rows.map((r, i) => ({ name: r.name, color: r.color, big: ORD[i] || '', small: String(r.score), on: i === 0 })) };
        }
        if (this.view === 'retro' && this.retro.board) return this.retro.board();
        return null;
    }

    _tick() {
        const now = Date.now();
        let dt = (now - this.last) / 1000;
        this.last = now;
        if (dt > 0.25) dt = 0.25;
        const moving = !this.parked();
        const read = this.parkedReading(), cd = this.car.data();
        const rk = read + '|' + cd.stage + '|' + (typeof cd.speed === 'number' ? Math.round(cd.speed) : cd.speed);
        if (rk !== this.parkLog) {
            this.parkLog = rk;
            this.log.info('arcade: the car reads ' + (read ? 'parked' : 'moving') + ' (stage ' + cd.stage + ', speed ' + (typeof cd.speed === 'number' ? cd.speed.toFixed(1) : cd.speed) + ', gear ' + cd.gear + ')'
                + (this.ctx.settings.get('parkedOnly') === false ? ': ignored, "Only while parked" is off' : ''));
        }
        if (moving !== this.wasMoving) {
            this.wasMoving = moving;
            this.log.info('arcade: ' + (moving ? 'car moving, paused' : 'parked again'));
            Object.keys(this.players).forEach((p) => this._phoneMode(Number(p)));
        }
        if (this.view === 'xtest' && moving) this.xtest.stop('the car moved');
        if (moving && this.xcloud.session) this.xcloud.stop('the car moved');
        if (this.view === 'results' && now - this.resultAt > RESULTS_HOLD * 1000) { this.view = 'lobby'; this._lobbyAll(); }
        // a phone away for 2 minutes while the lobby shows gives its place back (it scans again to come back)
        if (this.view === 'lobby' && now - (this.awayCheck || 0) > 5000) {
            this.awayCheck = now;
            Object.keys(this.players).forEach((k) => { const pl = this.players[k]; if (pl && !pl.on && pl.awayAt && now - pl.awayAt > AWAY_DROP_MS) this.removePlayer(pl.p, 'away for 2 minutes'); });
        }
        // covers are made only while the lobby shows (never during a game), a few milliseconds a frame
        if (this.view === 'lobby') { try { this.retro.idle(); } catch (e) { this.log.warn('retro covers: ' + (e && e.message || e)); } }
        if (this.view === 'retro') {
            this.retro.tick(dt, moving);
            if (!moving && this.retro.core && !this.retro.core.remote && this.retro.frames && this.retro.frames % 3600 === 0) this.retro.save('every minute');
            return;
        }
        if (this.view !== 'game' || !this.game || moving) return;
        this.acc += dt;
        let n = 0;
        while (this.acc >= STEP && n < 8) { this.game.step(STEP); if (this.game.tick) this.game.tick(); this.acc -= STEP; n++; }
        if (this.acc > STEP) this.acc = 0;
        if (this.game.over()) {
            this.result = this.game.result();
            const w = this.result.rows && this.result.rows[0];
            if (w && this.result.winner !== undefined) this.screens.flash(this.result.title, w.color, this.result.sub, true);
            Object.keys(this.players).forEach((p) => this.api.sfx(Number(p), Number(p) === this.result.winner ? 'champ' : 'over'));
            this.view = 'results'; this.resultAt = now; this._end();
            this.log.info('arcade: ' + this.result.title);
            Object.keys(this.players).forEach((p) => this._phoneMode(Number(p)));
        }
    }

    /* ---------- the screen ---------- */
    render(cv) {
        const bottom = G.pageBottom(cv);
        const box = { x: 14, y: 44, w: 1572, h: bottom - 50 };
        cv.fillRect(0, 0, 1600, bottom + (cv.extra || 0), A.C.bg0);
        if (this.view === 'game' && this.game) {
            this.game.draw(cv, box);
            // quit, small, top left of the side panel
            const qx = box.x + box.w - 118 - 50, qy = box.y + box.h - 58;
            cv.roundRect(qx, qy, 100, 40, 20, '#2a2050');
            cv.text('Quit', qx + 50, qy + 27, 18, A.C.txt, A.T({ align: 'center' }));
            cv.target(qx, qy, 100, 40, () => this.quit(), 'arc:quit', 20);
        } else if (this.view === 'retro') this.retro.render(cv, box);
        else if (this.view === 'xtest') this.xtest.render(cv, box);
        else if (this.view === 'mirror') this.mirror.render(cv, box);
        else if (this.view === 'xcloud') this.xcloud.render(cv, box, A);
        else if (this.view === 'results' && this.result) this._results(cv, box);
        else this._lobby(cv, box);
        if (!this.parked() && (this.view === 'game' || this.view === 'retro')) A.parkedOverlay(cv, box);
        // the header: no tabs, no badge (the activation screen's NOT ACTIVATED goes once the Arcade opens)
        // (the bench: where the touch targets are, for its scripts to tap them by name)
        if (process.env.ARCADE_TARGETS && Date.now() - (this.tgtAt || 0) > 300) {
            this.tgtAt = Date.now();
            try { require('fs').writeFileSync(process.env.ARCADE_TARGETS, JSON.stringify({ place: cv.place, t: (cv.targets || []).map((q) => [q.key, q.x, q.y, q.w, q.h]) })); } catch (e) { /* the bench's */ }
        }
        // (0.10.27: not over an Xbox game: it fills the screen; its controls come with a tap)
        if (cv.chrome && !(this.view === 'xcloud' && this.xcloud.playing()) && !(this.view === 'mirror' && this.mirror.vid)) G.frame(cv, this.ctx.theme(), [], -1, []);
    }

    _bg(cv) {
        const L = G.layer('arcade-lobby-bg', 1600, 520, (c) => {
            c.gradientRect(0, 0, 1600, 520, ['#1a0f3d', '#0d0820']);
            for (let x = 0; x < 1600; x += 48) c.line(x, 300, 800 + (x - 800) * 3, 560, 1, '#ff3fa422');
            for (let i = 0; i < 6; i++) c.line(0, 330 + i * i * 7, 1600, 330 + i * i * 7, 1, '#ff3fa422');
        });
        cv.blit(L, 0, 0);
    }

    /** 0.10.44: every setting, on the kit's settings page over the Arcade (Done closes it) */
    openSettings() {
        const d = this.ctx.display, spec = this.ctx.spec || {};
        try {
            const sh = listSheet(this.ctx.settings, 'Settings', { version: spec.version });
            sh.settings = true;
            if (d && d.openSheet && d.openSheet(sh)) { this.log.info('arcade: settings opened'); return; }
            this.log.warn('arcade: settings: the page could not be shown now');
        } catch (e) { this.log.warn('arcade: settings: ' + e.message); }
    }
    _lobby(cv, box) {
        this._bg(cv);
        const lx = box.x + 16, lw = 1000;
        cv.text('ANIMOTION', lx, box.y + 46, 44, A.C.pink, A.T({ font: 'bold' }));
        cv.text('ARCADE', lx + cv.textWidth('ANIMOTION ', 44, A.T({ font: 'bold' })), box.y + 46, 44, A.C.cyan, A.T({ font: 'bold' }));
        // the two sections: a pill each, beside the title
        const tabs = [['party', 'PARTY GAMES'], ['retro', 'RETRO'], ['cloud', 'CLOUD GAMING'], ['mirror', 'MIRROR']];   // (0.10.52: Screen Mirroring)
        let tx = lx + cv.textWidth('ANIMOTION ARCADE', 44, A.T({ font: 'bold' })) + 34;
        tabs.forEach(([id, label]) => {
            const on = this.section === id, w = cv.textWidth(label, TAB_PX, A.T({ font: 'bold' })) + TAB_PAD;   // (0.10.52: smaller, five fit before the room's panel)
            cv.roundRect(tx, box.y + 14, w, 42, 21, on ? (id === 'retro' ? A.C.yellow : id === 'cloud' ? '#3ccf4e' : id === 'mirror' ? A.C.cyan : A.C.pink) : '#24184a');
            cv.text(label, tx + w / 2, box.y + 41, TAB_PX, on ? '#0d0820' : A.C.dim, A.T({ font: 'bold', align: 'center' }));
            cv.target(tx, box.y + 14, w, 42, () => this.section_(id), 'arc:tab:' + id, 21);
            tx += w + 8;
        });
        // 0.10.44: the settings, here (the owner: "can't see settings": the Arcade has no HMI settings button), as the
        // kit's settings page drawn over this one
        { const w = cv.textWidth('SETTINGS', TAB_PX, A.T({ font: 'bold' })) + TAB_PAD;
          cv.roundRect(tx, box.y + 14, w, 42, 21, '#24184a'); cv.strokeRoundRect(tx, box.y + 14, w, 42, 21, 1.5, '#4a3a7a');
          cv.text('SETTINGS', tx + w / 2, box.y + 41, TAB_PX, A.C.dim, A.T({ font: 'bold', align: 'center' }));
          cv.target(tx, box.y + 14, w, 42, () => this.openSettings(), 'arc:settings', 21); }
        const gy = box.y + 76;
        if (this.section === 'cloud') {
            // 0.10.28: the whole width; the room as a pill top right (its QR on a tap: phones still join to play)
            this.cloud.render(cv, { x: lx - 6, y: gy - 6, w: box.x + box.w - lx, h: box.y + box.h - gy + 6 });
            const n = this._on().length, label = (this.link.room ? 'Room ' + this.link.room + ' · ' : '') + n + ' phone' + (n === 1 ? '' : 's') + (this.cloud.qrShow ? ' · close' : ' · join'), pw = cv.textWidth(label, 17, A.T({ font: 'bold' })) + 40, px = box.x + box.w - pw;
            cv.roundRect(px, box.y + 14, pw, 42, 21, n ? '#1d2620' : A.C.yellow);
            cv.text(label, px + pw / 2, box.y + 41, 17, n ? '#ffffff' : '#0d0820', A.T({ font: 'bold', align: 'center' }));
            cv.target(px, box.y + 14, pw, 42, () => { this.cloud.qrShow = !this.cloud.qrShow; }, 'arc:cloudjoin', 21);
            if (this.cloud.qrShow) this._joinPanel(cv, { x: box.x, y: box.y + 64, w: box.w, h: box.h - 64 });
            return;
        }
        if (this.section === 'mirror') { this._mirrorTab(cv, { x: lx, y: gy, w: 3 * 316 + 36, h: box.y + box.h - gy }); this._joinPanel(cv, box); return; }
        if (this.section === 'retro') {
            this.retro.library(cv, { x: lx, y: gy - 6, w: 3 * 316 + 36, h: box.y + box.h - gy - 2 });
            if (!this.parked()) cv.text('Park the car to play.', lx, box.y + box.h - 8, 20, A.C.yellow, A.T());
            this._joinPanel(cv, box);
            return;
        }
        // the party games
        const cw = 316, chh = 146, gap = 14, cy0 = gy + 8;
        GAMES.forEach((Gm, i) => {
            const x = lx + (i % 3) * (cw + 18), y = cy0 + Math.floor(i / 3) * (chh + gap), sel = this.pick === Gm.ID;
            if (sel) cv.roundRect(x - 5, y - 5, cw + 10, chh + 10, 24, A.C.pink + '66');
            cv.roundRect(x, y, cw, chh, 20, sel ? '#2a1a58' : A.C.card);
            cv.strokeRoundRect(x, y, cw, chh, 20, 2, sel ? A.C.pink : A.C.line);
            this._icon(cv, Gm.ID, x + 72, y + chh / 2);
            cv.text(Gm.NAME, x + 140, y + chh / 2 - 4, 24, A.C.txt, A.T({ font: 'bold' }));
            cv.text(PLAYERS[Gm.ID], x + 140, y + chh / 2 + 26, 17, sel ? A.C.pink : A.C.dim, A.T());
            cv.target(x, y, cw, chh, () => this.choose(Gm.ID), 'arc:game:' + Gm.ID, 20);
        });
        // start
        const ok = this.canStart(), by = cy0 + chh * 2 + gap + 16, bw = 300;
        A.button(cv, lx, by, bw, 60, 'START', { on: ok, glow: ok });
        if (ok) cv.target(lx, by, bw, 60, () => this.start(), 'arc:start', 30);
        const G0 = GAMES.find((g) => g.ID === this.pick), n = this._on().length;
        const why = this.link.state !== 'on' ? 'Connecting to the game room…' : !this.parked() ? 'Park the car to play.' : n < G0.MIN ? (G0.MIN - n) + ' more phone' + (G0.MIN - n > 1 ? 's' : '') + ' to play ' + G0.NAME : n === 1 && (G0.ID === 'kart' || G0.ID === 'sumo') ? 'Ready! The car drives the other ' + (G0.ID === 'kart' ? 'karts.' : 'bumpers.') : 'Ready to play!';
        cv.text(why, lx + bw + 24, by + 38, 22, ok ? A.C.green : A.C.dim, A.T());
        this._joinPanel(cv, box);
    }

    /** 0.10.52: Screen Mirroring's tab: what it does, the steps, and the button (the owner: "no mirror my phone option ... or on the car") */
    _mirrorTab(cv, b) {
        A.panel(cv, b.x, b.y, b.w, b.h - 6);
        const x = b.x + 36;
        cv.text('SCREEN MIRRORING', x, b.y + 58, 34, A.C.cyan, A.T({ font: 'bold' }));
        cv.text('Your iPhone\'s screen, full size on this screen. No sound yet.', x, b.y + 100, 21, A.C.txt, A.T());
        const steps = ['1   Press Start mirroring below (or "Mirror my iPhone" on your phone).', '2   On your iPhone: open Control Centre and tap Screen Mirroring.', '3   Choose ANIMOTION (with wireless CarPlay on and the car on your iPhone\'s hotspot, as in the test).'];
        steps.forEach((t, i) => cv.text(A.fit(cv, t, b.w - 72, 19), x, b.y + 150 + i * 36, 19, A.C.dim, A.T()));
        const by = b.y + b.h - 104, bw = 360, run = this.mirror.running;
        A.button(cv, x, by, bw, 64, run ? 'STOP MIRRORING' : 'START MIRRORING', { on: true, glow: !run });
        cv.target(x, by, bw, 64, () => { if (this.mirror.running) this.mirror.stop('Stop pressed on the screen'); else this.mirror.on(this._leader() || 0, { t: 'mirror' }); }, 'arc:mirror', 32);
        if (!run) {                                              // 0.10.53: the car speaker test (for the sound, stage 2)
            const tw = cv.textWidth('Test car speakers', 17, A.T({ font: 'bold' })) + 36, tx2 = b.x + b.w - tw - 30, ty2 = b.y + 30;
            cv.roundRect(tx2, ty2, tw, 40, 20, '#24184a'); cv.strokeRoundRect(tx2, ty2, tw, 40, 20, 1.5, '#4a3a7a');
            cv.text('Test car speakers', tx2 + tw / 2, ty2 + 26, 17, A.C.dim, A.T({ font: 'bold', align: 'center' }));
            cv.target(tx2, ty2, tw, 40, () => this.mirror.speakerTest(this._leader() || 0), 'arc:sndtest', 20);
            const cl = 'Sound via CarPlay: ' + (this.mirror.carplay ? 'ON (test)' : 'off');      // 0.10.54
            const cw2 = cv.textWidth(cl, 17, A.T({ font: 'bold' })) + 36, cx2 = b.x + b.w - cw2 - 30, cy2 = ty2 + 52;
            cv.roundRect(cx2, cy2, cw2, 40, 20, this.mirror.carplay ? A.C.cyan : '#24184a'); cv.strokeRoundRect(cx2, cy2, cw2, 40, 20, 1.5, '#4a3a7a');
            cv.text(cl, cx2 + cw2 / 2, cy2 + 26, 17, this.mirror.carplay ? '#0d0820' : A.C.dim, A.T({ font: 'bold', align: 'center' }));
            cv.target(cx2, cy2, cw2, 40, () => this.mirror.setCarplay(!this.mirror.carplay), 'arc:carplay', 20);
        }
        const last = this.mirror.lines.length ? this.mirror.lines[this.mirror.lines.length - 1] : '';
        if (last) cv.text(A.fit(cv, last, b.w - bw - 110, 18), x + bw + 24, by + 40, 18, A.C.dim, A.T());
    }

    /** Take a player out of the room: its place is free again; its phone says the car removed it. */
    removePlayer(p, why) {
        if (!this.players[p]) return;
        this.log.info('arcade: P' + p + ' ' + this.players[p].name + ' removed (' + why + ')');
        this.link.drop(p);
        if (this.game && this.game.leave) { try { this.game.leave(p); } catch (e) { /* the game copes */ } }
        delete this.players[p];
        this.removeAsk = 0;
        this._lobbyAll();
    }

    _joinPanel(cv, box) {
        const pw = 520, x = box.x + box.w - pw, y = box.y, h = box.h;
        A.panel(cv, x, y, pw, h);
        const url = this.link.join;
        const side = 220, qx = x + 24, qy = y + 24;
        cv.roundRect(qx, qy, side, side, 14, '#ffffff');
        if (url) {
            if (!this.qrM || this.qrM.url !== url) { try { const m = qr.encode(url); this.qrM = { url, m, runs: qr.runs(m) }; } catch (e) { this.qrM = { url, m: null }; } }
            const m = this.qrM.m;
            if (m) {
                const s = (side - 24) / m.size, ox = qx + 12, oy = qy + 12;
                this.qrM.runs.forEach((r) => cv.fillRect(ox + r[0] * s, oy + r[1] * s, r[2] * s + 0.6, s + 0.6, '#000000'));
            }
        } else cv.text(this.link.status(), qx + side / 2, qy + side / 2 + 6, 16, '#6a5f90', A.T({ align: 'center' }));
        const tx = qx + side + 22;
        cv.text('JOIN', tx, qy + 34, 30, A.C.yellow, A.T({ font: 'bold' }));
        cv.text('Scan with the', tx, qy + 66, 19, A.C.txt, A.T());
        cv.text('phone camera', tx, qy + 90, 19, A.C.txt, A.T());
        if (this.link.room) {
            cv.text('Room', tx, qy + 136, 16, A.C.dim, A.T());
            cv.text(this.link.room, tx, qy + 166, 30, A.C.txt, A.T({ font: 'bold', spacing: 2 }));
        }
        const onl = this.link.state === 'on';
        cv.circle(tx + 6, qy + 198, 6, onl ? A.C.green : A.C.yellow);
        cv.text(A.fit(cv, onl ? 'online' : this.link.status(), pw - side - 90, 16), tx + 18, qy + 204, 16, onl ? A.C.green : A.C.yellow, A.T());
        // the four places
        for (let s = 1; s <= 4; s++) {
            const pl = this.players[s], yy = qy + side + 18 + (s - 1) * 46, xx = x + 24, ww = pw - 48;
            cv.roundRect(xx, yy, ww, 38, 19, pl ? '#24184a' : '#140c2e');
            cv.circle(xx + 22, yy + 19, 10, pl ? (pl.on ? pl.color : pl.color + '55') : '#2a2050');
            cv.text(pl ? A.fit(cv, pl.name, 300, 19) + (pl.on ? '' : '  (away)') : 'Player ' + s + ': free', xx + 44, yy + 26, 19, pl ? A.C.txt : '#6a5f90', A.T());
            // remove: a tap on the × asks, a second tap removes (frees the place of a phone that left or shouldn't be there)
            if (pl) {
                const asking = this.removeAsk === s, bx = xx + ww - 34;
                if (asking) {
                    cv.roundRect(xx + ww - 150, yy + 4, 146, 30, 15, A.C.red);
                    cv.text('Tap to remove', xx + ww - 77, yy + 25, 15, '#0d0820', A.T({ font: 'bold', align: 'center' }));
                    cv.target(xx + ww - 150, yy, 150, 38, () => this.removePlayer(s, 'removed on the car'), 'arc:rm2:' + s, 15);
                } else {
                    if (s === this._leader()) cv.text('leader', bx - 12, yy + 25, 15, A.C.dim, A.T({ align: 'right' }));
                    cv.circle(bx + 14, yy + 19, 14, '#0d0820');
                    cv.text('×', bx + 14, yy + 26, 21, A.C.txt, A.T({ font: 'bold', align: 'center' }));
                    cv.target(bx - 6, yy, 40, 38, () => { const me = s; this.removeAsk = me; setTimeout(() => { if (this.removeAsk === me) this.removeAsk = 0; }, 4000); }, 'arc:rm:' + s, 15);
                }
            }
        }
        // a new room: every phone scans again (when the code has been shared too widely)
        const ny = y + h - 46;
        cv.text('New code', x + pw - 24, ny + 24, 16, '#8a7fb0', A.T({ align: 'right' }));
        cv.target(x + pw - 120, ny, 104, 36, () => this.newRoom(), 'arc:newroom', 12);
    }

    /** A game's picture on its card, about 100 px across, centred on cx, cy. */
    _icon(cv, id, cx, cy) {
        const C = A.C;
        cv.circle(cx, cy, 50, '#0d0820');
        if (id === 'kart') {
            cv.arc(cx, cy + 36, 40, 56, -62, 62, '#2a2638'); cv.arc(cx, cy + 36, 56, 60, -62, 62, C.pink); cv.arc(cx, cy + 36, 36, 40, -62, 62, '#f4efff');
            const k = (x, y, c, a) => { const ca = Math.cos(a), sa = Math.sin(a), P = (fx, fy) => [x + ca * fx - sa * fy, y + sa * fx + ca * fy]; cv.quad([P(-12, -7), P(12, -6), P(12, 6), P(-12, 7)], c); cv.circle(x, y, 3.5, '#ffffff'); };
            k(cx - 20, cy - 12, C.cyan, -0.38); k(cx + 16, cy - 16, C.pink, 0.12);
        } else if (id === 'sumo') {
            cv.circle(cx, cy, 40, '#241a4e'); cv.arc(cx, cy, 37, 40, 0, 360, C.pink);
            cv.circle(cx - 14, cy + 3, 13, C.cyan); cv.circle(cx + 15, cy - 4, 13, C.yellow);
        } else if (id === 'draw') {
            cv.roundRect(cx - 40, cy - 30, 80, 60, 8, '#ffffff');
            cv.polyline([[cx - 28, cy + 12], [cx - 16, cy - 10], [cx - 4, cy + 8], [cx + 8, cy - 12], [cx + 20, cy + 6]], 4, C.pink);
            cv.circle(cx + 26, cy - 16, 7, C.yellow);
        } else if (id === 'golf') {
            cv.roundRect(cx - 40, cy - 30, 80, 60, 14, '#155c3a');
            cv.circle(cx + 18, cy + 8, 8, '#05070a'); cv.line(cx + 20, cy + 8, cx + 20, cy - 24, 2.5, '#f4efff');
            cv.quad([[cx + 21, cy - 24], [cx + 36, cy - 19], [cx + 36, cy - 19], [cx + 21, cy - 14]], C.pink);
            cv.circle(cx - 20, cy + 10, 6, '#ffffff');
            for (let k = 1; k <= 4; k++) cv.circle(cx - 20 + k * 7, cy + 10 - k * 1, 1.8, '#ffffffaa');
        } else if (id === 'four') {
            cv.strokeRoundRect(cx - 38, cy - 32, 76, 64, 10, 3, C.cyan);
            const cols = [C.pink, C.yellow];
            for (let c = 0; c < 4; c++) for (let r = 0; r < 3; r++) cv.circle(cx - 27 + c * 18, cy - 16 + r * 18, 7, (c + r) % 3 === 0 ? cols[0] : (c * r) % 2 ? cols[1] : '#2a2050');
        } else if (id === 'tank') {
            cv.fillUnder([[cx - 46, cy + 22], [cx - 20, cy + 10], [cx + 10, cy + 18], [cx + 46, cy + 8]], cy + 40, '#3b1d6e');
            cv.roundRect(cx - 34, cy + 2, 26, 10, 4, C.pink); cv.circle(cx - 21, cy + 2, 7, C.pink); cv.line(cx - 21, cy + 2, cx - 6, cy - 10, 4, '#f4efff');
            cv.roundRect(cx + 14, cy - 4, 26, 10, 4, C.cyan); cv.circle(cx + 27, cy - 4, 7, C.cyan);
            for (let k = 0; k < 6; k++) cv.circle(cx - 2 + k * 6, cy - 20 - Math.sin(k / 5 * Math.PI) * 16, 2, '#ffd23f');
        }
    }

    _results(cv, box) {
        const r = this.result;
        this._bg(cv);
        const cx = box.x + box.w / 2;
        cv.text(r.title.toUpperCase(), cx, box.y + 66, 54, A.C.yellow, A.T({ font: 'bold', align: 'center' }));
        cv.text(r.sub, cx, box.y + 100, 20, A.C.dim, A.T({ align: 'center' }));
        r.rows.forEach((row, i) => {
            const w = 620, x = cx - w / 2, y = box.y + 124 + i * 58;
            cv.roundRect(x, y, w, 48, 16, i === 0 ? '#2a1a58' : A.C.card);
            cv.roundRect(x, y, 10, 48, 5, row.color);
            cv.text((i + 1) + '.  ' + row.name, x + 30, y + 33, 24, A.C.txt, A.T({ font: 'bold' }));
            cv.text(String(row.score), x + w - 24, y + 33, 24, i === 0 ? A.C.yellow : A.C.dim, A.T({ font: 'bold', align: 'right' }));
        });
        const by = box.y + box.h - 84, bw = 260;
        A.button(cv, cx - bw - 12, by, bw, 60, 'PLAY AGAIN', { on: this.canStart(), glow: true });
        if (this.canStart()) cv.target(cx - bw - 12, by, bw, 60, () => this.again(), 'arc:again', 30);
        A.button(cv, cx + 12, by, bw, 60, 'GAMES', { color: A.C.cyan });
        cv.target(cx + 12, by, bw, 60, () => { this.view = 'lobby'; this._lobbyAll(); }, 'arc:games', 30);
    }
}

module.exports = { Arcade, GAMES };
