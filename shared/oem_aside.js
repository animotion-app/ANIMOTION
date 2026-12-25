'use strict';
/**
 * oem_aside.js - BMW colour steps aside for BMW's own lists (ANIMOTION 1.9.125; a 1 Series customer, Dec 25 2026: "when I
 * use the scroll wheel, the original BMW radio station list appears for about one second and then disappears before I can
 * select a station").
 *
 * The cluster takes BMW's right-hand area (its media widget, slot 0x200, where the station and media lists open) off screen
 * while any layer of ours is on the panel, and puts it back as soon as ours is gone (cluster-render's README, "Preloading").
 * So while the steering wheel's scroll wheel is used the colour and our right-hand menu hide (oem_tint.js, oem_menu.js:
 * kept made, only not shown, so they are back without sending anything again), and come back once it has been left alone.
 * Only without a HUD: where there is one BMW opens those lists on it (popup_watch.js hudLists(), from the cluster's own slot
 * report; a car that has not said counts as one without).
 * What the owner's X3 M said with its HUD off (Dec 25 2026, his log and film of 1.9.127): the list opens 0.3 to 1 s after the
 * wheel turns, in slot 0x202 (status 2; 1 again when it closes), and closes by itself about 8 s after the last turn. So the
 * colour is back as soon as that slot says closed, and stays away while it says open, however long the list is used; the
 * times below are for a car whose list does not show there.
 *
 * The wheel (de.bmw.infotainment.controlelements.SteeringWheelPushButton, the unit's catalogue): statusRotarySteps
 * operationStepsKnurlSteeringWheel (0..254, 255 = none) and statusRotaryPress operationPushButtonKnurlSteeringWheel (0 not
 * pressed, 1 pressed, 3 = none). The steps rest at 127 (the X3 M: 126, 125 one way, 128 on the other). A change to anything
 * else counts, and a value the car says again counts only a few times: a wheel left alone can never keep the colour away.
 * Plain Node 8 (the car's 8.16.2).
 */
const TURN_MS = 10000;      // aside this long after the last turn (or a press that opens a list)
const PRESS_MS = 5000;      // after a press in a list (a station picked)
const OPEN_MS = 3000;       // while the car says the list is open: at least this much longer, each time it says so
const MOST_MS = 180000;     // never aside longer than this in one go
const LEAST_MS = 6000;      // aside at least this long in all, unless the list has opened and closed
const REPEATS = 10;         // the same steps value said again counts this often at most
const LOG_MAX = 60;         // raw values logged

class OemAside {
    /** opts: { log, on () => bool (the setting), hud () => true when BMW's lists open on the HUD (null: not known), changed () (aside or back) } */
    constructor(opts) {
        this.o = opts;
        this.log = opts.log;
        this.until = 0;
        this.since = 0;
        this.t = null;
        this.seen = false;      // the car has said the list is open, this time aside
        this.last = null;       // the steps' last value
        this.same = 0;
        this.down = null;
        this.logged = 0;
    }
    active() { return this.t !== null; }
    /** statusRotarySteps: a turn when the value changes (not back to 0, not the first one heard). */
    steps(v) {
        const n = OemAside.num(v && typeof v === 'object' ? v.operationStepsKnurlSteeringWheel : v);
        if (n === null || n < 0 || n >= 255) return;
        const was = this.last;
        this.last = n;
        if (was === null) { this._say('steps ' + n + ' at the start'); return; }
        if (n === was) {
            if (OemAside.rest(n) || !this.active() || ++this.same > REPEATS) return;
        } else { this.same = 0; this._say('steps ' + was + ' -> ' + n); }
        if (OemAside.rest(n)) return;
        this._hold(TURN_MS, 'turned');
    }
    /** statusRotaryPress: a press opens a list, or picks in the one that is open. */
    press(v) {
        const r = v && typeof v === 'object' ? v.operationPushButtonKnurlSteeringWheel : v;
        const n = typeof r === 'string' && /GEDRUECKT/i.test(r) ? 1 : typeof r === 'string' && /KEINE/i.test(r) ? 0 : OemAside.num(r);
        if (n !== 0 && n !== 1) return;
        const was = this.down;
        this.down = n;
        if (was === null || n === was) return;
        this._say(n ? 'pressed' : 'let go');
        if (n) this._hold(this.active() ? PRESS_MS : TURN_MS, 'pressed');
    }
    static rest(n) { return n === 127 || n === 0; }
    /** The cluster's slot report, about once a second: BMW's list open on the cluster (popup_watch.js). */
    list(open) {
        if (!this.active()) return;
        const now = Date.now();
        if (open) {
            if (!this.seen) this.log.info('bmw colour: BMW\'s list is open on the cluster');
            this.seen = true;
            if (now - this.since < MOST_MS && this.until < now + OPEN_MS) this._until(now + OPEN_MS);
        } else if (this.seen) { this.log.info('bmw colour: BMW\'s list closed'); this._back(); }
    }
    static num(v) { const n = typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v) : v; return typeof n === 'number' && isFinite(n) ? n : null; }
    _say(s) { if (this.logged++ < LOG_MAX) this.log.info('scroll wheel: ' + s); }
    _hold(ms, why) {
        if (!this.o.on()) return;
        // BMW's lists open on the HUD where there is one: nothing to make room for on the cluster
        if (!this.active() && this.o.hud && this.o.hud() === true) {
            if (!this.saidHud) { this.saidHud = true; this.log.info('bmw colour: stays, BMW\'s lists open on this car\'s HUD'); }
            return;
        }
        const now = Date.now(), fresh = !this.active();
        if (fresh) { this.since = now; this.seen = false; }
        this._until(Math.max(now + ms, this.since + LEAST_MS));
        if (fresh) { this.log.info('bmw colour: aside for BMW\'s own list (the scroll wheel ' + why + ')'); this._changed(); }
    }
    _until(at) { this.until = at; clearTimeout(this.t); this.t = setTimeout(() => this._back(), at - Date.now()); }
    _back() {
        clearTimeout(this.t); this.t = null;
        this.log.info('bmw colour: back after ' + ((Date.now() - this.since) / 1000).toFixed(1) + ' s');
        this._changed();
    }
    _changed() { try { this.o.changed(); } catch (e) { this.log.warn('bmw colour aside: ' + (e && e.message)); } }
    stop() { clearTimeout(this.t); this.t = null; }
}

module.exports = { OemAside, TURN_MS, PRESS_MS, LEAST_MS, OPEN_MS };
