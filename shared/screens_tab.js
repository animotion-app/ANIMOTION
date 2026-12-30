'use strict';
/**
 * screens_tab.js - ANIMOTION's centre-screen designs (Dec 8 2026; they were the separate Custom Screens app).
 *
 * The page's Screens tab lists the designs; opening one draws it across the whole centre screen, live from the
 * car (the cluster engine's data: rpm, speed, gear, temperatures, fuel, the drive mode and now playing), with a
 * "Menu" pill top left (and START on the Game Boi consoles) to go back to the page. A sideways swipe or the
 * design's own pill steps through the designs, as in Custom Screens.
 *
 *   const screens = new Screens(ctx, cluster)     // cluster: the cluster engine (hud.js), for its car data
 *   page.cfg.screens = screens                    // page.js: the tab, and screens.render() while one is open
 *
 * Showcase's picture or clip comes from the phone through its own relay (target "screen"), started the first
 * time a design is opened, with its files in data/screen/ (apart from the cluster's and the HUD's).
 * Settings: "screenDesign", "screenPalette" (the LCD colour), and the app's units, temperature, redline and
 * tank size. Plain Node 8 (the car's 8.16.2).
 */
const fs = require('fs');
const path = require('path');
const G = require('./kit/gauges');
const Pocket = require('./pocket');
const GameBoi = require('./gameboi_screen');
const Beerus = require('./beerus_screen');
const Mario = require('./mario_screen');
const City = require('./city_screen');
const Spider = require('./spider_screen');
const Joker = require('./dark_screen');
const Luffy = require('./nt_screen');
const Gear5 = require('./g5_screen');
const Showcase = require('./showcase_screen');
const { RoadView } = require('./road_view');
const SC = require('./showcase');
const { Relay } = require('./relay');

// the order a swipe or the design pill steps through them; colours: the tab's card swatches; theme / cat: the
// category chips it shows under (the cluster theme it goes with, page.js catChips), always: in every category
const DESIGNS = [
    { id: 'road', always: true, name: 'Road View', tag: 'the streets · traffic · your car · music', colors: ['#1c2440', '#2684ff', '#f0b088'] },
    { id: 'beerus', theme: 'bs', name: 'Beerus Space', tag: 'planets · vitals · music', colors: ['#120a3a', '#5a2bb8', '#2aa3ff'] },
    { id: 'mario', theme: 'mario', name: 'Mario', tag: 'night sky · ghosts · music', colors: ['#07102e', '#12275a', '#ffd23f'] },
    { id: 'city', theme: 'city', name: 'Batman', tag: 'skyscraper gauges · music', colors: ['#05070e', '#1b2c5c', '#ffd36a'] },
    { id: 'spider', theme: 'spider', name: 'SpiderMan', tag: 'sunset city · night in Sport · music', colors: ['#2a2350', '#e98aa6', '#ffcc64'] },
    { id: 'dark', theme: 'dark', name: 'Joker', tag: 'searchlight gauges · music', colors: ['#07050f', '#b246ff', '#39ff78'] },
    { id: 'nt', theme: 'nt', name: 'One Piece Luffy', tag: 'lantern gauges · music', colors: ['#0b0a14', '#ff6a2a', '#c4180c'] },
    { id: 'g5', theme: 'g5', name: 'One Piece Gear 5', tag: 'sunset sun · Gear 5 in Sport Plus · music', colors: ['#3a0a06', '#ff7a2a', '#b46aff'] },
    { id: 'gameboi', theme: 'gb', name: 'Game Boi', tag: 'console · vitals · music', colors: ['#b9b6c9', '#8bac0f', '#306230'] },
    { id: 'gbc', theme: 'gbc', name: 'Game Boi Charizard', tag: 'amber · melting', colors: ['#b9b6c9', '#ffb020', '#d1401a'] },
    { id: 'goku', theme: 'gbb', name: 'Game Boi Goku', tag: 'silver · blue in Sport', colors: ['#b9b6c9', '#66baff', '#1f4f86'] },
    { id: 'gbk', theme: 'gbk', name: 'Game Boi Batman', tag: 'black · bats · storm in Sport', colors: ['#141418', '#ffd433', '#090908'] },
    { id: 'gbs', theme: 'gbs', name: 'Game Boi Doctor Strange', tag: 'gold magic · portal in Sport', colors: ['#16141e', '#ffb43a', '#d696ff'] },
    { id: 'pocket', cat: 'games', name: 'Pocket Dash', tag: 'handheld · mascot', colors: ['#3a4256', '#9bbc0f', '#0f380f'] },
    { id: 'showcase', always: true, name: 'Showcase', tag: 'your picture or video', colors: ['#0d0820', '#ff3fa4', '#39ff88'] },
];
const IDS = DESIGNS.map((d) => d.id);
const BACK = [16, 14, 150, 40];                     // the Menu pill, top left
const MODE_NAME = { sport: 'SPORT', comfort: 'COMFORT', eco: 'ECO PRO' };

