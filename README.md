# Custom Clusters

My own instrument cluster themes and HUD layouts for a BMW with iDrive 7 (MGU), installed through the community MGU Store. Two apps, because a Store app draws to one screen only:

- **Custom Clusters** (`apps/custom_clusters`): the whole 1920x720 instrument cluster.
  - **Mario**: night sky, moon, tree lines, ghosts that drift (and go wild and flash red in the redline panic), Super Mario font speed, angled mph and rev bars, shift lights, now playing under the big ghost (ARTIST - SONG scrolling, a progress line, time left, rainbow pulsing ghosts while music plays), and a Waze map window where the left ghost puffs into the speed.
  - **992 GT3 RS**: five dials on black with yellow needles (clock and outside temperature, speedometer, a big rev counter with a red zone and shift flash, a round info panel with range, oil, water and boost bars, a small coolant and fuel dial). The info panel shows the artist, title and time left while music plays; the Waze map opens where the rev counter was. The Badge setting (X3 M) shows in the middle.
  - **Game Boi**: a retro handheld console whose LCD shows rpm, speed, gear, oil and fuel and a car driving along the road with the speed. A picture window on the right: a sleepy picture with floating Zs in Comfort, a charged one that shakes with lightning in Sport (the LCD turns amber). Change the pictures with `tools/bake_gb_pictures.py`.
  - **Beerus Space**: the owner's two Beerus pictures (the normal one in Comfort / Eco Pro, the purple one in Sport) as a living space background: twinkling and shooting stars, two spinning galaxies, nebulae that brighten and fade, a drifting planet, and in Sport the purple fire round Beerus pulses, flickers and throws off flames. The speed sits in a ringed gas giant and the gear and rpm in a second world, each with a glowing segmented ring and a moon in orbit, fuel and oil at their feet; numbers and words in the owner's cartoon font. Art and fonts: `tools/bake_bs_art.py` (from `art-src/beerus/`), layout: `tools/gen_bs_cluster.js`.
  - **Showcase**: your own picture, or a short video clip, in a big rounded window in the middle of the cluster, the speed on the left and the drive mode, gear and revs on the right, fuel and revs as bars, all in the drive mode's colour (blue, green in Eco Pro, red in Sport). Send the picture or clip from your phone: scan the QR code in the empty window (or on the centre screen's Phone tab). It opens the phone page (`abbas03aa-dev/cluster-phone` on GitHub Pages), which sends through the internet, end to end encrypted, so the phone can be on any network; the car needs the internet (the Store's Wi-Fi). The phone does the work: it crops the picture, and turns up to 10 s of any video into frames for the cluster. The clip plays only while the car is in Park; driving, the picture shows.
  - **Pop-ups**: BMW's own pop-ups (seatbelt, doors, Check Control) show at the bottom centre. With "Room for the car's messages" on Auto (the default), every theme is faint there, and opens a real window through every layer while the cluster reports a pop-up (cluster-render 0.8.19 or newer). Every change in what the cluster reports is kept in the app's `data/kombi_slots.log`.
  - **Theme guard**: a theme after which the cluster goes down twice within 30 s of showing is turned off (BMW's own cluster shows) until it is picked again or the app is updated. Drive-mode themes change once the new mode has held for 2 s.
- **Custom HUDs** (`apps/custom_huds`): the windshield HUD (800x480). **Showcase**: your picture, or a clip in Park, sent from the phone (the Phone tab's QR code). **Lyric HUD**: the lyrics of the song playing, in time with it (timed lyrics from LRCLIB; needs the car online). **Mario**, **Mario Sport** (adds the rev bar), **992 GT3 RS**, **992 GT3 RS Sport**, **Game Boi** and **Game Boi Sport** (adds the rpm bar and counter; pixel font, lime and amber like the Game Boi cluster), **Beerus Space** and **Beerus Space Sport** (the cluster's cartoon font, blue and purple; Sport adds the rpm bar and counter).
- **Custom Screens** (`apps/custom_screens`): designs for the centre screen with the car's vitals and a music player: **Beerus Space** (the Beerus Space cluster's planets and Beerus, blue in Comfort, purple in Sport), **Game Boi**, **Disc Dash**, **Pocket Dash** and **Showcase** (your picture across the screen, or a clip in Park, sent from the phone by its QR code).

Built on the MGU app kit and the open-source cluster / HUD engine of `bimmer-lab/apps` (GPL-3.0; see LICENSE and each app's NOTICE). The Mario art and fonts are my own; the 992 GT3 RS look follows the layout of a reference photo, drawn as original artwork with no logos or fonts of the car's maker.

## Install

1. Install **cluster-render** first (Store source `robertnisipeanu/idrive-apps`, version 0.5.1 or newer). Both apps draw through it.
2. In the Store, **Settings, Add source**, enter this repository as `owner/repo`, and install **Custom Clusters** and **Custom HUDs**.
3. Pick the theme on the Themes tab and the layout on the HUD's Layouts tab.

These apps replace the old Cluster Themes and HUD Widgets: uninstall those first, because both draw to the same screens.

## Safety

The Store builds each app on the car from this repo. Nothing here changes how the car drives; the apps only draw. Showcase's video clip plays only while the car is in Park. Test while parked.

## Develop

`node bench/server.js custom_clusters` (or `custom_huds`) runs an app in a browser. `tools/gen_*.{js,py}` generate the layouts; `tools/bake_mario_*.py` bake the Mario art and fonts. The pre-rename history, with every upstream theme, is on the `main` branch.
