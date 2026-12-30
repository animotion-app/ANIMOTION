'use strict';
/**
 * Road View for the centre screen (Dec 30 2026, the owner, with a film of Tesla's Reality View: "is this something we can
 * create"). Our own view of the road from behind the car, drawn from what the car's own front camera reports
 * (live_scene.js: the vehicles by kind, place and heading, the lane lines, the signs, the traffic light), never from
 * invented traffic: no camera data, no cars.
 *
 *   - the sky (dusk, day, night) turning with the car, haze, verges and the road's surface going by at the real speed,
 *   - the lane lines along their real curves, the vehicles as pictures baked from our own 3D models (art/road-cars.json,
 *     art-src/road) picked by distance and angle (road_art.js),
 *   - a blue path ahead while BMW's steering assistance drives (cruise.js wheel green), paler with the cruise control only,
 *   - the speed, the limit, the set speed, the car ahead's distance and time gap, the music.
 *
 * draw(cv, d, o): as the other designs (city_screen.js), with o.scene (LiveScene), o.cruise (cruise.js), o.sky.
 */
require('./own_kit');
const Rec = require('./kit/record');
const Art = require('./road_art');

const SW = 1600, F = 1000, CX = 800, HC = 4.6, BACK = 16.87;      // the view: focal length px, the camera m up and m behind the car's nose
const OWN_L = 4.73, FAR = 170;
const isNum = (x) => typeof x === 'number' && isFinite(x);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const hash = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
const SKIES = {
    dusk: { haze: [214, 158, 134], road: [70, 66, 80], roadFar: [168, 134, 130], verge: [58, 64, 46], tuft: [92, 86, 56], line: [246, 240, 236] },
    day: { haze: [198, 214, 218], road: [98, 101, 106], roadFar: [170, 180, 186], verge: [84, 112, 62], tuft: [108, 134, 78], line: [255, 255, 255] },
    night: { haze: [34, 38, 58], road: [30, 32, 40], roadFar: [38, 42, 58], verge: [12, 17, 17], tuft: [20, 27, 25], line: [214, 222, 236] },
};
const BLUE = [38, 132, 255], PATH_ID = Art.ID;

const KINDS = { car: 'car', van: 'van', truck: 'truck', bike: 'bike', person: 'person', animal: null, other: null };