class Screens {
    constructor(ctx, cluster) {
        this.ctx = ctx; this.cluster = cluster;
        this.open = false;               // a design fills the screen (else the page shows)
        this.onChange = null;            // page.js: redraw
        this.relay = null; this.shows = null;
        this.road = null;                // Road View (road_view.js), made when it is first shown
    }

    get designs() { return DESIGNS; }
    current() { const d = this.ctx.settings.get('screenDesign'); return IDS.indexOf(d) >= 0 ? d : 'beerus'; }
    info(id) { return DESIGNS.find((d) => d.id === id) || DESIGNS[0]; }
    set(k, v) { if (this.ctx.settings.get(k) !== v) this.ctx.settings.set(k, v); this.kick(); }
    kick() { if (this.onChange) this.onChange(); }
    /** Show a design across the screen (id: that one, else the one picked last). */
    show(id) { if (id) this.set('screenDesign', id); this.startRelay(); this.open = true; this.kick(); }
    close() { this.open = false; if (this.road) this.road.close(); this.kick(); }
    step(k) { const i = IDS.indexOf(this.current()); this.set('screenDesign', IDS[(i + k + IDS.length) % IDS.length]); }
    /** Whether the LCD colour can be changed on this design (the plain Game Boi and Pocket Dash). */
    hasPalette(id) { return id === 'gameboi' || id === 'pocket'; }
    palettes(id) { return Object.keys(id === 'gameboi' ? GameBoi.PALETTES : Pocket.PALETTES).filter((k) => k !== 'silver' && k !== 'blue' && k !== 'batman' && k !== 'mystic' && k !== 'mysticS'); }   // Game Boi Goku's own two, Game Boi Batman's

    /** Showcase's phone relay and its picture / clip store, in data/screen/ (once). */
    startRelay() {
        if (this.relay) return;
        const ctx = this.ctx, dir = path.join(ctx.dataDir, 'screen');
        try { fs.mkdirSync(dir); } catch (e) { /* there */ }
        this.shows = new SC.MediaStore(dir, ctx.log, SC.TARGETS.screen);
        try {
            this.relay = new Relay({ dataDir: dir, log: ctx.log, target: 'screen', files: { log: Relay.appLog(ctx.dataDir, ctx.spec.id) },
                host: process.env.MGU_RELAY_HOST || undefined, kind: process.env.MGU_RELAY_KIND || undefined, insecure: !!process.env.MGU_RELAY_HOST, pageUrl: process.env.MGU_RELAY_PAGE || undefined,
                take: (kind, buf, h) => this.take(kind, buf, h) });
            this.relay.start();
        } catch (e) { ctx.log.error('screens relay: ' + (e && e.stack || e)); this.relay = null; }
    }
    take(kind, buf, h) {
        const gone = () => { if (typeof buf === 'string') { try { fs.unlinkSync(buf); } catch (e) { /* gone */ } } };
        if (kind === 'clear') { if (h && (h.what === 'pic' || h.what === 'clip')) this.shows.clear(h.what === 'pic' ? 'picture' : 'clip'); this.kick(); return null; }
        // for testing (as hud.js _relayTake): taken whatever the speed and gear, what the car read logged
        { const d = this.data() || {}; this.ctx.log.info('screens: phone upload (' + kind + '): speed ' + d.speed + ' km/h, gear ' + (d.stage || 'not known') + ', parked check ' + (this.slow() ? 'passes' : 'fails')); }
        let ok = false;
        if (kind === 'pic') ok = this.shows.savePicture(buf);
        else if (kind === 'clip' && typeof buf === 'string') ok = this.shows.takeClip(buf);
        else { gone(); return 'The centre screen takes a picture or a clip'; }
        this.kick();
        return ok ? null : 'Wrong size: update the phone page';
    }

