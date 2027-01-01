'use strict';
/**
 * Bench launcher: runs the BUILT app (dist/<id>, made by kit/tools/build.py, the
 * same build the Store runs on the car) inside the kit's stubbed head unit (kit/tools/hu-stub.js,
 * live mode). No BMW SDK, no SOME/IP:
 *
 *  - The center-screen page is hu-stub's fake RHMI. A setting from the bench panel is sent the way
 *    the car's HMI sends it: an 'action' on the SET_<KEY> component (the drop-down's row, or a
 *    checkbox press), so the kit's own wireSettings() handles it and saves bench/.data/<id>/settings.json.
 *  - The status row (ctx.ui.text('STATUS', ...)) is reported to the page.
 *  - Manual signals go in as RAW SOME/IP values through hu.feed, the scaling car.js undoes on the
 *    car; the FES boost field too. Demo mode is the kit's sim.js (the "demo" setting).
 *  - HUD_CLUSTER_SOCKET points hud.js at the bench's fake cluster-render socket.
 *
 * Run by bench/server.js as a forked child: node bench/run-app.js <stage dir> <data dir>
 */
const fs = require('fs');
const path = require('path');
const Module = require('module');

const stage = process.argv[2], dataDir = process.argv[3];
if (!stage || !dataDir) { console.error('usage: run-app.js <dist/<id>> <data dir>'); process.exit(2); }

const send = (m) => { if (process.connected) process.send(m); };
const fmt = (a) => a.map((x) => (x && x.stack) ? x.stack : (typeof x === 'object' ? JSON.stringify(x) : String(x))).join(' ');
const tag = '[' + path.basename(stage) + '] ';
const log = {
    info: (...a) => console.log(tag + fmt(a)),
    warn: (...a) => console.warn(tag + 'WARN ' + fmt(a)),
    error: (...a) => console.warn(tag + 'ERROR ' + fmt(a)),
    debug: () => {},
};
// As on the car, an uncaught exception ends the app (kit/mgu.js): the bench shows the exit.
process.on('uncaughtException', (e) => { log.error('uncaught (the car would exit the app here): ' + (e && e.stack || e)); process.exit(1); });

try { fs.mkdirSync(dataDir); } catch (e) { /* there */ }
const { headUnit } = require(path.join(__dirname, '..', 'kit', 'tools', 'hu-stub.js'));
// BENCH_NO_SCREENS=1: started as the car starts an "autostart" app, without its screens (issue #16)
const hu = headUnit(stage, { live: true, dataDir, log, image: () => Promise.resolve(), noScreens: process.env.BENCH_NO_SCREENS === '1' });
const { spec, settings, ui } = hu;
// a stand-in for BMW's guidance service (the HUD's directions), driven by POST /nav (fake-nav.js)
const fakeNav = require('./fake-nav').install(hu, log);
// BENCH_ROAD=1: a drive through a piece of Leeds, for Road View (fake-road.js)
const fakeRoad = process.env.BENCH_ROAD ? require('./fake-road').install(hu, log, () => manual) : null;
let cruiseTimer = null;                 // the fake cruise control's record, resent (POST /cruise)

