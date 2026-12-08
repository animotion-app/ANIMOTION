'use strict';
/**
 * A QR code (ISO/IEC 18004) of a string, byte mode, error correction M (L for long text), versions 1 to 10: enough for
 * the phone link's address (about 120 characters). Plain Node 8; no dependencies.
 *
 *   const m = qr.encode('https://...');      // { size, dark(x, y) }
 *   qr.rgba(m, 300)                           // a 300 x 300 RGBA picture: black modules on a white card, quiet zone round it
 */

// per version 1..10: [ecc codewords per block, blocks] for L and M
const ECC = {
    L: [null, [7, 1], [10, 1], [15, 1], [20, 1], [26, 1], [18, 2], [20, 2], [24, 2], [30, 2], [18, 4]],
    M: [null, [10, 1], [16, 1], [26, 1], [18, 2], [24, 2], [16, 4], [18, 4], [22, 4], [22, 5], [26, 5]],
};
const FORMAT = { L: 1, M: 0 };

function rawModules(ver) {
    let r = (16 * ver + 128) * ver + 64;
    if (ver >= 2) { const n = Math.floor(ver / 7) + 2; r -= (25 * n - 10) * n - 55; if (ver >= 7) r -= 36; }
    return r;
}
function dataCodewords(ver, ecl) { const [e, b] = ECC[ecl][ver]; return Math.floor(rawModules(ver) / 8) - e * b; }

function gmul(x, y) {
    let z = 0;
    for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((y >>> i) & 1) * x; }
    return z & 0xff;
}
function rsDivisor(degree) {
    const r = new Array(degree).fill(0); r[degree - 1] = 1;
    let root = 1;
    for (let i = 0; i < degree; i++) {
        for (let j = 0; j < r.length; j++) { r[j] = gmul(r[j], root); if (j + 1 < r.length) r[j] ^= r[j + 1]; }
        root = gmul(root, 0x02);
    }
    return r;
}
function rsRemainder(data, div) {
    const r = new Array(div.length).fill(0);
    data.forEach((b) => {
        const f = b ^ r.shift(); r.push(0);
        div.forEach((c, i) => { r[i] ^= gmul(c, f); });
    });
    return r;
}
function alignPositions(ver) {
    if (ver === 1) return [];
    const n = Math.floor(ver / 7) + 2, size = ver * 4 + 17;
    const step = Math.ceil((ver * 4 + 4) / (n * 2 - 2)) * 2;
    const out = [6];
    for (let pos = size - 7; out.length < n; pos -= step) out.splice(1, 0, pos);
    return out;
}

