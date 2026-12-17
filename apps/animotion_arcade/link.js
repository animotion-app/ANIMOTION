'use strict';
/**
 * link.js - ANIMOTION Arcade's line to its game room (server/arcade: a Cloudflare Worker, a Durable Object per room).
 *
 *   const link = new Link({ dataDir, log, host, insecure, on(event) })
 *   link.start(); link.stop()
 *   link.send(msg) / link.send([msgs])   to the phones: { to: 0 | 1..4, keep?, t, ... } (sent in small batches)
 *   link.join                            the address the QR code shows (null until the room is open)
 *   link.state                           'off' | 'offline' | 'opening' | 'on' | 'error'
 *
 * The room is kept in <data>/room.json, so the QR code phones scanned before still works after a restart. Events
 * (room.js): hello, join, leave, name, in, and whatever a phone sends (stroke, guess, start ...), each with p.
 * Names are looked up through the Store's uplink (its lease's DNS servers), as relay.js does. Never throws.
 *
 * 0.10.7: one kept-open WebSocket to the room (/cws) carries the events in and the messages out, so a message goes as
 * soon as it's made, not as a request that waits for the last one's answer (the owner's car: a phone's round trip
 * 130-220 ms, at times 0.5-1.5 s, with the game's sound at 6 requests a second). Node 8 has no WebSocket client: the
 * few parts needed are below (wsFrame, the reader in _followWs). A room server without /cws, or a socket that fails
 * twice before it opens, and the link goes back to the stream and requests (_follow, _flush) for the rest of the run.
 * Plain Node 8 (the car's 8.16.2).
 */
const fs = require('fs');
const path = require('path');
const https = require('https');
const http = require('http');
const dns = require('dns');
const crypto = require('crypto');

const RETRY_MS = [1000, 2000, 5000, 10000, 20000];
const QUIET_MS = 40000;          // the room sends a keepalive every 15 s: nothing for 40 s is a dead line
const WS_QUIET_MS = 30000;       // on the WebSocket the car asks for one every WS_PING_MS: nothing for 30 s, a dead line
const WS_PING_MS = 10000;        // (0.10.10: the room's own timer didn't reach the car on the WebSocket: "the room said
                                 // nothing for 40 s" a minute after each open, then a 30-40 s wait for it to come back)
const BATCH_MS = 25;             // messages to the phones go out together, this often at most
const WS_BACKLOG = 96 * 1024;    // bytes waiting on the WebSocket: past this, game sound waiting to go is dropped (a
                                 // stalled line: the phone plays on from what it has and catches up)

/** A client's WebSocket frame (masked, as a client's must be): op 1 text, 8 close, 10 pong. */
function wsFrame(op, payload) {
    const n = payload.length, mask = crypto.randomBytes(4);
    const head = n < 126 ? 2 : n < 65536 ? 4 : 10, b = Buffer.allocUnsafe(head + 4 + n);
    b[0] = 0x80 | op;
    if (n < 126) b[1] = 0x80 | n;
    else if (n < 65536) { b[1] = 0x80 | 126; b.writeUInt16BE(n, 2); }
    else { b[1] = 0x80 | 127; b.writeUInt32BE(0, 2); b.writeUInt32BE(n, 6); }
    mask.copy(b, head);
    for (let i = 0; i < n; i++) b[head + 4 + i] = payload[i] ^ mask[i & 3];
    return b;
}

class Link {
    constructor(o) {
        this.o = o; this.log = o.log;
        this.host = o.host; this.insecure = !!o.insecure;
        this.file = path.join(o.dataDir || '.', 'room.json');
        this.room = null; this.key = null; this.join = null;
        this.state = 'off'; this.why = '';
        this.stopped = true; this.req = null; this.timer = null; this.tries = 0; this.gen = 0;
        this.queue = []; this.sending = false; this.flushT = null;
        this.ws = null; this.wsFails = 0; this.noWs = !!o.noWs || !!process.env.ARCADE_NO_WS; this.wsT = null;
        this.agent = new (this.insecure ? http : https).Agent({ keepAlive: true, maxSockets: 2 });
        try { const j = JSON.parse(fs.readFileSync(this.file, 'utf8')); if (j && j.host === this.host) { this.room = j.room; this.key = j.key; } } catch (e) { /* none yet */ }
    }

