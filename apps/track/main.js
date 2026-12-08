'use strict';
/**
 * Track: a track-day dash for the centre screen, as race cars have.
 *  - Lap timer (shared/laps.js) from the car's own GPS, as NMEA text (GnssPositioning.positioning, SatellitePositioning.
 *    updatePosition; shared/nmea.js): "Set line" puts the start/finish line where the car is, square to its course; lap
 *    times interpolated at the line, three sectors, a live delta against the best lap, laps kept per track.
 *  - Tyres (TPMS): pressure and temperature per corner, coloured cold / ready / hot (settings tyreCold, tyreHot).
 *  - G-forces with their peaks, top speed, a 0-60 mph / 0-100 km/h timer, oil and coolant, rpm with a shift light.
 *  - Which of its signals the car sends (shared/probe.js, fed by the same handlers), downloadable on the phone page.
 * Plain Node 8 (the car's 8.16.2).
 */
const mgu = require('./kit/mgu');
const Car = require('./kit/car');
const G = require('./kit/gauges');
const { Probe } = require('./probe');
const { Nmea } = require('./nmea');
const { Laps, fmt, fmtDelta } = require('./laps');
const { Relay } = require('./relay');
const qr = require('./qr');

const W = 1600, H = 520;
const C = { bg: '#06080c', card: '#0f141c', line: '#1f2733', text: '#f2f5fa', dim: '#8a96a8', green: '#3ee07a', red: '#ff5a4e', amber: '#ffb23e', blue: '#4aa8ff', purple: '#b26bff', white: '#ffffff' };
const CORNERS = ['FL', 'FR', 'RL', 'RR'];

/** TPMS pressure (raw / 10, in the car's unit) to bar, and temperature (raw - 40) in C. */
function tyreBar(raw) {
    if (typeof raw !== 'number' || raw < 0 || raw >= 65532) return null;
    const v = raw / 10;
    if (v >= 0.5 && v <= 6) return v;
    if (v >= 7 && v < 60) return v / 14.5038;
    if (v >= 60 && v <= 600) return v / 100;
    return null;
}
function tyreC(raw) { return typeof raw === 'number' && raw >= 0 && raw < 255 ? raw - 40 : null; }

