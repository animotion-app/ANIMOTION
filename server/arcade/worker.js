/**
 * ANIMOTION Arcade's game rooms (a Cloudflare Worker with a Durable Object per room). See server/arcade/README.md.
 * Development only (the "arcade" branch): the worker is animotion-arcade-dev, apart from the activation server.
 *
 * The car opens a room and follows it; phones join by its QR code and become controllers. Everything a phone sends
 * reaches the car in one hop through the room (a WebSocket in, a kept-open stream out), so a steer or a dash shows on
 * the screen about as fast as the phone's mobile data allows.
 *
 * Routes
 *   POST /v1/rooms                     { room?, key? } -> { room, key, join }: a new room, or the car's old one back
 *                                      when room and key match (the QR codes phones already scanned keep working)
 *   GET  /v1/rooms/<id>/car?key=       the car's event stream (NDJSON, room.js)
 *   POST /v1/rooms/<id>/send?key=      { m: [messages] } from the car to the phones
 *   POST /v1/rooms/<id>/drop?key=      { p } a player out (0: everyone)
 *   GET  /v1/rooms/<id>/cws?key=       the car's WebSocket (Arcade 0.10.7): the event stream's lines in, and
 *                                      { m: [messages] } / { drop: p } / { ping: 1 } (answered with a keepalive) out, on one kept-open connection: no request a
 *                                      message (each was one: a wait for the last one's answer, and Cloudflare's count)
 *   GET  /v1/rooms/<id>/ws?pid=&name=  a phone's WebSocket
 *   GET  /j/<id>                       the controller page (phone.html)
 *   GET  /                             a short note
 */
import { RoomCore, newRoomId, newKey, cleanRoomId } from './room.js';
import PHONE_HTML from './phone.html';

const rand = (n) => crypto.getRandomValues(new Uint8Array(n));
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const IDLE_MS = 6 * 3600 * 1000;     // a room nobody has used for 6 hours goes

export default {
    async fetch(req, env) {
        const url = new URL(req.url);
        const p = url.pathname;
        try {
            if (p === '/' || p === '') return new Response('ANIMOTION Arcade rooms (development).\n', { headers: { 'content-type': 'text/plain' } });
            let m = p.match(/^\/j\/([^/]+)\/?$/);
            if (m) {
                const id = cleanRoomId(m[1]);
                if (!id) return new Response('No such room', { status: 404 });
                return new Response(PHONE_HTML, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } });
            }
            if (p === '/v1/rooms' && req.method === 'POST') {
                let body = {};
                try { body = await req.json(); } catch (e) { /* none */ }
                const old = cleanRoomId(body.room);
                if (old && typeof body.key === 'string') {
                    const r = await stub(env, old).fetch('https://room/init', { method: 'POST', body: JSON.stringify({ key: body.key, reuse: true }) });
                    if (r.ok) return json({ room: old, key: body.key, join: url.origin + '/j/' + old });
                }
                const id = newRoomId(rand), key = newKey(rand);
                const r = await stub(env, id).fetch('https://room/init', { method: 'POST', body: JSON.stringify({ key }) });
                if (!r.ok) return json({ error: 'busy' }, 503);
                return json({ room: id, key, join: url.origin + '/j/' + id });
            }
            m = p.match(/^\/v1\/rooms\/([^/]+)\/(car|cws|send|drop|ws)$/);
            if (m) {
                const id = cleanRoomId(m[1]);
                if (!id) return json({ error: 'no such room' }, 404);
                return stub(env, id).fetch(new Request('https://room/' + m[2] + url.search, req));
            }
            return json({ error: 'not found' }, 404);
        } catch (e) {
            return json({ error: 'server', why: String(e && e.message || e) }, 500);
        }
    },
};

const stub = (env, id) => env.ROOMS.get(env.ROOMS.idFromName(id));

/** One room: RoomCore with the car's stream and the phones' WebSockets. */
export class ArcadeRoom {
    constructor(state) {
        this.state = state;
        this.core = new RoomCore();
        this.ready = state.blockConcurrencyWhile(async () => {
            const k = await state.storage.get('key');
            if (k) this.core.setKey(k);
        });
        this.ka = null;
    }

