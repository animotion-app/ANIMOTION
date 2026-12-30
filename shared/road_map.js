'use strict';
/**
 * Road View's real surroundings (Dec 30 2026, the owner: "it doesn't have to be exactly real as long as everything in irl is
 * visible the design can be cartoony"): the streets, pavements, grass, buildings, walls, trees, traffic lights, bus stops and
 * crossings of the place itself (road_net.js, from OpenStreetMap), drawn as clean cartoon shapes from behind the car. Only what the map has.
 *
 *   world(cv, W, cam, o)   W: RoadNet's world in metres; cam: { x, y, h (rad), up, F, cx, hz, bottom, sky }
 *                          o.cars: [{ x, y, h, kind, on }], o.own: { x, y, h }, o.path: [[x, y], ...], o.pathA (0..1), o.light (the
 *                          colour the camera sees, for the lights ahead), o.vehicle(cv, kind, rel, q, X, Y, px)
 *
 * No depth buffer in the renderer: the ground first, then walls (in pieces), posts and vehicles, the farthest first; what stands
 * wholly behind a nearer wall is left out. Written for the head unit's slow JavaScript: straight into the recording, no lists.
 */
const Rec = require('./kit/record');
const hyp = (a, b) => Math.sqrt(a * a + b * b);        // (Math.hypot makes garbage each call)
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const LOOK = {
    day: { ground: [196, 200, 190], grass: [124, 186, 96], wood: [96, 158, 82], water: [112, 172, 214], park: [142, 146, 152], pave: [214, 210, 202], cycle: [184, 168, 150], road: [84, 90, 100], drive: [96, 102, 112], kerb: [232, 230, 224], line: [255, 255, 255], haze: [206, 224, 234], light: 1, win: [120, 168, 204], tree: [[88, 164, 84], [66, 138, 72]], trunk: [122, 88, 62], hedge: [86, 142, 74], wall: [198, 176, 152], fence: [176, 152, 124], rail: [206, 210, 214] },
    dusk: { ground: [132, 116, 124], grass: [96, 120, 82], wood: [80, 102, 72], water: [150, 126, 146], park: [96, 90, 104], pave: [156, 138, 142], cycle: [134, 110, 105], road: [62, 58, 76], drive: [70, 66, 84], kerb: [182, 160, 158], line: [250, 240, 232], haze: [232, 172, 140], light: 0.82, win: [255, 212, 140], tree: [[92, 118, 80], [70, 92, 70]], trunk: [92, 68, 58], hedge: [78, 98, 68], wall: [150, 124, 114], fence: [132, 106, 96], rail: [170, 158, 164] },
    night: { ground: [30, 34, 48], grass: [26, 48, 40], wood: [20, 40, 36], water: [24, 40, 70], park: [34, 38, 52], pave: [48, 52, 68], cycle: [44, 44, 56], road: [24, 27, 38], drive: [27, 30, 42], kerb: [74, 80, 98], line: [196, 206, 226], haze: [32, 38, 62], light: 0.36, win: [255, 206, 122], tree: [[30, 58, 48], [22, 44, 40]], trunk: [40, 36, 40], hedge: [24, 48, 40], wall: [58, 56, 68], fence: [50, 48, 60], rail: [86, 92, 110] },
};
const WALLS = [[232, 178, 140], [214, 138, 112], [240, 212, 168], [186, 202, 214], [222, 196, 200], [204, 160, 126], [196, 206, 184], [230, 224, 214]];
const LAMP = { red: [0], redamber: [0, 1], amber: [1], green: [2] };
const LAMPC = [[255, 70, 58], [255, 176, 48], [60, 226, 122]];
const NEAR = 2.2, FAR = 200, FOGN = 32, COLS = 100, COLW = 16, BLOCK = 1500;

// ---- the recording being written: triangles straight into its words
let V = null, U = null, P = null, I = 0, HEAD = -1, CNT = 0;
function open() { HEAD = V.n; V._grow(2 + BLOCK * 9); U = V.u; P = V.f; U[HEAD] = Rec.OP.TRIS; I = HEAD + 2; CNT = 0; }
function close() { if (HEAD < 0) return; if (CNT) { U[HEAD + 1] = CNT; V.n = I; } HEAD = -1; }
function tri(x0, y0, c0, x1, y1, c1, x2, y2, c2) {
    if (HEAD < 0) open(); else if (CNT >= BLOCK) { close(); open(); }
    P[I] = x0; P[I + 1] = y0; U[I + 2] = c0; P[I + 3] = x1; P[I + 4] = y1; U[I + 5] = c1; P[I + 6] = x2; P[I + 7] = y2; U[I + 8] = c2; I += 9; CNT++;
}

