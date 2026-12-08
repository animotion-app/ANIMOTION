'use strict';
/**
 * signals.js - read live vehicle signals over SOME/IP.
 *
 * Interface configs come from the app's own oap_<uid>/someipInterfaces/,
 * which the installer generates from the app's manifest.json with BMW's own
 * generator (kit/tools/oapgen) against the unit's master catalog
 * /etc/oap/someip/someip-interfaces.json - exactly what MainApp does when it
 * installs an app. So any interface/field listed in app.json "signals" is
 * reachable, not just the trimmed MainApp subset.
 *
 *   const sub = await signals.watch('de.bmw.infotainment.vehicle.CDS', '1', {
 *       statusEngineSpeed2: (v) => rpm = v.actualValueRPMEngineCrankshaft,
 *   });
 *   sub.available  // true once the provider (the car) answers
 */
const fs = require('fs');
const path = require('path');

let someip = null;
try { someip = require('someip'); } catch (e) { /* host preview / not installed */ }

const APP_ROOT = path.resolve(__dirname, '..', '..', '..');
const DIRS = [path.join(APP_ROOT, 'someipInterfaces'), path.join(__dirname, '..', '..', 'someipdefs')];

// The native binding deadlocks (main thread stuck on a futex) when buildProxy/
// init run inline inside the app's promise chains next to the SDK's own SOME/IP
// traffic. The SDK always calls them from a fresh setImmediate tick, one at a
// time - do the same.
let chain = Promise.resolve();
function nativeTick(fn) {
    const run = () => new Promise((resolve, reject) => setImmediate(() => { try { Promise.resolve(fn()).then(resolve, reject); } catch (e) { reject(e); } }));
    const p = chain.then(run, run);
    chain = p.catch(() => {});
    return p;
}

function loadConfig(iface) {
    const f = iface.replace(/\./g, '_') + '.json';
    for (const d of DIRS) {
        try { return JSON.parse(fs.readFileSync(path.join(d, f), 'utf8')); } catch (e) { /* next */ }
    }
    throw new Error('no SOME/IP config for ' + iface + ' (add it to app.json "signals")');
}

/**
 * Build a proxy and subscribe to fields. handlers = { fieldName: fn(value) }.
 * Also does an initial getValue() for fields that have a getter, so values
 * show up without waiting for the next change.
 * opts.pollMs: also re-read those fields that often while the provider is available - for
 * fields a car may not notify (BMW's x_call only ever reads TPMS, it never subscribes).
 */
/*
 * One proxy per interface instance for the whole app (bimmer-lab addition, Dec 5 2026): an app that runs two engines
 * (Custom Clusters with its HUD) watches the same interfaces twice; the second watch() joins the first one's proxy
 * instead of building another (the native binding is not known to like two proxies of one service in one process).
 * Its handlers are added to the same fields (and get each field's last value at once), new fields are subscribed on
 * the same proxy, and both get the same result.
 */
const SHARED = new Map();        // "iface|instance" -> { res: Promise of the first watch's result, fan, last, cfg }
async function watch(iface, instance, handlers, log, opts) {
    const key = iface + '|' + instance;
    const e = SHARED.get(key);
    if (!e) {
        const n = { fan: {}, last: {}, cfg: null };
        SHARED.set(key, n);
        const own = {};
        Object.keys(handlers || {}).forEach((f) => { n.fan[f] = [handlers[f]]; own[f] = fanOut(n, f, iface, log); });
        n.res = watchOne(iface, instance, own, log, opts);
        return n.res;
    }
    const res = await e.res;
    const extra = [];
    Object.keys(handlers || {}).forEach((f) => {
        if (e.fan[f]) {
            e.fan[f].push(handlers[f]);
            if (Object.prototype.hasOwnProperty.call(e.last, f)) { const v = e.last[f]; setImmediate(() => { try { handlers[f](v); } catch (err) { if (log) log.warn(iface + '.' + f + ': ' + err); } }); }
        } else { e.fan[f] = [handlers[f]]; extra.push(f); }
    });
    if (extra.length && res.proxy) {
        const p = res.proxy;
        let cfg = null;
        try { cfg = loadConfig(iface); } catch (err) { /* no getters then */ }
        const fetch = () => extra.forEach((f) => { if (cfg && cfg.fields && cfg.fields[f] && cfg.fields[f].getter) p.getValue(f, 3000).then(fanOut(e, f, iface, log)).catch(() => {}); });
        for (const f of extra) {
            try { await on(p, f, fanOut(e, f, iface, log), log); } catch (err) { if (log) log.warn('subscribe ' + iface + '.' + f + ': ' + err); }
        }
        if (res.available) setImmediate(fetch);
        if (opts && opts.pollMs) setInterval(() => { if (res.available) setImmediate(fetch); }, opts.pollMs);
    }
    return res;
}
/** A field's value to every handler watching it (and kept, for a handler added later). */
function fanOut(e, f, iface, log) {
    return (v) => {
        e.last[f] = v;
        (e.fan[f] || []).forEach((fn) => { try { fn(v); } catch (err) { if (log) log.warn(iface + '.' + f + ': ' + err); } });
    };
}

