'use strict';
/**
 * route_probe.js - what this car hands over for three things the owner asked for on Dec 30 2026, to the log only, nothing drawn:
 *   - the next turn (above ID8 Track's oil and fuel) and the arrival time, time and miles left (under the map): from Waze over CarPlay.
 *     Apple Maps' turns come (nav.js, seen on a G21); Waze sent none in Nov 2026, and the newer Waze is said to on some BMWs.
 *     CarPlayManager says so itself: projectedGuidanceActive, projectedGuidanceMetadataAvailable
 *   - the song's cover for the media page: HmiMediaState.coverArt, the same service the title comes from (the unit's catalogue: up to
 *     850 kB, in pieces by offset and totalSize): its size, kind and pixels
 * Read only. No street, place, destination or picture goes to the log: lengths, times and sizes alone. Never throws.
 */
const CARPLAY = 'de.bmw.infotainment.a4a.carplay.CarPlayManager';
const AUTO = 'de.bmw.infotainment.sdi.aap.androidautoprojectedmanager.AndroidAutoProjectedManager';
const GUIDANCE = 'de.bmw.infotainment.navigation.guiding.Guidance';
const MEDIA = 'de.bmw.infotainment.hmi.hmimediastate.HmiMediaState';
const START_MS = 40000;          // after the car's own signals and the first cluster
const VIEW_MS = 2000, MAX_LINES = 120;

/** What a picture file is, from its first bytes: 'jpeg 600x600 progressive', 'png 300x300', or its first bytes. */
function kindOf(b) {
    if (b.length > 24 && b[0] === 0x89 && b[1] === 0x50) return 'png ' + b.readUInt32BE(16) + 'x' + b.readUInt32BE(20);
    if (b.length > 4 && b[0] === 0xFF && b[1] === 0xD8) {
        let i = 2;
        while (i + 9 < b.length) {
            if (b[i] !== 0xFF) { i++; continue; }
            const m = b[i + 1];
            if (m === 0xFF) { i++; continue; }
            if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) return 'jpeg ' + b.readUInt16BE(i + 7) + 'x' + b.readUInt16BE(i + 5) + (m === 0xC2 ? ' progressive' : m === 0xC0 ? '' : ' (kind ' + (m - 0xC0) + ')') + ', ' + b[i + 9] + ' parts';
            if (m === 0x01 || (m >= 0xD0 && m <= 0xD8)) { i += 2; continue; }
            i += 2 + b.readUInt16BE(i + 2);
        }
        return 'jpeg';
    }
    return b.length ? 'starts ' + b.slice(0, 12).toString('hex') : 'empty';
}
function bytes(v) {
    if (Buffer.isBuffer(v)) return v;
    if (v && v.buffer && v.byteLength !== undefined) return Buffer.from(v.buffer, v.byteOffset || 0, v.byteLength);
    if (Array.isArray(v)) return Buffer.from(v);
    if (typeof v === 'string') return Buffer.from(v, 'base64');
    return Buffer.alloc(0);
}
const num = (x) => (typeof x === 'number' && isFinite(x) ? x : null);

function start(ctx, log) {
    let lines = 0, last = {};
    const say = (k, s) => { if (last[k] === s || lines >= MAX_LINES) return; last[k] = s; lines++; log.info('route check: ' + s); };
    const safe = (fn) => (v) => { try { fn(v); } catch (e) { say('err', 'error ' + (e && e.message)); } };
    const watch = (iface, inst, handlers) => Promise.resolve().then(() => ctx.signals.watch(iface, inst, handlers, null))
        .then((r) => say(iface, iface.split('.').pop() + (r && r.error ? ' not here: ' + String(r.error).slice(0, 120) : r && r.available ? ' there' : ' waiting'))).catch((e) => say(iface, iface.split('.').pop() + ' error ' + e));
    const dest = (what) => safe((v) => {
        if (!v || typeof v !== 'object') return say(what, what + ' none');
        const a = v.estimatedArrivalTime || {}, t = a.time || {}, d = v.formattedDistance || {}, left = num(v.travelTime);
        // (the minute and the mile alone: the seconds would make every record a new line)
        say(what, what + ': ' + (left ? Math.round(left / 60) + ' min' : 'no time') + ', arrival ' + JSON.stringify(t).slice(0, 60) + ', ' + (d.distance ? String(d.distance).slice(0, 12) + ' ' + d.unit : 'no distance'));
    });
    let nav = null, art = null, arts = 0, timer = null;
    const cover = safe((v) => {
        if (!v || typeof v !== 'object' || (v.sink !== undefined && v.sink !== 0 && v.sink !== 'FRONT')) return;
        const b = bytes(v.coverArt), id = String(v.coverArtId), total = num(v.totalSize) || 0, off = num(v.offset) || 0;
        v.coverArt = null;                       // (signals.js keeps the last record: not the picture with it)
        if (!art || art.id !== id || off === 0) { art = { id, got: 0, parts: 0, at: Date.now(), kind: kindOf(b) }; }
        art.got += b.length; art.parts++;
        if (b.length && total && art.got < total) return;
        if (++arts <= 25) say('art' + arts, 'cover ' + arts + ': track ' + v.trackId + ', id ' + (id === last.artId ? 'the same' : 'new') + ', ' + art.got + ' of ' + total + ' bytes in ' + art.parts + ', ' + art.kind);
        last.artId = id;
    });
    const t0 = setTimeout(() => {
        if (!ctx.signals || !ctx.signals.watch) return;
        const flag = (who) => ({
            projectedGuidanceActive: safe((v) => say(who + 'a', who + ' guiding: ' + v)),
            projectedGuidanceMetadataAvailable: safe((v) => say(who + 'm', who + ' gives its route to the car: ' + v)),
        });
        watch(CARPLAY, 'CarPlayManagerInst1', flag('CarPlay'))
            .then(() => watch(AUTO, 'AndroidAutoProjectedManagerInst1', flag('Android Auto')))
            .then(() => watch(GUIDANCE, 'Main_Instance', { finalDestinationInfo: dest('final destination'), nextDestinationInfo: dest('next destination') }))
            .then(() => watch(MEDIA, 'HMI_CID', { coverArt: cover }))
            .then(() => {
                // the turns themselves, as a "nav" widget would get them; its own log lines ("directions: ...") carry no street
                nav = require('./nav').start(ctx, log, { wanted: () => true });
                timer = setInterval(() => { try { nav.view('route'); } catch (e) { /* next time */ } }, VIEW_MS);
                if (timer.unref) timer.unref();
            }).catch((e) => say('err', 'error ' + (e && e.message)));
    }, START_MS);
    if (t0.unref) t0.unref();
    return { stop() { clearTimeout(t0); clearInterval(timer); if (nav) nav.stop(); } };
}

module.exports = { start, kindOf, START_MS };
