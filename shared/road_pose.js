'use strict';
/**
 * Where the car is on Road View's streets, between and beyond the GPS positions (one a second or so): carried on by the speed,
 * turned by the cornering force (its sign learned from the GPS course), pulled softly onto the street it most likely follows
 * (road_net.js) and into its own lane, and corrected a little by every new position. x east, y north in metres, h in radians
 * anticlockwise from east. Plain Node 8.
 *
 *   p.fix(x, y, course (deg, or null), kmh, now); p.step(now, mps, gLat, W); p.ahead(120) -> [{ x, y, h, s }] along its lane
 */
const wrap = (a) => { a %= 2 * Math.PI; return a > Math.PI ? a - 2 * Math.PI : a < -Math.PI ? a + 2 * Math.PI : a; };
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const hyp = (a, b) => Math.sqrt(a * a + b * b);
const LATE = 0.6;                            // a GPS position is about this old when it comes, s

/** Countries that drive on the left (boxes round them: enough to pick a lane). */
function driveLeft(lat, lon) {
    const in4 = (a, b, c, d) => lat > a && lat < b && lon > c && lon < d;
    return in4(49.85, 61, -11, 1.85) || in4(35.7, 36.2, 14, 14.7) || in4(34.5, 35.8, 32.2, 34.7) || in4(-48, -10, 110, 180) || (in4(24, 46, 128.5, 146) && !in4(33.5, 39, 124, 129.6)) ||
        in4(-35.5, -8, 10, 41) || in4(5.5, 37, 60.8, 89) || in4(22.1, 22.6, 113.8, 114.5) || in4(-11, 7.5, 95, 119.5) || in4(5.6, 20.5, 97.3, 102);
}

