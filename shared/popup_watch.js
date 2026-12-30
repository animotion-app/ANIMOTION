'use strict';
/**
 * Pop-up watch (Custom Clusters, the cluster only): BMW's own pop-ups (Check Control messages: seatbelt, doors; and the
 * head unit's pop-ups it pushes to the cluster) show at the bottom centre of the cluster, under every app's layers.
 * cluster-render (0.8.19 and newer) can open a window through every layer there (PROTOCOL.md "Cut-outs"), and its
 * status lists the slots the cluster reports ("slot 0x202 status 2: 0x1000351 class 0 map 1, ..."). This asks for the
 * status about once a second, keeps the slots the cluster had in its first seconds as the baseline, and calls a pop-up
 * shown while a pop-up slot has content the baseline did not:
 *
 *   - 0x202: where the head unit's pop-ups go on the cluster (cluster-render's notes: the HUD's list pop-ups pushed to
 *     the cluster showed as 0x1000351 in 0x202);
 *   - any other cluster slot (0x1xx, 0x2xx) but the map (0x100), our panel (0x203), the media widget (0x200) and the
 *     assisted driving view (0x111), that turns up or changes content after the baseline.
 *
 * Every change to the slot table is logged (and kept in data/kombi_slots.log, the last 64 KB), so a car where a Check
 * Control message does not show up as a slot can be told from the log, and the slot added. Never throws.
 */
const fs = require('fs');
const path = require('path');

const ASK_MS = 1000;            // a status request this often
const ASK_FAST_MS = 350;        // and this often while opts.fast(): a note is up for 6 s, the window should be open with it
const BASELINE_MS = 15000;      // the slots seen this long after the first answer are the cluster's usual ones
const LINGER_MS = 1200;         // the cut-out stays this long after a pop-up's slot is empty again
const POPUP_SLOTS = [0x202];
// BMW's lists on the HUD (cluster-render's README: the media source list, playlists, recent calls): 0x322, the F Series HUD's
// 0x372. Status 1 or 2 on a car whose HUD is there and on, 0 without one; also 0 for a moment while the car sleeps or locks it
const HUD_LISTS = [0x322, 0x372], HUD_FRESH_MS = 30000;
const NOT_POPUPS = [0x100, 0x111, 0x200, 0x203];
// BMW's road name at the bottom middle (0x1000313, the owner's X3 M, Dec 29 2026): status 2 while it shows, 0 while anything else has
// that place: a Check Control message, the seat belts, or a short note no list has ("Steering wheel heating activated.", Dec 30: 6 to
// 8 s each time, five in his log of that morning). opts.road(on) with every answer, null from a cluster-render that names no such slot
const ROAD_SLOT = 0x102;
const LOG_MAX = 64 * 1024;

/** "slot 0x202 status 2: 0x1000351 class 0 map 1, 0x..." lines of a status text -> Map slot -> { status, contents[] } */
function parseSlots(text) {
    const out = new Map();
    String(text || '').split('\n').forEach((line) => {
        const m = /^\s*slot (0x[0-9a-f]+) status (\d+)\s*:?\s*(.*)$/i.exec(line);
        if (!m) return;
        const contents = [];
        String(m[3]).split(',').forEach((r) => { const c = /(0x[0-9a-f]+)/i.exec(r); if (c) contents.push(parseInt(c[1], 16)); });
        out.set(parseInt(m[1], 16), { status: +m[2], contents, text: m[3].trim() });
    });
    return out;
}
const hex = (n) => '0x' + n.toString(16);

