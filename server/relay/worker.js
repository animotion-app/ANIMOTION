/**
 * ANIMOTION's phone relay (Dec 17 2026): the phone page and the car meet here instead of on ntfy.sh. The owner: "the log
 * for animotion app is still broken", with the phone page saying "The relay did not take it this time" while ntfy.sh's
 * health answered: the public relay's per-address limits (a phone on mobile data shares its address with many others)
 * took nothing from his phone, while the Arcade's own Cloudflare worker worked from the same phone.
 *
 * It speaks the small part of ntfy's API that the phone page (docs/phone/index.html) and the car (shared/relay.js) use, so
 * both work with either relay:
 *   PUT  /<topic>?filename=<name>      an attachment (the phone's encrypted parts; the car's catalog.bin), up to 15 MB
 *   POST /<topic>                      a text message (the car's encrypted answers), up to 64 KB
 *   GET  /<topic>/json?poll=1&since=   the messages since <unix seconds> | <12h> | <a message id> | all, one JSON a line
 *   GET  /<topic>/ws?since=            the car's kept-open line: the same messages as WebSocket text frames, then each new
 *                                      one as it comes; '{"ping":1}' in is answered '{"event":"keepalive"}' without waking
 *                                      the channel (Cloudflare's auto-response), so waiting costs nothing
 *   GET  /file/<topic>/<id>            an attachment's bytes
 *   GET  /v1/health                    {"healthy":true}
 * Messages are ntfy's shape: { id, time, expires, event: "message", topic, message, attachment?: { name, type, size,
 * expires, url } }.
 *
 * A channel ("topic") is "cc" and 24 hex digits, as the car makes them (nothing else is taken, so this is no general
 * relay). Everything is encrypted by the phone and the car before it comes here (AES-256-GCM, a key only they have): the
 * relay sees the channel's name and bytes it cannot read. Nothing is kept longer than 12 hours, at most 64 MB a channel.
 * One Durable Object per channel (SQLite-backed, Cloudflare's free plan). Set up: server/relay/README.md.
 */
const TOPIC = /^cc[0-9a-f]{24}$/;
const KEEP_S = 12 * 3600;                // a message's life
const MAX_FILE = 15 * 1024 * 1024;       // an attachment (as ntfy.sh)
const MAX_TEXT = 64 * 1024;              // a text message
const MAX_TOPIC = 64 * 1024 * 1024;      // all of a channel's attachments at once (a 41 MB clip in 12 MB parts, and more)
const CHUNK = 1024 * 1024;               // attachments are kept in parts of this (a stored value's limit is 2 MB)
const CORS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, PUT, POST, OPTIONS',
    'Access-Control-Allow-Headers': '*',
    'Access-Control-Expose-Headers': '*',
    'Access-Control-Max-Age': '86400',
};

