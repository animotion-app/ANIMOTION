/*
 * peer.c (0.2.6) - a direct link from a phone to the car, for the Arcade's Direct link test.
 *
 * The phone's controller reaches the car through the Arcade's game room on the internet: on the owner's car, on his
 * iPhone's hotspot, a press went up to the internet and back down to the same phone before the car had it (a round
 * trip of 65 to 116 ms, peaks of 650). The car's firewall lets nothing in that the car didn't start, so the link is
 * WebRTC (a data channel), as Xbox's is: both ends send to each other, and the car's sending opens the way back in.
 *
 * On the socket: "peer [stun=IP:port]", then "offer <base64 SDP>" (the phone's, every candidate in it) and "stop". The
 * helper answers with { ev: "peer_answer", sdp: <base64> } once its candidates are in, and tells how it goes:
 * peer_guess (the addresses it tries for the phone), peer_state, peer_open (the pair in use), peer_end. On the data
 * channel a message "p<anything>" comes back as "q<anything>" at once (the phone times the round trip).
 *
 * A phone's browser hides its own address in its candidates (a name ending in .local, mDNS), which the car can't look
 * up. A phone giving the car its hotspot is the car's gateway on that network, so each such candidate is tried at
 * every gateway the head unit has and at the first address of each of its networks (an iPhone's hotspot: 172.20.10.1).
 *
 * 0.2.7: the controls. While a game streams, "dpeer <player> <base64 offer>" makes a link for that player's phone
 * (one each, up to 8; a new offer replaces the player's last) and "dpeer_stop <player>" ends it. Its "p..." messages
 * come back as "q..." here (the phone's delay meter); anything else goes to the Arcade as { ev: "din", p, m } (the
 * phone's controller, as it would have come through the game room). The links end with the stream. The owner's
 * car (Dec 16, the test): 27 ms there and back on the direct link, 190 ms through the game room.
 */
#include <ifaddrs.h>
#include <arpa/inet.h>
#include <netinet/in.h>

#define NPEER 9                          /* 0: the test; 1..8: the players' phones in a stream */
typedef struct { int pc, dc, on, open, p; double t0; long echoes, fwd; const char *why; } peer_t;
static peer_t PS[NPEER];
#define P PS[0]
static int peer_slot(int id) { intptr_t v = (intptr_t)rtcGetUserPointer(id); return v > 0 && v <= NPEER ? (int)v - 1 : -1; }

/* one line of /proc/net/route: interface, destination, gateway, flags (hex; no sscanf or strtoul: the car's glibc 2.27
 * has neither's C23 names, which a newer glibc's headers ask for) */
static int sscanf_route(const char *l, char *ifn, unsigned *dst, unsigned *gw, unsigned *fl) {
    const char *q = l; int i = 0;
    while (*q && *q != ' ' && *q != '\t' && i < 31) ifn[i++] = *q++;
    ifn[i] = 0;
    unsigned *v[3] = { dst, gw, fl };
    for (int k = 0; k < 3; k++) {
        while (*q == ' ' || *q == '\t') q++;
        unsigned x = 0; int d = 0;
        for (;; q++, d++) {
            int c = *q;
            if (c >= '0' && c <= '9') x = x * 16 + (unsigned)(c - '0');
            else if (c >= 'A' && c <= 'F') x = x * 16 + (unsigned)(c - 'A' + 10);
            else if (c >= 'a' && c <= 'f') x = x * 16 + (unsigned)(c - 'a' + 10);
            else break;
        }
        if (!d) return 1 + k;
        *v[k] = x;
    }
    return 4;
}
/* the addresses the phone may have on the car's networks: gateways (/proc/net/route) and each network's .1 */
static int peer_guesses(char g[][16], int max, char *ifs, size_t ifn) {
    int n = 0; size_t o = 0; ifs[0] = 0;
    #define ADDG(a) do { char t_[16]; inet_ntop(AF_INET, &(a), t_, sizeof t_); int d_ = 0; for (int k_ = 0; k_ < n; k_++) if (!strcmp(g[k_], t_)) d_ = 1; if (!d_ && n < max) snprintf(g[n++], 16, "%s", t_); } while (0)
    FILE *f = fopen("/proc/net/route", "r");
    if (f) {
        char l[256];
        while (fgets(l, sizeof l, f)) {
            char ifn_[32]; unsigned dst, gw, fl;
            if (sscanf_route(l, ifn_, &dst, &gw, &fl) == 4 && gw && (fl & 2)) { struct in_addr a; a.s_addr = gw; ADDG(a); }
        }
        fclose(f);
    }
    struct ifaddrs *ia = NULL;
    if (getifaddrs(&ia) == 0) {
        for (struct ifaddrs *i = ia; i; i = i->ifa_next) {
            if (!i->ifa_addr || i->ifa_addr->sa_family != AF_INET || !i->ifa_netmask) continue;
            struct in_addr a = ((struct sockaddr_in *)i->ifa_addr)->sin_addr, m = ((struct sockaddr_in *)i->ifa_netmask)->sin_addr;
            if ((ntohl(a.s_addr) >> 24) == 127) continue;
            char t[16]; inet_ntop(AF_INET, &a, t, sizeof t);
            int pre = 0; for (uint32_t x = ntohl(m.s_addr); x & 0x80000000u; x <<= 1) pre++;
            if (o < ifn - 64) o += (size_t)snprintf(ifs + o, ifn - o, "%s%s %s/%d", o ? ", " : "", i->ifa_name, t, pre);
            struct in_addr one; one.s_addr = htonl((ntohl(a.s_addr) & ntohl(m.s_addr)) | 1);
            if (one.s_addr != a.s_addr && pre < 31) ADDG(one);
        }
        freeifaddrs(ia);
    }
    #undef ADDG
    return n;
}