// ---- the camera, and the colours in the haze, a table each
let CX = 0, HZ = 0, F = 1000, UP = 4.6, C = 1, S = 0, OX = 0, OY = 0, K = null, KN = '', TAB = new Map(), WT = [];
const fogI = (q) => { const t = (q - 45) / (FAR - 45); return t <= 0 ? 0 : t >= 1 ? FOGN : (t * FOGN) | 0; };
function table(c, l) {
    const t = new Uint32Array(FOGN + 1), h = K.haze, m = l === undefined ? 1 : l;
    for (let i = 0; i <= FOGN; i++) { const g = i / FOGN * 0.86; t[i] = Rec.pack([Math.min(255, c[0] * m) * (1 - g) + h[0] * g, Math.min(255, c[1] * m) * (1 - g) + h[1] * g, Math.min(255, c[2] * m) * (1 - g) + h[2] * g, 255]); }
    return t;
}
const tab = (name, l) => { const k = l === undefined ? name : name + l; let t = TAB.get(k); if (!t) { t = table(K[name], l); TAB.set(k, t); } return t; };
const own = (key, c) => { let t = TAB.get(key); if (!t) { t = table(c); TAB.set(key, t); } return t; };
/** A building's colour n at light step l (0..31, 1/20 each). */
const wallT = (n, l) => { const i = n * 32 + l; return WT[i] || (WT[i] = table(WALLS[n], l / 20)); };
const winT = (l) => { const i = 512 + l; return WT[i] || (WT[i] = table(K.win, l / 20)); };

/** A flat four- or three-cornered piece on the ground, q ahead and s left each; cut at the near plane. */
const cq = new Float64Array(16), cs = new Float64Array(16);
function flat(n, T) {
    // corners in fq, fs
    let m = 0, all = true;
    for (let i = 0; i < n; i++) if (fq[i] < NEAR) { all = false; break; }
    let q = fq, s = fs; m = n;
    if (!all) {
        m = 0;
        for (let i = 0; i < n; i++) {
            const j = i + 1 === n ? 0 : i + 1, a = fq[i] >= NEAR, b = fq[j] >= NEAR;
            if (a) { cq[m] = fq[i]; cs[m++] = fs[i]; }
            if (a !== b) { const t = (NEAR - fq[i]) / (fq[j] - fq[i]); cq[m] = NEAR; cs[m++] = fs[i] + (fs[j] - fs[i]) * t; }
        }
        if (m < 3) return;
        q = cq; s = cs;
    }
    const k0 = F / q[0], x0 = CX - s[0] * k0, y0 = HZ + UP * k0, c0 = T[fogI(q[0])];
    let k1 = F / q[1], x1 = CX - s[1] * k1, y1 = HZ + UP * k1, c1 = T[fogI(q[1])];
    for (let i = 2; i < m; i++) {
        const k2 = F / q[i], x2 = CX - s[i] * k2, y2 = HZ + UP * k2, c2 = T[fogI(q[i])];
        if (!((x0 < 0 && x1 < 0 && x2 < 0) || (x0 > 1600 && x1 > 1600 && x2 > 1600))) tri(x0, y0, c0, x1, y1, c1, x2, y2, c2);
        x1 = x2; y1 = y2; c1 = c2;
    }
}
const fq = new Float64Array(16), fs = new Float64Array(16);