// the app's HudApp instance, for the values the page shows (hud.js is loaded by the app's main.js)
let hud = null;
const pages = [];
let gate = null;                        // the activation screen (BENCH_ACTIVATE=1)
const realLoad = Module._load;
Module._load = function (req) {
    const m = realLoad.apply(this, arguments);
    if (req === './licence' && process.env.BENCH_ACTIVATE === '1' && m && m.Licence) {
        // BENCH_ACTIVATE=1: a stand-in licence (no server, nothing kept): the activation screen first, as on a new car, and
        // activated by POST /activate, so the page opens inside the activation screen as it does for a customer
        const L = class extends m.Licence {
            constructor(o) { super(Object.assign({}, o, { cfg: { HOST: '' } })); this.state = 'need'; this.vin = 'WBA00000000000000'; }
            activate(typed, done) { this.state = 'ok'; log.info('bench: activated (stand-in)'); this._changed(); if (done) done(null); }
        };
        return Object.assign({}, m, { Licence: L });
    }
    if (req === './kit/readonly-diag' && process.env.BENCH_DME && m && m.ReadOnlyDiag) {
        // BENCH_DME=5E,2F (or 10,34 ...): a stand-in engine unit with those OBD readings, burning what a 3 litre petrol engine
        // would at the bench's revs and speed: 1.2 l/h idling, about 9 l/100 km driving
        const has = process.env.BENCH_DME.split(',').map((x) => parseInt(x, 16));
        const lph = () => { const d = hud && hud.car ? hud.car.data() : {}; return d.speed > 4 ? d.speed * 0.09 : 1.2; };
        const cut = process.env.BENCH_DME_CUT === '1', w = (v) => { const n = Math.round(v) & 0xFFFF; return [n >> 8, n & 0xFF]; };
        class Fake {
            async init() { return this; }
            async physical(ecu, sid, data) {
                await new Promise((r) => setTimeout(r, 30));
                const p = data[0], gps = (cut ? 0 : lph()) * 745 / 3600, air = cut ? 8 : gps * 14.7;
                if (sid !== 1) return [0x7F, sid, 0x31];
                if (p % 32 === 0) { const b = [0, 0, 0, 0]; has.concat([0x20, 0x40, 0x60, 0x80].filter((x) => has.some((h) => h > x))).forEach((h) => { if (h > p && h <= p + 32) b[(h - p - 1) >> 3] |= 0x80 >> ((h - p - 1) & 7); }); return [0x41, p].concat(b); }
                if (has.indexOf(p) < 0) return [0x7F, 1, 0x12];
                const rpm = (hud && hud.car && hud.car.data().rpm) || 800;
                const out = { 0x2F: [120], 0x5E: w(gps * 3600 / 745 * 20), 0x9D: w(gps * 50).concat(w(gps * 50)), 0x10: w(air * 100), 0x66: [1].concat(w(air * 32), [0, 0]), 0x34: w(cut ? 65535 : 32768).concat([128, 0]),
                    0x24: w(cut ? 65535 : 32768).concat([0, 0]), 0x44: w(32768), 0x51: [+(process.env.BENCH_FUEL || 1)], 0x63: w(980), 0x8E: [125 + 6], 0x62: [Math.round(125 + 6 + Math.min(61.3, cut ? 0 : (rpm > 5000 ? 61.3 : lph() * 1.5)))], 0x43: w(air / (1.184 * 2.993 * rpm / 120) * 255) }[p];
                return [0x41, p].concat(out || [0, 0]);
            }
        }
        return Object.assign({}, m, { ReadOnlyDiag: Fake });
    }
    if (req === './licence' && process.env.BENCH_LICENCE && m && m.Licence) {
        // BENCH_LICENCE=127.0.0.1:<port> (bench/licence-server.mjs): the real licence code against the real activation Worker
        // on this machine, with a made-up VIN and a check every few seconds
        const [h, p] = process.env.BENCH_LICENCE.split(':');
        const key = require('child_process').execFileSync(process.execPath, ['-e', 'require("http").get({host:"' + h + '",port:' + (+p) + ',path:"/v1/public-key"},r=>r.pipe(process.stdout))']).toString();
        const L = class extends m.Licence {
            constructor(o) { super(Object.assign({}, o, { insecure: true, checkFirstMs: 4000, checkEveryMs: 3000, checkDueMs: 0, cfg: { HOST: h + ':' + p, PUBLIC_KEY: key } })); }
            _readVin() { this.vin = 'WBA5R1C50LFH12345'; }
        };
        return Object.assign({}, m, { Licence: L });
    }
    if (req === './activate_page' && typeof m === 'function' && !m.__bench) {
        const G = class extends m { constructor(...a) { super(...a); gate = this; } };
        G.__bench = true;
        return G;
    }
    if (req === './page' && typeof m === 'function' && !m.__bench) {
        // the pages (the cluster's, the HUD's), for POST /pageshot
        const P = class extends m { constructor(...a) { super(...a); pages.push(this); } };
        P.__bench = true;
        return P;
    }
    if (req === './hud' && typeof m === 'function' && !m.__bench) {
        // the status line: the engine's own (the page shows it on its Settings tab; there is no STATUS row any more)
        const Wrapped = class extends m { constructor(ctx) { super(ctx); hud = this; this.onStatus((s) => { status = s; send({ t: 'status', s }); }); } };
        Wrapped.__bench = true;
        return Wrapped;
    }
    return m;
};

