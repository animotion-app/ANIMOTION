# animotion-screen

ANIMOTION's Waze helper, a Store tool (`component.json`) for the ID8 and ID8 Track clusters. Waze gives the car no turns over CarPlay and
draws none on the cluster's picture; its turn card and arrival box are only on the centre screen, which apps may not see
(`/run/wayland` is root's and its group's; the owner's log of Jan 1 2027).

- `src/screen.c`: the service (its head has the protocol). While ANIMOTION asks, it runs the head unit's own `/usr/bin/winston-grabber`
  at 2 pictures a second.
- `src/card.h`: finds the card and the box in it, on Waze's own page or in CarPlay's split view, and makes the two small pictures the
  clusters show; Waze's warnings too, and with another app there (Spotify) Waze's pop-ups over it. A pop-up counts only with Waze's own
  icon on it, so a message or a call is never taken. Only those pictures leave the service.
- Accounts: the socket and the picture as uid 3918 with no groups. The starter stays root, takes single letters only, and runs that one
  program first as uid 3918 with the groups of `/run/wayland` and the graphics device, then, if that gives no picture, as the head
  unit's `hmi_5000`.
- No network, nothing written but a pipe in `/run/animotion-screen`, no file of the head unit changed. It runs nothing until asked.
- `tools/build.sh`: builds `animotion-screen`, static, so the head unit's glibc 2.27 doesn't matter.
- The app's side is `shared/waze_card.js`.

How that program is called was learnt from waze-hud (JustAnotherPU, GPL-3.0), which reads the same card for the HUD; none of its code is
used here.
