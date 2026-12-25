/*
 * animotion-xstream - ANIMOTION's video helper for the Arcade (Xbox Cloud Gaming, step 1: can this car decode a game
 * stream and show it?). Copyright (c) 2026 ANIMOTION. All rights reserved (LICENSE at the repository's root).
 *
 * A Store tool: a service, started as root, that listens on /run/animotion-xstream/xstream.sock (group tm_oap_app,
 * the apps') and then runs as nobody with the video group (the head unit's video decoder, /dev/dri/renderD128, is
 * root:video 660, closed to apps). On "test" it decodes the H.264 clip installed beside it (1280x720, 60 frames a
 * second, as Xbox Cloud Gaming streams) and reports how fast:
 *
 *   hardware  Intel's Media SDK (the head unit's libmfxhw64, API 1.24, the library its own map and CarPlay pictures
 *             use) over VA-API on renderD128, frames copied to system memory as NV12
 *   software  libavcodec (the head unit's libavcodec.so.57, FFmpeg 3.4), 4 threads, I420
 *
 * each first as fast as it goes (no showing), then the faster one paced at the clip's rate for N seconds, every frame
 * written to /dev/shm/mgu-video-animotion-xstream for the Store's renderer (mgu-render's protocol 4: a 64-byte header,
 * 3 slots; the app names the file with VIDEO and draws op 19). Nothing is linked but the C library: the decoders are
 * opened with dlopen, so one binary runs on any head unit and says what it found.
 *
 * Commands, one line each, from an app on the socket (one at a time; a second waits):
 *   test [nv12] [secs=N] [hw|sw]   the test (nv12: the renderer takes NV12; secs: how long on screen, 3..120, 20)
 *   stop                           the test ends now
 * Lines back, JSON:  {"ev":"info"...} {"ev":"bench"...} {"ev":"video","path","w","h","dec"} {"ev":"stats"...}
 *                    {"ev":"done"...} {"ev":"error","text"}
 *
 *   animotion-xstream [--socket PATH] [--group NAME] [--clip FILE] [--frames FILE] [--user NAME] [--once [ARGS]] [-v]
 *   --once "test secs=5": run one test with its lines on stdout, then exit (the bench, and a check by hand)
 *
 * Built to run on the head unit's glibc 2.27 (tools/build.sh): its own _start, dlopen pinned to GLIBC_2.2.5, and the
 * head unit's program loader, /lib/ld-linux-x86-64.so.2 (0.1.1: 0.1.0 asked for /lib64's, which the car hasn't).
 */
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <grp.h>
#include <math.h>
#include <poll.h>
#include <pwd.h>
#include <signal.h>
#include <stdarg.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/resource.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/types.h>
#include <sys/un.h>
#include <time.h>
#include <unistd.h>
#include <dlfcn.h>
#include "xs_mfx.h"

#define VERSION "0.3.1"

/* ---- the head unit's glibc 2.27: the start of the program and dlopen as that glibc has them ---- */
#ifndef XS_NATIVE_START
__asm__(".symver __libc_start_main,__libc_start_main@GLIBC_2.2.5");
__asm__(".symver dlopen,dlopen@GLIBC_2.2.5");
__asm__(".symver dlsym,dlsym@GLIBC_2.2.5");
__asm__(".symver dladdr,dladdr@GLIBC_2.2.5");      /* 0.2.15: mirror.c finds libdns_sd's file */
__asm__(".symver dlerror,dlerror@GLIBC_2.2.5");
__asm__(".symver dlclose,dlclose@GLIBC_2.2.5");
int main(int argc, char **argv);
/* the program's constructors and destructors (0.2.0: libdatachannel and libstdc++ have them), run as glibc 2.27 runs
 * them for a program that brings its own start: init and fini passed to __libc_start_main */
extern void (*__preinit_array_start[])(int, char **, char **) __attribute__((weak));
extern void (*__preinit_array_end[])(int, char **, char **) __attribute__((weak));
extern void (*__init_array_start[])(int, char **, char **) __attribute__((weak));
extern void (*__init_array_end[])(int, char **, char **) __attribute__((weak));
extern void (*__fini_array_start[])(void) __attribute__((weak));
extern void (*__fini_array_end[])(void) __attribute__((weak));
__attribute__((used)) void xs_init(int argc, char **argv, char **envp) {
    for (size_t i = 0; __preinit_array_start && __preinit_array_start + i < __preinit_array_end; i++) __preinit_array_start[i](argc, argv, envp);
    for (size_t i = 0; __init_array_start && __init_array_start + i < __init_array_end; i++) __init_array_start[i](argc, argv, envp);
}
__attribute__((used)) void xs_fini(void) {
    if (!__fini_array_start) return;
    for (size_t i = (size_t)(__fini_array_end - __fini_array_start); i-- > 0;) __fini_array_start[i]();
}
__asm__(
    ".text\n.globl _start\n.type _start,@function\n_start:\n"
    "  xor %ebp, %ebp\n"
    "  mov %rdx, %r9\n"                 /* the dynamic linker's fini */
    "  pop %rsi\n"                      /* argc */
    "  mov %rsp, %rdx\n"                /* argv */
    "  and $-16, %rsp\n"
    "  push %rax\n"
    "  push %rsp\n"                     /* stack end */
    "  lea xs_fini(%rip), %r8\n"        /* fini */
    "  lea xs_init(%rip), %rcx\n"       /* init: the constructors */
    "  lea main(%rip), %rdi\n"
    "  call *__libc_start_main@GOTPCREL(%rip)\n"
    "  hlt\n");
#endif

/* ---------------- small things ---------------- */
static int verbose = 0;
static FILE *out = NULL;                 /* event lines: the client's socket, or stdout with --once */
static int cfd = -1;                     /* the client */

static double now_s(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return t.tv_sec + t.tv_nsec / 1e9; }
static double cpu_s(void) {
    struct rusage r; getrusage(RUSAGE_SELF, &r);
    return r.ru_utime.tv_sec + r.ru_utime.tv_usec / 1e6 + r.ru_stime.tv_sec + r.ru_stime.tv_usec / 1e6;
}
static void logf_(const char *f, ...) {
    va_list a; va_start(a, f);
    fprintf(stderr, "animotion-xstream: "); vfprintf(stderr, f, a); fputc('\n', stderr);
    va_end(a);
}
/* a JSON string's inside: quotes, backslashes and control characters escaped */
static void jstr(char *d, size_t n, const char *s) {
    size_t o = 0;
    for (; s && *s && o + 7 < n; s++) {
        unsigned char c = (unsigned char)*s;
        if (c == '"' || c == '\\') { d[o++] = '\\'; d[o++] = c; }
        else if (c < 32) o += snprintf(d + o, n - o, "\\u%04x", c);
        else d[o++] = c;
    }
    d[o] = 0;
}
/* one event line to the client (and the log with -v) */
#include <pthread.h>
static pthread_mutex_t ev_lock = PTHREAD_MUTEX_INITIALIZER;
static void ev(const char *f, ...) {
    static char b[49152];                         /* (an offer's SDP fits) */
    pthread_mutex_lock(&ev_lock);
    va_list a; va_start(a, f); vsnprintf(b, sizeof b - 2, f, a); va_end(a);
    if (verbose) logf_("%s", b);
    size_t n = strlen(b); b[n++] = '\n'; b[n] = 0;
    if (out) { fputs(b, out); fflush(out); pthread_mutex_unlock(&ev_lock); return; }
    if (cfd >= 0) { const char *p = b; while (n) { ssize_t w = write(cfd, p, n); if (w <= 0) { if (errno == EINTR) continue; break; } p += w; n -= (size_t)w; } }
    pthread_mutex_unlock(&ev_lock);
}
static void ev_error(const char *what) { char j[1024]; jstr(j, sizeof j, what); ev("{\"ev\":\"error\",\"text\":\"%s\"}", j); }
static int num(const char *s, int dflt) { int v = 0, any = 0; while (*s >= '0' && *s <= '9') { v = v * 10 + (*s++ - '0'); any = 1; } return any ? v : dflt; }
static void *lib(const char *const *names, char *found, size_t n) {
    for (int i = 0; names[i]; i++) { void *h = dlopen(names[i], RTLD_NOW | RTLD_LOCAL); if (h) { snprintf(found, n, "%s", names[i]); return h; } }
    snprintf(found, n, "%s", dlerror() ? "not found" : "not found");
    return NULL;
}