class Pose {
    constructor(log) { this.log = log; this.reset(); this.left = true; this.sg = 0; this.learn = 0; }
    reset() { this.ok = false; this.x = 0; this.y = 0; this.h = 0; this.last = 0; this.ex = 0; this.ey = 0; this.eh = 0; this.road = null; this.matchAt = 0; this.fixes = 0; this.snaps = 0; this.lc = null; this.gSum = 0; this.gN = 0; this.on = null; this.gd = 0; this.lanes = 0; this.over = null; }
    fix(x, y, course, kmh, now) {
        const v = (kmh || 0) / 3.6, hc = typeof course === 'number' && isFinite(course) && kmh > 9 ? wrap((90 - course) * Math.PI / 180) : null;
        this.fixes++;
        // which way the cornering force counts: the course turning against its mean since the last position
        if (hc !== null && this.lc !== null && now - this.lc.t < 2500 && this.gN > 3) {
            const dc = wrap(hc - this.lc.h), g = this.gSum / this.gN;
            if (Math.abs(dc) > 0.05 && Math.abs(g) > 0.05) { this.learn = clamp(this.learn + Math.sign(dc * g), -12, 12); const s = Math.abs(this.learn) >= 4 ? Math.sign(this.learn) : 0; if (s && s !== this.sg) { this.sg = s; if (this.log) this.log.info('road: turning is read from the cornering force, sign ' + s); } }
        }
        this.lc = hc === null ? null : { h: hc, t: now }; this.gSum = 0; this.gN = 0;
        const h = hc === null ? this.h : hc, fx = x + Math.cos(h) * v * LATE, fy = y + Math.sin(h) * v * LATE, dx = fx - this.x, dy = fy - this.y;
        if (!this.ok || hyp(dx, dy) > 40) {
            if (!this.ok && hc === null && this.fixes < 2) this.h = this.h || 0;
            this.x = fx; this.y = fy; this.h = h; this.ex = this.ey = this.eh = 0; this.ok = true; this.snaps++; this.road = null; this.matchAt = 0; this.knows = hc !== null; return;
        }
        if (hc !== null && !this.knows) { this.knows = true; this.h = hc; this.eh = 0; this.road = null; this.matchAt = 0; }
        const C = Math.cos(this.h), S = Math.sin(this.h), al = dx * C + dy * S, ac = -dx * S + dy * C;
        if (v < 0.5) return;
        // on a street with more lanes one way: the positions keep to one side of us, so it is the next lane over
        if (this.road && this.road.r.o && this.road.r.n > 1 && this.on) {
            const w = this.road.r.w / this.road.r.n; this.gd += (ac - this.gd) * 0.3;
            if (Math.abs(this.gd) > w * 0.62) { const t = this.on.off + Math.sign(this.gd) * w; if (Math.abs(t) < this.road.r.w / 2) { this.over = { t, at: now }; this.lanes++; } this.gd = 0; }
        } else this.gd = 0;
        const ka = 0.4, kc = this.road && Math.abs(ac) < 9 ? 0.12 : 0.5;
        this.ex = C * al * ka - S * ac * kc; this.ey = S * al * ka + C * ac * kc;
        if (hc !== null) { const e = wrap(hc - this.h); this.eh = e * (Math.abs(e) > 0.6 ? 0.6 : this.road ? 0.12 : 0.5); }
    }
    step(now, v, gLat, W) {
        const dt = this.last ? clamp((now - this.last) / 1000, 0, 0.5) : 0; this.last = now;
        if (!this.ok) return;
        let yaw = 0;
        if (typeof gLat === 'number') { if (v > 2) { this.gSum += gLat; this.gN++; } if (this.sg && v > 2.5) yaw = clamp(this.sg * gLat * 9.81 / v, -0.9, 0.9); }
        this.h += yaw * dt; this.x += Math.cos(this.h) * v * dt; this.y += Math.sin(this.h) * v * dt;
        const k = 1 - Math.exp(-dt * 2.2); this.x += this.ex * k; this.y += this.ey * k; this.h = wrap(this.h + this.eh * k); this.ex -= this.ex * k; this.ey -= this.ey * k; this.eh -= this.eh * k;
        if (now - this.matchAt > 220 || (this.road && this.road.w !== W.v)) { this.matchAt = now; this._match(W); }
        const m = this.road ? this._near(this.road.r, this.x, this.y, this.road.dir) : null; this.on = m;
        if (!m || m.d > this.road.r.w / 2 + 14) { this.on = null; return; }
        if (v > 0.3) {
            if (this.over && (now - this.over.at > 4000 || Math.abs(m.off - this.over.t) < 0.6)) this.over = null;
            const off = this._lane(this.road.r, this.over ? { off: this.over.t } : m), go = clamp(v / 4, 0, 1), e = off - m.off, kk = (1 - Math.exp(-dt / 0.9)) * go;
            this.x += -m.uy * e * kk; this.y += m.ux * e * kk;
            const dh = wrap(m.h - this.h); if (Math.abs(dh) < 0.7) this.h = wrap(this.h + dh * (1 - Math.exp(-dt * 2.6)) * go * (1 - clamp((Math.abs(yaw) - 0.05) / 0.2, 0, 1) * (Math.abs(dh) > 0.12 ? 1 : 0)));
        }
    }
    /** The lane's middle, metres left of the street's middle line in the way driven. */
    _lane(r, m) {
        const side = this.left ? 1 : -1;
        if (!r.o) return r.n > 1 ? side * r.w * (r.n > 2 ? 0.25 : 0.25) : 0;
        if (r.n < 2) return 0;
        const w = r.w / r.n, i = clamp(Math.round((m.off + r.w / 2) / w - 0.5), 0, r.n - 1); return (i + 0.5) * w - r.w / 2;
    }
    /** The nearest place on a street (dir 1: as it is written, -1: against it): off, metres left of it in the way driven. */
    _near(r, x, y, dir) {
        const p = r.p; let b = null, bd = 1e9;
        for (let i = 1; i < p.length; i++) {
            const ax = p[i - 1][0], ay = p[i - 1][1], dx = p[i][0] - ax, dy = p[i][1] - ay, L2 = dx * dx + dy * dy; if (L2 < 0.01) continue;
            const t = clamp(((x - ax) * dx + (y - ay) * dy) / L2, 0, 1), qx = ax + dx * t, qy = ay + dy * t, d = (x - qx) * (x - qx) + (y - qy) * (y - qy);
            if (d < bd) { bd = d; b = b || {}; b.i = i; b.t = t; b.x = qx; b.y = qy; const L = Math.sqrt(L2) * dir; b.ux = dx / L; b.uy = dy / L; }
        }
        if (!b) return null;
        b.d = Math.sqrt(bd); b.off = -(x - b.x) * b.uy + (y - b.y) * b.ux; b.h = Math.atan2(b.uy, b.ux); return b;
    }
    _match(W) {
        let best = null, bs = 24; const was = this.road;
        for (let j = 0; j < W.roads.length; j++) {
            const r = W.roads[j];
            if (!r.n || hyp(r.cx - this.x, r.cy - this.y) > r.rad + 28) continue;
            for (let dir = 1; dir > -2; dir -= 2) {
                if (dir < 0 && r.o) continue;
                const m = this._near(r, this.x, this.y, dir); if (!m || m.d > 26) continue;
                const a = Math.abs(wrap(m.h - this.h)); if (this.knows && a > 1.0) continue;
                const s = Math.abs(m.off - this._lane(r, m)) + (this.knows ? a * 11 : 0) + (r.k === 's' ? 4 : 0) + ((r.z || 0) !== 0 ? 1 : 0) - (was && was.r.i === r.i && was.dir === dir ? 3 : 0) - (was && was.r.s && was.r.s === r.s ? 1 : 0);
                if (s < bs) { bs = s; best = { r, dir, w: W.v }; }
            }
        }
        this.road = best;
        if (best && !this.knows) { const m = this._near(best.r, this.x, this.y, best.dir); this.h = m.h; }
    }
    /** The lane ahead for len metres, every 2 m, over to the next street where this one ends (the straightest way on). */
    ahead(len, W) {
        const out = [], m = this.on; if (!m || !this.road) return out;
        let r = this.road.r, dir = this.road.dir, i = dir > 0 ? m.i : m.i - 1, x = m.x, y = m.y, s = 0, off = m.off; const p0 = 2;
        for (let hop = 0; hop < 12 && s < len; hop++) {
            const want = this._lane(r, { off });
            for (; i >= 0 && i < r.p.length && s < len; i += dir) {
                const bx = r.p[i][0], by = r.p[i][1], L = hyp(bx - x, by - y); if (L < 0.05) continue;
                const ux = (bx - x) / L, uy = (by - y) / L, h = Math.atan2(uy, ux), n = Math.max(1, Math.round(L / p0));
                for (let j = 1; j <= n && s < len; j++) { s += L / n; off += (want - off) * 0.18; out.push({ x: x + (bx - x) * j / n - uy * off, y: y + (by - y) * j / n + ux * off, h, s }); }
                x = bx; y = by;
            }
            if (s >= len || r.b) break;
            const e = dir > 0 ? r.p.length - 1 : 0, l = W.nodes && r.ids ? W.nodes.get(r.ids[e]) : null; if (!l || !out.length) break;
            const h0 = out[out.length - 1].h; let nx = null, ns = 0.9;
            for (const [q, k] of l) for (let d = 1; d > -2; d -= 2) {
                if ((q === r) || (d < 0 && q.o) || q.k === 's' || k + d < 0 || k + d >= q.p.length) continue;
                const a = Math.abs(wrap(Math.atan2(q.p[k + d][1] - q.p[k][1], q.p[k + d][0] - q.p[k][0]) - h0)) - (q.s && q.s === r.s ? 0.35 : 0); if (a < ns) { ns = a; nx = [q, d, k + d]; }
            }
            if (!nx) break;
            r = nx[0]; dir = nx[1]; i = nx[2];
        }
        // its corners rounded
        const X = out.map((q) => q.x), Y = out.map((q) => q.y), n = out.length, R = 3;
        for (let a = 1; a < n; a++) { let sx = 0, sy = 0, c = 0; for (let b = Math.max(0, a - R); b <= Math.min(n - 1, a + R); b++) { sx += X[b]; sy += Y[b]; c++; } out[a].x = sx / c; out[a].y = sy / c; }
        for (let a = 0; a < n; a++) { const u = out[Math.max(0, a - 1)], v = out[Math.min(n - 1, a + 1)]; if (n > 1) out[a].h = Math.atan2(v.y - u.y, v.x - u.x); }
        return out;
    }
}
module.exports = { Pose, driveLeft, wrap };
