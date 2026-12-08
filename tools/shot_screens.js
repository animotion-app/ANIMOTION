'use strict';
/**
 * shot_screens.js - full-size shots of ANIMOTION's centre-screen designs (the Screens tab), for tools/screen_previews.py.
 *
 *   node tools/shot_screens.js <dist/custom_allinone> <out dir>
 *
 * Runs the built app in the kit's stub head unit (demo data), opens each design without its Menu pill and writes
 * <out dir>/<id>.png (1600x520, the kit's software drawing).
 */
const fs = require('fs');
const path = require('path');
const Module = require('module');

const stage = path.resolve(process.argv[2] || 'dist/custom_allinone'), out = path.resolve(process.argv[3] || 'preview/screens');
const ROOT = path.join(__dirname, '..');
const dataDir = path.join(out, '.data');
fs.mkdirSync(dataDir, { recursive: true });
try { fs.unlinkSync(path.join(dataDir, 'settings.json')); } catch (e) { /* fresh */ }
const log = { info: () => {}, warn: () => {}, error: (...a) => console.error(a.map((x) => (x && x.stack) || String(x)).join(' ')), debug: () => {} };
const pages = [];
const realLoad = Module._load;
Module._load = function (req) {
    const m = realLoad.apply(this, arguments);
    if (req === './page' && typeof m === 'function' && !m.__shot) {
        const P = class extends m { constructor(...a) { super(...a); pages.push(this); } };
        P.__shot = true;
        return P;
    }
    return m;
};
const { headUnit } = require(path.join(ROOT, 'kit', 'tools', 'hu-stub.js'));
const hu = headUnit(stage, { live: true, dataDir, log, image: () => Promise.resolve() });
hu.start();
setTimeout(() => {
    const page = pages.find((p) => p.cfg && p.cfg.screens);
    if (!page) { console.error('no Screens tab'); process.exit(1); }
    const K = path.join(stage, 'source', 'javascript', 'kit');
    const { play } = require(path.join(K, 'record.js'));
    const { Canvas } = require(path.join(K, 'canvas.js'));
    let last = null;
    const ui = page.ctx.ui, img = ui.image.bind(ui);
    ui.image = (id, cv) => { last = cv; return img(id, cv); };
    const sc = page.cfg.screens;
    sc.designs.forEach((d) => {
        sc.show(d.id);
        sc.render({ preview: true });
        const c = new Canvas(last.w, last.h);
        play(last.words(), c);
        fs.writeFileSync(path.join(out, d.id + '.png'), c.png());
        console.log('wrote ' + path.join(out, d.id + '.png'));
    });
    process.exit(0);
}, 5000);
