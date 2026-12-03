# Changes

Newest first.

## Dec 3 2026

- **Custom Screens 1.3.0:** new design **Game Boi**, now the default (SELECT, the pill under the screen, steps Game Boi → Disc Dash → Pocket Dash). The Game Boi cluster's console redrawn for the centre screen in the same colours: grey body, d-pad, A / B, SELECT / START, speaker slots, the slate bezel with the power light (blinks at the shift point) and the GAME BOI badge, and the lime LCD (amber and the others with A). On the left the car's vitals: rpm bar and counter, speed, gear (D, the number in manual), oil and water temperatures, fuel, and the car driving along the road with the speed. On the right, where the cluster has its picture, a music player: NOW PLAYING, a pixel equaliser that dances while the song plays, title and artist (scrolling when long), progress bar and time, and play / pause. New setting **Temperature (°C / °F)**, default °C, for every design (the Units setting is now just mph / km/h). Drawn in shared/gameboi_screen.js; the now playing reading now also gives the elapsed and total time.

- **Custom Clusters 1.5.0, Custom HUDs 1.1.2:** temperatures are °C in every theme (Mario, 992 GT3 RS, Photo Dash, Disc Dash, Game Boi: oil, water, outside, intake, tyres and the warning limits), while the speed stays mph. A car still showed °F because an older saved "Temperature: Match speed" kept following the mph setting. The setting is now **Temperature (°C / °F)** under a new key (`tempUnit`, default °C, no "Match speed"), so old saved values no longer apply; pick °F there to go back. An app without the setting (the HUD) shows °C too. Game Boi's oil follows the setting again (no more `oilC`).

- **Custom Clusters 1.4.2:** Game Boi is centred on the panel (a car photo showed it sitting left): the console's frame and LCD move 92 px right (frame x 422..1498, centre 960), the A / B buttons, their letters and the speaker slots 40 px left, so the d-pad and A are both 60 px from the edges. Still clear of the driver camera and the bottom strip.

- **Custom Clusters 1.4.1, Custom HUDs 1.1.1:** Game Boi's picture window is animated by the same clock as the Mario ghosts (hud.js sends it about 30 times a second), not the renderer's own clock, so it moves on the car: in Comfort the Zs drift slowly up (3.6 s each, a new one every 1.2 s) and fade; in Sport the picture shakes (harder and tilting in Sport Plus, hardest past 6000 rpm), the lightning bolts strike faster, jump about and grow, and the frame flashes red. The oil temperature on Game Boi is always in °C (token `oilC`), whatever the Temperature setting. The HUD app ships the same hud.js.

- **Custom HUDs 1.1.0:** new HUD layouts **Game Boi** and **Game Boi Sport**, to match the Game Boi cluster: the speed in mph, the gear in a framed box (D, gear numbers in Sport Plus) and the drive mode, in the cluster's pixel font, lit lime on the HUD. Game Boi Sport is amber and adds the rpm counter and a segmented rpm bar like the cluster's (0 to 8, red near the redline, every segment red while the shift light flashes). For both by drive mode: Settings, In Comfort: Game Boi, In Sport: Game Boi Sport. Both keep right of BMW's own speed and inside the part of the HUD seen through the windshield. Layouts from tools/gen_gb_hud.js, the `gbhud` effect in shared/gbdash.js, fonts gb_h_* (tools/bake_lcd_font.py).

