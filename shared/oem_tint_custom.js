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
 * Plain Node 8 (the car's 8.16.2).
 */
const fs = require('fs');
const path = require('path');

const MW = 960, MH = 360;
const FILE = 'oem_mask.bin', META = 'oem_mask.json';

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

class TintCustom {
    constructor(dataDir, log) {
        this.dir = dataDir || '.';
        this.log = log;
        this.cur = null;
        this.version = 0;
        this._load();
    }
    _load() {
        try {
            const m = JSON.parse(fs.readFileSync(path.join(this.dir, META), 'utf8'));
            const mask = fs.readFileSync(path.join(this.dir, FILE));
            const v = TintCustom.check(mask, m);
            if (v) { this.log.warn('bmw colour: the owner\'s own mask is broken (' + v + '): the standard one instead'); return; }
            this.cur = { mask: m.pads ? mask : padNumbers(mask, [m.speed, m.right === 'power' ? null : m.rev]), pad: PAD, speed: m.speed, rev: m.right === 'power' ? null : m.rev, right: m.right === 'power' ? 'power' : 'rev', speedTop: m.speedTop, revTop: m.revTop || 8, at: m.at || 0 };
            this.version++;
            this.log.info('bmw colour: the owner\'s own mask (from their photo, ' + m.speed.length + ' speed numbers to ' + m.speedTop
                + (m.right === 'power' ? ', a hybrid\'s power meter on the right)' : ', ' + m.rev.length + ' rev numbers to ' + m.revTop + 'k)'));
        } catch (e) { /* none: the standard mask */ }
    }
    /** Why the mask and its numbers can't be used (a reason) or null. */
    static check(mask, h) {
        if (!Buffer.isBuffer(mask) || mask.length !== MW * MH) return 'the mask is the wrong size: update the phone page';
        const power = h && h.right === 'power';
        if (!h || !cleanPath(h.speed) || (!power && !cleanPath(h.rev))) return 'the dials\' numbers did not come through';
        if (!(typeof h.speedTop === 'number' && h.speedTop >= 40 && h.speedTop <= 400)) return 'the speedo\'s top number is not one a dash has (40 to 400)';
        if (!power && !(typeof h.revTop === 'number' && h.revTop >= 3 && h.revTop <= 12)) return 'the rev counter\'s top number is not one a dash has (3 to 12)';
        return null;
    }
    /** The owner's mask and scales ({ mask, speed, rev, speedTop, revTop }) or null (the standard one). */
    get() { return this.cur; }
    /** The phone sent one: kept (null) or why not. */
    save(mask, h) {
        const why = TintCustom.check(mask, h);
        if (why) return 'The car could not use it: ' + why;
        const power = h.right === 'power';
        const meta = { speed: cleanPath(h.speed), rev: power ? null : cleanPath(h.rev), right: power ? 'power' : 'rev', speedTop: h.speedTop, revTop: power ? null : h.revTop, pads: h.pads ? 1 : 0, at: Date.now() };
        try {
            const tmp = path.join(this.dir, FILE + '.tmp');
            fs.writeFileSync(tmp, mask); fs.renameSync(tmp, path.join(this.dir, FILE));
            fs.writeFileSync(path.join(this.dir, META + '.tmp'), JSON.stringify(meta)); fs.renameSync(path.join(this.dir, META + '.tmp'), path.join(this.dir, META));
        } catch (e) { this.log.warn('bmw colour: could not keep the owner\'s mask: ' + e.message); return 'The car could not keep it'; }
        this.cur = { mask: meta.pads ? Buffer.from(mask) : padNumbers(mask, [meta.speed, meta.rev]), pad: PAD, speed: meta.speed, rev: meta.rev, right: meta.right, speedTop: meta.speedTop, revTop: meta.revTop || 8, at: meta.at };
        this.version++;
        this.log.info('bmw colour: the owner\'s own mask kept (' + meta.speed.length + ' speed numbers to ' + meta.speedTop
            + (power ? ', a hybrid\'s power meter on the right)' : ', ' + meta.rev.length + ' rev numbers to ' + meta.revTop + 'k)'));
        return null;
    }
    /** Back to the standard mask. */
    clear() {
        [FILE, META].forEach((f) => { try { fs.unlinkSync(path.join(this.dir, f)); } catch (e) { /* gone */ } });
        if (this.cur) { this.cur = null; this.version++; this.log.info('bmw colour: back to the standard mask'); }
    }
}

module.exports = { TintCustom, padNumbers, PAD, cleanPath, MW, MH };
