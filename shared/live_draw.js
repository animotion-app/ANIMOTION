'use strict';
/**
 * live_draw.js - Live View's road view on a kit canvas: a chase camera behind and above the car, the lane boundaries
 * as glowing lines (their real curves), every object the camera follows as a shaded 3D box by its kind (car, van, truck,
 * bike, person), the car ahead in our lane picked out with its distance, signs where they stand, our car at the front.
 * Plain Node 8, the kit canvas only (convex shapes, polylines, text).
 *
 *   draw(cv, scene, { x, y, w, h, accent, us, now })
 */
const CAM = { back: 15, height: 3.4, pitch: 0.06 };      // m behind the car, m up, looking down a little (rad)
const FAR = 100;

const COL = {
    car: [120, 170, 255], van: [150, 190, 255], truck: [255, 170, 80], bike: [255, 220, 90], person: [255, 230, 120], animal: [200, 255, 140], other: [170, 180, 200],
};
const shade = (c, k, a) => [Math.min(255, Math.round(c[0] * k)), Math.min(255, Math.round(c[1] * k)), Math.min(255, Math.round(c[2] * k)), a === undefined ? 255 : a];

/** A filled shape of 3 or 4 corners: the kit's recorder (the app's canvas) has quad only; a triangle repeats a corner. */
function fill(cv, pts, c) { return cv.quad(pts.length === 3 ? [pts[0], pts[1], pts[2], pts[2]] : pts, c); }

