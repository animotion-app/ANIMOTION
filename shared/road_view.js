'use strict';
/**
 * Road View, the centre-screen design (Dec 30 2026, the owner, after Tesla's): the streets round the car (road_net.js,
 * road_map.js), our car on them from its own GPS and speed (road_pose.js), and the vehicles, signs and traffic light its own front
 * camera reports (live_scene.js, only read). No map or no position: the camera's own view of the lanes (road_screen.js). Nothing is
 * invented: without the camera there are no other cars. The demo (no car) is a made-up motorway.
 *
 * Its signals are asked for the first time it is opened, never before; the pictures, the squares of map and the rest go when it is
 * closed (mem_tidy.js: the app has little memory to spare). The log says what came and how often, never where the car is.
 */
const RS = require('./road_screen');
const RM = require('./road_map');
const Art = require('./road_art');
const { RoadNet } = require('./road_net');
const { Pose, driveLeft, wrap } = require('./road_pose');
const { LiveScene } = require('./live_scene');
const { Nmea } = require('./nmea');
const demoRoad = require('./live_demo');
const cruise = require('./cruise');
const sun = require('./sun');
const { gcNow, mem } = require('./mem_tidy');

const isNum = (x) => typeof x === 'number' && isFinite(x);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const EM = 'de.bmw.environmentalmodel.', NAV = 'de.bmw.infotainment.navigation.positioning.Positioning', D = 14.5;
const FULL_MB = Number(process.env.ANIMOTION_ROAD_MB) || 176, SAY_MS = 30000, FRAME_MS = 50, LEN = { car: 2.3, van: 2.7, truck: 4.6, bike: 1.1, person: 0 };
const LIGHTS = { 0: 'red', 1: 'amber', 2: 'green', 3: 'redamber' };

