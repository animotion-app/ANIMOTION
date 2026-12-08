'use strict';
/**
 * Custom Screens: designs for the iDrive 7 centre screen, drawn live from the car's data. Beerus Space (shared/beerus_screen.js) is the
 * Beerus Space cluster's look with the car's vitals and a music player, blue in Comfort and purple in Sport. Game Boi (shared/gameboi_screen.js) is
 * the Game Boi cluster's console with the car's vitals and a music player; Game Boi Charizard is the same in amber, melting (more in
 * Sport). Mario (shared/mario_screen.js) is the Mario cluster's night sky with ghosts, the speed and gear in the Super Mario
 * font, the car's vitals and a music player. Pocket Dash is a retro handheld-style dashboard (shared/pocket.js). A canvas screen: it draws only while the app is open on the
 * centre screen. Settings (palette, units, redline, demo data) are the kit's own list behind "All settings", and the
 * two round buttons on the screen change the units and the style.
 */
const mgu = require('./kit/mgu');
const Car = require('./kit/car');
const G = require('./kit/gauges');
const Pocket = require('./pocket');
const GameBoi = require('./gameboi_screen');
const Beerus = require('./beerus_screen');
const Mario = require('./mario_screen');
const Showcase = require('./showcase_screen');
const SC = require('./showcase');
const { Relay } = require('./relay');
const fs = require('fs');

// a sideways swipe or the DESIGN pill steps through these
const DESIGNS = ['beerus', 'mario', 'gameboi', 'gbc', 'pocket', 'showcase'];

