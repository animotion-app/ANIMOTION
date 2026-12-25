'use strict';
/**
 * A plug-in hybrid's electric side for the themes that show it (Wasteland, shared/wldash.js): the battery, the electric range,
 * how hard the electric motor drives or charges, and whether the engine runs. Read only; nothing is sent to the car.
 *
 * What the car says (the unit's own catalogue; both already used by public iDrive 7 apps on real plug-in hybrids):
 *   Efficiencytainment2.statusPowerRelativHybrid        the electric motor's share of its power, driving and charging, 0..100 %
 *   Efficiencytainment2.statusChargeOfBatteryHybrid     the battery, % (255 none; a US car sent none)
 *   KombiIF.displayRangeElectricVehicle                 the electric range in the car's own distance unit (4093..4095 none)
 * and the battery unit itself over the diagnostic link (hud.js HV_SOC), which wins while it answers.
 *
 * Whether the car is a plug-in hybrid at all: it sent a PHEV_ drive mode, or a battery % or an electric range above 0. Kept in
 * hybrid.json, so the theme starts right the next time. Not checked on a car by us yet (Dec 25 2026): the first values and
 * every new high are in the log.
 */
const fs = require('fs');

const isNum = (v) => typeof v === 'number' && isFinite(v);
const POWER_HOLD_MS = 30000;             // the car sends the power on change only (and is asked again every 5 s)
const SOC_FRESH_MS = 20000;              // the battery unit's own reading
const ENGINE_ON = 300, ENGINE_OFF = 200; // rpm
const LITTLE = 0.03;                     // under 3 % of the motor's power: nothing to speak of
const STANDING = 2;                      // km/h
const MI = 1.609344;

class Hybrid {
    constructor(log, file) {
        this.log = log || { info() {} }; this.file = file || null;
        this.seen = false; this.why = '';
        this.drive = 0; this.charge = 0; this.powerAt = 0; this.powerEver = false;
        this.unit = null; this.unitAt = 0;           // the battery from its own unit, %
        this.car = null;                             // the battery from Efficiencytainment2, %
        this.rangeRaw = null; this.dist = null;      // the electric range as sent; the car's distance unit 'km' / 'mi'
        this.engine = false;
        this.said = {}; this.top = { drive: 0, charge: 0 };
        try { this.seen = JSON.parse(fs.readFileSync(this.file, 'utf8')).hybrid === true; if (this.seen) this.why = 'known from before'; } catch (e) { /* not known yet */ }
    }
    _once(key, text) { if (this.said[key] !== text) { this.said[key] = text; this.log.info('hybrid: ' + text); } }
    /** The car is a plug-in hybrid. */
    is(why) {
        if (this.seen) return;
        this.seen = true; this.why = why;
        this.log.info('hybrid: a plug-in hybrid (' + why + ')');
        try { if (this.file) fs.writeFileSync(this.file, JSON.stringify({ hybrid: true })); } catch (e) { /* read-only: no memory */ }
    }
    feedPower(v) {
        const a = v && v.displayActualValuePowerRelativeDrivingElectric, b = v && v.displayActualValuePowerRelativeRecuperation;
        const ok = (n) => isNum(n) && n >= 0 && n <= 100;
        if (!this.said.power) this._once('power', 'electric power first sent as ' + JSON.stringify([a, b]) + ' (driving, charging)');
        if (!ok(a) && !ok(b)) return;
        this.drive = ok(a) ? a / 100 : 0; this.charge = ok(b) ? b / 100 : 0; this.powerAt = Date.now();
        if (a > 0 || b > 0) this.powerEver = true;
        ['drive', 'charge'].forEach((k) => {                      // each new high, by quarters: tells us the scale
            const q = Math.floor(this[k] * 4);
            if (q > this.top[k]) { this.top[k] = q; this.log.info('hybrid: electric power, ' + (k === 'drive' ? 'driving' : 'charging') + ' up to ' + Math.round(this[k] * 100) + ' %'); }
        });
    }
    feedSoc(v) {
        const n = v && v.displayChargingConditionHighVoltageStorage;
        if (!this.said.soc) this._once('soc', 'battery first sent as ' + JSON.stringify(n));
        this.car = isNum(n) && n >= 0 && n <= 100 ? n : null;
        if (this.car > 0) this.is('battery ' + this.car + ' %');
    }
    /** The battery unit's own reading, % (hud.js, the diagnostic link). */
    feedUnit(v) { if (isNum(v)) { this.unit = v; this.unitAt = Date.now(); } }
    feedRange(v) {
        const n = v && v.displayRangeElectricVehicle;
        if (!this.said.range) this._once('range', 'electric range first sent as ' + JSON.stringify(v));
        this.rangeRaw = isNum(n) && n >= 0 && n < 4093 ? n : null;
        if (this.rangeRaw > 0) this.is('electric range ' + this.rangeRaw);
    }
    /** The car's distance unit (UnitOfMeasurementSpeedometerDigital: KILOMETER 1, MEILEN 2). */
    feedDistance(v) {
        const d = v === 1 || v === 'KILOMETER' ? 'km' : v === 2 || v === 'MEILEN' ? 'mi' : null;
        if (d && d !== this.dist) { this.dist = d; this._once('dist', 'the car counts in ' + d); }
    }
    /** The battery, % or null: its own unit while it answers, else what the car shows, else the unit's last word. */
    soc() {
        if (isNum(this.unit) && Date.now() - this.unitAt < SOC_FRESH_MS) return this.unit;
        return isNum(this.car) ? this.car : this.unit;
    }
    /** The electric range in km, or null; `us`: the display's unit, taken for the car's while that isn't known. */
    rangeKm(us) { return this.rangeRaw === null ? null : (this.dist || (us ? 'mi' : 'km')) === 'mi' ? this.rangeRaw * MI : this.rangeRaw; }
    /** Everything the theme draws, from the revs and the speed (km/h) now: { car, engine, drive, charge, state }. */
    now(rpm, kmh) {
        if (isNum(rpm)) { if (rpm > ENGINE_ON) this.engine = true; else if (rpm < ENGINE_OFF) this.engine = false; } else this.engine = false;
        const fresh = Date.now() - this.powerAt < POWER_HOLD_MS, d = fresh ? this.drive : 0, c = fresh ? this.charge : 0;
        return { car: this.seen, engine: !this.seen || this.engine, drive: this.seen ? d : 0, charge: this.seen ? c : 0,
            state: this.seen ? stateOf(this.engine, d, c, kmh, fresh && this.powerEver) : '' };
    }
}

/** The word under the gear: what drives the car right now. `known`: the car says how hard the electric motor works. */
function stateOf(engine, d, c, kmh, known) {
    const still = !(isNum(kmh) && kmh >= STANDING);
    if (c > LITTLE && c >= d) return 'CHARGE';
    if (engine) return d > LITTLE ? 'eBOOST' : 'ENGINE';
    if (still && d <= LITTLE) return 'eDRIVE READY';
    return d > LITTLE || !known ? 'eDRIVE' : 'COASTING';
}

module.exports = { Hybrid, stateOf };