- **Custom Clusters 1.4.0, Custom HUDs 1.0.6:** new cluster theme **Game Boi** (Themes: "handheld · sleepy / charged"), the retro handheld console first built as an idv7lol designer theme. A grey console with a d-pad, A / B, SELECT / START, speaker slots and a power light that blinks past the redline; its LCD shows the rpm bar, the speed, a gear box (D, gear numbers in Sport Plus) with the drive mode under it, oil and fuel bars (they blink on the Oil temperature warning and under 15 % fuel), and a car that drives along the road, faster the faster you go, and stops where it is when you stop. The window on the right has a picture per drive mode: in Comfort and Eco Pro a sleepy one that bobs while pixel Zs float up from it; in Sport the LCD turns amber and a charged one shakes (harder and tilting past 6000 rpm) with pixel lightning bolts flickering round it and the frame flashing red. Kept clear of the driver camera, BMW's gear area and the bottom strip. Shaders in shared/gbdash.js (the console in one layer, the pictures in two more), layout from tools/gen_gb_cluster.js, the pixel font at five new sizes (tools/bake_lcd_font.py, gb_*). Change the pictures with `python3 tools/bake_gb_pictures.py --comfort sleepy.png --sport charged.png` (see-through PNGs; needs Pillow), then commit and push `apps/custom_clusters/hud/art/gb-*.json`. The HUD app ships gbdash.js only because hud.js loads it.
- **Custom Clusters 1.5.1, Custom HUDs 1.1.3:** faster to the right picture at start. The apps now remember the last drive mode (last_mode.json in the app's data folder) and build the layout for it straight away. Before, with "Different look per drive mode" on, the first build was the default layout, dropped and drawn again once the car said the mode. The car's own report still wins if the mode changed.

- **Custom Clusters 1.3.0, Custom HUDs 1.0.5:** new cluster theme **Disc Dash** (Themes: "LCD · spinning record · music"). The Disc Dash look on the instrument cluster: a four-shade LCD with the rpm bar, speed, gear box, oil and **fuel** bars, a car on a scrolling road, and a box on the right with an original pixel-art record that spins while a song plays, with the title and artist running through under it and a progress line (the head unit's media state). "Disc Dash: LCD colour" setting (lime, green, amber, ice blue, grey) so it is not glaring at night. Its pixel font is our own (tools/bake_lcd_font.py); layout from tools/gen_dd_cluster.js, shader shared/ddash.js. The HUD app ships ddash.js only because hud.js loads it.

- **Custom Screens 1.2.0:** new design **Disc Dash** (now the default; the DESIGN pill under the screen or the Design setting switches back to Pocket Dash). The right-hand window is an original pixel-art record that spins while a song plays, with the title and artist scrolling under it and a progress line (the head unit's media state, as in the Vector cluster's music panel). FUEL bar in place of H2O (litres from the car, "Fuel tank size" setting for the full mark). The LCD font gains the missing letters (B J Q U V W X Y Z) and some punctuation.

- **Custom Screens 1.1.0:** your own mascot picture. Run `python3 tools/bake_mascot.py my_picture.png` on your computer (needs Pillow), commit and push `apps/custom_screens/art/mascot.json`, and Pocket Dash draws it in the mascot window in the LCD's shades. Without that file the built-in mascot is used; `--remove` goes back to it.

- **Custom Screens 1.0.1:** Pocket Dash gets a light grey body, a bright lime LCD (the new default), and its own button layout (UNITS and STYLE side by side).

- **Custom Screens 1.0.0 (new app):** designs for the centre screen. First design: Pocket Dash, a retro handheld-style dash with rpm bar, speed, gear, oil and water temperatures, a scrolling road and a blinking mascot; four LCD colours; UNITS and STYLE buttons on screen.

- **Custom HUDs 1.0.4:** fixes the HUD app not starting. It shares hud.js with the clusters, which since Photo Dash needs pdash.js and photo.js, and the HUD app did not ship them.

- **Custom Clusters 1.2.2, Custom HUDs 1.0.3:** the Signals tab (Signal finder) is removed again.

- **Custom Clusters 1.2.1:** the Signals tab no longer slows the dash: the signal list is no longer read at app start, nor parsed whole into memory. It is scanned in small pieces, in the background, only the first time the tab opens, and keeps just the best 300 matches per filter (no more "Everything" list, which was the one that went over 600).

- **Custom Clusters 1.2.0:** new **Signals** tab (Signal finder): reads the head unit's signal list (/etc/oap/someip/someip-interfaces.json) and shows the names that look like the BC button, the steering wheel, the cluster, or phone / lane-assist, so they can be read off the screen and wired up. Read only. The same lists are written to signal_matches.txt in the app's data folder and the first few go to the log.

## Dec 2 2026

- **Custom Clusters 1.1.2:** temperatures show in °C by default (speed stays in mph). Settings > Temperature units changes it.

- **Custom Clusters 1.1.1:** Photo Dash shows every address the head unit has (cycling every 3 s) with the phone-hotspot one first, since the first one found was an internal network the phone cannot reach.

- **Custom Clusters 1.1.0:** new **Photo Dash** theme: speedometer arc on the left, rev counter arc on the right (colours are settings: speedometer, rev counter, frame), your own photo in a frame in the middle, speed, gear, drive mode, time, range and outside temperature. A phone sends the photo: the app serves a small page on the head unit (port 8099, PIN shown on the cluster until a photo is set, refused above 5 km/h), where you pick a photo, zoom and crop it, and change the colours. Needs the phone and the car on the same network; untested on the car.

- **Custom Clusters 1.0.3:** the 992 GT3 RS rev counter moved down another 20 px (top ring now at y 148) after a photo showed it still just clipped at the top.

- **Custom Clusters 1.0.2, Custom HUDs 1.0.1:** tapping a theme or layout on the Look tab while "Change with SPORT / COMFORT / ECO PRO" is on now sets Comfort, Sport and Eco together, so flicking between Mario and 992 GT3 RS keeps the choice in every drive mode. The In Comfort / In Sport rows in Settings still override one mode. Comfort and Sport now both default to Mario.

- **Custom Clusters 1.0.1:** the 992 GT3 RS rev counter (and the Waze window that replaces it) moved down 44 px so its top clears the driver camera's notch (x 760..1160, y 0..110); it ended at y 630, above BMW's bottom strip.

- **Custom Clusters 1.0.0, Custom HUDs 1.0.0:** my own pack, split off `main`. Only my designs: the Mario and 992 GT3 RS cluster themes, and the Mario, Mario Sport, 992 GT3 RS and 992 GT3 RS Sport HUD layouts. New app ids and logging ids, so they install next to nothing else; uninstall Cluster Themes and HUD Widgets first. Holiday editions are off by default. The full history up to Cluster Themes 0.21.1 / HUD Widgets 0.18.0 is in `CHANGELOG.md` on `main`.
