'use strict';
/**
 * snap.js - a whole-machine save for emulator cores that have no save state of their own (the Game Boy Advance and
 * SNES cores). It walks the core's objects from one root, in a fixed order, and keeps every number, string, boolean and
 * memory array it finds. Loading walks the same objects of a fresh core (same game) in the same order and puts them
 * back, so object links never need saving: the fresh core already has them.
 *
 *   const s = Snap.save(root, { skip, drop })   -> plain object (JSON)
 *   Snap.load(root, s, { skip, drop })
 *
 * Kept out: arrays over 1 MB (the game itself: it never changes, and the fresh core already has it), keys in `skip`
 * (things like a host's callbacks), and the memory blocks of the arrays in `drop` (a smaller game, tables that never
 * change, the picture the core draws again on its next frame). A function held in a property is kept by the name it has on the object's
 * prototype (cores swap these as the machine changes mode), and a method bound to its own object (`this.f = this.g.bind(this)`)
 * by the method's name, bound again on loading; any other function is left as the fresh core made it.
 *
 * Plain Node 8.
 */
const BIG = 1 << 20;

function isTyped(v) { return ArrayBuffer.isView(v) && !(v instanceof DataView); }

function protoName(obj, fn) {
    for (let p = Object.getPrototypeOf(obj); p && p !== Object.prototype; p = Object.getPrototypeOf(p)) {
        for (const k of Object.getOwnPropertyNames(p)) {
            let v;
            try { v = p[k]; } catch (e) { continue; }
            if (v === fn) return k;
        }
    }
    return null;
}

function dropped(opts) {
    const d = new Set();
    ((opts && opts.drop) || []).forEach((a) => { if (a && a.buffer) d.add(a.buffer); });
    return d;
}

function walk(root, skip, visit) {
    const seen = new Map();
    const queue = [root];
    seen.set(root, 0);
    for (let qi = 0; qi < queue.length; qi++) {
        const obj = queue[qi];
        const keys = Array.isArray(obj) ? Object.keys(obj) : Object.keys(obj).sort();
        for (const k of keys) {
            if (skip && skip.has(k)) continue;
            const v = obj[k];
            if (v && typeof v === 'object' && !isTyped(v) && !(v instanceof ArrayBuffer) && !(v instanceof DataView)) {
                if (!seen.has(v)) { seen.set(v, queue.length); queue.push(v); }
                continue;
            }
            visit(qi, obj, k, v);
        }
    }
}

function enc(a) { return Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64'); }

const Snap = {
    save(root, opts) {
        const skip = new Set((opts && opts.skip) || []);
        const drop = dropped(opts);
        const out = {};
        const bufs = new Map();         // one copy of each memory block, even when several views look at it
        walk(root, skip, (i, obj, k, v) => {
            const key = i + '.' + k;
            const t = typeof v;
            if (t === 'number' && !isFinite(v)) out[key] = [3, String(v)];
            else if (t === 'number' || t === 'boolean' || t === 'string' || v === null) out[key] = [0, v];
            else if (t === 'function') {
                const n = protoName(obj, v);
                if (n) out[key] = [2, n];
                else if (/^bound /.test(v.name)) { const m = v.name.slice(6); if (typeof obj[m] === 'function' && protoName(obj, obj[m]) === m) out[key] = [4, m]; }
            }
            else if (isTyped(v) && v.byteLength <= BIG && !drop.has(v.buffer)) {
                if (bufs.has(v.buffer) && bufs.get(v.buffer).off === v.byteOffset && bufs.get(v.buffer).len === v.byteLength) return;
                bufs.set(v.buffer, { off: v.byteOffset, len: v.byteLength });
                out[key] = [1, enc(v)];
            }
        });
        return out;
    },
    load(root, s, opts) {
        const skip = new Set((opts && opts.skip) || []);
        walk(root, skip, (i, obj, k, v) => {
            const e = s[i + '.' + k];
            if (!e) return;
            if (e[0] === 0) { obj[k] = e[1]; return; }
            if (e[0] === 3) { obj[k] = Number(e[1]); return; }
            if (e[0] === 2) { const f = obj[e[1]]; if (typeof f === 'function') obj[k] = f; return; }
            if (e[0] === 4) { const f = obj[e[1]]; if (typeof f === 'function') obj[k] = f.bind(obj); return; }
            if (e[0] === 1 && isTyped(v)) {
                const b = Buffer.from(e[1], 'base64');
                new Uint8Array(v.buffer, v.byteOffset, v.byteLength).set(b.subarray(0, v.byteLength));
            }
        });
    },
};

module.exports = Snap;