/** Once a road: its points close enough together for the haze, and at each the way across it (so its band has whole corners). */
function ready(r) {
    const p = [], ids = [];
    r.p.forEach((a, i) => {
        if (i) { const b = r.p[i - 1], L = hyp(a[0] - b[0], a[1] - b[1]); if (L < 0.05) return; const n = Math.min(40, Math.ceil(L / (r.n ? 24 : 40))); for (let j = 1; j < n; j++) { p.push([b[0] + (a[0] - b[0]) * j / n, b[1] + (a[1] - b[1]) * j / n]); ids.push(i - 1); } }
        p.push(a); ids.push(i);
    });
    const n = p.length, a8 = new Float64Array(n * 8), v = (i) => a8.subarray(i * n, i * n + n), g = { n, x: v(0), y: v(1), mx: v(2), my: v(3), q: v(4), s: v(5), mq: v(6), ms: v(7), at: -1 };
    for (let i = 0; i < n; i++) {
        g.x[i] = p[i][0]; g.y[i] = p[i][1];
        const a = p[Math.max(0, i - 1)], b = p[i], c = p[Math.min(n - 1, i + 1)];
        let ax = b[0] - a[0], ay = b[1] - a[1], bx = c[0] - b[0], by = c[1] - b[1]; const la = hyp(ax, ay), lb = hyp(bx, by);
        if (la > 0) { ax /= la; ay /= la; } if (lb > 0) { bx /= lb; by /= lb; }
        if (!la) { ax = bx; ay = by; } if (!lb) { bx = ax; by = ay; }
        let tx = ax + bx, ty = ay + by; const lt = hyp(tx, ty);
        if (lt < 0.2) { tx = ax; ty = ay; } else { tx /= lt; ty /= lt; }
        const k = Math.min(1.7, 1 / Math.max(0.3, tx * ax + ty * ay));
        g.mx[i] = -ty * k; g.my[i] = tx * k;
    }
    return (r.g = g);
}
let STAMP = 0;
/** The road's points to the camera, once a frame. */
function eyes(r) {
    const g = r.g || ready(r); if (g.at === STAMP) return g; g.at = STAMP;
    for (let i = 0; i < g.n; i++) { const dx = g.x[i] - OX, dy = g.y[i] - OY; g.q[i] = dx * C + dy * S; g.s[i] = -dx * S + dy * C; g.mq[i] = g.mx[i] * C + g.my[i] * S; g.ms[i] = -g.mx[i] * S + g.my[i] * C; }
    return g;
}
function band(g, h, T, far, off) {
    const o = off || 0;
    for (let i = 1; i < g.n; i++) {
        const a = g.q[i - 1], b = g.q[i];
        if ((a > far && b > far) || (a < NEAR - h - 2 && b < NEAR - h - 2)) continue;
        fq[0] = a + g.mq[i - 1] * (o + h); fs[0] = g.s[i - 1] + g.ms[i - 1] * (o + h); fq[1] = a + g.mq[i - 1] * (o - h); fs[1] = g.s[i - 1] + g.ms[i - 1] * (o - h);
        fq[2] = b + g.mq[i] * (o - h); fs[2] = g.s[i] + g.ms[i] * (o - h); fq[3] = b + g.mq[i] * (o + h); fs[3] = g.s[i] + g.ms[i] * (o + h);
        flat(4, T);
    }
}
/** A round end where a road stops or meets another. */
function ends(g, h, T, far) {
    for (let e = 0; e < 2; e++) {
        const i = e ? g.n - 1 : 0, q = g.q[i], s = g.s[i]; if (q < -h || q > far || Math.abs(s) > q * 0.85 + h + 6) continue;
        for (let k = 0; k < 8; k++) { fq[k] = q + h * COS8[k]; fs[k] = s + h * SIN8[k]; }
        flat(8, T);
    }
}
const COS8 = [], SIN8 = []; for (let k = 0; k < 8; k++) { COS8.push(Math.cos(k * Math.PI / 4)); SIN8.push(Math.sin(k * Math.PI / 4)); }
/** Dashes along a road, off m left of its middle. */
function dashes(g, off, on, gap, wd, T, far) {
    let s0 = 0;
    for (let i = 1; i < g.n; i++) {
        const a = g.q[i - 1], b = g.q[i], dq = b - a, ds = g.s[i] - g.s[i - 1], L = hyp(dq, ds), per = on + gap;
        if ((a > far && b > far) || (a < NEAR && b < NEAR) || L < 0.05) { s0 = (s0 + L) % per; continue; }
        const uq = dq / L, us = ds / L, nq = -us, ns = uq;
        for (let d = -s0; d < L; d += per) {
            const x0 = Math.max(0, d), x1 = Math.min(L, d + on); if (x1 <= x0) continue;
            const q0 = a + uq * x0 + nq * off, q1 = a + uq * x1 + nq * off; if (Math.min(q0, q1) > far || Math.max(q0, q1) < NEAR) continue;
            const z0 = g.s[i - 1] + us * x0 + ns * off, z1 = g.s[i - 1] + us * x1 + ns * off;
            fq[0] = q0 + nq * wd; fs[0] = z0 + ns * wd; fq[1] = q0 - nq * wd; fs[1] = z0 - ns * wd; fq[2] = q1 - nq * wd; fs[2] = z1 - ns * wd; fq[3] = q1 + nq * wd; fs[3] = z1 + ns * wd;
            flat(4, T);
        }
        s0 = (s0 + L) % per;
    }
}

