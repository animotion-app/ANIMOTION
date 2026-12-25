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
 *                   pad <buttons> <lx> <ly> <rx> <ry> <lt> <rt>   (0.2.2: the controller)
 *                   audio off|opus|pcm   pic W H SX SY SW SH [ms=N] | pic off   (0.2.3: the sound; the cluster's copy)
 *                   (0.2.9: res=720|1080|1440 on the stream line: the picture's size asked of the console)
 *                   sharp N (0.2.11: 0-100, the chip's detail enhancement, else the CPU's; sharp=N on the stream line too)
 *                   abr 0|1 (0.2.11: the rate asked for lowered on losses; on unless abr=0 on the stream line) -> {"ev":"abr","kbps","cap",...}
 *                   res N [kbps=K]   (0.2.10: a new size asked during the game, and its bitrate) -> {"ev":"res","h","kbps"}
 *                   wide N   (0.2.4: the picture N% as wide, 100-200; also wide=N on the stream line)
 *                   pic ... fmt=yuv   (0.2.5: the cluster's copy as a 4:2:0 atlas, header word 5 = 1)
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
    /* 0.2.3: the game's sound (audio off|opus|pcm) and a small copy of the picture for the cluster (pic) */
    int amode; rtp_pkt *aq; int aqh, aqt, a_have; uint16_t a_next; long a_pkts, a_lost, a_out;
    int pic_w, pic_h, pic_sx, pic_sy, pic_sw, pic_sh, pic_ms, pic_yuv; double pic_at; long pics;
    int wide, sw;                                 /* 0.2.4: the picture widened (percent; 0 or 100 none), the decoder's width */
    int crop_on, cx, cy, cw, ch, crop_n, crop_pend, crop_sw, crop_sh, pcx, pcy, pcw, pch;   /* 0.3.1: black bars cut off (mirplay.c) */
    int bars, fill, aspect, ex, ey, ew, eh;       /* 0.3.2: bars looked for; fill 0 fit, 1 zoom, 2 stretch; the screen's shape (w/h x1000); the rect shown */
    int sh;                                       /* 0.2.8: the decoder's height (a 1080p Stretch is squashed: fewer rows) */
    double loop_max; const char *loop_what; int qdrop_was;   /* 0.2.8: the loop's slowest step since the last stats, and what it was */
    int res_h, res_sent;                          /* 0.2.9: the picture height asked of the console (720/1080/1440; 0: 720), sent again at the first picture */
    /* 0.2.11: sharpening (0-100: the chip's detail enhancement, else the CPU's); each part of a picture timed (the
     * longest of each since the last stats, ms); frames out of date not drawn; the rate asked for lowered on losses */
    int sharp, sharp_said; double sh_sum; int sh_n;   /* 0.2.12: its cost over 60 frames: off if too slow */
    double p_dec, p_sync, p_vpp, p_show, p_pic, p_snd, rx_last, rx_gap; int burst, burst_max, skip_run; long skipped;
    int abr_on, clean; uint32_t abr; long p1, l1; int qdrop1;
} S;
static void on_video(int id, const char *m, int size, void *u);
static const char *DC_NAMES[4] = { "chat", "control", "input", "message" };
static const char *DC_PROTO[4] = { "chatV1", "controlV1", "1.0", "messageV1" };
static pthread_mutex_t ev_mu = PTHREAD_MUTEX_INITIALIZER;
/* 0.2.7: the phones' direct links in a stream (peer.c) */
static void peers_cmd(const char *l); static void peers_tick(void); static void peers_close(void); static char peers_stun[80];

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
/* 0.2.9: the picture's size asked of the console, as the xbox.com client does when a resolution is chosen (control:
 * VideoPreference and userRequestedResolutionUpdate; the message channel's dimensionschanged). Without them Xbox picks
 * the size itself: an Ultimate account as a Windows browser got 2560x1440 (the owner's log, Dec 17 15:18), which the
 * car shrank in software at about 30 frames a second */
static void res_send(int dims) {
    int h = S.res_h ? S.res_h : 720, w = h * 16 / 9; char b[400];
    snprintf(b, sizeof b, "{\"message\":\"VideoPreference\",\"type\":\"VideoPreference\",\"resolution\":{\"width\":%d,\"height\":%d},\"dimensions\":{\"width\":%d,\"height\":%d},\"maxFPS\":60}", w, h, w, h);
    dc_send(1, b);
    snprintf(b, sizeof b, "{\"message\":\"userRequestedResolutionUpdate\",\"resolutionAlias\":\"%d\"}", h);
    dc_send(1, b);
    if (dims) {
        snprintf(b, sizeof b, "{\"horizontal\":%d,\"vertical\":%d,\"preferredWidth\":%d,\"preferredHeight\":%d,\"safeAreaLeft\":0,\"safeAreaTop\":0,\"safeAreaRight\":%d,\"safeAreaBottom\":%d,\"supportsCustomResolution\":true}", w, h, w, h, w, h);
        msg_send("/streaming/characteristics/dimensionschanged", b);
    }
}
/* 0.2.10: res N [kbps=K]: a new size asked during the game (the Arcade's Quality button), and its bitrate */
static void res_cmd(const char *a) {
    int v = atoi(a); S.res_h = v >= 1440 ? 1440 : v >= 1080 ? 1080 : 720; S.res_sent = 1;
    const char *k = strstr(a, "kbps="); if (k) S.remb_kbps = (uint32_t)atoi(k + 5);
    S.abr = 0; S.clean = 0;                       /* (0.2.11: the rate from the new one again)*/
    res_send(1); S.need_key = 1;
    pthread_mutex_lock(&ev_mu); ev("{\"ev\":\"res\",\"h\":%d,\"kbps\":%u}", S.res_h, S.remb_kbps); pthread_mutex_unlock(&ev_mu);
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
    uint32_t want = S.remb_kbps ? S.remb_kbps : 10000;
    if (S.abr_on && S.abr && S.abr < want) want = S.abr;              /* 0.2.11: lowered while packets are lost */
    uint64_t br = (uint64_t)want * 1000; int e = 0;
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
static int vpt[8] = { 102, 104 }, nvpt = 2, apt = 111;
#define AQ 256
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
    else if (pt == apt && S.amode && S.aq) {          /* 0.2.3: the sound, to the stream's own thread */
        pthread_mutex_lock(&S.mu);
        int nt = (S.aqt + 1) % AQ, was = S.aqh == S.aqt && S.qh == S.qt;
        if (nt != S.aqh) { S.aq[S.aqt].len = (uint16_t)size; memcpy(S.aq[S.aqt].d, m, (size_t)size); S.aqt = nt; }
        pthread_mutex_unlock(&S.mu);
        if (was) { char c = 1; if (write(S.wake[1], &c, 1) < 0) { /* awake */ } }
    }
    return NULL;
}
static long drop_every = -1, drop_n;               /* XS_DROP=n: every n-th video packet lost (the bench's test) */
static void on_video(int id, const char *m, int size, void *u) {
    if (size < 12 || size > 1600) return;
    if (drop_every < 0) { const char *e = getenv("XS_DROP"); drop_every = e ? atol(e) : 0; }
    if (drop_every > 0 && ++drop_n % drop_every == 0) return;
    pthread_mutex_lock(&S.mu);
    { double t = now_s(); if (S.rx_last && t - S.rx_last > S.rx_gap) S.rx_gap = t - S.rx_last; S.rx_last = t; }   /* 0.2.11: the longest wait for a packet */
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
            res_send(1);                              /* 0.2.9: the size asked (was dimensionschanged at 1280x720 alone) */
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
/* ---- 0.2.3: a small copy of the picture for the cluster ----
 * "pic W H SX SY SW SH [ms=N]": the rectangle SX,SY,SW,SH of each frame, averaged down to W x H RGBA (BT.601, the
 * decoder's limited range), at most every N ms, into <frame file>-pic: a 32-byte header (u32 'XPIC', 1, w, h, seq: odd
 * while it is being written) and the pixels. The Arcade sends it to the cluster as a picture (the cluster's display
 * has no video buffer to spare), a sharper one than the app could make in JavaScript. "pic off" stops it. */
static int pic_fd = -1; static uint8_t *pic_px; static size_t pic_cap; static uint32_t pic_seq;
static int *pic_x0, *pic_x1; static int pic_xw;
static void pic_cmd(const char *a) {
    if (!strncmp(a, "off", 3)) { S.pic_w = 0; return; }
    long v[6] = { 0 }; int n = 0; const char *q = a;
    while (n < 6 && *q) { while (*q == ' ') q++; if (*q < '0' || *q > '9') break; long x = 0; while (*q >= '0' && *q <= '9' && x < 100000) x = x * 10 + (*q++ - '0'); v[n++] = x; }
    if (n < 6 || v[0] < 16 || v[1] < 16 || v[0] > 1920 || v[1] > 1080 || v[4] < 16 || v[5] < 16) { ev_error("pic: W H SX SY SW SH"); return; }
    const char *m = strstr(a, "ms="); S.pic_ms = m ? atoi(m + 3) : 50;
    S.pic_yuv = strstr(a, "fmt=yuv") != NULL;        /* 0.2.5: 1.5 bytes a pixel in place of 4 (the cluster's link) */
    S.pic_w = (int)v[0] & ~1; S.pic_h = (int)v[1] & ~1; S.pic_sx = (int)v[2]; S.pic_sy = (int)v[3]; S.pic_sw = (int)v[4]; S.pic_sh = (int)v[5]; S.pic_at = 0;
}
static inline uint8_t clamp8(int x) { return x < 0 ? 0 : x > 255 ? 255 : (uint8_t)x; }
static void pic_make(vfile *v) {
    double t = now_s();
    if (t - S.pic_at < S.pic_ms / 1000.0 || !v->buf) return;
    S.pic_at = t;
    int W = S.pic_w, H = S.pic_h, vw = v->w, vh = v->h;
    int sx = S.pic_sx, sy = S.pic_sy, sw = S.pic_sw, sh = S.pic_sh;
    if (sx + sw > vw) sw = vw - sx;
    if (sy + sh > vh) sh = vh - sy;
    if (sw < W || sh < H || sx < 0 || sy < 0) { sx = 0; sy = 0; sw = vw; sh = vh; }
    size_t need = S.pic_yuv ? (size_t)W * H * 3 / 2 : (size_t)W * H * 4;
    if (pic_fd < 0) {
        char path[160]; snprintf(path, sizeof path, "%s-pic", frames_path);
        pic_fd = open(path, O_RDWR | O_CREAT | O_CLOEXEC | O_NOFOLLOW, 0644);
        if (pic_fd < 0) { S.pic_w = 0; pthread_mutex_lock(&ev_mu); ev_error("pic: the file"); pthread_mutex_unlock(&ev_mu); return; }
        if (fchmod(pic_fd, 0644) < 0) { /* (as made) */ }
    }
    if (pic_cap < need) { free(pic_px); pic_px = malloc(need); pic_cap = pic_px ? need : 0; if (!pic_px) return; if (ftruncate(pic_fd, (off_t)(32 + need)) < 0) return; }
    if (pic_xw != W || !pic_x0) { free(pic_x0); free(pic_x1); pic_x0 = malloc(sizeof(int) * W); pic_x1 = malloc(sizeof(int) * W); pic_xw = W; }
    for (int x = 0; x < W; x++) { pic_x0[x] = sx + (int)((long)x * sw / W); pic_x1[x] = sx + (int)((long)(x + 1) * sw / W); if (pic_x1[x] <= pic_x0[x]) pic_x1[x] = pic_x0[x] + 1; }
    const uint8_t *Y = v->buf, *C = v->buf + (size_t)vw * vh;
    const uint8_t *U = C, *V = C + (size_t)(vw / 2) * (vh / 2);
    uint8_t *o = pic_px;
    if (S.pic_yuv) {
        /* the video layer's atlas, as an r8 picture: Y (W x H), then U and V side by side (W/2 each) in H/2 rows */
        for (int y = 0; y < H; y++) {
            int y0 = sy + (int)((long)y * sh / H), y1 = sy + (int)((long)(y + 1) * sh / H); if (y1 <= y0) y1 = y0 + 1;
            for (int x = 0; x < W; x++) {
                int acc = 0, k = 0;
                for (int yy = y0; yy < y1; yy++) { const uint8_t *r = Y + (size_t)yy * vw; for (int xx = pic_x0[x]; xx < pic_x1[x]; xx++) { acc += r[xx]; k++; } }
                *o++ = (uint8_t)(acc / k);
            }
        }
        for (int y = 0; y < H / 2; y++) {
            int cy = ((sy + (int)((long)(2 * y + 1) * sh / H)) >> 1);
            for (int x = 0; x < W / 2; x++) {
                int cx = ((pic_x0[2 * x] + pic_x1[2 * x + 1]) / 2) >> 1, u, w;
                if (v->nv12) { const uint8_t *c = C + (size_t)cy * vw + cx * 2; u = c[0]; w = c[1]; }
                else { u = U[(size_t)cy * (vw / 2) + cx]; w = V[(size_t)cy * (vw / 2) + cx]; }
                o[x] = (uint8_t)u; o[W / 2 + x] = (uint8_t)w;
            }
            o += W;
        }
    } else
    for (int y = 0; y < H; y++) {
        int y0 = sy + (int)((long)y * sh / H), y1 = sy + (int)((long)(y + 1) * sh / H); if (y1 <= y0) y1 = y0 + 1;
        int cy = ((y0 + y1) / 2) >> 1;
        for (int x = 0; x < W; x++, o += 4) {
            int x0 = pic_x0[x], x1 = pic_x1[x], acc = 0, k = 0;
            for (int yy = y0; yy < y1; yy++) { const uint8_t *r = Y + (size_t)yy * vw; for (int xx = x0; xx < x1; xx++) { acc += r[xx]; k++; } }
            int cx = ((x0 + x1) / 2) >> 1, u, w;
            if (v->nv12) { const uint8_t *c = C + (size_t)cy * vw + cx * 2; u = c[0]; w = c[1]; }
            else { u = U[(size_t)cy * (vw / 2) + cx]; w = V[(size_t)cy * (vw / 2) + cx]; }
            int c = 298 * (acc / k - 16), d = u - 128, e = w - 128;
            o[0] = clamp8((c + 409 * e + 128) >> 8); o[1] = clamp8((c - 100 * d - 208 * e + 128) >> 8); o[2] = clamp8((c + 516 * d + 128) >> 8); o[3] = 255;
        }
    }
    uint32_t hd[8] = { 0x43495058, 1, (uint32_t)W, (uint32_t)H, ++pic_seq | 1, (uint32_t)(S.pic_yuv ? 1 : 0), 0, 0 };
    pic_seq = hd[4];
    if (pwrite(pic_fd, hd, 32, 0) != 32) return;                       /* odd: being written */
    if (pwrite(pic_fd, pic_px, need, 32) != (ssize_t)need) return;
    pic_seq++; if (pwrite(pic_fd, &pic_seq, 4, 16) != 4) return;        /* even: done */
    S.pics++;
}

/* ---- 0.2.3: the game's sound ----
 * "audio opus": the console's Opus packets as they come (in order, late ones dropped), five at a time (0.1 s) in an
 * {"ev":"aud","o":[base64,...],"q":seq} event, for a phone that decodes Opus itself (WebCodecs). "audio pcm": decoded
 * here (the car's libopus.so.0, opened when first asked), left and right mixed, 24000 a second, mu-law (as Retro's
 * sound: apps/animotion_arcade/retro_sound.js), 0.1 s an event {"ev":"aud","m":base64,"n":2400,"r":24000}; a lost
 * packet is filled in by the decoder. "audio off": none (the default). */
typedef struct OpusDecoder OpusDecoder;
static void *opus_h; static OpusDecoder *opus_d;
static OpusDecoder *(*o_create)(int32_t, int, int *); static int (*o_decode)(OpusDecoder *, const unsigned char *, int32_t, int16_t *, int, int);
static void (*o_destroy)(OpusDecoder *);
static char opus_note[200];
static int opus_open(void) {
    if (opus_d) return 0;
    if (!opus_h) {
        static const char *const names[] = { "libopus.so.0", "libopus.so", NULL };
        char f[64]; opus_h = lib(names, f, sizeof f);
        if (!opus_h) { snprintf(opus_note, sizeof opus_note, "no libopus.so.0"); return -1; }
        *(void **)&o_create = dlsym(opus_h, "opus_decoder_create"); *(void **)&o_decode = dlsym(opus_h, "opus_decode"); *(void **)&o_destroy = dlsym(opus_h, "opus_decoder_destroy");
        if (!o_create || !o_decode || !o_destroy) { snprintf(opus_note, sizeof opus_note, "libopus.so.0 has no decoder"); return -1; }
    }
    int err = 0; opus_d = o_create(48000, 2, &err);
    if (!opus_d) { snprintf(opus_note, sizeof opus_note, "opus_decoder_create: %d", err); return -1; }
    return 0;
}
static const char B64[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
static size_t b64enc(const uint8_t *s, size_t n, char *o) {
    size_t k = 0;
    for (size_t i = 0; i < n; i += 3) {
        uint32_t v = (uint32_t)s[i] << 16 | (i + 1 < n ? (uint32_t)s[i + 1] << 8 : 0) | (i + 2 < n ? s[i + 2] : 0);
        o[k++] = B64[v >> 18 & 63]; o[k++] = B64[v >> 12 & 63]; o[k++] = i + 1 < n ? B64[v >> 6 & 63] : '='; o[k++] = i + 2 < n ? B64[v & 63] : '=';
    }
    o[k] = 0; return k;
}
static char a_js[16384]; static size_t a_jn; static int a_np; static uint16_t a_q0;
static uint8_t a_mu[2400]; static int a_mn;
static int16_t a_pcm[5760 * 2];
static uint8_t mulaw(int v) {                     /* -32768..32767 -> a byte (as retro_sound.js encode) */
    static float tab_init; static uint8_t T[4096];
    if (!tab_init) { for (int i = 0; i < 4096; i++) { double x = i / 4095.0, q = log1p(255 * x) / log(256.0); T[i] = (uint8_t)(int)lround(q * 127); } tab_init = 1; }
    int a = v < 0 ? -v : v; if (a > 32767) a = 32767;
    int q = T[a >> 3];
    return (uint8_t)(v < 0 ? (uint8_t)(-q) : (uint8_t)q);
}
static void a_flush(void) {
    if (S.amode == 1 && a_np) {
        a_js[a_jn] = 0;
        pthread_mutex_lock(&ev_mu); ev("{\"ev\":\"aud\",\"o\":[%s],\"q\":%u}", a_js, a_q0); pthread_mutex_unlock(&ev_mu);
        a_jn = 0; a_np = 0; S.a_out++;
    }
    if (S.amode == 2 && a_mn) {
        static char b[3300]; b64enc(a_mu, (size_t)a_mn, b);
        pthread_mutex_lock(&ev_mu); ev("{\"ev\":\"aud\",\"m\":\"%s\",\"n\":%d,\"r\":24000}", b, a_mn); pthread_mutex_unlock(&ev_mu);
        a_mn = 0; S.a_out++;
    }
}
static void a_pcm_out(int frames) {             /* 48 kHz stereo -> 24 kHz mono mu-law */
    for (int i = 0; i + 1 < frames; i += 2) {
        int s = (a_pcm[2 * i] + a_pcm[2 * i + 1] + a_pcm[2 * i + 2] + a_pcm[2 * i + 3]) / 4;
        a_mu[a_mn++] = mulaw(s);
        if (a_mn >= (int)sizeof a_mu) a_flush();
    }
}
static void audio_cmd(const char *a) {
    int m = !strncmp(a, "opus", 4) ? 1 : !strncmp(a, "pcm", 3) ? 2 : 0;
    if (m == 2 && opus_open() < 0) {
        char j[300]; jstr(j, sizeof j, opus_note);
        ev("{\"ev\":\"error\",\"text\":\"sound: %s\"}", j); m = 0;
    }
    if (m != S.amode) { a_flush(); a_jn = 0; a_np = 0; a_mn = 0; S.a_have = 0; }
    S.amode = m;
    ev("{\"ev\":\"audio\",\"mode\":\"%s\"}", m == 1 ? "opus" : m == 2 ? "pcm" : "off");
}
static void audio_pkt(const rtp_pkt *k) {
    const uint8_t *d = k->d; int n = k->len;
    if (n < 13) return;
    int cc = d[0] & 0x0f, h = 12 + 4 * cc;
    if ((d[0] & 0x10) && n >= h + 4) h += 4 + ((d[h + 2] << 8) | d[h + 3]) * 4;
    if (d[0] & 0x20) n -= d[n - 1];
    if (n <= h) return;
    uint16_t sq = (uint16_t)((d[2] << 8) | d[3]);
    int miss = 0;
    if (S.a_have) {
        int16_t df = (int16_t)(sq - S.a_next);
        if (df < 0) return;                       /* late or twice */
        miss = df;
    }
    S.a_have = 1; S.a_next = (uint16_t)(sq + 1); S.a_pkts++; S.a_lost += miss;
    const uint8_t *p = d + h; int pn = n - h;
    if (S.amode == 1) {
        if (!a_np) a_q0 = sq;
        if (a_jn + 4 + (size_t)pn * 4 / 3 + 8 >= sizeof a_js) a_flush();
        if (a_np) a_js[a_jn++] = ',';
        a_js[a_jn++] = '"'; a_jn += b64enc(p, (size_t)pn, a_js + a_jn); a_js[a_jn++] = '"';
        if (++a_np >= 5) a_flush();
    } else if (S.amode == 2 && opus_d) {
        for (int i = 0; i < miss && i < 3; i++) { int f = o_decode(opus_d, NULL, 0, a_pcm, 960, 0); if (f > 0) a_pcm_out(f); }
        int f = o_decode(opus_d, p, pn, a_pcm, 5760, 0);
        if (f > 0) a_pcm_out(f);
    }
}

/* ---- 0.2.4: the picture widened ("wide N", 100-200%) ----
 * The car's screen is far wider than the game's 16:9 (1836x640 of it is the app's: 2.87:1). The renderer keeps a
 * video's shape, so to fill the screen with all of the game the frames themselves are made wider: each row stretched
 * (linear), the height as it is, at most 2048 wide; the renderer then fits that. The owner sets how much (the Arcade's
 * Picture: Stretch, or its Adjust screen). The cluster's copy is made from the picture before it is widened. */
static vfile tmpv; static int tmp_w, tmp_h, tmp_nv;
static int *wx_i; static uint16_t *wx_f; static int wx_for, wx_to;
static int wide_of(int w) {
    if (S.wide <= 100) return w & ~1;
    int o = (int)((long)w * S.wide / 100) & ~3;
    return o > 2048 ? 2048 : o;
}
static void wx_make(int sw, int W) {                /* where each of W outputs takes its two inputs from, of sw */
    if (wx_for == sw && wx_to == W) return;
    free(wx_i); free(wx_f); wx_i = malloc(sizeof(int) * W); wx_f = malloc(sizeof(uint16_t) * W);
    for (int x = 0; x < W; x++) {
        long p = W > 1 ? (long)x * (sw - 1) * 65536L / (W - 1) : 0;
        int i = (int)(p >> 16); if (i >= sw - 1) { i = sw - 2 < 0 ? 0 : sw - 2; p = (long)i * 65536L + 65535; }
        wx_i[x] = i; wx_f[x] = (uint16_t)(p & 0xffff);
    }
    wx_for = sw; wx_to = W;
}
static void row_wide(const uint8_t *s, uint8_t *o, int W, int step) {   /* step 1: a plane's row; 2: NV12's U or V */
    for (int x = 0; x < W; x++) { int i = wx_i[x] * step; unsigned f = wx_f[x]; o[x * step] = (uint8_t)((s[i] * (65536 - f) + s[i + step] * f) >> 16); }
}
static void widen(const vfile *a, vfile *b) {
    int sw = a->w, h = a->h, W = b->w;
    wx_make(sw, W);
    for (int y = 0; y < h; y++) row_wide(a->buf + (size_t)y * sw, b->buf + (size_t)y * W, W, 1);
    const uint8_t *sc = a->buf + (size_t)sw * h; uint8_t *oc = b->buf + (size_t)W * h;
    wx_make(sw / 2, W / 2);
    if (a->nv12) {
        for (int y = 0; y < h / 2; y++) { const uint8_t *r = sc + (size_t)y * sw; uint8_t *q = oc + (size_t)y * W; row_wide(r, q, W / 2, 2); row_wide(r + 1, q + 1, W / 2, 2); }
    } else {
        for (int pl = 0; pl < 2; pl++) {
            const uint8_t *P = sc + (size_t)pl * (sw / 2) * (h / 2); uint8_t *Q = oc + (size_t)pl * (W / 2) * (h / 2);
            for (int y = 0; y < h / 2; y++) row_wide(P + (size_t)y * (sw / 2), Q + (size_t)y * (W / 2), W / 2, 1);
        }
    }
}
/* 0.2.8: a tall picture (1080p) is made wide by fewer rows instead (each row from two, linear): the same shape as
 * widening it, fewer pixels to write (1920x671 in place of 3090x1080, which the renderer couldn't take anyway), and
 * no less sharp on the car (the app's part of the screen is 640 rows). Used while the rows stay at 640 or more. */
static int *sq_i; static uint16_t *sq_f; static int sq_for, sq_to;
static void sq_make(int sh, int H) {
    if (sq_for == sh && sq_to == H) return;
    free(sq_i); free(sq_f); sq_i = malloc(sizeof(int) * H); sq_f = malloc(sizeof(uint16_t) * H);
    for (int y = 0; y < H; y++) {
        long p = H > 1 ? (long)y * (sh - 1) * 65536L / (H - 1) : 0;
        int i = (int)(p >> 16); if (i >= sh - 1) { i = sh - 2 < 0 ? 0 : sh - 2; p = (long)i * 65536L + 65535; }
        sq_i[y] = i; sq_f[y] = (uint16_t)(p & 0xffff);
    }
    sq_for = sh; sq_to = H;
}
static void row_mix(const uint8_t *a, const uint8_t *b, uint8_t *o, int n, unsigned f) {
    unsigned g = f >> 8, h = 256 - g;                  /* 8-bit weights: the loop vectorizes */
    for (int x = 0; x < n; x++) o[x] = (uint8_t)((a[x] * h + b[x] * g) >> 8);
}
static void squash(const vfile *a, vfile *b) {
    int w = a->w, sh = a->h, H = b->h;
    sq_make(sh, H);
    for (int y = 0; y < H; y++) { const uint8_t *r = a->buf + (size_t)sq_i[y] * w; row_mix(r, r + w, b->buf + (size_t)y * w, w, sq_f[y]); }
    const uint8_t *sc = a->buf + (size_t)w * sh; uint8_t *oc = b->buf + (size_t)w * H;
    sq_make(sh / 2, H / 2);
    if (a->nv12) {
        for (int y = 0; y < H / 2; y++) { const uint8_t *r = sc + (size_t)sq_i[y] * w; row_mix(r, r + w, oc + (size_t)y * w, w, sq_f[y]); }
    } else {
        for (int pl = 0; pl < 2; pl++) {
            const uint8_t *P = sc + (size_t)pl * (w / 2) * (sh / 2); uint8_t *Q = oc + (size_t)pl * (w / 2) * (H / 2);
            for (int y = 0; y < H / 2; y++) { const uint8_t *r = P + (size_t)sq_i[y] * (w / 2); row_mix(r, r + w / 2, Q + (size_t)y * (w / 2), w / 2, sq_f[y]); }
        }
    }
    sq_make(sh, H);                                    /* (back to the luma's table for the next frame) */
}
static void wide_cmd(const char *a) {
    int v = atoi(a);
    if (v < 100) v = 100;
    if (v > 200) v = 200;
    if (v != (S.wide ? S.wide : 100)) { pthread_mutex_lock(&ev_mu); ev("{\"ev\":\"wide\",\"pct\":%d}", v); pthread_mutex_unlock(&ev_mu); }
    S.wide = v;
}

static void sharp_cost(double ms, int chip);   /* 0.2.12 (below) */
/* ---- 0.3.1: black bars cut off (Screen Mirroring: an iPhone may send its screen inside a frame of the shape the car
 * asked for, with black bars where the shapes differ). Every 30 frames the decoded picture's edges are scanned for
 * rows and columns that are black all along (every 4th pixel); the rest is what goes to the screen. The picture grows
 * back at once (nothing of the phone's is ever cut off for long), shrinks after three scans agree.
 * 0.3.2: the owner's iPhone sends its own screen's shape with no bars at all (496x720, sideways 1048x720), and 0.3.1
 * cut dark parts of the picture off its edges (1048x626...). Now black means the encoder's black (luma 18 or less, was
 * 26), and bars count only in pairs, as a frame's bars are (both sides within 8 pixels, at least 8 each). */
static int dark_row(const vfile *v, int y, int x0, int x1) { const uint8_t *r = v->buf + (size_t)y * v->w; for (int x = x0; x < x1; x += 4) if (r[x] > 18) return 0; return 1; }
static int dark_col(const vfile *v, int x, int y0, int y1) { for (int y = y0; y < y1; y += 4) if (v->buf[(size_t)y * v->w + x] > 18) return 0; return 1; }
static void crop_scan(const vfile *v) {
    int w = v->w, h = v->h, t = 0, b = h, l = 0, r = w;
    while (t < h / 2 && dark_row(v, t, 0, w)) t += 2;
    while (b > t + 2 && dark_row(v, b - 1, 0, w)) b -= 2;
    while (l < w / 2 && dark_col(v, l, t, b)) l += 2;
    while (r > l + 2 && dark_col(v, r - 1, t, b)) r -= 2;
    if (abs(t - (h - b)) > 8 || t < 8 || h - b < 8) { t = 0; b = h; }       /* (0.3.2: bars come in pairs) */
    if (abs(l - (w - r)) > 8 || l < 8 || w - r < 8) { l = 0; r = w; }
    if (t > 0) t -= 2;
    if (b < h) b += 2;
    if (l > 0) l -= 2;
    if (r < w) r += 2;
    t &= ~1; l &= ~1; b &= ~1; r &= ~1; if (b > h) b = h & ~1; if (r > w) r = w & ~1;
    int nw = r - l, nh = b - t;
    if (nw < w / 4 || nh < h / 4) { t = 0; l = 0; nw = w & ~1; nh = h & ~1; }   /* (all dark: a black screen, keep it whole) */
    int grows = l < S.cx || t < S.cy || l + nw > S.cx + S.cw || t + nh > S.cy + S.ch;
    int same = abs(l - S.cx) < 12 && abs(t - S.cy) < 12 && abs(nw - S.cw) < 12 && abs(nh - S.ch) < 12;
    if (same) { S.crop_pend = 0; return; }
    if (!grows) {
        if (S.crop_pend && abs(l - S.pcx) < 12 && abs(t - S.pcy) < 12 && abs(nw - S.pcw) < 12 && abs(nh - S.pch) < 12) { if (++S.crop_pend < 3) return; }
        else { S.crop_pend = 1; S.pcx = l; S.pcy = t; S.pcw = nw; S.pch = nh; return; }   /* (again at the next scans) */
    }
    S.crop_pend = 0; S.cx = l; S.cy = t; S.cw = nw; S.ch = nh;
    pthread_mutex_lock(&ev_mu); ev("{\"ev\":\"crop\",\"x\":%d,\"y\":%d,\"w\":%d,\"h\":%d,\"of_w\":%d,\"of_h\":%d}", l, t, nw, nh, w, h); pthread_mutex_unlock(&ev_mu);
}
static void crop_copy(const vfile *a, vfile *o, int cx, int cy) {   /* o's size of a, from cx,cy (same layout) */
    int W = a->w, H = a->h, w = o->w, h = o->h;
    for (int y = 0; y < h; y++) memcpy(o->buf + (size_t)y * w, a->buf + (size_t)(cy + y) * W + cx, (size_t)w);
    const uint8_t *ac = a->buf + (size_t)W * H; uint8_t *oc = o->buf + (size_t)w * h;
    if (a->nv12) { for (int y = 0; y < h / 2; y++) memcpy(oc + (size_t)y * w, ac + (size_t)(cy / 2 + y) * W + cx, (size_t)w); }
    else {
        const uint8_t *au = ac, *av = ac + (size_t)(W / 2) * (H / 2); uint8_t *ou = oc, *ov = oc + (size_t)(w / 2) * (h / 2);
        for (int y = 0; y < h / 2; y++) { memcpy(ou + (size_t)y * (w / 2), au + (size_t)(cy / 2 + y) * (W / 2) + cx / 2, (size_t)(w / 2)); memcpy(ov + (size_t)y * (w / 2), av + (size_t)(cy / 2 + y) * (W / 2) + cx / 2, (size_t)(w / 2)); }
    }
}
static vfile crv;                                    /* 0.3.2: the cut picture before it is stretched */
static void show_frame(void) {
    if (!S.d.w || !S.d.h) return;
    int sw = S.d.w & ~1, sh = S.d.h & ~1, oh = sh, ow = wide_of(S.d.w);
    int sq = S.wide > 100 && (long)sh * 100 / S.wide >= 640;       /* 0.2.8: tall enough: fewer rows in place of wider */
    if (sq) { ow = sw; oh = (int)((long)sh * 100 / S.wide) & ~1; }
    if (S.crop_on) {                                                /* 0.3.1: the black bars cut off */
        if (S.crop_sw != sw || S.crop_sh != sh) { S.crop_sw = sw; S.crop_sh = sh; S.cx = 0; S.cy = 0; S.cw = sw; S.ch = sh; S.crop_n = 0; S.crop_pend = 0; }
        int ex = S.cx, ey = S.cy, ew = S.cw, eh = S.ch;
        if (S.fill == 1 && S.aspect > 0 && eh > 0) {               /* 0.3.2: zoom: the screen's shape cut from the middle */
            if ((long)ew * 1000 / eh < S.aspect) { int nh = (int)((long)ew * 1000 / S.aspect) & ~1; if (nh < 64) nh = 64; ey += ((eh - nh) / 2) & ~1; eh = nh; }
            else { int nw = (int)((long)eh * S.aspect / 1000) & ~1; ex += ((ew - nw) / 2) & ~1; ew = nw; }
        }
        S.ex = ex; S.ey = ey; S.ew = ew; S.eh = eh;
        ow = ew; oh = eh; sq = 0;
        if (S.fill == 2 && S.aspect > 0 && eh > 0) {               /* 0.3.2: stretch: wider to the screen's shape (at most twice) */
            long t = (long)eh * S.aspect / 1000; if (t > 2L * ew) t = 2L * ew; if (t > 2048) t = 2048;
            if (t > ew + 8) ow = (int)t & ~3;
        }
    }
    if (!S.v_open || S.w != ow || S.h != oh || S.sw != sw || S.sh != sh) {
        if (S.v_open) vf_close(&S.v);
        if (vf_open(&S.v, frames_path, ow, oh, S.nv12) < 0) { pthread_mutex_lock(&ev_mu); ev_error("the frame file"); pthread_mutex_unlock(&ev_mu); return; }
        S.v_open = 1; S.w = ow; S.h = oh; S.sw = sw; S.sh = sh;
        if (!S.res_sent) { S.res_sent = 1; res_send(0); }   /* 0.2.9: again at the first picture, as xbox.com does */
        pthread_mutex_lock(&ev_mu); ev("{\"ev\":\"video\",\"path\":\"%s\",\"w\":%d,\"h\":%d,\"sw\":%d,\"sh\":%d,\"dec\":\"%s\",\"after\":%.1f}", frames_path, S.w, S.h, sw, sh, S.d.name, now_s() - S.t0); pthread_mutex_unlock(&ev_mu);
    }
    vfile *src = &S.v;
    double t0 = now_s();
    { hw_t *hh = S.dec_hw ? S.d.p : NULL; S.v.sharp = S.sharp && !(hh && hh->vpp_on) ? S.sharp : 0; }   /* 0.2.11: the CPU's when the chip's isn't on */
    sh_cpu_ms = 0;
    if (!S.crop_on && ow == sw && oh == sh) S.d.show(&S.d, &S.v);   /* (0.3.1: cutting goes through the copy below, to look at the whole picture) */
    else {
        if (tmp_w != sw || tmp_h != sh || tmp_nv != S.nv12 || !tmpv.buf) {
            free(tmpv.buf); memset(&tmpv, 0, sizeof tmpv); tmpv.fd = -1;
            tmpv.w = sw; tmpv.h = sh; tmpv.nv12 = S.nv12; tmpv.fsz = (size_t)sw * sh * 3 / 2; tmpv.buf = malloc(tmpv.fsz);
            tmp_w = sw; tmp_h = sh; tmp_nv = S.nv12;
            if (!tmpv.buf) return;
        }
        S.d.show(&S.d, &tmpv);                        /* (its commit writes nowhere: no file) */
        if (S.crop_on) {
            if (ow == S.ew) crop_copy(&tmpv, &S.v, S.ex, S.ey);
            else {                                    /* (0.3.2: stretched: cut, then widened) */
                if (crv.w != S.ew || crv.h != S.eh || crv.nv12 != S.nv12 || !crv.buf) {
                    free(crv.buf); memset(&crv, 0, sizeof crv); crv.fd = -1;
                    crv.w = S.ew; crv.h = S.eh; crv.nv12 = S.nv12; crv.fsz = (size_t)S.ew * S.eh * 3 / 2; crv.buf = malloc(crv.fsz);
                    if (!crv.buf) return;
                }
                crop_copy(&tmpv, &crv, S.ex, S.ey); widen(&crv, &S.v);
            }
            if (S.bars && S.crop_n++ % 30 == 0) crop_scan(&tmpv);   /* (a new cut from the next frame) */
        }
        else if (oh < sh) squash(&tmpv, &S.v); else widen(&tmpv, &S.v);
        vf_commit(&S.v);
        src = &tmpv;
    }
    S.frames++;
    if (S.v.sharp) sharp_cost(sh_cpu_ms, 0);
    double t1 = now_s(); if ((t1 - t0) * 1000 > S.p_show) S.p_show = (t1 - t0) * 1000;
    if (S.pic_w) { pic_make(src); double t2 = now_s(); if ((t2 - t1) * 1000 > S.p_pic) S.p_pic = (t2 - t1) * 1000; }
}
/* 0.2.11: a frame decoded while more than three frames' packets wait behind it is not drawn (its turn would come only
 * to be covered at once): a backlog after the network stalls is caught up on at the decoder's speed, not the drawing's.
 * Never more than 3 in a row, never the first. */
static int behind(void) {
    pthread_mutex_lock(&S.mu); int pend = (S.qt - S.qh + RQ) % RQ; pthread_mutex_unlock(&S.mu);
    if (S.v_open && pend > 40 && S.skip_run < 3) { S.skip_run++; S.skipped++; return 1; }
    S.skip_run = 0; return 0;
}
/* the chip's sharpening on the frame just decoded (started, restarted at a new amount, or left off after a failure) */
/* 0.2.12: sharpening that costs too much per frame is turned off (the owner's log of Dec 17 20:07: the chip's took
 * 15-27 ms a frame through system memory, over a 60 fps frame's 16.7 ms: the car fell behind, up to 288 frames at a
 * time). The average over 60 frames against XS_SHARP_MAX ms (6 for the chip, 4 for the CPU, by default). */
static void sharp_cost(double ms, int chip) {
    if (!S.sharp) return;
    S.sh_sum += ms; if (++S.sh_n < 60) return;
    double avg = S.sh_sum / S.sh_n, mx = chip ? 6 : 4; const char *e = getenv("XS_SHARP_MAX"); if (e) mx = atof(e);
    S.sh_sum = 0; S.sh_n = 0;
    if (avg <= mx) return;
    S.sharp = 0;
    pthread_mutex_lock(&ev_mu); ev("{\"ev\":\"sharp\",\"how\":\"off\",\"by\":\"%s\",\"ms\":%.1f}", chip ? "chip" : "cpu", avg); pthread_mutex_unlock(&ev_mu);
}
static void hw_sharp(hw_t *h) {
    if (!S.sharp) { if (h->vpp_on) vpp_stop(h); return; }
    if (h->vpp_failed) return;
    if (!h->vpp_on || h->vpp_factor != S.sharp) {
        if (vpp_start(h, S.sharp) < 0) {
            h->vpp_failed = 1;
            char j[200]; jstr(j, sizeof j, h->vpp_err);
            pthread_mutex_lock(&ev_mu); ev("{\"ev\":\"sharp\",\"how\":\"cpu\",\"amount\":%d,\"err\":\"%s\"}", S.sharp, j); pthread_mutex_unlock(&ev_mu);
            return;
        }
        if (!S.sharp_said) { S.sharp_said = 1; pthread_mutex_lock(&ev_mu); ev("{\"ev\":\"sharp\",\"how\":\"chip\",\"amount\":%d,\"warn\":%d}", S.sharp, h->vpp_warn); pthread_mutex_unlock(&ev_mu); }
    }
    double a = now_s();
    mfxFrameSurface1 *o = vpp_run(h, h->last);
    double ms = (now_s() - a) * 1000; if (ms > S.p_vpp) S.p_vpp = ms;
    sharp_cost(ms, 1);
    if (!S.sharp) { vpp_stop(h); return; }
    if (o) h->last = o;
    else if (h->vpp_failed) { char j[200]; jstr(j, sizeof j, h->vpp_err); pthread_mutex_lock(&ev_mu); ev("{\"ev\":\"sharp\",\"how\":\"cpu\",\"amount\":%d,\"err\":\"%s\"}", S.sharp, j); pthread_mutex_unlock(&ev_mu); }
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
        { double ms = (now_s() - a) * 1000; if (ms > S.p_dec) S.p_dec = ms; }
        if (st == MFX_ERR_MORE_DATA) return;
        if (st == MFX_ERR_MORE_SURFACE || st == MFX_WRN_VIDEO_PARAM_CHANGED) continue;
        if (st == MFX_WRN_DEVICE_BUSY) { struct timespec t = { 0, 300000 }; nanosleep(&t, NULL); continue; }
        if (st == MFX_ERR_INCOMPATIBLE_VIDEO_PARAM) { h->started = 1; if (hw_start(&S.d) < 0) { b->DataLength = 0; return; } continue; }   /* a new size */
        if (st < 0) { b->DataLength = 0; S.need_key = 1; key_frame("decode error"); return; }
        if (sp) {
            double y0 = now_s(); mfxStatus ss = h->Sync(h->s, sp, 1000); double yms = (now_s() - y0) * 1000; if (yms > S.p_sync) S.p_sync = yms;
            if (ss >= 0) {
                h->last = o; S.dec_ms += (now_s() - a) * 1000; S.d.w = o->Info.CropW ? o->Info.CropW : S.d.w; S.d.h = o->Info.CropH ? o->Info.CropH : S.d.h; S.burst++;
                if (!behind()) { hw_sharp(h); show_frame(); }
            }
        }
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
    while (s->recv(s->ctx, s->frame) == 0) {
        S.d.w = FR_W(s->frame); S.d.h = FR_H(s->frame); double ms = (now_s() - a) * 1000; S.dec_ms += ms; if (ms > S.p_dec) S.p_dec = ms; S.burst++;
        if (!S.sharp_said && S.sharp) { S.sharp_said = 1; pthread_mutex_lock(&ev_mu); ev("{\"ev\":\"sharp\",\"how\":\"cpu\",\"amount\":%d,\"err\":\"the software decoder\"}", S.sharp); pthread_mutex_unlock(&ev_mu); }
        if (!behind()) show_frame();
        a = now_s();
    }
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
    S.pkts++; S.p1++; S.bytes += k->len; S.rr_got++;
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
        S.lost += ahead; S.l1 += ahead; S.au_bad = 1; S.next = seq; S.need_key = 1; key_frame("a jump in the packets");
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
            S.lost += k; S.l1 += k; S.au_bad = 1; S.need_key = 1; key_frame("packets lost");
            S.next = sq; S.hold_at = 0;
            rtp_pkt one = *h; S.hold[sq & (HOLDN - 1)] = NULL; free(h); S.held--;
            S.have_seq = 1; S.next = sq; rtp_in(&one); S.pkts--; S.bytes -= one.len;
            return;
        }
    }
}
static void drain(void) {
    char c[64]; while (read(S.wake[0], c, sizeof c) > 0) { }
    S.burst = 0;
    for (;;) {
        rtp_pkt k;
        pthread_mutex_lock(&S.mu);
        if (S.qh == S.qt) { pthread_mutex_unlock(&S.mu); break; }
        k.len = S.q[S.qh].len; memcpy(k.d, S.q[S.qh].d, k.len); S.qh = (S.qh + 1) % RQ;
        pthread_mutex_unlock(&S.mu);
        rtp_in(&k);
    }
    rtp_late();
    if (S.burst > S.burst_max) S.burst_max = S.burst;
    double a0 = now_s();
    for (;;) {                                    /* 0.2.3: the sound */
        rtp_pkt k;
        pthread_mutex_lock(&S.mu);
        if (!S.aq || S.aqh == S.aqt) { pthread_mutex_unlock(&S.mu); break; }
        k.len = S.aq[S.aqh].len; memcpy(k.d, S.aq[S.aqh].d, k.len); S.aqh = (S.aqh + 1) % AQ;
        pthread_mutex_unlock(&S.mu);
        audio_pkt(&k);
    }
    { double ms = (now_s() - a0) * 1000; if (ms > S.p_snd) S.p_snd = ms; }
}
/* 0.2.11: the rate asked of the console (REMB) follows the connection: lowered by 30% in a second that lost more than 2%
 * of its packets (or the car's queue overflowed), raised 10% after 4 clean seconds, back up to the rate chosen */
static void abr_tick(void) {
    long tot = S.p1 + S.l1; int qd = S.qdrop - S.qdrop1; S.qdrop1 = S.qdrop;
    double fr = tot ? (double)S.l1 / (double)tot : 0;
    S.p1 = S.l1 = 0;
    if (!S.abr_on || !S.remb_kbps) return;
    if (!S.abr) S.abr = S.remb_kbps;
    if (tot > 50 && (fr > 0.02 || qd > 0)) {
        uint32_t n = S.abr * 7 / 10; if (n < 1500) n = 1500;
        S.clean = 0;
        if (n < S.abr) { S.abr = n; pthread_mutex_lock(&ev_mu); ev("{\"ev\":\"abr\",\"kbps\":%u,\"cap\":%u,\"loss\":%.1f,\"qdrop\":%d}", S.abr, S.remb_kbps, fr * 100, qd); pthread_mutex_unlock(&ev_mu); }
    } else if (fr < 0.005) {
        if (++S.clean >= 4 && S.abr < S.remb_kbps) {
            uint32_t n = S.abr * 11 / 10 + 250; if (n > S.remb_kbps) n = S.remb_kbps;
            S.abr = n; S.clean = 2;
            pthread_mutex_lock(&ev_mu); ev("{\"ev\":\"abr\",\"kbps\":%u,\"cap\":%u,\"up\":true}", S.abr, S.remb_kbps); pthread_mutex_unlock(&ev_mu);
        }
    } else S.clean = 0;
}

/* ---- the stream ---- */
static void stream_end(const char *why) {
    if (!S.on) return;
    S.on = 0;
    peers_close();
    if (S.pc > 0) { rtcClosePeerConnection(S.pc); rtcDeletePeerConnection(S.pc); }
    if (S.dec_ok && S.d.close) S.d.close(&S.d);
    if (S.v_open) vf_close(&S.v);
    for (int i = 0; i < HOLDN; i++) if (S.hold[i]) { free(S.hold[i]); S.hold[i] = NULL; }
    a_flush(); S.amode = 0; S.pic_w = 0;
    pthread_mutex_lock(&S.mu); free(S.aq); S.aq = NULL; pthread_mutex_unlock(&S.mu);
    free(S.q); free(S.au);
    close(S.wake[0]); close(S.wake[1]);
    pthread_mutex_lock(&ev_mu); ev("{\"ev\":\"ended\",\"why\":\"%s\"}", why); pthread_mutex_unlock(&ev_mu);
}
static int stream_start(const char *line) {
    memset(&S, 0, sizeof S);
    pthread_mutex_init(&S.mu, NULL);
    S.nv12 = strstr(line, "nv12") != NULL;
    { const char *k = strstr(line, "kbps="); if (k) S.remb_kbps = (uint32_t)atoi(k + 5); }
    { const char *k = strstr(line, "wide="); if (k) { int v = atoi(k + 5); S.wide = v < 100 ? 100 : v > 200 ? 200 : v; } }
    { const char *k = strstr(line, "res="); S.res_h = 0; S.res_sent = 0; if (k) { int v = atoi(k + 4); S.res_h = v >= 1440 ? 1440 : v >= 1080 ? 1080 : 720; } }
    { const char *k = strstr(line, "sharp="); if (k) { int v = atoi(k + 6); S.sharp = v < 0 ? 0 : v > 100 ? 100 : v; } }
    S.abr_on = strstr(line, "abr=0") == NULL;
    S.q = calloc(RQ, sizeof *S.q); S.au_cap = 1 << 20; S.au = malloc(S.au_cap); S.aq = calloc(AQ, sizeof *S.aq);
    a_jn = 0; a_np = 0; a_mn = 0;
    if (opus_d) { o_destroy(opus_d); opus_d = NULL; }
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
        snprintf(stun, sizeof stun, "stun:%.*s", (int)k, su + 5); snprintf(peers_stun, sizeof peers_stun, "%.*s", (int)k, su + 5); ice[0] = stun; cfg.iceServers = ice; cfg.iceServersCount = 1;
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
        const char *ma = strstr((const char *)b, "m=audio ");      /* 0.2.3: the sound's payload type, as the answer keeps it */
        if (ma) { const char *q = strstr(ma, "SAVPF"); if (q && atoi(q + 5) > 0) apt = atoi(q + 5); }
        if (rtcSetRemoteDescription(S.pc, (const char *)b, "answer") < 0) {
            /* 0.2.3: what the answer had (Assassin's Creed IV's connection closed as it came: the car's log of Dec 16) */
            char sm[600] = ""; size_t k = 0;
            for (const char *l = (const char *)b; l && *l && k < sizeof sm - 80; ) {
                const char *e = strchr(l, '\n'); size_t ln = e ? (size_t)(e - l) : strlen(l);
                if (!strncmp(l, "m=", 2) || !strncmp(l, "a=rtpmap", 8) || !strncmp(l, "a=fingerprint", 13)) { size_t c = ln > 70 ? 70 : ln; while (c && (l[c - 1] == '\r')) c--; memcpy(sm + k, l, c); k += c; sm[k++] = ';'; sm[k++] = ' '; sm[k] = 0; }
                l = e ? e + 1 : NULL;
            }
            char j[900]; jstr(j, sizeof j, sm); ev("{\"ev\":\"error\",\"text\":\"the answer was refused: %s\"}", j);
        }
    } else if (!strncmp(l, "cand ", 5)) {
        char *sp = strchr(l + 5, ' ');
        int n = b64dec(l + 5, b, sizeof b - 1); b[n] = 0;
        const char *c = (const char *)b; if (!strncmp(c, "a=", 2)) c += 2;
        if (strstr(c, "end-of-candidates")) return;
        if (rtcAddRemoteCandidate(S.pc, c, sp ? sp + 1 : "0") < 0) { char j[400]; jstr(j, sizeof j, c); ev("{\"ev\":\"error\",\"text\":\"a candidate was refused: %s\"}", j); }
    } else if (!strncmp(l, "pad ", 4)) pad_cmd(l + 4);
    else if (!strncmp(l, "dpeer", 5)) peers_cmd(l);
    else if (!strncmp(l, "audio ", 6)) audio_cmd(l + 6);
    else if (!strncmp(l, "pic ", 4)) pic_cmd(l + 4);
    else if (!strncmp(l, "wide ", 5)) wide_cmd(l + 5);
    else if (!strncmp(l, "res ", 4)) res_cmd(l + 4);
    else if (!strncmp(l, "sharp ", 6)) { int v = atoi(l + 6); S.sharp = v < 0 ? 0 : v > 100 ? 100 : v; S.sharp_said = 0; }
    else if (!strncmp(l, "abr ", 4)) { S.abr_on = atoi(l + 4) != 0; S.abr = 0; S.clean = 0; rtcp_remb(); }
    else if (!strncmp(l, "key", 3)) key_frame("asked");
    else if (!strncmp(l, "stop", 4)) stream_end("stopped");
}
static void stream_tick(void) {
    double t = now_s();
    if (S.key_every && t - S.key_every >= 5) { S.key_every = t; S.key_at = 0; key_frame(NULL); }
    else if (S.need_key && t - S.key_at >= 0.3) key_frame("still no key frame");   /* the last request may have been lost too */
    if (t - S.rr_at >= 1) { S.rr_at = t; abr_tick(); rtcp_rr(); rtcp_remb(); peers_tick(); }
    if (S.mqn && ms_now() - mq[0][3] > 100) meta_send();
    if (S.pad_set && (S.pad_b || S.pad_ax[0] || S.pad_ax[1] || S.pad_ax[2] || S.pad_ax[3] || S.pad_tr[0] || S.pad_tr[1]) && t - S.pad_at >= 0.1) pad_send();    /* a slow stream's reports don't wait for 6 frames */
    if (t - S.stat_at >= 2) {
        double s = t - S.stat_at;
        pthread_mutex_lock(&ev_mu);
        ev("{\"ev\":\"stats\",\"any\":%ld,\"pkts\":%ld,\"kbps\":%.0f,\"lost\":%ld,\"aus\":%ld,\"frames\":%ld,\"fps\":%.1f,\"dropped\":%ld,\"ms\":%.2f,\"qdrop\":%d,\"cpu\":%.0f,\"w\":%d,\"h\":%d,\"nacks\":%ld,\"resent\":%ld,\"reports\":%ld,\"pads\":%ld,\"apk\":%ld,\"alost\":%ld,\"aout\":%ld,\"pics\":%ld,\"stall\":%.0f,\"stall_in\":\"%s\",\"qnow\":%d,\"parts\":{\"dec\":%.0f,\"sync\":%.0f,\"vpp\":%.0f,\"show\":%.0f,\"pic\":%.0f,\"snd\":%.0f,\"burst\":%d,\"skip\":%ld,\"gap\":%.0f},\"rate\":%u}",
            v_any, S.pkts, S.bytes * 8 / s / 1000, S.lost, S.aus, S.frames, S.frames / s, S.dropped, S.frames ? S.dec_ms / S.frames : 0, S.qdrop, 0.0, S.w, S.h, S.nacks, S.rtx, S.reports, S.pads, S.a_pkts, S.a_lost, S.a_out, S.pics,
            S.loop_max * 1000, S.loop_what ? S.loop_what : "", S.qdrop - S.qdrop_was,
            S.p_dec, S.p_sync, S.p_vpp, S.p_show, S.p_pic, S.p_snd, S.burst_max, S.skipped, S.rx_gap * 1000, S.abr_on && S.abr ? S.abr : S.remb_kbps);
        pthread_mutex_unlock(&ev_mu);
        S.lost_all += S.lost; S.pkts = S.bytes = S.lost = S.aus = S.frames = S.dropped = S.nacks = S.rtx = S.reports = S.pads = S.a_pkts = S.a_lost = S.a_out = S.pics = 0; S.dec_ms = 0; S.stat_at = t; S.loop_max = 0; S.loop_what = NULL; S.qdrop_was = S.qdrop;
        S.p_dec = S.p_sync = S.p_vpp = S.p_show = S.p_pic = S.p_snd = 0; S.burst_max = 0; S.skipped = 0; pthread_mutex_lock(&S.mu); S.rx_gap = 0; pthread_mutex_unlock(&S.mu);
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
                *nl = 0;
                double c0 = now_s(); stream_cmd(buf); double cd = now_s() - c0;
                if (cd > S.loop_max) { S.loop_max = cd; S.loop_what = "a command"; }
                size_t used = (size_t)(nl - buf) + 1; memmove(buf, nl + 1, n - used); n -= used; buf[n] = 0;
                if (!S.on) break;
            }
            if (n >= sizeof buf - 1) n = 0;
        }
        if (S.on) {
            double d0 = now_s(); drain(); double d1 = now_s(); stream_tick(); double d2 = now_s();
            if (d1 - d0 > S.loop_max) { S.loop_max = d1 - d0; S.loop_what = "the picture"; }
            if (d2 - d1 > S.loop_max) { S.loop_max = d2 - d1; S.loop_what = "the timers"; }
        }
    }
    if (S.on) stream_end(quit_all ? "the helper stopping" : "ended");
}
