/*
 * fake_xcloud.c - a stand-in for an Xbox Cloud Gaming console's end of the stream, for the bench (not shipped).
 * Answers the helper's offer as the console would (video H.264 to it, the data channels it makes), and once
 * connected sends the test clip (test.h264) over RTP at 60 frames a second, round and round; answers the message
 * channel's Handshake with HandshakeAck, and prints what comes on the channels. Driven by lines on stdin:
 *   offer <base64 SDP>    -> "answer <base64 SDP>" and "cands <JSON list>" on stdout
 *   cand <base64 line>    (a candidate of the helper's)
 * DROP=<n>: drop every n-th video packet (to try the helper's recovery).
 *   gcc -O2 -o fake_xcloud fake_xcloud.c -I<libdatachannel>/include <its static libraries> -lssl -lcrypto -lstdc++ -lpthread -lm
 */
#define _GNU_SOURCE
#include <dlfcn.h>
#include <math.h>
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>
#include "rtc/rtc.h"

static int pc = -1, tv = -1, connected = 0, sending = 0;
static unsigned char *clip; static size_t clip_n;
static const char *B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
static void b64out(const char *pre, const unsigned char *s, size_t n) {
    printf("%s ", pre);
    for (size_t i = 0; i < n; i += 3) {
        unsigned v = s[i] << 16 | (i + 1 < n ? s[i + 1] << 8 : 0) | (i + 2 < n ? s[i + 2] : 0);
        putchar(B64[v >> 18 & 63]); putchar(B64[v >> 12 & 63]); putchar(i + 1 < n ? B64[v >> 6 & 63] : '='); putchar(i + 2 < n ? B64[v & 63] : '=');
    }
    putchar('\n'); fflush(stdout);
}
static int b64in(const char *s, unsigned char *o, int max) {
    int n = 0, bits = 0; unsigned acc = 0;
    for (; *s && *s != '\n'; s++) { const char *p = strchr(B64, *s); if (!p || !*s) continue; acc = acc << 6 | (unsigned)(p - B64); bits += 6; if (bits >= 8) { bits -= 8; if (n < max) o[n++] = (unsigned char)(acc >> bits); } }
    return n;
}
static void on_gather(int p, rtcGatheringState g, void *u) {
    if (g != RTC_GATHERING_COMPLETE) return;
    static char sdp[32768]; rtcGetLocalDescription(p, sdp, sizeof sdp);
    b64out("answer", (unsigned char *)sdp, strlen(sdp));
    char list[16384]; size_t o = 0; int n = 0; list[o++] = '[';
    static char cp[32768]; strcpy(cp, sdp);
    for (char *l = strtok(cp, "\r\n"); l; l = strtok(NULL, "\r\n")) if (!strncmp(l, "a=candidate:", 12)) o += snprintf(list + o, sizeof list - o, "%s{\"candidate\":\"%s\",\"sdpMid\":\"0\",\"sdpMLineIndex\":\"0\"}", n++ ? "," : "", l);
    snprintf(list + o, sizeof list - o, "]");
    printf("cands %s\n", list); fflush(stdout);
}
static void *sender(void *u);
static void *asender(void *u);
static void on_state(int p, rtcState s, void *u) {
    fprintf(stderr, "fake: state %d\n", s);
    if (s == RTC_CONNECTED && !sending) { connected = 1; sending = 1; pthread_t th; pthread_create(&th, NULL, sender, NULL); pthread_t th2; pthread_create(&th2, NULL, asender, NULL); }
}
static void on_dc_msg(int id, const char *m, int size, void *u) {
    char label[32] = ""; rtcGetDataChannelLabel(id, label, sizeof label);
    if (size < 0) {                               /* (libdatachannel: a negative size is a text message) */
        size = (int)strlen(m);
        fprintf(stderr, "fake: %s says %.*s\n", label, size > 300 ? 300 : size, m);
        if (!strcmp(label, "message") && strstr(m, "\"Handshake\"")) rtcSendMessage(id, "{\"type\":\"HandshakeAck\",\"version\":\"messageV1\",\"id\":\"x\",\"cv\":\"0\"}", -1);
    } else {
        int type = (unsigned char)m[0] | (unsigned char)m[1] << 8;
        if (type == 1 && size >= 15) {               /* frame reports: check them as the console would read them */
            static int reports, frames, bad; static uint32_t last;
            int n = (unsigned char)m[14]; reports++;
            if (size != 15 + 28 * n) bad++;
            for (int i = 0; i < n && 15 + 28 * i + 28 <= size; i++) {
                uint32_t v[7]; memcpy(v, m + 15 + 28 * i, 28);
                if (last && v[0] != last + 1500 && v[0] - last > 1500 * 120) bad++;
                if (v[3] < v[1] || v[3] < v[2]) bad++;
                last = v[0]; frames++;
            }
            if (reports % 20 == 1) { uint32_t v[7]; memcpy(v, m + 15, 28); fprintf(stderr, "fake: frame report %d: %d frames (all %d), key %u, arrived %u, decoded %u (+%u ms), %d wrong\n", reports, n, frames, v[0], v[1], v[3], v[3] - v[1], bad); }
        } else if (type == 2 && size == 38 && (unsigned char)m[14] == 1) {   /* a gamepad report, read as the console reads it */
            static int n; const unsigned char *f = (const unsigned char *)m + 15; int16_t ax[4]; uint16_t tr[2], bt; uint32_t ph, vp;
            memcpy(&bt, f + 1, 2); memcpy(ax, f + 3, 8); memcpy(tr, f + 11, 4); memcpy(&ph, f + 15, 4); vp = (uint32_t)f[19] << 24 | f[20] << 16 | f[21] << 8 | f[22];
            static unsigned char was[23]; int changed = memcmp(was, f, 23) != 0; memcpy(was, f, 23);
            if (n++ < 2 || changed || n % 20 == 0) fprintf(stderr, "fake: gamepad %d: buttons %u, LX %d LY %d RX %d RY %d, LT %u RT %u, physicality %u/%u\n", n, bt, ax[0], ax[1], ax[2], ax[3], tr[0], tr[1], ph, vp);
        } else fprintf(stderr, "fake: %s sends %d bytes, type %d\n", label, size, type);
    }
}
static void *on_media(int pc, const char *m, int size, void *u) {
    if (size >= 24 && (unsigned char)m[1] == 206 && ((unsigned char)m[0] & 0x1f) == 15 && !memcmp(m + 12, "REMB", 4)) {
        static int n; int e = (unsigned char)m[17] >> 2; uint32_t ma = ((uint32_t)((unsigned char)m[17] & 3) << 16) | ((unsigned char)m[18] << 8) | (unsigned char)m[19];
        if (n++ % 5 == 0) fprintf(stderr, "fake: REMB %llu kbit/s\n", (unsigned long long)ma << e >> 10);
    }
    return NULL;
}
static void on_dc(int p, int dc, void *u) {
    char label[32] = "", proto[32] = ""; rtcGetDataChannelLabel(dc, label, sizeof label); rtcGetDataChannelProtocol(dc, proto, sizeof proto);
    fprintf(stderr, "fake: data channel %s (%s)\n", label, proto);
    rtcSetMessageCallback(dc, on_dc_msg);
    if (!strcmp(label, "input")) { unsigned char r[10] = { 16, 0, 0xd0, 2, 0, 0, 0, 5, 0, 0 }; rtcSendMessage(dc, (const char *)r, 10); }   /* ServerMetadata 720 x 1280 */
}
/* a key frame request (PLI) from the helper: like the console, send a fresh key frame next (the clip starts with SPS, PPS, IDR) */
static volatile int want_key, keys_sent;
static void on_pli(int tr, void *u) { want_key = 1; }
/* the video track is made before the offer is taken (same mid), so the answer carries its SSRC, like the console's:
 * the helper's key frame requests and NACKs then reach the PLI handler and the NACK responder */
