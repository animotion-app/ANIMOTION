/*
 * animotion-mirror - the iPhone's Screen Mirroring for ANIMOTION's video helper (native/xstream).
 * Copyright (C) 2026 ANIMOTION.
 *
 * This program is free software: you can redistribute it and/or modify it under the terms of the GNU General Public
 * License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any
 * later version. This program is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without
 * even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the GNU General Public
 * License (COPYING, beside this folder's README) for more details.
 *
 * The protocol is UxPlay's (https://github.com/FDH2/UxPlay, GPL-3.0; its lib/ under the LGPL-2.1 and its own
 * licences: tools/build.sh fetches it at a pinned commit). This file only starts UxPlay's server and passes on what
 * it hands back; it has no part of ANIMOTION's helper in it, and the helper none of it: they talk through pipes.
 *
 * It is started by the helper (its "mirror_play" mode) as the helper's own uid, and:
 *   - stdout: each video frame as UxPlay gives it (H.264, Annex B, SPS and PPS before each key frame), framed as
 *     'AMV1', u32 length (big-endian), u32 flags (1: UxPlay marked it as not decrypted), then the bytes;
 *   - fd 3 (if open, else stderr): events, one JSON line each:
 *       {"ev":"txt","what":"airplay"|"raop","port":N,"txt":"<base64 TXT record>"}  (for the helper's announcer)
 *       {"ev":"ready","port":N,"data":N,"udp":[t,c,d]}   {"ev":"client","name","model","id"}
 *       {"ev":"conn","n":N}  {"ev":"gone","n":N}  {"ev":"reset","reason":N}  {"ev":"size","w","h","sw","sh","codec"}
 *       {"ev":"mirror","on":true|false}  {"ev":"stats","frames","bytes","bad"}  {"ev":"log","level","text"}
 *   - stdin: "stop" or its end: the server stops and the program ends.
 *
 *   animotion-mirror --name ANIMOTION --mac 02:00:00:00:00:01 --tcp 5001,5000 --udp 9873,6004,6003
 *                    [--key FILE] [--size 1920x1080] [--fps 60] [--noaudio] [-v]
 *   --tcp: the mirror's video port, then the server's port (the phone's first connection); --udp: timing, control,
 *   data (sound, a later stage). The car's firewall lets a phone in on its Wi-Fi only on a few ports (the helper picks).
 */
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <pthread.h>
#include <signal.h>
#include <stdarg.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>

#include "raop.h"
#include "dnssd.h"
#include "stream.h"
#include "logger.h"

extern void (*dnssd_animotion_report)(const char *what, const unsigned char *txt, int len, unsigned short port);

static FILE *evf;
static pthread_mutex_t ev_mu = PTHREAD_MUTEX_INITIALIZER, out_mu = PTHREAD_MUTEX_INITIALIZER;
static int verbose = 0;
static volatile long frames = 0, bad = 0, conns = 0;
static volatile long long bytes = 0;
static volatile int want_reset = 0;

