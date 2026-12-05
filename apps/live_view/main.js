'use strict';
/**
 * Live View: what the car sees, from its own driver-assistance sensors (BMW's environment model on SOME/IP).
 *
 * 0.1 is the sensor check and the first feature:
 *  - Sensor check (shared/probe.js): every signal of the camera's objects, lanes, traffic lights and signs, the car ahead
 *    and the assisted view's data, subscribed read-only; the screen shows which ones this car sends and how often, and the
 *    phone page's developer card downloads what came (the developer code), so the live view can be drawn from real data.
 *  - Light changed: waiting at a light (stopped for lightWait s), when the front camera's light for it changes colour,
 *    a green pulsing sign on the HUD (shared/hud_alert.js) and on this screen. The camera sends the colour as a bare number
 *    (TrafficLightRecognitionFrontCameraLegacy, 15 = none) whose meanings the catalog doesn't name, so any change of the
 *    tracked light counts; each change is logged with its numbers, to name them later.
 * Plain Node 8 (the car's 8.16.2).
 */
const mgu = require('./kit/mgu');
const Car = require('./kit/car');
const G = require('./kit/gauges');
const signals = require('./kit/signals');
const { Probe } = require('./probe');
const { HudAlert } = require('./hud_alert');
const { Relay } = require('./relay');
const qr = require('./qr');
const { LiveScene } = require('./live_scene');
const { draw } = require('./live_draw');
const demo = require('./live_demo');
const ACCENTS = { cyan: [70, 200, 255], blue: [80, 140, 255], green: [70, 230, 140], purple: [170, 110, 255], pink: [255, 90, 200], orange: [255, 150, 60], white: [235, 240, 248] };

const W = 1600, H = 520;
const C = { bg: '#07090d', card: '#10151d', line: '#1f2733', text: '#eef2f8', dim: '#8a96a8', live: '#4fe08a', seen: '#e0b24a', none: '#3a4250', bad: '#ff6b5e', blue: '#3aa0ff' };
// the signals checked (app.json lists the same): [interface, names, label]
const LIST = [
    ['de.bmw.environmentalmodel.TrafficLightRecognitionFrontCameraLegacy', ['RecognitionTrafficLightCamera'], 'Traffic lights'],
    ['de.bmw.environmentalmodel.ObjectRecognitionFrontCamera2', ['ObjectPosition', 'ObjectMovement', 'ObjectRecognition', 'ObjectProbability', 'ObjectPolarCoordinates'], 'Camera objects'],
    ['de.bmw.environmentalmodel.ObjectRecognitionFrontCamera', ['ObjectPosition', 'ObjectRecognition'], 'Camera objects (older)'],
    ['de.bmw.environmentalmodel.LaneBoundaries', ['LaneBoundaries', 'LaneChange'], 'Lane boundaries'],
    ['de.bmw.environmentalmodel.LaneBoundariesLegacy2', ['laneMarkingEgoLeftHandGeometry', 'laneMarkingEgoRightHandGeometry', 'laneMarkingList'], 'Lane markings'],
    ['de.bmw.environmentalmodel.Lanes', ['LanesDetection', 'LaneChange'], 'Lanes'],
    ['de.bmw.environmentalmodel.FusedSensorDetectionData', ['objects'], 'All sensors\' objects'],
    ['de.bmw.environmentalmodel.DAADataServer', ['ObjectListMerged', 'LaneInformation', 'RoadModel', 'FASView'], 'Assisted view data'],
    ['de.bmw.dass.driverassistanceapplications.KeepDistanceObjectsLegacy', ['keepDistanceObjects1', 'keepDistanceObjects2', 'keepDistanceParameters'], 'Car ahead (ACC)'],
    ['de.bmw.environmentalmodel.SignRecognitionFrontCamera', ['TrafficSignRecognitionFrontCamera'], 'Traffic signs'],
    ['de.bmw.dass.TrafficSignRecognition', ['TrafficSignRecognition'], 'Sign recognition'],
    ['de.bmw.sensors.objects.RecogFrontCameraObjectlist', ['objectlistTCP'], 'Camera object list'],
    ['de.bmw.environmentalmodel.environmentalconditions.Weather', ['RecognitionWeather'], 'Weather'],
    ['de.bmw.dass.driverassistanceapplications.DisplayDriverAssistanceLateralCoordinated', ['displayLaneMarkings', 'displayArrows', 'displaySteeringWheel'], 'Lane assist display'],
];