static void video_setup(int tr, int pt) {
    rtcPacketizerInit pi; memset(&pi, 0, sizeof pi);
    pi.ssrc = 4242; pi.cname = "xcloud"; pi.payloadType = (uint8_t)pt; pi.clockRate = 90000; pi.sequenceNumber = 100; pi.timestamp = 0;
    pi.maxFragmentSize = 1200; pi.nalSeparator = RTC_NAL_SEPARATOR_START_SEQUENCE;
    rtcSetH264Packetizer(tr, &pi);
    rtcChainRtcpSrReporter(tr);
    rtcChainRtcpNackResponder(tr, 1024);
    rtcChainPliHandler(tr, on_pli);
    tv = tr;
    fprintf(stderr, "fake: video track, payload type %d\n", pt);
}
static void on_track(int p, int tr, void *u) {
    char d[4096]; rtcGetTrackDescription(tr, d, sizeof d);
    if (strncmp(d, "video", 5) && !strstr(d, "m=video")) { fprintf(stderr, "fake: an audio track\n"); return; }
    if (tv < 0) { int pt = 102; const char *r = strstr(d, "a=rtpmap:"); if (r) pt = atoi(r + 9); video_setup(tr, pt); }
}
/* the clip's access units: everything up to and including a slice (x264: one slice a frame) */
static size_t au_next(size_t at, size_t *end) {
    size_t i = at;
    for (;;) {
        size_t s = i; while (s + 4 < clip_n && !(clip[s] == 0 && clip[s + 1] == 0 && clip[s + 2] == 1)) s++;
        if (s + 4 >= clip_n) { *end = clip_n; return at; }
        int t = clip[s + 3] & 0x1f;
        size_t n = s + 3; while (n + 3 < clip_n && !(clip[n] == 0 && clip[n + 1] == 0 && (clip[n + 2] == 1 || (clip[n + 2] == 0 && clip[n + 3] == 1)))) n++;
        if (n + 3 >= clip_n) n = clip_n;
        if (t == 1 || t == 5) { *end = n; return at; }
        i = n;
    }
}
/* 0.2.3: the console's sound: a tone (440 Hz left, 660 Hz right, a beep every second) as Opus, 20 ms a packet, on the
 * audio track (mid 0, payload type 111), encoded with libopus (opened at run time) */
