/*
 * animotion-screen - Waze's turn card and arrival box, from the centre screen to ANIMOTION's clusters.
 *
 * Waze gives the car no turns over CarPlay and draws none on the cluster's picture, so the only place they stand is the centre
 * screen. The head unit's own program for pictures of that screen (/usr/bin/winston-grabber) needs the compositor's socket, which
 * apps are kept from (/run/wayland, root's and its group's only). This service runs it while ANIMOTION asks, looks for that card and
 * box (card.h), and hands over two small pictures of them, ready to show. Nothing else of the screen leaves this program, whoever
 * asks; nothing is written to a file, and it has no network.
 *
 * Two processes:
 *   the starter   stays root, reads nothing but single letters from the other (a pipe) and only ever starts that one program, as an
 *                 account without rights of its own, or stops it
 *   the service   uid 3918, no groups: the socket, the picture, the card
 *
 * The socket (/run/animotion-screen/screen.sock, group tm_oap_app: the head unit's apps), one client at a time, the newest:
 *   ->  show <fps 1-4> <w>x<h> <w>x<h> <0|1> [<w>x<h>]         the turn's picture (0x0: none), the arrival's, 1: with the arrow and the
 *                                                              distance before the arrival; a note's of Waze's (since 0.4.0)
 *   ->  stop
 *   <-  hello <version>
 *   <-  log <words>                                            what happened, for the app's log
 *   <-  turn <w> <h>\n<w * h * 4 bytes>, trip <w> <h>\n<...>     RGBA, straight alpha: the first time and whenever it changed
 *   <-  note <w> <h>\n<...>, note 0 0                          the same for a note (a speed camera ahead), and since 0.5.0 for Waze's
 *                                                              pop-up while another app is there (then with seen 0); 0 0: gone
 *   <-  seen <0|1>                                             after each picture of the screen: the card and the box are there
 *   <-  no <words>                                             refused
 * 0.1.0 had "watch" and grey levels instead. The program runs only between show and stop (or the client's end).
 *
 * Plain C, linked statically (tools/build.sh), so the head unit's older C library doesn't matter.
 */
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <grp.h>
#include <poll.h>
#include <signal.h>
#include <stdarg.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <dirent.h>
#include <sys/prctl.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/time.h>
#include <sys/un.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>
#include "card.h"

#define VERSION "0.5.0"
#define W 1920
#define H 720
#define FRAME ((size_t)W * H * 4)
#define OWN_ID 3918
#define MOST_W 640
#define MOST_H 300

static const char *o_sock = "/run/animotion-screen/screen.sock", *o_grabber = "/usr/bin/winston-grabber", *o_wayland = "/run/wayland", *o_group = "tm_oap_app";
static char fifo[256];
static volatile sig_atomic_t quit_all;
static void on_sig(int s) { (void)s; quit_all = 1; }
static int64_t now_ms(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return (int64_t)t.tv_sec * 1000 + t.tv_nsec / 1000000; }

/* ---------------- accounts (read by hand: a static program has no name service) ---------------- */
/* The gid of a group in /etc/group, -1 without one; with `member`, adds every group naming it to out. */
static int group_scan(const char *name, const char *member, gid_t *out, int *n, int most) {
    FILE *f = fopen("/etc/group", "re"); char l[4096]; int gid = -1;
    if (!f) return -1;
    while (fgets(l, sizeof l, f)) {
        char *save = NULL, *nm, *id, *who;
        l[strcspn(l, "\n")] = 0;
        nm = strtok_r(l, ":", &save); strtok_r(NULL, ":", &save); id = strtok_r(NULL, ":", &save); who = strtok_r(NULL, ":", &save);
        if (!nm || !id) continue;
        if (name && !strcmp(nm, name)) gid = atoi(id);
        if (member && who) { char *s2 = NULL; for (char *m = strtok_r(who, ",", &s2); m; m = strtok_r(NULL, ",", &s2)) if (!strcmp(m, member) && *n < most) out[(*n)++] = (gid_t)atoi(id); }
    }
    fclose(f);
    return gid;
}
static int account(const char *name, uid_t *uid, gid_t *gid) {
    FILE *f = fopen("/etc/passwd", "re"); char l[1024]; int ok = 0;
    if (!f) return 0;
    while (!ok && fgets(l, sizeof l, f)) { char nm[64]; unsigned u, g; if (sscanf(l, "%63[^:]:%*[^:]:%u:%u:", nm, &u, &g) == 3 && !strcmp(nm, name) && u) { *uid = u; *gid = g; ok = 1; } }
    fclose(f);
    return ok;
}
static void add_gid(gid_t *g, int *n, int most, int v) { if (v <= 0) return; for (int i = 0; i < *n; i++) if (g[i] == (gid_t)v) return; if (*n < most) g[(*n)++] = (gid_t)v; }
static int become(uid_t uid, gid_t gid, const gid_t *gs, int n) { return setgroups((size_t)n, gs) < 0 || setresgid(gid, gid, gid) < 0 || setresuid(uid, uid, uid) < 0 ? -1 : 0; }

