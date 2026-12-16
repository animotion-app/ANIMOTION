/*
 * stream.c - animotion-xstream's stream mode (0.2.0): an Xbox Cloud Gaming stream's picture, from the console to the
 * centre screen. Part of xstream.c (included there: one program, its frame file, decoders and event lines).
 *
 * The Arcade (xcloud.js) does Xbox's web side; this does the stream's own connection, WebRTC, with libdatachannel
 * (MPL 2.0, linked in). As Xbox's web player does (xbox-xcloud-player, MIT): one connection, audio sendrecv, video
 * recvonly (H.264), and four data channels made by this end, chat (chatV1), control (controlV1), input (1.0) and
 * message (messageV1). Once message is open: its Handshake; on HandshakeAck, control's authorizationRequest and
 * gamepadChanged, input's client metadata, and message's client settings (the screen 1280x720); control asks for a key
 * frame every 5 s, which also mends a picture broken by a lost packet.
 *
 * The video's RTP packets come in on libdatachannel's threads and go into a queue; this program's own thread puts
 * them in order, makes H.264 access units of them (single NAL units, STAP-A, FU-A), decodes them (the hardware
 * decoder with the GPU's copy, else libavcodec on a bench) and writes each picture to the frame file. A lost packet
 * drops the frame it was in and asks for a key frame (RTCP PLI and the control channel), at most once a second.
 *
 * Commands (lines): stream [nv12]   -> {"ev":"offer","sdp"} then {"ev":"cands","list":[...]} once gathered
 *                   answer <base64 of the answer's SDP>
 *                   cand <base64 of a candidate line> <mid>   (one per remote candidate)
 *                   key   (a key frame now)          stop
 * Events: offer, cands, state (the connection's), chan (a data channel opened, or a message on one), video (path,
 * w, h: the first picture, or a new size), stats (every 2 s), ended.
 */
#include "rtc/rtc.h"
#include <pthread.h>

typedef struct { uint16_t len; uint8_t d[1600]; } rtp_pkt;
#define RQ 2048
#define HOLDN 512                                /* packets held while one is missing (about 0.4 s at 10 Mbit/s) */                                  /* packets queued from the network thread */
static struct {
    int pc, tv, ta, dc[4]; int on, nv12, wake[2];
    pthread_mutex_t mu; rtp_pkt *q; int qh, qt, qdrop;
    /* ordering and access units */
    int have_seq; uint16_t next; uint32_t ts; int au_bad; uint8_t *au; size_t au_n, au_cap;
    rtp_pkt *hold[HOLDN]; int held;               /* packets ahead of the next one, by seq % HOLDN */
    double hold_at;
    /* our own RTCP (libdatachannel's receiving session learns the console's SSRC only from packets routed to the track,
     * which needs the SSRC in the answer): key frame requests, re-requests for lost packets (NACK), receiver reports */
    uint32_t in_seq, au_t0, remb_kbps; int mqn;
    uint16_t pad_b; int16_t pad_ax[4]; uint16_t pad_tr[2]; int pad_set; double pad_at; long pads;   /* the controller (0.2.2) */    /* the input channel's reports; the AU's first packet (ms) */
    uint32_t mssrc; uint16_t nack_hi; int nacked_any; long nacks, rtx, lost_all; uint32_t rr_cycles; uint16_t rr_max; long rr_got, rr_got0, rr_exp0; double rr_at;
    /* the decoder and the screen */
    dec d; int dec_ok, dec_hw; vfile v; int v_open; int need_key; double key_at, key_every;
    /* counts (2 s) */
    long pkts, bytes, lost, aus, frames, dropped, reports; double dec_ms, stat_at; int w, h;
    double t0; int first;
} S;
static void on_video(int id, const char *m, int size, void *u);
static const char *DC_NAMES[4] = { "chat", "control", "input", "message" };
static const char *DC_PROTO[4] = { "chatV1", "controlV1", "1.0", "messageV1" };
static pthread_mutex_t ev_mu = PTHREAD_MUTEX_INITIALIZER;