/* ---------------- the clip ---------------- */
static uint8_t *clip = NULL;
static size_t clip_len = 0;
static int load_clip(const char *path) {
    int fd = open(path, O_RDONLY | O_CLOEXEC);
    if (fd < 0) return -1;
    off_t n = lseek(fd, 0, SEEK_END);
    if (n <= 0 || n > (64 << 20)) { close(fd); return -1; }
    clip = malloc((size_t)n + 64);
    if (!clip) { close(fd); return -1; }
    size_t got = 0;
    while (got < (size_t)n) { ssize_t r = pread(fd, clip + got, (size_t)n - got, (off_t)got); if (r <= 0) break; got += (size_t)r; }
    close(fd);
    memset(clip + got, 0, 64);
    clip_len = got;
    return got == (size_t)n ? 0 : -1;
}

/* ---------------- the renderer's frame file (mgu-render PROTOCOL.md "Video") ---------------- */
#define NSLOT 3
typedef struct { int fd; int w, h, nv12; uint32_t seq, slot; size_t fsz; uint8_t *buf; char path[128]; int sharp; } vfile;
/* 0.2.0: the frame file is made once, at the start, before the service gives up root (it then runs as its own uid,
 * for the uplink's internet, and the renderer takes a frame file only from the app's uid, root or nobody): kept open,
 * written by every test and stream after; its seq goes on from where the last left it */
static int vf_keep = -1;
static const char *frames_path = "/dev/shm/mgu-video-animotion-xstream";
static int vf_make(const char *path) {
    unlink(path);
    vf_keep = open(path, O_RDWR | O_CREAT | O_EXCL | O_CLOEXEC | O_NOFOLLOW, 0644);
    if (vf_keep >= 0 && fchmod(vf_keep, 0644) < 0) { /* (as made) */ }
    return vf_keep;
}
static int vf_open(vfile *v, const char *path, int w, int h, int nv12) {
    memset(v, 0, sizeof *v); v->fd = -1;
    if (vf_keep < 0 && vf_make(path) < 0) return -1;
    v->fd = dup(vf_keep);
    if (v->fd < 0) return -1;
    uint32_t old[6] = { 0 };
    if (pread(v->fd, old, sizeof old, 0) == (ssize_t)sizeof old && old[0] == 0x4656474d) { v->seq = old[4]; v->slot = old[5] % NSLOT; }
    v->w = w & ~1; v->h = h & ~1; v->nv12 = nv12;
    v->fsz = (size_t)v->w * v->h * 3 / 2;
    v->buf = malloc(v->fsz);
    if (!v->buf || ftruncate(v->fd, 64 + NSLOT * v->fsz) < 0) return -1;
    uint32_t hd[16] = { 0x4656474d, 1, (uint32_t)v->w, (uint32_t)v->h, v->seq, v->slot, NSLOT, 0 /* BT.601 */, 0 /* limited */, (uint32_t)(nv12 ? 1 : 0) };
    return pwrite(v->fd, hd, 64, 0) == 64 ? 0 : -1;
}
/* the frame in v->buf into the next slot, then slot, then seq */
/* 0.2.11: the picture's brightness sharpened on the CPU (an unsharp mask on the four neighbours), for when the chip's
 * own detail enhancement isn't there (the bench's software decoder; a car whose Media SDK has no VPP). amt 0-100. */
static uint8_t *shb[2]; static int shb_w;
static void sharpen_y(uint8_t *Y, int w, int h, int amt) {
    if (amt <= 0 || w < 3 || h < 3) return;
    if (shb_w < w) { free(shb[0]); free(shb[1]); shb[0] = malloc((size_t)w); shb[1] = malloc((size_t)w); shb_w = shb[0] && shb[1] ? w : 0; if (!shb_w) return; }
    int k = amt * 2;                                 /* 40: 0.31, 80: 0.62 of the difference added */
    uint8_t *prev = shb[0], *cur = shb[1];
    memcpy(prev, Y, (size_t)w);
    for (int y = 1; y < h - 1; y++) {
        uint8_t *row = Y + (size_t)y * w; const uint8_t *dn = row + w;
        memcpy(cur, row, (size_t)w);
        for (int x = 1; x < w - 1; x++) {
            int c = cur[x], d = 4 * c - prev[x] - dn[x] - cur[x - 1] - cur[x + 1];
            int o = c + ((d * k) >> 8);
            row[x] = (uint8_t)(o < 0 ? 0 : o > 255 ? 255 : o);
        }
        uint8_t *t = prev; prev = cur; cur = t;
    }
}
static double sh_cpu_ms;                            /* 0.2.12: the last frame's CPU sharpening, ms */
static void vf_commit(vfile *v) {
    if (v->sharp > 0 && v->buf) { struct timespec a, b; clock_gettime(CLOCK_MONOTONIC, &a); sharpen_y(v->buf, v->w, v->h, v->sharp); clock_gettime(CLOCK_MONOTONIC, &b); sh_cpu_ms += (b.tv_sec - a.tv_sec) * 1e3 + (b.tv_nsec - a.tv_nsec) / 1e6; }
    uint32_t slot = (v->slot + 1) % NSLOT;
    if (pwrite(v->fd, v->buf, v->fsz, 64 + (off_t)slot * (off_t)v->fsz) != (ssize_t)v->fsz) return;
    v->slot = slot; v->seq++;
    if (pwrite(v->fd, &v->slot, 4, 20) != 4 || pwrite(v->fd, &v->seq, 4, 16) != 4) return;
}
static void vf_close(vfile *v) { if (v->fd >= 0) close(v->fd); v->fd = -1; free(v->buf); v->buf = NULL; }
/* NV12 (pitch) into the file's layout: NV12 as it is, or I420 (U and V apart) for a renderer without NV12 */
static void vf_nv12(vfile *v, const uint8_t *y, const uint8_t *uv, int pitch) {
    int w = v->w, h = v->h;
    for (int r = 0; r < h; r++) memcpy(v->buf + (size_t)r * w, y + (size_t)r * pitch, w);
    uint8_t *d = v->buf + (size_t)w * h;
    if (v->nv12) { for (int r = 0; r < h / 2; r++) memcpy(d + (size_t)r * w, uv + (size_t)r * pitch, w); }
    else {
        uint8_t *du = d, *dv = d + (size_t)(w / 2) * (h / 2);
        for (int r = 0; r < h / 2; r++) {
            const uint8_t *s = uv + (size_t)r * pitch;
            for (int x = 0; x < w / 2; x++) { du[x] = s[2 * x]; dv[x] = s[2 * x + 1]; }
            du += w / 2; dv += w / 2;
        }
    }
    vf_commit(v);
}
/* I420 planes (each with its line size) into the file's layout */
static void vf_i420(vfile *v, uint8_t *const p[3], const int ls[3]) {
    int w = v->w, h = v->h;
    for (int r = 0; r < h; r++) memcpy(v->buf + (size_t)r * w, p[0] + (size_t)r * ls[0], w);
    uint8_t *d = v->buf + (size_t)w * h;
    if (v->nv12) {
        for (int r = 0; r < h / 2; r++) { const uint8_t *u = p[1] + (size_t)r * ls[1], *vv = p[2] + (size_t)r * ls[2]; for (int x = 0; x < w / 2; x++) { d[2 * x] = u[x]; d[2 * x + 1] = vv[x]; } d += w; }
    } else {
        for (int r = 0; r < h / 2; r++) memcpy(d + (size_t)r * (w / 2), p[1] + (size_t)r * ls[1], w / 2);
        d += (size_t)(w / 2) * (h / 2);
        for (int r = 0; r < h / 2; r++) memcpy(d + (size_t)r * (w / 2), p[2] + (size_t)r * ls[2], w / 2);
    }
    vf_commit(v);
}