// ------------------------------------------------------------------------------------------ what moves smoothly between messages
const S = { odo: 0, last: 0, turn: 0, lines: [], cars: new Map(), c: [0, 0, 0, 0], assist: 0, acc: 0 };
const evalP = (p, x) => { const e = Math.min(x, p.len || 90); let y = p.a + e * (p.b + e * (p.c + e * p.d)); if (x > e) y += (x - e) * (p.b + e * (2 * p.c + 3 * e * p.d)) + (x - e) * (x - e) * p.c; return y; };
function step(scene, now, kmh) {
    const dt = clamp((now - (S.last || now)) / 1000, 0, 0.25); S.last = now;
    S.odo += kmh / 3.6 * dt;
    const k = 1 - Math.exp(-dt / 0.18);
    const seen = scene ? scene.lanesNow(now).filter((l) => l.along && l.p >= 0.4 && Math.abs(l.a) < 16) : [];
    S.lines.forEach((l) => { l.hit = false; });
    seen.forEach((n) => {
        let b = null; S.lines.forEach((l) => { const e = Math.abs(l.a - n.a); if (!l.hit && e < 1.2 && (!b || e < Math.abs(b.a - n.a))) b = l; });
        if (!b) { S.lines.push({ a: n.a, b: n.b, c: n.c, d: n.d, len: n.len, on: 0, hit: true }); return; }
        b.hit = true; ['a', 'b', 'c', 'd', 'len'].forEach((q) => { b[q] += (n[q] - b[q]) * k; });
    });
    S.lines.forEach((l) => { l.on = clamp(l.on + (l.hit ? dt / 0.3 : -dt / 0.6), 0, 1); });
    S.lines = S.lines.filter((l) => l.on > 0 || l.hit).sort((p, q) => q.a - p.a);
    // the middle of our lane: between the nearest line either side, else straight on
    let L = null, R = null;
    S.lines.forEach((l) => { if (l.a > 0.3 && (!L || l.a < L.a)) L = l; if (l.a < -0.3 && (!R || l.a > R.a)) R = l; });
    const mid = (q) => (L && R ? (L[q] + R[q]) / 2 : L ? L[q] - (q === 'a' ? 1.8 : 0) : R ? R[q] + (q === 'a' ? 1.8 : 0) : 0);
    ['a', 'b', 'c', 'd'].forEach((q, i) => { S.c[i] += (mid(q) - S.c[i]) * k; });
    S.turn += S.c[2] * 2 * kmh / 3.6 * dt;
    const objs = scene ? scene.objects(now) : [], ids = new Set();
    objs.forEach((o) => {
        ids.add(o.id); const t = S.cars.get(o.id);
        if (!t || t.kind !== o.kind && t.on < 0.1) { S.cars.set(o.id, Object.assign({}, o, { on: 0, sx: o.x, sy: o.y, syaw: o.yaw })); return; }
        const kx = 1 - Math.exp(-dt / 0.12); t.sx += (o.x - t.sx) * kx; t.sy += (o.y - t.sy) * kx; t.syaw += (o.yaw - t.syaw) * kx;
        t.lane = o.lane; t.kind = o.kind; t.oncoming = o.oncoming; t.on = clamp(t.on + dt / 0.35, 0, 1);
    });
    S.cars.forEach((t, id) => { if (!ids.has(id)) { t.on -= dt / 0.35; if (t.on <= 0) S.cars.delete(id); } });
    return { L, R, dt };
}

// ------------------------------------------------------------------------------------------ drawing
/** Triangles with a colour at each corner (the renderer blends between them): t = [[x, y, [r, g, b, a]] x3, ...] flat. */
function tris(cv, list) {
    const n = list.length / 3 | 0; if (!n) return;
    cv._grow(2 + n * 9); let i = cv.n; const f = cv.f, u = cv.u;
    u[i++] = Rec.OP.TRIS; u[i++] = n;
    for (let j = 0; j < n * 3; j++) { const p = list[j]; f[i++] = p[0]; f[i++] = p[1]; u[i++] = Rec.pack(p[2]); }
    cv.n = i;
}
const mixc = (a, b, t, al) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, al === undefined ? 255 : al];
function band(out, a0, a1, b0, b1) { out.push(a0, a1, b1, a0, b1, b0); }

