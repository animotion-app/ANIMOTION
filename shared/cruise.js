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
 * The newer DisplayDataServer2 never had a provider on his car (1.9.85), so it is not read.
 *
 * Read through signals.watch (one proxy for the app, shared with any other reader). The record comes about ten times a
 * second while driving (the speed in it changes); only a change of what the widget shows counts (key), and that is
 * logged ("cruise: ...", at most one line a second, MAX_LINES a run).
 */
const IFACE = 'de.bmw.infotainment.displaydataserver.DisplayDataServer';
const NONE = 65535;
const LIMIT_MS = 120000;         // a speed limit sign is remembered this long after it was last seen (the car drops it now and then)
const MAX_LINES = 400, LOG_GAP_MS = 1000;

const LOOK = { LDM_ACTIVE: 'active', LDM_STANDBY: 'standby', LDM_BRAKE_ONLY: 'standby', LDM_UEBERTRETEN: 'override', LDM_CRITICAL: 'critical' };
const BARS_LOOK = { LDM_ACTIVE: 'active', LDM_STANDBY: 'standby', LDM_PASSOVER: 'override', LDM_CRITICAL: 'critical' };

const OFF = { on: false, look: 'off', set: null, bars: 0, barsLook: 'off', limit: null, atLimit: false };
let state = OFF, key = 'off', started = false, lastLimit = null, lastLimitAt = 0, lines = 0, lastLog = 0, logWait = null;
const subs = [];

const num = (v) => typeof v === 'number' && isFinite(v);

/** The widget's state from one record (pure but for the remembered speed limit). */
function decode(r, now) {
    if (!r || typeof r !== 'object') return OFF;
    const acc = r.activeCruiseControl || {}, x = r.xSpeedLimitAssist || {};
    const look = LOOK[String(r.ldmSymColor)] || 'off';
    const sp = r.cruiseCtrlSpeedHUD;
    const set = num(sp) && sp !== NONE && sp > 0 && sp < 400 ? Math.round(sp) : null;
    const bars = num(acc.accBarsHUD) ? Math.max(0, Math.min(4, Math.round(acc.accBarsHUD))) : 0;
    const barsLook = BARS_LOOK[String(acc.barsColorACC)] || look;
    if (x.vSLISymbol === 'LDM_VZA_VSLI_SPEED_LIMIT' && num(x.vSLISpeedValue) && x.vSLISpeedValue > 0) {
        lastLimit = x.vSLISpeedValue * 5; lastLimitAt = now;
    }
    const limit = lastLimit !== null && now - lastLimitAt < LIMIT_MS ? lastLimit : null;
    const on = look !== 'off' || set !== null;
    if (!on) return OFF;
    return { on, look, set, bars, barsLook, limit, atLimit: set !== null && set === limit };
}

const keyOf = (s) => (s.on ? [s.look, s.set, s.bars, s.barsLook, s.atLimit ? s.limit : ''].join('|') : 'off');
const say = (s) => (s.on ? s.look + (s.set !== null ? ', set ' + s.set : ', no set speed') + ', ' + s.bars + ' bars' +
    (s.limit !== null ? ', limit ' + s.limit + (s.atLimit ? ' (set to it)' : '') : '') : 'off');

/** A record from the car (or the bench): the state, and the listeners told if what shows changed. */
function feed(r, log) {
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
