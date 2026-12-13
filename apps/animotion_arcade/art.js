'use strict';
/**
 * art.js - the Arcade's shared look: panels, buttons, name tags, the countdown and banners. ANIMOTION's purple and
 * neon pink, a retro-arcade feel. Everything is drawn on the kit's recorder (kit/runtime/record.js). Plain Node 8.
 */
const C = {
    bg0: '#0d0820', bg1: '#140c2e', card: '#1a1236', line: '#3a2a6e', pink: '#ff3fa4', cyan: '#39d2ff', yellow: '#ffd23f',
    green: '#5dff6a', txt: '#f4efff', dim: '#a99bd6', red: '#ff4d5e',
};
const PLAYER_COLORS = ['#ff3fa4', '#39d2ff', '#ffd23f', '#5dff6a'];    // server/arcade/room.js COLORS
const CPU_COLORS = ['#8a7fb0', '#7f9cb0', '#b0a27f', '#7fb08a'];

const T = (o) => Object.assign({ literal: true }, o || {});

function panel(cv, x, y, w, h, fill) {
    cv.roundRect(x, y, w, h, 18, fill || '#120a28ee');
    cv.strokeRoundRect(x, y, w, h, 18, 2, C.line);
}

function button(cv, x, y, w, h, label, opts) {
    opts = opts || {};
    const on = opts.on !== false;
    if (on && opts.glow) cv.roundRect(x - 4, y - 4, w + 8, h + 8, h / 2 + 4, (opts.color || C.pink) + '44');
    cv.roundRect(x, y, w, h, h / 2, on ? (opts.color || C.pink) : '#2a2050');
    cv.text(label, x + w / 2, y + h / 2 + (opts.size || 26) * 0.36, opts.size || 26, on ? (opts.ink || '#0d0820') : '#6a5f90', T({ font: 'bold', align: 'center' }));
}

/** A name over a player's piece. */
function tag(cv, x, y, name, color) {
    const w = cv.textWidth(name, 16, T()) + 16;
    cv.roundRect(x - w / 2, y - 13, w, 22, 11, '#0d0820cc');
    cv.text(name, x, y + 4, 16, color, T({ align: 'center' }));
}

/** 3, 2, 1, GO over the play area (t: seconds since the count began, of len). */
function countdown(cv, cx, cy, t, len) {
    const left = len - t, n = Math.ceil(left - 0.2);
    const lights = 3;
    const w = 260, h = 90;
    cv.roundRect(cx - w / 2, cy - h / 2 - 40, w, h, 22, '#0d0820dd');
    for (let i = 0; i < lights; i++) {
        const lit = n <= lights - i || left <= 0.2;
        const go = left <= 0.2 || n <= 0;
        cv.circle(cx - 80 + i * 80, cy - 40, 28, go ? C.green : lit ? C.red : '#2a2050');
    }
    const word = n > 0 ? String(n) : 'GO!';
    cv.text(word, cx, cy + 80, 72, n > 0 ? C.txt : C.green, T({ font: 'bold', align: 'center' }));
}

function banner(cv, cx, cy, text, color, sub) {
    const w = Math.max(380, cv.textWidth(text, 64, T({ font: 'bold' })) + 80), h = sub ? 150 : 110;
    cv.roundRect(cx - w / 2, cy - h / 2, w, h, 26, '#0d0820e6');
    cv.strokeRoundRect(cx - w / 2, cy - h / 2, w, h, 26, 3, color);
    cv.text(text, cx, cy + (sub ? -4 : 24), 64, color, T({ font: 'bold', align: 'center' }));
    if (sub) cv.text(sub, cx, cy + 46, 24, C.txt, T({ align: 'center' }));
}

/** text cut to fit w px at size (with an ellipsis). */
function fit(cv, s, w, size, font) {
    s = String(s);
    if (cv.textWidth(s, size, T({ font })) <= w) return s;
    while (s.length > 1 && cv.textWidth(s + '…', size, T({ font })) > w) s = s.slice(0, -1);
    return s + '…';
}

/** "PARK TO PLAY" over everything while the car moves. */
function parkedOverlay(cv, box) {
    cv.fillRect(box.x, box.y, box.w, box.h, '#0d0820e8');
    const cx = box.x + box.w / 2, cy = box.y + box.h / 2;
    cv.text('PAUSED', cx, cy - 20, 72, C.yellow, T({ font: 'bold', align: 'center' }));
    cv.text('Games play only while the car is parked. The game carries on when you park.', cx, cy + 36, 24, C.txt, T({ align: 'center' }));
}

module.exports = { C, PLAYER_COLORS, CPU_COLORS, T, panel, button, tag, countdown, banner, fit, parkedOverlay };
