'use strict';
/**
 * live_demo.js - Live View's demo: a gently curving three-lane road with traffic, as messages in the car's own shapes
 * (ObjectRecognitionFrontCamera2's ObjectPosition / ObjectRecognition / ObjectMovement, LaneBoundaries, Lanes,
 * SignRecognitionFrontCamera; the fields as the car sent them), so the demo runs through the same decoding as the car.
 * frame(t) -> [[key, message], ...]. Plain Node 8.
 */
const LANE = 3.6;
const CARS = [
    { id: 11, lane: 0, x: 26, v: 0, kind: 'CAR_WITH_OR_WITHOUT_TRAILER' },
    { id: 12, lane: 1, x: 14, v: 2.2, kind: 'CAR_WITH_OR_WITHOUT_TRAILER' },
    { id: 13, lane: -1, x: 38, v: -3.0, kind: 'TRUCK_WITH_OR_WITHOUT_TRAILER' },
    { id: 14, lane: 1, x: 62, v: 1.0, kind: 'CAR_WITH_OR_WITHOUT_TRAILER' },
    { id: 15, lane: 0, x: 74, v: -0.5, kind: 'CAR_WITH_OR_WITHOUT_TRAILER' },
    { id: 16, lane: -1, x: 8, v: -1.5, kind: 'MOTORCYCLE' },
];
/** The road's centre line offset (m, left +) at distance x ahead, time t: a slow S. */
function bend(t) { return 0.0012 * Math.sin(t / 9); }

function frame(t) {
    const c = bend(t), dc = 0.00002 * Math.cos(t / 9);
    const roadY = (x) => c * x * x / 2;
    const objs = CARS.map((o) => {
        let x = ((o.x + o.v * t) % 110 + 110) % 110 - 6;
        // the car ahead in our lane breathes in and out a little
        if (o.id === 11) x = 24 + 6 * Math.sin(t / 5);
        const y = o.lane * LANE + roadY(x) + (o.id === 12 && (t % 30) > 22 ? -((t % 30) - 22) / 8 * LANE : 0);
        return { o, x, y };
    }).filter((p) => p.x > -4 && p.x < 100);
    const pad = (arr, n, blank) => arr.concat(Array.from({ length: Math.max(0, n - arr.length) }, () => blank));
    const ts = { nanoseconds: 0, seconds: Math.floor(t), sync_state: 'KSTDTIMESTAMPSYNCSTATE_INSYNC' };
    const lane = (p) => {
        const d = (p.y - roadY(p.x)) / LANE;
        return Math.abs(d) < 0.5 ? 'OBJECT_IN_EGO_LANE' : d > 0 ? 'OBJECT_IN_NEXT_LANE_LEFT' : 'OBJECT_IN_NEXT_LANE_RIGHT';
    };
    const pos = { counter: Math.floor(t * 10), timestamp: ts, eventDataQualifier: 'EVENT_DATA_AVAILABLE', numberOfObjects: objs.length,
        objectPositionInfo: pad(objs.map((p) => ({ objectPositionInfoInvalidFlags: 252, positionX: p.x, positionY: p.y })), 20, { objectPositionInfoInvalidFlags: 255, positionX: 0, positionY: 0 }) };
    const rec = { counter: pos.counter, timestamp: ts, eventDataQualifier: 'EVENT_DATA_AVAILABLE', numberOfObjects: objs.length,
        objectRecognitionInfo: objs.map((p) => ({ statusMeasurement: 'ELEMENT_MEASURED', statusMovement: 'MOVING_OBJECT_SAME_DIRECTION', classificationType: p.o.kind,
            modeLateral: p.o.id === 12 && (t % 30) > 22 ? 'OBJECT_CUTTING_IN_FROM_LEFT' : 'OBJECT_FOLLOWS_DRIVING_LANE_NO_CUTTING_IN_OR_OUT', drivingTubeMapping: lane(p), objectID: p.o.id, referencePoint: 'MIDDLE_REAR' })) };
    const mov = { counter: pos.counter, timestamp: ts, eventDataQualifier: 'EVENT_DATA_AVAILABLE', numberOfObjects: objs.length,
        objectMovementInfo: objs.map((p) => ({ objectMovementInfoInvalidFlags: 224, speedAbsoluteX: 25 + p.o.v, speedAbsoluteY: 0, yawAngle: c * p.x, yawSpeed: 0 })) };
    // four boundaries: the ego lane's either side and the next lanes' outer edges
    const bounds = [1.5, 0.5, -0.5, -1.5].map((k, i) => ({
        laneBoundaryInvalidFlags: 254, statusMeasurement: 'ELEMENT_MEASURED', existenceProbability: 1, modelQualifier: 'LANE_BOUNDARY_MODEL_AVAILABLE',
        pointSegment1: { commonPoint2DInvalidFlags: 252, x: 1, y: k * LANE }, baseSegment1: { commonClothoidBaseInvalidFlags: 252, angle: c * 1, curvature: c },
        parametersSegment1: { commonClothoidParametersInvalidFlags: 252, curvatureChange: dc, validLength: Math.abs(k) > 1 ? 60 : 90 },
        parametersSegment2: { commonClothoidParametersInvalidFlags: 255, curvatureChange: 0, validLength: 0 }, id: 20 + i,
    }));
    const lb = { counter: pos.counter, eventDataQualifier: 'EVENT_DATA_AVAILABLE', laneBoundaryFront: bounds };
    const types = { eventDataQualifier: 'EVENT_DATA_AVAILABLE', laneLeft: { laneType: 'KLANETYPESAMEDIRECTIONLANE' }, laneRight: { laneType: 'KLANETYPESAMEDIRECTIONLANE' } };
    const sx = 90 - (t * 25) % 140;
    const sign = { eventDataQualifier: 'EVENT_DATA_AVAILABLE', trafficSignRecognition: { numberSigns: sx > 4 ? 1 : 0, speedLimitUnit: 'MPH' },
        trafficSign: sx > 4 ? [{ value: 70, type: 'SPEED_LIMIT', trafficSignForm: 'CIRCLE', location: { x: sx, y: -2.2 * LANE + roadY(sx) } }] : [] };
    return [
        ['ObjectRecognitionFrontCamera2.ObjectPosition', pos], ['ObjectRecognitionFrontCamera2.ObjectRecognition', rec], ['ObjectRecognitionFrontCamera2.ObjectMovement', mov],
        ['LaneBoundaries.LaneBoundaries', lb], ['Lanes.LanesDetection', types], ['SignRecognitionFrontCamera.TrafficSignRecognitionFrontCamera', sign],
        ['Weather.RecognitionWeather', { statusWeatherCamera: 'CLEAR', rangeOfSightCamera: 'UNKNOWN' }],
    ];
}

module.exports = { frame };
