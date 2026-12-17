/**
 * ANIMOTION's phone relay on this computer, for the bench: server/relay/worker.js itself under Node, with the bits of
 * Cloudflare it uses stood in for (the Durable Object namespace, its storage and alarm, hibernating WebSockets with their
 * auto-response, WebSocketPair bridged to real WebSockets).
 *
 *   node bench/relay_server.mjs [port]            (default 8797)
 *
 * Then run the app with MGU_RELAY_HOST=localhost:8797 (plain http), and open the phone page with its link (the page reads
 * ?relay=http://localhost:8797 in place of the real relay). Bench only, never shipped. Node 18+.
 */
import http from 'node:http';
import crypto from 'node:crypto';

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
globalThis.WebSocketRequestResponsePair = function (a, b) { this.request = a; this.response = b; };

class ShimSocket {
    constructor() { this.peer = null; this.out = null; this.pending = []; this.obj = null; }
    accept() {}
    send(text) { if (this.peer.out) this.peer.out.text(String(text)); else this.peer.pending.push(['text', String(text)]); }
    close(code, why) { if (this.peer.out) this.peer.out.close(code, why); else this.peer.pending.push(['close', code, why]); }
}
globalThis.WebSocketPair = function WebSocketPair() { const a = new ShimSocket(), b = new ShimSocket(); a.peer = b; b.peer = a; this[0] = a; this[1] = b; };

class Storage {
    constructor() { this.m = new Map(); this.alarmAt = null; }
    async get(k) { return this.m.get(k); }
    async put(k, v) { this.m.set(k, v); }
    async delete(k) { return this.m.delete(k); }
    async deleteAll() { this.m.clear(); }
    async list(o) { const p = (o && o.prefix) || ''; return new Map([...this.m.keys()].filter((k) => k.startsWith(p)).sort().map((k) => [k, this.m.get(k)])); }
    async getAlarm() { return this.alarmAt; }
    async setAlarm(t) { this.alarmAt = t; }
}
const autos = new Map();
function namespace(Cls) {
    const objs = new Map();
    return {
        idFromName: (n) => n,
        get: (id) => {
            if (!objs.has(id)) {
                const socks = new Set(), state = { storage: new Storage(), blockConcurrencyWhile: (fn) => fn(),
                    acceptWebSocket: (ws) => { socks.add(ws); ws.obj = o; ws.socks = socks; },
                    getWebSockets: () => [...socks],
                    setWebSocketAutoResponse: (pair) => { state.auto = pair; } };
                const o = new Cls(state, {}); o._state = state;
                objs.set(id, o);
            }
            const o = objs.get(id);
            return { fetch: (input, init) => o.fetch(input instanceof Request ? input : new Request(input, init)) };
        },
    };
}
const { default: worker, RelayTopic } = await import('../server/relay/worker.js');
const env = { TOPICS: namespace(RelayTopic) };

const PORT = Number(process.argv[2]) || 8797;
function toRequest(req, body) {
    const headers = new Headers();
    Object.keys(req.headers).forEach((k) => { const v = req.headers[k]; if (typeof v === 'string') headers.set(k, v); });
    const init = { method: req.method, headers };
    if (body && body.length && req.method !== 'GET' && req.method !== 'HEAD') { init.body = body; init.duplex = 'half'; }
    return new Request('http://' + (req.headers.host || 'localhost:' + PORT) + req.url, init);
}
const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', async () => {
        let r;
        try { r = await worker.fetch(toRequest(req, Buffer.concat(chunks)), env); } catch (e) { res.writeHead(500); res.end(String(e && e.stack || e)); return; }
        const h = {}; r.headers.forEach((v, k) => { h[k] = v; });
        res.writeHead(r.status, h);
        res.end(r.body ? Buffer.from(await r.arrayBuffer()) : undefined);
    });
});
server.on('upgrade', async (req, sock) => {
    let r;
    try { r = await worker.fetch(toRequest(req, null), env); } catch (e) { sock.destroy(); return; }
    if (r.status !== 101 || !r.webSocket) { sock.end('HTTP/1.1 ' + r.status + ' No\r\n\r\n'); return; }
    const accept = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
    const client = r.webSocket, srv = client.peer, obj = srv.obj, state = obj && obj._state;
    const frame = (op, payload) => {
        const n = payload.length;
        const head = n < 126 ? Buffer.from([0x80 | op, n]) : n < 65536 ? Buffer.from([0x80 | op, 126, n >> 8, n & 255]) : (() => { const b = Buffer.alloc(10); b[0] = 0x80 | op; b[1] = 127; b.writeBigUInt64BE(BigInt(n), 2); return b; })();
        if (!sock.destroyed) sock.write(Buffer.concat([head, payload]));
    };
    let closed = false;
    const gone = () => { if (closed) return; closed = true; if (srv.socks) srv.socks.delete(srv); if (obj && obj.webSocketClose) obj.webSocketClose(srv, 1006, '', false); };
    client.out = { text: (t) => frame(1, Buffer.from(t)), close: (code) => { const b = Buffer.alloc(2); b.writeUInt16BE(code || 1000, 0); frame(8, b); sock.end(); gone(); } };
    client.pending.splice(0).forEach((m) => (m[0] === 'text' ? client.out.text(m[1]) : client.out.close(m[1])));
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
                if (fin) {
                    const t = frag.toString('utf8'); frag = null;
                    // Cloudflare's auto-response: answered here, the channel not woken
                    if (state && state.auto && t === state.auto.request) { autos.set('n', (autos.get('n') || 0) + 1); frame(1, Buffer.from(state.auto.response)); }
                    else if (obj && obj.webSocketMessage) obj.webSocketMessage(srv, t);
                }
            }
        }
    });
    sock.on('close', gone); sock.on('error', gone);
});
server.listen(PORT, () => console.log('phone relay (bench) on http://localhost:' + PORT));
