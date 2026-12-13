'use strict';
/**
 * waze_hud.js - Waze's map on the HUD (robertnisipeanu's Maps on cluster, its app's "Show on: HUD", waze-on-cluster 0.16)
 * inside a window of our HUD (the owner, Dec 13 2026: "Map in a window in our HUD").
 *
 * The tool draws the map as its own video layer on cluster-render's "hud" target (class content, z 0, under our layers,
 * which are z 1-12), sized in % of the HUD's width (the 1088x480 picture's shape kept) and moved from the centre. A HUD
 * can't host its own target (cluster-render: "a host shows other targets, not its own"), so the window is made the
 * other way round: hud.js moves our layout aside and draws the window's frame, and we ask the tool to put its map in
 * it, with the same "hud" commands its app sends on the control socket (control.h):
 *   {"cmd":"hud","hud_width_pct":"34","hud_x":"-136","hud_y":"-68"}
 * The tool keeps them as its settings, so the driver's own size and place are saved first (<dataDir>/waze_hud.json)
 * and given back once our window no longer wants the map (our HUD off, the tool's HUD map off, the app stopping). A
 * change seen in the status that we didn't send (the driver in the Waze app, a driver profile) becomes the driver's
 * own, and the window's is sent again.
 *
 * The status file (rewritten about once a second) says "hud" 0|1, "hud_state" (off, disabled, idle, starting,
 * showing...), "hud_width_pct", "hud_x", "hud_y". The control socket has one owner: while the Waze app's page is
 * open it is "busy", and we try again later.
 *
 *   const wh = new WazeHud({ status, control, dataDir }, log, onChange)
 *   wh.start() / wh.stop()
 *   wh.showing()        the map is on the HUD now (on, and the phone's map live), with a few seconds' grace
 *   wh.enabled()        the map on the HUD is turned on (the phone's map there or not): our window keeps its place
 *   wh.place(p)         p { pct, x, y }: where our window wants it; null: give the driver's own back
 *   wh.setOn(on)        turn the tool's map on the HUD on or off ({"cmd":"hud","on":"1"|"0"}, as its app's "Show on: HUD";
 *                       the tool keeps it); wh.pendingOn(): asked, not done yet. onChange is called on the first status
 *                       too, so the HUD's setting can follow what the tool says.
 * Plain Node 8 (the car's 8.16.2).
 */
const fs = require('fs');
const net = require('net');
const path = require('path');

const STATUS_PATH = '/run/waze-on-cluster/status.json';
const CONTROL_PATH = '/dev/shm/waze-on-cluster/ctl.sock';
const POLL_MS = 1000;
const STALE_MS = 10000;          // a status file older than this: the tool isn't running
const RETRY_MS = 5000;           // between two sends (busy, error, or the status not showing it yet)
const LINGER_MS = 800;           // connected this long after the command (its answer), then closed
const OFF_GRACE_MS = 4000;       // the map gone this long before our HUD takes its room back (a reconnect, a pop-up)
const SETTLE_MS = 3000;
const RELEASE_MS = 3000;         // the window let go this long before the driver's own size goes back (start-up blips)          // after a send, the status may round or clamp what we sent: what it says then is ours
const LIVE = { showing: true, starting: true, frozen: true };

class WazeHud {
    /** opts: { status, control, dataDir }; env WAZE_STATUS / WAZE_CTL override the paths (the bench's fake). */
    constructor(opts, log, onChange) {
        opts = opts || {};
        this.statusPath = process.env.WAZE_STATUS || opts.status || STATUS_PATH;
        this.controlPath = process.env.WAZE_CTL || opts.control || CONTROL_PATH;
        this.memo = opts.dataDir ? path.join(opts.dataDir, 'waze_hud.json') : null;
        this.log = log;
        this.onChange = onChange || (() => {});
        this.st = null;              // { hud, state, pct, x, y } from the status file, null: none
        this.on = false;             // showing(), with the grace
        this.offSince = 0;
        this.want = null;            // { pct, x, y } or null
        this.own = null;             // the driver's own { pct, x, y }, while ours is set
        this.ours = null;            // what the status said once ours was taken (rounded, clamped)
        this.sentAt = 0;
        this.sending = false;
        this.nextTry = 0;
        this.problem = null;
        this.wantOn = null;          // true / false: the map on the HUD asked on / off, until the status says so
        try { const m = JSON.parse(fs.readFileSync(this.memo, 'utf8')); if (m && m.own) this.own = WazeHud._p(m.own); } catch (e) { /* none */ }
    }

