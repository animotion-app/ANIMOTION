# animotion-xstream

ANIMOTION's video helper, a Store tool (`component.json`) for ANIMOTION Arcade's **Video test**: the first step towards
Xbox Cloud Gaming on the car. Apps can't open the head unit's video decoder (`/dev/dri/renderD128` is root:video), so
this service does the decoding and writes the frames to the Store renderer's frame file
(`/dev/shm/mgu-video-animotion-xstream`, mgu-render's protocol 4), which the Arcade shows with a video op.

- `src/xstream.c`: the service (C, the C library only: the decoders are opened at run time). Intel's Media SDK
  (`libmfxhw64`, the head unit's) over VA-API for hardware, libavcodec for software. `src/xs_mfx.h`: the Media SDK
  declarations it needs, laid out as Intel's MIT-licensed headers.
- `test.h264`: 6 s of 1280x720 at 60 frames a second, H.264 High, no B-frames, 5 Mbit/s (ffmpeg's testsrc2 with
  noise; `tools/build.sh` says how it was made).
- `tools/build.sh`: builds `animotion-xstream` for the head unit's glibc 2.27 on a newer Linux (its own `_start`,
  `dlopen` pinned to GLIBC_2.2.5) and refuses a binary that needs a newer glibc.

Run by hand: `animotion-xstream --once "test secs=5"` prints the test's lines. On the car the Arcade asks on
`/run/animotion-xstream/xstream.sock` (`test [nv12] [secs=N] [hw|sw]`, `stop`).

The service starts at the car's next start after the install (the head unit reads its list of services at boot).
