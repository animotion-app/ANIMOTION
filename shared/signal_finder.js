'use strict';
/**
 * Signal finder: reads the head unit's signal catalogue (/etc/oap/someip/someip-interfaces.json) and lists the entries
 * whose names look like a button, the steering wheel, the indicator stalk (BC / on-board computer) or the cluster, so
 * the names can be read off the page and the stalk's BC button wired up (or caller ID, lane assist...).
 * Read only; the catalogue's shape is not known here, so it is walked generically: every key and every "name"-like text
 * value on the way down makes up a path, and a path whose last parts match a filter is listed.
 */
const fs = require('fs');
const path = require('path');

const CATALOGUE = process.env.SIGNAL_CATALOGUE || '/etc/oap/someip/someip-interfaces.json';
const FILTERS = [
    ['buttons', 'Buttons and stalk', /button|stalk|bordcomp|onboard|\bbc\b|obc|taste|hebel|lenkrad|steering|swc|multifunc|mfl|scroll|wheel/i],
    ['kombi', 'Cluster', /kombi|cluster|instrument|tacho/i],
    ['phone', 'Phone and assist', /caller|incoming|phonebook|handsfree|lane|spur|assist|adas|lka|ldw/i],
    ['all', 'Everything', /./],
];

let cache = null;

function load() {
    if (cache) return cache;
    const out = { ok: false, error: '', paths: [] };
    try {
        const data = JSON.parse(fs.readFileSync(CATALOGUE, 'utf8'));
        const seen = new Set();
        const walk = (node, trail, depth) => {
            if (depth > 7 || out.paths.length > 60000) return;
            if (Array.isArray(node)) { node.slice(0, 2000).forEach((v) => walk(v, trail, depth + 1)); return; }
            if (!node || typeof node !== 'object') return;
            const label = ['name', 'interface', 'interfaceName', 'id', 'event', 'method', 'field'].map((k) => node[k]).find((v) => typeof v === 'string' && v.length < 90);
            const here = label ? trail.concat(label) : trail;
            if (label) { const p = here.join(' > '); if (!seen.has(p)) { seen.add(p); out.paths.push(p); } }
            Object.keys(node).forEach((k) => {
                const v = node[k];
                if (v && typeof v === 'object') {
                    const t = /^\d+$/.test(k) ? here : here.concat(k);
                    if (!/^\d+$/.test(k)) { const p = t.join(' > '); if (!seen.has(p)) { seen.add(p); out.paths.push(p); } }
                    walk(v, t, depth + 1);
                }
            });
        };
        walk(data, [], 0);
        out.ok = true;
    } catch (e) {
        out.error = e && e.code === 'ENOENT' ? 'the catalogue is not on this unit (' + CATALOGUE + ')' : e && e.code === 'EACCES' ? 'the app may not read ' + CATALOGUE : String(e && e.message || e).slice(0, 80);
    }
    cache = out;
    return out;
}

/** Entries for a filter id: {ok, error, total, lines: [short, full]}; the deepest matches first, repeats folded. */
function find(filterId) {
    const c = load();
    if (!c.ok) return { ok: false, error: c.error, total: 0, lines: [] };
    const f = FILTERS.find((x) => x[0] === filterId) || FILTERS[0];
    const hits = c.paths.filter((p) => f[2].test(p.split(' > ').slice(-2).join(' ')));
    // fold a path into its parent's line when the parent is listed too
    const keep = hits.filter((p) => !hits.some((q) => q !== p && q.startsWith(p + ' > ')) || f[0] === 'all');
    const lines = keep.slice(0, 600).map((p) => {
        const a = p.split(' > '), last = a[a.length - 1], ifc = a.slice(0, -1).reverse().find((x) => /\./.test(x));
        return [(ifc ? ifc.split('.').pop() + ' > ' : '') + last, p];
    });
    return { ok: true, error: '', total: keep.length, lines };
}

/** Writes every filter's full list beside the app's data (for pulling off the unit later) and logs a head of it. */
function dump(dir, log) {
    try {
        const parts = FILTERS.slice(0, 3).map((f) => '## ' + f[1] + '\n' + find(f[0]).lines.map((l) => l[1]).join('\n'));
        fs.writeFileSync(path.join(dir, 'signal_matches.txt'), parts.join('\n\n') + '\n');
        const b = find('buttons');
        log.info('signal finder: ' + (b.ok ? b.total + ' button-like entries, e.g. ' + b.lines.slice(0, 8).map((l) => l[0]).join(' | ') : b.error));
    } catch (e) { log.warn('signal finder: ' + e); }
}

module.exports = { FILTERS, find, dump, CATALOGUE };
