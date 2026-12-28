'use strict';
/**
 * ANIMOTION (Dec 5 2026; first called All-in-One): the cluster and the HUD in one app (it took over from Custom Clusters and Custom HUDs).
 *
 * Two engines (shared/hud.js) run side by side: the cluster's (the 1920x720 panel, config as Custom Clusters', data in
 * hud.pack, the cluster's layouts) and the HUD's (800x480, config.hud as Custom HUDs', data in hudw.pack, the HUD's
 * layouts, its own data folder data/hud/). The two need their own copies of the shared modules, because those read
 * their data folder when they load (hud_data.js): the HUD's copy is loaded with global.MGU_HUD_DATA = 'hudw' and the
 * module cache cleared of the app's own files, then the cache is put back. The kit's runtime (kit/) is one for both;
 * its signals.js lets the second engine join the first one's SOME/IP proxies.
 *
 * Settings: one file; the HUD's own settings are "hud_" + key (settings_view.js gives its engine and page the plain
 * names). "HUD: matches the cluster theme" (hud_follow): the HUD shows the layout that goes with the cluster theme
 * picked now, its Sport twin in Sport by itself (hud.js FOLLOW, SPORT_TWIN).
 *
 * The page: the cluster's, with a HUD tab that opens the HUD's page (its own tabs, and Cluster to come back).
 * While this app draws a target, Custom Clusters / Custom HUDs step aside on it (hud.js _mergedBeat).
 *
 * Screens (Dec 8 2026): the centre-screen designs that were the Custom Screens app, a tab on the cluster's page
 * (shared/screens_tab.js); opening one draws it across the screen from the cluster engine's car data.
 * Each start of the app turns "HUD: Match the cluster theme" back on: picking a HUD layout yourself turns it off
 * only until the app next starts (the owner's ask).
 */
const fs = require('fs');
const path = require('path');
const mgu = require('./kit/mgu');
const HudApp = require('./hud');
const Page = require('./page');
const { settingsView } = require('./settings_view');
const { Licence } = require('./licence');
const ActivatePage = require('./activate_page');
const { Screens } = require('./screens_tab');

// the theme categories: chips on the Themes and HUD layouts tabs (page.js catChips); BMW's own shows in every one
const CATS = [{ id: 'all', name: 'All' }, { id: 'oem', name: 'OEM', themes: ['m7', 'ms', 'trk'] }, { id: 'hybrid', name: 'Hybrid', themes: ['wl', 'fo'] }, { id: 'anime', name: 'Anime', themes: ['bs', 'nt', 'g5'] }, { id: 'gameboi', name: 'Game Boi', themes: ['gb', 'gbc', 'gbb', 'gbk', 'gbs'] }, { id: 'games', name: 'Games', themes: ['mario'] }, { id: 'heroes', name: 'Heroes', themes: ['city', 'spider', 'gbk', 'gbs'] }, { id: 'villains', name: 'Villains', themes: ['dark'] }];

/** The HUD's copy of the engine and page modules, reading hudw.pack. */
function hudModules() {
    const mine = (k) => path.dirname(k) === __dirname && k !== __filename;
    const kept = {};
    Object.keys(require.cache).forEach((k) => { if (mine(k)) { kept[k] = require.cache[k]; delete require.cache[k]; } });
    global.MGU_HUD_DATA = 'hudw';
    try {
        const out = { HudApp: require('./hud'), Page: require('./page') };
        try { require('./nav'); require('./hud_nav'); } catch (e) { /* loaded when the nav widget first draws */ }
        return out;
    } finally {
        delete global.MGU_HUD_DATA;
        Object.keys(require.cache).forEach((k) => { if (mine(k)) delete require.cache[k]; });
        Object.keys(kept).forEach((k) => { require.cache[k] = kept[k]; });
    }
}
const H = hudModules();

/** The HUD engine's context: its config, its settings seen through settings_view, its own data folder. */
function hudCtx(ctx) {
    const dir = path.join(ctx.dataDir, 'hud');
    try { fs.mkdirSync(dir); } catch (e) { /* there */ }
    const spec = Object.assign({}, ctx.spec, { id: ctx.spec.id + '_hud', config: (ctx.spec.config || {}).hud || { target: 'hud' } });
    return Object.assign(Object.create(ctx), { spec, dataDir: dir, settings: settingsView(ctx.settings, 'hud_') });
}

