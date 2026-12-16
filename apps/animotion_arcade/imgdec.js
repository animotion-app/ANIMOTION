'use strict';
/**
 * imgdec.js - pictures for the car's screen from the web (0.10.28: the Cloud Gaming section's game covers). The car
 * has no image decoder an app can use, so this reads them itself: PNG (8 bits a channel, any colour type, not
 * interlaced) and JPEG (baseline and progressive, Huffman, 8-bit, grey or YCbCr, any sampling, restart markers).
 *
 *   decode(buf)               -> { w, h, rgba (Uint8Array) }, throws on what it can't read
 *   shrink(img, w)            -> the picture averaged down to w wide (its shape kept), or itself if it's no wider
 *   kind(buf)                 -> 'png' | 'jpeg' | 'jpeg-progressive' | '' (for the log)
 *
 * Plain Node 8 (zlib for PNG's deflate). Written for small pictures (a cover is ~200x300): a plain float IDCT.
 */
const zlib = require('zlib');

function kind(b) {
    if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
    if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
        for (let i = 2; i + 3 < b.length;) {
            if (b[i] !== 0xff) return 'jpeg';
            const m = b[i + 1];
            if (m === 0xc2) return 'jpeg-progressive';
            if (m === 0xc0 || m === 0xc1) return 'jpeg';
            if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01 || m === 0xff) { i += m === 0xff ? 1 : 2; continue; }
            i += 2 + ((b[i + 2] << 8) | b[i + 3]);
        }
        return 'jpeg';
    }
    return '';
}
function decode(b) {
    const k = kind(b);
    if (k === 'png') return png(b);
    if (k) return jpeg(b);
    throw new Error('not a PNG or JPEG');
}

/* ---------------- PNG ---------------- */
function png(b) {
    let i = 8, w = 0, h = 0, depth = 0, type = 0, inter = 0, pal = null, trns = null;
    const idat = [];
    while (i + 8 <= b.length) {
        const n = b.readUInt32BE(i), t = b.toString('latin1', i + 4, i + 8), d = b.slice(i + 8, i + 8 + n);
        if (t === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); depth = d[8]; type = d[9]; inter = d[12]; }
        else if (t === 'PLTE') pal = d;
        else if (t === 'tRNS') trns = d;
        else if (t === 'IDAT') idat.push(d);
        else if (t === 'IEND') break;
        i += 12 + n;
    }
    if (!w || !h || w > 4096 || h > 4096) throw new Error('PNG: bad size');
    if (inter) throw new Error('PNG: interlaced');
    if (depth !== 8 && !(type === 3 && (depth === 1 || depth === 2 || depth === 4))) throw new Error('PNG: ' + depth + '-bit');
    const ch = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type];
    if (!ch) throw new Error('PNG: colour type ' + type);
    const raw = zlib.inflateSync(Buffer.concat(idat));
    const bpp = Math.max(1, ch * depth >> 3), stride = (w * ch * depth + 7) >> 3;
    const out = new Uint8Array(w * h * 4), line = new Uint8Array(stride), prev = new Uint8Array(stride);
    let p = 0;
    for (let y = 0; y < h; y++) {
        const f = raw[p++];
        for (let x = 0; x < stride; x++) {
            const v = raw[p++], a = x >= bpp ? line[x - bpp] : 0, u = prev[x], c = x >= bpp ? prev[x - bpp] : 0;
            let r;
            if (f === 0) r = v; else if (f === 1) r = v + a; else if (f === 2) r = v + u; else if (f === 3) r = v + ((a + u) >> 1);
            else { const pp = a + u - c, pa = Math.abs(pp - a), pb = Math.abs(pp - u), pc = Math.abs(pp - c); r = v + (pa <= pb && pa <= pc ? a : pb <= pc ? u : c); }
            line[x] = r & 255;
        }
        for (let x = 0, o = y * w * 4; x < w; x++, o += 4) {
            if (type === 3) {
                const ix = depth === 8 ? line[x] : (line[(x * depth) >> 3] >> (8 - depth - ((x * depth) & 7))) & ((1 << depth) - 1);
                out[o] = pal ? pal[ix * 3] : 0; out[o + 1] = pal ? pal[ix * 3 + 1] : 0; out[o + 2] = pal ? pal[ix * 3 + 2] : 0; out[o + 3] = trns && ix < trns.length ? trns[ix] : 255;
            } else if (ch === 1 || ch === 2) { const g = line[x * ch]; out[o] = out[o + 1] = out[o + 2] = g; out[o + 3] = ch === 2 ? line[x * 2 + 1] : 255; }
            else { out[o] = line[x * ch]; out[o + 1] = line[x * ch + 1]; out[o + 2] = line[x * ch + 2]; out[o + 3] = ch === 4 ? line[x * 4 + 3] : 255; }
        }
        prev.set(line);
    }
    return { w, h, rgba: out };
}

