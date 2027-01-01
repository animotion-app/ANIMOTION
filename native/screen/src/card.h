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

/* The split view's lanes stand on a strip under the turn, its ground lighter (the owner's photo of Jan 1 2027, 18:26; darker on a light
 * tile): their ink too. 0: no strip (the gap before the next tile is black, or too low for one). */
static int lane_strip(part *p, int left, int right, int foot, int bg) {
    const int w = p->w, x0 = left + 20, y0 = foot + 6; uint8_t mid[120]; int n = 0;
    if (y0 + 40 > p->h) return 0;
    const int m0 = share(p, x0, y0, right, y0 + 3, 0.5);
    if (p->light ? m0 > bg - 5 || m0 < 90 : m0 < bg + 6 || m0 > 190) return 0;
    for (; n < 120 && y0 + n < p->h; n++) {
        const int m = share(p, x0, y0 + n, right, y0 + n + 1, 0.5); int flat = 0;
        for (int x = x0; x < right; x++) flat += near_(p->g[(y0 + n) * w + x], m);
        if (abs(m - m0) > 12 || flat * 2 < right - x0) break;
        mid[n] = (uint8_t)m;
    }
    if (n < 40 || n > 115) return 0;
    for (int j = 0; j < n - 5; j++) for (int x = x0; x < right; x++) {
        const int g = p->g[(y0 + j) * w + x], d = p->light ? mid[j] - g : g - mid[j], far = p->light ? mid[j] : 255 - mid[j];
        if (d > 14) p->a[(y0 + j) * w + x] = (uint8_t)clamp8(255.0 * (d - 10) / (far * 0.94 - 10));
    }
    return 1;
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
    const int lanes = page == SPLIT ? lane_strip(p, left, right, foot, bg) : 0;
    bands(p, left + 20, right, 6);
    const rect *b = p->band;
    if (!p->n || b->h < 24 || b->h > 120 || b->x - left < INK0 || b->x - left > INK1) { snprintf(why, wn, "no arrow where it stands, %d,%d %dx%d", p->n ? b->x - left : 0, p->n ? b->y : 0, p->n ? b->w : 0, p->n ? b->h : 0); return 0; }
    if (p->light) sign_letters(p, left + 20, right);
    p->left = left; p->top = top;
    snprintf(why, wn, "%s %d,%d to %d, ground %d, ink %d, %d lines%s", page == FULL ? "full" : "split", left, top, foot, bg, strong, p->n, lanes ? ", the lanes on a strip of their own" : "");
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
    const double k = fmin(1, fmin((double)W / r->w, (H > 56 ? 56.0 : H) / r->h)); const int w = (int)(r->w * k), h = (int)(r->h * k), x0 = (W - w) / 2, y0 = (H - h) / 2;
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
/*
 * CarPlay's own pop-up (its banner low on the screen) while another app is there: Waze sends its turns and warnings as these then, each
 * with Waze's icon, a picture, two lines (the owner's screenshot of Jan 1 2027, 18:15: "Speed camera, In 0.3 mi" over Spotify). Other
 * apps' (a message, a call) look the same but for the icon: nothing is taken unless the icon is Waze's.
 * FACE: that icon's face as 16 x 16 cells of 3 px, its left top 12 px into the icon; -1: outside its white edge, where the icon's
 * ground shows (black here; each of the iPhone's icon styles has its own).
 */
enum { CELL = 3, FACES = 16, ICON_X0 = 340, ICON_X1 = 640, ICON_Y = 598, ICON_DY = 14, ICON_W = 71 };
static const int16_t FACE[FACES * FACES] = {
    -1, -1, -1, -1, -1, -1, -1, 150, 183, 172, 133, -1, -1, -1, -1, -1,
    -1, -1, -1, -1, -1, 185, 109, 70, 86, 79, 75, 157, 157, -1, -1, -1,
    -1, -1, -1, -1, 157, 79, 205, 253, 254, 254, 242, 153, 75, 184, -1, -1,
    -1, -1, -1, 170, 95, 250, 254, 254, 255, 255, 255, 254, 208, 72, 160, -1,
    -1, -1, 162, 68, 246, 255, 254, 254, 254, 255, 254, 254, 254, 166, 142, -1,
    -1, -1, 168, 147, 254, 254, 212, 81, 247, 254, 241, 77, 219, 248, 70, 142,
    -1, -1, 119, 204, 254, 254, 220, 110, 249, 255, 246, 106, 227, 254, 94, 173,
    -1, -1, 101, 220, 255, 255, 254, 253, 255, 255, 255, 253, 254, 254, 108, 167,
    -1, 121, 94, 225, 254, 255, 239, 92, 251, 254, 249, 90, 244, 254, 85, 168,
    148, 119, 90, 254, 255, 255, 254, 163, 73, 125, 71, 168, 254, 238, 78, 122,
    136, 69, 231, 255, 254, 254, 255, 254, 240, 210, 241, 254, 254, 123, 166, -1,
    -1, 180, 73, 239, 233, 163, 220, 254, 255, 255, 254, 254, 153, 107, -1, -1,
    -1, -1, 180, 69, 32, 0, 13, 220, 254, 242, 192, 84, 112, 141, -1, -1,
    -1, -1, -1, 180, 0, 0, 0, 54, 70, 13, 1, 1, 167, -1, -1, -1,
    -1, -1, -1, 140, 68, 0, 38, 184, 181, 60, 0, 42, 160, -1, -1, -1,
    -1, -1, -1, -1, 143, 182, 163, -1, -1, 149, 182, 162, -1, -1, -1, -1
};
static const double FACE_SURE = 0.86;
typedef struct { int x, y; double score; rect glyph; int mono, light, ground; } banner;
static part P_note;
static uint32_t face_sum[(ICON_X1 - ICON_X0 + 80) * (2 * ICON_DY + 80)];

/* Waze's icon where a banner has it: its place and how well it fits (-1 to 1). */
static double find_face(const uint8_t *s, int *bx, int *by) {
    const int W = ICON_X1 - ICON_X0 + 72, H = 2 * ICON_DY + 72, S = W + 1, oy = ICON_Y - ICON_DY; double best = -1, n = 0, mt = 0, vt = 0;
    memset(face_sum, 0, sizeof(uint32_t) * (size_t)S);
    for (int y = 0; y < H; y++) { const uint8_t *p = s + ((size_t)(oy + y) * SW + ICON_X0) * 4; uint32_t r = 0; face_sum[(y + 1) * S] = 0; for (int x = 0; x < W; x++, p += 4) { r += (uint32_t)((29 * p[0] + 150 * p[1] + 77 * p[2]) >> 8); face_sum[(y + 1) * S + x + 1] = face_sum[y * S + x + 1] + r; } }
    for (int i = 0; i < FACES * FACES; i++) if (FACE[i] >= 0) { n++; mt += FACE[i]; vt += (double)FACE[i] * FACE[i]; }
    mt /= n; vt -= n * mt * mt;
    for (int pass = 0; pass < 2; pass++) {       /* every second place, then all around the best */
        const int x0 = pass ? *bx - ICON_X0 - 1 : 0, x1 = pass ? x0 + 2 : ICON_X1 - ICON_X0, y0 = pass ? *by - oy - 1 : 0, y1 = pass ? y0 + 2 : 2 * ICON_DY;
        for (int y = y0; y <= y1; y += pass ? 1 : 2) for (int x = x0; x <= x1; x += pass ? 1 : 2) {
            if (x < 0 || y < 0 || x > ICON_X1 - ICON_X0 || y > 2 * ICON_DY) continue;
            double a = 0, aa = 0, at = 0;
            for (int j = 0, i = 0; j < FACES; j++) {
                const uint32_t *u = face_sum + (y + 12 + j * CELL) * S + x + 12, *d = u + CELL * S;
                for (int k = 0; k < FACES; k++, i++, u += CELL, d += CELL) { if (FACE[i] < 0) continue; double v = (d[CELL] - d[0] - u[CELL] + u[0]) / (double)(CELL * CELL); a += v; aa += v * v; at += v * FACE[i]; }
            }
            double va = aa - a * a / n, r = va < n * 400 ? -1 : (at - a * mt) / sqrt(va * vt);
            if (r > best) { best = r; *bx = ICON_X0 + x; *by = oy + y; }
        }
        if (best < 0.3) break;
    }
    return best;
}
/* How far a pixel of the banner is from its glass. */
static int off_glass(const uint8_t *q, int ground) { int v = (29 * q[0] + 150 * q[1] + 77 * q[2]) >> 8, mx = q[0] > q[1] ? q[0] : q[1], mn = q[0] < q[1] ? q[0] : q[1]; if (q[2] > mx) mx = q[2]; if (q[2] < mn) mn = q[2]; v = abs(v - ground); return v > mx - mn ? v : mx - mn; }
/* Waze's banner: 1, its picture's place in b, its lines in P_note. b->score says how sure the icon was. */
static int find_banner(const uint8_t *s, banner *b) {
    b->score = find_face(s, &b->x, &b->y);
    if (b->score < FACE_SURE) return 0;
    part *p = &P_note; const int w = 795, h = 92;
    /* the picture stands 20 px after the icon, the words 32 px after that; without a picture the words start there */
    grey(p, s, b->x + 82, b->y - 10, w, h); p->light = 0;
    b->ground = share(p, 0, 0, w, h, 0.5); b->light = b->ground > 140;
    int first = -1, last = -1, words = -1;
    for (int x = 0; x < 150 && words < 0; x++) {
        int n = 0; for (int y = 6; y < h - 6; y++) n += off_glass(p->px + ((size_t)y * SW + x) * 4, b->ground) > 80;
        if (!n) continue;
        if (first >= 0 && x - last > 19) words = x; else { if (first < 0) first = x; last = x; }
    }
    if (first < 0) return 0;
    if (words < 0 || last - first > 90 || last - first < 12) { words = first; b->glyph.w = 0; }
    else {
        int t = h, e = -1, c = 0, n = 0; const int l = first > 2 ? first - 2 : 0;
        for (int y = 2; y < h - 2; y++) for (int x = first; x <= last; x++) { const uint8_t *q = p->px + ((size_t)y * SW + x) * 4; if (off_glass(q, b->ground) <= 80) continue; if (y < t) t = y; if (y > e) e = y; n++; int mx = q[0] > q[2] ? q[0] : q[2], mn = q[0] < q[2] ? q[0] : q[2]; c += mx - mn > 60; }
        b->glyph = (rect){ l, t - 2, last + 3 - l, e - t + 5 }; b->mono = c * 20 < n;
    }
    /* the words: white on dark glass or black on light; what shows through the glass is far weaker */
    const int S = b->light ? share(p, words, 0, w, h, 0.004) : share(p, words, 0, w, h, 0.996); const double far = b->light ? b->ground - S : S - b->ground;
    if (far < 90) return 0;
    for (int y = 0; y < h; y++) for (int x = words > 3 ? words - 3 : 0; x < w; x++) { int d = b->light ? b->ground - p->g[y * w + x] : p->g[y * w + x] - b->ground; p->a[y * w + x] = (uint8_t)clamp8(255 * (d / far - 0.4) / 0.5); }
    /* (its round button may reach in on the right: off, to the clean columns before it) */
    int end = w;
    for (int x = w - 1, clean = 0; x > w - 60; x--) { int ink = 0; for (int y = 0; y < h && !ink; y++) ink = p->a[y * w + x] > 45; if (ink) { clean = 0; end = x; } else if (++clean > 2 && end < w) break; else if (end == w) break; }
    bands(p, words > 3 ? words - 3 : 0, end, 2);
    return p->n >= 1 && p->n <= 3 && p->band[0].h >= 14 && p->band[0].h < 60;
}
/* Where a line too long goes on: the space between two words that leaves the shorter longest half; 0: none. */
static int word_gap(const part *p, const rect *r, int *next) {
    int gap = 0, best = 0, most = r->w;
    for (int x = r->x; x < r->x + r->w; x++) {
        int ink = 0; for (int y = r->y; y < r->y + r->h && !ink; y++) ink = p->a[y * p->w + x] > 45;
        if (!ink) { gap++; continue; }
        if (gap >= 7) { const int l = x - gap - r->x, q = r->x + r->w - x, m = l > q ? l : q; if (l > 20 && m < most) { most = m; best = x - gap; *next = x; } }
        gap = 0;
    }
    return best;
}
/* It as the cluster's own bubble: black, a thin edge, the picture, the lines under each other (a long first one on two, where the box
 * has the height). No icon: on Waze's map it is Waze's. 56 px high, more only with three lines. */
static void draw_banner(uint8_t *out, int W, int H, const banner *b) {
    const part *p = &P_note; static uint8_t ink[640 * 300 * 4], seen[128 * 128]; static int todo[128 * 128];
    rect L[3] = { { 0, 0, 0, 0 } }; double k[3], tall = 0, gk = 0; int gw = 0, n = 0, wide = 0, next = 0; const int bh0 = H > 56 ? 56 : H;
    if (b->glyph.w) { gk = fmin((bh0 - 14.0) / b->glyph.h, 54.0 / b->glyph.w); if (gk > 0.85) gk = 0.85; gw = (int)(b->glyph.w * gk + 0.5); }
    const int air = bh0 * 2 / 5, left = gw ? gw + 12 : 0, room = W - 2 * air - left;
    for (int i = 0; i < p->n && i < 2; i++) L[n++] = p->band[i];
    int at = 0; const int three = H >= 64 && L[0].w * 0.5 > room && (at = word_gap(p, &L[0], &next)) > 0;
    if (three) { const rect t = L[0]; if (n > 1) L[2] = L[1]; L[0].w = at - t.x; L[1] = (rect){ next, t.y, t.x + t.w - next, t.h }; n++; }
    const double most = three ? 0.5 : 0.62, least = three ? 0.4 : 0.46; const int step = three ? 2 : 5;
    for (int i = 0; i < n; i++) k[i] = fmax(least, fmin(most, (double)room / L[i].w));
    if (three) k[0] = k[1] = fmin(k[0], k[1]);
    for (int i = 0; i < n; i++) { int w = (int)(L[i].w * k[i] + 0.5); if (w > room) w = room; if (w > wide) wide = w; tall += L[i].h * k[i] + (i ? step : 0); }
    const int bh = three ? H : bh0, by = (H - bh) / 2, bw = 2 * air + left + wide, x0 = (W - bw) / 2; const double low = tall > bh - 8 ? (bh - 8) / tall : 1;
    memset(out, 0, (size_t)W * H * 4); memset(ink, 0, (size_t)W * H * 4);
    static const int E[3] = { 84, 92, 104 };
    for (int j = 0; j < bh; j++) for (int i = 0; i < bw; i++) {
        double R = bh0 / 2.0, dx = fmax(fabs(i + 0.5 - bw / 2.0) - (bw / 2.0 - R), 0), dy = fmax(fabs(j + 0.5 - bh / 2.0) - (bh / 2.0 - R), 0), d = R - hypot(dx, dy), a = fmin(1, fmax(0, d + 0.5));
        if (dx <= 0) d = fmin(j, bh - 1 - j) + 0.5;
        uint8_t *o = out + ((size_t)(by + j) * W + x0 + i) * 4; for (int z = 0; z < 3; z++) o[z] = (uint8_t)(d < 2 ? E[z] : 0); o[3] = (uint8_t)clamp8(255 * a);
    }
    double y = (H - tall * low) / 2;
    for (int i = 0; i < n; i++) {
        rect r = L[i]; const double q = k[i] * low; if (r.w * q > room) r.w = (int)(room / q);
        const int cut = r.w < L[i].w, x = x0 + air + left, hh = (int)(r.h * q + 0.5);
        put(ink, W, H, p, &r, x, (int)(y + 0.5), q, 0);
        if (cut) for (int j = (int)(y + 0.5); j < (int)(y + 0.5) + hh + 1 && j < H; j++) for (int u = 0; u < 24; u++) { int v = x + room - 1 - u; if (v >= 0 && v < W) { uint8_t *o = ink + ((size_t)j * W + v) * 4 + 3; *o = (uint8_t)(*o * u / 24); } }
        y += r.h * q + step * low;
    }
    for (size_t i = 0; i < (size_t)W * H; i++) { uint8_t *o = out + i * 4, *q = ink + i * 4; if (q[3]) for (int z = 0; z < 3; z++) o[z] = (uint8_t)((q[z] * q[3] + o[z] * (255 - q[3])) / 255); }
    if (!gw) return;
    /* the picture without the glass round it: that is filled in from the sides, over soft steps only */
    const rect g = b->glyph; const int G = g.w, N = g.h > 127 ? 127 : g.h; int m = 0;
    if (G > 127) return;
    memset(seen, 0, sizeof seen);
#define PX(X, Y) (p->px + ((size_t)(g.y + (Y)) * SW + g.x + (X)) * 4)
#define SEED(X, Y) do { if (!seen[(Y) * 128 + (X)] && off_glass(PX(X, Y), b->ground) < 60) { seen[(Y) * 128 + (X)] = 1; todo[m++] = (Y) * 128 + (X); } } while (0)
    for (int x = 0; x < G; x++) { SEED(x, 0); SEED(x, N - 1); }
    for (int v = 0; v < N; v++) { SEED(0, v); SEED(G - 1, v); }
    while (m) {
        const int c = todo[--m], cx = c % 128, cy = c / 128; static const int go[4][2] = { { 1, 0 }, { -1, 0 }, { 0, 1 }, { 0, -1 } }; const uint8_t *a = PX(cx, cy);
        for (int d = 0; d < 4; d++) { int u = cx + go[d][0], v = cy + go[d][1]; if (u < 0 || v < 0 || u >= G || v >= N || seen[v * 128 + u]) continue; const uint8_t *q = PX(u, v); if (abs(q[0] - a[0]) < 14 && abs(q[1] - a[1]) < 14 && abs(q[2] - a[2]) < 14 && off_glass(q, b->ground) < 60) { seen[v * 128 + u] = 1; todo[m++] = v * 128 + u; } }
    }
#undef SEED
    const int hh = (int)(g.h * gk + 0.5), gy = (H - hh) / 2;
    for (int j = 0; j < hh; j++) for (int i = 0; i < gw; i++) {
        double c[3] = { 0, 0, 0 }, t = 0;
        for (double v = j / gk; v < (j + 1) / gk - 1e-6; v = floor(v) + 1) for (double u = i / gk; u < (i + 1) / gk - 1e-6; u = floor(u) + 1) {
            const int xx = (int)u, yy = (int)v; if (xx >= G || yy >= N) continue;
            const double f = (fmin(floor(v) + 1, (j + 1) / gk) - v) * (fmin(floor(u) + 1, (i + 1) / gk) - u); t += f;
            if (seen[yy * 128 + xx]) continue;
            const uint8_t *q = PX(xx, yy);
            if (b->mono) {                      /* a plain arrow: white, whichever way it is drawn there */
                const int l = (29 * q[0] + 150 * q[1] + 77 * q[2]) >> 8; const double e = fmin(1, fmax(0, b->light ? (b->ground - l) / (double)b->ground : (l - b->ground) / (250.0 - b->ground)));
                c[0] += 240 * e * f; c[1] += 241 * e * f; c[2] += 243 * e * f;
            } else for (int z = 0; z < 3; z++) c[z] += q[2 - z] * f;
        }
        uint8_t *o = out + ((size_t)(gy + j) * W + x0 + air + i) * 4;
        if (t > 0) for (int z = 0; z < 3; z++) o[z] = (uint8_t)clamp8(c[z] / t);
    }
#undef PX
}
/* Another picture, not the same with a shimmer. */
static int differs(const uint8_t *a, const uint8_t *b, size_t px) { int n = 0; for (size_t i = 0; i < px; i++) n += abs(a[i * 4 + 3] - b[i * 4 + 3]) > 48 || (a[i * 4 + 3] > 99 && abs(a[i * 4 + 1] - b[i * 4 + 1]) > 60); return n > 5; }
