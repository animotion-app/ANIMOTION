'use strict';
/**
 * Phone relay (Custom Clusters): pictures and clips from the phone reach the car through a message relay on the
 * internet, end to end encrypted, so the phone needs no way into the car (the Store's uplink firewall lets
 * nothing in but its own phone page, Dec 4 2026) and can be on any network. The car needs the internet (the app's
 * "mguInternet", through mgu-uplink).
 *
 *   - The car keeps a channel (topic: "cc" and 24 random hex) and a 256-bit key in <data>/relay.json, and shows them as a
 *     QR code: PAGE_URL#1.<topic>.<key, base64url>[.<target>] (target: hud or screen, which sizes and choices the page offers;
 *     none: the cluster). The key stays in the URL's fragment, which a browser never sends.
 *   - The phone page (docs/phone/index.html, on GitHub Pages) sends each upload as one or more ntfy attachments, each
 *     iv (12) | AES-256-GCM(key, plaintext, additional data AAD) with its 16-byte tag at the end, plaintext = u32 LE header
 *     length | header JSON { v: 1, id, kind: 'pic' | 'clip' | 'photo' | 'clear', part, parts, total, z, frames, what } | bytes. The parts'
 *     bytes, in order, are the upload (deflated when z is 1).
 *   - The car follows the channel (a kept-open JSON stream, opened again when it drops, from the last message it read),
 *     downloads each attachment, checks and decrypts it, and once an upload is whole hands it on. It answers on the same
 *     channel with text messages: base64(iv | AES-256-GCM(key, JSON { t: 'got' | 'done', id, part, ok, msg })), which
 *     it ignores itself (no attachment).
 *
 * The relay sees only the channel's name and encrypted bytes. Never throws.
 *
 * Which relay (1.9.100, Dec 17 2026; the owner: "the log for animotion app is still broken"): ANIMOTION's own
 * (server/relay, a Cloudflare worker speaking the part of ntfy's API used here) unless MGU_RELAY_KIND=ntfy. The public
 * ntfy.sh took nothing from his phone on mobile data (its limits go by address, and a mobile network's address is shared
 * by many phones), while the Arcade's own Cloudflare worker worked from the same phone. On ANIMOTION's relay the car
 * follows the channel over a kept-open WebSocket (/<topic>/ws: the channel sleeps between messages and the car's ping is
 * answered without waking it, so waiting costs nothing), and its QR link says "2" so the phone page uses that relay; a
 * "1" link (ntfy.sh) is an older car's.
 */
const fs = require('fs');
const path = require('path');
const https = require('https');
const crypto = require('crypto');
const zlib = require('zlib');
const dns = require('dns');

const HOST = 'animotion-relay.abbas-03-aa.workers.dev';   // ANIMOTION's own relay (server/relay)
const NTFY = 'ntfy.sh';
const WS_PING_MS = 30000;                // the car's ping on its kept-open line (answered by the relay without waking it)
const WS_QUIET_MS = 75000;               // nothing back for this long: the line is dead, open it again
const PAGE_URL = 'https://animotion-app.github.io/ANIMOTION/phone/';   // docs/phone/index.html, on GitHub Pages
const AAD = Buffer.from('cc-relay/1');
const MAX_PART = 16 * 1024 * 1024;       // an attachment (ntfy.sh takes 15 MB)
const MAX_UPLOAD = 64 * 1024 * 1024;     // an upload once inflated
const CATALOG = '/etc/oap/someip/someip-interfaces.json';   // the head unit's signal list ("catalog": the phone page's developer button)
const CATALOG_NAME = 'catalog.bin';
const RETRY_MS = [2000, 5000, 15000, 30000, 60000];
const LEASES = (dataDir) => [path.join(dataDir || '.', 'uplink.json'), '/run/mgu-uplink/lease.json'];

/** A client's WebSocket frame (masked, as a client's must be): op 1 text, 8 close, 10 pong. */
function wsFrame(op, payload) {
    const n = payload.length, mask = crypto.randomBytes(4);
    const head = n < 126 ? 2 : n < 65536 ? 4 : 10, b = Buffer.alloc(head + 4 + n);
    b[0] = 0x80 | op;
    if (n < 126) b[1] = 0x80 | n;
    else if (n < 65536) { b[1] = 0x80 | 126; b.writeUInt16BE(n, 2); }
    else { b[1] = 0x80 | 127; b.writeUInt32BE(0, 2); b.writeUInt32BE(n, 6); }
    mask.copy(b, head);
    for (let i = 0; i < n; i++) b[head + 4 + i] = payload[i] ^ mask[i & 3];
    return b;
}
const b64u = (b) => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