    async fetch(req) {
        await this.ready;
        const url = new URL(req.url);
        const what = url.pathname.slice(1);
        if (what === 'init') {
            const b = await req.json();
            if (b.reuse) return this.core.checkKey(b.key) ? json({ ok: true }) : json({ error: 'no' }, 403);
            if (this.core.key) return json({ error: 'taken' }, 409);      // 40 random bits: never in practice
            this.core.setKey(b.key);
            await this.state.storage.put('key', b.key);
            await this.state.storage.setAlarm(Date.now() + IDLE_MS);
            return json({ ok: true });
        }
        if (what === 'ws') {
            if (req.headers.get('Upgrade') !== 'websocket') return new Response('WebSocket only', { status: 426 });
            if (!this.core.key) return new Response('No such room', { status: 404 });
            const pair = new WebSocketPair();
            const [client, server] = [pair[0], pair[1]];
            server.accept();
            const sock = { send: (t) => server.send(t), close: (c, w) => server.close(c, w) };
            const slot = this.core.phoneOpen(sock, url.searchParams.get('pid'), url.searchParams.get('name') || undefined);
            if (slot) {
                server.addEventListener('message', (ev) => this.core.phoneMessage(slot, typeof ev.data === 'string' ? ev.data : ''));
                const gone = () => this.core.phoneClose(slot, sock);
                server.addEventListener('close', gone);
                server.addEventListener('error', gone);
            }
            return new Response(null, { status: 101, webSocket: client });
        }
        // the car's own routes
        if (!this.core.checkKey(url.searchParams.get('key'))) return json({ error: 'not your room' }, 403);
        if (what === 'car') {
            const ts = new TransformStream();
            const w = ts.writable.getWriter(), te = new TextEncoder();
            let id = 0;
            const write = (line) => { try { w.write(te.encode(line)).catch(() => this.core.carGone(id)); } catch (e) { this.core.carGone(id); } };
            // the old stream may already be gone (the car dropped it): closing it again must not throw
            const close = () => { try { w.close().catch(() => {}); } catch (e) { /* closed */ } };
            id = this.core.carOpen(write, close);
            if (!this.ka) this.ka = setInterval(() => this.core.keepalive(), 15000);
            return new Response(ts.readable, { headers: { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store', 'x-accel-buffering': 'no' } });
        }
        if (what === 'cws') {
            if (req.headers.get('Upgrade') !== 'websocket') return new Response('WebSocket only', { status: 426 });
            const pair = new WebSocketPair();
            const [client, server] = [pair[0], pair[1]];
            server.accept();
            let id = 0;
            const write = (line) => { try { server.send(line); } catch (e) { this.core.carGone(id); } };
            const close = () => { try { server.close(1000, 'another connection from the car'); } catch (e) { /* closed */ } };
            id = this.core.carOpen(write, close);
            if (!this.ka) this.ka = setInterval(() => this.core.keepalive(), 15000);
            server.addEventListener('message', (ev) => {
                let b = null;
                try { b = JSON.parse(typeof ev.data === 'string' ? ev.data : ''); } catch (e) { return; }
                if (!b) return;
                if (Array.isArray(b.m)) this.core.carSend(b.m);
                else if (b.drop !== undefined) this.core.carDrop(Number(b.drop) || 0);
                else if (b.ping) this.core.keepalive();          // the car's ping (Arcade 0.10.10): its keepalive back at once
            });
            const gone = () => this.core.carGone(id);
            server.addEventListener('close', gone);
            server.addEventListener('error', gone);
            return new Response(null, { status: 101, webSocket: client });
        }
        if (what === 'send') {
            let b = null;
            try { b = await req.json(); } catch (e) { return json({ error: 'bad json' }, 400); }
            return json({ ok: true, n: this.core.carSend(b && b.m) });
        }
        if (what === 'drop') {
            let b = {};
            try { b = await req.json(); } catch (e) { /* everyone */ }
            this.core.carDrop(Number(b.p) || 0);
            return json({ ok: true });
        }
        return json({ error: 'not found' }, 404);
    }

    async alarm() {
        if (this.core.idle(IDLE_MS)) { await this.state.storage.deleteAll(); return; }
        await this.state.storage.setAlarm(Date.now() + IDLE_MS);
    }
}
