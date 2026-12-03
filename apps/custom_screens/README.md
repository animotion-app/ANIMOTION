# Custom Screens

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