/* ---------------- JPEG ---------------- */
const ZZ = new Int32Array([0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28,
    35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63]);
const COS = (() => { const c = new Float64Array(64); for (let x = 0; x < 8; x++) for (let u = 0; u < 8; u++) c[x * 8 + u] = (u === 0 ? Math.SQRT1_2 : 1) / 2 * Math.cos((2 * x + 1) * u * Math.PI / 16); return c; })();

function huff(lengths, vals) {
    const maxc = new Int32Array(18).fill(-1), minc = new Int32Array(17), ptr = new Int32Array(17);
    let code = 0, k = 0;
    for (let l = 1; l <= 16; l++) {
        ptr[l] = k; minc[l] = code;
        code += lengths[l - 1]; k += lengths[l - 1];
        if (lengths[l - 1]) maxc[l] = code - 1;
        code <<= 1;
    }
    return { maxc, minc, ptr, vals };
}

function jpeg(b) {
    const qt = [], ht = [[], []];
    let frame = null, reset = 0, adobe = -1, i = 2;
    const u16 = (p) => (b[p] << 8) | b[p + 1];
    while (i < b.length) {
        if (b[i] !== 0xff) { i++; continue; }
        const m = b[i + 1];
        if (m === 0xff) { i++; continue; }
        i += 2;
        if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01) continue;
        if (m === 0xd9) break;
        const len = u16(i), end = i + len;
        if (m === 0xdb) {                                     // quantisation tables
            let p = i + 2;
            while (p < end) {
                const pq = b[p] >> 4, tq = b[p] & 15; p++;
                const t = new Int32Array(64);
                for (let k = 0; k < 64; k++) { t[ZZ[k]] = pq ? u16(p + k * 2) : b[p + k]; }
                p += pq ? 128 : 64; qt[tq] = t;
            }
        } else if (m === 0xc4) {                              // Huffman tables
            let p = i + 2;
            while (p < end) {
                const tc = b[p] >> 4, th = b[p] & 15, lens = b.slice(p + 1, p + 17);
                let n = 0; for (let k = 0; k < 16; k++) n += lens[k];
                ht[tc][th] = huff(lens, b.slice(p + 17, p + 17 + n)); p += 17 + n;
            }
        } else if (m === 0xdd) reset = u16(i + 2);
        else if (m === 0xee && b.toString('latin1', i + 2, i + 7) === 'Adobe') adobe = b[i + 13];
        else if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
            if (m !== 0xc0 && m !== 0xc1 && m !== 0xc2) throw new Error('JPEG: SOF' + (m - 0xc0) + ' (not baseline or progressive)');
            if (b[i + 2] !== 8) throw new Error('JPEG: ' + b[i + 2] + '-bit');
            const h = u16(i + 3), w = u16(i + 5), nc = b[i + 7];
            if (!w || !h || w > 4096 || h > 4096) throw new Error('JPEG: bad size');
            if (nc !== 1 && nc !== 3) throw new Error('JPEG: ' + nc + ' components');
            const comps = [];
            let mh = 1, mv = 1;
            for (let k = 0; k < nc; k++) {
                const p = i + 8 + k * 3, c = { id: b[p], h: b[p + 1] >> 4, v: b[p + 1] & 15, tq: b[p + 2] };
                if (!c.h || !c.v) throw new Error('JPEG: bad sampling');
                mh = Math.max(mh, c.h); mv = Math.max(mv, c.v); comps.push(c);
            }
            const mcuw = Math.ceil(w / (8 * mh)), mcuh = Math.ceil(h / (8 * mv));
            comps.forEach((c) => {
                c.bpl = Math.ceil(Math.ceil(w * c.h / mh) / 8); c.bpc = Math.ceil(Math.ceil(h * c.v / mv) / 8);
                c.stride = mcuw * c.h; c.rows = mcuh * c.v;
                c.data = new Int32Array(c.stride * c.rows * 64); c.pred = 0;
            });
            frame = { w, h, comps, mh, mv, mcuw, mcuh, progressive: m === 0xc2 };
        } else if (m === 0xda) {                              // a scan
            if (!frame) throw new Error('JPEG: a scan before the frame');
            const ns = b[i + 2], sc = [];
            for (let k = 0; k < ns; k++) {
                const id = b[i + 3 + k * 2], t = b[i + 4 + k * 2], c = frame.comps.find((x) => x.id === id);
                if (!c) throw new Error('JPEG: unknown component');
                c.dc = ht[0][t >> 4]; c.ac = ht[1][t & 15]; sc.push(c);
            }
            const p = i + 3 + ns * 2;
            i = scan(b, end, frame, sc, reset, b[p], b[p + 1], b[p + 2] >> 4, b[p + 2] & 15);
            continue;
        }
        i = end;
    }
    if (!frame) throw new Error('JPEG: no frame');
    return finish(frame, qt, adobe);
}

