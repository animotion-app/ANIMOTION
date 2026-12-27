'use strict';
/**
 * trip.js - BMW's own trip computer and fuel consumption, read for our right-hand menu's Trip and Fuel pages (the owner,
 * Dec 26 2026: "is it possible to add two more new right hand menus The original bmw trip computer plus the average fuel
 * consumption"). Read only; nothing is sent to the car (the reset methods are never asked for).
 *
 * What the car says (the unit's own catalogue, someip-interfaces.json; every value below is shown in the car's own unit):
 *   ResetLogic.bcDataAll             per "values since" (individual, refuelling, start of trip ...): average consumption,
 *                                    average speed, live consumption, time driven; which of them the driver picked
 *   ResetLogic.averageConsumption / currentConsumption    the two numbers of the fuel page
 *   ResetLogic.gwsz                  the total distance
 *   ResetLogic.statusCoastingIgr     energy being recovered (the battery end of an M car's bar)
 *   ConsumptionHistory2.counterDistance    the distance since the reset
 *   KombiIF.statusRangeTankStatus.mileageKilometre, statusBordcomputerAverage    the older way: total km, averages
 *
 * The scales (0.1 for averages, as BMW's own wire format) are not in the catalogue and not yet seen on a car (Dec 26 2026):
 * every raw value goes in the log the first time and each time one of the pages opens, to hold against the car's own
 * display. The distance's scale is the one that fits average speed x time driven, never more than the total.
 */
const isNum = (v) => typeof v === 'number' && isFinite(v);
const big = (v) => (isNum(v) ? v : typeof v === 'bigint' || (typeof v === 'string' && /^\d+$/.test(v)) ? Number(v) : null);   // (a wide integer may come as text)
const KM = 0.621371;

const enumOf = (map, v) => (Object.prototype.hasOwnProperty.call(map, v) ? map[v] : null);
const CONS = { 1: 'l', 2: 'uk', 3: 'us', 4: 'kml', CONSUMPTION_KM: 'l', CONSUMPTION_UK: 'uk', CONSUMPTION_US: 'us', CONSUMPTION_KML: 'kml' };
const CONS_BC = { 1: 'l', 2: 'uk', 3: 'us', 4: 'kml', VERBRAUCH_IN_L_S_100KM: 'l', VERBRAUCH_IN_MPG_UK: 'uk', VERBRAUCH_IN_MPG_US: 'us', VERBRAUCH_IN_KM_S_L: 'kml' };
const TACHO = { 1: 'km', 2: 'mi', KILOMETERS: 'km', MILES: 'mi' };
const DIST = { 0: 'km', 1: 'mi', KM: 'km', MLS: 'mi' };
const SPEED_BC = { 1: 'km', 2: 'mi', KM_S_H__KM: 'km', MPH__MLS: 'mi' };
const RESET = { 1: 'INDIVIDUAL', 2: 'REFUEL', 3: 'CHARGE', 4: 'STARTOFDRIVING', 5: 'LONGTERM', 6: 'AVERAGE' };
const SINCE = { INDIVIDUAL: 'Individual', REFUEL: 'Refuelling', CHARGE: 'Charging', STARTOFDRIVING: 'Start of trip', LONGTERM: 'Long term', AVERAGE: 'Average' };
const resetName = (v) => enumOf(RESET, v) || (Object.prototype.hasOwnProperty.call(SINCE, v) ? v : null);

/** A 0.1 value as BMW sends them; null for "none" (all ones: 4095, 65535 and the values just under) and for 0. */
const tenth = (v) => { v = big(v); return isNum(v) && v > 0 && v < 4093 ? v / 10 : null; };