function draw(cv, d, o) {
    const now = o.now || Date.now(), bottom = Math.max(520, o.bottom || 520), HZ = Math.round(bottom * 0.33);
    d = d || {};
    const kmh = isNum(d.speed) ? d.speed : 0, us = o.us !== false, cr = o.cruise || { on: false }, live = o.scene || null;
    const T = SKIES[o.sky] ? o.sky : 'dusk', K = SKIES[T];
    const { L, R, dt } = step(live, now, kmh);
    const center = { a: S.c[0], b: S.c[1], c: S.c[2], d: S.c[3], len: 90 };
    // looking a little into the bend
    const look = clamp(evalP(center, 45) / 62, -0.16, 0.16) * 0.55;
    const pr = (x, y, z) => { const q = Math.max(4, x + BACK); return [CX - F * (y / q - look), HZ + F * (HC - (z || 0)) / q, F / q]; };
    const fog = (x) => clamp(1 - Math.exp(-Math.max(0, x) / 75), 0, 1);
    cv.clip(0, 0, SW, bottom);

    // the sky, turning with the car
    const sk = Art.skyPic(T);
    if (sk) {
        const k = Math.max(1, (HZ + 2) / sk.h), w = sk.w * k, h = sk.h * k;
        let x = -(((-(S.turn * 0.6 + look) * F * 0.6 + 300) % w + w) % w);
        for (; x < SW; x += w) if (x + w > 0) cv.image(sk.id, x, HZ + 1 - h, w, h);
    } else cv.gradientRect(0, 0, SW, HZ + 1, [[0, '#34487a'], [1, '#faba82']]);

    // the ground: verges to the haze, then the road between its outer edges
    const near = -BACK + F * HC / (bottom - HZ + 30), xs = [];
    for (let x = near, w = 1.2; x < FAR; x += w, w *= 1.16) xs.push(x);
    xs.push(FAR);
    cv.gradientRect(0, HZ, SW, bottom - HZ, [[0, mixc(K.verge, K.haze, 0.58)], [0.05, mixc(K.verge, K.haze, 0.42)], [0.18, mixc(K.verge, K.haze, 0.2)], [0.45, mixc(K.verge, K.haze, 0.05)], [1, mixc(K.verge, [0, 0, 0], 0.18)]]);
    for (let i = 0; i < 170; i++) {
        // tufts on the verges, going by at the car's speed
        const span = 120, wx = ((i * 1.37 + hash(i) * 9 - S.odo) % span + span) % span + near, side = i % 2 ? 1 : -1, y = side * (Math.max(6, i % 2 ? S.eL || 6 : -(S.eR || -6)) + 2.4 + hash(i + 50) * hash(i + 90) * 34);
        const p = pr(wx, y + evalP(center, wx) - center.a, 0), r = (0.25 + hash(i + 9) * 0.75) * p[2], a = 150 * (1 - fog(wx)) * clamp((120 - wx) / 25, 0, 1);
        if (p[0] < -60 || p[0] > SW + 60 || a < 6) continue;
        cv.quad([[p[0] - r, p[1]], [p[0], p[1] - r * 0.13], [p[0] + r, p[1]], [p[0], p[1] + r * 0.13]], mixc(i % 3 ? K.tuft : [K.verge[0] * 0.6, K.verge[1] * 0.6, K.verge[2] * 0.6], K.haze, fog(wx) * 0.5, a));
    }
    // the road's edges: outside the last line seen, or a vehicle further out
    let eL = 2.6, eR = -2.6;
    S.lines.forEach((l) => { const y = l.a - center.a; eL = Math.max(eL, y * Math.min(1, l.on * 2)); eR = Math.min(eR, y * Math.min(1, l.on * 2)); });
    S.cars.forEach((t) => { if (t.sx > 90 || Math.abs(t.syaw) > 0.5) return; const y = t.sy - evalP(center, t.sx); if (Math.abs(y) < 12) { eL = Math.max(eL, y + 1.6); eR = Math.min(eR, y - 1.6); } });
    const ek = 1 - Math.exp(-(dt || 0.05) / 0.7);
    S.eL = S.eL === undefined ? eL : S.eL + (eL - S.eL) * ek; S.eR = S.eR === undefined ? eR : S.eR + (eR - S.eR) * ek;
    const rl = S.eL + 1.1, rr = S.eR - 1.1, t1 = [];
    const cross = xs.map((x) => { const c = evalP(center, x), g = fog(x), base = mixc(K.road, K.roadFar, g); return [[rl + 0.7, 0], [rl, 255], [(rl + rr) / 2, 255], [rr, 255], [rr - 0.7, 0]].map(([y, al], i) => { const p = pr(x, c + y, 0); return [p[0], p[1], [base[0] * (i === 2 ? 1.07 : 1), base[1] * (i === 2 ? 1.07 : 1), base[2] * (i === 2 ? 1.07 : 1), al]]; }); });
    for (let i = 1; i < cross.length; i++) for (let j = 1; j < 5; j++) band(t1, cross[i - 1][j - 1], cross[i - 1][j], cross[i][j - 1], cross[i][j]);
    tris(cv, t1);
    // the surface: joints across it and darker patches, so the speed shows
    const strip = (x0, x1, y0, y1, col, al) => { const n = Math.max(1, Math.ceil((x1 - x0) / 6)); for (let i = 0; i < n; i++) { const a = x0 + (x1 - x0) * i / n, b = x0 + (x1 - x0) * (i + 1) / n, ca = evalP(center, a), cb = evalP(center, b); const g = [pr(a, ca + y0), pr(a, ca + y1), pr(b, cb + y1), pr(b, cb + y0)]; cv.quad(g, [col[0], col[1], col[2], al]); } };
    for (let i = 0; i < 8; i++) { const w = 18, x = ((i * w - S.odo) % (8 * w) + 8 * w) % (8 * w) + near, a = 46 * (1 - fog(x)); if (x < 95) strip(x, x + 0.22, rr, rl, [0, 0, 0], a); }
    // two worn tracks in every lane, a touch darker, and small repairs
    const tk = [], lanes = Math.max(1, Math.round((S.eL - S.eR) / 3.6));
    for (let n = 0; n < lanes; n++) [-0.82, 0.82].forEach((o1) => {
        const y = S.eR + (n + 0.5) * (S.eL - S.eR) / lanes + o1;
        for (let i = 1; i < xs.length && xs[i] < 90; i++) {
            const g = (x) => { const c = evalP(center, x) + y, a = 30 * (1 - fog(x)), m = pr(x, c), e0 = pr(x, c + 0.42), e1 = pr(x, c - 0.42); return [[e0[0], e0[1], [0, 0, 0, 0]], [m[0], m[1], [0, 0, 0, a]], [e1[0], e1[1], [0, 0, 0, 0]]]; };
            const A = g(xs[i - 1]), B = g(xs[i]); band(tk, A[0], A[1], B[0], B[1]); band(tk, A[1], A[2], B[1], B[2]);
        }
    });
    tris(cv, tk);
    for (let i = 0; i < 12; i++) {
        const span = 132, x = ((i * 11 + hash(i) * 6 - S.odo) % span + span) % span + near, y = rr + 0.5 + (rl - rr - 1.6) * hash(i * 3.1), a = 20 * (1 - fog(x));
        if (x < 85) strip(x, x + 0.8 + hash(i + 3) * 2.4, y, y + 0.4 + hash(i + 7) * 0.7, [0, 0, 0], a);
    }

    // BMW driving: a blue path along our lane to the car ahead
    const goal = cr.wheel === 'green' ? 1 : 0, gacc = cr.look === 'active' ? 1 : 0, ka = 1 - Math.exp(-(dt || 0.05) / 0.25);
    S.assist += (goal - S.assist) * ka; S.acc += (gacc - S.acc) * ka;
    let lead = null;
    S.cars.forEach((t) => { if (t.lane === 'ego' && t.sx > 1 && !t.oncoming && t.on > 0.5 && KINDS[t.kind] !== null && (!lead || t.sx < lead.sx)) lead = t; });
    if (S.acc > 0.02 || S.assist > 0.02) {
        const end = lead ? Math.max(6, lead.sx - 1) : 85, hwd = 0.62 + 0.42 * S.assist, al = 90 * S.acc + 130 * S.assist, tr = [], ln = [];
        for (let i = 0; i <= 22; i++) {
            const x = -0.6 + (end + 0.6) * Math.pow(i / 22, 1.5), y = evalP(center, x) - center.a * Math.max(0, 1 - x / 14), fade = clamp(1 - (x / end) * 0.55, 0, 1) * clamp((85 - x) / 25, 0, 1);
            const c = mixc(BLUE, [120, 200, 255], x / end * 0.5, al * fade);
            tr.push([pr(x, y + hwd), pr(x, y - hwd), c, [150, 214, 255, al * fade], [150, 214, 255, 0]]); ln.push([pr(x, y + hwd + 0.10), pr(x, y - hwd - 0.10)]);
        }
        const q = [];
        for (let i = 1; i < tr.length; i++) {
            const a = tr[i - 1], b = tr[i];
            band(q, [a[0][0], a[0][1], a[2]], [a[1][0], a[1][1], a[2]], [b[0][0], b[0][1], b[2]], [b[1][0], b[1][1], b[2]]);
            [0, 1].forEach((s) => band(q, [a[s][0], a[s][1], a[3]], [ln[i - 1][s][0], ln[i - 1][s][1], a[3]], [b[s][0], b[s][1], b[3]], [ln[i][s][0], ln[i][s][1], b[3]]));
        }
        tris(cv, q);
    }

    // the lane lines the camera sees: the outer ones whole, those between lanes dashed (2 m every 9)
    S.lines.forEach((l, i) => {
        const outer = i === 0 || i === S.lines.length - 1, wd = outer ? 0.10 : 0.075, end = Math.min(l.len + 25, 130), q = [];
        const seg = (a, b) => { const n = Math.max(1, Math.ceil((b - a) / (a < 20 ? 3 : 9))); for (let j = 0; j < n; j++) { const x0 = a + (b - a) * j / n, x1 = a + (b - a) * (j + 1) / n, y0 = evalP(l, x0), y1 = evalP(l, x1);
            const A = (x) => 235 * l.on * clamp((end - x) / 30, 0, 1) * (1 - fog(x) * 0.55); const c0 = mixc(K.line, K.haze, fog(x0) * 0.5, A(x0)), c1 = mixc(K.line, K.haze, fog(x1) * 0.5, A(x1));
            const w0 = Math.max(wd, 0.7 / pr(x0, 0)[2]), w1 = Math.max(wd, 0.7 / pr(x1, 0)[2]), p = [pr(x0, y0 + w0), pr(x0, y0 - w0), pr(x1, y1 + w1), pr(x1, y1 - w1)];
            band(q, [p[0][0], p[0][1], c0], [p[1][0], p[1][1], c0], [p[2][0], p[2][1], c1], [p[3][0], p[3][1], c1]); } };
        if (outer) seg(near, end); else for (let x = near - ((S.odo + near) % 9 + 9) % 9; x < end; x += 9) if (x + 2.4 > near) seg(Math.max(near, x), x + 2.4);
        tris(cv, q);
    });

    // signs, vehicles: the farthest first
    const things = [];
    if (live) live.signsNow(now).forEach((s) => { if (s.x > 3 && s.x < 110) things.push({ x: s.x, sign: s }); });
    if (Art.ready()) S.cars.forEach((t) => { if (t.sx > -13 && t.sx < 130 && KINDS[t.kind]) things.push({ x: t.sx, car: t }); });
    things.push({ x: -OWN_L, own: true });
    things.sort((a, b) => b.x - a.x);
    const veh = (k, x, y, yaw, on) => {
        const p = pr(x, y, 0), q = x + BACK, g = clamp(on, 0, 1) * clamp((125 - x) / 30, 0, 1); if (q < 5) return;
        if (g < 1) cv.alpha(g);
        Art.vehicle(cv, k, Math.atan2(y, q) - yaw, q, p[0], p[1], p[2]);
        if (g < 1) cv.alpha(1);
    };
    const HALF = { car: 2.3, van: 2.7, truck: 4.6, bike: 1.1, person: 0 };
    things.forEach((t) => {
        if (t.sign) { sign(cv, t.sign, pr, K); return; }
        if (t.own) { veh('own', -OWN_L / 2, 0, clamp(evalP(center, 18) / 18, -0.1, 0.1), 1); return; }
        const c = t.car, k = KINDS[c.kind]; veh(k, c.sx + HALF[k], c.sy, c.syaw + (c.oncoming && Math.abs(c.syaw) < 1.2 ? Math.PI : 0), c.on * fogA(c.sx));
    });
    // the car ahead's distance, over it
    const fnt = (s, x, y, z, c, al, b) => cv.text(s, x, y, z, c, { align: al || 'left', font: b === false ? 'label' : 'bold', literal: true });
    if (lead && lead.sx < 90) { const p = pr(lead.sx, lead.sy, (lead.kind === 'truck' ? 4.1 : 1.8)); gap(cv, lead.sx, kmh, us, p[0], p[1], fnt); }

    const { PILL, sx, sy } = readings(cv, o, { bottom, now, us, kmh, cr, live, fnt });
    cv.noclip();
    if (o.place) cv.fillRect(0, 0, 12, bottom, '#000000');
    return { styleBtn: [-100, -100, 1], unitsBtn: [sx + 70, sy - 30, 80], designBtn: PILL, startBtn: PILL };
}
/** The car ahead's distance and time, over it. */
function gap(cv, m, kmh, us, x, y, fnt) {
    const g = kmh > 10 ? m / (kmh / 3.6) : null, txt = (us ? Math.round(m * 1.0936) + ' yd' : Math.round(m) + ' m') + (g !== null ? '  ' + g.toFixed(1) + ' s' : ''), w = cv.textWidth(txt, 17, { font: 'bold', literal: true }) + 24;
    cv.roundRect(x - w / 2, y - 32, w, 26, 13, '#0b0f18c0');
    fnt(txt, x, y - 13, 17, g !== null && g < 1 ? '#ff8a7a' : g !== null && g < 1.6 ? '#ffd08a' : '#ffffff', 'center');
}
/** The speed, the limit, cruise control, the music and the traffic light over the road. */
function readings(cv, o, g) {
    const { bottom, now, us, kmh, cr, live, fnt } = g;
    // ---- the readings
    // darker to either side, in strips (the software picture has one colour a triangle)
    const shade = [], strip = (x0, x1, al) => { const n = cv.place ? 1 : 10; for (let i = 0; i < n; i++) { const a = x0 + (x1 - x0) * i / n, b = x0 + (x1 - x0) * (i + 1) / n, p = [6, 9, 18, al * (1 - i / n)], q = [6, 9, 18, al * (1 - (i + 1) / n)]; band(shade, [a, 0, p], [b, 0, q], [a, bottom, p], [b, bottom, q]); } };
    strip(0, 430, 185); strip(SW, SW - 400, 120);
    tris(cv, shade);
    const spd = String(Math.round(us ? kmh * 0.621371 : kmh)), sx = 46, sy = 152;
    const sw = fnt(spd, sx, sy, 96, '#ffffff');
    fnt(us ? 'mph' : 'km/h', sx + sw + 12, sy, 24, '#ffffffb0');
    let lx = sx + 38;
    if (isNum(cr.limit)) { cv.circle(lx, sy + 58, 34, '#ffffff'); cv.arc(lx, sy + 58, 26, 33, 0, 360, '#e0202c'); fnt(String(cr.limit), lx, sy + 68, cr.limit > 99 ? 24 : 29, '#101014', 'center'); lx += 56; } else lx = sx;
    if (cr.on && cr.look !== 'off') {
        const cc = cr.look === 'active' ? '#4aa3ff' : '#ffffff90';
        fnt(isNum(cr.set) ? String(cr.set) : '--', lx, sy + 78, 40, cc); fnt(cr.wheel === 'green' ? 'ASSIST' : 'CRUISE', lx, sy + 40, 16, cc);
        for (let i = 0; i < 4; i++) cv.roundRect(lx + 74, sy + 72 - i * 11, 26 + i * 4, 7, 3.5, i < (cr.bars || 0) ? cc : '#ffffff30');
    }
    if (o.media) music(cv, o, bottom, now, fnt);
    // the traffic light the camera follows
    if (o.light) { const lx2 = SW - 86, ly = 92, col = { red: [1, 0, 0], redamber: [1, 1, 0], amber: [0, 1, 0], green: [0, 0, 1] }[o.light] || [0, 0, 0]; cv.roundRect(lx2, ly, 48, 126, 18, '#0b0f18d8'); ['#ff4b3e', '#ffb53a', '#3ce27a'].forEach((c, i) => cv.circle(lx2 + 24, ly + 25 + i * 38, 15, col[i] ? c : '#ffffff1c')); }
    // what is still missing, else the street's name
    const say = !live || !live.at.objects || now - live.at.objects > 4000 ? 'Waiting for the front camera' : o.note || g.name;
    if (say) { const s = fit(cv, say, 18, 420, 'bold'), w = cv.textWidth(s, 18, { font: 'bold', literal: true }) + 40; cv.roundRect(CX - w / 2, 20, w, 34, 17, '#0b0f18b8'); fnt(s, CX, 43, 18, '#ffffffd0', 'center'); }
    const PILL = [SW - 430, 20, 104, 26];
    cv.roundRect(PILL[0], PILL[1], PILL[2], PILL[3], 13, '#0b0f1890'); fnt('DESIGN', PILL[0] + 52, PILL[1] + 19, 15, '#ffffff', 'center');
    return { PILL, sx, sy };
}
/**
 * The music, bottom left: the album cover the card's full height with the song's progress along its foot, the title and artist
 * beside it, under them the buttons (o.controls: only where the car takes them; else the time played and the length).
 * o.cover: { key, w, h, data (RGBA) } of this song, else a tile of its own colour with a note.
 */