    status() {
        return this.state === 'on' ? 'online' : this.state === 'offline' ? 'the car is offline' : this.state === 'opening' ? 'connecting' : this.state === 'error' ? this.why : 'off';
    }

    start() { if (!this.stopped) return; this.stopped = false; this._open(); }
    stop() {
        this.stopped = true;
        clearTimeout(this.timer); this.timer = null;
        if (this.req) { try { this.req.abort(); } catch (e) { /* gone */ } this.req = null; }
        this._wsClose();
        this.state = 'off';
    }

    /** A new room (new QR code): every phone has to scan again. */
    newRoom() { this.room = null; this.key = null; this.join = null; try { fs.unlinkSync(this.file); } catch (e) { /* none */ } if (!this.stopped) { this.stop(); this.start(); } }

    /** true while messages go on the kept-open WebSocket (retro.js sends the game's sound in smaller pieces then) */
    fast() { return !!(this.ws && this.ws.open); }

    send(m, now) {
        if (Array.isArray(m)) m.forEach((x) => this.queue.push(x)); else this.queue.push(m);
        if (this.queue.length > 200) this.queue.splice(0, this.queue.length - 200);
        if (this.fast()) { if (!this.wsT) this.wsT = setImmediate(() => { this.wsT = null; this._wsFlush(); }); return; }
        // now: straight away, without waiting to batch (the delay meter's answer, so it measures the line, not the batch)
        if (now && !this.sending) { clearTimeout(this.flushT); this.flushT = null; this._flush(); return; }
        if (!this.flushT && !this.sending) this.flushT = setTimeout(() => this._flush(), BATCH_MS);
    }
    drop(p) {
        if (this.fast()) { this._wsSend(JSON.stringify({ drop: p || 0 })); return; }
        if (this.room) this._req('POST', '/v1/rooms/' + this.room + '/drop?key=' + this.key, JSON.stringify({ p: p || 0 }), null, () => {}); }

