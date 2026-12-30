'use strict';
/**
 * live_scene.js - the road ahead as the car's front camera sees it (Live View), from BMW's environment model:
 *  - objects (ObjectRecognitionFrontCamera2: ObjectPosition, ObjectRecognition, ObjectMovement, matched by index; the three
 *    share a counter): position (x forward, y left, m), what it is (car, truck, bike, pedestrian...), which lane (ego, next
 *    left / right), moving or stopped, heading
 *  - lane boundaries (LaneBoundaries.laneBoundaryFront): clothoids (a start point, heading, curvature and its change, a
 *    valid length; a second segment going on) sampled into points every 2 m
 *  - lane types either side (Lanes.LanesDetection), traffic signs with their place (SignRecognitionFrontCamera)
 *  - weather (RecognitionWeather)
 * Field names as the car sent them (Live View's sensor check, Dec 2026). Plain Node 8.
 */
const STALE_MS = 1500;

const KIND = {
    CAR_WITH_OR_WITHOUT_TRAILER: 'car', PASSENGER_CAR: 'car', CAR: 'car',
    TRUCK_WITH_OR_WITHOUT_TRAILER: 'truck', TRUCK: 'truck', BUS: 'truck', VAN: 'van',
    MOTORCYCLE: 'bike', MOTORBIKE: 'bike', BICYCLE: 'bike', TWO_WHEELER: 'bike',
    PEDESTRIAN: 'person', ANIMAL: 'animal',
};
/** What an object is, from the camera's classificationType (names vary: matched by words). */
function kindOf(c) {
    if (!c) return 'other';
    if (KIND[c]) return KIND[c];
    if (/PEDESTRIAN|PERSON/.test(c)) return 'person';
    if (/BICYC|MOTORC|MOTORB|TWO_WHEEL|BIKE/.test(c)) return 'bike';
    if (/TRUCK|BUS|LORRY/.test(c)) return 'truck';
    if (/VAN/.test(c)) return 'van';
    if (/CAR|VEHICLE/.test(c)) return 'car';
    return 'other';
}
/** Size (length, width, height in m) by kind. */
const SIZE = { car: [4.6, 1.85, 1.45], van: [5.2, 2.0, 2.1], truck: [9, 2.5, 3.2], bike: [2.0, 0.8, 1.5], person: [0.6, 0.6, 1.75], animal: [1.2, 0.5, 0.9], other: [3, 1.6, 1.4] };

/** A clothoid (start x, y, heading, curvature, curvature change, length) sampled every `step` m: [[x, y], ...]. */
function clothoid(x, y, angle, c0, c1, len, step, out) {
    out = out || [[x, y]];
    let th = angle, s = 0;
    const n = Math.max(1, Math.ceil(len / step)), ds = len / n;
    for (let i = 0; i < n; i++) {
        const thm = th + (c0 + c1 * (s + ds / 2)) * ds / 2;     // heading at the step's middle
        x += Math.cos(thm) * ds; y += Math.sin(thm) * ds;
        s += ds; th = angle + c0 * s + c1 * s * s / 2;
        out.push([x, y]);
    }
    return { pts: out, x, y, th, c: c0 + c1 * s };
}
const ok = (flags) => typeof flags !== 'number' || flags !== 255;