function encode(text) {
    const bytes = Array.from(Buffer.from(String(text), 'utf8'));
    let ver = 0, ecl = 'M';
    for (const e of ['M', 'L']) {
        for (let v = 1; v <= 10; v++) {
            const bits = 4 + (v < 10 ? 8 : 16) + bytes.length * 8;
            if (bits <= dataCodewords(v, e) * 8) { ver = v; ecl = e; break; }
        }
        if (ver) break;
    }
    if (!ver) throw new Error('text too long for a QR code here (' + bytes.length + ' bytes)');
    // the data bits: byte mode, the count, the bytes, the terminator, padding
    const bb = [];
    const put = (v, n) => { for (let i = n - 1; i >= 0; i--) bb.push((v >>> i) & 1); };
    put(4, 4); put(bytes.length, ver < 10 ? 8 : 16); bytes.forEach((b) => put(b, 8));
    const cap = dataCodewords(ver, ecl) * 8;
    put(0, Math.min(4, cap - bb.length));
    put(0, (8 - bb.length % 8) % 8);
    for (let p = 0xec; bb.length < cap; p ^= 0xec ^ 0x11) put(p, 8);
    const data = [];
    for (let i = 0; i < bb.length; i += 8) { let v = 0; for (let j = 0; j < 8; j++) v = (v << 1) | bb[i + j]; data.push(v); }
    // error correction, interleaved
    const [eccLen, nBlocks] = ECC[ecl][ver], raw = Math.floor(rawModules(ver) / 8);
    const nShort = nBlocks - raw % nBlocks, shortLen = Math.floor(raw / nBlocks), div = rsDivisor(eccLen);
    const blocks = [];
    for (let i = 0, k = 0; i < nBlocks; i++) {
        const d = data.slice(k, k + shortLen - eccLen + (i < nShort ? 0 : 1)); k += d.length;
        const e = rsRemainder(d, div);
        if (i < nShort) d.push(0);
        blocks.push(d.concat(e));
    }
    const all = [];
    for (let i = 0; i < blocks[0].length; i++) blocks.forEach((b, j) => { if (i !== shortLen - eccLen || j >= nShort) all.push(b[i]); });

    const size = ver * 4 + 17;
    const mod = [], fn = [];
    for (let y = 0; y < size; y++) { mod.push(new Array(size).fill(false)); fn.push(new Array(size).fill(false)); }
    const set = (x, y, d) => { mod[y][x] = d; fn[y][x] = true; };
    for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
    [[3, 3], [size - 4, 3], [3, size - 4]].forEach(([cx, cy]) => {
        for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
            const x = cx + dx, y = cy + dy, d = Math.max(Math.abs(dx), Math.abs(dy));
            if (x >= 0 && x < size && y >= 0 && y < size) set(x, y, d !== 2 && d !== 4);
        }
    });
    const al = alignPositions(ver), last = al.length - 1;
    al.forEach((ay, i) => al.forEach((ax, j) => {
        if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }));
    const formatBits = (mask) => {
        const d = (FORMAT[ecl] << 3) | mask;
        let r = d;
        for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
        const bits = ((d << 10) | r) ^ 0x5412, bit = (i) => ((bits >>> i) & 1) !== 0;
        for (let i = 0; i <= 5; i++) set(8, i, bit(i));
        set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
        for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
        for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
        for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
        set(8, size - 8, true);
    };
    formatBits(0);
    if (ver >= 7) {
        let r = ver;
        for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25);
        const bits = (ver << 12) | r;
        for (let i = 0; i < 18; i++) { const b = ((bits >>> i) & 1) !== 0, a = size - 11 + i % 3, c = Math.floor(i / 3); set(a, c, b); set(c, a, b); }
    }
    // the codewords, in the zigzag
    let i = 0;
    for (let right = size - 1; right >= 1; right -= 2) {
        if (right === 6) right = 5;
        for (let vert = 0; vert < size; vert++) for (let j = 0; j < 2; j++) {
            const x = right - j, up = ((right + 1) & 2) === 0, y = up ? size - 1 - vert : vert;
            if (!fn[y][x] && i < all.length * 8) { mod[y][x] = ((all[i >>> 3] >>> (7 - (i & 7))) & 1) !== 0; i++; }
        }
    }
    const masks = [
        (x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
        (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => (x * y) % 2 + (x * y) % 3 === 0,
        (x, y) => ((x * y) % 2 + (x * y) % 3) % 2 === 0, (x, y) => ((x + y) % 2 + (x * y) % 3) % 2 === 0,
    ];
    const apply = (m) => { for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fn[y][x] && masks[m](x, y)) mod[y][x] = !mod[y][x]; };
    const penalty = () => {
        let p = 0, dark = 0;
        for (let a = 0; a < 2; a++) for (let u = 0; u < size; u++) {
            let run = 1;
            for (let v = 1; v < size; v++) {
                const c = a ? mod[v][u] : mod[u][v], pv = a ? mod[v - 1][u] : mod[u][v - 1];
                if (c === pv) { run++; if (run === 5) p += 3; else if (run > 5) p++; } else run = 1;
            }
        }
        for (let y = 0; y < size - 1; y++) for (let x = 0; x < size - 1; x++) { const c = mod[y][x]; if (c === mod[y][x + 1] && c === mod[y + 1][x] && c === mod[y + 1][x + 1]) p += 3; }
        for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (mod[y][x]) dark++;
        return p + Math.floor(Math.abs(dark * 20 - size * size * 10) / (size * size)) * 10;
    };
    let best = 0, bestP = Infinity;
    for (let m = 0; m < 8; m++) { apply(m); formatBits(m); const p = penalty(); if (p < bestP) { bestP = p; best = m; } apply(m); }
    apply(best); formatBits(best);
    return { size, version: ver, ecl, dark: (x, y) => x >= 0 && y >= 0 && x < size && y < size && mod[y][x] };
}

/** An px x px RGBA picture of the code: dark modules on a white card with a 4-module quiet zone. */
function rgba(m, px, fg, bg) {
    fg = fg || [0, 0, 0]; bg = bg || [255, 255, 255];
    const total = m.size + 8, s = px / total, out = Buffer.alloc(px * px * 4);
    for (let y = 0; y < px; y++) for (let x = 0; x < px; x++) {
        const d = m.dark(Math.floor(x / s) - 4, Math.floor(y / s) - 4), c = d ? fg : bg, i = (y * px + x) * 4;
        out[i] = c[0]; out[i + 1] = c[1]; out[i + 2] = c[2]; out[i + 3] = 255;
    }
    return out;
}
/** The dark modules as horizontal runs [x, y, length] (module units), for drawing with rectangles. */
function runs(m) {
    const out = [];
    for (let y = 0; y < m.size; y++) {
        let x = 0;
        while (x < m.size) { if (!m.dark(x, y)) { x++; continue; } let n = 1; while (m.dark(x + n, y)) n++; out.push([x, y, n]); x += n; }
    }
    return out;
}

module.exports = { encode, rgba, runs };
