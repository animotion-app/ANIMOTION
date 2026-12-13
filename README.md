# ANIMOTION

**Animated instrument cluster themes, HUD layouts and centre-screen designs for BMWs with iDrive 7 (MGU).**

ANIMOTION replaces your BMW's instrument cluster with living, animated themes: ghosts drifting across a night sky, a Game Boi console, Beerus in deep space, a caped hero over a night city. It also redraws the head-up display (HUD) to match, and adds full-screen designs to the centre screen. Everything follows the car live: speed, revs, gear, fuel, oil, drive mode and the music playing. Install it from the community MGU Store; it only draws on the screens and never changes how the car drives.

<p><img src="docs/images/cluster-city.png" width="440" alt="Batman cluster theme"> <img src="docs/images/cluster-gbc-sport.png" width="440" alt="Game Boi Charizard cluster theme in Sport"></p>

## What's in it

**Cluster themes** (the 1920x720 instrument cluster), each with its own look in Comfort and in Sport:

| Theme | Category | In short |
|---|---|---|
| Mario | Games | Night sky, moon and drifting ghosts that panic at the redline; Super Mario font; now playing under the big ghost |
| Game Boi | Game Boi | A retro handheld console: the LCD shows the speed, revs, gear, oil and fuel; a sleepy picture in Comfort, a charged one in Sport |
| Game Boi Charizard | Game Boi | Amber LCD and two pixel dragons with live tail fire; in Sport the heat melts the screen |
| Game Boi Goku | Game Boi | Grey LCD in Comfort, blue in Sport; hair that sways, and flame hair and an aura in Sport |
| Beerus Space | Anime | Beerus in a living galaxy; the speed and revs in two planets with orbiting moons; purple fire in Sport |
| Batman | Heroes | A night city: skyscrapers as gauges, a billowing cape, a blazing light in Sport, a searchlight that opens the Waze map |
| SpiderMan | Heroes | A sunset city with skyscrapers as gauges and a swinging hero whose web lines ripple in the wind; night falls in Sport, with the moon, stars and flashing windows |
| Joker | Villains | A neon city in a storm: two helicopters' searchlights end in pools of light with the gauges stencilled into them, a coat swaying in the wind, flickering lights and lightning; red-magenta searchlights in Sport; a third helicopter lights up Waze. Matching HUD and Screen |

