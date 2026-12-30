'use strict';
/**
 * The streets round the car for Road View, from OpenStreetMap (ODbL: "(c) OpenStreetMap" stands on the screen), asked of an
 * Overpass server in small squares (about 550 m), only while Road View is open. What goes out is the square's corners: so the
 * server knows roughly where the car is. Each square is boiled down to what road_map.js draws and kept in <data>/road/ for a month.
 *
 *   const net = new RoadNet({ dataDir, log }); net.at(lat, lon, course, kmh) -> { v, roads, areas, walls, posts, ox, oy, k } in metres
 */
const fs = require('fs');
const path = require('path');
const https = require('https');
const http = require('http');
const dns = require('dns');
const HOSTS = ['overpass-api.de', 'overpass.private.coffee'];
const DLAT = 0.005, DLON = 0.008, KEEP_MS = 30 * 86400e3, KEEP_N = 300, GAP_MS = 1500, BAD_MS = [15e3, 60e3, 300e3], MAX_B = 3 * 1048576, M_LAT = 110540;
const CAR = /^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|busway)(_link)?$/;
const e5 = (v) => Math.round(v * 1e6);

const QUERY = (b) => '[out:json][timeout:20];(way[highway](' + b + ');way[building](' + b + ');way[landuse~"^(grass|meadow|forest|farmland|recreation_ground|village_green|orchard|cemetery)$"](' + b +
    ');way[natural~"^(wood|water|scrub|grassland|heath|tree_row)$"](' + b + ');way[leisure~"^(park|garden|pitch|golf_course)$"](' + b + ');way[amenity=parking](' + b +
    ');way[barrier~"^(wall|fence|hedge|guard_rail|jersey_barrier|retaining_wall)$"](' + b + ');node[highway~"^(traffic_signals|crossing|bus_stop|street_lamp)$"](' + b + ');node[natural=tree](' + b + '););out body geom qt;';