static void jstr(char *d, size_t n, const char *s) {
    size_t o = 0;
    for (; s && *s && o + 7 < n; s++) {
        unsigned char c = (unsigned char)*s;
        if (c == '"' || c == '\\') { d[o++] = '\\'; d[o++] = (char)c; }
        else if (c < 32) o += (size_t)snprintf(d + o, n - o, "\\u%04x", c);
        else d[o++] = (char)c;
    }
    d[o] = 0;
}
static void ev(const char *f, ...) {
    pthread_mutex_lock(&ev_mu);
    va_list a; va_start(a, f); vfprintf(evf, f, a); va_end(a);
    fputc('\n', evf); fflush(evf);
    pthread_mutex_unlock(&ev_mu);
}
static void b64(const unsigned char *s, int n, char *o) {
    static const char T[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    int k = 0;
    for (int i = 0; i < n; i += 3) {
        unsigned v = (unsigned)s[i] << 16 | (i + 1 < n ? (unsigned)s[i + 1] << 8 : 0) | (i + 2 < n ? s[i + 2] : 0);
        o[k++] = T[v >> 18 & 63]; o[k++] = T[v >> 12 & 63];
        o[k++] = i + 1 < n ? T[v >> 6 & 63] : '='; o[k++] = i + 2 < n ? T[v & 63] : '=';
    }
    o[k] = 0;
}
static void report_txt(const char *what, const unsigned char *txt, int len, unsigned short port) {
    char b[2048]; if (len > 1500) len = 1500;
    b64(txt, len, b);
    ev("{\"ev\":\"txt\",\"what\":\"%s\",\"port\":%u,\"txt\":\"%s\"}", what, (unsigned)port, b);
}
static int write_all(int fd, const void *p, size_t n) {
    const unsigned char *q = p;
    while (n) { ssize_t w = write(fd, q, n); if (w < 0) { if (errno == EINTR) continue; return -1; } q += w; n -= (size_t)w; }
    return 0;
}

/* ---- UxPlay's callbacks ---- */
static void cb_video(void *cls, raop_ntp_t *ntp, video_decode_struct *d) {
    (void)cls; (void)ntp;
    if (!d || !d->data || d->data_len <= 0 || d->is_h265) return;
    unsigned char h[12]; uint32_t n = (uint32_t)d->data_len, fl = d->data[0] == 1 ? 1 : 0;
    memcpy(h, "AMV1", 4);
    h[4] = n >> 24; h[5] = n >> 16; h[6] = n >> 8; h[7] = n; h[8] = fl >> 24; h[9] = fl >> 16; h[10] = fl >> 8; h[11] = fl;
    pthread_mutex_lock(&out_mu);
    int e = write_all(1, h, 12) || write_all(1, d->data, n);
    pthread_mutex_unlock(&out_mu);
    if (e) { ev("{\"ev\":\"log\",\"level\":\"err\",\"text\":\"the helper stopped reading\"}"); _exit(0); }
    frames++; bytes += n; if (fl) bad++;
}
static void cb_audio(void *cls, raop_ntp_t *ntp, audio_decode_struct *d) { (void)cls; (void)ntp; (void)d; }   /* (stage 2) */
static void cb_conn_init(void *cls) { (void)cls; conns++; ev("{\"ev\":\"conn\",\"n\":%ld}", conns); }
static void cb_conn_destroy(void *cls) { (void)cls; if (conns > 0) conns--; ev("{\"ev\":\"gone\",\"n\":%ld}", conns); }
static void cb_conn_reset(void *cls, int reason) { (void)cls; ev("{\"ev\":\"reset\",\"reason\":%d}", reason); want_reset = 1; }
static void cb_conn_feedback(void *cls) { (void)cls; }
static void cb_video_reset(void *cls, reset_type_t t) { (void)cls; ev("{\"ev\":\"video_reset\",\"type\":%d}", (int)t); }
static void cb_flush(void *cls) { (void)cls; }
static void cb_pause(void *cls) { (void)cls; ev("{\"ev\":\"pause\"}"); }
static void cb_resume(void *cls) { (void)cls; ev("{\"ev\":\"resume\"}"); }
static int cb_size(void *cls, video_codec_t codec, unsigned short sw, unsigned short sh, unsigned short x, unsigned short y, unsigned short w, unsigned short h) {
    (void)cls; (void)x; (void)y;
    ev("{\"ev\":\"size\",\"codec\":\"%s\",\"sw\":%u,\"sh\":%u,\"w\":%u,\"h\":%u}", codec == VIDEO_CODEC_H265 ? "h265" : codec == VIDEO_CODEC_H264 ? "h264" : "?", sw, sh, w, h);
    return 0;
}
static void cb_mirror_running(void *cls, bool on) { (void)cls; ev("{\"ev\":\"mirror\",\"on\":%s}", on ? "true" : "false"); }
static void cb_client(void *cls, char *id, char *model, char *name, bool *admit) {
    (void)cls; char a[200], b[200], c[200]; jstr(a, sizeof a, name); jstr(b, sizeof b, model); jstr(c, sizeof c, id);
    ev("{\"ev\":\"client\",\"name\":\"%s\",\"model\":\"%s\",\"id\":\"%s\"}", a, b, c);
    *admit = true;
}
static double cb_client_volume(void *cls) { (void)cls; return 0.0; }
static void cb_volume(void *cls, float v) { (void)cls; (void)v; }
static void cb_format(void *cls, unsigned char *ct, unsigned short *spf, bool *scr, bool *media, uint64_t *fmt) { (void)cls; (void)ct; (void)spf; (void)scr; (void)media; (void)fmt; }
static void cb_meta(void *cls, const void *b, int n) { (void)cls; (void)b; (void)n; }
static void cb_stopart(void *cls) { (void)cls; }
static void cb_progress(void *cls, uint32_t *a, uint32_t *b, uint32_t *c) { (void)cls; (void)a; (void)b; (void)c; }
static void cb_log(void *cls, int level, const char *msg) {
    (void)cls;
    if (level > LOGGER_INFO && !verbose) return;
    char j[1200]; jstr(j, sizeof j, msg);
    ev("{\"ev\":\"log\",\"level\":\"%s\",\"text\":\"%s\"}", level <= LOGGER_ERR ? "err" : level <= LOGGER_WARNING ? "warn" : level <= LOGGER_INFO ? "info" : "debug", j);
}

static int ports(const char *s, unsigned short *o, int max) {
    int n = 0;
    while (s && *s && n < max) { o[n++] = (unsigned short)atoi(s); s = strchr(s, ','); if (s) s++; }
    return n;
}
static int mac_bytes(const char *s, char *o) {
    int k = 0;
    for (const char *p = s; *p && k < 6; ) {
        int hi = -1, lo = -1, c = *p;
        hi = c >= '0' && c <= '9' ? c - '0' : (c | 32) >= 'a' && (c | 32) <= 'f' ? (c | 32) - 'a' + 10 : -1;
        if (hi < 0) { p++; continue; }
        c = p[1]; lo = c >= '0' && c <= '9' ? c - '0' : (c | 32) >= 'a' && (c | 32) <= 'f' ? (c | 32) - 'a' + 10 : -1;
        if (lo < 0) return -1;
        o[k++] = (char)(hi * 16 + lo); p += 2;
    }
    return k == 6 ? 0 : -1;
}

int main(int argc, char **argv) {
    const char *name = "ANIMOTION", *mac = "02:00:00:00:00:01", *key = "", *size = "1920x1080", *tcps = "5001,5000", *udps = "9873,6004,6003";
    int fps = 60, noaudio = 0;
    for (int i = 1; i < argc; i++) {
        const char *a = argv[i], *v = i + 1 < argc ? argv[i + 1] : NULL;
        if (!strcmp(a, "--name") && v) { name = v; i++; }
        else if (!strcmp(a, "--mac") && v) { mac = v; i++; }
        else if (!strcmp(a, "--key") && v) { key = v; i++; }
        else if (!strcmp(a, "--size") && v) { size = v; i++; }
        else if (!strcmp(a, "--fps") && v) { fps = atoi(v); i++; }
        else if (!strcmp(a, "--tcp") && v) { tcps = v; i++; }
        else if (!strcmp(a, "--udp") && v) { udps = v; i++; }
        else if (!strcmp(a, "-v")) verbose = 1;
        else if (!strcmp(a, "--noaudio")) noaudio = 1;
        else if (!strcmp(a, "-q")) { /* (nothing: the helper's placeholder) */ }
        else if (!strcmp(a, "--version")) { puts("animotion-mirror 0.1.1 (UxPlay " UXPLAY_COMMIT ")"); return 0; }
        else { fprintf(stderr, "usage: %s --name N --mac XX:XX:XX:XX:XX:XX --tcp video,server --udp timing,control,data [--key FILE] [--size WxH] [--fps N] [-v]\n", argv[0]); return 2; }
    }
    evf = fdopen(3, "w"); if (!evf) evf = stderr;
    signal(SIGPIPE, SIG_IGN);
    dnssd_animotion_report = report_txt;

    char hw[6]; if (mac_bytes(mac, hw) < 0) { ev("{\"ev\":\"log\",\"level\":\"err\",\"text\":\"bad --mac\"}"); return 2; }
    int err = 0;
    dnssd_t *dn = dnssd_init(name, (int)strlen(name), hw, 6, 0, &err);
    if (!dn || err) { ev("{\"ev\":\"log\",\"level\":\"err\",\"text\":\"dnssd_init %d\"}", err); return 1; }
    /* the feature set UxPlay advertises (its uxplay.cpp), without AirPlay video and HLS: mirroring and its sound */
    static const int F[][2] = { {0,0},{1,1},{2,1},{3,0},{4,0},{5,1},{6,1},{7,1},{8,0},{9,1},{10,1},{11,1},{12,1},{13,1},{14,1},{15,1},
        {16,1},{17,1},{18,1},{19,1},{20,1},{21,1},{22,1},{23,0},{24,0},{25,1},{26,0},{27,1},{28,1},{29,0},{30,1},{31,0} };
    for (size_t i = 0; i < sizeof F / sizeof F[0]; i++) dnssd_set_airplay_features(dn, F[i][0], F[i][1]);
    /* 0.1.1 --noaudio: the car's speakers are BMW's (its AlsaRoutingAdapter holds the sound card): told this receiver
     * takes no sound (Audio 9, AudioRedundant 11, metadata 15-17, audio formats 18-21), the iPhone may keep its sound
     * where it was: wireless CarPlay, which the car plays. A test: whether iOS still mirrors, and where the sound goes */
    if (noaudio) { static const int A[] = { 9, 11, 15, 16, 17, 18, 19, 20, 21 }; for (size_t i = 0; i < sizeof A / sizeof A[0]; i++) dnssd_set_airplay_features(dn, A[i], 0); }

    raop_callbacks_t cb; memset(&cb, 0, sizeof cb);
    cb.video_process = cb_video; cb.audio_process = cb_audio; cb.conn_init = cb_conn_init; cb.conn_destroy = cb_conn_destroy;
    cb.conn_reset = cb_conn_reset; cb.conn_feedback = cb_conn_feedback; cb.video_reset = cb_video_reset; cb.audio_flush = cb_flush;
    cb.video_flush = cb_flush; cb.video_pause = cb_pause; cb.video_resume = cb_resume; cb.video_set_codec_and_size = cb_size;
    cb.mirror_video_running = cb_mirror_running; cb.report_client_request = cb_client; cb.audio_set_client_volume = cb_client_volume;
    cb.audio_set_volume = cb_volume; cb.audio_get_format = cb_format; cb.audio_set_metadata = cb_meta; cb.audio_set_coverart = cb_meta;
    cb.audio_stop_coverart_rendering = cb_stopart; cb.audio_set_progress = cb_progress;
    raop_t *raop = raop_init(&cb);
    if (!raop) { ev("{\"ev\":\"log\",\"level\":\"err\",\"text\":\"raop_init\"}"); return 1; }
    raop_set_log_callback(raop, cb_log, NULL);
    raop_set_log_level(raop, verbose ? LOGGER_DEBUG : LOGGER_INFO);
    if (raop_init2(raop, 1, mac, key)) { ev("{\"ev\":\"log\",\"level\":\"err\",\"text\":\"raop_init2 (the key)\"}"); return 1; }
    int w = 1920, h = 1080; { const char *x = strchr(size, 'x'); if (x) { w = atoi(size); h = atoi(x + 1); } }
    raop_set_plist(raop, "width", w); raop_set_plist(raop, "height", h);
    raop_set_plist(raop, "refreshRate", fps); raop_set_plist(raop, "maxFPS", fps);
    unsigned short tcp[2] = { 0, 0 }, udp[3] = { 0, 0, 0 };
    ports(tcps, tcp, 2); ports(udps, udp, 3);
    raop_set_tcp_ports(raop, tcp); raop_set_udp_ports(raop, udp);
    unsigned short port = raop_get_port(raop);
    if (raop_start_httpd(raop, &port) < 0) { ev("{\"ev\":\"log\",\"level\":\"err\",\"text\":\"could not listen on port %u\"}", (unsigned)port); return 1; }
    raop_set_port(raop, port);
    raop_set_dnssd(raop, dn);                       /* (gives the announcer the server's key) */
    if (dnssd_register_raop(dn, port) || dnssd_register_airplay(dn, port)) { ev("{\"ev\":\"log\",\"level\":\"err\",\"text\":\"the TXT records\"}"); return 1; }
    ev("{\"ev\":\"ready\",\"port\":%u,\"data\":%u,\"udp\":[%u,%u,%u],\"size\":\"%dx%d\",\"audio\":%s}", (unsigned)port, (unsigned)tcp[0], udp[0], udp[1], udp[2], w, h, noaudio ? "false" : "true");

    char in[256]; size_t inn = 0; double last = 0; long lf = 0;
    for (;;) {
        struct pollfd p = { 0, POLLIN, 0 };
        int r = poll(&p, 1, 500);
        if (r > 0) {
            ssize_t k = read(0, in + inn, sizeof in - 1 - inn);
            if (k <= 0) break;
            inn += (size_t)k; in[inn] = 0;
            if (strstr(in, "stop")) break;
            if (strchr(in, '\n') || inn >= sizeof in - 1) inn = 0;
        }
        if (want_reset) {                           /* as UxPlay does after a lost connection: the server again */
            want_reset = 0;
            raop_stop_httpd(raop);
            port = raop_get_port(raop);
            if (raop_start_httpd(raop, &port) < 0) { ev("{\"ev\":\"log\",\"level\":\"err\",\"text\":\"could not listen again\"}"); break; }
            ev("{\"ev\":\"ready\",\"port\":%u,\"again\":true}", (unsigned)port);
        }
        struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); double now = t.tv_sec + t.tv_nsec / 1e9;
        if (now - last >= 2) { if (frames != lf) ev("{\"ev\":\"stats\",\"frames\":%ld,\"bytes\":%lld,\"bad\":%ld}", frames, bytes, bad); lf = frames; last = now; }
    }
    raop_stop_httpd(raop);
    raop_destroy(raop);
    dnssd_destroy(dn);
    ev("{\"ev\":\"end\",\"frames\":%ld}", frames);
    return 0;
}
