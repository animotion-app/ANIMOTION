/*
 * card.h - Waze's turn card and arrival box in a picture of the centre screen (BGRA, 1920 x 720), and the two small pictures
 * ANIMOTION's clusters show of them (RGBA, straight alpha). Nothing is read as words: the card is only checked to be that card, so any
 * arrow, roundabout, lane or unit comes as Waze draws it, road signs in their colours.
 *
 * 0.1.0 handed over grey levels and the app did this in JavaScript: 224 and 161 ms a picture in the owner's car (log of Jan 1 2027),
 * with the cluster held up each time. Here it is under 2 ms.
 */
#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define SW 1920
#define SH 720
typedef struct { int x, y, w, h; } rect;
/*
 * Two pages, right-hand drive (the owner's X3 M, his photos of Jan 1 2027):
 *   FULL    Waze over the whole screen: a black (or white) card top right, the arrival box of two lines bottom right
 *   SPLIT   CarPlay's own page with the map, the next turn and the music or the call side by side: a grey tile top left, the arrival
 *           in one line along the map's foot
 * On both Waze's notes (a speed camera, a car on the hard shoulder) come in a black bubble with a coloured sign, over the car's arrow.
 * Each: where the turn's card can reach; where its edge lies in that (FULL: the left one, the map before it; SPLIT: the right one, the
 * black gap after it); a stretch of its ground.
 */
enum { FULL, SPLIT };
typedef struct { int x, y, w, h, e0, e1, gx0, gx1; } place_of;
static const place_of CARD[2] = { { 1212, 0, 580, 460, 4, 50, 110, 550 }, { 0, 0, 640, 460, 576, 616, 200, 560 } };
static const rect BOXES[2] = { { 1230, 560, 560, 156 }, { 640, 638, 1120, 64 } };
enum { PART_MOST = 640 * 460, INK0 = 24, INK1 = 64, MOST_BANDS = 8 };

typedef struct {
    int w, h;                                  /* the part's size */
    const uint8_t *px;                         /* its first pixel in the screen's picture */
    uint8_t g[PART_MOST], a[PART_MOST];            /* grey levels; how much ink */
    int n, light, ground[3];                   /* the lines found; a light card (dark ink); its ground, blue green red */
    int left, top;                             /* the card's edge */
    rect band[MOST_BANDS];
} part;
static part P_turn, P_trip, P_trip_ok;         /* (ok: the last arrival that was whole) */

static void grey(part *p, const uint8_t *screen, int x, int y, int w, int h) {
    p->w = w; p->h = h; p->px = screen + ((size_t)y * SW + x) * 4; p->n = 0;
    for (int j = 0; j < h; j++) { const uint8_t *s = p->px + (size_t)j * SW * 4; for (int i = 0; i < w; i++, s += 4) p->g[j * w + i] = (uint8_t)((29 * s[0] + 150 * s[1] + 77 * s[2]) >> 8); }
    memset(p->a, 0, (size_t)w * h);
}
static int share(const part *p, int x0, int y0, int x1, int y1, double q) {
    unsigned n[256] = { 0 }, s = 0; double k = (double)(x1 - x0) * (y1 - y0) * q;
    for (int y = y0; y < y1; y++) for (int x = x0; x < x1; x++) n[p->g[y * p->w + x]]++;
    for (int v = 0; v < 256; v++) { s += n[v]; if (s >= k) return v; }
    return 255;
}
static int clamp8(double v) { return v < 0 ? 0 : v > 255 ? 255 : (int)(v + 0.5); }
/* The lines of ink between x0 and x1, gaps of `gap` rows closed, each cut to its ink. */
static void bands(part *p, int x0, int x1, int gap) {
    int from = -1, to = -1; p->n = 0;
    for (int y = 0; y <= p->h; y++) {
        int n = 0;
        if (y < p->h) for (int x = x0; x < x1; x++) n += p->a[y * p->w + x] > 90;
        if (n >= 2) { if (from < 0) from = y; to = y + 1; continue; }
        if (from < 0 || (y < p->h && y - to < gap)) continue;
        if (to - from >= 5 && p->n < MOST_BANDS) {
            int l = x1, r = x0;
            for (int j = from; j < to; j++) for (int x = x0; x < x1; x++) if (p->a[j * p->w + x] > 45) { if (x < l) l = x; if (x > r) r = x; }
            l = l > x0 ? l - 1 : l; r = r < x1 - 1 ? r + 1 : r; int t = from > 0 ? from - 1 : from, b = to < p->h ? to + 1 : to;
            p->band[p->n++] = (rect){ l, t, r - l + 1, b - t };
        }
        from = -1;
    }
}
static int near_(int v, int bg) { return v - bg <= 9 && bg - v <= 9; }
static double col(const part *p, int x, int bg) { int n = 0; for (int y = 50; y < 120; y++) n += near_(p->g[y * p->w + x], bg); return n / 70.0; }
static int own(const part *p, int y, int left, int bg) { int n = 0; for (int x = left + 6; x < left + 18; x++) n += near_(p->g[y * p->w + x], bg); return n > 9; }