/* ---------------- a decoder: next frame in, out to a callback ---------------- */
typedef struct dec dec;
typedef void (*frame_cb)(void *ctx, dec *d);
struct dec {
    const char *name;                    /* "hardware" or "software" */
    int w, h;                            /* the picture (cropped) */
    int (*next)(dec *d);                 /* decode until one frame is out: 1, 0 none (an error: d->err) */
    void (*show)(dec *d, vfile *v);      /* the last frame into the file */
    void (*close)(dec *d);
    char err[256], what[512];            /* what went wrong; what it is (libraries, versions) */
    double fps;                          /* as fast as it went (bench) */
    void *p;
};

/* ---- hardware: Media SDK over VA-API ---- */
typedef void *VADisplay;
typedef struct {
    void *va, *vadrm, *mfx; int drm; VADisplay dpy; mfxSession s; mfxVideoParam par;
    mfxFrameSurface1 *surf; int nsurf; uint8_t *mem; mfxBitstream bs; size_t at; mfxFrameSurface1 *last;
    int started, vmaj, vmin; mfxIMPL impl; mfxVersion got; const char *node; char libs[200], vendor[160];
    VADisplay (*vaGetDisplayDRM)(int); int (*vaInitialize)(VADisplay, int *, int *); int (*vaTerminate)(VADisplay);
    const char *(*vaQueryVendorString)(VADisplay); const char *(*vaErrorStr)(int);
    mfxStatus (*Init)(mfxIMPL, mfxVersion *, mfxSession *); mfxStatus (*InitEx)(mfxInitParam, mfxSession *); mfxStatus (*Close)(mfxSession);
    mfxStatus (*QueryIMPL)(mfxSession, mfxIMPL *); mfxStatus (*QueryVersion)(mfxSession, mfxVersion *);
    mfxStatus (*SetHandle)(mfxSession, int, mfxHDL); mfxStatus (*Sync)(mfxSession, mfxSyncPoint, mfxU32);
    mfxStatus (*Header)(mfxSession, mfxBitstream *, mfxVideoParam *); mfxStatus (*IOSurf)(mfxSession, mfxVideoParam *, mfxFrameAllocRequest *);
    mfxStatus (*DInit)(mfxSession, mfxVideoParam *); mfxStatus (*DClose)(mfxSession);
    mfxStatus (*Decode)(mfxSession, mfxBitstream *, mfxFrameSurface1 *, mfxFrameSurface1 **, mfxSyncPoint *);
    /* 0.2.11: the video processor, for its detail enhancement (optional: missing, the CPU's sharpening instead) */
    mfxStatus (*VQuery)(mfxSession, mfxVideoParam *, mfxFrameAllocRequest *); mfxStatus (*VInit)(mfxSession, mfxVideoParam *);
    mfxStatus (*VRun)(mfxSession, mfxFrameSurface1 *, mfxFrameSurface1 *, void *, mfxSyncPoint *); mfxStatus (*VClose)(mfxSession);
    int vpp_on, vpp_factor, vpp_failed, vpp_warn, nvs; mfxVideoParam vpar; mfxExtVPPDetail det; mfxExtBuffer *vext[1];
    mfxFrameSurface1 *vsurf; uint8_t *vmem; char vpp_err[120];
} hw_t;
#define BS_MAX (4 << 20)
/* the bitstream topped up from the clip, round and round (the clip starts with its SPS, PPS and an IDR frame) */
static void hw_feed(hw_t *h) {
    mfxBitstream *b = &h->bs;
    if (b->DataOffset) { memmove(b->Data, b->Data + b->DataOffset, b->DataLength); b->DataOffset = 0; }
    while (b->DataLength < b->MaxLength / 2) {
        size_t n = clip_len - h->at, room = b->MaxLength - b->DataLength;
        if (n > room) n = room;
        memcpy(b->Data + b->DataLength, clip + h->at, n);
        b->DataLength += (mfxU32)n; h->at += n;
        if (h->at >= clip_len) h->at = 0;
    }
}
static int hw_next(dec *d) {
    hw_t *h = d->p;
    for (int guard = 0; guard < 2000; guard++) {
        mfxFrameSurface1 *work = NULL, *o = NULL;
        for (int i = 0; i < h->nsurf; i++) if (!h->surf[i].Data.Locked) { work = &h->surf[i]; break; }
        if (!work) { snprintf(d->err, sizeof d->err, "no free surface (%d)", h->nsurf); return 0; }
        mfxSyncPoint sp = NULL;
        mfxStatus st = h->Decode(h->s, &h->bs, work, &o, &sp);
        if (st == MFX_ERR_MORE_DATA) { hw_feed(h); continue; }
        if (st == MFX_ERR_MORE_SURFACE || st == MFX_WRN_VIDEO_PARAM_CHANGED) continue;
        if (st == MFX_WRN_DEVICE_BUSY) { struct timespec t = { 0, 500000 }; nanosleep(&t, NULL); continue; }
        if (st < 0) { snprintf(d->err, sizeof d->err, "DecodeFrameAsync %d", st); return 0; }
        if (sp) {
            st = h->Sync(h->s, sp, 2000);
            if (st < 0) { snprintf(d->err, sizeof d->err, "SyncOperation %d", st); return 0; }
            h->last = o;
            return 1;
        }
    }
    snprintf(d->err, sizeof d->err, "no frame after 2000 tries");
    return 0;
}
static void hw_show(dec *d, vfile *v) {
    hw_t *h = d->p; mfxFrameSurface1 *s = h->last;
    if (!s || !s->Data.Y) return;
    vf_nv12(v, s->Data.Y + (size_t)s->Info.CropY * s->Data.Pitch + s->Info.CropX, s->Data.UV + (size_t)(s->Info.CropY / 2) * s->Data.Pitch + s->Info.CropX, s->Data.Pitch);
}
static void vpp_stop(hw_t *h) {
    if (h->vpp_on && h->VClose) h->VClose(h->s);
    h->vpp_on = 0; free(h->vsurf); free(h->vmem); h->vsurf = NULL; h->vmem = NULL; h->nvs = 0;
}
static void hw_close(dec *d) {
    hw_t *h = d->p;
    if (!h) return;
    if (h->s) { vpp_stop(h); if (h->started) h->DClose(h->s); h->Close(h->s); }
    if (h->dpy && h->vaTerminate) h->vaTerminate(h->dpy);
    if (h->drm >= 0) close(h->drm);
    free(h->surf); free(h->mem); free(h->bs.Data);
    if (h->mfx) dlclose(h->mfx);
    if (h->vadrm) dlclose(h->vadrm);
    if (h->va) dlclose(h->va);
    free(h); d->p = NULL;
}
#define SYM(lib, var, name) do { *(void **)&(var) = dlsym(lib, name); if (!(var)) { snprintf(d->err, sizeof d->err, "%s has no %s", #lib, name); return -1; } } while (0)
/* gpu: the frames copied to system memory by the GPU (MFXInitEx GPUCopy), else by the library on the CPU (0.1.1 on the
 * car: 41.8 frames a second as fast as it goes, 77% of a core: the copy out of video memory on the CPU, presumably) */
