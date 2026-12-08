'use strict';
/**
 * Lyrics for the song playing (the Lyric HUD): timed ("synced", LRC) lyrics looked up by title, artist and length, first
 * from Musixmatch (Dec 8 2026: far more songs, timed), through ANIMOTION's activation server, which holds the Musixmatch key
 * and answers only activated cars (server/activation, POST /v1/lyrics with the car's licence), then from LRCLIB (lrclib.net,
 * a free community database) for what Musixmatch doesn't have or while the server's key isn't set. Through the internet the
 * Store gives the app (mgu-uplink: names resolved through its lease's DNS servers, as relay.js). LRCLIB's answers are kept
 * in <data>/lyrics/ (a song without lyrics too, for a while), so a song heard again needs no lookup; Musixmatch's are kept
 * only for the song playing (its terms), and each time they show its tracking pixel is called and the HUD credits it.
 * Never throws.
 *
 *   const ly = new Lyrics({ dataDir, log });
 *   ly.song(title, artist, seconds)      // the song playing (looks it up once per song)
 *   ly.at(seconds)                       // { line, next, state } for that point of the song
 */
const fs = require('fs');
const path = require('path');
const https = require('https');
const crypto = require('crypto');
const dns = require('dns');
const { URL } = require('url');            // (Node 8: no global URL)

const HOST = 'lrclib.net';
const UA = 'custom-clusters/1.0 (https://github.com/abbas03aa-dev/mgu-custom-clusters)';
const MISS_MS = 6 * 3600 * 1000;       // a song without lyrics is looked up again after this
const KEEP = 400;                      // songs kept
const LEAD = 0.35;                     // a line shows this much before its time: the car's position lags a little, and the HUD
                                       // takes a frame or two to show a new line (the "Lyric HUD: timing" setting adds to it)

/** Lyrics text folded to printable ASCII (the HUD's fonts): accents dropped, curly quotes straightened. */
function fold(s) {
    let t = String(s || '');
    try { t = t.normalize('NFD').replace(/[̀-ͯ]/g, ''); } catch (e) { /* old ICU */ }
    return t.replace(/[‘’‛′]/g, "'").replace(/[“”″]/g, '"').replace(/[–—]/g, '-').replace(/…/g, '...')
        .replace(/[^\x20-\x7e]/g, '').replace(/\s+/g, ' ').trim();
}
/** "[mm:ss.xx]text" lines (several stamps on one line allowed) -> [{ t (s), text }] in time order. */
function parseLrc(lrc) {
    const out = [];
    String(lrc || '').split(/\r?\n/).forEach((line) => {
        const stamps = [];
        let rest = line, m;
        while ((m = /^\s*\[(\d+):(\d+(?:\.\d+)?)\]/.exec(rest))) { stamps.push(+m[1] * 60 + parseFloat(m[2])); rest = rest.slice(m[0].length); }
        const text = fold(rest);
        stamps.forEach((t) => out.push({ t, text }));
    });
    return out.sort((a, b) => a.t - b.t);
}
/** A name compared loosely: folded, lower case, only letters and digits. */
/** Untimed lyrics: their lines (blank ones dropped), timed by hud.js spread over the song. */
function plainLines(text) { return String(text || '').split(/\r?\n/).map(fold).filter(Boolean); }
function norm(s) { return fold(s).toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim(); }
/** The artists of a "A, B & C feat. D" string, each normalised. */
function artists(s) { return String(s || '').split(/\s*(?:,|&|\+|\/|;|\bx\b|\band\b|\bfeat\.?|\bft\.?|\bfeaturing\b|\bwith\b)\s*/i).map(norm).filter(Boolean); }
/**
 * How well a search result fits the song playing, -1 when it is another song: its title must be the song's (bare,
 * loosely compared), one of its artists one of the song's, and its length within 4 s of the song's when both are known.
 */