/* How far its colours are apart (a road sign's are). */
static int chroma(const part *p, int x, int y) {
    const uint8_t *s = p->px + ((size_t)y * SW + x) * 4; int mx = s[0], mn = s[0];
    for (int z = 1; z < 3; z++) { if (s[z] > mx) mx = s[z]; if (s[z] < mn) mn = s[z]; }
    return mx - mn;
}
/* On a light card the white letters in a road sign are the card's own white: ink, where the sign's colour is on all four sides. */
static void sign_letters(part *p, int x0, int x1) {
    for (int i = 0; i < p->n; i++) for (int y = p->band[i].y; y < p->band[i].y + p->band[i].h; y++) for (int x = x0; x < x1; x++) {
        if (p->a[y * p->w + x] > 60 || chroma(p, x, y) > 50) continue;
        static const int go[4][2] = { { 1, 0 }, { -1, 0 }, { 0, 1 }, { 0, -1 } }; int sides = 0;
        for (int d = 0; d < 4; d++) for (int s = 1; s <= 26; s++) { int u = x + go[d][0] * s, v = y + go[d][1] * s; if (u < x0 || u >= x1 || v < 0 || v >= p->h) break; if (chroma(p, u, v) > 50) { sides++; break; } }
        if (sides == 4) p->a[y * p->w + x] = 255;
    }
}