static void p_state(int pc, rtcState st, void *u) {
    static const char *N[] = { "new", "connecting", "connected", "disconnected", "failed", "closed" };
    int k = peer_slot(pc); if (k < 0) return;
    peer_t *q = &PS[k];
    pthread_mutex_lock(&ev_mu); ev("{\"ev\":\"peer_state\",\"p\":%d,\"state\":\"%s\",\"after\":%.2f}", q->p, st >= 0 && st <= 5 ? N[st] : "?", now_s() - q->t0); pthread_mutex_unlock(&ev_mu);
    if (st == RTC_FAILED || st == RTC_CLOSED) { q->why = st == RTC_FAILED ? "failed" : "closed"; q->on = 0; }
}
static void p_gather(int pc, rtcGatheringState g, void *u) {
    if (g != RTC_GATHERING_COMPLETE) return;
    int k = peer_slot(pc); if (k < 0) return;
    static char sdp[32768], b[48000];
    pthread_mutex_lock(&ev_mu);
    if (rtcGetLocalDescription(pc, sdp, sizeof sdp) >= 0) {
        b64enc((const uint8_t *)sdp, strlen(sdp), b);
        ev("{\"ev\":\"peer_answer\",\"p\":%d,\"sdp\":\"%s\",\"after\":%.2f}", PS[k].p, b, now_s() - PS[k].t0);
    }
    pthread_mutex_unlock(&ev_mu);
}
static void p_msg(int id, const char *m, int size, void *u) {
    int k = peer_slot(id); if (k < 0) return;
    int n = size < 0 ? (int)strlen(m) : size;
    if (n < 1 || n > 1000) return;
    if (m[0] == 'p' && n <= 250) {              /* the phone's delay meter: straight back */
        char b[260]; b[0] = 'q'; memcpy(b + 1, m + 1, (size_t)n - 1); b[n] = 0;
        rtcSendMessage(id, b, -1);
        PS[k].echoes++;
        return;
    }
    if (!k) return;                             /* (the test only times) */
    char t[1100], j[2400];
    memcpy(t, m, (size_t)n); t[n] = 0; jstr(j, sizeof j, t);
    pthread_mutex_lock(&ev_mu); ev("{\"ev\":\"din\",\"p\":%d,\"m\":\"%s\"}", PS[k].p, j); pthread_mutex_unlock(&ev_mu);
    PS[k].fwd++;
}
static void p_open(int id, void *u) {
    int k = peer_slot(id); if (k < 0) return;
    peer_t *q = &PS[k];
    if (q->open) return;
    q->open = 1;
    char l[256] = "", r[256] = "", jl[300], jr[300];
    rtcGetSelectedCandidatePair(q->pc, l, sizeof l, r, sizeof r);
    jstr(jl, sizeof jl, l); jstr(jr, sizeof jr, r);
    pthread_mutex_lock(&ev_mu); ev("{\"ev\":\"peer_open\",\"p\":%d,\"local\":\"%s\",\"remote\":\"%s\",\"after\":%.2f}", q->p, jl, jr, now_s() - q->t0); pthread_mutex_unlock(&ev_mu);
}
static void p_dc(int pc, int dc, void *u) {
    int k = peer_slot(pc); if (k < 0) return;
    PS[k].dc = dc;
    rtcSetUserPointer(dc, (void *)(intptr_t)(k + 1));
    rtcSetMessageCallback(dc, p_msg);
    rtcSetOpenCallback(dc, p_open);
    if (rtcIsOpen(dc)) p_open(dc, NULL);
}
/* a slot's connection, made (stun: as the stream's) or ended */
static int peer_make(int k, int player, const char *stun) {
    peer_t *q = &PS[k];
    memset(q, 0, sizeof *q);
    q->t0 = now_s(); q->on = 1; q->p = player;
    rtcConfiguration cfg; memset(&cfg, 0, sizeof cfg);
    static char sb[NPEER][96]; static const char *ice[NPEER][1];
    if (stun && *stun) { snprintf(sb[k], sizeof sb[k], "stun:%s", stun); ice[k][0] = sb[k]; cfg.iceServers = ice[k]; cfg.iceServersCount = 1; }
    q->pc = rtcCreatePeerConnection(&cfg);
    if (q->pc < 0) { q->pc = 0; q->on = 0; return -1; }
    rtcSetUserPointer(q->pc, (void *)(intptr_t)(k + 1));
    rtcSetStateChangeCallback(q->pc, p_state);
    rtcSetGatheringStateChangeCallback(q->pc, p_gather);
    rtcSetDataChannelCallback(q->pc, p_dc);
    return 0;
}
static void peer_drop(int k, const char *why) {
    peer_t *q = &PS[k];
    if (!q->pc) return;
    int pc = q->pc; q->pc = 0; q->dc = 0;
    rtcSetUserPointer(pc, NULL);
    rtcDeletePeerConnection(pc);
    pthread_mutex_lock(&ev_mu); ev("{\"ev\":\"peer_end\",\"p\":%d,\"why\":\"%s\",\"echoes\":%ld,\"fwd\":%ld,\"open\":%d,\"after\":%.2f}", q->p, why ? why : q->why ? q->why : "ended", q->echoes, q->fwd, q->open, now_s() - q->t0); pthread_mutex_unlock(&ev_mu);
}