static int hw_session(dec *d, int gpu) {
    hw_t *h = calloc(1, sizeof *h); if (!h) return -1;
    h->drm = -1; d->p = h; d->name = gpu ? "hardware, GPU copy" : "hardware, CPU copy"; d->next = hw_next; d->show = hw_show; d->close = hw_close;
    static const char *const VA[] = { "libva.so.1", "libva.so.2", "libva.so", NULL };
    static const char *const VADRM[] = { "libva-drm.so.1", "libva-drm.so.2", "libva-drm.so", NULL };
    static const char *const MFX[] = { "libmfxhw64.so", "libmfxhw64-p.so.1.24", "/usr/lib/libmfxhw64-p.so.1.24", "libmfxhw64.so.1", "libmfx.so.1", NULL };
    char fva[64], fdrm[64], fmfx[96];
    if (!(h->va = lib(VA, fva, sizeof fva))) { snprintf(d->err, sizeof d->err, "no libva"); return -1; }
    if (!(h->vadrm = lib(VADRM, fdrm, sizeof fdrm))) { snprintf(d->err, sizeof d->err, "no libva-drm"); return -1; }
    if (!(h->mfx = lib(MFX, fmfx, sizeof fmfx))) { snprintf(d->err, sizeof d->err, "no Media SDK library (libmfxhw64)"); return -1; }
    void *va = h->va, *vadrm = h->vadrm, *mfx = h->mfx;
    SYM(vadrm, h->vaGetDisplayDRM, "vaGetDisplayDRM"); SYM(va, h->vaInitialize, "vaInitialize"); SYM(va, h->vaTerminate, "vaTerminate");
    SYM(va, h->vaQueryVendorString, "vaQueryVendorString"); SYM(va, h->vaErrorStr, "vaErrorStr");
    SYM(mfx, h->Init, "MFXInit"); SYM(mfx, h->Close, "MFXClose");
    if (gpu) SYM(mfx, h->InitEx, "MFXInitEx"); SYM(mfx, h->QueryIMPL, "MFXQueryIMPL"); SYM(mfx, h->QueryVersion, "MFXQueryVersion");
    SYM(mfx, h->SetHandle, "MFXVideoCORE_SetHandle"); SYM(mfx, h->Sync, "MFXVideoCORE_SyncOperation");
    SYM(mfx, h->Header, "MFXVideoDECODE_DecodeHeader"); SYM(mfx, h->IOSurf, "MFXVideoDECODE_QueryIOSurf");
    *(void **)&h->VQuery = dlsym(mfx, "MFXVideoVPP_QueryIOSurf"); *(void **)&h->VInit = dlsym(mfx, "MFXVideoVPP_Init");
    *(void **)&h->VRun = dlsym(mfx, "MFXVideoVPP_RunFrameVPPAsync"); *(void **)&h->VClose = dlsym(mfx, "MFXVideoVPP_Close");
    SYM(mfx, h->DInit, "MFXVideoDECODE_Init"); SYM(mfx, h->DClose, "MFXVideoDECODE_Close"); SYM(mfx, h->Decode, "MFXVideoDECODE_DecodeFrameAsync");
    static const char *const NODES[] = { "/dev/dri/renderD128", "/dev/dri/renderD129", "/dev/dri/card0", NULL };
    const char *node = NULL;
    for (int i = 0; NODES[i] && h->drm < 0; i++) { h->drm = open(NODES[i], O_RDWR | O_CLOEXEC); if (h->drm >= 0) node = NODES[i]; }
    if (h->drm < 0) { snprintf(d->err, sizeof d->err, "cannot open /dev/dri/renderD128: %s", strerror(errno)); return -1; }
    h->dpy = h->vaGetDisplayDRM(h->drm);
    if (!h->dpy) { snprintf(d->err, sizeof d->err, "vaGetDisplayDRM failed on %s", node); return -1; }
    int maj = 0, min = 0, vs = h->vaInitialize(h->dpy, &maj, &min);
    if (vs) { snprintf(d->err, sizeof d->err, "vaInitialize: %s", h->vaErrorStr(vs)); h->dpy = NULL; return -1; }
    const char *vendor = h->vaQueryVendorString(h->dpy);
    mfxVersion ver = { { 0, 1 } };
    mfxStatus st;
    if (gpu) {
        mfxInitParam ip; memset(&ip, 0, sizeof ip);
        ip.Implementation = MFX_IMPL_HARDWARE; ip.Version = ver; ip.GPUCopy = MFX_GPUCOPY_ON;
        st = h->InitEx(ip, &h->s);
    } else st = h->Init(MFX_IMPL_HARDWARE, &ver, &h->s);
    if (st < 0) { snprintf(d->err, sizeof d->err, "%s %d", gpu ? "MFXInitEx (GPU copy)" : "MFXInit", st); h->s = NULL; return -1; }
    mfxIMPL impl = 0; mfxVersion got = { { 0, 0 } };
    h->QueryIMPL(h->s, &impl); h->QueryVersion(h->s, &got);
    st = h->SetHandle(h->s, MFX_HANDLE_VA_DISPLAY, h->dpy);
    if (st < 0) { snprintf(d->err, sizeof d->err, "SetHandle(VA display) %d", st); return -1; }
    h->bs.MaxLength = BS_MAX; h->bs.Data = malloc(BS_MAX);
    if (!h->bs.Data) return -1;
    h->vmaj = maj; h->vmin = min; h->impl = impl; h->got = got; h->node = node;
    snprintf(h->libs, sizeof h->libs, "%s, %s", fva, fmfx);
    jstr(h->vendor, sizeof h->vendor, vendor ? vendor : "?");
    return 0;
}
/* the decoder from the header in h->bs (SPS, PPS): its surfaces, then Init; again after a change of size */
static int hw_start(dec *d) {
    hw_t *h = d->p;
    mfxStatus st;
    if (h->started) { vpp_stop(h); h->DClose(h->s); h->started = 0; free(h->surf); free(h->mem); h->surf = NULL; h->mem = NULL; h->last = NULL; }
    memset(&h->par, 0, sizeof h->par);
    h->par.mfx.CodecId = MFX_CODEC_AVC; h->par.IOPattern = MFX_IOPATTERN_OUT_SYSTEM_MEMORY; h->par.AsyncDepth = 1;
    st = h->Header(h->s, &h->bs, &h->par);
    if (st < 0) { snprintf(d->err, sizeof d->err, "DecodeHeader %d", st); return -1; }
    h->par.IOPattern = MFX_IOPATTERN_OUT_SYSTEM_MEMORY; h->par.AsyncDepth = 1;
    mfxFrameAllocRequest req; memset(&req, 0, sizeof req);
    st = h->IOSurf(h->s, &h->par, &req);
    if (st < 0) { snprintf(d->err, sizeof d->err, "QueryIOSurf %d", st); return -1; }
    int W = h->par.mfx.FrameInfo.Width, H = h->par.mfx.FrameInfo.Height;
    int pitch = (W + 63) & ~63, n = req.NumFrameSuggested + 2;
    size_t one = (size_t)pitch * H * 3 / 2;
    h->nsurf = n; h->surf = calloc((size_t)n, sizeof *h->surf);
    if (!h->surf || posix_memalign((void **)&h->mem, 4096, one * (size_t)n)) { snprintf(d->err, sizeof d->err, "out of memory for %d surfaces", n); return -1; }
    for (int i = 0; i < n; i++) {
        mfxFrameSurface1 *s = &h->surf[i];
        s->Info = h->par.mfx.FrameInfo;
        s->Data.Y = h->mem + one * i; s->Data.UV = s->Data.Y + (size_t)pitch * H; s->Data.Pitch = (mfxU16)pitch;
    }
    st = h->DInit(h->s, &h->par);
    if (st < 0) { snprintf(d->err, sizeof d->err, "DECODE_Init %d", st); return -1; }
    h->started = 1;
    mfxFrameInfo *fi = &h->par.mfx.FrameInfo;
    d->w = fi->CropW ? fi->CropW : W; d->h = fi->CropH ? fi->CropH : H;
    snprintf(d->what, sizeof d->what, "%s, %s; VA-API %d.%d (%s); Media SDK %d.%d, impl 0x%x; %d surfaces %dx%d", h->node, h->libs, h->vmaj, h->vmin, h->vendor, h->got.Major, h->got.Minor, (unsigned)h->impl, n, W, H);
    return 0;
}
/* 0.2.11: the video processor on the decoder's frames (system memory in and out, the decoder's size): only its detail
 * enhancement (DetailFactor 0-100), done by the chip's video engine. -1 (h->vpp_err) if the library or chip can't. */
