'use strict';
/**
 * ANIMOTION Arcade (Dec 12 2026, development: the "arcade" branch): party games on the centre screen with phones as
 * the controllers, like G's Games but our own games (no emulator, nothing downloaded). Kart Racer, Sumo Bumpers and
 * Draw & Guess. A separate app from ANIMOTION, so nothing here can touch the cluster or the HUD: it draws only on
 * the centre screen, through the kit's renderer, and never talks to cluster-render.
 *
 * Locked (0.6.0, testing build): only the admin code (admin.js) opens it. Customers' ANIMOTION codes (0.2.0's
 * activation through shared/licence.js) are switched off for now; bring them back before release.
 *
 * The phones reach the car through a game room on the internet (server/arcade: a Cloudflare Worker), so they can be on
 * any network. Games play only while parked (arcade.js parked()).
 */
const mgu = require('./kit/mgu');
const { Arcade } = require('./arcade');
const { Admin } = require('./admin');

const FPS = 30;              // the games are drawn 30 times a second (light on every iDrive 7)

mgu.run({
    start(ctx) {
        const cfg = (ctx.spec.config && ctx.spec.config.arcade) || {};
        let arcade = null, loop = null;
        const open = () => { if (!arcade) { arcade = new Arcade(ctx, cfg); ctx.log.info('arcade: unlocked, opening the game room'); if (loop) loop.kick(); } };
        // testing build (the owner, Dec 13 2026): only the admin code opens it; customers' ANIMOTION codes don't (yet).
        // Until it is entered the admin number pad shows and no game room opens.
        const admin = new Admin(ctx);
        if (admin.unlocked) open();
        else ctx.log.info('arcade: locked: the admin code opens it (testing build)');
        process.on('exit', () => { try { if (arcade) arcade.stop(); } catch (e) { /* exiting */ } });
        let lastDraw = 0;
        loop = ctx.loop('MAIN', FPS, () => {
            if (!arcade) return admin.render(open, { gate: true });
            arcade.tick();
            const now = Date.now();
            // on the GPU renderer the loop runs at the screen's rate: draw at the arcade's own pace
            const fps = arcade.drawFps ? arcade.drawFps() : FPS;
            if (now - lastDraw < 1000 / fps - 4) return;
            lastDraw = now;
            const cv = ctx.canvas(1600, 520);
            arcade.render(cv);
            return ctx.ui.image('MAIN_GFX', cv);
        });
        ctx.onLayout(() => loop.kick());
    },
});
