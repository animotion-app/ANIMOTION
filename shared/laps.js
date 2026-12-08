'use strict';
/**
 * laps.js - a GPS lap timer, as race loggers do it: a start/finish line (a gate 30 m wide across the track where it was set,
 * square to the direction of travel then), lap times from the moments the car crossed it (each crossing timed between the
 * two fixes either side of the line, so a 1 Hz GPS still times to about a tenth), three sectors (by distance along the best
 * lap, so they need one full lap first), and a live delta against the best lap at the same distance round it (negative:
 * faster). The best lap's trace is kept, per track, in <data>/laps.json with the last 50 laps. Plain Node 8.
 *
 *   const L = new Laps({ dataDir, log }); L.setLine(fix); L.feed(fix) on every new GPS fix ({ lat, lon, course, at });
 *   L.state() -> { line, lap, lapStart, current, last, best, delta, sector, sectors, laps }
 */
const fs = require('fs');
const path = require('path');
const { metres, local } = require('./nmea');

const GATE_HALF = 15;            // m either side of the line's centre
const MIN_LAP_MS = 20000;        // a crossing sooner than this after the last is ignored (GPS jitter at the line)
const KEEP_LAPS = 50;

class Laps {
    constructor(opts) {
        this.o = opts || {};
        this.log = this.o.log || { info() {}, warn() {} };
        this.file = path.join(this.o.dataDir || '.', 'laps.json');
        this.line = null;            // { lat, lon, course }
        this.laps = [];              // { ms, at, sectors: [ms, ms, ms] }
        this.best = null;            // { ms, trace: [[m, ms], ...] }
        this.lapStart = null;        // ms (wall clock, interpolated) the running lap started
        this.trace = [];             // the running lap: [metres along, ms since its start]
        this.dist = 0;
        this.prev = null;
        this.sectorMarks = [];       // the running lap's sector times (ms since its start)
        this._load();
    }
    _load() {
        try {
            const j = JSON.parse(fs.readFileSync(this.file, 'utf8'));
            this.line = j.line || null; this.laps = Array.isArray(j.laps) ? j.laps : []; this.best = j.best || null;
        } catch (e) { /* none yet */ }
    }
    _save() {
        try { fs.writeFileSync(this.file + '.tmp', JSON.stringify({ line: this.line, laps: this.laps.slice(-KEEP_LAPS), best: this.best })); fs.renameSync(this.file + '.tmp', this.file); } catch (e) { /* no room */ }
    }
    /** The start/finish line here, square to the way the car is going (course, degrees from north). Clears the best lap. */
    setLine(fix) {
        if (!fix || fix.lat === null || fix.lon === null) return false;
        this.line = { lat: fix.lat, lon: fix.lon, course: typeof fix.course === 'number' ? fix.course : 0 };
        this.laps = []; this.best = null; this.lapStart = null; this.trace = []; this.dist = 0; this.prev = null; this.sectorMarks = [];
        this._save();
        this.log.info('laps: start/finish line set');
        return true;
    }
    clearLine() { this.line = null; this.lapStart = null; this.trace = []; this._save(); }
    /** Where along the step a -> b (local metres) the car crossed the gate: 0..1, or null (no crossing, or the wrong way). */
    _cross(a, b) {
        const c = this.line.course * Math.PI / 180, dir = { x: Math.sin(c), y: Math.cos(c) };     // the direction of travel at the line
        const da = a.x * dir.x + a.y * dir.y, db = b.x * dir.x + b.y * dir.y;                     // signed distance to the line
        if (!(da < 0 && db >= 0)) return null;                                                    // only crossing forwards
        const t = da / (da - db);
        const px = a.x + (b.x - a.x) * t, py = a.y + (b.y - a.y) * t;
        const side = Math.abs(px * dir.y - py * dir.x);                                           // along the line, from its centre
        return side <= GATE_HALF ? t : null;
    }
    /** A new GPS fix: { lat, lon, at (ms) }. */
    feed(fix) {
        if (!this.line || !fix || fix.lat === null || fix.lon === null || !fix.at) return;
        const p = { lat: fix.lat, lon: fix.lon, at: fix.at, xy: local(this.line, fix) };
        if (this.prev) {
            const step = metres(this.prev, p);
            if (step > 200) { this.prev = p; return; }                     // a jump (lost fix): not driven
            const t = this._cross(this.prev.xy, p.xy);
            if (t !== null) {
                const at = this.prev.at + (p.at - this.prev.at) * t;
                if (this.lapStart === null) this._begin(at, step * (1 - t));
                else if (at - this.lapStart >= MIN_LAP_MS) { this._finish(at); this._begin(at, step * (1 - t)); }
            } else if (this.lapStart !== null) {
                this.dist += step;
                this.trace.push([Math.round(this.dist * 10) / 10, p.at - this.lapStart]);
                this._sectors(p.at);
            }
        }
        this.prev = p;
    }
    _begin(at, d) { this.lapStart = at; this.dist = d; this.trace = [[Math.round(d * 10) / 10, 0]]; this.sectorMarks = []; }
    _finish(at) {
        const ms = Math.round(at - this.lapStart);
        const lap = { ms, at: Math.round(at), dist: Math.round(this.dist), sectors: this.sectorMarks.slice(0, 2).concat([ms]).map(Math.round) };
        this.laps.push(lap);
        if (!this.best || ms < this.best.ms) {
            // thin the trace to one point every 10 m or so: enough for the delta, small on disk
            const tr = [];
            this.trace.forEach((q) => { if (!tr.length || q[0] - tr[tr.length - 1][0] >= 10) tr.push(q); });
            tr.push([Math.round(this.dist * 10) / 10, ms]);
            this.best = { ms, dist: Math.round(this.dist), trace: tr };
        }
        this.log.info('laps: lap ' + this.laps.length + ' ' + fmt(ms) + (this.best.ms === ms ? ' (best)' : ''));
        this._save();
    }
    /** The best lap's time at `m` metres round it (interpolated), or null. */
    _bestAt(m) {
        const tr = this.best && this.best.trace;
        if (!tr || tr.length < 2 || m > tr[tr.length - 1][0]) return null;
        let i = 1;
        while (i < tr.length - 1 && tr[i][0] < m) i++;
        const a = tr[i - 1], b = tr[i], k = (m - a[0]) / ((b[0] - a[0]) || 1);
        return a[1] + (b[1] - a[1]) * Math.max(0, Math.min(1, k));
    }
    _sectors(now) {
        if (!this.best || !this.best.dist) return;
        const marks = [this.best.dist / 3, this.best.dist * 2 / 3];
        while (this.sectorMarks.length < 2 && this.dist >= marks[this.sectorMarks.length]) this.sectorMarks.push(now - this.lapStart);
    }
    state(now) {
        now = now || Date.now();
        const current = this.lapStart !== null ? now - this.lapStart : null;
        let delta = null;
        if (current !== null && this.trace.length) {
            const last = this.trace[this.trace.length - 1], b = this._bestAt(last[0]);
            if (b !== null) delta = last[1] - b;
        }
        const last = this.laps.length ? this.laps[this.laps.length - 1] : null;
        return {
            line: this.line, lap: this.lapStart !== null ? this.laps.length + 1 : 0, current, delta,
            last: last ? last.ms : null, best: this.best ? this.best.ms : null, laps: this.laps.slice(-10),
            sector: this.lapStart !== null ? this.sectorMarks.length + 1 : 0, sectors: this.sectorMarks.slice(),
            bestSectors: this._bestSectors(),
        };
    }
    _bestSectors() {
        if (!this.laps.length) return null;
        const s = [Infinity, Infinity, Infinity];
        this.laps.forEach((l) => { if (!l.sectors || l.sectors.length < 3) return; const d = [l.sectors[0], l.sectors[1] - l.sectors[0], l.sectors[2] - l.sectors[1]]; d.forEach((v, i) => { if (v > 0 && v < s[i]) s[i] = v; }); });
        return s.map((v) => (v === Infinity ? null : v));
    }
}

/** 1:23.456 */
function fmt(ms) {
    if (ms === null || ms === undefined || !isFinite(ms)) return '-:--.---';
    const neg = ms < 0; ms = Math.abs(ms);
    const m = Math.floor(ms / 60000), s = (ms % 60000) / 1000;
    return (neg ? '-' : '') + m + ':' + (s < 10 ? '0' : '') + s.toFixed(3);
}
/** +0.42 / -1.07 */
function fmtDelta(ms) { if (ms === null || ms === undefined || !isFinite(ms)) return ''; return (ms < 0 ? '-' : '+') + (Math.abs(ms) / 1000).toFixed(2); }

module.exports = { Laps, fmt, fmtDelta };