mgu.run({
    start(ctx) {
        const media = new Pocket.Media();
        let fuelL = null;
        // the drive mode (FES), for Beerus Space's look: names or wire numbers (1..3 Sport, 4..6 Comfort, 7..9 Eco Pro, 10 Adaptive)
        let drive = { sport: false, plus: false, name: null };
        const MODE_NAMES = { 1: 'SPORT', 2: 'SPORT PLUS', 3: 'SPORT INDIVIDUAL', 4: 'COMFORT', 5: 'COMFORT PLUS', 6: 'COMFORT INDIVIDUAL', 7: 'ECO PRO', 8: 'ECO PRO PLUS', 9: 'ECO PRO INDIVIDUAL', 10: 'ADAPTIVE' };
        const extra = {
            'de.bmw.infotainment.drivingexcitement.FES': {
                statusFESVehicleDynamicSwitchHMI: (v) => {
                    const raw = v && v.actualValueModeDrivingExperience;
                    let name = typeof raw === 'number' ? MODE_NAMES[raw] : typeof raw === 'string' ? (/^\d+$/.test(raw.trim()) ? MODE_NAMES[Number(raw)] : raw.trim().toUpperCase().replace(/^PHEV_/, '').replace(/_/g, ' ')) : null;
                    if (!name) return;
                    if (name === 'SPORT DYNAMIC') name = 'SPORT';
                    if (name === 'SPORT EXPERT') name = 'SPORT PLUS';
                    if (name === 'ECO PRO EFFICIENT') name = 'ECO PRO';
                    drive = { sport: /SPORT|BOOST/.test(name), plus: /PLUS|EXPERT/.test(name) && /SPORT/.test(name), name };
                },
            },
            // fuel in litres (255 = none); the tank size is a setting, the car sends litres only
            'de.bmw.infotainment.KombiIF': { statusRangeTankStatus: (v) => { const f = v && v.fluidLevelFuelTank; fuelL = typeof f === 'number' && f >= 0 && f < 255 ? f : null; } },
            // now playing, the front screen's media state (optional: a unit without it just shows NO MUSIC)
            'de.bmw.infotainment.hmi.hmimediastate.HmiMediaState': {
                $instance: 'HMI_CID',
                playerMetadata: (v) => media.feed('meta', v),
                trackProgress: (v) => media.feed('progress', v),
            },
        };
        const car = new Car(ctx, ['rpm', 'speed', 'temps', 'gear'], extra);
        // Showcase: the driver's picture or clip, sent from the phone through the relay (shared/relay.js; the QR code shows
        // on the design while there is neither); a clip plays only in Park
        const parked = () => { const d = car.data(); if (d && d.demo === true) return true; if (d && d.stage) return d.stage === 'P'; return d && typeof d.speed === 'number' && d.speed < 1; };
        const slow = () => { const d = car.data(); return !d || d.demo === true || typeof d.speed !== 'number' || d.speed < 5; };
        const shows = new SC.MediaStore(ctx.dataDir, ctx.log, SC.TARGETS.screen);
        const relay = new Relay({ dataDir: ctx.dataDir, log: ctx.log, target: 'screen',
            host: process.env.MGU_RELAY_HOST || undefined, insecure: !!process.env.MGU_RELAY_HOST, pageUrl: process.env.MGU_RELAY_PAGE || undefined,
            take: (kind, buf, h) => {
                const gone = () => { if (typeof buf === 'string') { try { fs.unlinkSync(buf); } catch (e) { /* gone */ } } };
                if (kind === 'clear') { if (h && (h.what === 'pic' || h.what === 'clip')) shows.clear(h.what === 'pic' ? 'picture' : 'clip'); if (loop && loop.kick) loop.kick(); return null; }
                if (!slow()) { gone(); return 'Only while the car is parked'; }
                let ok = false;
                if (kind === 'pic') ok = shows.savePicture(buf);
                else if (kind === 'clip' && typeof buf === 'string') ok = shows.takeClip(buf);
                else { gone(); return 'The centre screen takes a picture or a clip'; }
                if (loop && loop.kick) loop.kick();
                return ok ? null : 'Wrong size: update the phone page';
            } });
        relay.start();
        car.setRedline(ctx.settings.get('redline') || 7000);
        const set = (k, v) => { if (ctx.settings.get(k) !== v) ctx.settings.set(k, v); };
        const next = (list, v) => list[(Math.max(0, list.indexOf(v)) + 1) % list.length];
        let loop = null;
        const render = () => {
            const cv = ctx.canvas(Pocket.SW, 520);
            const bottom = G.pageBottom(cv);
            const d = car.data(), now = Date.now();
            const tank = Number(ctx.settings.get('tankLitres')) || 65;
            const demo = d && d.demo === true;
            const mi = media.now(now) || (demo ? { title: 'NIGHT DRIVE', artist: 'THE REVS', playing: true, frac: (now / 1000 % 200) / 200, elapsed: now / 1000 % 200, total: 200 } : null);
            const fuel = fuelL !== null ? fuelL / tank : demo ? 0.62 : null;
            const design = DESIGNS.indexOf(ctx.settings.get('design')) >= 0 ? ctx.settings.get('design') : 'beerus';
            const opts = { design, media: mi, fuel, palette: ctx.settings.get('palette'), us: ctx.settings.get('units') !== 'metric', tempF: ctx.settings.get('tempUnit') === 'f', redline: ctx.settings.get('redline'), bottom, now: Date.now(),
                sport: drive.sport, plus: drive.plus, mode: drive.name, place: cv.place };
            opts.media2 = shows; opts.relay = relay; opts.parked = parked();
            const hit = design === 'beerus' ? Beerus.draw(cv, d, opts) : design === 'mario' ? Mario.draw(cv, d, opts) : design === 'gameboi' ? GameBoi.draw(cv, d, opts)
                : design === 'gbc' ? GameBoi.draw(cv, d, Object.assign({}, opts, { palette: 'amber', charizard: true }))
                : design === 'showcase' ? Showcase.draw(cv, d, Object.assign({}, opts, { media: shows })) : Pocket.draw(cv, d, opts);
            const tap = (b, run, key) => cv.target(b[0] - b[2], b[1] - b[2], b[2] * 2, b[2] * 2, run, key, b[2]);
            tap(hit.unitsBtn, () => set('units', ctx.settings.get('units') === 'metric' ? 'us' : 'metric'), 'pocket:units');
            if (design !== 'beerus' && design !== 'gbc' && design !== 'mario') tap(hit.styleBtn, () => set('palette', next(Object.keys(design === 'gameboi' ? GameBoi.PALETTES : Pocket.PALETTES), ctx.settings.get('palette'))), 'pocket:style');
            const pill = hit.designBtn;
            cv.target(pill[0], pill[1], pill[2], pill[3], () => set('design', next(DESIGNS, design)), 'pocket:design', 13);
            // which design this is, one dot each, right of the pill (swipe sideways for the next / previous one)
            const di = DESIGNS.indexOf(design), dcy = pill[1] + pill[3] / 2;
            const dk = design === 'beerus' || design === 'mario' || design === 'showcase' ? '#ffffff' : '#2a2a35';   // light dots on the space picture, dark ones on the consoles' light bodies
            DESIGNS.forEach((n, i) => cv.circle(pill[0] + pill[2] + 20 + i * 18, dcy, i === di ? 5.5 : 4, i === di ? dk : dk + '55'));
            return ctx.ui.image('MAIN_GFX', cv);
        };
        // swipe sideways through the designs: left for the next one, right for the one before
        const step = (k) => { const cur = DESIGNS.indexOf(ctx.settings.get('design')); set('design', DESIGNS[((cur < 0 ? 0 : cur) + k + DESIGNS.length) % DESIGNS.length]); };
        if (ctx.onSwipe) ctx.onSwipe((dir) => step(dir === 'left' ? 1 : -1));
        loop = ctx.loop('MAIN', 15, render);
        ctx.settings.onChange(() => { if (loop && loop.kick) loop.kick(); });
        render();
    },
});