// the licence (licence.js): one per app run, made by background() or start(), whichever comes first. While the car has no
// licence the engines don't start (nothing on the cluster or the HUD) and the page is the activation screen.
let licence = null;
function getLicence(ctx) {
    if (!licence) {
        licence = new Licence({ dataDir: ctx.dataDir, log: ctx.log, signals: ctx.signals });
        licence.onChange((st) => {
            // the code was switched off (a refund): BMW's own cluster and HUD, and the activation screen in place of the page,
            // from the car's switch-off on; all back when the code is on again or another one is typed (Dec 24 2026)
            if (engines && (licence.off || locked)) { lockApp(ctx, st === 'need'); return; }
            // a kept licence that turns out to be another car's (a copied file): stop drawing
            if (st === 'need' && engines) {
                ctx.log.info('licence: not for this car, the cluster and the HUD are off');
                ['cluster', 'hud'].forEach((k) => { try { if (engines[k]) engines[k].stop(); } catch (e) { /* stopping */ } });
                engines = null;
            }
        });
    }
    return licence;
}
let locked = false, openedPage = null;
function lockApp(ctx, on) {
    if (on === locked) return;
    locked = on;
    ctx.log.info('licence: ' + (on ? 'the code is switched off: BMW\'s own cluster and HUD' : 'the code is on: the themes are back'));
    ['cluster', 'hud'].forEach((k) => { try { if (engines[k]) engines[k].vstate.lock(on); } catch (e) { ctx.log.error('licence lock ' + k + ': ' + (e && e.stack || e)); } });
    lockPage();
}
/** The page shows the activation screen while the code is off (drawn by the page's own loop). */
function lockPage() {
    const p = openedPage;
    if (!p) return;
    if (locked && !p.locked) {
        if (p.cfg.screens && p.cfg.screens.open) p.cfg.screens.close();
        p.locked = new ActivatePage(p.ctx, licence, null);
        p.locked.loop = { kick: () => p.kick() };
    } else if (!locked) p.locked = null;
    p.kick();
}
const licensed = (ctx) => getLicence(ctx).state !== 'need';

// settings taken out on Dec 8 2026 (no longer used here): a value saved before is dropped, so it can't still act
// (inHybrid and inElectric are back since Dec 25 2026: the plug-in hybrids' own theme choices)
const GONE = ['buttonTest', 'pressureUnits', 'powerUnits', 'shiftCue', 'smartTemps', 'showBoost', 'cameraNotch',
    'warnOil', 'warnCoolant', 'warnBoost', 'gFlipLat', 'gFlipLong', 'gRange', 'gTrail', 'badge', 'badgeBMW', 'scColor', 'bsClock',
    'hud_showClock', 'hud_showOil', 'hud_showCoolant', 'hud_showBoost',
    'holiday'];      // Holiday editions: off the Settings tab (the owner, Dec 9 2026), so a saved choice goes back to Off
function dropGone(settings) {
    const v = settings && settings.values;
    if (!v || !settings.file) return;
    const had = GONE.filter((k) => Object.prototype.hasOwnProperty.call(v, k));
    // M Hybrid is gone (the owner, Dec 28 2026): BMW M (ID7), the same dash redrawn, where it was picked
    const mh = ['hudLayout', 'inComfort', 'inSport', 'inEco', 'inHybrid', 'inElectric'].filter((k) => v[k] === 'mh');
    if (!had.length && !mh.length) return;
    had.forEach((k) => { delete v[k]; });
    mh.forEach((k) => { v[k] = 'm7'; });
    try { fs.writeFileSync(settings.file, JSON.stringify(v, null, 1)); } catch (e) { /* read-only: they stay in the file, unused */ }
}

// the car's VIN once the licence has read it: which redline BMW draws (hud.js _bmwRed)
Object.defineProperty(global, 'ANIMOTION_VIN', { configurable: true, get: () => (licence && licence.vin) || '' });

