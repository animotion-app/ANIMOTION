/*
 * mirror.c (0.2.13) - the Screen Mirroring test: does the owner's iPhone list the car under Screen Mirroring, and can
 * it reach the car when he taps it?
 *
 * The owner wants his iPhone's screen on the centre screen. iPhone Safari can't capture the screen, but every iPhone
 * mirrors to a receiver it finds on its network (Control Centre, Screen Mirroring). Before a receiver is built, this
 * finds out what the car's network allows, without decoding anything:
 *
 *   1. it announces "ANIMOTION" as a mirroring receiver with multicast DNS (224.0.0.251, port 5353), on every network
 *      the head unit has: at once, after 1 and 3 s, then every 15 s (so the phone hears it even if the firewall drops
 *      the phone's questions), and answers the phone's questions for its names if any reach it;
 *   2. it listens on TCP port 7000 (7001..7010 if that is taken) and, when the phone connects, reports where from and
 *      the first lines it sent (GET /info and its User-Agent), then closes: the phone will say it could not connect.
 *
 * On stop (or after mins=N minutes, 10 by default, 30 at most) it says goodbye (TTL 0), so the name leaves the list.
 * The records are this file's own code (no other mDNS library); the TXT keys are the ones receivers publish.
 *
 * On the socket: "mirror [name=ANIMOTION] [mdns=auto|own|sys] [mins=N]", then "stop". Lines back:
 *   mir_ready {version}   mir_net {ifs}   mir_sys {lib, mdnsd, avahi} (what the head unit itself has)
 *   mir_mdns {how: own|system, ok, err}   mir_listen {port, ok, err, taken}
 *   mir_query {from, q, n}   (a question for our names reached the car: the first 5, then every 50th)
 *   mir_conn {from, port, line, ua, bytes, n}   mir_end {why, announces, queries, conns, secs}
 * mdns=auto: its own responder, the system's (libdns_sd) only if port 5353 can't be shared; own / sys: that one only.
 *
 * 0.2.14: on the owner's car (Dec 25) the phone's questions came over the head unit's own Wi-Fi (wireless CarPlay's,
 * wlan_bridge), ANIMOTION showed in his list, and tapping it ended in "connection failed" with nothing reaching port
 * 7001 (7000 is the head unit's own). So the test now also says what lets the phone in: the firewall's rules, read by
 * a small part of the helper that stays root (fw_start, before the helper gives up root; it only runs iptables-save,
 * ip6tables-save and nft list ruleset, nothing the app sends), as mir_fw {part, of, text: base64}; and every port
 * the head unit listens on, with its owner, from /proc/net (mir_ports {tcp, udp}).
 *
 * 0.2.15: his rules (log 4): on the car's own Wi-Fi (wlan_bridge) the phone may connect to TCP 4004-4007, 5000, 5001,
 * 6030, 6031, 7000, 7612, 8282, 8283, 8470, 9871, 9874, 9877, 39123 (and 3000, rate-limited); everything else is
 * dropped ("Blocking unknown connection"). On his hotspot (wlan1) only the Store's page. Sending out on wlan_bridge is
 * for CarPlay's own users (uids 13002, 13003) only; on wlan1 anyone may. So the phone heard us over the hotspot, was
 * told the hotspot address, and the connection was dropped. Now: the port is the first free one of 5000, 5001, 6030,
 * 6031, 9871, 9874, 9877 (allowed on wlan_bridge and unused on his car; 7000..7010 after them; ports=a,b,c to choose),
 * the address given to phones on every network is the car's Wi-Fi one (wlan_bridge; addr=IP to choose), a phone's
 * question is answered on every network (the answer can't go out on wlan_bridge), and mdns=both (the default) also
 * asks the head unit's own announcer (libdns_sd: CarPlay's, which may send on wlan_bridge) to show "<name> Wi-Fi".
 * mir_sys says where that library looks for its announcer; mir_conn says which of the car's addresses was reached.
 */
#include <net/if.h>

#define MIR_MAX_IF 8
#define MIR_MAX_CL 6
typedef struct { char name[32]; struct in_addr a; int idx; } mir_if;
typedef struct { int fd; double t0; size_t n; char buf[2048]; char from[48], to[48]; } mir_cl;
static struct {
    char name[64], host[80], inst[160], rinst[200], did[24], didh[16], pk[65], pi[40];
    mir_if ifs[MIR_MAX_IF]; int nif; struct in_addr adv; double qann;
    uint8_t txa[1024], txr[1024]; int txa_n, txr_n;   /* 0.3.0: the receiver's own TXT records (mirplay.c), in place of ours */
    int udp, tcp, port; long ann, qs, conns;
    mir_cl cl[MIR_MAX_CL];
} M;

