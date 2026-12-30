'use strict';
/**
 * BENCH_ROAD=1: a drive for Road View (shared/road_view.js): a stand-in map server with a piece of Leeds (road-leeds.json.gz,
 * (c) OpenStreetMap contributors, ODbL), the car's GPS as NMEA text once a second along a street, late and a few metres off as real ones
 * are, the cornering force of the bends, and what the front camera would report of a car ahead, oncoming ones and a light.
 * install(hu, log, speed): speed() -> km/h, sets the bench's gLat. The speed is the panel's / POST /signals'.
 */
const fs = require('fs');
const http = require('http');
const path = require('path');
const zlib = require('zlib');
// Leeds, St Peter's Street to Regent Street, by its street's middle (left lane worked out here)
const ROUTE = require('./road-route.json');
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

function install(hu, log, manual) {
    const map = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, 'road-leeds.json.gz'))));
    const fail = Number(process.env.BENCH_ROAD_FAIL) || 0; let asked = 0;
    const srv = http.createServer((q, r) => {
        const m = /\(([-\d.]+),([-\d.]+),([-\d.]+),([-\d.]+)\)/.exec(decodeURIComponent(q.url)); if (!m || asked++ < fail) { r.statusCode = 504; r.end(); return; }
        const [a, b, c, d] = m.slice(1).map(Number), hit = (p) => p.lat >= a && p.lat <= c && p.lon >= b && p.lon <= d;
        const s = JSON.stringify({ elements: map.elements.filter((e) => (e.type === 'node' ? hit(e) : e.geometry.some(hit))) }); setTimeout(() => r.end(s), 600);
    }).listen(0, '127.0.0.1', () => { process.env.ANIMOTION_ROAD_HOST = 'http://127.0.0.1:' + srv.address().port; });
    const la0 = ROUTE[0][0], lo0 = ROUTE[0][1], k = Math.cos(la0 * Math.PI / 180) * 111320, P = ROUTE.map((q) => [(q[1] - lo0) * k, (q[0] - la0) * 110540]).filter((q, i, l) => !i || Math.hypot(q[0] - l[i - 1][0], q[1] - l[i - 1][1]) > 1);
    // every metre, its corners rounded, 2 m left of the middle
    let L = []; for (let i = 1; i < P.length; i++) { const d = Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); for (let s = 0; s < d; s++) L.push([P[i - 1][0] + (P[i][0] - P[i - 1][0]) * s / d, P[i - 1][1] + (P[i][1] - P[i - 1][1]) * s / d]); }
    const N = L.length; L = L.map((q, i) => { let x = 0, y = 0, n = 0; for (let j = Math.max(0, i - 6); j <= Math.min(N - 1, i + 6); j++) { x += L[j][0]; y += L[j][1]; n++; } return [x / n, y / n]; });
    const at = (s, off) => { s = Math.max(0, Math.min(N - 1.001, s)); const i = s | 0, a = L[Math.max(0, i - 2)], b = L[Math.min(N - 1, i + 3)], h = Math.atan2(b[1] - a[1], b[0] - a[0]), q = L[i], w = L[Math.min(N - 1, i + 1)], f = s - i; return { x: q[0] + (w[0] - q[0]) * f - Math.sin(h) * off, y: q[1] + (w[1] - q[1]) * f + Math.cos(h) * off, h }; };
    let s = 20, t = 0, ph = null, last = Date.now(), nextFix = 0, truth = null;
    const EM = 'de.bmw.environmentalmodel.', dm = (v, w) => { const a = Math.abs(v), d = Math.floor(a); return String(d).padStart(w, '0') + ((a - d) * 60).toFixed(5).padStart(8, '0'); };
    const queue = [];
    setInterval(() => {
        const now = Date.now(), dt = (now - last) / 1000; last = now; const kmh = Number(manual().speed) || 0, v = kmh / 3.6; s += v * dt; t += dt;
        if (s > N - 30) { s = 20; ph = null; log.info('bench: the drive starts again'); }
        const p = truth = at(s, 2), yaw = ph === null ? 0 : wrap(p.h - ph) / Math.max(0.01, dt); ph = p.h; manual().gLat = -yaw * v / 9.81;
        if (now >= nextFix) {
            nextFix = now + 1000; const la = la0 + (p.y + Math.sin(t * 0.7) * 3) / 110540, lo = lo0 + (p.x + Math.cos(t * 0.5) * 3) / k, d = new Date(now), hms = d.toISOString().slice(11, 19).replace(/:/g, '');
            const body = 'GPRMC,' + hms + '.00,A,' + dm(la, 2) + ',N,' + dm(lo, 3) + ',' + (lo < 0 ? 'W' : 'E') + ',' + (kmh / 1.852).toFixed(2) + ',' + (((90 - p.h * 180 / Math.PI) % 360 + 360) % 360).toFixed(1) + ',301226,,,A'; let c = 0; for (const ch of body) c ^= ch.charCodeAt(0);
            queue.push([now + 500, '$' + body + '*' + c.toString(16).toUpperCase().padStart(2, '0') + '\r\n']);
        }
        while (queue.length && queue[0][0] <= now) hu.feed('de.bmw.sensors.gnss.GnssPositioning', 'positioning', { nmeaString: queue.shift()[1] });
        if (process.env.BENCH_ROAD === 'nocam') return;
        const see = (id, kind, q, off, back) => { const o = at(q, off), dx = o.x - p.x, dy = o.y - p.y, C = Math.cos(p.h), S = Math.sin(p.h); return { id, kind, x: dx * C + dy * S - 4.7, y: -dx * S + dy * C, yaw: wrap(o.h + (back ? Math.PI : 0) - p.h), back }; };
        const O = [see(1, 'CAR_WITH_OR_WITHOUT_TRAILER', s + 24 + 5 * Math.sin(t / 3), 2)]; for (let i = 0; i < 4; i++) { const q = s + 95 - ((t * (v + 9) + i * 60) % 240); if (q > s + 3) O.push(see(10 + i, i % 3 ? 'CAR_WITH_OR_WITHOUT_TRAILER' : 'TRUCK_WITH_OR_WITHOUT_TRAILER', q, -2, true)); }
        const X = O.filter((o) => o.x > 2 && Math.abs(o.y) < o.x * 0.9 + 1), I2 = 'ObjectRecognitionFrontCamera2';
        hu.feed(EM + I2, 'ObjectPosition', { numberOfObjects: X.length, objectPositionInfo: X.map((o) => ({ objectPositionInfoInvalidFlags: 252, positionX: o.x, positionY: o.y })) });
        hu.feed(EM + I2, 'ObjectRecognition', { numberOfObjects: X.length, objectRecognitionInfo: X.map((o) => ({ statusMovement: o.back ? 'MOVING_OBJECT_OPPOSITE_DIRECTION' : 'MOVING_OBJECT_SAME_DIRECTION', classificationType: o.kind, drivingTubeMapping: o.id === 1 ? 'OBJECT_IN_EGO_LANE' : 'OBJECT_IN_NEXT_LANE_RIGHT', objectID: o.id })) });
        hu.feed(EM + I2, 'ObjectMovement', { numberOfObjects: X.length, objectMovementInfo: X.map((o) => ({ objectMovementInfoInvalidFlags: 224, yawAngle: o.yaw })) });
        const li = Math.floor(t / 6) % 4; hu.feed(EM + 'TrafficLightRecognitionFrontCameraLegacy', 'RecognitionTrafficLightCamera', { trafficLightID: li === 3 ? 63 : 4, trafficLightColor: li === 3 ? 15 : [0, 3, 2][li] });
    }, 60);
    return { truth: () => (truth ? { x: truth.x, y: truth.y, h: truth.h, la0, lo0, k } : null) };
}
module.exports = { install };
