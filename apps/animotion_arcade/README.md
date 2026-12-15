# ANIMOTION Arcade (development)

Party games on the centre screen while the car is parked, with everyone's phone as the controller: the idea of
G's Games, with ANIMOTION's own games instead of an emulator. Scan the QR code on the car's screen and the phone
becomes a controller; up to four players.

| Game | Players | On the phone |
|---|---|---|
| **Kart Racer** | 1-4 (the car drives the other karts) | hold left / right (or tilt the phone), GAS, BRAKE |
| **Sumo Bumpers** | 1-4 (the car adds bumpers below 2) | a joystick and DASH |
| **Draw & Guess** | 2-4 | the artist draws the secret word; the others type guesses |
| **Mini Golf** | 1-4, taking turns | pull back like a slingshot and let go |
| **Four in a Row** | 2 (others watch) | tap a column |
| **Tank Duel** | 2 (others watch) | angle and power sliders, FIRE |

- **Kart Racer:** a neon circuit with kerbs, two boost pads and a chequered line. Three laps (Settings: 1 to 5), a
  3-2-1 start, positions and lap times beside the track; a phone buzzes on a bump, on the grass and at the line.
- **Sumo Bumpers:** a round platform that starts shrinking after 8 s; dash to hit twice as hard (2.2 s to cool
  down). Last one on wins the round, first to two rounds wins.
- **Draw & Guess:** the drawing appears on the car's screen as it is drawn (colours, three brush sizes, undo, clear).
  Guesses that are one letter off get "so close!" on that phone only; letters are given away at 45% and 70% of the
  time. A guess scores 50 to 100 by how soon it came, +20 for the first, and the artist gets 20 a guess. Everyone
  draws once (twice with two players). 80 s a drawing (Settings: 45 to 120).

- **Mini Golf:** six neon holes (par 18) with walls, bumpers, sand (slows the ball) and water (back where you putted, +1). Furthest from the cup plays next; a hole stops at 7 strokes. The car shows your aim as you pull.
- **Four in a Row:** a 7 x 6 board, counters drop on the car's screen, four in a line wins the game, first to two games wins. 45 s a turn, then a random column.
- **Tank Duel:** rolling hills, wind that changes every turn (shown as an arrow and on the phone), angle and power on the phone. Every shell digs a crater; three hits destroy a tank. A shell above the screen shows as a marker on the top edge. 40 s a turn, then it fires as set.

## Sound (0.10.5)

Each phone plays its own player's sounds, like a controller's speaker: a game calls `api.sfx(p, name)` (one player; a
computer player's 0 is ignored) or `api.sfxAll(name)`, and `server/arcade/phone.html` makes the sound with Web Audio
(its `SFX` list). The speaker button on the phone turns it off.

A retro game's own sound (0.10.6) goes to one phone, as the head unit's sound card is closed to apps (the Car check
lists what may open it): `c.sound(on)` on each core (retro_core.js, gba_wasm.js) feeds a `Sound` (retro_sound.js: one
channel, 16 kHz, mu-law); the game's process sends a chunk every 0.16 s (`aud`, with the game's speed `sp`), retro.js
passes it to the sound phone (`soundTo`: the one that tapped "Play game sound here", else player 1, of those whose
speaker button is on), and the phone page plays it ahead by what the line needs (0.1-0.35 s, `GLEAD`) at the game's speed (`gameAudio`). No
phone listening, the cores make no sound. 0.10.7: link.js keeps a WebSocket open to the room (`/cws`) and the sound
goes in 0.06 s pieces on it (0.16 s when messages are requests).

## On the cluster and the HUD (0.10.1, 0.10.2)

While a game is played and the car is parked, the Arcade takes over the instrument cluster and the head-up display:

- **Cluster (0.10.2, like the centre screen):** a Retro game live in the middle as big as the cluster allows (600
  high: SNES 800x600, GBA 900x600; a video layer at the console's own size, scaled up by the cluster, at most 30
  pictures a second, stall_ms 600000), its own picture blurred and darkened behind it over the whole cluster (96x32,
  scaled up smoothly; the ANIMOTION theme under it is not drawn), and the score beside it: the console, the game, each
  player's controller and wins. The neon background (a floor and a glowing frame) stands in until the first picture. The party games and the
  results: a big scoreboard in the middle (their live picture is a later step). BMW's bottom strip and warnings stay.
