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

## Retro (step 1)

The lobby's **Retro** tab: your own **NES** and **Game Boy / Game Boy Color** games on the centre screen, with phones
as gamepads, like G's Games. Nothing is included and nothing is downloaded: on the phone page (Retro tab open) tap
**Add a game** and send a `.nes`, `.gb` or `.gbc` file (4 MB at most, 120 MB in all). The car checks it really is a
game (its header) and keeps it. Tap a game on the car to play; the first phone is player 1, the second player 2
(NES). **Save & quit**, **Save**, **Restart**; it also saves every minute and as soon as the car moves, and the
library shows "Carry on where you left off". Each game gets a **cover**: right after it arrives the car plays it
for about 12 s in the background (in the lobby only, a few milliseconds a frame) and keeps its busiest title-screen
picture; **Use as cover** while playing picks the picture on screen instead. **Screen** cycles the picture's shape:
Original (4:3 for the NES as a TV showed it, 10:9 for the Game Boy), Wide (16:9) and Full (the whole screen, buttons
hidden; Menu brings them back for 5 s); the choice is remembered. No sound yet (step 2: finding the car's sound path).

Emulators, plain JavaScript on the car's Node 8 (no native code): `nes_core.js` (jsnes, Apache-2.0) and `gb_core.js`
(GameBoy-Online, MIT), made by `tools/bake_retro_cores.js` from pinned upstream versions; `retro_core.js` gives
both one face; `retro.js` is the section. Next steps: sound, then SNES / GBA / Genesis, then PlayStation.

**Parked only:** games run only in P and standing still (on a car that doesn't report the gear: under 3 km/h). When
the car moves, the game freezes, the screen says PAUSED and the phones wait; it carries on when parked again.

**Apart from ANIMOTION:** its own app (`animotion_arcade`), drawn only on the centre screen through the kit's
renderer; it never connects to cluster-render, so it can't affect the cluster or the HUD.

**The phones:** they reach the car through a game room on the internet (`server/arcade`), so they work on any network;
the car needs the internet (the Store's uplink). The controller page is served by that worker.

**Activation:** the same code as ANIMOTION. The Arcade uses ANIMOTION's activation (`shared/licence.js`, the same server and key): on first open it shows ANIMOTION's activation screen, the customer types the code they bought ANIMOTION with, and the server, which already has that code tied to this car's VIN, signs the licence again. One purchase covers both apps, still on one car only; a code from another car is refused as in ANIMOTION. Until activated, no game room opens.

**Admin unlock (testing only):** an Admin pill on the activation screen takes a six-digit admin code (`admin.js`, kept as a hash) and opens the Arcade without an activation code on that car. Remove it before release.

Development build on the `arcade` branch.
