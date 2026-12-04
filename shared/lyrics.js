'use strict';
/**
 * Lyrics for the song playing (the Lyric HUD): timed ("synced", LRC) lyrics looked up by title, artist and length in
 * LRCLIB (lrclib.net, a free community database), through the internet the Store gives the app (mgu-uplink: names
 * resolved through its lease's DNS servers, as relay.js). Each song's answer is kept in <data>/lyrics/ (a song without
 * lyrics too, for a day), so a song heard again needs no lookup. Never throws.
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

const HOST = 'lrclib.net';
const UA = 'custom-clusters/1.0 (https://github.com/abbas03aa-dev/mgu-custom-clusters)';
const MISS_MS = 24 * 3600 * 1000;      // a song without lyrics is looked up again after this
const KEEP = 400;                      // songs kept
const LEAD = 0.25;                     // a line shows this much before its time (the car's position lags a little)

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
function norm(s) { return fold(s).toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim(); }
/** The artists of a "A, B & C feat. D" string, each normalised. */
function artists(s) { return String(s || '').split(/\s*(?:,|&|\+|\/|;|\bx\b|\band\b|\bfeat\.?|\bft\.?|\bfeaturing\b|\bwith\b)\s*/i).map(norm).filter(Boolean); }
/**
 * How well a search result fits the song playing, -1 when it is another song: its title must be the song's (bare,
 * loosely compared), one of its artists one of the song's, and its length within 4 s of the song's when both are known.
 */
function fit(x, title, artist, secs) {
    if (!x || !x.syncedLyrics) return -1;
    const t1 = norm(bare(title)), t2 = norm(bare(x.trackName || x.name || ''));
    if (!t1 || !t2 || (t1 !== t2 && t1.indexOf(t2) !== 0 && t2.indexOf(t1) !== 0)) return -1;
    const mine = artists(artist), theirs = artists(x.artistName || '');
    const shared = mine.filter((a) => theirs.some((b) => a === b || a.indexOf(b) === 0 || b.indexOf(a) === 0)).length;
    if (mine.length && theirs.length && !shared) return -1;
    // the very title (not a remix, live or other version of it) counts most
    let score = 10 + shared * 5 + (t1 === t2 ? 5 : 0) + (norm(title) === norm(x.trackName || x.name || '') ? 8 : 0);
    if (secs > 0 && x.duration) { const d = Math.abs(x.duration - secs); if (d > 4) return -1; score += 10 - d * 2; }
    return score;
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
        // v2: answers kept by 1.10.2 and before may be another song's (looked up without the song's length)
        const key = 'v2|' + fold(title).toLowerCase() + '|' + fold(artist).toLowerCase() + '|' + (secs > 0 ? Math.round(secs / 5) : 0);
        if (!title) { this.key = ''; this.lines = null; this.state = 'none'; return; }
        if (key === this.key) return;
        if (key === this.failKey && Date.now() - this.failAt < 30000) return;     // offline: try again in 30 s
        this.key = key; this.lines = null; this.plain = false; this.state = 'looking';
        // kept from before?
        try {
            const j = JSON.parse(fs.readFileSync(this._file(key), 'utf8'));
            if (j.synced) { this.lines = parseLrc(j.synced); this.state = 'synced'; return; }
            if (j.miss && Date.now() - j.at < MISS_MS) { this.state = j.instrumental ? 'instrumental' : 'missing'; return; }
        } catch (e) { /* not yet */ }
        const want = key, q = (o) => Object.keys(o).filter((k) => o[k]).map((k) => k + '=' + encodeURIComponent(o[k])).join('&');
        const keep = (j) => {
            try { fs.writeFileSync(this._file(want), JSON.stringify(j)); } catch (e) { /* read-only */ }
            this._trim();
        };
        const got = (synced, instrumental) => {
            if (this.key !== want) return;
            if (synced) { this.lines = parseLrc(synced); this.state = this.lines.length ? 'synced' : 'missing'; keep({ synced, at: Date.now() }); }
            else { this.state = instrumental ? 'instrumental' : 'missing'; keep({ miss: true, instrumental: !!instrumental, at: Date.now() }); }
            this.log.info('lyrics: "' + fold(title) + '" by ' + fold(artist) + ': ' + this.state);
        };
        const fail = (e) => { if (this.key !== want) return; this.state = 'offline'; this.key = ''; this.failKey = want; this.failAt = Date.now(); this.log.info('lyrics: lookup failed (' + (e && (e.code || e.message)) + ')'); };
        const exact = '/api/get?' + q({ track_name: title, artist_name: artist, duration: secs > 0 ? Math.round(secs) : '' });
        this._get(exact, (err, st, body) => {
            if (err) { fail(err); return; }
            let j = null; try { j = JSON.parse(body); } catch (e) { /* none */ }
            if (st === 200 && j && (j.syncedLyrics || j.instrumental) && (j.instrumental || fit(j, title, artist, secs) >= 0)) { got(j.syncedLyrics, j.instrumental); return; }
            // not found as it is: search with the bare title and the first artist, then the title alone; only a result
            // that is this song (fit: its title, one of its artists, its length) counts, the best fit first
            const first = (String(artist || '').split(/\s*(?:,|&|;|\bfeat\.?|\bft\.?|\bfeaturing\b|\bwith\b)\s*/i)[0] || '').trim();
            const tries = [q({ track_name: bare(title), artist_name: first }), q({ q: bare(title) + ' ' + first })];
            const next = (n) => {
                if (n >= tries.length) { got(null, false); return; }
                this._get('/api/search?' + tries[n], (err2, st2, body2) => {
                    if (err2) { fail(err2); return; }
                    let list = []; try { list = JSON.parse(body2) || []; } catch (e) { /* none */ }
                    const ok = (Array.isArray(list) ? list : []).map((x, i) => ({ x, s: fit(x, title, artist, secs) - i * 0.01 })).filter((r) => r.s >= 0);
                    ok.sort((a, b) => b.s - a.s);
                    if (ok.length) { this.log.info('lyrics: matched "' + fold(ok[0].x.trackName) + '" by ' + fold(ok[0].x.artistName) + ' (' + ok[0].x.duration + ' s)'); got(ok[0].x.syncedLyrics, false); return; }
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

module.exports = { Lyrics, parseLrc, fold, bare, fit, artists };