/** A picture or clip of the owner's own is on the cluster (sent from the phone): the settings for it show then. */
// the bottom bar's setting shows once Fallout or Wasteland is on, or picked for any drive mode
const hasStripBar = (page) => ['hudLayout', 'inComfort', 'inSport', 'inEco', 'inHybrid', 'inElectric'].some((k) => /^(fo|wl)$/.test(String(page.get(k)))) || /^(fo|wl)$/.test(String(page.hud && page.hud.activeName));
const hasOwnPicture = (page) => { const s = page.hud && page.hud.shows; return !!s && (s.hasPicture() || s.hasClip()); };
let engines = null;
/** Both engines, started once (background() at the car's start, or start() when opened first); either may be null. */
function startEngines(ctx) {
    if (engines) return engines;
    // the cruise control from the record the head unit sends BMW's HUD, for the cluster's "cruise" widget (shared/cruise.js)
    try { require('./cruise').start(ctx); } catch (e) { ctx.log.warn('cruise: ' + e.message); }
    dropGone(ctx.settings);
    // the HUD matches the cluster theme again at every start, even if a layout picked by hand turned it off; except on
    // Showcase (the owner, Dec 12 2026: a picture or video sent to the HUD puts it on Showcase, and it stays until another
    // HUD is picked or matching is turned back on)
    try {
        if (ctx.settings.item('hud_follow') && ctx.settings.get('hud_follow') !== true) {
            if (ctx.settings.item('hud_hudLayout') && ctx.settings.get('hud_hudLayout') === 'sc') ctx.log.info('HUD: stays on Showcase (app start)');
            else { ctx.settings.set('hud_follow', true); ctx.log.info('HUD: Match the cluster theme back on (app start)'); }
        }
    } catch (err) { /* settings not ready */ }
    // the screen test never carries over a restart
    try { if (ctx.settings.item('screenTest') && ctx.settings.get('screenTest') === true) ctx.settings.set('screenTest', false); } catch (err) { /* settings not ready */ }
    const one = (make, what) => {
        try { const e = make(); e.start(); process.on('exit', () => { try { e.stop(); } catch (err) { /* exiting */ } }); return e; } catch (err) {
            ctx.log.error(what + ' failed to start: ' + (err && err.stack || err));
            return null;
        }
    };
    const cluster = one(() => new HudApp(ctx), 'Cluster');
    const hctx = hudCtx(ctx);
    const hud = one(() => {
        const e = new H.HudApp(hctx);
        // the HUD follows the cluster: the theme the driver picked for now, and a rebuild when the cluster changes
        if (cluster) {
            e.follow = () => cluster._pickedName();
            cluster.onShown = () => { if (e.started && e._layoutName() !== e.activeName) e._rebuild(); };
            cluster.onBcHud = () => e.toggleWazeHud();      // three BC presses: Waze's map on the HUD on or off
        }
        return e;
    }, 'HUD');
    engines = { cluster, hud, hctx };
    // after this turn of the loop: the switch-off's own rebuild first
    if (cluster) cluster.onCarOff = () => setImmediate(() => { if (licence) licence.applyOff(); });
    return engines;
}

mgu.run({
    background(bg) {
        if (bg.settings.get('autoStart') === false) { bg.log.info('Start with the car is off: waiting to be opened'); return null; }
        if (!licensed(bg)) {
            bg.log.info('Not activated: open ANIMOTION to type the activation code');
            // activated later from the page: start then (and with the car next time)
            getLicence(bg).onChange((st) => { if (st === 'ok' && !engines) startEngines(bg); });
            return null;
        }
        return startEngines(bg);
    },
    start(ctx) {
        if (!licensed(ctx)) {
            const open = () => {
                if (gate.main || getLicence(ctx).state !== 'ok') return;
                const e = startEngines(ctx);
                if (e && e.cluster) openPage(ctx, e, gate);
            };
            const gate = new ActivatePage(ctx, getLicence(ctx), open);
            gate.start();
            getLicence(ctx).onChange(() => { try { open(); } catch (e) { ctx.log.error('after activation: ' + (e && e.stack || e)); } });   // a switched-off code turned back on
            return;
        }
        const e = ctx.background || startEngines(ctx);
        if (!e || !e.cluster) return;
        openPage(ctx, e, null);
    },
});