static int ta = -1;
static void *asender(void *u) {
    void *h = dlopen("libopus.so.0", RTLD_NOW);
    if (!h) { fprintf(stderr, "fake: no libopus: no sound\n"); return NULL; }
    void *(*create)(int, int, int, int *) = (void *(*)(int, int, int, int *))dlsym(h, "opus_encoder_create");
    int (*enc)(void *, const short *, int, unsigned char *, int) = (int (*)(void *, const short *, int, unsigned char *, int))dlsym(h, "opus_encode");
    int err = 0; void *e = create(48000, 2, 2049, &err);
    if (!e) { fprintf(stderr, "fake: opus encoder %d\n", err); return NULL; }
    short pcm[960 * 2]; unsigned char out[1500]; uint32_t ts = 0; long n = 0, sent = 0;
    long lose = getenv("FAKE_ALOSS") ? atol(getenv("FAKE_ALOSS")) : 0;
    struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t);
    for (;;) {
        for (int i = 0; i < 960; i++) {
            double tt = (ts + i) / 48000.0, on = fmod(tt, 1.0) < 0.5 ? 0.3 : 0.08;
            pcm[2 * i] = (short)(32767 * on * sin(2 * M_PI * 440 * tt)); pcm[2 * i + 1] = (short)(32767 * on * sin(2 * M_PI * 660 * tt));
        }
        int k = enc(e, pcm, 960, out, sizeof out);
        n++;
        if (k > 0 && ta >= 0 && rtcIsOpen(ta) && !(lose && n % lose == 0)) { rtcSetTrackRtpTimestamp(ta, ts); if (rtcSendMessage(ta, (const char *)out, k) >= 0) sent++; }
        if (n % 500 == 0) fprintf(stderr, "fake: %ld of %ld sound packets sent\n", sent, n);
        ts += 960;
        t.tv_nsec += 20000000; if (t.tv_nsec >= 1000000000) { t.tv_nsec -= 1000000000; t.tv_sec++; }
        clock_nanosleep(CLOCK_MONOTONIC, TIMER_ABSTIME, &t, NULL);
    }
    return NULL;
}
static void *sender(void *u) {
    size_t at = 0; uint32_t ts = 0; struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t);
    long drop = getenv("DROP") ? atol(getenv("DROP")) : 0, k = 0; (void)drop; (void)k;
    for (;;) {
        if (want_key) { want_key = 0; at = 0; keys_sent++; fprintf(stderr, "fake: key frame asked for, sending one (%d)\n", keys_sent); }
        size_t end; au_next(at, &end);
        static long sent, tries; tries++;
        if (tv >= 0 && rtcIsOpen(tv)) { rtcSetTrackRtpTimestamp(tv, ts); if (rtcSendMessage(tv, (const char *)clip + at, (int)(end - at)) >= 0) sent++; }
        if (tries % 120 == 0) fprintf(stderr, "fake: %ld of %ld frames sent (track %d open %d)\n", sent, tries, tv, tv >= 0 ? rtcIsOpen(tv) : -1);
        at = end >= clip_n ? 0 : end; ts += 1500;
        t.tv_nsec += 16666667; if (t.tv_nsec >= 1000000000) { t.tv_nsec -= 1000000000; t.tv_sec++; }
        clock_nanosleep(CLOCK_MONOTONIC, TIMER_ABSTIME, &t, NULL);
    }
    return NULL;
}
int main(int argc, char **argv) {
    FILE *f = fopen(argc > 1 ? argv[1] : "test.h264", "rb"); if (!f) { perror("clip"); return 1; }
    fseek(f, 0, SEEK_END); clip_n = (size_t)ftell(f); rewind(f); clip = malloc(clip_n); if (fread(clip, 1, clip_n, f) != clip_n) return 1; fclose(f);
    rtcInitLogger(RTC_LOG_WARNING, NULL);
    static char line[200000]; static unsigned char b[150000];
    while (fgets(line, sizeof line, stdin)) {
        if (!strncmp(line, "offer ", 6)) {
            int n = b64in(line + 6, b, sizeof b - 1); b[n] = 0;
            rtcConfiguration c; memset(&c, 0, sizeof c);
            pc = rtcCreatePeerConnection(&c);
            rtcSetGatheringStateChangeCallback(pc, on_gather); rtcSetStateChangeCallback(pc, on_state);
            rtcSetTrackCallback(pc, on_track); rtcSetDataChannelCallback(pc, on_dc);
            rtcSetUserPointer(pc, NULL); rtcSetMediaInterceptorCallback(pc, on_media);
            if (!getenv("FAKE_NO_SSRC")) {
                rtcTrackInit ti; memset(&ti, 0, sizeof ti);
                ti.direction = RTC_DIRECTION_SENDONLY; ti.codec = RTC_CODEC_H264; ti.payloadType = 102; ti.ssrc = 4242;
                ti.mid = "1"; ti.name = "xcloud"; ti.msid = "xcloud"; ti.trackId = "video"; ti.profile = "level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=4d001f";
                int tr = rtcAddTrackEx(pc, &ti); if (tr >= 0) video_setup(tr, 102); else fprintf(stderr, "fake: could not make the video track\n");
                rtcTrackInit ai; memset(&ai, 0, sizeof ai);
                ai.direction = RTC_DIRECTION_SENDRECV; ai.codec = RTC_CODEC_OPUS; ai.payloadType = 111; ai.ssrc = 4243;
                ai.mid = "0"; ai.name = "xcloud"; ai.msid = "xcloud"; ai.trackId = "audio"; ai.profile = "minptime=10;useinbandfec=1;stereo=1";
                ta = rtcAddTrackEx(pc, &ai);
                if (ta >= 0) { rtcPacketizerInit pa; memset(&pa, 0, sizeof pa); pa.ssrc = 4243; pa.cname = "xcloud"; pa.payloadType = 111; pa.clockRate = 48000; pa.sequenceNumber = 7; rtcSetOpusPacketizer(ta, &pa); rtcChainRtcpSrReporter(ta); }
                else fprintf(stderr, "fake: could not make the audio track\n");
            }
            if (rtcSetRemoteDescription(pc, (char *)b, "offer") < 0) fprintf(stderr, "fake: the offer was refused\n");
        } else if (!strncmp(line, "cand ", 5) && pc >= 0) {
            int n = b64in(line + 5, b, sizeof b - 1); b[n] = 0;
            const char *c = (char *)b; if (!strncmp(c, "a=", 2)) c += 2;
            if (rtcAddRemoteCandidate(pc, c, "0") < 0) fprintf(stderr, "fake: candidate refused: %s\n", c);
        }
    }
    pause();
    return 0;
}