class PopupWatch {
    /**
     * opts: ask() sends a status request; cut(on) opens (true) or closes (false) the window; log; dataDir; enabled()
     * says whether the watch runs (the setting).
     */
    constructor(opts) {
        this.o = opts;
        this.log = opts.log;
        this.file = path.join(opts.dataDir || '.', 'kombi_slots.log');
        this.timer = null; this.t0 = 0; this.baseline = new Map(); this.last = null;
        this.shown = false; this.slot = 0; this.lastSeen = 0; this.answers = 0; this.waiting = false;
    }
    start() {
        if (this.timer) return;
        let last = 0;
        this.timer = setInterval(() => {
            const now = Date.now(), fast = !!this.o.fast && this.o.fast() && !this.waiting;
            if (!fast && now - last < ASK_MS - 100) return;
            last = now;
            try { this._tick(); } catch (e) { this.log.warn('pop-up watch: ' + e); }
        }, ASK_FAST_MS);
    }
    stop() {
        if (this.timer) clearInterval(this.timer);
        this.timer = null;
        this._set(false, 0);
    }
    /** A status request of ours is out: its answer is ours to read (and not worth the whole text in the log). */
    expecting() { return this.waiting; }
    _tick() {
        if (!this.o.enabled()) { this._set(false, 0); if (!this.o.report || !this.o.report()) return; }
        this.waiting = true;
        this.o.ask();
        if (this.shown && Date.now() - this.lastSeen > LINGER_MS) this._set(false, 0);
    }
    /** The answer to a status request. */
    onStatus(text) {
        this.waiting = false;
        const on = this.o.enabled();
        if (!on && !(this.o.report && this.o.report())) return;
        const slots = parseSlots(text);
        if (!slots.size) return;           // an older service, the bench: no slot lines
        const now = Date.now();
        if (!this.answers++) this.t0 = now;
        this._logChanges(slots);
        this.at = now;
        if (HUD_LISTS.some((k) => slots.has(k) && slots.get(k).status > 0)) this.hudAt = now;
        // 0x202: where BMW's own list opens on the cluster (oem_aside.js)
        const l = slots.get(0x202);
        if (l && this.o.list) this.o.list(l.status === 2 && l.contents.some((c) => c));
        const rd = slots.get(ROAD_SLOT);
        if (this.o.road) this.o.road(rd ? rd.status === 2 && rd.contents.some((c) => c) : null);
        if (now - this.t0 < BASELINE_MS) {
            slots.forEach((v, k) => { const b = this.baseline.get(k) || new Set(); v.contents.forEach((c) => b.add(c)); this.baseline.set(k, b); });
            return;
        }
        if (!on) return;
        let popup = 0;
        slots.forEach((v, k) => {
            if (popup || k >= 0x300 || NOT_POPUPS.indexOf(k) >= 0 || !v.status) return;
            const base = this.baseline.get(k) || new Set();
            if (v.contents.some((c) => c && !base.has(c)) || (POPUP_SLOTS.indexOf(k) >= 0 && v.contents.length && !base.size)) popup = k;
        });
        if (popup) { this.lastSeen = now; this._set(true, popup); }
    }
    _set(on, slot) {
        if (on === this.shown && (!on || slot === this.slot)) return;
        this.shown = on; this.slot = slot;
        this.log.info(on ? 'pop-up watch: slot ' + hex(slot) + ' shows a pop-up: the theme opens a window for it' : 'pop-up watch: no pop-up');
        try { this.o.cut(on); } catch (e) { this.log.warn('pop-up watch: ' + e); }
    }
    _logChanges(slots) {
        const lines = [];
        slots.forEach((v, k) => { const p = this.last && this.last.get(k); if (!p || p.text !== v.text || p.status !== v.status) lines.push('slot ' + hex(k) + ' status ' + v.status + ': ' + v.text); });
        if (this.last) this.last.forEach((v, k) => { if (!slots.has(k)) lines.push('slot ' + hex(k) + ' gone'); });
        this.last = slots;
        if (!lines.length) return;
        const stamp = new Date().toISOString();
        lines.forEach((l) => this.log.info('cluster slots: ' + l));
        try {
            let size = 0;
            try { size = fs.statSync(this.file).size; } catch (e) { /* new */ }
            if (size > LOG_MAX) { const keep = fs.readFileSync(this.file, 'utf8').slice(-LOG_MAX / 2); fs.writeFileSync(this.file, keep); }
            fs.appendFileSync(this.file, lines.map((l) => stamp + ' ' + l).join('\n') + '\n');
        } catch (e) { /* read-only: the log has it */ }
    }
    /** BMW's lists open on the HUD (true) or, with no HUD or it off, on the cluster (false); null: the car has not said. */
    hudLists() {
        const now = Date.now();
        if (this.hudAt && now - this.hudAt < HUD_FRESH_MS) return true;
        return this.at && now - this.at < HUD_FRESH_MS ? false : null;
    }
    /** For the status line. */
    info() {
        if (!this.answers) return 'pop-up watch: no slot report yet';
        return this.shown ? 'pop-up showing (slot ' + hex(this.slot) + ')' : 'pop-up watch on (' + (this.last ? this.last.size : 0) + ' slots)';
    }
}

module.exports = { PopupWatch, parseSlots };
