'use strict';
/**
 * Layouts ({ schemaVersion: 2, name, theme?, widgets[] }), for the HUD or the cluster. The built-in ones are
 * hud/layouts/<name>.json (packed into hud.pack by the build). A file of the same
 * name in the app's data folder, <data>/layouts/<name>.json, overrides it: that is
 * where scripts/deploy.sh pushes an edited layout, and the folder is watched, so
 * the HUD picks it up without a restart. Which layout shows is the "hudLayout"
 * setting. Every layout is checked before use; a bad one is refused with the reason.
 */
const fs = require('fs');
const path = require('path');
const data = require('./hud_data');
const visible = require('./visible');
const sensors = require('./sensors');

const TYPES = {
    text: ['text', 'font'],
    cruise: [],                              // the cruise control readout (cruise_paint.js): "font" the figures, "labelFont" SET
    scale: ['font'],
    stripe: [],
    shiftbar: [],
    arc: ['signal', 'min', 'max'],
    revbar: ['barH'],
    mariosky: [],
    mariogl: [],
    mariogr: [],
    artimg: ['art'],
    marioghost: ['art'],
    mariotrack: [],
    gbdash: [],
    gbpic: ['art'],
    gbhud: [],
    gbcdash: [],
    gbcheat: [],
    gbcpic: ['art', 'fire'],
    gbchud: ['part'],
    gbbats: [],
    gbstorm: [],
    gbsfx: [],
    gbswarm: [],
    gbroam: [],
    bssky: [],
    citysky: [],
    citywin: ['signal', 'min', 'max'],
    spidersky: [],
    darksky: [],
    ntsky: [],
    g5sky: [],                               // One Piece Gear 5's two pictures (shared/g5dash.js)
    g5hud: [],                               // One Piece Gear 5's HUD: the sun (or Gear 5's clouds) round the speed (shared/g5dash.js)
    aotsky: [],                              // Attack on Titan's two pictures (shared/aotdash.js)
    wlsky: [],
    fosky: [],                               // Fallout, the owner's design for plug-in hybrids (shared/fodash.js)                               // Wasteland, the plug-in hybrids' theme (shared/wldash.js)
    mssky: [],                               // M Sport, BMW's M Sport cluster (shared/msdash.js)
    m7sky: [],                               // BMW M (ID7), the owner's X3 M photo made live (shared/m7dash.js)
    trksky: [],                              // ID8 Track, BMW's Track view (shared/trkdash.js)
    mhsky: [],                               // M Hybrid, the owner's X3 M dash for plug-in hybrids (shared/mhdash.js)
    aothud: [],                              // Attack on Titan's HUD: the wall and its signal fires under the speed (shared/aotdash.js)
    nthud: ['part'],
    darkring: ['signal', 'min', 'max'],
    bsaura: [],
    bsplanet: ['planet'],
    photo: [],
    scframe: [],
    scpic: [],
    scvideo: [],
    mariobar: ['n', 'pw', 'pitch', 'segH', 'left', 'flatCy', 'rampSteps', 'rise', 'slant'],
    lights: [],
    badge: ['text', 'font', 'tone'],
    fill: [],
    box: [],
    grid: [],
    gridlabels: ['font'],
    segbar: ['signal', 'max'],
    mdash: [],
    sdash: ['geo', 'k', 'band', 'ticks', 'fuelSeg', 'oilSeg', 'strip', 'topEnd'],
    mview: ['path', 'scale', 'dial', 'dialAng', 'line'],
    vdash: ['tach', 'segs'],
    mtach: ['side', 'y0', 'y8', 'ym', 'xm', 'kTop', 'kBot', 'wBot', 'wTop'],
    icon: ['icon'],
    swatch: [],
    swatchimg: [],
    boxes: ['boxes'],
    atext: ['text', 'font'],
    gtext: ['text', 'font'],                 // the GPU speed readout (shaders.js GTEXT): as a text widget, drawn from an atlas
    dial: ['measure'],
    meter: ['signal', 'min', 'max'],
    gmeter: [],
    tiles: ['tiles'],
    revarc: ['center', 'r', 'start', 'sweep'],
    ribbon: ['curve', 'span'],
    deco: [],
    nav: [],
};
const CLASSES = ['ambient', 'content', 'overlay', 'alert'];

class Layouts {
    /** size: the target's [w, h] (800x480 HUD, 1920x720 cluster); widgets must fit on it. */
    constructor(dataDir, log, size) {
        this.size = size || [800, 480];
        this.dir = path.join(dataDir, 'layouts');
        this.log = log;
        this.changeListeners = [];
        this._watch();
    }

    /** Whether a layout called `name` exists (the driver's own or the app's), remembered per name. */
    has(name) {
        if (!this._has) this._has = {};
        if (this._has[name] === undefined) {
            let ok = false;
            try { ok = fs.existsSync(path.join(this.dir, name + '.json')) || !!Object.keys(data.json('layouts/' + name + '.json') || {}).length; } catch (e) { ok = false; }
            this._has[name] = ok;
        }
        return this._has[name];
    }

