#!/usr/bin/env node
'use strict';
/**
 * Generates apps/custom_clusters/hud/layouts/rs.json (the 992 GT3 RS cluster) from shared/rs.js's dial geometry and the
 * baked fonts' cell heights. The dials are drawn by one shader layer (rsdash); the numbers and texts are text widgets.
 *     node tools/gen_rs_cluster.js
 */
const fs = require('fs');
const path = require('path');
const RS = require('../shared/rs').layout;
const HUD = path.join(__dirname, '..', 'apps', 'custom_clusters', 'hud');
const cell = (n) => JSON.parse(fs.readFileSync(path.join(HUD, 'fonts', n + '.json'))).cellHeight;
const { DIALS, SWEEP, INFO, HOLE } = RS;
const W = [];
const rad = (deg) => deg * Math.PI / 180;

W.push({ id: 'dials', type: 'rsdash', class: 'content', z: 0, x: 0, y: 0, w: 1920, h: 660, hole: HOLE, holeWhen: 'mapUp', holeInset: 6, holeRadius: 28, conn: 0 });

// a text centred on (cx, cy)
const text = (id, cx, cy, w, font, txt, extra) => {
    const h = cell(font);
    W.push(Object.assign({ id, type: 'text', z: 10, x: Math.round(cx - w / 2), y: Math.round(cy - h / 2), w, h, text: txt, font, color: 'fg', align: 'center' }, extra));
};
const polar = (k, deg, r) => [DIALS[k][0] + r * Math.sin(rad(deg)), DIALS[k][1] - r * Math.cos(rad(deg))];

// clock dial: the time over the line, the outside temperature under it
{ const [cx, cy] = DIALS.clock;
  text('clock_time', cx, cy - 26, 200, 'unit', '{{time}}');
  text('clock_temp', cx, cy + 28, 200, 'unit', '{{ambientN}}{{u:temp}}'); }

// speedometer: the scale's 11 labels, the odometer-style line under the hub is left to BMW's strip
for (let i = 0; i <= 10; i++) {
    const [x, y] = polar('speed', SWEEP.a0 + SWEEP.span * i / 10, 116);
    text('spd' + i, x, y, 56, 'b_scale', '{{spd:' + i + '}}');
}

// rev counter (gone while the map shows): 0..8, the name, the speed and unit, the gear
for (let i = 0; i <= 8; i++) {
    const [x, y] = polar('tach', SWEEP.a0 + SWEEP.span * i / 8, 178);
    text('rev' + i, x, y, 44, 'scale', String(i), { showWhen: '!mapUp' });
}
{ const [cx, cy] = DIALS.tach;
  text('tach_name', cx, cy - 52, 220, 'badge', '{{badgeRs}}', { color: 'dim', showWhen: '!mapUp' });
  text('tach_speed', cx - 8, cy + 78, 200, 'c_val', '{{speed}}', { showWhen: '!mapUp', rate: 100 });
  text('tach_unit', cx - 8, cy + 120, 120, 'r_label', '{{u:speed}}', { color: 'dim', showWhen: '!mapUp' });
  text('tach_gear', cx + 84, cy + 94, 60, 'b_gear', '{{gear}}', { color: 'accent', showWhen: '!mapUp' }); }
// map up: the speed under the map window
text('map_speed', 960, 640, 200, 'c_val', '{{speed}}', { showWhen: 'mapUp', rate: 100 });
text('map_unit', 1070, 646, 100, 'r_label', '{{u:speed}}', { color: 'dim', showWhen: 'mapUp' });

// info panel: a two-line heading (vehicle / general, or the artist and the title while music plays), four bars, the drive mode
{ const [cx, cy] = DIALS.info;
  text('info_h1', cx, cy - 120, 190, 'r_label', 'Vehicle', { showWhen: '!media' });
  text('info_h2', cx, cy - 94, 190, 'r_label', 'General', { color: 'dim', showWhen: '!media' });
  text('media_artist', cx, cy - 134, 190, 'r_label', '{{mediaArtist}}', { showWhen: 'media', scroll: true, rate: 30 });
  text('media_title', cx, cy - 110, 190, 'r_label', '{{mediaTitle}}', { color: 'accent', showWhen: 'media', scroll: true, rate: 30 });
  text('media_left', cx, cy - 87, 190, 'r_label', '{{mediaLeft}}', { color: 'dim', showWhen: 'media' });
  const rows = [['Range', '{{range}} {{u:distLc}}'], ['Oil', '{{oil}}{{u:temp}}'], ['Water', '{{coolant}}{{u:temp}}'], ['Boost', '{{boost}} {{u:boost}}']];
  rows.forEach((r, i) => {
      const y = cy + INFO.rows[i];
      W.push({ id: 'info_l' + i, type: 'text', z: 10, x: cx - 162, y: Math.round(y - cell('r_label') / 2), w: 90, h: cell('r_label'), text: r[0], font: 'r_label', color: 'dim', align: 'right' });
      W.push({ id: 'info_v' + i, type: 'text', z: 10, x: cx + 44, y: Math.round(y - cell('r_label') / 2), w: 112, h: cell('r_label'), text: r[1], font: 'r_label', color: 'fg', align: 'left', rate: 200 });
  });
  text('info_mode', cx, cy + 142, 190, 'r_label', '{{mode}}'); }

// coolant / fuel dial
{ const [cx, cy] = DIALS.aux;
  text('aux_range', cx, cy + 6, 150, 'unit', '{{range}}');
  text('aux_unit', cx, cy + 40, 100, 'r_label', '{{u:distLc}}', { color: 'dim' });
  const a = polar('aux', -80, 72), b = polar('aux', 80, 72), e = polar('aux', 245, 92), f = polar('aux', 115, 92);
  text('aux_c', a[0] + 8, a[1] + 6, 50, 'b_scale', '60', { color: 'dim' });
  text('aux_h', b[0] - 8, b[1] + 6, 50, 'b_scale', '120', { color: 'dim' });
  text('aux_e', e[0] - 2, e[1] + 24, 30, 'r_label', 'E', { color: 'dim' });
  text('aux_f', f[0] + 2, f[1] + 24, 30, 'r_label', 'F', { color: 'dim' }); }

// cluster-render draws at most 8 layers per connection (32 in all): the texts are spread over two more connections
const CONN = (w) => (w.id === 'dials' ? 0 : /^(spd|clock|rev|tach)/.test(w.id) ? 1 : 2);
W.forEach((w) => { w.conn = CONN(w); });

const out = {
    schemaVersion: 2, name: '992 GT3 RS', theme: 'rs', packWaste: 3, mapLive: true,
    _about: 'GT3 RS style cluster, generated by tools/gen_rs_cluster.js: five dials on black (a clock and outside temperature, the speedometer, a big rev counter with a red zone from the redline and a flashing shift cue, a round info panel with range, oil, water and boost bars and the drive mode, a small coolant and fuel dial), yellow needles. The info panel shows the artist, title and time left while music plays. With Show Waze map inside the theme on, the map opens in a window where the rev counter was, with the speed under it. Original artwork following the layout of the owner\'s reference photo. Dial geometry in shared/rs.js.',
    widgets: W,
};
fs.writeFileSync(path.join(HUD, 'layouts', 'rs.json'), JSON.stringify(out, null, 2) + '\n');
console.log('ok', W.length, 'widgets');