/* ---- names and records ---- */
static size_t dns_name(uint8_t *o, const char *n) {          /* "a.b.local" as labels, no compression */
    size_t k = 0;
    while (*n) {
        const char *d = strchr(n, '.'); size_t l = d ? (size_t)(d - n) : strlen(n);
        if (l > 63) l = 63;
        o[k++] = (uint8_t)l; memcpy(o + k, n, l); k += l;
        n += l; if (*n == '.') n++;
    }
    o[k++] = 0;
    return k;
}
static size_t mput16(uint8_t *o, unsigned v) { o[0] = (uint8_t)(v >> 8); o[1] = (uint8_t)v; return 2; }
static size_t mput32(uint8_t *o, uint32_t v) { o[0] = (uint8_t)(v >> 24); o[1] = (uint8_t)(v >> 16); o[2] = (uint8_t)(v >> 8); o[3] = (uint8_t)v; return 4; }
/* one record: name, type, class (with cache-flush for our unique ones), ttl, data */
static size_t rr(uint8_t *o, const char *name, unsigned type, int flush, uint32_t ttl, const uint8_t *d, size_t dl) {
    size_t k = dns_name(o, name);
    k += mput16(o + k, type); k += mput16(o + k, 1 | (flush ? 0x8000 : 0)); k += mput32(o + k, ttl); k += mput16(o + k, (unsigned)dl);
    memcpy(o + k, d, dl);
    return k + dl;
}
static size_t txt(uint8_t *o, const char *const *kv) { size_t k = 0; for (; *kv; kv++) { size_t l = strlen(*kv); if (l > 255) l = 255; o[k++] = (uint8_t)l; memcpy(o + k, *kv, l); k += l; } return k; }
static size_t txt_airplay(uint8_t *o) {
    char a[48], b[80], c[56];
    snprintf(a, sizeof a, "deviceid=%s", M.did); snprintf(b, sizeof b, "pk=%s", M.pk); snprintf(c, sizeof c, "pi=%s", M.pi);
    const char *kv[] = { a, "features=0x5A7FFFF7,0x1E", "flags=0x4", "model=AppleTV3,2", b, c, "srcvers=220.68", "vv=2", NULL };
    return txt(o, kv);
}
static size_t txt_raop(uint8_t *o) {
    char b[80]; snprintf(b, sizeof b, "pk=%s", M.pk);
    const char *kv[] = { "ch=2", "cn=0,1,2,3", "da=true", "et=0,3,5", "ft=0x5A7FFFF7,0x1E", "md=0,1,2", "am=AppleTV3,2", b, "sf=0x4",
                         "tp=UDP", "vn=65537", "vs=220.68", "vv=2", "txtvers=1", "sr=44100", "ss=16", "sv=false", "pw=false", NULL };
    return txt(o, kv);
}
/* the whole answer for one network: every record, ttl 0 for goodbye */
static size_t mir_packet(uint8_t *o, struct in_addr a, int bye) {
    uint8_t d[1100]; size_t k = 0, l;
    uint32_t tl = bye ? 0 : 4500, ts = bye ? 0 : 120;
    k += mput16(o + k, 0); k += mput16(o + k, 0x8400);          /* id 0; a response, authoritative */
    k += mput16(o + k, 0); k += mput16(o + k, 9); k += mput16(o + k, 0); k += mput16(o + k, 0);   /* 9 answers */
    l = dns_name(d, M.inst);   k += rr(o + k, "_airplay._tcp.local", 12, 0, tl, d, l);
    l = dns_name(d, M.rinst);  k += rr(o + k, "_raop._tcp.local", 12, 0, tl, d, l);
    l = dns_name(d, "_airplay._tcp.local"); k += rr(o + k, "_services._dns-sd._udp.local", 12, 0, tl, d, l);
    l = dns_name(d, "_raop._tcp.local");    k += rr(o + k, "_services._dns-sd._udp.local", 12, 0, tl, d, l);
    l = mput16(d, 0); l += mput16(d + l, 0); l += mput16(d + l, (unsigned)M.port); l += dns_name(d + l, M.host);
    k += rr(o + k, M.inst, 33, 1, ts, d, l);
    k += rr(o + k, M.rinst, 33, 1, ts, d, l);
    if (M.txa_n) { memcpy(d, M.txa, (size_t)M.txa_n); l = (size_t)M.txa_n; } else l = txt_airplay(d);
    k += rr(o + k, M.inst, 16, 1, tl, d, l);
    if (M.txr_n) { memcpy(d, M.txr, (size_t)M.txr_n); l = (size_t)M.txr_n; } else l = txt_raop(d);
    k += rr(o + k, M.rinst, 16, 1, tl, d, l);
    memcpy(d, M.adv.s_addr ? &M.adv.s_addr : &a.s_addr, 4); k += rr(o + k, M.host, 1, 1, ts, d, 4);   /* 0.2.15: the car's Wi-Fi address */
    return k;
}
static void mir_send(int ifk, int bye, const struct sockaddr_in *to) {
    static uint8_t pk[4096];
    mir_if *f = &M.ifs[ifk];
    size_t n = mir_packet(pk, f->a, bye);
    struct sockaddr_in g; memset(&g, 0, sizeof g); g.sin_family = AF_INET; g.sin_port = htons(5353); inet_pton(AF_INET, "224.0.0.251", &g.sin_addr);
    struct ip_mreqn mr; memset(&mr, 0, sizeof mr); mr.imr_address = f->a; mr.imr_ifindex = f->idx;
    setsockopt(M.udp, IPPROTO_IP, IP_MULTICAST_IF, &mr, sizeof mr);
    if (sendto(M.udp, pk, n, 0, (struct sockaddr *)(to ? to : &g), sizeof g) < 0 && verbose) logf_("mirror: send on %s: %s", f->name, strerror(errno));
}
static void mir_announce(int bye) { for (int i = 0; i < M.nif; i++) mir_send(i, bye, NULL); if (!bye) M.ann++; }

static void mir_join(void) {
    for (int i = 0; i < M.nif && M.udp >= 0; i++) {
        struct ip_mreqn mr; memset(&mr, 0, sizeof mr); inet_pton(AF_INET, "224.0.0.251", &mr.imr_multiaddr); mr.imr_address = M.ifs[i].a; mr.imr_ifindex = M.ifs[i].idx;
        setsockopt(M.udp, IPPROTO_IP, IP_ADD_MEMBERSHIP, &mr, sizeof mr);       /* (already in: EADDRINUSE, fine) */
    }
}
/* the head unit's networks (IPv4, not loopback), joined to the mDNS group */
static void mir_nets(int report) {
    struct ifaddrs *ia = NULL; mir_if nw[MIR_MAX_IF]; int n = 0;
    if (getifaddrs(&ia) == 0) {
        for (struct ifaddrs *i = ia; i && n < MIR_MAX_IF; i = i->ifa_next) {
            if (!i->ifa_addr || i->ifa_addr->sa_family != AF_INET || !i->ifa_netmask) continue;
            struct in_addr a = ((struct sockaddr_in *)i->ifa_addr)->sin_addr;
            if ((ntohl(a.s_addr) >> 24) == 127) continue;
            snprintf(nw[n].name, sizeof nw[n].name, "%s", i->ifa_name); nw[n].a = a; nw[n].idx = (int)if_nametoindex(i->ifa_name); n++;
        }
        freeifaddrs(ia);
    }
    int changed = n != M.nif;
    for (int i = 0; i < n && !changed; i++) if (nw[i].a.s_addr != M.ifs[i].a.s_addr) changed = 1;
    if (!changed && !report) return;
    memcpy(M.ifs, nw, sizeof nw); M.nif = n;
    char ifs[600]; size_t o = 0; ifs[0] = 0;
    for (int i = 0; i < n; i++) {
        char t[16]; inet_ntop(AF_INET, &nw[i].a, t, sizeof t);
        o += (size_t)snprintf(ifs + o, sizeof ifs - o, "%s%s %s", i ? ", " : "", nw[i].name, t);
    }
    mir_join();
    char j[800]; jstr(j, sizeof j, ifs);
    ev("{\"ev\":\"mir_net\",\"ifs\":\"%s\",\"changed\":%s}", j, report ? "false" : "true");
    if (!report && M.udp >= 0) mir_announce(0);
}