/** one scan's entropy-coded data, from p; returns where it ended (the next marker) */
function scan(b, p, f, sc, reset, ss, se, ah, al) {
    let bits = 0, nb = 0, eob = 0, acState = 0, acNext = 0;
    const bit = () => {
        if (nb === 0) {
            if (p >= b.length) return 0;
            let v = b[p];
            if (v === 0xff) {
                const n = b[p + 1];
                if (n === 0) p += 2;
                else return 0;                                // a marker: zeros from here on
            } else p++;
            bits = v; nb = 8;
        }
        nb--;
        return (bits >> nb) & 1;
    };
    const get = (n) => { let v = 0; while (n--) v = (v << 1) | bit(); return v; };
    const ext = (n) => { if (n === 0) return 0; if (n === 1) return bit() ? 1 : -1; const v = get(n); return v >= 1 << (n - 1) ? v : v + (-1 << n) + 1; };
    const dec = (t) => {
        if (!t) throw new Error('JPEG: missing Huffman table');
        let code = 0;
        for (let l = 1; l <= 16; l++) { code = (code << 1) | bit(); if (code <= t.maxc[l]) return t.vals[t.ptr[l] + code - t.minc[l]]; }
        return 0;
    };
    const prog = f.progressive;
    const block = (c, o) => {
        const d = c.data;
        if (!prog) {
            const t = dec(c.dc); d[o] = (c.pred += ext(t));
            for (let k = 1; k < 64;) {
                const rs = dec(c.ac), s = rs & 15, r = rs >> 4;
                if (!s) { if (r < 15) break; k += 16; continue; }
                k += r; if (k > 63) break;
                d[o + ZZ[k]] = ext(s); k++;
            }
        } else if (ss === 0) {                                // DC
            if (ah === 0) { const t = dec(c.dc); d[o] = (c.pred += ext(t) * (1 << al)); }
            else if (bit()) d[o] |= 1 << al;
        } else if (ah === 0) {                                // AC, first
            if (eob > 0) { eob--; return; }
            for (let k = ss; k <= se;) {
                const rs = dec(c.ac), s = rs & 15, r = rs >> 4;
                if (!s) { if (r < 15) { eob = get(r) + (1 << r) - 1; break; } k += 16; continue; }
                k += r; if (k > 63) break;
                d[o + ZZ[k]] = ext(s) * (1 << al); k++;
            }
        } else {                                              // AC, refinement
            let k = ss, r = 0;
            while (k <= se) {
                const z = o + ZZ[k], sg = d[z] < 0 ? -1 : 1;
                if (acState === 0) {
                    const rs = dec(c.ac), s = rs & 15; r = rs >> 4;
                    if (!s) { if (r < 15) { eob = get(r) + (1 << r); acState = 4; } else { r = 16; acState = 1; } }
                    else { acNext = ext(s); acState = r ? 2 : 3; }
                    continue;
                }
                if (acState === 1 || acState === 2) {
                    if (d[z]) d[z] += sg * (bit() << al);
                    else { r--; if (r === 0) acState = acState === 2 ? 3 : 0; }
                } else if (acState === 3) {
                    if (d[z]) d[z] += sg * (bit() << al);
                    else { d[z] = acNext * (1 << al); acState = 0; }
                } else if (d[z]) d[z] += sg * (bit() << al);   // 4: to the end of the band
                k++;
            }
            if (acState === 4) { eob--; if (eob === 0) acState = 0; }
        }
    };
    const single = sc.length === 1, c0 = sc[0];
    const total = single ? c0.bpl * c0.bpc : f.mcuw * f.mcuh;
    let n = 0;
    while (n < total) {
        const todo = reset ? Math.min(total - n, reset) : total;
        sc.forEach((c) => { c.pred = 0; }); eob = 0; acState = 0;
        for (let q = 0; q < todo; q++, n++) {
            if (single) {
                const row = Math.floor(n / c0.bpl), col = n % c0.bpl;
                block(c0, (row * c0.stride + col) * 64);
            } else {
                const mr = Math.floor(n / f.mcuw), mc = n % f.mcuw;
                for (let s = 0; s < sc.length; s++) {
                    const c = sc[s];
                    for (let v = 0; v < c.v; v++) for (let h = 0; h < c.h; h++) block(c, ((mr * c.v + v) * c.stride + mc * c.h + h) * 64);
                }
            }
        }
        // the restart marker (or the end): bits start again after it
        nb = 0;
        while (p + 1 < b.length && !(b[p] === 0xff && b[p + 1] !== 0 && b[p + 1] !== 0xff)) p++;
        if (p + 1 < b.length && b[p + 1] >= 0xd0 && b[p + 1] <= 0xd7) p += 2;
        else if (n < total) break;
    }
    // the next marker
    while (p + 1 < b.length && !(b[p] === 0xff && b[p + 1] !== 0 && !(b[p + 1] >= 0xd0 && b[p + 1] <= 0xd7))) p++;
    return p;
}

