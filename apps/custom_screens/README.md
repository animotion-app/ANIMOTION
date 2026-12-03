# Custom Screens

**Game Boi** (the default): the Game Boi cluster's console on the centre screen, with the car's vitals (rpm, speed, gear, oil, water, fuel, a car on the road) and a music player in the right-hand window (now playing, equaliser, progress and time). SELECT under the screen changes the design, A the LCD colour, B the speed units.

Designs for the iDrive 7 centre screen, drawn live from the car's data (rpm, speed, gear, oil and water temperatures).

**Pocket Dash**: a retro handheld-style dashboard. A small four-shade LCD in a slate body, with a scrolling road, a
little car and a blinking mascot, all drawn from original pixel artwork. The round buttons on the screen work: UNITS
switches mph / km/h, STYLE steps through the LCD colours (lime, green, amber, ice-blue, grey). "All settings" has the same
choices plus the redline and demo data.

Open it from the app list; it draws while it is open on the centre screen. Original artwork only: no console maker's
design, logos or characters.

## Your own mascot picture

Pocket Dash's mascot window can show your own picture. On your computer, in this repo:

    pip install pillow
    python3 tools/bake_mascot.py my_picture.png
    git add apps/custom_screens/art/mascot.json && git commit -m "My mascot" && git push

then update Custom Screens in the Store. The picture is scaled to fit (up to 52 x 92 pixels, keeping its shape) and drawn in
the LCD's four shades by brightness: white and see-through parts show the LCD colour, darker parts get darker shades.
Simple pictures with a clear dark outline look best. `python3 tools/bake_mascot.py --remove` brings back the built-in mascot.
Use your own artwork only.

## Designs

- **Disc Dash** (default): the record window on the right spins while a song plays, with the title and artist scrolling under it and a progress line; a FUEL bar replaces the water temperature. Set "Fuel tank size" to your tank so the bar fills right.
- **Pocket Dash**: the mascot window and water temperature.

Switch with the DESIGN pill under the screen, or the Design setting. The music comes from the head unit's own now-playing state; with nothing playing the window says NO MUSIC. The record is drawn by the app (original artwork).
