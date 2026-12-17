'use strict';
/**
 * cruise_paint.js - the cluster's cruise control readout, drawn on the CPU (hud.js "cruise" widget, an image widget:
 * repainted only when what it shows changes, cruise.js). In the owner's layout (1.9.101, Dec 17 2026, his photos of BMW's
 * HUD: "i want the current road speed at the bottom the upcoming road speed at the top set on the left and on the right a
 * small current speed and then below it the distance for adaptive cruise"; "add a small wheel indicator when autonomous
 * driving is on"):
 *
 *               (40)     (O)        the next limit, small, when the car announces one;  the steering wheel (green while
 *     ═SET═                         the car steers, grey ready, yellow / red take the wheel; hands marked when asked for)
 *      30       ( 30 )    28        the set speed under SET;  the limit the car is in, big;  the car's speed, small
 *                         ≡         the distance setting, four bars lit from the bottom
 *
 * "SET" between two lines in the state's colour (green while the cruise control holds the speed, grey on standby, white
 * while the accelerator overrides it, red when critical). With the cruise control off only the limit signs show (while the
 * car reports a limit); nothing at all without one.
 *
 * paint(W, H, state, opts) -> straight RGBA Buffer (W*H*4). opts: { font (the figures), labelFont ("SET", the small sign),
 * fg (rgba, the text), bars: false (no distance bars), speed (the car's speed now, as the cluster shows it) }.
 * state: cruise.js get().
 */
const textRaster = require('./hud_text');

const COLORS = {
    active: [118, 222, 88, 255], standby: [150, 156, 160, 255], override: [235, 235, 228, 255],
    critical: [238, 62, 48, 255], off: [110, 110, 110, 255],
};
const SIGN = { fill: [246, 240, 224, 255], ring: [214, 38, 34, 255], ink: [28, 26, 24, 255] };
const DISC = [6, 8, 10, 170];
const WHITE = [240, 240, 236, 255];
const EDGE = [4, 4, 6, 200];

/** Source-over of one colour at coverage a (0..1) onto pixel o. */
function over(buf, o, c, a) {
    a *= c[3] / 255;
    if (a <= 0) return;
    const ba = buf[o + 3] / 255, outA = a + ba * (1 - a);
    for (let k = 0; k < 3; k++) buf[o + k] = Math.round((c[k] * a + buf[o + k] * ba * (1 - a)) / outA);
    buf[o + 3] = Math.round(outA * 255);
}

/** A filled disc (cx, cy, r) and a ring inside its edge (width rw), antialiased. */
function disc(buf, W, H, cx, cy, r, fill, ring, rw) {
    const x0 = Math.max(0, Math.floor(cx - r - 1)), x1 = Math.min(W - 1, Math.ceil(cx + r + 1));
    const y0 = Math.max(0, Math.floor(cy - r - 1)), y1 = Math.min(H - 1, Math.ceil(cy + r + 1));
    for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
            const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
            const cov = Math.min(1, Math.max(0, r - d + 0.5));
            if (cov <= 0) continue;
            const o = (y * W + x) * 4;
            over(buf, o, fill, cov);
            if (ring && rw > 0) over(buf, o, ring, cov * Math.min(1, Math.max(0, d - (r - rw) + 0.5)));
        }
    }
}

/** A filled rectangle, x and widths may be fractional (soft edges). */
function rect(buf, W, H, x, y, w, h, c) {
    for (let py = Math.max(0, Math.floor(y)); py < Math.min(H, Math.ceil(y + h)); py++) {
        const cy = Math.min(py + 1, y + h) - Math.max(py, y);
        for (let px = Math.max(0, Math.floor(x)); px < Math.min(W, Math.ceil(x + w)); px++) {
            const cx = Math.min(px + 1, x + w) - Math.max(px, x);
            if (cx > 0 && cy > 0) over(buf, (py * W + px) * 4, c, cx * cy);
        }
    }
}

/** Text in colour c, its cell centred on cy, horizontally centred on cx (or left at cx with align 'left'). */
function text(buf, W, H, s, font, cx, cy, c, align, noEdge) {
    const f = textRaster.loadFont(font);
    const tw = Math.ceil(textRaster.measure(s, font, 0));
    const x = Math.round(align === 'left' ? cx : cx - tw / 2), y = Math.round(cy - f.metrics.cellHeight / 2);
    const m = textRaster.mask(W, H, s, { font, align: 'left', offsetY: y, x, spacing: 0 });
    // a dark edge first (readable on any theme's picture), unless the text sits on a road sign
    if (!noEdge) {
        const ch = f.metrics.cellHeight;
        for (let py = Math.max(0, y - 2); py < Math.min(H, y + ch + 2); py++) {
            for (let px = Math.max(0, x - 2); px < Math.min(W, x + tw + 3); px++) {
                let a = 0;
                for (let dy = -2; dy <= 2 && a < 255; dy++) {
                    const yy = py + dy; if (yy < 0 || yy >= H) continue;
                    for (let dx = -2; dx <= 2; dx++) { const xx = px + dx; if (xx >= 0 && xx < W && dx * dx + dy * dy <= 5) a = Math.max(a, m[yy * W + xx]); }
                }
                if (a) over(buf, (py * W + px) * 4, EDGE, a / 255);
            }
        }
    }
    for (let i = 0; i < m.length; i++) if (m[i]) over(buf, i * 4, c, m[i] / 255);
    return tw;
}

const WHEEL = { grey: [150, 156, 160, 255], green: [118, 222, 88, 255], yellow: [250, 196, 40, 255], red: [238, 62, 48, 255] };

