'use strict';
/**
 * cruise.js - the cruise control as BMW's own HUD shows it, for the cluster's "cruise" widget (hud.js, cruise_paint.js).
 *
 * The head unit's display data server sends the HUD and BMW's cluster one record, functionalLibraryData
 * (de.bmw.infotainment.displaydataserver.DisplayDataServer), with the speed, revs and gear, and the driver assistance:
 * found by 1.9.85's probe in the owner's X3 (Dec 16 2026, matched to his photos of the HUD showing "SET (30)"):
 *   cruiseCtrlSpeedHUD   the set speed in the car's display unit (mph on his car), 65535 while none is set
 *   ldmSymColor          LDM_ACTIVE (green on the HUD), LDM_STANDBY (grey: switched on, not set or cancelled),
 *                        LDM_OFF, LDM_BRAKE_ONLY, LDM_CRITICAL, LDM_UEBERTRETEN (overridden by the accelerator)
 *   ldmSym               which assistance (LDM_SYM_ASSIST_ASSIST on his car: Driving Assistant)
 *   activeCruiseControl  accBarsHUD (the distance setting, 1 to 4 bars) and barsColorACC (as ldmSymColor)
 *   xSpeedLimitAssist    vSLISymbol LDM_VZA_VSLI_SPEED_LIMIT with vSLISpeedValue the limit / 5 (6 = the 30 mph sign on
 *                        his car; checked on mph only), ldmAdditionalSign TAKEOVER_SET when the set speed took the limit
 *                        The same block announces the next limit before it is reached (the owner's photo, Dec 16 2026: BMW's
 *                        HUD with a small 40 sign over "SET (30)"): vSLIDistanceValues a distance (LDM_VSLI_DIST_0_P_8_MILES
 *                        in 1.9.85's probe; LDM_VSLI_DIST_OFF at the sign itself) or ldmAdditionalSign an offer to take it
 *                        (TAKEOVER_INCREASE / _REDUCTION / _REQUEST / _AUTOM_ANNOUNCEMENT): that limit, if not the one the car
 *                        is in, is "next" (drawn small over the sign, cruise_paint.js), and becomes the limit when it is
 *                        reached (no distance, no offer). Each change of the block is logged ("cruise: speed limit assist")
 *                        so a car's log shows what it sends round a change of limit.
 *   trafficJamAssist     steeringWheel LDM_STW_OFF / _GREY (steering assistance ready) / _GREEN (steering: the car is doing
 *                        the steering, as BMW's HUD draws its green wheel; the owner's photo, Dec 17 2026) / _YELLOW /
 *                        _RED (take the wheel), and ldmHandsSymbol LDM_HANDS_ON (hands on the wheel asked for)
 * The speed limits show even with the cruise control off, while the car reports one (1.9.101: the owner's layout, the
 * limit at the foot, the next one over it, SET on the left, the speed and the distance on the right).
 * The newer DisplayDataServer2 never had a provider on his car (1.9.85), so it is not read.
 *
 * Read through signals.watch (one proxy for the app, shared with any other reader). The record comes about ten times a
 * second while driving (the speed in it changes); only a change of what the widget shows counts (key), and that is
 * logged ("cruise: ...", at most one line a second, MAX_LINES a run).
 */
const IFACE = 'de.bmw.infotainment.displaydataserver.DisplayDataServer';
const NONE = 65535;
const LIMIT_MS = 120000;         // a speed limit sign is remembered this long after it was last seen (the car drops it now and then)
const NEXT_MS = 90000;           // the next limit, announced ahead, this long (it is reached or dropped well before)
const OFFERS = { TAKEOVER_INCREASE: 1, TAKEOVER_REDUCTION: 1, TAKEOVER_REQUEST: 1, TAKEOVER_AUTOM_ANNOUNCEMENT: 1 };
const MAX_LINES = 400, LOG_GAP_MS = 1000;

const LOOK = { LDM_ACTIVE: 'active', LDM_STANDBY: 'standby', LDM_BRAKE_ONLY: 'standby', LDM_UEBERTRETEN: 'override', LDM_CRITICAL: 'critical' };
const BARS_LOOK = { LDM_ACTIVE: 'active', LDM_STANDBY: 'standby', LDM_PASSOVER: 'override', LDM_CRITICAL: 'critical' };