/* ---------------- the starter ---------------- */
/* 'a' + fps - 1: our own account with the groups of the compositor's folder and the graphics device; 'i' + fps - 1: the head unit's own
 * screen account (hmi_5000), which another project's tool runs this program as; 'k': stop; 'h': its --help. Answers 's' started, 'f' not,
 * 'x' ended, 'h' helped. */
static void starter(int in, int out, int errs) {
    pid_t pid = -1;
    signal(SIGINT, SIG_IGN);
    for (;;) {
        struct pollfd p = { in, POLLIN, 0 }; int st;
        if (poll(&p, 1, 200) > 0) {
            char c; if (read(in, &c, 1) <= 0) break;
            if (pid > 0) { kill(pid, SIGTERM); for (int i = 0; i < 20 && waitpid(pid, &st, WNOHANG) != pid; i++) { usleep(50000); if (i == 18) kill(pid, SIGKILL); } pid = -1; }
            if (c == 'k') continue;
            if (c == 'h') {                        /* what the program can do, in its own words (main logs them once) */
                pid_t q = fork();
                if (q == 0) {
                    int nul = open("/dev/null", O_RDWR); dup2(nul, 0); dup2(errs, 1); dup2(errs, 2); for (int i = 3; i < 64; i++) close(i);
                    if (geteuid() == 0 && become(OWN_ID, OWN_ID, NULL, 0) < 0) _exit(126);
                    prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0); execl(o_grabber, o_grabber, "--help", (char *)NULL); _exit(127);
                }
                for (int i = 0; q > 0 && waitpid(q, &st, WNOHANG) != q; i++) { usleep(20000); if (i == 50) kill(q, SIGKILL); }
                if (write(out, "h", 1) < 0) break;
                continue;
            }
            int as_hmi = c >= 'i', fps = as_hmi ? c - 'i' + 1 : c - 'a' + 1;
            uid_t uid = OWN_ID; gid_t gid = OWN_ID, gs[32]; int n = 0, root = geteuid() == 0;
            if (fps < 1 || fps > 4 || (as_hmi && !account("hmi_5000", &uid, &gid))) { if (write(out, "f", 1) < 0) break; continue; }
            if (as_hmi) group_scan(NULL, "hmi_5000", gs, &n, 32);
            else {
                struct stat s; if (!stat(o_wayland, &s)) add_gid(gs, &n, 32, (int)s.st_gid);
                DIR *d = opendir(o_wayland); struct dirent *e;
                while (d && (e = readdir(d))) { char q[512]; snprintf(q, sizeof q, "%s/%s", o_wayland, e->d_name); if (e->d_name[0] != '.' && !stat(q, &s) && S_ISSOCK(s.st_mode)) add_gid(gs, &n, 32, (int)s.st_gid); }
                if (d) closedir(d);
                add_gid(gs, &n, 32, group_scan("video", NULL, NULL, NULL, 0)); add_gid(gs, &n, 32, group_scan("render", NULL, NULL, NULL, 0));
            }
            unlink(fifo);
            if (mkfifo(fifo, 0600) < 0 || (root && chown(fifo, uid, OWN_ID) < 0) || chmod(fifo, 0660) < 0) { if (write(out, "f", 1) < 0) break; continue; }
            pid = fork();
            if (pid == 0) {
                char geo[32], fr[16]; snprintf(geo, sizeof geo, "--geometry=%dx%d", W, H); snprintf(fr, sizeof fr, "--fps=%d", fps);
                int nul = open("/dev/null", O_RDWR); dup2(nul, 0); dup2(errs, 1); dup2(errs, 2);
                for (int i = 3; i < 64; i++) close(i);
                setenv("XDG_RUNTIME_DIR", o_wayland, 1);
                if (root && become(uid, gid, gs, n) < 0) _exit(126);
                prctl(PR_SET_PDEATHSIG, SIGKILL);           /* (after: a change of account clears it) */
                prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0);
                signal(SIGPIPE, SIG_DFL); signal(SIGINT, SIG_DFL); signal(SIGTERM, SIG_DFL);
                execl(o_grabber, o_grabber, "--screen=center", geo, fr, "--num-frames=0", "--pipeline=rgb,file", fifo, (char *)NULL);
                dprintf(2, "%s: %s\n", o_grabber, strerror(errno)); _exit(127);
            }
            if (write(out, pid > 0 ? "s" : "f", 1) < 0) break;
        }
        if (pid > 0 && waitpid(pid, &st, WNOHANG) == pid) { pid = -1; if (write(out, "x", 1) < 0) break; }
    }
    if (pid > 0) kill(pid, SIGKILL);
    unlink(fifo); unlink(o_sock);
    _exit(0);
}