const inView = (o, m, far) => { const dx = o.cx - OX, dy = o.cy - OY, q = dx * C + dy * S, s = -dx * S + dy * C, r = o.rad + m; return q > -r && q - r < far && Math.abs(s) < Math.max(0, q) * 0.8 + r * 1.3; };

// ---- what stands up, kept from frame to frame
const pool = []; let PN = 0;
function thing(d, t) { let o = pool[PN]; if (!o) o = pool[PN] = { d: 0, t: 0, w: null, L: 0, l: 0, n: 0, aq: 0, as: 0, bq: 0, bs: 0, hid: false }; PN++; o.d = d; o.t = t; o.hid = false; return o; }
const cover = new Float64Array(COLS);

function world(cv, W, cam, o) {
    V = cv; STAMP++; CX = cam.cx; HZ = cam.hz; F = cam.F; UP = cam.up; C = Math.cos(cam.h); S = Math.sin(cam.h); OX = cam.x; OY = cam.y;
    const sky = LOOK[cam.sky] ? cam.sky : 'day'; if (sky !== KN) { KN = sky; K = LOOK[sky]; TAB = new Map(); WT = []; }
    const bottom = cam.bottom, T = { pave: tab('pave'), kerb: tab('kerb'), road: tab('road'), drive: tab('drive'), line: tab('line') };

    // ---- the ground
    const G0 = tab('ground');
    for (let k = 0, y0 = HZ + 1; k < 10; k++) {
        const y1 = Math.min(bottom, HZ + 1 + (bottom - HZ) * Math.pow((k + 1) / 10, 1.8)), c0 = G0[fogI(F * UP / Math.max(1, y0 - HZ))], c1 = G0[fogI(F * UP / (y1 - HZ))];
        tri(0, y0, c0, 1600, y0, c0, 0, y1, c1); tri(1600, y0, c0, 1600, y1, c1, 0, y1, c1); y0 = y1;
    }
    for (let _1 = 0; _1 < W.areas.length; _1++) { const a = W.areas[_1]; 
        if (!inView(a, 0, FAR)) continue;
        const p = a.p, t = a.t, n = p.length, e = a.e || (a.e = new Float64Array(n * 2)), Q = tab(a.k);
        for (let i = 0; i < n; i++) { const dx = p[i][0] - OX, dy = p[i][1] - OY; e[i * 2] = dx * C + dy * S; e[i * 2 + 1] = -dx * S + dy * C; }
        for (let i = 0; i < t.length; i += 3) { for (let k = 0; k < 3; k++) { fq[k] = e[t[i + k] * 2]; fs[k] = e[t[i + k] * 2 + 1]; } if (fq[0] < NEAR && fq[1] < NEAR && fq[2] < NEAR) continue; flat(3, Q); }
    }
    const rs = [];
    for (let _7 = 0; _7 < W.roads.length; _7++) { const r = W.roads[_7]; if (inView(r, 10, r.n && r.k !== 's' ? FAR : 120)) { eyes(r); rs.push(r); } }
    for (let _8 = 0; _8 < rs.length; _8++) { const r = rs[_8]; if (!r.n) band(r.g, r.w / 2, r.k === 'c' ? tab('cycle') : T.pave, 90); }
    const big = (r) => r.n && r.k !== 's';
    for (let _9 = 0; _9 < rs.length; _9++) { const r = rs[_9]; if (big(r) && r.k !== 'm') { band(r.g, r.w / 2 + 2.4, T.pave, 130); ends(r.g, r.w / 2 + 2.4, T.pave, 80); } }
    for (let _10 = 0; _10 < rs.length; _10++) { const r = rs[_10]; if (r.n) { const h = r.w / 2 + 0.28, q = r.k === 's' ? T.drive : T.kerb; band(r.g, h, q, r.k === 's' ? 110 : 90); if (big(r)) ends(r.g, h, q, 80); } }
    for (let _11 = 0; _11 < rs.length; _11++) { const r = rs[_11]; if (big(r)) { band(r.g, r.w / 2, T.road, FAR); ends(r.g, r.w / 2, T.road, 130); } }
    for (let _2 = 0; _2 < rs.length; _2++) { const r = rs[_2]; 
        if (!big(r)) continue;
        if (r.o) { for (let i = 1; i < r.n; i++) dashes(r.g, -r.w / 2 + r.w * i / r.n, 2, r.k === 'm' ? 7 : 4, 0.075, T.line, 80); if (r.k === 'm') { band(r.g, 0.09, T.line, 110, r.w / 2 - 0.4); band(r.g, 0.09, T.line, 110, 0.4 - r.w / 2); } } else if (r.n > 1) dashes(r.g, 0, 2, 4, 0.075, T.line, 80);
    }
    for (let _3 = 0; _3 < W.posts.length; _3++) { const q = W.posts[_3]; 
        if (q.k !== 'cross') continue;
        const dx = q.p[0] - OX, dy = q.p[1] - OY, e = dx * C + dy * S, z = -dx * S + dy * C; if (e < -3 || e > 80 || Math.abs(z) > e * 0.85 + 8) continue;
        const dq = (q.d[0] * C + q.d[1] * S), ds = (-q.d[0] * S + q.d[1] * C);
        for (let s = -q.w / 2 + 0.5; s < q.w / 2 - 0.2; s += 1.1) {
            const mq = e - ds * s, ms = z + dq * s; for (let k = 0; k < 4; k++) { const u = k === 0 || k === 3 ? -1.3 : 1.3, v = k < 2 ? -0.27 : 0.27; fq[k] = mq + dq * u - ds * v; fs[k] = ms + ds * u + dq * v; }
            flat(4, T.line);
        }
    }
    // BMW driving: the way ahead, blue
    if (o.path && o.path.length > 1) {
        const n = o.path.length, A = clamp(o.pathA === undefined ? 1 : o.pathA, 0, 1); let lx = 0, ly = 0, rx = 0, ry = 0, lc = 0, has = false;
        for (let i = 0; i < n; i++) {
            const p = o.path[i], a = o.path[i ? i - 1 : 0], b = o.path[i < n - 1 ? i + 1 : i], l = hyp(b[0] - a[0], b[1] - a[1]) || 1, wx = -(b[1] - a[1]) / l * 0.95, wy = (b[0] - a[0]) / l * 0.95, dx = p[0] - OX, dy = p[1] - OY;
            const q = dx * C + dy * S, s = -dx * S + dy * C, mq = wx * C + wy * S, ms = -wx * S + wy * C; if (q - Math.abs(mq) < NEAR) { has = false; continue; }
            const kl = F / (q + mq), kr = F / (q - mq), ax = CX - (s + ms) * kl, ay = HZ + UP * kl, bx = CX - (s - ms) * kr, by = HZ + UP * kr, c = Rec.pack([38 + 60 * i / n, 132 + 50 * i / n, 255, 220 * A * clamp((n - 1 - i) / (n * 0.45), 0, 1)]);
            if (has) { tri(lx, ly, lc, rx, ry, lc, ax, ay, c); tri(rx, ry, lc, bx, by, c, ax, ay, c); }
            lx = ax; ly = ay; rx = bx; ry = by; lc = c; has = true;
        }
    }

    // ---- what stands up
    PN = 0;
    const sun = 2.4, sc = Math.cos(sun), ss = Math.sin(sun);
    for (let _4 = 0; _4 < W.walls.length; _4++) { const b = W.walls[_4]; 
        const low = b.h < 3; if (!inView(b, 0, low ? 70 : b.h > 22 ? FAR : 160)) continue;
        const p = b.p, n = p.length; let x0 = p[0][0] - OX, y0 = p[0][1] - OY;
        for (let i = 1; i < n; i++) {
            const x1 = p[i][0] - OX, y1 = p[i][1] - OY, ex = x1 - x0, ey = y1 - y0, L = hyp(ex, ey), xa = x0, ya = y0; x0 = x1; y0 = y1;
            if (L < 0.4 || (!b.f && -(xa * ey - ya * ex) <= 0)) continue;                    // too small, or its back
            const nx = ey / L, ny = -ex / L, lit = clamp(Math.round((0.80 + 0.24 * (nx * sc + ny * ss)) * K.light * 20), 1, 26);
            const mid = hyp(xa + ex / 2, ya + ey / 2), m = Math.min(30, Math.max(1, Math.ceil(L / (mid < 60 ? 11 : 30))));
            for (let j = 0; j < m; j++) {
                const ax = xa + ex * j / m, ay = ya + ey * j / m, bx = xa + ex * (j + 1) / m, by = ya + ey * (j + 1) / m, aq = ax * C + ay * S, bq = bx * C + by * S;
                if ((aq < NEAR && bq < NEAR) || (aq > FAR && bq > FAR)) continue;
                const as = -ax * S + ay * C, bs = -bx * S + by * C; if ((as > aq * 0.82 + 1 && bs > bq * 0.82 + 1) || (as < -aq * 0.82 - 1 && bs < -bq * 0.82 - 1)) continue;
                const t = thing(hyp((aq + bq) / 2, (as + bs) / 2), 1); t.w = b; t.L = L / m; t.l = lit; t.aq = aq; t.as = as; t.bq = bq; t.bs = bs;
            }
        }
    }
    let ahead = null, aheadQ = 1e9;
    for (let _5 = 0; _5 < W.posts.length; _5++) { const q = W.posts[_5]; 
        if (q.k === 'cross' || q.k === 'lamp' && KN === 'day') continue;
        const dx = q.p[0] - OX, dy = q.p[1] - OY, e = dx * C + dy * S; if (e < 3 || e > (q.k === 'tree' ? 120 : 80)) continue;
        const s = -dx * S + dy * C; if (Math.abs(s) > e * 0.82 + 3) continue;
        if (q.k === 'light') {
            // one either side of the road it stands on
            for (let k = -1; k < 2; k += 2) { const w = k * (q.w / 2 + 0.7), aq = e - (-q.d[0] * S + q.d[1] * C) * w, as = s + (q.d[0] * C + q.d[1] * S) * w; if (aq < 3) continue; const t = thing(hyp(aq, as), 2); t.w = q; t.aq = aq; t.as = as; }
            if (e > 14 && e < aheadQ && Math.abs(s) < 12) { ahead = q; aheadQ = e; }
            continue;
        }
        const t = thing(hyp(e, s), 2); t.w = q; t.aq = e; t.as = s;
    }
    const carAt = (c, kind) => { const dx = c.x - OX, dy = c.y - OY, e = dx * C + dy * S, s = -dx * S + dy * C; if (e < 5 || e > 170 || Math.abs(s) > e + 5) return; const t = thing(hyp(e, s) - 1.5, 3); t.w = c; t.kind = kind; t.aq = e; t.as = s; };
    const cs = o.cars; if (cs) for (let i = 0; i < cs.length; i++) carAt(cs[i], cs[i].kind);
    if (o.own) carAt(o.own, 'own');
    const L = pool.slice(0, PN).sort((a, b) => a.d - b.d);
    // from the nearest on: what a nearer building hides whole is left out
    cover.fill(1e9);
    for (let _6 = 0; _6 < L.length; _6++) { const t = L[_6]; 
        if (t.t === 3) continue;
        const H = t.t === 1 ? t.w.h : t.w.k === 'tree' ? 7.4 : 3.4;
        const ka = F / Math.max(NEAR, t.aq), ta = HZ - (H - UP) * ka; let xa = CX - t.as * ka, xb = 0, y = ta, yl = ta;
        if (t.t === 1) { const kb = F / Math.max(NEAR, t.bq), tb = HZ - (H - UP) * kb; xb = CX - t.bs * kb; if (tb < y) y = tb; if (tb > yl) yl = tb; if (xa > xb) { const z = xa; xa = xb; xb = z; } } else { const w = (t.w.k === 'tree' ? 2.6 : 0.4) * ka; xa -= w; xb = xa + 2 * w; }
        const c0 = Math.max(0, (xa / COLW) | 0), c1 = Math.min(COLS - 1, (xb / COLW) | 0); let hid = true;
        if (t.t === 1 && (t.aq < NEAR || t.bq < NEAR)) hid = false;
        for (let c = c0; hid && c <= c1; c++) if (cover[c] > y) hid = false;
        t.hid = hid;
        if (!hid && t.t === 1 && !t.w.f && t.aq >= NEAR && t.bq >= NEAR) { for (let c = Math.max(0, Math.ceil(xa / COLW)); c < COLS && (c + 1) * COLW <= xb; c++) if (yl < cover[c]) cover[c] = yl; }
    }
    for (let i = L.length - 1; i >= 0; i--) {
        const t = L[i]; if (t.hid) continue;
        if (t.t === 3) { close(); const k = F / t.aq, on = t.w.on === undefined ? 1 : t.w.on; if (on < 1) cv.alpha(Math.max(0, on)); o.vehicle(cv, t.kind, Math.atan2(t.as, t.aq) - (t.w.h - cam.h), t.aq, CX - t.as * k, HZ + UP * k, k); if (on < 1) cv.alpha(1); } else if (t.t === 2) post(t, t.w === ahead ? o.light : null); else if (t.w.f) fence(t); else wall(t);
    }
    close(); V = null; L.length = 0;
}