- **HUD:** the score in the part seen through the windscreen, clear of BMW's speed; the big moments in its place for
  3.5 s (Kart Racer's final lap and finish, a Sumo round, the first right guess, a hole in one, a game of Four in a Row,
  a hit in Tank Duel, a Retro win; each game's winner 5 s).
- **Keeping score in Retro:** "WON +1" (and "−") over the phone's gamepad counts your wins: on the cluster, the HUD,
  the car's screen and the phone, kept while the same game is played again.
- **Switches:** Settings "Game view on the cluster" and "Scores on the HUD", and CLUSTER & HUD on the Retro screen.
- `cluster_hud.js`, on a cluster-render connection of its own: at most 4 layers and ~2.2 MiB of the 16 MiB, all dropped
  when not shown (cluster-render allows 32 layers across all apps; a theme with its HUD and Waze uses about 28), the
  connection closed 10 s later; a refused layer is left out for a minute and the game goes on. Only while really
  parked (P and under 3 km/h, even with "Only while parked" off): the moment the car moves, the theme is back.
- A game gives its score with `board()` and its moments with `api.flash(text, color, sub)`.

## Retro (steps 1 to 3)

The lobby's **Retro** tab: your own **NES**, **Game Boy / Game Boy Color**, **Game Boy Advance**, **SNES**, **Master
System** and **Game Gear** games on the centre screen, with phones as gamepads, like G's Games. Nothing is included and
nothing is downloaded: on the phone page (Retro tab open) tap **Add a game** and send a `.nes`, `.gb`, `.gbc`, `.gba`,
`.sfc`, `.smc`, `.sms` or `.gg` file, or a `.zip` with one in it (the car unpacks it, `unzip.js`, and keeps only the
game; 32 MB at most, 256 MB in all; it goes to a file on the car piece by piece as it arrives). The car checks it really is a game
(its header) and keeps it. Tap a game on the car to play; the first phone is player 1, the second player 2 (NES and
SNES). The phone's gamepad grows the buttons the console needs: L and R for the GBA, X, Y, L and R for the SNES.
**Save & quit**, **Save**, **Restart**; it also saves every minute and as soon as the car moves, and the library shows
"Carry on where you left off"; a game's own saves (its battery memory) are kept too. Each game gets a **cover**: right
after it arrives the car plays it for about 12 s in the background (in the lobby only, a few milliseconds a frame) and
keeps its busiest title-screen picture; **Use as cover** while playing picks the picture on screen instead. **Screen**
cycles the picture's shape: Original (4:3 for the NES and SNES as a TV showed them, 10:9 for the Game Boy, 3:2 for the
GBA), Wide (16:9) and Full (the whole screen, buttons hidden; Menu brings them back for 5 s); the choice is remembered.
No sound yet (finding the car's sound path).

Emulators, plain JavaScript on the car's Node 8 (no native code), made by `tools/bake_retro_cores.js` from pinned
upstream versions: `nes_core.js` (jsnes, Apache-2.0), `gb_core.js` (GameBoy-Online, MIT), `gba_core.js` (IodineGBA,
MIT) with `gba_bios.js` (the Cult-of-GBA BIOS, MIT: an open replacement, so nobody needs Nintendo's), `snes_core.js`
(SnesJs, MIT), `sms_core.js` (JSMoo's Master System / Game Gear, MIT; games start straight from the cartridge, no Sega
BIOS; one player; about 6 ms a frame on the bench PC; the Game Gear is less tested: no free Game Gear program to try was
at hand). `retro_core.js` gives them one face; `snap.js` saves the whole machine for the GBA, SNES, Master System and Game Gear; `retro.js` is the section. The SNES is the heavy one (about 8 ms a frame on the bench PC,
3 ms without drawing): if it costs over 11 ms a drawn frame on the car, the picture is drawn every other frame while
the game runs at full speed. SNES games with add-on chips (Super FX, DSP-1 and the like: Star Fox, Super Mario Kart,
Yoshi's Island, Pilotwings) don't run. No Genesis yet: every Genesis emulator found is GPL or non-commercial.

**Storage and Manage**: above the games, a bar shows how much of the Arcade's 256 MB game space is used (coloured by
console) and what's free; each card shows what its game takes up (the game, its saves and its cover). **Manage** turns
the cards into a list, biggest first: each game's file, save and cover sizes and when it was last played, with
**Delete save** (starts it afresh) and **Delete game**, each asking for a second tap. The phone page's Retro tab shows
the same storage line under Add a game.

**Car check** (phone page, Retro tab; testing build): the car reports, read only, its processor, memory, whether it runs
WebAssembly and other programs, and what sound devices and players it has (`probe.js`); the answer shows on the phone
and goes to the log. It decides the next steps: sound, and the bigger consoles. The kit's Doom already runs a C game
compiled to WebAssembly on the car, so PlayStation, Genesis and DS emulators (all GPL) could come the same way, as a
separate open-source app (GPL needs its source published) rather than a native helper.

**Parked only:** games run only in P and standing still (on a car that doesn't report the gear: under 3 km/h). When
the car moves, the game freezes, the screen says PAUSED and the phones wait; it carries on when parked again.

**Apart from ANIMOTION:** its own app (`animotion_arcade`), drawn only on the centre screen through the kit's
renderer; it never connects to cluster-render, so it can't affect the cluster or the HUD.

**The phones:** they reach the car through a game room on the internet (`server/arcade`), so they work on any network;
the car needs the internet (the Store's uplink). The controller page is served by that worker.

**Activation (0.9.3):** the same code as ANIMOTION. The Arcade uses ANIMOTION's activation (`shared/licence.js`,
`licence_config.js`, `activate_page.js`: the same server and key; the car's VIN read once). On first open it shows the
activation screen; the customer types the code they bought ANIMOTION with, and the server, which already has that code
tied to this car, signs it again (a code re-activates on its own car), so one purchase covers both apps and still only
one car. Another car is refused. No game room opens until it is activated.

**Admin unlock (testing only):** an Admin pill on the activation screen takes the six-digit admin code (`admin.js`, kept
as a hash) and opens the Arcade on that car. An unlock kept before 0.9.3 is forgotten once, so the activation screen
shows again. Remove `admin.js` and its use in `main.js` before release.

Development build on the `arcade` branch.

**Look (0.9.4):** while a Retro game plays, the game itself fills the screen behind it, blurred and dimmed (`retro.js`
`_blurBack`, a 40-row picture redone about 8 times a second). The phone's controller takes each game's look and is laid
out from the phone's own screen (`server/arcade/phone.html` `layoutPad`), with the ANIMOTION logo in the middle.

**Its own process (0.9.9):** a Retro game plays in a child process on another of the car's cores
(`retro_worker.js`, started by `retro_remote.js`): it keeps the console's clock and the game's saves, and sends a
picture whenever the app has shown the last one; the app's loop only shows it. If the car won't run the process, the
game plays in the app (or set `ARCADE_INPROC=1`).

**Game Boy Advance (0.9.6):** played on mGBA 0.10.5's GBA core (MPL-2.0) in WebAssembly, `gba.wasm` with
`gba_wasm.js`, built by `tools/gba_wasm/build.sh` (mGBA's files unchanged, our front end `gba_wasm.c`) for the car's
original WebAssembly feature set. It can skip drawing frames that aren't shown. `gba_core.js` (IodineGBA) is the
fallback when WebAssembly can't start (or with `ARCADE_GBA_JS=1`); the log says which one plays.

**For the developer (0.9.5):** the phone's lobby has "Download the Arcade's log" (player 1 only): the car sends the last
~240 KB of `<data>/animotion_arcade.log` through the game room and the phone saves `animotion-arcade-log.txt`. While a
controller shows, the phone's corner shows the round trip to the car ("Delay N ms"), and every 10 s of a Retro game the
log gets a `retro perf:` line (frames run and shown, frame cost, loop pace, each phone's round trip).