/* the phone's offer: each hidden (.local) candidate tried at every guess, the others as they are */
static void peer_offer(int pk, const char *b64) {
    static uint8_t in[65536]; static char out[98304];
    int n = b64dec(b64, in, sizeof in - 1); if (n <= 0) { pthread_mutex_lock(&ev_mu); ev_error("peer: the offer"); pthread_mutex_unlock(&ev_mu); return; }
    in[n] = 0;
    char g[16][16], ifs[1024];
    int ng = peer_guesses(g, 16, ifs, sizeof ifs);
    size_t o = 0; int hidden = 0, kept = 0, made = 0;
    char *save = NULL;
    for (char *l = strtok_r((char *)in, "\r\n", &save); l; l = strtok_r(NULL, "\r\n", &save)) {
        if (!strncmp(l, "a=candidate:", 12)) {
            /* a=candidate:<foundation> <component> <transport> <priority> <address> <port> typ ... */
            char *sp[5] = { 0 }; char *q = l; int k = 0;
            while (k < 5 && (q = strchr(q, ' '))) { sp[k++] = q; q++; }
            if (k == 5) {
                size_t al = (size_t)(sp[4] - sp[3] - 1);
                if (al > 6 && !strncmp(sp[3] + 1 + al - 6, ".local", 6)) {
                    hidden++;
                    for (int j = 0; j < ng && o < sizeof out - 600; j++)
                        o += (size_t)snprintf(out + o, sizeof out - o, "%.*s %s%s\r\n", (int)(sp[3] - l), l, g[j], sp[4]), made++;
                    continue;
                }
                kept++;
            }
        }
        if (o < sizeof out - 600) o += (size_t)snprintf(out + o, sizeof out - o, "%s\r\n", l);
    }
    {
        char list[400]; size_t lo = 0; list[0] = 0;
        for (int j = 0; j < ng; j++) lo += (size_t)snprintf(list + lo, sizeof list - lo, "%s\"%s\"", j ? "," : "", g[j]);
        char ji[1100]; jstr(ji, sizeof ji, ifs);
        pthread_mutex_lock(&ev_mu); ev("{\"ev\":\"peer_guess\",\"p\":%d,\"tries\":[%s],\"ifs\":\"%s\",\"hidden\":%d,\"kept\":%d,\"made\":%d}", PS[pk].p, list, ji, hidden, kept, made); pthread_mutex_unlock(&ev_mu);
    }
    if (rtcSetRemoteDescription(PS[pk].pc, out, "offer") < 0) { pthread_mutex_lock(&ev_mu); ev_error("peer: the offer was refused"); pthread_mutex_unlock(&ev_mu); PS[pk].why = "offer refused"; PS[pk].on = 0; }
}