/** Ear clipping of a small simple polygon ([x, y] pairs): corner numbers, three a triangle. */
function ears(p) {
    const n = p.length, idx = [], out = []; let a = 0;
    for (let i = 0; i < n; i++) { const q = p[(i + 1) % n]; a += p[i][0] * q[1] - q[0] * p[i][1]; idx.push(i); }
    if (a < 0) idx.reverse();
    const cr = (A, B, C) => (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]);
    let guard = n * n;
    while (idx.length > 3 && guard-- > 0) {
        let cut = false;
        for (let i = 0; i < idx.length; i++) {
            const i0 = idx[(i + idx.length - 1) % idx.length], i1 = idx[i], i2 = idx[(i + 1) % idx.length], A = p[i0], B = p[i1], C = p[i2];
            if (cr(A, B, C) <= 0) continue;
            let inside = false;
            for (const j of idx) { if (j === i0 || j === i1 || j === i2) continue; const P = p[j]; if (cr(A, B, P) >= 0 && cr(B, C, P) >= 0 && cr(C, A, P) >= 0) { inside = true; break; } }
            if (inside) continue;
            out.push(i0, i1, i2); idx.splice(i, 1); cut = true; break;
        }
        if (!cut) break;
    }
    if (idx.length === 3) out.push(idx[0], idx[1], idx[2]);
    return out;
}
/** Fewer corners: points within tol of the line between their neighbours kept go (degrees * 1e6, tol in the same). */
function thin(p, tol) {
    if (p.length < 3) return p;
    const keep = new Uint8Array(p.length), st = [[0, p.length - 1]]; keep[0] = keep[p.length - 1] = 1;
    while (st.length) {
        const [a, b] = st.pop(), dx = p[b][0] - p[a][0], dy = p[b][1] - p[a][1], L = Math.hypot(dx, dy); let m = 0, mi = -1;
        for (let i = a + 1; i < b; i++) { const d = L ? Math.abs(dy * (p[i][0] - p[a][0]) - dx * (p[i][1] - p[a][1])) / L : Math.hypot(p[i][0] - p[a][0], p[i][1] - p[a][1]); if (d > m) { m = d; mi = i; } }
        if (m > tol) { keep[mi] = 1; st.push([a, mi], [mi, b]); }
    }
    return p.filter((q, i) => keep[i]);
}
/** Overpass's answer -> the square's own short form, places as [lat, lon] * 1e6. */
function boil(j) {
    const o = { r: [], a: [], w: [], p: [] };
    (j.elements || []).forEach((e) => {
        const t = e.tags || {};
        if (e.type === 'node') {
            const k = t.natural === 'tree' ? 'tree' : { traffic_signals: 'light', crossing: 'cross', bus_stop: 'bus', street_lamp: 'lamp' }[t.highway];
            if (k) o.p.push([k, e5(e.lat), e5(e.lon)]);
            return;
        }
        let g = (e.geometry || []).filter(Boolean).map((q) => [e5(q.lat), e5(q.lon)]);
        if (g.length < 2 || (t.tunnel && t.tunnel !== 'no' && t.tunnel !== 'building_passage') || t.indoor === 'yes') return;
        const h = t.highway, closed = g.length > 3 && g[0][0] === g[g.length - 1][0] && g[0][1] === g[g.length - 1][1], z = Math.max(-2, Math.min(3, parseInt(t.layer, 10) || 0));
        if (h && CAR.test(h)) {
            const rb = t.junction === 'roundabout' || t.junction === 'circular', ow = rb || /^(yes|1|true|-1)$/.test(t.oneway || '') || (/^motorway/.test(h) && t.oneway !== 'no'), narrow = /^(service|living_street)/.test(h);
            const n = Math.max(1, Math.min(6, parseInt(t.lanes, 10) || (/^motorway$/.test(h) ? 3 : narrow ? 1 : /_link$/.test(h) ? 1 : 2)));
            if (t.oneway === '-1') g.reverse();
            o.r.push({ i: e.id, p: g, n, w: Math.round((narrow ? 4.4 : n * (/^(motorway|trunk)/.test(h) ? 3.6 : 3.2) + (n === 1 && !ow ? 2 : 0.6)) * 10) / 10, o: ow ? 1 : 0, k: narrow ? 's' : /^motorway/.test(h) ? 'm' : /^trunk/.test(h) ? 't' : 'r', b: rb ? 1 : 0, m: parseInt(t.maxspeed, 10) || 0, s: t.name || t.ref || '', z });
        } else if (h && /^(footway|cycleway|pedestrian|path|track)$/.test(h) && !closed) { if (t.footway !== 'crossing' && z === 0) o.r.push({ i: e.id, p: thin(g, 12), w: h === 'pedestrian' ? 4 : 2, k: h === 'cycleway' ? 'c' : 'f', z }); } else if (closed) {
            g = thin(g, t.building ? 4 : 12); g.pop();
            if (g.length < 3 || g.length > 220) return;
            if (t.building) { if (t.building === 'roof') return; const H = parseFloat(t.height) || (parseFloat(t['building:levels']) || (/^(house|hut|detached|semidetached_house|terrace|bungalow|retail|warehouse|industrial)$/.test(t.building) ? 2 : /^(garage|garages|shed)$/.test(t.building) ? 0.7 : 2.6)) * 3.1 + 1; o.w.push({ i: e.id, p: g, h: Math.round(Math.min(90, H) * 10) / 10, s: t.name || '' }); } else {
                const k = t.natural === 'water' ? 'water' : t.amenity === 'parking' ? 'park' : h === 'pedestrian' ? 'pave' : /wood|forest/.test((t.natural || '') + (t.landuse || '')) ? 'wood' : 'grass';
                o.a.push({ i: e.id, k, p: g, t: ears(g.map((q) => [q[1] * 0.6, q[0]])) });
            }
        } else if (t.natural === 'tree_row') {
            for (let i = 1; i < g.length; i++) { const L = Math.hypot((g[i][0] - g[i - 1][0]) * 0.1105, (g[i][1] - g[i - 1][1]) * 0.066), n = Math.max(1, Math.round(L / 9)); for (let q = 0; q < n && o.p.length < 900; q++) o.p.push(['tree', Math.round(g[i - 1][0] + (g[i][0] - g[i - 1][0]) * q / n), Math.round(g[i - 1][1] + (g[i][1] - g[i - 1][1]) * q / n)]); }
        } else if (t.barrier) o.w.push({ i: e.id, p: thin(g, 8), f: /guard|jersey/.test(t.barrier) ? 'g' : t.barrier === 'hedge' ? 'h' : t.barrier === 'fence' ? 'f' : 'w', h: /guard|jersey/.test(t.barrier) ? 0.8 : 1.4 });
    });
    return o;
}

