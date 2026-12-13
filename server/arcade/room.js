/**
 * ANIMOTION Arcade: one game room (the car and up to four phones). The plain logic, with no Cloudflare in it, so the
 * Worker's Durable Object (worker.js) and the bench's local server (bench/arcade_relay.js) run the same code.
 *
 *   const room = new RoomCore({ now: () => Date.now() })
 *   room.setKey(key)                        the car's secret (made when the room is made)
 *   room.carOpen(write, close) -> handle    the car's event stream: write(line) sends one NDJSON line
 *   room.carSend(msgs)                      the car's messages: [{ to: 0 (all) | 1..4, keep?, ...message }]
 *   room.phoneOpen(sock, pid, name) -> slot sock = { send(text), close(code, why) }; pid: the phone's own id (kept on
 *                                            the phone, so a reload gets its old slot back)
 *   room.phoneMessage(slot, text)           a message from a phone
 *   room.phoneClose(slot)
 *
 * Car -> phones: any JSON object; "to" picks the phone (0 or none: every phone). "keep": true keeps it as that phone's
 * (or every phone's) last word, sent again to a phone that joins or reloads, so its page comes back where it was.
 * Phones -> car (as lines on the car's stream): { t: 'join', p, name, color } | { t: 'leave', p } | { t: 'name', p, name }
 * | { t: 'in', p, d } (the controller) | anything else a phone sends, with p added. The stream starts with
 * { t: 'hello', players: [...] } and has { t: 'ka' } every 15 s.
 */

export const MAX_PLAYERS = 4;
export const COLORS = ['#ff3fa4', '#39d2ff', '#ffd23f', '#5dff6a'];   // player 1..4 (the car draws the same)
const MAX_MSG = 64 * 1024;         // a phone's message (a drawing's strokes come in pieces well under this)
const NAME_MAX = 12;

export function cleanName(s, slot) {
    const t = String(s || '').replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX);
    return t || 'Player ' + slot;
}

export class RoomCore {
    constructor(opts) {
        this.now = (opts && opts.now) || (() => Date.now());
        this.key = null;
        this.car = null;                       // { write, close, id }
        this.carSeq = 0;
        this.players = {};                     // slot -> { pid, name, sock, on }
        this.keepAll = null;                   // the last "keep" message for every phone
        this.keepFor = {};                     // slot -> its last "keep" message
        this.lastActive = this.now();
    }

    setKey(k) { this.key = String(k); }
    checkKey(k) { return !!this.key && typeof k === 'string' && k.length === this.key.length && k === this.key; }

    roster() {
        return Object.keys(this.players).map(Number).sort().map((s) => {
            const p = this.players[s];
            return { p: s, name: p.name, color: COLORS[s - 1], on: !!p.sock };
        });
    }

    /* ---------- the car ---------- */
    carOpen(write, close) {
        if (this.car) { try { this.car.close(); } catch (e) { /* gone */ } }
        const id = ++this.carSeq;
        this.car = { write, close, id };
        this.lastActive = this.now();
        this._toCar({ t: 'hello', players: this.roster() });
        this._toPhones({ t: 'host', on: true });
        return id;
    }
    carGone(id) {
        if (!this.car || this.car.id !== id) return;
        this.car = null;
        this._toPhones({ t: 'host', on: false });
    }
    carConnected() { return !!this.car; }
    keepalive() { if (this.car) this._toCar({ t: 'ka' }); }

    carSend(msgs) {
        if (!Array.isArray(msgs)) msgs = [msgs];
        this.lastActive = this.now();
        let n = 0;
        for (const m of msgs) {
            if (!m || typeof m !== 'object') continue;
            const to = Number(m.to) || 0, keep = m.keep === true;
            const out = Object.assign({}, m); delete out.to; delete out.keep;
            const text = JSON.stringify(out);
            if (to === 0) {
                if (keep) { this.keepAll = text; this.keepFor = {}; }   // a word for everyone replaces each phone's own
                Object.keys(this.players).forEach((s) => this._send(Number(s), text));
            } else if (to >= 1 && to <= MAX_PLAYERS) {
                if (keep) this.keepFor[to] = text;
                this._send(to, text);
            } else continue;
            n++;
        }
        return n;
    }

    /** Take a player out of the room (the car's "kick"), or every player (slot 0: a new game night). */
    carDrop(slot) {
        const list = slot ? [slot] : Object.keys(this.players).map(Number);
        list.forEach((s) => {
            const p = this.players[s];
            if (!p) return;
            if (p.sock) { try { p.sock.send(JSON.stringify({ t: 'bye', removed: true })); p.sock.close(1000, 'removed'); } catch (e) { /* gone */ } }
            delete this.players[s]; delete this.keepFor[s];
            this._toCar({ t: 'leave', p: s, gone: true });
        });
    }