mgu.run({
    start(ctx) {
        const gps = new Nmea();
        const laps = new Laps({ dataDir: ctx.dataDir, log: ctx.log });
        const tyres = { p: {}, t: {} };
        let gpsAt = [], gpsSrc = '';
        const probe = new Probe({
            app: 'track', dataDir: ctx.dataDir, log: ctx.log, signals: null,
            list: [
                { iface: 'de.bmw.sensors.gnss.GnssPositioning', names: ['positioning'], label: 'GPS' },
                { iface: 'de.bmw.infotainment.SatellitePositioning', names: ['updatePosition'], label: 'GPS' },
                { iface: 'de.bmw.infotainment.navigation.PositioningCAN', names: ['statusGpsPosition', 'gpsRawData'], label: 'GPS raw' },
                { iface: 'de.bmw.infotainment.vehicle.TPMS', names: ['statusTyrePressure', 'statusTyreTemperature', 'statusTargetTyrePressure'], label: 'Tyres' },
                { iface: 'de.bmw.chassis.SpeedAcceleration', names: ['YawSpeedVehicle', 'LateralAccelerationCenterOfGravity'], label: 'Chassis' },
                { iface: 'de.bmw.chassis.RollPitchRateAccelerationVerticalProvision', names: ['pitchRateCog', 'rollRateCog'], label: 'Chassis' },
            ],
        });
        const rec = (iface, name) => (v) => probe._got(iface.split('.').pop() + '.' + name, v);
        const nmeaIn = (src) => (v) => {
            const s = v && typeof v === 'object' ? v.nmeaString : typeof v === 'string' ? v : null;
            if (s && gps.feed(s)) {
                const now = Date.now();
                gpsAt.push(now); while (gpsAt.length && now - gpsAt[0] > 5000) gpsAt.shift();
                gpsSrc = src;
                laps.feed({ lat: gps.fix.lat, lon: gps.fix.lon, course: gps.fix.course, at: now });
            }
        };
        const extra = {
            'de.bmw.sensors.gnss.GnssPositioning': { positioning: (v) => { rec('x.GnssPositioning', 'positioning')(v); nmeaIn('gnss')(v); } },
            'de.bmw.infotainment.SatellitePositioning': { updatePosition: (v) => { rec('x.SatellitePositioning', 'updatePosition')(v); nmeaIn('sat')(v); } },
            'de.bmw.infotainment.navigation.PositioningCAN': { statusGpsPosition: rec('x.PositioningCAN', 'statusGpsPosition'), gpsRawData: rec('x.PositioningCAN', 'gpsRawData') },
            'de.bmw.infotainment.vehicle.TPMS': {
                $pollMs: 5000,
                statusTyrePressure: (v) => { rec('x.TPMS', 'statusTyrePressure')(v); CORNERS.forEach((k) => { tyres.p[k] = tyreBar(v && v['actualValuePressureTyre' + k + 'H']); }); },
                statusTyreTemperature: (v) => { rec('x.TPMS', 'statusTyreTemperature')(v); CORNERS.forEach((k) => { tyres.t[k] = tyreC(v && v['actualValueTemperatureTyre' + k + 'H']); }); },
                statusTargetTyrePressure: rec('x.TPMS', 'statusTargetTyrePressure'),
            },
            'de.bmw.chassis.SpeedAcceleration': { YawSpeedVehicle: rec('x.SpeedAcceleration', 'YawSpeedVehicle'), LateralAccelerationCenterOfGravity: rec('x.SpeedAcceleration', 'LateralAccelerationCenterOfGravity') },
            'de.bmw.chassis.RollPitchRateAccelerationVerticalProvision': { pitchRateCog: rec('x.RollPitchRateAccelerationVerticalProvision', 'pitchRateCog'), rollRateCog: rec('x.RollPitchRateAccelerationVerticalProvision', 'rollRateCog') },
        };
        const car = new Car(ctx, ['rpm', 'speed', 'accel', 'temps', 'gear'], extra);
        car.setRedline(Number(ctx.settings.get('redline')) || 7000);
        probe.start();

        // demo data: a 1.3 km loop driven at the demo's speed, its GPS once a second, and tyres warming up, so the timer
        // and the tyres show working before a track (only while the kit's demo drive runs)
        const demoTrack = { o: { lat: 52.0716, lon: -1.0161 }, s: 0, t0: Date.now(), lined: false };
        setInterval(() => {
            const d = car.data();
            if (!d || d.demo !== true) return;
            const v = Math.max(8, (typeof d.speed === 'number' ? d.speed : 60) / 3.6) * 1.2;
            demoTrack.s += v;
            const straight = 400, rad = 75, per = 2 * straight + 2 * Math.PI * rad, R = 6371000;
            const s = ((demoTrack.s % per) + per) % per;
            let x, y, c;
            if (s < straight) { x = s; y = 0; c = 90; }
            else if (s < straight + Math.PI * rad) { const a = (s - straight) / rad; x = straight + rad * Math.sin(a); y = rad - rad * Math.cos(a); c = 90 - a * 180 / Math.PI; }
            else if (s < 2 * straight + Math.PI * rad) { x = straight - (s - straight - Math.PI * rad); y = 2 * rad; c = 270; }
            else { const a = (s - 2 * straight - Math.PI * rad) / rad; x = -rad * Math.sin(a); y = rad + rad * Math.cos(a); c = 270 - a * 180 / Math.PI; }
            const k = Math.cos(demoTrack.o.lat * Math.PI / 180);
            const lat = demoTrack.o.lat + y / R * 180 / Math.PI, lon = demoTrack.o.lon + x / (R * k) * 180 / Math.PI;
            const now = Date.now();
            gps.fix = { ok: true, lat, lon, kmh: v * 3.6, course: (c + 360) % 360, t: now, sats: 11, hdop: 0.8, alt: 120, at: now };
            gpsAt.push(now); while (gpsAt.length && now - gpsAt[0] > 5000) gpsAt.shift();
            if (!demoTrack.lined && !laps.line) { laps.setLine({ lat: demoTrack.o.lat, lon: demoTrack.o.lon, course: 90 }); demoTrack.lined = true; }
            laps.feed({ lat, lon, course: gps.fix.course, at: now });
            const warm = Math.min(1, (now - demoTrack.t0) / 240000);
            CORNERS.forEach((kk, i) => { tyres.t[kk] = Math.round(18 + warm * (52 + i * 6)); tyres.p[kk] = 2.2 + warm * 0.35 + i * 0.02; });
        }, 1000);

        // session: peaks, top speed, 0-60 / 0-100
        const ses = { gMax: { lat: 0, brake: 0, accel: 0 }, top: 0, sprint: null, sprintBest: null, sprintFrom: null };
        car.onSample((d) => {
            if (!d) return;
            const us = ctx.settings.get('units') !== 'metric', target = us ? 96.5604 : 100;
            if (typeof d.gLat === 'number') ses.gMax.lat = Math.max(ses.gMax.lat, Math.abs(d.gLat));
            if (typeof d.gLong === 'number') { if (d.gLong < 0) ses.gMax.brake = Math.max(ses.gMax.brake, -d.gLong); else ses.gMax.accel = Math.max(ses.gMax.accel, d.gLong); }
            if (typeof d.speed === 'number') {
                ses.top = Math.max(ses.top, d.speed);
                const now = Date.now();
                if (d.speed < 0.5) { ses.sprintFrom = now; }
                else if (ses.sprintFrom !== null && d.speed >= target) {
                    ses.sprint = (now - ses.sprintFrom) / 1000; ses.sprintFrom = null;
                    if (ses.sprint > 20) { ses.sprint = null; return; }          // a crawl, not a sprint
                    if (ses.sprint > 1.5 && (!ses.sprintBest || ses.sprint < ses.sprintBest)) ses.sprintBest = ses.sprint;
                    ctx.log.info('sprint ' + (us ? '0-60' : '0-100') + ': ' + ses.sprint.toFixed(2) + ' s');
                }
            }
        });

        const relay = new Relay({ dataDir: ctx.dataDir, log: ctx.log, target: 'track', files: { probe: probe.file, laps: laps.file },
            host: process.env.MGU_RELAY_HOST || undefined, insecure: !!process.env.MGU_RELAY_HOST, pageUrl: process.env.MGU_RELAY_PAGE || undefined,
            take: () => 'Track takes no pictures' });
        relay.start();
        let confirm = null, qrM = null, showQr = false, codeShown = false;

        const card = (cv, x, y, w, h, title) => { cv.roundRect(x, y, w, h, 16, C.card); if (title) cv.text(title, x + 18, y + 30, 15, C.dim, { font: 'bold', spacing: 1.5, literal: true }); };
        const render = () => {
            const cv = ctx.canvas(W, H);
            const bottom = G.pageBottom(cv);
            const now = Date.now(), d = car.data() || {};
            const us = ctx.settings.get('units') !== 'metric', tf = ctx.settings.get('tempUnit') === 'f';
            const sp = (k) => (typeof k === 'number' ? Math.round(us ? k * 0.621371 : k) : '--');
            const tt = (c) => (typeof c === 'number' ? Math.round(tf ? c * 9 / 5 + 32 : c) + '°' : '--');
            cv.fillRect(0, 0, W, bottom, C.bg);
            const st = laps.state(now);
            const fixOk = gps.fix.ok && now - gps.fix.at < 3000, hz = gpsAt.length > 1 ? (gpsAt.length - 1) / ((gpsAt[gpsAt.length - 1] - gpsAt[0]) / 1000) : 0;

            // ---- the lap timer (left) ----
            const lx = 24, lw = 640, lh = bottom - 48;
            card(cv, lx, 24, lw, lh, st.line ? 'LAP ' + (st.lap || '-') : 'LAP TIMER');
            const delta = st.delta;
            cv.text(st.current !== null ? fmt(st.current) : '-:--.---', lx + lw / 2, 150, 92, C.white, { align: 'center', font: 'bold', literal: true });
            if (delta !== null) {
                const dc = delta <= 0 ? C.green : C.red;
                cv.roundRect(lx + lw / 2 - 110, 172, 220, 56, 14, dc);
                cv.text(fmtDelta(delta), lx + lw / 2, 214, 40, '#05070a', { align: 'center', font: 'bold', literal: true });
            } else cv.text(st.line ? (st.lap ? 'delta after the first lap' : 'cross the line to start') : 'set the start/finish line first', lx + lw / 2, 210, 20, C.dim, { align: 'center', literal: true });
            // last / best
            cv.text('LAST', lx + 30, 270, 15, C.dim, { font: 'bold', literal: true });
            cv.text(fmt(st.last), lx + 30, 306, 34, C.text, { font: 'bold', literal: true });
            cv.text('BEST', lx + lw / 2 + 20, 270, 15, C.dim, { font: 'bold', literal: true });
            cv.text(fmt(st.best), lx + lw / 2 + 20, 306, 34, C.purple, { font: 'bold', literal: true });
            // sectors: purple = best of the session, green = this lap's done, grey = to come
            const sw = (lw - 60 - 20) / 3, best = st.bestSectors;
            for (let i = 0; i < 3; i++) {
                const x = lx + 30 + i * (sw + 10), y = 330;
                const done = i < st.sectors.length, ms = done ? st.sectors[i] - (i ? st.sectors[i - 1] : 0) : null;
                const isBest = done && best && best[i] && ms <= best[i];
                cv.roundRect(x, y, sw, 52, 12, done ? (isBest ? '#3b1c63' : '#123a24') : '#161c26');
                cv.text('S' + (i + 1), x + 14, y + 22, 13, C.dim, { font: 'bold', literal: true });
                cv.text(done ? (ms / 1000).toFixed(2) : best && best[i] ? (best[i] / 1000).toFixed(2) : '--', x + sw - 14, y + 38, 22, done ? (isBest ? C.purple : C.green) : C.dim, { align: 'right', font: 'bold', literal: true });
            }
            // buttons: set line, laps list
            const by = lh - 44 + 24 - 6;
            cv.roundRect(lx + 30, by, 230, 48, 14, '#1d3550');
            cv.text(st.line ? 'Move line here' : 'Set line here', lx + 145, by + 31, 18, fixOk ? C.text : C.dim, { align: 'center', font: 'bold', literal: true });
            cv.target(lx + 30, by, 230, 48, () => {
                if (!fixOk) { confirm = { text: 'No GPS fix yet: wait for the satellites', until: Date.now() + 3000 }; return; }
                // moving a line with laps on it clears them: a second tap within 4 s confirms
                if (st.line && st.laps.length && !(confirm && confirm.move && Date.now() < confirm.until)) { confirm = { text: 'Tap again to move the line (clears this track\'s laps)', until: Date.now() + 4000, move: true }; return; }
                laps.setLine({ lat: gps.fix.lat, lon: gps.fix.lon, course: gps.fix.course }); confirm = { text: 'Start/finish line set: cross it to start', until: Date.now() + 3000 };
            }, 'trk:line', 14);
            const lapsTxt = st.laps.slice(-4).map((l, i, a) => (st.laps.length - a.length + i + 1) + '  ' + fmt(l.ms)).join('     ');
            cv.text(lapsTxt || 'no laps yet', lx + 280, by + 30, 15, C.dim, { literal: true });
            // GPS state
            cv.circle(lx + lw - 40, 52, 8, fixOk ? C.green : gps.sentences ? C.amber : C.red);
            cv.text(fixOk ? 'GPS ' + (gps.fix.sats || '?') + ' sat · ' + hz.toFixed(1) + ' Hz' : gps.sentences ? 'GPS: no fix' : 'GPS: nothing yet', lx + lw - 56, 58, 14, C.dim, { align: 'right', literal: true });

            // ---- tyres (middle) ----
            const tx = lx + lw + 20, tw = 400;
            card(cv, tx, 24, tw, 300, 'TYRES');
            const cold = Number(ctx.settings.get('tyreCold')) || 25, hot = Number(ctx.settings.get('tyreHot')) || 70;
            CORNERS.forEach((k, i) => {
                const x = tx + 24 + (i % 2) * (tw / 2 - 12), y = 44 + 24 + Math.floor(i / 2) * 120, w = tw / 2 - 36, h = 108;
                const t = tyres.t[k], p = tyres.p[k];
                const col = typeof t !== 'number' ? '#232b37' : t < cold ? '#1d4f8f' : t > hot ? '#a3291f' : '#1f7a45';
                cv.roundRect(x, y, w, h, 14, col);
                cv.text(k, x + 14, y + 24, 14, '#d8e0ea', { font: 'bold', literal: true });
                cv.text(typeof p === 'number' ? (us ? (p * 14.5038).toFixed(1) : p.toFixed(2)) : '--', x + w / 2, y + 64, 32, C.white, { align: 'center', font: 'bold', literal: true });
                cv.text((us ? 'psi' : 'bar') + ' · ' + tt(t), x + w / 2, y + 92, 15, '#e6ecf3', { align: 'center', literal: true });
            });
            // ---- g-forces and session (middle, below) ----
            card(cv, tx, 336, tw, lh - 312, 'SESSION');
            const g = (v) => (typeof v === 'number' ? v.toFixed(2) : '--');
            cv.text('lateral ' + g(d.gLat) + ' g  (max ' + ses.gMax.lat.toFixed(2) + ')', tx + 20, 396, 16, C.text, { literal: true });
            cv.text('brake ' + ses.gMax.brake.toFixed(2) + ' g · accel ' + ses.gMax.accel.toFixed(2) + ' g', tx + 20, 422, 16, C.text, { literal: true });
            cv.text('top ' + sp(ses.top) + (us ? ' mph' : ' km/h') + ' · ' + (us ? '0-60 ' : '0-100 ') + (ses.sprint ? ses.sprint.toFixed(2) + ' s' : '--') + (ses.sprintBest ? ' (best ' + ses.sprintBest.toFixed(2) + ')' : ''), tx + 20, 448, 16, C.text, { literal: true });

            // ---- car (right): speed, rpm with a shift light, gear, temps ----
            const rx = tx + tw + 20, rw = W - rx - 24;
            card(cv, rx, 24, rw, lh, '');
            const red = Number(ctx.settings.get('redline')) || 7000, rpm = typeof d.rpm === 'number' ? d.rpm : 0;
            const shift = rpm >= red - 300;
            cv.roundRect(rx + 16, 40, rw - 32, 26, 13, '#161c26');
            const fr = Math.max(0, Math.min(1, rpm / red));
            cv.roundRect(rx + 16, 40, Math.max(26, (rw - 32) * fr), 26, 13, shift ? (Math.floor(now / 120) % 2 ? C.red : C.white) : fr > 0.8 ? C.amber : C.green);
            cv.text(sp(d.speed), rx + rw / 2, 170, 96, C.white, { align: 'center', font: 'bold', literal: true });
            cv.text(us ? 'MPH' : 'KM/H', rx + rw / 2, 200, 16, C.dim, { align: 'center', font: 'bold', literal: true });
            cv.text(d.gear === undefined || d.gear === null ? (d.stage || '-') : d.gear === 0 ? 'N' : d.gear === -1 ? 'R' : String(d.gear), rx + rw / 2, 300, 72, shift ? C.red : C.blue, { align: 'center', font: 'bold', literal: true });
            cv.text('OIL ' + tt(d.oil) + '   WATER ' + tt(d.coolant), rx + rw / 2, 360, 18, C.text, { align: 'center', literal: true });
            cv.text(Math.round(rpm) + ' rpm', rx + rw / 2, 392, 15, C.dim, { align: 'center', literal: true });
            // the phone link (the laps and the sensor check, developer card), tucked away
            cv.roundRect(rx + 16, lh - 30, rw - 32, 40, 12, '#161c26');
            cv.text(showQr ? 'Hide phone link' : 'Phone link (laps, sensor check)', rx + rw / 2, lh - 4, 14, C.dim, { align: 'center', literal: true });
            cv.target(rx + 16, lh - 30, rw - 32, 40, () => { showQr = !showQr; }, 'trk:qr', 12);
            if (showQr) {
                const url = relay.url();
                if (!qrM || qrM.url !== url) { try { const m = qr.encode(url); qrM = { url, m, runs: qr.runs(m) }; } catch (e) { qrM = { url, m: null }; } }
                const side = 220, qx = rx + (rw - side) / 2, qy = 60;
                cv.roundRect(qx - 10, qy - 10, side + 20, side + 80, 16, C.card);
                cv.roundRect(qx, qy, side, side, 12, '#ffffff');
                if (qrM.m) { const s = (side - 20) / qrM.m.size; qrM.runs.forEach(([x, y, n]) => cv.fillRect(qx + 10 + x * s, qy + 10 + y * s, n * s + 0.6, s + 0.6, '#000000')); }
                cv.text(codeShown && relay.devCode ? 'Code ' + relay.devCode.slice(0, 3) + ' ' + relay.devCode.slice(3) : 'Developer code: tap', qx + side / 2, qy + side + 34, 16, codeShown ? C.text : C.blue, { align: 'center', font: 'bold', literal: true });
                cv.target(qx, qy + side + 10, side, 36, () => { codeShown = !codeShown; }, 'trk:code', 10);
            }
            if (confirm && now < confirm.until) {
                cv.roundRect(W / 2 - 330, bottom - 70, 660, 46, 14, '#1d3550');
                cv.text(confirm.text, W / 2, bottom - 40, 17, C.text, { align: 'center', literal: true });
            }
            return ctx.ui.image('MAIN_GFX', cv);
        };
        const loop = ctx.loop('MAIN', 10, render);
        ctx.settings.onChange(() => { car.setRedline(Number(ctx.settings.get('redline')) || 7000); if (loop && loop.kick) loop.kick(); });
        render();
    },
});
