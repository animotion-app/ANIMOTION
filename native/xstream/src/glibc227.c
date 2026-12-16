/*
 * glibc227.c - lets a program built on a new glibc (2.39 here) run on the head unit's glibc 2.27 (animotion-xstream's
 * stream mode, which links libdatachannel, OpenSSL and libstdc++ statically). tools/build_stream.sh renames every
 * reference these libraries make to a glibc symbol newer than 2.27 (objcopy --redefine-sym name=xs_name); this file
 * defines each xs_name: a jump to the same function at its old version (pthread_*, dl*: GLIBC_2.2.5, which 2.27 has in
 * libpthread / libdl and newer glibcs keep as compatibility versions), or a stand-in for what 2.27 lacks.
 */
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <link.h>
#include <pthread.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <time.h>
#include <unistd.h>
#include <sys/syscall.h>

/* jumps to the old versions (all arguments passed on unchanged) */
#define JMPV(n, v) __asm__(".symver xs_real_" #n "," #n "@" v "\n.text\n.globl xs_" #n "\n.type xs_" #n ",@function\nxs_" #n ":\n  jmp *xs_real_" #n "@GOTPCREL(%rip)\n");
#define JMP(n) JMPV(n, "GLIBC_2.2.5")
JMP(pthread_create) JMP(pthread_detach) JMP(pthread_join) JMP(pthread_getspecific) JMP(pthread_setspecific)
JMP(pthread_key_create) JMP(pthread_key_delete) JMP(__pthread_key_create) JMP(pthread_once) JMP(pthread_mutex_trylock)
JMP(pthread_mutexattr_destroy) JMP(pthread_mutexattr_init) JMP(pthread_mutexattr_settype)
JMP(pthread_rwlock_destroy) JMP(pthread_rwlock_init) JMP(pthread_rwlock_rdlock) JMP(pthread_rwlock_tryrdlock)
JMP(pthread_rwlock_unlock) JMP(pthread_rwlock_wrlock) JMP(pthread_rwlockattr_destroy) JMP(pthread_rwlockattr_init)
JMP(pthread_attr_setstacksize) JMPV(pthread_setname_np, "GLIBC_2.12") JMP(pthread_kill) JMP(pthread_sigmask) JMP(pthread_getattr_np)
JMP(pthread_attr_getstack) JMPV(pthread_condattr_setclock, "GLIBC_2.3.3") JMP(pthread_attr_setdetachstate) JMP(pthread_cancel)
JMP(dlopen) JMP(dlsym) JMP(dlerror) JMP(dlclose) JMP(dladdr) JMP(dlvsym) JMP(sem_init) JMP(sem_post) JMP(sem_wait)
JMP(sem_destroy) JMP(sem_timedwait) JMP(sem_trywait)
/* (pthread_cond_*: their versions are GLIBC_2.3.2 in both, nothing to do; pthread_cond_clockwait is below) */

/* stat and fstat: 2.27 exports them as __xstat / __fxstat (version 1) */
extern int xs_real___xstat(int, const char *, struct stat *);
extern int xs_real___fxstat(int, int, struct stat *);
extern int xs_real___lxstat(int, const char *, struct stat *);
__asm__(".symver xs_real___xstat,__xstat@GLIBC_2.2.5");
__asm__(".symver xs_real___fxstat,__fxstat@GLIBC_2.2.5");
__asm__(".symver xs_real___lxstat,__lxstat@GLIBC_2.2.5");
int xs_stat(const char *p, struct stat *b) { return xs_real___xstat(1, p, b); }
int xs_stat64(const char *p, struct stat *b) { return xs_real___xstat(1, p, b); }
int xs_lstat(const char *p, struct stat *b) { return xs_real___lxstat(1, p, b); }
int xs_lstat64(const char *p, struct stat *b) { return xs_real___lxstat(1, p, b); }
int xs_fstat(int fd, struct stat *b) { return xs_real___fxstat(1, fd, b); }
int xs_fstat64(int fd, struct stat *b) { return xs_real___fxstat(1, fd, b); }

