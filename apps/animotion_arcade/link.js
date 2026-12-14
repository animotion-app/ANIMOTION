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
 * Plain Node 8 (the car's 8.16.2).
 */
const fs = require('fs');
const path = require('path');
const https = require('https');
const http = require('http');
const dns = require('dns');

const RETRY_MS = [1000, 2000, 5000, 10000, 20000];
const QUIET_MS = 40000;          // the room sends a keepalive every 15 s: nothing for 40 s is a dead line
const BATCH_MS = 25;             // messages to the phones go out together, this often at most

class Link {
    constructor(o) {
        this.o = o; this.log = o.log;
        this.host = o.host; this.insecure = !!o.insecure;
        this.file = path.join(o.dataDir || '.', 'room.json');
        this.room = null; this.key = null; this.join = null;
        this.state = 'off'; this.why = '';
        this.stopped = true; this.req = null; this.timer = null; this.tries = 0;
        this.queue = []; this.sending = false; this.flushT = null;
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
        this.state = 'off';
    }

    /** A new room (new QR code): every phone has to scan again. */
    newRoom() { this.room = null; this.key = null; this.join = null; try { fs.unlinkSync(this.file); } catch (e) { /* none */ } if (!this.stopped) { this.stop(); this.start(); } }

    send(m, now) {
        if (Array.isArray(m)) m.forEach((x) => this.queue.push(x)); else this.queue.push(m);
        if (this.queue.length > 200) this.queue.splice(0, this.queue.length - 200);
        // now: straight away, without waiting to batch (the delay meter's answer, so it measures the line, not the batch)
        if (now && !this.sending) { clearTimeout(this.flushT); this.flushT = null; this._flush(); return; }
        if (!this.flushT && !this.sending) this.flushT = setTimeout(() => this._flush(), BATCH_MS);
    }
    drop(p) { if (this.room) this._req('POST', '/v1/rooms/' + this.room + '/drop?key=' + this.key, JSON.stringify({ p: p || 0 }), null, () => {}); }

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
        const o = { method, host: hp[0], port: hp[1] ? +hp[1] : undefined, path: p, agent: onData ? undefined : this.agent, lookup: this._lookup(), timeout: onData ? QUIET_MS : 15000,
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

    _open() {
        if (this.stopped) return;
        if (!this.insecure && !this._lease()) { this.state = 'offline'; this._again(10000); return; }
        this.state = 'opening';
        const body = this.room ? JSON.stringify({ room: this.room, key: this.key }) : '{}';
        this._req('POST', '/v1/rooms', body, null, (err, st, b) => {
            if (this.stopped) return;
            let j = null;
            try { j = JSON.parse(b); } catch (e) { /* bad */ }
            if (err || st !== 200 || !j || !j.room) { this._fail(err ? err.message : 'room server answered ' + st); return; }
            if (j.room !== this.room) this.log.info('arcade: new room ' + j.room);
            this.room = j.room; this.key = j.key; this.join = j.join;
            try { fs.writeFileSync(this.file, JSON.stringify({ host: this.host, room: this.room, key: this.key })); } catch (e) { /* read-only */ }
            this._follow();
        });
    }

    _follow() {
        let buf = '', seen = false;
        this.req = this._req('GET', '/v1/rooms/' + this.room + '/car?key=' + this.key, null, (chunk, st) => {
            if (st !== 200) return;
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
            this.req = null;
            if (this.stopped) return;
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
