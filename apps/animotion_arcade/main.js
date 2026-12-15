'use strict';
/**
 * ANIMOTION Arcade (Dec 12 2026, development: the "arcade" branch): party games on the centre screen with phones as
 * the controllers, like G's Games but our own games (no emulator, nothing downloaded). Kart Racer, Sumo Bumpers and
 * Draw & Guess. A separate app from ANIMOTION: the games draw on the centre screen, through the kit's renderer. Since
 * 0.10.0 a game also shows a scoreboard on the cluster and its big moments on the HUD (cluster_hud.js), on a
 * connection to cluster-render of its own, two small layers drawn over ANIMOTION's, only while the car is parked.
 *
 * Activation (0.2.0): ANIMOTION's own (shared/licence.js, activate_page.js, the same server and key). A customer types
 * the code they bought ANIMOTION with; the server knows that code and this car's VIN and signs the same licence again
 * (a code re-activates on its own car), so one purchase covers both apps and still only one car. Until then the
 * activation screen shows and the Arcade opens no game room.
 *
 * The phones reach the car through a game room on the internet (server/arcade: a Cloudflare Worker), so they can be on
 * any network. Games play only while parked (arcade.js parked()).
 */
const mgu = require('./kit/mgu');
const { Arcade } = require('./arcade');
const { Licence } = require('./licence');
const ActivatePage = require('./activate_page');
const { Admin } = require('./admin');
const G = require('./kit/gauges');

const FPS = 30;              // the games are drawn 30 times a second (light on every iDrive 7)

mgu.run({
    start(ctx) {
        const cfg = (ctx.spec.config && ctx.spec.config.arcade) || {};
        let arcade = null, loop = null;
        const open = () => { if (!arcade) { arcade = new Arcade(ctx, cfg); ctx.log.info('arcade: activated, opening the game room'); if (loop) loop.kick(); } };
        const licence = new Licence({ dataDir: ctx.dataDir, log: ctx.log, signals: ctx.signals });
        // testing only (admin.js): an admin code opens it without an activation code; its "Admin" pill is drawn onto the
        // activation screen through a ctx whose ui.image adds it (ANIMOTION's shared activation screen stays as it is)
        const admin = new Admin(ctx);
        const gateUi = Object.create(ctx.ui);
        gateUi.image = (name, cv) => { admin.pill(cv, G.pageBottom(cv)); return ctx.ui.image(name, cv); };
        const gateCtx = Object.create(ctx); gateCtx.ui = gateUi;
        const gate = new ActivatePage(gateCtx, licence, open);
        if (licence.state !== 'need' || admin.unlocked) open();
        else ctx.log.info('arcade: not activated: the activation screen shows (the ANIMOTION code works here)');
        licence.onChange((st) => {
            if (st === 'ok') open();
            // a kept licence that turns out to be another car's (a copied file): close the room
            if (st === 'need' && arcade && !admin.unlocked) { ctx.log.info('arcade: licence not for this car'); try { arcade.stop(); } catch (e) { /* stopping */ } arcade = null; }
            if (loop) loop.kick();
        });
        process.on('exit', () => { try { if (arcade) arcade.stop(); } catch (e) { /* exiting */ } });
        let lastDraw = 0;
        loop = ctx.loop('MAIN', FPS, () => {
            if (!arcade) return admin.open ? admin.render(open) : gate.render();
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