function answer(body, status, type, extra) {
    return new Response(body, { status: status || 200, headers: Object.assign({ 'Content-Type': type || 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }, CORS, extra || {}) });
}
const json = (o, status) => answer(JSON.stringify(o) + '\n', status, 'application/json');
const fail = (status, error) => json({ code: status, http: status, error }, status);
const now = () => Math.floor(Date.now() / 1000);
const rid = () => { const b = crypto.getRandomValues(new Uint8Array(12)); return Array.from(b, (x) => 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'[x % 62]).join('').slice(0, 12); };
const pad = (n) => String(n).padStart(12, '0');

export default {
    async fetch(req, env) {
        const u = new URL(req.url);
        if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
        if (u.pathname === '/' || u.pathname === '') return answer('ANIMOTION phone relay\n');
        if (u.pathname === '/v1/health') return json({ healthy: true });
        const m = u.pathname.match(/^\/(?:file\/)?([^/]+)(?:\/|$)/);
        if (!m || !TOPIC.test(m[1])) return fail(404, 'not found');
        return env.TOPICS.get(env.TOPICS.idFromName(m[1])).fetch(req);
    },
};

export class RelayTopic {
    constructor(state, env) {
        this.state = state; this.env = env;
        // the car's ping is answered without waking the channel
        try { state.setWebSocketAutoResponse(new WebSocketRequestResponsePair('{"ping":1}', '{"event":"keepalive"}')); } catch (e) { /* (the bench) */ }
    }

    async fetch(req) {
        const u = new URL(req.url), p = u.pathname.split('/').filter(Boolean);
        try {
            if (p[0] === 'file') return await this.file(p[1], p[2]);
            const topic = p[0], what = p[1] || '';
            if ((req.method === 'PUT' || req.method === 'POST') && !what) return await this.publish(req, u, topic);
            if (req.method === 'GET' && what === 'json') return await this.poll(u, topic);
            if (req.method === 'GET' && what === 'ws') return await this.follow(req, u, topic);
            return fail(404, 'not found');
        } catch (e) {
            return fail(500, 'relay error');
        }
    }

    /** A message in: an attachment (?filename=, or a Filename header) or text. */
    async publish(req, u, topic) {
        const t = now();
        await this.clean(t);
        const name = u.searchParams.get('filename') || u.searchParams.get('f') || req.headers.get('Filename') || '';
        const len = +(req.headers.get('Content-Length') || 0);
        if (len > (name ? MAX_FILE : MAX_TEXT)) return fail(413, 'too large');
        const body = new Uint8Array(await req.arrayBuffer());
        if (body.length > (name ? MAX_FILE : MAX_TEXT)) return fail(413, 'too large');
        const s = this.state.storage;
        const id = rid(), seq = ((await s.get('seq')) || 0) + 1;
        const msg = { id, time: t, expires: t + KEEP_S, event: 'message', topic, message: '' };
        if (name) {
            const bytes = (await s.get('bytes')) || 0;
            if (bytes + body.length > MAX_TOPIC) return fail(507, 'this channel is full for now: try again later');
            const parts = Math.max(1, Math.ceil(body.length / CHUNK));
            for (let i = 0; i < parts; i++) await s.put('c:' + id + ':' + i, body.slice(i * CHUNK, (i + 1) * CHUNK));
            await s.put('bytes', bytes + body.length);
            msg.message = 'You received a file: ' + name;
            msg.attachment = { name: name.slice(0, 100), type: 'application/octet-stream', size: body.length, expires: msg.expires, url: u.origin + '/file/' + topic + '/' + id, parts };
        } else msg.message = new TextDecoder().decode(body);
        await s.put('seq', seq);
        await s.put('m:' + pad(seq), msg);
        await s.put('i:' + id, seq);
        if (!(await s.getAlarm())) await s.setAlarm(Date.now() + (KEEP_S + 60) * 1000);
        const line = JSON.stringify(msg);
        for (const ws of this.state.getWebSockets()) { try { ws.send(line); } catch (e) { /* gone */ } }
        return json(msg);
    }

    /** The messages since <unix seconds> | <n>s/m/h/d | a message's id | all (every kept one), oldest first. */
    async since(arg) {
        const t = now();
        let from = 0, after = 0;
        if (arg && arg !== 'all') {
            const d = /^(\d+)([smhd])$/.exec(arg);
            if (/^\d+$/.test(arg)) from = +arg;
            else if (d) from = t - (+d[1]) * { s: 1, m: 60, h: 3600, d: 86400 }[d[2]];
            else after = (await this.state.storage.get('i:' + arg)) || 0;
        }
        const out = [];
        const all = await this.state.storage.list({ prefix: 'm:' });
        for (const [k, m] of all) {
            if (m.expires < t) continue;
            if (after ? +k.slice(2) > after : m.time >= from) out.push(m);
        }
        return out;
    }

    async poll(u, topic) {
        const list = await this.since(u.searchParams.get('since') || 'all');
        return answer(list.map((m) => JSON.stringify(m) + '\n').join(''), 200, 'application/x-ndjson');
    }

    /** The car's kept-open line (a hibernating WebSocket). */
    async follow(req, u, topic) {
        if ((req.headers.get('Upgrade') || '').toLowerCase() !== 'websocket') return fail(426, 'a WebSocket');
        const pair = new WebSocketPair(), server = pair[1];
        this.state.acceptWebSocket(server);
        server.send(JSON.stringify({ id: rid(), time: now(), event: 'open', topic }));
        for (const m of await this.since(u.searchParams.get('since') || 'all')) server.send(JSON.stringify(m));
        return new Response(null, { status: 101, webSocket: pair[0] });
    }
    webSocketMessage(ws, msg) {
        // (the auto-response answers the car's ping; this is for anything that reaches here anyway)
        if (typeof msg === 'string' && msg.indexOf('ping') >= 0) { try { ws.send('{"event":"keepalive"}'); } catch (e) { /* gone */ } }
    }
    webSocketClose(ws, code) { try { ws.close(code === 1005 || code === 1006 ? 1000 : code, 'bye'); } catch (e) { /* gone */ } }
    webSocketError(ws) { try { ws.close(1011, 'error'); } catch (e) { /* gone */ } }

    async file(topic, id) {
        const s = this.state.storage, seq = id && (await s.get('i:' + id));
        const m = seq && (await s.get('m:' + pad(seq)));
        if (!m || !m.attachment || m.expires < now()) return fail(404, 'not found');
        const parts = m.attachment.parts || 1, out = new Uint8Array(m.attachment.size);
        let at = 0;
        for (let i = 0; i < parts; i++) {
            const c = await s.get('c:' + id + ':' + i);
            if (!c) return fail(404, 'not found');
            out.set(new Uint8Array(c), at); at += c.byteLength;
        }
        return answer(out, 200, 'application/octet-stream');
    }

    /** Drops what is older than 12 hours (on each message in, and by the alarm). */
    async clean(t) {
        const s = this.state.storage;
        const all = await s.list({ prefix: 'm:' });
        let bytes = (await s.get('bytes')) || 0, changed = false;
        for (const [k, m] of all) {
            if (m.expires >= t) continue;
            if (m.attachment) {
                for (let i = 0; i < (m.attachment.parts || 1); i++) await s.delete('c:' + m.id + ':' + i);
                bytes -= m.attachment.size;
            }
            await s.delete(k); await s.delete('i:' + m.id); changed = true;
        }
        if (changed) await s.put('bytes', Math.max(0, bytes));
        return all.size;
    }
    async alarm() {
        const t = now(), left = await this.clean(t);
        const rest = await this.state.storage.list({ prefix: 'm:' });
        if (!rest.size && !this.state.getWebSockets().length) { await this.state.storage.deleteAll(); return; }
        if (rest.size) await this.state.storage.setAlarm(Date.now() + 3600 * 1000);
        return left;
    }
}