    /** The layout called `name`, checked; throws with the reason when it can't be used. */
    load(name) {
        if (!/^[a-z0-9_-]+$/i.test(String(name))) throw new Error('bad layout name "' + name + '"');
        const own = path.join(this.dir, name + '.json');
        let raw;
        if (fs.existsSync(own)) {
            try {
                raw = JSON.parse(fs.readFileSync(own, 'utf8'));
            } catch (e) {
                throw new Error('layouts/' + name + '.json is not valid JSON (' + e.message + ')');
            }
        } else {
            raw = data.json('layouts/' + name + '.json');
            if (!raw || !Object.keys(raw).length) throw new Error('there is no layout "' + name + '"');
        }
        this._validate(raw, name);
        // Warn (never refuse) about widgets the driver cannot see: under the hood, under BMW's
        // gear box or belt light on the cluster, outside the windshield window on the HUD.
        const target = this.size[0] === 1920 ? 'panel' : 'hud';
        // once per warning per run: layouts are loaded again and again (previews, the page), and repeating the same
        // lines rotated the app's log away in seconds on the car (Nov 10 2026)
        if (!this._warned) this._warned = new Set();
        visible.check(raw.widgets, target).forEach((w) => {
            const line = 'layout "' + name + '": ' + w;
            if (this._warned.has(line)) return;
            this._warned.add(line);
            this.log.warn(line);
        });
        return raw;
    }

    _validate(p, name) {
        const bad = (why) => { throw new Error('layout "' + name + '": ' + why); };
        if (!p || typeof p !== 'object') bad('not an object');
        if (p.schemaVersion !== 2) bad('schemaVersion must be 2 (got ' + p.schemaVersion + ')');
        if (!Array.isArray(p.widgets)) bad('missing widgets array');
        if (p.slots !== undefined) {
            if (!Array.isArray(p.slots)) bad('"slots" must be a list');
            p.slots.forEach((sl, i) => {
                if (!sl || !sl.id) bad('slots[' + i + '] has no id');
                if (!sensors.get(sl.default)) bad('slot "' + sl.id + '": default "' + sl.default + '" is not a sensor (shared/sensors.js)');
            });
        }
        const ids = {};
        p.widgets.forEach((w, i) => {
            const at = 'widgets[' + i + '] ("' + w.id + '")';
            if (!w.id) bad('widgets[' + i + '] has no id');
            if (ids[w.id]) bad('two widgets are called "' + w.id + '"');
            ids[w.id] = true;
            if (!TYPES[w.type]) bad(at + ' has unknown type "' + w.type + '"');
            ['x', 'y', 'w', 'h'].forEach((k) => { if (typeof w[k] !== 'number' || w[k] < 0) bad(at + ' needs a number ' + k); });
            if (w.x + w.w > this.size[0] || w.y + w.h > this.size[1]) bad(at + ' runs off the ' + this.size[0] + 'x' + this.size[1] + ' display');
            if (w.class && CLASSES.indexOf(w.class) < 0) bad(at + ' has unknown class "' + w.class + '"');
            if (w.exclusive) bad(at + ' sets exclusive, which would hide everything under it (the CarPlay / Android Auto map too)');
            if (w.conn !== undefined && !(Number.isInteger(w.conn) && w.conn >= 0 && w.conn <= 3)) bad(at + ' "conn" must be 0..3 (the connection to cluster-render)');
            if (w.toggle !== undefined && !String(w.toggle).split('&').every((t) => /^!?[a-zA-Z0-9_]+(=[a-zA-Z0-9_]+)?$/.test(t)))   // several joined by & (hud.js _toggleOn)
                bad(at + ' has a bad toggle "' + w.toggle + '"');
            if (w.hole !== undefined && !(Array.isArray(w.hole) && w.hole.length === 4 && w.hole.every((n) => typeof n === 'number'))) bad(at + ' "hole" must be [x, y, w, h]');
            TYPES[w.type].forEach((k) => { if (w[k] === undefined) bad(at + ' (' + w.type + ') needs "' + k + '"'); });
        });
    }

    /** cb() after <data>/layouts/ changes on disk. */
    onChange(cb) { this.changeListeners.push(cb); }

    _watch() {
        try { fs.mkdirSync(this.dir); } catch (e) { /* there already, or the data folder is read-only */ }
        try {
            fs.watch(this.dir, { persistent: false }, () => {
                // debounce: an rsync push touches several files in quick succession
                clearTimeout(this._timer);
                this._timer = setTimeout(() => {
                    this.log.info('layouts/ changed on disk, reloading');
                    this.changeListeners.forEach((cb) => { try { cb(); } catch (e) { this.log.warn('layouts listener: ' + e); } });
                }, 300);
            });
        } catch (e) {
            this.log.warn('layouts: cannot watch ' + this.dir + ' (' + e.message + '); a pushed layout shows after an app restart');
        }
    }
}

module.exports = Layouts;