/* ---------------- the service ---------------- */
static int cfd = -1, pic = -1, to_starter, from_starter, err_fd;
static uint8_t *frame; static size_t got;
static struct { int w, h, sent; uint8_t *now, *last; } box[3]; static int asked, head, fps;      /* the turn's, the arrival's, a note's */
static char told[12][24]; static int tolds;
static int helped, waiting;                /* its --help asked for; the answer not here yet */
static int way, good = -1;                 /* the account tried (0, 1), the one that gave a picture */
static int64_t last_at, retry_at; static int running, started; static unsigned frames;   /* started: this one's 's' has come */
static char words[200];                    /* the program's own last words */

static int send_all(const void *b, size_t n) {
    const char *p = b;
    while (n && cfd >= 0) { ssize_t r = send(cfd, p, n, MSG_NOSIGNAL); if (r <= 0) { if (r < 0 && errno == EINTR) continue; return -1; } p += r; n -= (size_t)r; }
    return cfd < 0 ? -1 : 0;
}
static void say(const char *f, ...) { char b[700]; va_list a; va_start(a, f); int n = vsnprintf(b, sizeof b - 1, f, a); va_end(a); if (n < 0) return; if (n > (int)sizeof b - 2) n = sizeof b - 2; b[n++] = '\n'; if (cfd >= 0) send_all(b, (size_t)n); }
static void order(char c) { if (write(to_starter, &c, 1) < 0) quit_all = 1; }
static void grab_stop(void) { if (running) order('k'); running = 0; if (pic >= 0) close(pic); pic = -1; got = 0; }
static void grab_start(void) { grab_stop(); words[0] = 0; frames = 0; last_at = now_ms(); running = 1; started = 0; order((char)((way ? 'i' : 'a') + fps - 1)); }
static void grab_failed(const char *why) {
    say("log no picture as %s: %s%s%s", way ? "hmi_5000" : "our own account", why, words[0] ? ", it said: " : "", words);
    grab_stop();
    if (good >= 0) { retry_at = now_ms() + 3000; if (!frames) good = -1; return; }
    way ^= 1; retry_at = now_ms() + (way ? 200 : 60000);
}
static void client_end(void) { if (cfd >= 0) close(cfd); cfd = -1; asked = 0; tolds = 0; grab_stop(); retry_at = 0; }