const OFF = { on: false, look: 'off', set: null, bars: 0, barsLook: 'off', limit: null, atLimit: false, next: null, nextDist: null, nextM: null, wheel: 'off', hands: false, offer: false };
const WHEEL = { LDM_STW_GREY: 'grey', LDM_STW_GREEN: 'green', LDM_STW_YELLOW: 'yellow', LDM_STW_RED: 'red' };
let state = OFF, key = 'off', started = false, lastLimit = null, lastLimitAt = 0, lines = 0, lastLog = 0, logWait = null;
let next = null, nextDist = null, nextAt = 0, slaKey = '', slaLines = 0;

/** "LDM_VSLI_DIST_0_P_8_MILES" -> "0.8 miles", "LDM_VSLI_DIST_HALF_MILE" -> "half a mile"; null for none / off. */
function distText(d) {
    const m = /^LDM_VSLI_DIST_(.+)$/.exec(String(d || ''));
    if (!m || m[1] === 'OFF') return null;
    const w = { HALF_MILE: 'half a mile', ONE_QUARTER_MILE: 'a quarter mile', THREE_QUARTERS_MILE: 'three quarters of a mile' }[m[1]];
    if (w) return w;
    const n = /^(\d+)(?:_P_(\d+))?_(MILES|KM|M|YARD|FEET)$/.exec(m[1]);
    return n ? n[1] + (n[2] ? '.' + n[2] : '') + ' ' + { MILES: 'miles', KM: 'km', M: 'm', YARD: 'yards', FEET: 'feet' }[n[3]] : m[1].toLowerCase();
}
/** distText's words in metres (how near the next sign is), null if it gives none. */
function metres(t) {
    if (!t) return null;
    const w = { 'half a mile': 805, 'a quarter mile': 402, 'three quarters of a mile': 1207 }[t];
    if (w) return w;
    const n = /^([\d.]+) (miles|km|m|yards|feet)$/.exec(t);
    return n ? Math.round(parseFloat(n[1]) * { miles: 1609, km: 1000, m: 1, yards: 0.914, feet: 0.3048 }[n[2]]) : null;
}
const subs = [];

const num = (v) => typeof v === 'number' && isFinite(v);

/** The widget's state from one record (pure but for the remembered speed limit). */
function decode(r, now) {
    if (!r || typeof r !== 'object') return OFF;
    const acc = r.activeCruiseControl || {}, x = r.xSpeedLimitAssist || {}, tja = r.trafficJamAssist || {};
    const wheel = WHEEL[String(tja.steeringWheel)] || 'off', hands = String(tja.ldmHandsSymbol) === 'LDM_HANDS_ON';
    const look = LOOK[String(r.ldmSymColor)] || 'off';
    // BMW's own "SET" beside its speed limit sign, while the limit can be taken for the set speed (the owner's photo, Dec 30 2026: set 77
    // in a 70). In his logs it is offered whenever the two differ, TAKEOVER_OCCURED for 3 s once taken, then none; LDM_VSLI_SET meanwhile
    // for a limit just announced.
    const offer = /^TAKEOVER_(SET|OCCURED|OCCURRED|INCREASE|REDUCTION|REQUEST)$/.test(String(x.ldmAdditionalSign)) || String(x.vSLIAdditionalSign) === 'LDM_VSLI_SET';
    const sp = r.cruiseCtrlSpeedHUD;
    const set = num(sp) && sp !== NONE && sp > 0 && sp < 400 ? Math.round(sp) : null;
    // 1 to 4, else none: a car with the plain cruise control keeps no distance, and an "invalid" value there is not four bars
    const bars = num(acc.accBarsHUD) && acc.accBarsHUD >= 1 && acc.accBarsHUD <= 4 ? Math.round(acc.accBarsHUD) : 0;
    const barsLook = BARS_LOOK[String(acc.barsColorACC)] || look;
    if (x.vSLISymbol === 'LDM_VZA_VSLI_SPEED_LIMIT' && num(x.vSLISpeedValue) && x.vSLISpeedValue > 0) {
        const v = x.vSLISpeedValue * 5, dist = distText(x.vSLIDistanceValues), cur = lastLimit !== null && now - lastLimitAt < LIMIT_MS ? lastLimit : null;
        if ((dist || OFFERS[String(x.ldmAdditionalSign)]) && v !== cur) { next = v; nextDist = dist; nextAt = now; }
        else {
            lastLimit = v; lastLimitAt = now;
            if (next === v) next = null;
        }
    }
    const limit = lastLimit !== null && now - lastLimitAt < LIMIT_MS ? lastLimit : null;
    if (next !== null && (now - nextAt >= NEXT_MS || next === limit)) next = null;
    const on = look !== 'off' || set !== null || wheel !== 'off';
    const nd = next !== null ? nextDist : null;
    // off: still the limits (and the next one) while the car reports them
    const nm = metres(nd);
    if (!on) return limit === null && next === null ? OFF : Object.assign({}, OFF, { limit, next, nextDist: nd, nextM: nm });
    return { on, look, set, bars, barsLook, limit, atLimit: set !== null && set === limit, next, nextDist: nd, nextM: nm, wheel, hands, offer };
}

