/*
 * sound.c (0.3.1) - the car's speakers: can the helper play sound through them? (Screen Mirroring's sound, stage 2)
 *
 * The Arcade's car checks (Dec 13 and 15) found the head unit's sound card closed to apps: EACCES on
 * /dev/snd/pcmC0D0p, no sound server, no player. The helper starts as root, so it can join the sound card's group
 * before it gives up root (xstream.c: "audio", if the head unit has one) and look with root's eyes through its root
 * reader (mirror.c fw_start: 's'). "sound_probe [beep]" reports:
 *   snd_who     {uid, groups}  the helper's own
 *   snd_cards   {cards, pcm}   /proc/asound's lists
 *   snd_dev     {list}         /dev/snd: each device, its mode, owner and group, and whether the helper may open it
 *   snd_root    {text}         as root: which processes hold the sound devices, and whether root may open them
 *   snd_alsa    {lib, names, open, err}   the head unit's libasound: its device names and "default" opened or not
 *   snd_conf    {text}         /etc/asound.conf (its first 60 lines)
 *   snd_procs   {list}         processes whose names speak of sound
 *   snd_beep    {ok, how, frames, err}   with "beep": a quiet 440 Hz for one second through the first way that opened
 *   snd_done
 * Nothing is changed on the car; the beep is the only sound.
 */
#include <dirent.h>
#include <grp.h>

static void sjson(const char *evn, const char *key, const char *val) {
    static char j[40000]; jstr(j, sizeof j, val);
    ev("{\"ev\":\"%s\",\"%s\":\"%s\"}", evn, key, j);
}
static size_t cat_file(const char *p, char *o, size_t cap, size_t n, int maxl) {
    FILE *f = fopen(p, "r"); if (!f) return n + (size_t)snprintf(o + n, cap - n, "(%s: %s)\n", p, strerror(errno));
    char l[512]; int k = 0;
    while (fgets(l, sizeof l, f) && n + 600 < cap && k++ < maxl) n += (size_t)snprintf(o + n, cap - n, "%s", l);
    fclose(f); return n;
}
/* as root (the root reader): who holds /dev/snd, and may root open each playback device */
static size_t snd_root_view(char *o, size_t cap) {
    size_t n = 0;
    DIR *pd = opendir("/proc");
    if (pd) {
        struct dirent *e;
        while ((e = readdir(pd)) && n + 400 < cap) {
            if (e->d_name[0] < '0' || e->d_name[0] > '9') continue;
            char fdd[64]; snprintf(fdd, sizeof fdd, "/proc/%s/fd", e->d_name);
            DIR *fd = opendir(fdd); if (!fd) continue;
            struct dirent *f; char held[300] = ""; size_t hn = 0;
            while ((f = readdir(fd))) {
                char lp[96], tgt[128]; snprintf(lp, sizeof lp, "%s/%s", fdd, f->d_name);
                ssize_t k = readlink(lp, tgt, sizeof tgt - 1); if (k <= 0) continue; tgt[k] = 0;
                if (!strncmp(tgt, "/dev/snd/", 9) && hn + 40 < sizeof held && !strstr(held, tgt + 9)) hn += (size_t)snprintf(held + hn, sizeof held - hn, "%s%s", hn ? "," : "", tgt + 9);
            }
            closedir(fd);
            if (hn) {
                char cp[64], comm[64] = "?"; snprintf(cp, sizeof cp, "/proc/%s/comm", e->d_name);
                FILE *c = fopen(cp, "r"); if (c) { if (fgets(comm, sizeof comm, c)) comm[strcspn(comm, "\n")] = 0; fclose(c); }
                char sp[64]; snprintf(sp, sizeof sp, "/proc/%s/status", e->d_name); int uid = -1;
                FILE *s = fopen(sp, "r"); if (s) { char l[200]; while (fgets(l, sizeof l, s)) if (!strncmp(l, "Uid:", 4)) { uid = num(l + 4 + strspn(l + 4, " \t"), -1); break; } fclose(s); }
                n += (size_t)snprintf(o + n, cap - n, "held by %s (pid %s, uid %d): %s\n", comm, e->d_name, uid, held);
            }
        }
        closedir(pd);
    }
    if (!n) n += (size_t)snprintf(o + n, cap - n, "no process holds a sound device\n");
    DIR *sd = opendir("/dev/snd");
    if (!sd) n += (size_t)snprintf(o + n, cap - n, "/dev/snd: %s\n", strerror(errno));
    if (sd) {
        struct dirent *e;
        while ((e = readdir(sd)) && n + 200 < cap) {
            size_t l = strlen(e->d_name);
            if (strncmp(e->d_name, "pcm", 3) || e->d_name[l - 1] != 'p') continue;
            char p[64]; snprintf(p, sizeof p, "/dev/snd/%s", e->d_name);
            int f = open(p, O_WRONLY | O_NONBLOCK | O_CLOEXEC);
            n += (size_t)snprintf(o + n, cap - n, "root opens %s: %s\n", e->d_name, f >= 0 ? "yes" : strerror(errno));
            if (f >= 0) close(f);
        }
        closedir(sd);
    }
    o[n] = 0; return n;
}