static void frame_done(void) {
    if (!frames++) { good = way; say("log the centre screen comes, as %s", way ? "hmi_5000" : "our own account"); }
    char a[300], b[300]; int both = look(frame, now_ms(), a, b, sizeof a);
    if (both) {
        if (box[0].w) draw_turn(box[0].now, box[0].w, box[0].h);
        draw_trip(box[1].now, box[1].w, box[1].h, head);
        for (int i = 0; i < 2; i++) {
            size_t px = (size_t)box[i].w * box[i].h; char h[40];
            if (!px || (box[i].sent && !differs(box[i].now, box[i].last, px))) continue;
            memcpy(box[i].last, box[i].now, px * 4); box[i].sent = 1;
            int m = snprintf(h, sizeof h, "%s %d %d\n", i ? "trip" : "turn", box[i].w, box[i].h);
            if (send_all(h, (size_t)m) < 0 || send_all(box[i].now, px * 4) < 0) { client_end(); return; }
        }
    }
    if (box[2].w) {                              /* a note on Waze's map; with another app there, Waze's pop-up (only with Waze's own icon) */
        rect r; banner n; memset(&n, 0, sizeof n); const int note = both && find_note(frame, &r), pop = !both && find_banner(frame, &n), up = note || pop; size_t px = (size_t)box[2].w * box[2].h; char h[40];
        static int unsure; if (!both && !pop && n.score > 0.7 && unsure++ < 6) say("log a pop-up that may be Waze's: %.2f at %d,%d", n.score, n.x, n.y);
        if (!up && box[2].sent) { box[2].sent = 0; if (send_all("note 0 0\n", 9) < 0) { client_end(); return; } }
        if (up) {
            if (note) draw_note(box[2].now, box[2].w, box[2].h, frame, &r); else draw_banner(box[2].now, box[2].w, box[2].h, &n);
            if (!box[2].sent || differs(box[2].now, box[2].last, px)) {
                static int notes, pops;
                if (!box[2].sent && note && notes++ < 12) say("log a note of Waze's: %dx%d at %d,%d, %s", r.w, r.h, r.x, r.y, page_now == FULL ? "full" : "split");
                if (!box[2].sent && pop && pops++ < 20) say("log Waze's pop-up: %.2f at %d,%d, picture %dx%d%s, %d lines, %d wide, glass %d", n.score, n.x, n.y, n.glyph.w, n.glyph.h, n.glyph.w && n.mono ? " (one colour)" : "", P_note.n, P_note.band[0].w, n.ground);
                memcpy(box[2].last, box[2].now, px * 4); box[2].sent = 1;
                int m = snprintf(h, sizeof h, "note %d %d\n", box[2].w, box[2].h);
                if (send_all(h, (size_t)m) < 0 || send_all(box[2].now, px * 4) < 0) { client_end(); return; }
            }
        }
    }
    /* what lies over the arrival box now and then (full page): where things stand, 20 px a cell, nothing that can be read */
    static int covered; static int64_t covered_at;
    if (both && page_now == FULL && (!strncmp(b, "no ", 3) || strstr(b, " lines ")) && covered < 4 && now_ms() - covered_at > 15000) {
        char g[640]; int k = 0; covered++; covered_at = now_ms();
        for (int y = 320; y + 20 <= 720; y += 20) { for (int x = 1212; x + 20 <= 1792; x += 20) { unsigned v = 0; for (int j = 0; j < 20; j += 4) for (int i = 0; i < 20; i += 4) v += frame[((size_t)(y + j) * W + x + i) * 4 + 1]; g[k++] = "0123456789abcdef"[v / 25 / 16]; } g[k++] = '/'; }
        g[k] = 0; say("log over the arrival box: %s", g);
    }
    /* each kind of answer once: how the card lies in this car, or what was there instead */
    char kind[24]; snprintf(kind, sizeof kind, "%d%d%.20s", both, 0, both ? a[0] == 's' ? "split" : "" : strcmp(b, "not looked for") ? b : a);
    for (char *q = kind; *q; q++) if (*q >= '0' && *q <= '9' && q > kind + 1) *q = '#';
    int known = 0; for (int i = 0; i < tolds; i++) known |= !strcmp(told[i], kind);
    if (!known && tolds < 12) { strcpy(told[tolds++], kind); say("log %s; turn: %s; arrival: %s", both ? "the card is there" : "no card", a, b); }
    if (send_all(both ? "seen 1\n" : "seen 0\n", 7) < 0) client_end();
}
static void command(char *l) {
    if (!strncmp(l, "stop", 4)) { asked = 0; grab_stop(); retry_at = 0; return; }
    int f, tw, th, rw, rh, hd, nw = 0, nh = 0;
    if (sscanf(l, "show %d %dx%d %dx%d %d %dx%d", &f, &tw, &th, &rw, &rh, &hd, &nw, &nh) < 6) { say("no such command"); return; }
    if (f < 1 || f > 4 || tw < 0 || th < 0 || tw > MOST_W || th > MOST_H || (tw && (tw < 100 || th < 80)) || rw < 200 || rw > MOST_W || rh < 20 || rh > MOST_H || nw < 0 || nh < 0 || nw > MOST_W || nh > MOST_H || (nw && (nw < 150 || nh < 30))) { say("no: 1 to 4 pictures a second, 100x80 to %dx%d and 200x20 to %dx%d", MOST_W, MOST_H, MOST_W, MOST_H); return; }
    box[0].w = tw; box[0].h = tw ? th : 0; box[1].w = rw; box[1].h = rh; head = hd; box[2].w = nw; box[2].h = nw ? nh : 0; box[0].sent = box[1].sent = box[2].sent = 0; asked = 1;
    if (!helped) { helped = 1; grab_stop(); fps = f; waiting = 1; order('h'); return; }
    if (waiting) { fps = f; return; }
    if (!running || f != fps) { fps = f; if (good < 0) way = 0; grab_start(); }
}

