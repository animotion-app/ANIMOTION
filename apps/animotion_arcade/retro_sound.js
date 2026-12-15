'use strict';
/**
 * retro_sound.js - a Retro game's sound for a phone (0.10.6, the owner: "i want retro audio"). The car's own speakers are
 * closed to apps (the car check: EACCES on the sound card), so the sound goes to one phone, as the controller's speaker.
 *
 *   const s = new Sound(inRate)   a core pushes its samples, at its own rate, as they're made:
 *   s.push(x)                     one sample, -1..1 (left and right already mixed)
 *   s.pushI16(arr, n)             n 16-bit samples
 *   s.avail()                     samples waiting (at RATE)
 *   s.take()                      { d: base64 of a chunk (below), n: samples } or null
 *
 * On the way: a box filter down to RATE (the average of the samples in each output step: cheap, and it keeps the
 * square waves of the old consoles from folding back as whistles), a DC block (the Game Boy's silence sits at -1) and
 * a soft limit. A chunk is mu-law, a byte a sample (as phone calls are sent: 38 dB clean on the consoles' square waves,
 * where 4-bit ADPCM was 10-14 dB): 16000 samples a second = 16 KB a second, 21 KB as text (75 MB an hour of play).
 * decode() is the same as the phone page's (server/arcade/phone.html), for the bench.
 *
 * Plain Node 8.
 */
const RATE = 16000;
// mu-law, 8 bits a sample (as phone calls do): 38 dB clean on the consoles' square waves, where 4-bit ADPCM was 10-14 dB
const MU = Math.log1p(255);
const UNMU = new Float32Array(256);
for (let b = 0; b < 256; b++) { const q = (b << 24 >> 24) / 127, a = Math.abs(q); UNMU[b] = (q < 0 ? -1 : 1) * (Math.pow(256, a) - 1) / 255; }

class Sound {
    constructor(inRate, gain) {
        this.inRate = inRate; this.gain = gain || 1;
        this.buf = new Int16Array(8192); this.len = 0;
        this.acc = 0; this.cnt = 0; this.phase = 0;
        this.dcIn = 0; this.dcOut = 0;
    }
    push(x) {
        this.acc += x; this.cnt++;
        this.phase += RATE;
        if (this.phase < this.inRate) return;
        this.phase -= this.inRate;
        let v = this.acc / this.cnt * this.gain;
        this.acc = 0; this.cnt = 0;
        // DC block: y = x - x1 + 0.995 y1
        const y = v - this.dcIn + 0.995 * this.dcOut; this.dcIn = v; this.dcOut = y; v = y;
        // soft limit near full scale
        if (v > 0.8) v = 0.8 + (v - 0.8) / (1 + (v - 0.8) * 5); else if (v < -0.8) v = -0.8 + (v + 0.8) / (1 - (v + 0.8) * 5);
        if (this.len >= this.buf.length) { this.len = 0; }                 // nobody took it for half a second: start over
        this.buf[this.len++] = v >= 1 ? 32767 : v <= -1 ? -32768 : Math.round(v * 32767);
    }
    pushI16(a, n) { for (let i = 0; i < n; i++) this.push(a[i] / 32768); }
    avail() { return this.len; }
    take() {
        if (!this.len) return null;
        const n = this.len, b = encode(this.buf, n);
        this.len = 0;
        return { d: b.toString('base64'), n };
    }
}

/** n 16-bit samples -> n mu-law bytes */
function encode(pcm, n) {
    const out = Buffer.alloc(n);
    for (let i = 0; i < n; i++) {
        const x = pcm[i] / 32768, a = x < 0 ? -x : x, q = Math.round(Math.log1p(255 * a) / MU * 127);
        out[i] = (x < 0 ? -q : q) & 255;
    }
    return out;
}

/** n mu-law bytes -> n samples (-1..1) */
function decode(bytes, n, out) {
    out = out || new Float32Array(n);
    for (let i = 0; i < n; i++) out[i] = UNMU[bytes[i]];
    return out;
}

module.exports = { Sound, encode, decode, RATE };
