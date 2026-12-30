'use strict';
/**
 * page.js - the app's own centre-screen page (both apps), in place of BMW's plain settings list.
 * Look: an iPhone app in retro gaming colours (Dec 5 2026, the owner's ask): iOS's shapes (grouped rounded cards,
 * a sidebar of tabs like the iPad's Settings with each icon in a coloured rounded square, pill chips, iOS switches,
 * names cut to fit) on a deep purple-black with faint scanlines, neon pink for what is picked, gold headings.
 *
 * Drawn on the kit's canvas screen (kit/runtime/display.js): on the Store's renderer it fills the screen at
 * up to 60 fps and every tap or controller press lands on a target (cv.target); without the renderer the
 * same drawing goes to the HMI as a picture. The kit's own Settings sheet (bar button) stays as the fallback.
 *
 *   new Page(ctx, hud, {
 *       title, what: 'cluster' | 'HUD',
 *       look: { name: 'Themes', style: 'hero' | 'cards', tags: { gt3: 'race dash', ... } },
 *       tabs: ['look', 'readouts', 'badge', 'map', 'alerts', 'gmeter', 'settings'],
 *       settings: ['units', 'clock', ...],          // the Settings tab's rows, in order
 *   }).start();
 *
 * Theme pictures: previews.js (shot on the bench by tools/previews.py; the centre screen can't draw our
 * cluster-render themes live). Plain Node 8 (the car's 8.16.2).
 */
const G = require('./kit/gauges');
const themes = require('./kit/themes');
const previews = require('./previews');
const sensors = require('./sensors');
const visible = require('./visible');
const badges = require('./badges');
const tz = require('./tz');
const qr = require('./qr');
const isNum = (v) => typeof v === 'number' && isFinite(v);
/** BMW dash colour's presets (oem_presets.js; the cluster app's only, so null in the HUD app). */
let OEM_PRESETS = null;
try { OEM_PRESETS = require('./oem_presets'); } catch (e) { /* the HUD app: no BMW colour tab */ }
let OEM_MODES = null;
try { OEM_MODES = require('./oem_modes'); } catch (e) { /* the HUD app */ }
/** A hue (0..359) as rgb 0..1 (oem_tint.js's; not required here: the HUD app has no oem_tint.js). */
function hueRgb(h) { const f = (n) => { const k = (n + h / 60) % 6; return 1 - Math.max(0, Math.min(k, 4 - k, 1)); }; return [f(5), f(3), f(1)].map((v) => 0.15 + 0.85 * v); }

const W = 1600, H = 520;
const A = G.withAlpha;
const C = {
    // retro arcade colours (the owner's ask, Dec 5 2026): deep purple-black, neon pink for what is picked, gold
    // headings, arcade green for what is on and live
    bg: '#0d0820', glow: '#2a1050', text: '#f4eeff', dim: '#a596cc', label: '#ffcc33', line: '#3b2f66',
    blue: '#ff3fa4', blueHi: '#ff7ac4', blueDeep: '#d61f86', live: '#39ff88', off: '#e6dcff',
    cell: '#1a1233', cell2: '#2a1f4d', green: '#2bd96b',
};
const RAIL = { x: 16, y: 54, w: 252, h: 66, gap: 8 };
const RAIL7 = { x: 16, y: 54, w: 252, h: 58, gap: 6 };     // seven tabs: a little shorter, so they fit
const RAIL8 = { x: 16, y: 54, w: 252, h: 54, gap: 5 };     // eight
const RAIL9 = { x: 16, y: 54, w: 252, h: 49, gap: 4 };     // nine
const CX = 300, CR = 1584, CW = CR - CX;
const MODES = [['inComfort', 'Comfort'], ['inSport', 'Sport'], ['inEco', 'Eco Pro']];
// a plug-in hybrid's own (Cluster Themes; shown once the car has sent a plug-in hybrid mode, or one is set)
const PHEV_MODES = [['inHybrid', 'Hybrid'], ['inElectric', 'Electric']];
const PHEV_KEY = { hybrid: 'inHybrid', electric: 'inElectric' };
const MODE_KEY = { comfort: 'inComfort', sport: 'inSport', eco: 'inEco' };
// each tab's icon sits in a rounded square of its own colour, like the iPhone's Settings
const TILE = { look: '#ff9f0a', readouts: '#7b5cff', position: '#00c2d1', map: '#2bd96b', badge: '#ff3fa4', alerts: '#ff4545',
    gmeter: '#b44dff', colours: '#b44dff', bmw: '#2f8cff', settings: '#6c5f99', phone: '#2bd96b', hud: '#ff7a1a', cluster: '#ff7a1a', screens: '#00c2d1' };
const TAB = {
    look: { icon: 'screen' },
    readouts: { name: 'Readouts', icon: 'lines' },
    position: { name: 'Position', icon: 'move' },
    map: { name: 'Map', icon: 'map' },
    badge: { name: 'Badge', icon: 'badge' },
    alerts: { name: 'Alerts', icon: 'alert' },
    gmeter: { name: 'G-meter', icon: 'gmeter' },
    colours: { name: 'Colours', icon: 'colour' },
    bmw: { name: 'BMW colour', icon: 'colour' },
    settings: { name: 'Settings', icon: 'cog' },
    phone: { name: 'Phone', icon: 'phone' },
    // the all-in-one app (Dec 5 2026): the cluster's page and the HUD's page, each with a tab that opens the other
    hud: { name: 'HUD', icon: 'screen' },
    cluster: { name: 'Cluster', icon: 'screen' },
    // ANIMOTION (Dec 8 2026): the centre-screen designs (screens_tab.js; they were the Custom Screens app)
    screens: { name: 'Screens', icon: 'screen' },
};

// the kit's own chrome (header, bar, Settings sheet) in BMW blue, to match the page
Object.assign(themes.THEMES.m_tricolour, { sel: C.blue, selText: '#ffffff', accent2: C.blueHi, bg: C.bg });

class Page {
    constructor(ctx, hud, cfg) {
        this.ctx = ctx; this.hud = hud; this.cfg = cfg;
        this.tab = cfg.tabs.filter((t) => t !== 'hud' && t !== 'cluster')[0] || cfg.tabs[0];     // not the other page's tab
        this.picker = null;              // { key, title } while a list of choices is open over the page
        this.loop = null;
        this.slotLayout = null;          // Readouts: the layout whose slots are edited (null: the one showing)
        this.slot = null;                // Readouts: the slot picked (its id)
        this.cat = sensors.CATS[0];      // Readouts: the sensor group shown
        this.series = null;              // Badge: the series shown (null: the picked model's)
        this.confirm = null;             // { title, lines, yes, run } while a question is open over the page
        this.oemEdit = null;             // BMW colour: the drive mode whose setup is edited ('': every mode's; null: the one showing)
    }

    start() {
        const ctx = this.ctx;
        // the all-in-one app's second page (cfg.host: the first): drawn by the first one's loop while it is open
        if (this.cfg.host) {
            this.loop = { kick: () => this.cfg.host.kick() };
            ctx.settings.onChange(() => this.kick());
            this.hud.onStatus(() => this.kick());
            return;
        }
        this.loop = ctx.loop('MAIN', 10, () => this.render());
        ctx.settings.onChange(() => this.kick());
        ctx.onLayout(() => this.kick());
        this.hud.onStatus(() => this.kick());
        this.render();
    }
    kick() { if (this.loop && this.loop.kick) this.loop.kick(); }

    /* ---------- settings ---------- */
    get(k) { return this.hud.setting(k); }
    set(k, v) { if (this.ctx.settings.get(k) !== v) this.ctx.settings.set(k, v); else if (this.hud.ownPick) this.hud.ownPick(k); this.kick(); }
    item(k) { return this.ctx.settings.item(k); }
    optLabel(k, v) {
        const s = this.item(k), o = s && (s.options || []).find((x) => x[0] === v);
        // Units names the temperature the Temperature setting picks (the owner, Dec 9 2026: "mph, °C, psi", not °F)
        if (o && k === 'units' && this.item('tempUnit')) return o[1].replace(/°[CF]/, this.get('tempUnit') === 'f' ? '°F' : '°C');
        return o ? o[1] : String(v);
    }
    /** a layout's short name: "Off (BMW's own cluster)" -> "BMW's own" */
    layoutName(v) {
        if (v === 'off') return "BMW's own";
        if (v === 'same') return 'Same';
        if (v === 'screentest') return 'Screen test';
        // a Sport twin (gb_sport ...): not in the list itself, so its theme's name and Sport (it showed "gbk_sport", Dec 14 2026)
        const m = /^(.+)_sport$/.exec(v || ''), l = this.optLabel('hudLayout', v);
        return m && l === v && this.optLabel('hudLayout', m[1]) !== m[1] ? this.optLabel('hudLayout', m[1]) + ' Sport' : l;
    }
    /** The drive mode cells: Comfort, Sport, Eco Pro, and Hybrid / Electric on a plug-in hybrid (Cluster Themes). */
    modes() {
        const phev = this.item('inHybrid') && (this.hud.phevSeen || this.get('inHybrid') !== 'same' || this.get('inElectric') !== 'same');
        return phev ? MODES.concat(PHEV_MODES) : MODES;
    }
    /** The key of the cell the car is in now: Hybrid / Electric when that has its own theme, else the drive mode's. */
    nowKey() {
        const pk = PHEV_KEY[this.hud.drivePhev];
        return pk && this.item(pk) && this.get(pk) !== 'same' ? pk : MODE_KEY[this.hud.driveMode];
    }
    valueText(k) {
        const s = this.item(k), v = this.get(k);
        if (!s) return '';
        if (s.type === 'bool') return v ? 'On' : 'Off';
        if (s.type === 'number' && WARN_KEYS.indexOf(k) >= 0) return warnText(k, v, sensors.imperial((x) => this.get(x), k === 'warnBoost' ? 'pressure' : 'temp'));
        if (k === 'timeZone') return tzText(v);
        if (k === 'tankLitres') return fmtInt(v) + ' L';
        if (s.type === 'number' && s.labels && s.labels[String(v)] !== undefined) return s.labels[String(v)];
        if (s.type === 'number') return k === 'shiftBefore' ? (v ? fmtInt(v) + ' rpm before' : 'At the redline') : fmtInt(v) + ' ' + (s.unit || 'rpm');
        return this.optLabel(k, v);
    }
    /** the layout showing now, else the one meant to (before cluster-render answers) */
    shownName() { return this.hud.activeName || this.hud._layoutName() || 'off'; }
    /** the layouts a theme card can show (not the calibration ones), only the picked category's (BMW's own in all) */
    looks() {
        const all = ((this.item('inSport') || {}).options || []).map((o) => o[0]);
        const cat = (this.cfg.look.cats || []).find((c) => c.id === this.lookCat);
        return cat && cat.themes ? all.filter((v) => v === 'off' || cat.themes.indexOf(v) >= 0) : all;
    }
    /**
     * The cards of a tab in pages of PER, four across in two rows (the owner, Dec 25 2026, a photo of the HUD page: "everything
     * is cramped and texts are not fitting we need to start adding swipe"): a sideways swipe (swipe()) or the pager's arrows
     * turn them. Each tab and category keeps its page while the tab is open; it opens on the page with the card picked.
     */
    pageOf(list, sel) {
        const key = this.tab + ':' + (this.lookCat || ''), n = Math.max(1, Math.ceil(list.length / PER));
        if (!this.cardPage || this.cardPage.key !== key) this.cardPage = { key, at: Math.max(0, Math.floor(Math.max(0, list.indexOf(sel)) / PER)) };
        this.cardPage.n = n;
        this.cardPage.at = Math.min(n - 1, Math.max(0, this.cardPage.at));
        return { at: this.cardPage.at, n, list: list.slice(this.cardPage.at * PER, (this.cardPage.at + 1) * PER) };
    }
    /** A sideways swipe on the page (ctx.onSwipe): the next ('left') or the previous page of cards. True when it turned one. */
    swipe(dir) { return !this.picker && !this.confirm && (this.tab === 'look' || this.tab === 'screens') && this.turnPage(dir === 'left' ? 1 : -1); }
    turnPage(d) {
        const c = this.cardPage;
        if (!c || !(c.n > 1) || c.at + d < 0 || c.at + d >= c.n) return false;
        c.at += d;
        this.kick();
        return true;
    }
    /** The pager: an arrow either side of a dot per page, w x h at x, y; nothing with a single page. */
    pager(cv, x, y, w, h) {
        const c = this.cardPage;
        if (!c || !(c.n > 1)) return;
        const aw = Math.min(72, w * 0.32);
        [[-1, x], [1, x + w - aw]].forEach(([d, ax]) => {
            const live = c.at + d >= 0 && c.at + d < c.n, cx = ax + aw / 2, cy = y + h / 2, k = d * 4, col = live ? '#ffffff' : '#ffffff30';
            cv.roundRect(ax, y, aw, h, h / 2, live ? C.cell2 : '#ffffff0a');
            cv.line(cx - k, cy - 8, cx + k, cy, 2.5, col); cv.line(cx + k, cy, cx - k, cy + 8, 2.5, col);
            if (live) cv.target(ax, y, aw, h, () => this.turnPage(d), 'page:' + (d < 0 ? 'prev' : 'next'), h / 2);
        });
        for (let i = 0; i < c.n; i++) cv.circle(x + w / 2 + (i - (c.n - 1) / 2) * 20, y + h / 2, i === c.at ? 6 : 4.5, i === c.at ? C.blue : '#ffffff50');
    }
    /** A theme's or a design's card on the Themes and Screens tabs: its picture on the left, its name and words beside it. */
    wideCard(cv, x, y, w, h, name, tag, sel, draw, run, key) {
        glass(cv, x, y, w, h, sel);
        const iw = 156, ih = iw * 0.375, tx = x + 10 + iw + 12, tw = w - iw - 34;
        draw(x + 10, y + (h - ih) / 2, iw, ih);
        const n = wrap(cv, name, 17, 'bold', tw, 2), t = wrap(cv, tag, 13, null, tw, 3);
        let ty = y + (h - (n.length * 20 + t.length * 15)) / 2 + 15;
        n.forEach((l) => { cv.text(l, tx, ty, 17, '#ffffff', { font: 'bold', literal: true }); ty += 20; });
        t.forEach((l) => { cv.text(l, tx, ty, 13, C.dim, { literal: true }); ty += 15; });
        cv.target(x, y, w, h, run, key, 16);
    }