class RoadNet {
    constructor(o) {
        this.o = o; this.log = o.log; this.dir = path.join(o.dataDir || '.', 'road');
        this.cells = new Map(); this.busy = false; this.next = 0; this.bad = 0; this.host = 0; this.world = null; this.v = 0; this.note = 'no place yet'; this.got = 0;
        try { fs.mkdirSync(this.dir); } catch (e) { /* there */ }
    }
    _key(lat, lon) { return Math.floor(lat / DLAT) + '_' + Math.floor(lon / DLON); }
    /** Every now and then with the car's place: the squares wanted, the nearest first; the world of the ones here. */
    at(lat, lon, course, kmh) {
        const w = this.world;
        if (!w || Math.abs(lat - w.lat0) > 0.15 || Math.abs(lon - w.lon0) > 0.25) { this.world = { lat0: lat, lon0: lon, k: Math.cos(lat * Math.PI / 180) * 111320, v: ++this.v, roads: [], areas: [], walls: [], posts: [] }; this._merge(); }
        const want = [], add = (a, b) => { const k = this._key(a, b); if (want.indexOf(k) < 0) want.push(k); };
        add(lat, lon);
        const c = (course || 0) * Math.PI / 180, ah = [180, 380].concat(kmh > 60 ? [700, 1100] : []);
        ah.forEach((d) => add(lat + Math.cos(c) * d / M_LAT, lon + Math.sin(c) * d / this.world.k));
        [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach((q) => add(lat + q[0] * 130 / M_LAT, lon + q[1] * 130 / this.world.k));
        // squares the car has left go from memory
        let gone = false;
        this.cells.forEach((v, k) => { if (want.indexOf(k) < 0) { const [a, b] = k.split('_').map(Number); if (Math.abs((a + 0.5) * DLAT - lat) > DLAT * 1.7 || Math.abs((b + 0.5) * DLON - lon) > DLON * 1.7) { this.cells.delete(k); gone = true; } } });
        if (gone) this._merge();
        const miss = want.filter((k) => !this.cells.has(k));
        if (miss.length && !this.busy && Date.now() >= this.next) this._load(miss[0]);
        return this.world;
    }
    _file(k) { return path.join(this.dir, k + '.json'); }
    _load(k) {
        this.busy = true;
        const f = this._file(k);
        fs.stat(f, (e, st) => {
            if (!e && Date.now() - st.mtime.getTime() < KEEP_MS) { fs.readFile(f, 'utf8', (e2, s) => { let j = null; if (!e2) { try { j = JSON.parse(s); } catch (x) { /* asked again */ } } if (j) { this.busy = false; this._put(k, j); } else this._ask(k); }); return; }
            this._ask(k);
        });
    }
    _put(k, j) { this.cells.set(k, j); this._merge(); this.note = 'ok'; }
    _ask(k) {
        const [a, b] = k.split('_').map(Number), box = [a * DLAT, b * DLON, (a + 1) * DLAT, (b + 1) * DLON].map((v) => v.toFixed(4)).join(','), t0 = Date.now();
        let done = false;
        const fin = (err, body) => {
            if (done) return; done = true; this.busy = false;
            if (err) { this.next = Date.now() + BAD_MS[Math.min(this.bad, BAD_MS.length - 1)]; this.bad++; this.host = (this.host + 1) % HOSTS.length; this.note = err; this.log.info('road: map square: ' + err + ' (again in ' + Math.round((this.next - Date.now()) / 1000) + ' s)'); return; }
            const t1 = Date.now(); let j;
            try { j = boil(JSON.parse(body.toString('utf8'))); } catch (e) { done = false; fin('not a map: ' + (e && e.message)); return; }
            const s = JSON.stringify(j); this.bad = 0; this.next = Date.now() + GAP_MS; this.got++;
            this.log.info('road: map square ' + this.got + ': ' + Math.round(body.length / 1024) + ' KB in ' + (t1 - t0) + ' ms, read in ' + (Date.now() - t1) + ' ms: ' + j.r.length + ' roads, ' + j.w.length + ' buildings and walls, ' + j.a.length + ' areas, ' + j.p.length + ' posts (' + Math.round(s.length / 1024) + ' KB kept)');
            fs.writeFile(this._file(k), s, () => this._trim());
            this._put(k, j);
        };
        const own = this.o.host || process.env.ANIMOTION_ROAD_HOST, u = (own || 'https://' + HOSTS[this.host]).split('://'), hp = u[1].split(':');
        // the car's clock can be wrong (a certificate "not yet valid"), as lyrics.js: asked once more without that check
        const go = (lenient) => {
            const q = { host: hp[0], port: hp[1] ? +hp[1] : undefined, path: '/api/interpreter?data=' + encodeURIComponent(QUERY(box)), lookup: own ? undefined : this._lookup(), timeout: 25000,
                headers: { 'User-Agent': 'ANIMOTION Road View (https://animotionapp.co.uk)', Accept: 'application/json' } };
            if (lenient) q.rejectUnauthorized = false;
            const req = (u[0] === 'http' ? http : https).get(q, (res) => {
                const ch = []; let n = 0;
                res.on('data', (c) => { n += c.length; if (n > MAX_B) { req.abort(); fin('too much for one square'); } else ch.push(c); });
                res.on('end', () => (res.statusCode === 200 ? fin(null, Buffer.concat(ch)) : fin('the map server said ' + res.statusCode + ' ' + Buffer.concat(ch).toString('utf8').replace(/<[^>]*>/g, ' ').replace(/[-\d.]+,[-\d.]+/g, '').replace(/\s+/g, ' ').slice(0, 160))));
            });
            req.on('timeout', () => { req.abort(); fin('no answer in 25 s'); });
            req.on('error', (e) => { if (!done && !lenient && /CERT_NOT_YET_VALID|CERT_HAS_EXPIRED/.test(e.code || '')) go(true); else fin(String(e && e.code || e)); });
        };
        try { go(false); } catch (e) { fin(String(e && e.message || e)); }
    }
    _trim() { if (this.got % 20) return; fs.readdir(this.dir, (e, l) => { if (e || l.length <= KEEP_N) return; const f = l.map((n) => { try { return [n, fs.statSync(path.join(this.dir, n)).mtime.getTime()]; } catch (x) { return [n, 0]; } }).sort((a, b) => a[1] - b[1]); f.slice(0, f.length - KEEP_N).forEach((q) => fs.unlink(path.join(this.dir, q[0]), () => {})); }); }
    // the car's DNS: the uplink's servers (as weather.js)
    _lookup() {
        let servers = null;
        for (const f of [path.join(this.o.dataDir || '.', 'uplink.json'), '/run/mgu-uplink/lease.json']) { try { const j = JSON.parse(fs.readFileSync(f, 'utf8')); if (j && Array.isArray(j.dns) && j.dns.length) { servers = j.dns; break; } } catch (e) { /* next */ } }
        if (!servers || !dns.Resolver) return undefined;
        const r = new dns.Resolver();
        try { r.setServers(servers); } catch (e) { return undefined; }
        return (host, o, cb) => { if (typeof o === 'function') { cb = o; o = {}; } r.resolve4(host, (err, a) => { if (err || !a || !a.length) cb(err || new Error('no address')); else if (o && o.all) cb(null, a.map((x) => ({ address: x, family: 4 }))); else cb(null, a[0], 4); }); };
    }
    xy(lat, lon) { const w = this.world; return [(lon - w.lon0) * w.k, (lat - w.lat0) * M_LAT]; }
    /** The squares here as one world in metres, each way once, with its middle and reach to leave out quickly what isn't seen. */
    _merge() {
        const w = this.world; if (!w) return;
        // what was there stays the same object: only what is new is worked out
        const had = new Map(), keep = (e, make) => { const o = had.get(e.i); if (o) return o; const n = make(); n.i = e.i; return n; };
        [w.roads, w.areas, w.walls].forEach((l) => l.forEach((o) => had.set(o.i, o)));
        w.v = ++this.v; w.roads = []; w.areas = []; w.walls = []; w.posts = []; w.nodes = new Map();
        const seen = new Set(), M = (q) => [(q[1] / 1e6 - w.lon0) * w.k, (q[0] / 1e6 - w.lat0) * M_LAT];
        const reach = (o) => { let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; o.p.forEach((q) => { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); }); o.cx = (x0 + x1) / 2; o.cy = (y0 + y1) / 2; o.rad = Math.hypot(x1 - x0, y1 - y0) / 2; return o; };
        const once = (e) => { if (seen.has(e.i)) return false; seen.add(e.i); return true; };
        this.cells.forEach((c) => {
            c.r.forEach((r) => { if (!once(r)) return; const o = keep(r, () => { const x = reach(Object.assign({}, r, { p: r.p.map(M) })); x.ids = r.p.map((q) => q[0] + ',' + q[1]); return x; }); w.roads.push(o); if (r.n) o.ids.forEach((id, i) => { const l = w.nodes.get(id); if (l) l.push([o, i]); else w.nodes.set(id, [[o, i]]); }); });
            c.a.forEach((a) => { if (once(a)) w.areas.push(keep(a, () => reach({ k: a.k, p: a.p.map(M), t: a.t }))); });
            c.w.forEach((b) => {
                if (!once(b)) return;
                w.walls.push(keep(b, () => { const p = b.p.map(M);
                if (b.f) return reach({ p, h: b.h, f: b.f, id: 0 });
                let a = 0; p.forEach((q, i) => { const z = p[(i + 1) % p.length]; a += q[0] * z[1] - z[0] * q[1]; }); if (a < 0) p.reverse(); p.push(p[0]);
                return reach({ p, h: b.h, id: b.i % 97 }); }));
            });
            c.p.forEach((q) => { const id = q[0] + q[1] + q[2]; if (seen.has(id)) return; seen.add(id); const m = M([q[1], q[2]]); w.posts.push({ k: q[0], p: m, ids: q[1] + ',' + q[2] }); });
        });
        w.roads.sort((a, b) => (a.z || 0) - (b.z || 0));
        // a light stands at the road's edge, a crossing lies across it
        w.posts = w.posts.filter((q) => {
            if (q.k !== 'light' && q.k !== 'cross') return true;
            const l = w.nodes.get(q.ids); if (!l) return q.k === 'light' ? null : false;
            const [r, i] = l[0], a = r.p[Math.max(0, i - 1)], b = r.p[Math.min(r.p.length - 1, i + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
            if (r.k === 's') return false;
            q.d = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; q.w = r.w; return true;
        });
    }
}
module.exports = { RoadNet, boil, ears };
