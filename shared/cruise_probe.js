'use strict';
/**
 * cruise_probe.js - reads, once the app has run 20 s, what the car's driver assistance shows (de.bmw.dass, found by
 * shared/catalog_scan.js in the owner's car, Dec 15 2026): the longitudinal assistance display (the cruise control / ACC
 * and its set speed, it seems), the speed limit sign and the speed the assistance shows, and logs each record when it
 * changes ("cruise probe: ..."), so the values can be matched to what the car does (the owner: "for the cluster is there
 * a way we can integrate values when cruise control is activated"). Read only; nothing is shown yet. At most one line a
 * record every 1.5 s, and at most MAX lines a run. The interfaces are optional in app.json: a car without them has none.
 */
const fs = require('fs');

const CATALOG = '/etc/oap/someip/someip-interfaces.json';
const WATCH = [
    ['de.bmw.dass.driverassistanceapplications.TrafficSignDisplayControl', ['displayDriverAssistanceLongitudinal', 'displaySpeedLimitAndNoPassingRestriction']],
    ['de.bmw.dass.driverassistanceapplications.StatusDisplayXADAndSpeed', ['statusDisplaySpeed']],
];
const MAX = 400, GAP_MS = 1500, START_MS = 20000;

function instanceOf(iface) {
    try {
        const ids = JSON.parse(fs.readFileSync(CATALOG, 'utf8')).instanceIDs || {};
        const v = ids[iface];
        if (Array.isArray(v) && v.length) return String(typeof v[0] === 'object' ? (v[0].id || v[0].instance || v[0].instanceId) : v[0]);
        if (v && typeof v === 'object') { const k = Object.keys(v)[0]; if (k !== undefined) return String(/^\d+$/.test(k) ? k : v[k]); }
        if (v !== undefined && v !== null) return String(v);
    } catch (e) { /* the default */ }
    return '1';
}

function start(ctx) {
    if (!ctx.signals || !ctx.signals.watch) return;
    let lines = 0;
    const last = {}, at = {}, wait = {};
    const say = (k, v) => {
        let s; try { s = JSON.stringify(v); } catch (e) { s = String(v); }
        if (s === last[k]) return;
        const now = Date.now();
        if (now - (at[k] || 0) < GAP_MS) { if (!wait[k]) wait[k] = setTimeout(() => { wait[k] = null; say(k, v); }, GAP_MS); return; }
        last[k] = s; at[k] = now;
        if (lines++ < MAX) ctx.log.info('cruise probe: ' + k + ' ' + (s && s.length > 600 ? s.slice(0, 600) + '...' : s));
    };
    setTimeout(() => {
        WATCH.forEach(([iface, fields]) => {
            const inst = instanceOf(iface), h = {};
            fields.forEach((f) => { h[f] = (v) => say(f, v); });
            Promise.resolve().then(() => ctx.signals.watch(iface, inst, h, ctx.log)).then((r) => {
                ctx.log.info('cruise probe: ' + iface.split('.').pop() + ' (instance ' + inst + ') ' + (r && r.error ? 'unavailable: ' + r.error : 'watched'));
            }, (e) => ctx.log.warn('cruise probe: ' + iface.split('.').pop() + ': ' + (e && e.message)));
        });
    }, START_MS);
}

module.exports = { start };