/* a name in a packet (compression pointers followed), lower-case, dotted */
static int dns_read(const uint8_t *p, size_t n, size_t *at, char *o, size_t on) {
    size_t k = *at, w = 0; int jumped = 0, hops = 0;
    for (;;) {
        if (k >= n || hops > 20) return -1;
        uint8_t l = p[k];
        if ((l & 0xC0) == 0xC0) { if (k + 1 >= n) return -1; if (!jumped) *at = k + 2; jumped = 1; k = ((size_t)(l & 0x3F) << 8) | p[k + 1]; hops++; continue; }
        if (!l) { if (!jumped) *at = k + 1; break; }
        k++;
        if (k + l > n) return -1;
        if (w && w < on - 1) o[w++] = '.';
        for (int i = 0; i < l && w < on - 1; i++) { char c = (char)p[k + i]; o[w++] = (c >= 'A' && c <= 'Z') ? (char)(c + 32) : c; }
        k += l;
    }
    o[w] = 0;
    return 0;
}
static int ieq(const char *a, const char *b) { for (; *a && *b; a++, b++) { char x = *a, y = *b; if (x >= 'A' && x <= 'Z') x += 32; if (y >= 'A' && y <= 'Z') y += 32; if (x != y) return 0; } return !*a && !*b; }
/* a packet on 5353: a question for one of our names gets the answer on that network */
static void mir_udp(void) {
    uint8_t p[4096]; struct sockaddr_in from; char cb[128];
    struct iovec iv = { p, sizeof p }; struct msghdr mh; memset(&mh, 0, sizeof mh);
    mh.msg_name = &from; mh.msg_namelen = sizeof from; mh.msg_iov = &iv; mh.msg_iovlen = 1; mh.msg_control = cb; mh.msg_controllen = sizeof cb;
    ssize_t n = recvmsg(M.udp, &mh, 0);
    if (n < 12 || (p[2] & 0x80)) return;                    /* answers (ours too) are not questions */
    int ifidx = 0;
    for (struct cmsghdr *c = CMSG_FIRSTHDR(&mh); c; c = CMSG_NXTHDR(&mh, c))
        if (c->cmsg_level == IPPROTO_IP && c->cmsg_type == IP_PKTINFO) ifidx = ((struct in_pktinfo *)CMSG_DATA(c))->ipi_ifindex;
    unsigned qd = (unsigned)(p[4] << 8 | p[5]);
    size_t at = 12; int ours = 0, unicast = 0; char q[256], first[256] = "";
    for (unsigned i = 0; i < qd && i < 32; i++) {
        if (dns_read(p, (size_t)n, &at, q, sizeof q) < 0 || at + 4 > (size_t)n) break;
        unsigned cls = (unsigned)(p[at + 2] << 8 | p[at + 3]); at += 4;
        if (ieq(q, "_airplay._tcp.local") || ieq(q, "_raop._tcp.local") || ieq(q, "_services._dns-sd._udp.local") || ieq(q, M.inst) || ieq(q, M.rinst) || ieq(q, M.host)) {
            if (!ours) snprintf(first, sizeof first, "%s", q);
            ours = 1; if (cls & 0x8000) unicast = 1;
        }
    }
    if (!ours) return;
    M.qs++;
    char fa[16]; inet_ntop(AF_INET, &from.sin_addr, fa, sizeof fa);
    if (M.qs <= 5 || M.qs % 50 == 0) { char j[300]; jstr(j, sizeof j, first); ev("{\"ev\":\"mir_query\",\"from\":\"%s\",\"q\":\"%s\",\"n\":%ld}", fa, j, M.qs); }
    int k = 0; for (int i = 0; i < M.nif; i++) if (M.ifs[i].idx == ifidx) k = i;
    if (!M.nif) return;
    if (unicast || ntohs(from.sin_port) != 5353) mir_send(k, 0, &from);   /* QU, or an old-style asker: straight back */
    if (ntohs(from.sin_port) == 5353) {                     /* 0.2.15: on every network (wlan_bridge drops ours), once a second at most */
        if (now_s() - M.qann >= 1) { M.qann = now_s(); mir_announce(0); } else mir_send(k, 0, NULL);
    }
}