// the center screen's status row
let status = '';
const text = ui.text;
ui.text = (n, t, row, cell) => {
    if (n === 'STATUS' && !row) { status = String(t); send({ t: 'status', s: status }); }
    return text(n, t, row, cell);
};

const sendSettings = () => send({ t: 'settings', schema: spec.settings, values: Object.assign({}, settings.values) });
settings.onChange(sendSettings);

/** A setting from the panel, pressed on the fake HMI as the car's HMI would. */
function press(key, value) {
    const s = settings.item(key);
    if (!s) return log.warn('bench: no setting ' + key);
    const comp = ui.comp('SET_' + key.toUpperCase());
    if (s.type === 'bool') {
        if (!!settings.get(key) !== !!value) comp.emit('action', {});      // a checkbox press toggles
        return;
    }
    const rows = s.type === 'choice' ? s.options.map((o) => o[0]) : s.steps;
    const row = rows.indexOf(value);
    if (row < 0) return log.warn('bench: ' + key + ' has no value ' + JSON.stringify(value));
    comp.emit('action', { row });
}

let paddleN = null;
// manual signals as raw SOME/IP values (a copy of kit/runtime/car.js SCALE; FES boost from hud.js)
const SCALE = { rpm: [0.25, 0], speed: [0.015625, 0], accel: [0.002, -65], temp: [1, -48], torque: [0.5, -1023.5], boost: [0.01, 0] };
const raw = (k, v) => Math.round((v - SCALE[k][1]) / SCALE[k][0]);
let mode = 'demo', manual = {}, drive = null;
// BENCH_VIN: a car's VIN as the licence reads it (an M car's redline, hud.js _bmwRed)
if (process.env.BENCH_VIN) setTimeout(() => Object.defineProperty(global, 'ANIMOTION_VIN', { configurable: true, value: process.env.BENCH_VIN }), 0);
// the drive mode buttons, sent once a second as the car does on change (wire numbers: 1 Sport, 4 Comfort, 7 Eco Pro)
setInterval(() => { if (drive !== null) hu.feed('de.bmw.infotainment.drivingexcitement.FES', 'statusFESVehicleDynamicSwitchHMI', { actualValueModeDrivingExperience: drive }); }, 1000);
setInterval(() => {
    if (mode !== 'manual') return;
    const v = manual, num = (k, d) => (typeof v[k] === 'number' && isFinite(v[k]) ? v[k] : d);
    const g = Math.round(num('gear', 0));
    hu.feed('de.bmw.infotainment.vehicle.CDS', 'statusEngineSpeed2', { actualValueRPMEngineCrankshaft: raw('rpm', num('rpm', 0)) });
    hu.feed('de.bmw.infotainment.vehicle.Vehicle2', 'statusCarSpeed2', { speedVehicleCentreOfGravity: raw('speed', num('speed', 0)) });
    hu.feed('de.bmw.infotainment.vehicle.CDS2', 'statusLongitudinalAccelerationMassCenter', { longitudinalAccelerationCentreOfGravity: raw('accel', num('gLong', 0) * 9.80665) });
    hu.feed('de.bmw.infotainment.vehicle.CDS2', 'statusLateralAccelerationMassCenter', { lateralAccelerationCentreOfGravity: raw('accel', num('gLat', 0) * 9.80665) });
    hu.feed('de.bmw.infotainment.vehicle.CDS', 'statusEngineTemperature', { temperatureEngineDrive: raw('temp', num('coolant', 90)), temperatureEngineOilDrive: raw('temp', num('oil', 100)) });
    // the engine's own steps while cold: `rpmStep` ('GROSSE_REDUZIERUNG_DER_ABREGELDREHZAHL', 'KLEINE_...'), as the X3 M sends them
    if (typeof v.rpmStep === 'string') hu.feed('de.bmw.infrastructure.VehicleInformation', 'DataPowerTrain2CRC', { rPMEngineMaximumAllowed: 163, reductionDownControlRPMDrive2: v.rpmStep, statusEngineRunDrive: 'MOTOR_LAEUFT' });
    if (typeof v.rpmMax === 'number') hu.feed('de.bmw.infrastructure.VehicleInformation', 'DataPowerTrain2CRC', { rPMEngineMaximumAllowed: Math.round(v.rpmMax / 50) });
    hu.feed('de.bmw.infrastructure.VehicleInformation', 'statusGearboxDrive', { statusActualGearDrive: g > 0 ? 'G' + g : 'N_OR_P', statusActualStageDrive: g > 0 ? 'D' : 'P' });
    hu.feed('de.bmw.infotainment.drivingexcitement.FES', 'statusActualValueTorque2', { actualValueTorqueCrankshaft: raw('torque', num('torque', 0)) });
    // the sport display's power and torque in %, only when the POST carries `sportPct` (255: the car sends the event, empty)
    if (typeof v.sportPct === 'number') hu.feed('de.bmw.infotainment.drivingexcitement.FES', 'statusVehicleDynamicEngine', { displaySportEnginePower: v.sportPct, displaySportEngineTorque: v.sportPct });
    hu.feed('de.bmw.infotainment.drivingexcitement.FES', 'statusSwitchDriveDynamicSport2', { displayBoostPressure: raw('boost', Math.max(0, num('boost', 0))) });
    hu.feed('de.bmw.infotainment.KombiIF', 'statusRangeTankStatus', { fluidLevelFuelTank: Math.round(num('fuelL', 40)), range: Math.round(num('range', 450)) });
    // BMW's trip computer (shared/trip.js), only when the POST carries `trip` { miles, total, since, speed, hours, avg, now, what, igr }: as his X3 M showed on Dec 26
    if (v.trip) {
        const t = v.trip, mi = t.miles !== false, RL = 'de.bmw.infotainment.resetlogic.ResetLogic', CH = 'de.bmw.infotainment.ConsumptionHistory2';
        const cu = mi ? 'CONSUMPTION_UK' : 'CONSUMPTION_KM', ten = (x) => (typeof x === 'number' ? Math.round(x * 10) : 65535), h = t.hours || 0;
        hu.feed(RL, 'bcDataAll', { bcUnits: { tachoDigital: mi ? 'MILES' : 'KILOMETERS', consumption: cu, electricConsumption: 'DEFAULT' }, activeResetLogic: t.what || 1, availableResetLogic: 7,
            bcData: [{ resetOption: t.what || 1, consumptionAverage: ten(t.avg), speedAverage: ten(t.speed), dateTimeTrip: { day: Math.floor(h / 24), hour: Math.floor(h % 24), minute: 0, second: 0 }, currentConsumption: ten(t.now) }] });
        hu.feed(RL, 'averageConsumption', { consumptionCombustionCurrentDigit: ten(t.avg), combustionUnit: cu });
        hu.feed(RL, 'currentConsumption', { consumptionCombustionCurrentDigit: ten(t.now), combustionUnit: cu });
        hu.feed(RL, 'gwsz', { drivenDistance: t.total, unit: mi ? 'MLS' : 'KM', manipulationPoint: false });
        hu.feed(RL, 'statusCoastingIgr', { coastingIsActive: !!t.igr, igrIsActive: !!t.igr });
        hu.feed(CH, 'counterDistance', ten(t.since)); hu.feed(CH, 'unitDistance', mi ? 'MLS' : 'KM');
    }
    // a plug-in hybrid, only when the POST carries them: `eRange` (the car's unit), `ePower` / `eCharge` (0..100), `eSoc` (%, 255 none)
    if (Array.isArray(v.ccList)) hu.feed('de.bmw.infotainment.KombiIF', 'statusMenuCCMessage', { numberCheckControlMessage1: v.ccList[0] || 65534, numberCheckControlMessage2: v.ccList[1] || 65534, numberCheckControlMessage3: v.ccList[2] || 65534 });
    if (typeof v.cc === 'number') hu.feed('de.bmw.infotainment.KombiIF', 'statusActiveCCMessage', { numberDisplayControlCheckControlMessage: v.cc, displayControlCheckControlMessage: 0, numberFrameDisplayControlCheckControlMessage: 0, frameDisplayControlCheckControlMessage: 0, utilityDataDisplayControlCheckControlMessage: 0 });
    if (typeof v.eRange === 'number') hu.feed('de.bmw.infotainment.KombiIF', 'displayRangeElectricVehicle', { displayRangeElectricVehicle: v.eRange, displayRangeMaximum: 60 });
    const E2 = 'de.bmw.infotainment.drivingexcitement.Efficiencytainment2';
    if (typeof v.ePower === 'number' || typeof v.eCharge === 'number') hu.feed(E2, 'statusPowerRelativHybrid', { displayActualValuePowerRelativeDrivingElectric: num('ePower', 0), displayActualValuePowerRelativeRecuperation: num('eCharge', 0) });
    if (typeof v.eSoc === 'number') hu.feed(E2, 'statusChargeOfBatteryHybrid', { displayChargingConditionHighVoltageStorage: v.eSoc });
    // BMW's vehicle state (the switch-off guard, shared/vehicle_state.js), only when the POST carries `condition`
    // (a number such as 10, 12, 5, or a name such as 'FAHREN'): without it the app sees no state, as on an older car
    if (manual.condition !== undefined && manual.condition !== null) hu.feed('de.bmw.infrastructure.VehicleCondition', 'VehicleCondition', { statusConditionVehicle: manual.condition });
    hu.feed('de.bmw.infrastructure.EnvironmentalInformation', 'ExteriorTemperature', { temperatureExterior: Math.round((num('ambient', 22) + 40) / 0.5) });
    // the car's display units (bar, C), so the tyre values below read as 0.1 bar and C + 40; the shifter programme from `program` (S / M)
    hu.feed('de.bmw.infotainment.vehicle.Vehicle', 'statusNewCurrentUnitsStatusExt', { unitOfMeasurementAirPressure: 1, unitOfMeasurementTemperature: manual.fahrenheit ? 2 : 1, unitOfMeasurementSpeedometerDigital: manual.miles ? 2 : 1 });
    // the car's own word on its engine (carkind.js), only when the POST carries `typeEngine` (4 petrol, 6 diesel, 9 hybrid)
    if (manual.typeEngine !== undefined) hu.feed('de.bmw.infotainment.vehicle.Vehicle2', 'statusVehiclePartType', { typeBody: 33, quantityCylinder: 6, quantityGear: 8, typeEngine: manual.typeEngine });
    // an M car's M Setup engine mode (issue #8), only when the POST carries `mEngine` (1 / 'KOMFORT', 2 / 'SPORT', 3 / 'SPORT_PLUS')
    if (manual.mEngine !== undefined && manual.mEngine !== null) hu.feed('de.bmw.infotainment.misc.MDrive', 'controlDisplayMSystems', { controlDisplayEngineMode: manual.mEngine });
    hu.feed('de.bmw.infotainment.misc.MDrive', 'dataDisplayGearbox', { displayProgramGearbox: manual.programRaw !== undefined && manual.programRaw !== null ? manual.programRaw : manual.program === 'S' ? 'S_MINUS_PROGRAMM' : manual.program === 'M' ? 'M_MINUS_PROGRAMM' : 'DUNKELSCHALTUNG', displayDriveLogicGearbox: 1 });
    // a pull of a shift paddle, once for each POST with a new `paddle` ("TIP__PLUS__BETAETIGT_UND_ENTPRELLT", "LANGZUG_PLUS") and `paddleN`
    if (manual.paddle && manual.paddleN !== paddleN) { paddleN = manual.paddleN; hu.feed('de.bmw.infotainment.drivingexcitement.FES', 'operationPaddleSwitch', { operationPaddleSwitch: manual.paddle }); }
    // now playing (HmiMediaState, as the head unit sends it), only when the POST carries `mediaTitle`;
    // mediaElapsed / mediaTotal in seconds, sent as ms
    if (typeof manual.mediaTitle === 'string') {
        const MS = 'de.bmw.infotainment.hmi.hmimediastate.HmiMediaState';
        hu.feed(MS, 'playerMetadata', { sink: 'FRONT', menuEntry: 1, trackId: 7, uiType: 'TWO_LINES', firstLineText: manual.mediaTitle,
            firstLineType: manual.mediaTypes ? manual.mediaTypes[0] : 'TITLE', secondLineText: String(manual.mediaArtist || ''), secondLineType: manual.mediaTypes ? manual.mediaTypes[1] : 'ARTIST', threeRowText: '' });
        hu.feed(MS, 'trackProgress', { sink: 'FRONT', menuEntry: 1, trackId: 7, elapsed: Math.round(num('mediaElapsed', 0) * 1000),
            total: Math.round(num('mediaTotal', 0) * 1000), hasProgress: true, isSeekable: true });
    }
    // CarPlay's own record of the song, when the POST carries `carplayTitle` (with carplayArtist, carplayAlbum, carplayCover)
    if (typeof manual.carplayTitle === 'string') hu.feed('de.bmw.infotainment.entertainment.mediaplayer.MediaPlayer', 'currentItemMetadata', [['TITLE', manual.carplayTitle], ['ARTIST', manual.carplayArtist], ['ALBUM', manual.carplayAlbum], ['COVER_FILE', manual.carplayCover]].filter((e) => e[1]).map((e) => ({ key: e[0], value: { stringValue: e[1] } })));
    // the trip computer's averages in miles a gallon, as the owner's X3 M sends them (only when the POST carries `mpg`)
    if (manual.mpg) hu.feed('de.bmw.infotainment.KombiIF', 'statusBordcomputerAverage', { speedAverage1BC1: 295, consumptionAverage1BC1: Math.round(num('mpg', 22.5) * 10), statusUnitOfMeasurementSpeedBC: 'MPH__MLS', statusUnitOfMeasurementConsumptionBC: 'VERBRAUCH_IN_MPG_UK' });
    // tyres (TPMS, the fields the car answers a read with): pressure in 0.1 bar, temperature raw - 40 C; the rear pair a notch higher
    const tp = Math.round(num('tyreP', 2.3) * 10), tt = Math.round(num('tyreT', 24) + 40);
    hu.feed('de.bmw.infotainment.vehicle.TPMS', 'statusTyrePressure', { actualValuePressureTyreFLH: tp, actualValuePressureTyreFRH: tp, actualValuePressureTyreRLH: tp + 2, actualValuePressureTyreRRH: tp + 2 });
    hu.feed('de.bmw.infotainment.vehicle.TPMS', 'statusTyreTemperature', { actualValueTemperatureTyreFLH: tt, actualValueTemperatureTyreFRH: tt, actualValueTemperatureTyreRLH: tt + 3, actualValueTemperatureTyreRRH: tt + 3 });
}, 50);

