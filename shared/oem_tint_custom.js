'use strict';
/**
 * oem_tint_custom.js - an owner's own mask for BMW dash colour (ANIMOTION 1.9.111, the owner, Dec 19 2026: "is it possible
 * for people to upload pictures of their clocks and the app can create a accurate colour mask off that").
 *
 * The phone page's Dash colour tab (docs/phone/dashmask.js) makes it from the owner's photo of BMW's own white dash and
 * sends it over the phone link (relay.js, kind 'dashmask'): the mask (960 x 360, one byte a pixel, as oem_tint_mask.js's
 * MASK), each dial's numbers ([fraction, x, y], the needles' path, as its SPEED and REV) and each dial's top number (its
 * scale: a 160 mph speedo, a 7000 rpm rev counter). A plug-in hybrid's right dial is a power meter (Dec 20 2026, a customer's
 * 330e: power % up from a 0 at its middle, CHARGE below), not driven by the revs: right 'power', no rev numbers, and its
 * needle not kept clear (the car has no signal for it). Kept in the app's data folder; while it is there oem_tint.js uses it
 * in place of the built-in mask (made from our own car's photo), and hud.js reads the speed and revs against its scales.
 * The phone's "Back to the standard mask" button takes it away.
 *
 * A plug-in hybrid's dash changes with the drive mode (1.9.123, a customer's 530e, Dec 24 2026: a rev counter in Sport, the
 * power meter in Hybrid and Electric, whose rings are blue), so there is a mask for Hybrid and one for Electric beside the
 * one for every mode (header `mode`): get(slot) gives the mode's own, or the nearest there is. Theirs come with a second
 * plane (`line`): BMW's blue rings, which oem_tint.js takes down to black and draws itself.
 *
 * Plain Node 8 (the car's 8.16.2).
 */
const fs = require('fs');
const path = require('path');

const MW = 960, MH = 360;
const FILE = 'oem_mask.bin', META = 'oem_mask.json';
/**
 * The masks kept: '' for every drive mode; 'sport' for Sport and Sport Plus (1.9.127, a 1 Series customer, Dec 25 2026: his
 * right dial is Power % in Comfort and a rev counter in Sport); a plug-in hybrid's own for Hybrid and Electric; and where each
 * looks when it has none.
 */
const SLOTS = { '': ['', 'sport'], sport: ['sport', ''], hybrid: ['hybrid', 'electric', '', 'sport'], electric: ['electric', 'hybrid', '', 'sport'] };
/** The mask a drive mode uses. */
const maskSlot = (mode, phev) => phev === 'hybrid' || phev === 'electric' ? phev : mode === 'sport' ? 'sport' : '';
const named = (f, slot) => slot ? f.replace('.', '_' + slot + '.') : f;

/** A dial's numbers as sent: 3..25 of [fraction, x, y], from 0 to 1 in order, on the panel. A clean copy, or null. */
function cleanPath(p) {
    if (!Array.isArray(p) || p.length < 3 || p.length > 25) return null;
    const out = [];
    for (let i = 0; i < p.length; i++) {
        const q = p[i];
        if (!Array.isArray(q) || q.length !== 3 || !q.every((v) => typeof v === 'number' && isFinite(v))) return null;
        const f = q[0], x = q[1], y = q[2];
        if (f < 0 || f > 1 || x < 0 || x > 1920 || y < 0 || y > 720) return null;
        if (i && f <= out[i - 1][0]) return null;
        out.push([f, x, y]);
    }
    return out[0][0] === 0 && out[out.length - 1][0] === 1 ? out : null;
}

/** Cells (2 panel px each) a number's colour reaches past its strokes: the phone page's PAD (docs/phone/dashmask.js). */
const PAD = 3;
/**
 * A mask from a phone page before 1.9.122 (no `pads`): its numbers' strokes grown as the page grows them now, so one sent
 * before covers its numbers whole too, without a new photo. Only round each number (a number's size), never the rest.
 */
function padNumbers(mask, paths) {
    const { numberBoxes } = require('./oem_tint'), out = Buffer.from(mask);
    paths.forEach((p) => { if (!p) return; numberBoxes(mask, p, 0).forEach((b) => {
        if (b[0] < 0) return;
        const x0 = Math.max(0, Math.floor((b[0] - b[2]) / 2)), x1 = Math.min(MW - 1, Math.ceil((b[0] + b[2]) / 2)), y0 = Math.max(0, Math.floor((b[1] - b[3]) / 2)), y1 = Math.min(MH - 1, Math.ceil((b[1] + b[3]) / 2));
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
            const v = mask[y * MW + x]; if (v < 96) continue;
            for (let j = -PAD; j <= PAD; j++) for (let i = -PAD; i <= PAD; i++) {
                if (i * i + j * j > PAD * PAD + 1) continue;
                const X = x + i, Y = y + j; if (X < 0 || X >= MW || Y < 0 || Y >= MH) continue;
                if (out[Y * MW + X] < v) out[Y * MW + X] = v;
            }
        }
    }); });
    return out;
}