/* ---- the phone connecting ---- */
static void mir_accept(void) {
    struct sockaddr_in a; socklen_t al = sizeof a;
    int fd = accept4(M.tcp, (struct sockaddr *)&a, &al, SOCK_CLOEXEC | SOCK_NONBLOCK);
    if (fd < 0) return;
    int k = -1; for (int i = 0; i < MIR_MAX_CL; i++) if (M.cl[i].fd < 0) { k = i; break; }
    if (k < 0) { close(fd); return; }
    mir_cl *c = &M.cl[k]; c->fd = fd; c->t0 = now_s(); c->n = 0;
    char t[16]; inet_ntop(AF_INET, &a.sin_addr, t, sizeof t); snprintf(c->from, sizeof c->from, "%s:%u", t, (unsigned)ntohs(a.sin_port));
    struct sockaddr_in me; socklen_t ml = sizeof me; c->to[0] = 0;
    if (getsockname(fd, (struct sockaddr *)&me, &ml) == 0) { inet_ntop(AF_INET, &me.sin_addr, t, sizeof t); snprintf(c->to, sizeof c->to, "%s", t); }
    M.conns++;
}
static void mir_cl_done(mir_cl *c) {
    c->buf[c->n] = 0;
    char line[200] = "", ua[200] = "";
    char *e = strpbrk(c->buf, "\r\n"); size_t l = e ? (size_t)(e - c->buf) : c->n; if (l >= sizeof line) l = sizeof line - 1;
    for (size_t i = 0; i < l; i++) line[i] = (c->buf[i] >= 32 && c->buf[i] < 127) ? c->buf[i] : '?';
    for (char *h = c->buf; (h = strpbrk(h, "\r\n")); ) {
        while (*h == '\r' || *h == '\n') h++;
        if (!strncasecmp(h, "User-Agent:", 11)) { h += 11; while (*h == ' ') h++; size_t m = strcspn(h, "\r\n"); if (m >= sizeof ua) m = sizeof ua - 1; memcpy(ua, h, m); ua[m] = 0; break; }
    }
    char jl[420], ju[420]; jstr(jl, sizeof jl, line); jstr(ju, sizeof ju, ua);
    ev("{\"ev\":\"mir_conn\",\"from\":\"%s\",\"to\":\"%s\",\"port\":%d,\"line\":\"%s\",\"ua\":\"%s\",\"bytes\":%zu,\"n\":%ld}", c->from, c->to, M.port, jl, ju, c->n, M.conns);
    close(c->fd); c->fd = -1;
}
static void mir_cl_read(mir_cl *c) {
    ssize_t r = read(c->fd, c->buf + c->n, sizeof c->buf - 1 - c->n);
    if (r > 0) c->n += (size_t)r;
    c->buf[c->n] = 0;
    if (r <= 0 || c->n >= sizeof c->buf - 1 || strstr(c->buf, "\r\n\r\n")) mir_cl_done(c);
}

/* ---- the head unit's own mDNS (libdns_sd: Apple's mDNSResponder, or Avahi's copy of its API) ---- */
typedef void *DNSServiceRef;
typedef void (*dnssd_reply)(DNSServiceRef, uint32_t, int32_t, const char *, const char *, const char *, void *);
static struct { void *lib; int32_t (*reg)(DNSServiceRef *, uint32_t, uint32_t, const char *, const char *, const char *, const char *, uint16_t, uint16_t, const void *, dnssd_reply, void *);
                int (*fd)(DNSServiceRef); int32_t (*proc)(DNSServiceRef); void (*del)(DNSServiceRef); DNSServiceRef r[2]; int fds[2]; } MS;
static void sys_reply(DNSServiceRef r, uint32_t fl, int32_t err, const char *name, const char *type, const char *dom, void *ctx) {
    char jn[200]; jstr(jn, sizeof jn, name ? name : "");
    char e[40] = ""; if (err) snprintf(e, sizeof e, "refused, error %d", (int)err);
    ev("{\"ev\":\"mir_mdns\",\"how\":\"system\",\"ok\":%s,\"err\":\"%s\",\"name\":\"%s\",\"type\":\"%s\"}", err ? "false" : "true", e, jn, type ? type : "");
    (void)r; (void)fl; (void)dom; (void)ctx;
}
static const char *sys_lib(void) {
    static const char *L[] = { "libdns_sd.so.1", "libdns_sd.so", "/usr/lib/libdns_sd.so.1", "/usr/lib64/libdns_sd.so.1", NULL };
    for (int i = 0; L[i]; i++) if ((MS.lib = dlopen(L[i], RTLD_NOW))) return L[i];
    return NULL;
}
/* where the library looks for its announcer: its "/run/..." strings that look like one, and which of them exist */
static void sys_paths(char *o, size_t on) {
    o[0] = 0; if (!MS.lib) return;
    void *sym = dlsym(MS.lib, "DNSServiceRegister"); Dl_info di; memset(&di, 0, sizeof di);
    if (!sym || !dladdr(sym, &di) || !di.dli_fname) return;
    FILE *f = fopen(di.dli_fname, "rb"); if (!f) return;
    static char b[1 << 20]; size_t n = fread(b, 1, sizeof b - 1, f); fclose(f); b[n] = 0;
    size_t w = (size_t)snprintf(o, on, "%s:", di.dli_fname);
    for (size_t i = 0; i + 5 < n && w + 120 < on; i++) {
        if (b[i] != '/' || (i && b[i - 1])) continue;
        if (strncmp(b + i, "/var/run/", 9) && strncmp(b + i, "/run/", 5) && strncmp(b + i, "/tmp/", 5) && strncmp(b + i, "/var/", 5)) continue;
        size_t l = strnlen(b + i, 100); if (l < 6 || l >= 100) continue;
        char t[100]; memcpy(t, b + i, l); t[l] = 0;
        char lo[100]; for (size_t k = 0; k <= l; k++) lo[k] = (char)((t[k] >= 'A' && t[k] <= 'Z') ? t[k] + 32 : t[k]);
        if (!strstr(lo, "dns") && !strstr(lo, "mdns") && !strstr(lo, "responder") && !strstr(lo, "sd")) continue;
        struct stat st; int ex = stat(t, &st) == 0, sk = ex && S_ISSOCK(st.st_mode), wr = ex && access(t, W_OK) == 0;
        w += (size_t)snprintf(o + w, on - w, " %s(%s)", t, !ex ? "none" : sk ? (wr ? "socket, may use" : "socket, no access") : "not a socket");
    }
}
static int sys_register(const char *name, char *err, size_t en) {
    if (!MS.lib && !sys_lib()) { snprintf(err, en, "no libdns_sd on this head unit"); return -1; }
    MS.reg = (void *)dlsym(MS.lib, "DNSServiceRegister"); MS.fd = (void *)dlsym(MS.lib, "DNSServiceRefSockFD");
    MS.proc = (void *)dlsym(MS.lib, "DNSServiceProcessResult"); MS.del = (void *)dlsym(MS.lib, "DNSServiceRefDeallocate");
    if (!MS.reg || !MS.fd || !MS.proc || !MS.del) { snprintf(err, en, "libdns_sd without DNSServiceRegister"); return -1; }
    uint8_t ta[400], tr[400]; size_t la = txt_airplay(ta), lr = txt_raop(tr);
    char rn[120]; snprintf(rn, sizeof rn, "%s@%s", M.didh, name);
    int32_t e1 = MS.reg(&MS.r[0], 0, 0, name, "_airplay._tcp", NULL, NULL, htons((uint16_t)M.port), (uint16_t)la, ta, sys_reply, NULL);
    int32_t e2 = MS.reg(&MS.r[1], 0, 0, rn, "_raop._tcp", NULL, NULL, htons((uint16_t)M.port), (uint16_t)lr, tr, sys_reply, NULL);
    if (e1 || e2) { snprintf(err, en, "the head unit's mDNS refused it (errors %d, %d)", (int)e1, (int)e2); if (!e1) MS.del(MS.r[0]); if (!e2) MS.del(MS.r[1]); MS.r[0] = MS.r[1] = NULL; return -1; }
    MS.fds[0] = MS.fd(MS.r[0]); MS.fds[1] = MS.fd(MS.r[1]);
    return 0;
}
static void sys_drop(void) { for (int i = 0; i < 2; i++) if (MS.r[i]) { MS.del(MS.r[i]); MS.r[i] = NULL; MS.fds[i] = -1; } }