    /**
     * The categories (cfg.look.cats: [{ id, name, themes }], the first without themes = all of them) as chips after the
     * heading at (x, y's baseline); a tap shows only that category's cards. Returns where they end.
     */
    catChips(cv, x, y, designs) {
        // the Screens tab (`designs`): not a category with no design of its own (Hybrid)
        const cats = (this.cfg.look.cats || []).filter((c) => !designs || !c.themes || designs.some((d) => d.cat === c.id || (d.theme && c.themes.indexOf(d.theme) >= 0)));
        if (!cats.length) return x;
        if (!cats.some((c) => c.id === this.lookCat)) this.lookCat = cats[0].id;
        // tighter chips when the row would reach the badges and buttons at the right (from CR - 490: Play demo, Settings,
        // ON THE CLUSTER, DEMO DATA) as more categories come (the owner, Dec 26 2026: OEM)
        const full = cats.reduce((a, c) => a + cv.textWidth(c.name, 16, { font: 'bold', literal: true }) + 34 + 10, 0);
        const tight = x + full > CR - 490, pad = tight ? Math.max(14, 34 - Math.ceil((x + full - (CR - 490)) / cats.length)) : 34, gap = tight ? 6 : 10;
        cats.forEach((c) => { x += miniChip(cv, x, FILTER_Y, c.name, c.id === this.lookCat, () => { this.lookCat = c.id; this.kick(); }, 'cat:' + c.id, true, pad) + gap; });
        return x;
    }
    /**
     * A theme or layout picked on this page (key: hudLayout or a drive mode's). The cluster panel and the HUD
     * share one screen (screen.js): when the other app is drawing, ask first whether to turn it off; yes takes
     * the screen (the other app steps aside), Cancel changes nothing. Any pick here ends our own stepping aside.
     */
    chooseLayout(key, v, all) {
        const scr = this.hud.screen;
        // all: a gallery tap while it changes with the drive mode sets Comfort, Sport and Eco together (flick between themes in one tap)
        // the all-in-one HUD: a layout picked here wins over "HUD matches the cluster" (turned off)
        if (this.item('follow') && this.get('follow') === true) this.set('follow', false);
        // the other modes' a moment later: each is kept on its own, 0.1 to 0.25 s of the change's wait on the car (Dec 28 2026)
        // (and not while the stripes are still over the cluster: his log of Dec 30 2026, 0.86 s in the middle of their opening)
        const rest = () => { if ((global.ANIMOTION_OPENING || 0) > Date.now() && (this.restWaits = (this.restWaits || 0) + 1) < 40) { clearTimeout(this.restT); this.restT = setTimeout(rest, 200); return; } this.restWaits = 0; restNow(); };
        const restNow = () => { const q = this.restPick; this.restPick = null; clearTimeout(this.restT); if (q) ['inComfort', 'inSport', 'inEco'].forEach((k) => { if (k !== q.key) this.set(k, q.v); }); };
        const put = () => {
            if (this.restPick && !(all && key !== 'hudLayout')) restNow();         // the last pick's, before this one of a single mode
            this.set(key, v);
            if (all && key !== 'hudLayout') { this.restPick = { key, v }; clearTimeout(this.restT); this.restT = setTimeout(rest, 2500); }
        };
        if (v === 'off' || !scr || !scr.otherOn()) {
            if (scr) scr.release();
            put();
            return;
        }
        const cluster = this.cfg.what === 'cluster';
        this.confirm = {
            title: scr.otherName + ' is on',
            lines: cluster
                ? ['A cluster theme and the HUD can\'t show at the same time.', 'Turn the HUD off so ' + this.layoutName(v) + ' shows?']
                : ['The HUD and a cluster theme can\'t show at the same time.', 'Turn the cluster theme off so ' + this.layoutName(v) + ' shows?'],
            yes: cluster ? 'Turn HUD off' : 'Turn theme off',
            run: () => { scr.claim(); put(); },
        };
        this.kick();
    }
    /** what the Look tab says while the other app has the screen, else null */
    yieldNote() {
        // a car without this screen (hud.js _carScreens): said on the Themes / HUD layouts tab instead of the tag line
        if (this.hud.noTarget) return this.cfg.what === 'cluster' ? 'Needs BMW\'s 12.3-inch digital cluster: not on this car' : 'This car has no head-up display';
        const scr = this.hud.screen;
        return scr && scr.yielded ? 'Off · ' + scr.otherName + ' has the screen · pick one to take it back' : null;
    }

    /** the key a tap on a theme sets: the drive mode's own while it changes with the drive mode */
    lookKey() {
        const k = this.nowKey();
        return this.get('byMode') === true && k ? k : 'hudLayout';
    }

    /* ---------- drawing ---------- */
    render() {
        // BMW's clusters changing over: this page waits, so nothing of ours holds the change up (hud.js _reveal...)
        if ((global.ANIMOTION_OPENING || 0) > Date.now()) return new Promise((r) => { const w = () => ((global.ANIMOTION_OPENING || 0) > Date.now() ? setTimeout(w, 40) : r()); setTimeout(w, 40); });
        const t0 = Date.now();
        try { return this._render(); } finally { const ms = Date.now() - t0; if (ms > 150 && (this.slowN = (this.slowN || 0) + 1) <= 20) this.ctx.log.info('page: drawn in ' + ms + ' ms (' + this.tab + ')'); }
    }
    _render() {
        if (this.locked) return this.locked.render();                      // the code was switched off: the activation screen (main.js)
        if (this.cfg.screens && this.cfg.screens.open) return this.cfg.screens.render();   // a centre-screen design fills the screen
        if (this.guest && this.guestOn) return this.guest.render();         // the all-in-one app's other page is open
        const cv = this.ctx.canvas(W, H);
        const bottom = G.pageBottom(cv);
        const h = bottom + 8;
        cv.clear(C.bg);
        // a soft purple glow at the top and faint CRT scanlines
        cv.gradientRect(0, 0, W, h, [[0, C.glow], [0.45, C.bg], [1, C.bg]]);
        for (let sy = 0; sy < h; sy += 6) cv.fillRect(0, sy, W, 2, '#ffffff05');
        const on = this.hud.activeName && this.hud.activeName !== 'off';
        const dd = this.hud.car && this.hud.car.data(), demo = dd && dd.demo;
        G.frame(cv, this.theme(), [], -1, []);      // the badges are on the page, beside Play demo (demoButton)
        this.safetyNotes();
        // the page under an open list takes no taps: the list (and a tap beside it to close) does
        const target = cv.target;
        if (this.picker || this.confirm) cv.target = function () { return this; };
        this.rail(cv, bottom);
        const body = { look: this.lookTab, readouts: this.readoutsTab, position: this.positionTab, map: this.mapTab, colours: this.coloursTab, bmw: this.bmwTab, badge: this.badgeTab, alerts: this.alertsTab, gmeter: this.gmeterTab, settings: this.settingsTab, phone: this.phoneTab, screens: this.screensTab }[this.tab];
        if (body) body.call(this, cv, bottom);
        this.demoButton(cv, [demo ? { text: dd.demoShow ? 'DEMO' : 'DEMO DATA', color: '#ffb020' } : null,
            { text: on ? 'ON THE ' + this.cfg.what.toUpperCase() : this.cfg.what.toUpperCase() + ' OFF', color: on ? '#3ddc84' : C.dim }]);
        cv.target = target;
        if (this.picker) this.drawPicker(cv, bottom);
        if (this.confirm) this.drawConfirm(cv, bottom);
        return this.ctx.ui.image('MAIN_GFX', cv);
    }
    /**
     * The cluster's safety notes, over the page (the owner, Dec 10 2026: a friend's cluster went black and needed BimmerCode
     * to wake; owners must know what to do): the welcome on a new install (BMW's own cluster until it is answered), and,
     * after the cluster dropped out on a theme, what happened and what to do if it stays black.
     */
    safetyNotes() {
        const h = this.hud;
        if (this.confirm || this.picker || this.cfg.what !== 'cluster' || !h) return;
        const help = 'Help: ' + SUPPORT;
        const black = ['If the cluster ever goes black: switch the car off, lock it and leave',
            'it for 30 minutes. Still black? Disconnect the battery for 10 minutes,',
            'or ask a garage to reset the cluster. ' + help];
        if (h.guardNotice) {
            const n = h.guardNotice, name = this.layoutName(n.name);
            h.guardNotice = null;
            this.confirm = {
                title: 'Your cluster restarted',
                lines: [name + ' was showing when the cluster dropped out, so ANIMOTION has',
                    'handed it back to BMW\'s own display for this drive. Next drive,',
                    name + ' runs in a lighter mode. Pick a theme to try one now.', ''].concat(black),
                yes: 'OK', no: false, run: () => {},
            };
            return;
        }
        if (h.waitPick && !this.welcomeLater) {
            this.confirm = {
                title: 'Welcome to ANIMOTION',
                lines: ['Before your first theme, make a backup of your car\'s coding',
                    '(BimmerCode or similar). Until you start, BMW\'s own cluster shows.', ''].concat(black),
                yes: 'Start ANIMOTION', no: 'Later', noRun: () => { this.welcomeLater = true; },
                run: () => { if (h.startThemes) h.startThemes(); },
            };
        }
    }
    /** the kit's theme with the page's own colours, so the top bar matches (retro arcade) */
    theme() { return Object.assign({}, this.ctx.theme(), { bg: C.bg, accent: C.blue, sel: C.blue, selText: '#ffffff', dim: C.dim }); }