class Trip {
    constructor(log) {
        this.log = log || { info() {} };
        this.raw = {}; this.noted = {};
        this.bc = null; this.active = null; this.unitCons = null; this.unitDist = null;
        this.avg = null; this.now = null; this.total = null; this.totalKm = null; this.since = null; this.sinceUnit = null;
        this.old = {}; this.recuperating = false; this.live = false; this.eng = null;
    }
    /** Keeps a field's raw value and logs it the first time. */
    _raw(name, v) {
        let t = '';
        try { t = JSON.stringify(v, (k, x) => (typeof x === 'bigint' ? Number(x) : x)); } catch (e) { t = String(v); }
        this.raw[name] = String(t).slice(0, 900);
        if (!this.noted[name]) { this.noted[name] = true; this.log.info('trip: ' + name + ' ' + this.raw[name]); }
    }
    /** Everything as the car sent it, in the log (a page of ours just opened: the driver may compare). */
    note(page) { this.log.info('trip: page ' + page + ' shows ' + JSON.stringify(this.values())); Object.keys(this.raw).forEach((k) => this.log.info('trip: raw ' + k + ' ' + this.raw[k])); }

    feedAll(v) {
        if (!v) return;
        this._raw('bcDataAll', v);
        const u = v.bcUnits || {};
        this.unitCons = enumOf(CONS, u.consumption) || this.unitCons;
        this.unitDist = enumOf(TACHO, u.tachoDigital) || this.unitDist;
        this.active = resetName(v.activeResetLogic) || this.active;
        const l = Array.isArray(v.bcData) ? v.bcData.filter((e) => e && resetName(e.resetOption)) : [];
        this.bc = l.find((e) => resetName(e.resetOption) === this.active) || l[0] || null;
    }
    feedAverage(v) { if (!v) return; this._raw('averageConsumption', v); this.avg = tenth(v.consumptionCombustionCurrentDigit); this.unitCons = enumOf(CONS, v.combustionUnit) || this.unitCons; }
    feedCurrent(v) { if (!v) return; this._raw('currentConsumption', v); this.now = tenth(v.consumptionCombustionCurrentDigit); this.live = true; if (this.now !== null && !this.nowSeen) { this.nowSeen = true; this.log.info('trip: live consumption arriving (' + this.now + ')'); } this.unitCons = enumOf(CONS, v.combustionUnit) || this.unitCons; }
    feedTotal(v) { if (!v) return; this._raw('gwsz', v); const n = big(v.drivenDistance); this.total = isNum(n) && n > 0 && n < 0xFFFFFF ? { n, unit: enumOf(DIST, v.unit) || 'km' } : null; }
    feedIgr(v) { if (!v) return; this._raw('statusCoastingIgr', v); this.recuperating = v.igrIsActive === true || v.igrIsActive === 1; }
    feedTank(v) { const n = big(v && v.mileageKilometre); if (isNum(n) && n > 0 && n < 16777215) { if (this.totalKm === null) this._raw('mileageKilometre', n); this.totalKm = n; } }
    feedSince(v) { this._raw('counterDistance', v); this.since = big(v && typeof v === 'object' ? v.counterDistance : v); }
    feedSinceUnit(v) { this._raw('unitDistance', v); this.sinceUnit = enumOf(DIST, v && typeof v === 'object' ? v.unitDistance : v); }
    feedOld(v) {
        if (!v) return;
        this._raw('statusBordcomputerAverage', v);
        this.old = { speed: tenth(v.speedAverage1BC1), cons: tenth(v.consumptionAverage1BC1), dist: enumOf(SPEED_BC, v.statusUnitOfMeasurementSpeedBC), unit: enumOf(CONS_BC, v.statusUnitOfMeasurementConsumptionBC) };
    }