let coverKey = null;
function music(cv, o, bottom, now, fnt) {
    const mi = o.media, x = 36, h = 126, y = bottom - h - 26, w = 470, tx = x + h + 20, tw = w - h - 40, c = o.cover, id = PATH_ID + 3;
    cv.roundRect(x - 1, y - 1, w + 2, h + 2, 15, '#ffffff14'); cv.roundRect(x, y, w, h, 14, '#12151ce8');
    if (c && c.data) {
        if (coverKey !== c.key) { coverKey = c.key; Rec.setImage(id, c.w, c.h, c.data); }
        cv.image(id, x, y, h, h);
    } else {
        let n = 7; for (const ch of mi.title + (mi.artist || '')) n = (n * 31 + ch.charCodeAt(0)) % 997;
        const a = [[38, 132, 255], [232, 84, 98], [120, 88, 232], [30, 168, 140], [236, 146, 44]][n % 5];
        cv.gradientRect(x, y, h, h, [[0, a.concat(255)], [1, [a[0] * 0.35, a[1] * 0.35, a[2] * 0.35, 255]]]);
        const nx = x + h / 2, ny = y + h / 2; cv.circle(nx - 14, ny + 20, 11, '#ffffff'); cv.circle(nx + 18, ny + 14, 11, '#ffffff');
        cv.fillRect(nx - 8, ny - 26, 5, 46, '#ffffff'); cv.fillRect(nx + 24, ny - 32, 5, 46, '#ffffff'); cv.quad([[nx - 8, ny - 26], [nx + 29, ny - 32], [nx + 29, ny - 21], [nx - 8, ny - 15]], '#ffffff');
    }
    // the progress along the cover's foot and on to the card's end
    cv.fillRect(x, y + h - 5, h, 5, '#00000070');
    if (isNum(mi.frac)) { const e = h * clamp(mi.frac, 0, 1); cv.fillRect(x, y + h - 5, e, 5, '#ffffff'); cv.circle(x + e, y + h - 2.5, 5, '#ffffff'); }
    fnt(fit(cv, mi.title, 25, tw - 34, 'bold'), tx, y + 36, 25, '#ffffff');
    cv.text(fit(cv, mi.artist || '', 20, tw, 'label'), tx, y + 62, 20, '#ffffffa8', { font: 'label', literal: true });
    for (let i = 0; i < 4; i++) { const lv = mi.playing ? 0.3 + 0.7 * Math.abs(Math.sin(now / 1000 * (2.4 + i * 0.6) + i * 1.7)) : 0.2; cv.roundRect(x + w - 40 + i * 6.5, y + 36 - 18 * lv, 4, 18 * lv, 2, '#4aa3ff'); }
    cv.fillRect(tx, y + 76, tw + 4, 1, '#ffffff1c');
    const by = y + 101, W = '#ffffff', tri = (a, b, d) => cv.quad([a, b, d, d], W), mm = (q) => Math.floor(q / 60) + ':' + String(Math.floor(q % 60)).padStart(2, '0');
    if (o.controls) {
        const skip = (q, f) => { tri([q - 9 * f, by - 10], [q + 6 * f, by], [q - 9 * f, by + 10]); cv.roundRect(q + (f > 0 ? 7 : -11), by - 10, 4, 20, 1.5, W); };
        skip(tx + 16, -1);
        if (mi.playing) { cv.roundRect(tx + 72, by - 12, 7, 24, 2, W); cv.roundRect(tx + 85, by - 12, 7, 24, 2, W); } else tri([tx + 72, by - 13], [tx + 94, by], [tx + 72, by + 13]);
        skip(tx + 148, 1);
        if (mi.total) fnt(mm(mi.elapsed) + ' / ' + mm(mi.total), x + w - 18, by + 6, 16, '#ffffff90', 'right', false);
    } else if (mi.total) { fnt(mm(mi.elapsed), tx, by + 6, 17, '#ffffffc0', 'left', false); fnt(mm(mi.total), x + w - 18, by + 6, 17, '#ffffff80', 'right', false); }
}
/** The middle of our lane x m ahead, metres left of the car, as the camera's lines have it. */
const middle = (x) => evalP({ a: S.c[0], b: S.c[1], c: S.c[2], d: S.c[3], len: 90 }, x);
const fogA = (x) => clamp(1.12 - x / 260, 0.6, 1);
function sign(cv, s, pr, K) {
    const b = pr(s.x, s.y, 0), t = pr(s.x, s.y, 2.5), r = 0.36 * b[2], a = Math.round(255 * clamp((110 - s.x) / 30, 0, 1));
    if (r < 2) return;
    cv.line(b[0], b[1], t[0], t[1] + r * 0.6, Math.max(1.2, 0.07 * b[2]), [120, 122, 130, a]);
    const h = a.toString(16).padStart(2, '0');
    if (s.form === 'TRIANGLE') { cv.quad([[t[0], t[1] - r * 1.2], [t[0] + r * 1.15, t[1] + r * 0.8], [t[0] - r * 1.15, t[1] + r * 0.8], [t[0] - r * 1.15, t[1] + r * 0.8]], '#e0202c' + h); cv.quad([[t[0], t[1] - r * 0.7], [t[0] + r * 0.72, t[1] + r * 0.55], [t[0] - r * 0.72, t[1] + r * 0.55], [t[0] - r * 0.72, t[1] + r * 0.55]], '#ffffff' + h); return; }
    cv.circle(t[0], t[1], r, '#e0202c' + h); cv.circle(t[0], t[1], r * 0.76, '#ffffff' + h);
    if (/SPEED/.test(s.type || '') && s.value && r > 6) cv.text(String(s.value), t[0], t[1] + r * 0.34, r * 0.95, '#101014' + h, { align: 'center', font: 'bold', literal: true });
}
function fit(cv, s, size, maxW, fn) {
    s = String(s || '');
    if (cv.textWidth(s, size, { font: fn, literal: true }) <= maxW) return s;
    while (s.length > 1 && cv.textWidth(s + '...', size, { font: fn, literal: true }) > maxW) s = s.slice(0, -1);
    return s.replace(/\s+$/, '') + '...';
}

module.exports = { draw, readings, gap, step, middle, S, SW };