/** A ring (cx, cy, r, width rw), antialiased. */
function ring(buf, W, H, cx, cy, r, rw, c) {
    const x0 = Math.max(0, Math.floor(cx - r - 1)), x1 = Math.min(W - 1, Math.ceil(cx + r + 1));
    const y0 = Math.max(0, Math.floor(cy - r - 1)), y1 = Math.min(H - 1, Math.ceil(cy + r + 1));
    for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
            const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
            const cov = Math.min(1, Math.max(0, r - d + 0.5)) * Math.min(1, Math.max(0, d - (r - rw) + 0.5));
            if (cov > 0) over(buf, (y * W + x) * 4, c, cov);
        }
    }
}

/** BMW's steering wheel symbol: the rim, a hub, three spokes; the hands on the rim when they are asked for. */
function wheel(buf, W, H, cx, cy, r, c, hands, fg) {
    const rw = Math.max(2, r * 0.2);
    ring(buf, W, H, cx, cy, r, rw, c);
    disc(buf, W, H, cx, cy + r * 0.12, r * 0.28, c, null, 0);
    rect(buf, W, H, cx - r + rw * 0.5, cy - r * 0.02, 2 * r - rw, Math.max(2, r * 0.2), c);
    rect(buf, W, H, cx - Math.max(1, r * 0.1), cy + r * 0.12, Math.max(2, r * 0.2), r * 0.85, c);
    if (hands) for (const sx of [-1, 1]) disc(buf, W, H, cx + sx * r * 0.82, cy - r * 0.5, Math.max(2, r * 0.26), fg, null, 0);
}

function paint(W, H, st, opts) {
    const o = opts || {}, buf = Buffer.alloc(W * H * 4, 0);
    if (!st || (!st.on && st.limit === null && st.next === null)) return buf;
    const col = COLORS[st.look] || COLORS.off, fg = o.fg || WHITE;
    const font = o.font || 'badge', labelFont = o.labelFont || 'head';
    const fb = textRaster.loadFont(font).metrics.cellHeight, fl = textRaster.loadFont(labelFont).metrics.cellHeight;
    // three columns: SET and the set speed | the limits | the wheel, the speed and the distance
    const cl = Math.round(W * 0.27), cc = Math.round(W * 0.38), cr = W - cl - cc;
    const R = Math.max(10, Math.min(Math.floor(cc / 2) - 2, Math.floor((H - 3) / 3.24)));
    const rn = Math.max(8, Math.round(R * 0.62));
    const scx = cl + cc / 2, cy = H - R - 1, ncy = rn + 1;
    // the limits: the one the car is in at the foot (big), the next over it (small)
    if (st.limit !== null && st.limit !== undefined) {
        disc(buf, W, H, scx, cy, R, SIGN.fill, SIGN.ring, Math.max(3, R * 0.2));
        text(buf, W, H, String(st.limit), font, scx, cy, SIGN.ink, null, true);
    }
    if (st.next !== null && st.next !== undefined) {
        disc(buf, W, H, scx, ncy, rn, SIGN.fill, SIGN.ring, Math.max(2, rn * 0.18));
        text(buf, W, H, String(st.next), o.nextFont || labelFont, scx, ncy, SIGN.ink, null, true);
    }
    if (!st.on) return buf;
    // left (the cruise control on, not only the steering): SET between two lines in the state's colour, the set speed under it
    const cruiseOn = st.look !== 'off' || (st.set !== null && st.set !== undefined);
    const lx = cl / 2, numY = H - fb / 2 - 1, setY = numY - fb / 2 - fl / 2 - 4;
    const lw = Math.ceil(textRaster.measure('SET', labelFont, 0)), lh = Math.max(2, Math.round(H * 0.03));
    if (cruiseOn) {
        text(buf, W, H, 'SET', labelFont, lx, setY, fg);
        rect(buf, W, H, lx - lw / 2, setY - fl / 2 - lh - 1, lw, lh, col);
        rect(buf, W, H, lx - lw / 2, setY + fl / 2 + 1, lw, lh, col);
        text(buf, W, H, st.set !== null && st.set !== undefined ? String(st.set) : '--', font, lx, numY, st.look === 'active' ? col : fg);
    }
    // right: the wheel (the car steering), the speed now, the distance bars
    const rx = cl + cc + cr / 2;
    if (st.wheel && st.wheel !== 'off') wheel(buf, W, H, rx, ncy, Math.min(rn, Math.round(cr * 0.28)), WHEEL[st.wheel] || WHEEL.grey, st.hands, fg);
    const spY = Math.round(cy - R * 0.35);
    if (o.speed !== null && o.speed !== undefined && o.speed !== '') text(buf, W, H, String(o.speed), font, rx, spY, fg);
    if (o.bars !== false && cruiseOn) {
        const top = spY + fb / 2 + 2, ah = H - 1 - top, bw = Math.min(cr * 0.62, H * 0.42);
        if (ah >= 12) {
            const step = ah / 4, bh = Math.max(2, Math.round(step * 0.55));
            const bcol = COLORS[st.barsLook] || col, dim = [bcol[0], bcol[1], bcol[2], 60];
            for (let i = 0; i < 4; i++) {
                const by = H - 1 - (i + 1) * step + (step - bh) / 2, inset = i * bw * 0.09;
                rect(buf, W, H, rx - bw / 2 + inset, by, bw - 2 * inset, bh, i < st.bars ? bcol : dim);
            }
        }
    }
    return buf;
}

module.exports = { paint, COLORS, WHITE, WHEEL };
