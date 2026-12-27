#!/usr/bin/env node
'use strict';
/**
 * Generates apps/custom_allinone/hud/layouts/mario.json (the Mario night-sky cluster) from shared/mario.js's geometry
 * and the baked fonts' cell heights. Run after tools/bake_mario_font.py and tools/bake_mario_art.py.
 *     node tools/gen_mario_cluster.js
 */
const fs = require('fs');
const path = require('path');
const M = require('../shared/mario').layout;
const HUD = path.join(__dirname, '..', 'apps', 'custom_allinone', 'hud');
const cell = (n) => JSON.parse(fs.readFileSync(path.join(HUD, 'fonts', n + '.json'))).cellHeight;
const art = (n) => JSON.parse(fs.readFileSync(path.join(HUD, 'art', n + '.json')));

const W = [];
// the Waze map's window (Show Waze map inside the theme): the sky is cut out over it, with a gold edge
W.push({ id: 'sky', type: 'mariosky', class: 'ambient', z: 0, x: 0, y: 0, w: 1920, h: 660, hole: [720, 175, 480, 330]   /* centred on the panel (x 960): was 700, 20 px left (the owner, Dec 11 2026) */, holeWhen: 'mapUp', holeInset: 6, holeRadius: 26 });
// the static art, merged into a few images by tools/bake_mario_art.py (each carries its panel x, y and z)
['art-moon', 'art-trees', 'art-scale-l', 'art-scale-r', 'art-centre'].forEach((n) => {
    const a = art(n);
    // the dial's numbers and the unit are in these two: the km/h ones while Units is km/h (hud.js _artPaint)
    const km = n === 'art-scale-l' || n === 'art-centre' ? { artKm: n + '-km' } : null;
    W.push(Object.assign({ id: n.replace(/-/g, '_'), type: 'artimg', art: n, own: true, class: 'content', z: a.z_order, x: a.x, y: a.y, w: a.w, h: a.h }, km, n === 'art-centre' ? { hideWhenMap: true } : null));
});
// A ghost is drawn by its shader inside a box big enough for its drift and its wild panic (amp px each way).
const ghost = (id, g, seed, extra) => {
    const dx = (extra && extra.dx) || 0, dy = (extra && extra.dy) || 0, amp = extra.amp;
    const minx = Math.min(-amp, 0, dx), maxx = Math.max(g.size + amp, g.size + dx);
    const miny = Math.min(-amp, 0, dy), maxy = Math.max(g.size + amp, g.size + dy);
    W.push(Object.assign({ id, type: 'marioghost', art: g.art, class: 'content', z: g.z, x: g.x + minx, y: g.y + miny, w: maxx - minx, h: maxy - miny,
        rx: -minx, ry: -miny, size: g.size, seed, own: true }, extra));
};
ghost('ghost_big', M.BIG, 0.5, { amp: 14 });
M.GHOSTS.forEach((g, i) => ghost('ghost' + (i + 1), g, i * 2.3 + 1, { dx: g.dx, dy: g.dy, ms: g.ms, amp: 95, wobble: true }));
W.push({ id: 'gauges_l', type: 'mariogl', class: 'content', z: 40, x: M.HUD_L.x, y: M.HUD_L.y, w: M.HUD_L.w, h: M.HUD_L.h });
W.push({ id: 'gauges_r', type: 'mariogr', class: 'content', z: 41, x: M.HUD_R.x, y: M.HUD_R.y, w: M.HUD_R.w, h: M.HUD_R.h });
// text: the speed in the middle, the gear and the drive mode under it (centre y: 330, 540, 588)
const ssh = cell('mario_speed_s'), sh = cell('mario_speed'), gh = cell('mario_gear'), lh = cell('mario_label');
W.push({ id: 'speed', type: 'text', z: 60, x: 766, y: Math.round(330 - sh / 2), w: 400, h: sh, text: '{{speed}}', font: 'mario_speed', color: 'fg', align: 'center', spacing: -4, showWhen: '!mapUp' , rate: 100 });
// map up: the ghosts puff away and the speed moves into the big ghost's place (its centre 585, 375)
W.push({ id: 'speed_map', type: 'text', z: 60, x: 455, y: Math.round(365 - ssh / 2), w: 260, h: ssh, text: '{{speed}}', font: 'mario_speed_s', color: 'fg', align: 'center', spacing: -3, showWhen: 'mapUp' , rate: 100 });
W.push({ id: 'speed_map_unit', type: 'text', z: 60, x: 455, y: Math.round(425 - cell('mario_label') / 2), w: 260, h: cell('mario_label'), text: '{{u:speed}}', font: 'mario_label', color: 'sky', align: 'center', showWhen: 'mapUp' });
W.push({ id: 'gear', type: 'text', z: 61, x: 866, y: Math.round(540 - gh / 2), w: 200, h: gh, text: '{{gearMario}}', font: 'mario_gear', color: 'fg', align: 'center' });
W.push({ id: 'mode', type: 'text', z: 62, x: 866, y: Math.round(588 - lh / 2), w: 200, h: lh, text: '{{mode}}', font: 'mario_label', color: 'sky', align: 'center', spacing: 1 });

// now playing, under the big ghost (between the frame lines at y 571 and 598, then the song's line and the time left)
W.push({ id: 'media_title', type: 'text', z: 63, x: 420, y: Math.round(584 - lh / 2), w: 240, h: lh, text: '{{mediaLineCaps}}', font: 'mario_label', color: 'fg', align: 'left', spacing: 1, scroll: true, rate: 30, showWhen: 'media' });
W.push({ id: 'media_track', type: 'mariotrack', class: 'content', z: 64, x: 420, y: 608, w: 330, h: 10 });
W.push({ id: 'media_left', type: 'text', z: 63, x: 664, y: Math.round(584 - lh / 2), w: 86, h: lh, text: '{{mediaLeftCaps}}', font: 'mario_label', color: 'sky', align: 'right', spacing: 1, showWhen: 'media' });

// cluster-render draws at most 8 layers per connection (32 in all): the scene is spread over three (the moon on the third:
// with it on the first that one needed 9 and the service refused a layer, Dec 8 2026)
const CONN = { sky: 0, gauges_l: 0, gauges_r: 0, speed: 0, gear: 0, mode: 0, art_moon: 2, art_trees: 1, art_scale_l: 2, art_scale_r: 2, art_centre: 2, media_title: 0, media_track: 0, media_left: 0 };
W.forEach((w) => { w.conn = w.id in CONN ? CONN[w.id] : 1; });

const out = {
    schemaVersion: 2, name: 'Mario', theme: 'mario', packWaste: 3, mapLive: true,
    _about: 'Mario night-sky cluster, generated by tools/gen_mario_cluster.js: twinkling stars, a moon, tree lines and ghosts that drift (moved by their shader; they go wild and flash red in the redline panic from 7200 rpm), angled mph bars on the left, rev bars with a rev-limit strip on the right, fuel and coolant, shift lights on both sides, the speed in the Super Mario font with the gear (D in every automatic mode, the number only in Sport Plus) and the drive mode under it. With Show Waze map inside the theme on, the map opens in a window in the middle (hole of the sky layer); the ghosts puff away (the left one into the speed, which moves to its place) and come back when the map closes. Art and font are the owner\'s own; geometry and colours follow the Studio night-sky-arcade theme. The ghost, gauge and art widgets are in shared/mario.js.',
    widgets: W,
};
fs.writeFileSync(path.join(HUD, 'layouts', 'mario.json'), JSON.stringify(out, null, 2) + '\n');
console.log('ok', W.length, 'widgets');