static int vpp_start(hw_t *h, int factor) {
    vpp_stop(h);
    if (!h->VQuery || !h->VInit || !h->VRun || !h->VClose) { snprintf(h->vpp_err, sizeof h->vpp_err, "the Media SDK library has no VPP"); return -1; }
    memset(&h->vpar, 0, sizeof h->vpar); memset(&h->det, 0, sizeof h->det);
    mfxFrameInfo fi = h->par.mfx.FrameInfo;
    if (!fi.FrameRateExtN || !fi.FrameRateExtD) { fi.FrameRateExtN = 60; fi.FrameRateExtD = 1; }
    fi.PicStruct = MFX_PICSTRUCT_PROGRESSIVE; fi.ChromaFormat = MFX_CHROMAFORMAT_YUV420; fi.FourCC = MFX_FOURCC_NV12;
    h->vpar.vpp.In = fi; h->vpar.vpp.Out = fi; h->vpar.AsyncDepth = 1;
    h->vpar.IOPattern = MFX_IOPATTERN_IN_SYSTEM_MEMORY | MFX_IOPATTERN_OUT_SYSTEM_MEMORY;
    h->det.Header.BufferId = MFX_EXTBUFF_VPP_DETAIL; h->det.Header.BufferSz = sizeof h->det; h->det.DetailFactor = (mfxU16)factor;
    h->vext[0] = &h->det.Header; h->vpar.ExtParam = h->vext; h->vpar.NumExtParam = 1;
    mfxFrameAllocRequest rq[2]; memset(rq, 0, sizeof rq);
    mfxStatus st = h->VQuery(h->s, &h->vpar, rq);
    if (st < 0) { snprintf(h->vpp_err, sizeof h->vpp_err, "VPP_QueryIOSurf %d", st); return -1; }
    int W = fi.Width, H = fi.Height, pitch = (W + 63) & ~63, n = rq[1].NumFrameSuggested + 1;
    if (n < 2) n = 2;
    size_t one = (size_t)pitch * H * 3 / 2;
    h->vsurf = calloc((size_t)n, sizeof *h->vsurf);
    if (!h->vsurf || posix_memalign((void **)&h->vmem, 4096, one * (size_t)n)) { snprintf(h->vpp_err, sizeof h->vpp_err, "out of memory"); vpp_stop(h); return -1; }
    for (int i = 0; i < n; i++) {
        mfxFrameSurface1 *s = &h->vsurf[i]; s->Info = fi;
        s->Data.Y = h->vmem + one * i; s->Data.UV = s->Data.Y + (size_t)pitch * H; s->Data.Pitch = (mfxU16)pitch;
    }
    h->nvs = n;
    st = h->VInit(h->s, &h->vpar);
    if (st < 0) { snprintf(h->vpp_err, sizeof h->vpp_err, "VPP_Init %d", st); free(h->vsurf); free(h->vmem); h->vsurf = NULL; h->vmem = NULL; h->nvs = 0; return -1; }
    h->vpp_on = 1; h->vpp_factor = factor; h->vpp_warn = st;          /* 4: partial acceleration (some of it on the CPU) */
    return 0;
}
/* one frame through it: the sharpened frame, or NULL (h->vpp_err: then it is not used again) */
static mfxFrameSurface1 *vpp_run(hw_t *h, mfxFrameSurface1 *in) {
    mfxFrameSurface1 *out = NULL;
    for (int i = 0; i < h->nvs; i++) if (!h->vsurf[i].Data.Locked) { out = &h->vsurf[i]; break; }
    if (!out) return NULL;
    mfxSyncPoint sp = NULL; mfxStatus st = MFX_ERR_NONE;
    for (int tries = 0; tries < 20; tries++) {
        st = h->VRun(h->s, in, out, NULL, &sp);
        if (st == MFX_WRN_DEVICE_BUSY) { struct timespec t = { 0, 300000 }; nanosleep(&t, NULL); continue; }
        break;
    }
    if (st < 0 && st != MFX_ERR_MORE_DATA) { snprintf(h->vpp_err, sizeof h->vpp_err, "RunFrameVPPAsync %d", st); h->vpp_failed = 1; vpp_stop(h); return NULL; }
    if (!sp || h->Sync(h->s, sp, 1000) < 0) return NULL;
    return out;
}
/* the clip's decoder: the session, the clip in, the decoder */
static int hw_open(dec *d, int gpu) {
    if (hw_session(d, gpu) < 0) return -1;
    hw_feed(d->p);
    return hw_start(d);
}

