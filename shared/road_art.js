'use strict';
/**
 * Road View's pictures (art/road-cars.json, one picture a key; road-list.json, road-sky.json; baked from our own 3D shapes: art-src/road), made only when one is
 * drawn and let go again: the app has little memory to spare (mem_tidy.js). At most KEEP_B of vehicle pictures stay made.
 */
const path = require('path');
const zlib = require('zlib');
const Rec = require('./kit/record');
const ID = 0x72640000, KEEP_B = 3 * 1048576, NONE = Buffer.alloc(4);
let pack = null, cars = null, made = new Map(), bytes = 0, sky = null, turn = 0;

function art() { if (pack === null) { try { pack = require('./kit/pack').open(path.join(__dirname, 'art')); } catch (e) { pack = false; } } return pack; }
function json(name) { try { return art() ? pack.json(name) : null; } catch (e) { return null; } }
/** Planes of w x h, each row as differences -> RGBA; mir: mirrored. */
function rgba(b, w, h, n, mir) {
    const out = Buffer.alloc(w * h * 4, 255);
    for (let c = 0, i = 0; c < n; c++) for (let y = 0; y < h; y++) {
        let v = 0, o = (y * w + (mir ? w - 1 : 0)) * 4 + c; const st = mir ? -4 : 4;
        for (let x = 0; x < w; x++, o += st) { v = (v + b[i++]) & 255; out[o] = v; }
    }
    return out;
}
function skyPic(kind) {
    if (sky && sky.kind === kind) return sky;
    const all = json('road-sky.json'), j = all && all[kind];
    if (!j) return null;
    sky = { kind, id: ID + 1, w: j.w, h: j.h };
    Rec.setImage(sky.id, j.w, j.h, rgba(zlib.inflateSync(Buffer.from(j.z, 'base64')), j.w, j.h, 3));
    return sky;
}
function load() {
    if (cars !== null) return cars;
    const j = json('road-list.json');
    if (!Array.isArray(j)) return (cars = false);
    cars = {}; j.forEach((s, n) => (cars[s[0]] = cars[s[0]] || []).push({ n, d: s[1], a: s[2], p: s[3], w: s[4], h: s[5], ax: s[6], ay: s[7] }));
    return cars;
}
/** A vehicle: rel (rad) where it is seen from against its own heading, q m ahead, its middle's place on the ground X, Y, px a metre. */
function vehicle(cv, kind, rel, q, X, Y, px) {
    if (!load()) return;
    const own = kind === 'own', L = cars[kind] || cars.car; let a = rel * 180 / Math.PI; a = ((a + 180) % 360 + 360) % 360 - 180;
    let b = null, bs = 1e9; const m = own ? a : Math.abs(a);
    for (const s of L) { const e = Math.abs(m - s.a) + (own ? 0 : Math.abs(Math.log(q / s.d)) * 40); if (e < bs) { bs = e; b = s; } }
    const mir = !own && a < 0, id = ID + 0x100 + b.n * 2 + (mir ? 1 : 0); let p = made.get(id);
    if (!p) {
        p = { at: 0, b: b.w * b.h * 4 };
        Rec.setImage(id, b.w, b.h, rgba(zlib.inflateSync(Buffer.from(pack.get('road-cars.json', ('0' + b.n).slice(-2)), 'base64')), b.w, b.h, 4, mir));
        made.set(id, p); bytes += p.b;
        // the ones not drawn for longest go (never this frame's)
        while (bytes > KEEP_B) { let old = null; made.forEach((v, k) => { if (v.at < turn - 1 && k !== id && (old === null || v.at < made.get(old).at)) old = k; }); if (old === null) break; drop(old); }
    }
    p.at = turn;
    const k = px / b.p, ax = mir ? b.w - b.ax : b.ax;
    cv.image(id, X - ax * k, Y - b.ay * k, b.w * k, b.h * k);
}
function drop(id) { bytes -= made.get(id).b; made.delete(id); Rec.setImage(id, 1, 1, NONE); }
/** The screen is closed: everything made goes. */
function free() { made.forEach((v, id) => Rec.setImage(id, 1, 1, NONE)); made = new Map(); bytes = 0; if (sky) { Rec.setImage(sky.id, 1, 1, NONE); sky = null; } cars = null; }
module.exports = { skyPic, vehicle, free, frame: () => { turn++; }, ready: () => !!load(), bytes: () => bytes, ID };
