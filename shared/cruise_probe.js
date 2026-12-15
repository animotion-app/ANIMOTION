'use strict';
/**
 * cruise_probe.js - reads what the car's driver assistance sends the head unit (de.bmw.dass, found by
 * shared/catalog_scan.js in the owner's car, Dec 15 2026) and logs it ("cruise probe: ..."), so the values can be matched
 * to what the car does (the owner: "for the cluster is there a way we can integrate values when cruise control is
 * activated"). Read only; nothing is shown yet.
 *
 * 1.9.79 watched three fields (the longitudinal assistance display, the speed limit sign, the speed the assistance shows);
 * the owner's 7-minute drive with the cruise control (Dec 15 2026, 16:52-16:59) brought not one value, and 1.9.79 did not
 * say whether their provider was there at all. 1.9.81: every field and event of the family that could carry the cruise
 * control, the set speed, the gap to the car ahead or the speed limit (see WATCH), each interface's provider logged as it
 * comes and goes ("available" / "gone"), every record's first value and its changes, and once a minute while any provider
 * is there a count of what came in. An interface the app may not use on this unit (the installer leaves it out, app.json
 * "_optional") says so once ("unavailable: ...").
 *
 * At most one line a record every 1.5 s, and at most MAX lines a run.
 */
const fs = require('fs');

const CATALOG = '/etc/oap/someip/someip-interfaces.json';
const D = 'de.bmw.dass.';
const DA = D + 'driverassistanceapplications.';
// [interface, fields, events]
const WATCH = [
    [DA + 'TrafficSignDisplayControl', ['displayDriverAssistanceLongitudinal', 'displaySpeedLimitAndNoPassingRestriction', 'displayForesight', 'displayColorLabel'], []],
    [DA + 'StatusDisplayXADAndSpeed', ['statusDisplaySpeed', 'statusDisplayXAD'], []],
    [DA + 'MultimodalControlDriverAssistance', ['functionAvailabilityDriverAssistance', 'multimodalControlDriverAssistance'], []],
    [DA + 'DisplayDriverAssistanceLateral', ['driverAssistanceDisplayLateral'], []],
    [DA + 'KeepDistanceObjectsLegacy', [], ['keepDistanceParameters']],
    [D + 'GapVehicleAhead', ['GapVehicleDrivingAhead', 'DataFrontVehicle'], []],
    [D + 'HMIControlAD', ['desiredDisplayedVelocity', 'controlSpeedLock', 'stateAD'], []],
    [D + 'StatusDriverAssistanceFunctions', ['statusForesight'], []],
    [D + 'DisplayForesight', ['displayForesight'], []],
    [D + 'TrafficSignRecognition', [], ['TrafficSignRecognition']],
];
const MAX = 600, GAP_MS = 1500, START_MS = 20000, SUMMARY_MS = 60000;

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
    const S = ctx.signals;
    if (!S || !S.proxy || !S.on) return;
    let lines = 0;
    const last = {}, at = {}, wait = {}, count = {}, avail = {};
    const log = (s) => { if (lines++ < MAX) ctx.log.info('cruise probe: ' + s); };
    const say = (k, v) => {
        let s; try { s = JSON.stringify(v); } catch (e) { s = String(v); }
        if (s === last[k]) return;
        const now = Date.now();
        if (now - (at[k] || 0) < GAP_MS) { if (!wait[k]) wait[k] = setTimeout(() => { wait[k] = null; say(k, v); }, GAP_MS); return; }
        const first = last[k] === undefined;
        last[k] = s; at[k] = now;
        log(k + (first ? ' (first) ' : ' ') + (s && s.length > 700 ? s.slice(0, 700) + '...' : s));
    };
    setTimeout(() => {
        WATCH.forEach(([iface, fields, events]) => {
            const short = iface.split('.').pop(), inst = instanceOf(iface);
            let cfg;
            try { cfg = S.loadConfig(iface); } catch (e) { log(short + ' unavailable: ' + (e && e.message)); return; }
            // only what the installer let the app have (the unit may lack a field, or its notifier)
            const hasF = (f) => !cfg || !cfg.fields || !!cfg.fields[f];
            const hasE = (n) => !cfg || !cfg.events || !!(Array.isArray(cfg.events) ? cfg.events.some((x) => x && x.name === n) : cfg.events[n]);
            const fs_ = fields.filter(hasF), es = events.filter(hasE);
            const left = fields.filter((f) => !hasF(f)).concat(events.filter((n) => !hasE(n)));
            S.proxy(iface, inst).then((p) => {
                S.onAvailable(p, (a) => {
                    if (avail[short] === a) return;
                    avail[short] = a;
                    log(short + ' (instance ' + inst + ') ' + (a ? 'available' : 'gone'));
                    // a field with a getter is read as its provider comes (a notifier only says what changes)
                    if (a) fs_.forEach((f) => { if (cfg && cfg.fields && cfg.fields[f] && cfg.fields[f].getter) p.getValue(f, 3000).then((v) => say(short + '.' + f, v)).catch(() => {}); });
                });
                return Promise.all(fs_.concat(es).map((n) => S.on(p, n, (v) => { const k = short + '.' + n; count[k] = (count[k] || 0) + 1; say(k, v); }, ctx.log).catch((e) => log(short + '.' + n + ' not subscribed: ' + (e && e.message)))))
                    .then(() => log(short + ' (instance ' + inst + ') watched: ' + (fs_.concat(es).join(', ') || 'nothing') + (left.length ? '; not on this unit: ' + left.join(', ') : '')));
            }).catch((e) => log(short + ' unavailable: ' + (e && e.message)));
        });
        setInterval(() => {
            const up = Object.keys(avail).filter((k) => avail[k]);
            log('the last minute: providers there: ' + (up.join(', ') || 'none') + '; values: ' + (Object.keys(count).filter((k) => count[k]).map((k) => k + ' ' + count[k]).join(', ') || 'none'));
            Object.keys(count).forEach((k) => { count[k] = 0; });
        }, SUMMARY_MS);
    }, START_MS);
}

module.exports = { start };
