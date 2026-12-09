'use strict';
/**
 * weather.js - the weather where the car is, for the themes (cluster_fx.js): MET Norway's Locationforecast 2.0
 * (api.met.no, free for any use under CC BY 4.0, no key; their terms: a User-Agent that names the app and how to reach
 * its maker, and a forecast cached, not asked again within 3 hours outside the Nordic countries). One forecast holds the
 * coming hours, so the hour now is read from the one kept; it is kept in <data>/weather.json across restarts.
 *
 * Where: the location sent from the phone page (<data>/location.json: { lat, lon, at }), else the place the owner hands
 * in (the middle of the time zone setting's zone). Rounded to 2 decimals (about 1 km) before it leaves the car.
 *
 *   const w = new Weather({ dataDir, log, ua, place: () => [lat, lon] });
 *   w.now() -> { kind: 'rain' | 'snow' | 'fog' | 'clear' | 'cloudy', storm, strength 0..1, symbol, at } or null
 *   w.where() -> { lat, lon, from: 'phone' | 'zone' }
 * Plain Node 8 (the car's 8.16.2). Never throws.
 */
const fs = require('fs');
const path = require('path');
const https = require('https');
const dns = require('dns');

const HOST = 'api.met.no';
const KEEP_MS = 3 * 3600 * 1000;           // their terms: at least 3 hours between asks (outside the Nordic countries)
const KEEP_NORDIC_MS = 30 * 60 * 1000;     // 30 minutes there
const RETRY_MS = [60000, 5 * 60000, 15 * 60000, 60 * 60000];
const MOVED_KM = 25;                       // a new place this far from the forecast's: ask again (still within the terms' spirit: a new place)

const isNum = (v) => typeof v === 'number' && isFinite(v);
const r2 = (v) => Math.round(v * 100) / 100;

/** What a MET symbol code ("lightrainshowers_day", "heavysnow", "fog", ...) means for the themes. */
function kindOf(sym, mm) {
    const s = String(sym || '');
    const storm = /thunder/.test(s);
    let kind = 'clear';
    if (/snow/.test(s) && !/sleet/.test(s)) kind = 'snow';
    else if (/rain|sleet|drizzle/.test(s)) kind = 'rain';
    else if (/fog/.test(s)) kind = 'fog';
    else if (/cloudy/.test(s) && !/partly/.test(s)) kind = 'cloudy';
    let strength = /light/.test(s) ? 0.35 : /heavy/.test(s) ? 1 : 0.65;
    if (isNum(mm) && (kind === 'rain' || kind === 'snow')) strength = Math.max(strength * 0.7, Math.min(1, 0.25 + mm / 4));
    return { kind, storm, strength };
}

function kmBetween(a, b) {
    const R = 6371, d = Math.PI / 180;
    const x = (b[1] - a[1]) * d * Math.cos((a[0] + b[0]) / 2 * d), y = (b[0] - a[0]) * d;
    return Math.sqrt(x * x + y * y) * R;
}
const nordic = (lat, lon) => lat > 54 && lat < 72 && lon > 4 && lon < 32;

