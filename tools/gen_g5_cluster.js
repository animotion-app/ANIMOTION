#!/usr/bin/env node
'use strict';
/**
 * Generates apps/custom_allinone/hud/layouts/g5.json (the One Piece Gear 5 cluster) from shared/g5dash.js's geometry and the
 * fonts' cell heights (tools/bake_g5_art.py, g5c_* and g5s_*).     node tools/gen_g5_cluster.js
 *
 * Every number is there twice: in Comfort's picture ("showWhen": "g5c") and in Sport Plus's ("g5s"); hud.js shows each
 * where its picture is (behind the sweep, _g5Wipe), as plain text or GPU text alike.
 */
const fs = require('fs');
const path = require('path');
const { SPOT, MAP_RECT } = require('../shared/g5dash').layout;
const HUD = path.join(__dirname, '..', 'apps', 'custom_allinone', 'hud');
const font = (n) => JSON.parse(fs.readFileSync(path.join(HUD, 'fonts', n + '.json')));
const cell = (n) => font(n).cellHeight;
const adv = (n) => Math.max.apply(null, Object.keys(font(n).glyphs).filter((c) => /[0-9]/.test(c)).map((c) => font(n).glyphs[c].advance));
const W = [];
// the two pictures, their animation and the gauges drawn into them (shared/g5dash.js): one layer
W.push({ id: 'sky', type: 'g5sky', class: 'content', z: 0, x: 0, y: 0, w: 1920, h: 660, conn: 0, mapWin: true });
// the numbers: two-tone (a fill and an outline) in each picture's own font; speed and revs GPU text (a layer each, they
// change most), the rest plain text in image sheets
const text = (id, c, w, f, txt, look, extra) => {
    W.push(Object.assign({ id, type: 'text', z: 10, x: Math.round(c[0] - w / 2), y: Math.round(c[1] - cell(f) / 2), w: Math.round(w), h: cell(f), text: txt,
        font: f, align: 'center', color: look[0], outline: look[1], glow: false, conn: 1 }, extra));
};
const C = SPOT.c, S = SPOT.s;
// Comfort: the speed in the sun (dark ink, a sunlit rim), the revs over the bridge (light, dark rim); on the rampart's stone
// the gear, the mode, then fuel and oil, in the revs' colours (the owner, Dec 16 2026: "move fuel and oil next to drive
// mode and gear put text same colour as rpm as its easier to read")
const sun = ['g5Sun', 'g5SunRim'], sky = ['g5Sky', 'g5SkyRim'];
const holo = ['g5Holo', 'g5HoloRim'], holoL = ['g5HoloL', 'g5HoloRim'];
const cc = { showWhen: 'g5c' }, ss = { showWhen: 'g5s' };
text('speed_c', C.speed, adv('g5c_speed') * 3 + 12, 'g5c_speed', '{{speed}}', sun, Object.assign({ type: 'gtext', rate: 100 }, cc));
text('unit_c', C.unit, 80, 'g5c_label', '{{u:speed}}', sun, cc);
text('rpm_c', C.rpm, adv('g5c_val') * 4 + 10, 'g5c_val', '{{rpm}}', sky, Object.assign({ type: 'gtext', rate: 100 }, cc));
text('rpmL_c', C.rpmL, 70, 'g5c_label', 'RPM', sky, cc);
text('gear_c', C.gear, 110, 'g5c_gear', '{{gearSport}}', sky, cc);
text('mode_c', C.mode, 130, 'g5c_label', '{{mode}}', sky, Object.assign({ align: 'left', x: C.mode[0] - 94 }, cc));      // clear of the gear's box: one sheet with it
text('fuel_c', C.fuel, 92, 'g5c_val', '{{fuelPct}}%', sky, cc);
text('fuelL_c', C.fuelL, 70, 'g5c_label', 'FUEL', sky, cc);
text('oil_c', C.oil, 88, 'g5c_val', '{{oil}}°', sky, cc);
text('oilL_c', C.oilL, 60, 'g5c_label', 'OIL', sky, cc);
// Sport Plus: the speed on the EGGHEAD sign, the revs over its neon ring, the gear on the tower's plate, fuel and oil by
// their holo bars: light with a dark violet rim
text('speed_s', S.speed, adv('g5s_speed') * 3 + 12, 'g5s_speed', '{{speed}}', holo, Object.assign({ type: 'gtext', rate: 100 }, ss));
text('unit_s', S.unit, 70, 'g5s_label', '{{u:speed}}', holoL, ss);
text('rpm_s', S.rpm, adv('g5s_val') * 4 + 10, 'g5s_val', '{{rpm}}', holo, Object.assign({ type: 'gtext', rate: 100, align: 'right', x: S.rpm[0] + 40 - (adv('g5s_val') * 4 + 10) }, ss));
text('rpmL_s', S.rpmL, 50, 'g5s_label', 'RPM', holoL, Object.assign({ align: 'left', x: S.rpmL[0] - 18 }, ss));
text('gear_s', S.gear, 70, 'g5s_gear', '{{gearSport}}', holo, ss);
text('mode_s', S.mode, 150, 'g5s_label', '{{mode}}', holoL, ss);
text('fuel_s', S.fuel, 56, 'g5s_label', '{{fuelPct}}%', holo, Object.assign({ align: 'left', x: S.fuel[0] - 10 }, ss));
text('fuelL_s', S.fuelL, 62, 'g5s_label', 'FUEL', holoL, Object.assign({ align: 'right', x: S.fuelL[0] + 18 - 62 }, ss));
text('oil_s', S.oil, 56, 'g5s_label', '{{oil}}°', holo, Object.assign({ align: 'left', x: S.oil[0] - 10 }, ss));
text('oilL_s', S.oilL, 62, 'g5s_label', 'OIL', holoL, Object.assign({ align: 'right', x: S.oilL[0] + 18 - 62 }, ss));
// the GPU texts' characters (one atlas per font and height)
W.forEach((w) => { if (w.type === 'gtext') { w.chars = '0123456789-'; w.conn = 0; } });
// the cruise control as BMW's HUD shows it (hud.js "cruise"): by Luffy's foot, over the sea; nothing there while it's off
W.push({ id: 'cruise', type: 'cruise', class: 'content', z: 12, x: 770, y: 530, w: 240, h: 110, font: 'badge', labelFont: 'head', conn: 1 });
// the Waze window (BC button): over the castle and the sea / the Sunny, 450 x 304 (the owner: "extend the waze ... to be
// taller so its more usable"), showing the middle of Waze's map ("centre"); a ring of embers or violet light as it opens
const mapWin = { rect: MAP_RECT, conn: 0, shift: 1, extMs: 900, winMs: 500, radius: 16, ring: 'g5Ring', glow: true, centre: true };
const out = {
    schemaVersion: 2, name: 'One Piece Gear 5', theme: 'g5', packWaste: 3, mapWin,
    _about: 'One Piece Gear 5, generated by tools/gen_g5_cluster.js from the owner\'s two pictures (Dec 16 2026): Comfort (and Sport, hotter) Luffy on the ramparts at sunset over Enies Lobby: the speed in the setting sun with a crown of rays lit by it, the revs as the sunset through the bridge\'s arches, fuel and oil in the castle\'s green banners, the gear and the mode carved in the stone he sits on; clouds drifting, shirt and Jolly Roger flapping, the sea, the spray at the rocks, embers rising. Sport Plus Gear 5 Luffy laughing at Egghead: the speed on the EGGHEAD sign, the revs in its neon ring, fuel and oil in holo bars, the gear on the tower\'s "01" plate; the Gear 5 clouds and hair streaming, the drums of liberation, neon, waterfalls, the Thousand Sunny bobbing. Into and out of Sport Plus the clouds of Gear 5 (or the sunset\'s fire) sweep across from Luffy. Shader and geometry in shared/g5dash.js; art and fonts from tools/bake_g5_art.py.',
    widgets: W,
};
fs.writeFileSync(path.join(HUD, 'layouts', 'g5.json'), JSON.stringify(out, null, 2) + '\n');
console.log('ok', W.length, 'widgets');
