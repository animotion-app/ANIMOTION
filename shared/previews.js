'use strict';
/**
 * previews.js - the theme pictures the settings page shows (page.js). Made on the bench by
 * tools/previews.py into hud/previews/<layout>.json ({ big, small }: w, h, z = base64 of the deflated
 * RGBA rows, or of palette indices with "pal" its colours: rgba()), packed with the rest of hud/ by the build. Each one is inflated on first use and handed to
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

/** A picture's RGBA rows: "z" the deflated RGBA rows, or (with "pal", Dec 16 2026) the deflated rows of palette indices and
 *  "pal" its colours (base64 of up to 256 RGB triples): a fifth of the size, so the Store's on-car build stays under its
 *  200 MiB of writes (the owner's photo, 1.9.90: "Failed: the build wrote more than 209715200 bytes"). Null if malformed. */
function rgba(p) {
    const raw = zlib.inflateSync(Buffer.from(p.z, 'base64'));
    if (!p.pal) return raw.length === p.w * p.h * 4 ? raw : null;
    const pal = Buffer.from(p.pal, 'base64'), n = p.w * p.h;
    if (raw.length !== n) return null;
    const px = Buffer.alloc(n * 4);
    for (let i = 0; i < n; i++) {
        const k = raw[i] * 3, o = i * 4;
        px[o] = pal[k] || 0; px[o + 1] = pal[k + 1] || 0; px[o + 2] = pal[k + 2] || 0; px[o + 3] = 255;
    }
    return px;
}

/** { id, w, h } of layout `name`'s picture ('big' or 'small'), or null when there is none. */
function get(name, size) {
    const key = name + ':' + size;
    if (cache[key] !== undefined) return cache[key];
    let out = null;
    try {
        const p = (data.json('previews/' + name + '.json') || {})[size];
        if (p && p.z) {
            const px = rgba(p);
            if (px) {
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
                const px = rgba(p);
                if (px) fullPx = { name, w: p.w, h: p.h, px };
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