    /**
     * "Play demo", top right on every tab: about a minute of a scripted drive on the real HUD / cluster
     * (hud.playDemo, demo_script.js), only while the car stands; "Stop demo" while it plays.
     */
    demoButton(cv, badges) {
        const hud = this.hud;
        const playing = hud.playDemo ? hud.demoPlaying() : false, why = playing || !hud.playDemo ? null : hud.demoBlocked();
        const text = playing ? 'Stop demo' : 'Play demo', h = 36, y = 44;
        const w = hud.playDemo ? cv.textWidth(text, 16, { font: 'bold', literal: true }) + 62 : 0, x = CR - w;
        // left of it, the "Settings" button and the badges (ON THE CLUSTER, DEMO DATA), once in BMW's title bar (the owner, Dec 16
        // 2026: "move settings and on the cluster next to play demo"; the kit leaves BMW's bar clear: app.json "header": "bmw")
        let lx = x - (w ? 12 : 0);
        const sw = cv.textWidth('Settings', 15, { font: 'bold', literal: true }) + 54, onSettings = this.mainPage() === this && this.tab === 'settings';
        lx -= sw;
        cv.roundRect(lx, y, sw, h, h / 2, onSettings ? C.blue : '#ffffff14');
        cv.strokeRoundRect(lx, y, sw, h, h / 2, 1, A(C.blueHi, 0.45));
        const gx = lx + 20, gy = y + h / 2;
        cv.circle(gx, gy, 7, '#ffffff'); cv.circle(gx, gy, 3, onSettings ? C.blue : '#2a1f5c');
        for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; cv.circle(gx + Math.cos(a) * 8, gy + Math.sin(a) * 8, 2.2, '#ffffff'); }
        cv.text('Settings', lx + 34 + (sw - 34) / 2 - 6, y + 24, 15, '#ffffff', { align: 'center', font: 'bold', literal: true });
        cv.target(lx, y, sw, h, () => this.openSettings(), 'page:settings', h / 2);
        (badges || []).filter(Boolean).forEach((b) => {
            const bw = cv.textWidth(b.text, 13, { font: 'bold', literal: true }) + 24, bh = 26;
            lx -= bw + 10;
            cv.roundRect(lx, y + (h - bh) / 2, bw, bh, 6, A(b.color, 0.16));
            cv.strokeRoundRect(lx, y + (h - bh) / 2, bw, bh, 6, 1, A(b.color, 0.5));
            cv.text(b.text, lx + bw / 2, y + (h - bh) / 2 + 18, 13, b.color, { align: 'center', font: 'bold', literal: true });
        });
        if (!hud.playDemo) return;
        cv.roundRect(x, y, w, h, h / 2, playing ? '#ffffff14' : why ? '#ffffff12' : C.blue);
        if (playing) cv.strokeRoundRect(x, y, w, h, h / 2, 1, A(C.blueHi, 0.6));
        const ic = why ? C.dim : '#ffffff', ix = x + 22, iy = y + h / 2;
        if (playing) cv.fillRect(ix - 6, iy - 6, 12, 12, ic);
        else cv.quad([[ix - 5, iy - 8], [ix + 8, iy], [ix + 8, iy], [ix - 5, iy + 8]], ic);
        cv.text(text, x + 36 + (w - 36) / 2 - 10, y + 24, 16, why ? C.dim : '#ffffff', { align: 'center', font: 'bold', literal: true });
        const what = this.cfg.what === 'cluster' ? 'cluster' : 'HUD';
        const info = playing ? 'Playing on the ' + what + ' · ' + Math.ceil(hud.demoLeft() / 1000) + ' s'
            : why === 'moving' ? 'Stop the car to play the demo' : why === 'off' ? 'Pick a ' + (what === 'HUD' ? 'layout' : 'theme') + ' to play the demo'
                : why ? 'The ' + what + ' is not drawing yet' : '';
        if (info) cv.text(info, CR, y + h + 18, 13, playing ? C.blueHi : C.dim, { align: 'right', literal: true });      // under the row
        if (!why) cv.target(x, y, w, h, () => { if (hud.demoPlaying()) hud.stopDemo(); else hud.playDemo(); this.kick(); }, 'demo:play', h / 2);
    }

    /** The app's first page: this one, or the page this one is the guest of (the HUD's). cfg.host alone doesn't say: after an
     *  activation the first page's host is the activation screen, which has no tabs (a customer's log, Dec 24 2026: the
     *  Settings button did nothing until the app was started again). */
    mainPage() { const h = this.cfg.host; return h && h.guest === this ? h : this; }

    /** The page's own Settings tab (General / Cluster / HUD): on the cluster's page, also from the HUD's (its host). */
    openSettings() {
        const p = this.mainPage();
        if (p.cfg.screens && p.cfg.screens.open) p.cfg.screens.close();
        p.guestOn = false; p.picker = null; p.tab = 'settings'; p.kick();
    }

    rail(cv, bottom) {
        cv.roundRect(RAIL.x - 6, 48, RAIL.w + 12, bottom - 52, 16, C.cell);
        const R = this.cfg.tabs.length > 8 ? RAIL9 : this.cfg.tabs.length > 7 ? RAIL8 : this.cfg.tabs.length > 6 ? RAIL7 : RAIL, dy = (66 - R.h) / 2;
        this.cfg.tabs.forEach((id, i) => {
            const x = R.x, y = R.y + i * (R.h + R.gap), w = R.w, h = R.h, sel = id === this.tab;
            if (sel) cv.roundRect(x, y, w, h, 12, C.blue);
            // the icon in its coloured rounded square
            const ts = Math.min(40, h - 12);
            cv.roundRect(x + 12, y + (h - ts) / 2, ts, ts, ts * 0.24, TILE[id] || C.cell2);
            icon(cv, (TAB[id] || {}).icon, x + 12 + ts / 2, y + h / 2, '#ffffff', ts / 44);
            cv.text(fit(cv, this.tabName(id), 20, 'bold', w - ts - 36), x + ts + 24, y + 30 - dy, 20, '#ffffff', { font: 'bold', literal: true });
            cv.text(fit(cv, this.tabValue(id), 14, null, w - ts - 36), x + ts + 24, y + 52 - dy * 1.5, 14, sel ? '#ffffffdd' : C.dim, { literal: true });
            cv.target(x, y, w, h, () => {
                if ((id === 'hud' || id === 'cluster') && this.cfg.pair) { this.picker = null; this.cardPage = null; this.cfg.pair.go(); this.kick(); return; }
                this.tab = id; this.picker = null; this.oemEdit = null; this.cardPage = null; this.kick();
            }, 'tab:' + id, 12);
        });
    }
    tabName(id) { return id === 'look' ? this.cfg.look.name : TAB[id].name; }
    tabValue(id) {
        if ((id === 'hud' || id === 'cluster') && this.cfg.pair) return this.cfg.pair.value();
        if (id === 'look') return this.layoutName(this.shownName());
        if (id === 'screens') return this.cfg.screens ? this.cfg.screens.info(this.cfg.screens.current()).name : '';
        if (id === 'readouts') { const l = this.editLayout(); return l ? this.layoutName(l) + ' · ' + this.hud.slotsOf(l).length + ' slots' : 'none here'; }
        if (id === 'position') {
            const p = this.hud.placeInfo();
            return (p.x || p.y ? 'moved' : 'centred') + ' · ' + Math.round(p.scale * 100) + ' %';
        }
        if (id === 'map') return this.get('mapInTheme') ? 'Waze map · on' : 'Waze map · off';
        if (id === 'badge') return badges.text(this.get('badge'), this.get('badgeBMW') === true) || 'none';
        if (id === 'alerts') { const n = WARN_KEYS.filter((k) => this.get(k) > 0).length; return n ? n + ' warning' + (n > 1 ? 's' : '') + ' on' : 'warnings off'; }
        if (id === 'gmeter') return this.optLabel('gRange', this.get('gRange')) + ' · trail ' + this.optLabel('gTrail', this.get('gTrail')).toLowerCase();
        if (id === 'colours') return this.valueText('hudTheme').replace(/ \(.*\)$/, '');
        if (id === 'bmw') return OEM_CL[this.hud.activeName] ? this.oemClText() : this.oemText(this.hud.oemUsed ? this.hud.oemUsed() : '');
        if (id === 'phone') return this.hud.relay ? (this.hud.relay.state === 'on' ? 'ready · scan to send' : this.hud.relay.state === 'offline' ? 'car offline' : 'connecting') : 'off';
        if (id === 'settings') return (this.get('units') === 'metric' ? 'km/h' : 'mph') + ' · ' + fmtInt(this.get('redline')) + ' rpm';
        return '';
    }

    /* ---------- Themes / Layouts ---------- */
    lookTab(cv, bottom) {
        if (this.cfg.look.style === 'hero') this.lookHero(cv, bottom);
        else this.lookCards(cv, bottom);
    }

    /** Cluster: the theme showing now, the drive modes beside it; every theme below in two rows. */
    lookHero(cv, bottom) {
        const shown = this.shownName();
        label(cv, CX, 70, 'Now showing');
        this.catChips(cv, CX + 140, 70);
        const pw = 523, ph = 196, px = CX, py = 82;
        this.picture(cv, shown, 'big', px, py, pw, ph);
        // right: name, tag line, the drive modes side by side
        const rx = px + pw + 28, rw = CR - rx;
        // the OEM clusters' colours, right there (the owner, Dec 27 2026: "make it obvious where you can change the colour"):
        // a Colours button with its two colours, opening BMW colour's OEM clusters section
        let nw = rw;
        if (OEM_CL[shown]) {
            const pure = (hue) => hueRgb ? '#' + hueRgb(hue).map((v) => ('0' + Math.round((v - 0.15) / 0.85 * 255).toString(16)).slice(-2)).join('') : '#ffffff';
            const a = this.get('oemClA'), b = this.get('oemClB'), bw = 150, by = py + 6;
            const bx = rx + Math.min(cv.textWidth(this.layoutName(shown), 34, { font: 'bold', literal: true }), rw - bw - 12) + 18;   // just after the name
            cv.roundRect(bx, by, bw, 38, 19, C.blue);
            [[isNum(a) && a >= 0 ? pure(a) : '#0e82fa', 0], [isNum(b) && b >= 0 ? pure(b) : '#e22740', 1]].forEach((d) => { cv.circle(bx + 20 + d[1] * 16, by + 19, 9, '#ffffff'); cv.circle(bx + 20 + d[1] * 16, by + 19, 7.5, d[0]); });
            cv.text('Colours', bx + 58, by + 25, 16, '#ffffff', { font: 'bold', literal: true });
            cv.target(bx, by, bw, 38, () => { this.tab = 'bmw'; this.bmwSec = 'oem'; this.picker = null; this.kick(); }, 'look:colours', 19);
            nw = bx - rx - 18;
        }
        cv.text(fit(cv, this.layoutName(shown), 34, 'bold', nw), rx, py + 32, 34, '#ffffff', { font: 'bold', literal: true });
        cv.text(this.yieldNote() || this.tag(shown), rx, py + 58, 17, this.yieldNote() ? '#e0a340' : C.dim, { literal: true });
        const y = this.toggleRow(cv, rx, py + 72, rw, 'Change with the drive mode', 'byMode', 46);
        if (this.get('byMode') === true) {
            // five cells on a plug-in hybrid: narrower, the one the car is in lit instead of "· now"
            const now = this.nowKey(), modes = this.modes(), cw = (rw - 12 * (modes.length - 1)) / modes.length, five = modes.length > 3;
            modes.forEach((m, i) => this.modeCell(cv, rx + i * (cw + 12), y, cw, m[1] + (m[0] === now && !five ? '  ·  now' : ''), m[0], five && m[0] === now));
        } else this.pickRow(cv, rx, y, rw, 'Theme', 'hudLayout', (v) => this.layoutName(v), 52);
        // the gallery, two rows: a tap shows that theme (in the drive mode the car is in, when it changes with it)
        const pg = this.pageOf(this.looks(), shown), gap = 12, gy = py + ph + 24, gw = (CW - gap * 3) / 4, gh = (bottom - gy - 4 - gap) / 2;
        pg.list.forEach((v, i) => this.wideCard(cv, CX + (i % 4) * (gw + gap), gy + Math.floor(i / 4) * (gh + gap), gw, gh, this.layoutName(v), this.tag(v), v === shown,
            (x, yy, w, h) => this.picture(cv, v, 'small', x, yy, w, h), () => this.chooseLayout(this.lookKey(), v, true), 'look:' + v));
        this.pager(cv, CR - 240, gy - 38, 240, 32);
    }

    /* ---------- Screens (ANIMOTION's centre-screen designs, screens_tab.js) ---------- */
    /** The designs in the category picked (the same chips as the Themes and HUD layouts tabs). */
    screenDesigns() {
        const list = this.cfg.screens.designs, cat = (this.cfg.look.cats || []).find((c) => c.id === this.lookCat);
        if (!cat || !cat.themes) return list;
        return list.filter((d) => d.always || d.cat === cat.id || (d.theme && cat.themes.indexOf(d.theme) >= 0));
    }
    /**
     * Laid out as the Themes tab (the owner, Dec 9 2026: the same layout, card size and filters as the cluster and HUD):
     * the design picked last, big, with Open and its LCD colours beside it; the category's designs below in two rows of
     * the theme cards' size. A tap on a card opens that design across the screen.
     */
    screensTab(cv, bottom) {
        const sc = this.cfg.screens;
        if (!sc) return;
        const cur = sc.current(), info = sc.info(cur);
        label(cv, CX, 70, 'Now showing');
        this.catChips(cv, CX + 140, 70, sc.designs);
        const pw = 523, ph = 196, px = CX, py = 82;
        swatch(cv, info, px, py, pw, ph, 34, true);
        cv.target(px, py, pw, ph, () => sc.show(), 'screens:big', 16);
        const rx = px + pw + 28, rw = CR - rx;
        cv.text(fit(cv, info.name, 34, 'bold', rw), rx, py + 32, 34, '#ffffff', { font: 'bold', literal: true });
        cv.text(fit(cv, info.tag, 17, null, rw), rx, py + 58, 17, C.dim, { literal: true });
        // Open: the design across the whole screen (Menu, top left, comes back here)
        const bw = 260, bh = 52, by = py + 76;
        cv.roundRect(rx, by, bw, bh, bh / 2, C.blue);
        cv.quad([[rx + 30, by + 16], [rx + 46, by + 26], [rx + 46, by + 26], [rx + 30, by + 36]], '#ffffff');
        cv.text('Open full screen', rx + 58, by + 33, 19, '#ffffff', { font: 'bold', literal: true });
        cv.target(rx, by, bw, bh, () => sc.show(), 'screens:open', bh / 2);
        if (sc.hasPalette(cur)) {
            // the LCD colours beside Open
            let x = rx + bw + 24;
            label(cv, x, by + 14, 'LCD colour');
            sc.palettes(cur).forEach((p) => { x += miniChip(cv, x, by + 22, this.optLabel('screenPalette', p).replace(/ LCD$/, ''), this.get('screenPalette') === p, () => this.set('screenPalette', p), 'screens:pal:' + p) + 8; });
        }
        this.screenFitRow(cv, rx, by + bh + 14, rw);
        // the gallery: as lookHero's cards (the same size and picture shape, the same pages)
        const all = this.screenDesigns(), pg = this.pageOf(all, all.filter((d) => d.id === cur)[0]), gap = 12, gy = py + ph + 24;
        const gw = (CW - gap * 3) / 4, gh = (bottom - gy - 4 - gap) / 2;
        pg.list.forEach((d, i) => this.wideCard(cv, CX + (i % 4) * (gw + gap), gy + Math.floor(i / 4) * (gh + gap), gw, gh, d.name, d.tag, d.id === cur,
            (x, yy, w, h) => swatch(cv, d, x, yy, w, h, 15, false), () => sc.show(d.id), 'screens:' + d.id));
        this.pager(cv, CR - 240, gy - 38, 240, 32);
    }

    /**
     * Fit the designs to this car's screen (screens_tab.js fitOf), kept in the settings so they hold between starts:
     * Fit / Fill, Size - +, the four arrows (10 px a press), Reset. One row under Open.
     */
    screenFitRow(cv, x, y, w) {
        const sc = this.cfg.screens, st = (k) => this.item(k);
        if (!st('screenScale')) return;
        label(cv, x, y + 22, 'Fit to screen');
        let cx = x + 128;
        [['fit', 'Fit'], ['fill', 'Fill']].forEach(([v, n]) => { cx += miniChip(cv, cx, y + 3, n, (this.get('screenFit') || 'fit') === v, () => this.set('screenFit', v), 'screens:fit:' + v) + 6; });
        cx += 14;
        const step = (key, d) => { const it = st(key), list = it.steps, i = list.indexOf(Number(this.get(key))), j = Math.max(0, Math.min(list.length - 1, (i < 0 ? list.indexOf(it.default) : i) + d)); this.set(key, list[j]); };
        const btn = (bx, draw, run, key) => {
            cv.roundRect(bx, y, 40, 34, 9, C.cell2);
            draw(bx + 20, y + 17);
            cv.target(bx, y, 40, 34, run, key, 9);
            return 46;
        };
        const minus = (mx, my) => cv.fillRect(mx - 8, my - 1.25, 16, 2.5, C.text);
        const plus = (mx, my) => { minus(mx, my); cv.fillRect(mx - 1.25, my - 8, 2.5, 16, C.text); };
        const tri = (dx, dy) => (mx, my) => cv.quad(dx ? [[mx + 7 * dx, my], [mx - 5 * dx, my - 7], [mx - 5 * dx, my + 7], [mx + 7 * dx, my]] : [[mx, my + 7 * dy], [mx - 7, my - 5 * dy], [mx + 7, my - 5 * dy], [mx, my + 7 * dy]], C.text);
        cx += btn(cx, minus, () => step('screenScale', -1), 'screens:size-');
        cv.text(Math.round(Number(this.get('screenScale')) || 100) + '%', cx + 26, y + 23, 16, C.text, { align: 'center', font: 'bold', literal: true });
        cx += 58;
        cx += btn(cx, plus, () => step('screenScale', 1), 'screens:size+') + 10;
        cx += btn(cx, tri(-1, 0), () => step('screenX', -1), 'screens:left');
        cx += btn(cx, tri(1, 0), () => step('screenX', 1), 'screens:right');
        cx += btn(cx, tri(0, -1), () => step('screenY', -1), 'screens:up');
        cx += btn(cx, tri(0, 1), () => step('screenY', 1), 'screens:down') + 10;
        const rw = cv.textWidth('Reset', 13, { font: 'bold', literal: true }) + 18;
        if (cx + rw <= x + w) miniChip(cv, cx, y + 3, 'Reset', false, () => sc.resetFit(), 'screens:fit:reset');
    }

    /** A drive mode's theme as a small two-line cell (name over value), a tap opens the list. */
    modeCell(cv, x, y, w, name, key, lit) {
        const h = 52;
        glass(cv, x, y, w, h, !!lit);
        cv.text(name, x + 14, y + 20, 14, C.dim, { literal: true });
        // cut to the cell (a narrow one on a plug-in hybrid), leaving room for the chevron
        let v = this.layoutName(this.get(key));
        if (cv.textWidth) while (v.length > 3 && cv.textWidth(v, 18, { font: 'bold', literal: true }) > w - 40) v = v.slice(0, -2) + '…';
        cv.text(v, x + 14, y + 42, 18, C.blueHi, { font: 'bold', literal: true });
        chevron(cv, x + w - 18, y + h / 2, C.dim);
        cv.target(x, y, w, h, () => { this.picker = { key, title: name, fmt: (v) => this.layoutName(v) }; this.kick(); }, 'set:' + key, 14);
    }

    /** HUD: a card per layout with its picture and the drive modes that show it, in pages of two rows. */
    lookCards(cv, bottom) {
        const shown = this.shownName();
        const yn = this.yieldNote();
        label(cv, CX, 70, yn || this.cfg.look.name);
        if (!yn) this.catChips(cv, CX + cv.textWidth(this.cfg.look.name.toUpperCase(), 14, { literal: true }) + 30, 70);
        const pg = this.pageOf(this.looks(), String(shown).replace(/_sport$/, '')), gap = 12, y0 = 84;
        const cw = (CW - gap * 3) / 4, ch = (bottom - y0 - 56 - 12 - gap) / 2, chip = 36;
        pg.list.forEach((v, i) => {
            const x = CX + (i % 4) * (cw + gap), y = y0 + Math.floor(i / 4) * (ch + gap), sel = v === shown || v + '_sport' === shown;
            glass(cv, x, y, cw, ch, sel);
            // its picture on the left, its name and words beside it (the small picture: the big ones of every HUD at once
            // took 28 MB on the owner's car, Dec 25 2026), the drive modes along the foot
            const ih = ch - chip - 30, iw = Math.min(150, ih / 0.624), th = iw * 0.624, tx = x + 10 + iw + 12, tw = cw - iw - 32;
            this.picture(cv, v, 'small', x + 10, y + 10 + (ih - th) / 2, iw, th);
            const n = wrap(cv, v === 'off' ? 'Off' : this.layoutName(v), 18, 'bold', tw, 2), t = wrap(cv, this.tag(v), 14, null, tw, 3);
            let ty = y + 10 + (ih - (n.length * 22 + t.length * 18)) / 2 + 16;
            n.forEach((l) => { cv.text(l, tx, ty, 18, '#ffffff', { font: 'bold', literal: true }); ty += 22; });
            t.forEach((l) => { cv.text(l, tx, ty, 14, C.dim, { literal: true }); ty += 18; });
            const my = y + ch - chip - 10;
            if (v === 'off') {
                // the off switch: BMW's own HUD in every drive mode
                cv.target(x, y, cw, ch, () => { this.set('byMode', false); this.chooseLayout('hudLayout', 'off'); }, 'look:off', 16);
                cv.text(sel ? 'HUD is off' : 'Tap to turn the HUD off', x + cw / 2, my + 24, 15, sel ? C.blueHi : C.dim, { align: 'center', literal: true });
                return;
            }
            cv.target(x, y, cw, ch - chip - 14, () => this.chooseLayout(this.lookKey(), v, true), 'look:' + v, 16);
            const mw = (cw - 20 - 2 * 8) / 3;
            MODES.forEach((m, k) => {
                const lit = this.get(m[0]) === v, mx = x + 10 + k * (mw + 8);
                cv.roundRect(mx, my, mw, chip, chip / 2, lit ? C.blue : C.cell2);
                cv.text(m[1], mx + mw / 2, my + 24, 15, lit ? '#ffffff' : C.off, { align: 'center', font: 'bold', literal: true });
                cv.target(mx, my, mw, chip, () => this.chooseLayout(m[0], lit ? 'off' : v), 'mode:' + v + ':' + m[0], chip / 2);
            });
        });
        // under the cards: switching with the drive mode, the pager, and what shows when it doesn't
        const by = y0 + 2 * ch + gap + 12, pw = pg.n > 1 ? 240 : 0;
        const half = (CW - 20 - (pw ? pw + 20 : 0)) / 2;
        this.toggleRow(cv, CX, by, half, 'Change with the drive mode', 'byMode', 50);
        this.pager(cv, CX + half + 20, by + 5, pw, 40);
        this.pickRow(cv, CR - half, by, half, this.get('byMode') ? 'Otherwise' : 'Layout', 'hudLayout', (v) => this.layoutName(v), 50);
    }

    tag(v) { return v === 'off' ? 'stock ' + this.cfg.what : (this.cfg.look.tags || {})[v] || ''; }

    /** A theme's picture (black when there is none: BMW's own, or a build without previews). */
    picture(cv, name, size, x, y, w, h) {
        cv.roundRect(x, y, w, h, 10, '#000000');
        const p = name !== 'off' && previews.get(name, size);
        if (p) cv.image(p.id, x, y, w, h);
        else cv.text(fit(cv, name === 'off' ? "BMW's own " + this.cfg.what : this.layoutName(name), 16, null, w - 16), x + w / 2, y + h / 2 + 6, 16, C.dim, { align: 'center', literal: true });
        cv.strokeRoundRect(x, y, w, h, 10, 1, '#ffffff10');
    }

    /* ---------- Readouts ---------- */
    /** the layouts that have readout slots */
    slotLayouts() { return this.looks().filter((v) => v !== 'off' && this.hud.slotsOf(v).length); }
    /** the layout the Readouts tab edits: the one picked there, else the one showing, else the first with slots */
    editLayout() {
        const ls = this.slotLayouts();
        if (this.slotLayout && ls.indexOf(this.slotLayout) >= 0) return this.slotLayout;
        const shown = this.shownName();
        return ls.indexOf(shown) >= 0 ? shown : ls[0] || null;
    }
    sensorText(sn) {
        if (!sn) return '--';
        const u = this.hud.sensorUnit(sn), v = this.hud.sensorValue(sn);
        return v + (sn.suffix && u.charAt(0) === '°' ? u : u ? ' ' + u.toLowerCase().replace(/^°/, '°') : '');
    }

    /** Numbered slots of a layout with what each shows (live) on the left; the sensors to pick from on the right. */
    readoutsTab(cv, bottom) {
        const lay = this.editLayout();
        if (!lay) { label(cv, CX, 70, 'Readouts'); note(cv, CX, 110, ['None of these ' + this.cfg.look.name.toLowerCase() + ' has readout slots.']); return; }
        const slots = this.hud.slotsOf(lay);
        if (!slots.some((x) => x.id === this.slot)) this.slot = slots[0].id;
        // which layout: chips; Reset on the right
        label(cv, CX, 70, this.layoutName(lay) + ' · readout slots');
        let cx = CX;
        this.slotLayouts().forEach((v) => { cx += chip(cv, cx, 82, this.layoutName(v), v === lay, () => { this.slotLayout = v; this.kick(); }, 'slots:' + v) + 8; });
        const rw = cv.textWidth('Reset slots', 16, { font: 'bold', literal: true }) + 30;
        chip(cv, CX + 700 - rw, 82, 'Reset slots', false, () => { slots.forEach((x) => this.hud.setSlot(lay, x.id, null)); this.kick(); }, 'slots:reset');
        // the slots
        // more than 8 slots (Dyno's 13): two columns of compact rows, the name and value only
        const lw = 700, two = slots.length > 8, per = two ? Math.ceil(slots.length / 2) : slots.length;
        const sw = two ? (lw - 8) / 2 : lw, rh = Math.min(56, Math.floor((bottom - 132) / per) - 6);
        slots.forEach((sl, i) => {
            const x = CX + (two && i >= per ? sw + 8 : 0), y = 130 + (i % per) * (rh + 6);
            const sel = sl.id === this.slot, sn = this.hud.slotSensor(lay, sl.id, slots);
            glass(cv, x, y, sw, rh, sel);
            cv.circle(x + 26, y + rh / 2, 14, sel ? C.blue : A(C.blue, 0.75));
            cv.text(String(i + 1), x + 26, y + rh / 2 + 6, 15, '#ffffff', { align: 'center', font: 'bold', literal: true });
            if (two) {
                cv.text(sn ? sn.head : '--', x + 50, y + rh / 2 - 1, 17, '#ffffff', { font: 'bold', literal: true });
                cv.text(sl.where || '', x + 50, y + rh / 2 + 16, 13, C.dim, { literal: true });
                cv.text(this.sensorText(sn), x + sw - 32, y + rh / 2 + 6, 17, C.live, { align: 'right', font: 'bold', literal: true });
            } else {
                cv.text(sn ? sn.name : '--', x + 60, y + rh / 2 - 1, 19, '#ffffff', { font: 'bold', literal: true });
                cv.text(sl.where || '', x + 60, y + rh / 2 + 18, 14, C.dim, { literal: true });
                cv.text(this.sensorText(sn), x + sw - 40, y + rh / 2 + 7, 20, C.live, { align: 'right', font: 'bold', literal: true });
            }
            chevron(cv, x + sw - 18, y + rh / 2, C.dim);
            cv.target(x, y, sw, rh, () => { this.slot = sl.id; if (sn) this.cat = sn.cat; this.kick(); }, 'slot:' + sl.id, 14);
        });
        // the sensors for the picked slot
        const px = CX + lw + 24, pw = CR - px, py = 82, ph = bottom - py - 4;
        cv.card(px, py, pw, ph, 16, [[0, '#ffffff0b'], [1, '#ffffff03']]);
        cv.strokeRoundRect(px, py, pw, ph, 16, 1, C.line);
        const n = slots.findIndex((x) => x.id === this.slot) + 1, cur = this.hud.slotSensor(lay, this.slot, slots);
        label(cv, px + 20, py + 32, 'Slot ' + n + ' · pick a sensor');
        let kx = px + 20;
        sensors.CATS.forEach((c) => { kx += chip(cv, kx, py + 46, c, c === this.cat, () => { this.cat = c; this.kick(); }, 'cat:' + c) + 6; });
        const list = sensors.LIST.filter((x) => x.cat === this.cat), lh = Math.min(48, Math.floor((ph - 100) / list.length));
        list.forEach((sn, i) => {
            const y = py + 94 + i * lh, sel = cur && cur.id === sn.id;
            if (sel) cv.roundRect(px + 10, y, pw - 20, lh - 4, 10, A(C.blue, 0.35));
            else if (i) cv.fillRect(px + 20, y - 2, pw - 40, 1, C.line);
            cv.text(sn.name, px + 24, y + lh / 2 + 4, 18, sel ? '#ffffff' : C.text, { font: sel ? 'bold' : 'label', literal: true });
            cv.text(this.sensorText(sn), px + pw - 24, y + lh / 2 + 4, 17, sel ? '#ffffff' : C.dim, { align: 'right', literal: true });
            cv.target(px + 10, y, pw - 20, lh - 4, () => { this.hud.setSlot(lay, this.slot, sn.id); this.kick(); }, 'sensor:' + sn.id, 10);
        });
    }

    /* ---------- Position (HUD) ---------- */
    /** The whole HUD on black, the part seen through the windshield dashed, the layout where it sits now; move pad and size. */
    positionTab(cv, bottom) {
        const shown = this.shownName(), p = this.hud.placeInfo();
        // a Sport twin ("city_sport") by its layout's name and Sport
        const sp = /_sport$/.test(shown || '') ? shown.replace(/_sport$/, '') : null;
        label(cv, CX, 70, (shown === 'off' ? 'HUD' : sp ? this.layoutName(sp) + ' Sport' : this.layoutName(shown)) + ' · where it sits on the glass');
        const k = Math.min(0.9, (bottom - 96) / 480), bw = 800 * k, bh = 480 * k, bx = CX, by = 84;
        cv.card(bx - 10, by - 10, bw + 20, bh + 20, 18, [[0, '#ffffff0b'], [1, '#ffffff03']]);
        cv.roundRect(bx, by, bw, bh, 10, '#000000');
        const pic = shown !== 'off' && previews.get(shown, 'full');
        if (pic) {
            // the picture is the whole 800x480 HUD with the layout unmoved: move it, and scale it about the layout's centre
            const b = p.box, cx = b.w ? b.x + b.w / 2 : 400, cy = b.h ? b.y + b.h / 2 : 240;
            // a part of the layout (its box in the unmoved layout, or the whole HUD) where its move and size put it
            const draw = (xf, part) => {
                const im = part ? previews.crop(shown, part) : pic, r = part ? (im && im.rect) : { x: 0, y: 0, w: 800, h: 480 };
                if (!im || !r) return;
                cv.clip(bx, by, bw, bh);
                cv.image(im.id, bx + (cx + xf.scale * (r.x - cx) + xf.x) * k, by + (cy + xf.scale * (r.y - cy) + xf.y) * k, r.w * k * xf.scale, r.h * k * xf.scale);
                cv.noclip();
            };
            // with Waze's window in Sport the rev bar sits above it on its own (hud.js placeInfo: band), the rest beside it:
            // each cut out of the picture and drawn apart (no clip needed: the bench's software drawing ignores clips)
            draw(p, p.band ? p.part : null);
            if (p.band) draw(p.band, p.band.part);
        } else cv.text(shown === 'off' ? "BMW's own HUD" : 'no picture', bx + bw / 2, by + bh / 2 + 7, 18, C.dim, { align: 'center', literal: true });
        if (p.wz) {
            // Waze's map on the HUD now: its window where the HUD puts it, moved and sized with the rest (hud.js _wzGeom)
            const r = p.wz;
            cv.roundRect(bx + r.x * k, by + r.y * k, r.w * k, r.h * k, 6, '#0d1a26');
            cv.strokeRoundRect(bx + (r.x - 4) * k, by + (r.y - 4) * k, (r.w + 8) * k, (r.h + 8) * k, 8, 2, r.line);
            cv.text('Waze · ' + r.pct + ' %', bx + (r.x + r.w / 2) * k, by + (r.y + r.h / 2) * k + 7, 18, A(r.line, 0.9), { align: 'center', font: 'bold', literal: true });
        }
        const v = visible.HUD_WINDOW;
        dashed(cv, bx + v.x * k, by + v.y * k, v.w * k, v.h * k, A(C.blueHi, 0.9));
        cv.strokeRoundRect(bx, by, bw, bh, 10, 1, '#ffffff14');
        // the pad
        // with Waze's row too (hud.js wzHud) the pad is a little smaller, so the column still ends where it did
        const wz = !!(this.hud.wzHud && this.item('wazeOnHud'));
        const rx = bx + bw + 60, pad = wz ? 66 : 84, gap = 10, mx = rx + pad + gap, my = by + 40;
        // the view showing now (hud.js posView): with Waze's window, or without it; each keeps its own place and size
        const K = p.view === 'wz' ? { x: 'wzX', y: 'wzY', s: 'wzScale' } : { x: 'hudX', y: 'hudY', s: 'hudScale' };
        label(cv, rx, my - 14, p.view === 'wz' ? 'Move · with Waze' : this.item('wzX') ? 'Move · without Waze' : 'Move');
        const step = (dx, dy) => () => {
            if (dx) this.set(K.x, clampStep(this.item(K.x), (this.get(K.x) || 0) + dx));
            if (dy) this.set(K.y, clampStep(this.item(K.y), (this.get(K.y) || 0) + dy));
        };
        padBtn(cv, mx, my, pad, 'up', step(0, -10), 'move:up');
        padBtn(cv, rx, my + pad + gap, pad, 'left', step(-10, 0), 'move:left');
        padBtn(cv, mx, my + pad + gap, pad, 'centre', () => { this.set(K.x, 0); this.set(K.y, 0); }, 'move:centre');
        padBtn(cv, mx + pad + gap, my + pad + gap, pad, 'right', step(10, 0), 'move:right');
        padBtn(cv, mx, my + 2 * (pad + gap), pad, 'down', step(0, 10), 'move:down');
        const sy = my + 3 * (pad + gap) + 16, w = CR - rx;
        const xy = 'x ' + (p.mx !== undefined ? p.mx : p.x) + '  y ' + (p.my !== undefined ? p.my : p.y);
        // Game Boi Batman's HUD: its roaming bats on or off right here (the owner, Dec 14 2026: "a togglable quick setting")
        // (beside the move pad, where there is room with Waze's rows too)
        if (/^gbk/.test(shown || '') && this.item('gbkBats')) { const bx2 = rx + 3 * (pad + gap) + 14; this.toggleRow(cv, bx2, my, CR - bx2, 'Bats', 'gbkBats', 50); }
        if (!wz) {
            this.stepRow(cv, rx, sy, w, 'Size', K.s, (val) => val + ' %');
            cv.text(xy, rx, sy + 92, 16, C.dim, { literal: true });
            note(cv, rx, sy + 122, ['The dashed frame is the part of the HUD you can see.', 'Every tap moves the real HUD right away.']);
            return;
        }
        // Waze's map on the HUD (hud.js, waze_hud.js): its window's size, or our HUD hidden while it shows; the move and
        // the size move and size Waze's window with the rest (the owner, Dec 13 2026)
        let ny = this.stepRow(cv, rx, sy, w, 'Size', K.s, (val) => val + ' %', 50);
        // Waze's own switch for its map on the HUD (hud.js _wzShowFollow), then how ours goes with it
        if (this.item('wazeShow')) ny = this.toggleRow(cv, rx, ny, w, 'Waze\'s map on the HUD', 'wazeShow', 50);
        ny = this.pickRow(cv, rx, ny, w, 'With Waze', 'wazeOnHud', (val) => ({ big: 'Big window', small: 'Small window', hide: 'Hide our HUD' })[val] || val, 50);
        cv.text(xy + (p.wz ? '  ·  Waze ' + p.wz.pct + ' %' : this.item('wzX') ? '  ·  view without Waze' : '') + '  ·  dashed: the part you can see', rx, ny + 20, 16, C.dim, { literal: true });
    }

    /* ---------- Map (cluster) ---------- */
    mapTab(cv) {
        label(cv, CX, 70, 'Navigation map on the cluster');
        let y = 84;
        const w = CW * 0.6;
        y = this.toggleRow(cv, CX, y, w, 'Show Waze map inside the theme', 'mapInTheme');
        // live state from waze.js: the map showing, waiting, the Waze app busy, Waze on Cluster missing
        const info = this.hud.waze ? this.hud.waze.info() : { text: 'Not available in this app', up: false, ok: false };
        let text = info.text;
        if (this.get('mapInTheme') && !this.hud.mapLayout && this.hud.activeName !== 'off') text = 'This theme has no map window';
        glass(cv, CX, y, w, 46, false);
        cv.circle(CX + 26, y + 23, 7, info.up ? C.live : info.ok ? C.dim : '#e0a340');
        cv.text(text, CX + 46, y + 30, 18, info.up ? C.live : C.text, { literal: true });
        y += 54;
        // the owner (Dec 11 2026): the text named Custom Clusters' themes; every ANIMOTION theme has the window
        note(cv, CX, y + 26, [
            'Every ANIMOTION theme has a window for Waze\'s map, each opening its own way: Game Boi\'s',
            'console widens, Beerus steps aside, Batman\'s searchlight and SpiderMan\'s web open it.',
            'On: the window stays open whenever Waze has a map to show.',
            'Off: a short press of the BC button opens or closes it; hold BC for the next theme.',
            'Three quick presses of BC turn Waze\'s map on the HUD on or off.',
            'With the window shut the map waits out of sight, so themes keep loading quickly.',
            'Needs robertnisipeanu\'s Maps on cluster (waze-on-cluster 0.14.5 or newer)',
            'with cluster-render 0.8.2 or newer.',
        ]);
    }

    /* ---------- BMW colour (cluster) ---------- */
    /** The Presets style's pick (oemPreset), M fade when unknown, and its name. */
    presetKey() { const v = this.oemGet('oemPreset'); return OEM_PRESETS && OEM_PRESETS.PRESETS[v] ? v : 'mfade'; }
    presetName() { return OEM_PRESETS ? OEM_PRESETS.PRESETS[this.presetKey()].name : 'M fade'; }
    /** The setup the tab edits: the drive mode picked on it, else the one the dash uses now ('': every mode's). */
    oemSlot() {
        const M = this.hud.oemModes;
        return !M ? '' : this.oemEdit !== null ? this.oemEdit : this.hud.oemUsed();
    }
    /** A choice as the setup being edited has it (a mode without its own: the one it follows). */
    oemGet(k, slot) {
        const M = this.hud.oemModes, sl = slot === undefined ? this.oemSlot() : slot;
        const v = M && sl ? M.get(M.used(sl, sl), k) : undefined;
        return v === undefined ? this.get(k) : v;
    }
    /** A choice made: the setting (every mode's), or the drive mode's own setup, which starts as a copy of what it showed. */
    oemSet(k, v) {
        const sl = this.oemSlot();
        if (!sl) { this.set(k, v); return; }
        const base = {};
        OEM_MODES.KEYS.forEach((x) => { base[x] = this.oemGet(x, sl); });
        this.oemEdit = sl;
        this.hud.oemModes.set(sl, k, v, base);
        this.kick();
    }
    /** A setup in words: "Purple · Hue fade". */
    oemText(slot) {
        const h = this.oemGet('oemTint', slot), st = this.oemGet('oemStyle', slot), P = OEM_PRESETS && OEM_PRESETS.PRESETS[this.oemGet('oemPreset', slot)];
        const mf = st === 'mfade' ? ' · ' + (P ? P.name : 'M fade') : st === 'hue' ? ' · Hue fade' : '', s = this.item('oemTint');
        return (isNum(h) && h >= 0 ? (s && s.labels && s.labels[String(h)]) || String(h) : mf ? 'white' : 'white (BMW\'s own)') + mf;
    }
    /** The drive modes that can have a setup: Hybrid and Electric on a plug-in hybrid only (or once one is kept). */
    oemSlots() {
        const M = this.hud.oemModes, ph = this.hud.phevSeen || !!this.hud.drivePhev || M.has('hybrid') || M.has('electric');
        return OEM_MODES.SLOTS.filter((s) => ph || (s[0] !== 'hybrid' && s[0] !== 'electric'));
    }
    /** The row over the tab: every mode, then each drive mode; a dot in its colour on those with their own, the car's now ringed. */
    oemModeRow(cv, x, y, rgb, maxX) {
        const M = this.hud.oemModes, cur = this.oemSlot(), now = this.hud.oemSlot(), all = [['', 'All modes']].concat(this.oemSlots());
        // smaller words when the row would reach maxX (the demo badges; BMW colour's section chips come first)
        const need = (f) => all.reduce((t, s) => t + cv.textWidth(s[1], f, { font: 'bold', literal: true }) + 30 + (s[0] && M.has(s[0]) ? 18 : 0) + 8, 0);
        const fs0 = maxX && x + need(16) > maxX ? (x + need(14) > maxX ? 12 : 14) : 16;
        all.forEach((s) => {
            const own = !!s[0] && M.has(s[0]), on = s[0] === cur, fs = fs0, h = 38, d = own ? 18 : 0;
            const w = cv.textWidth(s[1], fs, { font: 'bold', literal: true }) + 30 + d;
            cv.roundRect(x, y, w, h, h / 2, on ? C.blue : C.cell2);
            if (s[0] && s[0] === now) cv.strokeRoundRect(x + 1, y + 1, w - 2, h - 2, h / 2 - 1, 2, C.live);
            if (own) {
                const t = this.oemGet('oemTint', s[0]);
                cv.circle(x + 21, y + h / 2, 8, '#ffffff'); cv.circle(x + 21, y + h / 2, 6.5, isNum(t) && t >= 0 ? rgb(t) : '#f2f4f7');
            }
            cv.text(s[1], x + (w + d) / 2, y + 25, fs, on ? '#ffffff' : C.off, { align: 'center', font: 'bold', literal: true });
            cv.target(x, y, w, h, () => { this.oemEdit = s[0]; this.kick(); }, 'bmwmode:' + (s[0] || 'all'), h / 2);
            x += w + 8;
        });
        return x;
    }
    /** The theme a drive mode shows ("off": BMW's own cluster, the only place the colour is). */
    oemTheme(slot) {
        if (this.get('byMode') !== true) return this.get('hudLayout');
        const pk = PHEV_KEY[slot], v = pk && this.item(pk) ? this.get(pk) : 'same';
        return pk && v !== 'same' ? v : this.get(MODE_KEY[slot === 'sportplus' ? 'sport' : pk ? 'comfort' : slot] || 'hudLayout') || this.get('hudLayout');
    }
    /** The BMW colour tab's section: the OEM clusters while one is showing, else BMW's own dash (until one is picked). */
    bmwSection() { return this.bmwSec || (OEM_CL[this.hud.activeName] ? 'oem' : 'dash'); }
    /** The OEM clusters' two colours in words: "Purple · Orange" (or BMW's own). */
    oemClText() {
        const s = this.item('oemFadeA'), lab = (k) => { const v = this.get(k); return isNum(v) && v >= 0 ? (s && s.labels && s.labels[String(v)]) || String(v) : null; };
        const a = lab('oemClA'), b = lab('oemClB');
        return a || b ? (a || 'BMW blue') + ' · ' + (b || 'BMW red') : 'BMW\'s own colours';
    }
    /**
     * BMW colour, OEM clusters: the colours of ID8 and ID8 Track. BMW's blue (the plates, the speed side, the M stripes'
     * blues) and BMW's red (the rev side, its band and lines) each take a colour from the wheel, or stay BMW's own; the
     * whites, greys and yellows stay. A small ID8 beside it in the colours picked; the cluster changes at once.
     */
    oemClTab(cv, bottom, x0) {
        const ed = this.oemClEdit === 'B' ? 'B' : 'A', key = ed === 'A' ? 'oemClA' : 'oemClB';
        const val = (k) => { const v = this.get(k); return isNum(v) && v >= 0 ? v : -1; }, h = val(key), on = h >= 0;
        const hex = (c) => '#' + c.map((v) => ('0' + Math.round(Math.max(0, Math.min(255, v))).toString(16)).slice(-2)).join('');
        const pure = (hue) => hueRgb ? hueRgb(hue).map((v) => Math.round((v - 0.15) / 0.85 * 255)) : [255, 255, 255];
        // which colour: BMW's blue or its red, each with a dot of what it is now
        let x = x0 || CX;
        [['A', 'Blue parts', [14, 130, 250]], ['B', 'Red parts', [226, 39, 64]]].forEach((o) => {
            const v = val(o[0] === 'A' ? 'oemClA' : 'oemClB'), w = cv.textWidth(o[1], 16, { font: 'bold', literal: true }) + 64, sel = ed === o[0];
            cv.roundRect(x, FILTER_Y, w, 38, 19, sel ? C.blue : C.cell2);
            cv.circle(x + 22, FILTER_Y + 19, 10, '#ffffff'); cv.circle(x + 22, FILTER_Y + 19, 8.5, hex(v >= 0 ? pure(v) : o[2]));
            cv.text(o[1], x + 40, FILTER_Y + 25, 16, sel ? '#ffffff' : C.off, { font: 'bold', literal: true });
            cv.target(x, FILTER_Y, w, 38, () => { this.oemClEdit = o[0]; this.kick(); }, 'oemcl:' + o[0], 19);
            x += w + 10;
        });
        // the wheel: tap a hue; the middle the colour picked, or BMW's own (tap it to go back)
        const cx = CX + 220, cy = Math.min(320, (bottom + 84) / 2 + 10), R = 168;
        for (let i = 0; i < 24; i++) {
            const hue = i * 15, a = (hue - 90) * Math.PI / 180, px = cx + R * Math.cos(a), py = cy + R * Math.sin(a), sel = on && h === hue;
            if (sel) cv.circle(px, py, 33, '#ffffff');
            cv.circle(px, py, sel ? 28 : 25, hex(pure(hue)));
            cv.target(px - 30, py - 30, 60, 60, () => this.set(key, hue), 'oemclhue:' + hue, 30);
        }
        const s = this.item('oemFadeA'), base = ed === 'A' ? [14, 130, 250] : [226, 39, 64];   // (names: the Hue colours')
        cv.circle(cx, cy, 96, A('#ffffff', 0.10));
        cv.circle(cx, cy, 84, hex(on ? pure(h) : base));
        cv.text(on ? (s && s.labels && s.labels[String(h)]) || String(h) : 'BMW\'s own', cx, cy - 2, 22, '#0b0e13', { align: 'center', font: 'bold', literal: true });
        cv.text(on ? 'tap for BMW\'s own' : (ed === 'A' ? 'blue' : 'red'), cx, cy + 24, 15, '#0b0e13', { align: 'center', literal: true });
        cv.target(cx - 84, cy - 84, 168, 168, () => this.set(key, -1), 'oemclhue:off', 84);
        // the preview: a small ID8 in the colours picked (BMW's blue and red moved as the theme's shader moves them)
        const px = cx + R + 110, pw = CR - px, py = cy - 150, ph = 300;
        glass(cv, px, py, pw, ph, false);
        const hued = (c, hv) => {
            if (!(hv >= 0)) return c;
            const mx = Math.max(c[0], c[1], c[2]), sat = (mx - Math.min(c[0], c[1], c[2])) / mx, t = hv / 60;
            return [0, 4, 2].map((o) => mx * (1 - sat + sat * Math.max(0, Math.min(1, Math.abs(((t + o) % 6) - 3) - 1))));
        };
        const ha = val('oemClA'), hb = val('oemClB'), B = (c) => hex(hued(c, ha)), Rr = (c) => hex(hued(c, hb));
        const mx0 = px + 20, my0 = py + 60, mw = pw - 40, mh = 170, k = mw / 1200;
        const X = (v) => mx0 + v * k, Y = (v) => my0 + v * k * 1.0;
        const q = (pts, col) => cv.quad(pts.map((p) => [X(p[0]), Y(p[1])]), col);
        // speed side: two chevron rails; rev side: the band and its rail; the centre plate and its M stripes
        q([[150, 0], [190, 0], [90, 90], [50, 90]], B([30, 150, 255])); q([[50, 90], [90, 90], [190, 180], [150, 180]], B([30, 150, 255]));
        q([[205, 10], [235, 10], [140, 90], [110, 90]], B([17, 70, 140])); q([[110, 90], [140, 90], [235, 170], [205, 170]], B([17, 70, 140]));
        q([[330, 20], [870, 20], [800, 160], [260, 160]], B([17, 59, 112]));
        q([[560, 20], [600, 20], [530, 160], [490, 160]], B([14, 130, 250]));
        q([[600, 20], [640, 20], [570, 160], [530, 160]], B([24, 34, 98]));
        q([[640, 20], [680, 20], [610, 160], [570, 160]], Rr([199, 40, 72]));
        q([[1010, 0], [1050, 0], [1150, 90], [1110, 90]], Rr([226, 30, 60])); q([[1110, 90], [1150, 90], [1050, 180], [1010, 180]], Rr([226, 30, 60]));
        q([[965, 10], [1000, 10], [1095, 90], [1060, 90]], Rr([120, 22, 36])); q([[1060, 90], [1095, 90], [1000, 170], [965, 170]], Rr([120, 22, 36]));
        cv.text('61', X(330), Y(110), 30, '#ffffff', { align: 'center', font: 'bold', literal: true });
        cv.text('3', X(900), Y(110), 30, '#ffffff', { align: 'center', font: 'bold', literal: true });
        cv.text('preview', px + 16, py + 28, 15, C.dim, { literal: true });
        const shown = this.hud.activeName;
        note(cv, px, py + ph + 30, [
            OEM_CL[shown] ? 'On the ' + this.layoutName(shown) + ' theme now.' : 'For the ID8 and ID8 Track themes (Themes, OEM).',
            'Each colour takes BMW\'s shading; the numbers, gauges and yellow marks stay as BMW\'s.',
        ]);
    }
    /** A colour wheel for BMW's own dash (oem_tint.js): 24 hues round a ring, the one picked in the middle, a preview. */
    bmwTab(cv, bottom) {
        // two sections (the owner, Dec 27 2026: "in bmw colour add a section for oem clusters and put the colour wheel
        // there"): BMW's own dash, and the OEM clusters (ID8, ID8 Track); opens on the OEM clusters while one is showing
        const sec = this.bmwSection();
        // first in the top row, left (clear of the demo badges at its right), a gap, then the section's own row
        let scx = CX;
        [['dash', 'BMW\'s own dash'], ['oem', 'OEM clusters']].forEach((o) => {
            scx += miniChip(cv, scx, FILTER_Y, o[1], sec === o[0], () => { this.bmwSec = o[0]; this.kick(); }, 'bmwsec:' + o[0], true) + 8;
        });
        cv.line(scx + 6, FILTER_Y + 6, scx + 6, FILTER_Y + 32, 2, C.cell2);
        scx += 20;
        if (sec === 'oem') { this.oemClTab(cv, bottom, scx); return; }
        const h = this.oemGet('oemTint'), on = isNum(h) && h >= 0;
        const rgb = (hue) => { const c = hueRgb(hue); return '#' + c.map((v) => ('0' + Math.round(v * 255).toString(16)).slice(-2)).join(''); };
        if (this.hud.oemModes) this.oemModeRow(cv, scx, FILTER_Y, rgb, CR - 400); else label(cv, scx, 70, 'BMW\'s own dash in a colour');
        const cx = CX + 220, cy = Math.min(320, (bottom + 84) / 2 + 10), R = 168;
        // the ring: tap a hue
        for (let i = 0; i < 24; i++) {
            const hue = i * 15, a = (hue - 90) * Math.PI / 180, x = cx + R * Math.cos(a), y = cy + R * Math.sin(a), sel = on && h === hue;
            if (sel) cv.circle(x, y, 33, '#ffffff');
            cv.circle(x, y, sel ? 28 : 25, rgb(hue));
            cv.target(x - 30, y - 30, 60, 60, () => this.oemSet('oemTint', hue), 'bmw:' + hue, 30);
        }
        // the middle: the colour picked, or BMW's white; tap it for white (off)
        cv.circle(cx, cy, 96, A('#ffffff', 0.10));
        cv.circle(cx, cy, 84, on ? rgb(h) : '#f2f4f7');
        cv.text(on ? this.oemText().split(' · ')[0] : 'White', cx, cy - 2, 22, '#0b0e13', { align: 'center', font: 'bold', literal: true });
        cv.text(on ? 'tap for white' : 'BMW\'s own', cx, cy + 24, 15, '#0b0e13', { align: 'center', literal: true });
        cv.target(cx - 84, cy - 84, 168, 168, () => this.oemSet('oemTint', -1), 'bmw:off', 84);
        // a preview of the dash: the two scales' outlines in the colour
        const px = cx + R + 110, pw = CR - px, py = cy - 150;
        // the style: one colour, or the M fade (oem_style_map.js: a band inside each dial, amber to red, the ticks yellow to red)
        // Hue (Dec 22 2026: "the same effect as m fade but able for all colours and be able to mix colours"): the same with
        // two colours of the owner's, one at each dial's 0, one at its top, picked in two rows over the preview
        const style = this.oemGet('oemStyle'), mf = style === 'mfade' || style === 'hue', hs = style === 'hue';
        let sx = px;
        // Presets last (Dec 22 2026, the owner: "renam m fade to presets move this tab to the end"); its value stays 'mfade'
        [['plain', 'One colour'], ['hue', 'Hue'], ['mfade', 'Presets']].forEach((o) => { sx += chip(cv, sx, py - 62, o[1], o[0] === (mf ? style : 'plain'), () => this.oemSet('oemStyle', o[0]), 'bmwstyle:' + o[0]) + 10; });
        glass(cv, px, py, pw, 300, false);
        const fa = isNum(this.oemGet('oemFadeA')) ? this.oemGet('oemFadeA') : 180, fb = isNum(this.oemGet('oemFadeB')) ? this.oemGet('oemFadeB') : 285;
        // a drive mode with its own setup: back to every mode's
        const slot = this.hud.oemModes ? this.oemSlot() : '', mname = slot ? OEM_MODES.NAMES[slot] : '';
        if (slot && this.hud.oemModes.has(slot)) {
            const t = 'Clear ' + mname, w = cv.textWidth(t, 16, { font: 'bold', literal: true }) + 30;
            chip(cv, CR - w, py - 52, t, false, () => { this.oemEdit = slot; this.hud.oemModes.clear(slot); this.kick(); }, 'bmwmode:clear');
        }
        if (hs) {
            [['From', 'oemFadeA', fa], ['To', 'oemFadeB', fb]].forEach((row, ri) => {
                const ry = py + 28 + ri * 34, x0 = px + 70, step = (pw - 90) / 24;
                cv.text(row[0], px + 18, ry + 6, 15, C.off, { font: 'bold', literal: true });
                for (let i = 0; i < 24; i++) {
                    const hue = i * 15, x = x0 + step * (i + 0.5), sel = row[2] === hue;
                    if (sel) cv.circle(x, ry, 15, '#ffffff');
                    cv.circle(x, ry, sel ? 12 : 10, rgb(hue));
                    cv.target(x - step / 2, ry - 17, step, 34, () => this.oemSet(row[1], hue), 'bmwfade:' + row[1] + ':' + hue, 10);
                }
            });
        }
        // Presets: M fade and five more, two rows of chips over the preview
        const ps = mf && !hs && OEM_PRESETS, pk = ps ? this.presetKey() : '';
        if (ps) {
            OEM_PRESETS.PRESET_ORDER.forEach((k, i) => {
                const row = Math.floor(i / 3), col = i % 3;
                const cw = (pw - 36 - 2 * 10) / 3, x = px + 18 + col * (cw + 10), y = py + 6 + row * 38, sel = k === pk;
                const P = OEM_PRESETS.PRESETS[k], hex = (c) => '#' + c.map((v) => ('0' + Math.round(v * 255).toString(16)).slice(-2)).join('');
                cv.roundRect(x, y, cw, 36, 18, sel ? C.blue : C.cell2);
                // the preset's three colours as dots, then its name
                [P.b0, P.bm, P.b1].forEach((c, j) => cv.circle(x + 18 + j * 13, y + 18, 6, hex(c)));
                cv.text(P.name, x + 58, y + 24, 15, sel ? '#ffffff' : C.off, { font: 'bold', literal: true });
                cv.target(x, y, cw, 36, () => this.oemSet('oemPreset', k), 'bmwpreset:' + k, 18);
            });
        }
        const col = on ? rgb(h) : '#f2f4f7', pcx = px + pw / 2;
        const ay = py + (ps ? 194 : hs ? 187 : 175);
        cv.arc(pcx - pw * 0.24, ay, 96, 104, 200, 360, col);
        cv.arc(pcx + pw * 0.24, ay, 96, 104, 180, 340, col);
        if (mf) {
            // the band just inside each scale, from its 0 to its top, in steps: amber to red (M fade), or the two colours
            // picked, round the colour wheel the shorter way (Hue)
            const mix = (a, b, t) => '#' + a.map((v, i) => ('0' + Math.round(v + (b[i] - v) * t).toString(16)).slice(-2)).join('');
            const dh = ((fb - fa + 540) % 360) - 180, pure = (hh) => hueRgb(hh).map((v) => Math.round((v - 0.15) / 0.85 * 255));
            for (let k = 0; k < 12; k++) {
                const P = ps ? OEM_PRESETS.PRESETS[pk] : null, c255 = (c) => c.map((v) => v * 255);
                const t = k / 11, c = hs ? mix(pure((fa + dh * t + 360) % 360), [0, 0, 0], 0.08)
                    : P ? (t < 0.5 ? mix(c255(P.b0), c255(P.bm), t * 2) : mix(c255(P.bm), c255(P.b1), t * 2 - 1))
                    : mix([242, 133, 13], [219, 18, 8], Math.min(1, Math.max(0, (t - 0.2) / 0.5)));
                cv.arc(pcx - pw * 0.24, ay, 80, 93, 200 + k * 160 / 12, 200 + (k + 1) * 160 / 12 + 0.5, c);
                cv.arc(pcx + pw * 0.24, ay, 80, 93, 340 - (k + 1) * 160 / 12 - 0.5, 340 - k * 160 / 12, c);
            }
        }
        cv.arc(pcx + pw * 0.24, ay, 108, 114, 180, 215, '#ff3b2f');
        cv.text('0', pcx - pw * 0.24, ay + 7, 34, '#ffffff', { align: 'center', font: 'bold', literal: true });
        cv.text('P', pcx + pw * 0.24, ay + 7, 34, '#ffffff', { align: 'center', font: 'bold', literal: true });
        if (!hs && !ps) cv.text('preview', px + 16, py + 28, 15, C.dim, { literal: true });
        const st = this.hud.tint ? this.hud.tint.info() : '';
        const offNow = this.hud.activeName !== 'off';
        note(cv, px, py + 330, [
            slot && this.oemTheme(slot) !== 'off' ? mname + ' shows the ' + this.layoutName(this.oemTheme(slot)) + ' theme: set it to Off on Themes to see this.'
                : slot && !this.hud.oemModes.has(slot) ? (this.hud.oemModes.used(slot, slot) ? 'Uses ' + OEM_MODES.NAMES[this.hud.oemModes.used(slot, slot)] + '\'s colours for now. ' : '') + 'Pick anything here and it is saved for ' + mname + ' only.'
                    : slot && slot !== this.hud.oemUsed() ? 'Saved for ' + mname + ': the dash changes to it in that mode.'
                        : slot ? 'Saved for ' + mname + ', on the dash now.'
                            : this.hud.oemModes && this.hud.oemUsed() ? OEM_MODES.NAMES[this.hud.oemUsed()] + ' has its own colours: this is for the modes without.'
                                : offNow ? 'Shows when the theme is Off (BMW\'s own cluster) for the drive mode.' : (st || (on ? 'On BMW\'s own dash now.' : 'BMW\'s own white.')),
            hs ? 'Hue: a glow and ticks from your first colour to your second; the rest ' + (on ? 'takes the colour picked.' : 'stays white.')
                : mf ? this.presetName() + ': a glow and ticks in the preset\'s fade; the rest ' + (on ? 'takes the colour picked.' : 'stays white.')
                    : 'The needles, the red zone and the warning lights keep BMW\'s colours.',
        ]);
    }

    /* ---------- Phone (cluster) ---------- */
    /** The phone link's QR code (relay.js): a picture or clip for Showcase, from the phone. */
    /**
     * The phone links this page can show: its own (the cluster's or the HUD's), and on the all-in-one app's page also the
     * HUD's (its guest page) and the centre screen's (Screens), so all three QR codes are on one tab (the owner, Dec 9
     * 2026: there was no way to send to the HUD). [{ id, name, relay, shows, start }]
     */
    phoneLinks() {
        const out = [{ id: 'own', name: this.cfg.what === 'cluster' ? 'Cluster' : 'HUD', relay: this.hud.relay, shows: this.hud.shows }];
        if (this.cfg.what === 'cluster' && this.guest && this.guest.hud && this.guest.hud.relay) out.push({ id: 'hud', name: 'HUD', relay: this.guest.hud.relay, shows: this.guest.hud.shows });
        const sc = this.cfg.screens;
        if (sc) out.push({ id: 'screen', name: 'Centre screen', get relay() { return sc.relay; }, get shows() { return sc.shows; }, start: () => sc.startRelay() });
        return out.filter((l) => l.relay || l.start);
    }

    phoneTab(cv, bottom) {
        const links = this.phoneLinks();
        if (!links.length) { note(cv, CX, 100, ['Not in this app.']); return; }
        const L = links.find((l) => l.id === this.phoneT) || links[0];
        if (!L.relay && L.start) L.start();
        const relay = L.relay;
        if (!relay) { note(cv, CX, 100, ['Starting the phone link...']); return; }
        const url = relay.url();
        if (!this.qrM || this.qrM.url !== url) { try { this.qrM = { url, m: qr.encode(url) }; this.qrM.runs = qr.runs(this.qrM.m); } catch (e) { this.qrM = { url, m: null }; } }
        const m = this.qrM.m, side = Math.min(380, bottom - 90), x0 = CX + 10, y0 = 70;
        cv.roundRect(x0, y0, side, side, 18, '#ffffff');
        if (m) {
            const s = (side - 32) / m.size, ox = x0 + 16, oy = y0 + 16;
            this.qrM.runs.forEach(([x, y, n]) => cv.fillRect(ox + x * s, oy + y * s, n * s + 0.6, s + 0.6, '#000000'));
        }
        const rx = x0 + side + 40, rw = CR - rx;
        // "Send to" (was "Send from your phone to"): its chips end clear of the badges and Settings beside Play demo (1.9.97)
        label(cv, rx, 82, 'Send to');
        if (links.length > 1) { let cx = rx + cv.textWidth('SEND TO', 14, { literal: true }) + 20; links.forEach((l) => { cx += miniChip(cv, cx, 82 - 19, l.name, l === L, () => { this.phoneT = l.id; this.kick(); }, 'phone:t:' + l.id) + 8; }); }
        cv.text('Scan the code with your phone\'s camera', rx, 124, 24, C.text, { font: 'bold', literal: true });
        const st = relay.state === 'on' ? ['The car is online: ready', C.live] : relay.state === 'offline' ? ['The car is offline: Store, Settings, Wi-Fi', '#e0a340']
            : relay.state === 'error' ? ['Not connected: ' + relay.why, '#e0a340'] : ['Connecting...', C.dim];
        glass(cv, rx, 146, rw, 46, false);
        cv.circle(rx + 26, 169, 7, st[1]);
        cv.text(st[0], rx + 46, 176, 18, st[1], { literal: true });
        const where = L.id === 'screen' ? 'the centre screen\'s Showcase design (Screens tab).' : L.name === 'HUD' ? 'the HUD: pick the Showcase layout on the HUD tab.' : 'the cluster: it shows on BMW\'s own dash, with the theme off.';
        note(cv, rx, 226, [
            'The page it opens sends a picture or a video clip to ' + where,
            'It goes through the internet, encrypted with a key only this car and the code have,',
            'so the phone can be on any network. A clip plays only in Park.',
        ]);
        // what the car has, and Remove for each
        const md = L.shows;
        const items = [['Picture', md && md.hasPicture(), () => md.clear('picture')], ['Video clip', md && md.hasClip(), () => md.clear('clip')]];
        let iy = 316;
        items.forEach(([name, has, rm], i) => {
            const x = rx + i * 222, w = 210, h = 46;
            glass(cv, x, iy, w, h, false);
            cv.text(name, x + 14, iy + 20, 14, C.dim, { literal: true });
            cv.text(has ? 'Remove' : 'none', x + 14, iy + 38, 17, has ? '#ff8a7a' : C.dim, { font: has ? 'bold' : 'label', literal: true });
            if (has) cv.target(x, iy, w, h, () => { rm(); this.kick(); }, 'phone:rm' + i, 12);
        });
        const by = iy + 64, bw = 210, bh = 42;
        glass(cv, rx, by, bw, bh, false);
        cv.text('New QR code', rx + bw / 2, by + 27, 17, C.text, { align: 'center', font: 'bold', literal: true });
        cv.target(rx, by, bw, bh, () => { relay.renew(); this.kick(); }, 'phone:renew', 14);
        cv.text('A new QR code stops the old one working.', rx + bw + 20, by + 27, 15, C.dim, { literal: true });
    }

    /* ---------- Badge (cluster) ---------- */
    /** The series as chips, that series' models to tap, BMW lettering, and what the cluster shows. */
    badgeTab(cv, bottom) {
        const model = this.get('badge'), lw = 760;
        const series = this.series || badges.seriesOf(model) || 'X';
        label(cv, CX, 70, 'Series');
        let cx = CX;
        badges.SERIES.forEach((s) => { cx += chip(cv, cx, 82, s[0], s[0] === series, () => { this.series = s[0]; this.kick(); }, 'series:' + s[0]) + 6; });
        label(cv, CX, 150, 'Model');
        const list = (badges.SERIES.find((s) => s[0] === series) || [null, []])[1];
        const cw = (lw - 12) / 2, rh = Math.min(52, Math.floor((bottom - 162) / Math.ceil(list.length / 2)) - 6);
        list.forEach((m, i) => {
            const x = CX + (i % 2) * (cw + 12), y = 162 + Math.floor(i / 2) * (rh + 6), sel = m === model;
            glass(cv, x, y, cw, rh, sel);
            cv.text(m, x + 18, y + rh / 2 + 7, 19, sel ? '#ffffff' : C.text, { font: sel ? 'bold' : 'label', literal: true });
            if (sel) check(cv, x + cw - 30, y + rh / 2, '#ffffff');
            cv.target(x, y, cw, rh, () => this.set('badge', m), 'badge:' + m, 14);
        });
        // right: what shows, the lettering, none
        const rx = CX + lw + 30, rw = CR - rx, shown = badges.text(model, this.get('badgeBMW') === true);
        label(cv, rx, 70, 'On the cluster');
        cv.card(rx, 82, rw, 110, 16, [[0, '#000000'], [1, '#05070a']]);
        cv.strokeRoundRect(rx, 82, rw, 110, 16, 1, C.line);
        cv.text(shown || 'No badge', rx + rw / 2, 148, shown ? 34 : 22, shown ? '#ffffff' : C.dim, { align: 'center', font: 'bold', literal: true });
        let y = 204;
        y = this.toggleRow(cv, rx, y, rw, 'BMW lettering', 'badgeBMW');
        glass(cv, rx, y, rw, 56, model === 'none');
        cv.text('No badge', rx + 18, y + 35, 19, C.text, { literal: true });
        cv.target(rx, y, rw, 56, () => this.set('badge', 'none'), 'badge:none', 14);
        note(cv, rx, y + 92, ['Drawn as text in the theme\'s own font.', 'GT3: top left. Sport and M: bottom centre.']);
    }

    /* ---------- Alerts (both) ---------- */
    /** Warning limits (the readout flashes red over one) and the shift-light test. */
    alertsTab(cv) {
        label(cv, CX, 70, 'Warnings · the readout flashes red over its limit');
        let y = 84;
        const w = CW * 0.62;
        WARN_KEYS.forEach((k) => { if (this.item(k)) y = this.stepRow(cv, CX, y, w, this.item(k).label.replace(/ warning$/, ''), k); });
        y += 24;
        label(cv, CX, y, 'Shift lights');
        y += 14;
        const testing = this.hud.shiftTesting && this.hud.shiftTesting();
        const d = this.hud.car && this.hud.car.data(), moving = d && !d.demo && d.speed > 3;
        this.rowBox(cv, CX, y, w, 'Test the shift lights', 56);
        const bt = testing ? 'Running' : moving ? 'Stop the car first' : 'Run test', bw = cv.textWidth(bt, 16, { font: 'bold', literal: true }) + 40;
        cv.roundRect(CX + w - bw - 14, y + 10, bw, 36, 18, testing || moving ? '#ffffff12' : C.blue);
        cv.text(bt, CX + w - 14 - bw / 2, y + 34, 16, testing || moving ? C.dim : '#ffffff', { align: 'center', font: 'bold', literal: true });
        if (!testing && !moving) {
            cv.target(CX, y, w, 56, () => {
                if (this.hud.testShift()) { this.kick(); setTimeout(() => this.kick(), 4000); }
            }, 'test:shift', 14);
        }
        note(cv, CX, y + 92, [
            'Runs the rpm up to the shift point for about 4 seconds: the lights fill, go red and flash.',
            'Only while the car stands. Set a limit to 0 (Off) to turn that warning off.',
        ]);
        this.cueColumn(cv, CX + w + 24, CW - w - 24);
    }
    /** Alerts, right column: how the shift lights work (shift_cue.js), temperatures only when they matter (smart_temps.js)
     *  and, in HUD Widgets, the turn-by-turn directions ("navDirections"; the nav widget, hud.js). */
    cueColumn(cv, x, w) {
        let y = 84;
        if (this.item('shiftCue')) {
            label(cv, x, 70, 'Shift lights');
            y = this.pickRow(cv, x, y, w, 'Shift lights', 'shiftCue', (v) => (v === 'rpm' ? 'Rpm band' : 'Count-in'));
            note(cv, x, y + 22, this.get('shiftCue') === 'rpm' ? ['From a fixed rpm up to the shift point.'] : ['Fill over the last second, flash early', 'by your reaction time.']);
            y += 84;
        }
        if (this.item('smartTemps')) {
            label(cv, x, y, 'Temperatures');
            y = this.toggleRow(cv, x, y + 14, w, 'Only when they matter', 'smartTemps');
            note(cv, x, y + 22, ['Oil and coolant show only while cold,', 'warming up or hot. Outside: blue at ' + (sensors.imperial((x) => this.get(x), 'temp') ? '37 °F.' : '3 °C.')]);
            y += 84;
        }
        if (this.item('navDirections')) {
            label(cv, x, y, 'Directions');
            y = this.pickRow(cv, x, y + 14, w, this.item('navDirections').label, 'navDirections');
            note(cv, x, y + 22, ['The next turn, its distance and the lanes.', 'CarPlay with Apple Maps. Waze sends no turns.']);
        }
    }

    /* ---------- G-meter (both) ---------- */
    /** The range, the trail, which way it draws, the bests with a reset, and a live copy of the meter. */
    gmeterTab(cv, bottom) {
        const lw = 840, g = this.hud.gState ? this.hud.gState() : null;
        label(cv, CX, 70, 'G-meter');
        let y = 84;
        y = this.chipRow(cv, CX, y, lw, 'Range', 'gRange');
        y = this.chipRow(cv, CX, y, lw, 'Trail', 'gTrail');
        const hw = (lw - 12) / 2;
        this.toggleRow(cv, CX, y, hw, 'Swap left / right', 'gFlipLat');
        y = this.toggleRow(cv, CX + hw + 12, y, hw, 'Brake on top', 'gFlipLong');
        // the bests this drive (the car's left / right: gFlipLat turns its sign round)
        glass(cv, CX, y, lw, 104, false);
        cv.text('BEST THIS DRIVE, IN G', CX + 18, y + 26, 13, C.label, { font: 'bold', spacing: 2, literal: true });
        const b = g ? g.best : null, sw = this.get('gFlipLat') === true;
        const cols = [['Left', b && (sw ? b.right : b.left)], ['Right', b && (sw ? b.left : b.right)], ['Accel', b && b.accel], ['Brake', b && b.brake], ['Peak', b && b.total]];
        cols.forEach((c, i) => {
            const x = CX + 18 + i * 118;
            cv.text(c[1] > 0 ? c[1].toFixed(2) : '--', x, y + 66, 28, i === 4 ? '#ffffff' : C.text, { font: 'bold', literal: true });
            cv.text(c[0], x, y + 90, 15, C.dim, { literal: true });
        });
        const bw = 150, bx = CX + lw - bw - 18, by = y + 34;
        cv.roundRect(bx, by, bw, 40, 20, '#ffffff14');
        cv.text('Reset', bx + bw / 2, by + 26, 17, C.text, { align: 'center', font: 'bold', literal: true });
        cv.target(bx, by, bw, 40, () => { if (this.hud.resetG) this.hud.resetG(); this.kick(); }, 'g:reset', 20);
        y += 112;
        note(cv, CX, y + 22, [
            'From the car\'s own acceleration sensor. Parked on level ground it reads 0.00; hills add a little.',
            'The outline is the most g this drive in every direction; Reset clears it with the bests.',
        ]);
        // right: the meter as the layout draws it, live
        const rx = CX + lw + 30, rw = CR - rx, r = Math.min(rw / 2 - 30, (bottom - 120) / 2), cx = rx + rw / 2, cy = 84 + 18 + r;
        label(cv, rx, 70, 'Live');
        if (g) this.gPreview(cv, cx, cy, r, g);
        const now = g && g.live ? (Math.sqrt(g.x * g.x + g.y * g.y)).toFixed(2) + ' g' : 'no g reading';
        cv.text(now, cx, cy + r + 34, 20, g && g.live ? C.text : C.dim, { align: 'center', font: 'bold', literal: true });
    }
    /** The page's copy of the G-meter shader (shaders.js gmeter): bezel, rings, envelope, trail, dot. */
    gPreview(cv, cx, cy, r, g) {
        const max = g.max, step = max > 1.2 ? 0.5 : 0.25, k = (r - 6) / max;
        const ring = (rr, w, c) => cv.arc(cx, cy, Math.max(0, rr - w / 2), rr + w / 2, 0, 360, c);
        ring(r - 1, 2.5, '#c3cad6');
        for (let v = step; v < max - 0.01; v += step) ring(v * k, 1, Math.abs(v / 0.5 - Math.round(v / 0.5)) < 0.01 ? '#ffffff55' : '#ffffff26');
        cv.line(cx - r + 8, cy, cx + r - 8, cy, 1, '#ffffff30');
        cv.line(cx, cy - r + 8, cx, cy + r - 8, 1, '#ffffff30');
        cv.text(max.toFixed(1) + ' g', cx + r * 0.72 + 4, cy - r * 0.72 - 2, 14, C.dim, { literal: true });
        const flipL = this.get('gFlipLong') === true;
        cv.text(flipL ? 'BRAKE' : 'ACCEL', cx, cy - r + 26, 13, C.label, { align: 'center', font: 'bold', spacing: 1.5, literal: true });
        cv.text(flipL ? 'ACCEL' : 'BRAKE', cx, cy + r - 14, 13, C.label, { align: 'center', font: 'bold', spacing: 1.5, literal: true });
        cv.text('L', cx - r + 16, cy - 6, 13, C.label, { align: 'center', font: 'bold', literal: true });
        cv.text('R', cx + r - 16, cy - 6, 13, C.label, { align: 'center', font: 'bold', literal: true });
        const P = (x, y) => { const m = Math.sqrt(x * x + y * y), s = m > max ? max / m : 1; return [cx + x * s * k, cy + y * s * k]; };
        // the envelope: drawn sector m at m * 7.5 degrees, + y up
        const n = g.env.length;
        for (let m = 0; m < n; m++) {
            const a = g.env[m], b = g.env[(m + 1) % n];
            if (!(a > 0.04 || b > 0.04)) continue;
            const t0 = m * 2 * Math.PI / n, t1 = (m + 1) * 2 * Math.PI / n;
            const p0 = P(Math.cos(t0) * a, -Math.sin(t0) * a), p1 = P(Math.cos(t1) * b, -Math.sin(t1) * b);
            cv.line(p0[0], p0[1], p1[0], p1[1], 2, '#eef2f8cc');
        }
        if (!g.live) return;
        const heat = (v) => (v >= 0.8 ? '#ff4b3e' : v >= 0.5 ? '#ffb028' : '#ffffff');
        const pts = [[g.x, g.y]].concat(g.trail);
        for (let i = 0; i + 1 < pts.length; i++) {
            const a = P(pts[i][0], pts[i][1]), b = P(pts[i + 1][0], pts[i + 1][1]), f = i / 15;
            cv.line(a[0], a[1], b[0], b[1], 4 - 3 * f, A(heat(Math.sqrt(g.x * g.x + g.y * g.y)), 0.85 - 0.75 * f));
        }
        const d = P(g.x, g.y), c = heat(Math.sqrt(g.x * g.x + g.y * g.y));
        cv.circle(d[0], d[1], 18, A(c, 0.25));
        cv.circle(d[0], d[1], 10, c);
    }

    /* ---------- Colours (HUD) ---------- */
    coloursTab(cv) {
        label(cv, CX, 70, 'Colours on the glass');
        let y = 84;
        y = this.chipRow(cv, CX, y, CW, 'Theme', 'hudTheme');
        if (this.get('hudTheme') === 'auto') y = this.chipRow(cv, CX, y, CW, 'In daylight', 'dayTheme');
        note(cv, CX, y + 26, ['Auto switches to Night after sunset. The HUD is a projector: bright, solid colours read best.']);
    }

    /* ---------- Settings ---------- */
    settingsTab(cv, bottom) {
        label(cv, CX, 70, 'Settings');
        // the groups (cfg.settingGroups: [{ id, name, keys, strip }]) as chips after the heading, one shown at a time (the
        // owner, Dec 9 2026: one tidy Settings tab with filters, the HUD's settings in it too); without groups, cfg.settings
        // cfg.settingWhen: { key: (page) => shown } leaves a setting out while it would do nothing
        const when = this.cfg.settingWhen || {};
        const groups = (this.cfg.settingGroups || []).map((g) => Object.assign({}, g, { keys: g.keys.filter((k) => this.item(k) && (!when[k] || when[k](this))) })).filter((g) => g.keys.length);
        let grp = null;
        if (groups.length) {
            grp = groups.find((g) => g.id === this.setGroup) || groups[0];
            this.setGroup = grp.id;
            let gx = CX + cv.textWidth('SETTINGS', 14, { literal: true }) + 30;
            groups.forEach((g) => { gx += miniChip(cv, gx, FILTER_Y, g.name, g === grp, () => { this.setGroup = g.id; this.kick(); }, 'setgrp:' + g.id, true) + 10; });
        }
        const keys = grp ? grp.keys : this.cfg.settings.filter((k) => this.item(k));
        const nameOf = (s) => (grp && grp.strip ? s.label.replace(grp.strip, '') : s.label);
        const colW = (CW - 24) / 2, half = Math.ceil(keys.length / 2);
        // issue #8: the drive mode check (raw signal values, only the signals this app listens to: cfg.modeCheck)
        // under the right column while "Change with the drive mode" is on
        // the Button test's lines go at the top (under the right column they ran off the screen once the list grew)
        const btn = this.hud.btnLines_ ? this.hud.btnLines_() : [];
        const all = this.hud.modeDiagLines ? this.hud.modeDiagLines(this.cfg.modeCheck || []) : [];
        const diag = all.slice(0, all.length - btn.length);
        if (btn.length) {
            const bx = CX + 120, bw = CR - 580 - bx;      // clear of Play demo and its note
            cv.roundRect(bx - 10, 46, bw + 20, 36, 10, C.cell2);
            cv.text(fit(cv, 'BUTTON TEST  ' + btn[1] + '   ' + btn[2], 14, 'bold', bw), bx, 61, 14, C.live, { font: 'bold', literal: true });
            cv.text(fit(cv, btn[3], 13, null, bw), bx, 77, 13, C.text, { literal: true });
        }
        // the page's room depends on the screen (bottom 512 without extra room below it): compact rows (46 high,
        // 52 apart) when the full ones, the drive mode check and the status line don't all fit, tight ones (40, 46)
        // when even those don't, and last one more row on the left with the rows 44 apart, so the check has room
        // under the right column; 17 rows and the check on the smallest screen need them 40 apart (Cluster Themes)
        const fits = (h, pitch, per) => 84 + (per - 1) * pitch + h <= bottom - 24 &&
            84 + (keys.length - per) * pitch + 10 + 20 * diag.length <= bottom - 24;
        const tiers = [[56, 64, half], [46, 52, half], [40, 46, half], [40, 44, half], [38, 40, half], [40, 44, half + 1], [38, 40, half + 1]];
        const [h, pitch, per] = tiers.find((t) => fits(t[0], t[1], t[2])) || tiers[tiers.length - 1];
        keys.forEach((k, i) => {
            const x = CX + (i < per ? 0 : colW + 24), y = 84 + (i % per) * pitch;
            if (y + h > bottom) return;
            const s = this.item(k), nm = nameOf(s);
            if (s.type === 'bool') this.toggleRow(cv, x, y, colW, nm, k, h);
            else if (s.type === 'number') this.stepRow(cv, x, y, colW, nm, k, null, h);
            else this.pickRow(cv, x, y, colW, nm, k, null, h);
        });
        // what the engine says it is doing (layers, pixel memory, why nothing shows): for checking on the car
        cv.text(this.hud.lastStatus || '', CX, bottom - 6, 15, C.label, { literal: true });
        const dy = 84 + (keys.length - per) * pitch + 10;
        diag.forEach((t, i) => {
            if (dy + 20 * i > bottom - 24) return;
            // cut to the column (a long value would run off the screen)
            while (t.length > 8 && cv.textWidth(t, 15, { literal: true }) > colW) t = t.slice(0, -1);
            cv.text(t, CX + colW + 24, dy + 20 * i, 15, C.label, { literal: true });
        });
    }

    /* ---------- rows ---------- */
    /** A row's card (h: 56, or 46 / 40 for the compact and tight ones); returns its text baseline. */
    rowBox(cv, x, y, w, name, h, max) {
        glass(cv, x, y, w, h, false);
        const base = y + h / 2 + 7;
        // max: the room left of the row's switch or buttons, so a long name ends in … and never runs under them
        cv.text(max ? fit(cv, name, 19, null, max) : name, x + 18, base, 19, C.text, { literal: true });
        return base;
    }
    toggleRow(cv, x, y, w, name, key, h) {
        h = h || 56;
        this.rowBox(cv, x, y, w, name, h, w - 18 - 84 - 14);
        const on = this.get(key) === true, tx = x + w - 84, ty = y + h / 2 - 16;
        // the iOS switch: green when on, the white knob with a soft shadow
        cv.roundRect(tx, ty, 62, 36, 18, on ? C.green : '#39393d');
        cv.circle(on ? tx + 44 : tx + 18, ty + 19, 15, '#00000040');
        cv.circle(on ? tx + 44 : tx + 18, ty + 18, 15, '#ffffff');
        cv.target(x, y, w, h, () => this.set(key, !on), 'set:' + key, 14);
        return y + h + (h < 56 ? 6 : 8);
    }
    pickRow(cv, x, y, w, name, key, fmt, h) {
        h = h || 56;
        const base = this.rowBox(cv, x, y, w, name, h);
        const v = this.get(key), lw = cv.textWidth ? cv.textWidth(name, 19, { literal: true }) : 0;
        const text = fit(cv, fmt ? fmt(v) : this.valueText(key), 19, 'bold', w - 76 - lw);      // never over the row's name
        cv.text(text, x + w - 40, base, 19, C.blueHi, { align: 'right', font: 'bold', literal: true });
        chevron(cv, x + w - 24, y + h / 2, C.dim);
        cv.target(x, y, w, h, () => { this.picker = { key, title: name, fmt }; this.kick(); }, 'set:' + key, 14);
        return y + h + (h < 56 ? 6 : 8);
    }
    stepRow(cv, x, y, w, name, key, fmt, h) {
        h = h || 56;
        const base = this.rowBox(cv, x, y, w, name, h, w - 18 - 66 - 236 - 14);
        const s = this.item(key), steps = s.steps || [], i = steps.indexOf(this.get(key));
        const bx = x + w - 66, ax = bx - 236, by = y + (h - 38) / 2;
        stepBtn(cv, ax, by, '-', i > 0, () => this.set(key, steps[i - 1]), 'dn:' + key);
        cv.text(fmt ? fmt(this.get(key)) : this.valueText(key), ax + 140, base, 19, C.blueHi, { align: 'center', font: 'bold', literal: true });
        stepBtn(cv, bx, by, '+', i < steps.length - 1, () => this.set(key, steps[i + 1]), 'up:' + key);
        return y + h + (h < 56 ? 6 : 8);
    }
    chipRow(cv, x, y, w, name, key) {
        glass(cv, x, y, w, 64, false);
        cv.text(name, x + 18, y + 39, 19, C.text, { literal: true });
        const s = this.item(key), v = this.get(key);
        let cx = x + 220;
        (s.options || []).forEach((o) => { cx += chip(cv, cx, y + 14, o[1], o[0] === v, () => this.set(key, o[0]), 'opt:' + key + ':' + o[0]) + 10; });
        return y + 72;
    }

    /** A list of a setting's choices over the page; a tap on one sets it, a tap beside it closes. */
    drawPicker(cv, bottom) {
        const p = this.picker, s = this.item(p.key), opts = s.type === 'number' ? (s.steps || []).map((v) => [v, null]) : s.options || [];
        cv.fillRect(0, 36, W, bottom + 20, '#000000b0');
        // a list longer than the screen shows a window of it (the owner, Dec 15 2026: scroll and select with the iDrive
        // controller): round the row the controller is on, else the chosen one; a finger drags it (onScroll) or taps the arrows
        const rh = 58, fitN = Math.max(3, Math.floor((bottom - 52 - 76 - 8) / rh)), n = opts.length;
        const d = this.ctx.display, fk = d && d.focusKey && String(d.focusKey);
        const fi = fk && fk.indexOf('tgt:pick:' + p.key + ':') === 0 ? opts.findIndex((o) => 'tgt:pick:' + p.key + ':' + o[0] === fk) : -1;
        if (p.top == null) p.top = Math.max(0, Math.min(n - fitN, opts.findIndex((o) => o[0] === this.get(p.key)) - Math.floor(fitN / 2)));
        if (fi >= 0 && fi < p.top) p.top = fi;
        if (fi >= 0 && fi >= p.top + fitN) p.top = fi - fitN + 1;
        p.top = Math.max(0, Math.min(Math.max(0, n - fitN), p.top));
        const shownN = Math.min(n, fitN);
        const w = 620, h = 76 + shownN * rh, x = (W - w) / 2, y = Math.max(52, (bottom + 44 - h) / 2);
        cv.card(x, y, w, h, 18, [[0, '#18233a'], [1, '#0c111b']]);
        cv.strokeRoundRect(x, y, w, h, 18, 1, A(C.blueHi, 0.3));
        cv.text(p.title.toUpperCase(), x + 26, y + 42, 15, C.label, { font: 'bold', spacing: 2.4, literal: true });
        const v = this.get(p.key);
        // every row is a target (so the knob goes down the whole list); rows out of the window are drawn off the card and clipped
        cv.clip(x, y + 54, w, shownN * rh + 6);
        opts.forEach((o, i) => {
            const ry = y + 60 + (i - p.top) * rh, sel = o[0] === v;
            if (sel) cv.roundRect(x + 12, ry, w - 24, rh - 6, 12, A(C.blue, 0.35));
            const text = p.fmt ? p.fmt(o[0]) : o[1] !== null ? this.optLabel(p.key, o[0]) : fmtInt(o[0]) + ' rpm';
            cv.text(text, x + 30, ry + 34, 20, sel ? '#ffffff' : C.text, { font: sel ? 'bold' : 'label', literal: true });
            if (sel) check(cv, x + w - 50, ry + 26, '#ffffff');
            // (a row out of the window: no width, so a finger beside the card never picks it; the knob still gets to it)
            const vis = i >= p.top && i < p.top + shownN;
            cv.target(x + 12, vis ? ry : Math.max(y + 60, Math.min(y + 60 + (shownN - 1) * rh, ry)), vis ? w - 24 : 0, rh - 6, () => {
                this.picker = null;
                if (LOOK_KEYS.indexOf(p.key) >= 0) this.chooseLayout(p.key, o[0]); else this.set(p.key, o[0]);
            }, 'pick:' + p.key + ':' + o[0], 12);
        });
        cv.noclip();
        if (n > fitN) {
            // where the window is: a thin bar on the card's right, and arrows to move it by a page
            const bh = shownN * rh, th = Math.max(30, bh * fitN / n), ty = y + 60 + (bh - th) * (p.top / Math.max(1, n - fitN));
            cv.roundRect(x + w - 10, y + 60, 4, bh - 6, 2, A('#ffffff', 0.12));
            cv.roundRect(x + w - 10, ty, 4, th - 6, 2, A(C.blueHi, 0.8));
            const more = (dir, ax) => {
                const can = dir < 0 ? p.top > 0 : p.top < n - fitN;
                const col = can ? C.blueHi : A('#ffffff', 0.2), cx2 = ax + 20, cy2 = y + 32, k2 = dir < 0 ? -1 : 1;
                cv.line(cx2 - 9, cy2 - 4 * k2, cx2, cy2 + 5 * k2, 3, col).line(cx2, cy2 + 5 * k2, cx2 + 9, cy2 - 4 * k2, 3, col);
                if (can) cv.target(ax, y + 14, 40, 36, () => { p.top = Math.max(0, Math.min(n - fitN, p.top + dir * (fitN - 1))); this.kick(); }, 'pick:page' + dir, 10);
            };
            more(-1, x + w - 120); more(1, x + w - 70);
        }
        cv.target(0, 36, W, bottom, () => { this.picker = null; this.kick(); }, 'pick:close');
    }

    /** The question chooseLayout asks, over the page: the answer button, Cancel, a tap beside it cancels. */
    drawConfirm(cv, bottom) {
        const q = this.confirm, close = () => { this.confirm = null; this.kick(); };
        cv.fillRect(0, 36, W, bottom + 20, '#000000b0');
        const w = 720, h = 96 + q.lines.length * 30 + 84, x = (W - w) / 2, y = Math.max(52, (bottom + 44 - h) / 2);
        cv.card(x, y, w, h, 18, [[0, '#18233a'], [1, '#0c111b']]);
        cv.strokeRoundRect(x, y, w, h, 18, 1, A(C.blueHi, 0.3));
        cv.text(q.title, x + 32, y + 56, 28, '#ffffff', { font: 'bold', literal: true });
        q.lines.forEach((s, i) => cv.text(s, x + 32, y + 98 + i * 30, 19, C.text, { literal: true }));
        const bh = 52, by = y + h - bh - 24;
        const yw = cv.textWidth(q.yes, 18, { font: 'bold', literal: true }) + 56, yx = x + w - 32 - yw;
        cv.roundRect(yx, by, yw, bh, bh / 2, C.blue);
        cv.text(q.yes, yx + yw / 2, by + 33, 18, '#ffffff', { align: 'center', font: 'bold', literal: true });
        cv.target(yx, by, yw, bh, () => { this.confirm = null; q.run(); this.kick(); }, 'confirm:yes', bh / 2);
        // no: false, an answer-only note (a tap beside it does nothing); noRun, what the other button also does
        const no = () => { if (q.noRun) q.noRun(); close(); };
        if (q.no !== false) {
            const nw = 150, nx = yx - 16 - nw;
            cv.roundRect(nx, by, nw, bh, bh / 2, '#ffffff14');
            cv.text(q.no || 'Cancel', nx + nw / 2, by + 33, 18, C.text, { align: 'center', font: 'bold', literal: true });
            cv.target(nx, by, nw, bh, no, 'confirm:no', bh / 2);
            if (!q.noRun) cv.target(0, 36, W, bottom, close, 'confirm:close');
        }
    }
}

