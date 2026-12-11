'use strict';
/**
 * mem_probe.js - measures cluster-render's pixel memory on the car, for the log (and so the bench can be set to match).
 *
 * The service has 16 MiB of pixel memory for every app's images together (Compositor::add_image counts an image twice)
 * and refuses past it ("the service's pixel memory is full"), but it reports no total. So, on its own connection
 * (<app>_mem), this asks for blank r8 assets in halving sizes until refused: a refusal reserves nothing, so what was
 * accepted is the room left, to 2 KB. Assets, not image layers: cluster-render allows 32 layers service-wide and a
 * theme with its HUD, curtain and Waze uses about 28 of them. Then:
 *   - one hidden image layer of known size, and the room measured again: how the service counts an asset against an
 *     image (an image counts twice), so the room in the service's own bytes;
 *   - with the memory nearly full, a 1 MiB asset dropped and asked for again every 20 ms: how long after a drop the
 *     service has the memory back (a theme switch drops one theme's images and makes the next one's).
 * Everything it asked for is dropped and its connection closed. Nothing is drawn. It takes a few seconds.
 *
 *   const r = await probe({ ClusterRender, app, socketPath, target, log, stillOk: () => parked })
 *   -> { roomBytes, assetFactor, freeMs, ours: { images, assets, held }, othersBytes } or { error }
 */
const MIB = 1048576;
const POOL = 16 * MIB;                   // the service's pixel memory (Compositor; docs/DEVELOPING.md)
const W = 2048;                          // asset width (the service's limit)
const ROWS = [2048, 1024, 512, 256, 128, 64, 32, 16, 8, 4, 2, 1];   // halving heights: r8 W x rows, 4 MiB down to 2 KB
const MAX_ASSETS = 64;                   // never more than this many at once
const ASK_MS = 3000;                     // no status answer in this: give up
const FREE_TRY_MS = 20, FREE_MAX_MS = 3000;

