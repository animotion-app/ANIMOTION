'use strict';
/**
 * cruise_paint.js - the cluster's cruise control readout, drawn on the CPU (hud.js "cruise" widget, an image widget:
 * repainted only when what it shows changes, cruise.js). After BMW's own HUD (the owner's photos, Dec 16 2026):
 *
 *   SET  ( 30 )  ≡
 *
 * "SET" between two thin lines in the state's colour (green while the cruise control holds the speed, grey on standby,
 * white while the accelerator overrides it, red when critical); the set speed in a round sign, a road sign (cream, red
 * ring, dark figures) while it is the speed limit the car has read, else a dark disc ringed in the state's colour; the
 * distance setting as up to four bars, lit from the bottom (BMW's bars ahead of the car; none on a car without ACC). "--" in the sign while no
 * speed is set. Nothing at all while the cruise control is off.
 *
 *        (40)          the next limit, when the car announces one ahead (cruise.js "next"), as BMW's HUD shows it (the
 *   SET  ( 30 )  ≡     owner's photo, Dec 16 2026): a small road sign over the big one, in a widget at least 96 px high
 *                      (the row at its foot, 64 % of its height; below that the widget has no room and shows no next sign);
 *                      it flashes as BMW's does, faster as the sign nears (hud.js passes nextShown), and once the car is past
 *                      it the car reports it as the limit and it is gone from the top
 *
 *        (40)  ◯        the steering wheel (cruise.js "wheel", 1.9.101: BMW's Steering and Lane Control Assistant), top right
 *   SET  ( 30 )  ≡     over the bars in a tall widget (else right of them): grey standing by, green steering, yellow and
 *                      red asking the driver to take over, two dots on its rim when it wants hands on the wheel. Shown alone
 *                      when the car steers with the cruise control off.
 *
 * paint(W, H, state, opts) -> straight RGBA Buffer (W*H*4). opts: { font (the figures), labelFont ("SET"), fg (rgba,
 * the text on a dark disc), bars: false (no distance bars), set: false (no "SET": BMW's
 * own stands beside its speed limit sign), nextShown: false (the next sign's flash, off) }. state: cruise.js get().
 */
const textRaster = require('./hud_text');

const COLORS = {
    active: [118, 222, 88, 255], standby: [150, 156, 160, 255], override: [235, 235, 228, 255],
    critical: [238, 62, 48, 255], off: [110, 110, 110, 255],
};
const SIGN = { fill: [246, 240, 224, 255], ring: [214, 38, 34, 255], ink: [28, 26, 24, 255] };
const DISC = [6, 8, 10, 170];
const WHITE = [240, 240, 236, 255];
const WHEEL = { grey: [150, 156, 160, 255], green: [118, 222, 88, 255], yellow: [250, 196, 40, 255], red: [238, 62, 48, 255] };

/** A ring (cx, cy, radius r, width w), antialiased. */
function ring(buf, W, H, cx, cy, r, w, c) {
    const x0 = Math.max(0, Math.floor(cx - r - 1)), x1 = Math.min(W - 1, Math.ceil(cx + r + 1));
    const y0 = Math.max(0, Math.floor(cy - r - 1)), y1 = Math.min(H - 1, Math.ceil(cy + r + 1));
    for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
            const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
            const cov = Math.min(1, Math.max(0, r - d + 0.5)) * Math.min(1, Math.max(0, d - (r - w) + 0.5));
            if (cov > 0) over(buf, (y * W + x) * 4, c, cov);
        }
    }
}

/** BMW's steering wheel icon: rim, hub, three spokes; two dots on the rim when it wants hands on. */
function wheel(buf, W, H, cx, cy, r, c, hands) {
    const rw = Math.max(2, r * 0.2), hub = r * 0.26, sw = Math.max(2, r * 0.17);
    ring(buf, W, H, cx, cy, r, rw, c);
    disc(buf, W, H, cx, cy, hub, c, null, 0);
    rect(buf, W, H, cx - r + rw * 0.6, cy - sw / 2, 2 * r - rw * 1.2, sw, c);
    rect(buf, W, H, cx - sw / 2, cy, sw, r - rw * 0.6, c);
    if (hands) for (const sx of [-1, 1]) disc(buf, W, H, cx + sx * r * 0.72, cy - r * 0.72, Math.max(2, r * 0.22), WHITE, null, 0);
}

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
function text(buf, W, H, s, font, cx, cy, c, align) {
    const f = textRaster.loadFont(font);
    const tw = Math.ceil(textRaster.measure(s, font, 0));
    const x = Math.round(align === 'left' ? cx : cx - tw / 2), y = Math.round(cy - f.metrics.cellHeight / 2);
    const m = textRaster.mask(W, H, s, { font, align: 'left', offsetY: y, x, spacing: 0 });
    for (let i = 0; i < m.length; i++) if (m[i]) over(buf, i * 4, c, m[i] / 255);
    return tw;
}