int main(int argc, char **argv) {
    for (int i = 1; i < argc; i++) {
        const char *a = argv[i], *v = i + 1 < argc ? argv[i + 1] : NULL;
        if (!strcmp(a, "--version")) { puts(VERSION); return 0; }
        if (v && !strcmp(a, "--socket")) o_sock = v; else if (v && !strcmp(a, "--grabber")) o_grabber = v; else if (v && !strcmp(a, "--wayland")) o_wayland = v; else if (v && !strcmp(a, "--group")) o_group = v;
        else { fprintf(stderr, "usage: %s [--socket PATH] [--grabber PROGRAM] [--wayland DIR] [--group NAME]\n", argv[0]); return 2; }
        i++;
    }
    struct sigaction sa; memset(&sa, 0, sizeof sa); sa.sa_handler = on_sig; sigaction(SIGTERM, &sa, NULL); sigaction(SIGINT, &sa, NULL); signal(SIGPIPE, SIG_IGN);
    struct sockaddr_un un; memset(&un, 0, sizeof un); un.sun_family = AF_UNIX;
    if (strlen(o_sock) >= sizeof un.sun_path) return 2;
    strcpy(un.sun_path, o_sock);
    char dir[200]; snprintf(dir, sizeof dir, "%s", o_sock); char *sl = strrchr(dir, '/'); if (!sl || sl == dir) return 2; *sl = 0;
    if (mkdir(dir, 0755) < 0 && errno != EEXIST) { perror(dir); return 1; }
    snprintf(fifo, sizeof fifo, "%s/screen.fifo", dir);
    unlink(o_sock);
    int ls = socket(AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC, 0), g = group_scan(o_group, NULL, NULL, NULL, 0);
    umask(0177);
    if (ls < 0 || bind(ls, (struct sockaddr *)&un, sizeof un) < 0 || listen(ls, 2) < 0) { perror(o_sock); return 1; }
    if (g >= 0 && geteuid() == 0 && (chown(o_sock, 0, (gid_t)g) < 0 || chmod(o_sock, 0660) < 0)) perror("socket rights");
    umask(022);
    int a[2], b[2], e[2];
    if (pipe2(a, 0) < 0 || pipe2(b, 0) < 0 || pipe2(e, O_NONBLOCK) < 0) { perror("pipe"); return 1; }
    pid_t st = fork();
    if (st < 0) { perror("fork"); return 1; }
    if (st == 0) { close(a[1]); close(b[0]); close(e[0]); close(ls); starter(a[0], b[1], e[1]); }
    close(a[0]); close(b[1]); close(e[1]); to_starter = a[1]; from_starter = b[0]; err_fd = e[0];
    fcntl(to_starter, F_SETFD, FD_CLOEXEC);
    struct stat ws; char about[120]; if (stat(o_wayland, &ws)) snprintf(about, sizeof about, "%s: %s", o_wayland, strerror(errno)); else snprintf(about, sizeof about, "%s %o %u:%u", o_wayland, ws.st_mode & 07777, ws.st_uid, ws.st_gid);
    frame = malloc(FRAME); for (int i = 0; i < 3; i++) { box[i].now = malloc(MOST_W * MOST_H * 4); box[i].last = malloc(MOST_W * MOST_H * 4); if (!box[i].now || !box[i].last) return 1; }
    if (!frame) return 1;
    if (geteuid() == 0 && become(OWN_ID, OWN_ID, NULL, 0) < 0) { perror("our own account"); return 1; }
    prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0);
    fprintf(stderr, "animotion-screen " VERSION " on %s, uid %d, %s\n", o_sock, (int)getuid(), about);
    char line[200]; size_t ln = 0;
    while (!quit_all) {
        struct pollfd p[5] = { { ls, POLLIN, 0 }, { from_starter, POLLIN, 0 }, { waiting ? -1 : err_fd, POLLIN, 0 }, { cfd, POLLIN, 0 }, { pic, POLLIN, 0 } };
        if (poll(p, 5, 500) < 0 && errno != EINTR) break;
        if (p[0].revents & POLLIN) {
            int c = accept4(ls, NULL, NULL, SOCK_CLOEXEC);
            if (c >= 0) { client_end(); cfd = c; ln = 0; struct timeval tv = { 1, 0 }; setsockopt(c, SOL_SOCKET, SO_SNDTIMEO, &tv, sizeof tv); say("hello " VERSION); say("log %s", about); }
            continue;
        }
        if (p[1].revents) {
            char c; if (read(from_starter, &c, 1) <= 0) break;
            if (c == 'h') {
                static char t[3000]; ssize_t n = read(err_fd, t, sizeof t - 1); waiting = 0;
                for (ssize_t i = 0; i < n; i++) if (t[i] < 32 || t[i] > 126) t[i] = ' ';
                if (n > 0) { t[n] = 0; for (ssize_t i = 0; i < n && i < 2000; i += 230) say("log the screen program: %.230s", t + i); }
                if (asked && cfd >= 0) { way = 0; grab_start(); }
                continue;
            }
            if (c == 's' && running && pic < 0) { started = 1; pic = open(fifo, O_RDWR | O_NONBLOCK | O_CLOEXEC); if (pic < 0) { snprintf(words, sizeof words, "%s", strerror(errno)); grab_failed("its pipe"); } else fcntl(pic, F_SETPIPE_SZ, 1 << 20); }
            else if (c == 'f' && running) grab_failed("not started");
            else if (c == 'x' && running && started) { char t[512]; ssize_t n = read(err_fd, t, sizeof t - 1); if (n > 0 && !words[0]) { t[n] = 0; t[strcspn(t, "\n")] = 0; snprintf(words, sizeof words, "%.190s", t); } grab_failed("it ended"); }
        }
        if (p[2].revents & POLLIN) {                 /* (a line for each picture is normal there: only those before the first count) */
            char t[1024]; ssize_t n = read(err_fd, t, sizeof t - 1);
            if (n > 0 && !frames) { t[n] = 0; char *s = NULL; for (char *q = strtok_r(t, "\n", &s); q; q = strtok_r(NULL, "\n", &s)) if (!strstr(q, "libdrm") || !words[0]) snprintf(words, sizeof words, "%.190s", q); for (char *q = words; *q; q++) if (*q < 32 || *q > 126) *q = ' '; }
        }
        if (cfd >= 0 && p[3].fd == cfd && p[3].revents) {
            ssize_t n = read(cfd, line + ln, sizeof line - 1 - ln);
            if (n <= 0) client_end();
            else { ln += (size_t)n; line[ln] = 0; char *nl; while (cfd >= 0 && (nl = strchr(line, '\n'))) { *nl = 0; command(line); ln -= (size_t)(nl + 1 - line); memmove(line, nl + 1, ln + 1); } if (ln >= sizeof line - 1) client_end(); }
        }
        if (pic >= 0 && p[4].fd == pic && (p[4].revents & POLLIN)) {
            ssize_t n = read(pic, frame + got, FRAME - got);
            if (n > 0) { got += (size_t)n; if (got == FRAME) { got = 0; last_at = now_ms(); frame_done(); } }
        }
        int64_t t = now_ms();
        if (running && t - last_at > (frames ? 5000 : 8000)) grab_failed("none in time");
        if (!running && asked && cfd >= 0 && retry_at && t >= retry_at) { retry_at = 0; grab_start(); }
    }
    close(to_starter);                               /* the starter ends with it: stops the program, tidies the folder */
    waitpid(st, NULL, 0);
    return 0;
}
