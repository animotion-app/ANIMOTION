'use strict';
/**
 * carkind.js - what kind of car this is, for our redrawings of BMW's iDrive 8 clusters (ID8, ID8 Track): the owner, Dec 28 2026,
 * "this needs to be perfect for all people no matter the car petrol diesel hybrid m car non m car m sport etc".
 *
 *   kind()  'm' an M car (its VIN: BMW M's own maker codes), 'd' a diesel, 'p' any other: petrol, a plug-in hybrid (a petrol one),
 *           M Sport trim and the M340i sort too, as BMW's own clusters have it
 *   dist    'km' / 'mi': what the car's own speedometer counts in      } as the car says (Vehicle.statusNewCurrentUnitsStatusExt)
 *   temp    'C' / 'F'                                                  }
 *
 * The engine: the engine unit's fuel type (OBD 01 51, hud.js asks once), else the car's own word (Vehicle2.statusVehiclePartType
 * typeEngine). Until either has said it, a petrol one. All of it is kept in car.json, so the cluster starts right the next time.
 *
 * auto(key, saved): a setting nobody chose, as this car has it: units, temperature, redline (BMW's: 7,200 on an M car, 6,500 on
 * another petrol one, 5,000 on a diesel). Chosen: changed by hand in Settings (own(), kept too), or saved as something else than
 * what every car starts with (before Dec 28 2026 nothing else told them apart).
 */
const fs = require('fs');

const M_VIN = /^(WBS|5YM|3MF)/;                                          // BMW M GmbH: Germany, Spartanburg (X models), San Luis Potosi
const DIESEL_OBD = [4, 19, 23], RED = { m: 7200, p: 6500, d: 5000 };     // (19 a mild hybrid diesel, 23 one that runs on two fuels, now on diesel)
const STARTS = { units: 'us', redline: 7000, tempUnit: 'c' };

class CarKind {
    constructor(log, file) {
        this.log = log || { info() {} }; this.file = file || null; this.subs = [];
        this.obd = null; this.said = null; this.dist = null; this.temp = null; this.m = null; this.mine = {};
        try {
            const j = JSON.parse(fs.readFileSync(this.file, 'utf8'));
            ['obd', 'said'].forEach((k) => { if (j[k] === 'diesel' || j[k] === 'petrol') this[k] = j[k]; });
            if (j.dist === 'km' || j.dist === 'mi') this.dist = j.dist;
            if (j.temp === 'C' || j.temp === 'F') this.temp = j.temp;
            if (j.mine && typeof j.mine === 'object') this.mine = j.mine;
        } catch (e) { /* nothing known yet */ }
        this.was = this.kind();
    }
    get engine() { return this.obd || this.said; }
    kind() { return M_VIN.test(String(global.ANIMOTION_VIN || '')) ? 'm' : this.engine === 'diesel' ? 'd' : 'p'; }
    onChange(fn) { this.subs.push(fn); }
    _keep() { try { if (this.file) fs.writeFileSync(this.file, JSON.stringify({ obd: this.obd, said: this.said, dist: this.dist, temp: this.temp, mine: this.mine })); } catch (e) { /* read-only: no memory */ } }
    _set(k, v, why) {
        if (!v || this[k] === v) return;
        this[k] = v; this._keep();
        this.log.info('car: ' + why + '; its cluster: ' + { m: 'an M car\'s', p: 'a petrol car\'s', d: 'a diesel\'s' }[this.kind()] + ', ' + (this.dist || '?') + ', ' + (this.temp || '?'));
        this.subs.forEach((fn) => { try { fn(k); } catch (e) { /* the listener's own */ } });
    }
    /** The engine unit's fuel type (SAE J1979, PID 51). */
    feedObd(n) { if (Number.isInteger(n) && n > 0 && n < 24) this._set('obd', DIESEL_OBD.indexOf(n) >= 0 ? 'diesel' : 'petrol', 'its engine unit says fuel type ' + n); }
    /** Vehicle2.statusVehiclePartType: BENZIN_* 4, 5; DIESEL_* 6, 7; HYBRIDMOTOR 9 (either). */
    feedPart(v) {
        const e = v && v.typeEngine, s = String(e);
        if (!this.partSaid) { this.partSaid = true; this.log.info('car: says of itself ' + JSON.stringify(v)); }
        this._set('said', e === 6 || e === 7 || /^DIESEL/.test(s) ? 'diesel' : e === 4 || e === 5 || /^BENZIN/.test(s) ? 'petrol' : null, 'it says its engine is ' + s);
    }
    feedUnits(dist, temp) {
        this._set('dist', dist === 'km' || dist === 'mi' ? dist : null, 'its speedometer counts in ' + dist);
        this._set('temp', temp === 'C' || temp === 'F' ? temp : null, 'it shows °' + temp);
    }
    /** `key` picked by hand: from now on as picked. */
    own(key) { if (key in STARTS && !this.mine[key]) { this.mine[key] = 1; this._keep(); } }
    auto(key, v) {
        if (this.mine[key] || v !== STARTS[key]) return v;
        if (key === 'units') return this.dist === 'km' ? 'metric' : v;
        if (key === 'tempUnit') return this.temp === 'F' ? 'f' : v;
        return RED[this.kind()];
    }
}

let kept = null;
/** One for the whole app (the cluster's, made first, and the HUD's engine hear the same car). */
const carKind = (log, file) => kept || (kept = new CarKind(log, file));

module.exports = { CarKind, carKind, DIESEL_OBD, AUTO: STARTS };