// the light's colour as the camera sends it, named from the car (Dec 2026 drive: at three lights 0 -> 3 -> 2, the UK's
// red, red and amber, green; 1 not seen yet, amber by the sequence; 15 none)
const LIGHT = { 0: { name: 'red', col: [255, 60, 50] }, 1: { name: 'amber', col: [255, 180, 40] }, 2: { name: 'green', col: [60, 230, 110] }, 3: { name: 'red + amber', col: [255, 120, 40] } };
/** The traffic light the camera follows, and "it turned green while we waited". */
class LightWatch {
    constructor(log) { this.log = log; this.light = null; this.held = null; this.stoppedAt = null; this.changes = []; this.alertAt = 0; this.tally = { color: {}, status: {}, id: {} }; }
    /** The camera's message: { trafficLightID, trafficLightColor, trafficLightStatus, qualityRecognitionTrafficLight, ... } */
    feed(v, now) {
        if (!v || typeof v !== 'object') return false;
        const num = (x) => (typeof x === 'number' ? x : typeof x === 'string' && /^\d+$/.test(x) ? +x : null);
        const id = num(v.trafficLightID), col = num(v.trafficLightColor), st = num(v.trafficLightStatus), q = num(v.qualityRecognitionTrafficLight);
        this.light = { id, col, st, q, arrow: num(v.trafficLightArrow), at: now };
        // every value seen, to name them (saved with the sensor check)
        const t = this.tally; t.color[col] = (t.color[col] || 0) + 1; t.status[st] = (t.status[st] || 0) + 1; t.id[id] = (t.id[id] || 0) + 1;
        if (col === null || col === 15 || id === null || id === 63) { this.held = null; return false; }
        if (!this.held || this.held.id !== id) { this.held = { id, col, since: now }; return false; }
        if (this.held.col === col) return false;
        const from = this.held.col, heldMs = now - this.held.since;
        this.held = { id, col, since: now };
        this.changes.unshift({ at: now, id, from, to: col, q }); if (this.changes.length > 6) this.changes.pop();
        this.log.info('light ' + id + ' changed colour ' + from + ' -> ' + col + ' (held ' + Math.round(heldMs / 100) / 10 + ' s, status ' + st + ', quality ' + q + ')');
        this.lastChange = { from, to: col };
        return heldMs >= 1200 || from === 3;      // red and amber is short: its change to green counts at once
    }
}

