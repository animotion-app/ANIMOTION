'use strict';
/**
 * jpeg_small.js - a JPEG picture made small, a slice at a time (the song's cover on the menu's media page, cover_art.js).
 *
 * The head unit's Node has no picture decoder, and the whole of a 600 x 600 cover at once would hold the clusters up. Two things
 * keep it light: each 8 x 8 block is only worked out at 1, 2, 4 or 8 px a side, the least that still covers the size wanted, and
 * the work comes in steps (decode() is a generator: run it until its time is up, go on at the next turn).
 *
 *   const it = decode(buf, 150);  let s; do { s = it.next(); } while (!s.done);   s.value -> { w, h, data (RGB, 3 bytes a pixel) }
 *
 * Baseline, extended and progressive Huffman JPEGs of 8 bits, grey, YCbCr or RGB, any sampling, restart markers. Throws on
 * anything else (arithmetic coding, CMYK, a broken file). Written for this app from ITU-T T.81. Plain Node 8.
 */
const ZZ = [0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15,
    23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63];
const MAX_SIDE = 4096, STEP = 60;            // blocks' rows between two steps: STEP blocks

/** The code's table: for each length the first code, its symbol's index and the last code; the first 8 bits looked up at once. */
function huffman(counts, symbols) {
    const fast = new Int16Array(256).fill(-1), min = new Int32Array(17), max = new Int32Array(18).fill(-1), at = new Int32Array(17);
    let code = 0, k = 0;
    for (let l = 1; l <= 16; l++) {
        min[l] = code; at[l] = k;
        for (let i = 0; i < counts[l - 1]; i++, code++, k++) {
            if (l <= 8) { const f = code << (8 - l); for (let j = 0; j < 1 << (8 - l); j++) fast[f + j] = (l << 8) | symbols[k]; }
        }
        max[l] = counts[l - 1] ? code - 1 : -1;
        code <<= 1;
    }
    return { fast, min, max, at, symbols };
}

/** The bits of one scan from p on; a marker ends them (zeros after it). */
class Bits {
    constructor(b, p) { this.b = b; this.p = p; this.v = 0; this.n = 0; this.end = false; }
    fill() {
        while (this.n <= 24) {
            let x = 0;
            if (!this.end) {
                if (this.p >= this.b.length) this.end = true;
                else {
                    x = this.b[this.p];
                    if (x === 0xFF) {
                        let q = this.p + 1;
                        while (this.b[q] === 0xFF) q++;
                        if (this.b[q] === 0) this.p = q + 1; else { this.end = true; x = 0; }
                    } else this.p++;
                }
            }
            this.v = (this.v << 8) | x; this.n += 8;
            if (this.n > 24) break;
        }
    }
    bit() { if (this.n < 1) this.fill(); this.n--; return (this.v >>> this.n) & 1; }
    get(k) { if (!k) return 0; if (this.n < k) this.fill(); this.n -= k; return (this.v >>> this.n) & ((1 << k) - 1); }
    /** k bits as a signed value (T.81 EXTEND). */
    signed(k) { if (!k) return 0; const v = this.get(k); return v < 1 << (k - 1) ? v - (1 << k) + 1 : v; }
    sym(t) {
        if (this.n < 16) this.fill();
        const f = t.fast[(this.v >>> (this.n - 8)) & 255];
        if (f >= 0) { this.n -= f >> 8; return f & 255; }
        let c = (this.v >>> (this.n - 8)) & 255;
        for (let l = 9; l <= 16; l++) {
            c = (c << 1) | ((this.v >>> (this.n - l)) & 1);
            if (t.max[l] >= 0 && c <= t.max[l] && c >= t.min[l]) { this.n -= l; return t.symbols[t.at[l] + c - t.min[l]]; }
        }
        throw new Error('bad code');
    }
    /** To the next restart marker, past it. */
    restart() { this.v = 0; this.n = 0; let p = this.p; while (p < this.b.length - 1 && !(this.b[p] === 0xFF && this.b[p + 1] >= 0xD0 && this.b[p + 1] <= 0xD7)) { if (this.b[p] === 0xFF && this.b[p + 1] && this.b[p + 1] !== 0xFF) { this.end = true; return; } p++; } this.p = p + 2; this.end = false; }
}

/** cos table for blocks made N px a side from their first N x N frequencies. */
const BASIS = {};
function basis(N) {
    if (BASIS[N]) return BASIS[N];
    const t = new Float32Array(N * N);
    for (let x = 0; x < N; x++) for (let u = 0; u < N; u++) t[x * N + u] = (u ? 1 : Math.SQRT1_2) * Math.cos((2 * x + 1) * u * Math.PI / (2 * N)) / 2;
    return (BASIS[N] = t);
}

