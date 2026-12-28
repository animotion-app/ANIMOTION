#!/usr/bin/env node
'use strict';
/**
 * Generates apps/custom_allinone/hud/layouts/fo.json (Fallout, the owner's design for plug-in hybrids) from shared/fodash.js's
 * geometry and the fonts' cell heights (tools/bake_fo_art.py, fo_*).     node tools/gen_fo_cluster.js
 *
 * "showWhen": "wl:..." (hud.js _wl, shared with Wasteland): car a plug-in hybrid; rows / map the Waze window shut or open;
 * m0..m2 the drive mode's look now (Electric, Hybrid, Sport), n0..n2 not it.
 */
const fs = require('fs');
const path = require('path');
const { at, layout: { DL, DR, MAP_RECT } } = require('../shared/fodash');
const HUD = path.join(__dirname, '..', 'apps', 'custom_allinone', 'hud');
const font = (n) => JSON.parse(fs.readFileSync(path.join(HUD, 'fonts', n + '.json')));
const cell = (n) => font(n).cellHeight;
const adv = (n) => Math.max.apply(null, Object.keys(font(n).glyphs).filter((c) => /[0-9]/.test(c)).map((c) => font(n).glyphs[c].advance));
const { widgets: stripBar } = require('../shared/stripbar');
const width = (n, s) => { const g = font(n).glyphs; return Array.from(s).reduce((a, c) => a + (g[c] || g[' ']).advance, 0); };
const W = [];
W.push({ id: 'sky', type: 'fosky', class: 'content', z: 0, x: 0, y: 0, w: 1920, h: 660, conn: 0, mapWin: true });
const AMB = ['foAmb', 'foRim', 'foAmbS'], SOFT = ['foSoft', 'foRim', 'foSoft'], DIM = ['foDim', 'foRim', 'foDim'], CY = ['foCyan', 'foRim', 'foAmbS'], GR = ['foGreen', 'foGreenRim', 'foGreen'];
const text = (id, x, y, w, f, txt, look, extra) => {
    const e = Object.assign({ align: 'center' }, extra);
    const x0 = e.align === 'left' ? x : e.align === 'right' ? x - w : x - w / 2;
    W.push(Object.assign({ id, type: 'text', z: 10, x: Math.round(x0), y: Math.round(y - cell(f) / 2), w: Math.round(w), h: cell(f), text: txt,
        font: f, color: look[0], outline: look[1], sportColor: look[2], sportOutline: look[1], glow: false, conn: 1 }, e));
};
// the left dial: the speed, its unit, the fuel at its foot
text('speed', DL[0] - 8, DL[1] - 6, adv('fo_speed') * 3 + 40, 'fo_speed', '{{speed}}', AMB, { type: 'gtext', rate: 100 });
text('unit', DL[0], DL[1] + 58, 90, 'fo_label', '{{u:speedLc}}', SOFT);
text('fuelI', DL[0] - 52, DL[1] + 160, 40, 'wl_icon', 'F', AMB);
text('fuel', DL[0] - 28, DL[1] + 160, 110, 'fo_val', '{{fuelPct}} %', AMB, { align: 'left' });
// the right dial: the gear, what drives the car, its scale, the drive modes, the model
text('gear', DR[0] - 4, DR[1] - 8, 150, 'fo_gear', '{{gearSport}}', AMB);
text('state', DR[0], DR[1] + 56, 180, 'fo_label', '{{wlState}}', CY);
text('scale', DR[0], DR[1] - 106, 220, 'fo_label', '{{wlScale}}', SOFT);
for (let i = 0; i < 3; i++) {                         // the drive modes in a row under the gear, the one the car is in lit
    const y = DR[1] + 98, x = DR[0] + 94 * (i - 1);
    text('mode' + i, x, y, 94, 'fo_label', '{{wlTab:' + i + '}}', CY, { showWhen: 'wl:m' + i });
    text('modeD' + i, x, y, 94, 'fo_label', '{{wlTab:' + i + '}}', DIM, { showWhen: 'wl:n' + i });
}
// the model badge (Settings, Cluster: M badge): the stripes from the owner's picture and the model; or the letter M alone
const MB = '!mBadge=none&!mBadge=M', by = DR[1] + 140;
W.push({ id: 'mStripes', type: 'artimg', art: 'm-stripes', class: 'content', z: 10, x: Math.round(DR[0] - 96), y: Math.round(by - 13), w: 50, h: 26, conn: 1, toggle: MB });
text('badge', DR[0] - 38, by, 216, 'fo_val', '{{mBadge}}', SOFT, { align: 'left', toggle: MB });
text('badgeM', DR[0], by, 60, 'fo_val', '{{mBadge}}', SOFT, { toggle: 'mBadge=M' });
// the green screen's right-hand column: icon and value per row (the battery, electric range, total range; a car without a
// battery: fuel, oil, range); its bars are drawn by the layer
[[663, 106], [720, 106], [795, 124]].forEach((q, n) => {
    const y = at(0, q[0])[1], show = { showWhen: 'wl:rows' };
    text('row' + (n + 1) + 'I', at(1198, 0)[0], y, 42, 'wl_icon', '{{wlRow:' + (n + 1) + 'I}}', GR, show);
    text('row' + (n + 1), at(1408, 0)[0], y, q[1], 'fo_val', '{{wlRow:' + (n + 1) + 'V}}', GR, Object.assign({ align: 'right' }, show));
});
// the bottom row: outside, the drive mode, the time
text('ambient', at(255, 910)[0], at(255, 910)[1], 140, 'fo_val', '{{ambientH}} {{u:temp}}', AMB, { toggle: '!stripFill' });
text('mode', at(1030, 910)[0], at(1030, 910)[1], 220, 'fo_val', '{{wlMode}}', AMB);
text('time', at(1835, 910)[0], at(1835, 910)[1], 120, 'fo_val', '{{time}}', AMB, { toggle: '!stripFill' });
// with the bottom bar on, those two are in it, and their windows show the day and the date
text('day', at(255, 910)[0], at(255, 910)[1], 140, 'fo_val', '{{dayName}}', AMB, { toggle: 'stripFill' });
text('date', at(1835, 910)[0], at(1835, 910)[1], 140, 'fo_val', '{{dayMonth}}', AMB, { toggle: 'stripFill' });
W.forEach((w) => { if (w.type === 'gtext') { w.chars = '0123456789-'; w.conn = 0; } });
W.push({ id: 'cruise', type: 'cruise', class: 'content', z: 12, x: DL[0] + 92, y: DL[1] - 62, w: 240, h: 110, font: 'badge', labelFont: 'head', conn: 1, showWhen: 'wl:rows' });
const mapWin = { rect: MAP_RECT, conn: 0, shift: 1, extMs: 350, winMs: 450, radius: 16, ring: 'foRing', ringSport: 'foRingS', centre: true };
// the bottom bar over BMW's strip, with the setting stripFill on (shared/stripbar.js)
stripBar({ skin: 'fo', cell, adv: width, label: 'fo_label', value: 'fo_val', name: (n) => n.toUpperCase(), look: { label: SOFT.concat('foRim'), value: AMB.concat('foRim') } }).forEach((w) => W.push(w));
const out = {
    schemaVersion: 2, name: 'Fallout', theme: 'fo', packWaste: 3, mapWin,
    _about: 'Fallout, generated by tools/gen_fo_cluster.js (Dec 25 2026) from the owner\'s idv7lol Studio design (art-src/fallout): the speed left; right the revs, or the electric power with the engine off; the green screen HP / AP / RADS (battery, electric drive, charging) and the battery and ranges; energy lamps, a CRT screen, light sweeps (shared/fodash.js; the hybrid data shared/hybrid.js).',
    widgets: W,
};
fs.writeFileSync(path.join(HUD, 'layouts', 'fo.json'), JSON.stringify(out, null, 2) + '\n');
console.log('ok', W.length, 'widgets');
