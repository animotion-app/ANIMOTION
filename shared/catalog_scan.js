'use strict';
/**
 * catalog_scan.js - once per app version, 60 s after the start: lists in the log what the head unit's own SOME/IP
 * catalogue (the one BMW's installer checks apps against) has for cruise control and the driver assistance around
 * it, so the cluster can show them (the owner, Dec 15 2026: "for the cluster is there a way we can integrate values
 * when cruise control is activated"). Nothing on the head unit has been known to carry the cruise state; this finds
 * the interface and field names, read only, without subscribing to anything.
 * Log lines: "catalog: <interface> <field|method|broadcast> <name> <its members, cut>"; a summary line at the end.
 */
const fs = require('fs');
const path = require('path');

const CATALOG = '/etc/oap/someip/someip-interfaces.json';
const WORDS = /cruise|tempomat|\bacc\b|accstat|acc[A-Z_]|^acc|fgr|setspeed|desiredspeed|targetspeed|wunschgeschw|speedlimit|limiter|longitudinal(?!acceleration)|distance(control|warning|level)|drivingassist|driverassist|assistance|adas|followdistance|gap/i;
const MAX_LINES = 160;
const DELAY_MS = 60000;

const short = (x) => { let s; try { s = JSON.stringify(x); } catch (e) { s = String(x); } return s && s.length > 220 ? s.slice(0, 220) + '...' : s; };
const names = (x) => (Array.isArray(x) ? x.map((e) => e && (e.name || e.id)).filter(Boolean) : x && typeof x === 'object' ? Object.keys(x) : []);
const part = (x, n) => (Array.isArray(x) ? x.find((e) => e && e.name === n) : x && x[n]);

function scan(log) {
    let db;
    try { db = JSON.parse(fs.readFileSync(CATALOG, 'utf8')); } catch (e) { log.info('catalog: ' + CATALOG + ' not readable here (' + (e.code || e.message) + ')'); return; }
    const ifs = (db && db.interfaces) || {};
    const all = Object.keys(ifs);
    let lines = 0, hits = 0;
    const out = (s) => { if (lines++ < MAX_LINES) log.info('catalog: ' + s); };
    all.forEach((iname) => {
        const I = ifs[iname] || {};
        const nameHit = WORDS.test(iname.split('.').pop());
        ['fields', 'attributes', 'methods', 'broadcasts', 'events'].forEach((kind) => {
            names(I[kind]).forEach((n) => {
                const p = part(I[kind], n), inner = short(p);
                if (nameHit || WORDS.test(n) || (kind !== 'methods' && WORDS.test(inner || ''))) { hits++; out(iname + ' ' + kind + ' ' + n + ' ' + inner); }
            });
        });
        if (nameHit && !names(I.fields).length && !names(I.attributes).length) { hits++; out(iname + ' (interface) ' + short(I)); }
    });
    log.info('catalog: ' + all.length + ' interfaces, ' + hits + ' cruise / assistance matches' + (lines > MAX_LINES ? ' (first ' + MAX_LINES + ' logged)' : '') + '; keys of the catalogue: ' + Object.keys(db || {}).join(', '));
}

/** Scans once per app version (marker in dataDir). */
function start(ctx) {
    const mark = path.join(ctx.dataDir, 'catalog_scan.json'), v = (ctx.spec && ctx.spec.version) || '';
    try { if (JSON.parse(fs.readFileSync(mark, 'utf8')).version === v) return; } catch (e) { /* not yet */ }
    setTimeout(() => {
        try { scan(ctx.log); } catch (e) { ctx.log.warn('catalog: ' + e.message); }
        try { fs.writeFileSync(mark, JSON.stringify({ version: v, at: new Date().toISOString() })); } catch (e) { /* next start */ }
    }, DELAY_MS);
}

module.exports = { start, scan, WORDS };
