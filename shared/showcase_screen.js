'use strict';
/**
 * Custom Screens' Showcase design: the driver's picture across the whole centre screen, or a short video clip (only while
 * the car is in Park), sent from the phone (the QR code shows here while there is neither; shared/relay.js). A slim bar
 * along the bottom has the speed, gear and drive mode. The picture is uploaded to the renderer once per version; the
 * clip's frames (4:2:0, shared/showcase.js) are turned into RGBA here, one at a time, CLIP_FPS a second.
 */
const SC = require('./showcase');
const qr = require('./qr');
const rec = require('./kit/record');

const SW = 1600;
const PIC_ID = 0x5c000101, VID_ID = 0x5c000102;
const PILL = [40, 0, 120, 26];
let picV = -1, frameAt = -1, rgba = null, yuvBuf = null, qrKey = '', qrRuns = null, qrSize = 0;

/** A 4:2:0 atlas (Y w x h, then U and V side by side in h/2 rows; full-range BT.601) into RGBA. */
function toRgba(src, w, h, out) {
    const ch = w * h, half = w >> 1;
    for (let y = 0; y < h; y++) {
        const cr = ch + (y >> 1) * w;
        let o = y * w * 4, yi = y * w;
        for (let x = 0; x < w; x++) {
            const Y = src[yi + x], u = src[cr + (x >> 1)] - 128, v = src[cr + half + (x >> 1)] - 128;
            let r = Y + ((359 * v) >> 8), g = Y - ((88 * u + 183 * v) >> 8), b = Y + ((454 * u) >> 8);
            out[o++] = r < 0 ? 0 : r > 255 ? 255 : r; out[o++] = g < 0 ? 0 : g > 255 ? 255 : g; out[o++] = b < 0 ? 0 : b > 255 ? 255 : b; out[o++] = 255;
        }
    }
}

/**
 * o: { media (MediaStore, TARGETS.screen), relay, parked, bottom, now, us, mode, sport }; d: the car's data.
 * Returns the buttons as the other designs do.
 */
function draw(cv, d, o) {
    const m = o.media, H = o.bottom || 520;
    cv.clear('#030409');
    const pic = m && m.hasPicture(), clip = m && m.hasClip() && o.parked;
    if (pic) {
        if (m.version !== picV) { rec.setImage(PIC_ID, m.pw, m.ph, m.pic); picV = m.version; }
        cv.image(PIC_ID, 0, 0, SW, H);
    }
    if (clip) {
        // the clip's frame for now, letterboxed at 16:9 in the middle (over the picture, or black)
        const f = Math.floor(o.now / (1000 / SC.CLIP_FPS)) % m.frames;
        if (f !== frameAt) {
            yuvBuf = yuvBuf && yuvBuf.length === m.fb ? yuvBuf : Buffer.alloc(m.fb);
            rgba = rgba && rgba.length === m.vw * m.vh * 4 ? Buffer.from(rgba) : Buffer.alloc(m.vw * m.vh * 4);
            if (m.readFrame(f, yuvBuf)) { toRgba(yuvBuf, m.vw, m.vh, rgba); rec.setImage(VID_ID, m.vw, m.vh, rgba); }
            frameAt = f;
        }
        const vw = Math.round(H * m.vw / m.vh), vx = Math.round((SW - vw) / 2);
        if (!pic) cv.fillRect(0, 0, SW, H, '#000000');
        cv.image(VID_ID, vx, 0, vw, H);
    }
    if (!pic && !clip) {
        // nothing yet (or a clip while driving): the phone link's QR code and what to do
        cv.gradientRect(0, 0, SW, H, [[0, '#0b1424'], [1, '#030409']]);
        const url = o.relay ? o.relay.url() : '';
        if (url && url !== qrKey) { try { const q = qr.encode(url); qrRuns = qr.runs(q); qrSize = q.size; } catch (e) { qrRuns = null; } qrKey = url; }
        const side = Math.min(320, H - 120), qx = 260, qy = Math.round((H - side) / 2) - 10;
        if (qrRuns && !(m && m.hasClip())) {
            cv.roundRect(qx, qy, side, side, 16, '#ffffff');
            const s = (side - 28) / qrSize;
            qrRuns.forEach(([x, y, n]) => cv.fillRect(qx + 14 + x * s, qy + 14 + y * s, n * s + 0.6, s + 0.6, '#000000'));
        }
        const tx = m && m.hasClip() ? SW / 2 : 940, al = m && m.hasClip() ? 'center' : 'center';
        if (m && m.hasClip()) cv.text('Your video plays here in Park', tx, H / 2, 34, '#ffffff', { align: al, font: 'bold', literal: true });
        else {
            cv.text('Scan with your phone', tx, H / 2 - 40, 38, '#ffffff', { align: al, font: 'bold', literal: true });
            cv.text('to put a picture or a video on this screen', tx, H / 2 + 4, 22, '#7fbfff', { align: al, literal: true });
            const st = !o.relay ? '' : o.relay.state === 'on' ? 'The car is online' : o.relay.state === 'offline' ? 'Get the car online: Store, Settings, Wi-Fi' : 'Connecting...';
            cv.text(st, tx, H / 2 + 44, 18, '#8a96a8', { align: al, literal: true });
        }
    }
    // the bar along the bottom: speed, gear, drive mode
    const by = H - 62;
    cv.gradientRect(0, by - 30, SW, H - by + 30, [[0, '#00000000'], [0.45, '#000000aa'], [1, '#000000d0']]);
    const kmh = d && typeof d.speed === 'number' ? d.speed : null, spd = kmh === null ? '--' : String(Math.round(o.us ? kmh * 0.621371 : kmh));
    cv.text(spd, SW - 300, by + 40, 40, '#ffffff', { align: 'right', font: 'bold', literal: true });
    cv.text(o.us ? 'mph' : 'km/h', SW - 290, by + 40, 18, '#9fb3cc', { literal: true });
    const gear = d && d.stage ? d.stage : d && typeof d.gear === 'number' && d.gear > 0 ? String(d.gear) : '-';
    cv.text(gear, SW - 120, by + 40, 40, o.sport ? '#ff6a55' : '#7fbfff', { align: 'center', font: 'bold', literal: true });
    if (o.mode) cv.text(o.mode, SW - 380, by + 40, 16, '#9fb3cc', { align: 'right', literal: true });
    const pill = [PILL[0], H - 44, PILL[2], PILL[3]];
    cv.roundRect(pill[0], pill[1], pill[2], pill[3], pill[3] / 2, '#ffffff22');
    cv.text('DESIGN', pill[0] + pill[2] / 2, pill[1] + 19, 16, '#ffffff', { align: 'center', font: 'bold', literal: true });
    return { styleBtn: [-100, -100, 1], unitsBtn: [SW - 290, by + 30, 50], designBtn: pill, startBtn: pill };
}

module.exports = { draw };