/* ---- software: libavcodec ---- */
typedef struct {
    void *avc, *avu; void *codec, *ctx, *parser, *pkt, *frame; size_t at;
    void (*register_all)(void); void *(*find)(int); void *(*alloc)(const void *); int (*open2)(void *, const void *, void **);
    int (*optset)(void *, const char *, int64_t, int);
    void *(*pinit)(int); int (*parse)(void *, void *, uint8_t **, int *, const uint8_t *, int, int64_t, int64_t, int64_t);
    void *(*palloc)(void); void *(*falloc)(void);
    int (*send)(void *, const void *); int (*recv)(void *, void *);
    void (*fctx)(void **); void (*pclose)(void *); void (*ffree)(void **); void (*pfree)(void **);
    unsigned (*ver)(void);
} sw_t;
/* AVPacket.data / .size and AVFrame's planes, line sizes, size and format: the same places in FFmpeg 3.x to 7.x */
#define PKT_DATA(p) (*(uint8_t **)((char *)(p) + 24))
#define PKT_SIZE(p) (*(int *)((char *)(p) + 32))
#define FR_DATA(f, i) (((uint8_t **)(f))[i])
#define FR_LS(f, i) (((int *)((char *)(f) + 64))[i])
#define FR_W(f) (*(int *)((char *)(f) + 104))
#define FR_H(f) (*(int *)((char *)(f) + 108))
#define FR_FMT(f) (*(int *)((char *)(f) + 116))
#define EAGAIN_AV (-11)
static int sw_next(dec *d) {
    sw_t *s = d->p;
    for (int guard = 0; guard < 100000; guard++) {
        int r = s->recv(s->ctx, s->frame);
        if (r == 0) { d->w = FR_W(s->frame) & ~1; d->h = FR_H(s->frame) & ~1; return 1; }
        if (r != EAGAIN_AV) { snprintf(d->err, sizeof d->err, "receive_frame %d", r); return 0; }
        /* a packet from the clip (round and round), then send it */
        for (;;) {
            uint8_t *pd = NULL; int ps = 0;
            size_t n = clip_len - s->at; if (n > 65536) n = 65536;
            int used = s->parse(s->parser, s->ctx, &pd, &ps, clip + s->at, (int)n, INT64_MIN, INT64_MIN, 0);
            if (used < 0) { snprintf(d->err, sizeof d->err, "parser %d", used); return 0; }
            s->at += (size_t)used; if (s->at >= clip_len) s->at = 0;
            if (ps > 0) {
                PKT_DATA(s->pkt) = pd; PKT_SIZE(s->pkt) = ps;
                int e = s->send(s->ctx, s->pkt);
                PKT_DATA(s->pkt) = NULL; PKT_SIZE(s->pkt) = 0;
                if (e < 0 && e != EAGAIN_AV) { snprintf(d->err, sizeof d->err, "send_packet %d", e); return 0; }
                break;
            }
        }
    }
    snprintf(d->err, sizeof d->err, "no frame");
    return 0;
}
static void sw_show(dec *d, vfile *v) {
    sw_t *s = d->p; void *f = s->frame;
    int fmt = FR_FMT(f);
    if (fmt != 0 && fmt != 12) return;           /* YUV420P, YUVJ420P */
    uint8_t *p[3] = { FR_DATA(f, 0), FR_DATA(f, 1), FR_DATA(f, 2) };
    int ls[3] = { FR_LS(f, 0), FR_LS(f, 1), FR_LS(f, 2) };
    vf_i420(v, p, ls);
}
static void sw_close(dec *d) {
    sw_t *s = d->p;
    if (!s) return;
    if (s->ctx && s->fctx) s->fctx(&s->ctx);
    if (s->parser && s->pclose) s->pclose(s->parser);
    if (s->frame && s->ffree) s->ffree(&s->frame);
    if (s->pkt && s->pfree) s->pfree(&s->pkt);
    free(s); d->p = NULL;                         /* (the libraries stay loaded: their threads are gone) */
}
static int sw_open(dec *d) {
    sw_t *s = calloc(1, sizeof *s); if (!s) return -1;
    d->p = s; d->name = "software"; d->next = sw_next; d->show = sw_show; d->close = sw_close;
    static const char *const AVU[] = { "libavutil.so.55", "libavutil.so.56", "libavutil.so.57", "libavutil.so.58", "libavutil.so.59", NULL };
    static const char *const AVC[] = { "libavcodec.so.57", "libavcodec.so.58", "libavcodec.so.59", "libavcodec.so.60", "libavcodec.so.61", NULL };
    char fu[64], fc[64];
    if (!(s->avu = lib(AVU, fu, sizeof fu))) { snprintf(d->err, sizeof d->err, "no libavutil"); return -1; }
    if (!(s->avc = lib(AVC, fc, sizeof fc))) { snprintf(d->err, sizeof d->err, "no libavcodec"); return -1; }
    void *avc = s->avc, *avu = s->avu;
    *(void **)&s->register_all = dlsym(avc, "avcodec_register_all");         /* (FFmpeg 3.x needs it; gone in 5) */
    SYM(avc, s->find, "avcodec_find_decoder"); SYM(avc, s->alloc, "avcodec_alloc_context3"); SYM(avc, s->open2, "avcodec_open2");
    SYM(avu, s->optset, "av_opt_set_int"); SYM(avc, s->pinit, "av_parser_init"); SYM(avc, s->parse, "av_parser_parse2");
    SYM(avc, s->palloc, "av_packet_alloc"); SYM(avu, s->falloc, "av_frame_alloc");
    SYM(avc, s->send, "avcodec_send_packet"); SYM(avc, s->recv, "avcodec_receive_frame");
    SYM(avc, s->fctx, "avcodec_free_context"); SYM(avc, s->pclose, "av_parser_close"); SYM(avu, s->ffree, "av_frame_free"); SYM(avc, s->pfree, "av_packet_free");
    SYM(avc, s->ver, "avcodec_version");
    if (s->register_all) s->register_all();
    if (!(s->codec = s->find(27))) { snprintf(d->err, sizeof d->err, "%s has no H.264 decoder", fc); return -1; }
    if (!(s->ctx = s->alloc(s->codec))) { snprintf(d->err, sizeof d->err, "avcodec_alloc_context3 failed"); return -1; }
    long cores = sysconf(_SC_NPROCESSORS_ONLN);
    s->optset(s->ctx, "threads", cores > 0 && cores < 16 ? cores : 4, 0);
    int e = s->open2(s->ctx, s->codec, NULL);
    if (e < 0) { snprintf(d->err, sizeof d->err, "avcodec_open2 %d", e); return -1; }
    if (!(s->parser = s->pinit(27))) { snprintf(d->err, sizeof d->err, "no H.264 parser"); return -1; }
    s->pkt = s->palloc(); s->frame = s->falloc();
    if (!s->pkt || !s->frame) return -1;
    unsigned v = s->ver();
    snprintf(d->what, sizeof d->what, "%s %u.%u.%u, %s, %ld threads", fc, v >> 16, (v >> 8) & 255, v & 255, fu, cores > 0 && cores < 16 ? cores : 4L);
    return 0;
}