typedef int (*a_open_t)(void **, const char *, int, int);
typedef const char *(*a_err_t)(int);
typedef int (*a_params_t)(void *, int, int, unsigned, unsigned, int, unsigned);
typedef long (*a_write_t)(void *, const void *, unsigned long);
typedef int (*a_close_t)(void *);
typedef int (*a_hint_t)(int, const char *, void ***);
typedef char *(*a_hget_t)(const void *, const char *);
typedef int (*a_hfree_t)(void **);
typedef int (*a_recover_t)(void *, int, int);

static void run_sound_probe(const char *line) {
    int beep = strstr(line, "beep") != NULL;
    static char b[60000]; size_t n;
    {   gid_t gs[32]; int ng = getgroups(32, gs); n = (size_t)snprintf(b, sizeof b, "uid %d, groups", (int)getuid());
        for (int i = 0; i < ng && i < 32; i++) { struct group *g = getgrgid(gs[i]); n += (size_t)snprintf(b + n, sizeof b - n, " %s(%d)", g ? g->gr_name : "?", (int)gs[i]); }
        struct group *ag = getgrnam("audio"); n += (size_t)snprintf(b + n, sizeof b - n, "; the head unit's audio group: %s", ag ? "yes" : "none");
        sjson("snd_who", "text", b); }
    n = 0; n = cat_file("/proc/asound/cards", b, sizeof b, n, 40); n += (size_t)snprintf(b + n, sizeof b - n, "--\n"); n = cat_file("/proc/asound/pcm", b, sizeof b, n, 60); sjson("snd_cards", "text", b);
    {   n = 0; DIR *d = opendir("/dev/snd");
        if (!d) n += (size_t)snprintf(b + n, sizeof b - n, "/dev/snd: %s", strerror(errno));
        else {
            struct dirent *e;
            while ((e = readdir(d)) && n + 200 < sizeof b) {
                if (e->d_name[0] == '.') continue;
                char p[64]; snprintf(p, sizeof p, "/dev/snd/%s", e->d_name); struct stat st;
                if (stat(p, &st)) continue;
                struct passwd *pw = getpwuid(st.st_uid); struct group *gr = getgrgid(st.st_gid);
                size_t l = strlen(e->d_name); int play = !strncmp(e->d_name, "pcm", 3) && e->d_name[l - 1] == 'p';
                char can[80] = "";
                if (play) { int f = open(p, O_WRONLY | O_NONBLOCK | O_CLOEXEC); snprintf(can, sizeof can, ", we open it: %s", f >= 0 ? "yes" : strerror(errno)); if (f >= 0) close(f); }
                n += (size_t)snprintf(b + n, sizeof b - n, "%s %o %s:%s%s\n", e->d_name, st.st_mode & 0777, pw ? pw->pw_name : "?", gr ? gr->gr_name : "?", can);
            }
            closedir(d);
        }
        sjson("snd_dev", "text", b); }
    {   n = 0;
        if (fw_fd >= 0) {
            char q = 's'; uint8_t h[4]; size_t got = 0;
            if (write(fw_fd, &q, 1) == 1) {
                double t0 = now_s();
                while (got < 4 && now_s() - t0 < 10) { struct pollfd z = { fw_fd, POLLIN, 0 }; if (poll(&z, 1, 500) <= 0) continue; ssize_t k = read(fw_fd, h + got, 4 - got); if (k <= 0) break; got += (size_t)k; }
                size_t want = got == 4 ? ((size_t)h[0] << 24 | (size_t)h[1] << 16 | (size_t)h[2] << 8 | h[3]) : 0; if (want >= sizeof b) want = sizeof b - 1;
                while (n < want && now_s() - t0 < 10) { struct pollfd z = { fw_fd, POLLIN, 0 }; if (poll(&z, 1, 500) <= 0) continue; ssize_t k = read(fw_fd, b + n, want - n); if (k <= 0) break; n += (size_t)k; }
            }
            b[n] = 0; if (!n) snprintf(b, sizeof b, "(the root reader did not answer)");
        } else if (geteuid() == 0) snd_root_view(b, sizeof b);
        else snprintf(b, sizeof b, "(no root reader: the helper was started without root)");
        sjson("snd_root", "text", b); }
    void *al = dlopen("libasound.so.2", RTLD_NOW | RTLD_LOCAL);
    a_open_t a_open = al ? (a_open_t)dlsym(al, "snd_pcm_open") : NULL; a_err_t a_err = al ? (a_err_t)dlsym(al, "snd_strerror") : NULL;
    a_params_t a_par = al ? (a_params_t)dlsym(al, "snd_pcm_set_params") : NULL; a_write_t a_wr = al ? (a_write_t)dlsym(al, "snd_pcm_writei") : NULL;
    a_close_t a_cl = al ? (a_close_t)dlsym(al, "snd_pcm_close") : NULL; a_recover_t a_rec = al ? (a_recover_t)dlsym(al, "snd_pcm_recover") : NULL;
    a_hint_t a_hint = al ? (a_hint_t)dlsym(al, "snd_device_name_hint") : NULL; a_hget_t a_hget = al ? (a_hget_t)dlsym(al, "snd_device_name_get_hint") : NULL; a_hfree_t a_hfree = al ? (a_hfree_t)dlsym(al, "snd_device_name_free_hint") : NULL;
    const char *okname = NULL; static char names[4000]; size_t nn = 0; names[0] = 0;
    {   n = 0;
        if (!al) n += (size_t)snprintf(b + n, sizeof b - n, "no libasound.so.2: %s", dlerror() ? dlerror() : "not found");
        else if (!a_open || !a_err) n += (size_t)snprintf(b + n, sizeof b - n, "libasound without snd_pcm_open");
        else {
            if (a_hint && a_hget && a_hfree) {
                void **hints = NULL;
                if (a_hint(-1, "pcm", &hints) == 0 && hints) {
                    for (void **h = hints; *h && nn + 100 < sizeof names; h++) { char *nm = a_hget(*h, "NAME"), *io = a_hget(*h, "IOID"); if (nm) { if (!io || strcmp(io, "Input")) nn += (size_t)snprintf(names + nn, sizeof names - nn, "%s%s", nn ? ", " : "", nm); free(nm); } free(io); }
                    a_hfree(hints);
                }
            }
            n += (size_t)snprintf(b + n, sizeof b - n, "names: %s\n", nn ? names : "(none)");
            static const char *TRY[] = { "default", "plug:dmix", "dmix", "plughw:0,0", "hw:0,0", NULL };
            for (int i = 0; TRY[i]; i++) {
                void *pcm = NULL; int r = a_open(&pcm, TRY[i], 0 /* playback */, 1 /* non-blocking */);
                n += (size_t)snprintf(b + n, sizeof b - n, "open %s: %s\n", TRY[i], r == 0 ? "yes" : a_err(r));
                if (r == 0) { if (!okname) okname = TRY[i]; a_cl(pcm); }
            }
        }
        sjson("snd_alsa", "text", b); }
    n = 0; n = cat_file("/etc/asound.conf", b, sizeof b, n, 60); sjson("snd_conf", "text", b);
    {   n = 0; DIR *pd = opendir("/proc");
        if (pd) { struct dirent *e;
            while ((e = readdir(pd)) && n + 200 < sizeof b) {
                if (e->d_name[0] < '0' || e->d_name[0] > '9') continue;
                char cp[64], comm[64] = ""; snprintf(cp, sizeof cp, "/proc/%s/comm", e->d_name);
                FILE *c = fopen(cp, "r"); if (!c) continue; if (fgets(comm, sizeof comm, c)) comm[strcspn(comm, "\n")] = 0; fclose(c);
                char lc[64]; size_t k = 0; for (; comm[k] && k < sizeof lc - 1; k++) lc[k] = (char)((comm[k] >= 'A' && comm[k] <= 'Z') ? comm[k] + 32 : comm[k]); lc[k] = 0;
                if (strstr(lc, "audio") || strstr(lc, "snd") || strstr(lc, "sound") || strstr(lc, "pulse") || strstr(lc, "pipewire") || strstr(lc, "asound") || strstr(lc, "tone") || strstr(lc, "mixer") || strstr(lc, "amp"))
                    n += (size_t)snprintf(b + n, sizeof b - n, "%s(%s) ", comm, e->d_name);
            }
            closedir(pd); }
        sjson("snd_procs", "text", n ? b : "(none)"); }
    if (beep) {
        int ok = 0; long frames = 0; char err[200] = "nothing opened";
        if (okname && a_par && a_wr) {
            void *pcm = NULL; int r = a_open(&pcm, okname, 0, 1);
            if (r == 0 && (r = a_par(pcm, 2 /* S16_LE */, 3 /* RW interleaved */, 2, 48000, 1, 200000)) == 0) {
                static int16_t buf[480 * 2]; double ph = 0; double t0 = now_s();
                while (frames < 48000 && now_s() - t0 < 3) {
                    for (int i = 0; i < 480; i++) { int16_t v = (int16_t)(sin(ph) * 3000 * (frames + i < 2400 ? (frames + i) / 2400.0 : frames + i > 45600 ? (48000 - frames - i) / 2400.0 : 1)); buf[2 * i] = buf[2 * i + 1] = v; ph += 2 * M_PI * 440 / 48000; }
                    long w = a_wr(pcm, buf, 480);
                    if (w == -11 /* EAGAIN */) { usleep(5000); continue; }
                    if (w < 0) { if (a_rec && a_rec(pcm, (int)w, 1) == 0) continue; snprintf(err, sizeof err, "write: %s", a_err((int)w)); break; }
                    frames += w;
                }
                usleep(300000); ok = frames >= 48000; if (ok) err[0] = 0;
            } else snprintf(err, sizeof err, "%s: %s", okname, a_err(r));
            if (pcm) a_cl(pcm);
        }
        char je[400]; jstr(je, sizeof je, err);
        ev("{\"ev\":\"snd_beep\",\"ok\":%s,\"how\":\"%s\",\"frames\":%ld,\"err\":\"%s\"}", ok ? "true" : "false", okname ? okname : "", frames, je);
    }
    if (al) dlclose(al);
    ev("{\"ev\":\"snd_done\",\"version\":\"" VERSION "\"}");
}
