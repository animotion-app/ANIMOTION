/*
 * mirplay.c (0.3.0) - Screen Mirroring: the owner's iPhone screen on the centre screen.
 *
 * The Screen Mirroring test (mirror.c, 0.2.13-0.2.15) found the way in on the owner's car (Dec 25): announced by
 * multicast DNS over his hotspot, with the car's own Wi-Fi address (wlan_bridge), on a port that Wi-Fi's firewall lets
 * a phone reach (5000): the phone connected. This mode runs the receiver:
 *
 *   - animotion-mirror (native/mirror, GPL-3.0: UxPlay's protocol library), installed beside this program, started
 *     here as a child as this program's own uid; it talks the iPhone's protocol and hands back the screen's H.264
 *     frames (stdout, framed 'AMV1') and its events (fd 3, JSON lines). Separate programs, only pipes between them.
 *   - our own announcer (mirror.c), with the child's TXT records and server port;
 *   - each frame to the hardware decoder and the renderer's frame file, as Xbox's (stream.c: au_add, au_done).
 *
 * On the socket: "mirror_play [name=ANIMOTION] [addr=IP] [size=WxH] [nv12] [bars=0] [fill=0|1|2] [aspect=N]", then
 * "bars 0|1", "fill 0|1|2", "aspect N" and "stop" (0.3.1: black bars round the phone's screen cut off; 0.3.2: fill 0 the
 * phone's shape, 1 zoomed to the screen's shape (aspect, w/h x1000: its top and bottom cut), 2 stretched to it). Lines back:
 *   mp_ready {version, ports, key}   mp {m: <the child's event>}   video {path, w, h, ...} (as a stream's)
 *   mp_stats {frames, shown, fps, kbps, bad}   mp_end {why, frames}   error {text}
 * No Park check here (the owner, Dec 25: leave it out until he asks).
 */

static const unsigned short MP_TCP[] = { 5000, 5001, 6030, 6031, 9871, 9874, 9877 };   /* (allowed on the car's Wi-Fi) */
static const unsigned short MP_UDP[] = { 9873, 6004, 6003, 9870, 9876 };
static int port_free(unsigned short p, int udp) {
    int s = socket(AF_INET, (udp ? SOCK_DGRAM : SOCK_STREAM) | SOCK_CLOEXEC, 0), on = 1; if (s < 0) return 0;
    setsockopt(s, SOL_SOCKET, SO_REUSEADDR, &on, sizeof on);
    struct sockaddr_in a; memset(&a, 0, sizeof a); a.sin_family = AF_INET; a.sin_port = htons(p); a.sin_addr.s_addr = htonl(INADDR_ANY);
    int ok = bind(s, (struct sockaddr *)&a, sizeof a) == 0; close(s); return ok;
}
static int b64dec_n(const char *s, uint8_t *o, int max) { return b64dec(s, o, max); }
/* a value of a flat JSON line: "key":"..." or "key":number */
static int jget(const char *l, const char *key, char *o, size_t on) {
    char k[40]; snprintf(k, sizeof k, "\"%s\":", key);
    const char *p = strstr(l, k); if (!p) return -1;
    p += strlen(k); size_t n = 0;
    if (*p == '"') { p++; while (*p && *p != '"' && n + 1 < on) { if (*p == '\\' && p[1]) p++; o[n++] = *p++; } }
    else while (*p && *p != ',' && *p != '}' && n + 1 < on) o[n++] = *p++;
    o[n] = 0; return 0;
}