/* ---- 0.2.14: what lets the phone in ---- */
#include <sys/prctl.h>
#include <sys/wait.h>
static int fw_fd = -1;                    /* the root reader's end, made at the start (fw_start) */
static size_t snd_root_view(char *o, size_t cap);   /* 0.3.1: sound.c, as root ('s') */
/* one command, its output (stdout and stderr) appended to o, at most 4 s */
static size_t fw_run(const char *const *argv, char *o, size_t cap) {
    int pp[2]; if (pipe(pp) < 0) return 0;
    pid_t c = fork();
    if (c == 0) {
        dup2(pp[1], 1); dup2(pp[1], 2); close(pp[0]); close(pp[1]);
        char *envp[] = { (char *)"PATH=/usr/sbin:/usr/bin:/sbin:/bin", (char *)"LC_ALL=C", NULL };
        execve(argv[0], (char *const *)argv, envp); _exit(127);
    }
    close(pp[1]);
    if (c < 0) { close(pp[0]); return 0; }
    size_t n = 0; double t0 = now_s();
    for (;;) {
        struct pollfd q = { pp[0], POLLIN, 0 };
        int r = poll(&q, 1, 200);
        if (now_s() - t0 > 4) { kill(c, SIGKILL); break; }
        if (r <= 0) continue;
        ssize_t k = read(pp[0], o + n, n < cap ? cap - n : 0);
        if (k <= 0) break;
        n += (size_t)k;
        if (n >= cap) { kill(c, SIGKILL); break; }
    }
    close(pp[0]);
    int st = 0; waitpid(c, &st, 0);
    return n;
}
static size_t fw_read_all(char *o, size_t cap) {          /* every reader found, each under a heading */
    static const char *const D[] = { "/usr/sbin/", "/sbin/", "/usr/bin/", "/bin/", "/usr/local/sbin/", NULL };
    static const char *const C[][4] = { { "iptables-save", NULL }, { "ip6tables-save", NULL }, { "nft", "list", "ruleset", NULL } };
    size_t n = 0; int any = 0;
    for (size_t i = 0; i < sizeof C / sizeof C[0]; i++) {
        for (int d = 0; D[d]; d++) {
            char path[64]; snprintf(path, sizeof path, "%s%s", D[d], C[i][0]);
            if (access(path, X_OK)) continue;
            const char *argv[5] = { path, C[i][1], C[i][2], NULL, NULL };
            if (n + 200 < cap) n += (size_t)snprintf(o + n, cap - n, "### %s%s%s%s%s\n", path, C[i][1] ? " " : "", C[i][1] ? C[i][1] : "", C[i][2] ? " " : "", C[i][2] ? C[i][2] : "");
            if (n + 1 < cap) n += fw_run(argv, o + n, cap - n - 1);
            any = 1; break;
        }
    }
    if (!any && n + 200 < cap) {
        n += (size_t)snprintf(o + n, cap - n, "### no iptables-save or nft on this head unit; /proc/net/ip_tables_names:\n");
        FILE *f = fopen("/proc/net/ip_tables_names", "r");
        if (f) { n += fread(o + n, 1, cap - n - 1, f); fclose(f); }
    }
    o[n] = 0;
    return n;
}
/* at the start, as root: a reader that stays root and answers 'r' with the rules (4-byte length, then the text) */
static void fw_start(int keep_closed) {
    int sv[2];
    if (socketpair(AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC, 0, sv) < 0) return;
    pid_t c = fork();
    if (c < 0) { close(sv[0]); close(sv[1]); return; }
    if (c > 0) { close(sv[1]); fw_fd = sv[0]; return; }
    close(sv[0]); if (keep_closed >= 0) close(keep_closed);
    prctl(PR_SET_PDEATHSIG, SIGTERM);
    signal(SIGTERM, SIG_DFL); signal(SIGINT, SIG_DFL); signal(SIGCHLD, SIG_DFL);
    static char buf[524288];
    for (;;) {
        char q; ssize_t r = read(sv[1], &q, 1);
        if (r <= 0) _exit(0);
        if (q != 'r' && q != 's') continue;
        uint32_t n = (uint32_t)(q == 's' ? snd_root_view(buf, sizeof buf) : fw_read_all(buf, sizeof buf));
        uint8_t h[4]; mput32(h, n);
        if (write(sv[1], h, 4) != 4) _exit(0);
        for (uint32_t o = 0; o < n; ) { ssize_t w = write(sv[1], buf + o, n - o); if (w <= 0) _exit(0); o += (uint32_t)w; }
    }
}
static void mir_fw(void) {
    static char t[524288]; size_t n = 0;
    const char *how = "root reader";
    if (fw_fd >= 0) {
        char q = 'r'; uint8_t h[4]; size_t got = 0;
        if (write(fw_fd, &q, 1) == 1) {
            double t0 = now_s();
            while (got < 4 && now_s() - t0 < 15) { struct pollfd z = { fw_fd, POLLIN, 0 }; if (poll(&z, 1, 500) <= 0) continue; ssize_t k = read(fw_fd, h + got, 4 - got); if (k <= 0) break; got += (size_t)k; }
            size_t want = got == 4 ? ((size_t)h[0] << 24 | (size_t)h[1] << 16 | (size_t)h[2] << 8 | h[3]) : 0;
            if (want >= sizeof t) want = sizeof t - 1;
            while (n < want && now_s() - t0 < 15) { struct pollfd z = { fw_fd, POLLIN, 0 }; if (poll(&z, 1, 500) <= 0) continue; ssize_t k = read(fw_fd, t + n, want - n); if (k <= 0) break; n += (size_t)k; }
        }
    } else if (geteuid() == 0) { how = "as root"; n = fw_read_all(t, sizeof t); }
    else { how = "none"; n = (size_t)snprintf(t, sizeof t, "### the helper has no root reader (started without root)\n"); }
    t[n] = 0;
    const size_t CH = 24000; int of = (int)((n + CH - 1) / CH); if (!of) of = 1;
    static char b[32768];
    for (int i = 0; i < of; i++) {
        size_t a = (size_t)i * CH, l = n - a < CH ? n - a : CH;
        b64enc((const uint8_t *)t + a, l, b);
        ev("{\"ev\":\"mir_fw\",\"how\":\"%s\",\"part\":%d,\"of\":%d,\"bytes\":%zu,\"text\":\"%s\"}", how, i + 1, of, n, b);
    }
}
/* every port the head unit listens on (TCP) or has open (UDP), with its owner: /proc/net/{tcp,tcp6,udp,udp6} */
static size_t mir_portlist(const char *file, int udp, char *o, size_t cap, size_t n) {
    FILE *f = fopen(file, "r"); if (!f) return n;
    char l[512]; int first = 1; int v6 = strstr(file, "6") != NULL;
    while (fgets(l, sizeof l, f)) {
        if (first) { first = 0; continue; }
        char *fld[10]; int k = 0; char *q = l;
        while (k < 10) { while (*q == ' ') q++; if (!*q) break; fld[k++] = q; while (*q && *q != ' ') q++; if (*q) *q++ = 0; }
        if (k < 8) continue;
        if (!udp && strcmp(fld[3], "0A")) continue;                /* TCP: listening only */
        char *c = strchr(fld[1], ':'); if (!c) continue;
        unsigned port = 0; for (char *h = c + 1; *h; h++) { int x = *h >= '0' && *h <= '9' ? *h - '0' : *h >= 'A' && *h <= 'F' ? *h - 'A' + 10 : -1; if (x < 0) break; port = port * 16 + (unsigned)x; }
        char addr[48] = "?";
        if (!v6 && c - fld[1] == 8) { unsigned a = 0; for (char *h = fld[1]; h < c; h++) { int x = *h >= '0' && *h <= '9' ? *h - '0' : *h - 'A' + 10; a = a * 16 + (unsigned)x; } struct in_addr ia; ia.s_addr = a; inet_ntop(AF_INET, &ia, addr, sizeof addr); }
        else if (v6) snprintf(addr, sizeof addr, "%s", strncmp(fld[1], "00000000000000000000000000000000", 32) ? "v6" : "::");
        int uid = num(fld[7], -1);
        struct passwd *pw = uid >= 0 ? getpwuid((uid_t)uid) : NULL;
        if (n + 80 < cap) n += (size_t)snprintf(o + n, cap - n, "%s%s:%u %s", n ? ", " : "", addr, port, pw ? pw->pw_name : fld[7]);
    }
    fclose(f);
    return n;
}
static void mir_ports(void) {
    static char tc[12000], ud[12000]; size_t a = 0, b = 0;
    a = mir_portlist("/proc/net/tcp", 0, tc, sizeof tc, a); a = mir_portlist("/proc/net/tcp6", 0, tc, sizeof tc, a);
    b = mir_portlist("/proc/net/udp", 1, ud, sizeof ud, b); b = mir_portlist("/proc/net/udp6", 1, ud, sizeof ud, b);
    tc[a] = 0; ud[b] = 0;
    static char jt[24000], ju[24000]; jstr(jt, sizeof jt, tc); jstr(ju, sizeof ju, ud);
    ev("{\"ev\":\"mir_ports\",\"tcp\":\"%s\",\"udp\":\"%s\"}", jt, ju);
}