// what the app actually sees, so the page shows demo values too
setInterval(() => {
    if (!hud) return;
    const d = hud.car.data(), out = {};
    ['rpm', 'speed', 'oil', 'coolant', 'gear', 'gLong', 'gLat', 'torque'].forEach((n) => { out[n] = d[n] === undefined ? null : d[n]; });
    out.boost = hud._boost();
    out.fuelL = hud.fuelL; out.range = hud.rangeKm; out.ambient = hud.ambient;
    send({ t: 'values', mode, values: out });
}, 250);

process.on('message', (m) => {
    if (!m) return;
    if (m.t === 'signals') {
        mode = m.mode === 'manual' ? 'manual' : 'demo';
        manual = m.values || {};
        // demo drive = the kit's sim; manual = live data (auto: the sim gives way once data arrives)
        const want = mode === 'manual' ? 'off' : 'on';
        // back to the demo drive: the manual car "stops" first (speed 0), else car.js would keep its last manual speed
        // and, over 5 km/h, take it for a moving car (Demo data On gives way to a moving car)
        if (mode !== 'manual') hu.feed('de.bmw.infotainment.vehicle.Vehicle2', 'statusCarSpeed2', { speedVehicleCentreOfGravity: 0 });
        if (settings.get('demo') !== want) press('demo', want);
    } else if (m.t === 'set') press(m.key, m.value);
    else if (m.t === 'drive') drive = m.value;
    else if (m.t === 'shiftTest' && hud) hud.testShift();
    // the BC button on the left stalk, as the car sends it (0x40 while held): POST /bc {"ms": 200} (a hold: 1200)
    else if (m.t === 'bc') {
        hu.feed('de.bmw.body.Light', 'IndicatorSteeringColumn', { operationColumnStalks: 64 });
        setTimeout(() => hu.feed('de.bmw.body.Light', 'IndicatorSteeringColumn', { operationColumnStalks: 0 }), m.ms || 200);
    }
    else if (m.t === 'wheel') {
        const SW = 'de.bmw.infotainment.controlelements.SteeringWheelPushButton';
        if (m.steps !== undefined) hu.feed(SW, 'statusRotarySteps', { operationStepsKnurlSteeringWheel: m.steps });
        if (m.press !== undefined) hu.feed(SW, 'statusRotaryPress', { operationPushButtonKnurlSteeringWheel: m.press });
    }
    else if (m.t === 'nav') fakeNav.set(m.scenario);
    else if (m.t === 'cruise') {
        // the record BMW's HUD draws from (DisplayDataServer functionalLibraryData), its cruise control parts, as the car
        // sends them (1.9.85's probe on the owner's X3); sent twice a second, as the car keeps sending it
        const v = m.v || {}, L = { active: 'LDM_ACTIVE', standby: 'LDM_STANDBY', override: 'LDM_UEBERTRETEN', critical: 'LDM_CRITICAL' };
        const look = L[v.look] || 'LDM_OFF';
        const rec = { cruiseCtrlSpeedHUD: typeof v.set === 'number' ? v.set : 65535, ldmSym: look === 'LDM_OFF' ? 'LDM_SYM_NONE' : 'LDM_SYM_ASSIST_ASSIST',
            ldmSymColor: look, statusLimiter: look === 'LDM_OFF' ? 'STATUS_INACTIVE' : 'STATUS_ACTIVE',
            activeCruiseControl: { symbolACC: look === 'LDM_ACTIVE' ? 'LDM_CAR_NORMAL' : 'LDM_CAR_OFF', barsColorACC: look === 'LDM_UEBERTRETEN' ? 'LDM_PASSOVER' : look, accBarsHUD: v.bars || 0 },
            xSpeedLimitAssist: { vSLISymbol: v.limit ? 'LDM_VZA_VSLI_SPEED_LIMIT' : 'LDM_VZA_VSLI_NO_SYMBOL', vSLISpeedValue: v.limit ? Math.round(v.limit / 5) : 0,
                vSLIDistanceValues: 'LDM_VSLI_DIST_OFF', ldmAdditionalSign: v.offer !== undefined ? (v.offer ? 'TAKEOVER_SET' : 'NO_TAKEOVER_OFFER') : look !== 'LDM_OFF' && v.limit && v.limit !== v.set ? 'TAKEOVER_SET' : 'NO_TAKEOVER_OFFER' },
            // "wheel": grey | green | yellow | red (the steering assistance), "hands": true (hands on asked for)
            trafficJamAssist: { steeringWheel: v.wheel ? 'LDM_STW_' + String(v.wheel).toUpperCase() : 'LDM_STW_OFF', ldmHandsSymbol: v.hands ? 'LDM_HANDS_ON' : 'LDM_HANDS_OFF',
                laneMarkingLeft: 'LDM_LINE_OFF', laneMarkingRight: 'LDM_LINE_OFF' } };
        // "next": the next limit announced ahead ("dist": BMW's distance value, e.g. LDM_VSLI_DIST_0_P_2_MILES): the block
        // alternates between the limit the car is in and the one ahead, so the decoder keeps both
        const ahead = v.next ? Object.assign({}, rec, { xSpeedLimitAssist: Object.assign({}, rec.xSpeedLimitAssist, { vSLISymbol: 'LDM_VZA_VSLI_SPEED_LIMIT',
            vSLISpeedValue: Math.round(v.next / 5), vSLIDistanceValues: v.dist || 'LDM_VSLI_DIST_0_P_2_MILES', ldmAdditionalSign: 'TAKEOVER_INCREASE' }) }) : null;
        clearInterval(cruiseTimer);
        let n = 0;
        const send1 = () => hu.feed('de.bmw.infotainment.displaydataserver.DisplayDataServer', 'functionalLibraryData', ahead && n++ % 2 ? ahead : rec);
        send1(); cruiseTimer = setInterval(send1, 500);
    }
    else if (m.t === 'pageshot') pageShot(m);
    else if (m.t === 'press') pagePress(m);
    else if (m.t === 'swipe') { const pg = pages.find((p) => p.cfg && p.cfg.tabs && p.cfg.tabs.indexOf('hud') >= 0) || pages[0]; if (pg && pg.ctx.display && pg.ctx.display.onSwipe) pg.ctx.display.onSwipe(m.dir); else log.warn('bench: swipe: nobody listens'); }
    else if (m.t === 'activate') { if (gate && !gate.main) { if (m.key) gate.typed = m.key.replace(/^ANIM|-/g, ''); gate.go(); } else log.warn('bench: no activation screen open'); }
    else if (m.t === 'demo' && hud) { if (m.play) log.info('bench: play demo ' + (hud.playDemo(m.at) ? 'started' : 'refused (' + hud.demoBlocked() + ')')); else hud.stopDemo(); }
});
/** POST /pageshot: the cluster's page (or the HUD's, its guest) on a tab, drawn once more and written to a PNG. */
function pageShot(m) {
    const page = pages.find((p) => p.cfg && p.cfg.tabs && p.cfg.tabs.indexOf('hud') >= 0) || pages[0];
    if (!page) return log.warn('bench: page shot: no page');
    const K = path.join(stage, 'source', 'javascript', 'kit');
    const { play } = require(path.join(K, 'record.js'));
    const { Canvas } = require(path.join(K, 'canvas.js'));
    const ui = page.ctx.ui, img = ui.image;
    let done = false;
    ui.image = function (id, cv) {
        if (!done && cv && cv.words) {
            done = true; ui.image = img;
            try { const c = new Canvas(cv.w, cv.h); play(cv.words(), c); fs.writeFileSync(m.file, c.png()); log.info('bench: page shot written ' + m.file); } catch (e) { log.warn('bench: page shot failed: ' + e.message); }
        }
        return img.apply(this, arguments);
    };
    if (m.hud && page.guest && page.guest.hud && page.guest.hud.placeInfo) log.info('bench: page shot: placeInfo ' + JSON.stringify(page.guest.hud.placeInfo()));
    page.guestOn = !!m.hud;
    if (m.group) page.setGroup = m.group;      // the Settings tab's filter
    if (m.hud && page.guest) page.guest.tab = m.tab; else page.tab = m.tab;
    page.picker = null;
    if (page.kick) page.kick();
    setTimeout(() => { if (!done) { ui.image = img; log.warn('bench: page shot: no frame drawn'); } }, 4000);
}
/** POST /press: a button of the page on the centre screen, by its target's key ('page:settings'), as a finger would press it. */
function pagePress(m) {
    const page = pages.find((p) => p.cfg && p.cfg.tabs && p.cfg.tabs.indexOf('hud') >= 0) || pages[0];
    if (!page) return log.warn('bench: press: no page');
    const ui = page.ctx.ui, img = ui.image;
    ui.image = function (id, cv) {
        const list = cv && cv.targets;
        if (list && list.length) {
            ui.image = img;
            const t = list.find((x) => x.key === m.key);
            setImmediate(() => {
                if (!t) return log.warn('bench: press: no button ' + m.key + ' (' + list.map((x) => x.key).join(', ') + ')');
                try { t.run(); log.info('bench: pressed ' + m.key + ': tab ' + page.tab + ', HUD page ' + (page.guestOn ? 'open' : 'closed')); } catch (e) { log.error('target ' + (e && e.stack || e)); }
            });
        }
        return img.apply(this, arguments);
    };
    page.kick();
}
process.on('disconnect', () => process.exit(0));
process.on('SIGTERM', () => process.exit(0));

hu.start();
sendSettings();
log.info('bench: app loaded from ' + path.relative(process.cwd(), stage) + ', data in ' + dataDir);
