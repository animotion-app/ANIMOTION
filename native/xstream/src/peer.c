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
 */
#include <ifaddrs.h>
#include <arpa/inet.h>
#include <netinet/in.h>

static struct { int pc, dc, on, open; double t0; long echoes; const char *why; } P;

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
    pthread_mutex_lock(&ev_mu); ev("{\"ev\":\"peer_state\",\"state\":\"%s\",\"after\":%.2f}", st >= 0 && st <= 5 ? N[st] : "?", now_s() - P.t0); pthread_mutex_unlock(&ev_mu);
    if (st == RTC_FAILED || st == RTC_CLOSED) { P.why = st == RTC_FAILED ? "failed" : "closed"; P.on = 0; }
}
static void p_gather(int pc, rtcGatheringState g, void *u) {
    if (g != RTC_GATHERING_COMPLETE) return;
    static char sdp[32768], b[48000];
    if (rtcGetLocalDescription(pc, sdp, sizeof sdp) < 0) return;
    b64enc((const uint8_t *)sdp, strlen(sdp), b);
    pthread_mutex_lock(&ev_mu); ev("{\"ev\":\"peer_answer\",\"sdp\":\"%s\",\"after\":%.2f}", b, now_s() - P.t0); pthread_mutex_unlock(&ev_mu);
}
static void p_msg(int id, const char *m, int size, void *u) {
    char b[300];
    int n = size < 0 ? (int)strlen(m) : size;
    if (n < 1 || n > 250 || m[0] != 'p') return;
    b[0] = 'q'; memcpy(b + 1, m + 1, (size_t)n - 1); b[n] = 0;
    rtcSendMessage(id, b, -1);
    P.echoes++;
}
static void p_open(int id, void *u) {
    if (P.open) return;
    P.open = 1;
    char l[256] = "", r[256] = "", jl[300], jr[300];
    rtcGetSelectedCandidatePair(P.pc, l, sizeof l, r, sizeof r);
    jstr(jl, sizeof jl, l); jstr(jr, sizeof jr, r);
    pthread_mutex_lock(&ev_mu); ev("{\"ev\":\"peer_open\",\"local\":\"%s\",\"remote\":\"%s\",\"after\":%.2f}", jl, jr, now_s() - P.t0); pthread_mutex_unlock(&ev_mu);
}
static void p_dc(int pc, int dc, void *u) {
    P.dc = dc;
    rtcSetMessageCallback(dc, p_msg);
    rtcSetOpenCallback(dc, p_open);
    if (rtcIsOpen(dc)) p_open(dc, NULL);
}

/* the phone's offer: each hidden (.local) candidate tried at every guess, the others as they are */
static void peer_offer(const char *b64) {
    static uint8_t in[65536]; static char out[98304];
    int n = b64dec(b64, in, sizeof in - 1); if (n <= 0) { ev_error("peer: the offer"); return; }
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
        ev("{\"ev\":\"peer_guess\",\"tries\":[%s],\"ifs\":\"%s\",\"hidden\":%d,\"kept\":%d,\"made\":%d}", list, ji, hidden, kept, made);
    }
    if (rtcSetRemoteDescription(P.pc, out, "offer") < 0) { ev_error("peer: the offer was refused"); P.why = "offer refused"; P.on = 0; }
}

static void run_peer(const char *line) {
    memset(&P, 0, sizeof P);
    P.t0 = now_s(); P.on = 1;
    rtcConfiguration cfg; memset(&cfg, 0, sizeof cfg);
    static char stun[96]; static const char *ice[1];
    const char *su = strstr(line, "stun=");
    if (su) { size_t k = strcspn(su + 5, " \n"); if (k && k < 80) { snprintf(stun, sizeof stun, "stun:%.*s", (int)k, su + 5); ice[0] = stun; cfg.iceServers = ice; cfg.iceServersCount = 1; } }
    P.pc = rtcCreatePeerConnection(&cfg);
    if (P.pc < 0) { ev_error("peer: no connection"); return; }
    rtcSetStateChangeCallback(P.pc, p_state);
    rtcSetGatheringStateChangeCallback(P.pc, p_gather);
    rtcSetDataChannelCallback(P.pc, p_dc);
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
            if (!strncmp(buf, "offer ", 6)) peer_offer(buf + 6);
            else if (!strncmp(buf, "stop", 4)) { P.why = "stopped"; P.on = 0; }
            size_t used = (size_t)(nl - buf) + 1; memmove(buf, nl + 1, n - used); n -= used; buf[n] = 0;
        }
        if (n >= sizeof buf - 1) n = 0;
    }
    int pc = P.pc; P.pc = 0;
    rtcDeletePeerConnection(pc);
    pthread_mutex_lock(&ev_mu); ev("{\"ev\":\"peer_end\",\"why\":\"%s\",\"echoes\":%ld,\"open\":%d,\"after\":%.2f}", P.why ? P.why : "ended", P.echoes, P.open, now_s() - P.t0); pthread_mutex_unlock(&ev_mu);
}