/* ---- the test ---- */
static void rnd(uint8_t *b, size_t n) { int f = open("/dev/urandom", O_RDONLY | O_CLOEXEC); size_t k = 0; if (f >= 0) { ssize_t r = read(f, b, n); k = r > 0 ? (size_t)r : 0; close(f); } for (; k < n; k++) b[k] = (uint8_t)(rand() >> 7); }
static void mir_ids(void) {
    uint8_t mac[6] = { 0 }; int got = 0;
    for (int i = 0; i < M.nif && !got; i++) {                /* the first network's own address, as a receiver's id */
        char pth[96]; snprintf(pth, sizeof pth, "/sys/class/net/%s/address", M.ifs[i].name);
        FILE *f = fopen(pth, "r"); char s[40] = "";
        if (f) { if (!fgets(s, sizeof s, f)) s[0] = 0; fclose(f); }
        int k = 0; unsigned v = 0, d = 0;
        for (char *q = s; *q && k < 6; q++) {
            int c = *q, h = c >= '0' && c <= '9' ? c - '0' : c >= 'a' && c <= 'f' ? c - 'a' + 10 : c >= 'A' && c <= 'F' ? c - 'A' + 10 : -1;
            if (h >= 0) { v = v * 16 + (unsigned)h; d++; }
            if (d == 2) { mac[k++] = (uint8_t)v; v = 0; d = 0; }
        }
        got = k == 6 && (mac[0] | mac[1] | mac[2] | mac[3] | mac[4] | mac[5]);
    }
    if (!got) { rnd(mac, 6); mac[0] = (uint8_t)((mac[0] & 0xFE) | 0x02); }
    snprintf(M.did, sizeof M.did, "%02X:%02X:%02X:%02X:%02X:%02X", mac[0], mac[1], mac[2], mac[3], mac[4], mac[5]);
    snprintf(M.didh, sizeof M.didh, "%02X%02X%02X%02X%02X%02X", mac[0], mac[1], mac[2], mac[3], mac[4], mac[5]);
    uint8_t k[32], u[16]; rnd(k, 32); rnd(u, 16);
    for (int i = 0; i < 32; i++) snprintf(M.pk + i * 2, 3, "%02x", k[i]);
    u[6] = (uint8_t)((u[6] & 0x0F) | 0x40); u[8] = (uint8_t)((u[8] & 0x3F) | 0x80);
    snprintf(M.pi, sizeof M.pi, "%02x%02x%02x%02x-%02x%02x-%02x%02x-%02x%02x-%02x%02x%02x%02x%02x%02x",
             u[0], u[1], u[2], u[3], u[4], u[5], u[6], u[7], u[8], u[9], u[10], u[11], u[12], u[13], u[14], u[15]);
}
static int mir_open_udp(char *err, size_t en) {
    int s = socket(AF_INET, SOCK_DGRAM | SOCK_CLOEXEC | SOCK_NONBLOCK, 0), on = 1;
    if (s < 0) { snprintf(err, en, "socket: %s", strerror(errno)); return -1; }
    setsockopt(s, SOL_SOCKET, SO_REUSEADDR, &on, sizeof on);
#ifdef SO_REUSEPORT
    setsockopt(s, SOL_SOCKET, SO_REUSEPORT, &on, sizeof on);
#endif
    setsockopt(s, IPPROTO_IP, IP_PKTINFO, &on, sizeof on);
    unsigned char ttl = 255, loop = 1;
    setsockopt(s, IPPROTO_IP, IP_MULTICAST_TTL, &ttl, sizeof ttl);
    setsockopt(s, IPPROTO_IP, IP_MULTICAST_LOOP, &loop, sizeof loop);
    struct sockaddr_in a; memset(&a, 0, sizeof a); a.sin_family = AF_INET; a.sin_port = htons(5353); a.sin_addr.s_addr = htonl(INADDR_ANY);
    if (bind(s, (struct sockaddr *)&a, sizeof a) < 0) { snprintf(err, en, "port 5353: %s (the head unit's own mDNS keeps it)", strerror(errno)); close(s); return -1; }
    return s;
}
static int mir_plist[24], mir_pn;
static void mir_listen(void) {
    char taken[200] = ""; size_t to = 0; char er[160] = "";
    for (int i = 0; i < mir_pn; i++) {
        int p = mir_plist[i];
        int s = socket(AF_INET, SOCK_STREAM | SOCK_CLOEXEC | SOCK_NONBLOCK, 0), on = 1;
        if (s < 0) { snprintf(er, sizeof er, "socket: %s", strerror(errno)); break; }
        setsockopt(s, SOL_SOCKET, SO_REUSEADDR, &on, sizeof on);
        struct sockaddr_in a; memset(&a, 0, sizeof a); a.sin_family = AF_INET; a.sin_port = htons((uint16_t)p); a.sin_addr.s_addr = htonl(INADDR_ANY);
        if (bind(s, (struct sockaddr *)&a, sizeof a) == 0 && listen(s, 8) == 0) { M.tcp = s; M.port = p; break; }
        int e = errno; close(s);
        if (e == EADDRINUSE) to += (size_t)snprintf(taken + to, sizeof taken - to, "%s%d", to ? "," : "", p);
        else { snprintf(er, sizeof er, "port %d: %s", p, strerror(e)); break; }
    }
    if (M.tcp >= 0) er[0] = 0;
    char je[340]; jstr(je, sizeof je, er);
    ev("{\"ev\":\"mir_listen\",\"port\":%d,\"ok\":%s,\"err\":\"%s\",\"taken\":\"%s\"}", M.port, M.tcp >= 0 ? "true" : "false", je, taken);
}
static void opt_str(const char *line, const char *key, char *o, size_t on) {
    const char *s = strstr(line, key); if (!s) return;
    s += strlen(key); size_t k = strcspn(s, " \n"); if (!k) return; if (k >= on) k = on - 1;
    for (size_t i = 0; i < k; i++) o[i] = (s[i] >= 32 && s[i] < 127 && s[i] != '.' && s[i] != '"' && s[i] != '\\') ? s[i] : '-';
    o[k] = 0;
}

