'use strict';
/**
 * ANIMOTION Arcade (Dec 12 2026, development: the "arcade" branch): party games on the centre screen with phones as
 * the controllers, like G's Games but our own games (no emulator, nothing downloaded). Kart Racer, Sumo Bumpers and
 * Draw & Guess. A separate app from ANIMOTION, so nothing here can touch the cluster or the HUD: it draws only on
 * the centre screen, through the kit's renderer, and never talks to cluster-render.
 *
 * The phones reach the car through a game room on the internet (server/arcade: a Cloudflare Worker), so they can be on
 * any network. Games play only while parked (arcade.js parked()).
 */
const mgu = require('./kit/mgu');
const { Arcade } = require('./arcade');

const FPS = 30;              // the games are drawn 30 times a second (light on every iDrive 7)

mgu.run({
    start(ctx) {
        const cfg = (ctx.spec.config && ctx.spec.config.arcade) || {};
        const arcade = new Arcade(ctx, cfg);
        process.on('exit', () => { try { arcade.stop(); } catch (e) { /* exiting */ } });
        let lastDraw = 0;
        ctx.loop('MAIN', FPS, () => {
            arcade.tick();
            const now = Date.now();
            // on the GPU renderer the loop runs at the screen's rate: draw every other frame
            if (now - lastDraw < 1000 / FPS - 4) return;
            lastDraw = now;
            const cv = ctx.canvas(1600, 520);
            arcade.render(cv);
            return ctx.ui.image('MAIN_GFX', cv);
        });
    },
});