/** The app's page (the cluster's, with the HUD's behind its HUD tab). host: the activation screen, whose loop draws it. */
function openPage(ctx, e, host) {
    const page = new Page(ctx, e.cluster, {
        title: ctx.spec.title, what: 'cluster', host: host || undefined,
        look: { name: 'Themes', style: 'hero', cats: CATS, tags: { aot: 'Levi at sunset · titans in Sport Plus', wl: 'plug-in hybrids · battery · eDrive', fo: 'plug-in hybrids · Vault-Tec · Pip screen', mh: 'BMW M dash · plug-in hybrids · BMW colour', ms: 'BMW ID8 M dash · every car · Waze in the middle', m7: 'BMW iDrive 7 M dash · every car · Waze in the middle', trk: 'BMW ID8 Track view · BC turns speedo, Waze, menus', mario: 'night sky · ghosts', gb: 'handheld · sleepy / charged', gbc: 'handheld · fire · melting', gbb: 'handheld · silver · blue in Sport', gbk: 'handheld · black · bats', gbs: 'handheld · magic · portal in Sport', bs: 'space · purple fire in Sport', city: 'night city · skyscraper gauges', spider: 'sunset city · night in Sport', dark: 'neon city · searchlights', nt: 'moonlit shore · lantern gauges · leaves on mode change', g5: 'sunset at Enies Lobby · Gear 5 in Sport Plus' } },
        tabs: ['look', 'hud', 'screens', 'bmw', 'map', 'phone', 'settings'],
        settings: ['units', 'tempUnit', 'clock', 'timeZone', 'tankLitres', 'redline', 'shiftBefore', 'coldGuard', 'mBadge', 'stripFill', 'animRate', 'intro', 'weather', 'nightDim', 'bcThemes', 'msgRoom', 'roadSign', 'oemFuel', 'oemList', 'oemPicture', 'oemOverMap', 'screenTest', 'memCheck', 'demo', 'autoStart'],
        // the Settings tab's filters (page.js settingsTab); the HUD's settings are here too (its page has no Settings tab)
        settingGroups: [
            { id: 'general', name: 'General', keys: ['units', 'tempUnit', 'clock', 'timeZone', 'tankLitres', 'redline', 'shiftBefore', 'coldGuard'] },
            // BMW colour's own (colour, style, preset, the two hues) are on its page only, and the bats on the HUD's page
            // (the owner, Dec 28 2026: "tidy up settings section remove anything which isnt nessaary")
            { id: 'cluster', name: 'Cluster', keys: ['animRate', 'intro', 'weather', 'nightDim', 'bcThemes', 'msgRoom', 'roadSign', 'mBadge', 'stripFill', 'oemFuel', 'oemList', 'oemPicture', 'oemOverMap'] },
            { id: 'hud', name: 'HUD', strip: /^HUD: /, keys: ['hud_on', 'hud_follow', 'hud_wazeShow', 'hud_wazeOnHud', 'hud_navDirections', 'hud_lyricShift'] },
            // tools for testing and checking a car (the owner, Dec 11 2026: kept apart from the everyday settings): the
            // memory check, demo data (made-up readings without a car) and Start with the car (off only for testing)
            { id: 'dev', name: 'Developer', keys: ['screenTest', 'memCheck', 'demo', 'autoStart'] },
        ],
        // settings that only do something with a picture sent from the phone show once there is one
        settingWhen: { stripFill: hasStripBar, oemPicture: hasOwnPicture, oemOverMap: hasOwnPicture },
        screens: new Screens(ctx, e.cluster),
        pair: { go: () => { page.guestOn = true; }, value: () => (hudPage ? hudPage.layoutName(hudPage.shownName()) : 'not running') + (e.hud && e.hctx.settings.get('follow') ? ' · follows' : '') },
    });
    // the HUD's page: drawn by the cluster page's loop while open; its Cluster tab goes back
    const hudPage = e.hud ? new H.Page(Object.assign(Object.create(ctx), { settings: e.hctx.settings }), e.hud, {
        title: ctx.spec.title, what: 'HUD', host: page,
        look: { name: 'HUD layouts', style: 'cards', cats: CATS.filter((c) => c.id !== 'hybrid'), tags: { aot: 'the wall · signal fires', mario: 'rev bar in Sport', gb: 'pixel · rpm bar in Sport', gbc: 'melting · rpm bar in Sport', gbb: 'silver · rpm bar in Sport', gbk: 'yellow · rpm bar in Sport', gbs: 'gold · violet in Sport', bs: 'space · rpm bar in Sport', city: 'emblem · speed and gear', spider: 'spider logo · speed and gear', dark: 'Joker card · speed and gear', nt: 'paper lantern · lantern revs in Sport', g5: 'setting sun · Gear 5 clouds in Sport Plus', sc: 'your picture', lyrics: 'live lyrics', off: "BMW's own HUD" } },
        tabs: ['cluster', 'look', 'position', 'colours', 'phone'],     // its settings: the app's Settings tab, HUD
        settings: ['on', 'follow', 'gbkBats', 'wazeShow', 'wazeOnHud', 'navDirections', 'lyricShift'],
        modeCheck: ['HMI', 'MDrive', 'Sport2'],
        pair: { go: () => { page.guestOn = false; }, value: () => page.layoutName(page.shownName()) },
    }) : null;
    if (hudPage) { page.guest = hudPage; hudPage.start(); } else page.cfg.tabs = page.cfg.tabs.filter((t) => t !== 'hud');
    // Screens: a design across the screen redraws with the page's loop; a sideways swipe steps through them
    page.cfg.screens.onChange = () => page.kick();
    // the title bar's SETTINGS button opens this page's own Settings tab (General / Cluster / HUD), not the kit's list
    // of every setting (the owner, Dec 9 2026: a third settings screen)
    ctx.onSettingsButton = () => {
        if (page.cfg.screens.open) page.cfg.screens.close();
        page.guestOn = false; page.picker = null; page.tab = 'settings'; page.kick();
        return true;
    };
    if (ctx.onSwipe) ctx.onSwipe((dir) => {
        if (page.cfg.screens.open) page.cfg.screens.step(dir === 'left' ? 1 : -1);
        else (page.guestOn && page.guest ? page.guest : page).swipe(dir);      // the next page of cards (Themes, HUD layouts, Screens)
    });
    page.start();
    openedPage = page;
    if (host) { host.main = page; host.kick(); }
    if (locked) lockPage();
}