static void run_mirror(const char *line) {
    memset(&M, 0, sizeof M); M.udp = M.tcp = -1; MS.fds[0] = MS.fds[1] = -1;
    for (int i = 0; i < MIR_MAX_CL; i++) M.cl[i].fd = -1;
    snprintf(M.name, sizeof M.name, "ANIMOTION");
    opt_str(line, "name=", M.name, sizeof M.name);
    char mode[8] = "both"; opt_str(line, "mdns=", mode, sizeof mode);
    {   /* 0.2.15: the ports (ports=a,b,c) and the address phones are given (addr=IP); see the top */
        static const int DEF[] = { 5000, 5001, 6030, 6031, 9871, 9874, 9877, 7000, 7001, 7002, 7003, 7004, 7005, 7006, 7007, 7008, 7009, 7010 };
        mir_pn = 0; const char *ps = strstr(line, "ports=");
        if (ps) for (const char *q = ps + 6; *q && *q != ' ' && *q != '\n' && mir_pn < 24; ) { int v = num(q, 0); if (v > 0 && v < 65536) mir_plist[mir_pn++] = v; while (*q >= '0' && *q <= '9') q++; if (*q == ',') q++; else break; }
        if (!mir_pn) for (size_t i = 0; i < sizeof DEF / sizeof DEF[0]; i++) mir_plist[mir_pn++] = DEF[i];
    }
    const char *mi = strstr(line, "mins="); int mins = mi ? num(mi + 5, 10) : 10; if (mins < 1) mins = 1; if (mins > 30) mins = 30;
    snprintf(M.host, sizeof M.host, "%s-Car.local", M.name);
    ev("{\"ev\":\"mir_ready\",\"version\":\"" VERSION "\",\"mins\":%d}", mins);
    mir_nets(1); mir_ids();
    {   const char *as = strstr(line, "addr="); char ab[20] = "";
        if (as) { size_t k = strcspn(as + 5, " \n"); if (k < sizeof ab) { memcpy(ab, as + 5, k); ab[k] = 0; } }
        if (!ab[0] || !strcmp(ab, "auto")) { for (int i = 0; i < M.nif; i++) if (!strcmp(M.ifs[i].name, "wlan_bridge")) M.adv = M.ifs[i].a; }
        else if (strcmp(ab, "own") && inet_pton(AF_INET, ab, &M.adv) != 1) M.adv.s_addr = 0;
    }
    snprintf(M.inst, sizeof M.inst, "%s._airplay._tcp.local", M.name);
    snprintf(M.rinst, sizeof M.rinst, "%s@%s._raop._tcp.local", M.didh, M.name);
    { const char *lib = sys_lib(); struct stat st;
      int md = stat("/var/run/mDNSResponder", &st) == 0 || stat("/run/mDNSResponder", &st) == 0, av = stat("/run/avahi-daemon/socket", &st) == 0 || stat("/var/run/avahi-daemon/socket", &st) == 0;
      static char pth[2000], jp[4000]; sys_paths(pth, sizeof pth); jstr(jp, sizeof jp, pth);
      ev("{\"ev\":\"mir_sys\",\"lib\":\"%s\",\"mdnsd\":%s,\"avahi\":%s,\"paths\":\"%s\"}", lib ? lib : "", md ? "true" : "false", av ? "true" : "false", jp); }
    mir_ports(); mir_fw();                                  /* 0.2.14: what lets the phone in (before ours are open) */
    mir_listen();
    if (M.tcp >= 0) {
        char err[200] = ""; int own = 0;
        if (strcmp(mode, "sys")) {
            M.udp = mir_open_udp(err, sizeof err);
            char aa[16] = "per network"; if (M.adv.s_addr) inet_ntop(AF_INET, &M.adv, aa, sizeof aa);
            if (M.udp >= 0) { own = 1; mir_join(); ev("{\"ev\":\"mir_mdns\",\"how\":\"own\",\"ok\":true,\"err\":\"\",\"name\":\"%s\",\"addr\":\"%s\"}", M.name, aa); }
            else { char j[400]; jstr(j, sizeof j, err); ev("{\"ev\":\"mir_mdns\",\"how\":\"own\",\"ok\":false,\"err\":\"%s\"}", j); }
        }
        if ((!own && strcmp(mode, "own")) || !strcmp(mode, "both")) {
            char e2[200] = "", sn[80]; snprintf(sn, sizeof sn, own ? "%s Wi-Fi" : "%s", M.name);   /* (a name of its own beside ours) */
            if (sys_register(sn, e2, sizeof e2) < 0) { char j[400]; jstr(j, sizeof j, e2); ev("{\"ev\":\"mir_mdns\",\"how\":\"system\",\"ok\":false,\"err\":\"%s\"}", j); }
        }
    }
    const char *why = "stopped";
    if (M.tcp < 0 || (M.udp < 0 && !MS.r[0])) why = "nothing to announce with";
    else {
        double t0 = now_s(), next = t0, nets = t0 + 15; int step = 0;
        static char buf[512]; size_t bn = 0;
        for (;;) {
            double t = now_s();
            if (quit_all) { why = "the helper stopping"; break; }
            if (t - t0 > mins * 60.0) { why = "time up"; break; }
            if (M.udp >= 0 && t >= next) { mir_announce(0); step++; next = t + (step == 1 ? 1 : step == 2 ? 2 : 15); }
            if (t >= nets) { nets = t + 15; mir_nets(0); }
            struct pollfd p[4 + MIR_MAX_CL]; int np = 0, ic = -1, iu = -1, it = -1, is0 = -1, is1 = -1;
            p[np].fd = cfd; p[np].events = POLLIN; ic = np++;
            if (M.udp >= 0) { p[np].fd = M.udp; p[np].events = POLLIN; iu = np++; }
            p[np].fd = M.tcp; p[np].events = POLLIN; it = np++;
            if (MS.fds[0] >= 0) { p[np].fd = MS.fds[0]; p[np].events = POLLIN; is0 = np++; }
            if (MS.fds[1] >= 0) { p[np].fd = MS.fds[1]; p[np].events = POLLIN; is1 = np++; }
            int base = np;
            for (int i = 0; i < MIR_MAX_CL; i++) { p[np].fd = M.cl[i].fd; p[np].events = POLLIN; p[np].revents = 0; np++; }
            if (poll(p, (nfds_t)np, 200) < 0) continue;
            if (p[ic].revents) {
                ssize_t k = read(cfd, buf + bn, sizeof buf - 1 - bn);
                if (k <= 0) { why = "the app went"; break; }
                bn += (size_t)k; buf[bn] = 0;
                if (strstr(buf, "stop")) break;
                if (strchr(buf, '\n')) bn = 0;
            }
            if (iu >= 0 && p[iu].revents) for (int i = 0; i < 16; i++) { mir_udp(); struct pollfd z = { M.udp, POLLIN, 0 }; if (poll(&z, 1, 0) <= 0) break; }
            if (p[it].revents) mir_accept();
            if (is0 >= 0 && p[is0].revents) MS.proc(MS.r[0]);
            if (is1 >= 0 && p[is1].revents) MS.proc(MS.r[1]);
            for (int i = 0; i < MIR_MAX_CL; i++) {
                if (M.cl[i].fd < 0) continue;
                if (p[base + i].fd == M.cl[i].fd && p[base + i].revents) mir_cl_read(&M.cl[i]);
                else if (M.cl[i].fd >= 0 && now_s() - M.cl[i].t0 > 3) mir_cl_done(&M.cl[i]);
            }
        }
    }
    if (M.udp >= 0) { mir_announce(1); usleep(250000); mir_announce(1); close(M.udp); M.udp = -1; }
    sys_drop();
    for (int i = 0; i < MIR_MAX_CL; i++) if (M.cl[i].fd >= 0) mir_cl_done(&M.cl[i]);
    if (M.tcp >= 0) { close(M.tcp); M.tcp = -1; }
    ev("{\"ev\":\"mir_end\",\"why\":\"%s\",\"announces\":%ld,\"queries\":%ld,\"conns\":%ld}", why, M.ann, M.qs, M.conns);
}
