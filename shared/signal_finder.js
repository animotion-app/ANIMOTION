'use strict';
/**
 * Signal finder: scans the head unit's signal catalogue (/etc/oap/someip/someip-interfaces.json) for names that look
 * like a button, the steering wheel, the indicator stalk (BC / on-board computer), the cluster or the phone / lane
 * assist, so they can be read off the page and wired up. Read only.
 *
 * The file can be large and the dash is short of memory, so nothing is parsed: the file is read in 128 KiB pieces
 * (a pause between them so the screen keeps drawing), quoted identifiers are matched against each filter, and only
 * the best few hundred matches per filter are kept; the file's text is dropped as it goes. It runs only when the
 * Signals tab is opened, once.
 */
const fs = require('fs');

const CATALOGUE = process.env.SIGNAL_CATALOGUE || '/etc/oap/someip/someip-interfaces.json';
const CHUNK = 128 * 1024, KEEP = 300;
const FILTERS = [
    ['buttons', 'Buttons and stalk', /button|stalk|bordcomp|onboard|\bbc\b|taste|hebel|lenkrad|steering|swc|multifunc|mfl|wheel/i, /button|stalk|bordcomp|lenkrad|swc|\bbc\b/i],
    ['kombi', 'Cluster', /kombi|cluster|instrument|tacho/i, /kombi/i],
    ['phone', 'Phone and assist', /caller|incoming|phonebook|handsfree|lane|spur|assist|adas|lka|ldw/i, /caller|incoming|lane|spur/i],
];
const ID = /"([A-Za-z_][A-Za-z0-9_.]{2,90})"/g;

/**
 * Scans in the background; done({ok, error, results: {id: [[short, full], ...]}, totals: {id: n}}) once.
 * (progress(pct) now and then.)
 */
function scan(done, progress) {
    const out = { ok: false, error: '', results: {}, totals: {} };
    const maps = {};
    FILTERS.forEach((f) => { maps[f[0]] = new Map(); out.results[f[0]] = []; out.totals[f[0]] = 0; });
    let fd = -1, size = 0, pos = 0, tail = '', iface = '';
    const fail = (e) => {
        out.error = e && e.code === 'ENOENT' ? 'the signal list is not on this unit (' + CATALOGUE + ')' : e && e.code === 'EACCES' ? 'the app may not read ' + CATALOGUE : String(e && e.message || e).slice(0, 90);
        try { if (fd >= 0) fs.closeSync(fd); } catch (x) { /* closed */ }
        done(out);
    };
    try { fd = fs.openSync(CATALOGUE, 'r'); size = fs.fstatSync(fd).size; } catch (e) { return fail(e); }
    const buf = Buffer.alloc(CHUNK);
    const step = () => {
        let n = 0;
        try { n = fs.readSync(fd, buf, 0, CHUNK, pos); } catch (e) { return fail(e); }
        pos += n;
        const text = tail + buf.toString('latin1', 0, n);
        // keep the last 120 characters for a name split across two pieces; matches wholly inside it were already seen
        const cut = n ? Math.max(0, text.length - 120) : text.length;
        const body = text.slice(0, cut);
        tail = text.slice(cut);
        ID.lastIndex = 0;
        let m;
        while ((m = ID.exec(body))) {
            const id = m[1];
            const isIface = /^(de|com|org)\.[a-z0-9_]+\.[A-Za-z0-9_.]+$/.test(id) && id.split('.').length >= 3;
            if (isIface) iface = id;
            for (const f of FILTERS) {
                if (!f[2].test(id)) continue;
                const short = isIface ? id.split('.').pop() + '  (interface)' : (iface ? iface.split('.').pop() + ' > ' : '') + id;
                const mp = maps[f[0]];
                if (!mp.has(short)) { mp.set(short, f[3].test(id) ? 2 : 1); out.totals[f[0]]++; }
                if (mp.size > KEEP * 4) {
                    // keep the best, drop the rest, so memory stays small however long the file is
                    const best = Array.from(mp.entries()).sort((a, b) => b[1] - a[1]).slice(0, KEEP);
                    mp.clear(); best.forEach((e) => mp.set(e[0], e[1]));
                }
            }
        }
        if (progress && size) progress(Math.min(99, Math.floor(100 * pos / size)));
        if (n === 0) {
            try { fs.closeSync(fd); } catch (x) { /* closed */ }
            FILTERS.forEach((f) => { out.results[f[0]] = Array.from(maps[f[0]].entries()).sort((a, b) => b[1] - a[1]).slice(0, KEEP).map((e) => [e[0], e[0]]); });
            out.ok = true;
            return done(out);
        }
        setTimeout(step, 8);
    };
    setTimeout(step, 0);
}

module.exports = { FILTERS, scan, CATALOGUE, KEEP };