function fit(x, title, artist, secs, plainOk) {
    if (!x || !(x.syncedLyrics || (plainOk && x.plainLyrics))) return -1;
    const t1 = norm(bare(title)), t2 = norm(bare(x.trackName || x.name || ''));
    if (!t1 || !t2 || (t1 !== t2 && t1.indexOf(t2) !== 0 && t2.indexOf(t1) !== 0)) return -1;
    const mine = artists(artist), theirs = artists(x.artistName || '');
    const shared = mine.filter((a) => theirs.some((b) => a === b || a.indexOf(b) === 0 || b.indexOf(a) === 0)).length;
    if (mine.length && theirs.length && !shared) return -1;
    // the very title (not a remix, live or other version of it) counts most
    let score = 10 + shared * 5 + (t1 === t2 ? 5 : 0) + (norm(title) === norm(x.trackName || x.name || '') ? 8 : 0);
    // the length: within 10 s (the car's own count and the database's often differ by a few seconds, radio edits more)
    if (secs > 0 && x.duration) { const d = Math.abs(x.duration - secs); if (d > 10) return -1; score += 10 - d; }
    return score + (x.syncedLyrics ? 3 : 0);
}
/** A title without what lyrics databases leave out: "(feat. X)", "- Remastered 2011", "[Live]" ... */
function bare(title) {
    return String(title || '').replace(/\s*[([].*?(feat|ft\.|with |remaster|live|version|edit|mix|explicit|mono|stereo).*?[)\]]/ig, '')
        .replace(/\s+-\s+(.*remaster.*|.*version.*|live.*|.*edit.*|.*mix.*)$/i, '').trim();
}

