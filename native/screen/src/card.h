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
/* right-hand drive (the owner's X3 M): where the card can reach, and the arrival box */
enum { CX = 1212, CY = 0, CW = 580, CH = 460, TX = 1230, TY = 560, TW = 560, TH = 156 };
enum { EDGE0 = 4, EDGE1 = 50, INK0 = 26, INK1 = 64, MOST_BANDS = 8 };

typedef struct { int x, y, w, h; } rect;
typedef struct {
    int w, h;                                  /* the part's size */
    const uint8_t *px;                         /* its first pixel in the screen's picture */
    uint8_t g[CW * CH], a[CW * CH];            /* grey levels; how much ink */
    int n, light;                              /* the lines found; a light card (dark ink) */
    rect band[MOST_BANDS];
} part;
static part P_turn, P_trip;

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

/* The turn card: 1 found (its lines in P_turn.band, the arrow and the distance first), 0 not, why says. */
static int find_turn(const uint8_t *screen, char *why, size_t wn) {
    part *p = &P_turn; grey(p, screen, CX, CY, CW, CH);
    const int w = CW, h = CH, bg = share(p, 110, 30, 550, 190, 0.5); int flat = 0, all = 0;
    for (int y = 30; y < 190; y += 2) for (int x = 110; x < 550; x += 2) { all++; flat += near_(p->g[y * w + x], bg); }
    if ((bg > 60 && bg < 200) || flat * 10 < all * 6) { snprintf(why, wn, "no flat card, ground %d, %d %% of it", bg, 100 * flat / all); return 0; }
    int left = -1;                              /* its left edge: the map before it, the ground after */
    for (int x = EDGE0; x <= EDGE1 && left < 0; x++) if (col(p, x, bg) > 0.96 && col(p, x + 1, bg) > 0.96 && col(p, x + 3, bg) > 0.96) left = x;
    if (left < 0) { snprintf(why, wn, "no left edge"); return 0; }
    if (left == EDGE0 || col(p, left - 4, bg) > 0.6) { snprintf(why, wn, "nothing beside its edge"); return 0; }
    static uint8_t line[CH + 2]; memset(line, 0, sizeof line);
    int foot = h, top = 0, strong = 0;          /* its foot, past the thin lines across it (no ink) */
    for (int y = 100; y < h - 4 && foot == h; y++) { if (own(p, y, left, bg)) continue; if (!own(p, y + 1, left, bg) && !own(p, y + 2, left, bg) && !own(p, y + 3, left, bg) && !own(p, y + 4, left, bg)) foot = y; else line[y] = 1; }
    for (int y = 40; y > 1; y--) if (!own(p, y, left, bg)) { top = y + 1; break; }
    for (int y = top; y < foot; y++) for (int x = left + 20; x < w - 16; x++) { int d = abs(p->g[y * w + x] - bg); if (d > strong) strong = d; }
    if (strong < 110) { snprintf(why, wn, "an empty card"); return 0; }
    for (int y = top > 8 ? top : 8; y < foot - 2; y++) {
        if (line[y] || line[y - 1] || line[y + 1]) continue;
        for (int x = left + 20; x < w - 16; x++) { int d = abs(p->g[y * w + x] - bg); if (d > 16) p->a[y * w + x] = (uint8_t)clamp8(255.0 * (d - 10) / (strong * 0.94 - 10)); }
    }
    p->light = bg > 128;
    bands(p, left + 20, w - 16, 6);
    const rect *b = p->band;
    if (!p->n || b->h < 24 || b->h > 120 || b->x - left < INK0 || b->x - left > INK1) { snprintf(why, wn, "no arrow where it stands, %d,%d %dx%d", p->n ? b->x - left : 0, p->n ? b->y : 0, p->n ? b->w : 0, p->n ? b->h : 0); return 0; }
    if (p->light) sign_letters(p, left + 20, w - 16);
    snprintf(why, wn, "%d,%d to %d, ground %d, ink %d, %d lines", left, top, foot, bg, strong, p->n);
    return 1;
}
/* The arrival box: its two lines in P_trip.band. Its glass shows the map behind it, blurred. */
static int find_trip(const uint8_t *screen, char *why, size_t wn) {
    part *p = &P_trip; grey(p, screen, TX, TY, TW, TH);
    const int x0 = 24, x1 = TW - 30, y0 = 22, y1 = TH - 10;
    const int mid = share(p, x0, y0, x1, y1, 0.5), hi = share(p, x0, y0, 360, y1, 0.985), lo = share(p, x0, y0, 360, y1, 0.015), up = hi - mid >= mid - lo, far = up ? hi - mid : mid - lo;
    if (far < 55) { snprintf(why, wn, "no writing in the arrival box, %d %d %d", lo, mid, hi); return 0; }
    for (int y = y0; y < y1; y++) for (int x = x0; x < x1; x++) { int v = p->g[y * TW + x], d = up ? v - mid : mid - v; p->a[y * TW + x] = (uint8_t)clamp8(255 * ((double)d / far - 0.45) / 0.42); }
    bands(p, x0, x1, 3);
    const rect *a = p->band, *b = a + 1;
    if (p->n != 2) { snprintf(why, wn, "%d lines in the arrival box", p->n); return 0; }
    if (a->x < INK0 || a->x > INK1 || b->x < INK0 || b->x > INK1 || a->w < 50 || b->w < 50 || a->h > 54 || b->h > 54 || abs(a->x - b->x) > 9 || b->y - a->y > 70) { snprintf(why, wn, "the arrival box's lines %d,%d %dx%d and %d,%d %dx%d", a->x, a->y, a->w, a->h, b->x, b->y, b->w, b->h); return 0; }
    snprintf(why, wn, "%dx%d and %dx%d", a->w, a->h, b->w, b->h);
    return 1;
}