    start() {
        this.timer = setInterval(() => this._poll(), POLL_MS);
        this._poll();
    }

    /** Stop polling; the driver's own size and place back (best effort: the process may be exiting). */
    stop() {
        clearInterval(this.timer);
        this.want = null;
        if (this.own && this.st && !WazeHud._same(this.st, this.own)) this._send(this.own, 'the driver\'s own back (stopping)');
    }

    showing() { return this.on; }
    /** The map on the HUD is turned on in Maps on cluster (shown or not: the phone's map may come and go). */
    enabled() { return !!(this.st && this.st.hud); }
    /** Whether the tool reports at all (running, its status read). */
    known() { return !!this.st; }
    /** Turn the tool's map on the HUD on or off. */
    setOn(on) {
        on = !!on;
        if (this.st && this.st.hud === on) { this.wantOn = null; return; }
        this.wantOn = on;
        this.nextTry = 0;
        this._sync();
    }
    pendingOn() { return this.wantOn !== null; }

    /** Where our window wants the map ({ pct, x, y }), or null (the driver's own back). */
    place(p) {
        p = p ? WazeHud._p(p) : null;
        if (WazeHud._same(p, this.want) && !!p === !!this.want) return;
        // let go: the driver's own back only if it stays let go (on the owner's car, Dec 13 2026, each start gave his 60 % back
        // for a second and then asked for the window again: the map jumped)
        if (!p && this.want) this.releaseAt = Date.now() + RELEASE_MS;
        this.want = p;
        this.ours = null;
        this.nextTry = 0;
        this._sync();
    }

    static _p(o) { return { pct: Math.round(Number(o.pct) || 0), x: Math.round(Number(o.x) || 0), y: Math.round(Number(o.y) || 0) }; }
    static _same(a, b) { return !!a && !!b && a.pct === b.pct && a.x === b.x && a.y === b.y; }
    static _txt(p) { return p ? (p.pct ? p.pct + ' %' : 'its own size') + ', moved ' + p.x + ',' + p.y : 'none'; }

    _poll() {
        fs.stat(this.statusPath, (err, st) => {
            if (err || Date.now() - st.mtime.getTime() > STALE_MS) return this._update(null);
            fs.readFile(this.statusPath, 'utf8', (e, txt) => {
                // a read while the tool rewrites the file (cut short, not JSON yet) is skipped, not taken for the tool
                // gone: on the owner's car (Dec 13 2026) one such read a second after the start made the map on the
                // HUD look turned off, gave the driver's own size back and then asked for the window again
                let j = null;
                try { j = e ? null : JSON.parse(txt); } catch (x) { j = null; }
                if (!j || typeof j !== 'object') return;
                const s = j.hud === undefined ? null :
                    { hud: j.hud === 1, state: String(j.hud_state || ''), pct: Number(j.hud_width_pct) || 0, x: Number(j.hud_x) || 0, y: Number(j.hud_y) || 0 };
                this._update(s);
            });
        });
    }

    _update(s) {
        const was = this.st;
        this.st = s;
        if (s && was && s.hud !== was.hud) this.log.info('waze HUD: the map on the HUD turned ' + (s.hud ? 'on' : 'off') + ' in Maps on cluster');
        const live = !!(s && s.hud && LIVE[s.state]);
        const now = Date.now();
        let on = this.on;
        if (live) { on = true; this.offSince = 0; } else if (this.on) {
            if (!this.offSince) this.offSince = now;
            if (now - this.offSince >= OFF_GRACE_MS || !s || !s.hud) on = false;
        }
        // the first status after the start (or after the tool came back): no give-back until the HUD has had RELEASE_MS to
        // say what it wants (the owner's car, 1.9.58, Dec 13 2026: the first read gave his 60 % back before the HUD asked for
        // its window, and the map jumped for 3 s at every start)
        if (!was && s) this.releaseAt = Math.max(this.releaseAt || 0, Date.now() + RELEASE_MS);
        const turned = !!(was && was.hud) !== !!(s && s.hud) || (!was && !!s);
        if (s && this.wantOn !== null && s.hud === this.wantOn) { this.log.info('waze HUD: the map on the HUD is ' + (s.hud ? 'on' : 'off')); this.wantOn = null; }
        if (turned && on === this.on) setImmediate(() => this.onChange());     // turned on or off, not shown yet: our wish
        if (on !== this.on) {
            this.on = on;
            this.log.info('waze HUD: ' + (on ? 'the map shows on the HUD (' + s.state + ', ' + WazeHud._txt(s) + ')' : 'the map left the HUD' + (s ? ' (' + (s.hud ? s.state : 'turned off') + ')' : ' (Maps on cluster not running)')));
            setImmediate(() => this.onChange());
        }
        this._sync();
    }