/* ---- small things ---- */
static int b64dec(const char *s, uint8_t *o, int max) {
    static int8_t T[256]; static int init = 0;
    if (!init) { memset(T, -1, sizeof T); const char *a = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"; for (int i = 0; i < 64; i++) T[(uint8_t)a[i]] = (int8_t)i; init = 1; }
    int n = 0, bits = 0; uint32_t acc = 0;
    for (; *s && *s != ' ' && *s != '\n'; s++) {
        int v = T[(uint8_t)*s]; if (v < 0) continue;
        acc = (acc << 6) | (uint32_t)v; bits += 6;
        if (bits >= 8) { bits -= 8; if (n < max) o[n++] = (uint8_t)(acc >> bits); }
    }
    return n;
}
static void uuid4(char *o) {
    uint8_t r[16]; int fd = open("/dev/urandom", O_RDONLY | O_CLOEXEC);
    if (fd < 0 || read(fd, r, 16) != 16) { for (int i = 0; i < 16; i++) r[i] = (uint8_t)(rand() >> 3); }
    if (fd >= 0) close(fd);
    r[6] = (r[6] & 0x0f) | 0x40; r[8] = (r[8] & 0x3f) | 0x80;
    sprintf(o, "%02x%02x%02x%02x-%02x%02x-%02x%02x-%02x%02x-%02x%02x%02x%02x%02x%02x", r[0], r[1], r[2], r[3], r[4], r[5], r[6], r[7], r[8], r[9], r[10], r[11], r[12], r[13], r[14], r[15]);
}
static void dc_send(int i, const char *s) { if (S.dc[i] > 0 && rtcIsOpen(S.dc[i])) rtcSendMessage(S.dc[i], s, -1); }
/* an Xbox message channel message: {type: Message, content: JSON (as a string), id, target, cv} */
static void msg_send(const char *target, const char *content) {
    char id[40], cj[1024], b[1400]; uuid4(id); jstr(cj, sizeof cj, content);
    snprintf(b, sizeof b, "{\"type\":\"Message\",\"content\":\"%s\",\"id\":\"%s\",\"target\":\"%s\",\"cv\":\"\"}", cj, id, target);
    dc_send(3, b);
}
static void on_track_msg(int id, const char *m, int size, void *u) { }
#define OUR_SSRC 0x58535452u                       /* 'XSTR' */
static void put32(uint8_t *b, uint32_t v) { b[0] = (uint8_t)(v >> 24); b[1] = (uint8_t)(v >> 16); b[2] = (uint8_t)(v >> 8); b[3] = (uint8_t)v; }
static void rtcp_send(const uint8_t *b, int n) {
    if (S.tv <= 0 || !S.mssrc) return;
    int r = rtcSendMessage(S.tv, (const char *)b, n);
    if (getenv("XS_TRACE")) fprintf(stderr, "rtcp %d (%d bytes): %d\n", b[1], n, r);
}
static void rtcp_pli(void) {
    uint8_t b[12] = { 0x81, 206, 0, 2 }; put32(b + 4, OUR_SSRC); put32(b + 8, S.mssrc); rtcp_send(b, 12);
}
/* NACK the packets from..to-1 (generic NACK: a packet id and a bitmask of the 16 after it) */
static void rtcp_nack(uint16_t from, uint16_t to) {
    uint8_t b[12 + 4 * 16] = { 0x81, 205 }; int n = 0;
    put32(b + 4, OUR_SSRC); put32(b + 8, S.mssrc);
    for (uint16_t q = from; (int16_t)(to - q) > 0 && n < 16;) {
        if (S.hold[q & (HOLDN - 1)] && (uint16_t)((S.hold[q & (HOLDN - 1)]->d[2] << 8) | S.hold[q & (HOLDN - 1)]->d[3]) == q) { q++; continue; }
        uint16_t pid = q, blp = 0; q++;
        for (int i = 0; i < 16 && (int16_t)(to - q) > 0; i++, q++) {
            rtp_pkt *h = S.hold[q & (HOLDN - 1)];
            if (!(h && (uint16_t)((h->d[2] << 8) | h->d[3]) == q)) blp |= (uint16_t)(1 << i);
        }
        uint8_t *f = b + 12 + 4 * n++; f[0] = (uint8_t)(pid >> 8); f[1] = (uint8_t)pid; f[2] = (uint8_t)(blp >> 8); f[3] = (uint8_t)blp;
    }
    if (!n) return;
    b[2] = 0; b[3] = (uint8_t)(2 + n); rtcp_send(b, 12 + 4 * n); S.nacks++; S.nacked_any = 1;
}
/* a receiver report every second: the loss the console's rate control looks at */
static void rtcp_rr(void) {
    if (!S.mssrc || !S.have_seq) return;
    uint32_t ext = (S.rr_cycles << 16) | S.rr_max;
    long exp = (long)ext - (long)S.rr_exp0, got = S.rr_got - S.rr_got0;
    int frac = exp > 0 && exp > got ? (int)((exp - got) * 256 / exp) : 0; if (frac > 255) frac = 255;
    S.rr_exp0 = (long)ext; S.rr_got0 = S.rr_got;
    long cum = S.lost_all + S.lost; if (cum > 0x7fffff) cum = 0x7fffff;
    uint8_t b[32] = { 0x81, 201, 0, 7 }; put32(b + 4, OUR_SSRC); put32(b + 8, S.mssrc);
    b[12] = (uint8_t)frac; b[13] = (uint8_t)(cum >> 16); b[14] = (uint8_t)(cum >> 8); b[15] = (uint8_t)cum;
    put32(b + 16, ext);            /* jitter, last SR and delay since it: 0 */
    rtcp_send(b, 32);
}
/* REMB (PSFB 15, "goog-remb" in the offer): the rate this end takes, so the console's rate control needn't guess */
static void rtcp_remb(void) {
    if (!S.mssrc) return;
    uint64_t br = (uint64_t)(S.remb_kbps ? S.remb_kbps : 10000) * 1000; int e = 0;
    while (br >> e > 0x3ffff) e++;
    uint32_t m = (uint32_t)(br >> e);
    uint8_t b[24] = { 0x8f, 206, 0, 5 }; put32(b + 4, OUR_SSRC); put32(b + 8, 0);
    b[12] = 'R'; b[13] = 'E'; b[14] = 'M'; b[15] = 'B';
    b[16] = 1; b[17] = (uint8_t)((e << 2) | (m >> 16)); b[18] = (uint8_t)(m >> 8); b[19] = (uint8_t)m;
    put32(b + 20, S.mssrc);
    rtcp_send(b, 24);
}
static void key_frame(const char *why) {
    double t = now_s();
    if (t - S.key_at < 0.25) return;                 /* one request is on its way (a round trip is well under this) */
    S.key_at = t;
    rtcp_pli();
    dc_send(1, "{\"message\":\"videoKeyframeRequested\",\"ifrRequested\":true}");
    if (why && verbose) logf_("key frame asked for: %s", why);
}

/* ---- libdatachannel's threads ---- */
static void on_state(int pc, rtcState st, void *u) {
    static const char *N[] = { "new", "connecting", "connected", "disconnected", "failed", "closed" };
    pthread_mutex_lock(&ev_mu); ev("{\"ev\":\"state\",\"state\":\"%s\"}", st >= 0 && st <= 5 ? N[st] : "?"); pthread_mutex_unlock(&ev_mu);
}
static void on_gathering(int pc, rtcGatheringState g, void *u) {
    if (g != RTC_GATHERING_COMPLETE) return;
    static char sdp[32768], list[16384];
    if (rtcGetLocalDescription(pc, sdp, sizeof sdp) < 0) return;
    size_t o = 0; int n = 0; list[0] = 0;
    for (char *l = strtok(sdp, "\r\n"); l; l = strtok(NULL, "\r\n")) {
        if (strncmp(l, "a=candidate:", 12)) continue;
        char j[600]; jstr(j, sizeof j, l + 2);
        o += snprintf(list + o, sizeof list - o, "%s{\"candidate\":\"%s\",\"sdpMid\":\"0\",\"sdpMLineIndex\":0}", n++ ? "," : "", j);
        if (o >= sizeof list - 700) break;
    }
    pthread_mutex_lock(&ev_mu); ev("{\"ev\":\"cands\",\"list\":[%s]}", list); pthread_mutex_unlock(&ev_mu);
}
/* every RTP and RTCP packet the connection takes in, before it goes to a track (libdatachannel hands a track only the
 * packets whose SSRC the answer names, or whose mid header says so: the bench's stand-in console sends neither, and
 * Xbox's console may not): the video's by its payload types, from the answer */
static long v_any;
static int vpt[8] = { 102, 104 }, nvpt = 2;
/* (it returns NULL: libdatachannel 0.22.6's interceptor then leaves every packet as it was, going on to the tracks;
 * returning the packet itself would move it into a list that is then thrown away: the connection stalled) */
static void *on_media(int pc, const char *m, int size, void *u) {
    v_any++;
    if (size < 12 || size > 1600 || ((uint8_t)m[0] >> 6) != 2) return NULL;
    uint8_t b1 = (uint8_t)m[1];
    if (b1 >= 200 && b1 <= 206) return NULL;      /* RTCP */
    int pt = b1 & 0x7f, is = 0;
    for (int i = 0; i < nvpt; i++) if (vpt[i] == pt) is = 1;
    if (is) on_video(0, m, size, NULL);
    return NULL;
}
static long drop_every = -1, drop_n;               /* XS_DROP=n: every n-th video packet lost (the bench's test) */
static void on_video(int id, const char *m, int size, void *u) {
    if (size < 12 || size > 1600) return;
    if (drop_every < 0) { const char *e = getenv("XS_DROP"); drop_every = e ? atol(e) : 0; }
    if (drop_every > 0 && ++drop_n % drop_every == 0) return;
    pthread_mutex_lock(&S.mu);
    int nt = (S.qt + 1) % RQ, was = S.qh == S.qt;
    if (nt == S.qh) S.qdrop++;
    else { S.q[S.qt].len = (uint16_t)size; memcpy(S.q[S.qt].d, m, (size_t)size); S.qt = nt; }
    pthread_mutex_unlock(&S.mu);
    if (was) { char c = 1; if (write(S.wake[1], &c, 1) < 0) { /* full: it is awake */ } }
}
static uint32_t ms_now(void) { return (uint32_t)((now_s() - S.t0) * 1000); }
static void client_meta(void) {
    /* input: a ClientMetadata report (8): u16 type, u32 seq, f64 time, u8 max touch points */
    uint8_t p[15]; memset(p, 0, sizeof p);
    p[0] = 8; memcpy(p + 2, &S.in_seq, 4); S.in_seq++; double t = now_s() * 1000; memcpy(p + 6, &t, 8); p[14] = 1;
    if (S.dc[2] > 0 && rtcIsOpen(S.dc[2])) rtcSendMessage(S.dc[2], (const char *)p, sizeof p);
}
/* 0.2.1: every frame shown is reported on the input channel, as Xbox's web player does (requestVideoFrameCallback):
 * a Metadata report (1): u8 count, then per frame u32 serverDataKey (the frame's RTP timestamp), first packet's
 * arrival, submitted, decoded, rendered, the report's time and now (ms, little-endian), sent once more than 5 are
 * waiting (xbox-xcloud-player, MIT). Without them the console streamed a still picture at 21-690 kbit/s (the car's
 * first stream, Dec 16): it paces its encoder by them. */
#define MQ 32
static uint32_t mq[MQ][4];
static void meta_send(void) {
    if (!S.mqn) return;
    if (S.dc[2] <= 0 || !rtcIsOpen(S.dc[2])) { S.mqn = 0; return; }
    uint8_t p[15 + 28 * MQ]; size_t o = 14;
    uint16_t type = 1; memcpy(p, &type, 2); memcpy(p + 2, &S.in_seq, 4); S.in_seq++;
    double t = now_s() * 1000; memcpy(p + 6, &t, 8);
    p[o++] = (uint8_t)S.mqn;
    uint32_t nw = ms_now();
    for (int i = 0; i < S.mqn; i++) { uint32_t v[7] = { mq[i][0], mq[i][1], mq[i][2], mq[i][3], mq[i][3], nw, nw }; memcpy(p + o, v, 28); o += 28; }
    rtcSendMessage(S.dc[2], (const char *)p, (int)o);
    S.mqn = 0; S.reports++;
}
/* 0.2.2: the controller, as Xbox's web player sends it on the input channel: a Gamepad report (2): u8 count, then per
 * frame u8 index, u16 buttons (Nexus 2, Menu 4, View 8, A 16, B 32, X 64, Y 128, D-pad up 256 down 512 left 1024
 * right 2048, LB 4096, RB 8192, LS 16384, RS 32768), i16 LX LY RX RY (up positive), u16 LT RT, u32 physicality 1
 * (little-endian), u32 virtual physicality 1 (big-endian) (xbox-xcloud-player, MIT). Sent when it changes and again
 * every 100 ms while anything is held (a lost or late report then doesn't leave a button down or up). */
static void pad_send(void) {
    if (S.dc[2] <= 0 || !rtcIsOpen(S.dc[2])) return;
    uint8_t p[14 + 1 + 23]; memset(p, 0, sizeof p);
    uint16_t type = 2; memcpy(p, &type, 2); memcpy(p + 2, &S.in_seq, 4); S.in_seq++;
    double t = now_s() * 1000; memcpy(p + 6, &t, 8);
    p[14] = 1;
    uint8_t *f = p + 15;
    f[0] = 0; memcpy(f + 1, &S.pad_b, 2); memcpy(f + 3, S.pad_ax, 8); memcpy(f + 11, S.pad_tr, 4);
    uint32_t one = 1; memcpy(f + 15, &one, 4); f[19] = 0; f[20] = 0; f[21] = 0; f[22] = 1;
    rtcSendMessage(S.dc[2], (const char *)p, (int)sizeof p);
    S.pad_at = now_s(); S.pads++;
}
static void pad_cmd(const char *a) {
    long v[7] = { 0 };
    const char *q = a; int n = 0;                    /* (no sscanf: the car's glibc 2.27 has no __isoc23_sscanf) */
    while (n < 7 && *q) {
        while (*q == ' ') q++;
        if (!*q) break;
        int neg = *q == '-'; if (neg || *q == '+') q++;
        if (*q < '0' || *q > '9') break;
        long x = 0; while (*q >= '0' && *q <= '9' && x < 1000000) x = x * 10 + (*q++ - '0');
        v[n++] = neg ? -x : x;
        while (*q >= '0' && *q <= '9') q++;
    }
    if (n < 1) return;
    #define CL(x, lo, hi) ((x) < (lo) ? (lo) : (x) > (hi) ? (hi) : (x))
    S.pad_b = (uint16_t)CL(v[0], 0, 65535);
    for (int i = 0; i < 4; i++) S.pad_ax[i] = (int16_t)CL(v[1 + i], -32767, 32767);
    S.pad_tr[0] = (uint16_t)CL(v[5], 0, 65535); S.pad_tr[1] = (uint16_t)CL(v[6], 0, 65535);
    S.pad_set = 1;
    pad_send();
}
static void meta_frame(uint32_t key, uint32_t arr, uint32_t sub, uint32_t dec) {
    if (S.mqn < MQ) { mq[S.mqn][0] = key; mq[S.mqn][1] = arr; mq[S.mqn][2] = sub; mq[S.mqn][3] = dec; S.mqn++; }
    if (S.mqn > 5) meta_send();
}
static void on_dc_open(int id, void *u) {
    int i = (int)(intptr_t)u;
    pthread_mutex_lock(&ev_mu); ev("{\"ev\":\"chan\",\"name\":\"%s\",\"open\":true}", DC_NAMES[i]); pthread_mutex_unlock(&ev_mu);
    if (i == 3) dc_send(3, "{\"type\":\"Handshake\",\"version\":\"messageV1\",\"id\":\"be0bfc6d-1e83-4c8a-90ed-fa8601c5a179\",\"cv\":\"0\"}");
}
static void on_dc_msg(int id, const char *m, int size, void *u) {
    int i = (int)(intptr_t)u;
    if (size < 0) {                               /* text (libdatachannel gives a text message a negative size) */
        size = (int)strlen(m);
        char j[700]; char t[500]; snprintf(t, sizeof t, "%.*s", size > 480 ? 480 : size, m); jstr(j, sizeof j, t);
        pthread_mutex_lock(&ev_mu); ev("{\"ev\":\"chan\",\"name\":\"%s\",\"text\":\"%s\"}", DC_NAMES[i], j); pthread_mutex_unlock(&ev_mu);
        if (i == 3 && strstr(m, "HandshakeAck")) {
            dc_send(1, "{\"message\":\"authorizationRequest\",\"accessKey\":\"4BDB3609-C1F1-4195-9B37-FEFF45DA8B8E\"}");
            dc_send(1, "{\"message\":\"gamepadChanged\",\"gamepadIndex\":0,\"wasAdded\":true}");
            client_meta();
            msg_send("/streaming/systemUi/configuration", "{\"version\":[0,2,0],\"systemUis\":[]}");
            msg_send("/streaming/properties/clientappinstallidchanged", "{\"clientAppInstallId\":\"c97d7ee0-73b2-4239-bf1d-9d805a338429\"}");
            msg_send("/streaming/characteristics/orientationchanged", "{\"orientation\":0}");
            msg_send("/streaming/characteristics/touchinputenabledchanged", "{\"touchInputEnabled\":false}");
            msg_send("/streaming/characteristics/clientdevicecapabilities", "{}");
            msg_send("/streaming/characteristics/dimensionschanged", "{\"horizontal\":1280,\"vertical\":720,\"preferredWidth\":1280,\"preferredHeight\":720,\"safeAreaLeft\":0,\"safeAreaTop\":0,\"safeAreaRight\":1280,\"safeAreaBottom\":720,\"supportsCustomResolution\":true}");
            S.key_every = now_s();
        }
    } else {                                      /* binary (input's reports): its type */
        int n = size; uint16_t ty = n >= 2 ? (uint16_t)((uint8_t)m[0] | ((uint8_t)m[1] << 8)) : 0;
        if (ty == 16 && n >= 10) { uint32_t hh, ww; memcpy(&hh, m + 2, 4); memcpy(&ww, m + 6, 4); pthread_mutex_lock(&ev_mu); ev("{\"ev\":\"chan\",\"name\":\"input\",\"server\":\"%ux%u\"}", ww, hh); pthread_mutex_unlock(&ev_mu); }
    }
}

/* ---- this thread: packets in order, access units, pictures ---- */
static void au_add(const uint8_t *nal, size_t n, int start) {
    if (!S.au_n) S.au_t0 = ms_now();
    if (S.au_n + n + 4 > S.au_cap) { S.au_cap = (S.au_n + n + 4) * 2; S.au = realloc(S.au, S.au_cap); }
    if (start) { S.au[S.au_n++] = 0; S.au[S.au_n++] = 0; S.au[S.au_n++] = 0; S.au[S.au_n++] = 1; }
    memcpy(S.au + S.au_n, nal, n); S.au_n += n;
}
static int au_has(int type) {
    for (size_t i = 0; i + 4 < S.au_n; i++) if (S.au[i] == 0 && S.au[i + 1] == 0 && S.au[i + 2] == 1 && (S.au[i + 3] & 0x1f) == type) return 1;
    return 0;
}
static void show_frame(void) {
    if (!S.d.w || !S.d.h) return;
    if (!S.v_open || S.w != (S.d.w & ~1) || S.h != (S.d.h & ~1)) {
        if (S.v_open) vf_close(&S.v);
        if (vf_open(&S.v, frames_path, S.d.w, S.d.h, S.nv12) < 0) { pthread_mutex_lock(&ev_mu); ev_error("the frame file"); pthread_mutex_unlock(&ev_mu); return; }
        S.v_open = 1; S.w = S.d.w & ~1; S.h = S.d.h & ~1;
        pthread_mutex_lock(&ev_mu); ev("{\"ev\":\"video\",\"path\":\"%s\",\"w\":%d,\"h\":%d,\"dec\":\"%s\",\"after\":%.1f}", frames_path, S.w, S.h, S.d.name, now_s() - S.t0); pthread_mutex_unlock(&ev_mu);
    }
    S.d.show(&S.d, &S.v);
    S.frames++;
}
/* the hardware decoder, fed one access unit at a time */
static void hw_au(void) {
    hw_t *h = S.d.p; mfxBitstream *b = &h->bs;
    if (b->DataOffset) { memmove(b->Data, b->Data + b->DataOffset, b->DataLength); b->DataOffset = 0; }
    if (b->DataLength + S.au_n > b->MaxLength) { b->DataLength = 0; }          /* (never: a 4 MB frame) */
    memcpy(b->Data + b->DataLength, S.au, S.au_n); b->DataLength += (mfxU32)S.au_n;
    b->DataFlag = 0x0001;                         /* MFX_BITSTREAM_COMPLETE_FRAME: out at once */
    if (!h->started) {
        if (!au_has(7)) { b->DataLength = 0; return; }         /* (from the first SPS) */
        if (hw_start(&S.d) < 0) { pthread_mutex_lock(&ev_mu); { char j[300]; jstr(j, sizeof j, S.d.err); ev("{\"ev\":\"error\",\"text\":\"decoder: %s\"}", j); } pthread_mutex_unlock(&ev_mu); b->DataLength = 0; S.d.err[0] = 0; return; }
        char j[600]; jstr(j, sizeof j, S.d.what);
        pthread_mutex_lock(&ev_mu); ev("{\"ev\":\"decoder\",\"dec\":\"%s\",\"ok\":true,\"what\":\"%s\",\"w\":%d,\"h\":%d}", S.d.name, j, S.d.w, S.d.h); pthread_mutex_unlock(&ev_mu);
    }
    for (int guard = 0; guard < 64; guard++) {
        mfxFrameSurface1 *work = NULL, *o = NULL;
        for (int i = 0; i < h->nsurf; i++) if (!h->surf[i].Data.Locked) { work = &h->surf[i]; break; }
        if (!work) { S.dropped++; return; }
        mfxSyncPoint sp = NULL;
        double a = now_s();
        mfxStatus st = h->Decode(h->s, b->DataLength ? b : NULL, work, &o, &sp);
        if (st == MFX_ERR_MORE_DATA) return;
        if (st == MFX_ERR_MORE_SURFACE || st == MFX_WRN_VIDEO_PARAM_CHANGED) continue;
        if (st == MFX_WRN_DEVICE_BUSY) { struct timespec t = { 0, 300000 }; nanosleep(&t, NULL); continue; }
        if (st == MFX_ERR_INCOMPATIBLE_VIDEO_PARAM) { h->started = 1; if (hw_start(&S.d) < 0) { b->DataLength = 0; return; } continue; }   /* a new size */
        if (st < 0) { b->DataLength = 0; S.need_key = 1; key_frame("decode error"); return; }
        if (sp && h->Sync(h->s, sp, 1000) >= 0) { h->last = o; S.dec_ms += (now_s() - a) * 1000; S.d.w = o->Info.CropW ? o->Info.CropW : S.d.w; S.d.h = o->Info.CropH ? o->Info.CropH : S.d.h; show_frame(); }
    }
}
/* libavcodec on a bench (the head unit's has no H.264 decoder) */
static void sw_au(void) {
    sw_t *s = S.d.p;
    PKT_DATA(s->pkt) = S.au; PKT_SIZE(s->pkt) = (int)S.au_n;
    double a = now_s();
    int e = s->send(s->ctx, s->pkt);
    PKT_DATA(s->pkt) = NULL; PKT_SIZE(s->pkt) = 0;
    if (e < 0 && e != EAGAIN_AV) { key_frame("send_packet"); return; }
    while (s->recv(s->ctx, s->frame) == 0) { S.d.w = FR_W(s->frame); S.d.h = FR_H(s->frame); S.dec_ms += (now_s() - a) * 1000; show_frame(); a = now_s(); }
}
static void au_done(void) {
    if (!S.au_n) return;
    static int tr = -1; if (tr < 0) tr = getenv("XS_TRACE") != NULL;
    if (tr && (S.au_bad || S.need_key)) fprintf(stderr, "au: %zu bytes bad %d need_key %d idr %d sps %d first nal %d\n", S.au_n, S.au_bad, S.need_key, au_has(5), au_has(7), S.au_n > 4 ? S.au[3] & 0x1f : -1);
    if (S.au_bad) { S.dropped++; }
    else if (S.need_key && !au_has(5) && !au_has(7)) { S.dropped++; }          /* waiting for a key frame after a loss */
    else {
        if (au_has(5) || au_has(7)) S.need_key = 0;
        S.aus++;
        uint32_t sub = ms_now(); long f0 = S.frames;
        if (S.dec_ok) { if (S.dec_hw) hw_au(); else sw_au(); }
        if (S.frames > f0) meta_frame(S.ts, S.au_t0, sub, ms_now());
    }
    S.au_n = 0; S.au_bad = 0;
}
static void rtp_one(const uint8_t *p, int n) {
    int cc = p[0] & 0x0f, x = p[0] & 0x10, pad = p[0] & 0x20, mk = p[1] & 0x80;
    uint32_t ts = ((uint32_t)p[4] << 24) | ((uint32_t)p[5] << 16) | ((uint32_t)p[6] << 8) | p[7];
    int o = 12 + cc * 4;
    if (x) { if (o + 4 > n) return; o += 4 + (((p[o + 2] << 8) | p[o + 3]) * 4); }
    if (pad) n -= p[n - 1];
    if (o >= n) return;
    if (S.au_n && ts != S.ts) au_done();          /* a new frame began without the last one's marker */
    S.ts = ts;
    const uint8_t *q = p + o; int len = n - o, t = q[0] & 0x1f;
    if (t >= 1 && t <= 23) au_add(q, (size_t)len, 1);
    else if (t == 24) {                           /* STAP-A */
        for (int i = 1; i + 2 <= len;) { int l = (q[i] << 8) | q[i + 1]; i += 2; if (i + l > len) break; au_add(q + i, (size_t)l, 1); i += l; }
    } else if (t == 28 && len > 2) {             /* FU-A */
        int s = q[1] & 0x80; uint8_t h = (uint8_t)((q[0] & 0xe0) | (q[1] & 0x1f));
        if (s) { au_add(&h, 1, 1); au_add(q + 2, (size_t)(len - 2), 0); }
        else au_add(q + 2, (size_t)(len - 2), 0);
    }
    if (mk) au_done();
}
/* the packets in seq order; a gap held for up to 40 ms (a packet late, not lost), then the frame it was in dropped */
static void rtp_in(rtp_pkt *k) {
    uint16_t seq = (uint16_t)((k->d[2] << 8) | k->d[3]);
    S.pkts++; S.bytes += k->len; S.rr_got++;
    S.mssrc = ((uint32_t)k->d[8] << 24) | ((uint32_t)k->d[9] << 16) | ((uint32_t)k->d[10] << 8) | k->d[11];
    if (!S.have_seq) { S.have_seq = 1; S.next = seq; S.rr_max = seq; S.rr_exp0 = (long)seq - 1; S.nack_hi = (uint16_t)(seq - 1); }
    if ((int16_t)(seq - S.rr_max) > 0) { if (seq < S.rr_max) S.rr_cycles++; S.rr_max = seq; }
    int16_t ahead = (int16_t)(seq - S.next);
    if (ahead < 0) return;                         /* old or repeated */
    if (S.held && (int16_t)(seq - S.nack_hi) <= 0 && !S.hold[seq & (HOLDN - 1)]) S.rtx++;   /* a re-sent one filling a gap */
    if (ahead > 0) {
        if (ahead < HOLDN) {
            int i = seq & (HOLDN - 1); if (!S.hold[i]) { S.hold[i] = malloc(sizeof *k); S.held++; } memcpy(S.hold[i], k, sizeof *k); if (!S.hold_at) S.hold_at = now_s();
            if ((int16_t)(seq - S.nack_hi) > 1) {  /* a new gap: ask for the missing ones again */
                uint16_t from = (int16_t)(S.nack_hi + 1 - S.next) > 0 ? (uint16_t)(S.nack_hi + 1) : S.next;
                rtcp_nack(from, seq);
            }
            if ((int16_t)(seq - S.nack_hi) > 0) S.nack_hi = seq;
            return;
        }
        if (getenv("XS_TRACE")) fprintf(stderr, "jump: seq %u next %u ahead %d held %d\n", seq, S.next, ahead, S.held);
        S.lost += ahead; S.au_bad = 1; S.next = seq; S.need_key = 1; key_frame("a jump in the packets");
        for (int i = 0; i < HOLDN; i++) if (S.hold[i]) { free(S.hold[i]); S.hold[i] = NULL; } S.held = 0; S.hold_at = 0;
    }
    if ((int16_t)(seq - S.nack_hi) > 0) S.nack_hi = seq;
    rtp_one(k->d, k->len); S.next++;
    for (;;) {                                     /* those that were waiting for it */
        rtp_pkt *h = S.hold[S.next & (HOLDN - 1)];
        if (!h || (uint16_t)((h->d[2] << 8) | h->d[3]) != S.next) break;
        S.hold[S.next & (HOLDN - 1)] = NULL; S.held--; rtp_one(h->d, h->len); free(h); S.next++;
    }
    if (!S.held) S.hold_at = 0;
}
static double hold_s = 0.09;
static void rtp_late(void) {
    /* 40 ms for a packet that is only late; once one was asked for again, a round trip more (it beats waiting for a key frame) */
    if (!S.held || now_s() - S.hold_at < (S.nacked_any ? hold_s : 0.04)) return;
    /* the missing ones are lost: skip to the first held */
    for (int k = 1; k < HOLDN; k++) {
        uint16_t sq = (uint16_t)(S.next + k); rtp_pkt *h = S.hold[sq & (HOLDN - 1)];
        if (h && (uint16_t)((h->d[2] << 8) | h->d[3]) == sq) {
            if (getenv("XS_TRACE")) fprintf(stderr, "late: next %u skip %d held %d\n", S.next, k, S.held);
            S.lost += k; S.au_bad = 1; S.need_key = 1; key_frame("packets lost");
            S.next = sq; S.hold_at = 0;
            rtp_pkt one = *h; S.hold[sq & (HOLDN - 1)] = NULL; free(h); S.held--;
            S.have_seq = 1; S.next = sq; rtp_in(&one); S.pkts--; S.bytes -= one.len;
            return;
        }
    }
}
static void drain(void) {
    char c[64]; while (read(S.wake[0], c, sizeof c) > 0) { }
    for (;;) {
        rtp_pkt k;
        pthread_mutex_lock(&S.mu);
        if (S.qh == S.qt) { pthread_mutex_unlock(&S.mu); break; }
        k.len = S.q[S.qh].len; memcpy(k.d, S.q[S.qh].d, k.len); S.qh = (S.qh + 1) % RQ;
        pthread_mutex_unlock(&S.mu);
        rtp_in(&k);
    }
    rtp_late();
}

/* ---- the stream ---- */
static void stream_end(const char *why) {
    if (!S.on) return;
    S.on = 0;
    if (S.pc > 0) { rtcClosePeerConnection(S.pc); rtcDeletePeerConnection(S.pc); }
    if (S.dec_ok && S.d.close) S.d.close(&S.d);
    if (S.v_open) vf_close(&S.v);
    for (int i = 0; i < HOLDN; i++) if (S.hold[i]) { free(S.hold[i]); S.hold[i] = NULL; }
    free(S.q); free(S.au);
    close(S.wake[0]); close(S.wake[1]);
    pthread_mutex_lock(&ev_mu); ev("{\"ev\":\"ended\",\"why\":\"%s\"}", why); pthread_mutex_unlock(&ev_mu);
}
static int stream_start(const char *line) {
    memset(&S, 0, sizeof S);
    pthread_mutex_init(&S.mu, NULL);
    S.nv12 = strstr(line, "nv12") != NULL;
    { const char *k = strstr(line, "kbps="); if (k) S.remb_kbps = (uint32_t)atoi(k + 5); }
    S.q = calloc(RQ, sizeof *S.q); S.au_cap = 1 << 20; S.au = malloc(S.au_cap);
    if (!S.q || !S.au || pipe2(S.wake, O_NONBLOCK | O_CLOEXEC) < 0) { ev_error("out of memory"); return -1; }
    S.t0 = now_s(); S.stat_at = S.t0; S.on = 1;
    /* the decoder: hardware, GPU copy (the car); else libavcodec (a bench) */
    if (hw_session(&S.d, 1) == 0) { S.dec_ok = 1; S.dec_hw = 1; }
    else {
        char e1[256]; snprintf(e1, sizeof e1, "%s", S.d.err);
        if (S.d.close) S.d.close(&S.d);
        memset(&S.d, 0, sizeof S.d);
        if (sw_open(&S.d) == 0) S.dec_ok = 1;
        else { char j[600], t[600]; snprintf(t, sizeof t, "no decoder: hardware: %s; software: %s", e1, S.d.err); jstr(j, sizeof j, t); ev("{\"ev\":\"error\",\"text\":\"%s\"}", j); }
        if (S.dec_ok) { char j[600]; jstr(j, sizeof j, e1); ev("{\"ev\":\"decoder\",\"dec\":\"software\",\"ok\":true,\"note\":\"no hardware decoder: %s\"}", j); }
    }
    rtcInitLogger(verbose ? RTC_LOG_INFO : RTC_LOG_WARNING, NULL);
    rtcConfiguration cfg; memset(&cfg, 0, sizeof cfg);
    cfg.disableAutoNegotiation = true;            /* one offer, made once everything is added */
    /* stun=IP:port (the Arcade looks the name up, at the car's internet lease's DNS: the car's own lookup fails for apps):
     * our address as the internet sees it, as Xbox's web player finds it (Google's STUN servers) */
    static char stun[96]; static const char *ice[1];
    const char *su = strstr(line, "stun=");
    if (su) {
        size_t k = strcspn(su + 5, " \r\n"); if (k > 60) k = 60;
        snprintf(stun, sizeof stun, "stun:%.*s", (int)k, su + 5); ice[0] = stun; cfg.iceServers = ice; cfg.iceServersCount = 1;
    }
    S.pc = rtcCreatePeerConnection(&cfg);
    if (S.pc < 0) { ev_error("could not make the connection"); stream_end("no connection"); return -1; }
    rtcSetStateChangeCallback(S.pc, on_state);
    rtcSetGatheringStateChangeCallback(S.pc, on_gathering);
    /* as Xbox's web player offers: audio both ways (opus), video to here (H.264: Main, then Constrained Baseline) */
    S.ta = rtcAddTrack(S.pc, "m=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=mid:0\r\na=sendrecv\r\na=rtpmap:111 opus/48000/2\r\na=rtcp-fb:111 transport-cc\r\na=fmtp:111 minptime=10;useinbandfec=1;stereo=1\r\n");
    S.tv = rtcAddTrack(S.pc, "m=video 9 UDP/TLS/RTP/SAVPF 102 104\r\na=mid:1\r\na=recvonly\r\n"
        "a=rtpmap:102 H264/90000\r\na=rtcp-fb:102 nack\r\na=rtcp-fb:102 nack pli\r\na=rtcp-fb:102 ccm fir\r\na=rtcp-fb:102 goog-remb\r\na=fmtp:102 level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=4d001f\r\n"
        "a=rtpmap:104 H264/90000\r\na=rtcp-fb:104 nack\r\na=rtcp-fb:104 nack pli\r\na=rtcp-fb:104 ccm fir\r\na=rtcp-fb:104 goog-remb\r\na=fmtp:104 level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=42e01f\r\n");
    if (S.ta < 0 || S.tv < 0) { ev_error("could not add the tracks"); stream_end("no tracks"); return -1; }
    rtcSetMessageCallback(S.tv, on_track_msg);    /* when the answer names the SSRC the packets reach the track too: they were taken already */
    { const char *e = getenv("XS_HOLD_MS"); if (e && atoi(e) > 0) hold_s = atoi(e) / 1000.0; }
    rtcSetUserPointer(S.pc, NULL);
    rtcSetMediaInterceptorCallback(S.pc, on_media);
    for (int i = 0; i < 4; i++) {
        rtcDataChannelInit di; memset(&di, 0, sizeof di); di.protocol = DC_PROTO[i];
        S.dc[i] = rtcCreateDataChannelEx(S.pc, DC_NAMES[i], &di);
        rtcSetUserPointer(S.dc[i], (void *)(intptr_t)i);
        rtcSetOpenCallback(S.dc[i], on_dc_open);
        rtcSetMessageCallback(S.dc[i], on_dc_msg);
    }
    rtcSetUserPointer(S.pc, NULL);
    if (rtcSetLocalDescription(S.pc, "offer") < 0) { ev_error("could not make the offer"); stream_end("no offer"); return -1; }
    static char sdp[32768];
    if (rtcGetLocalDescription(S.pc, sdp, sizeof sdp) < 0) { ev_error("no offer"); stream_end("no offer"); return -1; }
    static char j[40000]; jstr(j, sizeof j, sdp);
    pthread_mutex_lock(&ev_mu); ev("{\"ev\":\"offer\",\"sdp\":\"%s\"}", j); pthread_mutex_unlock(&ev_mu);
    return 0;
}
/* one command while streaming (the line, without its newline) */
static void stream_cmd(char *l) {
    static uint8_t b[65536];
    if (!strncmp(l, "answer ", 7)) {
        int n = b64dec(l + 7, b, sizeof b - 1); b[n] = 0;
        /* the video's payload types, as the answer keeps them */
        const char *mv = strstr((const char *)b, "m=video ");
        if (mv) {
            int k = 0; const char *q = strstr(mv, "SAVPF"); if (q) q += 5;
            while (q && *q == ' ' && k < 8) { int v = atoi(q + 1); if (v <= 0) break; vpt[k++] = v; q = strchr(q + 1, ' '); const char *e = strchr(mv, '\n'); if (q && e && q > e) break; }
            if (k) nvpt = k;
        }
        if (rtcSetRemoteDescription(S.pc, (const char *)b, "answer") < 0) ev_error("the answer was refused");
    } else if (!strncmp(l, "cand ", 5)) {
        char *sp = strchr(l + 5, ' ');
        int n = b64dec(l + 5, b, sizeof b - 1); b[n] = 0;
        const char *c = (const char *)b; if (!strncmp(c, "a=", 2)) c += 2;
        if (strstr(c, "end-of-candidates")) return;
        if (rtcAddRemoteCandidate(S.pc, c, sp ? sp + 1 : "0") < 0) { char j[400]; jstr(j, sizeof j, c); ev("{\"ev\":\"error\",\"text\":\"a candidate was refused: %s\"}", j); }
    } else if (!strncmp(l, "pad ", 4)) pad_cmd(l + 4);
    else if (!strncmp(l, "key", 3)) key_frame("asked");
    else if (!strncmp(l, "stop", 4)) stream_end("stopped");
}
static void stream_tick(void) {
    double t = now_s();
    if (S.key_every && t - S.key_every >= 5) { S.key_every = t; S.key_at = 0; key_frame(NULL); }
    else if (S.need_key && t - S.key_at >= 0.3) key_frame("still no key frame");   /* the last request may have been lost too */
    if (t - S.rr_at >= 1) { S.rr_at = t; rtcp_rr(); rtcp_remb(); }
    if (S.mqn && ms_now() - mq[0][3] > 100) meta_send();
    if (S.pad_set && (S.pad_b || S.pad_ax[0] || S.pad_ax[1] || S.pad_ax[2] || S.pad_ax[3] || S.pad_tr[0] || S.pad_tr[1]) && t - S.pad_at >= 0.1) pad_send();    /* a slow stream's reports don't wait for 6 frames */
    if (t - S.stat_at >= 2) {
        double s = t - S.stat_at;
        pthread_mutex_lock(&ev_mu);
        ev("{\"ev\":\"stats\",\"any\":%ld,\"pkts\":%ld,\"kbps\":%.0f,\"lost\":%ld,\"aus\":%ld,\"frames\":%ld,\"fps\":%.1f,\"dropped\":%ld,\"ms\":%.2f,\"qdrop\":%d,\"cpu\":%.0f,\"w\":%d,\"h\":%d,\"nacks\":%ld,\"resent\":%ld,\"reports\":%ld,\"pads\":%ld}",
            v_any, S.pkts, S.bytes * 8 / s / 1000, S.lost, S.aus, S.frames, S.frames / s, S.dropped, S.frames ? S.dec_ms / S.frames : 0, S.qdrop, 0.0, S.w, S.h, S.nacks, S.rtx, S.reports, S.pads);
        pthread_mutex_unlock(&ev_mu);
        S.lost_all += S.lost; S.pkts = S.bytes = S.lost = S.aus = S.frames = S.dropped = S.nacks = S.rtx = S.reports = S.pads = 0; S.dec_ms = 0; S.stat_at = t;
    }
}
/* the stream's loop: commands from the client, packets from the network, until it ends or the client goes */
static void run_stream(const char *line) {
    if (stream_start(line) < 0) return;
    char buf[70000]; size_t n = 0;
    while (S.on && !quit_all) {
        struct pollfd p[2] = { { cfd, POLLIN, 0 }, { S.wake[0], POLLIN, 0 } };
        int r = poll(p, 2, 20);
        if (r > 0 && cfd >= 0 && (p[0].revents & (POLLIN | POLLHUP))) {
            ssize_t k = read(cfd, buf + n, sizeof buf - 1 - n);
            if (k <= 0) { stream_end("the app went"); break; }
            n += (size_t)k; buf[n] = 0;
            char *nl;
            while ((nl = memchr(buf, '\n', n))) {
                *nl = 0; stream_cmd(buf);
                size_t used = (size_t)(nl - buf) + 1; memmove(buf, nl + 1, n - used); n -= used; buf[n] = 0;
                if (!S.on) break;
            }
            if (n >= sizeof buf - 1) n = 0;
        }
        if (S.on) { drain(); stream_tick(); }
    }
    if (S.on) stream_end(quit_all ? "the helper stopping" : "ended");
}