const keyOf = (s) => [s.on ? 'on' : 'off', s.look, s.set, s.bars, s.barsLook, s.limit === null ? '' : s.limit, s.next === null ? '' : s.next, s.nextDist, s.wheel, s.hands, s.offer].join('|');
const say = (s) => (s.on ? s.look + (s.set !== null ? ', set ' + s.set : ', no set speed') + ', ' + s.bars + ' bars' : 'off') +
    (s.limit !== null ? ', limit ' + s.limit + (s.atLimit ? ' (set to it)' : '') : '') +
    (s.next !== null ? ', next limit ' + s.next + (s.nextDist ? ' in ' + s.nextDist : '') : '') +
    (s.wheel !== 'off' ? ', steering ' + s.wheel + (s.hands ? ' (hands on asked)' : '') : '') + (s.offer ? ', SET by the sign' : '');

/** A record from the car (or the bench): the state, and the listeners told if what shows changed. */
function feed(r, log) {
    // the speed limit block as the car sends it, each time it changes (at most 300 lines a run)
    const x = r && r.xSpeedLimitAssist;
    if (log && x && typeof x === 'object') {
        const sk = [x.vSLISymbol, x.vSLISpeedValue, x.vSLIDistanceValues, x.ldmAdditionalSign, x.vSLIAdditionalSign, x.statusVZA, x.statusCascade].join(' ');
        if (sk !== slaKey) { slaKey = sk; if (slaLines++ < 300) log.info('cruise: speed limit assist ' + sk + ', set ' + (r.cruiseCtrlSpeedHUD === NONE ? '-' : r.cruiseCtrlSpeedHUD)); }
    }
    const s = decode(r, Date.now()), k = keyOf(s);
    if (k === key) return;
    state = s; key = k;
    if (log) {
        const write = () => { logWait = null; lastLog = Date.now(); if (lines++ < MAX_LINES) log.info('cruise: ' + say(state)); };
        if (Date.now() - lastLog >= LOG_GAP_MS) write();
        else if (!logWait) logWait = setTimeout(write, LOG_GAP_MS);
    }
    subs.forEach((fn) => { try { fn(state); } catch (e) { /* a listener's own problem */ } });
}

/** Once per app (both engines may call it): watch the record. */
function start(ctx) {
    if (started || !ctx || !ctx.signals || !ctx.signals.watch) return;
    started = true;
    const log = ctx.log;
    ctx.signals.watch(IFACE, '1', { functionalLibraryData: (v) => feed(v, log) }, log)
        .then((res) => { if (log) log.info('cruise: the display data ' + (res && res.error ? 'cannot be read: ' + res.error : 'watched')); })
        .catch((e) => { if (log) log.warn('cruise: ' + (e && e.message)); });
}

module.exports = { start, get: () => state, onChange: (fn) => subs.push(fn), feed, decode, IFACE };
