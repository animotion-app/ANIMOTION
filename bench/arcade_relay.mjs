/**
 * The Arcade's game-room server on this computer, for the bench: server/arcade/worker.js itself (the real routes, the
 * real room logic) under Node, with the bits of Cloudflare it uses stood in for: the Durable Object namespace and its
 * storage, WebSocketPair (bridged to real WebSockets), and the controller page imported as text.
 *
 *   node --import ./bench/arcade_loader.mjs bench/arcade_relay.mjs [port]      (default 8790)
 *
 * Then run the Arcade app with MGU_ARCADE_HOST=localhost:8790 (plain http), and open the join address it shows in
 * a browser (or bench/arcade_bots.mjs) for the phones. Bench only, never shipped. Node 18+.
 */
import http from 'node:http';
import crypto from 'node:crypto';

/* ---------- Cloudflare stand-ins ---------- */
// Response with status 101 and a webSocket (undici refuses 101)
const BaseResponse = globalThis.Response;
class CfResponse extends BaseResponse {
    constructor(body, init) {
        if (init && init.status === 101) { super(null, { status: 200 }); this._ws = init.webSocket; this._s101 = true; return; }
        super(body, init);
    }
    get status() { return this._s101 ? 101 : super.status; }
    get webSocket() { return this._ws || null; }
}
globalThis.Response = CfResponse;

class Ev { constructor(type, data) { this.type = type; this.data = data; } }
class ShimSocket {
    constructor() { this.l = {}; this.peer = null; this.out = null; this.readyState = 1; this.pending = []; }
    accept() { /* nothing to do */ }
    addEventListener(t, fn) { (this.l[t] = this.l[t] || []).push(fn); }
    _emit(t, data) { (this.l[t] || []).forEach((fn) => { try { fn(new Ev(t, data)); } catch (e) { console.error('room handler', e); } }); }
    // until the real socket is bridged (the room speaks during the upgrade), keep what it says
    send(text) { if (this.peer.out) this.peer.out.text(String(text)); else this.peer.pending.push(['text', String(text)]); }
    close(code, why) { this.readyState = 3; if (this.peer.out) this.peer.out.close(code, why); else this.peer.pending.push(['close', code, why]); }
}
globalThis.WebSocketPair = function WebSocketPair() {
    const a = new ShimSocket(), b = new ShimSocket();
    a.peer = b; b.peer = a;
    this[0] = a; this[1] = b;
};

class Storage {
    constructor() { this.m = new Map(); }
    async get(k) { return this.m.get(k); }
    async put(k, v) { this.m.set(k, v); }
    async deleteAll() { this.m.clear(); }
    async setAlarm() { /* the bench keeps rooms */ }
}
function namespace(Cls) {
    const objs = new Map();
    return {
        idFromName: (n) => n,
        get: (id) => {
            if (!objs.has(id)) {
                const state = { storage: new Storage(), blockConcurrencyWhile: (fn) => fn() };
                objs.set(id, new Cls(state, {}));
            }
            const o = objs.get(id);
            return { fetch: (input, init) => o.fetch(input instanceof Request ? input : new Request(input, init)) };
        },
    };
}

const { default: worker, ArcadeRoom } = await import('../server/arcade/worker.js');
const env = { ROOMS: namespace(ArcadeRoom) };

/* ---------- HTTP ---------- */
const PORT = Number(process.argv[2]) || Number(process.env.ARCADE_PORT) || 8790;
const LAT = Number(process.env.ARCADE_LATENCY_MS) || 0;        // one way, added to every message (models mobile data)
const later = (fn) => (LAT ? setTimeout(fn, LAT) : fn());

function toRequest(req, body) {
    const url = 'http://' + (req.headers.host || 'localhost:' + PORT) + req.url;
    const headers = new Headers();
    Object.keys(req.headers).forEach((k) => { const v = req.headers[k]; if (typeof v === 'string') headers.set(k, v); });
    const init = { method: req.method, headers };
    if (body && body.length && req.method !== 'GET' && req.method !== 'HEAD') { init.body = body; init.duplex = 'half'; }
    return new Request(url, init);
}