class RoadView {
    constructor(ctx, cluster) {
        this.ctx = ctx; this.log = ctx.log; this.cluster = cluster; this.on = false; this.asked = false; this.scene = new LiveScene(); this.demo = null;
        this.nmea = new Nmea(); this.pose = new Pose(ctx.log); this.net = null; this.n = {}; this.first = {}; this.light = null; this.src = null; this.srcAt = 0; this.prev = null; this.netAt = 0; this.frames = 0; this.ms = 0; this.most = 0; this.sayAt = 0; this.ch = null; this.full = false; this.assist = 0; this.last = 0;
    }
    open() {
        if (this.on) return;
        this.on = true; this.full = false; this.openAt = Date.now(); this.sayAt = this.openAt + 8000; this.frames = this.ms = this.most = 0; this.n = {}; this.world = null; this.pose.reset(); this.ch = null;
        this.net = new RoadNet({ dataDir: this.ctx.dataDir, log: this.log });
        this.log.info('road: opened, memory ' + Math.round(mem().rss) + ' MB');
        if (!this.asked) { this.asked = true; this._ask(); }
        // the app left with this design open: it isn't drawn any more
        this.last = this.openAt; this.idle = setInterval(() => { if (Date.now() - this.last > 15000) this.close(); }, 5000);
    }
    close() {
        if (!this.on) return;
        this.on = false; clearInterval(this.idle); this._say(true); Art.free(); this.net = null; this.world = null; this.pose.reset(); this.scene = new LiveScene(); this.demo = null;
        setTimeout(() => { if (!this.on) { gcNow(); this.log.info('road: closed, memory ' + Math.round(mem().rss) + ' MB'); } }, 1500);
    }
    // ---------------------------------------------------------------- what the car sends
    _ask() {
        const w = (iface, inst, names, run, always) => {
            const h = {}, short = iface.split('.').pop();
            names.forEach((f) => { h[f] = (v) => { const k = short + '.' + f; this.n[k] = (this.n[k] || 0) + 1; if (!this.first[k]) { this.first[k] = true; this.log.info('road: first ' + k + this._shape(v)); } if (this.on || always) { try { run(k, v); } catch (e) { this._once('err' + k, 'road: ' + k + ': ' + (e && e.message)); } } }; });
            let p; try { p = this.ctx.signals.watch(iface, inst, h, this.log); } catch (e) { p = Promise.reject(e); }
            Promise.resolve(p).then((r) => { if (r && r.error) this.log.info('road: ' + short + ' is not here: ' + r.error); }).catch((e) => this.log.info('road: ' + short + ' is not here: ' + (e && e.message)));
        };
        const cam = (k, v) => this.scene.feed(k, v);
        w(EM + 'ObjectRecognitionFrontCamera2', '1', ['ObjectPosition', 'ObjectMovement', 'ObjectRecognition'], cam);
        w(EM + 'LaneBoundaries', '1', ['LaneBoundaries'], cam);
        w(EM + 'SignRecognitionFrontCamera', '1', ['TrafficSignRecognitionFrontCamera'], cam);
        w(EM + 'TrafficLightRecognitionFrontCameraLegacy', '1', ['RecognitionTrafficLightCamera'], (k, v) => { const id = Number(v && v.trafficLightID), c = Number(v && v.trafficLightColor); this.light = id !== 63 && LIGHTS[c] ? { c: LIGHTS[c], at: Date.now() } : null; });
        const nmea = (name) => (k, v) => {
            const s = v && typeof v === 'object' ? v.nmeaString : v; if (!this.nmea.feed(s)) return;
            const f = this.nmea.fix; this._place(name, f.lat, f.lon, f.course, f.kmh);
        };
        w('de.bmw.sensors.gnss.GnssPositioning', '1', ['positioning'], nmea('GPS'), true);
        w('de.bmw.infotainment.SatellitePositioning', '1', ['updatePosition'], nmea('GPS 2'), true);
        w(NAV, 'Main_Instance', ['currentLocation'], (k, v) => { if (v && (v.coordinatesValid === true || v.coordinatesValid === 1)) this._place('navigation', v.latitude, v.longitude, null, null); });
        w('de.bmw.chassis.SpeedAcceleration', '1', ['YawSpeedVehicle'], () => {});
        cruise.start(this.ctx);
    }
    /** What a message is made of, for the log: names and kinds, no places. */
    _shape(v) {
        const s = (x, d) => (x === null || x === undefined ? '-' : Array.isArray(x) ? '[' + x.length + (x.length && d < 2 ? ' of ' + s(x[0], d + 1) : '') + ']' : typeof x === 'object' ? (d > 1 ? '{}' : '{' + Object.keys(x).slice(0, 24).map((k) => k + ':' + s(x[k], d + 1)).join(' ') + '}') : typeof x === 'number' ? 'n' : typeof x === 'string' ? (x.length > 40 ? 'text ' + x.length : /^[A-Z_0-9]+$/.test(x) && !/\d{4}/.test(x) ? x : 'text') : String(x));
        return ' ' + s(v, 0).slice(0, 420);
    }
    _once(k, t) { if (!this.first[k]) { this.first[k] = true; this.log.info(t); } }
    /** A position (degrees). GPS sentences first, the navigation's own place only while they are missing. */
    _place(src, lat, lon, course, kmh) {
        const now = Date.now(); if (!isNum(lat) || !isNum(lon) || Math.abs(lat) > 85 || (!lat && !lon)) return;
        if (this.src !== src) { if (this.src && RANK[src] > RANK[this.src] && now - this.srcAt < 4000) return; this.src = src; this.prev = null; this.log.info('road: the place comes from ' + src); }
        this.srcAt = now; this.n.places = (this.n.places || 0) + 1;
        if (!this.net) { if (isNum(course) && kmh > 9) this.cour = course; return; }
        const d = this.cluster && this.cluster.car ? this.cluster.car.data() : null, v = d && isNum(d.speed) ? d.speed : kmh || 0;
        const wasAt = this.last5, w = this.net.at(lat, lon, isNum(course) ? course : this.cour, v); this.last5 = [lat, lon];
        if (this.world !== w) { this.world = w; this.pose.reset(); this.prev = null; }
        const [x, y] = this.net.xy(lat, lon);
        // no course sent: from the last place 8 m or more away
        if (!isNum(course)) { if (!this.prev) this.prev = [x, y]; const dx = x - this.prev[0], dy = y - this.prev[1]; if (Math.hypot(dx, dy) > 8) { this.prev = [x, y]; course = ((90 - Math.atan2(dy, dx) * 180 / Math.PI) % 360 + 360) % 360; } else if (wasAt && wasAt[0] === lat && wasAt[1] === lon) return; }
        if (isNum(course) && v > 9) this.cour = course;
        this.pose.left = driveLeft(lat, lon); this.pose.fix(x, y, isNum(course) ? course : null, v, now);
        // standing: it points the way it last drove
        if (!this.pose.knows && isNum(this.cour)) { this.pose.h = wrap((90 - this.cour) * Math.PI / 180); this.pose.knows = true; }
    }
    // ---------------------------------------------------------------- drawing
    /** How long till the next picture (ms): about 20 a second are drawn, whatever the screen could take. */
    wait() { return clamp(FRAME_MS - (Date.now() - this.last), 0, FRAME_MS); }
    draw(cv, d, o) {
        if (!o.preview) this.open();
        const t0 = Date.now(); this.last = t0; Art.frame();
        let r; try { r = this._draw(cv, d || {}, o, t0); } catch (e) { this._once('draw' + (e && e.message), 'road: drawing: ' + (e && e.stack)); r = null; }
        const ms = Date.now() - t0; this.frames++; this.ms += ms; this.most = Math.max(this.most, ms);
        if (this.on && t0 > this.sayAt) this._say();
        return r || { styleBtn: [-100, -100, 1], unitsBtn: [-100, -100, 1], designBtn: [1170, 20, 104, 26], startBtn: null };
    }
    _sky(now) {
        const cl = this.cluster, at = this.last5 || (cl && cl._sunPlace ? cl._sunPlace() : [51.5, 0]);
        if (!this.skyAt || now - this.skyAt > 30000) { this.skyAt = now; try { this.skyIs = sun.isNight(now - 35 * 60000, at[0], at[1]) !== sun.isNight(now + 35 * 60000, at[0], at[1]) ? 'dusk' : sun.isNight(now, at[0], at[1]) ? 'night' : 'day'; } catch (e) { this.skyIs = 'day'; } }
        return this.skyIs;
    }
    _draw(cv, d, o, now) {
        const demo = d.demo === true || o.preview, kmh = isNum(d.speed) ? d.speed : 0;
        const O = Object.assign({}, o, { now, sky: o.preview ? 'dusk' : this._sky(now), cruise: cruise.get(), scene: this.scene, light: this.light && now - this.light.at < 1500 ? this.light.c : null });
        if (demo) {
            if (!this.demo) { this.demo = new LiveScene(); this.demoT = now; }
            demoRoad.frame(o.preview ? 6 : (now - this.demoT) / 1000).forEach(([k, v]) => this.demo.feed(k, v));
            O.scene = this.demo; O.light = null; O.cruise = { on: true, look: 'active', set: o.us !== false ? 70 : 110, bars: 3, limit: o.us !== false ? 70 : 110, wheel: 'green' };
            if (o.preview) for (let i = 0; i < 24; i++) RS.step(O.scene, now - 1200 + i * 50, 112);
            return RS.draw(cv, o.preview ? Object.assign({}, d, { speed: 112.7 }) : d, O);
        }
        if (now - (this.memAt || 0) > 4000) { this.memAt = now; const m = mem().rss; if (m > FULL_MB && !this.full) { gcNow(); if (mem().rss > FULL_MB) { this.full = true; this.net = null; this.world = null; this.pose.reset(); gcNow(); this.log.warn('road: memory ' + Math.round(m) + ' MB: the streets are left out until it is opened again'); } } }
        const W = this.world, P = this.pose, placed = W && P.ok && now - this.srcAt < 15000;
        if (placed) P.step(now, kmh / 3.6, d.gLat, W);
        if (!placed || !P.knows || !W.roads.length) { if (!this.full && O.scene.at.objects) O.note = !this.srcAt ? 'Waiting for the position' : !W || !W.roads.length ? 'Getting the streets' : !P.knows ? 'Drive off and the streets appear' : null; return RS.draw(cv, d, O); }
        return this._streets(cv, d, O, W, P, now, kmh);
    }
    _streets(cv, d, O, W, P, now, kmh) {
        const bottom = Math.max(520, O.bottom || 520), hz = Math.round(bottom * 0.33), dt = clamp((now - (this.camAt || now)) / 1000, 0, 0.5); this.camAt = now;
        this.ch = this.ch === null || dt >= 0.5 ? P.h : wrap(this.ch + wrap(P.h - this.ch) * (1 - Math.exp(-dt / 0.45)));
        const ch = this.ch, cam = { x: P.x - Math.cos(ch) * D, y: P.y - Math.sin(ch) * D, h: ch, up: 4.6, F: 1000, cx: 800, hz, bottom, sky: O.sky };
        cv.clip(0, 0, 1600, bottom);
        const sk = Art.skyPic(O.sky);
        if (sk) { const k = Math.max(1, hz / sk.h), w = sk.w * k, h = sk.h * k; let x = -(((-ch * 600) % w + w) % w); for (; x < 1600; x += w) if (x + w > 0) cv.image(sk.id, x, hz + 1 - h, w, h); } else cv.gradientRect(0, 0, 1600, hz + 1, [[0, '#34487a'], [1, '#faba82']]);
        // the camera's vehicles, smoothed; on the lane ahead as far as they are in one, else straight from the car
        RS.step(O.scene, now, kmh);
        const cars = [], cr = O.cruise, lane = P.ahead(140, W), C = Math.cos(P.h), S = Math.sin(P.h); let lead = null;
        RS.S.cars.forEach((t) => {
            if (LEN[t.kind] === undefined) return;
            const f = t.sx + 2.4 + LEN[t.kind], x = P.x + f * C - t.sy * S, y = P.y + f * S + t.sy * C; let q = { x, y, h: P.h + clamp(t.syaw, -3.2, 3.2) };
            if (f > 6 && lane.length > 3 && f < lane[lane.length - 1].s) {
                const a = lane[clamp(Math.round(f / (lane[lane.length - 1].s / lane.length)) - 1, 0, lane.length - 1)], off = t.sy - RS.middle(t.sx), nx = a.x - Math.sin(a.h) * off, ny = a.y + Math.cos(a.h) * off;
                const w = clamp(1 - (Math.hypot(nx - x, ny - y) - 3) / 6, 0, 1); q = { x: x + (nx - x) * w, y: y + (ny - y) * w, h: q.h + wrap((Math.abs(t.syaw) < 0.5 ? a.h : q.h) - q.h) * w };
            }
            if (t.oncoming && Math.abs(wrap(q.h - P.h)) < 1.2) q.h += Math.PI;
            cars.push({ x: q.x, y: q.y, h: q.h, kind: t.kind, on: t.on });
            if (t.lane === 'ego' && t.sx > 1 && !t.oncoming && t.on > 0.5 && (!lead || t.sx < lead.t.sx)) lead = { t, q };
        });
        const goal = cr.wheel === 'green' ? 1 : cr.look === 'active' ? 0.6 : 0; this.assist += (goal - this.assist) * (1 - Math.exp(-dt / 0.3));
        const end = lead ? lead.t.sx : 70, path = this.assist > 0.03 ? lane.filter((q) => q.s > 2.8 && q.s < end).map((q) => [q.x, q.y]) : null;
        RM.world(cv, W, cam, { own: { x: P.x, y: P.y, h: P.h }, cars, path, pathA: this.assist, light: O.light, vehicle: Art.vehicle });
        const fnt = (s, x, y, z, c, al, b) => cv.text(s, x, y, z, c, { align: al || 'left', font: b === false ? 'label' : 'bold', literal: true });
        const us = O.us !== false, name = P.road && P.on ? P.road.r.s : '';
        if (lead && lead.t.sx < 90) { const dx = lead.q.x - cam.x, dy = lead.q.y - cam.y, q = dx * Math.cos(ch) + dy * Math.sin(ch), s = -dx * Math.sin(ch) + dy * Math.cos(ch), k = 1000 / Math.max(6, q); RS.gap(cv, lead.t.sx, kmh, us, 800 - s * k, hz + (4.6 - (lead.t.kind === 'truck' ? 4.1 : 1.8)) * k, fnt); }
        const { PILL, sx, sy } = RS.readings(cv, O, { bottom, now, us, kmh, cr, live: O.scene, fnt, name });
        fnt('Map: OpenStreetMap contributors', 1586, bottom - 12, 13, O.sky === 'day' ? '#101418a0' : '#ffffff90', 'right', false);
        cv.noclip();
        if (O.place) cv.fillRect(0, 0, 12, bottom, '#000000');
        return { styleBtn: [-100, -100, 1], unitsBtn: [sx + 70, sy - 30, 80], designBtn: PILL, startBtn: PILL };
    }
    _say(end) {
        const now = Date.now(), s = Math.max(1, (now - (this.saidAt && this.saidAt > this.openAt ? this.saidAt : this.openAt)) / 1000); this.sayAt = now + SAY_MS; this.saidAt = now;
        const per = Object.keys(this.n).filter((k) => k !== 'places').map((k) => k.split('.').pop() + ' ' + (this.n[k] / s).toFixed(1)).join(', '), P = this.pose, W = this.world;
        this.log.info('road: ' + (end ? 'at the end, ' : '') + this.frames + ' pictures, ' + (this.frames ? (this.ms / this.frames).toFixed(1) : 0) + ' ms each (most ' + this.most + '), memory ' + Math.round(mem().rss) + ' MB; a second: ' + (per || 'nothing') + '; place ' + (this.src || 'none') + ' ' + ((this.n.places || 0) / s).toFixed(1) +
            '; ' + (W ? W.roads.length + ' streets, ' + W.walls.length + ' buildings, on ' + (P.road ? 'a street (' + (P.on ? P.on.d.toFixed(1) + ' m from its middle' : 'off it') + ')' : 'none') + ', jumps ' + P.snaps + ', lane changes ' + P.lanes + ', turning sign ' + P.sg : 'no streets (' + (this.net ? this.net.note : 'left out') + ')') +
            '; camera: ' + this.scene.objects(now).length + ' vehicles, ' + this.scene.lanesNow(now).length + ' lines');
        this.frames = this.ms = this.most = 0; this.n = {};
    }
}
const RANK = { GPS: 0, 'GPS 2': 1, navigation: 2 };
module.exports = { RoadView };