/* ---------------- the test ---------------- */
static volatile sig_atomic_t quit_all = 0;
static void on_sig(int s) { (void)s; quit_all = 1; }
typedef struct { int nv12, secs, only; const char *frames; } test_opts;
static int stop_now = 0;
/* the client's line while a test runs: "stop" ends it */
static void poll_client(int ms) {
    if (cfd < 0) { if (ms > 0) { struct timespec t = { ms / 1000, (ms % 1000) * 1000000L }; nanosleep(&t, NULL); } return; }
    struct pollfd p = { cfd, POLLIN, 0 };
    if (poll(&p, 1, ms) > 0) {
        char b[256]; ssize_t n = read(cfd, b, sizeof b - 1);
        if (n <= 0) { stop_now = 1; return; }      /* the app went */
        b[n] = 0;
        if (strstr(b, "stop")) stop_now = 1;
    }
}
/* as fast as it goes: frames a second and CPU (100% = one core) over up to 300 frames or 4 s */
static void bench(dec *d) {
    double t0 = now_s(), c0 = cpu_s(); int n = 0;
    while (n < 300 && now_s() - t0 < 4 && !stop_now && !quit_all) {
        if (!d->next(d)) { char j[300]; jstr(j, sizeof j, d->err); ev("{\"ev\":\"bench\",\"dec\":\"%s\",\"ok\":false,\"frames\":%d,\"err\":\"%s\"}", d->name, n, j); return; }
        n++;
        if ((n & 15) == 0) poll_client(0);
    }
    double t = now_s() - t0, c = cpu_s() - c0;
    ev("{\"ev\":\"bench\",\"dec\":\"%s\",\"ok\":true,\"frames\":%d,\"fps\":%.1f,\"cpu\":%.0f,\"w\":%d,\"h\":%d}", d->name, n, n / t, 100 * c / t, d->w, d->h);
    d->fps = n / t;
}
/* on screen at the clip's rate (60) for secs, a stats line every 2 s */
static void play(dec *d, const test_opts *o, double rate) {
    vfile v;
    if (vf_open(&v, o->frames, d->w, d->h, o->nv12) < 0) { char j[300]; jstr(j, sizeof j, strerror(errno)); ev("{\"ev\":\"error\",\"text\":\"the frame file: %s\"}", j); vf_close(&v); return; }
    ev("{\"ev\":\"video\",\"path\":\"%s\",\"w\":%d,\"h\":%d,\"dec\":\"%s\",\"nv12\":%d}", o->frames, v.w, v.h, d->name, o->nv12);
    double per = 1 / rate, t0 = now_s(), due = t0, st = t0, c0 = cpu_s(), dsum = 0, dmax = 0;
    int shown = 0, late = 0, all = 0, alate = 0;
    while (!stop_now && !quit_all && now_s() - t0 < o->secs) {
        double a = now_s();
        if (!d->next(d)) { char j[300]; jstr(j, sizeof j, d->err); ev("{\"ev\":\"error\",\"text\":\"%s decode: %s\"}", d->name, j); break; }
        d->show(d, &v);
        double b = now_s(), dt = b - a;
        dsum += dt; if (dt > dmax) dmax = dt;
        shown++; all++;
        due += per;
        if (b > due + per) { late++; alate++; due = b; }           /* more than a frame behind: from now */
        if (b - st >= 2) {
            double c = cpu_s();
            ev("{\"ev\":\"stats\",\"dec\":\"%s\",\"fps\":%.1f,\"late\":%d,\"ms\":%.2f,\"max\":%.1f,\"cpu\":%.0f}", d->name, shown / (b - st), late, 1000 * dsum / shown, 1000 * dmax, 100 * (c - c0) / (b - st));
            st = b; c0 = c; shown = 0; late = 0; dsum = 0; dmax = 0;
        }
        double wait = due - now_s();
        poll_client(wait > 0 ? (int)(wait * 1000) : 0);
    }
    double t = now_s() - t0;
    ev("{\"ev\":\"played\",\"dec\":\"%s\",\"frames\":%d,\"secs\":%.1f,\"fps\":%.1f,\"late\":%d}", d->name, all, t, all / (t > 0 ? t : 1), alate);
    vf_close(&v);
}
static void run_test(const test_opts *o) {
    stop_now = 0;
    ev("{\"ev\":\"info\",\"version\":\"" VERSION "\",\"clip\":%zu,\"uid\":%d,\"gid\":%d}", clip_len, (int)getuid(), (int)getgid());
    if (!clip) { ev_error("no test clip beside the program"); ev("{\"ev\":\"done\",\"ok\":false}"); return; }
    dec hw, hg, sw; memset(&hw, 0, sizeof hw); memset(&hg, 0, sizeof hg); memset(&sw, 0, sizeof sw);
    int hok = -1, gok = -1, sok = -1;
    char j[1100];
    if (o->only != 2) {
        /* the library's own CPU copy, then the GPU's: each as fast as it goes; the faster plays */
        hok = hw_open(&hw, 0);
        if (hok == 0) { jstr(j, sizeof j, hw.what); ev("{\"ev\":\"decoder\",\"dec\":\"%s\",\"ok\":true,\"what\":\"%s\",\"w\":%d,\"h\":%d}", hw.name, j, hw.w, hw.h); bench(&hw); }
        else { jstr(j, sizeof j, hw.err); ev("{\"ev\":\"decoder\",\"dec\":\"%s\",\"ok\":false,\"err\":\"%s\"}", hw.name ? hw.name : "hardware", j); }
        if (hw.close) hw.close(&hw);                 /* (one session at a time: closed here, opened again to play) */
        if (!stop_now) {
            gok = hw_open(&hg, 1);
            if (gok == 0) { ev("{\"ev\":\"decoder\",\"dec\":\"%s\",\"ok\":true,\"what\":\"the same, frames copied by the GPU\",\"w\":%d,\"h\":%d}", hg.name, hg.w, hg.h); bench(&hg); }
            else { jstr(j, sizeof j, hg.err); ev("{\"ev\":\"decoder\",\"dec\":\"%s\",\"ok\":false,\"err\":\"%s\"}", hg.name ? hg.name : "hardware, GPU copy", j); }
            if (hg.close) hg.close(&hg);
        }
        /* the faster one again, to play */
        int g = gok == 0 && !hg.err[0] && (hok != 0 || hw.err[0] || hg.fps > hw.fps);
        int any = g || (hok == 0 && !hw.err[0]);
        if (any && !stop_now) {
            dec *pick = g ? &hg : &hw; double f = pick->fps;
            memset(pick, 0, sizeof *pick);
            if (hw_open(pick, g) == 0) { pick->fps = f; if (g) gok = 0; else hok = 0; }
            else { jstr(j, sizeof j, pick->err); ev("{\"ev\":\"error\",\"text\":\"%s again: %s\"}", pick->name, j); if (g) gok = -1; else hok = -1; }
            if (g) hok = -1; else gok = -1;
        } else { hok = -1; gok = -1; }
    }
    if (o->only != 1 && !stop_now) {
        sok = sw_open(&sw);
        if (sok == 0) { jstr(j, sizeof j, sw.what); ev("{\"ev\":\"decoder\",\"dec\":\"software\",\"ok\":true,\"what\":\"%s\"}", j); bench(&sw); }
        else { jstr(j, sizeof j, sw.err); ev("{\"ev\":\"decoder\",\"dec\":\"software\",\"ok\":false,\"err\":\"%s\"}", j); }
    }
    dec *use = gok == 0 ? &hg : hok == 0 ? &hw : NULL;
    if (sok == 0 && !sw.err[0] && (!use || sw.fps > use->fps)) use = &sw;
    if (use && !stop_now) play(use, o, 60);
    if (hw.close && hw.p) hw.close(&hw);
    if (hg.close && hg.p) hg.close(&hg);
    if (sw.close && sw.p) sw.close(&sw);
    ev("{\"ev\":\"done\",\"ok\":%s,\"dec\":\"%s\"}", use ? "true" : "false", use ? use->name : "none");
}
static void parse_test(const char *line, test_opts *o) {
    o->nv12 = strstr(line, "nv12") != NULL;
    const char *s = strstr(line, "secs=");
    o->secs = s ? num(s + 5, 20) : 20;
    if (o->secs < 3) o->secs = 3;
    if (o->secs > 120) o->secs = 120;
    o->only = strstr(line, " hw") ? 1 : strstr(line, " sw") ? 2 : 0;
}

