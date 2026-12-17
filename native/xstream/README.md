# animotion-xstream

ANIMOTION's video helper, a Store tool (`component.json`) for ANIMOTION Arcade's **Xbox Cloud Gaming** and its
**Video test**. Apps can't open the head unit's video decoder (`/dev/dri/renderD128` is root:video), so
this service does the decoding and writes the frames to the Store renderer's frame file
(`/dev/shm/mgu-video-animotion-xstream`, mgu-render's protocol 4), which the Arcade shows with a video op.

- `src/xstream.c`: the service (C, the C library only: the decoders are opened at run time). Intel's Media SDK
  (`libmfxhw64`, the head unit's) over VA-API for hardware, libavcodec for software. `src/xs_mfx.h`: the Media SDK
  declarations it needs, laid out as Intel's MIT-licensed headers.
- `src/stream.c` (0.2.0): the game stream. libdatachannel (built in statically, with OpenSSL: `THIRD_PARTY_NOTICES.txt`)
  makes the WebRTC connection the way Xbox's web player does (audio both ways, H.264 video, the chat/control/input/message
  data channels and their handshake); the RTP is reordered, lost packets asked for again (NACK) and, failing that, a key
  frame (PLI), as the console expects; each frame goes to the hardware decoder and the frame file. The Arcade carries the
  offer, the answer and the candidates to and from Xbox's servers (it has the account's tokens; the helper has none).
- `src/glibc227.c`: stand-ins for the few glibc symbols newer than the car's 2.27 that the static C++ libraries ask for.
- `test.h264`: 6 s of 1280x720 at 60 frames a second, H.264 High, no B-frames, 5 Mbit/s (ffmpeg's testsrc2 with
  noise; `tools/build.sh` says how it was made).
- `tools/build.sh`: builds `animotion-xstream` for the head unit's glibc 2.27 on a newer Linux (its own `_start`,
  `dlopen` pinned to GLIBC_2.2.5) and refuses a binary that needs a newer glibc.

Run by hand: `animotion-xstream --once "test secs=5"` prints the test's lines. On the car the Arcade asks on
`/run/animotion-xstream/xstream.sock`: `test [nv12] [secs=N] [hw|sw]`, `stop`; or `stream [nv12] [stun=IP:port]`, then
`answer <base64 SDP>`, `cand <base64 candidate> <mid>`, `key`, `pad <buttons> <lx> <ly> <rx> <ry> <lt> <rt>` (0.2.2: the controller, as Xbox's Gamepad report), `audio off|opus|pcm` (0.2.3: the game's sound: Opus packets as they come, or decoded here with the car's libopus to 24 kHz mu-law), `pic W H SX SY SW SH [ms=N]` / `pic off` (0.2.3: a cut, averaged-down RGBA copy for the cluster in `<frame file>-pic`), `pic ... fmt=yuv` (0.2.5: the cluster's copy as a 4:2:0 atlas, 1.5 bytes a pixel), `wide N` (0.2.4: frames N% as wide, 100-200, to fill a wider screen with all of the picture; also `wide=N` on the stream line), `stop` (events: offer, cands, state, chan, decoder, video,
stats, ended). 0.2.6: `peer [stun=IP:port]`, then `offer <base64 SDP>` and `stop` (`src/peer.c`): a WebRTC data channel to a phone for the Arcade's Direct link test (its hidden .local candidates tried at the head unit's gateways and each network's first address; messages `p...` come back as `q...`). 0.2.7: in a stream, `dpeer <player> <base64 offer>` / `dpeer_stop <player>`: each phone's own link for the controls; its messages come to the Arcade as `{ev:"din",p,m}`, the links end with the stream. 0.2.8: Stretch on a picture 1000 rows or taller (1080p) takes rows away instead of widening (1920x670 in place of 3090x1080; the screen shows 640 rows); the stats say the loop's slowest step (`stall`, ms, and `stall_in`) and the packets thrown away since the last (`qnow`). 0.2.9: `res=720|1080|1440` on the stream line: the picture's size asked of the console, as the xbox.com client does when a resolution is chosen (control: VideoPreference and userRequestedResolutionUpdate, at the start and again at the first picture; dimensionschanged at that size). Without them an Ultimate account asking as a Windows browser gets Xbox's automatic choice, up to 2560x1440. 0.2.10: `res N [kbps=K]` asks for a new size during the game (and a new picture), answering `{"ev":"res","h","kbps"}`. 0.2.11: `sharp=N` (0-100) on the stream line and `sharp N` during it: the picture sharpened by the chip's video processor (Media SDK VPP detail enhancement, on the decoder's frames in system memory), else on the CPU (an unsharp mask on the brightness), answering `{"ev":"sharp","how":"chip"|"cpu",...}`; `abr=0` / `abr 0|1`: the rate asked for (REMB) lowered 30% in a second losing over 2% of its packets (or the queue overflowing), raised 10% after 4 clean seconds up to `kbps` (`{"ev":"abr",...}`); a frame decoded with more than 40 packets waiting behind it is not drawn (at most 3 in a row); the stats give each part's longest time (`parts`: decode, sync, vpp, show, pic, snd, ms; burst: frames decoded in one go; skip; gap: the longest wait for a packet) and the rate asked (`rate`). `tools/fake_xcloud.c` is the bench's stand-in console (it streams `test.h264`).

The service starts at the car's next start after the install (the head unit reads its list of services at boot).
