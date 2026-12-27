'use strict';
/**
 * fuelrate.js - what the engine burns right now (litres an hour), worked out from the engine unit's own standard readings,
 * for the menu's Fuel page (the owner, Dec 27 2026: his X3 M never sends BMW's live consumption signal, all of its fields
 * stayed empty through a whole drive; asked whether to work it out from engine data: "yes"). Read only: OBD service 01, one
 * PID at a time, through the kit's read-only link (hud.js _startDme), once a second and only while the Fuel page shows.
 *
 * The unit says once which PIDs it has (00, 20, 40, 60, 80, A0); the first of these it has is used:
 *   5E   engine fuel rate, L/h: (256A + B) / 20
 *   9D   engine fuel rate, g/s: (256A + B) / 50
 *   10   air mass flow, g/s: (256A + B) / 100          } divided by the mixture: 14.7 x lambda, measured (34 or 24), else
 *   66   air mass flow, sensor A, g/s: (256B + C) / 32 } commanded (44), else 1. Lambda at its top (2): no fuel, coasting
 *   43   air per stroke as a % of the engine's size (an M car only: its size told by 63, the engine's reference torque)
 * A diesel runs lean, so there air counts only with a measured lambda. Formulas: SAE J1979 (OBD-II PIDs).
 */
const isNum = (v) => typeof v === 'number' && isFinite(v);
const P = (obd, bytes, at, factor, max) => ({ obd, bytes, at, factor, offset: 0, min: 0, max, timeoutMs: 700 });
const PID = {
    lph: P('5E', 2, 0, 0.05, 400), gps: P('9D', 2, 0, 0.02, 100), maf: P('10', 2, 0, 0.01, 650), maf2: P('66', 2, 1, 1 / 32, 2000),
    load: P('43', 2, 0, 100 / 255, 1000), lam1: P('34', 2, 0, 2 / 65536, 2), lam2: P('24', 2, 0, 2 / 65536, 2), lamc: P('44', 2, 0, 2 / 65536, 2),
    type: P('51', 1, 0, 1, 255), torque: P('63', 2, 0, 1, 2000),
};
const MAPS = [0x00, 0x20, 0x40, 0x60, 0x80, 0xA0];
const SOURCES = ['lph', 'gps', 'maf', 'maf2', 'load'];
const NAMES = { lph: 'its fuel rate (5E)', gps: 'its fuel rate (9D)', maf: 'its air flow (10)', maf2: 'its air flow (66)', load: 'its cylinder fill (43)' };
const PETROL = { density: 745, stoich: 14.7 }, DIESEL = { density: 835, stoich: 14.5 };   // g a litre; g of air a g of fuel
const AIR = 1.184;                               // g of air a litre at 25 C, 1 bar (what 43's 100 % means)
const RETRY_MS = 300000;

class FuelRate {
    constructor(log) { this.log = log || { info() {} }; this.has = null; this.src = null; this.fuel = PETROL; this.askAt = 0; this.miss = 0; this.offAt = 0; this.lph = null; this.at = 0; this.noteAt = 0; }

    /** The PIDs the unit has, asked once (null: it gives no list, each is tried). */
    async _probe(rd) {
        let all = null;
        for (const m of MAPS) {
            const c = P(('0' + m.toString(16)).slice(-2).toUpperCase(), 4, 0, 1, undefined), v = await rd.read(c);
            if (!isNum(v)) { if (!all && !/^NRC/.test((rd.raws[rd.key(c)] || {}).why || '')) return false; break; }   // no answer at all: asleep, the list is asked again
            all = all || [];
            for (let i = 0; i < 32; i++) if (Math.floor(v / Math.pow(2, 31 - i)) % 2) all.push(m + 1 + i);
            if (all.indexOf(m + 0x20) < 0) break;        // its last bit: another list follows
        }
        this.has = all || false;
        const t = this._can('type') ? await rd.read(PID.type) : null;
        this.fuel = t === 4 ? DIESEL : PETROL;
        this.litres = null;
        if (this._can('load') && this._can('torque')) { const nm = await rd.read(PID.torque); this.refNm = nm; if (isNum(nm) && nm >= 400) this.litres = nm > 700 ? 4.395 : 2.993; }   // BMW's M engines: the V8, the straight six
        this.log.info('live mpg: the engine unit has ' + (all ? all.map((n) => ('0' + n.toString(16)).slice(-2).toUpperCase()).join(' ') : 'no list of its readings') +
            (isNum(t) ? '; fuel type ' + t : '') + (isNum(this.refNm) ? '; reference torque ' + this.refNm + ' Nm' : ''));
        return true;
    }
    _can(k) { return !Array.isArray(this.has) || this.has.indexOf(parseInt(PID[k].obd, 16)) >= 0; }

    /** One source's litres an hour, or null. car: { rpm, mCar } */
    async _from(rd, k, car) {
        if (!this._can(k)) return null;
        if (k === 'load' && !(car.mCar && this.litres && isNum(car.rpm))) return null;
        const v = await rd.read(PID[k]);
        this.rawNow = { [k]: v };
        if (!isNum(v)) return null;
        if (k === 'lph') return v;
        if (k === 'gps') return v * 3600 / this.fuel.density;
        const air = k === 'load' ? v / 100 * AIR * this.litres * car.rpm / 120 : v;       // four strokes: each litre fills every other turn
        let lam = null, measured = false;
        for (const l of ['lam1', 'lam2']) if (!isNum(lam) && this._can(l) && this.noLam !== l) { lam = await rd.read(PID[l]); if (isNum(lam) && lam > 0.4) measured = true; else { lam = null; if (!Array.isArray(this.has)) this.noLam = l; } }
        if (!measured && this.fuel === DIESEL) return null;
        if (!isNum(lam) && this._can('lamc')) { lam = await rd.read(PID.lamc); if (!(lam > 0.4)) lam = null; }
        this.rawNow.lambda = lam;
        if (isNum(lam) && lam >= 1.9) return 0;                                            // plain air in the exhaust: coasting, no fuel
        return air / (this.fuel.stoich * (isNum(lam) ? lam : 1)) * 3600 / this.fuel.density;
    }

    /** Asks for the rate; keeps it in lph (null: none). now: ms */
    async read(rd, car, now) {
        this.askAt = now;
        const there = this.has !== null || await this._probe(rd);
        let v = null;
        if (!there) v = null;
        else if (this.src) v = await this._from(rd, this.src, car);
        else for (const k of SOURCES) { v = await this._from(rd, k, car); if (isNum(v)) { this.src = k; this.log.info('live mpg: worked out from ' + NAMES[k] + ', now ' + v.toFixed(1) + ' l/h'); break; } }
        if (isNum(v)) {
            this.lph = v; this.at = Date.now(); this.miss = 0;
            if (now - this.noteAt > 20000) { this.noteAt = now; this.log.info('live mpg: ' + JSON.stringify(this.rawNow) + ' at ' + Math.round(car.rpm || 0) + ' rpm, ' + Math.round(car.speed || 0) + ' km/h -> ' + v.toFixed(2) + ' l/h'); }
        } else if (++this.miss === 5) {
            this.log.info('live mpg: the engine unit gives nothing to work it out from; asked again every 5 min');
            this.src = null; this.offAt = now;
        }
        return v;
    }
    /** Whether to ask now (once a second; every 5 minutes after it gave nothing). */
    due(now) { return this.miss >= 5 ? now - this.offAt >= RETRY_MS && ((this.miss = 0), true) : now - this.askAt >= 1000; }
}

module.exports = { FuelRate, PID };