static void run_mirror_play(const char *line) {
    /* the decoder, as a stream's (stream.c), without its WebRTC */
    memset(&S, 0, sizeof S); pthread_mutex_init(&S.mu, NULL);
    S.nv12 = strstr(line, "nv12") != NULL;
    { const char *k = strstr(line, "wide="); if (k) { int v = atoi(k + 5); S.wide = v < 100 ? 100 : v > 200 ? 200 : v; } }
    S.crop_on = 1;                                  /* 0.3.1: the picture cut (stream.c); 0.3.2: bars=0|1, fill=0|1|2, aspect=W/H x1000 */
    S.bars = strstr(line, "crop=0") == NULL && strstr(line, "bars=0") == NULL;
    { const char *k = strstr(line, "fill="); S.fill = k ? atoi(k + 5) : 0; if (S.fill < 0 || S.fill > 2) S.fill = 0; }
    { const char *k = strstr(line, "aspect="); S.aspect = k ? atoi(k + 7) : 2535; if (S.aspect < 500 || S.aspect > 5000) S.aspect = 2535; }
    S.au_cap = 1 << 22; S.au = malloc(S.au_cap); S.q = calloc(4, sizeof *S.q);
    if (!S.au || !S.q || pipe2(S.wake, O_NONBLOCK | O_CLOEXEC) < 0) { ev_error("out of memory"); free(S.au); free(S.q); return; }
    S.t0 = now_s(); S.stat_at = S.t0; S.on = 1; S.need_key = 1;
    if (hw_session(&S.d, 1) == 0) { S.dec_ok = 1; S.dec_hw = 1; }
    else {
        char e1[256]; snprintf(e1, sizeof e1, "%s", S.d.err);
        if (S.d.close) S.d.close(&S.d);
        memset(&S.d, 0, sizeof S.d);
        if (sw_open(&S.d) == 0) { S.dec_ok = 1; char j[600]; jstr(j, sizeof j, e1); ev("{\"ev\":\"decoder\",\"dec\":\"software\",\"ok\":true,\"note\":\"no hardware decoder: %s\"}", j); }
        else { char j[600], t[600]; snprintf(t, sizeof t, "no decoder: hardware: %s; software: %s", e1, S.d.err); jstr(j, sizeof j, t); ev("{\"ev\":\"error\",\"text\":\"%s\"}", j); }
    }
    /* the announcer (mirror.c), its names and the address phones are given */
    memset(&M, 0, sizeof M); M.udp = M.tcp = -1; MS.fds[0] = MS.fds[1] = -1;
    for (int i = 0; i < MIR_MAX_CL; i++) M.cl[i].fd = -1;
    snprintf(M.name, sizeof M.name, "ANIMOTION"); opt_str(line, "name=", M.name, sizeof M.name);
    snprintf(M.host, sizeof M.host, "%s-Car.local", M.name);
    mir_nets(1); mir_ids();
    {   const char *as = strstr(line, "addr="); char ab[20] = "";
        if (as) { size_t k = strcspn(as + 5, " \n"); if (k < sizeof ab) { memcpy(ab, as + 5, k); ab[k] = 0; } }
        if (!ab[0] || !strcmp(ab, "auto")) { for (int i = 0; i < M.nif; i++) if (!strcmp(M.ifs[i].name, "wlan_bridge")) M.adv = M.ifs[i].a; }
        else if (strcmp(ab, "own") && inet_pton(AF_INET, ab, &M.adv) != 1) M.adv.s_addr = 0;
    }
    snprintf(M.inst, sizeof M.inst, "%s._airplay._tcp.local", M.name);
    snprintf(M.rinst, sizeof M.rinst, "%s@%s._raop._tcp.local", M.didh, M.name);
    /* the ports: free ones the car's Wi-Fi lets in */
    unsigned short tp[2] = { 0, 0 }, up[3] = { 0, 0, 0 }; int nt = 0, nu = 0;
    for (size_t i = 0; i < sizeof MP_TCP / sizeof MP_TCP[0] && nt < 2; i++) if (port_free(MP_TCP[i], 0)) tp[nt++] = MP_TCP[i];
    for (size_t i = 0; i < sizeof MP_UDP / sizeof MP_UDP[0] && nu < 3; i++) if (port_free(MP_UDP[i], 1)) up[nu++] = MP_UDP[i];
    char size[16] = "1920x1080"; { const char *z = strstr(line, "size="); if (z) { size_t k = strcspn(z + 5, " \n"); if (k && k < sizeof size) { memcpy(size, z + 5, k); size[k] = 0; } } }
    /* the receiver beside this program */
    char exe[512]; ssize_t xn = readlink("/proc/self/exe", exe, sizeof exe - 24);
    if (xn > 0) { exe[xn] = 0; char *sl = strrchr(exe, '/'); if (sl) strcpy(sl + 1, "animotion-mirror"); } else snprintf(exe, sizeof exe, "animotion-mirror");
    const char *ov = getenv("XS_MIRROR_BIN"); if (ov) snprintf(exe, sizeof exe, "%s", ov);
    char key[80] = "/tmp/animotion-mirror-key.pem";
    { int f = open("/tmp/.animotion-mirror-w", O_WRONLY | O_CREAT | O_CLOEXEC, 0600); if (f < 0) key[0] = 0; else { close(f); unlink("/tmp/.animotion-mirror-w"); } }
    char tcps[16], udps[24], macs[24];
    snprintf(tcps, sizeof tcps, "%u,%u", tp[1], tp[0]); snprintf(udps, sizeof udps, "%u,%u,%u", up[0], up[1], up[2]); snprintf(macs, sizeof macs, "%s", M.did);
    const char *why = "stopped"; pid_t kid = -1; int pin[2] = { -1, -1 }, pvid[2] = { -1, -1 }, pev[2] = { -1, -1 };
    if (nt < 2 || nu < 3) { why = "no free ports the car's Wi-Fi allows"; goto out; }
    if (access(exe, X_OK)) { char j[600]; jstr(j, sizeof j, exe); ev("{\"ev\":\"error\",\"text\":\"the receiver is not installed: %s\"}", j); why = "no receiver"; goto out; }
    if (pipe2(pin, O_CLOEXEC) < 0 || pipe2(pvid, O_CLOEXEC) < 0 || pipe2(pev, O_CLOEXEC) < 0) { why = "no pipes"; goto out; }
    kid = fork();
    if (kid == 0) {
        dup2(pin[0], 0); dup2(pvid[1], 1); dup2(pev[1], 3);
        for (int fd = 4; fd < 1024; fd++) close(fd);
        const char *argv[] = { exe, "--name", M.name, "--mac", macs, "--tcp", tcps, "--udp", udps, "--key", key, "--size", size,
                               strstr(line, "noaudio") ? "--noaudio" : "-q", verbose ? "-v" : NULL, NULL };   /* 0.3.2: noaudio (the sound left on CarPlay) */
        execv(exe, (char *const *)argv); _exit(127);
    }
    close(pin[0]); pin[0] = -1; close(pvid[1]); pvid[1] = -1; close(pev[1]); pev[1] = -1;
    if (kid < 0) { why = "could not start the receiver"; goto out; }
    fcntl(pvid[0], F_SETFL, O_NONBLOCK); fcntl(pev[0], F_SETFL, O_NONBLOCK);
    ev("{\"ev\":\"mp_ready\",\"version\":\"" VERSION "\",\"tcp\":\"%s\",\"udp\":\"%s\",\"key\":%s}", tcps, udps, key[0] ? "true" : "false");
    {
        char err[200] = ""; M.udp = mir_open_udp(err, sizeof err);
        if (M.udp >= 0) mir_join(); else { char j[400]; jstr(j, sizeof j, err); ev("{\"ev\":\"error\",\"text\":\"announcing: %s\"}", j); }
        static uint8_t vb[1 << 23]; size_t vn = 0; static char eb[16384]; size_t en = 0;
        int ready = 0; double next = 0, nets = now_s() + 15; int step = 0; static char buf[512]; size_t bn = 0;
        long shown0 = 0, bytes = 0, bytes0 = 0, bad = 0; double st = now_s();
        for (;;) {
            if (quit_all) { why = "the helper stopping"; break; }
            double t = now_s();
            if (ready && M.udp >= 0 && t >= next) { mir_announce(0); step++; next = t + (step == 1 ? 1 : step == 2 ? 2 : 15); }
            if (t >= nets) { nets = t + 15; mir_nets(0); }
            if (t - st >= 2) {
                double dt = t - st; long sh = S.frames - shown0;
                ev("{\"ev\":\"mp_stats\",\"frames\":%ld,\"shown\":%ld,\"fps\":%.1f,\"kbps\":%.0f,\"bad\":%ld,\"dropped\":%ld,\"dec_ms\":%.1f}", S.aus, S.frames, sh / dt, (bytes - bytes0) * 8 / dt / 1000, bad, S.dropped, S.aus ? S.dec_ms / (S.aus ? S.aus : 1) : 0.0);
                shown0 = S.frames; bytes0 = bytes; st = t;
            }
            struct pollfd p[4]; int np = 0;
            p[np].fd = cfd; p[np].events = POLLIN; np++;
            p[np].fd = pvid[0]; p[np].events = POLLIN; np++;
            p[np].fd = pev[0]; p[np].events = POLLIN; np++;
            if (M.udp >= 0) { p[np].fd = M.udp; p[np].events = POLLIN; np++; }
            if (poll(p, (nfds_t)np, 100) < 0) continue;
            if (p[0].revents) {
                ssize_t k = read(cfd, buf + bn, sizeof buf - 1 - bn);
                if (k <= 0) { why = "the app went"; break; }
                bn += (size_t)k; buf[bn] = 0;
                if (strstr(buf, "stop")) break;
                { char *w = strstr(buf, "wide "); if (w) { int v = atoi(w + 5); S.wide = v < 100 ? 100 : v > 200 ? 200 : v; } }
                { char *c = strstr(buf, "bars "); if (c) { S.bars = atoi(c + 5) != 0; S.crop_sw = 0; } }
                { char *c = strstr(buf, "fill "); if (c) { int v = atoi(c + 5); S.fill = v < 0 || v > 2 ? 0 : v; } }
                { char *c = strstr(buf, "aspect "); if (c) { int v = atoi(c + 7); if (v >= 500 && v <= 5000) S.aspect = v; } }
                if (strchr(buf, '\n')) bn = 0;
            }
            if (p[2].revents) {
                for (;;) {
                    ssize_t k = read(pev[0], eb + en, sizeof eb - 1 - en);
                    if (k <= 0) { if (k == 0) { why = "the receiver ended"; goto done; } break; }
                    en += (size_t)k; eb[en] = 0;
                    char *nl;
                    while ((nl = memchr(eb, '\n', en))) {
                        *nl = 0;
                        if (strstr(eb, "\"ev\":\"txt\"")) {
                            char w[16] = "", tx[2200] = "", pt[8] = "";
                            jget(eb, "what", w, sizeof w); jget(eb, "txt", tx, sizeof tx); jget(eb, "port", pt, sizeof pt);
                            if (!strcmp(w, "airplay")) M.txa_n = b64dec_n(tx, M.txa, sizeof M.txa); else M.txr_n = b64dec_n(tx, M.txr, sizeof M.txr);
                            M.port = atoi(pt);
                        } else {
                            if (strstr(eb, "\"ev\":\"ready\"") && M.txa_n > 0 && M.txr_n > 0) { ready = 1; next = now_s(); }
                            if (strstr(eb, "\"ev\":\"conn\"") || strstr(eb, "\"ev\":\"video_reset\"")) S.need_key = 1;
                            ev("{\"ev\":\"mp\",\"m\":%s}", eb);
                        }
                        size_t used = (size_t)(nl - eb) + 1; memmove(eb, nl + 1, en - used); en -= used; eb[en] = 0;
                    }
                    if (en >= sizeof eb - 1) en = 0;
                }
            }
            if (p[1].revents) {
                for (;;) {
                    ssize_t k = read(pvid[0], vb + vn, sizeof vb - vn);
                    if (k <= 0) { if (k == 0) { why = "the receiver ended"; goto done; } break; }
                    vn += (size_t)k;
                    for (;;) {                          /* 'AMV1', u32 length, u32 flags, the frame */
                        if (vn < 12) break;
                        if (memcmp(vb, "AMV1", 4)) { ev_error("mirror: the receiver's frames are out of step"); vn = 0; break; }
                        size_t n = (size_t)vb[4] << 24 | (size_t)vb[5] << 16 | (size_t)vb[6] << 8 | vb[7];
                        uint32_t fl = (uint32_t)vb[8] << 24 | (uint32_t)vb[9] << 16 | (uint32_t)vb[10] << 8 | vb[11];
                        if (n > sizeof vb - 12) { ev_error("mirror: a frame too big"); vn = 0; break; }
                        if (vn < 12 + n) break;
                        bytes += (long)n;
                        if (fl & 1) { bad++; S.need_key = 1; }
                        else if (S.dec_ok) {
                            if (S.au_n + n + 4 > S.au_cap) S.au_n = 0;
                            memcpy(S.au + S.au_n, vb + 12, n); S.au_n += n;   /* (already with its start codes) */
                            au_done();
                        }
                        memmove(vb, vb + 12 + n, vn - 12 - n); vn -= 12 + n;
                    }
                    if (vn == sizeof vb) vn = 0;
                }
            }
            if (M.udp >= 0 && np > 3 && p[3].revents) for (int i = 0; i < 16; i++) { mir_udp(); struct pollfd z = { M.udp, POLLIN, 0 }; if (poll(&z, 1, 0) <= 0) break; }
        }
    done:;
    }
out:
    if (M.udp >= 0) { if (M.txa_n) { mir_announce(1); usleep(250000); mir_announce(1); } close(M.udp); M.udp = -1; }
    if (kid > 0) {
        if (pin[1] >= 0) { if (write(pin[1], "stop\n", 5) < 0) { /* gone */ } }
        int stv = 0; double t0 = now_s();
        while (waitpid(kid, &stv, WNOHANG) == 0) { if (now_s() - t0 > 3) { kill(kid, SIGKILL); waitpid(kid, &stv, 0); break; } usleep(50000); }
    }
    for (int i = 0; i < 2; i++) { if (pin[i] >= 0) close(pin[i]); if (pvid[i] >= 0) close(pvid[i]); if (pev[i] >= 0) close(pev[i]); }
    if (S.dec_ok && S.d.close) S.d.close(&S.d);
    if (S.v_open) vf_close(&S.v);
    free(S.au); S.au = NULL; free(S.q); S.q = NULL; close(S.wake[0]); close(S.wake[1]); S.on = 0;
    ev("{\"ev\":\"mp_end\",\"why\":\"%s\",\"frames\":%ld,\"shown\":%ld}", why, S.aus, S.frames);
}