function probe(o) {
    const log = o.log, target = o.target || 'panel';
    const c = new o.ClusterRender(o.app + '_mem', o.socketPath);
    const refused = new Map();           // ref -> reason
    let statusWait = null;
    c.on('refused', (op, ref, reason) => { refused.set(ref, String(reason || op)); });
    c.on('status', () => { if (statusWait) { const f = statusWait; statusWait = null; f(true); } });
    // one round trip: the service answers in order, so a refusal of what was sent before arrives first
    const ask = () => new Promise((res) => {
        const t = setTimeout(() => { statusWait = null; res(false); }, ASK_MS);
        statusWait = (ok) => { clearTimeout(t); res(ok); };
        c.status();
    });
    const held = [];
    let lastWhy = '', capped = false;     // an asset refused for another reason (the service's asset limits)
    // an asset of rows x W (r8): its ref if the service kept it, 0 if refused for memory, null if refused otherwise
    const tryAsset = async (rows) => {
        const ref = c.asset({ target, format: 'r8', w: W, h: rows, sampling: 'nearest' });
        if (!ref) return null;
        if (!(await ask())) throw new Error('cluster-render did not answer');
        if (refused.has(ref)) {
            const why = refused.get(ref); c.drop(ref);
            if (/pixel memory/.test(why)) return 0;
            lastWhy = why;
            return null;
        }
        return ref;
    };
    // fill with halving sizes; returns the raw bytes accepted (the assets stay held)
    const fill = async () => {
        let bytes = 0;
        for (const rows of ROWS) {
            for (;;) {
                if (o.stillOk && !o.stillOk()) throw new Error('the car moved off');
                if (held.length >= MAX_ASSETS) return bytes;
                const ref = await tryAsset(rows);
                if (ref === null) {
                    // the service's asset limits (16 a connection, 32 in all): what fitted so far is all we can say
                    if (/too many assets/.test(lastWhy)) { capped = true; return bytes; }
                    throw new Error('an asset was refused: ' + lastWhy);
                }
                if (!ref) break;
                held.push({ ref, bytes: W * rows });
                bytes += W * rows;
            }
        }
        return bytes;
    };
    const dropAll = () => { while (held.length) c.drop(held.pop().ref); };
    const ours = () => {
        let images = 0, assets = 0;
        o.ClusterRender.all().forEach((x) => { if (x !== c && x.ready) { const p = x.memBytes(); images += p.images; assets += p.assets; } });
        return { images, assets };
    };
    const ready = () => new Promise((res, rej) => {
        if (c.ready) return res();
        const t = setTimeout(() => rej(new Error('no connection to cluster-render')), 5000);
        c.once('ready', () => { clearTimeout(t); res(); });
    });
    const run = async () => {
        c.connect();
        await ready();
        const own = ours();
        // 1. the room left, in asset bytes
        const room1 = await fill();
        // 2. how long the memory takes to come back after a drop: the last 1 MiB-ish asset out, asked for again
        let freeMs = null;
        const big = held.filter((h) => h.bytes >= MIB / 2)[0];
        if (big) {
            c.drop(big.ref); held.splice(held.indexOf(big), 1);
            const t0 = Date.now();
            for (;;) {
                const ref = await tryAsset(big.bytes / W);
                if (ref) { held.push({ ref, bytes: big.bytes }); freeMs = Date.now() - t0; break; }
                if (ref === null || Date.now() - t0 > FREE_MAX_MS) break;
                await new Promise((r) => setTimeout(r, FREE_TRY_MS));
            }
        }
        dropAll();
        await ask();
        await new Promise((r) => setTimeout(r, (freeMs || 0) + 200));
        // 3. how an asset counts: one hidden 960 x 360 image layer (1.3 MiB raw, counted twice), then the room again
        let assetFactor = null, imgNote = '';
        const IW = 960, IH = 360;
        const img = c.image({ target, klass: 'content', z: 0, x: 0, y: 0, w: IW, h: IH, iw: IW, ih: IH, visible: false });
        if (img && (await ask()) && !refused.has(img)) {
            const room2 = await fill();
            const imageCost = room1 - room2;            // asset bytes the image took
            if (imageCost > 0) assetFactor = Math.round((IW * IH * 4 * 2 / imageCost) * 10) / 10;
            dropAll();
            c.drop(img);
        } else imgNote = img && refused.has(img) ? ' (the test image was refused: ' + refused.get(img) + ')' : ' (no test image)';
        // the room in the service's own bytes: an asset byte costs assetFactor (2 if it counts assets like images)
        const f = assetFactor || 2;
        const roomBytes = room1 * f;
        const oursBytes = own.images * 2 + own.assets * f;
        return { roomBytes, assetFactor, freeMs, ours: own, oursBytes, othersBytes: POOL - roomBytes - oursBytes,
            note: imgNote + (capped ? ' (the service\'s asset limit stopped it: at least this much free, others at most this)' : '') };
    };
    return run().catch((e) => ({ error: e.message })).then((r) => {
        try { dropAll(); } catch (e) { /* closing frees them */ }
        setTimeout(() => c.close(), 300);
        return r;
    });
}

const mib = (b) => (b / MIB).toFixed(2) + ' MiB';
/** The log line for a result. */
function describe(r) {
    if (r.error) return 'memory check: stopped (' + r.error + '); everything it held is freed';
    return 'memory check: ' + mib(r.roomBytes) + ' of 16 MiB free; ours ' + mib(r.oursBytes) + ' (images ' + mib(r.ours.images) + ' x2, assets ' +
        mib(r.ours.assets) + ' x' + (r.assetFactor || '2?') + '), others (Waze, other apps) ' + mib(r.othersBytes) +
        '; an asset counts x' + (r.assetFactor === null ? '? (not measured)' : r.assetFactor) +
        '; memory back ' + (r.freeMs === null ? 'not measured' : r.freeMs + ' ms') + ' after a drop' + (r.note || '');
}

module.exports = { probe, describe, POOL };