    /* ---------- the phones ---------- */
    phoneOpen(sock, pid, name) {
        this.lastActive = this.now();
        pid = String(pid || '').slice(0, 64);
        let slot = 0;
        // the same phone back (a reload, a dropped connection): its old slot
        Object.keys(this.players).forEach((s) => { if (!slot && pid && this.players[s].pid === pid) slot = Number(s); });
        if (!slot) for (let s = 1; s <= MAX_PLAYERS; s++) if (!this.players[s]) { slot = s; break; }
        // full: a slot whose phone has gone quiet for good goes to the newcomer
        if (!slot) {
            for (let s = 1; s <= MAX_PLAYERS; s++) {
                const p = this.players[s];
                if (p && !p.sock && this.now() - p.leftAt > 60000) { delete this.players[s]; delete this.keepFor[s]; this._toCar({ t: 'leave', p: s, gone: true }); slot = s; break; }
            }
        }
        if (!slot) {
            try { sock.send(JSON.stringify({ t: 'full' })); sock.close(4001, 'room full'); } catch (e) { /* gone */ }
            return 0;
        }
        const old = this.players[slot];
        if (old && old.sock && old.sock !== sock) { try { old.sock.close(4002, 'opened again'); } catch (e) { /* gone */ } }
        const back = !!old;
        const p = { pid, name: cleanName(name !== undefined ? name : old && old.name, slot), sock, leftAt: 0 };
        this.players[slot] = p;
        try { sock.send(JSON.stringify({ t: 'you', p: slot, name: p.name, color: COLORS[slot - 1], host: !!this.car })); } catch (e) { /* gone */ }
        if (this.keepAll) this._send(slot, this.keepAll);
        if (this.keepFor[slot]) this._send(slot, this.keepFor[slot]);
        this._toCar({ t: 'join', p: slot, name: p.name, color: COLORS[slot - 1], back });
        return slot;
    }

    phoneMessage(slot, text) {
        const p = this.players[slot];
        if (!p) return;
        if (typeof text !== 'string' || text.length > MAX_MSG) return;
        let m;
        try { m = JSON.parse(text); } catch (e) { return; }
        if (!m || typeof m !== 'object' || Array.isArray(m)) return;
        if (m.t === 'ping') { this._send(slot, JSON.stringify({ t: 'pong', c: m.c })); return; }
        if (m.t === 'name') { p.name = cleanName(m.name, slot); this._toCar({ t: 'name', p: slot, name: p.name }); return; }
        if (typeof m.t !== 'string' || m.t.length > 16) return;
        m.p = slot;
        this._toCar(m);
    }

    phoneClose(slot, sock) {
        const p = this.players[slot];
        if (!p || (sock && p.sock !== sock)) return;
        p.sock = null; p.leftAt = this.now();
        this._toCar({ t: 'leave', p: slot });
    }

    /** Nobody here for hours: the room can go. */
    idle(ms) {
        const anyone = this.car || Object.keys(this.players).some((s) => this.players[s].sock);
        return !anyone && this.now() - this.lastActive > ms;
    }

    /* ---------- sending ---------- */
    _send(slot, text) {
        const p = this.players[slot];
        if (!p || !p.sock) return;
        try { p.sock.send(text); } catch (e) { /* closing */ }
    }
    _toPhones(m) { const t = JSON.stringify(m); Object.keys(this.players).forEach((s) => this._send(Number(s), t)); }
    _toCar(m) {
        if (!this.car) return;
        try { this.car.write(JSON.stringify(m) + '\n'); } catch (e) { const id = this.car.id; this.carGone(id); }
    }
}

const ALPHA = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
/** A room's name: 8 of the 32 letters and digits (no 0/O/1/I), 40 random bits. */
export function newRoomId(rand) {
    const r = rand(8);
    let s = '';
    for (let i = 0; i < 8; i++) s += ALPHA[r[i] & 31];
    return s;
}
export function cleanRoomId(s) {
    const t = String(s || '').toUpperCase();
    return /^[2-9A-HJ-NP-Z]{8}$/.test(t) ? t : null;
}
/** The car's secret for its room: 32 hex. */
export function newKey(rand) { return Array.from(rand(16), (b) => (b < 16 ? '0' : '') + b.toString(16)).join(''); }
