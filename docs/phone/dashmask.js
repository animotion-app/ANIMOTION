/*
 * dashmask.js - the phone page's "Dash colour" maker (ANIMOTION 1.9.111, Dec 19 2026): an owner's photo of BMW's own
 * cluster (white, parked) turned into the mask the car's BMW dash colour uses (shared/oem_tint.js), so the colour lines
 * up on any dash, whatever its scales. The same steps as tools/gen_tint_mask.py, which made the built-in mask from our own
 * car's photo:
 *   1. corners: where the panel's corners (1920 x 720) are in the photo, guessed from the screen's lit shape (the panel
 *      below BMW's hood line, shared/visible.js), then dragged by the owner until the outline sits on the screen's edges
 *   2. the photo flattened to the panel, BMW's white line art picked out (coloured things left out by their colour), the
 *      middle, the bottom strip, the big speed, the gear letter and the signs cut out; 960 x 360, one byte a pixel
 *   3. the numbers on each dial, found from the owner's taps on its 0 and its top number: the needles' path
 * Plain ES5, no dependencies: runs in any phone browser and in Node (the bench's test, tools/dashmask_test.js).
 */
(function (root) {
  'use strict';
  var PW = 1920, PH = 720, MW = 960, MH = 360;
  // keep in step with shared/visible.js (HOOD): the first visible y along each x; the hood hides everything above it
  var HOOD = [[0, 273], [100, 138], [200, 85], [300, 57], [400, 36], [500, 21], [600, 18], [700, 12], [800, 3], [900, 2],
    [1000, 1], [1100, 2], [1200, 5], [1300, 10], [1400, 19], [1500, 37], [1600, 67], [1700, 84], [1800, 128], [1900, 196], [1920, 240]];
  // the dials' pivots, as in shared/oem_tint.js (SPEED_MID, REV_MID)
  var SPEED_MID = [600, 470], REV_MID = [1320, 470];

  function hoodY(x) {
    if (x <= 0) return HOOD[0][1];
    for (var i = 1; i < HOOD.length; i++) { var a = HOOD[i - 1], b = HOOD[i]; if (x <= b[0]) return a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]); }
    return HOOD[HOOD.length - 1][1];
  }

  // ---- the panel to the photo: a homography from the panel's four corners to theirs in the photo -------------------------
  function solve(A, b) {
    var n = b.length, i, j, k;
    for (i = 0; i < n; i++) {
      var p = i; for (j = i + 1; j < n; j++) if (Math.abs(A[j][i]) > Math.abs(A[p][i])) p = j;
      var t = A[i]; A[i] = A[p]; A[p] = t; t = b[i]; b[i] = b[p]; b[p] = t;
      if (Math.abs(A[i][i]) < 1e-12) return null;
      for (j = i + 1; j < n; j++) { var f = A[j][i] / A[i][i]; for (k = i; k < n; k++) A[j][k] -= f * A[i][k]; b[j] -= f * b[i]; }
    }
    var x = new Array(n);
    for (i = n - 1; i >= 0; i--) { var s = b[i]; for (j = i + 1; j < n; j++) s -= A[i][j] * x[j]; x[i] = s / A[i][i]; }
    return x;
  }
  /** The 3 x 3 (h[8] = 1) taking the four `from` points to the four `to` points. */
  function homography(from, to) {
    var A = [], b = [];
    for (var i = 0; i < 4; i++) {
      var x = from[i][0], y = from[i][1], u = to[i][0], v = to[i][1];
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
    }
    var h = solve(A, b); if (!h) return null; h.push(1); return h;
  }
  var PANEL = [[0, 0], [PW, 0], [PW, PH], [0, PH]];
  /** corners: the panel's top left, top right, bottom right, bottom left in the photo. The panel to the photo. */
  function toPhoto(corners) { return homography(PANEL, corners); }
  function map(h, x, y) { var w = h[6] * x + h[7] * y + h[8]; return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w]; }

  /** The visible screen's outline on the panel (along the hood, down the right, along the bottom, up the left). */
  function outline() {
    var pts = [], x;
    for (x = 0; x <= PW; x += 40) pts.push([x, hoodY(x)]);
    pts.push([PW, PH], [0, PH]);
    return pts;
  }

  // ---- the photo -------------------------------------------------------------------------------------------------------
  // img: { w, h, data } with data RGBA (a canvas's ImageData) or RGB (rgb: true)
  function px(img) { return img.rgb ? 3 : 4; }
  /** The photo made small (about `sw` wide), for finding the screen: its brightest channel and its blue over red. */
  function small(img, sw) {
    var s = Math.max(1, img.w / sw), w = Math.floor(img.w / s), h = Math.floor(img.h / s), out = new Float32Array(w * h), blue = new Float32Array(w * h), c = px(img), d = img.data;
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
      var sx = Math.floor((x + 0.5) * s), sy = Math.floor((y + 0.5) * s), i = (sy * img.w + sx) * c;
      out[y * w + x] = Math.max(d[i], d[i + 1], d[i + 2]); blue[y * w + x] = d[i + 2] - d[i];
    }
    return { w: w, h: h, v: out, blue: blue, s: s };
  }
  function blur3(g, w, h, r) {
    var t = new Float32Array(w * h), o = new Float32Array(w * h), x, y, k, s, n;
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) { s = 0; n = 0; for (k = -r; k <= r; k++) { var xx = x + k; if (xx >= 0 && xx < w) { s += g[y * w + xx]; n++; } } t[y * w + x] = s / n; }
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) { s = 0; n = 0; for (k = -r; k <= r; k++) { var yy = y + k; if (yy >= 0 && yy < h) { s += t[yy * w + x]; n++; } } o[y * w + x] = s / n; }
    return o;
  }

  /**
   * Where the panel's corners probably are: the largest lit area (the screen glows over the dark car at night), then the
   * panel's lit shape (below the hood line) moved and stretched over it until it fits best.
   */
  function guessCorners(img) {
    var sm = small(img, 360), w = sm.w, h = sm.h, v = sm.v, i;
    // lit: BMW's dark blue screen glow (blue well over red: the car around it is black or grey) or its bright white line art
    var sorted = Array.prototype.slice.call(v).sort(function (a, b) { return a - b; });
    var bright = sorted[Math.floor(sorted.length * 0.995)];
    var lit = new Uint8Array(w * h);
    for (i = 0; i < w * h; i++) lit[i] = (sm.blue[i] > 9 && v[i] > 16) || v[i] > bright * 0.55 ? 1 : 0;
    // closed up (the screen's dark parts between its lit ones), then the largest piece
    var g = blur3(lit, w, h, 3); for (i = 0; i < w * h; i++) lit[i] = g[i] > 0.2 ? 1 : 0;
    var lab = new Int32Array(w * h), best = 0, bestN = 0, n = 0, stack = new Int32Array(w * h);
    for (i = 0; i < w * h; i++) {
      if (!lit[i] || lab[i]) continue;
      n++; var sp = 0, cnt = 0; stack[sp++] = i; lab[i] = n;
      while (sp) { var p = stack[--sp]; cnt++; var x = p % w, y = (p - x) / w;
        if (x > 0 && lit[p - 1] && !lab[p - 1]) { lab[p - 1] = n; stack[sp++] = p - 1; }
        if (x < w - 1 && lit[p + 1] && !lab[p + 1]) { lab[p + 1] = n; stack[sp++] = p + 1; }
        if (y > 0 && lit[p - w] && !lab[p - w]) { lab[p - w] = n; stack[sp++] = p - w; }
        if (y < h - 1 && lit[p + w] && !lab[p + w]) { lab[p + w] = n; stack[sp++] = p + w; } }
      if (cnt > bestN) { bestN = cnt; best = n; }
    }
    var x0 = w, x1 = 0, y0 = h, y1 = 0;
    for (i = 0; i < w * h; i++) if (lab[i] === best) { var xx = i % w, yy = (i - xx) / w; if (xx < x0) x0 = xx; if (xx > x1) x1 = xx; if (yy < y0) y0 = yy; if (yy > y1) y1 = yy; }
    if (!bestN) { x0 = w * 0.15; x1 = w * 0.85; y0 = h * 0.35; y1 = h * 0.65; }
    // a first guess: the piece's box is the panel's (its top is the hood's lowest point, at the middle)
    var c = [[x0, y0], [x1 + 1, y0], [x1 + 1, y1 + 1], [x0, y1 + 1]];
    // then fitted: the lit shape's inside lit, a band just outside it dark
    var fit = blur3((function () { var f = new Float32Array(w * h); for (var j = 0; j < w * h; j++) f[j] = lab[j] === best ? 1 : 0; return f; })(), w, h, 1);
    var ins = [], outs = [], X, Y;
    for (Y = 20; Y < PH; Y += 40) for (X = 20; X < PW; X += 40) if (Y > hoodY(X) + 15) ins.push([X, Y]);
    for (X = 0; X <= PW; X += 40) { outs.push([X, hoodY(X) - 60]); outs.push([X, PH + 50]); }
    for (Y = 280; Y < PH; Y += 40) { outs.push([-60, Y]); outs.push([PW + 60, Y]); }
    function score(cc) {
      var hh = homography(PANEL, cc); if (!hh) return -1e9;
      var s = 0, k, q;
      for (k = 0; k < ins.length; k++) { q = map(hh, ins[k][0], ins[k][1]); s += sample(fit, w, h, q[0], q[1]); }
      s /= ins.length; var o = 0;
      for (k = 0; k < outs.length; k++) { q = map(hh, outs[k][0], outs[k][1]); o += sample(fit, w, h, q[0], q[1]); }
      return s - o / outs.length;
    }
    var cur = score(c), step = Math.max(w, h) / 20;
    for (var round = 0; round < 7; round++) {
      var better = true, guard = 0;
      while (better && guard++ < 30) {
        better = false;
        for (var k = 0; k < 8; k++) for (var dir = -1; dir <= 1; dir += 2) {
          var t = c.map(function (p) { return p.slice(); }); t[k >> 1][k & 1] += dir * step;
          // whole moves and stretches too (keep the shape while it slides)
          var sc = score(t); if (sc > cur + 1e-6) { cur = sc; c = t; better = true; }
        }
        for (var m = 0; m < 4; m++) for (var d2 = -1; d2 <= 1; d2 += 2) {
          var t2 = c.map(function (p) { return p.slice(); }), ax = m & 1;
          if (m < 2) t2.forEach(function (p) { p[ax] += d2 * step; });                 // slide
          else t2.forEach(function (p, j) { var cx = (c[0][ax] + c[1][ax] + c[2][ax] + c[3][ax]) / 4; p[ax] = cx + (p[ax] - cx) * (1 + d2 * step / (w * 0.5)); });  // stretch
          var sc2 = score(t2); if (sc2 > cur + 1e-6) { cur = sc2; c = t2; better = true; }
        }
      }
      step /= 2;
    }
    return c.map(function (p) { return [p[0] * sm.s, p[1] * sm.s]; });
  }
  function sample(g, w, h, x, y) {
    if (x < 0 || y < 0 || x >= w - 1 || y >= h - 1) return 0;
    var ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, i = iy * w + ix;
    return (g[i] * (1 - fx) + g[i + 1] * fx) * (1 - fy) + (g[i + w] * (1 - fx) + g[i + w + 1] * fx) * fy;
  }

  // ---- snapping onto BMW's outlines -------------------------------------------------------------------------------------
  function b64bytes(s) {
    if (typeof atob === 'function') { var b = atob(s), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
    return new Uint8Array(Buffer.from(s, 'base64'));
  }
  var linesCache = null;
  function lines(ref) {
    if (linesCache && linesCache.s === ref.LINES) return linesCache.v;
    var u = b64bytes(ref.LINES), out = new Uint8Array(MW * MH), p = 0, i = 0;
    for (var y = 0; y < MH; y++) { var x = 0, v = 0; while (x < MW && i < u.length) { var n = u[i++]; if (v) for (var k = 0; k < n && x + k < MW; k++) out[y * MW + x + k] = 1; x += n; v = 1 - v; } }
    linesCache = { s: ref.LINES, v: out }; return out;
  }
  function pts(s) { var u = b64bytes(s), out = []; for (var i = 0; i + 3 < u.length; i += 4) out.push([u[i] | u[i + 1] << 8, u[i + 2] | u[i + 3] << 8]); return out; }
  /**
   * The photo's white (BMW's line art) around the screen, softened by `sg` photo px: for snapping. Kept for the photo's
   * region the corners cover plus a margin, at 1/ds of the photo's size (ds grows with the softening, so it stays quick).
   */
  function whiteImage(img, corners, sg) {
    var c = px(img), d = img.data, xs = corners.map(function (p) { return p[0]; }), ys = corners.map(function (p) { return p[1]; });
    var mg = 0.15 * (Math.max.apply(null, xs) - Math.min.apply(null, xs)), ds = Math.max(1, Math.floor(sg / 2));
    var x0 = Math.max(0, Math.floor(Math.min.apply(null, xs) - mg)), x1 = Math.min(img.w, Math.ceil(Math.max.apply(null, xs) + mg));
    var y0 = Math.max(0, Math.floor(Math.min.apply(null, ys) - mg)), y1 = Math.min(img.h, Math.ceil(Math.max.apply(null, ys) + mg));
    var w = Math.floor((x1 - x0) / ds), h = Math.floor((y1 - y0) / ds), mn = new Float32Array(w * h), sat = new Float32Array(w * h), hist = new Uint32Array(256), n = 0, x, y, X, Y;
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
      var sa = 0, ss = 0;
      for (Y = 0; Y < ds; Y++) for (X = 0; X < ds; X++) {
        var i = ((y * ds + Y + y0) * img.w + x * ds + X + x0) * c, a = Math.min(d[i], d[i + 1], d[i + 2]), b = Math.max(d[i], d[i + 1], d[i + 2]);
        sa += a; ss += b - a; if (b - a < 60) { hist[a]++; n++; }
      }
      mn[y * w + x] = sa / (ds * ds); sat[y * w + x] = ss / (ds * ds);
    }
    var k = 255, acc = 0; while (k > 0 && acc < n * 0.004) acc += hist[k--];
    var top = Math.max(90, k), lo = 108 * top / 240, span = 62 * top / 240, v = new Float32Array(w * h);
    // softened before the threshold when made small (a line thinner than a cell still counts, in part)
    for (var j = 0; j < w * h; j++) v[j] = Math.min(1, Math.max(0, (mn[j] - lo * (ds > 1 ? 0.6 : 1)) / span)) * Math.min(1, Math.max(0, 1 - (sat[j] - 70) / 60));
    if (sg / ds > 0.3) v = gauss(v, w, h, sg / ds);
    return { x0: x0, y0: y0, w: w, h: h, v: v, ds: ds };
  }
  function wsample(wi, x, y) { return sample(wi.v, wi.w, wi.h, (x - wi.x0) / wi.ds - 0.5, (y - wi.y0) / wi.ds - 0.5); }
  /**
   * The corners moved until BMW's dial outlines and ticks (dash_ref.js, from our own car's photo) sit on the photo's white
   * line art: the rings are the same on BMW's G-series dashes, the ticks and numbers are not. `corners`: one guess, or a list
   * (the first found by the dash's shape, shapeGuess): tried from a few starts around them, coarse to fine, the best kept. Returns { corners, fit } (fit: how much of the
   * outlines found white, less what is white beside them; under ~0.3 it did not find BMW's white dash).
   */
  function snap(img, corners, ref) {
    var P = pts(ref.POS), N = pts(ref.NEG), Pc = P.filter(function (p, i) { return i % 3 === 0; }), Nc = N.filter(function (p, i) { return i % 3 === 0; });
    var cache = {};
    // starts: each guess (the first: found by the dash's shape, a little bigger and smaller too, its size being in steps)
    var guesses = corners.some(function (g) { return !g || Array.isArray(g[0]); }) ? corners : [corners], starts = [];
    guesses.forEach(function (g, gi) {
      if (!g) return;
      var cx = (g[0][0] + g[1][0] + g[2][0] + g[3][0]) / 4, cy = (g[0][1] + g[1][1] + g[2][1] + g[3][1]) / 4;
      (gi === 0 ? [1, 0.94, 1.06] : [1]).forEach(function (k) { starts.push(g.map(function (p) { return [cx + (p[0] - cx) * k, cy + (p[1] - cy) * k]; })); });
    });
    if (!starts.length) return { corners: null, fit: 0 };
    corners = starts[0];
    var all = [];
    starts.forEach(function (st) { st.forEach(function (p) { all.push(p); }); });
    var xs = all.map(function (p) { return p[0]; }), ys = all.map(function (p) { return p[1]; });
    var box = [[Math.min.apply(null, xs), Math.min.apply(null, ys)], [Math.max.apply(null, xs), Math.min.apply(null, ys)], [Math.max.apply(null, xs), Math.max.apply(null, ys)], [Math.min.apply(null, xs), Math.max.apply(null, ys)]];
    function white(sg) { var key = Math.round(sg * 10); return cache[key] || (cache[key] = whiteImage(img, box, sg)); }
    function scorer(wi, pp, nn) {
      return function (cc) {
        var hh = homography(PANEL, cc); if (!hh) return -1;
        var s = 0, o = 0, k, q;
        for (k = 0; k < pp.length; k++) { q = map(hh, pp[k][0], pp[k][1]); s += wsample(wi, q[0], q[1]); }
        for (k = 0; k < nn.length; k++) { q = map(hh, nn[k][0], nn[k][1]); o += wsample(wi, q[0], q[1]); }
        return s / pp.length - o / nn.length;
      };
    }
    var moves = [];
    for (var k = 0; k < 8; k++) moves.push(function (k) { return function (t, dd) { t[k >> 1][k & 1] += dd; }; }(k));
    // the whole outline slid, stretched and turned, as well as each corner on its own
    moves.push(function (t, dd) { t.forEach(function (p) { p[0] += dd; }); }, function (t, dd) { t.forEach(function (p) { p[1] += dd; }); });
    moves.push(function (t, dd) { var cx = (t[0][0] + t[1][0] + t[2][0] + t[3][0]) / 4, f = dd / (t[1][0] - t[0][0]); t.forEach(function (p) { p[0] = cx + (p[0] - cx) * (1 + 2 * f); }); });
    moves.push(function (t, dd) { var cy = (t[0][1] + t[1][1] + t[2][1] + t[3][1]) / 4, f = dd / (t[3][1] - t[0][1]); t.forEach(function (p) { p[1] = cy + (p[1] - cy) * (1 + 2 * f); }); });
    moves.push(function (t, dd) { var cx = (t[0][0] + t[1][0] + t[2][0] + t[3][0]) / 4, cy = (t[0][1] + t[1][1] + t[2][1] + t[3][1]) / 4, a = dd / (t[1][0] - t[0][0]);
      t.forEach(function (p) { var x = p[0] - cx, y = p[1] - cy; p[0] = cx + x - y * a; p[1] = cy + y + x * a; }); });
    function climb(c, score, step0, stepMin) {
      var best = score(c);
      for (var step = step0; step > stepMin; step /= 2) {
        var better = true, guard = 0;
        while (better && guard++ < 25) {
          better = false;
          for (var mv = 0; mv < moves.length; mv++) for (var dir = -1; dir <= 1; dir += 2) {
            var t = c.map(function (p) { return p.slice(); }); moves[mv](t, dir * step);
            var sc = score(t); if (sc > best + 1e-5) { best = sc; c = t; better = true; }
          }
        }
      }
      return { c: c, s: best };
    }
    var size = Math.hypot(corners[1][0] - corners[0][0], corners[1][1] - corners[0][1]) / PW;     // photo px per panel px
    // coarse: all our dash's outlines and ticks, softened (their spread, not their detail, which differs between dashes);
    // fine: the rings only
    var AP = ref.APOS ? pts(ref.APOS) : P, AN = ref.ANEG ? pts(ref.ANEG) : N;
    var APc = AP.filter(function (p, i) { return i % 3 === 0; }), ANc = AN.filter(function (p, i) { return i % 3 === 0; });
    // two ways in, both tried from every start, the best by the rings kept: coarse on all our outlines (best for dashes laid
    // out as ours), or on the rings alone (dashes with other ticks and numbers: an M340i's)
    var ways = [[[14, 24, APc, ANc], [6, 10, APc, ANc], [2.5, 4, P, N], [1, 1.5, P, N]],
      [[14, 24, Pc, Nc], [6, 10, Pc, Nc], [2.5, 4, P, N], [1, 1.5, P, N]]];    // [softening, first step (panel px), points]
    var fine = scorer(white(1 * size * 2), P, N), best = null;
    ways.forEach(function (stages) {
      starts.forEach(function (c) {
        stages.forEach(function (st) { c = climb(c, scorer(white(st[0] * size * 2), st[2], st[3]), st[1] * size * 2, st[1] * size * 0.2).c; });
        var s = fine(c);
        if (!best || s > best.fit) best = { corners: c, fit: s };
      });
    });
    // a last fine step on all our dash's outlines and ticks, kept only if the rings stay on (the dash laid out as ours)
    if (ref.APOS && best.fit > 0.3) {
      var c2 = best.corners;
      [[2.5, 3], [1, 1.5]].forEach(function (st) { c2 = climb(c2, scorer(white(st[0] * size * 2), AP, AN), st[1] * size * 2, st[1] * size * 0.2).c; });
      var r2 = fine(c2);
      best.all = r2 >= best.fit - 0.08;
      if (best.all) best = { corners: c2, fit: r2, all: true };
    }
    return best;
  }

  /** BMW's eDrive blue (a plug-in hybrid's rings in Hybrid and Electric mode; Eco Pro's). */
  function isBlue(r, g, b) { return b >= 95 && b - r >= 45 && b >= g - 14; }
  /**
   * The photo with BMW's blue lines made white, so snap() and shapeGuess() find a dash whose rings are blue (1.9.123, a
   * customer's 530e, Dec 24 2026). Only lines: a blue area (the map) is brighter than what is round it nowhere but its edge.
   */
  function blueAsWhite(img) {
    var w = img.w, h = img.h, c = px(img), d = img.data, x, y, i, o, out = new Uint8ClampedArray(w * h * 3), R = Math.max(4, Math.round(w * 0.008));
    var acc = new Float64Array((w + 1) * (h + 1));
    for (y = 0; y < h; y++) { var row = 0; for (x = 0; x < w; x++) { i = (y * w + x) * c; row += Math.max(d[i], d[i + 1], d[i + 2]); acc[(y + 1) * (w + 1) + x + 1] = acc[y * (w + 1) + x + 1] + row; } }
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
      i = (y * w + x) * c; o = (y * w + x) * 3;
      var r = d[i], g = d[i + 1], b = d[i + 2], v;
      if (isBlue(r, g, b)) {
        var x0 = Math.max(0, x - R), x1 = Math.min(w, x + R + 1), y0 = Math.max(0, y - R), y1 = Math.min(h, y + R + 1);
        var mean = (acc[y1 * (w + 1) + x1] - acc[y0 * (w + 1) + x1] - acc[y1 * (w + 1) + x0] + acc[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0));
        v = Math.max(0, Math.max(r, g, b) - mean) * 2.2;
        out[o] = out[o + 1] = out[o + 2] = v;
      } else { out[o] = r; out[o + 1] = g; out[o + 2] = b; }
    }
    return { w: w, h: h, data: out, rgb: true };
  }
  /** How well the points sit on the photo's white at these corners (for tests). */
  function fitScore(img, corners, posB64, negB64, sg) {
    var P = pts(posB64), N = pts(negB64), size = Math.hypot(corners[1][0] - corners[0][0], corners[1][1] - corners[0][1]) / PW;
    var wi = whiteImage(img, corners, (sg || 1) * size * 2), hh = homography(PANEL, corners), s = 0, o = 0, k, q;
    for (k = 0; k < P.length; k++) { q = map(hh, P[k][0], P[k][1]); s += wsample(wi, q[0], q[1]); }
    for (k = 0; k < N.length; k++) { q = map(hh, N[k][0], N[k][1]); o += wsample(wi, q[0], q[1]); }
    return [s / P.length, o / N.length];
  }

  /**
   * Where the dash probably is, found by its shape (for daylight photos, where the screen's glow doesn't stand out): BMW's
   * dial rings (dash_ref.js POS) tried over the photo made small, at every place and size, straight on; the best fit.
   */
  function shapeGuess(img, ref) {
    var c = px(img), d = img.data, cw = 240, ds = img.w / cw, w = cw, h = Math.floor(img.h / ds), i, x, y;
    // the photo's white, each cell the most white within it (thin lines kept)
    var hist = new Uint32Array(256), n = 0;
    for (i = 0; i < img.w * img.h; i += 7) { var o = i * c, a = Math.min(d[o], d[o + 1], d[o + 2]), b = Math.max(d[o], d[o + 1], d[o + 2]); if (b - a < 60) { hist[a]++; n++; } }
    var k = 255, acc = 0; while (k > 0 && acc < n * 0.004) acc += hist[k--];
    var top = Math.max(90, k), lo = 108 * top / 240, span = 62 * top / 240, v = new Float32Array(w * h);
    for (y = 0; y < img.h; y++) {
      var cy = Math.min(h - 1, Math.floor(y / ds));
      for (x = 0; x < img.w; x++) {
        var q = (y * img.w + x) * c, mn = Math.min(d[q], d[q + 1], d[q + 2]), sat = Math.max(d[q], d[q + 1], d[q + 2]) - mn;
        if (mn <= lo || sat > 100) continue;
        var wv = Math.min(1, (mn - lo) / span) * Math.min(1, Math.max(0, 1 - (sat - 70) / 60)), ci = cy * w + Math.min(w - 1, Math.floor(x / ds));
        if (wv > v[ci]) v[ci] = wv;
      }
    }
    v = gauss(v, w, h, 0.8);
    var P = pts(ref.POS).filter(function (p, j) { return j % 3 === 0; }), N = pts(ref.NEG).filter(function (p, j) { return j % 10 === 0; });
    var best = -1e9, bc = null;
    for (var sc = 0; sc < 16; sc++) {
      var Wp = w * 0.3 * Math.pow(1.1 / 0.3, sc / 15), f = Wp / PW, Hp = PH * f;
      for (var ty = -Hp * 0.1; ty < h - Hp * 0.6; ty += 2) for (var tx = -Wp * 0.1; tx < w - Wp * 0.9; tx += 2) {
        var sP = 0, sN = 0, j;
        for (j = 0; j < P.length; j++) sP += sample(v, w, h, tx + P[j][0] * f, ty + P[j][1] * f);
        if (sP / P.length < 0.15) continue;
        for (j = 0; j < N.length; j++) sN += sample(v, w, h, tx + N[j][0] * f, ty + N[j][1] * f);
        var sc2 = sP / P.length - sN / N.length;
        if (sc2 > best) { best = sc2; bc = [tx, ty, Wp, Hp]; }
      }
    }
    if (!bc) return null;
    return [[bc[0], bc[1]], [bc[0] + bc[2], bc[1]], [bc[0] + bc[2], bc[1] + bc[3]], [bc[0], bc[1] + bc[3]]].map(function (p) { return [p[0] * ds, p[1] * ds]; });
  }

  /**
   * The photo flattened to the panel, at `scale` (1: 1920 x 720): its smallest and largest channel per pixel (BMW's white
   * has both high; a colour has them apart), and the colour itself (for the preview).
   */
  function flatten(img, corners, scale) {
    scale = scale || 1;
    var W = Math.round(PW * scale), H = Math.round(PH * scale), hh = toPhoto(corners), c = px(img), d = img.data, iw = img.w, ih = img.h;
    var mn = new Uint8Array(W * H), mx = new Uint8Array(W * H), rgb = new Uint8Array(W * H * 3);
    for (var y = 0; y < H; y++) {
      var Y = (y + 0.5) / scale;
      for (var x = 0; x < W; x++) {
        var X = (x + 0.5) / scale, w = hh[6] * X + hh[7] * Y + hh[8];
        var u = (hh[0] * X + hh[1] * Y + hh[2]) / w - 0.5, v = (hh[3] * X + hh[4] * Y + hh[5]) / w - 0.5, o = y * W + x;
        if (u < 0 || v < 0 || u >= iw - 1 || v >= ih - 1) continue;
        var ix = u | 0, iy = v | 0, fx = u - ix, fy = v - iy, i0 = (iy * iw + ix) * c, i1 = i0 + iw * c;
        var a = (1 - fx) * (1 - fy), b = fx * (1 - fy), e = (1 - fx) * fy, f = fx * fy;
        var r = d[i0] * a + d[i0 + c] * b + d[i1] * e + d[i1 + c] * f;
        var g = d[i0 + 1] * a + d[i0 + c + 1] * b + d[i1 + 1] * e + d[i1 + c + 1] * f;
        var bl = d[i0 + 2] * a + d[i0 + c + 2] * b + d[i1 + 2] * e + d[i1 + c + 2] * f;
        mn[o] = Math.min(r, g, bl); mx[o] = Math.max(r, g, bl); rgb[o * 3] = r; rgb[o * 3 + 1] = g; rgb[o * 3 + 2] = bl;
      }
    }
    return { w: W, h: H, scale: scale, mn: mn, mx: mx, rgb: rgb };
  }

  /** The parts of the panel never coloured (as tools/gen_tint_mask.py): at panel x, y. */
  var MID = [[584, 128], [540, 385], [752, 612], [1168, 612], [1380, 385], [1336, 128]];
  function inPoly(pts, x, y) {
    var ins = false;
    for (var i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      var xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) ins = !ins;
    }
    return ins;
  }
  function cutOut(x, y) {
    return inPoly(MID, x, y) ||                                          // the middle (map, badge)
      (y < 130 && x > 750 && x < 1172) ||                                // the camera housing, LEDs
      y >= 652 ||                                                        // the bottom strip
      (y > 300 && y < 450 && x > 450 && x < 720) ||                      // the big speed (further left and lower on the 160 mph dashes)
      (y > 585 && x > 720 && x < 1200) ||                                // the warning lights under the middle (seat belt, doors)
      (y > 310 && y < 410 && x > 1200 && x < 1580) ||                    // the gear letter (further right on some dashes: an M340i's)
      Math.hypot(x - 537, y - 607) < 58 ||                               // the speed limit sign
      Math.hypot(x - 1268, y - 622) < 32 ||                              // the check-control triangle
      y < hoodY(x) - 4;                                                  // under the hood: nothing seen
  }

  /** How bright BMW's white is in this photo: the line art's level, so a darker or brighter photo picks out the same. */
  function whiteLevel(fl) {
    if (fl.top) return fl.top;
    var hist = new Uint32Array(256), n = 0, s = fl.scale;
    for (var y = 0; y < fl.h; y += 2) for (var x = 0; x < fl.w; x += 2) {
      var o = y * fl.w + x; if (cutOut((x + 0.5) / s, (y + 0.5) / s)) continue;
      if (fl.mx[o] - fl.mn[o] > 60) continue; hist[fl.mn[o]]++; n++;
    }
    var k = 255, acc = 0; while (k > 0 && acc < n * 0.004) acc += hist[k--];
    fl.top = Math.max(90, k);
    return fl.top;
  }

  /**
   * The numbers to cover whole (1.9.122, the owner, Dec 24 2026: "it still misses some parts of the numbers"): boxes on the
   * panel, [{ x, y, hx, hy }] centre and half sizes. The marks by BMW's rings (the dials' and the small gauges' numbers, not
   * menus in the middle), and each number found or tapped (paths: lists of [x, y]), also where the mask is cut out (a
   * diesel's 6 by the camera housing).
   */
  function numberBoxes(fl, marks, ref, paths) {
    var ln = lines(ref), out = [];
    function nearRing(x, y) {
      var cx = Math.round(x / 2), cy = Math.round(y / 2);
      for (var b = -50; b <= 50; b += 2) for (var a = -50; a <= 50; a++) { var X = cx + a, Y = cy + b; if (a * a + b * b <= 2500 && X >= 0 && X < MW && Y >= 0 && Y < MH && ln[Y * MW + X]) return true; }
      return false;
    }
    marks.forEach(function (m) {
      if (m.h < 16 || m.h > 44 || m.w > 100 || m.y > 640 || cutOut(m.x, m.y) || !nearRing(m.x, m.y)) return;
      out.push({ x: m.x, y: m.y, hx: m.w / 2 + 3, hy: m.h / 2 + 3 });
    });
    (paths || []).forEach(function (p) { (p || []).forEach(function (q) {
      if (out.some(function (b) { return Math.abs(b.x - q[0]) < b.hx && Math.abs(b.y - q[1]) < b.hy; })) return;
      var bm = null; marks.forEach(function (m) { if (m.h <= 48 && m.w <= 100 && Math.abs(m.x - q[0]) < 20 && Math.abs(m.y - q[1]) < 14) bm = m; });
      out.push(bm ? { x: bm.x, y: bm.y, hx: bm.w / 2 + 3, hy: bm.h / 2 + 3 } : { x: q[0], y: q[1], hx: 24, hy: 18 });
    }); });
    return out;
  }
  /** How far past its strokes a number's colour reaches (panel px): a line-up a little off in the car still covers it. */
  var PAD = 7;
  /** Each number's strokes picked out against what is round them (a faint one too), grown by PAD, its gaps filled: into m. */
  function padNumbers(fl, m, boxes, level) {
    var W = PW, H = PH;
    boxes.forEach(function (b) {
      var x0 = Math.max(0, Math.floor(b.x - b.hx)), x1 = Math.min(W - 1, Math.ceil(b.x + b.hx)), y0 = Math.max(0, Math.floor(b.y - b.hy)), y1 = Math.min(H - 1, Math.ceil(b.y + b.hy)), x, y, o, v = [];
      for (y = y0; y <= y1; y++) for (x = x0; x <= x1; x++) v.push(fl.mn[y * W + x]);
      v.sort(function (p, q) { return p - q; });
      var bg = v[Math.floor(v.length * 0.25)], pk = v[Math.floor(v.length * 0.97)];
      if (pk - bg < 40 || pk < whiteLevel(fl) * 0.45) return;             // nothing white there (a number this mode doesn't show)
      var th = bg + (pk - bg) * (0.42 - (level || 0) * 0.12), g = PAD, X0 = Math.max(0, x0 - g - 2), X1 = Math.min(W - 1, x1 + g + 2), Y0 = Math.max(0, y0 - g - 2), Y1 = Math.min(H - 1, y1 + g + 2), w = X1 - X0 + 1, h = Y1 - Y0 + 1, d = new Uint8Array(w * h);
      for (y = y0; y <= y1; y++) for (x = x0; x <= x1; x++) {
        o = y * W + x; if (fl.mn[o] < th || fl.mx[o] - fl.mn[o] > 90) continue;
        for (var j = -g; j <= g; j++) for (var i = -g; i <= g; i++) {
          if (i * i + j * j > g * g + 1) continue; var xx = x + i - X0, yy = y + j - Y0; if (xx >= 0 && xx < w && yy >= 0 && yy < h) d[yy * w + xx] = 1;
        }
      }
      for (y = 0; y < h; y++) for (x = 0; x < w; x++) if (d[y * w + x]) m[(y + Y0) * W + x + X0] = 1;
    });
  }

  /**
   * The mask (960 x 360, 0..255) from the flattened photo (full size). level: -1..1 from the owner's slider (more or less
   * coloured), 0 = as found. As tools/gen_tint_mask.py: white, not coloured, then grown by 2 px and softened; the numbers
   * (boxes: numberBoxes) covered whole.
   */
  function makeMask(fl, level, boxes) {
    if (fl.scale !== 1) throw new Error('makeMask needs the full-size panel');
    var top = whiteLevel(fl);
    // the built-in mask's numbers (108, 62) were for a photo whose white was ~240: in step with this photo's
    var lo = 108 * top / 240 - (level || 0) * 45, span = 62 * top / 240;
    var W = PW, H = PH, m = new Float32Array(W * H), x, y, o;
    for (y = 0; y < H; y++) for (x = 0; x < W; x++) {
      o = y * W + x; if (cutOut(x + 0.5, y + 0.5)) continue;
      var a = fl.mn[o], sat = fl.mx[o] - a;
      var wv = Math.min(1, Math.max(0, (a - lo) / span)) * Math.min(1, Math.max(0, 1 - (sat - 70) / 60));
      m[o] = wv;
    }
    longLines(fl, m, lo + span * 0.5);
    m = maxFilter(m, W, H, 2);
    if (boxes) padNumbers(fl, m, boxes, level);
    m = gauss(m, W, H, 1.6);
    var out = new Uint8Array(MW * MH);
    for (y = 0; y < MH; y++) for (x = 0; x < MW; x++) {
      o = (y * 2) * W + x * 2;
      var v = (m[o] + m[o + 1] + m[o + W] + m[o + W + 1]) / 4 * 1.4;
      out[y * MW + x] = Math.round(Math.min(1, v) * 255);
    }
    return ringEdge(out);
  }
  /**
   * The long thin lines BMW draws under the big speed and the gear letter, and out from the rings along the bottom: whole,
   * also where the digits, the map and the warning lights are cut out (1.9.127: a photo mask coloured only their ends).
   * Only a straight white line at least LONG px long and thin is taken, with its white further along; the speed limit sign and
   * the check-control triangle still cut it.
   */
  var LONG = 110, LINES_AT = [[270, 740, 322, 446], [1190, 1665, 322, 446], [596, 870, 596, 651], [1050, 1420, 596, 651]];
  function longLines(fl, m, th) {
    var W = PW;
    function wh(x, y) { var o = y * W + x; return y >= 0 && y < PH && fl.mn[o] >= th && fl.mx[o] - fl.mn[o] < 70; }
    function thin(x, y) { return (wh(x, y) || wh(x, y - 1) || wh(x, y + 1)) && !wh(x, y - 9) && !wh(x, y + 9); }
    LINES_AT.forEach(function (b, bi) {
      var best = null, x, y, sl, mid = (b[0] + b[1]) / 2;
      function at(l, X) { return Math.round(l.y + l.sl * 0.01 * (X - mid)); }
      // a nearly level line: the longest white run along it, thin (dark 9 px above and below)
      for (sl = -3; sl <= 3; sl++) for (y = b[2] + 10; y < b[3] - 2; y++) {
        var run = 0, x0 = 0, gap = 0, l = { y: y, sl: sl };
        for (x = b[0]; x <= b[1] + 4; x++) {
          var Y = at(l, x);
          if (x <= b[1] && Y > b[2] && Y < b[3] && thin(x, Y)) { if (!run) x0 = x; run++; gap = 0; }
          else if (run && ++gap > 3) { if (run >= LONG && (!best || run > best.run)) best = { run: run, y: y, sl: sl, x0: x0, x1: x - gap }; run = 0; gap = 0; }
        }
      }
      if (!best) return;
      function paint(X, c) {
        for (var yy = c - 4; yy <= c + 4; yy++) {
          if (Math.hypot(X - 537, yy - 607) < 58 || Math.hypot(X - 1268, yy - 622) < 32 || yy >= 652) continue;
          var o = yy * W + X; if (fl.mn[o] >= th * 0.7 && fl.mx[o] - fl.mn[o] < 70) m[o] = 1;
        }
      }
      for (x = b[0]; x <= b[1]; x++) { var c = at(best, x); if (!wh(x, c - 10) && !wh(x, c + 10)) paint(x, c); }     // not a digit, a sign
      // along the bottom BMW's line steps up towards the middle: followed from each end
      if (bi > 1) [-1, 1].forEach(function (dir) {
        var c2 = at(best, dir < 0 ? best.x0 : best.x1), miss = 0;
        for (var X = dir < 0 ? best.x0 : best.x1; X >= b[0] && X <= b[1] && miss <= 3; X += dir) {
          var hit = null;
          [0, -1, 1, -2, 2, -3, 3].forEach(function (d) { if (hit === null && c2 + d > b[2] - 6 && c2 + d < b[3] && thin(X, c2 + d)) hit = c2 + d; });
          if (hit === null) { miss++; continue; }
          miss = 0; c2 = hit; paint(X, c2);
        }
      });
    });
  }
  // the middle of each dial's ring on the panel (the same on every dash seen: dash_ref.js, where the ticks and numbers are in too)
  var RINGS = [
    [[718, 48], [583, 62], [459, 74], [336, 99], [233, 162], [151, 236], [107, 295], [89, 343], [93, 391], [123, 453], [185, 542], [254, 620], [288, 641], [500, 645]],
    [[1204, 48], [1351, 60], [1495, 78], [1591, 103], [1666, 158], [1769, 244], [1817, 302], [1831, 343], [1824, 391], [1790, 459], [1731, 549], [1676, 620], [1645, 640], [1275, 643]]];
  /**
   * The rings' colour carried EDGE px further out (1.9.127, a 1 Series customer and the owner's X3 M, Dec 25 2026: a pale edge
   * 5 to 6 px wide, 8 at most, along the outside of BMW's rings, too faint for the mask). Outwards only: inside are the red
   * zone and the fades' band. Where a ring has no colour (the red zone) none is added. The car does the same to masks made
   * before (shared/oem_tint.js ringEdge).
   */
  var EDGE = 8, edgeCache = null;
  function edgeCells() {
    if (edgeCache) return edgeCache;
    var far = 26, best = {}, out = [];
    RINGS.forEach(function (R, d) {
      var cx = d ? 1360 : 560, cy = 350;
      for (var i = 1; i < R.length - 1; i++) {                            // not the last piece: the line along the bottom
        var a = R[i - 1], b = R[i], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy), nx = dy / l, ny = -dx / l;
        if (nx * ((a[0] + b[0]) / 2 - cx) + ny * ((a[1] + b[1]) / 2 - cy) < 0) { nx = -nx; ny = -ny; }
        for (var y = Math.max(0, (Math.min(a[1], b[1]) - far) >> 1); y <= Math.min(MH - 1, (Math.max(a[1], b[1]) + far) >> 1); y++)
          for (var x = Math.max(0, (Math.min(a[0], b[0]) - far) >> 1); x <= Math.min(MW - 1, (Math.max(a[0], b[0]) + far) >> 1); x++) {
            var X = x * 2 + 1, Y = y * 2 + 1, t = Math.max(0, Math.min(1, ((X - a[0]) * dx + (Y - a[1]) * dy) / (l * l)));
            var ex = X - a[0] - dx * t, ey = Y - a[1] - dy * t, dist = Math.hypot(ex, ey), k = y * MW + x;
            if (dist > far || ex * nx + ey * ny < -10 || (best[k] && best[k][0] <= dist)) continue;
            best[k] = [dist, nx, ny];
          }
      }
    });
    Object.keys(best).forEach(function (k) {
      var o = +k, x = o % MW, y = (o - x) / MW, from = [];
      for (var s = 1; s <= EDGE; s++) {
        var X = Math.round(x - best[k][1] * s / 2), Y = Math.round(y - best[k][2] * s / 2), q = Y * MW + X;
        if (X >= 0 && X < MW && Y >= 0 && Y < MH && q !== o && from.indexOf(q) < 0) from.push(q);
      }
      out.push([o, from]);
    });
    edgeCache = out; return out;
  }
  function ringEdge(mask) {
    var src = new Uint8Array(mask);
    edgeCells().forEach(function (c) { var v = src[c[0]]; for (var i = 0; i < c[1].length; i++) if (src[c[1][i]] > v) v = src[c[1][i]]; mask[c[0]] = v; });
    return mask;
  }
  var nearCache = null;
  /** The panel within RING_R px of a ring's middle, 960 x 360. */
  var RING_R = 15;
  function nearRings() {
    if (nearCache) return nearCache;
    var out = new Uint8Array(MW * MH);
    RINGS.forEach(function (R) { for (var i = 1; i < R.length; i++) {
      var a = R[i - 1], b = R[i], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
      for (var y = Math.max(0, (Math.min(a[1], b[1]) - RING_R) >> 1); y <= Math.min(MH - 1, (Math.max(a[1], b[1]) + RING_R) >> 1); y++)
        for (var x = Math.max(0, (Math.min(a[0], b[0]) - RING_R) >> 1); x <= Math.min(MW - 1, (Math.max(a[0], b[0]) + RING_R) >> 1); x++) {
          var X = x * 2 + 1, Y = y * 2 + 1, t = Math.max(0, Math.min(1, ((X - a[0]) * dx + (Y - a[1]) * dy) / l2));
          if (Math.hypot(X - a[0] - dx * t, Y - a[1] - dy * t) <= RING_R) out[y * MW + x] = 1;
        }
    } });
    nearCache = out; return out;
  }
  /**
   * The dials' rings where BMW draws them blue (or null: a white dash), 960 x 360, 0..255. The car's colour can only darken
   * what BMW draws, so blue never becomes another colour: there the car takes the line down to black and draws its own on top
   * (shared/oem_tint.js), black from about 0.1 of this and the colour from about 0.45. The whole ring, its white parts too,
   * so it is one colour however far BMW's blue reaches.
   */
  function blueLines(fl) {
    if (fl.scale !== 1) throw new Error('blueLines needs the full-size panel');
    var near = nearRings(), x, y, o, n = 0, m = new Float32Array(PW * PH), lo = 108 * whiteLevel(fl) / 240;
    for (y = 0; y < 652; y++) for (x = 0; x < PW; x++) {
      if (!near[(y >> 1) * MW + (x >> 1)] ) continue;
      o = y * PW + x; var r = fl.rgb[o * 3], g = fl.rgb[o * 3 + 1], b = fl.rgb[o * 3 + 2];
      if (isBlue(r, g, b) && b >= 130) { m[o] = Math.min(1, (b - 110) / 60); n++; }
      else if (fl.mn[o] > lo && fl.mx[o] - fl.mn[o] < 80) m[o] = Math.min(1, (fl.mn[o] - lo) / 60);
    }
    if (n < 2500) return null;
    m = gauss(maxFilter(m, PW, PH, 1), PW, PH, 2);
    var out = new Uint8Array(MW * MH);
    for (y = 0; y < MH; y++) for (x = 0; x < MW; x++) { o = (y * 2) * PW + x * 2; out[y * MW + x] = Math.round(Math.min(1, (m[o] + m[o + 1] + m[o + PW] + m[o + PW + 1]) / 4) * 255); }
    return out;
  }
  function maxFilter(g, w, h, r) {
    var t = new Float32Array(w * h), o = new Float32Array(w * h), x, y, k, v;
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) { v = 0; for (k = -r; k <= r; k++) { var xx = x + k; if (xx >= 0 && xx < w && g[y * w + xx] > v) v = g[y * w + xx]; } t[y * w + x] = v; }
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) { v = 0; for (k = -r; k <= r; k++) { var yy = y + k; if (yy >= 0 && yy < h && t[yy * w + x] > v) v = t[yy * w + x]; } o[y * w + x] = v; }
    return o;
  }
  function gauss(g, w, h, sg) {
    var r = Math.ceil(sg * 3), ker = [], s = 0, k, x, y;
    for (k = -r; k <= r; k++) { var e = Math.exp(-k * k / (2 * sg * sg)); ker.push(e); s += e; }
    ker = ker.map(function (e) { return e / s; });
    var t = new Float32Array(w * h), o = new Float32Array(w * h);
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) { var a = 0; for (k = -r; k <= r; k++) { var xx = Math.min(w - 1, Math.max(0, x + k)); a += g[y * w + xx] * ker[k + r]; } t[y * w + x] = a; }
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) { var b = 0; for (k = -r; k <= r; k++) { var yy = Math.min(h - 1, Math.max(0, y + k)); b += t[yy * w + x] * ker[k + r]; } o[y * w + x] = b; }
    return o;
  }

  // ---- the numbers -------------------------------------------------------------------------------------------------------
  /**
   * The white marks that look like a dial's numbers: the line art's pieces after the digits of each number are joined,
   * number-sized and not touching the outlines. BMW's outlines and ticks (dash_ref.js LINES) are taken away first, so a
   * number touching its tick still comes out. [{ x, y, w, h }] centres on the panel.
   */
  function numberMarks(fl, ref) {
    var W = fl.w, H = fl.h, top = whiteLevel(fl), th = top * 0.62, b = new Uint8Array(W * H), x, y, o, ln = ref && ref.LINES ? lines(ref) : null;
    for (y = 0; y < H; y++) for (x = 0; x < W; x++) {
      o = y * W + x;
      b[o] = fl.mn[o] > th && fl.mx[o] - fl.mn[o] < 80 && y >= hoodY(x) && !(ln && ln[(y >> 1) * MW + (x >> 1)]) ? 1 : 0;
    }
    // the digits of one number joined (a few px across), not the gaps between numbers
    var j = new Uint8Array(W * H);
    for (y = 0; y < H; y++) for (x = 0; x < W; x++) { if (!b[y * W + x]) continue; for (var k = -5; k <= 5; k++) { var xx = x + k; if (xx >= 0 && xx < W) j[y * W + xx] = 1; } }
    var lab = new Int32Array(W * H), stack = new Int32Array(W * H), marks = [], n = 0;
    for (var i = 0; i < W * H; i++) {
      if (!j[i] || lab[i]) continue;
      n++; var sp = 0, x0 = W, x1 = 0, y0 = H, y1 = 0, cnt = 0, sx = 0, sy = 0; stack[sp++] = i; lab[i] = n;
      while (sp) {
        var p = stack[--sp], px0 = p % W, py0 = (p - px0) / W; cnt++;
        if (b[p]) { sx += px0; sy += py0; }
        if (px0 < x0) x0 = px0; if (px0 > x1) x1 = px0; if (py0 < y0) y0 = py0; if (py0 > y1) y1 = py0;
        if (px0 > 0 && j[p - 1] && !lab[p - 1]) { lab[p - 1] = n; stack[sp++] = p - 1; }
        if (px0 < W - 1 && j[p + 1] && !lab[p + 1]) { lab[p + 1] = n; stack[sp++] = p + 1; }
        if (py0 > 0 && j[p - W] && !lab[p - W]) { lab[p - W] = n; stack[sp++] = p - W; }
        if (py0 < H - 1 && j[p + W] && !lab[p + W]) { lab[p + W] = n; stack[sp++] = p + W; }
      }
      var bw = x1 - x0 + 1, bh = y1 - y0 + 1;
      if (bh < 14 || bh > 60 || bw < 12 || bw > 130) continue;
      var on = 0; for (var yy = y0; yy <= y1; yy++) for (var xx2 = x0; xx2 <= x1; xx2++) on += b[yy * W + xx2];
      var fill = on / (bw * bh); if (fill < 0.12 || fill > 0.92) continue;     // bold numbers in a soft photo fill most of their box
      marks.push({ x: (x0 + x1 + 1) / 2, y: (y0 + y1 + 1) / 2, w: bw, h: bh });
    }
    return marks;
  }
  /** The centre of the white within r of (x, y) on the flattened photo (as tools/gen_tint_mask.py's refine), or null. */
  function whiteCentre(fl, x, y, r) {
    var th = whiteLevel(fl) * 0.6, sx = 0, sy = 0, sw = 0;
    for (var yy = Math.max(0, Math.round(y - r)); yy < Math.min(fl.h, Math.round(y + r)); yy++)
      for (var xx = Math.max(0, Math.round(x - r)); xx < Math.min(fl.w, Math.round(x + r)); xx++) {
        var o = yy * fl.w + xx, v = fl.mn[o] - th; if (v <= 0 || fl.mx[o] - fl.mn[o] > 80) continue; sx += xx * v; sy += yy * v; sw += v;
      }
    return sw > 0 ? [sx / sw, sy / sw] : null;
  }
  /**
   * A dial's numbers in order, from the owner's taps on its 0 and its top number (panel x, y) and the dial's pivot. The
   * numbers go round the pivot from the 0 to the top one the outer way (the speedo by its left, the rev counter by its
   * right), each close to the last in distance from the pivot: of the marks (numberMarks) on that way round, the longest
   * such chain from the 0 to the top. Where a step is two or more numbers long (a number touching its tick is no clean
   * mark) the missing ones go in between, at the centre of the white there.
   * The needles' path: [[fraction, x, y]] with the numbers evenly apart (as BMW's are in value). null if not found.
   */
  function dialPath(fl, marks, tap0, tapTop, pivot, ref) {
    function nearMark(t, r) { var bi = -1, bd = r; marks.forEach(function (m, i) { var d = Math.hypot(m.x - t[0], m.y - t[1]); if (d < bd) { bd = d; bi = i; } }); return bi; }
    function at(t) { var i = nearMark(t, 60); if (i >= 0) return [marks[i].x, marks[i].y, i]; var c = whiteCentre(fl, t[0], t[1], 36); return c ? [c[0], c[1], -1] : null; }
    var S = at(tap0), E = at(tapTop);
    if (!S || !E || Math.hypot(S[0] - E[0], S[1] - E[1]) < 100) return null;
    function ang(q) { return Math.atan2(q[1] - pivot[1], q[0] - pivot[0]); }
    function rad(q) { return Math.hypot(q[0] - pivot[0], q[1] - pivot[1]); }
    // the way round: through the left (180 degrees) for a dial left of the middle, through the right (0) for one right of it
    var a0 = ang(S), a1 = ang(E), left = pivot[0] < PW / 2;
    function norm(x) { while (x < 0) x += 2 * Math.PI; while (x >= 2 * Math.PI) x -= 2 * Math.PI; return x; }
    var ccwSweep = norm(a1 - a0), outer = left ? Math.PI : 0, viaCcw = norm(outer - a0) < ccwSweep, dir = viaCcw ? 1 : -1, sweep = viaCcw ? ccwSweep : 2 * Math.PI - ccwSweep;
    function t(q) { return norm(dir * (ang(q) - a0)); }
    // the dial's ring (dash_ref.js, the same on every dash): its numbers sit inside it, the fuel and oil gauges outside
    var ringAt = null;
    if (ref && ref.POS) {
      var bins = new Float32Array(72);
      pts(ref.POS).forEach(function (q) {
        if ((q[0] < PW / 2) !== left) return;
        var b = Math.floor(norm(ang(q)) / (2 * Math.PI) * 72) % 72; bins[b] = Math.max(bins[b], rad(q));
      });
      // the bins with no ring point (the ring's bottom, left out of dash_ref.js): between the nearest either side
      var filled = Array.prototype.slice.call(bins);
      for (var bi = 0; bi < 72; bi++) {
        if (bins[bi]) continue;
        var lo = 1, hi = 1; while (lo < 72 && !bins[(bi - lo + 72) % 72]) lo++; while (hi < 72 && !bins[(bi + hi) % 72]) hi++;
        if (lo < 72 && hi < 72) filled[bi] = bins[(bi - lo + 72) % 72] + (bins[(bi + hi) % 72] - bins[(bi - lo + 72) % 72]) * lo / (lo + hi);
      }
      ringAt = function (q) { return filled[Math.floor(norm(ang(q)) / (2 * Math.PI) * 72) % 72] || 0; };
    }
    function inside(q) { if (!ringAt) return true; var R = ringAt(q), r = rad(q); return !R || (r < R - 8 && r > R - 190); }
    var nodes = [{ x: S[0], y: S[1], t: 0 }];
    marks.forEach(function (m, i) { if (i === S[2] || i === E[2] || !inside([m.x, m.y])) return; var tt = t([m.x, m.y]); if (tt > 0.02 && tt < sweep - 0.02) nodes.push({ x: m.x, y: m.y, t: tt }); });
    nodes.sort(function (p, q) { return p.t - q.t; });
    nodes.push({ x: E[0], y: E[1], t: sweep });
    // the longest chain from the 0 to the top one: each step a whole number (1..3) of the last step's number spacing (within
    // a third), turning by under 50 degrees a number; the steps of more than one number get the missing ones in between
    var n = nodes.length, i, j, k;
    function dist(p, q) { return Math.hypot(nodes[p].x - nodes[q].x, nodes[p].y - nodes[q].y); }
    function dirOf(p, q) { return Math.atan2(nodes[q].y - nodes[p].y, nodes[q].x - nodes[p].x); }
    // st[j][i]: the best chain ending j -> i: { len, cost, unit, from }
    var st = [];
    for (j = 0; j < n; j++) st.push(new Array(n));
    // one number's spacing: the usual distance from a mark on the way round to its nearest neighbour there
    var nnd = [];
    for (i = 0; i < n; i++) { var bd = 1e9; for (j = 0; j < n; j++) if (j !== i) bd = Math.min(bd, dist(i, j)); if (bd >= 60 && bd <= 200) nnd.push(bd); }
    if (nnd.length < 2) return null;
    nnd.sort(function (p, q) { return p - q; });
    var unit = nnd[Math.floor(nnd.length / 2)];
    for (i = 1; i < n; i++) {
      var d0 = dist(0, i), m0 = Math.round(d0 / unit);
      if (m0 >= 1 && m0 <= 3 && Math.abs(d0 / m0 / unit - 1) < 0.3 && nodes[i].t > 0) st[0][i] = { len: 2, cost: Math.abs(d0 / m0 / unit - 1), m: m0, from: -1 };
    }
    for (j = 1; j < n; j++) for (i = j + 1; i < n; i++) {
      if (nodes[i].t <= nodes[j].t) continue;
      var d = dist(j, i), mult = Math.round(d / unit), dev = Math.abs(d / Math.max(1, mult) / unit - 1);
      if (mult < 1 || mult > 3 || dev > 0.3) continue;
      var di = dirOf(j, i);
      for (k = 0; k < j; k++) {
        var s0 = st[k][j]; if (!s0) continue;
        var tu = di - dirOf(k, j); while (tu > Math.PI) tu -= 2 * Math.PI; while (tu < -Math.PI) tu += 2 * Math.PI;
        if (Math.abs(tu) > 0.6 * (mult + s0.m) / 2) continue;
        var cand = { len: s0.len + 1, cost: s0.cost + Math.abs(tu) + dev, m: mult, from: k };
        var cur = st[j][i]; if (!cur || cand.len > cur.len || (cand.len === cur.len && cand.cost < cur.cost)) st[j][i] = cand;
      }
    }
    var bj = -1;
    for (j = 0; j < n - 1; j++) { var e = st[j][n - 1]; if (e && (bj < 0 || e.len > st[bj][n - 1].len || (e.len === st[bj][n - 1].len && e.cost < st[bj][n - 1].cost))) bj = j; }
    if (bj < 0) return null;
    var idx = [n - 1], cj = bj, ci = n - 1;
    while (cj >= 0) { idx.unshift(cj); var f0 = st[cj][ci].from; ci = cj; cj = f0; }
    var path = idx.map(function (q) { return [nodes[q].x, nodes[q].y]; });
    var steps = [];
    for (k = 1; k < path.length; k++) steps.push(Math.hypot(path[k][0] - path[k - 1][0], path[k][1] - path[k - 1][1]));
    var med = unit;
    var full = [path[0]];
    for (k = 1; k < path.length; k++) {
      var A = path[k - 1], B = path[k], mm = Math.max(1, Math.round(steps[k - 1] / med));
      for (var q = 1; q < mm; q++) {
        // in between round the pivot (angle and distance from it each in step)
        var f = q / mm, ta = ang(A), tb = ta + dir * norm(dir * (ang(B) - ta)), aa = ta + (tb - ta) * f, ra = rad(A) + (rad(B) - rad(A)) * f;
        var g = [pivot[0] + ra * Math.cos(aa), pivot[1] + ra * Math.sin(aa)], w = whiteCentre(fl, g[0], g[1], med * 0.3);
        full.push(w && Math.hypot(w[0] - g[0], w[1] - g[1]) < med * 0.3 ? w : g);
      }
      full.push(B);
    }
    if (full.length < 3 || full.length > 25) return null;
    var nn = full.length - 1;
    return full.map(function (q, kk) { return [Math.round(kk / nn * 1e4) / 1e4, Math.round(q[0] * 10) / 10, Math.round(q[1] * 10) / 10]; });
  }

  // ---- dials BMW draws the same on many cars -----------------------------------------------------------------------------
  // the numbers' places on the dial layouts seen so far (the rings are the same on all of them): ours (an X3 M, 200 mph and
  // 8k), and the 160 mph speedo and 7k rev counter of a customer's M340i (Dec 19 2026), whose speedo a customer's 330e
  // shares number for number (Dec 20 2026). A photo whose numbers sit on one of them needs no marking.
  var PRESETS = {
    speed: [
      { nums: '0 20 40 60 80 100 120 140 160 180 200', pts: [[444, 583], [342, 583], [276, 515], [220, 427], [186, 342], [246, 253], [322, 189], [410, 140], [510, 116], [610, 102], [704, 99]] },
      { nums: '0 10 20 40 60 80 120 160', pts: [[390, 586], [286, 558], [204, 457], [160, 338], [249, 225], [368, 141], [527, 107], [699, 94]] }],
    rev: [
      { nums: '0 1 2 3 4 5 6 7 8', pts: [[1491, 580], [1608, 558], [1678, 453], [1724, 341], [1672, 246], [1578, 173], [1465, 129], [1346, 107], [1217, 102]] },
      { nums: '0 1 2 3 4 5 6 7', pts: [[1553, 567], [1667, 533], [1729, 431], [1733, 320], [1696, 224], [1573, 140], [1440, 107], [1287, 97]] },
      // a 1 Series and a 530e in Sport (Dec 25 2026): their 0 is further out than the 340i's
      { nums: '0 1 2 3 4 5 6 7', pts: [[1528, 597], [1646, 560], [1719, 451], [1768, 335], [1677, 217], [1545, 137], [1377, 102], [1199, 88]] }]
  };
  /**
   * The dial layout (PRESETS) this photo's dial has: the one with a number on (nearly) every place, each place moved onto the
   * number there. { nums, pts } or null. A layout with more numbers wins a tie (its places include the other's). On the
   * photos so far the right layout scores 0.78 to 1, the wrong ones 0.41 at most: 0.7 to count.
   */
  function presetDial(fl, marks, which) {
    var best = null;
    PRESETS[which].forEach(function (pr) {
      var got = 0, pts = pr.pts.map(function (q) {
        var bi = -1, bd = 22;
        marks.forEach(function (m, i) { var d = Math.hypot(m.x - q[0], m.y - q[1]); if (d < bd) { bd = d; bi = i; } });
        if (bi >= 0) { got++; return [marks[bi].x, marks[bi].y]; }
        // a number run into its label ("0 mph") or its tick: the white at the place
        var w = whiteCentre(fl, q[0], q[1], 20); if (w && Math.hypot(w[0] - q[0], w[1] - q[1]) < 15) { got += 0.75; return w; }
        return q;
      });
      var score = got / pr.pts.length;
      if (score >= 0.7 && (!best || score > best.score + 0.02 || (Math.abs(score - best.score) <= 0.02 && pr.pts.length > best.pts.length))) best = { nums: pr.nums, pts: pts, score: score };
    });
    // the same places with km/h numbers (a customer's 530e: 0 20 40 60 100 140 200 260): its fifth and sixth numbers are as
    // wide as its seventh, where a mph dash has 60 and 80 before its 120
    if (best && which === 'speed' && best.pts.length === 8) {
      var wd = [4, 5, 6].map(function (i) { var w = 0; marks.forEach(function (m) { if (Math.hypot(m.x - best.pts[i][0], m.y - best.pts[i][1]) < 8) w = m.w; }); return w; });
      // against the 40 (two digits) when the seventh isn't shown (Electric mode)
      var w40 = 0; marks.forEach(function (m) { if (Math.hypot(m.x - best.pts[3][0], m.y - best.pts[3][1]) < 8) w40 = m.w; });
      if (wd[0] && wd[1] && w40 && wd[0] > w40 * 1.18 && wd[1] > w40 * 1.18) best.nums = '0 20 40 60 100 140 200 260';
    }
    return best;
  }

  /** A tap on a number (panel x, y): the number's centre (the mark under it, or the centre of the white there), or the tap. */
  function snapTap(fl, marks, t) {
    var bi = -1, bd = 45;
    marks.forEach(function (m, i) { var d = Math.hypot(m.x - t[0], m.y - t[1]); if (d < bd) { bd = d; bi = i; } });
    // a mark much wider than tall a good way from the tap is a number run into its label ("0mph"): the white at the tap
    if (bi >= 0 && !(marks[bi].w > marks[bi].h * 1.8 && bd > 15)) return [marks[bi].x, marks[bi].y];
    return whiteCentre(fl, t[0], t[1], bi >= 0 ? 20 : 30) || t;
  }

  /** The preview: the flattened photo with the colour as the car puts it on (blend min; line: blueLines, drawn on top), RGBA for a canvas. */
  function step(a, b, v) { var t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); }
  function preview(fl, mask, rgb, out, line) {
    var W = fl.w, H = fl.h, s = MW / W;
    out = out || new Uint8ClampedArray(W * H * 4);
    for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) {
      var o = y * W + x, mi = Math.min(MH - 1, Math.floor(y * s)) * MW + Math.min(MW - 1, Math.floor(x * s)), m = mask ? mask[mi] / 255 : 0,
        l = line ? line[mi] / 255 : 0, dk = l ? 1 - step(0.1, 0.4, l) : 1, dr = l ? step(0.45, 0.85, l) : 0;
      for (var k = 0; k < 3; k++) { var t = 255 * (1 - m + m * rgb[k]) * dk; out[o * 4 + k] = Math.max(Math.min(fl.rgb[o * 3 + k], t), 255 * rgb[k] * dr); }
      out[o * 4 + 3] = 255;
    }
    return out;
  }
  /** A hue (0..359) as the car's colour (shared/oem_tint.js hueRgb). */
  function hueRgb(h) {
    function f(n) { var k = (n + h / 60) % 6; return 1 - Math.max(0, Math.min(k, 4 - k, 1)); }
    return [f(5), f(3), f(1)].map(function (v) { return 0.15 + 0.85 * v; });
  }

  var api = { PW: PW, PH: PH, MW: MW, MH: MH, SPEED_MID: SPEED_MID, REV_MID: REV_MID, hoodY: hoodY, homography: homography, toPhoto: toPhoto,
    map: map, outline: outline, guessCorners: guessCorners, flatten: flatten, makeMask: makeMask, numberBoxes: numberBoxes, PAD: PAD, ringEdge: ringEdge, longLines: longLines, whiteLevel: whiteLevel,
    numberMarks: numberMarks, snapTap: snapTap, presetDial: presetDial, snap: snap, shapeGuess: shapeGuess, blueAsWhite: blueAsWhite, blueLines: blueLines, fitScore: fitScore, dialPath: dialPath, preview: preview, hueRgb: hueRgb, cutOut: cutOut };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.DashMask = api;
})(this);