async function watchOne(iface, instance, handlers, log, opts) {
    const res = { iface, available: false, proxy: null, error: null, shutdown: () => Promise.resolve() };
    if (!someip) { res.error = 'someip native module not available'; return res; }
    try {
        const cfg = loadConfig(iface);
        const p = await nativeTick(() => someip.buildProxy(cfg, String(instance)).then((px) => px.init().then(() => px)));
        res.proxy = p;
        res.shutdown = () => Promise.resolve().then(() => p.shutdown && p.shutdown()).catch(() => {});
        const fields = Object.keys(handlers || {});
        const fetchAll = () => fields.forEach((f) => {
            if (cfg.fields && cfg.fields[f] && cfg.fields[f].getter) {
                p.getValue(f, 3000).then((v) => handlers[f](v)).catch(() => {});
            }
        });
        await nativeTick(() => {
            try { return p.subscribeToAvailability((a) => { res.available = !!a; if (a) setImmediate(fetchAll); }); } catch (e) { return null; /* older binding */ }
        });
        for (const f of fields) {
            try {
                await nativeTick(() => p.subscribe({ name: f, onReceive: (v) => { try { handlers[f](v); } catch (e) { if (log) log.warn(iface + '.' + f + ': ' + e); } } }));
            } catch (e) {
                if (log) log.warn('subscribe ' + iface + '.' + f + ': ' + e);
            }
        }
        if (p.isAvailable && p.isAvailable()) { res.available = true; fetchAll(); }
        if (opts && opts.pollMs) setInterval(() => { if (res.available) setImmediate(fetchAll); }, opts.pollMs);
    } catch (e) {
        res.error = String(e);
        if (log) log.warn('signals ' + iface + ': ' + e);
    }
    return res;
}

/** Call a method on an interface instance (e.g. UDS over InternalTasu). */
async function proxy(iface, instance) {
    if (!someip) throw new Error('someip native module not available');
    const cfg = loadConfig(iface);
    return nativeTick(() => someip.buildProxy(cfg, String(instance)).then((p) => p.init().then(() => p)));
}

/** Call a method on a proxy from proxy(); params = the method's argument struct. */
function call(p, method, params, timeoutMs) {
    return nativeTick(() => p.callMethod(method, params || {}, timeoutMs || 5000));
}

/**
 * Write a field that has a setter (e.g. ConditionBasedServicesLegacy.cBSReset) on a proxy from
 * proxy() or watch().proxy, as BMW's SDK does (_someIpProxy.setValue). value = the field's struct;
 * resolves when the provider took it. Needs "w" in the field's app.json flags, or the installer
 * leaves the setter out of the app's interface config.
 */
function set(p, field, value, timeoutMs) {
    return nativeTick(() => p.setValue(field, value, timeoutMs || 5000));
}

/** Subscribe to a broadcast/event or field on a proxy from proxy(). */
function on(p, name, fn, log) {
    return nativeTick(() => p.subscribe({ name, onReceive: (v) => { try { fn(v); } catch (e) { if (log) log.warn(name + ': ' + e); } } }));
}

/** Shut a proxy from proxy() down: its subscriptions stop and the native side drops it (on the same tick chain as the rest). */
function release(p) {
    return nativeTick(() => (p && p.shutdown ? p.shutdown() : null)).catch(() => {});
}

/** Availability of a proxy's provider; fn(bool) on every change. */
function onAvailable(p, fn) {
    return nativeTick(() => { try { return p.subscribeToAvailability((a) => fn(!!a)); } catch (e) { return null; } })
        .then(() => { if (p.isAvailable && p.isAvailable()) fn(true); });
}

module.exports = { watch, proxy, call, set, on, onAvailable, release, loadConfig, hasNative: () => !!someip };