static void run_peer(const char *line) {
    char stun[80] = "";
    const char *su = strstr(line, "stun=");
    if (su) { size_t k = strcspn(su + 5, " \n"); if (k && k < sizeof stun) { memcpy(stun, su + 5, k); stun[k] = 0; } }
    if (peer_make(0, 0, stun) < 0) { ev_error("peer: no connection"); return; }
    ev("{\"ev\":\"peer_ready\",\"version\":\"" VERSION "\"}");
    static char buf[70000]; size_t n = 0;
    while (P.on && !quit_all) {
        if (now_s() - P.t0 > 120) { P.why = "two minutes"; break; }
        struct pollfd p = { cfd, POLLIN, 0 };
        if (poll(&p, 1, 50) <= 0) continue;
        ssize_t k = read(cfd, buf + n, sizeof buf - 1 - n);
        if (k <= 0) { P.why = "the app went"; break; }
        n += (size_t)k; buf[n] = 0;
        char *nl;
        while ((nl = memchr(buf, '\n', n))) {
            *nl = 0;
            if (!strncmp(buf, "offer ", 6)) peer_offer(0, buf + 6);
            else if (!strncmp(buf, "stop", 4)) { P.why = "stopped"; P.on = 0; }
            size_t used = (size_t)(nl - buf) + 1; memmove(buf, nl + 1, n - used); n -= used; buf[n] = 0;
        }
        if (n >= sizeof buf - 1) n = 0;
    }
    peer_drop(0, NULL);
}

/* 0.2.7: in a stream: "dpeer <player> <base64 offer>", "dpeer_stop <player>" */
static void peers_cmd(const char *l) {
    int stop = !strncmp(l, "dpeer_stop ", 11);
    const char *q = l + (stop ? 11 : 6);
    int player = 0; while (*q >= '0' && *q <= '9') player = player * 10 + (*q++ - '0');
    while (*q == ' ') q++;
    int k = -1, free_k = -1;
    for (int i = 1; i < NPEER; i++) { if (PS[i].pc && PS[i].p == player) k = i; if (!PS[i].pc && free_k < 0) free_k = i; }
    if (k > 0) peer_drop(k, stop ? "stopped" : "a new offer");
    if (stop) return;
    if (k < 0) k = free_k;
    if (k < 0) { pthread_mutex_lock(&ev_mu); ev_error("peer: no room for another phone"); pthread_mutex_unlock(&ev_mu); return; }
    if (peer_make(k, player, peers_stun) < 0) { pthread_mutex_lock(&ev_mu); ev_error("peer: no connection"); pthread_mutex_unlock(&ev_mu); return; }
    peer_offer(k, q);
}
/* every second: links that failed go */
static void peers_tick(void) {
    for (int i = 1; i < NPEER; i++) if (PS[i].pc && !PS[i].on) peer_drop(i, NULL);
}
static void peers_close(void) { for (int i = 1; i < NPEER; i++) if (PS[i].pc) peer_drop(i, "the stream ended"); }
