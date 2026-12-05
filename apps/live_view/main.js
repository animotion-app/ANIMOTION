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

/** The traffic light the camera follows, and "it changed while we waited". */
class LightWatch {
    constructor(log) { this.log = log; this.light = null; this.held = null; this.stoppedAt = null; this.changes = []; this.alertAt = 0; }
    /** The camera's message: { trafficLightID, trafficLightColor, trafficLightStatus, qualityRecognitionTrafficLight, ... } */
    feed(v, now) {
        if (!v || typeof v !== 'object') return false;
        const num = (x) => (typeof x === 'number' ? x : typeof x === 'string' && /^\d+$/.test(x) ? +x : null);
        const id = num(v.trafficLightID), col = num(v.trafficLightColor), st = num(v.trafficLightStatus), q = num(v.qualityRecognitionTrafficLight);
        this.light = { id, col, st, q, arrow: num(v.trafficLightArrow), at: now };
        if (col === null || col === 15 || id === null || id === 63) { this.held = null; return false; }
        if (!this.held || this.held.id !== id) { this.held = { id, col, since: now }; return false; }
        if (this.held.col === col) return false;
        const from = this.held.col, heldMs = now - this.held.since;
        this.held = { id, col, since: now };
        this.changes.unshift({ at: now, id, from, to: col, q }); if (this.changes.length > 6) this.changes.pop();
        this.log.info('light ' + id + ' changed colour ' + from + ' -> ' + col + ' (held ' + Math.round(heldMs / 100) / 10 + ' s, status ' + st + ', quality ' + q + ')');
        return heldMs >= 1200;
    }
}

mgu.run({
    start(ctx) {
        const car = new Car(ctx, ['speed', 'gear'], {});
        const hud = new HudAlert({ id: ctx.spec.id, socketPath: process.env.HUD_CLUSTER_SOCKET || undefined, log: ctx.log });
        const lights = new LightWatch(ctx.log);
        let stoppedSince = null, lastAlert = 0, flashUntil = 0;
        const probe = new Probe({
            app: 'live_view', dataDir: ctx.dataDir, log: ctx.log, signals,
            list: LIST.map(([iface, names, label]) => ({ iface, names, label })),
            onValue: (key, v) => {
                if (key !== 'TrafficLightRecognitionFrontCameraLegacy.RecognitionTrafficLightCamera') return;
                const now = Date.now(), changed = lights.feed(v, now);
                const waited = stoppedSince !== null && now - stoppedSince >= (Number(ctx.settings.get('lightWait')) || 2) * 1000;
                if (changed && waited && now - lastAlert > 5000) {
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
            if (v !== null && v < 1) { if (stoppedSince === null) stoppedSince = Date.now(); } else stoppedSince = null;
        });
        const relay = new Relay({ dataDir: ctx.dataDir, log: ctx.log, target: 'live', files: { probe: probe.file },
            host: process.env.MGU_RELAY_HOST || undefined, insecure: !!process.env.MGU_RELAY_HOST, pageUrl: process.env.MGU_RELAY_PAGE || undefined,
            take: () => 'Live View takes no pictures' });
        relay.start();
        let codeShown = false, qrM = null, loop = null;

        const render = () => {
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
            cv.text(fresh ? 'light ' + L.id + ' · colour ' + L.col : 'no light seen', kx + 130, 112, 16, C.dim, { literal: true });
            cv.text(fresh ? 'status ' + L.st + ' · quality ' + L.q : '', kx + 130, 136, 16, C.dim, { literal: true });
            cv.text(stoppedSince !== null ? 'waiting ' + Math.round((now - stoppedSince) / 1000) + ' s' : 'moving', kx + 130, 160, 16, stoppedSince !== null ? C.seen : C.dim, { literal: true });
            const ch = lights.changes[0];
            cv.text(ch ? 'last change ' + ch.from + ' -> ' + ch.to + ' · ' + Math.round((now - ch.at) / 1000) + ' s ago' : 'no change seen yet', kx + 20, 222, 15, ch ? C.text : C.dim, { literal: true });
            // test the HUD sign
            const tx = kx + kw - 150, ty = 44;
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
            return ctx.ui.image('MAIN_GFX', cv);
        };
        loop = ctx.loop('MAIN', 2, render);
        ctx.settings.onChange(() => { if (loop && loop.kick) loop.kick(); });
        render();
    },
});