    data() { const c = this.cluster && this.cluster.car; return c ? c.data() : null; }
    parked() { const d = this.data(); if (d && d.demo === true) return true; if (d && d.stage) return d.stage === 'P'; return !!d && typeof d.speed === 'number' && d.speed < 1; }
    /** Stopped enough to take a picture or clip: the cluster engine's own check (hud.js _parkedSlow: in P, under 5 km/h,
     *  or a slow speed that hasn't changed for 4 s), so the centre screen's QR code takes them when the cluster's does. */
    slow() {
        if (this.cluster && this.cluster._parkedSlow) return this.cluster._parkedSlow();
        const d = this.data(); return !d || d.demo === true || d.stage === 'P' || typeof d.speed !== 'number' || d.speed < 5;
    }
    /** Now playing as the designs want it (pocket.js Media.now), from the cluster engine's media state. */
    media(now, demo) {
        const m = this.cluster && this.cluster.media;
        const mi = m ? Pocket.Media.prototype.now.call(m, now) : null;
        return mi || (demo ? { title: 'NIGHT DRIVE', artist: 'THE REVS', playing: true, frac: (now / 1000 % 200) / 200, elapsed: now / 1000 % 200, total: 200 } : null);
    }

    /**
     * The fit (null: as drawn, the kit's own placement). Fit is the design as it has always shown, Fill scales it up to
     * cover the screen from the HMI's back-arrow column to its right edge and bottom; Size, Left / right and Up / down
     * on top (settings screenFit, screenScale %, screenX / screenY page px). Only on the renderer's placement (cv.place:
     * the software picture has no transform). { k, dx, dy } in page px (v' = v k + d), { s, ox, oy } for cv.xf.
     */
    fitOf(cv, bottom) {
        const pl = cv.place, st = this.ctx.settings;
        if (!pl || !pl.scale) return null;
        const num = (k, d) => { const v = Number(st.get(k)); return isFinite(v) ? v : d; };
        const fill = st.get('screenFit') === 'fill', size = num('screenScale', 100) / 100, x = num('screenX', 0), y = num('screenY', 0);
        if (!fill && size === 1 && !x && !y) return null;
        let k0 = 1;
        if (fill) k0 = Math.max(1, (pl.w - 84) / (Pocket.SW * pl.scale), (pl.h - Math.max(0, pl.oy)) / (bottom * pl.scale));
        const k = k0 * size, cx = Pocket.SW / 2, cy = bottom / 2;
        const dx = cx - cx * k + x, dy = cy - cy * k + y;
        return { k, dx, dy, s: pl.scale * k, ox: pl.ox + dx * pl.scale, oy: pl.oy + dy * pl.scale };
    }
    /** Back to the design as drawn. */
    resetFit() { ['screenFit', 'screenScale', 'screenX', 'screenY'].forEach((k) => { const it = this.ctx.settings.item(k); if (it) this.ctx.settings.set(k, it.default); }); this.kick(); }

