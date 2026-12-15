/* ANIMOTION Arcade: the small front end that runs mGBA's Game Boy Advance core inside WebAssembly.
 * mGBA (c) 2013-2023 Jeffrey Pfau and contributors, Mozilla Public License 2.0 (https://mgba.io, its source is unchanged;
 * this file is ours). The car's JavaScript (gba_wasm.js) calls these:
 *   gba_alloc(n) / gba_free(p)        memory for a game or a save, inside the module
 *   gba_load(rom, n, save, saveN) -> 1 | 0   start a game (the module keeps the rom) with its battery save (or none);
 *                                     mGBA's own BIOS replacement, no BIOS file
 *   gba_frame(draw)                   one console frame (1/59.73 s); draw: the picture into gba_video() (0: skipped)
 *   gba_keys(k)                       the buttons held: bit 0 A, 1 B, 2 Select, 3 Start, 4 Right, 5 Left, 6 Up, 7 Down, 8 R, 9 L
 *   gba_video()         -> RGBA       240 x 160, 4 bytes a pixel (alpha 255)
 *   gba_state_size(), gba_state_save(buf), gba_state_load(buf)    the whole machine, for "carry on where you left off"
 *   gba_sram(&p) -> n                                              the game's own battery save, as it is now */
#include <mgba/core/core.h>
#include <mgba/gba/core.h>
#include <mgba/core/blip_buf.h>
#include <mgba-util/vfs.h>
#include <mgba/internal/gba/gba.h>
#include <mgba/core/log.h>
#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define EXPORT(name) __attribute__((export_name(#name)))

static struct mCore* core = NULL;

/* mGBA's log: without a logger it prints every line, and at its info level that is each BIOS call a game makes (about
 * 1,300 lines a second for Super Mario Advance 2 on the car, which filled the Arcade's log in 2 s). Only errors are
 * kept, at most 40 a game. */
static int logged = 0;
static void quietLog(struct mLogger* l, int category, enum mLogLevel level, const char* format, va_list args) {
	(void) l;
	if (!(level & (mLOG_FATAL | mLOG_ERROR)) || logged >= 40) return;
	logged++;
	printf("%s: ", mLogCategoryName(category));
	vprintf(format, args);
	printf("\n");
	fflush(stdout);
}
static struct mLogger quiet = { .log = quietLog, .filter = NULL };
static color_t* video = NULL;
static unsigned vw = 240, vh = 160;
static int sound = 0;
#define SOUND_RATE 16000

EXPORT(gba_alloc) void* gba_alloc(size_t n) { return malloc(n); }
EXPORT(gba_free) void gba_free(void* p) { free(p); }

EXPORT(gba_load) int gba_load(void* rom, size_t n, const void* save, size_t saveN) {
	if (core) { core->deinit(core); core = NULL; }
	mLogSetDefaultLogger(&quiet);
	logged = 0;
	core = GBACoreCreate();
	if (!core || !core->init(core)) return 0;
	mCoreInitConfig(core, NULL);
	core->desiredVideoDimensions(core, &vw, &vh);
	if (!video) video = malloc(256 * 256 * sizeof(color_t));
	core->setVideoBuffer(core, video, vw);
	core->setAudioBufferSize(core, 2048);
	struct VFile* vf = VFileFromMemory(rom, n);
	if (!vf || !core->loadROM(core, vf)) return 0;
	/* the game's battery save lives in memory here (a copy of the one given, or empty): the type is found as it plays */
	core->loadSave(core, VFileMemChunk(saveN ? save : NULL, saveN));
	core->reset(core);
	/* the sound, when the Arcade asks for it (0.10.6): mGBA's band-limited resampler straight to the rate it streams */
	blip_set_rates(core->getAudioChannel(core, 0), core->frequency(core), SOUND_RATE);
	blip_set_rates(core->getAudioChannel(core, 1), core->frequency(core), SOUND_RATE);
	return 1;
}

