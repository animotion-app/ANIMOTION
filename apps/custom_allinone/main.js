'use strict';
/**
 * ANIMOTION on the main branch: not the app, a notice (the owner, Dec 27 2026: "add a red disclaimer telling customers if
 * they are on the wrong branch and need to go back to own pack with a small step guide").
 *
 * The MGU Store lists a repository's main branch first, so customers picked it and got a version from early December. main
 * holds only the activation server (server/); the app is on own-pack. This takes the app's place under the same id, so a
 * car that has the old one gets it as an update: BMW's own cluster and HUD come back (this draws only its own page on the
 * centre screen, starts nothing with the car and reads nothing from it) and the page says how to change to own-pack.
 * The app's data stays (the activation, the themes picked), so own-pack's update carries on where it was.
 * Plain Node 8 (the car's 8.16.2).
 */
const mgu = require('./kit/mgu');
const G = require('./kit/gauges');

const W = 1600, H = 520;
const C = { bg: '#2a0508', top: '#7d0f17', text: '#ffffff', soft: '#ffd2d2', card: '#3d0a0f', num: '#ffffff', numText: '#a3121d', gold: '#ffd34d' };
const STEPS = [
    ['Open the MGU Store, then Sources', ''],
    ['Open animotion-app/ANIMOTION and press Remove', 'This only removes the source. Do not uninstall ANIMOTION.'],
    ['Press Add source and type  animotion-app/ANIMOTION', ''],
    ['Choose Branch, then own-pack', 'Not main, and not testing.'],
    ['Open ANIMOTION in the Store and press Update or Install', 'Your activation stays on this car.'],
];

mgu.run({
    start(ctx) {
        const draw = () => {
            const cv = ctx.canvas(W, H), bottom = G.pageBottom(cv);
            cv.clear(C.bg);
            cv.gradientRect(0, 0, W, bottom + 8, [[0, C.top], [0.5, C.bg], [1, C.bg]]);
            const T = (s, x, y, size, color, o) => cv.text(s, x, y, size, color, Object.assign({ literal: true }, o));
            // what is wrong, on the left
            const x = 40;
            cv.roundRect(x, 58, 70, 70, 35, C.num);
            cv.roundRect(x + 30, 71, 10, 28, 5, C.numText); cv.roundRect(x + 29, 105, 12, 12, 6, C.numText);
            T('WRONG VERSION', x + 90, 107, 42, C.text, { font: 'bold' });
            T('You picked the main branch.', x, 180, 26, C.text, { font: 'bold' });
            T('ANIMOTION is on own-pack.', x, 214, 26, C.gold, { font: 'bold' });
            T('This page is all that main has. It draws nothing', x, 262, 18, C.soft);
            T('on your cluster or HUD, so BMW\'s own show.', x, 287, 18, C.soft);
            T('Follow the steps to get your themes back.', x, 312, 18, C.soft);
            T('Cluster blank? Contact us before you start:', x, 354, 18, C.soft);
            T('animotionapp.co.uk', x, 379, 18, C.text, { font: 'bold' });
            T('Park first, and take a photo of this screen.', x, 424, 20, C.gold, { font: 'bold' });
            // the way back, on the right
            const X = 590, WD = W - X - 30, y0 = 52, gap = 8, h = Math.floor((bottom - y0 - 4 * gap - 6) / 5);
            STEPS.forEach(([a, b], i) => {
                const y = y0 + i * (h + gap), m = y + h / 2;
                cv.roundRect(X, y, WD, h, 16, C.card);
                cv.roundRect(X + 16, m - 23, 46, 46, 23, C.num);
                T(String(i + 1), X + 39, m + 10, 28, C.numText, { align: 'center', font: 'bold' });
                T(a, X + 82, b ? m - 2 : m + 8, 24, C.text, { font: 'bold' });
                if (b) T(b, X + 82, m + 24, 17, C.soft);
            });
            return ctx.ui.image('MAIN_GFX', cv);
        };
        const loop = ctx.loop('MAIN', 1, draw);
        ctx.onLayout(() => { if (loop && loop.kick) loop.kick(); });
        draw();
    },
});
