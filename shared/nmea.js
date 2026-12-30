'use strict';
/**
 * nmea.js - the car's GPS as NMEA 0183 sentences (sensors.gnss.GnssPositioning.positioning and
 * SatellitePositioning.updatePosition carry them as text, "nmeaString"): RMC (position, speed, course, time, date), GGA
 * (position, fix, satellites, height, HDOP), VTG (speed, course). One string may hold several sentences. A sentence whose
 * checksum is wrong is skipped. Plain Node 8.
 *
 *   const g = new Nmea(); g.feed(str) -> true when a new position came; g.fix -> { lat, lon, kmh, course, t, sats, hdop, alt, ok }
 */
function checksumOk(s) {
    const star = s.lastIndexOf('*');
    if (star < 0) return true;              // none given: taken as it is
    let x = 0;
    for (let i = 1; i < star; i++) x ^= s.charCodeAt(i);
    return parseInt(s.slice(star + 1, star + 3), 16) === x;
}
/** ddmm.mmmm + hemisphere to signed degrees. */
function deg(v, hemi) {
    if (!v) return null;
    const n = parseFloat(v);
    if (!isFinite(n)) return null;
    const d = Math.floor(n / 100), m = n - d * 100;
    const r = d + m / 60;
    return hemi === 'S' || hemi === 'W' ? -r : r;
}
/** hhmmss.ss (and ddmmyy) to ms since the epoch (UTC); null without a date: ms of the day. */
function when(hms, dmy) {
    if (!hms || hms.length < 6) return null;
    const h = +hms.slice(0, 2), mi = +hms.slice(2, 4), s = parseFloat(hms.slice(4));
    if (!dmy || dmy.length < 6) return ((h * 60 + mi) * 60 + s) * 1000;
    const yy = +dmy.slice(4, 6);
    return Date.UTC(yy < 80 ? 2000 + yy : 1900 + yy, +dmy.slice(2, 4) - 1, +dmy.slice(0, 2), h, mi, 0) + s * 1000;
}

class Nmea {
    constructor() { this.fix = { ok: false, lat: null, lon: null, kmh: null, course: null, t: null, sats: null, hdop: null, alt: null, at: 0 }; this.sentences = 0; }
    /** One or more sentences; true when a new position came. */
    feed(str) {
        if (typeof str !== 'string' || str.indexOf('$') < 0) return false;
        let moved = false;
        str.split(/[\r\n]+|(?=\$)/).forEach((line) => {
            const s = line.trim();
            if (s[0] !== '$' || !checksumOk(s)) return;
            const body = s.slice(1, s.lastIndexOf('*') > 0 ? s.lastIndexOf('*') : s.length);
            const f = body.split(',');
            const type = f[0].slice(-3);
            this.sentences++;
            if (type === 'RMC') {
                const ok = f[2] === 'A';
                const lat = deg(f[3], f[4]), lon = deg(f[5], f[6]);
                if (ok && lat !== null && lon !== null) {
                    this.fix.lat = lat; this.fix.lon = lon; this.fix.ok = true; moved = true;
                    if (f[7] !== '') this.fix.kmh = parseFloat(f[7]) * 1.852;
                    if (f[8] !== '') this.fix.course = parseFloat(f[8]);
                    this.fix.t = when(f[1], f[9]); this.fix.at = Date.now();
                } else if (!ok) this.fix.ok = false;
            } else if (type === 'GGA') {
                const q = +f[6];
                const lat = deg(f[2], f[3]), lon = deg(f[4], f[5]);
                this.fix.sats = f[7] !== '' ? +f[7] : this.fix.sats;
                this.fix.hdop = f[8] !== '' ? parseFloat(f[8]) : this.fix.hdop;
                this.fix.alt = f[9] !== '' ? parseFloat(f[9]) : this.fix.alt;
                if (q > 0 && lat !== null && lon !== null && !moved) {
                    this.fix.lat = lat; this.fix.lon = lon; this.fix.ok = true; moved = true;
                    this.fix.at = Date.now();
                } else if (q === 0) this.fix.ok = false;
            } else if (type === 'VTG') {
                if (f[7] !== '') this.fix.kmh = parseFloat(f[7]);
                if (f[1] !== '') this.fix.course = parseFloat(f[1]);
            }
        });
        return moved;
    }
}

/** Metres between two points (equirectangular: plenty at track scale), and a local x/y (m) around an origin. */
const R = 6371000;
function metres(a, b) {
    const k = Math.cos((a.lat + b.lat) / 2 * Math.PI / 180);
    const dx = (b.lon - a.lon) * Math.PI / 180 * R * k, dy = (b.lat - a.lat) * Math.PI / 180 * R;
    return Math.sqrt(dx * dx + dy * dy);
}
function local(o, p) {
    const k = Math.cos(o.lat * Math.PI / 180);
    return { x: (p.lon - o.lon) * Math.PI / 180 * R * k, y: (p.lat - o.lat) * Math.PI / 180 * R };
}

module.exports = { Nmea, metres, local, deg, checksumOk };