class LiveScene {
    constructor() { this.pos = null; this.rec = null; this.mov = null; this.lanes = []; this.laneTypes = {}; this.signs = []; this.weather = null; this.at = {}; }
    feed(key, v) {
        if (!v || typeof v !== 'object') return;
        const now = Date.now();
        const name = key.split('.').pop();
        if (key.indexOf('ObjectRecognitionFrontCamera2.') === 0) {
            if (name === 'ObjectPosition') this.pos = v; else if (name === 'ObjectRecognition') this.rec = v; else if (name === 'ObjectMovement') this.mov = v; else return;
            this.at.objects = now;
        } else if (key === 'LaneBoundaries.LaneBoundaries') { this.lanes = this._lanes(v); this.at.lanes = now; }
        else if (key === 'Lanes.LanesDetection') { this.laneTypes = { left: v.laneLeft, right: v.laneRight, left2: v.laneLeftNext, right2: v.laneRightNext }; this.at.types = now; }
        else if (key === 'SignRecognitionFrontCamera.TrafficSignRecognitionFrontCamera') { this.signs = this._signs(v); this.at.signs = now; }
        else if (key === 'Weather.RecognitionWeather') { this.weather = v; this.at.weather = now; }
    }
    _lanes(v) {
        const out = [];
        (Array.isArray(v.laneBoundaryFront) ? v.laneBoundaryFront : []).forEach((b) => {
            if (!b || b.statusMeasurement !== 'ELEMENT_MEASURED' || !ok(b.laneBoundaryInvalidFlags)) return;
            const p = b.pointSegment1 || {}, base = b.baseSegment1 || {}, s1 = b.parametersSegment1 || {}, s2 = b.parametersSegment2 || {};
            if (!(s1.validLength > 0)) return;
            const a = clothoid(p.x || 0, p.y || 0, base.angle || 0, base.curvature || 0, s1.curvatureChange || 0, Math.min(150, s1.validLength), 2);
            let pts = a.pts;
            if (ok(s2.commonClothoidParametersInvalidFlags) && s2.validLength > 0) pts = clothoid(a.x, a.y, a.th, a.c, s2.curvatureChange || 0, Math.min(150, s2.validLength), 2, pts).pts;
            // a lane line runs along the road; the camera also reports stop lines and junction edges across it (seen on the
            // car: -1.24 rad, about 71 degrees, at full confidence): those are kept apart, not drawn as lanes
            const ang = base.angle || 0;
            out.push({ id: b.id, p: typeof b.existenceProbability === 'number' ? b.existenceProbability : 1, pts, side: (p.y || 0) >= 0 ? 'left' : 'right', angle: ang, along: Math.abs(ang) <= 0.4,
                a: (p.y || 0) - ang * (p.x || 0), b: ang, c: (base.curvature || 0) / 2, d: (s1.curvatureChange || 0) / 6, len: (p.x || 0) + (s1.validLength || 0) + (ok(s2.commonClothoidParametersInvalidFlags) ? s2.validLength || 0 : 0) });
        });
        return out;
    }
    _signs(v) {
        return (Array.isArray(v.trafficSign) ? v.trafficSign : []).filter((s) => s && s.type && s.type !== 'SIGNAL_UNFILLED' && s.location)
            .map((s) => ({ type: s.type, value: s.value, form: s.trafficSignForm, x: s.location.x, y: s.location.y, unit: v.trafficSignRecognition && v.trafficSignRecognition.speedLimitUnit }));
    }
    /** The objects now: [{ id, x, y, kind, size, lane, moving, yaw }], nearest first. */
    objects(now) {
        now = now || Date.now();
        if (!this.pos || now - (this.at.objects || 0) > STALE_MS) return [];
        const P = this.pos.objectPositionInfo || [], R = (this.rec && this.rec.objectRecognitionInfo) || [], M = (this.mov && this.mov.objectMovementInfo) || [];
        const n = Math.min(P.length, typeof this.pos.numberOfObjects === 'number' ? this.pos.numberOfObjects : P.length);
        const out = [];
        for (let i = 0; i < n; i++) {
            const p = P[i];
            if (!p || p.objectPositionInfoInvalidFlags === 255) continue;
            const r = R[i] || {}, m = M[i] || {};
            const kind = kindOf(r.classificationType);
            out.push({
                id: r.objectID, x: p.positionX, y: p.positionY, kind, size: SIZE[kind] || SIZE.other,
                lane: r.drivingTubeMapping === 'OBJECT_IN_EGO_LANE' ? 'ego' : /NEXT_LANE_LEFT/.test(r.drivingTubeMapping || '') ? 'left' : /NEXT_LANE_RIGHT/.test(r.drivingTubeMapping || '') ? 'right' : 'other',
                oncoming: /OPPOSITE|ONCOMING/.test(r.statusMovement || ''), moving: !/STATIONARY|STOPPED/.test(r.statusMovement || ''), cutting: /CUTTING_IN/.test(r.modeLateral || '') && !/NO_CUTTING/.test(r.modeLateral || ''),
                yaw: m.objectMovementInfoInvalidFlags !== 255 && typeof m.yawAngle === 'number' ? m.yawAngle : 0,
                vx: typeof m.speedAbsoluteX === 'number' ? m.speedAbsoluteX : 0,
                ref: r.referencePoint || '',
            });
        }
        return out.sort((a, b) => a.x - b.x);
    }
    lanesNow(now) { now = now || Date.now(); return now - (this.at.lanes || 0) > STALE_MS ? [] : this.lanes; }
    signsNow(now) { now = now || Date.now(); return now - (this.at.signs || 0) > 5000 ? [] : this.signs; }
    /** The car in our lane ahead, nearest. */
    lead(now) { const o = this.objects(now).filter((x) => x.lane === 'ego' && x.x > 0); return o.length ? o[0] : null; }
}

module.exports = { LiveScene, clothoid, kindOf, SIZE };