    /* ---- the network ---- */
    _lease() {
        for (const f of [path.join(this.o.dataDir || '.', 'uplink.json'), '/run/mgu-uplink/lease.json']) {
            try { const j = JSON.parse(fs.readFileSync(f, 'utf8')); if (j && j.ip) return j; } catch (e) { /* next */ }
        }
        return null;
    }
    _lookup() {
        if (this.insecure) return undefined;
        const lease = this._lease();
        const servers = lease && Array.isArray(lease.dns) ? lease.dns.filter((s) => typeof s === 'string' && s) : [];
        if (!servers.length || !dns.Resolver) return undefined;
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
    /** cb(err, status, body) ; onData: a stream (cb only at its end). */
    _req(method, p, body, onData, cb, lenient) {
        const mod = this.insecure ? http : https;
        const hp = this.host.split(':');
        // opening the room: a fresh connection (0.10.10: one kept from a minute before can be dead on a phone's hotspot,
        // and the request then waited out its timeout before the room came back)
        const fresh = onData || p === '/v1/rooms';
        const o = { method, host: hp[0], port: hp[1] ? +hp[1] : undefined, path: p, agent: fresh ? undefined : this.agent, lookup: this._lookup(), timeout: onData ? QUIET_MS : p === '/v1/rooms' ? 8000 : 15000,
            headers: { 'User-Agent': 'animotion-arcade', 'Content-Type': 'application/json' } };
        if (lenient) o.rejectUnauthorized = false;
        let req, done = false;
        const fin = (e, s, b) => { if (done) return; done = true; cb(e, s, b); };
        try {
            req = mod.request(o, (res) => {
                const chunks = [];
                res.on('data', (c) => { if (onData) { onData(c, res.statusCode); return; } chunks.push(c); });
                res.on('end', () => fin(null, res.statusCode, Buffer.concat(chunks).toString('utf8')));
                res.on('error', (e) => fin(e));
                res.on('aborted', () => fin(new Error('closed')));
            });
        } catch (e) { fin(e); return null; }
        req.on('error', (e) => {
            // a car whose clock is off: the certificate checked out but for its dates (the room's messages are game moves)
            if (!lenient && /CERT_NOT_YET_VALID|CERT_HAS_EXPIRED/.test(e.code || '')) { done = true; this._req(method, p, body, onData, cb, true); return; }
            fin(e);
        });
        req.on('timeout', () => { try { req.abort(); } catch (e) { /* gone */ } fin(new Error('timed out')); });
        if (body) req.write(body);
        req.end();
        return req;
    }

    /* 0.10.37: each opening is a generation; a connection of an older one (left over when the line came back, or the
       room's stream after the kept-open connection replaced it) ends quietly. Before, its end counted as the room
       closing: the car opened again, the room let the newer connection replace the one that was working, whose end
       opened again... every 2 s for minutes on the owner's car (Dec 17, after his hotspot dropped for a few seconds). */
    _open() {
        if (this.stopped) return;
        const g = ++this.gen;
        if (this.req) { const r = this.req; this.req = null; try { r.abort(); } catch (e) { /* gone */ } }
        this._wsClose();
        if (!this.insecure && !this._lease()) { this.state = 'offline'; this._again(10000); return; }
        this.state = 'opening';
        const body = this.room ? JSON.stringify({ room: this.room, key: this.key }) : '{}';
        this._req('POST', '/v1/rooms', body, null, (err, st, b) => {
            if (this.stopped || g !== this.gen) return;
            let j = null;
            try { j = JSON.parse(b); } catch (e) { /* bad */ }
            if (err || st !== 200 || !j || !j.room) { this._fail(err ? err.message : 'room server answered ' + st); return; }
            if (j.room !== this.room) this.log.info('arcade: new room ' + j.room);
            this.room = j.room; this.key = j.key; this.join = j.join;
            try { fs.writeFileSync(this.file, JSON.stringify({ host: this.host, room: this.room, key: this.key })); } catch (e) { /* read-only */ }
            if (this.noWs) this._follow(g); else this._followWs(false, g);
        });
    }

    /* ---- the kept-open WebSocket (0.10.7) ---- */
    _lines(text) {
        let i;
        this.lineBuf = (this.lineBuf || '') + text;
        while ((i = this.lineBuf.indexOf('\n')) >= 0) {
            const line = this.lineBuf.slice(0, i); this.lineBuf = this.lineBuf.slice(i + 1);
            if (!line) continue;
            let m = null;
            try { m = JSON.parse(line); } catch (e) { continue; }
            if (m && m.t !== 'ka') { try { this.o.on(m); } catch (e) { this.log.error('arcade event: ' + (e && e.stack || e)); } }
        }
        if (this.lineBuf.length > 1e6) this.lineBuf = '';
    }
    _followWs(lenient, g) {
        const mod = this.insecure ? http : https, hp = this.host.split(':'), key = crypto.randomBytes(16).toString('base64');
        const o = { host: hp[0], port: hp[1] ? +hp[1] : undefined, path: '/v1/rooms/' + this.room + '/cws?key=' + this.key, lookup: this._lookup(), timeout: 15000,
            headers: { 'User-Agent': 'animotion-arcade', Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Key': key, 'Sec-WebSocket-Version': '13' } };
        if (lenient) o.rejectUnauthorized = false;
        let req, done = false;
        // before it opens: back to the stream and requests (for good after 2 tries); once open, a drop is a reconnect
        const notOpened = (why, st) => {
            if (done) return; done = true; if (this.req === req) this.req = null;
            if (this.stopped || g !== this.gen) return;
            if (st === 403 || st === 404) { this.log.info('arcade: room ' + this.room + ' gone, opening a new one'); this.room = null; this.key = null; this._again(500); return; }
            if (++this.wsFails >= 2) { this.noWs = true; this.log.info('arcade: no kept-open connection to the room (' + why + '): messages go as requests'); }
            else this.log.info('arcade: kept-open connection to the room failed (' + why + '), trying the stream');
            this._follow(g);
        };
        try { req = mod.request(o); } catch (e) { notOpened(e.message); return; }
        this.req = req;
        // not upgraded: the room gone (403 "not your room", 404 "no such room"), or a room server without /cws (its 404
        // is "not found"), which is only a reason to use the stream
        req.on('response', (res) => {
            let b = '';
            res.on('data', (c) => { if (b.length < 400) b += c; });
            res.on('end', () => { const gone = res.statusCode === 403 || (res.statusCode === 404 && /no such room/.test(b)); notOpened('the room server answered ' + res.statusCode, gone ? res.statusCode : 0); });
            res.on('error', () => notOpened('the room server answered ' + res.statusCode, 0));
        });
        req.on('error', (e) => {
            if (!lenient && !done && /CERT_NOT_YET_VALID|CERT_HAS_EXPIRED/.test(e.code || '')) { done = true; if (g === this.gen) this._followWs(true, g); return; }
            notOpened(e.message);
        });
        req.on('timeout', () => { try { req.abort(); } catch (e) { /* gone */ } notOpened('timed out'); });
        req.on('upgrade', (res, sock, head) => {
            const want = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
            if (res.headers['sec-websocket-accept'] !== want) { sock.destroy(); notOpened('a bad handshake'); return; }
            if (g !== this.gen || this.stopped) { done = true; try { sock.destroy(); } catch (e) { /* gone */ } return; }   // (an older opening's)
            done = true; this.req = null; this.wsFails = 0;
            try { sock.setNoDelay(true); sock.setTimeout(0); sock.setKeepAlive(true, 10000); } catch (e) { /* fine */ }
            const ws = this.ws = { sock, open: true };
            this.state = 'on'; this.tries = 0; this.lineBuf = '';
            this.log.info('arcade: room ' + this.room + ' open (kept-open connection)');
            let buf = head && head.length ? Buffer.from(head) : Buffer.alloc(0), frag = null, quiet = null;
            const alive = () => { clearTimeout(quiet); quiet = setTimeout(() => { this.log.info('arcade: the room said nothing for 30 s'); try { sock.destroy(); } catch (e) { /* gone */ } }, WS_QUIET_MS); };
            // the car asks the room for its keepalive ('ka' back at once): traffic both ways, whatever the room's timers do
            const ping = setInterval(() => { if (ws.open) this._wsSend('{"ping":1}'); }, WS_PING_MS);
            const read = () => {
                for (;;) {
                    if (buf.length < 2) return;
                    const fin = buf[0] & 0x80, op = buf[0] & 15, masked = buf[1] & 0x80;
                    let n = buf[1] & 127, off = 2;
                    if (n === 126) { if (buf.length < 4) return; n = buf.readUInt16BE(2); off = 4; }
                    else if (n === 127) { if (buf.length < 10) return; n = buf.readUInt32BE(2) * 4294967296 + buf.readUInt32BE(6); off = 10; }
                    if (n > 8e6) { sock.destroy(); return; }
                    const mk = masked ? buf.slice(off, off + 4) : null; if (masked) off += 4;
                    if (buf.length < off + n) return;
                    let p = buf.slice(off, off + n);
                    if (mk) { p = Buffer.from(p); for (let i = 0; i < n; i++) p[i] ^= mk[i & 3]; }
                    buf = buf.slice(off + n);
                    if (op === 8) { try { sock.write(wsFrame(8, p.slice(0, 2))); sock.end(); } catch (e) { /* gone */ } return; }
                    if (op === 9) { try { sock.write(wsFrame(10, p)); } catch (e) { /* gone */ } continue; }
                    if (op === 1 || op === 0) {
                        frag = frag ? Buffer.concat([frag, p]) : (fin ? p : Buffer.from(p));
                        if (fin) { const t = frag.toString('utf8'); frag = null; this._lines(t.charAt(t.length - 1) === '\n' ? t : t + '\n'); }
                    }
                }
            };
            alive();
            sock.on('data', (d) => { alive(); buf = buf.length ? Buffer.concat([buf, d]) : d; read(); });
            const gone = () => {
                if (!ws.open) return;
                ws.open = false; clearTimeout(quiet); clearInterval(ping);
                const cur = this.ws === ws;
                if (cur) this.ws = null;
                if (this.stopped || !cur) return;          // (an older connection: not the line going)
                this._fail('room connection closed');
            };
            sock.on('close', gone); sock.on('end', gone); sock.on('error', gone);
            read();
            if (this.queue.length) this._wsFlush();
        });
        req.end();
    }
    _wsSend(text) {
        const ws = this.ws;
        if (!ws || !ws.open) return false;
        try { ws.sock.write(wsFrame(1, Buffer.from(text, 'utf8'))); return true; } catch (e) { return false; }
    }
    _wsFlush() {
        if (!this.queue.length || !this.fast()) return;
        let m = this.queue.splice(0, 200);
        // a stalled line: the game's sound waiting to go is dropped (only the newest kept), the rest goes
        const s = this.ws.sock, backlog = (s.writableLength !== undefined ? s.writableLength : s.bufferSize) || 0;
        if (backlog > WS_BACKLOG) { const last = m.filter((x) => x.t === 'aud').pop(); m = m.filter((x) => x.t !== 'aud' || x === last); }
        if (!this._wsSend(JSON.stringify({ m }))) this.queue = m.concat(this.queue);
    }
    _wsClose() {
        clearImmediate(this.wsT); this.wsT = null;
        const ws = this.ws; this.ws = null;
        if (ws && ws.open) { ws.open = false; try { ws.sock.write(wsFrame(8, Buffer.from([3, 232]))); ws.sock.end(); } catch (e) { /* gone */ } }
    }

    _follow(g) {
        if (g === undefined) g = this.gen;
        let buf = '', seen = false, me = null;
        me = this.req = this._req('GET', '/v1/rooms/' + this.room + '/car?key=' + this.key, null, (chunk, st) => {
            if (st !== 200 || g !== this.gen) return;
            if (!seen) { seen = true; this.state = 'on'; this.tries = 0; this.log.info('arcade: room ' + this.room + ' open'); }
            buf += chunk.toString('utf8');
            let i;
            while ((i = buf.indexOf('\n')) >= 0) {
                const line = buf.slice(0, i); buf = buf.slice(i + 1);
                if (!line) continue;
                let m = null;
                try { m = JSON.parse(line); } catch (e) { continue; }
                if (m && m.t !== 'ka') { try { this.o.on(m); } catch (e) { this.log.error('arcade event: ' + (e && e.stack || e)); } }
            }
            if (buf.length > 1e6) buf = '';
        }, (err, st) => {
            if (this.req === me) this.req = null;
            if (this.stopped || g !== this.gen) return;      // (an older opening's stream: replaced, not the line going)
            if (st === 403 || st === 404) { this.log.info('arcade: room ' + this.room + ' gone, opening a new one'); this.room = null; this.key = null; this._again(500); return; }
            this._fail(err ? err.message : 'room closed (' + st + ')');
        });
    }

    _fail(why) {
        this.state = 'error'; this.why = why;
        this.log.info('arcade: ' + why);
        this._again(RETRY_MS[Math.min(this.tries++, RETRY_MS.length - 1)]);
    }
    _again(ms) { clearTimeout(this.timer); this.timer = setTimeout(() => { this.timer = null; this._open(); }, ms); }

    _flush() {
        this.flushT = null;
        if (!this.queue.length || this.sending) return;
        if (this.fast()) { this._wsFlush(); return; }
        if (this.state !== 'on' || !this.room) { if (!this.stopped) this.flushT = setTimeout(() => this._flush(), 500); return; }
        const m = this.queue.splice(0, 60);
        this.sending = true;
        this._req('POST', '/v1/rooms/' + this.room + '/send?key=' + this.key, JSON.stringify({ m }), null, (err, st) => {
            this.sending = false;
            if (err || st !== 200) this.log.info('arcade: send failed (' + (err ? err.message : st) + ')');
            if (this.queue.length) this.flushT = setTimeout(() => this._flush(), BATCH_MS);
        });
    }
}

module.exports = { Link };