/* The turn card of a page: 1 found (its lines in P_turn.band, the arrow and the distance first), 0 not, why says. */
static int find_turn(const uint8_t *screen, int page, char *why, size_t wn) {
    part *p = &P_turn; const place_of *c = &CARD[page]; grey(p, screen, c->x, c->y, c->w, c->h);
    const int w = c->w, h = c->h, bg = share(p, c->gx0, 30, c->gx1, 190, 0.5); int flat = 0, all = 0; double sum[3] = { 0, 0, 0 };
    for (int y = 30; y < 190; y += 2) for (int x = c->gx0; x < c->gx1; x += 2) { all++; if (near_(p->g[y * w + x], bg)) { flat++; const uint8_t *s = p->px + ((size_t)y * SW + x) * 4; for (int z = 0; z < 3; z++) sum[z] += s[z]; } }
    /* (FULL: any colour, each app has its own card: Waze's black or white, others green) */
    if ((page == FULL ? 0 : bg < 16 || (bg > 110 && bg < 170)) || flat * 10 < all * 6) { snprintf(why, wn, "no flat card, ground %d, %d %% of it", bg, 100 * flat / all); return 0; }
    for (int z = 0; z < 3; z++) p->ground[z] = (int)(sum[z] / flat + 0.5);
    int left = -1, right = w - 16;
    if (page == FULL) {                         /* the map before its edge, the ground after */
        for (int x = c->e0; x <= c->e1 && left < 0; x++) if (col(p, x, bg) > 0.96 && col(p, x + 1, bg) > 0.96 && col(p, x + 3, bg) > 0.96) left = x;
        if (left < 0) { snprintf(why, wn, "no left edge"); return 0; }
        if (left == c->e0 || col(p, left - 4, bg) > 0.6) { snprintf(why, wn, "nothing beside its edge"); return 0; }
    } else {                                    /* the ground, then the gap before the map */
        int e = -1;
        for (int x = c->e0; x <= c->e1 && e < 0; x++) if (col(p, x, bg) < 0.1 && col(p, x + 2, bg) < 0.1) e = x;
        if (e < 0 || e == c->e0 || col(p, e - 8, bg) < 0.9) { snprintf(why, wn, "no right edge, %d", e); return 0; }
        left = e - 585; if (left < 2) left = 2;
        right = e - 12;
        if (col(p, left + 8, bg) < 0.9 || col(p, left + 14, bg) < 0.9) { snprintf(why, wn, "no left margin, edge %d", e); return 0; }
    }
    static uint8_t line[PART_MOST / 400]; memset(line, 0, sizeof line);
    int foot = h, top = 0, strong = 0;          /* its foot, past the thin lines across it (no ink) */
    for (int y = 100; y < h - 4 && foot == h; y++) { if (own(p, y, left, bg)) continue; if (!own(p, y + 1, left, bg) && !own(p, y + 2, left, bg) && !own(p, y + 3, left, bg) && !own(p, y + 4, left, bg)) foot = y; else line[y] = 1; }
    for (int y = 40; y > 1; y--) if (!own(p, y, left, bg)) { top = y + 1; break; }
    if (page == SPLIT && foot == h) { snprintf(why, wn, "no foot"); return 0; }
    p->light = bg > 128;
    /* (lighter than a dark ground, darker than a light one: black letters on a white road sign are no ink) */
    for (int y = top; y < foot; y++) for (int x = left + 20; x < right; x++) { int d = p->light ? bg - p->g[y * w + x] : p->g[y * w + x] - bg; if (d > strong) strong = d; }
    if (strong < 110) { snprintf(why, wn, "an empty card"); return 0; }
    for (int y = top > 8 ? top : 8; y < foot - 2; y++) {
        if (line[y] || line[y - 1] || line[y + 1]) continue;
        for (int x = left + 20; x < right; x++) { int d = p->light ? bg - p->g[y * w + x] : p->g[y * w + x] - bg; if (d > 16) p->a[y * w + x] = (uint8_t)clamp8(255.0 * (d - 10) / (strong * 0.94 - 10)); }
    }
    bands(p, left + 20, right, 6);
    const rect *b = p->band;
    if (!p->n || b->h < 24 || b->h > 120 || b->x - left < INK0 || b->x - left > INK1) { snprintf(why, wn, "no arrow where it stands, %d,%d %dx%d", p->n ? b->x - left : 0, p->n ? b->y : 0, p->n ? b->w : 0, p->n ? b->h : 0); return 0; }
    if (p->light) sign_letters(p, left + 20, right);
    p->left = left; p->top = top;
    snprintf(why, wn, "%s %d,%d to %d, ground %d, ink %d, %d lines", page == FULL ? "full" : "split", left, top, foot, bg, strong, p->n);
    return 1;
}
/* A page's arrival: P_trip.band has the time, then the rest. Its glass shows the map behind it, blurred. */
static int find_trip(const uint8_t *screen, int page, char *why, size_t wn) {
    part *p = &P_trip; const rect *c = &BOXES[page]; grey(p, screen, c->x, c->y, c->w, c->h);
    const int W = c->w, x0 = page == FULL ? 24 : 100, x1 = page == FULL ? W - 30 : W - 100, y0 = page == FULL ? 22 : 4, y1 = c->h - (page == FULL ? 10 : 4), q0 = page == FULL ? x0 : 300, q1 = page == FULL ? 360 : 820;
    const int mid = share(p, x0, y0, x1, y1, 0.5), hi = share(p, q0, y0, q1, y1, 0.985), lo = share(p, q0, y0, q1, y1, 0.015), up = hi - mid >= mid - lo, far = up ? hi - mid : mid - lo;
    if (far < 55) { snprintf(why, wn, "no writing in the arrival box, %d %d %d", lo, mid, hi); return 0; }
    for (int y = y0; y < y1; y++) for (int x = x0; x < x1; x++) { int v = p->g[y * W + x], d = up ? v - mid : mid - v; p->a[y * W + x] = (uint8_t)clamp8(255 * ((double)d / far - 0.45) / 0.42); }
    bands(p, x0, x1, 3);
    rect *a = p->band, *b = a + 1;
    if (page == SPLIT) {                        /* one line in the middle, its three parts apart: the time is the first */
        if (p->n != 1 || a->h < 18 || a->h > 46 || a->w < 200 || a->w > 760 || abs(a->x + a->w / 2 - 555) > 40) { snprintf(why, wn, "%d lines in the arrival's, %d,%d %dx%d", p->n, p->n ? a->x : 0, p->n ? a->y : 0, p->n ? a->w : 0, p->n ? a->h : 0); return 0; }
        int cut = 0, from = 0, gap = 0, parts = 1;
        for (int x = a->x + 2; x < a->x + a->w - 2; x++) {
            int ink = 0; for (int y = a->y; y < a->y + a->h; y++) ink += p->a[y * W + x] > 90;
            if (!ink) { gap++; continue; }
            if (gap >= 20) { parts++; if (!cut) { cut = x - gap; from = x; } }
            gap = 0;
        }
        if (parts < 2 || parts > 4) { snprintf(why, wn, "%d parts in the arrival's line", parts); return 0; }
        *b = (rect){ from - 1, a->y, a->x + a->w - from + 1, a->h }; a->w = cut + 1 - a->x; p->n = 2;
    } else {
        if (p->n != 2) { snprintf(why, wn, "%d lines in the arrival box", p->n); return 0; }
        if (a->x < INK0 || a->x > INK1 || b->x < INK0 || b->x > INK1 || a->w < 50 || b->w < 50 || a->h > 54 || b->h > 54 || abs(a->x - b->x) > 9 || b->y - a->y > 70) { snprintf(why, wn, "the arrival box's lines %d,%d %dx%d and %d,%d %dx%d", a->x, a->y, a->w, a->h, b->x, b->y, b->w, b->h); return 0; }
    }
    snprintf(why, wn, "%dx%d and %dx%d", a->w, a->h, b->w, b->h);
    P_trip_ok = *p;
    return 1;
}
/* Looks for both: 1 they are there (P_turn, P_trip_ok). A card alone counts for a minute after both were seen in the same place: a
 * note of the phone's or a warning of Waze's lies over the arrival now and then (the owner's log of Jan 1 2027, 16:48); the arrival
 * stays as it was. An arrival alone never does (a song and its artist stand like that). t: milliseconds. */
