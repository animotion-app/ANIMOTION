'use strict';
/**
 * Arabic-script song titles for our menu's media page (the owner's car, Dec 27 2026: a song with an Arabic title showed
 * "No media", its letters all dropped). The baked fonts om_title_ar and om_text_ar (tools/bake_ar_fonts.py) hold every
 * letter in its joined shapes at private code points (BASE + 4 x letter + shape); visual() turns a title into those, in
 * the order they are drawn left to right:
 *   - each letter takes the shape its neighbours ask for (alone, starting, between, ending), lam + alef their one shape;
 *   - runs are laid out right to left, Latin words and numbers inside them left to right (a small bidi: letters decide,
 *     spaces and signs follow what is on both their sides, else the title's own direction, its first letter's).
 * Vowel marks are dropped, Arabic numerals shown as 0-9. Node 8 syntax.
 */
const BASE = 0xE000, ISO = 0, INI = 1, MED = 2, FIN = 3;
// letters that join on both sides, then those that only join the letter before them, then those that never join.
// The order is the fonts': tools/bake_ar_fonts.py reads it from here
const DUAL = '\u0626\u0628\u062a\u062b\u062c\u062d\u062e\u0633\u0634\u0635\u0636\u0637\u0638\u0639\u063a\u0641\u0642\u0643\u0644\u0645\u0646\u0647\u064a\u0649\u067e\u0679\u0686\u06a9\u06af\u06cc\u06be\u06c1';
const RIGHT = '\u0622\u0623\u0624\u0625\u0627\u0629\u062f\u0630\u0631\u0632\u0648\u0671\u0688\u0691\u0698\u06ba\u06c2\u06d2';
const NONE = '\u0621\u061f\u060c\u061b';
const LAM = '\u0644', LIG = ['\u0627', '\u0623', '\u0625', '\u0622'];       // lam + these: one shape each, joining as RIGHT
const LETTERS = DUAL + RIGHT + NONE;
const MARKS = /[\u0610-\u061a\u0640\u064b-\u065f\u0670\u06d6-\u06ed\u200c-\u200f\u202a-\u202e\u2066-\u2069]/g;
const MIRROR = { '(': ')', ')': '(', '[': ']', ']': '[', '<': '>', '>': '<', '{': '}', '}': '{' };

const code = (i, shape) => String.fromCharCode(BASE + i * 4 + shape);
/** Whether s has letters these fonts draw. */
function has(s) { return /[\u0621-\u064a\u0671-\u06d3]/.test(String(s || '')); }

/** One right-to-left run, in reading order -> its shapes in reading order. */
function shape(run) {
    const items = [];
    for (let i = 0; i < run.length; i++) {
        const lig = run[i] === LAM ? LIG.indexOf(run[i + 1]) : -1;
        if (lig >= 0) { items.push({ n: LETTERS.length + lig, kind: 'R' }); i++; continue; }
        const n = LETTERS.indexOf(run[i]);
        items.push(n < 0 ? { ch: MIRROR[run[i]] || run[i], kind: '' } : { n, kind: DUAL.indexOf(run[i]) >= 0 ? 'D' : RIGHT.indexOf(run[i]) >= 0 ? 'R' : '' });
    }
    return items.map((it, i) => {
        if (it.ch !== undefined) return it.ch;
        const prev = items[i - 1], next = items[i + 1];
        const before = !!it.kind && !!prev && prev.kind === 'D', after = it.kind === 'D' && !!next && (next.kind === 'D' || next.kind === 'R');
        return code(it.n, before ? (after ? MED : FIN) : after ? INI : ISO);
    });
}

/** The title as it is drawn from left to right, for the _ar fonts. */
function visual(s) {
    let t = String(s || '');
    if (t.normalize) t = t.normalize('NFKC');
    t = t.replace(MARKS, '').replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x6f0))
        .replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, '-');
    // Latin accents dropped as everywhere (the Arabic letters stay whole: only marks after a Latin letter go)
    if (t.normalize) t = t.replace(/[\u00c0-\u024f]/g, (c) => c.normalize('NFD').replace(/[\u0300-\u036f]/g, ''));
    const chars = t.split('').filter((c) => LETTERS.indexOf(c) >= 0 || (c >= ' ' && c <= '~'));
    const dir = chars.map((c) => (LETTERS.indexOf(c) >= 0 ? 'R' : /[A-Za-z0-9]/.test(c) ? 'L' : ''));
    const base = dir.find((d) => d) || 'L';
    for (let i = 0; i < dir.length; i++) {
        if (dir[i]) continue;
        let j = i;
        while (j < dir.length && !dir[j]) j++;
        const a = i ? dir[i - 1] : base, b = j < dir.length ? dir[j] : base, d = a === b ? a : base;
        for (; i < j; i++) dir[i] = d;
        i--;
    }
    const runs = [];
    chars.forEach((c, i) => { if (runs.length && runs[runs.length - 1].d === dir[i]) runs[runs.length - 1].c.push(c); else runs.push({ d: dir[i], c: [c] }); });
    const drawn = runs.map((r) => (r.d === 'R' ? shape(r.c).reverse() : r.c).join(''));
    return (base === 'R' ? drawn.reverse() : drawn).join('').replace(/ +/g, ' ').trim();
}

module.exports = { has, visual, DUAL, RIGHT, LETTERS, LIG, LAM, BASE };
