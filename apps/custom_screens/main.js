'use strict';
/**
 * Custom Screens: designs for the iDrive 7 centre screen, drawn live from the car's data. The first is Pocket Dash, a
 * retro handheld-style dashboard (shared/pocket.js). A canvas screen: it draws only while the app is open on the
 * centre screen. Settings (palette, units, redline, demo data) are the kit's own list behind "All settings", and the
 * two round buttons on the screen change the units and the style.
 */
const mgu = require('./kit/mgu');
const Car = require('./kit/car');
const G = require('./kit/gauges');
const Pocket = require('./pocket');

mgu.run({
    start(ctx) {
        const car = new Car(ctx, ['rpm', 'speed', 'temps', 'gear'], {});
        car.setRedline(ctx.settings.get('redline') || 7000);
        const set = (k, v) => { if (ctx.settings.get(k) !== v) ctx.settings.set(k, v); };
        const next = (list, v) => list[(Math.max(0, list.indexOf(v)) + 1) % list.length];
        let loop = null;
        const render = () => {
            const cv = ctx.canvas(Pocket.SW, 520);
            const bottom = G.pageBottom(cv);
            const hit = Pocket.draw(cv, car.data(), {
                palette: ctx.settings.get('palette'), us: ctx.settings.get('units') !== 'metric', redline: ctx.settings.get('redline'), bottom, now: Date.now(),
            });
            const tap = (b, run, key) => cv.target(b[0] - b[2], b[1] - b[2], b[2] * 2, b[2] * 2, run, key, b[2]);
            tap(hit.unitsBtn, () => set('units', ctx.settings.get('units') === 'metric' ? 'us' : 'metric'), 'pocket:units');
            tap(hit.styleBtn, () => set('palette', next(Object.keys(Pocket.PALETTES), ctx.settings.get('palette'))), 'pocket:style');
            return ctx.ui.image('MAIN_GFX', cv);
        };
        loop = ctx.loop('MAIN', 15, render);
        ctx.settings.onChange(() => { if (loop && loop.kick) loop.kick(); });
        render();
    },
});