function draw(cv, scene, o) {
    const X = o.x, Y = o.y, Wd = o.w, Ht = o.h, now = o.now || Date.now();
    const acc = o.accent || [70, 200, 255];
    const f = Wd * 0.8, cx = X + Wd / 2, horizon = Y + Ht * 0.22;
    // the camera: x forward from it, y left, z up. Screen y from the angle below the horizon.
    const proj = (x, y, z) => {
        const d = x + CAM.back;
        if (d < 0.6) return null;
        const zc = (z || 0) - CAM.height;
        const ang = Math.atan2(-zc, d) - CAM.pitch;
        return [cx - f * y / d, horizon + f * Math.tan(ang)];
    };
    // sky and ground
    cv.gradientRect(X, Y, Wd, horizon - Y, [[0, '#04060b'], [1, '#0b1322']]);
    cv.gradientRect(X, horizon, Wd, Y + Ht - horizon, [[0, '#0b1322'], [1, '#060910']]);
    // a faint grid on the ground, to give it depth (lines across every 10 m)
    for (let x = 10; x < FAR; x += 10) {
        const a = proj(x, 14, 0), b = proj(x, -14, 0);
        if (a && b) cv.line(a[0], a[1], b[0], b[1], 1, [40, 70, 110, Math.round(110 * (1 - x / FAR))]);
    }
    // the lane boundaries: real curves, a wide soft glow and a bright core, fading with distance
    scene.lanesNow(now).forEach((l) => {
        if (!l.along || l.p < 0.4) return;                 // stop lines and junction edges across the road: not lanes
        // back under the camera along the line's first direction (the camera's data starts a little ahead of the car),
        // only for a line running straight along the road, and not past the sides of the view
        let pts = l.pts.filter((p) => p[0] < FAR && Math.abs(p[1]) < 30);
        if (pts.length > 1 && pts[0][0] > -CAM.back && Math.abs(l.angle || 0) < 0.12) {
            const a = pts[0], b = pts[1], dx = b[0] - a[0] || 1, k = (b[1] - a[1]) / dx, back = [];
            for (let x = Math.floor(a[0]) - 2; x > -CAM.back + 1; x -= 3) { const y = a[1] + (x - a[0]) * k; if (Math.abs(y) > 12) break; back.unshift([x, y]); }
            pts = back.concat(pts);
        }
        for (let i = 1; i < pts.length; i++) {
            const a = proj(pts[i - 1][0], pts[i - 1][1], 0), b = proj(pts[i][0], pts[i][1], 0);
            if (!a || !b) continue;
            const fade = 1 - pts[i][0] / FAR, wd = Math.max(1.2, 9 * f / Wd * 4 / (pts[i][0] + CAM.back));
            cv.line(a[0], a[1], b[0], b[1], wd * 3.2, [acc[0], acc[1], acc[2], Math.round(55 * fade * l.p)]);
            cv.line(a[0], a[1], b[0], b[1], wd, [Math.min(255, acc[0] + 90), Math.min(255, acc[1] + 60), 255, Math.round(235 * fade * l.p)]);
        }
    });
    // signs where they stand: a post and a disc (a speed limit shows its number) or a triangle
    scene.signsNow(now).forEach((s) => {
        if (s.x < 2 || s.x > FAR) return;
        const base = proj(s.x, s.y, 0), top = proj(s.x, s.y, 2.6);
        if (!base || !top) return;
        const r = Math.max(5, (base[1] - top[1]) * 0.32);
        cv.line(base[0], base[1], top[0], top[1] + r, Math.max(1, r / 6), [140, 150, 170, 255]);
        if (s.form === 'TRIANGLE') fill(cv, [[top[0], top[1] - r * 1.1], [top[0] + r * 1.1, top[1] + r * 0.8], [top[0] - r * 1.1, top[1] + r * 0.8]], [235, 60, 50, 255]);
        else { cv.circle(top[0], top[1], r, [235, 60, 50, 255]); cv.circle(top[0], top[1], r * 0.78, [255, 255, 255, 255]); }
        if (/SPEED/.test(s.type || '') && s.value) cv.text(String(s.value), top[0], top[1] + r * 0.36, Math.max(8, r * 0.95), '#111111', { align: 'center', font: 'bold', literal: true });
    });
    // the objects: boxes, far ones first; ours at the end
    const objs = scene.objects(now).filter((b) => b.x > -3 && b.x < FAR).sort((a, b) => b.x - a.x);
    const lead = scene.lead(now);
    // one box: from fx0 to fx1 along its heading, wy wide, from z0 to z1 high; the faces the camera sees, shaded
    const box = (bx, by, yaw, fx0, fx1, wy, z0, z1, col, k, alpha) => {
        const c = Math.cos(yaw), s = Math.sin(yaw), al = alpha === undefined ? 255 : alpha;
        const corner = (fx, fy) => [bx + fx * c - fy * s, by + fx * s + fy * c];
        const g = [corner(fx0, wy / 2), corner(fx0, -wy / 2), corner(fx1, -wy / 2), corner(fx1, wy / 2)];
        const P = g.map((q) => proj(q[0], q[1], z0)), T = g.map((q) => proj(q[0], q[1], z1));
        if (P.some((p) => !p) || T.some((p) => !p)) return null;
        // the four sides, the farthest first (any heading: crossing traffic too); lit by which way each faces
        const sides = [0, 1, 2, 3].map((i) => {
            const j = (i + 1) % 4, mx = (g[i][0] + g[j][0]) / 2 + CAM.back, my = (g[i][1] + g[j][1]) / 2;
            const nx = (g[j][1] - g[i][1]), ny = -(g[j][0] - g[i][0]);                // outward normal (corners go round clockwise)
            const toCam = -(mx * nx + my * ny);                                          // > 0: the side faces the camera
            return { i, j, d: mx * mx + my * my, light: Math.abs(nx) > Math.abs(ny) ? 0.6 : 0.42, faces: toCam > 0 };
        }).filter((f) => f.faces).sort((a, b) => b.d - a.d);
        sides.forEach((f) => fill(cv, [P[f.i], P[f.j], T[f.j], T[f.i]], shade(col, f.light * k, al)));
        fill(cv, [T[0], T[1], T[2], T[3]], shade(col, 0.85 * k, al));
        cv.polyline([T[0], T[1], T[2], T[3], T[0]], 1.1, shade(col, 1.2, Math.min(200, al)));
        return { P, T, facing: Math.abs(yaw) < Math.PI / 2 };
    };
    /** A vehicle (or a person) of a kind: a car a body and a cabin, a truck a cab and its box, a bike thin and tall. */
    const vehicle = (b, col, glow, lights, alpha) => {
        const len = b.size[0], wid = b.size[1], hgt = b.size[2], yaw = b.yaw || 0;
        if (glow) {
            const c = Math.cos(yaw), s = Math.sin(yaw), q = [[0, wid * 0.7], [0, -wid * 0.7], [len, -wid * 0.7], [len, wid * 0.7]].map((v) => proj(b.x + v[0] * c - v[1] * s, b.y + v[0] * s + v[1] * c, 0));
            if (q.every(Boolean)) fill(cv, q, [col[0], col[1], col[2], 70]);
        }
        let r = null;
        if (b.kind === 'truck') {
            r = box(b.x, b.y, yaw, 0, len * 0.78, wid, 0.5, hgt, col, 1, alpha);
            box(b.x, b.y, yaw, len * 0.8, len, wid * 0.95, 0.4, hgt * 0.8, col, 0.85, alpha);
        } else if (b.kind === 'person' || b.kind === 'bike') {
            r = box(b.x, b.y, yaw, 0, len, wid, 0.1, hgt, col, 1, alpha);
        } else {
            r = box(b.x, b.y, yaw, 0, len, wid, 0.18, hgt * 0.56, col, 1, alpha);
            box(b.x, b.y, yaw, len * 0.22, len * 0.72, wid * 0.82, hgt * 0.56, hgt, col, 0.75, alpha);
        }
        // rear lights on a vehicle going away from us
        if (lights && r && r.facing && b.kind !== 'person') {
            const P = r.P, T = r.T, rr = Math.max(1.5, Math.min(7, Math.abs(P[0][0] - P[1][0]) * 0.05));
            const ly = (a, t) => [a[0] + (t[0] - a[0]) * 0.7, a[1] + (t[1] - a[1]) * 0.7];
            const L = ly(P[0], T[0]), R = ly(P[1], T[1]);
            cv.circle(L[0] + (R[0] - L[0]) * 0.12, L[1], rr, [255, 50, 40, 255]); cv.circle(R[0] - (R[0] - L[0]) * 0.12, R[1], rr, [255, 50, 40, 255]);
        }
    };
    objs.forEach((b) => {
        const isLead = lead && b.id === lead.id;
        const col = isLead ? acc : b.cutting ? [255, 150, 60] : COL[b.kind] || COL.other;
        vehicle(b, col, isLead, true);
    });
    // our car, at the front of the view, in the colour
    vehicle({ x: -4.7, y: 0, kind: 'car', size: [4.75, 1.95, 1.62], yaw: 0 }, acc, true, true, 205);
    // the car ahead: its distance (and the time gap at our speed)
    if (lead) {
        const p = proj(lead.x, lead.y, lead.size[2] + 0.5);
        if (p) {
            const m = lead.x, txt = o.us ? Math.round(m * 1.0936) + ' yd' : Math.round(m) + ' m';
            cv.roundRect(p[0] - 46, p[1] - 30, 92, 28, 10, [8, 14, 24, 220]);
            cv.text(txt, p[0], p[1] - 10, 17, acc, { align: 'center', font: 'bold', literal: true });
            if (o.speedKmh > 10) { const gap = m / (o.speedKmh / 3.6); cv.text(gap.toFixed(1) + ' s', p[0], p[1] + 14, 14, gap < 1.2 ? '#ff6b5e' : gap < 2 ? '#ffb23e' : '#8a96a8', { align: 'center', font: 'bold', literal: true }); }
        }
    }
}

module.exports = { draw, CAM };