function paint(W, H, st, opts) {
    const o = opts || {}, buf = Buffer.alloc(W * H * 4, 0);
    if (!st || !st.on) return buf;
    const wc = st.wheel && st.wheel !== 'off' ? WHEEL[st.wheel] : null;
    const cruiseOn = st.look !== 'off' || (st.set !== null && st.set !== undefined);
    if (!cruiseOn) {   // the car steering with the cruise control off: the wheel alone, in the middle
        if (wc) { const r = Math.max(6, Math.floor(Math.min(W, H) * 0.22)); wheel(buf, W, H, W / 2, H - r - 4, r, wc, st.hands); }
        return buf;
    }
    const col = COLORS[st.look] || COLORS.off, fg = o.fg || WHITE;
    const font = o.font || 'badge', labelFont = o.labelFont || 'head';
    // room for the bars is kept on a car with the plain cruise control (it keeps no distance: none drawn), so SET and the speed sit
    // where they do with ACC, clear of each theme's own numbers
    const bars = o.bars !== false, drawn = bars && st.bars > 0;
    // the parts, left to right: "SET", the sign, the bars; the sign as big as the row allows; a tall widget: the row at its
    // foot, the next limit's small sign over the big one
    const rowH = H >= 96 ? Math.round(H * 0.64) : H;
    const R = Math.floor(rowH / 2) - 2, cy = H - rowH / 2;
    const label = o.set !== false, lw = label ? Math.ceil(textRaster.measure('SET', labelFont, 0)) : 0;
    const gap = Math.round(H * 0.14), bw = bars ? Math.round(H * 0.42) : 0;
    // the wheel: over the bars in a tall widget, else right of them
    const wr = wc ? (rowH < H ? Math.max(6, Math.min(Math.round(R * 0.5), Math.floor((H - rowH) / 2) - 2)) : Math.max(6, Math.round(R * 0.5))) : 0;
    const wSide = wc && !(rowH < H && bars) ? gap + 2 * wr : 0;
    // a short widget (no room over the sign, Game Boi's strip under the console): the next limit beside the sign instead
    const hasNext = st.next !== null && st.next !== undefined, rnS = rowH === H && hasNext ? Math.max(8, Math.round(R * 0.62)) : 0;
    const nSide = rnS ? Math.round(gap / 2) + 2 * rnS : 0;
    const total = (label ? lw + gap : 0) + 2 * R + nSide + (bars ? gap + bw : 0) + wSide;
    let x = Math.max(0, Math.round((W - total) / 2));
    // SET between two lines
    const lh = Math.max(2, Math.round(H * 0.035)), cell = textRaster.loadFont(labelFont).metrics.cellHeight;
    if (label) {
        text(buf, W, H, 'SET', labelFont, x, cy, fg, 'left');
        rect(buf, W, H, x, cy - cell / 2 - lh - 2, lw, lh, col);
        rect(buf, W, H, x, cy + cell / 2 + 2, lw, lh, col);
        x += lw + gap;
    }
    // the sign
    const scx = x + R, sign = st.atLimit;
    if (sign) disc(buf, W, H, scx, cy, R, SIGN.fill, SIGN.ring, Math.max(3, R * 0.2));
    else disc(buf, W, H, scx, cy, R, DISC, col, Math.max(2, R * 0.12));
    const s = st.set !== null && st.set !== undefined ? String(st.set) : '--';
    text(buf, W, H, s, font, scx, cy, sign ? SIGN.ink : WHITE);   // white on the dark disc whatever the theme's text
    // the next limit over it
    if (rowH < H && st.next !== null && st.next !== undefined && o.nextShown !== false) {
        const rn = Math.max(8, Math.min(Math.round(R * 0.7), Math.floor((H - rowH) / 2) - 1)), ncy = rn + 1;
        disc(buf, W, H, scx, ncy, rn, SIGN.fill, SIGN.ring, Math.max(2, rn * 0.18));
        text(buf, W, H, String(st.next), o.nextFont || labelFont, scx, ncy, SIGN.ink);
    }
    x += 2 * R;
    if (rnS) {
        if (o.nextShown !== false) {
            const ncx = x + Math.round(gap / 2) + rnS, ncy = cy - R + rnS;
            disc(buf, W, H, ncx, ncy, rnS, SIGN.fill, SIGN.ring, Math.max(2, rnS * 0.18));
            text(buf, W, H, String(st.next), o.nextFont || labelFont, ncx, ncy, SIGN.ink);
        }
        x += nSide;
    }
    // the distance bars: four, widest at the bottom, lit from the bottom up to the setting
    if (bars) {
        x += gap;
        const bh = Math.max(3, Math.round(H * 0.09)), step = bh + Math.max(3, Math.round(H * 0.07));
        const bcol = COLORS[st.barsLook] || col, dim = [bcol[0], bcol[1], bcol[2], 60];
        for (let i = 0; drawn && i < 4; i++) {
            const by = cy + 1.5 * step - i * step - bh / 2, inset = i * bw * 0.09;
            rect(buf, W, H, x + inset, by, bw - 2 * inset, bh, i < st.bars ? bcol : dim);
        }
        if (wc && rowH < H) wheel(buf, W, H, x + bw / 2, wr + 2, wr, wc, st.hands);
        x += bw;
    }
    if (wSide) wheel(buf, W, H, x + gap + wr, cy, wr, wc, st.hands);
    return buf;
}

module.exports = { paint, COLORS, WHITE, WHEEL };