let ga = 0, gb = 0, gx = 0, gy = 0;
/** An upright piece between two places on the ground (q, s), from z0 to z1. */
function up(aq, as, bq, bs, z0, z1, T) {
    const ka = F / aq, kb = F / bq, xa = CX - as * ka, xb = CX - bs * kb; if ((xa < 0 && xb < 0) || (xa > 1600 && xb > 1600)) return;
    const ca = T[fogI(aq)], cb = T[fogI(bq)], ya = HZ + (UP - z0) * ka, yb = HZ + (UP - z0) * kb, Ya = HZ + (UP - z1) * ka, Yb = HZ + (UP - z1) * kb;
    tri(xa, ya, ca, xb, yb, cb, xa, Ya, ca); tri(xb, yb, cb, xb, Yb, cb, xa, Ya, ca);
}
function cut(t) {
    ga = 0; gb = 1; let { aq, as, bq, bs } = t;
    if (aq < NEAR) { ga = (NEAR - aq) / (bq - aq); as += (bs - as) * ga; aq = NEAR; } else if (bq < NEAR) { gb = (NEAR - aq) / (bq - aq); bs = as + (bs - as) * gb; bq = NEAR; }
    t.aq = aq; t.as = as; t.bq = bq; t.bs = bs;
}
function fence(t) {
    cut(t); const w = t.w, k = w.f === 'h' ? 'hedge' : w.f === 'g' ? 'rail' : w.f === 'f' ? 'fence' : 'wall';
    up(t.aq, t.as, t.bq, t.bs, w.f === 'g' ? 0.35 : 0, w.h, tab(k)); up(t.aq, t.as, t.bq, t.bs, w.h - 0.16, w.h, tab(k, 1.14));
}
function wall(t) {
    cut(t);
    const { aq, as, bq, bs, L, l } = t, b = t.w, H = b.h, n = b.id % WALLS.length, d = t.d, dq = bq - aq, ds = bs - as, r = Math.max(1e-6, gb - ga);
    up(aq, as, bq, bs, 0, H, wallT(n, l));
    if (d < 110 && H > 1.6) {
        // windows: one a floor and every 2.6 m near, a band a floor farther off
        const fl = Math.min(d < 60 ? 9 : 14, Math.max(1, Math.round((H - 1) / 3.2))), fh = (H - 0.9) / fl, nw = d < 55 ? Math.max(1, Math.min(6, Math.round(L / 2.6))) : 1, gap = nw > 1 ? 0.24 : 0.05, night = KN === 'night', dayl = KN === 'day';
        for (let f = 0; f < fl; f++) for (let k = 0; k < nw; k++) {
            const u0 = Math.max(ga, (k + gap) / nw), u1 = Math.min(gb, (k + 1 - gap) / nw); if (u1 <= u0) continue;
            const on = dayl ? 17 + ((k * 7 + f * 13 + b.id) % 5) : nw === 1 && d >= 55 ? (night ? 9 : 14) : ((k * 7 + f * 11 + b.id * 3) % 5) < (night ? 2 : 3) ? 20 : 5;
            const v0 = (u0 - ga) / r, v1 = (u1 - ga) / r, z0 = f * fh + fh * (f ? 0.30 : 0.16), z1 = f * fh + fh * (f ? 0.82 : 0.80);
            up(aq + dq * v0, as + ds * v0, aq + dq * v1, as + ds * v1, z0, z1, winT(on));
        }
        up(aq, as, bq, bs, 0, 0.35, wallT(n, Math.max(1, Math.round(l * 0.72))));
    }
    up(aq, as, bq, bs, H - Math.min(0.55, H * 0.2), H, wallT(n, Math.min(31, Math.round(l * 1.13))));
}
let PX = 0, PY = 0, PM = 1, PF = 0;
function rect(x0, y0, x1, y1, T) { const c = T[PF], a = PX + x0 * PM, b = PX + x1 * PM, d = PY - y0 * PM, e = PY - y1 * PM; tri(a, d, c, b, d, c, a, e, c); tri(b, d, c, b, e, c, a, e, c); }
function ball(x, y, r, T0, T1, n) {
    const a = T0[PF], b = T1[PF], X = PX + x * PM, Y = PY - y * PM, R = r * PM, cx = X - R * 0.25, cy = Y - R * 0.3; let px = X + R, py = Y;
    for (let i = 1; i <= n; i++) { const A = i / n * 6.283185, qx = X + Math.cos(A) * R, qy = Y - Math.sin(A) * R; tri(cx, cy, a, px, py, b, qx, qy, b); px = qx; py = qy; }
}
function post(t, light) {
    const q = t.w, d = t.d, k = F / t.aq; PM = k; PX = CX - t.as * k; PY = HZ + UP * k; PF = fogI(t.aq);
    if (q.k === 'tree') {
        const s = q.s || (q.s = 0.85 + (Math.abs(q.p[0] * 7 + q.p[1] * 13) % 10) / 22), a = own('t0', K.tree[0]), b = own('t1', K.tree[1]), hi = own('t2', K.tree[0].map((v) => v * 1.12));
        if (d < 50) { const c = 0x0000002e, R = 2 * s * k; let px = PX + R, py = PY; for (let i = 1; i <= 8; i++) { const A = i / 8 * 6.283185, x = PX + Math.cos(A) * R, y = PY - Math.sin(A) * R * 0.27; tri(PX, PY, c, px, py, c, x, y, c); px = x; py = y; } }
        rect(-0.16, 0, 0.16, 2.6 * s, tab('trunk'));
        if (d < 65) { const n = d < 32 ? 12 : 9; ball(-0.95 * s, 3.5 * s, 1.35 * s, a, b, n); ball(0.95 * s, 3.4 * s, 1.35 * s, a, b, n); ball(0, 4.7 * s, 1.7 * s, hi, b, n); } else ball(0, 4.1 * s, 2.1 * s, hi, b, 7);
    } else if (q.k === 'light') {
        // a colour only where the car's camera reads one
        const lit = LAMP[light] || [];
        rect(-0.06, 0, 0.06, 2.6, own('pole', [70, 74, 84])); rect(-0.20, 2.2, 0.20, 3.3, own('head', [26, 28, 34]));
        for (let i = 0; i < 3; i++) { const on = lit.indexOf(i) >= 0, c = own('l' + i + on, on ? LAMPC[i] : LAMPC[i].map((v) => v * 0.28)); ball(0, 3.08 - i * 0.33, 0.12, c, c, d < 35 ? 10 : 6); }
    } else if (q.k === 'bus') {
        rect(-0.05, 0, 0.05, 2.7, own('pole', [70, 74, 84])); rect(-0.34, 2.2, 0.34, 2.9, own('bus', [214, 44, 52])); rect(-0.22, 2.42, 0.22, 2.68, own('busw', [255, 255, 255]));
    } else if (q.k === 'lamp') {
        rect(-0.05, 0, 0.05, 5.6, own('pole', [70, 74, 84])); const c = own('lamp', [255, 226, 170]); ball(0, 5.7, 0.24, c, c, 6);
    }
}
module.exports = { world, LOOK };