class Lyrics {
    constructor(opts) {
        this.o = opts; this.log = opts.log;
        this.dir = path.join(opts.dataDir || '.', 'lyrics');
        try { fs.mkdirSync(this.dir); } catch (e) { /* there */ }
        this.key = ''; this.lines = null; this.plain = false; this.state = 'none'; this.busy = false;
        this.source = ''; this.mxmOffUntil = 0;
    }
    /** The car's licence ({ licence, sig }) for the activation server, or null (not activated, or activation off). */
    _licence() {
        if (!this.o.mxmHost) return null;
        for (const f of [path.join(this.o.dataDir || '.', 'licence.json'), path.join(this.o.dataDir || '.', '..', 'licence.json')]) {
            try { const j = JSON.parse(fs.readFileSync(f, 'utf8')); if (j && j.licence && j.sig) return j; } catch (e) { /* next */ }
        }
        return null;
    }
    _post(host, p, obj, cb) {
        const [h, port] = host.split(':'), body = JSON.stringify(obj);
        let done = false;
        const fin = (e, st, txt) => { if (!done) { done = true; cb(e, st, txt); } };
        const req = https.request({ host: h, port: port ? +port : undefined, path: p, method: 'POST', lookup: this._lookup(), timeout: 12000,
            headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), 'User-Agent': UA } }, (res) => {
            const chunks = []; let n = 0;
            res.on('data', (c) => { n += c.length; if (n > 2 * 1024 * 1024) req.abort(); else chunks.push(c); });
            res.on('end', () => fin(null, res.statusCode, Buffer.concat(chunks).toString('utf8')));
        });
        req.on('timeout', () => req.abort());
        req.on('error', (e) => fin(e));
        req.end(body);
    }
    /** Musixmatch's tracking pixel, called once each time its lyrics show (its terms). */
    _pixel(url) {
        try {
            const u = new URL(url);
            const req = https.get({ host: u.hostname, path: u.pathname + u.search, lookup: this._lookup(), timeout: 10000, headers: { 'User-Agent': UA } }, (res) => res.resume());
            req.on('timeout', () => req.abort()); req.on('error', () => {});
        } catch (e) { /* a bad url: skip */ }
    }
    /** Timed lyrics from Musixmatch through the activation server: cb(lrc, pixel) or cb(null) (none, off or failed). */
    _mxm(title, artist, secs, cb) {
        const lic = this._licence();
        if (!lic || Date.now() < this.mxmOffUntil) { cb(null); return; }
        this._post(this.o.mxmHost, '/v1/lyrics', { licence: lic.licence, sig: lic.sig, track: title, artist, duration: secs > 0 ? Math.round(secs) : 0 }, (err, st, txt) => {
            let j = null; try { j = JSON.parse(txt); } catch (e) { /* none */ }
            if (!err && st === 200 && j && j.lrc) { cb(j.lrc, j.pixel || ''); return; }
            // the server's key not set (or its plan's limit reached), or not activated: LRCLIB alone for an hour
            if (!err && (st === 503 || st === 403)) { this.mxmOffUntil = Date.now() + 3600 * 1000; this.log.info('lyrics: Musixmatch off (' + ((j && (j.why || j.error)) || st) + '), LRCLIB only for an hour'); }
            cb(null);
        });
    }
    _lookup() {
        const servers = (() => {
            for (const f of [path.join(this.o.dataDir || '.', 'uplink.json'), '/run/mgu-uplink/lease.json']) {
                try { const j = JSON.parse(fs.readFileSync(f, 'utf8')); if (j && Array.isArray(j.dns) && j.dns.length) return j.dns; } catch (e) { /* next */ }
            }
            return null;
        })();
        if (!servers || !dns.Resolver) return undefined;
        const r = new dns.Resolver();
        try { r.setServers(servers); } catch (e) { return undefined; }
        return (host, o, cb) => {
            if (typeof o === 'function') { cb = o; o = {}; }
            r.resolve4(host, (err, a) => { if (err || !a || !a.length) cb(err || new Error('no address')); else if (o && o.all) cb(null, a.map((x) => ({ address: x, family: 4 }))); else cb(null, a[0], 4); });
        };
    }
    _get(p, cb, lenient) {
        const [h, port] = (this.o.host || HOST).split(':');
        const o = { host: h, port: port ? +port : undefined, path: p, headers: { 'User-Agent': UA, Accept: 'application/json' }, lookup: this.o.insecure ? undefined : this._lookup(), timeout: 15000 };
        if (lenient) o.rejectUnauthorized = false;
        let done = false;
        const fin = (e, st, body) => { if (!done) { done = true; cb(e, st, body); } };
        const req = (this.o.insecure ? require('http') : https).get(o, (res) => {
            const chunks = []; let n = 0;
            res.on('data', (c) => { n += c.length; if (n > 2 * 1024 * 1024) req.abort(); else chunks.push(c); });
            res.on('end', () => fin(null, res.statusCode, Buffer.concat(chunks).toString('utf8')));
        });
        req.on('timeout', () => req.abort());
        req.on('error', (e) => {
            if (!lenient && /CERT_NOT_YET_VALID|CERT_HAS_EXPIRED/.test(e.code || '')) { done = true; this._get(p, cb, true); return; }
            fin(e);
        });
    }
    _file(key) { return path.join(this.dir, crypto.createHash('sha1').update(key).digest('hex').slice(0, 20) + '.json'); }
    /** The song playing now (title, artist, its length in seconds or 0): looked up once per song. */
    song(title, artist, secs) {
        // v3 (Dec 5 2026): a looser match and untimed lyrics too; answers kept before (misses mostly) are asked again
        const key = 'v3|' + fold(title).toLowerCase() + '|' + fold(artist).toLowerCase() + '|' + (secs > 0 ? Math.round(secs / 5) : 0);
        if (!title) { this.key = ''; this.lines = null; this.state = 'none'; this.note = ''; return; }
        if (key === this.key) return;
        if (key === this.failKey && Date.now() - this.failAt < 30000) return;     // offline: try again in 30 s
        this.key = key; this.lines = null; this.plain = false; this.state = 'looking'; this.secs = secs > 0 ? secs : 0; this.source = '';
        this.note = 'looking up "' + fold(title) + '" by ' + (fold(artist) || '?') + (secs > 0 ? ', ' + Math.round(secs) + ' s' : ', no length');
        try {
            const j = JSON.parse(fs.readFileSync(this._file(key), 'utf8'));
            if (j.synced) { this.lines = parseLrc(j.synced); this.state = 'synced'; this.source = 'lrclib'; this.note = 'kept: ' + (j.what || 'timed lyrics'); return; }
            if (j.plain) { this.lines = plainLines(j.plain); this.state = 'plain'; this.note = 'kept: ' + (j.what || 'lyrics, not timed'); return; }
            if (j.miss && Date.now() - j.at < MISS_MS) { this.state = j.instrumental ? 'instrumental' : 'missing'; this.note = 'kept: not found (' + Math.round((Date.now() - j.at) / 60000) + ' min ago)'; return; }
        } catch (e) { /* not yet */ }
        const want = key, q = (o) => Object.keys(o).filter((k) => o[k]).map((k) => k + '=' + encodeURIComponent(o[k])).join('&');
        const keep = (j) => {
            try { fs.writeFileSync(this._file(want), JSON.stringify(j)); } catch (e) { /* read-only */ }
            this._trim();
        };
        const got = (x, instrumental) => {
            if (this.key !== want) return;
            const what = x ? '"' + fold(x.trackName || x.name || title) + '" by ' + fold(x.artistName || artist) + (x.duration ? ' (' + Math.round(x.duration) + ' s)' : '') : '';
            if (x && x.syncedLyrics) {
                this.lines = parseLrc(x.syncedLyrics); this.state = this.lines.length ? 'synced' : 'missing'; this.source = 'lrclib';
                keep({ synced: x.syncedLyrics, what, at: Date.now() });
            } else if (x && x.plainLyrics) {
                this.lines = plainLines(x.plainLyrics); this.state = this.lines.length ? 'plain' : 'missing';
                keep({ plain: x.plainLyrics, what, at: Date.now() });
            } else { this.state = instrumental ? 'instrumental' : 'missing'; keep({ miss: true, instrumental: !!instrumental, at: Date.now() }); }
            this.note = this.state === 'synced' ? 'timed: ' + what : this.state === 'plain' ? 'not timed: ' + what : this.state + ' (searched ' + tries.length + ' ways)';
            this.log.info('lyrics: "' + fold(title) + '" by ' + fold(artist) + ' (' + Math.round(secs || 0) + ' s): ' + this.note);
        };
        const fail = (e) => { if (this.key !== want) return; this.state = 'offline'; this.key = ''; this.failKey = want; this.failAt = Date.now(); this.note = 'lookup failed: ' + (e && (e.code || e.message)); this.log.info('lyrics: ' + this.note); };
        // the searches, best first: what the car says; the bare title (no "feat.", "Remastered", ...) with the first
        // artist; the two as one query; the bare title alone (the artist checked in fit); a title that the car gives as
        // "Artist - Title" split
        const first = (String(artist || '').split(/\s*(?:,|&|;|\bfeat\.?|\bft\.?|\bfeaturing\b|\bwith\b)\s*/i)[0] || '').trim();
        const tries = [q({ track_name: bare(title), artist_name: first }), q({ q: bare(title) + ' ' + first }), q({ track_name: bare(title) })];
        const dash = /^(.+?)\s+-\s+(.+)$/.exec(title);
        if (dash && !artist) tries.push(q({ track_name: bare(dash[2]), artist_name: dash[1] }));
        const best = { x: null, s: -1 };
        const take = (list, t, a) => (Array.isArray(list) ? list : []).forEach((x, i) => {
            const sc = fit(x, t, a, secs, true) - i * 0.01;
            if (sc > best.s) { best.x = x; best.s = sc; }
        });
        const exact = '/api/get?' + q({ track_name: title, artist_name: artist, duration: secs > 0 ? Math.round(secs) : '' });
        // Musixmatch first (its timed lyrics, not kept on disk); LRCLIB when it has none or is off
        this._mxm(title, artist, secs, (lrc, pixel) => {
            if (this.key !== want) return;
            const L = lrc ? parseLrc(lrc) : null;
            if (L && L.length) {
                this.lines = L; this.state = 'synced'; this.source = 'musixmatch';
                this.note = 'timed: Musixmatch';
                this.log.info('lyrics: "' + fold(title) + '" by ' + fold(artist) + ' (' + Math.round(secs || 0) + ' s): timed, from Musixmatch');
                if (pixel) this._pixel(pixel);
                return;
            }
            this._lrclib(title, artist, secs, want, exact, tries, take, best, got, fail, dash);
        });
    }
    _lrclib(title, artist, secs, want, exact, tries, take, best, got, fail, dash) {
        this._get(exact, (err, st, body) => {
            if (err) { fail(err); return; }
            let j = null; try { j = JSON.parse(body); } catch (e) { /* none */ }
            if (st === 200 && j && j.instrumental) { got(null, true); return; }
            if (st === 200 && j) take([j], title, artist);
            if (best.x && best.x.syncedLyrics) { got(best.x); return; }
            const next = (n) => {
                // a timed match ends it; otherwise every search is tried, and the best untimed one is taken at the end
                if (best.x && best.x.syncedLyrics) { got(best.x); return; }
                if (n >= tries.length) { got(best.x, false); return; }
                this._get('/api/search?' + tries[n], (err2, st2, body2) => {
                    if (err2) { if (best.x) got(best.x); else fail(err2); return; }
                    let list = []; try { list = JSON.parse(body2) || []; } catch (e) { /* none */ }
                    if (n === 3 && dash) take(list, dash[2], dash[1]); else take(list, title, artist);
                    next(n + 1);
                });
            };
            next(0);
        });
    }
    _trim() {
        try {
            const fsList = fs.readdirSync(this.dir).map((f) => ({ f, t: fs.statSync(path.join(this.dir, f)).mtimeMs || 0 }));
            if (fsList.length <= KEEP) return;
            fsList.sort((a, b) => a.t - b.t).slice(0, fsList.length - KEEP).forEach((x) => { try { fs.unlinkSync(path.join(this.dir, x.f)); } catch (e) { /* gone */ } });
        } catch (e) { /* no folder */ }
    }
    /** { line, next, prev, state } at `secs` into the song (null secs: no position known). */
    at(secs) {
        if (this.state === 'plain' && this.lines && this.lines.length) {
            // untimed: the lines spread evenly from 8 % to 92 % of the song (no length or position: the first ones)
            const L = this.lines, len = this.secs;
            const i = len > 0 && secs !== null && secs !== undefined ? Math.max(0, Math.min(L.length - 1, Math.floor((secs / len - 0.08) / 0.84 * L.length))) : 0;
            return { line: L[i], next: L[i + 1] || '', prev: L[i - 1] || '', state: 'plain' };
        }
        if (this.state !== 'synced' || !this.lines || secs === null || secs === undefined) return { line: '', next: '', prev: '', state: this.state };
        const t = secs + LEAD, L = this.lines;
        let i = -1;
        for (let k = 0; k < L.length; k++) { if (L[k].t <= t) i = k; else break; }
        const at = (k) => (k >= 0 && k < L.length ? L[k].text : '');
        // before the first line: the first one, coming up
        if (i < 0) return { line: '', next: at(0), prev: '', state: 'synced' };
        return { line: at(i), next: at(i + 1), prev: at(i - 1), state: 'synced' };
    }
}

module.exports = { Lyrics, parseLrc, plainLines, fold, bare, fit, artists };
