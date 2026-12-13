'use strict';
/**
 * unzip.js - takes the game out of a .zip a player sends (most game files come zipped). Reads the zip's own table of
 * contents (the central directory at its end), picks the biggest file whose name ends in one of `exts`, and unpacks it
 * (stored, or deflate: the two ways zips are made). Nothing is written to disk here.
 *
 *   Unzip.isZip(buf)                      -> true for a zip (it starts "PK\3\4")
 *   Unzip.pick(buf, exts, max)            -> { name, data } | { why }
 *
 * `max`: the largest game it will unpack; a file that says it is bigger, or that unpacks to anything but the size it
 * says, is refused. Plain Node 8 (zlib.inflateRawSync).
 */
const zlib = require('zlib');

function isZip(buf) { return !!buf && buf.length > 30 && buf.readUInt32LE(0) === 0x04034B50; }

function entries(buf) {
    // the end-of-central-directory record: in the last 64 KB + 22 bytes (a zip comment can come after it)
    const stop = Math.max(0, buf.length - 0xFFFF - 22);
    let eocd = -1;
    for (let i = buf.length - 22; i >= stop; i--) { if (buf.readUInt32LE(i) === 0x06054B50) { eocd = i; break; } }
    if (eocd < 0) return null;
    const count = buf.readUInt16LE(eocd + 10);
    let p = buf.readUInt32LE(eocd + 16);
    const out = [];
    for (let n = 0; n < count && p + 46 <= buf.length; n++) {
        if (buf.readUInt32LE(p) !== 0x02014B50) return null;
        const flags = buf.readUInt16LE(p + 8), method = buf.readUInt16LE(p + 10);
        const csize = buf.readUInt32LE(p + 20), usize = buf.readUInt32LE(p + 24);
        const nlen = buf.readUInt16LE(p + 28), xlen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32);
        const local = buf.readUInt32LE(p + 42);
        const name = buf.toString(flags & 0x800 ? 'utf8' : 'latin1', p + 46, p + 46 + nlen);
        out.push({ name, method, csize, usize, local, encrypted: !!(flags & 1) });
        p += 46 + nlen + xlen + clen;
    }
    return out;
}

function pick(buf, exts, max) {
    const list = entries(buf);
    if (!list) return { why: 'That zip file looks damaged' };
    const re = new RegExp('\\.(' + exts.join('|') + ')$', 'i');
    const games = list.filter((e) => re.test(e.name) && !/(^|\/)__MACOSX\//.test(e.name) && !/\/$/.test(e.name));
    if (!games.length) return { why: 'No game file in that zip (it needs a .' + exts.join(', .') + ' file)' };
    games.sort((a, b) => b.usize - a.usize);
    const e = games[0];
    const short = e.name.split('/').pop();
    if (e.encrypted) return { why: short + ' is password-protected in the zip' };
    if (e.usize > max) return { why: short + ' is too big: ' + Math.round(max / 1048576) + ' MB at most' };
    if (e.local + 30 > buf.length || buf.readUInt32LE(e.local) !== 0x04034B50) return { why: 'That zip file looks damaged' };
    const start = e.local + 30 + buf.readUInt16LE(e.local + 26) + buf.readUInt16LE(e.local + 28);
    const raw = buf.slice(start, start + e.csize);
    let data;
    try {
        if (e.method === 0) data = raw;
        else if (e.method === 8) data = zlib.inflateRawSync(raw);
        else return { why: short + ' is packed in a way the car can\'t open (zip it again with the usual settings)' };
    } catch (x) { return { why: 'That zip file looks damaged' }; }
    if (data.length !== e.usize) return { why: 'That zip file looks damaged' };
    return { name: short, data: Buffer.from(data) };
}

module.exports = { isZip, pick };