/* ---------- small pieces ---------- */
const SUPPORT = 'abbas-ahmed@outlook.com';     // the owners' help contact on the safety notes (also the privacy policy's)
const PER = 8;           // cards to a page: four across, two rows (pageOf)
const LOOK_KEYS = ['hudLayout', 'inComfort', 'inSport', 'inEco', 'inHybrid', 'inElectric'];
const WARN_KEYS = ['warnOil', 'warnCoolant', 'warnBoost'];
/** A warning limit as the page shows it, in the display units: "266 °F", "1.2 bar", "Off". */
function warnText(k, v, us) {
    if (!(v > 0)) return 'Off';
    if (k === 'warnBoost') return us ? Math.round(v * 14.5038) + ' psi' : v.toFixed(1) + ' bar';
    return us ? Math.round(v * 9 / 5 + 32) + ' °F' : v + ' °C';
}
/** a "timeZone" setting value as the row shows it (shared/tz.js) */
function tzText(v) { return tz.name(v); }
function fmtInt(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
function label(cv, x, y, s) { cv.text(s.toUpperCase(), x, y, 14, C.label, { spacing: 0.8, literal: true }); }
function note(cv, x, y, lines) { lines.forEach((s, i) => cv.text(s, x, y + i * 26, 17, C.dim, { literal: true })); }
/** An iOS grouped cell: grey on black, rounded; the picked one ringed in iOS blue. */
/** A centre-screen design's card picture: its preview, or its colours as a gradient, a glow and its initials (screens_tab.js DESIGNS). */
function swatch(cv, d, x, y, w, h, size, big) {
    // the design's own picture (tools/screen_previews.py: hud/previews/screen_<id>.json), else its colours
    const p = previews.get('screen_' + d.id, big ? 'big' : 'small');
    if (p) { cv.roundRect(x, y, w, h, 10, '#000000'); cv.image(p.id, x, y, w, h); cv.strokeRoundRect(x, y, w, h, 10, 1, '#ffffff10'); return; }
    const c = d.colors;
    cv.card(x, y, w, h, 12, [[0, c[0]], [0.65, c[1]], [1, c[2]]]);
    cv.circle(x + w * 0.78, y + h * 0.38, Math.min(w, h) * 0.22, A(c[2], 0.35));
    cv.circle(x + w * 0.78, y + h * 0.38, Math.min(w, h) * 0.12, A('#ffffff', 0.25));
    const initials = d.name.split(' ').map((s) => s[0]).join('').slice(0, 3);
    cv.text(initials, x + 18, y + h - 18, size * (big ? 2.2 : 1.8), '#ffffff', { font: 'bold', literal: true });
}
function glass(cv, x, y, w, h, sel) {
    cv.roundRect(x, y, w, h, 14, C.cell);
    if (sel) cv.strokeRoundRect(x + 1, y + 1, w - 2, h - 2, 13, 2.5, C.blue);
}
/** s cut with an ellipsis to fit max px at this size (the cards' and the sidebar's names). */
function fit(cv, s, size, font, max) {
    s = String(s || '');
    if (!cv.textWidth || max <= 0) return s;
    const o = font ? { font, literal: true } : { literal: true };
    if (cv.textWidth(s, size, o) <= max) return s;
    while (s.length > 1 && cv.textWidth(s + '…', size, o) > max) s = s.slice(0, -1);
    return s.replace(/\s+$/, '') + '…';
}
/** s in at most `lines` lines no wider than max px, broken between words; the last one cut to fit. */
function wrap(cv, s, size, font, max, lines) {
    const words = String(s || '').split(' ').filter(Boolean), out = [];
    if (!words.length) return out;
    if (!cv.textWidth) return [words.join(' ')];
    const wide = (t) => cv.textWidth(t, size, font ? { font, literal: true } : { literal: true });
    let line = words.shift();
    words.forEach((w) => {
        if (out.length === lines - 1 || wide(line + ' ' + w) <= max) line += ' ' + w;
        else { out.push(line); line = w; }
    });
    out.push(line);
    return out.map((l) => fit(cv, l.replace(/^· | ·$/g, ''), size, font, max));
}
function chip(cv, x, y, text, on, run, key) {
    const w = cv.textWidth(text, 16, { font: 'bold', literal: true }) + 30, h = 36;
    cv.roundRect(x, y, w, h, h / 2, on ? C.blue : C.cell2);
    cv.text(text, x + w / 2, y + 24, 16, on ? '#ffffff' : C.off, { align: 'center', font: 'bold', literal: true });
    cv.target(x, y, w, h, run, key, h / 2);
    return w;
}
/** A small chip (the HUD cards' drive modes). */
function miniChip(cv, x, y, text, on, run, key, big, pad) {
    // big: the filter rows (themes, HUD layouts, screens, settings): bigger to tap while sitting in the car (the owner,
    // Dec 11 2026: "a bit small to click"), 38 high from y (FILTER_Y: clear of the content under the heading)
    const fs = big ? 16 : 13, h = big ? 38 : 28;
    const w = cv.textWidth(text, fs, { font: 'bold', literal: true }) + (pad || (big ? 34 : 18));
    cv.roundRect(x, y, w, h, h / 2, on ? C.blue : C.cell2);
    cv.text(text, x + w / 2, y + (big ? 25 : 19), fs, on ? '#ffffff' : C.off, { align: 'center', font: 'bold', literal: true });
    cv.target(x, y, w, h, run, key, h / 2);
    return w;
}
const OEM_CL = { ms: true, trk: true };   // the OEM clusters BMW colour's OEM clusters section colours (ID8, ID8 Track)
const FILTER_Y = 43;      // a filter row's chips (big): 43..81, the heading's baseline 70, the content from 82
function stepBtn(cv, x, y, sign, live, run, key) {
    cv.roundRect(x, y, 48, 38, 10, live ? C.cell2 : '#ffffff0a');
    const c = live ? C.text : '#ffffff30';
    cv.fillRect(x + 15, y + 18, 18, 2.5, c);
    if (sign === '+') cv.fillRect(x + 22.75, y + 10, 2.5, 18, c);
    if (live) cv.target(x, y, 48, 38, run, key, 10);
}
function clampStep(s, v) {
    const st = (s && s.steps) || [v];
    return st.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a), st[0]);
}
function dashed(cv, x, y, w, h, c) {
    const d = 10, g = 7;
    for (let t = 0; t < w; t += d + g) { const l = Math.min(d, w - t); cv.fillRect(x + t, y, l, 2, c); cv.fillRect(x + t, y + h - 2, l, 2, c); }
    for (let t = 0; t < h; t += d + g) { const l = Math.min(d, h - t); cv.fillRect(x, y + t, 2, l, c); cv.fillRect(x + w - 2, y + t, 2, l, c); }
}
function padBtn(cv, x, y, s, what, run, key) {
    cv.roundRect(x, y, s, s, 16, C.cell2);
    const cx = x + s / 2, cy = y + s / 2, a = 13, c = '#ffffff';
    if (what === 'up') cv.quad([[cx, cy - a], [cx + a, cy + a * 0.7], [cx, cy + a * 0.7], [cx - a, cy + a * 0.7]], c);
    else if (what === 'down') cv.quad([[cx, cy + a], [cx - a, cy - a * 0.7], [cx, cy - a * 0.7], [cx + a, cy - a * 0.7]], c);
    else if (what === 'left') cv.quad([[cx - a, cy], [cx + a * 0.7, cy - a], [cx + a * 0.7, cy], [cx + a * 0.7, cy + a]], c);
    else if (what === 'right') cv.quad([[cx + a, cy], [cx - a * 0.7, cy + a], [cx - a * 0.7, cy], [cx - a * 0.7, cy - a]], c);
    else cv.text('Centre', cx, cy + 6, 17, C.blueHi, { align: 'center', font: 'bold', literal: true });
    cv.target(x, y, s, s, run, key, 16);
}
function chevron(cv, x, y, c) { cv.line(x - 4, y - 7, x + 3, y, 2.5, c); cv.line(x + 3, y, x - 4, y + 7, 2.5, c); }
function check(cv, x, y, c) { cv.line(x - 9, y, x - 3, y + 6, 3, c); cv.line(x - 3, y + 6, x + 9, y - 7, 3, c); }

