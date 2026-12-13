'use strict';
/**
 * previews.js - the theme pictures the settings page shows (page.js). Made on the bench by
 * tools/previews.py into hud/previews/<layout>.json ({ big, small }: w, h, z = base64 of the deflated
 * RGBA rows), packed with the rest of hud/ by the build. Each one is inflated on first use and handed to
 * the kit as a pixel image (record.js setImage): the renderer gets it once as a pixmap (renderd.js).
 */
const zlib = require('zlib');
const data = require('./hud_data');
const rec = require('./kit/record');

// our image ids ('HP' + n): clear of the kit's own. The all-in-one app loads a second copy of this module for its HUD
// (global.MGU_HUD_DATA = 'hudw', main.js hudModules) while the kit's image table (record.js) is one for both: each copy
// keeps to its own range, else the HUD's pictures took the cluster's ids and the cluster's theme cards showed HUD pictures
// and the Screens cards went black (Dec 8 2026)
const BASE = 0x48500000 + (global.MGU_HUD_DATA ? 0x8000 : 0);
const cache = Object.create(null);
let next = 0;

/** { id, w, h } of layout `name`'s picture ('big' or 'small'), or null when there is none. */
function get(name, size) {
    const key = name + ':' + size;
    if (cache[key] !== undefined) return cache[key];
    let out = null;
    try {
        const p = (data.json('previews/' + name + '.json') || {})[size];
        if (p && p.z) {
            const px = zlib.inflateSync(Buffer.from(p.z, 'base64'));
            if (px.length === p.w * p.h * 4) {
                const id = BASE + next++;
                rec.setImage(id, p.w, p.h, px);
                out = { id, w: p.w, h: p.h };
            }
        }
    } catch (e) { out = null; }
    cache[key] = out;
    return out;
}

/**
 * A part of layout `name`'s whole-HUD picture ('full'): rect { x, y, w, h } in the HUD's 800x480 px, cut out as an image
 * of its own, { id, w, h, rect } (rect: what it covers, held on the HUD), or null. The Position tab draws the parts of a
 * layout it places apart this way (the Sport rev bar above Waze's window and the rest beside it, page.js), with no clip
 * (the bench's software drawing ignores clips).
 */
let fullPx = null;                       // { name, w, h, px }: the last whole picture inflated, for its parts
function crop(name, rect) {
    const r = { x: Math.max(0, Math.floor(rect.x)), y: Math.max(0, Math.floor(rect.y)) };
    r.w = Math.min(800, Math.ceil(rect.x + rect.w)) - r.x; r.h = Math.min(480, Math.ceil(rect.y + rect.h)) - r.y;
    if (r.w <= 0 || r.h <= 0) return null;
    const key = name + ':crop:' + [r.x, r.y, r.w, r.h].join(',');
    if (cache[key] !== undefined) return cache[key];
    let out = null;
    try {
        if (!fullPx || fullPx.name !== name) {
            fullPx = null;
            const p = (data.json('previews/' + name + '.json') || {}).full;
            if (p && p.z) {
                const px = zlib.inflateSync(Buffer.from(p.z, 'base64'));
                if (px.length === p.w * p.h * 4) fullPx = { name, w: p.w, h: p.h, px };
            }
        }
        if (fullPx) {
            const kx = fullPx.w / 800, ky = fullPx.h / 480;
            const x0 = Math.floor(r.x * kx), y0 = Math.floor(r.y * ky);
            const w = Math.max(1, Math.min(fullPx.w - x0, Math.round(r.w * kx))), h = Math.max(1, Math.min(fullPx.h - y0, Math.round(r.h * ky)));
            const buf = Buffer.alloc(w * h * 4);
            for (let y = 0; y < h; y++) fullPx.px.copy(buf, y * w * 4, ((y0 + y) * fullPx.w + x0) * 4, ((y0 + y) * fullPx.w + x0 + w) * 4);
            const id = BASE + next++;
            rec.setImage(id, w, h, buf);
            out = { id, w, h, rect: r };
        }
    } catch (e) { out = null; }
    cache[key] = out;
    return out;
}

module.exports = { get, crop };