- **Change with the drive mode:** a different theme in Comfort, Sport and Eco Pro if you like.
- **BC button:** a short press opens a **Waze map window** inside the theme; a long hold steps to the next theme. On BMW's own cluster, BC is left to BMW.
- **Waze on the HUD:** with Maps on cluster's **Show on: HUD** on, the HUD shows Waze's map in a window at its top left, framed in the theme's colour, and moves our speed and gear beside it (smaller only if they don't fit). The HUD's Position tab moves and sizes the window with the rest and shows it; **HUD: With Waze's map on the HUD** picks a big or small window, or hides our HUD while Waze's map is there. ANIMOTION sets the map's HUD size and place for the window and puts your own back when its HUD is off or hidden, or Waze's HUD map is turned off.
- **Opening animation:** each theme opens with its own animation when the car starts and every time the theme changes, so a new theme appears smoothly instead of building piece by piece: Batman's searchlight sweeps the city into view, SpiderMan's web spreads open, the Joker's helicopters switch on their searchlights and the city opens out from their pools of light, Mario's ghosts fly across and wipe the night away, Beerus Space jumps to light speed, and the Game Boi consoles power on like an old screen. Any new theme gets a ring that opens in its colour.
- **The weather where you are:** rain, a storm with lightning, snow, fog, shooting stars on a clear night and a warm glow at sunrise and sunset, drawn into the theme behind its gauges (pixel weather in the Game Boi window). The rain slants as you speed up. Send your phone's location once from the phone page for your own weather. Weather data from [MET Norway](https://api.met.no/) (CC BY 4.0).
- **BMW's own cluster, your way:** keep BMW's dials but in one of 24 colours, or with **your own picture** on the dash (it can replace BMW's map).

**HUD** (the windshield head-up display): a matching layout for every theme, with a rev bar added in Sport. It follows the cluster theme by itself. Also:
- **Lyric HUD:** the words of the song playing, in time with the music (Musixmatch, then LRCLIB; needs the car online).
- **Showcase:** your own picture, or a short clip while parked.
- Turn-by-turn directions, and the HUD's position, size and colours to suit you.

**Screens** (the centre screen): full-screen live designs with the car's vitals and a music player: Beerus Space, Mario, Batman, Game Boi, Game Boi Charizard, Game Boi Goku, SpiderMan, Joker, Pocket Dash and Showcase, filtered by the same categories as the themes. Swipe sideways to step through them. **Fit to screen** (Fit or Fill, size and position) adjusts them to your car's screen and is remembered.

**From your phone:** on the Phone tab, pick Cluster, HUD or Centre screen and scan its QR code to send a picture or a video clip there. It's end-to-end encrypted, from any network.

**And:** a shift light with your redline, a cold-engine rev guard, gliding needles, night colours, room kept for BMW's own warnings, crash protection that steps a theme down to a lighter version if it ever makes the cluster restart, and a demo show to try it all while parked. All settings are on one Settings tab, grouped into General, Cluster and HUD.

## Getting it

1. In the MGU Store, install **cluster-render** first (source `robertnisipeanu/idrive-apps`, 0.5.1 or newer). ANIMOTION draws through it.
2. In the Store, **Settings, Add source**: `animotion-app/ANIMOTION`, then install **ANIMOTION**.
3. Open ANIMOTION on the centre screen and enter your **activation code** (one code per car, from [animotionapp.co.uk](https://animotionapp.co.uk/#pricing)). It ties the code to your car's VIN once, then works offline.
4. Make a backup of your car's coding first (BimmerCode or similar). On a new install the cluster keeps BMW's own display until you tap **Start ANIMOTION** on the welcome screen.
5. Pick a theme on the Themes tab. The HUD follows it.

ANIMOTION replaces Custom Clusters, Custom HUDs and Custom Screens (and the older Cluster Themes and HUD Widgets): uninstall those, because they draw to the same screens.

## The themes in detail

  - **Mario**: night sky, moon, tree lines, ghosts that drift (and go wild and flash red in the redline panic), Super Mario font speed, angled mph and rev bars, shift lights, now playing under the big ghost (ARTIST - SONG scrolling, a progress line, time left, rainbow pulsing ghosts while music plays), and a Waze map window where the left ghost puffs into the speed.
  - **Game Boi**: a retro handheld console whose LCD shows rpm, speed, gear, oil and fuel and a car driving along the road with the speed. A picture window on the right: a sleepy picture with floating Zs in Comfort, a charged one that shakes with lightning in Sport (the LCD turns amber). Change the pictures with `tools/bake_gb_pictures.py`.
  - **Game Boi Charizard**: the Game Boi console with an amber LCD in every mode and the owner's two pixel dragons in the window, each with a live tail fire that burns faster with the revs. **Comfort / Eco Pro: Small D**, heat lines rising from his tail and the window's edge rippling and dripping a little. **Sport / Sport Plus: Big D**, whose heat melts the window and the screen under it into drips, makes the frame glow red-hot and the air shimmer, and melts the A and B buttons. The car sits on the road where the speed puts it (120 mph and up: right next to Big D, and it melts). The gear reads P, R, N, D, or the gear number in manual (M), with the drive mode under it. Pictures: `tools/bake_gbc_pictures.py` (from `art-src/gbc/`), layout: `tools/gen_gbc_cluster.js`.
    <p><img src="docs/images/cluster-gbc.png" width="440" alt="Game Boi Charizard, Comfort"> <img src="docs/images/cluster-gbc-sport.png" width="440" alt="Game Boi Charizard, Sport"></p>
  - **Game Boi Goku**: the Game Boi console with the owner's pixel pictures in the window (black hair in Comfort and Eco Pro, blue hair in Sport), the LCD grey in Comfort and blue in Sport. The picture breathes and its hair sways; in Sport the hair flickers up like flames, a flame aura rises round him and pixel particles drift up, all faster with the revs.
  - **Beerus Space**: the owner's two Beerus pictures (the normal one in Comfort / Eco Pro, the purple one in Sport) as a living space background: twinkling and shooting stars, two spinning galaxies, nebulae that brighten and fade, a drifting planet, and in Sport the purple fire round Beerus pulses, flickers and throws off flames. The speed sits in a ringed gas giant and the gear and rpm in a second world, each with a glowing segmented ring and a moon in orbit, fuel and oil at their feet; numbers and words in the owner's cartoon font. Art and fonts: `tools/bake_bs_art.py` (from `art-src/beerus/`), layout: `tools/gen_bs_cluster.js`.
  - **Batman** (Heroes category, files `city`): the owner's night-city picture across the whole panel, a caped figure on a rooftop whose cape billows in every mode (faster with the speed), and in Sport the light in the sky blazing and pulsing with the revs. Two skyscrapers are the gauges: speed and fuel in the left one, rpm and oil in the one the figure stands on, their windows lighting up with the values; numbers in a font traced from the owner's font sheet. Art and fonts: `tools/bake_city_art.py` (from `art-src/city/`), layout: `tools/gen_city_cluster.js`.
    A small skyscraper in front of the cape's foot shows the gear (D, the number in Sport), and room lights in the buildings behind switch on and off. Pressing BC, a searchlight on the left skyscraper shines out to the middle of the city and the Waze window opens out of its light, glowing round its edge. Its Screen has the same skyscraper gauges with a music player, and its HUD the light's emblem with the speed and gear stacked beside it (a rev counter added in Sport).
    <p><img src="docs/images/cluster-city.png" width="440" alt="Batman, Comfort"> <img src="docs/images/cluster-city-sport.png" width="440" alt="Batman, Sport"></p>
  - **SpiderMan** (Heroes category, files `spider`): the owner's sunset city across the whole panel, with four skyscrapers as the gauges: speed on the left tower, fuel and the gear sign on the next, oil, and rpm on the right tower (amber from 6500, red from 7200), their windows lighting up with the values. The hero swings from his web and the web lines ripple in the wind, faster with the speed. **Sport is the same city at night**: the moon, stars, lit windows that switch on and off, and the hero lit by the moon. Pressing BC, he shoots a web to the middle and the Waze window opens in it. Its HUD shows the owner's spider logo with the speed and gear; its Screen is the same city with the gauges and a music player.
    <p><img src="docs/images/screen-city.png" width="440" alt="Batman Screen"> <img src="docs/images/hud-city.png" width="440" alt="Batman HUD, Comfort and Sport"></p>
    <p><img src="docs/images/cluster-city-waze.png" width="440" alt="Batman, the searchlight opening the Waze window"></p>
  - **Joker** (Villains category, files `dark`): the owner's neon night city (a man in a long coat on a rooftop, the moon behind him, a storm) across the whole panel, its colours pushed to neon. Two helicopters hover either side of him and their searchlights (wide, big enough to read at a glance) end in pools of light facing the driver, with the gauges stencilled into them as shadows in the light, so they look part of the picture: speed in mph with a ring of light (0 to 200) and fuel on the left; revs with their ring (amber from 6500, red from 7200), the gear (D, the number in Sport), the drive mode and oil on the right. The city's lights flicker and flash, red rooftop lights blink, lightning strikes now and then, the coat sways in the wind (faster with the speed) and rain falls through the beams. **In Sport** the searchlights take on a red-magenta gel and the lightning strikes more often. Pressing BC, a third helicopter flies in from the right, hovers over the city and shines its searchlight down onto the middle, and the Waze window opens in its pool; closing it, the light goes out and the helicopter flies off. Numbers and words in a font traced from the owner's font sheet. **HUD:** a Joker card (green J on neon purple) with the speed in green and the gear in purple, a green rev bar in Sport. **Screen:** the same city on the centre screen with the searchlight gauges, the Sport gel and a purple-glass music player.
    <p><img src="docs/images/cluster-dark.png" width="440" alt="Joker, Comfort"> <img src="docs/images/cluster-dark-sport.png" width="440" alt="Joker, Sport"></p>
    <p><img src="docs/images/hud-dark.png" width="440" alt="Joker HUD, Comfort and Sport"> <img src="docs/images/screen-dark.png" width="440" alt="Joker centre screen"></p>
  - **BC button**: a short press of BC on the left stalk opens a **Waze window** in the theme on screen, and the next press closes it. On Game Boi and Game Boi Charizard the console widens left and right to make room and the map opens in the middle of the LCD; Beerus Space a portal where Beerus stands, Mario its own window. Holding BC moves to the next theme (BMW's own cluster included), in the drive mode you're in when the themes change with the drive mode. On BMW's own cluster BC does BMW's own thing: pick a theme on the Themes tab to come back. Switch: "BC button: Waze map (hold: next theme)" on the Settings tab.
  - **Pop-ups**: BMW's own pop-ups (seatbelt, doors, Check Control) show at the bottom centre. With "Room for the car's messages" on Auto (the default), every theme is faint there, and opens a real window through every layer while the cluster reports a pop-up (cluster-render 0.8.19 or newer). Every change in what the cluster reports is kept in the app's `data/kombi_slots.log`.
  - **Theme guard and levels**: every cluster theme can run **full**, **light** (decorative extras off, at most 20 redraws a second) or **still** (no animation; the numbers keep updating). If the cluster goes down within 30 s of a theme showing, or the app stops in that time, that theme steps down one level on the next start; after a crash at still, BMW's own cluster shows until the theme is picked again. On a new car each theme starts at light and goes full after 10 minutes without trouble (cars that have run the app before start full). **Theme animation** (Settings, Cluster) sets how smooth the animation is: Smooth (60 a second), Lighter (30, the default: the speedo keeps up best) or Low power (20). Drive-mode themes change once the new mode has held for 2 s.
  - **The HUD:** with "HUD: Match the cluster theme" on (the default) it shows the layout that goes with the cluster theme, and its rev-bar version in Sport. **Showcase**: your picture, or a clip in Park, sent from the phone (sending one to the HUD switches the HUD to Showcase, and it stays there, even after a restart, until you pick another HUD, turn matching back on or remove it from the phone) (the Phone tab's QR code). **Lyric HUD**: the lyrics of the song playing, in time with it (timed lyrics from Musixmatch through the activation server, then LRCLIB; needs the car online); its own clock runs between the car's position reports, and "Lyric HUD timing" nudges it earlier or later. **Mario**, **Game Boi** (pixel font, lime and amber like the Game Boi cluster), **Game Boi Charizard** (amber, melting: the gear box's frame drips, and the rpm bar's lit segments drip, longer with the revs) and **Beerus Space** (the cluster's cartoon font, blue and purple) and **Batman** (the light's emblem, the speed and gear stacked beside it): one layout each for every drive mode, adding its rev bar by itself in Sport.
  - **Screens tab**: the centre-screen designs, live from the car with its vitals and a music player: **Beerus Space** (the Beerus Space cluster's planets and Beerus, blue in Comfort, purple in Sport), **Batman** (the cluster's skyscraper gauges and a music player; the light blazes in Sport), **Mario** (the night sky, moon and tree line, drifting ghosts that panic past the redline, the speed and gear in the Super Mario font), **Game Boi**, **Game Boi Charizard** (amber, melting from the heat), **Pocket Dash** and **Showcase** (your picture across the screen, or a clip in Park, sent from the phone by its QR code). A tap on a design opens it across the screen; **Menu** (top left, or START on the Game Boi consoles) comes back, and a sideways swipe steps through them. They were the separate Custom Screens app until Dec 8 2026.
  - **HUD auto-switching**: picking a HUD layout yourself turns "HUD: Match the cluster theme" off, but only until the app next starts: each start turns it back on.

**Licence:** ANIMOTION is a paid app: all rights reserved under the ANIMOTION Licence (LICENSE). Installing it needs an activation code from animotionapp.co.uk; copying, redistributing, modifying or bypassing the activation is not allowed. Built on the MGU app kit (MIT) and other third-party parts that keep their own licences (apps/custom_allinone/NOTICE). The art and designs are ANIMOTION's own.


## The phone page

`docs/phone/index.html` is the page the QR codes open (the Phone tab, or Showcase's empty window): it sends a picture or a short clip from the phone to the car. GitHub Pages serves it from this repo's `docs` folder at <https://animotion-app.github.io/ANIMOTION/phone/>. It is one static file with no server: the QR code carries the car's channel and a 256-bit key after the address's `#`, which the browser never sends; the phone crops and scales the picture (or turns up to 10 s of video into 12 frames a second), seals it with AES-256-GCM and posts it to the public relay ntfy.sh on that channel; the car follows the channel, opens it with the same key and answers on it, also encrypted. The relay sees the channel's name and encrypted bytes, nothing else. The car's side is `shared/relay.js`: keep the two in step.

## Safety

The Store builds each app on the car from this repo. Nothing here changes how the car drives; the apps only draw. Showcase's video clip plays only while the car is in Park. Test while parked.

**If the cluster restarts on a theme**, ANIMOTION hands it straight back to BMW's own display for the rest of that drive, tells you on the centre screen, and runs that theme in a lighter mode from the next drive.

**If the cluster ever stays black:**

1. Switch the car off, lock it and leave it for at least 30 minutes, so every module goes to sleep. Restarting iDrive alone may not bring the cluster back.
2. Still black? Disconnect the 12 V battery for about 10 minutes, or have a garage (or anyone with BimmerCode or ISTA) reset the instrument cluster.
3. Need help? Email abbas-ahmed@outlook.com with a photo of the screen.

## Develop

`node bench/server.js` runs ANIMOTION in a browser (the cluster and the HUD). `tools/gen_*.{js,py}` generate the layouts; `tools/bake_mario_*.py` bake the Mario art and fonts. The pre-rename history, with every upstream theme, is on the `main` branch.