/** Line icons for the rail, about 26 px, centred on (x, y). */
function icon(cv, name, x, y, c, k) {
    if (k && k !== 1) {
        // drawn at about 26 px; scaled about (x, y) by wrapping the canvas calls (the kit's canvas has no transform)
        const t = (px, py) => [x + (px - x) * k, y + (py - y) * k];
        const z = Object.create(cv);
        z.line = (a, b, cc, d, w, col) => { const p = t(a, b), q = t(cc, d); return cv.line(p[0], p[1], q[0], q[1], w * k, col); };
        z.circle = (a, b, r, col) => { const p = t(a, b); return cv.circle(p[0], p[1], r * k, col); };
        z.arc = (a, b, r0, r1, a0, a1, col) => { const p = t(a, b); return cv.arc(p[0], p[1], r0 * k, r1 * k, a0, a1, col); };
        z.strokeRoundRect = (a, b, w, h, r, lw2, col) => { const p = t(a, b); return cv.strokeRoundRect(p[0], p[1], w * k, h * k, r * k, lw2 * k, col); };
        z.polyline = (pts, w, col) => cv.polyline(pts.map((q) => t(q[0], q[1])), w * k, col);
        z.quad = (pts, col) => cv.quad(pts.map((q) => t(q[0], q[1])), col);
        return icon(z, name, x, y, c, 1);
    }
    const lw = 2.2;
    if (name === 'screen') {
        cv.strokeRoundRect(x - 13, y - 10, 26, 17, 3, lw, c);
        cv.line(x - 6, y + 12, x + 6, y + 12, lw, c);
    } else if (name === 'map') {
        cv.polyline([[x - 13, y - 8], [x - 5, y - 11], [x + 5, y - 7], [x + 13, y - 10], [x + 13, y + 9], [x + 5, y + 12], [x - 5, y + 8], [x - 13, y + 11], [x - 13, y - 8]], lw, c);
        cv.line(x - 5, y - 11, x - 5, y + 8, lw, c); cv.line(x + 5, y - 7, x + 5, y + 12, lw, c);
    } else if (name === 'colour') {
        cv.arc(x, y, 9.5, 12, 0, 360, c);
        cv.arc(x, y, 0, 10, 180, 360, c);
    } else if (name === 'lines') {
        [-8, 0, 8].forEach((d) => { cv.circle(x - 10, y + d, 2.2, c); cv.line(x - 4, y + d, x + 13, y + d, lw, c); });
    } else if (name === 'move') {
        cv.line(x - 13, y, x + 13, y, lw, c); cv.line(x, y - 13, x, y + 13, lw, c);
        [[0, -13, -4, -9, 4, -9], [0, 13, -4, 9, 4, 9], [-13, 0, -9, -4, -9, 4], [13, 0, 9, -4, 9, 4]].forEach((t) => {
            cv.line(x + t[0], y + t[1], x + t[2], y + t[3], lw, c); cv.line(x + t[0], y + t[1], x + t[4], y + t[5], lw, c);
        });
    } else if (name === 'badge') {
        cv.strokeRoundRect(x - 14, y - 9, 28, 18, 5, lw, c);
        cv.line(x - 7, y, x + 7, y, lw, c);
    } else if (name === 'alert') {
        cv.polyline([[x, y - 12], [x + 13, y + 10], [x - 13, y + 10], [x, y - 12]], lw, c);
        cv.line(x, y - 4, x, y + 3, lw, c);
        cv.circle(x, y + 6.5, 1.4, c);
    } else if (name === 'gmeter') {
        cv.arc(x, y, 11, 13.2, 0, 360, c);
        cv.line(x - 8, y, x + 8, y, 1.4, c); cv.line(x, y - 8, x, y + 8, 1.4, c);
        cv.circle(x + 4.5, y - 4, 3.2, c);
    } else if (name === 'phone') {
        cv.strokeRoundRect(x - 8, y - 13, 16, 26, 4, lw, c);
        cv.line(x - 3, y + 9, x + 3, y + 9, lw, c);
    } else if (name === 'cog') {
        cv.arc(x, y, 6.5, 9, 0, 360, c);
        for (let i = 0; i < 8; i++) {
            const a = i * Math.PI / 4;
            cv.line(x + Math.sin(a) * 9, y - Math.cos(a) * 9, x + Math.sin(a) * 13, y - Math.cos(a) * 13, 3, c);
        }
    }
}

module.exports = Page;
