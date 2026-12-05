'use strict';
/**
 * probe.js - which of the car's signals actually carry data on this car (Live View, Track).
 *
 * A signal in the car's catalog may still never send anything: it depends on the car's sensors and options, and some only
 * send while BMW's own display that uses them is up. The probe subscribes to a list of fields and events, read-only, and
 * keeps for each: how many arrived, how often (per second, the last 10 s), how big, the first three and the latest three
 * values (as JSON, cut at 3000 characters each), so a later version can decode them. Saved every 10 s to <data>/probe.json,
 * which the phone page's developer card downloads (with the developer code, relay.js "file").
 *
 * list: [{ iface, inst ('1' by default), names: [field or event names], label }]. Plain Node 8 (the car's 8.16.2).
 */
const fs = require('fs');
const path = require('path');

const KEEP = 3, CUT = 3000, SAVE_MS = 10000, RATE_MS = 10000;

function clip(v) {
    let s;
    try { s = JSON.stringify(v); } catch (e) { s = String(v); }
    if (typeof s !== 'string') s = String(s);
    return s.length > CUT ? s.slice(0, CUT) + '...(' + s.length + ')' : s;
}

class Probe {
    /** opts: { dataDir, log, list, signals (kit signals.js), onValue (key, value) optional, file ('probe.json') } */
    constructor(opts) {
        this.o = opts;
        this.log = opts.log;
        this.rows = [];
        this.byKey = {};
        opts.list.forEach((g) => g.names.forEach((n) => {
            const key = g.iface.split('.').pop() + '.' + n;
            const row = { key, iface: g.iface, name: n, label: g.label || '', n: 0, first: null, last: null, times: [], bytes: 0, firstVals: [], lastVals: [], error: null };
            this.rows.push(row); this.byKey[key] = row;
        }));
        this.subs = [];
        this.file = path.join(opts.dataDir || '.', opts.file || 'probe.json');
        this.saveT = null;
        this.started = Date.now();
    }
    start() {
        const sig = this.o.signals;
        this.o.list.forEach((g) => {
            const handlers = {};
            g.names.forEach((n) => { const key = g.iface.split('.').pop() + '.' + n; handlers[n] = (v) => this._got(key, v); });
            if (!sig || !sig.watch) return;
            sig.watch(g.iface, g.inst || '1', handlers, this.log).then((s) => {
                this.subs.push(s);
                if (s.error) g.names.forEach((n) => { const r = this.byKey[g.iface.split('.').pop() + '.' + n]; if (r) r.error = s.error; });
            }).catch((e) => this.log.warn('probe ' + g.iface + ': ' + e));
        });
        this.saveT = setInterval(() => this.save(), SAVE_MS);
    }
    stop() { clearInterval(this.saveT); this.saveT = null; this.subs.forEach((s) => s.shutdown && s.shutdown()); this.subs = []; this.save(); }
    /** A value for a key, also from elsewhere (an app's own handler for the same signal). */
    _got(key, v) {
        const r = this.byKey[key];
        if (!r) return;
        const now = Date.now();
        r.n++; r.last = now; if (!r.first) r.first = now;
        r.times.push(now); while (r.times.length && now - r.times[0] > RATE_MS) r.times.shift();
        // turned into text only for the first three, and the latest when shown or saved (object lists come often)
        if (r.firstVals.length < KEEP) { const s = clip(v); r.bytes = s.length; r.firstVals.push({ t: now, v: s }); }
        r.lastRaw = v; r.lastAt = now; r.lastDone = false;
        if (this.o.onValue) { try { this.o.onValue(key, v); } catch (e) { /* the app's own */ } }
    }
    /** For the screen: each row's state ('live' sent in the last 5 s, 'seen' earlier, 'none', 'error'), per second, size. */
    /** The latest value as text, once per new value. */
    _snap(r) {
        if (r.lastDone || r.lastRaw === undefined) return;
        const s = clip(r.lastRaw); r.bytes = s.length; r.lastDone = true;
        r.lastVals.push({ t: r.lastAt, v: s }); if (r.lastVals.length > KEEP) r.lastVals.shift();
    }
    view() {
        const now = Date.now();
        this.rows.forEach((r) => this._snap(r));
        return this.rows.map((r) => ({
            key: r.key, label: r.label, name: r.name, n: r.n, bytes: r.bytes,
            hz: r.times.length > 1 ? Math.round((r.times.length - 1) / Math.max(1, (r.times[r.times.length - 1] - r.times[0]) / 1000) * 10) / 10 : 0,
            state: r.error ? 'error' : !r.n ? 'none' : now - r.last < 5000 ? 'live' : 'seen',
            sample: r.lastVals.length ? r.lastVals[r.lastVals.length - 1].v : '',
        }));
    }
    counts() { const v = this.view(); return { live: v.filter((r) => r.state === 'live').length, seen: v.filter((r) => r.n > 0).length, all: v.length }; }
    save() {
        this.rows.forEach((r) => this._snap(r));
        try {
            const out = { app: this.o.app || '', started: new Date(this.started).toISOString(), saved: new Date().toISOString(), extra: this.o.extra ? this.o.extra() : undefined,
                rows: this.rows.map((r) => ({ key: r.key, iface: r.iface, name: r.name, n: r.n, first: r.first, last: r.last, error: r.error, first3: r.firstVals, last3: r.lastVals })) };
            fs.writeFileSync(this.file + '.tmp', JSON.stringify(out));
            fs.renameSync(this.file + '.tmp', this.file);
        } catch (e) { /* no room: next time */ }
    }
}

module.exports = { Probe, clip };