/** dequantise, IDCT, colour */
function finish(f, qt, adobe) {
    const planes = f.comps.map((c) => {
        const q = qt[c.tq];
        if (!q) throw new Error('JPEG: missing quantisation table');
        const W = c.stride * 8, out = new Uint8Array(W * c.rows * 8), blk = new Float64Array(64), tmp = new Float64Array(64);
        for (let by = 0; by < c.rows; by++) for (let bx = 0; bx < c.stride; bx++) {
            const o = (by * c.stride + bx) * 64;
            for (let k = 0; k < 64; k++) blk[k] = c.data[o + k] * q[k];
            // rows then columns: f(x) = sum_u C(u)/2 cos(...) F(u)
            for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
                let s = 0; for (let u = 0; u < 8; u++) s += COS[x * 8 + u] * blk[y * 8 + u];
                tmp[y * 8 + x] = s;
            }
            for (let x = 0; x < 8; x++) for (let y = 0; y < 8; y++) {
                let s = 0; for (let v = 0; v < 8; v++) s += COS[y * 8 + v] * tmp[v * 8 + x];
                const r = Math.round(s + 128);
                out[(by * 8 + y) * W + bx * 8 + x] = r < 0 ? 0 : r > 255 ? 255 : r;
            }
        }
        return { px: out, W, sx: c.h / f.mh, sy: c.v / f.mv };
    });
    const w = f.w, h = f.h, rgba = new Uint8Array(w * h * 4);
    const at = (pl, x, y) => pl.px[Math.floor(y * pl.sy) * pl.W + Math.floor(x * pl.sx)];
    const ycc = planes.length === 3 && adobe !== 0;
    for (let y = 0, o = 0; y < h; y++) for (let x = 0; x < w; x++, o += 4) {
        if (planes.length === 1) { const g = at(planes[0], x, y); rgba[o] = rgba[o + 1] = rgba[o + 2] = g; }
        else if (!ycc) { rgba[o] = at(planes[0], x, y); rgba[o + 1] = at(planes[1], x, y); rgba[o + 2] = at(planes[2], x, y); }
        else {
            const Y = at(planes[0], x, y), cb = at(planes[1], x, y) - 128, cr = at(planes[2], x, y) - 128;
            const r = Y + 1.402 * cr, g = Y - 0.344136 * cb - 0.714136 * cr, bl = Y + 1.772 * cb;
            rgba[o] = r < 0 ? 0 : r > 255 ? 255 : r; rgba[o + 1] = g < 0 ? 0 : g > 255 ? 255 : g; rgba[o + 2] = bl < 0 ? 0 : bl > 255 ? 255 : bl;
        }
        rgba[o + 3] = 255;
    }
    return { w, h, rgba };
}

/** averaged down to w wide (box), its shape kept */
function shrink(img, w) {
    if (img.w <= w) return img;
    const h = Math.max(1, Math.round(img.h * w / img.w)), out = new Uint8Array(w * h * 4), s = img.rgba;
    for (let y = 0; y < h; y++) {
        const y0 = Math.floor(y * img.h / h), y1 = Math.max(y0 + 1, Math.floor((y + 1) * img.h / h));
        for (let x = 0; x < w; x++) {
            const x0 = Math.floor(x * img.w / w), x1 = Math.max(x0 + 1, Math.floor((x + 1) * img.w / w));
            let r = 0, g = 0, b = 0, a = 0, n = 0;
            for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) { const i = (yy * img.w + xx) * 4; r += s[i]; g += s[i + 1]; b += s[i + 2]; a += s[i + 3]; n++; }
            const o = (y * w + x) * 4; out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; out[o + 3] = a / n;
        }
    }
    return { w, h, rgba: out };
}

module.exports = { decode, shrink, kind };
