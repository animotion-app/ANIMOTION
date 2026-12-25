# animotion-mirror

The iPhone's **Screen Mirroring** for ANIMOTION's video helper (`native/xstream`). GPL-3.0 (`COPYING`).

The iPhone mirrors to a receiver it finds on its network (Control Centre, Screen Mirroring). This program is that
receiver's protocol side: it is built from [UxPlay](https://github.com/FDH2/UxPlay)'s protocol library (`lib/`:
pairing, FairPlay's setup, the RTSP server, the mirror stream's decryption) and hands back the iPhone's screen as
H.264 frames. It does no announcing and no decoding: the video helper starts it as a child (its `mirror_play` mode),
announces it on the car's networks with the records this program gives (the car's firewall lets a phone in only on
its own Wi-Fi's address and a few ports: see `native/xstream/src/mirror.c`) and decodes the frames with the head
unit's hardware decoder. The two programs only talk through pipes (`src/main.c` says how).

- `src/main.c`: the program (GPL-3.0, ANIMOTION).
- `src/dnssd_animotion.c`: UxPlay's `lib/mdnsd/dnssd_mdnsd.c` (LGPL-2.1) changed to build the same TXT records and
  hand them to the caller in place of announcing them.
- `tools/build.sh`: fetches UxPlay at a pinned commit (026f9ba), libplist 2.6.0 and OpenSSL 3.0.15, and links one
  static program with musl libc (so nothing of the head unit's glibc 2.27 is needed). The result is
  `native/xstream/animotion-mirror`, installed with the video helper.

Corresponding source: this folder plus the pinned versions above (all public). Third-party licences: UxPlay GPL-3.0
(its `lib/` mostly LGPL-2.1; `playfair` GPL-3.0; `llhttp` MIT), libplist LGPL-2.1, OpenSSL Apache-2.0, musl MIT.

Not called AirPlay anywhere a customer sees: that name is Apple's. The protocol was worked out by others, not
licensed from Apple, so an iOS update can break it.