class Weather {
    constructor(o) {
        this.o = o; this.log = o.log;
        this.file = path.join(o.dataDir || '.', 'weather.json');
        this.locFile = path.join(o.dataDir || '.', 'location.json');
        this.fc = null; this.busy = false; this.tries = 0; this.nextTry = 0;
        try { const j = JSON.parse(fs.readFileSync(this.file, 'utf8')); if (j && Array.isArray(j.series)) this.fc = j; } catch (e) { /* none yet */ }
    }
    /** Where the forecast is for: the phone's location if one was sent, else the owner's place. */
    where() {
        try {
            const j = JSON.parse(fs.readFileSync(this.locFile, 'utf8'));
            if (j && isNum(j.lat) && isNum(j.lon) && Math.abs(j.lat) <= 90 && Math.abs(j.lon) <= 180) return { lat: r2(j.lat), lon: r2(j.lon), from: 'phone' };
        } catch (e) { /* none */ }
        const p = this.o.place && this.o.place();
        return p && isNum(p[0]) && isNum(p[1]) ? { lat: r2(p[0]), lon: r2(p[1]), from: 'zone' } : null;
    }
    /** The phone sent where it is (the phone page's Weather button): kept, and the forecast asked again for it. */
    setPlace(lat, lon) {
        if (!isNum(lat) || !isNum(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return false;
        try { fs.writeFileSync(this.locFile, JSON.stringify({ lat: r2(lat), lon: r2(lon), at: Date.now() })); } catch (e) { return false; }
        this.nextTry = 0;
        this.log.info('weather: location from the phone, ' + r2(lat) + ', ' + r2(lon));
        return true;
    }
    /** The hour now, from the forecast kept (asking for a new one when it is due), or null. */
    now() {
        try {
            const w = this.where();
            if (!w) return null;
            const now = Date.now(), fc = this.fc;
            const fresh = fc && now - fc.at < (nordic(w.lat, w.lon) ? KEEP_NORDIC_MS : KEEP_MS) && kmBetween([fc.lat, fc.lon], [w.lat, w.lon]) < MOVED_KM;
            if (!fresh && !this.busy && now >= this.nextTry) this._fetch(w);
            if (!fc || now - fc.at > 12 * 3600 * 1000) return null;       // older than half a day: none
            let cur = null;
            for (let i = 0; i < fc.series.length; i++) { if (fc.series[i].t <= now) cur = fc.series[i]; else break; }
            if (!cur || now - cur.t > 2 * 3600 * 1000) return null;
            return Object.assign(kindOf(cur.sym, cur.mm), { symbol: cur.sym, at: cur.t });
        } catch (e) { this.log.warn('weather: ' + (e && e.message)); return null; }
    }
    _fetch(w) {
        this.busy = true;
        const p = '/weatherapi/locationforecast/2.0/compact?lat=' + w.lat + '&lon=' + w.lon;
        const done = (err, series) => {
            this.busy = false;
            if (err) {
                this.nextTry = Date.now() + RETRY_MS[Math.min(this.tries, RETRY_MS.length - 1)]; this.tries++;
                this.log.info('weather: ' + err + ' (again in ' + Math.round((this.nextTry - Date.now()) / 60000) + ' min)');
                return;
            }
            this.tries = 0;
            this.fc = { at: Date.now(), lat: w.lat, lon: w.lon, series };
            try { fs.writeFileSync(this.file, JSON.stringify(this.fc)); } catch (e) { /* kept in memory */ }
            const n = this.now();
            this.log.info('weather: forecast for ' + w.lat + ', ' + w.lon + ' (' + w.from + '): ' + (n ? n.symbol : 'nothing for now'));
        };
        try {
            const req = https.get({ host: this.o.host || HOST, path: p, lookup: this._lookup(), timeout: 15000,
                headers: { 'User-Agent': this.o.ua, Accept: 'application/json' } }, (res) => {
                const chunks = []; let n = 0;
                res.on('data', (c) => { n += c.length; if (n > 4 * 1024 * 1024) req.abort(); else chunks.push(c); });
                res.on('end', () => {
                    if (res.statusCode !== 200) { done('the weather service said ' + res.statusCode); return; }
                    let j;
                    try { j = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (e) { done('no forecast in the answer'); return; }
                    const ts = j && j.properties && j.properties.timeseries;
                    if (!Array.isArray(ts) || !ts.length) { done('no forecast in the answer'); return; }
                    // each hour's symbol and rain for the hour from it (next_1_hours; further out only 6-hourly)
                    const series = [];
                    ts.forEach((e) => {
                        const t = Date.parse(e.time), d = e.data || {}, n1 = d.next_1_hours || d.next_6_hours;
                        if (!isNum(t) || !n1 || !n1.summary) return;
                        series.push({ t, sym: n1.summary.symbol_code, mm: n1.details && isNum(n1.details.precipitation_amount) ? n1.details.precipitation_amount / (d.next_1_hours ? 1 : 6) : null });
                    });
                    if (!series.length) { done('no forecast in the answer'); return; }
                    done(null, series.slice(0, 48));
                });
            });
            req.on('timeout', () => req.abort());
            req.on('error', (e) => done(e && e.code || String(e)));
        } catch (e) { done(String(e && e.message || e)); }
    }
    // the car's DNS: the uplink's servers (as lyrics.js)
    _lookup() {
        if (this.o.insecure) return undefined;
        let servers = null;
        for (const f of [path.join(this.o.dataDir || '.', 'uplink.json'), '/run/mgu-uplink/lease.json']) {
            try { const j = JSON.parse(fs.readFileSync(f, 'utf8')); if (j && Array.isArray(j.dns) && j.dns.length) { servers = j.dns; break; } } catch (e) { /* next */ }
        }
        if (!servers || !dns.Resolver) return undefined;
        const r = new dns.Resolver();
        try { r.setServers(servers); } catch (e) { return undefined; }
        return (host, o, cb) => {
            if (typeof o === 'function') { cb = o; o = {}; }
            r.resolve4(host, (err, a) => { if (err || !a || !a.length) cb(err || new Error('no address')); else if (o && o.all) cb(null, a.map((x) => ({ address: x, family: 4 }))); else cb(null, a[0], 4); });
        };
    }
}

module.exports = { Weather, kindOf, kmBetween };