    _sync() {
        const s = this.st;
        if (this.sending || !s || Date.now() < this.nextTry) return;
        if (this.wantOn !== null && s.hud !== this.wantOn) { this._send({ on: this.wantOn }, 'turned ' + (this.wantOn ? 'on' : 'off')); return; }
        if (this.want) {
            if (WazeHud._same(s, this.want) || WazeHud._same(s, this.ours)) {
                if (!this.ours) this.ours = WazeHud._p(s);
                return;
            }
            if (this.sentAt && Date.now() - this.sentAt < SETTLE_MS) {
                // what the tool made of ours (rounded or held inside the HUD): ours from now on
                if (!this.ours && this.lastSent && WazeHud._same(this.lastSent, this.want)) { this.ours = WazeHud._p(s); this.log.info('waze HUD: the tool placed it at ' + WazeHud._txt(s)); return; }
            }
            // not ours: the driver's (first time, or changed in the Waze app since)
            if (!this.own || this.ours) {
                this.own = WazeHud._p(s);
                this._save();
                this.log.info('waze HUD: the driver\'s own map on the HUD kept (' + WazeHud._txt(this.own) + ')');
            }
            this.ours = null;
            this._send(this.want, 'in our HUD\'s window');
        } else if (this.own) {
            if (this.releaseAt && Date.now() < this.releaseAt) return;
            if (WazeHud._same(s, this.own)) { this.own = null; this._save(); this.log.info('waze HUD: the driver\'s own map on the HUD is back'); return; }
            this._send(this.own, 'the driver\'s own back');
        }
    }

    _save() {
        if (!this.memo) return;
        try { fs.writeFileSync(this.memo, JSON.stringify({ own: this.own })); } catch (e) { this.log.warn('waze HUD: cannot save ' + this.memo + ' (' + e.message + ')'); }
    }

    _send(p, why) {
        this.sending = true;
        this.nextTry = Date.now() + RETRY_MS;
        let answer = '', done = false;
        const sock = net.connect(this.controlPath);
        const finish = (problem) => {
            if (done) return;
            done = true;
            clearTimeout(t);
            try { sock.destroy(); } catch (e) { /* closed */ }
            this.sending = false;
            if (/"reason"\s*:\s*"busy"/.test(answer)) problem = 'busy';
            if (p.on !== undefined) {
                if (problem && problem !== this.problem) this.log.info('waze HUD: map on the HUD ' + why + ' not sent (' + problem + '), trying again every ' + RETRY_MS / 1000 + ' s');
                if (!problem) { this.nextTry = Date.now() + 1500; this.log.info('waze HUD: map on the HUD asked ' + why); }
                this.problem = problem || null;
                return;
            }
            if (problem) {
                if (problem !== this.problem) this.log.info('waze HUD: map ' + why + ' not sent (' + problem + '), trying again every ' + RETRY_MS / 1000 + ' s');
            } else {
                this.lastSent = p;
                this.sentAt = Date.now();
                this.nextTry = Date.now() + 1500;          // the status takes a second to say so
                this.log.info('waze HUD: map asked ' + why + ': ' + WazeHud._txt(p));
            }
            this.problem = problem || null;
        };
        const t = setTimeout(() => finish(null), LINGER_MS + 1000);
        sock.setEncoding('utf8');
        sock.on('data', (d) => { if (answer.length < 4096) answer += d; });
        sock.on('error', (e) => finish(e.code || e.message));
        sock.on('close', () => finish(null));
        sock.on('connect', () => {
            sock.write(JSON.stringify(p.on !== undefined ? { cmd: 'hud', on: p.on ? '1' : '0' } : { cmd: 'hud', hud_width_pct: String(p.pct), hud_x: String(p.x), hud_y: String(p.y) }) + '\n');
            setTimeout(() => { try { sock.end(); } catch (e) { /* closed */ } }, LINGER_MS);
        });
    }
}

module.exports = WazeHud;
