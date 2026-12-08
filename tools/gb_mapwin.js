'use strict';
/**
 * The Game Boi clusters' Waze window (gen_gb_cluster.js, gen_gbc_cluster.js; Custom Clusters 1.21.0): the layout's "mapWin"
 * and what each widget does while the console widens (hud.js _mapStep; shared/gbdash.js MAP). The consoles and the heat
 * layer cut the window ("mapWin": true); left of the split, the text slides left with the console; the pictures slide
 * right; A and B go with the buttons, off the panel ("mapHide"). Two lines in the window say what Waze is doing until its
 * map is there ("wazeWait").
 */
const { MAP } = require('../shared/gbdash').layout;
const CONSOLES = { gbdash: true, gbcdash: true, gbcheat: true };

module.exports = function mapWin(W, cell) {
    W.forEach((w) => {
        if (CONSOLES[w.type]) w.mapWin = true;
        else if (w.type === 'gbpic' || w.type === 'gbcpic') w.mapSide = 1;
        else if (w.type === 'text' && (w.id === 'btn_a' || w.id === 'btn_b')) { w.z = 11; w.mapSide = 1; w.mapHide = true; }
        else if (w.type === 'text') w.mapSide = w.x + w.w <= MAP.SPLIT ? -1 : 1;
    });
    const [rx, ry, rw, rh] = MAP.RECT;
    W.push({ id: 'wz_title', type: 'text', z: 12, x: rx, y: ry + rh / 2 - 60, w: rw, h: cell('gb_m'), text: 'WAZE', font: 'gb_m', color: 'fg', align: 'center', showWhen: 'wazeWait', conn: 0 });
    W.push({ id: 'wz_info', type: 'text', z: 12, x: rx + 20, y: ry + rh / 2, w: rw - 40, h: cell('gb_xs'), text: '{{wazeInfo}}', font: 'gb_xs', color: 'fg', align: 'center', showWhen: 'wazeWait', conn: 0 });
    return { rect: MAP.RECT, conn: 0, shift: MAP.SHIFT, extMs: 700, winMs: 450, radius: 12, ring: 'fg' };
};