function* decode(b, want) {
    if (!(b.length > 4 && b[0] === 0xFF && b[1] === 0xD8)) throw new Error('not a JPEG');
    const qt = [], dc = [], ac = [];
    let F = null, p = 2, ri = 0, adobe = -1, scans = 0;
    const u16 = (i) => { if (i + 1 >= b.length) throw new Error('cut short'); return (b[i] << 8) | b[i + 1]; };
    for (;;) {
        while (p < b.length && b[p] !== 0xFF) p++;
        while (p < b.length && b[p] === 0xFF) p++;
        if (p >= b.length) break;
        const m = b[p++];
        if (m === 0xD9) break;
        if (m === 0 || m === 1 || (m >= 0xD0 && m <= 0xD8)) continue;
        const len = u16(p), end = p + len;
        if (len < 2 || end > b.length) { if (scans) break; throw new Error('cut short'); }
        let i = p + 2;
        if (m === 0xDB) {
            while (i < end) { const x = b[i++], t = new Int32Array(64); for (let k = 0; k < 64; k++) { t[ZZ[k]] = x >> 4 ? u16(i) : b[i]; i += x >> 4 ? 2 : 1; } qt[x & 15] = t; }
        } else if (m === 0xC4) {
            while (i < end) { const x = b[i++], n = b.slice(i, i + 16); i += 16; let s = 0; for (let k = 0; k < 16; k++) s += n[k]; if (i + s > end) throw new Error('bad table'); (x >> 4 ? ac : dc)[x & 15] = huffman(n, b.slice(i, i + s)); i += s; }
        } else if (m === 0xDD) ri = u16(i);
        else if (m === 0xEE) { if (len >= 14 && b.toString('latin1', i, i + 5) === 'Adobe') adobe = b[i + 11]; } else if (m === 0xC0 || m === 0xC1 || m === 0xC2) {
            if (F) throw new Error('two pictures');
            F = { prog: m === 0xC2, h: u16(i + 1), w: u16(i + 3), c: [] };
            const n = b[i + 5];
            if (b[i] !== 8 || !F.w || !F.h || F.w > MAX_SIDE || F.h > MAX_SIDE || (n !== 1 && n !== 3)) throw new Error(b[i] + ' bits, ' + F.w + 'x' + F.h + ', ' + n + ' parts');
            for (let k = 0; k < n; k++) { const q = i + 6 + 3 * k; F.c.push({ id: b[q], h: b[q + 1] >> 4, v: b[q + 1] & 15, q: b[q + 2], pred: 0 }); }
            F.H = Math.max.apply(null, F.c.map((c) => c.h)); F.V = Math.max.apply(null, F.c.map((c) => c.v));
            if (F.c.some((c) => !c.h || !c.v || c.h > 4 || c.v > 4)) throw new Error('bad sampling');
            if (n === 1) { F.c[0].h = F.c[0].v = F.H = F.V = 1; }
            F.mx = Math.ceil(F.w / 8 / F.H); F.my = Math.ceil(F.h / 8 / F.V);
            // the least of 1, 2, 4, 8 px a block that leaves the shorter side at least what is wanted
            F.N = [1, 2, 4].filter((N) => Math.min(F.w, F.h) * N / 8 >= want)[0] || 8;
            F.c.forEach((c) => { c.bw = Math.ceil(Math.ceil(F.w * c.h / F.H) / 8); c.bh = Math.ceil(Math.ceil(F.h * c.v / F.V) / 8); c.sw = F.mx * c.h; c.sh = F.my * c.v; c.co = new Int16Array(c.sw * c.sh * 64); });
        } else if (m >= 0xC3 && m <= 0xCF && m !== 0xC8) throw new Error('kind ' + (m - 0xC0));
        else if (m === 0xDA) {
            if (!F) throw new Error('no picture');
            const n = b[i++], S = [];
            for (let k = 0; k < n; k++, i += 2) { const c = F.c.filter((x) => x.id === b[i])[0]; if (!c) throw new Error('bad scan'); c.dc = dc[b[i + 1] >> 4]; c.ac = ac[b[i + 1] & 15]; S.push(c); }
            const ss = b[i], se = F.prog ? b[i + 1] : 63, ah = F.prog ? b[i + 2] >> 4 : 0, al = F.prog ? b[i + 2] & 15 : 0;
            if (se > 63 || ss > se) throw new Error('bad scan');
            const B = new Bits(b, end);
            let eob = 0;
            const block = (c, o) => {
                const co = c.co;
                if (!F.prog) {
                    c.pred += B.signed(B.sym(c.dc)); co[o] = c.pred;
                    for (let k = 1; k < 64; k++) { const x = B.sym(c.ac), s = x & 15; if (!s) { if (x < 0xF0) break; k += 15; continue; } k += x >> 4; if (k > 63) break; co[o + ZZ[k]] = B.signed(s); }
                } else if (!ss) {
                    if (!ah) { c.pred += B.signed(B.sym(c.dc)); co[o] = c.pred << al; } else if (B.bit()) co[o] |= 1 << al;
                } else if (!ah) {
                    if (eob) { eob--; return; }
                    for (let k = ss; k <= se; k++) { const x = B.sym(c.ac), s = x & 15, r = x >> 4; if (!s) { if (r < 15) { eob = (1 << r) - 1 + B.get(r); break; } k += 15; continue; } k += r; if (k > 63) break; co[o + ZZ[k]] = B.signed(s) * (1 << al); }
                } else {
                    // later bits of coefficients seen before, new ones among them (T.81 G.1.2.3)
                    const p1 = 1 << al, more = (z) => { if (B.bit() && !(co[z] & p1)) co[z] += co[z] > 0 ? p1 : -p1; };
                    let k = ss;
                    if (!eob) {
                        for (; k <= se; k++) {
                            const x = B.sym(c.ac), s = x & 15;
                            let r = x >> 4, v = 0;
                            if (!s) { if (r < 15) { eob = (1 << r) + B.get(r); break; } } else v = B.bit() ? p1 : -p1;
                            for (; k <= se; k++) { const z = o + ZZ[k]; if (co[z]) more(z); else if (!r) { if (v) co[z] = v; break; } else r--; }
                        }
                    }
                    if (eob) { for (; k <= se; k++) { const z = o + ZZ[k]; if (co[z]) more(z); } eob--; }
                }
            };
            const one = S.length === 1, total = one ? S[0].bw * S[0].bh : F.mx * F.my;
            S.forEach((c) => { c.pred = 0; });
            for (let k = 0; k < total; k++) {
                if (ri && k && k % ri === 0) { B.restart(); eob = 0; S.forEach((c) => { c.pred = 0; }); }
                if (one) { const c = S[0]; block(c, (Math.floor(k / c.bw) * c.sw + k % c.bw) * 64); } else {
                    const x = k % F.mx, y = Math.floor(k / F.mx);
                    for (let j = 0; j < S.length; j++) { const c = S[j]; for (let v = 0; v < c.v; v++) for (let h = 0; h < c.h; h++) block(c, ((y * c.v + v) * c.sw + x * c.h + h) * 64); }
                }
                if (k % STEP === STEP - 1) yield;
            }
            scans++;
            p = B.p;
            continue;
        }
        p = end;
    }
    if (!F || !scans) throw new Error('no picture');
    // the blocks at N px a side, each part in its own plane
    const N = F.N, T = basis(N), tmp = new Float32Array(N * N);
    let done = 0;
    for (const c of F.c) {
        const q = qt[c.q], W = c.sw * N, out = c.px = new Uint8Array(W * c.sh * N), co = c.co;
        if (!q) throw new Error('no table');
        for (let by = 0; by < c.sh; by++) {
            for (let bx = 0; bx < c.sw; bx++) {
                const o = (by * c.sw + bx) * 64;
                if (N === 1) { out[by * W + bx] = Math.max(0, Math.min(255, co[o] * q[0] / 8 + 128.5)); } else {
                    // (rows, then columns; N of 8 frequencies: the sum's scale N / 8 of the full block's is in the 1/2 of each side)
                    for (let v = 0; v < N; v++) for (let x = 0; x < N; x++) { let s = 0; for (let u = 0; u < N; u++) { const k = v * 8 + u; if (co[o + k]) s += co[o + k] * q[k] * T[x * N + u]; } tmp[v * N + x] = s; }
                    for (let x = 0; x < N; x++) for (let y = 0; y < N; y++) { let s = 0; for (let v = 0; v < N; v++) s += tmp[v * N + x] * T[y * N + v]; out[(by * N + y) * W + bx * N + x] = Math.max(0, Math.min(255, s + 128.5)); }
                }
                if (++done % (STEP * 2) === 0) yield;
            }
        }
        c.co = null;
    }
    const w = Math.max(1, Math.round(F.w * N / 8)), h = Math.max(1, Math.round(F.h * N / 8)), data = new Uint8Array(w * h * 3), C = F.c, rgb = adobe === 0 || (C.length === 3 && C[0].id === 82 && C[1].id === 71 && C[2].id === 66);
    const cl = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);
    for (let y = 0; y < h; y++) {
        const r = C.map((c) => Math.min(c.sh * N - 1, Math.floor(y * c.v / F.V)) * c.sw * N);
        for (let x = 0; x < w; x++) {
            const o = (y * w + x) * 3, Y = C[0].px[r[0] + Math.floor(x * C[0].h / F.H)];
            if (C.length === 1) { data[o] = data[o + 1] = data[o + 2] = Y; continue; }
            const a = C[1].px[r[1] + Math.floor(x * C[1].h / F.H)], d = C[2].px[r[2] + Math.floor(x * C[2].h / F.H)];
            if (rgb) { data[o] = Y; data[o + 1] = a; data[o + 2] = d; } else {
                data[o] = cl(Y + 1.402 * (d - 128) + 0.5); data[o + 1] = cl(Y - 0.344136 * (a - 128) - 0.714136 * (d - 128) + 0.5); data[o + 2] = cl(Y + 1.772 * (a - 128) + 0.5);
            }
        }
        if (y % 24 === 23) yield;
    }
    return { w, h, data };
}

module.exports = { decode };