EXPORT(gba_frame) void gba_frame(int draw) {
	if (!core) return;
	((struct GBA*) core->board)->video.frameskipCounter = draw ? 0 : 1;
	core->runFrame(core);
	/* the frame's sound: kept for gba_audio() when a phone listens, else let go, so the buffers never fill */
	if (!sound) {
		blip_clear(core->getAudioChannel(core, 0));
		blip_clear(core->getAudioChannel(core, 1));
	}
}

/* Sound (0.10.6, the owner: "i want retro audio"): gba_sound(1) keeps each frame's samples, gba_audio() hands them over
 * as one channel (left and right mixed), 16-bit, SOUND_RATE a second; at most 1024 at a time (about 4 frames). */
static int16_t stereo[2048], mono[1024];
EXPORT(gba_sound) void gba_sound(int on) {
	sound = on;
	if (core) { blip_clear(core->getAudioChannel(core, 0)); blip_clear(core->getAudioChannel(core, 1)); }
}
EXPORT(gba_audio) int16_t* gba_audio(void) { return mono; }
EXPORT(gba_audio_read) int gba_audio_read(void) {
	if (!core) return 0;
	int n = blip_samples_avail(core->getAudioChannel(core, 0));
	if (n > 1024) n = 1024;
	if (n <= 0) return 0;
	blip_read_samples(core->getAudioChannel(core, 0), stereo, n, 1);
	blip_read_samples(core->getAudioChannel(core, 1), stereo + 1, n, 1);
	for (int i = 0; i < n; i++) mono[i] = (int16_t) (((int32_t) stereo[2 * i] + stereo[2 * i + 1]) >> 1);
	return n;
}

EXPORT(gba_keys) void gba_keys(uint32_t k) { if (core) core->setKeys(core, k); }

/* the picture as RGBA bytes (mGBA's 32-bit colour is R, G, B, X in memory): the fourth byte made 255 */
EXPORT(gba_video) uint8_t* gba_video(void) {
	uint8_t* p = (uint8_t*) video;
	for (unsigned i = 3; i < vw * vh * 4; i += 4) p[i] = 255;
	return p;
}
EXPORT(gba_width) unsigned gba_width(void) { return vw; }
EXPORT(gba_height) unsigned gba_height(void) { return vh; }

EXPORT(gba_state_size) size_t gba_state_size(void) { return core ? core->stateSize(core) : 0; }
EXPORT(gba_state_save) int gba_state_save(void* buf) { return core && core->saveState(core, buf); }
EXPORT(gba_state_load) int gba_state_load(const void* buf) { return core && core->loadState(core, buf); }

static void* sram = NULL;
EXPORT(gba_sram) size_t gba_sram(void** out) {
	if (sram) { free(sram); sram = NULL; }
	size_t n = core ? core->savedataClone(core, &sram) : 0;
	*out = sram;
	return n;
}

/* The clock, from the car's JavaScript (a plain number of milliseconds): WASI's own clock call passes a 64-bit number,
 * which the car's Node 8 can't hand across. Used by cartridges with a clock (the real-time clock chip). */
#include <time.h>
#include <sys/time.h>
#include <math.h>
__attribute__((import_module("env"), import_name("now_ms"))) double now_ms(void);
time_t time(time_t* t) { time_t v = (time_t) (now_ms() / 1000.0); if (t) *t = v; return v; }
int clock_gettime(clockid_t c, struct timespec* ts) { double ms = now_ms(); ts->tv_sec = (time_t) (ms / 1000.0); ts->tv_nsec = (long) (fmod(ms, 1000.0) * 1e6); (void) c; return 0; }
int gettimeofday(struct timeval* restrict tv, void* restrict tz) { double ms = now_ms(); tv->tv_sec = (time_t) (ms / 1000.0); tv->tv_usec = (suseconds_t) (fmod(ms, 1000.0) * 1e3); (void) tz; return 0; }
