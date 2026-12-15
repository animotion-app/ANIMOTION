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
// 1.9.79: the 1.9.77 run (owner's log, Dec 15 2026) spent its lines on SmartAccess ("acc" in "Access"): now the driver
// assistance family (de.bmw.dass.*) and only whole words for the rest
const WORDS = /cruise|tempomat|\bACC\b|setspeed|desiredspeed|targetspeed|speedlimit|limiter|longitudinal(?!acceleration)|keepdistance|gapvehicle|driverassistance(?!extended)/i;
const FAMILY = /^de\.bmw\.dass\./;
// the records the cluster would show: their layouts (datatypes, members and enum values) are logged, so the next version
// can read them (shared/cruise_probe.js reads them live)
const TYPES_OF = [
    ['de.bmw.dass.driverassistanceapplications.TrafficSignDisplayControl', 'displayDriverAssistanceLongitudinal'],
    ['de.bmw.dass.driverassistanceapplications.TrafficSignDisplayControl', 'displaySpeedLimitAndNoPassingRestriction'],
    ['de.bmw.dass.driverassistanceapplications.StatusDisplayXADAndSpeed', 'statusDisplaySpeed'],
    ['de.bmw.dass.StatusDriverAssistanceFunctions', 'statusForesight'],
];
const MAX_LINES = 160, MAX_TYPES = 140;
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
        if (/SmartAccess|HDDMgr/.test(iname)) return;
        const nameHit = FAMILY.test(iname) || WORDS.test(iname.split('.').pop());
        ['fields', 'attributes', 'methods', 'broadcasts', 'events'].forEach((kind) => {
            names(I[kind]).forEach((n) => {
                const p = part(I[kind], n), inner = short(p);
                if (kind === 'methods' && !WORDS.test(n)) return;          // the family's methods: only the cruise-like
                if (nameHit || WORDS.test(n)) { hits++; out(iname + ' ' + kind + ' ' + n + ' ' + inner); }
            });
        });
        if (nameHit && !names(I.fields).length && !names(I.attributes).length) { hits++; out(iname + ' (interface) ' + short(I)); }
    });
    // the records' layouts, followed down to their members' own types
    const T = db.datatypes || {}, seen = {};
    let tl = 0;
    const typeOf = (n) => (Array.isArray(T) ? T.find((e) => e && (e.name === n || e.id === n)) : T[n]);
    const refs = (x, acc) => { if (!x || typeof x !== 'object') return acc; Object.keys(x).forEach((k) => { if (k === 'dataRef' && typeof x[k] === 'string') acc.push(x[k]); else refs(x[k], acc); }); return acc; };
    const walk = (n, depth) => {
        if (seen[n] || depth > 5 || tl >= MAX_TYPES || /^(U?Int\d+|Bool|Float|Double|Utf8D?|Utf16D?)$/.test(n)) return;
        seen[n] = true;
        const d = typeOf(n);
        tl++;
        let txt; try { txt = JSON.stringify(d); } catch (e) { txt = String(d); }
        log.info('catalog: type ' + n + ' ' + (txt && txt.length > 900 ? txt.slice(0, 900) + '...' : txt));
        refs(d, []).forEach((r) => walk(r, depth + 1));
    };
    TYPES_OF.forEach(([i, fld]) => {
        const I = ifs[i];
        if (!I) { log.info('catalog: ' + i + ' not on this car'); return; }
        const p = part(I.fields, fld) || part(I.attributes, fld);
        const inst = db.instanceIDs && db.instanceIDs[i];
        log.info('catalog: record ' + i + '.' + fld + ' instance ' + short(inst) + ' ' + short(p));
        refs(p, []).forEach((r) => walk(r, 0));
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