/* ---------------- the stream (0.2.0) ---------------- */
#include "stream.c"
#include "peer.c"
#include "mirror.c"
#include "mirplay.c"
#include "sound.c"

/* ---------------- the service ---------------- */
int main(int argc, char **argv) {
    const char *sock = "/run/animotion-xstream/xstream.sock", *group = "tm_oap_app", *user = "-", *once = NULL;
    char clipdef[512] = "", *cl = NULL;
    test_opts o = { 0, 20, 0, "/dev/shm/mgu-video-animotion-xstream" };
    for (int i = 1; i < argc; i++) {
        const char *a = argv[i], *v = i + 1 < argc ? argv[i + 1] : NULL;
        if (!strcmp(a, "--socket") && v) { sock = v; i++; }
        else if (!strcmp(a, "--group") && v) { group = v; i++; }
        else if (!strcmp(a, "--clip") && v) { cl = argv[++i]; }
        else if (!strcmp(a, "--frames") && v) { o.frames = v; frames_path = v; i++; }
        else if (!strcmp(a, "--user") && v) { user = v; i++; }
        else if (!strcmp(a, "--once")) { once = v && v[0] != '-' ? argv[++i] : "test"; }
        else if (!strcmp(a, "-v")) verbose = 1;
        else if (!strcmp(a, "--version")) { puts(VERSION); return 0; }
        else { fprintf(stderr, "usage: %s [--socket PATH] [--group NAME] [--clip FILE] [--frames FILE] [--user NAME] [--once \"test secs=5\"] [-v]\n", argv[0]); return 2; }
    }
    signal(SIGPIPE, SIG_IGN); signal(SIGTERM, on_sig); signal(SIGINT, on_sig);
    if (!cl) {                                      /* the clip beside the program */
        ssize_t n = readlink("/proc/self/exe", clipdef, sizeof clipdef - 16);
        if (n > 0) { clipdef[n] = 0; char *sl = strrchr(clipdef, '/'); if (sl) strcpy(sl + 1, "test.h264"); }
        cl = clipdef;
    }
    if (load_clip(cl) < 0) logf_("no clip at %s", cl);
    if (once) { out = stdout; parse_test(once, &o); run_test(&o); return 0; }

    /* the socket, as root: the folder, then the socket for the apps' group */
    char dir[256]; snprintf(dir, sizeof dir, "%s", sock);
    char *sl = strrchr(dir, '/'); if (sl && sl != dir) { *sl = 0; mkdir(dir, 0755); }
    unlink(sock);
    int ls = socket(AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC, 0);
    struct sockaddr_un sa; memset(&sa, 0, sizeof sa); sa.sun_family = AF_UNIX;
    snprintf(sa.sun_path, sizeof sa.sun_path, "%s", sock);
    if (ls < 0 || bind(ls, (struct sockaddr *)&sa, sizeof sa) < 0 || listen(ls, 4) < 0) { logf_("socket %s: %s", sock, strerror(errno)); return 1; }
    struct group *g = getgrnam(group);
    if (g && geteuid() == 0) { if (chown(sock, 0, g->gr_gid) < 0 || chmod(sock, 0660) < 0) logf_("socket rights: %s", strerror(errno)); }
    else chmod(sock, 0666);
    /* 0.2.0: the frame file made now, as root (the renderer takes root's); then the service's own uid, 3917 (no
     * account: the Store's uplink gives the internet by uid, component.json "uids"), with the video group (the
     * decoder's device). --user NAME: an account's uid instead. */
    if (geteuid() == 0) {
        fw_start(ls);                               /* 0.2.14: the firewall's rules for the Screen Mirroring test (mirror.c) */
        if (vf_make(o.frames) < 0) logf_("the frame file %s: %s", o.frames, strerror(errno));
        uid_t uid = 3917; gid_t gid = 3917;
        if (user && strcmp(user, "-")) { struct passwd *pw = getpwnam(user); if (pw) { uid = pw->pw_uid; gid = pw->pw_gid; } }
        struct group *vg = getgrnam("video");
        gid_t vgid = vg ? vg->gr_gid : 44;             /* (copied now: getgrnam's answer is overwritten by the next) */
        struct group *ag = getgrnam("audio");          /* 0.3.1: the sound card's group, if the head unit has one (sound.c) */
        gid_t gs[2] = { vgid, ag ? ag->gr_gid : 0 };
        if (setgroups(ag && ag->gr_gid != vgid ? 2 : 1, gs) < 0 || setresgid(gid, gid, gid) < 0 || setresuid(uid, uid, uid) < 0) { logf_("could not become uid %d: %s", (int)uid, strerror(errno)); return 1; }
    }
    logf_("%s on %s (uid %d, clip %zu bytes)", VERSION, sock, (int)getuid(), clip_len);
    while (!quit_all) {
        struct pollfd p = { ls, POLLIN, 0 };
        if (poll(&p, 1, 1000) <= 0) continue;
        cfd = accept4(ls, NULL, NULL, SOCK_CLOEXEC);
        if (cfd < 0) continue;
        char line[256]; size_t n = 0;
        for (;;) {                                  /* one command line at a time; the client may close */
            struct pollfd q = { cfd, POLLIN, 0 };
            if (poll(&q, 1, 1000) <= 0) { if (quit_all) break; continue; }
            ssize_t r = read(cfd, line + n, sizeof line - 1 - n);
            if (r <= 0) break;
            n += (size_t)r; line[n] = 0;
            char *nl = strchr(line, '\n');
            if (!nl && n < sizeof line - 1) continue;
            if (nl) *nl = 0;
            if (!strncmp(line, "test", 4)) { parse_test(line, &o); run_test(&o); }
            else if (!strncmp(line, "stream", 6)) { run_stream(line); break; }     /* (the connection ends with it) */
            else if (!strncmp(line, "peer", 4)) { run_peer(line); break; }        /* 0.2.6: the Direct link test (peer.c) */
            else if (!strncmp(line, "mirror_play", 11)) { run_mirror_play(line); break; }   /* 0.3.0: Screen Mirroring (mirplay.c) */
            else if (!strncmp(line, "sound_probe", 11)) { run_sound_probe(line); break; }   /* 0.3.1: the car's speakers (sound.c) */
            else if (!strncmp(line, "mirror", 6)) { run_mirror(line); break; }   /* 0.2.13: the Screen Mirroring test (mirror.c) */
            else if (!strncmp(line, "ping", 4)) ev("{\"ev\":\"pong\",\"version\":\"" VERSION "\"}");
            else if (line[0] && strncmp(line, "stop", 4)) ev_error("unknown command");
            n = 0;
            if (stop_now && cfd >= 0) { struct pollfd z = { cfd, POLLIN, 0 }; if (poll(&z, 1, 0) > 0) { char t; if (read(cfd, &t, 1) <= 0) break; } }
        }
        close(cfd); cfd = -1;
    }
    close(ls); unlink(sock);
    return 0;
}
