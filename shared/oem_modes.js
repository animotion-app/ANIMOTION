'use strict';
/**
 * oem_modes.js - BMW dash colour, a setup for each drive mode (ANIMOTION 1.9.125, the owner, Dec 25 2026: "the ability to save
 * presets for different driving modes so maybe someone wants red with bmw hue for sports and then just purple text and no hue
 * for comfort ... and make it suitable for hybrid modes as well").
 *
 * A setup is the BMW colour tab's five choices: the colour, the style, the preset and Hue's two colours. The settings
 * themselves stay the setup for every mode; a mode with one of its own (picked on the tab with that mode's button) uses
 * that instead. Kept in the data folder (oem_modes.json), nothing there until a mode gets its own, so an app updated from
 * an older one looks the same as before.
 *
 * A mode without its own looks where the themes do: Sport Plus to Sport, Hybrid and Electric to Comfort (Hybrid Eco Pro to
 * Eco Pro), then the setup for every mode.  Plain Node 8 (the car's 8.16.2).
 */
const fs = require('fs');
const path = require('path');

const KEYS = ['oemTint', 'oemStyle', 'oemPreset', 'oemFadeA', 'oemFadeB'];
const SLOTS = [['comfort', 'Comfort'], ['sport', 'Sport'], ['sportplus', 'Sport Plus'], ['eco', 'Eco Pro'], ['hybrid', 'Hybrid'], ['electric', 'Electric']];
const NAMES = {}; SLOTS.forEach((s) => { NAMES[s[0]] = s[1]; });
const FILE = 'oem_modes.json';

/** The car's mode as a slot ('comfort' ...), or '' before the car has said. */
function slotOf(mode, variant, phev) {
    if (phev === 'hybrid' || phev === 'electric') return phev;
    if (mode === 'sport') return variant === 'plus' ? 'sportplus' : 'sport';
    return mode === 'comfort' || mode === 'eco' ? mode : '';
}

class OemModes {
    /** ok (key, v) => bool: a value the setting takes */
    constructor(dataDir, log, ok) {
        this.file = path.join(dataDir || '.', FILE);
        this.log = log;
        this.ok = ok;
        this.kept = {};
        try {
            const d = JSON.parse(fs.readFileSync(this.file, 'utf8'));
            SLOTS.forEach((s) => { const c = this._clean(d && d[s[0]]); if (c) this.kept[s[0]] = c; });
            const n = Object.keys(this.kept);
            if (n.length) this.log.info('bmw colour: own setups for ' + n.map((k) => NAMES[k]).join(', '));
        } catch (e) { if (e.code !== 'ENOENT') this.log.warn('bmw colour: the drive modes\' setups are not readable (' + e.message + '): the one for every mode'); }
    }
    /** A setup with only values the settings take; null when there is nothing in it. */
    _clean(o) {
        if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
        const out = {};
        KEYS.forEach((k) => { if (o[k] !== undefined && this.ok(k, o[k])) out[k] = o[k]; });
        return Object.keys(out).length ? out : null;
    }
    has(slot) { return !!this.kept[slot]; }
    any() { return Object.keys(this.kept).length > 0; }
    /** The slot whose setup the mode uses: its own, the one it follows, or '' (every mode's). mode: Hybrid Eco Pro follows Eco Pro. */
    used(slot, mode) {
        const chain = slot === 'sportplus' ? ['sportplus', 'sport'] : slot === 'hybrid' || slot === 'electric' ? [slot, mode === 'eco' ? 'eco' : 'comfort'] : [slot];
        return chain.filter((k) => this.kept[k])[0] || '';
    }
    /** A slot's value for a key, or undefined (use the setting's). */
    get(slot, key) { const s = this.kept[slot]; return s ? s[key] : undefined; }
    /** One choice for a mode; base: the setup it starts from (all five), the first time. */
    set(slot, key, v, base) {
        if (!NAMES[slot] || KEYS.indexOf(key) < 0 || !this.ok(key, v)) return false;
        const fresh = !this.kept[slot], s = this.kept[slot] || this._clean(base) || {};
        if (!fresh && s[key] === v) return true;
        s[key] = v;
        this.kept[slot] = s;
        if (fresh) this.log.info('bmw colour: ' + NAMES[slot] + ' has its own setup now');
        return this._save();
    }
    /** The mode back to the setup for every mode. */
    clear(slot) {
        if (!this.kept[slot]) return;
        delete this.kept[slot];
        this.log.info('bmw colour: ' + NAMES[slot] + ' uses the setup for every mode again');
        this._save();
    }
    /** Every setup's values for a key (oem_tint.js: does any use a fade). */
    all(key) { return Object.keys(this.kept).map((k) => this.kept[k][key]); }
    _save() {
        try { fs.writeFileSync(this.file + '.tmp', JSON.stringify(this.kept)); fs.renameSync(this.file + '.tmp', this.file); return true; }
        catch (e) { this.log.warn('bmw colour: a drive mode\'s setup not kept: ' + e.message); return false; }
    }
}

module.exports = { OemModes, SLOTS, NAMES, KEYS, slotOf };