    /** The design across the whole screen, with the Menu pill (o.preview: without it, for tools/screen_previews.py). */
    render(o) {
        const isRoad = this.current() === 'road';
        if (isRoad && !this.road) this.road = new RoadView(this.ctx, this.cluster);
        if (this.road && !isRoad) this.road.close();
        // Road View moves all the time: about 20 pictures a second are enough, the rest of the app needs the time too
        const w = isRoad && !(o && o.preview) ? this.road.wait() : 0;
        if (w > 3) return new Promise((r) => setTimeout(r, w)).then(() => (this.open ? this._render(o) : null));
        return this._render(o);
    }
    _render(o) {
        const ctx = this.ctx, s = ctx.settings, cl = this.cluster || {};
        const cv = ctx.canvas(Pocket.SW, 520);
        const bottom = G.pageBottom(cv);
        const d = this.data(), now = Date.now(), demo = !!(d && d.demo === true);
        const tank = Number(s.get('tankLitres')) || 65;
        const fuelL = typeof cl.fuelL === 'number' ? cl.fuelL : null;
        const design = this.current();
        const sport = cl.driveMode === 'sport', plus = sport && cl.driveVariant === 'plus';
        const mode = cl.driveMode ? (plus ? 'SPORT PLUS' : MODE_NAME[cl.driveMode] || null) : null;
        const opts = { design, media: this.media(now, demo), fuel: fuelL !== null ? fuelL / tank : demo ? 0.62 : null, palette: s.get('screenPalette'),
            us: s.get('units') !== 'metric', tempF: s.get('tempUnit') === 'f', redline: s.get('redline'), bottom, now,
            sport, plus, mode, preview: !!(o && o.preview), place: cv.place, relay: this.relay, parked: this.parked() };
        // "Screens: fit / size / left-right / up-down" (the owner, Dec 9 2026: fit the designs to other cars' screens, kept
        // between starts): the design is drawn whole and scaled as one picture, so nothing in it moves against anything else
        const fit = this.fitOf(cv, bottom), t0 = cv.targets.length;
        if (fit) {
            cv.fillRect(0, 0, Pocket.SW, bottom, '#000000');
            cv.xf(fit.s, fit.ox, fit.oy);
        }
        const hit = design === 'road' ? this.road.draw(cv, d, opts) : design === 'beerus' ? Beerus.draw(cv, d, opts) : design === 'mario' ? Mario.draw(cv, d, opts) : design === 'city' ? City.draw(cv, d, opts) : design === 'spider' ? Spider.draw(cv, d, opts) : design === 'dark' ? Joker.draw(cv, d, opts) : design === 'nt' ? Luffy.draw(cv, d, opts) : design === 'g5' ? Gear5.draw(cv, d, opts) : design === 'gameboi' ? GameBoi.draw(cv, d, opts)
            : design === 'gbc' ? GameBoi.draw(cv, d, Object.assign({}, opts, { palette: 'amber', charizard: true }))
                : design === 'goku' ? GameBoi.draw(cv, d, Object.assign({}, opts, { palette: sport || (o && o.preview) ? 'blue' : 'silver' }))
                : design === 'gbk' ? GameBoi.draw(cv, d, Object.assign({}, opts, { palette: 'batman', batman: true, sport: sport || !!(o && o.preview) }))
                : design === 'gbs' ? GameBoi.draw(cv, d, Object.assign({}, opts, { strange: true, sport: sport || !!(o && o.preview) }))
                : design === 'showcase' ? Showcase.draw(cv, d, Object.assign({}, opts, { media: this.shows })) : Pocket.draw(cv, d, opts);
        const tap = (b, run, key) => cv.target(b[0] - b[2], b[1] - b[2], b[2] * 2, b[2] * 2, run, key, b[2]);
        tap(hit.unitsBtn, () => this.set('units', s.get('units') === 'metric' ? 'us' : 'metric'), 'screen:units');
        if (this.hasPalette(design)) {
            const list = this.palettes(design), cur = s.get('screenPalette');
            tap(hit.styleBtn, () => this.set('screenPalette', list[(Math.max(0, list.indexOf(cur)) + 1) % list.length]), 'screen:style');
        }
        const pill = hit.designBtn;
        cv.target(pill[0], pill[1], pill[2], pill[3], () => this.step(1), 'screen:design', 13);
        // which design this is, one dot each, right of the pill
        const di = IDS.indexOf(design), dcy = pill[1] + pill[3] / 2;
        const dk = design === 'road' || design === 'beerus' || design === 'mario' || design === 'city' || design === 'spider' || design === 'dark' || design === 'nt' || design === 'g5' || design === 'showcase' || design === 'gbk' || design === 'gbs' ? '#ffffff' : '#2a2a35';
        IDS.forEach((n, i) => cv.circle(pill[0] + pill[2] + 20 + i * 18, dcy, i === di ? 5.5 : 4, i === di ? dk : dk + '55'));
        // START on the Game Boi consoles goes back too (on the others it is the design pill)
        if (hit.startBtn && hit.startBtn !== pill) cv.target(hit.startBtn[0], hit.startBtn[1], hit.startBtn[2], hit.startBtn[3], () => this.close(), 'screen:start', 13);
        if (fit) {
            // back to the page's own placement; the taps drawn under the fit moved with it
            cv.xf();
            cv.targets.slice(t0).forEach((t) => { t.x = t.x * fit.k + fit.dx; t.y = t.y * fit.k + fit.dy; t.w *= fit.k; t.h *= fit.k; if (t.r) t.r *= fit.k; });
        }
        if (o && o.preview) return ctx.ui.image('MAIN_GFX', cv);
        // back to ANIMOTION's page
        const [bx, by, bw, bh] = BACK;
        cv.roundRect(bx, by, bw, bh, bh / 2, '#0d0820cc');
        cv.strokeRoundRect(bx, by, bw, bh, bh / 2, 1.5, '#ff3fa4');
        cv.line(bx + 26, by + bh / 2, bx + 34, by + bh / 2 - 8, 3, '#ffffff');
        cv.line(bx + 26, by + bh / 2, bx + 34, by + bh / 2 + 8, 3, '#ffffff');
        cv.text('Menu', bx + 46, by + 27, 18, '#ffffff', { font: 'bold', literal: true });
        cv.target(bx, by, bw, bh, () => this.close(), 'screen:back', bh / 2);
        return ctx.ui.image('MAIN_GFX', cv);
    }
}

module.exports = { Screens, DESIGNS };