mgu.run({
    start(ctx) {
        const car = new Car(ctx, ['speed', 'gear'], {});
        const hud = new HudAlert({ id: ctx.spec.id, socketPath: process.env.HUD_CLUSTER_SOCKET || undefined, log: ctx.log });
        const lights = new LightWatch(ctx.log);
        let lightSeenAt = 0;
        // the camera stops sending: the HUD light goes out after a moment
        setInterval(() => { if (lightSeenAt && Date.now() - lightSeenAt > 1500) { lightSeenAt = 0; hud.light(null); } }, 500);
        let stoppedSince = null, lastAlert = 0, flashUntil = 0, realAt = 0, page = 'view', speedKmh = 0;
        const scene = new LiveScene();
        // the demo: only until the car's camera answers (or always, or never: the demo setting)
        const t0 = Date.now();
        const demoOn = () => { const m = ctx.settings.get('demo'); return m === 'on' || (m !== 'off' && (!realAt || Date.now() - realAt > 8000) && Date.now() - t0 > 4000); };
        setInterval(() => { if (demoOn()) demo.frame((Date.now() - t0) / 1000).forEach(([k, v]) => scene.feed(k, v)); }, 100);
        const probe = new Probe({
            app: 'live_view', dataDir: ctx.dataDir, log: ctx.log, signals,
            list: LIST.map(([iface, names, label]) => ({ iface, names, label })),
            extra: () => ({ lightValues: lights.tally, lightChanges: lights.changes }),
            onValue: (key, v) => {
                scene.feed(key, v);
                if (key.indexOf('ObjectRecognitionFrontCamera2.') === 0 || key === 'LaneBoundaries.LaneBoundaries') realAt = Date.now();
                if (key !== 'TrafficLightRecognitionFrontCameraLegacy.RecognitionTrafficLightCamera') return;
                const now = Date.now(), changed = lights.feed(v, now);
                // the small traffic light on the HUD, live: lit at the camera's colour while it follows a light
                const L = lights.light, seen = L && L.id !== null && L.id !== 63 && LIGHT[L.col];
                if (ctx.settings.get('hudLight') !== false) { hud.light(seen ? L.col : null); lightSeenAt = seen ? now : lightSeenAt; } else hud.light(null);
                const waited = stoppedSince !== null && now - stoppedSince >= (Number(ctx.settings.get('lightWait')) || 2) * 1000;
                // green: the colour it changed to (2), after red or red and amber
                const toGreen = changed && lights.lastChange && lights.lastChange.to === 2 && (lights.lastChange.from === 0 || lights.lastChange.from === 3);
                if (toGreen && waited && now - lastAlert > 5000) {
                    lastAlert = now; flashUntil = now + 3000;
                    if (ctx.settings.get('lightAlert') !== false) hud.show(3000);
                    if (loop && loop.kick) loop.kick();
                }
            },
        });
        probe.start();
        hud.start();
        car.onSample((d) => {
            const v = d && typeof d.speed === 'number' ? d.speed : null;
            if (v !== null) speedKmh = v;
            if (v !== null && v < 1) { if (stoppedSince === null) stoppedSince = Date.now(); } else stoppedSince = null;
        });
        const relay = new Relay({ dataDir: ctx.dataDir, log: ctx.log, target: 'live', files: { probe: probe.file },
            host: process.env.MGU_RELAY_HOST || undefined, insecure: !!process.env.MGU_RELAY_HOST, pageUrl: process.env.MGU_RELAY_PAGE || undefined,
            take: () => 'Live View takes no pictures' });
        relay.start();
        let codeShown = false, qrM = null, loop = null;

        const pageBtn = (cv, label, to) => {
            const bx = W - 200, by = 18;
            cv.roundRect(bx, by, 180, 40, 12, [20, 32, 48, 230]);
            cv.text(label, bx + 90, by + 26, 16, C.text, { align: 'center', font: 'bold', literal: true });
            cv.target(bx, by, 180, 40, () => { page = to; }, 'lv:page', 12);
        };
        const renderView = () => {
            const cv = ctx.canvas(W, H);
            const bottom = G.pageBottom(cv);
            const now = Date.now(), acc = ACCENTS[ctx.settings.get('viewColor')] || ACCENTS.cyan;
            const isDemo = demoOn();
            draw(cv, scene, { x: 0, y: 0, w: W, h: bottom, accent: acc, us: ctx.settings.get('units') !== 'metric', speedKmh: isDemo ? 100 : speedKmh, now });
            // what it is showing
            const objs = scene.objects(now), w = scene.weather;
            cv.roundRect(20, 18, 420, 40, 12, [8, 14, 24, 200]);
            cv.circle(42, 38, 7, isDemo ? C.seen : realAt && now - realAt < 2000 ? C.live : C.none);
            cv.text(isDemo ? 'DEMO · the car\'s camera has not answered yet' : objs.length + ' seen · camera' + (w && w.statusWeatherCamera ? ' · ' + String(w.statusWeatherCamera).toLowerCase().replace(/_/g, ' ') : ''), 58, 44, 16, C.text, { literal: true });
            // the light the camera follows: a small signal head, lit at its colour
            const L = lights.light, Lc = L && now - L.at < 2000 && LIGHT[L.col];
            if (Lc && now >= flashUntil) {
                const lx = W / 2 - 24, ly = 14;
                cv.roundRect(lx, ly, 48, 112, 12, [14, 18, 26, 235]);
                [[0, [255, 60, 50]], [1, [255, 180, 40]], [2, [60, 230, 110]]].forEach(([i, c]) => {
                    const on = (L.col === 0 && i === 0) || (L.col === 3 && i < 2) || (L.col === 1 && i === 1) || (L.col === 2 && i === 2);
                    cv.circle(lx + 24, ly + 22 + i * 34, 13, on ? c : [40, 46, 58]);
                });
            }
            if (now < flashUntil) { cv.roundRect(W / 2 - 160, 18, 320, 44, 14, [20, 120, 60, 235]); cv.text('Green: GO', W / 2, 47, 20, C.text, { align: 'center', font: 'bold', literal: true }); }
            pageBtn(cv, 'Sensor check', 'check');
            return ctx.ui.image('MAIN_GFX', cv);
        };
        const render = () => {
            if (page === 'view') return renderView();
            const cv = ctx.canvas(W, H);
            const bottom = G.pageBottom(cv);
            const now = Date.now();
            cv.fillRect(0, 0, W, bottom, C.bg);
            const rows = probe.view(), cnt = probe.counts();
            // header
            cv.text('Sensor check', 40, 52, 30, C.text, { font: 'bold', literal: true });
            cv.text(cnt.live + ' sending now · ' + cnt.seen + ' of ' + cnt.all + ' seen since start', 40, 84, 18, cnt.live ? C.live : C.dim, { literal: true });
            // the list, two columns
            const colW = 520, rh = Math.max(24, Math.min(30, Math.floor((bottom - 120) / Math.ceil(rows.length / 2))));
            rows.forEach((r, i) => {
                const col = i < Math.ceil(rows.length / 2) ? 0 : 1, row = col ? i - Math.ceil(rows.length / 2) : i;
                const x = 40 + col * (colW + 20), y = 112 + row * rh;
                const dot = r.state === 'live' ? C.live : r.state === 'seen' ? C.seen : r.state === 'error' ? C.bad : C.none;
                cv.circle(x + 7, y + 8, 6, dot);
                cv.text((r.label ? r.label + ' · ' : '') + r.name, x + 22, y + 14, 15, r.n ? C.text : C.dim, { literal: true });
                const right = r.n ? (r.hz ? r.hz + '/s · ' : '') + (r.bytes > 999 ? Math.round(r.bytes / 100) / 10 + ' KB' : r.bytes + ' B') : r.state === 'error' ? 'not offered' : '--';
                cv.text(right, x + colW - 6, y + 14, 14, C.dim, { align: 'right', literal: true });
            });
            // the traffic light card
            const kx = 1130, kw = W - kx - 30;
            cv.roundRect(kx, 30, kw, 210, 18, now < flashUntil ? '#0f3a20' : C.card);
            cv.text('Traffic light', kx + 20, 62, 20, C.text, { font: 'bold', literal: true });
            const L = lights.light, fresh = L && now - L.at < 3000;
            cv.circle(kx + 70, 140, 44, fresh && L.col !== 15 && L.col !== null ? '#2a3546' : '#151b24');
            cv.text(fresh && L.col !== null && L.col !== 15 ? String(L.col) : '--', kx + 70, 152, 34, C.text, { align: 'center', font: 'bold', literal: true });
            cv.text(fresh ? 'light ' + L.id + ' · ' + (LIGHT[L.col] ? LIGHT[L.col].name : 'colour ' + L.col) : 'no light seen', kx + 130, 112, 16, C.dim, { literal: true });
            cv.text(fresh ? 'status ' + L.st + ' · quality ' + L.q : '', kx + 130, 136, 16, C.dim, { literal: true });
            cv.text(stoppedSince !== null ? 'waiting ' + Math.round((now - stoppedSince) / 1000) + ' s' : 'moving', kx + 130, 160, 16, stoppedSince !== null ? C.seen : C.dim, { literal: true });
            const tl = Object.keys(lights.tally.color).map((k) => k + ':' + lights.tally.color[k]).join(' ');
            cv.text(tl ? 'colours seen ' + tl : '', kx + 20, 196, 13, C.dim, { literal: true });
            const ch = lights.changes[0];
            cv.text(ch ? 'last change ' + ch.from + ' -> ' + ch.to + ' · ' + Math.round((now - ch.at) / 1000) + ' s ago' : 'no change seen yet', kx + 20, 222, 15, ch ? C.text : C.dim, { literal: true });
            // test the HUD sign
            const tx = kx + kw - 150, ty = 74;
            cv.roundRect(tx, ty, 130, 40, 12, '#1d3550');
            cv.text('Test HUD', tx + 65, ty + 26, 16, C.text, { align: 'center', font: 'bold', literal: true });
            cv.target(tx, ty, 130, 40, () => { hud.show(3000); flashUntil = Date.now() + 3000; }, 'lv:test', 12);
            // the phone link: download what came (developer card, with the developer code)
            const url = relay.url();
            if (!qrM || qrM.url !== url) { try { const m = qr.encode(url); qrM = { url, m, runs: qr.runs(m) }; } catch (e) { qrM = { url, m: null }; } }
            const side = Math.min(170, bottom - 290), qx = kx, qy = 262;
            cv.roundRect(qx, qy, side, side, 12, '#ffffff');
            if (qrM.m) { const s = (side - 20) / qrM.m.size; qrM.runs.forEach(([x, y, n]) => cv.fillRect(qx + 10 + x * s, qy + 10 + y * s, n * s + 0.6, s + 0.6, '#000000')); }
            const ix = qx + side + 16;
            cv.text('Send the check', ix, qy + 22, 16, C.text, { font: 'bold', literal: true });
            cv.text('to your phone:', ix, qy + 44, 15, C.dim, { literal: true });
            cv.text('scan, then the', ix, qy + 64, 15, C.dim, { literal: true });
            cv.text('developer card', ix, qy + 84, 15, C.dim, { literal: true });
            cv.text(codeShown && relay.devCode ? relay.devCode.slice(0, 3) + ' ' + relay.devCode.slice(3) : 'Code: tap', ix, qy + 116, 18, codeShown ? C.text : C.blue, { font: 'bold', literal: true });
            cv.target(ix, qy + 96, 140, 30, () => { codeShown = !codeShown; }, 'lv:code', 10);
            cv.text(relay.state === 'on' ? 'car online' : relay.state === 'offline' ? 'car offline' : 'connecting', ix, qy + 142, 14, relay.state === 'on' ? C.live : C.dim, { literal: true });
            pageBtn(cv, 'Live view', 'view');
            return ctx.ui.image('MAIN_GFX', cv);
        };
        loop = ctx.loop('MAIN', 10, render);
        ctx.settings.onChange(() => { if (loop && loop.kick) loop.kick(); });
        render();
    },
});