/** What oem_tint.js and hud.js use of a kept mask (bytes: the mask, then its blue rings if it has them). */
function use(bytes, m, id, slot) {
    const bare = Buffer.from(bytes.slice(0, MW * MH)), power = m.right === 'power', padded = m.pads ? bare : padNumbers(bare, [m.speed, power ? null : m.rev]);
    // the rings' outer edge, for a mask from a phone page before 1.9.127
    const OT = require('./oem_tint'), mask = m.edge ? padded : OT.ringEdge(padded), line = slot !== 'sport' && bytes.length === 2 * MW * MH;
    // a dash laid out as a customer's 118i (1.9.155): its needles' places are known, and the lines along its bottom
    const likeSpeed = OT.dialLike('speed', m.speed), likeRev = !power && OT.dialLike('rev', m.rev);
    const ownSpeed = !line && OT.dialOwn('speed', m.speed), ownRev = !line && !power && OT.dialOwn('rev', m.rev);       // the owner's X3 M
    if (ownSpeed) OT.midLines(mask, 'speed');
    if (ownRev) OT.midLines(mask, 'rev');
    if (likeSpeed && !line) OT.lowLines(mask, 'speed');
    if (likeRev && !line) OT.lowLines(mask, 'rev');
    return { id, name: modeName(slot), mask, likeSpeed, likeRev, ownSpeed, ownRev, line: line ? Buffer.from(bytes.slice(MW * MH)) : null,
        pad: PAD, speed: m.speed, rev: power ? null : m.rev, right: power ? 'power' : 'rev', speedTop: m.speedTop, revTop: m.revTop || 8, at: m.at || 0 };
}
const about = (m) => m.speed.length + ' speed numbers to ' + m.speedTop + (m.right === 'power' ? ', a power meter on the right)' : ', ' + m.rev.length + ' rev numbers to ' + m.revTop + 'k)');
const modeName = (slot) => slot ? ' for ' + ({ sport: 'Sport', hybrid: 'Hybrid', electric: 'Electric' })[slot] + ' mode' : '';

class TintCustom {
    constructor(dataDir, log) {
        this.dir = dataDir || '.';
        this.log = log;
        this.kept = {};         // slot -> use()
        this.n = 0;             // a new number for each mask kept, so a change of mask is seen
        Object.keys(SLOTS).forEach((slot) => this._load(slot));
    }
    _load(slot) {
        try {
            const m = JSON.parse(fs.readFileSync(path.join(this.dir, named(META, slot)), 'utf8'));
            const bytes = fs.readFileSync(path.join(this.dir, named(FILE, slot)));
            const v = TintCustom.check(bytes, Object.assign({}, m, { mode: slot }));
            if (v) { this.log.warn('bmw colour: the owner\'s own mask' + modeName(slot) + ' is broken (' + v + '): not used'); return; }
            this.kept[slot] = use(bytes, m, ++this.n, slot);
            this.log.info('bmw colour: the owner\'s own mask' + modeName(slot) + ' (from their photo, ' + about(m));
        } catch (e) { /* none */ }
    }
    /** Why the mask and its numbers can't be used (a reason) or null. */
    static check(mask, h) {
        const mode = h && h.mode || '';
        if (!Object.prototype.hasOwnProperty.call(SLOTS, mode)) return 'this drive mode is not one the car app knows: update ANIMOTION';
        if (!Buffer.isBuffer(mask) || mask.length !== MW * MH * (mode ? 2 : 1)) return 'the mask is the wrong size: update the phone page';
        const power = h && h.right === 'power';
        if (!h || !cleanPath(h.speed) || (!power && !cleanPath(h.rev))) return 'the dials\' numbers did not come through';
        if (!(typeof h.speedTop === 'number' && h.speedTop >= 40 && h.speedTop <= 400)) return 'the speedo\'s top number is not one a dash has (40 to 400)';
        if (!power && !(typeof h.revTop === 'number' && h.revTop >= 3 && h.revTop <= 12)) return 'the rev counter\'s top number is not one a dash has (3 to 12)';
        return null;
    }
    _slot(slot) { return (SLOTS[slot || ''] || SLOTS['']).filter((k) => this.kept[k])[0]; }
    /** The owner's mask and scales ({ mask, line, speed, rev, speedTop, revTop }) for the drive mode (slot: maskSlot()), or null (the standard one). */
    get(slot) { const k = this._slot(slot); return k === undefined ? null : this.kept[k]; }
    /** A number that changes with the mask get(slot) gives (0: the standard one). */
    version(slot) { const c = this.get(slot); return c ? c.id : 0; }
    /** Any of the masks has BMW's blue rings to draw over. */
    hasLine() { return Object.keys(this.kept).some((k) => !!this.kept[k].line); }
    /** The phone sent one: kept (null) or why not. */
    save(mask, h) {
        const why = TintCustom.check(mask, h);
        if (why) return 'The car could not use it: ' + why;
        const power = h.right === 'power', slot = h.mode || '', F = path.join(this.dir, named(FILE, slot)), M = path.join(this.dir, named(META, slot));
        const meta = { speed: cleanPath(h.speed), rev: power ? null : cleanPath(h.rev), right: power ? 'power' : 'rev', speedTop: h.speedTop, revTop: power ? null : h.revTop, pads: h.pads ? 1 : 0, edge: h.edge ? 1 : 0, at: Date.now() };
        try {
            fs.writeFileSync(F + '.tmp', mask); fs.renameSync(F + '.tmp', F);
            fs.writeFileSync(M + '.tmp', JSON.stringify(meta)); fs.renameSync(M + '.tmp', M);
        } catch (e) { this.log.warn('bmw colour: could not keep the owner\'s mask: ' + e.message); return 'The car could not keep it'; }
        this.kept[slot] = use(mask, meta, ++this.n, slot);
        this.log.info('bmw colour: the owner\'s own mask' + modeName(slot) + ' kept (' + about(meta));
        return null;
    }
    /** Back to the standard mask, in every mode. */
    clear() {
        const had = Object.keys(this.kept).length;
        Object.keys(SLOTS).forEach((slot) => [FILE, META].forEach((f) => { try { fs.unlinkSync(path.join(this.dir, named(f, slot))); } catch (e) { /* gone */ } }));
        this.kept = {};
        if (had) this.log.info('bmw colour: back to the standard mask');
    }
}

module.exports = { TintCustom, maskSlot, padNumbers, PAD, cleanPath, MW, MH };