class Relay {
    /**
     * opts: dataDir, log, take(kind, buf, header) -> Promise of null (kept) or a reason (refused) (a clip: a file's path in
     * place of buf, the take's to move or remove); host (tests: 'host:port'
     * over plain http, with opts.insecure), pageUrl.
     */
    constructor(opts) {
        this.o = opts; this.log = opts.log;
        this.file = path.join(opts.dataDir || '.', 'relay.json');
        this.host = opts.host || (opts.kind === 'ntfy' ? NTFY : HOST);
        this.ntfy = opts.kind ? opts.kind === 'ntfy' : this.host === NTFY;
        this.pageUrl = opts.pageUrl || PAGE_URL;
        this.state = 'off'; this.why = '';
        this.uploads = new Map();       // id -> { parts: [], have, header, at }
        this.req = null; this.timer = null; this.tries = 0; this.stopped = true;
        this._load();
    }
    _load() {
        let j = null;
        try { j = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch (e) { /* new */ }
        if (j && /^cc[0-9a-f]{24}$/.test(j.topic) && typeof j.key === 'string' && Buffer.from(j.key, 'base64').length === 32) {
            this.topic = j.topic; this.key = Buffer.from(j.key, 'base64'); this.since = j.since || '';
        } else this._new();
    }
    /** The app's log, the one before it first (kit: <dataDir>/<id>.log, rolled over to .log.1): what the phone's "Download the
     *  app's log" gets, from any of the car's codes (cluster, HUD, centre screen). */
    static appLog(dataDir, id) { return [path.join(dataDir || '.', id + '.log.1'), path.join(dataDir || '.', id + '.log')]; }
    _new() {
        this.topic = 'cc' + crypto.randomBytes(12).toString('hex');
        this.key = crypto.randomBytes(32);
        this.since = '';
        this._save();
    }
    _save() {
        try { fs.writeFileSync(this.file, JSON.stringify({ topic: this.topic, key: this.key.toString('base64'), since: this.since || '' })); } catch (e) { /* read-only */ }
    }
    /** The address the QR code carries. */
    url() { return this.pageUrl + '#' + (this.ntfy ? '1' : '2') + '.' + this.topic + '.' + b64u(this.key) + (this.o.target && this.o.target !== 'cluster' ? '.' + this.o.target : ''); }
    /** A new channel and key (the old QR code stops working). */
    renew() { this._new(); this._reconnect(0); }
    start() { if (!this.stopped) return; this.stopped = false; this._connect(); }
    _dropWs() {
        const ws = this.ws; this.ws = null;
        if (ws && ws.open) { ws.open = false; try { ws.sock.write(wsFrame(8, Buffer.from([3, 232]))); ws.sock.end(); } catch (e) { /* gone */ } }
    }
    stop() {
        this.stopped = true;
        this._dropWs();
        clearTimeout(this.timer); this.timer = null;
        clearInterval(this.watch); this.watch = null;
        if (this.req) { try { this.req.abort(); } catch (e) { /* gone */ } this.req = null; }
        this.state = 'off';
    }
    /** For the status line. */
    info() {
        return this.state === 'on' ? 'phone link ready' : this.state === 'offline' ? 'phone link: the car is offline (Store, Settings, Wi-Fi)' :
            this.state === 'connecting' ? 'phone link connecting' : this.state === 'error' ? 'phone link: ' + this.why : 'phone link off';
    }

    /* ---- the network, through the uplink: its lease's DNS servers (the unit's resolver doesn't reach the internet) ---- */
    _lease() {
        for (const f of LEASES(this.o.dataDir)) {
            try { const j = JSON.parse(fs.readFileSync(f, 'utf8')); if (j && j.ip) return j; } catch (e) { /* next */ }
        }
        return null;
    }
    _lookup() {
        if (this.o.insecure) return undefined;
        const lease = this._lease();
        const servers = lease && Array.isArray(lease.dns) ? lease.dns.filter((s) => typeof s === 'string' && s) : [];
        if (!servers.length || !dns.Resolver) return undefined;      // the system's (on a desktop)
        const r = new dns.Resolver();
        try { r.setServers(servers); } catch (e) { return undefined; }
        return (host, opts, cb) => {
            if (typeof opts === 'function') { cb = opts; opts = {}; }
            r.resolve4(host, (err, a) => {
                if (err || !a || !a.length) { cb(err || new Error('no address for ' + host)); return; }
                if (opts && opts.all) cb(null, a.map((x) => ({ address: x, family: 4 })));
                else cb(null, a[0], 4);
            });
        };
    }
    /** An HTTPS request (plain http to a test host). body: a Buffer or string; cb(err, status, body Buffer) unless stream. */
    _request(method, p, headers, body, onData, cb, lenient) {
        const mod = this.o.insecure ? require('http') : https;
        const [h, port] = this.host.split(':');
        const o = { method, host: h, port: port ? +port : undefined, path: p, headers: Object.assign({ 'User-Agent': 'custom-clusters' }, headers || {}), lookup: this._lookup(), timeout: 30000 };
        if (lenient) o.rejectUnauthorized = false;
        let req;
        try {
            req = mod.request(o, (res) => {
                const chunks = []; let n = 0;
                res.on('data', (c) => {
                    if (onData) { onData(c); return; }
                    n += c.length; if (n > MAX_PART + 1024) { req.abort(); return; }
                    chunks.push(c);
                });
                res.on('end', () => cb(null, res.statusCode, Buffer.concat(chunks)));
                res.on('error', (e) => cb(e));
            });
        } catch (e) { cb(e); return null; }
        req.on('error', (e) => {
            // a car whose clock is off: the relay's certificate checked out but for its dates; the uploads are checked end to end
            if (!lenient && /CERT_NOT_YET_VALID|CERT_HAS_EXPIRED/.test(e.code || '')) { this.log.info('relay: certificate dates off (car clock?), going on'); this._request(method, p, headers, body, onData, cb, true); return; }
            cb(e);
        });
        req.on('timeout', () => { if (!onData) req.abort(); });
        if (body) req.write(body);
        req.end();
        return req;
    }

    /* ---- following the channel ---- */
    _connect() {
        if (this.stopped) return;
        if (!this.o.insecure && !this._lease()) { this.state = 'offline'; this._reconnect(10000); return; }
        this.state = 'connecting';
        if (!this.ntfy) { this._connectWs(false); return; }
        const since = this.since || '12h';
        let buf = '';
        // ntfy sends a keepalive every 45 s: nothing for 2 minutes is a dead connection
        let last = Date.now();
        clearInterval(this.watch);
        this.watch = setInterval(() => { if (Date.now() - last > 120000) { this.log.info('relay: the channel went quiet, opening it again'); this._reconnect(0); } }, 15000);
        this.req = this._request('GET', '/' + this.topic + '/json?since=' + encodeURIComponent(since), null, null, (c) => {
            last = Date.now();
            if (this.state !== 'on') { this.state = 'on'; this.tries = 0; this.log.info('relay: following the phone channel'); }
            buf += c.toString('utf8');
            let i;
            while ((i = buf.indexOf('\n')) >= 0) {
                const line = buf.slice(0, i); buf = buf.slice(i + 1);
                if (line.trim()) { try { this._message(JSON.parse(line)); } catch (e) { this.log.warn('relay: ' + e); } }
            }
        }, (err, status) => {
            this.req = null;
            if (this.stopped) return;
            if (err) { this.state = 'error'; this.why = err.code || err.message; }
            else if (status !== 200) { this.state = 'error'; this.why = 'relay answered ' + status; }
            this._reconnect();
        });
    }
    /** ANIMOTION's relay: the channel over a kept-open WebSocket (Node 8 has no WebSocket client: the few parts needed). */
    _connectWs(lenient) {
        const mod = this.o.insecure ? require('http') : https;
        const [h, port] = this.host.split(':'), key = crypto.randomBytes(16).toString('base64');
        const o = { host: h, port: port ? +port : undefined, path: '/' + this.topic + '/ws?since=' + encodeURIComponent(this.since || '12h'), lookup: this._lookup(), timeout: 20000,
            headers: { 'User-Agent': 'animotion', Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Key': key, 'Sec-WebSocket-Version': '13' } };
        if (lenient) o.rejectUnauthorized = false;
        let req, done = false;
        const failed = (why) => {
            if (done) return; done = true; if (this.req === req) this.req = null;
            if (this.stopped) return;
            this.state = 'error'; this.why = why; this._reconnect();
        };
        try { req = mod.request(o); } catch (e) { failed(e.message); return; }
        this.req = req;
        req.on('response', (res) => { res.resume(); failed('relay answered ' + res.statusCode); });
        req.on('error', (e) => {
            if (!lenient && !done && /CERT_NOT_YET_VALID|CERT_HAS_EXPIRED/.test(e.code || '')) { done = true; this.log.info('relay: certificate dates off (car clock?), going on'); this._connectWs(true); return; }
            failed(e.code || e.message);
        });
        req.on('timeout', () => { try { req.abort(); } catch (e) { /* gone */ } failed('timed out'); });
        req.on('upgrade', (res, sock, head) => {
            const want = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
            if (res.headers['sec-websocket-accept'] !== want) { try { sock.destroy(); } catch (e) { /* gone */ } failed('a bad handshake'); return; }
            if (this.stopped) { done = true; try { sock.destroy(); } catch (e) { /* gone */ } return; }
            done = true; this.req = null;
            try { sock.setNoDelay(true); sock.setTimeout(0); sock.setKeepAlive(true, 20000); } catch (e) { /* fine */ }
            const ws = this.ws = { sock, open: true };
            this.state = 'on'; this.tries = 0;
            this.log.info('relay: following the phone channel (ANIMOTION relay)');
            let buf = head && head.length ? Buffer.from(head) : Buffer.alloc(0), frag = null, quiet = null;
            const send = (op, payload) => { try { sock.write(wsFrame(op, payload)); } catch (e) { /* gone */ } };
            const alive = () => { clearTimeout(quiet); quiet = setTimeout(() => { this.log.info('relay: the channel went quiet, opening it again'); try { sock.destroy(); } catch (e) { /* gone */ } }, WS_QUIET_MS); };
            const ping = setInterval(() => { if (ws.open) send(1, Buffer.from('{"ping":1}')); }, WS_PING_MS);
            const read = () => {
                for (;;) {
                    if (buf.length < 2) return;
                    const fin = buf[0] & 0x80, op = buf[0] & 15, masked = buf[1] & 0x80;
                    let n = buf[1] & 127, off = 2;
                    if (n === 126) { if (buf.length < 4) return; n = buf.readUInt16BE(2); off = 4; }
                    else if (n === 127) { if (buf.length < 10) return; n = buf.readUInt32BE(2) * 4294967296 + buf.readUInt32BE(6); off = 10; }
                    if (n > 4e6) { try { sock.destroy(); } catch (e) { /* gone */ } return; }
                    const mk = masked ? buf.slice(off, off + 4) : null; if (masked) off += 4;
                    if (buf.length < off + n) return;
                    let p = buf.slice(off, off + n);
                    if (mk) { p = Buffer.from(p); for (let i = 0; i < n; i++) p[i] ^= mk[i & 3]; }
                    buf = buf.slice(off + n);
                    if (op === 8) { send(8, p.slice(0, 2)); try { sock.end(); } catch (e) { /* gone */ } return; }
                    if (op === 9) { send(10, p); continue; }
                    if (op === 1 || op === 0) {
                        frag = frag ? Buffer.concat([frag, p]) : (fin ? p : Buffer.from(p));
                        if (fin) { const t = frag.toString('utf8'); frag = null; try { this._message(JSON.parse(t)); } catch (e) { /* not ours */ } }
                    }
                }
            };
            const gone = () => {
                if (!ws.open) return;
                ws.open = false; clearTimeout(quiet); clearInterval(ping);
                if (this.ws === ws) this.ws = null;
                if (this.stopped) return;
                this.state = 'error'; this.why = 'the line closed'; this._reconnect();
            };
            alive();
            sock.on('data', (d) => { alive(); buf = buf.length ? Buffer.concat([buf, d]) : d; read(); });
            sock.on('close', gone); sock.on('end', gone); sock.on('error', gone);
            read();
        });
        req.end();
    }
    _reconnect(ms) {
        clearTimeout(this.timer);
        clearInterval(this.watch); this.watch = null;
        this._dropWs();
        if (this.req) { try { this.req.abort(); } catch (e) { /* gone */ } this.req = null; }
        if (this.stopped) return;
        const wait = ms !== undefined ? ms : RETRY_MS[Math.min(this.tries++, RETRY_MS.length - 1)];
        this.timer = setTimeout(() => { this.timer = null; this._connect(); }, wait);
    }
    _message(m) {
        if (!m || m.event !== 'message') return;
        if (m.id) { this.since = m.id; this._saveSoon(); }
        if (!m.attachment || !m.attachment.url) return;            // our own answers, and anything else
        if (m.attachment.name === CATALOG_NAME) return;             // our own signal list, for the phone
        if (m.attachment.size > MAX_PART) return;
        const u = (() => { try { const x = new (require('url').URL)(m.attachment.url); return x.host === this.host || this.o.insecure ? x.pathname + x.search : null; } catch (e) { return null; } })();
        if (!u) return;
        this._request('GET', u, null, null, null, (err, status, body) => {
            if (err || status !== 200) { this.log.warn('relay: attachment ' + (err ? err.code || err.message : status)); return; }
            this._part(body);
        });
    }
    _saveSoon() { if (this.saveT) return; this.saveT = setTimeout(() => { this.saveT = null; this._save(); }, 2000); }

    /* ---- uploads ---- */
    _open(blob) {
        if (blob.length < 12 + 16 + 4) return null;
        try {
            const d = crypto.createDecipheriv('aes-256-gcm', this.key, blob.slice(0, 12));
            d.setAAD(AAD);
            d.setAuthTag(blob.slice(blob.length - 16));
            return Buffer.concat([d.update(blob.slice(12, blob.length - 16)), d.final()]);
        } catch (e) { return null; }
    }
    _seal(obj) {
        const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', this.key, iv);
        c.setAAD(AAD);
        const body = Buffer.concat([c.update(Buffer.from(JSON.stringify(obj))), c.final(), c.getAuthTag()]);
        return Buffer.concat([iv, body]).toString('base64');
    }
    _answer(obj) {
        this._request('POST', '/' + this.topic, { 'Content-Type': 'text/plain' }, this._seal(obj), null, (err, status) => {
            if (err || status !== 200) this.log.warn('relay: answer not sent (' + (err ? err.code || err.message : status) + ')');
        });
    }
    /**
     * The phone page's "signal list" button: the head unit's catalog, deflated and sealed with the key, put on the channel as
     * an attachment (catalog.bin) for the phone to download, then the answer. Works in any gear.
     */
    _catalog(id, code, which) {
        const no = (msg) => { this.log.warn('relay: catalog: ' + msg); this._answer({ t: 'done', id, ok: false, msg }); };
        // no admin code any more (the owner, Dec 16 2026: "remove the admin code from the developer file for animotion"): the
        // phone that scanned this car's QR code holds the channel's key, and only it can ask; a code it still sends is ignored
        void code;
        // which file: the signal list (default), or one the app offers by name (opts.files: { probe: path }, Track)
        const files = this.o.files || {};
        const file = which && which !== 'catalog' ? files[which] : (process.env.MGU_SOMEIP_CATALOG || CATALOG);
        if (!file) { no('This app has no "' + String(which).slice(0, 20) + '" to send'); return; }
        // a list of files (the app's log and the one before it): what there is of them, oldest first
        const read = Array.isArray(file) ? (cb) => {
            const parts = file.map((f) => { try { return fs.readFileSync(f); } catch (e) { return null; } }).filter(Boolean);
            if (parts.length) cb(null, Buffer.concat(parts)); else cb(new Error('none yet'));
        } : (cb) => fs.readFile(file, cb);
        read((err, raw) => {
            if (err) { no(which && which !== 'catalog' ? 'Nothing recorded yet (' + (err.code || err.message) + ')' : 'The car would not let the app read its signal list (' + (err.code || err.message) + ')'); return; }
            zlib.deflate(raw, { level: 9 }, (e2, z) => {
                if (e2) { no('Could not pack the signal list'); return; }
                const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', this.key, iv);
                c.setAAD(AAD);
                const blob = Buffer.concat([iv, c.update(z), c.final(), c.getAuthTag()]);
                if (blob.length > MAX_PART - 1024 * 1024) { no('The signal list is too big for the relay (' + Math.round(blob.length / 1048576) + ' MB packed)'); return; }
                this.log.info('relay: catalog: sending ' + raw.length + ' bytes (' + blob.length + ' packed)');
                this._request('PUT', '/' + this.topic + '?filename=' + CATALOG_NAME, { 'Content-Type': 'application/octet-stream', 'Content-Length': blob.length }, blob, null, (e3, status) => {
                    if (e3 || status !== 200) { no('The relay did not take the signal list (' + (e3 ? e3.code || e3.message : status) + ')'); return; }
                    this._answer({ t: 'done', id, ok: true, msg: '', file: CATALOG_NAME, size: raw.length });
                });
            });
        });
    }
    _part(blob) {
        const p = this._open(blob);
        if (!p) { this.log.warn('relay: a message that does not open with our key (an old QR code?): ignored'); return; }
        const hl = p.readUInt32LE(0);
        let h;
        try { h = JSON.parse(p.slice(4, 4 + hl).toString('utf8')); } catch (e) { return; }
        if (!h || h.v !== 1 || typeof h.id !== 'string' || !(h.parts >= 1 && h.parts <= 16) || !(h.part >= 0 && h.part < h.parts)) return;
        const now = Date.now();
        this.uploads.forEach((u, k) => { if (now - u.at > 15 * 60000) this.uploads.delete(k); });
        let u = this.uploads.get(h.id);
        if (!u) { u = { parts: new Array(h.parts), have: 0, header: h, at: now }; this.uploads.set(h.id, u); }
        if (!u.parts[h.part]) { u.parts[h.part] = p.slice(4 + hl); u.have++; }
        this._answer({ t: 'got', id: h.id, part: h.part, parts: h.parts });
        if (u.have < h.parts) return;
        this.uploads.delete(h.id);
        let data = Buffer.concat(u.parts);
        if (h.kind === 'catalog') { this._catalog(h.id, h.code, h.file); return; }
        const finish = (buf) => {
            Promise.resolve().then(() => this.o.take(h.kind, buf, h)).then((why) => {
                this.log.info('relay: ' + h.kind + (Buffer.isBuffer(buf) ? ' of ' + buf.length + ' bytes ' : ' ') + (why ? 'refused: ' + why : 'kept'));
                this._answer({ t: 'done', id: h.id, ok: !why, msg: why || '' });
            }).catch((e) => { this.log.warn('relay: ' + e); this._answer({ t: 'done', id: h.id, ok: false, msg: 'The car could not keep it' }); });
        };
        if (h.kind === 'clip') {
            // a clip (up to 41 MB) goes straight to a file, inflated as it is written, never whole in memory
            const tmp = path.join(this.o.dataDir || '.', 'relay_clip.tmp');
            let out;
            try { out = fs.createWriteStream(tmp); } catch (e) { this._answer({ t: 'done', id: h.id, ok: false, msg: 'The car could not keep it' }); return; }
            let n = 0, bad = false;
            const src = h.z ? zlib.createInflate() : new (require('stream').PassThrough)();
            src.on('data', (c) => { n += c.length; if (n > MAX_UPLOAD && !bad) { bad = true; src.destroy && src.destroy(); out.destroy(); } });
            src.on('error', () => { bad = true; out.destroy(); });
            out.on('close', () => {
                if (bad) { try { fs.unlinkSync(tmp); } catch (e) { /* gone */ } this._answer({ t: 'done', id: h.id, ok: false, msg: 'Broken upload' }); return; }
                finish(tmp);
            });
            src.pipe(out);
            src.end(data); data = null;
            return;
        }
        if (!h.z) { finish(data); return; }
        zlib.inflate(data, { maxOutputLength: MAX_UPLOAD }, (err, out) => {
            data = null;
            if (err) { this._answer({ t: 'done', id: h.id, ok: false, msg: 'Broken upload' }); return; }
            finish(out);
        });
    }
}

module.exports = { Relay, PAGE_URL, AAD };
