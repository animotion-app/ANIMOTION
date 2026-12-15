'use strict';
/**
 * cruise_probe.js - reads the record the head unit's display data server sends the HUD and the cluster
 * (de.bmw.infotainment.displaydataserver.DisplayDataServer and displaydata.DisplayDataServer2, field functionalLibraryData,
 * found in the owner's car catalogue, Dec 15 2026) and logs its cruise control parts ("cruise probe: ..."), so they can be
 * matched to what the car does (the owner: "the hud gets data for the cruise can you read that in the logs"). Read only;
 * nothing is shown yet.
 *
 * 1.9.79-1.9.83 read de.bmw.dass (the driver assistance family): the installer refused most of it and the two it allowed
 * never had a provider on the owner's car (1.9.84 took them out). The HUD's set speed comes through the display data
 * server instead: DisplayDataServer has cruiseCtrlSpeedHUD, activeCruiseControl (symbol, bars and their colour), ldmSym,
 * ldmSymColor and statusLimiter; DisplayDataServer2 has ldmSetSpeed (value and colour), ldmIconId, ldmIconState,
 * ldmAccBars and assistData. The record also carries the speed, revs and gear, which change all the time, so only the
 * cruise and speed limit parts are logged as they change (PICK); the whole record is logged once as it first comes.
 * Each provider is logged as it comes and goes ("available" / "gone"), and once a minute a count of what came in.
 *
 * At most one line a record every 1.5 s, and at most MAX lines a run.
 */
const fs = require('fs');

const CATALOG = '/etc/oap/someip/someip-interfaces.json';
// [interface, fields, events]
const WATCH = [
    ['de.bmw.infotainment.displaydataserver.DisplayDataServer', ['functionalLibraryData'], []],
    ['de.bmw.infotainment.displaydata.DisplayDataServer2', ['functionalLibraryData'], []],
];
// the record's cruise control and speed limit parts, by interface
const PICK = {
    DisplayDataServer: ['cruiseCtrlSpeedHUD', 'activeCruiseControl', 'ldmSym', 'ldmSymColor', 'statusLimiter', 'xSpeedLimitAssist', 'hilDescentControlEnable'],
    DisplayDataServer2: ['ldmSetSpeed', 'ldmIconId', 'ldmIconState', 'ldmAccBars', 'assistData', 'assistModeDisplay', 'speedWarning', 'xSpeedLimitAssist'],
};
const pick = (short, v) => {
    const keys = PICK[short];
    if (!keys || !v || typeof v !== 'object') return v;
    const o = {};
    keys.forEach((k) => { if (v[k] !== undefined) o[k] = v[k]; });
    return o;
};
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
    const last = {}, at = {}, wait = {}, pend = {}, count = {}, avail = {};
    const log = (s) => { if (lines++ < MAX) ctx.log.info('cruise probe: ' + s); };
    const whole = {};
    const said = (k, v) => {
        const short = k.split('.')[0];
        if (!whole[short]) { whole[short] = true; let s; try { s = JSON.stringify(v); } catch (e) { s = String(v); } log(k + ' (whole record) ' + (s && s.length > 1500 ? s.slice(0, 1500) + '...' : s)); }
        say(k, pick(short, v));
    };
    const say = (k, v) => {
        let s; try { s = JSON.stringify(v); } catch (e) { s = String(v); }
        if (s === last[k]) return;
        const now = Date.now();
        if (now - (at[k] || 0) < GAP_MS) { pend[k] = v; if (!wait[k]) wait[k] = setTimeout(() => { wait[k] = null; say(k, pend[k]); }, GAP_MS); return; }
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
                    if (a) fs_.forEach((f) => { if (cfg && cfg.fields && cfg.fields[f] && cfg.fields[f].getter) p.getValue(f, 3000).then((v) => said(short + '.' + f, v)).catch(() => {}); });
                });
                return Promise.all(fs_.concat(es).map((n) => S.on(p, n, (v) => { const k = short + '.' + n; count[k] = (count[k] || 0) + 1; said(k, v); }, ctx.log).catch((e) => log(short + '.' + n + ' not subscribed: ' + (e && e.message)))))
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
