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
 */
const fs = require('fs');
const path = require('path');
const mgu = require('./kit/mgu');
const HudApp = require('./hud');
const Page = require('./page');
const { settingsView } = require('./settings_view');

// the theme categories: chips on the Themes and HUD layouts tabs (page.js catChips); BMW's own shows in every one
const CATS = [{ id: 'all', name: 'All' }, { id: 'anime', name: 'Anime', themes: ['bs'] }, { id: 'gameboi', name: 'Game Boi', themes: ['gb', 'gbc'] }, { id: 'games', name: 'Games', themes: ['mario'] }];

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

let engines = null;
/** Both engines, started once (background() at the car's start, or start() when opened first); either may be null. */
function startEngines(ctx) {
    if (engines) return engines;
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
        }
        return e;
    }, 'HUD');
    engines = { cluster, hud, hctx };
    return engines;
}

mgu.run({
    background(bg) {
        if (bg.settings.get('autoStart') === false) { bg.log.info('Start with the car is off: waiting to be opened'); return null; }
        return startEngines(bg);
    },
    start(ctx) {
        const e = ctx.background || startEngines(ctx);
        if (!e || !e.cluster) return;
        const page = new Page(ctx, e.cluster, {
            title: ctx.spec.title, what: 'cluster',
            look: { name: 'Themes', style: 'hero', cats: CATS, tags: { mario: 'night sky · ghosts', gb: 'handheld · sleepy / charged', gbc: 'handheld · fire · melting', bs: 'space · planet dials' } },
            tabs: ['look', 'hud', 'bmw', 'map', 'phone', 'settings'],
            settings: ['units', 'tempUnit', 'pressureUnits', 'powerUnits', 'clock', 'timeZone', 'tankLitres', 'redline', 'marioBpm', 'oemPicture', 'oemOverMap', 'oemTint', 'bsClock', 'shiftBefore', 'coldGuard', 'showBoost', 'nightDim', 'cameraNotch', 'keepStrip', 'msgRoom', 'bcThemes', 'buttonTest', 'autoStart', 'holiday', 'demo'],
            modeCheck: ['HMI', 'MDrive', 'Engine', 'Sport2'],
            pair: { go: () => { page.guestOn = true; }, value: () => (hudPage ? hudPage.layoutName(hudPage.shownName()) : 'not running') + (e.hud && e.hctx.settings.get('follow') ? ' · follows' : '') },
        });
        // the HUD's page: drawn by the cluster page's loop while open; its Cluster tab goes back
        const hudPage = e.hud ? new H.Page(Object.assign(Object.create(ctx), { settings: e.hctx.settings }), e.hud, {
            title: ctx.spec.title, what: 'HUD', host: page,
            look: { name: 'HUD layouts', style: 'cards', cats: CATS, tags: { mario: 'rev bar in Sport', gb: 'pixel · rpm bar in Sport', gbc: 'melting · rpm bar in Sport', bs: 'space · rpm bar in Sport', sc: 'your picture', lyrics: 'live lyrics', off: "BMW's own HUD" } },
            tabs: ['cluster', 'look', 'position', 'colours', 'phone', 'settings'],
            settings: ['on', 'follow', 'showClock', 'showOil', 'showCoolant', 'showBoost', 'navDirections'],
            modeCheck: ['HMI', 'MDrive', 'Sport2'],
            pair: { go: () => { page.guestOn = false; }, value: () => page.layoutName(page.shownName()) },
        }) : null;
        if (hudPage) { page.guest = hudPage; hudPage.start(); } else page.cfg.tabs = page.cfg.tabs.filter((t) => t !== 'hud');
        page.start();
    },
});