static int page_now;                            /* the page looked at last */
static int look(const uint8_t *screen, int64_t t, char *a, char *b, size_t n) {
    static int64_t both; static int page_was = -1, left_was, top_was;
    int page = FULL, turn = find_turn(screen, FULL, a, n);
    if (!turn) {
        char o[160]; int r = find_turn(screen, SPLIT, o, sizeof o);
        if (r) { page = SPLIT; turn = 1; snprintf(a, n, "%s", o); } else { size_t l = strlen(a); snprintf(a + l, n - l, "; split: %s", o); }
    }
    if (!turn) { snprintf(b, n, "not looked for"); return 0; }
    page_now = page;
    if (find_trip(screen, page, b, n)) { both = t; page_was = page; left_was = P_turn.left; top_was = P_turn.top; return 1; }
    return page == page_was && both && t - both < 60000 && abs(P_turn.left - left_was) < 3 && abs(P_turn.top - top_was) < 4;
}

/* One line of a part into an RGBA picture, made smaller by area, its left top at (x, y). White, but for colours (road signs). Returns its width. */
static int put(uint8_t *out, int W, int H, const part *p, const rect *r, int x, int y, double k, int colours) {
    int w = (int)(r->w * k + 0.5), h = (int)(r->h * k + 0.5); if (w < 1) w = 1; if (h < 1) h = 1;
    double sx = (double)r->w / w, sy = (double)r->h / h;
    for (int j = 0; j < h; j++) for (int i = 0; i < w; i++) {
        if (x + i < 0 || y + j < 0 || x + i >= W || y + j >= H) continue;
        double sa = 0, n = 0, c[3] = { 0, 0, 0 };
        for (double v = j * sy; v < (j + 1) * sy - 1e-6; v = floor(v) + 1) {
            double fy = fmin(floor(v) + 1, (j + 1) * sy) - v; int yy = r->y + (int)v; if (yy >= p->h) yy = p->h - 1;
            for (double u = i * sx; u < (i + 1) * sx - 1e-6; u = floor(u) + 1) {
                double f = fy * (fmin(floor(u) + 1, (i + 1) * sx) - u); int xx = r->x + (int)u; if (xx >= p->w) xx = p->w - 1;
                double a = p->a[yy * p->w + xx] / 255.0, q[3] = { 240, 241, 243 };
                if (colours) {
                    const uint8_t *s = p->px + ((size_t)yy * SW + xx) * 4; int mx = s[0], mn = s[0];
                    for (int z = 1; z < 3; z++) { if (s[z] > mx) mx = s[z]; if (s[z] < mn) mn = s[z]; }
                    if (mx - mn > 50 && a > 0) {
                        /* (off the card's ground: how much of it shows through, and the colour without that) */
                        double g0 = p->light ? fmin(p->ground[0], fmin(p->ground[1], p->ground[2])) : fmax(p->ground[0], fmax(p->ground[1], p->ground[2]));
                        a = fmax(0.02, fmin(1, p->light ? (g0 - mn) / g0 : (mx - g0) / (255 - g0)));
                        for (int z = 0; z < 3; z++) q[z] = fmax(0, fmin(255, (s[2 - z] - p->ground[2 - z] * (1 - a)) / a));
                    }
                }
                sa += a * f; n += f; for (int z = 0; z < 3; z++) c[z] += q[z] * a * f;
            }
        }
        uint8_t *o = out + ((size_t)(y + j) * W + x + i) * 4; int a = clamp8(255 * sa / n);
        if (a > o[3]) { for (int z = 0; z < 3; z++) o[z] = (uint8_t)clamp8(c[z] / sa); o[3] = (uint8_t)a; }
    }
    return w;
}
/* The card for a box: its lines under each other with the card's own air taken out, as large as they fit, 0.86 at most. */
static void draw_turn(uint8_t *out, int W, int H) {
    const part *p = &P_turn; const int air = 15; int n = p->n, wide = 0, tall = 0; double k;
    memset(out, 0, (size_t)W * H * 4);
    for (;;) {                                  /* (the last line, the turn after this one, goes before all gets too small) */
        wide = 0; tall = air * (n - 1);
        for (int i = 0; i < n; i++) { if (p->band[i].w > wide) wide = p->band[i].w; tall += p->band[i].h; }
        k = fmin(0.86, fmin((W - 6.0) / wide, (H - 14.0) / tall));
        if (k >= 0.5 || n < 3) break;
        n--;
    }
    double y = tall * k < H - 40 ? 14 : 8;
    for (int i = 0; i < n; i++) { put(out, W, H, p, &p->band[i], 4, (int)(y + 0.5), k, 1); y += (p->band[i].h + air) * k; }
}
/* The line under the map; with head, the arrow and the distance before it. */
static void draw_trip(uint8_t *out, int W, int H, int head) {
    const rect *a = P_trip_ok.band, *b = a + 1, *t = P_turn.band;
    memset(out, 0, (size_t)W * H * 4);
    double hk = head ? fmin(0.5, (H - 6.0) / t->h) : 0, hw = head ? t->w * hk + 32 : 0, air = P_trip_ok.h == BOXES[SPLIT].h ? 18 : 12, k = fmin(0.62, (W - 10 - air - hw) / (a->w + b->w));
    int base = (int)(H / 2.0 + a->h * k / 2 + 0.5); double x = fmax(2, (W - (hw + (a->w + b->w) * k + air)) / 2);
    if (head) {
        x += put(out, W, H, &P_turn, t, (int)(x + 0.5), (int)((H - t->h * hk) / 2 + 0.5), hk, 1) + 16;
        for (int y = H / 2 - 12; y < H / 2 + 12; y++) if (y >= 0 && y < H) memcpy(out + ((size_t)y * W + (int)(x + 0.5)) * 4, "\x46\x4e\x58\xff", 4);
        x += 16;
    }
    x += put(out, W, H, &P_trip_ok, a, (int)(x + 0.5), base - (int)(a->h * k + 0.5), k, 0) + air;
    put(out, W, H, &P_trip_ok, b, (int)(x + 0.5), base - (int)(b->h * k + 0.5), k, 0);
}
/* The longest black stretch of a row between x0 and x1. */
static int black_run(const uint8_t *s, int y, int x0, int x1, int *from) {
    int best = 0, n = 0; const uint8_t *p = s + ((size_t)y * SW + x0) * 4;
    for (int x = x0; x < x1; x++, p += 4) { if (p[0] < 28 && p[1] < 28 && p[2] < 28) { if (++n > best) { best = n; *from = x - n + 1; } } else n = 0; }
    return best;
}
/* Waze's note, if one is up: 1, and where (its bubble on the screen). The street's name has a bubble too: lower, without a sign. */
static int find_note(const uint8_t *s, rect *r) {
    const int cx = page_now == FULL ? 667 : 1193, x0 = cx - 380, x1 = cx + 380, y1 = page_now == FULL ? 716 : 632; int from = 0, n;
#define IN(y) ((n = black_run(s, y, x0, x1, &from)) >= 150 && abs(from + n / 2 - cx) <= 60)
    for (int t = 440; t < y1 - 60; t++) {
        if (!IN(t) || !IN(t + 2) || !IN(t + 4)) continue;
        int l = SW, e = 0;
        for (int y = t; y < t + 7; y++) if (IN(y)) { if (from < l) l = from; if (from + n > e) e = from + n; }
        /* its ends about half way down, outside the sign and the words */
        for (int y = t + 34; y <= t + 42; y += 4) {
            for (int d = 1; d < 40 && l - d > 0; d++) if (black_run(s, y, l - d, l - d + 8, &from) >= 7) { l -= d; d = 0; }
            for (int d = 1; d < 40 && e + d < SW; d++) if (black_run(s, y, e + d - 7, e + d + 1, &from) >= 7) { e += d; d = 0; }
        }
        /* its foot from the middle of both round ends (another bubble may stand right under it) */
        int mid[2];
        for (int q = 0; q < 2; q++) {
            const int x = q ? e - 20 : l + 14; int u = t + 38, d = t + 38;
            while (u > t && black_run(s, u - 1, x, x + 6, &from) >= 5) u--;
            while (d < y1 - 1 && black_run(s, d + 1, x, x + 6, &from) >= 5) d++;
            mid[q] = u + d;
        }
        const int b = mid[0] - t;
        if (abs(mid[0] - mid[1]) > 10 || b - t < 60 || b - t > 100 || b >= SH) { t += 6; continue; }
        if (e - l < 220 || e - l > 740) { t += 6; continue; }
        int colour = 0, white = 0;
        for (int y = t + 8; y < b - 8; y += 2) for (int x = l + 12; x < e - 12; x += 2) {
            const uint8_t *p = s + ((size_t)y * SW + x) * 4; int mx = p[0], mn = p[0];
            for (int z = 1; z < 3; z++) { if (p[z] > mx) mx = p[z]; if (p[z] < mn) mn = p[z]; }
            if (x < l + 120) colour += mx - mn > 70; else white += mn > 180;
        }
        if (colour < 40 || white < 60) { t += 6; continue; }
        *r = (rect){ l, t, e - l, b - t + 1 };
        return 1;
    }
#undef IN
    return 0;
}
/* The bubble as it is, smaller, its round ends cut anew, a thin edge round it. */
static void draw_note(uint8_t *out, int W, int H, const uint8_t *s, const rect *r) {
    memset(out, 0, (size_t)W * H * 4);
    const double k = fmin(1, fmin((double)W / r->w, (double)H / r->h)); const int w = (int)(r->w * k), h = (int)(r->h * k), x0 = (W - w) / 2, y0 = (H - h) / 2;
    for (int j = 0; j < h; j++) for (int i = 0; i < w; i++) {
        double c[3] = { 0, 0, 0 }, n = 0;
        for (double v = j / k; v < (j + 1) / k - 1e-6; v = floor(v) + 1) for (double u = i / k; u < (i + 1) / k - 1e-6; u = floor(u) + 1) {
            double f = (fmin(floor(v) + 1, (j + 1) / k) - v) * (fmin(floor(u) + 1, (i + 1) / k) - u); int yy = r->y + (int)v, xx = r->x + (int)u;
            if (yy >= SH || xx >= SW) continue;
            const uint8_t *p = s + ((size_t)yy * SW + xx) * 4; for (int z = 0; z < 3; z++) c[z] += p[2 - z] * f; n += f;
        }
        double R = h / 2.0, dx = fmax(fabs(i + 0.5 - w / 2.0) - (w / 2.0 - R), 0), d = R - hypot(dx, j + 0.5 - R), a = fmin(1, fmax(0, d + 0.5)), edge = d < 2 ? 1 : 0;
        uint8_t *o = out + ((size_t)(y0 + j) * W + x0 + i) * 4; static const int E[3] = { 84, 92, 104 };
        for (int z = 0; z < 3; z++) o[z] = (uint8_t)clamp8(edge ? E[z] : d < 5 ? 0 : n > 0 ? c[z] / n : 0);
        o[3] = (uint8_t)clamp8(255 * a);
    }
}
/* Another picture, not the same with a shimmer. */
static int differs(const uint8_t *a, const uint8_t *b, size_t px) { int n = 0; for (size_t i = 0; i < px; i++) n += abs(a[i * 4 + 3] - b[i * 4 + 3]) > 48 || (a[i * 4 + 3] > 99 && abs(a[i * 4 + 1] - b[i * 4 + 1]) > 60); return n > 5; }