/* One line of a part into an RGBA picture, made smaller by area, its left top at (x, y). White, but for colours (road signs). Returns its width. */
static int place(uint8_t *out, int W, int H, const part *p, const rect *r, int x, int y, double k, int colours) {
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
                    if (mx - mn > 50 && a > 0) { a = p->light ? 1 - mn / 255.0 : mx / 255.0; for (int z = 0; z < 3; z++) q[z] = p->light ? (s[2 - z] - 255 * (1 - a)) / a : s[2 - z] / a; }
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
    for (int i = 0; i < n; i++) { place(out, W, H, p, &p->band[i], 4, (int)(y + 0.5), k, 1); y += (p->band[i].h + air) * k; }
}
/* The line under the map; with head, the arrow and the distance before it. */
static void draw_trip(uint8_t *out, int W, int H, int head) {
    const rect *a = P_trip.band, *b = a + 1, *t = P_turn.band;
    memset(out, 0, (size_t)W * H * 4);
    double hk = head ? fmin(0.5, (H - 6.0) / t->h) : 0, hw = head ? t->w * hk + 32 : 0, k = fmin(0.62, (W - 22 - hw) / (a->w + b->w));
    int base = (int)(H / 2.0 + a->h * k / 2 + 0.5); double x = fmax(2, (W - (hw + (a->w + b->w) * k + 12)) / 2);
    if (head) {
        x += place(out, W, H, &P_turn, t, (int)(x + 0.5), (int)((H - t->h * hk) / 2 + 0.5), hk, 1) + 16;
        for (int y = H / 2 - 12; y < H / 2 + 12; y++) if (y >= 0 && y < H) memcpy(out + ((size_t)y * W + (int)(x + 0.5)) * 4, "\x46\x4e\x58\xff", 4);
        x += 16;
    }
    x += place(out, W, H, &P_trip, a, (int)(x + 0.5), base - (int)(a->h * k + 0.5), k, 0) + 12;
    place(out, W, H, &P_trip, b, (int)(x + 0.5), base - (int)(b->h * k + 0.5), k, 0);
}
/* Another picture, not the same with a shimmer. */
static int differs(const uint8_t *a, const uint8_t *b, size_t px) { int n = 0; for (size_t i = 0; i < px; i++) n += abs(a[i * 4 + 3] - b[i * 4 + 3]) > 48; return n > 5; }