const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', async () => {
        let r;
        if (LAT) await new Promise((ok) => setTimeout(ok, LAT));          // (the way in too: a request crosses the line as a WebSocket message does)
        try { r = await worker.fetch(toRequest(req, Buffer.concat(chunks)), env); } catch (e) { res.writeHead(500); res.end(String(e && e.stack || e)); return; }
        const h = {};
        r.headers.forEach((v, k) => { h[k] = v; });
        res.writeHead(r.status, h);
        if (!r.body) { res.end(); return; }
        const rd = r.body.getReader();
        res.on('close', () => { rd.cancel().catch(() => {}); });
        try {
            for (;;) {
                const { value, done } = await rd.read();
                if (done) break;
                later(() => { if (!res.writableEnded) res.write(Buffer.from(value)); });
            }
        } catch (e) { /* the car went */ }
        later(() => res.end());
    });
});

/* ---------- WebSocket (RFC 6455, enough for the phones) ---------- */
server.on('upgrade', async (req, sock) => {
    let r;
    try { r = await worker.fetch(toRequest(req, null), env); } catch (e) { sock.destroy(); return; }
    if (r.status !== 101 || !r.webSocket) { sock.end('HTTP/1.1 ' + r.status + ' No\r\n\r\n'); return; }
    const accept = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
    sock.setNoDelay(true);
    const client = r.webSocket, serverEnd = client.peer;
    const frame = (op, payload) => {
        const n = payload.length;
        const head = n < 126 ? Buffer.from([0x80 | op, n]) : n < 65536 ? Buffer.from([0x80 | op, 126, n >> 8, n & 255]) : (() => { const b = Buffer.alloc(10); b[0] = 0x80 | op; b[1] = 127; b.writeBigUInt64BE(BigInt(n), 2); return b; })();
        if (!sock.destroyed) sock.write(Buffer.concat([head, payload]));
    };
    let closed = false;
    const gone = () => { if (closed) return; closed = true; serverEnd._emit('close', null); };
    client.out = {
        text: (t) => later(() => frame(1, Buffer.from(t))),
        close: (code, why) => later(() => { const b = Buffer.alloc(2); b.writeUInt16BE(code || 1000, 0); frame(8, Buffer.concat([b, Buffer.from(why || '')])); sock.end(); gone(); }),
    };
    client.pending.splice(0).forEach((m) => (m[0] === 'text' ? client.out.text(m[1]) : client.out.close(m[1], m[2])));
    let buf = Buffer.alloc(0), frag = null;
    sock.on('data', (d) => {
        buf = Buffer.concat([buf, d]);
        for (;;) {
            if (buf.length < 2) return;
            const fin = buf[0] & 0x80, op = buf[0] & 15, masked = buf[1] & 0x80;
            let n = buf[1] & 127, off = 2;
            if (n === 126) { if (buf.length < 4) return; n = buf.readUInt16BE(2); off = 4; } else if (n === 127) { if (buf.length < 10) return; n = Number(buf.readBigUInt64BE(2)); off = 10; }
            const mk = masked ? buf.slice(off, off + 4) : null; if (masked) off += 4;
            if (buf.length < off + n) return;
            const p = Buffer.from(buf.slice(off, off + n));
            if (mk) for (let i = 0; i < p.length; i++) p[i] ^= mk[i & 3];
            buf = buf.slice(off + n);
            if (op === 8) { frame(8, p.slice(0, 2)); sock.end(); gone(); return; }
            if (op === 9) { frame(10, p); continue; }
            if (op === 1 || op === 0) {
                frag = frag ? Buffer.concat([frag, p]) : p;
                if (fin) { const t = frag.toString('utf8'); frag = null; later(() => serverEnd._emit('message', t)); }
            }
        }
    });
    sock.on('close', gone);
    sock.on('error', gone);
});

server.listen(PORT, () => console.log('arcade rooms (bench) on http://localhost:' + PORT + (LAT ? ', ' + LAT + ' ms each way' : '')));