    /** Whether the car itself says its live consumption (his X3 M doesn't: every field empty all drive, Dec 27 2026). */
    ownLive() { return this.now !== null && this.live; }
    /** The engine's fuel rate (l/h, fuelrate.js) at a speed (km/h), once a second, evened out over about 2 s as BMW's. */
    feedEngine(lph, kmh, now) {
        const e = this.eng, dt = e ? (now - e.at) / 1000 : 99, k = dt > 5 ? 1 : 1 - Math.exp(-dt / 1.5);
        const v = isNum(kmh) ? kmh : 0;
        this.eng = { at: now, lph: e && k < 1 ? e.lph + (lph - e.lph) * k : lph, kmh: e && k < 1 ? e.kmh + (v - e.kmh) * k : v, moving: v >= 4 };
    }
    /** That as the page shows it: { now, unit } in the car's unit; standing still l/h (BMW's), nothing in miles a gallon. */
    _engine(cons, now) {
        const e = this.eng;
        if (!e || now - e.at > 4000) return { now: null };
        if (!e.moving) return cons === 'l' ? { now: e.lph, unit: 'l/h' } : { now: null };
        const l100 = e.lph / Math.max(e.kmh, 1) * 100;
        if (cons === 'l') return { now: Math.min(l100, 99.9) };
        const kml = l100 > 0.01 ? 100 / l100 : 999;
        return { now: Math.min(kml * (cons === 'uk' ? 2.82481 : cons === 'us' ? 2.35215 : 1), 99.9) };
    }

    /** The distance unit the car shows: 'mi' or 'km'. */
    dist() { return this.unitDist || this.old.dist || (this.total && this.total.unit) || 'km'; }
    /** The total distance in the unit shown, whole. */
    _total() {
        const u = this.dist(), conv = (n, from) => (from === u ? n : u === 'mi' ? n * KM : n / KM);
        const ref = this.totalKm === null ? null : conv(this.totalKm, 'km');
        if (this.total) {
            // whole units, or tenths where that is what the older signal says
            const n = conv(this.total.n, this.total.unit);
            if (ref === null || Math.abs(n - ref) <= 2 + ref * 0.002) return Math.floor(n);
            if (Math.abs(n / 10 - ref) <= 2 + ref * 0.002) return Math.floor(n / 10);
        }
        return ref === null ? null : Math.floor(ref);
    }
    /** The distance since the reset, to a tenth: the scale by average speed x time driven, at most the total. */
    _since(speed, total) {
        if (!isNum(this.since) || this.since < 0 || this.since >= 0xFFFFFFF0) return null;
        const u = this.dist(), from = this.sinceUnit || u;
        const n = from === u ? this.since : u === 'mi' ? this.since * KM : this.since / KM;
        const d = this.bc && this.bc.dateTimeTrip, h = d ? (big(d.day) || 0) * 24 + (big(d.hour) || 0) + (big(d.minute) || 0) / 60 + (big(d.second) || 0) / 3600 : 0;
        let k = 0.1;
        if (h > 0.05 && isNum(speed) && n > 0) {
            const est = speed * h;
            const best = [0.1, 1, 0.01, 0.001].map((f) => [f, Math.abs(Math.log(n * f / est))]).sort((a, b) => a[1] - b[1])[0];
            if (best[1] < 0.4) k = best[0];              // within half again of it; else BMW's usual tenths
        }
        const v = n * k;
        return isNum(total) && v > total + 1 ? null : Math.round(v * 10) / 10;
    }
    /** What the pages show; null where the car says nothing. */
    values() {
        const b = this.bc || {}, speed = tenth(b.speedAverage) || this.old.speed || null, total = this._total();
        const cons = this.unitCons || this.old.unit || (this.dist() === 'mi' ? 'uk' : 'l');
        const own = this.live ? this.now : tenth(b.currentConsumption), eng = own === null ? this._engine(cons, Date.now()) : { now: own };
        return {
            dist: this.dist(), cons,
            total, since: this._since(speed, total), speed, what: SINCE[this.active] || '',
            avg: tenth(b.consumptionAverage) || this.avg || this.old.cons || null,
            now: isNum(eng.now) ? Math.round(eng.now * 10) / 10 : null, nowUnit: eng.unit || '', regen: this.recuperating,
        };
    }
}

module.exports = { Trip };