/* C23's strtol and friends (2.38): the same but for 0b prefixes, which nothing here reads */
extern long xs_real_strtol(const char *, char **, int);
extern unsigned long xs_real_strtoul(const char *, char **, int);
extern long long xs_real_strtoll(const char *, char **, int);
extern unsigned long long xs_real_strtoull(const char *, char **, int);
__asm__(".symver xs_real_strtol,strtol@GLIBC_2.2.5");
__asm__(".symver xs_real_strtoul,strtoul@GLIBC_2.2.5");
__asm__(".symver xs_real_strtoll,strtoll@GLIBC_2.2.5");
__asm__(".symver xs_real_strtoull,strtoull@GLIBC_2.2.5");
long xs___isoc23_strtol(const char *s, char **e, int b) { return xs_real_strtol(s, e, b); }
unsigned long xs___isoc23_strtoul(const char *s, char **e, int b) { return xs_real_strtoul(s, e, b); }
long long xs___isoc23_strtoll(const char *s, char **e, int b) { return xs_real_strtoll(s, e, b); }
unsigned long long xs___isoc23_strtoull(const char *s, char **e, int b) { return xs_real_strtoull(s, e, b); }

/* libstdc++ reads it to skip atomics in a single-threaded program: 0, never single-threaded (always safe) */
char xs___libc_single_threaded = 0;

/* arc4random (2.36): from the kernel */
static void fill(void *p, size_t n) {
    unsigned char *b = p;
    while (n) { long r = syscall(SYS_getrandom, b, n, 0); if (r > 0) { b += r; n -= (size_t)r; } else if (errno != EINTR) break; }
}
unsigned int xs_arc4random(void) { unsigned int v = 0; fill(&v, sizeof v); return v; }
void xs_arc4random_buf(void *p, size_t n) { fill(p, n); }
unsigned int xs_arc4random_uniform(unsigned int up) { if (up < 2) return 0; unsigned int min = -up % up, r; do r = xs_arc4random(); while (r < min); return r % up; }

/* pthread_cond_clockwait (2.30): a monotonic deadline turned into a realtime one */
extern int xs_real_pthread_cond_timedwait2(pthread_cond_t *, pthread_mutex_t *, const struct timespec *);
__asm__(".symver xs_real_pthread_cond_timedwait2,pthread_cond_timedwait@GLIBC_2.3.2");
int xs_pthread_cond_clockwait(pthread_cond_t *c, pthread_mutex_t *m, clockid_t clk, const struct timespec *abs) {
    struct timespec t = *abs;
    if (clk != CLOCK_REALTIME) {
        struct timespec now_c, now_r; clock_gettime(clk, &now_c); clock_gettime(CLOCK_REALTIME, &now_r);
        long long ns = (long long)(abs->tv_sec - now_c.tv_sec) * 1000000000LL + (abs->tv_nsec - now_c.tv_nsec);
        if (ns < 0) ns = 0;
        long long r = (long long)now_r.tv_sec * 1000000000LL + now_r.tv_nsec + ns;
        t.tv_sec = r / 1000000000LL; t.tv_nsec = r % 1000000000LL;
    }
    return xs_real_pthread_cond_timedwait2(c, m, &t);
}

/* _dl_find_object (2.35), which libgcc's unwinder asks for (C++ exceptions): the loaded object holding the address,
 * from dl_iterate_phdr (2.2.5) */
extern int xs_real_dl_iterate_phdr2(int (*)(struct dl_phdr_info *, size_t, void *), void *);
__asm__(".symver xs_real_dl_iterate_phdr2,dl_iterate_phdr@GLIBC_2.2.5");
struct xs_dlfo { unsigned long long flags; void *start, *end; void *map; void *eh; };
struct xs_find { unsigned long pc; struct xs_dlfo *o; int found; };
static int find_cb(struct dl_phdr_info *in, size_t sz, void *d) {
    struct xs_find *f = d; unsigned long lo = ~0UL, hi = 0; int hit = 0; void *eh = NULL;
    for (int i = 0; i < in->dlpi_phnum; i++) {
        const ElfW(Phdr) *p = &in->dlpi_phdr[i];
        if (p->p_type == PT_LOAD) {
            unsigned long a = in->dlpi_addr + p->p_vaddr, b = a + p->p_memsz;
            if (a < lo) lo = a;
            if (b > hi) hi = b;
            if (f->pc >= a && f->pc < b) hit = 1;
        } else if (p->p_type == PT_GNU_EH_FRAME) eh = (void *)(in->dlpi_addr + p->p_vaddr);
    }
    if (!hit) return 0;
    f->o->flags = 0; f->o->start = (void *)lo; f->o->end = (void *)hi; f->o->map = NULL; f->o->eh = eh; f->found = 1;
    return 1;
}
int xs__dl_find_object(void *pc, struct xs_dlfo *o) {
    struct xs_find f = { (unsigned long)pc, o, 0 };
    xs_real_dl_iterate_phdr2(find_cb, &f);
    return f.found ? 0 : -1;
}
