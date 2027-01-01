'use strict';
/**
 * The drawing engine, shared by every bimmer-lab app that draws through cluster-render
 * (robertnisipeanu/idrive-apps, native/cluster-render): it connects, builds the active layout's layers in
 * the active theme (one effect layer per shader widget, the image widgets packed into sheets, below), and
 * keeps live widgets updated from the kit's car.js.
 * Started by an app's main.js with the kit's ctx (settings, signals, log, spec, dataDir).
 * It lives in the repo's shared/ folder; app.json "shared" ships it with each app.
 *
 * Which display: app.json config.target, "hud" (800x480, the windshield HUD; the default) or
 * "panel" (1920x720, the whole instrument cluster, drawn over BMW's own gauges).
 * config.statusName names it on the status row ("HUD", "Cluster").
 * Which layout: with the "byMode" setting on and the car's drive mode known (FES
 * statusFESVehicleDynamicSwitchHMI), the "inComfort" / "inSport" / "inEco" setting; otherwise "hudLayout".
 * The layout name "off" draws nothing, so BMW's own HUD or cluster shows (and the other app can have the
 * shared scene: cluster-render never shows the HUD and the cluster panel at once). The two apps tell each other
 * what they show (screen.js): when the driver gives the screen to the other one (page.js asks first), this one
 * draws nothing until a theme or layout is picked on its own page again.
 * The colour theme is the layout's own "theme" when it has one (the cluster themes), else the "hudTheme"
 * setting (auto = Night after sunset).
 *
 * Effect shaders: cluster-render's v_uv has (0,0) at the TOP-left (PROTOCOL.md; confirmed on the car,
 * Nov 4 2026, when a box's header strip drew at the bottom). The bench draws the same way.
 *
 * Layer packing (Nov 5 2026): cluster-render draws at most 8 layers per client connection (its
 * CompositorLimits.per_client; 32 across all clients; a 9th is refused with "too many layers"), which the car
 * photos showed as a theme's shaders plus the first few text widgets. So the image widgets (text, scale, stripe, badge, gridlabels, icon, swatchimg) are
 * packed into SHEETS, one image layer per sheet, instead of one layer each. Widgets are grouped by
 * (class, z) and placed in file order: a widget goes into the first sheet of its group opened after every
 * earlier layer or widget its rect intersects (so an image widget never clobbers one it overlaps, and
 * file order still decides what is on top) AND whose union box with it stays within the sheet size limit,
 * else a new sheet is opened. A sheet's rect is the union box of its members (iw/ih that size). On create
 * every member is painted into a local buffer and the sheet is sent whole once (a 1920x720 RGBA whole write
 * is 5,529,600 bytes, under the 5,529,664 message limit; the client keeps its own whole copy); after that
 * every member update is a dirty rect of the sheet, translated by the sheet's offset (_blit; gridlabels
 * keeps its small-rects path). Effect widgets are one layer each, as before. An image widget with
 * "own": true gets its own layer as before (the calibration probes use it to count how many layers the car
 * draws).
 * Sheet size vs layer count: a rebuild re-sends every sheet whole, through the car's upload budget (floor
 * 2000 KB/s, ceiling 5500, the HUD gets at most half), so sheets are kept small: the limit starts at a
 * quarter of the target area (345,600 px on the panel, 96,000 on the HUD). If that needs more than
 * LAYER_BUDGET (8) layers in all (effects + own + sheets), the limit is doubled and the layout re-planned,
 * up to unlimited; if even unlimited needs more than 8, a warning says so and the layout is drawn anyway.
 * The rebuild log line names the layout, widget and layer counts, the limit used and the bytes of the
 * whole-sheet writes; the status row names the layer count, not the widget count; and two seconds after a
 * rebuild cluster-render's own status text is asked for and logged.
 *
 * Widget types (hud/layouts/*.json, or <data>/layouts/ overrides, see layouts.js):
 *   text      image layer; template tokens below, a font from hud/fonts, colour role
 *   scale     image layer; the shift bar's rpm numbers (0 .. bar max / 1000), evenly spread
 *   stripe    image layer; the M tricolour stripe
 *   shiftbar  effect layer; shaders.js shiftbar, lit by rpm, zones from the redline
 *   arc       effect layer; shaders.js arc, lit by a signal between min and max
 *   revbar    effect layer; shaders.js revbar, the G20-style slanted rev bar (Redline layout):
 *             "barH" bar height, "top" room for the marks above it, "slant" px, "over" rpm past the
 *             redline's thousand the scale runs to (1000: a 7000 redline gives 0..8)
 *   lights    effect layer; shaders.js lights, shift lights filling from "from" rpm (3000) up to the shift point
 *   badge     image layer; a rounded tag with text: "tone" verdict (the last shift's grade colour) or cold
 *   fill      effect layer; a solid colour (role "color", default "bg") over the whole widget, with an
 *             optional see-through "hole": [x, y, w, h] in target px, cut only while the bool setting
 *             "holeWhen" is on (true: always; the cluster's map window), shrunk by "holeInset" px on every side (6) with
 *             "holeRadius" px corners (28), so BMW's own cluster doesn't peek out at the window's corners.
 *             Opaque fill hides BMW's gauges under it.
 *   box       effect layer; a framed box: "fill" and "line" roles, "border" px, "radius" px, and a
 *             header strip "head" px tall in role "headColor" (its label is a text widget on top)
 *   mdash     effect layer; the M theme's whole backdrop (shaders.js mdash): "card" [x, yBottom, rBottom, rTop] (the
 *             left card, traced off the M8 photo: outer edge x, bottom y, the big round at the bottom outer corner, the
 *             rounding where the top curve meets the outer edge; the right card is its mirror), "cardTop" [a, b, c] (the
 *             card's top edge, y = a x^2 + b x + c), "cardCutR" [cx, cy, r] (the right card's lower outer corner cut on
 *             that circle, in the mirrored left frame), "cardFill" 0..1 (grey level, 0 = black: outline only), "blade" { xm, ym,
 *             kTop, kBot, round } (the left rev blade's outer edge, as mtach; the card ends "bladeGap" px before it),
 *             "line" [x0, y, x1, cap], "tyres" [cx, cy, scale] (the tyre block's car glyph and dividers; the eight
 *             readouts are text widgets with {{tyreP:FL}} .. {{tyreT:RR}} and {{u:pressure}}), "gaugeL" / "gaugeR" { cx, cy, r, (a dial as the M8's: a thin glass bracket whose outer edge is the circle cx, cy, r, lit from the bottom up to the value, drawn over the card; the right one is the left one's mirror)
 *             signal, min, max }, "mark" [x, y, scale], "segbars" [{ x, y, w, h, max, signal } x up to 4] (the
 *             setup level bars, "segSlant" px; the segment at round(signal) is red). Positions in target px.
 *   mtach     effect layer; the M rev bar: "side" left|right, "max" rpm, and in target px for the LEFT bar
 *             "y0" (0 rpm), "y8" (max), "ym" (the bend), "xm" (outer edge x at the bend; the right bar gives
 *             its own, mirrored), "kTop" / "kBot" (x per y px above / below the bend), "round", "wBot" / "wTop" / "wBend"
 *   mview     effect layer; the whole M view theme (shaders.js mview, layout made by design/gen_mview.py): "path" (the
 *             left scale's line, target px, at most 32 points, its corners already rounded; the right scale is its
 *             mirror), "scale" [arc length at 0, at the top mark], "dial" [x, y, r] and "dialAng" [full, empty] (the fuel
 *             dial; the oil one is its mirror), "line" [x0, x1, y, bottom line end x]; speed 0..MVIEW_SPEED, revs
 *             0..MVIEW_RPM; the map window as fill ("hole", "holeWhen"), an oval feathered over "holeOval" px if set;
 *             "panel" [[top x, y], [middle x, y], [bottom x, y], inset]: the dark panel inside the left scale (from
 *             inset px inside the line to that chevron edge; mirrored right) and BMW's red glow by the needle. A layout with "mapLive": true and no widget
 *             toggled on mapUp opens and closes the window by u_hole alone, without a rebuild
 *   vdash     effect layer; the whole Vector theme (shaders.js vdash, layout made by design/gen_vector.py): "tach" [cx, cy,
 *             inner r, outer r, start deg, sweep deg, segments] (revs 0..VDASH_RPM), "segs" (the bracket lines, at most
 *             20: [x0, y0, x1, y1, width, brightness 0..1]), "rings" (at most 4: {cx, cy, r, signal, min, max, color
 *             [r, g, b] 0..1}), "bars" (at most 3, gone while the map shows: {x, y, w, signal, min, max}), "panel" [x, y,
 *             w, h] (the music panel's plate), "vinyl" [cx, cy, r] (red label while something plays), "prog" [x, y, w]
 *             (the track's progress); the map window as fill ("hole", "holeWhen") with its corners cut "holeCut" px
 *   sdash     effect layer; the whole Sport theme (shaders.js sdash), optional "road" [horizonY, scale] (a road in the
 *             middle while no map shows, its dashes running with the speed): "geo" [yTop, yBend, yBottom, xBend] and
 *             "k" [above, below, round] for the left bracket's outer line (the right one is mirrored), "band"
 *             width, "inner" (the inner line's distance from the outer one), "scale" [y of 0, y of the top mark],
 *             "ticks" [speed, rpm], "rpmMax" (speed follows SPEED_SCALE), "fuelSeg" / "oilSeg" [fullX, fullY,
 *             emptyX, emptyY], "strip" [left end x, y, h, slant], "topEnd" x; the middle is black, and the map
 *             window is cut see-through while "holeWhen" is on ("hole", "holeInset", "holeRadius" as fill)
 *   segbar    effect layer; "max" segments, the first round(signal) lit (e.g. "setupLevel:engine"), "slant" px
 *   icon      image layer; a line icon from icons.js ("icon": gauge, shock, wheel, cog, stack, therm, oilcan, fuel)
 *   cruise    image layer; the cruise control as BMW's own HUD shows it (cruise.js, cruise_paint.js): SET between two lines,
 *             the set speed in a round sign (a road sign while it is the speed limit the car has read; the next limit small
 *             over it), the distance bars, the steering wheel while the car steers; green while it holds the speed, grey on
 *             standby; nothing while both are off. Repainted only when that changes. "font" the figures, "labelFont" SET (both need their characters), "color" a theme role for
 *             the text (BMW's white without it: a theme's fg can be dark ink), "bars": false leaves the distance bars out. About 3.3:1 wide (220x66).
 *   arc also takes "start" and "sweep" in degrees (clockwise from 12 o'clock; negative = anticlockwise)
 *   grid      calibration: effect layer of lines every "step" px (brighter every "major" steps)
 *   gridlabels  calibration: image layer, "x/y" at every "step" px (only the labels are uploaded); "back": on a dark plate; "cells": the square's name (C12) instead
 *   swatch    calibration: effect layer (calibration.js SWATCH), "steps" (11) grey steps 0..1 over the top
 *             half, four dark test colours over the bottom half
 *   swatchimg calibration: image layer, the identical picture painted into pixels (calibration.js
 *             swatchImage), so a photo of the two strips shows how the effect and image paths differ
 *   atext     effect layer (shaders.js atext): text drawn by the GPU from a glyph atlas, the probe for the path
 *             that needs no pixel writes. The font's glyphs go up once per connection as an R8 asset (one byte a
 *             pixel, not a layer, shared by every atext widget on that font); the widget is "cells" equal cells
 *             across its width ("w" / cells wide each; the glyphs keep their shape when w = cells x the font's
 *             widest advance and h = its cell height, logged at creation), and a new value is one uniform
 *             message of glyph codes. "text" tokens as text, "font", "color" role, "align" left | right | center.
 *             Up to 32 cells; only the characters the font has.
 *   meter     effect layer (shaders.js meter): a segmented bar, "signal" between "min" and "max" (raw units: km/h, C,
 *             bar, rpm), "segments" (20), "gap" px (4), "vertical": true fills upward; "colors" [3 roles] lit below
 *             "at"[0] / up to "at"[1] / past it (fractions of the bar), "trackColor" (track); "peak": ms (true = 3 s)
 *             holds the highest segment lit in "peakColor" (fg). arc takes "peak" too: a dot on the stroke.
 *   gmeter    effect layer (shaders.js gmeter): a G-meter: a bezel, rings every 0.25 g (0.5 g past 1.2 g) out to the
 *             setting "gRange" (1.2 g; the layout's "max" only when the setting is missing), the grip envelope (the
 *             furthest g this drive in 48 directions, role "envColor", fg), a trail of the last "gTrail" seconds (2;
 *             0 = none) and the dot: role "dot" (fg) under 0.5 g, amber to 0.8 g, the shift red past it; roles "line"
 *             (dim), "lineAlpha" 0-255 (150; 255 on the HUD, where see-through is faint). The dot moves the way the
 *             car accelerates (into the turn, up when speeding up), as cauliflowermossgrape's G-Force draws it; the
 *             settings "gFlipLat" (the car's left / right the other way round) / "gFlipLong" (brake on top) swap the
 *             drawing, a layout's "flipX" / "flipY" swap again. g is averaged over 150 ms and a sample over 3 g is
 *             dropped (also for the tokens). The envelope and the bests (tokens, the page's G-meter tab) last until
 *             resetG(), the app's restart or the switch between demo and car data.
 *   revarc    effect layer (shaders.js revarc): a segmented rev arc, the Rally theme's: centre "center" [x, y] (layer px, may
 *             sit below the layer), outer radius "r", "band" px (40), "start" / "sweep" degrees clockwise from 12 o'clock,
 *             "segments" (30); colours, flash and scale as the shiftbar.
 *   tiles     effect layer (shaders.js tiles): the Dyno theme's readout tiles in ONE layer: the background (role "color",
 *             bg) and up to 14 rounded tiles "tiles": [{ id, x, y, w, h (target px), slot, bar (false: none), toggle }],
 *             each with a thin "accent" strip on top and a bar along the bottom for its slot's sensor (TILE_BAR; zoned
 *             ones run "colors" [bar1, bar2, hot] split at "at" [0.6, 0.85], the rest all bar1). A tile turns role
 *             "warn" while its oil / coolant / boost reading is over the warning limit (put "warnFlash": false on
 *             its texts). Roles "fill" (panel), "line", "trackColor" (track); "radius" (8), "border" (1.5), "strip"
 *             (3), "barH" (6) px. The labels and values are text widgets on top.
 *   ribbon    effect layer (shaders.js ribbon): the Ribbon theme's rev line, one smooth curve under the hood line, panel px:
 *             y = a u^2 + b u + c with u = (x - cx) / half, "curve" [a, b, c], "span" [x0, x1, cx, half]; lit up to rpm / the bar
 *             max, coloured by the theme's "ribbon" { stops: 5 rgb, at: [4 of 0..1] } with a glow, a dot at every thousand (the
 *             last two red). "dip" px: while "Leave room for the driver camera" is on, the middle drops this far (the ends stay)
 *             so the line passes under the camera. A theme with "bulbs": true draws a string of Christmas bulbs instead.
 *             Its numbers are text widgets toggled by the virtual setting "ribScale" (thousands on the scale, "c" added
 *             while the camera dip is on: "7", "7c").
 *   deco      effect layer (shaders.js deco): the Ribbon theme's whole backdrop: role "bg" over the panel, a rounded frame
 *             "pill" [x, y, w, h] (role "accent") round the gear, and the theme's holiday art ("deco": 1 snow, 2 unused,
 *             3 Fourth of July, 4 New Year, 5 Thanksgiving; colours "decoColors" [3 rgb]) kept out of "keep" [[x0, y0, x1,
 *             y1] x up to 4]. The holiday comes from the "holiday" setting (shared/holidays.js): a layout whose theme has
 *             "holidays": true is drawn in "<theme>_<holiday>" while one is on.
 *   nav       image layer, always its own (never packed): turn-by-turn directions, Redline's (cauliflowermossgrape/
 *             idrive7-apps, MIT; shared/nav.js reads BMW's guidance service, shared/hud_nav.js draws the 200x76 picture:
 *             arrow, distance, street or lanes, "then", roundabouts). The picture is always 200x76; the widget's w / h
 *             place it (a smaller box scales it down, bilinear). Drawn in role "color" (fg), right-aligned ("align":
 *             "left": from its left edge, beside something on its right). Redrawn only when what it
 *             shows changes (the distance counting down sends only the changed rect), see-through while there is no
 *             fresh turn. The setting "navDirections": route (while a route runs), near (under 1 km, or lanes), off (no
 *             layer: the layouts toggle it with "!navDirections=off"). Redline's safety rules hold: no turn older than
 *             3 s, a reply asked before a route change is dropped, no arrow while two phones claim a route, a direction
 *             the car's catalog doesn't name is a dot (never a guessed arrow), BMW's event list is asked once a second
 *             only while a route runs and a nav widget is up with the directions on, with a back-off after failures.
 *             nav.js and hud_nav.js are loaded only when a layout has a nav widget (Cluster Themes never does).
 *             Proven by Redline with CarPlay / Apple Maps only; Waze over CarPlay sends the car no turns.
 *             Any text or badge with "navHide": true is drawn empty while the nav widget shows a turn (a layout with no
 *             free corner puts the directions over something less needed then).
 *   gbchud    the Game Boi Charizard HUD's parts (shared/gbcdash.js, layouts from tools/gen_gbc_hud.js): gbhud's box or rpm
 *             bar, melting ("melt" 0..1, "partH": the part's height; the layer's extra height is room for the drips).
 *   gbcheat / gbcpic  effect layers, the Game Boi Charizard theme (shared/gbcdash.js, layout from tools/gen_gbc_cluster.js),
 *             over a gbdash console ("lcd": "amber" keeps its LCD amber, "carBySpeed": true places the car by the speed):
 *             the heat (Sport: glow, red-hot frame, the screen and buttons drip, the car melts near the dragon; Comfort: the
 *             window's edge glows, small drips), and a picture window per drive mode (an RGBA art, like gbpic) with a pixel
 *             tail fire ("fire": its box, "cell": px, "lines": 1 for heat lines). Both on the clock below.
 *   bssky / bsaura / bsplanet  effect layers, the Beerus Space theme (shared/bsdash.js, layout from tools/gen_bs_cluster.js):
 *             the living space background (the drive mode's picture, R8 assets from tools/bake_bs_art.py, kept per
 *             connection and dropped when another theme shows), Sport's fire round Beerus (bsaura, shown in Sport only),
 *             and a dial planet ("planet": "speed" | "rpm": ring gauge, moon, rings, fuel / oil bar). On the clock below,
 *             at 60 Hz for these.
 *   citysky / citywin  effect layers, the City theme (shared/citydash.js, layout from tools/gen_city_cluster.js): the owner's
 *             night-city picture with the cape billowing (faster with the speed) and, in Sport, the light in the sky blazing
 *             (one R8 asset from tools/bake_city_art.py, kept per connection and dropped when another theme shows; on the
 *             clock below), and a skyscraper's lit windows ("signal", "min", "max" like meter; "cols", "colGap",
 *             "segments", "gap", "at": amber from, red from as fractions).
 *   spidersky  effect layer, the SpiderMan theme (shared/spiderdash.js, layout from tools/gen_spider_cluster.js):
 *             the owner's sunset city, at night in Sport (moon, stars, lit and flashing windows), aircraft lights blinking,
 *             and the swinging man with his web lines rippling in the wind (one R8 asset from tools/bake_spider_art.py, kept
 *             per connection and dropped when another theme shows; on the clock below). Its gauges are citywin columns.
 *   darksky / darkring  effect layers, the Joker theme (shared/darkdash.js, layout from tools/gen_dark_cluster.js): the
 *             owner's neon night city with its lights flickering, lightning, the coat swaying, two helicopters and their
 *             searchlights ending in pools of light (one R8 asset from tools/bake_dark_art.py, kept per connection and
 *             dropped when another theme shows; on the clock below), and a gauge cut into a pool's gobo ("signal", "min",
 *             "max" like meter; "segments", "gap"; a ring: "ring": [cx, cy, r0, r1] in the layer, "start", "sweep"
 *             degrees; a strip: "strip": [x, y, w, h] in the layer; "at": amber from, red from as fractions, a negative
 *             first: all red under that fraction; "lit" / "amb" / "red": theme roles).
 * Text "outline" (a two-tone font with a fill atlas, hud_text.js): the glyph in that role, its fill in "color" / "color2";
 *   "sportOutline" / "sportColor" / "sportColor2": the roles while the car is in Sport.
 * Any image widget: "own": true gives it its own image layer instead of a place in a packed sheet (above).
 * Any widget: "conn": 0..3 puts its layer (or its sheet) on that connection to cluster-render. The 8-layer limit
 *   is per connection, so a second socket from the same app gets another 8 (DukeAPenguin saw 28 layers over four
 *   sockets on his car, Nov 5 2026; the calibration grids probe it here: L5..L16 on connections 2..4). 0 (the
 *   default) is the app's own connection; a layout never asks for more than it needs, each extra one is opened
 *   on first use and named <app id>_<n>. Sheets never span connections.
 * Pixel memory: cluster-render has 16 MiB for every app's images together and counts each image twice
 *   (Compositor::add_image; a layer past it is refused with "the service's pixel memory is full"), so every
 *   image layer costs w*h*8 bytes. The rebuild log and the status row say what a layout costs.
 * Text and badge updates send only the one rectangle around the pixels that changed since the last paint
 *   (changes() below, after PenguinDukeYDAuto/idrive7-EVAHUD's eva_canvas.js, MIT): a 3-digit readout
 *   that goes 123 -> 124 sends its last digit, not the widget.
 *   boxes     effect layer; the GT3 dash's frame in ONE layer (shaders.js boxes; the car draws only a few effect
 *             layers): the background (role "color", default "bg") with the optional map "hole" as fill, and up to
 *             12 framed boxes "boxes": [{ id, x, y, w, h (target px), head (header strip px), border (2), radius
 *             (0), headColor "accent" (else the "head" role), toggle }]. Roles "fill" (panel), "line", "head",
 *             "accent" for all of them; the labels are text widgets on top. Sent as array uniforms (vec4 x 12).
 * Any widget: "toggle": "<bool setting>" hides it when that setting is off, "!<setting>" when it is on,
 * "<choice setting>=<value>" shows it only while that choice is picked (also with "!");
 * "mapUp" (toggle or holeWhen) is not a saved setting: on while the Waze map shows inside the theme (waze.js; the
 * "mapInTheme" setting). The first widget with holeWhen "mapUp" and a "hole" names the map's window: its hole inset by
 * "holeInset", where cluster-render hosts the map (PROTOCOL.md "Hosting from layers", 0.8.2 and newer) on that
 * widget's connection, drawn just under that connection's lowest layer over the window; so every layer of it there is
 * see-through in the window while mapUp. With an older service (Waze on Cluster's "start panel") the map is a content
 * z 0 layer at MAP_SLOT instead, so a frame meant to sit over it is content z 1 or more.
 * "themes": [...] shows it only in those themes. Text "color2": a second role, the colour at the bottom
 * of the box (a top-to-bottom gradient, the chrome look). Text: "hotWhen": "now" turns it the shift red
 * at the shift point; "coldWhen": "cold" turns it blue while the cold guard lowers the shift point.
 * scale: "over" as revbar; "redFrom": true draws the numbers from the redline on in red.
 * lights: "count" (12), "from" rpm (3000) where the first light comes on, "tail" (0): the last "tail" lights are blue
 *   (the GT3 look); "round": true for dots; with the setting "shiftCue" on "countin" (the default) the lights count in
 *   over the last second before an early, latched 5 Hz flash instead, and "from" is not used (shift_cue.js);
 * "off" the alpha of an unlit light (0.14).
 * Text "warnFlash": false: no flash over the warning limit (a tile that turns red itself).
 * Text "showWhen": "abnormal" (or "abnormal:oil" / "abnormal:coolant" on a plain label): empty while that temperature is
 *   normal and the setting "smartTemps" is on; temperature values take their band's colour, outside blue at 3 C and
 *   under (smart_temps.js).
 * Text "showWhen": "media" / "!media" (something with a title is playing, HmiMediaState, or not) and "mapUp" / "!mapUp"
 *   (the Waze map shows inside the theme): empty otherwise, without a rebuild. Text "ellipsis": true: a text wider than
 *   the box is cut to fit, ending in "...". Text "scroll": true: a wider text runs through the box instead (give it a "rate" of 70).
 * Switch-off guard (vehicle_state.js): no new layer while BMW's vehicle state is off / switching on / off, the layers
 *   dropped at 12 or 5 and under, built again when the car is on.
 * HUD holiday colours (shared/hud_holiday.js, the "holiday" setting on the HUD target): the theme's accents in the holiday's
 *   colours, Christmas lights as a string of bulbs, and {{greeting}} (MERRY CHRISTMAS, ...) only while the car stands.
 *   garland   image layer(s), never written in a layout: the holiday light string (shared/garland.js, Nov 13 2026). While the
 *             "holiday" setting picks a holiday (holidays.js, either app) every layout gets one at rebuild time, as the
 *             demo's DEMO tag: glowing C9 bulbs on a thin wire (colours: hud_holiday.js garland()) hung in swags under the
 *             hood line on the cluster, along the top of the visible window on the HUD (tiny "fairy lights" in the strip
 *             above a shift bar that fills the top), kept off every widget, the camera notch ("cameraNotch") and BMW's own
 *             HUD area; split round what is in the way, smaller bulbs where the top is tight, none without room. Not on
 *             the calibration layouts nor a theme with its own holiday art (Ribbon). Each stretch is its own image layer
 *             ("own"), all on the first connection with room for them; past 28 layers in all they share one. Drawn on the
 *             CPU once; while the car stands (under 3 km/h) a few bulbs dim for a moment (at most 4 redraws a second, only
 *             those bulbs' rects sent), moving nothing changes. The rebuild log line "holiday lights" gives its boxes.
 * Text "colorBy": "verdict" colours it by the last shift's grade. Text "near": ["speed" | "rpm", i] turns it
 * "nearColor" (fg) while scale label i is the one nearest the value (BMW lights up the label by the needle).
 *
 * rpm is smoothed (a 120 ms filter, and the readout moves in 50 rpm steps only when it changes by 40 or
 * more), so idle wobble doesn't show, as on BMW's own tach. Shift scoring uses the raw rpm.
 * Boost: FES displayBoostPressure while it's valid, else (app.json config.dme) the engine unit over
 * read-only UDS, absolute pressure minus outside air pressure, as cauliflowermossgrape's car_vitals does.
 *
 * Text tokens: {{speed}} {{u:speed}} {{oil}} {{coolant}} {{boost}} {{u:boost}} {{rpm}}
 * {{gear}} (P / R / N, D3 / S3 / M3 by the shifter programme, or just 3 when the selector position is unknown), {{gearnum}} (3, or P / R / N)
 * {{spd:<i>}} (speed scale label i of SPEED_SCALE: 0..200 mph, 0..320 km/h) {{range}} {{u:distLc}} (mi, km) {{u:dist}} (MI, KM) {{ambient}} (outside, signed: +75) {{u:speedLc}} (mph, km/h) {{speed2}} {{u:speed2Lc}} {{u:speed2}} (the speed in the other unit) {{mediaTitle}} {{mediaArtist}} {{mediaElapsed}} {{speedMph}} (always mph) {{badgeRs}} (the Badge setting's model without BMW lettering, else 992 GT3 RS) {{mediaLeft}} {{mediaTitleCaps}} {{mediaLeftCaps}} (A-Z, 0-9 only; "-3 05") (now playing, HmiMediaState; empty without) {{ampmLc}} (am, pm) {{torque}} {{u:torque}} (lb-ft, Nm) {{torquePct}} {{powerPct}} (% of config.engine's peak) {{boostHi}} {{boostMid}}
 * {{gearBmw}} {{gearFaint}} (BMW's clusters: D with the gear faint before it, the gear alone by hand)
 * (gauge labels for 1.4 / 0.7 bar in the display unit) {{stage}} (P R N, D / S / M by the shifter programme) {{gearInD}} (gear number while in D) {{mode}} (COMFORT, SPORT, SPORT PLUS, SPORT INDIVIDUAL, ECO PRO, ...) {{modeTitle}} (the same in title case: Sport Plus)
 * {{temp:<deg C>}} (that temperature in the display unit, °F rounded to 10, for gauge labels) {{setup:engine|chassis|steering|gearbox}} (what that part is set to in the drive mode now)
 * {{time}} {{ampm}} {{u:temp}} (°F / °C) {{gLat}} {{gLong}} (g, 2 decimals) {{gSide}} ("0.42 L", "0.42 R")
 * {{gFwd}} ("0.31 ACC", "0.31 BRK") {{gBest}} (the most g this drive) {{gMax}} (the G-meter's range, "1.2") {{signal:<car.data() key>}} (raw, 1 decimal).
 * Redline (shift_score.js): {{rpm10}} (rpm to 10) {{shiftAt}} {{lastShift}} {{lastGears}} (4 > 5)
 * {{verdict}} {{shiftPrompt}} (SHIFT at the shift point) {{coldNote}} (only while the oil is cold).
 * Units follow the "units" setting: us = mph, °F, psi; metric = km/h, °C, bar.
 * {{intake}} (intake air, from the engine unit: app.json config.dme.intake) {{boostPeak}} (the highest boost since the last
 * 0-60 run started) {{avgSpeed}} (average moving speed this drive, from its first minute) {{run}} (the 0-60 clock running, else the last time, s) {{runBest}} {{runState}} (READY / GO / DONE)
 * {{runLabel}} (0-60 MPH, 0-100 KM/H): runs.js. {{warm}}: WARMING UP while the oil is under 80 C, then ENGINE WARM.
 * {{badge}}: the model picked on the Badge tab (badges.js), "BMW X3 M40i" with the lettering on, '' for none.
 * Warnings: a text showing oil, coolant or boost (a {{oil}} / {{coolant}} / {{boost}} token, or a readout slot with that
 * sensor) flashes in the shift red while the value is over "warnOil" / "warnCoolant" (C) / "warnBoost" (bar); 0 = off.
 * Shift-light test (testShift(), the page's Alerts tab): for about 4 s the rpm every widget sees climbs from 1500 to just
 * past the shift point and holds there; only while the car stands. Shift scoring keeps the car's own rpm.
 * Play demo (demo_script.js, the page's button): a scripted one-minute drive on the real HUD / cluster with a DEMO tag,
 * only while the car stands; it stops past 5 km/h of the car's own speed. this.car is its stand-in for the kit's Car.
 * Night colours (Cluster Themes "nightDim" on Auto): after sunset (sun.js, at _sunPlace(): the time zone's middle) a layout's own theme is
 * built with its whites and greys at 60 %; the minute timer rebuilds at sunset and sunrise.
 *
 * Boost is a PUSH signal, not a diagnostic poll: tracing cauliflowermossgrape's
 * car_vitals showed its boost reading is de.bmw.infotainment.drivingexcitement.FES /
 * statusSwitchDriveDynamicSport2.displayBoostPressure, factor 0.01, offset 0,
 * invalid 255. car_vitals itself treats that field as unreliable on some cars, so
 * whether this X3 fills it is checked on the first drive. Reported here in bar.
 *
 * Never throws out of a timer or event: the kit turns an uncaught exception into an
 * app exit, and on the car a second unexpected exit uninstalls the app.
 */
const fs = require('fs');
const path = require('path');
const sensors = require('./sensors');
const { CoverArt } = require('./cover_art');
const { WazeCard } = require('./waze_card');
require('./own_kit');                    // (what this app adds to the files it shares with the Arcade)
const { ClusterRender, DEFAULT_PATH } = require('./cluster_render_client.js');
const Layouts = require('./layouts');
const { THEMES, M_STRIPE, LIGHTS, VERDICT, color } = require('./hud_themes');
const ShiftScore = require('./shift_score');
const visible = require('./visible');
const sun = require('./sun');
const textRaster = require('./hud_text');
const cruise = require('./cruise');               // the cruise control as BMW's HUD shows it ("cruise" widget)
const cruisePaint = require('./cruise_paint');
const { paintIcon } = require('./icons');
const shaders = require('./shaders');
const calibration = require('./calibration');
const Car = require('./kit/car');
const Waze = require('./waze');
const WazeHud = require('./waze_hud');
const Screen = require('./screen');
const badges = require('./badges');
const Runs = require('./runs');
const tz = require('./tz');
const holidays = require('./holidays');
const VehicleState = require('./vehicle_state');    // the switch-off guard: no new layer while the car switches off
const ShiftCue = require('./shift_cue');            // the count-in shift lights (setting "shiftCue")
const WL = require('./wldash');                     // Wasteland's scales
const FO = require('./fodash');                     // Fallout's
const MS = require('./msdash');                     // M Sport's (BMW's M Sport cluster: its bands, a plug-in hybrid's power meter)
const TRK = require('./trkdash');                   // ID8 Track's (BMW's Track view: the left side turning with BC)
// the plug-in hybrids' themes: their layers get the hybrid's uniforms (_wlTick), and the speed scale each one draws
// M Sport's centre plate: Waze and our menu's pages in turn (BC steps them); no gear page (the gear is big beside it)
const MS_PAGES = ['waze', 'sport', 'mode', 'media', 'trip', 'fuel', 'oilboost', 'temps', 'tyres', 'g'];   // (sport: BMW's power page)
const MS_PAGES_HYBRID = ['waze', 'battery', 'ranges', 'power', 'flow', 'media', 'trip', 'fuel', 'tyres'];
const MS_MENU_AT = [760, 174];          // the 400 x 360 page in the middle of the plate (572..1349 x 147..561)
// ID8 Track's left side: the speedo, Waze, then the pages, round again (BC); the page in the big left plate (60..780 x 156..579)
const TRK_PAGES = ['speedo'].concat(MS_PAGES);
const TRK_PAGES_HYBRID = ['speedo'].concat(MS_PAGES_HYBRID);
const TRK_MENU_AT = [175, 190];
const STRIPBAR = require('./stripbar');              // the bottom bar of Fallout and Wasteland (setting stripFill)
const WL_TYPES = { wlsky: WL, fosky: FO, mssky: MS, trksky: TRK };
const MHG = require('./mh_geo');                    // M Hybrid: the owner's X3 M dash, its numbers and needles' paths (tools/bake_mh_art.py)
const { Hybrid, stateOf: hybridState } = require('./hybrid');   // a plug-in hybrid's battery, electric range and power
const smartTemps = require('./smart_temps');        // "showWhen": "abnormal", temperature colours, slot bumping
const hudHoliday = require('./hud_holiday');
const DemoShow = require('./demo_script');
const hudData = require('./hud_data');
const GB = require('./gbdash');                     // the Game Boi theme's console (gbdash) and picture windows (gbpic)
const GBS = require('./gbsdash');                   // Game Boi Doctor Strange: his picture (gbpic fx "strange"), the portal (gbsfx)
const NT = require('./ntdash');                                  // Night Tree: its lanterns' swing (_ntSway)
const G5 = require('./g5dash');                    // One Piece Gear 5: the sweep between its pictures (_g5Wipe)
const G5_BAND = 190;                     // half the Gear 5 sweep's cloud band, its roll included (g5dash.js: 150 + 55, less the soft edge)
const GBK = require('./gbkdash');                   // Game Boi Batman: his picture (gbpic fx "bat"), the bats (gbbats), the storm (gbstorm)
const GBC = require('./gbcdash');                   // Game Boi Charizard: the console with the heat (gbcdash), the dragons (gbcpic)
const BS = require('./bsdash');                     // the Beerus Space theme's sky (bssky) and dial planets (bsplanet)
const SC = require('./showcase');                    // the Showcase theme: the driver's picture or clip in the cluster
// the cluster app's own (the HUD app's package may not hold them: loaded only if there, never at the cost of the app)
const optional = (m) => { try { return require(m); } catch (e) { return {}; } };
const { OemPicture } = optional('./oem_picture');   // that picture in the middle of BMW's own dash (theme off)
const { OemTint, hueRgb, PRESETS: OEM_PRESETS } = optional('./oem_tint');
// the collector after each theme built and past 120 MB (mem_tidy.js: the car stops the app past 192 MB); one per process
const { MemTidy } = optional('./mem_tidy');
let memTidy = null;
const { TintCustom, maskSlot } = optional('./oem_tint_custom');
const { OemMenu } = optional('./oem_menu');
const OemMenuPages = optional('./oem_menu_paint');
const { OemAside } = optional('./oem_aside');
const { OemModes, slotOf: oemSlotOf } = optional('./oem_modes');
const { carKind, AUTO: CAR_AUTO } = require('./carkind');      // what kind of car this is: petrol, diesel, M; its own units (ID8, ID8 Track)
const { FuelRate, PID: ENGINE_PID } = optional('./fuelrate');     // the live consumption from the engine unit, where the car sends none
const { Trip } = optional('./trip');               // BMW's trip computer and fuel consumption, for the right-hand menu's Trip and Fuel pages
const { HudMRev } = optional('./hud_mrev');        // BMW's own HUD in Sport Plus: an M style rev counter of ours over it          // BMW's own cluster in a colour: our right-hand menu in place of BMW's, BC steps it         // BMW's own dash in a colour (theme off, the BMW colour wheel)
const { ClusterFx } = optional('./cluster_fx');
const memProbe = optional('./mem_probe');                  // "Measure cluster memory": cluster-render's pixel memory, measured (1.9.40)             // the themes' welcome and goodbye, the weather in the theme (1.7.0)
const { Weather } = optional('./weather');                  // the weather where the car is (MET Norway)
const { PopupWatch } = require('./popup_watch');
const { Relay } = require('./relay');               // the phone link: pictures and clips through ntfy.sh, end to end encrypted
const { Lyrics } = require('./lyrics');             // timed lyrics for the song playing (the Lyric HUD), from LRCLIB
const qr = require('./qr');    // BMW's pop-ups: a window through the theme while one shows
const Mario = require('./mario');                   // the Mario theme's widgets (mariobar, mariosky, mariogl, mariogr, artimg, marioghost)
const Garland = require('./garland');               // the holiday light string (widget type "garland")
const DEMO_AMBER = [255, 176, 40];      // the DEMO tag's colour
const CAL_LAYOUTS = { grid: true, wincal: true, mapcal: true, screentest: true };
const SCREEN_TEST_MS = Number(process.env.ANIMOTION_SCREEN_TEST_MS) || 5 * 60000;   // the screen test turns itself off after this
// sharing the HUD with other kit apps (Redline, issue #4): kit/runtime/hud_claim.js, from cauliflowermossgrape's kit
// (MIT). HUD Widgets is a "standing" app, like Cluster functions: it gives way while another app holds a fresh
// claim, and says it is on so that app hands the HUD back at the car's switch-off.
const { HudClaim } = require('./kit/hud_claim');
const CLAIM_ID = 'idrive_hud_widgets';
const CLAIM_MS = 1000;

const BOOST_SCALE = { factor: 0.01, offset: 0, invalid: 255 }; // see header comment
// the widget types drawn as pixels (image layers, packed into sheets unless "own": true); the rest are shaders
const IMAGE_TYPES = { cruise: true, text: true, scale: true, stripe: true, badge: true, gridlabels: true, icon: true, swatchimg: true, nav: true, garland: true, artimg: true, scpic: true };
const TIME_TYPES = { mariosky: true, mariogl: true, mariogr: true };   // effects that take u_time from the renderer's clock
// Room for the car's messages ("msgRoom", on by default, cluster only): BMW shows its pop-ups (seatbelt, doors, Check Control)
// at the bottom centre of the cluster, over the top of its strip. The app gets no signal when one shows, so every layer
// leaves that area see-through all the time: an effect's shader is wrapped so it fades to nothing there, an image layer's
// pixels are faded there as they are sent. A rounded box in cluster px (x, y, w, h, corner radius), fading over MSG_FEATHER px
// round it. Measured off photos of the X3's popups (Dec 4 2026): the panel from about y 614, about 380 px wide.
// "msgRoom": 'soft' (the default) keeps the theme there at MSG_SOFT of its opacity, so it still reads as one picture and a
// pop-up shows through it; 'clear' fades it out altogether; 'off' draws over the area as before (car photos Dec 4 2026: the
// clear cut-out showed BMW's dark strip panel as a notch in every theme).
const MSG_ROOM = [700, 600, 520, 120, 24], MSG_FEATHER = 64, MSG_SOFT = 0.88;
let msgFloor = 0;                // the opacity left inside the box: set by _msgOn from the setting
/** The see-through factor (0 inside the box .. 1 clear of it) at cluster px (px, py). */
function msgFactor(px, py) {
    const [x, y, w, h, r] = MSG_ROOM;
    const qx = Math.abs(px - (x + w / 2)) - (w / 2 - r), qy = Math.abs(py - (y + h / 2)) - (h / 2 - r);
    const d = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
    const f = d <= 0 ? 0 : d >= MSG_FEATHER ? 1 : d / MSG_FEATHER;
    return msgFloor + (1 - msgFloor) * f * f * (3 - 2 * f);
}
/**
 * BMW's change between its clusters (the owner's video of an M car, Dec 27 2026: "swiching between id8 and id8 track and id7 i
 * want this animation"): the new cluster opens from the middle out to both sides, soft upright edges, the last one staying
 * put outside them. Since Dec 28 2026 the M stripes cover it (m_stripes.js): they shut over the last cluster like doors, the next is
 * made and put up under them, and they open on it (_revealStep, _coverStep); the cut below is for a renderer without that layer.
 * Between these themes only (_reveal...). u_rv is in each one's picture and its GPU speed
 * readout: x 1 all hidden .. 0 all shown (the next cluster, opening), y 0 all shown .. 1 all hidden (the last one, going from
 * the middle out). The car ignores an effect layer's opacity (the owner's video, Dec 28 2026: the next cluster's speed stood
 * on the last one for 2 s, then the last one's on the next), so the readout is cut by the opening itself.
 */
const REVEAL_SET = { ms: 'ms-sky', trk: 'trk-sky', m7: 'm7-sky' }, REVEAL_TYPES = { mssky: 1, trksky: 1, m7sky: 1 };
const WAZE_HINT_MS = 1500;
// both clusters' pictures at most this much: his car refused at 14.2 of the renderer's 16 MiB (Waze's map and BMW's share it),
// Dec 27 2026, and takes 13.0 (BMW M with ID8 Track, the most)
const REVEAL_BYTES = 14 * 1048576;
const REVEAL_MS = 620, REVEAL_WAIT_MS = 5000;
const REVEAL_UNDER = 60;            // the cut runs this far behind the stripes' inner edge (they are 150 px a side)
const REVEAL_KEYS = 10;             // the opening's steps as the service is told them (it runs between them on its own clock)
const STRIPED_MS = 2500;            // the longest the cluster's values wait for the stripes over it (_striped)
const REVEAL_HOLD_FPS = 4;          // other apps' cluster video (Waze's) meanwhile: its 4 MB/s left the new picture 1.3 of the car's 5
// The last cluster's picture stays loaded after a change, so going back sends nothing (2.1 to 2.7 MB): while everything of ours,
// counted twice as the service does, leaves this much of its 16 MiB: Waze's map on its own slot and on the HUD (3.24 + 0.85, measured
// on the owner's car) and a little over
const SPARE_ROOM = 4.2 * 1048576;
// a BMW cluster's number sheets beside its picture, counted twice (ID7's four: 3.1 MiB on the owner's car, the others' up to 2.1)
const sheetRoom = (name) => (name === 'm7' ? 2.7 : 1.5) * 1048576;
const COVER_LEAST_MS = 160, COVER_NEW_MS = 320, COVER_MOST_MS = 1100, COVER_WAIT_MS = 4500;          // under the doors with the next cluster up: for its page and Waze's map to be there
const { MStripes, FS: ST_FS, OPEN_MS: ST_OPEN_MS, TRAVEL: ST_TRAVEL, SLOPE: ST_SLOPE } = require('./m_stripes');
/** How far open (0..1) at f of the time: away gently, then quicker, and out. */
const revealAt = (f) => (f < 0.5 ? 2 * f * f : 1 - Math.pow(-2 * f + 2, 2) / 2);
/** How far from the slanting middle line the next cluster is open, px along x. */
const revealHalf = (h) => { const o = h * ST_TRAVEL; return o + Math.min(o, REVEAL_UNDER); };
const slantOf = (x, y) => x - 960 + ST_SLOPE * (y - 330);
/** What is cut isn't worked out at all, so both clusters' pictures together cost the GPU about one. w: the layer's place. */
function revealShader(fs, w, plain) {
    const re = /void\s+main\s*\(\s*(?:void)?\s*\)/;
    if (!re.test(fs) || !/varying\s+(?:highp\s+|mediump\s+)?vec2\s+v_uv\s*;/.test(fs)) return null;
    const T = ST_TRAVEL.toFixed(1), U = REVEAL_UNDER.toFixed(1), n = (v) => v.toFixed(1);
    return fs.replace(re, 'void rv_main()') + '\nuniform vec4 u_rv;\nfloat rv_half(float h) { float o = h * ' + T + '; return o + min(o, ' + U + '); }\nvoid main() {\n' +
        '    vec2 rvp = v_uv * vec2(' + n(w.w) + ', ' + n(w.h) + ') + vec2(' + n(w.x) + ', ' + n(w.y) + ');\n' +
        '    float rvd = abs(rvp.x - 960.0 + ' + ST_SLOPE.toFixed(3) + ' * (rvp.y - 330.0));\n' +
        '    if (rvd >= rv_half(1.0 - u_rv.x) || rvd < rv_half(u_rv.y)) { gl_FragColor = vec4(0.0); return; }\n    rv_main();\n}\n';
}
/**
 * BMW's own message (Check Control: "Range 27 mi. Please refuel.") and speed limit sign, in our redrawings of its clusters: both
 * are on BMW's dash under ours, the message's upper line and most of the sign above y 660 (the owner's photos, Dec 28 2026).
 * Windows of BMW's own shapes, measured on his photo of the ID7 dash laid on the panel (tools: homography from the scales'
 * numbers). Measured again on a straight close-up of ours in his car (Dec 28 2026, 0.2 px; the first photo had been stretched by up to
 * 7 px there, and the sign showed cut on its left with bits of BMW's dial on its right): the message's box under its white arch, in
 * the middle of the panel to a pixel, the sign's disc. The sign once more against its own white middle and its foot, which BMW's
 * strip shows uncut below y 660 (his photo of 18:17, Dec 28 2026: a step at its foot): half a pixel right and down, 0.3 px more.
 * BMW's green "SET" beside the sign, while the car offers its limit to the cruise control (cruise.js offer): its place from his photo of
 * Dec 30 2026 laid on the panel by the scale's numbers and the sign, x 444 to 497, y 602 to 638. On ID7 it stands where the dial's "mph"
 * does, so that goes with it, as on BMW's.
 * u_bw: x the message's window 0 shut .. 1 open, y the sign's, z the picture's opacity over a shut message window, w SET's.
 */
const CC_FULL_POWER_SOON = 2131, CC_LOW_FUEL_POWER = 2039, RED_LOW_FUEL = 4150, RED_SOON = 3500, RED_SMALL = 3600, RED_SMALL_UP = 18, RED_SMALL_S = 27, RED_EASE_S = 11.5, RED_OIL = [[58, 5000], [62.5, 5120], [64, 5250], [65, 5430], [70]], RED_ORDER_OIL = 60, RED_DOWN = 2400, RED_BACK = 1500;      // an M car's redline while cold (_bmwRed)
const BMW_BOX = { x0: 700, x1: 1220, top: 602.5, foot: 618, bend: 40 }, BMW_SIGN = [538.5, 621.5, 40.7], BMW_SET = { x: 438, m7: 427, y0: 598, y1: 641.5, r: 4 };
function bmwShader(fs, type) {
    const re = /void\s+main\s*\(\s*(?:void)?\s*\)/, B = BMW_BOX, n = (v) => v.toFixed(1);
    const T = BMW_SET, tx = type === 'm7sky' ? T.m7 : T.x, tw = (BMW_SIGN[0] - tx) / 2, th = (T.y1 - T.y0) / 2;
    if (!re.test(fs)) return null;
    return fs.replace(re, 'void bw_main()') + (/uniform\s+vec4\s+u_bw\s*;/.test(fs) ? '' : '\nuniform vec4 u_bw;') + '\nvoid main() {\n    bw_main();\n    vec2 bwp = v_uv * vec2(1920.0, 660.0);\n' +
        '    if (bwp.y < 570.0) return;\n' +
        '    float bwe = clamp(1.0 - min(bwp.x - ' + n(B.x0) + ', ' + n(B.x1) + ' - bwp.x) / ' + n(B.bend) + ', 0.0, 1.0);\n' +      // 1 at either end .. 0 where the arch is level
        '    float bwm = smoothstep(-0.7, 0.7, bwp.y - (' + n(B.top) + ' + ' + n(B.foot - B.top) + ' * bwe * bwe)) * smoothstep(-0.7, 0.7, min(bwp.x - ' + n(B.x0) + ', ' + n(B.x1) + ' - bwp.x));\n' +
        '    float bws = smoothstep(0.7, -0.7, distance(bwp, vec2(' + n(BMW_SIGN[0]) + ', ' + n(BMW_SIGN[1]) + ')) - ' + n(BMW_SIGN[2]) + ');\n' +
        '    vec2 bwt = abs(bwp - vec2(' + n(tx + tw) + ', ' + n(T.y0 + th) + ')) - vec2(' + n(tw - T.r) + ', ' + n(th - T.r) + ');\n' +
        '    bws = max(bws * u_bw.y, u_bw.w * smoothstep(0.7, -0.7, length(max(bwt, 0.0)) + min(max(bwt.x, bwt.y), 0.0) - ' + n(T.r) + '));\n' +
        '    gl_FragColor *= (1.0 - bwm * mix(1.0 - u_bw.z, 1.0, u_bw.x)) * (1.0 - bws);\n}\n';
}
const SIGN_THEMES = { ms: 1, trk: 1, m7: 1 };
const BELT_BOX_MS = 66000;           // BMW's seat belt box after the start (_bmwMsg)
const LOW_RANGE_KM = [80, 88];      // BMW asks for fuel from about 50 miles on; its message stays up: the window open under the first, shut over the second
/** A layer at (lx, ly) of w x h reaches the message area (with its fade). */
function msgTouches(lx, ly, w, h) {
    const [x, y, mw, mh] = MSG_ROOM, f = MSG_FEATHER;
    return lx < x + mw + f && lx + w > x - f && ly < y + mh + f && ly + h > y - f;
}
const glf = (v) => (Math.round(v * 100) / 100).toFixed(2);
/**
 * An effect's shader with the message area cut out: its main() renamed and a new one that calls it, then fades the colour
 * (alpha and colour together: right for premultiplied and plain blending alike) to nothing over the area, at the layer's
 * own px (v_uv x its size, from the layer's top left). Constants only, no uniform to send. null when the shader has no
 * v_uv or main() to wrap (left as it is).
 */
function msgShader(fs, lx, ly, w, h) {
    const re = /void\s+main\s*\(\s*(?:void)?\s*\)/;
    if (!re.test(fs) || !/varying\s+(?:highp\s+|mediump\s+)?vec2\s+v_uv\s*;/.test(fs) || /msg_main/.test(fs)) return null;
    const [x, y, mw, mh, r] = MSG_ROOM;
    const cx = x + mw / 2 - lx, cy = y + mh / 2 - ly;
    return fs.replace(re, 'void msg_main()') + '\nvoid main() {\n    msg_main();\n' +
        '    vec2 msgp = v_uv * vec2(' + glf(w) + ', ' + glf(h) + ');\n' +
        '    vec2 msgq = abs(msgp - vec2(' + glf(cx) + ', ' + glf(cy) + ')) - vec2(' + glf(mw / 2 - r) + ', ' + glf(mh / 2 - r) + ');\n' +
        '    float msgd = length(max(msgq, 0.0)) + min(max(msgq.x, msgq.y), 0.0) - ' + glf(r) + ';\n' +
        '    gl_FragColor *= mix(' + glf(msgFloor) + ', 1.0, smoothstep(0.0, ' + glf(MSG_FEATHER) + ', msgd));\n}\n';
}
/**
 * A theme's Waze window (layout "mapWin", Dec 5 2026): the effect fs of a widget with "mapWin": true at (lx, ly), w x h,
 * made see-through inside a rounded window that hud.js animates (uniform u_wzw: x, y, w, h in panel px, w 0 = none;
 * its corner radius in u_wzc.w) with a ring round it (u_wzc: rgb 0..1, the ring's width in px from u_wzr.x). The map is
 * hosted under the connection's lowest layer (that widget's), so it shows through. Null when fs can't take it.
 * glow (layout mapWin "glow": true, Batman's): a soft light round the window in the ring's colour instead of the ring, as if
 * the window were lit from outside (the searchlight).
 * scroll (layout mapWin "style": "scroll", One Piece Luffy's, Dec 17 2026: the owner, "make something more fitting into the
 * theme and have it a decent size"): a treasure map, the map on a sheet of parchment with a ragged, burnt edge and a wooden
 * roller with brass ends along its top and its foot (the ring's colour on the brass); with "unroll" the window opens
 * downward and upward from its middle at full width, so the rollers part as the scroll unrolls. About 60 tokens more.
 */
function winShader(fs, lx, ly, w, h, glow, style) {
    const re = /void\s+main\s*\(\s*(?:void)?\s*\)/;
    if (!re.test(fs) || !/varying\s+(?:highp\s+|mediump\s+)?vec2\s+v_uv\s*;/.test(fs) || /wz_main/.test(fs)) return null;
    // a theme that draws its own window (it declares u_wzw itself: M Hybrid, BMW's map between its panels): as it is
    if (/uniform\s+vec4\s+u_wzw\s*;/.test(fs)) return fs;
    return fs.replace(re, 'void wz_main()') + '\nuniform vec4 u_wzw;\nuniform vec4 u_wzc;\nvoid main() {\n    wz_main();\n' +
        '    if (u_wzw.z > 0.5) {\n' +
        '        vec2 wzp = v_uv * vec2(' + glf(w) + ', ' + glf(h) + ') + vec2(' + glf(lx) + ', ' + glf(ly) + ');\n' +
        '        float wzr = min(u_wzc.w, 0.5 * min(u_wzw.z, u_wzw.w));\n' +
        '        vec2 wzq = abs(wzp - (u_wzw.xy + 0.5 * u_wzw.zw)) - (0.5 * u_wzw.zw - vec2(wzr));\n' +
        '        float wzd = length(max(wzq, 0.0)) + min(max(wzq.x, wzq.y), 0.0) - wzr;\n' +
        '        gl_FragColor *= clamp(wzd + 0.5, 0.0, 1.0);\n' +
        (style === 'scroll' ? scrollFrag() : glow
            ? '        float wzk = clamp(wzd + 0.5, 0.0, 1.0) * (0.75 * exp(-wzd / 9.0) + 0.3 * exp(-wzd / 28.0));\n'
            : '        float wzk = clamp(wzd + 0.5, 0.0, 1.0) * clamp(5.5 - wzd, 0.0, 1.0);\n') +
        (style === 'scroll' ? '' : '        gl_FragColor = mix(gl_FragColor, vec4(u_wzc.rgb, 1.0), wzk);\n') +
        '    }\n}\n';
}
/** The treasure map's frame (winShader style "scroll"): parchment 16 px wide round the window (wzd 0..16, its outer edge
 *  ragged and scorched, its inner edge a little shadow over the map), the two rollers across its top and its foot. */
function scrollFrag() {
    return [
        '        vec2 wzc = u_wzw.xy + 0.5 * u_wzw.zw, wzh = 0.5 * u_wzw.zw;',
        '        float wzn = 2.6 * sin(wzp.x * 0.23 + wzp.y * 0.07) + 1.7 * sin(wzp.y * 0.31 - wzp.x * 0.13) + 1.1 * sin((wzp.x + wzp.y) * 0.71);',
        '        float wze = 16.0 + wzn;',
        '        float wzin = clamp(wzd + 0.5, 0.0, 1.0) * clamp(wze - wzd + 0.5, 0.0, 1.0);',
        '        float wzg = 0.5 + 0.5 * sin(wzp.x * 0.09 + 1.7 * sin(wzp.y * 0.05)) * sin(wzp.y * 0.11 + wzp.x * 0.03);',
        '        vec3 wzpc = mix(vec3(0.62, 0.47, 0.27), vec3(0.88, 0.77, 0.55), wzg);',
        '        wzpc *= mix(0.35, 1.0, clamp((wze - wzd) / 5.0, 0.0, 1.0));',
        '        gl_FragColor = mix(gl_FragColor, vec4(wzpc, 1.0), wzin);',
        // inside, the map's edge in the parchment's shadow
        '        float wzs = clamp(-wzd / 9.0, 0.0, 1.0);',
        '        gl_FragColor = mix(gl_FragColor, vec4(0.16, 0.09, 0.03, 1.0), (1.0 - wzs) * 0.55 * step(wzd, 0.0));',
        // the rollers: just over the parchment's top and foot, longer than it, brass at the ends
        '        float wzx = abs(wzp.x - wzc.x), wzl = wzh.x + 26.0;',
    ].concat(['wzc.y - wzh.y - 12.0', 'wzc.y + wzh.y + 12.0'].map((ry, i) => [
        '        {',
        '            float ry' + i + ' = ' + ry + ';',
        '            float t = (wzp.y - ry' + i + ') / 11.0;',
        '            float body = clamp((1.0 - abs(t)) * 11.0, 0.0, 1.0) * clamp(wzl - wzx + 0.5, 0.0, 1.0);',
        '            float sh = sqrt(max(0.0, 1.0 - t * t));',
        '            vec3 wood = vec3(0.40, 0.22, 0.10) * (0.45 + 0.6 * sh) + vec3(0.25, 0.16, 0.08) * pow(max(0.0, 1.0 - abs(t + 0.45) * 3.0), 2.0);',
        '            wood *= 0.9 + 0.1 * sin(wzp.x * 0.6 + 3.0 * sin(wzp.x * 0.05));',
        '            gl_FragColor = mix(gl_FragColor, vec4(wood, 1.0), body);',
        '            vec2 kq = vec2(wzx - wzl, wzp.y - ry' + i + ');',
        '            float kd = length(kq / vec2(7.0, 14.0));',
        '            float knob = clamp((1.0 - kd) * 9.0, 0.0, 1.0);',
        '            vec3 brass = mix(vec3(0.55, 0.38, 0.12), u_wzc.rgb, 0.5) * (0.55 + 0.7 * sqrt(max(0.0, 1.0 - kd * kd))) + vec3(0.3) * pow(max(0.0, 1.0 - length(kq - vec2(-2.0, -5.0)) / 4.0), 2.0);',
        '            gl_FragColor = mix(gl_FragColor, vec4(brass, 1.0), knob);',
        '        }',
    ].join('\n'))).concat(['']).join('\n');
}
/**
 * Image pixels on their way to a layer at (ox, oy) (cluster px), faded over the message area: rects in the layer's px with
 * their rows packed one after another in buf (null: the whole w x h layer). A copy when anything changes, so the caller's
 * buffer (kept to find what changed next time) stays as painted.
 */
function msgPixels(buf, rects, ox, oy, lw, lh) {
    const rs = rects && rects.length ? rects : [{ x: 0, y: 0, w: lw, h: lh }];
    const [mx, my, mw, mh] = MSG_ROOM, f = MSG_FEATHER;
    let out = null, off = 0;
    rs.forEach((r) => {
        const x0 = Math.max(r.x, mx - f - ox), x1 = Math.min(r.x + r.w, mx + mw + f - ox);
        const y0 = Math.max(r.y, my - f - oy), y1 = Math.min(r.y + r.h, my + mh + f - oy);
        if (x0 < x1 && y0 < y1) {
            if (!out) out = Buffer.from(buf);
            for (let yy = y0; yy < y1; yy++) {
                for (let xx = x0; xx < x1; xx++) {
                    const k = msgFactor(xx + ox + 0.5, yy + oy + 0.5);
                    if (k >= 1) continue;
                    const i = off + ((yy - r.y) * r.w + (xx - r.x)) * 4;
                    if (k <= 0) { out[i] = 0; out[i + 1] = 0; out[i + 2] = 0; out[i + 3] = 0; }
                    else { out[i] = Math.round(out[i] * k); out[i + 1] = Math.round(out[i + 1] * k); out[i + 2] = Math.round(out[i + 2] * k); out[i + 3] = Math.round(out[i + 3] * k); }
                }
            }
        }
        off += r.w * r.h * 4;
    });
    return out || buf;
}
const BS_TYPES = { bssky: true, bsaura: true, bsplanet: true };
// the Game Boi consoles that widen for the Waze window (u_e.x / u_gbm.z: px each way, hud.js mapShift)
const GB_CONSOLES = { gbdash: true, gbcdash: true, gbcheat: true };
// the picture themes' effect layers and the atlas each one samples (Batman, SpiderMan): u_cm, u_cb and the clock as citysky
const SKY_TYPES = { citysky: 'city-sky', spidersky: 'spider-sky', darksky: 'dark-sky', ntsky: 'nt-sky', g5sky: 'g5-sky', aotsky: 'aot-sky', wlsky: 'wl-sky', fosky: 'fo-sky', mssky: 'ms-sky', m7sky: 'm7-sky', trksky: 'trk-sky' };
/** The two-picture skies that sweep from one picture to the other into and out of Sport Plus (_g5Wipe; u_g5): One Piece
 *  Gear 5's and Attack on Titan's (shared/aotdash.js), and the "showWhen" values of each picture's numbers. */
const SWEEP_SKY = { g5sky: 'One Piece Gear 5', aotsky: 'Attack on Titan' };
/** Their HUDs (one layer each, the same sweep across it: _g5Hud). */
const HUD_SWEEP = { g5hud: 'One Piece Gear 5', aothud: 'Attack on Titan' };
const SWEEP_SHOW = Object.assign(Object.create(null), { g5c: 0, g5s: 1, aotc: 0, aots: 1 });
// Beerus Space layers that play the Waze window's opening (u_cb, as the skies above)
const CB_BS = { bssky: true, bsaura: true };
// theme levels (the owner, Dec 9 2026: every ID7 car): 0 full; 1 light: these decorative layers left out and the theme
// clock at most 20 a second; 2 still: no theme clock at all (the picture holds, the readouts still update). A crash steps
// the theme down a level (theme guard); one at still turns it off.
const DECOR_TYPES = { marioghost: true, bsaura: true, gbcheat: true, gbstorm: true, gbsfx: true };
const LEVEL_NAME = ['full', 'light', 'still'];
const PROVE_MS = Number(process.env.ANIMOTION_PROVE_MS) || 10 * 60000;   // cautious start: how long a theme runs without trouble before it goes full
const MEM_STOP_MB = Number(process.env.ANIMOTION_MEM_STOP_MB) || 180;   // an orderly exit at or past this: the car's memory threshold (192 MB), not a crash (theme guard)
// slow-moving backgrounds (1.9.21, the owner Dec 10 2026: lighter on weaker cars; a setting until 1.9.169, always on
// now). These follow a second clock sent on every other tick of the theme clock (evenly, so no judder): in Lighter (30 a second)
// they move at 15. In Low power, or a theme stepped down to light (20 a second), only the gentlest (SLOW_LOW) slow, to 10:
// Charizard's melting console and Beerus Space's planets, whose motions are slow sines and turns; Beerus Space's sky keeps
// 20 there for its shooting stars. Never Batman's or SpiderMan's sky (the owner, Dec 8: the cape and the light looked
// choppy at 30), fire, heat shimmer, the pictures' sparks, the ghosts (cheap), the HUDs, the needles or the readouts.
const SLOW_TYPES = { gbcdash: true, bssky: true, bsplanet: true };
const SLOW_LOW = { gbcdash: true, bsplanet: true };
// the themes' clock (u_clock) starts again after this long on one drive (see _clockRestart)
const CLOCK_WRAP_S = 3600;
const CLOCK_TYPES = { marioghost: true, gbpic: true, gbbats: true, gbswarm: true, gbroam: true, gbstorm: true, gbsfx: true, gbcdash: true, gbcheat: true, gbcpic: true, gbchud: true, bssky: true, bsaura: true, bsplanet: true, citysky: true, spidersky: true, darksky: true, ntsky: true, nthud: true, g5sky: true, g5hud: true, wlsky: true, fosky: true, mssky: true, m7sky: true, trksky: true, aotsky: true, aothud: true };   // effects on the ghosts' clock (u_clock, hud.js)
const LYRIC_ROW = 38;           // the Lyric HUD's rows: about this many characters of the big font fit
const MH_READY = 0.25;          // M Hybrid's power meter: READY a quarter up the right dial, CHARGE below, eDRIVE above
const LITTLE_POWER = 0.03;      // under 3 % of the electric motor's power: nothing to speak of
const SWOOP_WAIT_MS = 4000;            // a mode change's animation waits at most this long for the cluster back from BMW's pop-up
// BMW's drive-mode pop-up gives the cluster back for a moment and takes it again for about a second (the owner's log, Dec 17
// 2026: Sport Plus on Attack on Titan, "slot locked" 56.03, shown 56.75, locked 57.03, shown 57.87; One Piece Luffy, Attack on
// Titan the same; "few animations are to early which get missed"): an animation starts once the cluster has been ours this
// long with no pop-up again, and a mode that arrives before its pop-up waits a moment for it
const POPUP_SETTLE_MS = 700;
const POPUP_GRACE_MS = 300;
const MODE_HOLD_MS = 2000;     // a new drive mode's theme shows once the mode has held this long
const GUARD_MS = 30000;        // the cluster going down this soon after a theme showed counts against the theme
const GUARD_CALM_MS = 60000;   // a theme up this long starts its count again
const STATUS_ASK_MS = 2000;      // after a rebuild: ask cluster-render for its own status text
// an image layer is "stalled" until its first pixels reach cluster-render, which after a rebuild takes a second or two
// through the upload budget: normal. Only one still stalled this long is logged as a problem (and its recovery)
const STALL_WARN_MS = 5000;
const LAYER_BUDGET = 8;          // cluster-render's limit per client connection (CompositorLimits.per_client; confirmed on the car Nov 5 2026)
const MAX_CONN = 4;              // connections a layout may ask for ("conn"): 32 layers service-wide / 8 per connection
// The map (Waze on Cluster, 1088x480) where "start panel" put it on the panel, BMW's own map view (the calibration
// theme's window): the themes' windows were drawn around it, so a hosted map shows that same part, 1:1 where it fits.
const MAP_SLOT = [416, 120, 1088, 480];
// Waze's car arrow in its map: about this many rows down its 480, in the middle across (the owner's photos, Dec 17 2026: the
// 300 x 300 window over rows 126..426 had it 240 rows down); and where a window shows it, this far down (the road ahead above)
const MAP_ARROW_Y = 366, MAP_ARROW_AT = 0.6;
const PIXEL_BYTES = 16 * 1024 * 1024;   // cluster-render's pixel memory for every app's images together (CompositorLimits.pixel_bytes)
const SHEET_AREA_FRAC = 4;       // the first sheet size limit: 1/4 of the target area (see the header)
const POOF_MS = 700;             // the Mario ghosts' puff when the map opens or closes
const RPM_LEAD_MS = 90;         // the revs' lead (_rpmNow): about what our own easing and the way to the panel take
const TICK_MS = 50;              // 20 Hz: shift bar and gauges
const SPEED_SLOPE_MAX = 0.03;    // km/h per ms (about 0.85 g): a faster change between two speed readings is taken as noise
const CLOCK_BACKLOG = 2048;      // bytes cluster-render may be behind before a theme clock tick is held back
const TEXT_MS = 200;             // text re-draws at most 5 times a second (what BMW's own readouts do)
// Gauges glide (Dec 8 2026, the owner: the cluster's speedo and revs lagged and stepped): a gauge's value goes to the
// service as a short animation from where the needle is now to the new value, over the time since the last update
// (GLIDE_MIN..GLIDE_MAX ms), so cluster-render moves it every frame instead of jumping at the 20 Hz tick. Setting
// "smoothGauges" off: plain jumps, as before.
const GLIDE_MIN = 40, GLIDE_MAX = 160;
const TARGET_SIZES = { hud: [800, 480], panel: [1920, 720] };
const MODE_KEY = { comfort: 'inComfort', sport: 'inSport', eco: 'inEco' };
const BC_HOLD_MS = 800;          // BC held this long: the next theme instead (a short press opens the theme's Waze window)
const BC_CLICK_MS = 450;         // after a short press, this long for another: one press the Waze window, three Waze's map on the HUD
// HUD layouts that swap with their Sport version by themselves (picking either one for any mode: the rev bar in Sport only)
const SPORT_TWIN = { mario: 'mario_sport', gb: 'gb_sport', gbb: 'gbb_sport', gbk: 'gbk_sport', gbs: 'gbs_sport', gbc: 'gbc_sport', bs: 'bs_sport', city: 'city_sport', spider: 'spider_sport', dark: 'dark_sport', nt: 'nt_sport' };
// Custom Clusters' own HUD (config.mergedHud, Dec 5 2026): with "HUD matches the cluster" on, the HUD layout that goes
// with the cluster theme picked now (its Sport twin swaps in by itself)
const FOLLOW = { off: 'off', oemcolor: 'off', mario: 'mario', gb: 'gb', gbb: 'gbb', gbk: 'gbk', gbs: 'gbs', gbc: 'gbc', bs: 'bs', city: 'city', spider: 'spider', dark: 'dark', nt: 'nt', g5: 'g5', aot: 'aot' };
// the all-in-one app (config.merged: the cluster and the HUD in one app) says what it draws here about every second,
// one file per target; Custom Clusters and Custom HUDs (config.yieldToMerged) step aside on that target while it is
// fresh and on, so two apps never draw on the cluster or the HUD at once
const MERGED_DIR = process.env.SCREEN_DIR || '/dev/shm/bimmer-lab';
const MERGED_FRESH_MS = 5000;
// a plug-in hybrid's eDrive mode (issue #31; the idea from FDX100's KurdBimmer Themes): its own theme when the driver
// picked one ("In Hybrid" / "In Electric", Cluster Themes), else the drive mode's
const PHEV_KEY = { hybrid: 'inHybrid', electric: 'inElectric' };
const TYRE_CORNERS = ['FL', 'FR', 'RL', 'RR'];
// the HUD's place (the page's Position tab): settings that move / scale the layers already there, no rebuild
const PLACE_KEYS = ['hudX', 'hudY', 'hudScale', 'wzX', 'wzY', 'wzScale'];
// two places for the HUD (the owner, Dec 13 2026: "two views, waze and no waze", kept across starts): hudX / hudY /
// hudScale with no Waze window, wzX / wzY / wzScale while Waze's map has its window on the HUD; the Position tab moves the
// one showing now
const POS_KEYS = { plain: { x: 'hudX', y: 'hudY', s: 'hudScale' }, wz: { x: 'wzX', y: 'wzY', s: 'wzScale' } };
// Waze's map in a window of our HUD (waze_hud.js; the owner, Dec 13 2026): while Maps on cluster shows its map on the HUD,
// the map goes top left of the part of the HUD the driver sees (visible.HUD_WINDOW 120..680 x 100..380), sized in % of
// the HUD's width (the 1088x480 picture's shape), framed in the theme's line colour; our layout moves into the room
// left beside it (the region where it comes out biggest), made smaller only if it doesn't fit. The driver's own move
// (hudX / hudY) moves the window and our layout together. The setting "With Waze's map on the HUD" (wazeOnHud) picks:
//   big    54 %, 432 x 190 at the HUD's own size (the owner, Dec 13 2026: 34 % "too small, very hard to read"; his HUD
//          Size is 80 %, which makes it 43 %; on the car BMW's own speed and limit sign sat under the window, y ~325..380,
//          Dec 13 photo); its bottom left reaches BMW's Sport rev band (y ~245..280), which draws over it. Our layout: the
//          column right of it, or the strip under it right of BMW's speed, whichever shows it bigger.
//   small  34 %, 272 x 120 (1.9.55), above BMW's items; our layout in the column right of it.
//   hide   our HUD draws nothing while the map shows, and the map keeps the driver's own size and place.
// A Sport layout's rev bar (its "bar" widget at the top, with its RPM label and number and scale numbers: wzBand) goes
// across the top of the HUD above the window, at its own size where it fits (the owner, Dec 13 2026: "in sport mode
// have the rpm at the top of the HUD's boundary as its too small when waze is open"); the window comes under it,
// a little smaller, and the rest of the layout beside it. All of it moves and scales with the HUD's Position.
const WZ_HUD = {
    frame: 4, radius: 12,
    sizes: {
        big: { pct: 54, x: 128, y: 108, rooms: [{ x: 576, y: 104, w: 100, h: 272 }, { x: 360, y: 312, w: 316, h: 64 }],
            sport: { pct: 46, x: 128, y: 184, band: { x: 124, y: 100, w: 552, h: 72 }, rooms: [{ x: 508, y: 180, w: 168, h: 196 }] } },
        small: { pct: 34, x: 128, y: 112, rooms: [{ x: 420, y: 104, w: 256, h: 272 }],
            sport: { pct: 34, x: 128, y: 184, band: { x: 124, y: 100, w: 552, h: 72 }, rooms: [{ x: 412, y: 180, w: 264, h: 196 }] } },
    },
};
// settings that only change what a text shows (the next tick paints it), no rebuild
const LIVE_KEYS = ['warnOil', 'warnCoolant', 'warnBoost', 'badge', 'badgeBMW', 'gFlipLat', 'gFlipLong', 'gRange', 'gTrail'];
// the settings a theme pick writes (_settingName reads them): a write that leaves the shown theme as it is builds nothing
const THEME_KEYS = ['hudLayout', 'inComfort', 'inSport', 'inEco', 'inHybrid', 'inElectric'];
// g (after cauliflowermossgrape's G-Force, MIT, idea only): a sample over G_BAD is a bad reading, not a corner;
// the rest are averaged over G_AVG_MS so kerbs and potholes don't throw the dot about
const G_BAD = 3;
const G_AVG_MS = 150;
// the G-meter's grip envelope: G_SECTORS directions, a reading also lifts the G_SPREAD sectors either side of it
// (by the cosine), so the outline closes up between nearby readings; the trail holds G_TRAIL points
const G_SECTORS = 48, G_SPREAD = 3, G_TRAIL = 16;
const G_ENV_TEX = 64;                   // the envelope asset's width (R8, 64 x 1; sectors in texels 0..47)
// warnings (page.js Alerts): a readout of oil / coolant / boost over its limit flashes in the shift red
const WARN = { oil: 'warnOil', coolant: 'warnCoolant', boost: 'warnBoost' };
const WARN_FLASH_MS = 300;
// a tile's bar (the Dyno theme's "tiles") per sensor (sensors.js id): the raw reading (hud _raw) between min and
// max, "z" for a zoned bar (blue, dark blue, red past u_at); a sensor not here has no bar. rpm runs to the bar max.
const TILE_BAR = {
    rpm: { raw: 'rpm', min: 0, max: 'rpm', z: 1 }, speed: { raw: 'speed', min: 0, max: 260 },
    boost: { raw: 'boost', min: 0, max: 1.6, z: 1 }, torque: { raw: 'torquePct', min: 0, max: 100, z: 1 },
    power: { raw: 'powerPct', min: 0, max: 100, z: 1 }, torquePct: { raw: 'torquePct', min: 0, max: 100, z: 1 },
    powerPct: { raw: 'powerPct', min: 0, max: 100, z: 1 }, oil: { raw: 'oil', min: 40, max: 150, z: 1 },
    coolant: { raw: 'coolant', min: 40, max: 130, z: 1 }, intake: { raw: 'intake', min: 0, max: 80, z: 1 },
    ambient: { raw: 'ambient', min: -20, max: 45 }, gLat: { raw: 'gLat', min: 0, max: 1.2, z: 1, abs: true },
    gLong: { raw: 'gLong', min: 0, max: 1.2, z: 1, abs: true }, fuel: { raw: 'fuel', min: 0, max: 1 },
    range: { raw: 'range', min: 0, max: 700 }, hvSoc: { raw: 'hvSoc', min: 0, max: 100 },
};
const TILE_MAX = 14;       // half a flash: red, then the normal colour
// widgets that show the shift cue (the reaction time is learned only while one of them is drawn)
const MVIEW_RPM = 8000;            // the M view theme's rev scale: 0..8
const MVIEW_SPEED = { us: 200, metric: 330 };
const VDASH_RPM = 8000;            // the Vector theme's rev counter: 0..8
const MEDIA_IF = 'de.bmw.infotainment.hmi.hmimediastate.HmiMediaState';   // the head unit's now playing (front)
const PLAYER_IF = 'de.bmw.infotainment.entertainment.mediaplayer.MediaPlayer';
const PLAYER_KEYS = { 3: 'TITLE', 5: 'ARTIST', 7: 'ALBUM', 17: 'COVER_FILE', 54: 'COVER_SIZE' };
const MEDIA_TYPES = { 1: 'ARTIST', 2: 'ALBUM', 3: 'TITLE' };
/** A song's text for the baked fonts: accents dropped, curly quotes and dashes made plain, the rest left out. */
function mediaText(v) {
    let t = String(v === undefined || v === null ? '' : v);
    try { t = t.normalize('NFD'); } catch (e) { /* no ICU: keep it */ }
    return t.replace(/[\u0300-\u036f]/g, '').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"')
        .replace(/[\u2013\u2014]/g, '-').replace(/\u2026/g, '...').replace(/[^\x20-\x7e]/g, '').replace(/\s+/g, ' ').trim();
}
/** Whether mediaText leaves s readable: most of its letters are Latin (a title half in another script isn't kept as its scraps). */
function mediaReadable(s) {
    const t = String(s || ''), other = (t.match(/[\u0370-\u1dff\u2e80-\ud7ff\ufb50-\ufdff\ufe70-\ufeff]/g) || []).length;
    return !!mediaText(t) && (!other || (mediaText(t).match(/[A-Za-z]/g) || []).length > other);
}
/** Seconds as m:ss. */
function clockOf(sec) { const t = Math.max(0, Math.floor(sec)); return Math.floor(t / 60) + ':' + ('0' + (t % 60)).slice(-2); }   // its speed scale: 0..200 mph by 20, 0..330 km/h by 30 (linear)
const ROAD_DASH_M = 12;            // the Sport road: metres per dash and gap (shaders.js sdash u_road)
const CUE_TYPES = { lights: true, shiftbar: true, mariobar: true, revbar: true, revarc: true, ribbon: true, mtach: true };
// the shift-light test (page.js Alerts): rpm climbs from TEST_FROM to just past the shift point, then holds
const TEST_FROM = 1500, TEST_CLIMB_MS = 2500, TEST_HOLD_MS = 1200;
// night colours (Cluster Themes "nightDim"): after sunset the theme's whites and greys go to this brightness
const NIGHT_DIM = 0.6;
// the car's display units (Vehicle statusNewCurrentUnitsStatusExt, as BMW's own x_call reads them; car_vitals, MIT)
const PRESS_UNITS = { 1: 'BAR', 2: 'KPA', 3: 'PSI' }, TEMP_UNITS = { 1: 'C', 2: 'F' };
const PRESS_TO_BAR = { BAR: 1, KPA: 0.01, PSI: 1 / 14.5038 };
const unitName = (map, v) => map[v] || (Object.values(map).indexOf(v) >= 0 ? v : null);
// MDrive dataDisplayGearbox.displayProgramGearbox: the programme the cluster shows next to the gear (car_vitals, MIT)
const PROGRAMS = { S_MINUS_PROGRAMM: 'S', M_MINUS_PROGRAMM: 'M', 1: 'S', 2: 'M' };
// all of that display's values (the unit's catalog, MiscTypes.DisplayProgramGearbox): D the gearbox shifts by itself (nothing beside the
// gear), S, M by hand; L and C hold a gear too; B a hybrid's strong braking, still automatic; X no value
const PROGRAM_KIND = { DUNKELSCHALTUNG: 'D', S_MINUS_PROGRAMM: 'S', M_MINUS_PROGRAMM: 'M', L_MINUS_PROGRAMM: 'M', C_MINUS_PROGRAMM: 'M', B_PROGRAMM: 'D', SIGNAL_UNGUELTIG: 'X', 0: 'D', 1: 'S', 2: 'M', 3: 'M', 4: 'M', 5: 'D', 7: 'X' };
// FES operationPaddleSwitch (OperationShiftPaddle): a pull of a paddle, or a long one of the right paddle (back to automatic)
const PADDLE_TIP = /^TIP__(MINUS|PLUS)|^LANGZUG_MINUS/, PADDLE_BACK = /^LANGZUG_PLUS$/;
const PADDLE_NUM = { 1: 'TIP__MINUS__', 2: 'TIP__PLUS__', 5: 'TIP__MINUS__', 6: 'TIP__PLUS__', 7: 'LANGZUG_MINUS', 8: 'LANGZUG_PLUS' };
const PADDLE_NOW_MS = 1500, PADDLE_KEEP_MS = 8000;
const MODE_NAME = { comfort: 'Comfort', sport: 'Sport', eco: 'Eco Pro' };
const FRESH_MS = 3000;
const TZ_AUTO = -9999;           // the "timeZone" setting's Automatic: the head unit's own time zone
// A plug-in hybrid's high-voltage battery charge: read-only UDS 22 DDBC from its battery unit (SME, 0x07), 0.1 %.
// The read Redline 2.0 and eDrive use (cauliflowermossgrape/idrive7-apps, MIT; apps/redline/electrical.js).
// Asked every HV_EVERY_MS only while a shown readout uses it; a car that doesn't answer is asked once a minute.
// Not checked on a car by us (no hybrid here, Nov 10 2026).
const HV_SOC = { ecu: 0x07, did: 'DDBC', bytes: 2, at: 0, factor: 0.1, offset: 0, min: 0, max: 100, timeoutMs: 1000 };
// The fuel level as a % from the engine unit: standard OBD-II PID 2F ("fuel tank level input", A x 100 / 255), as
// cauliflowermossgrape's Live Data lists it (apps/live_data/std.js, MIT). A % needs no tank size; the car's own fuel
// signal is litres only. Whether BMW engine units answer it is not known yet (Nov 11 2026): without an answer the
// gauge falls back to litres / the "tankLitres" setting.
const FUEL_OBD = { obd: '2F', bytes: 1, at: 0, factor: 100 / 255, offset: 0, min: 0, max: 100, timeoutMs: 1000 };
const FUEL_EVERY_MS = 10000, FUEL_RETRY_MS = 300000, FUEL_STALE_MS = 60000;
const HV_EVERY_MS = 5000, HV_RETRY_MS = 60000, HV_STALE_MS = 20000;
// BMW's speed scale: even steps to 120 mph (180 km/h), then wider ones to 200 mph (320 km/h)
const SPEED_SCALE = { us: [0, 20, 40, 60, 80, 100, 120, 160, 200], metric: [0, 30, 60, 90, 120, 150, 180, 250, 320] };
/** speed (display unit) -> 0..1 along a scale of evenly spaced labels */
function scaleFrac(v, marks) {
    if (!(v > 0)) return 0;
    for (let i = 1; i < marks.length; i++) if (v <= marks[i]) return (i - 1 + (v - marks[i - 1]) / (marks[i] - marks[i - 1])) / (marks.length - 1);
    return 1;
}           // a boost reading older than this is not used

/**
 * The drive mode from FES statusFESVehicleDynamicSwitchHMI.actualValueModeDrivingExperience: names or wire
 * numbers (cauliflowermossgrape's live_data signals.js, MIT): 1 Sport, 2 Sport+, 3 Sport individual,
 * 4 Comfort, 5 Comfort+, 6 Comfort individual, 7 Eco Pro, 8 Eco Pro+, 9 Eco Pro individual, 10 Adaptive.
 */
/** The mode's variant: 'plus' (Sport+ / Comfort+ / Eco Pro+: wire 2, 5, 8, or PLUS / EXPERT in the name), 'individual'
 *  (wire 3, 6, 9, or INDIVID in the name), else null. */
/**
 * M cars (issue #8): MDrive.controlDisplayMSystems.controlDisplayEngineMode, the engine mode M Setup shows; FES's
 * driving experience stays on Comfort on these cars. KOMFORT 1 is what M calls Efficient, SPORT 2, SPORT_PLUS 3;
 * 0, 4 and 7 carry no mode. The enum comes as its name or its number. Signal and values: ALMSTRA/idv7lol (tested on
 * an F98 X4 M Competition, Nov 14 2026; facts only, no code taken). Returns { mode, variant } or null.
 */
function mEngineModeOf(v) {
    let n = v && typeof v === 'object' ? v.controlDisplayEngineMode : v;
    if (typeof n === 'string') n = /^\d+$/.test(n.trim()) ? Number(n.trim()) : { KOMFORT: 1, SPORT: 2, SPORT_PLUS: 3 }[n.trim().toUpperCase()];
    return n === 1 ? { mode: 'comfort', variant: null } : n === 2 ? { mode: 'sport', variant: null } : n === 3 ? { mode: 'sport', variant: 'plus' } : null;
}

/**
 * FES's drive mode (ActualValueModeDrivingExperience2, the unit's catalog) as a name without the plug-in hybrids'
 * PHEV_ prefix, from the name or the wire number; null for none (0, 61..63) or an unknown value. Plug-in hybrids send
 * 15..23 (issue #31: 15, 16, 17 and 23 seen on a 330e); 11..14 (off-road), 24, 27 and 28 are not drive modes here
 * except BOOST, which counts as Sport.
 */
const DRIVE_MODE_NAMES = {
    1: 'SPORT_DYNAMIC', 2: 'SPORT_EXPERT', 3: 'SPORT_INDIVIDUAL', 4: 'COMFORT', 5: 'COMFORT_PLUS', 6: 'COMFORT_INDIVIDUAL',
    7: 'ECO_PRO_EFFICIENT', 8: 'ECO_PRO_PLUS', 9: 'ECO_PRO_INDIVIDUAL', 10: 'ADAPTIVE',
    15: 'PHEV_SPORT_STANDARD', 16: 'PHEV_SPORT_INDIVIDUAL', 17: 'PHEV_HYBRID_STANDARD', 18: 'PHEV_HYBRID_ECO',
    19: 'PHEV_HYBRID_COMFORT', 20: 'PHEV_ELECTRIC_STANDARD', 21: 'PHEV_ELECTRIC_INDIVIDUAL', 22: 'PHEV_BATTERYCONTROL',
    23: 'PHEV_SPORT_PLUS', 28: 'BOOST',
};
function driveModeName(raw) {
    const v = typeof raw === 'string' && /^\d+$/.test(raw.trim()) ? Number(raw.trim()) : raw;
    const name = typeof v === 'number' ? DRIVE_MODE_NAMES[v] : typeof v === 'string' ? v.trim().toUpperCase() : null;
    return name ? name.replace(/^PHEV_/, '') : null;
}

/** 'hybrid' (Hybrid, Hybrid Eco Pro, Hybrid Comfort, Battery Control: 17..19, 22), 'electric' (20, 21), or null. */
function phevSlotOf(raw) {
    const u = driveModeName(raw);
    return !u ? null : u.indexOf('ELECTRIC') === 0 ? 'electric' : u.indexOf('HYBRID') === 0 || u === 'BATTERYCONTROL' ? 'hybrid' : null;
}

function driveVariantOf(raw) {
    const u = driveModeName(raw);
    // 'adaptive': Adaptive (10) uses the Comfort slot but is named as itself next to the gear (issue #29)
    return !u ? null : /PLUS|EXPERT/.test(u) ? 'plus' : /INDIVID/.test(u) ? 'individual' : u.indexOf('ADAPTIVE') === 0 ? 'adaptive' : null;
}

/** The M theme's setup rows: what each part is set to in a drive mode (they follow the mode buttons). */
const SETUP = {
    eco:       { engine: 'EFFICIENT', chassis: 'COMFORT', steering: 'COMFORT', gearbox: 'EFFICIENT' },
    comfort:   { engine: 'COMFORT', chassis: 'COMFORT', steering: 'COMFORT', gearbox: 'COMFORT' },
    sport:     { engine: 'SPORT', chassis: 'SPORT', steering: 'SPORT', gearbox: 'SPORT' },
    sportplus: { engine: 'SPORT PLUS', chassis: 'SPORT', steering: 'SPORT', gearbox: 'SPORT PLUS' },
    // the car reports only that an Individual setup is on, not what each part is set to (no signal found yet)
    individual: { engine: 'INDIVIDUAL', chassis: 'INDIVIDUAL', steering: 'INDIVIDUAL', gearbox: 'INDIVIDUAL' },
};
const SETUP_LEVEL = { EFFICIENT: 1, COMFORT: 1, SPORT: 2, 'SPORT PLUS': 3, INDIVIDUAL: 0 };

function driveModeOf(raw) {
    // plug-in hybrids: Sport and Sport Plus are Sport; Hybrid, Electric and Battery Control count as Comfort, except
    // Hybrid Eco Pro (Eco)
    const u = driveModeName(raw);
    if (!u) return null;
    if (u.indexOf('SPORT') === 0 || u === 'BOOST') return 'sport';
    if (u.indexOf('ECO') === 0 || u.indexOf('EFFICIEN') === 0 || u === 'HYBRID_ECO') return 'eco';
    if (u.indexOf('COMFORT') === 0 || u.indexOf('ADAPTIVE') === 0 || u.indexOf('HYBRID') === 0 || u.indexOf('ELECTRIC') === 0
        || u === 'BATTERYCONTROL') return 'comfort';
    return null;
}

/**
 * The panel's and the HUD's scene ids from cluster-render's status text ("target panel: slot 0x203 scene 0x10004f8
 * 1920x720: ..."), as numbers in hex; null when either line is missing (an older service, the bench).
 */
function sceneIdsOf(text) {
    const id = (t) => { const m = String(text).match(new RegExp('target ' + t + ':[^\\n]*?scene (0x[0-9a-fA-F]+)')); return m ? '0x' + parseInt(m[1], 16).toString(16) : null; };
    const panel = id('panel'), hud = id('hud');
    return panel && hud ? { panel, hud } : null;
}

function rgb(c) { return [c[0] / 255, c[1] / 255, c[2] / 255]; }

/**
 * The one rectangle around what differs between two RGBA images of the same size, with its pixels, or null
 * when they are the same (after idrive7-EVAHUD's eva_canvas.js, MIT). The link is what is short, not the CPU:
 * comparing a widget costs about a tenth of painting it.
 */
function changes(was, now, w, h) {
    const row = w * 4;
    const sameRow = (y) => now.compare(was, y * row, (y + 1) * row, y * row, (y + 1) * row) === 0;
    const samePx = (o) => now[o] === was[o] && now[o + 1] === was[o + 1] && now[o + 2] === was[o + 2] && now[o + 3] === was[o + 3];
    let top = 0;
    while (top < h && sameRow(top)) top++;
    if (top === h) return null;
    let bottom = h - 1;
    while (sameRow(bottom)) bottom--;
    let left = w, right = -1;
    for (let y = top; y <= bottom; y++) {
        if (sameRow(y)) continue;
        const o = y * row;
        for (let x = 0; x < left; x++) if (!samePx(o + x * 4)) { left = x; break; }
        for (let x = w - 1; x > right; x--) if (!samePx(o + x * 4)) { right = x; break; }
    }
    const rect = { x: left, y: top, w: right - left + 1, h: bottom - top + 1 };
    const px = Buffer.allocUnsafe(rect.w * rect.h * 4);
    for (let y = 0; y < rect.h; y++) now.copy(px, y * rect.w * 4, (top + y) * row + left * 4, (top + y) * row + (right + 1) * 4);
    return { rect, px };
}
function rgba(c) { return [c[0] / 255, c[1] / 255, c[2] / 255, (c[3] === undefined ? 255 : c[3]) / 255]; }
function isNum(v) { return typeof v === 'number' && isFinite(v); }

class HudApp {
    constructor(ctx) {
        this.ctx = ctx;
        this.log = ctx.log;
        this.config = (ctx.spec && ctx.spec.config) || {};
        // HUD_CLUSTER_SOCKET: the Mac bench's fake cluster-render; never set on the car
        this.socketPath = process.env.HUD_CLUSTER_SOCKET || this.config.socketPath || DEFAULT_PATH;
        this.clients = [];               // the connections to cluster-render: [0] the app's own, more for "conn" widgets
        this.started = false;
        this.layerStates = new Map();    // "<conn>:<ref>" -> { state, reason, since, long } from cluster-render
        this.stallTimers = new Map();    // "<conn>:<ref>" -> timer: warns if the layer is still stalled after STALL_WARN_MS
        this.client = this._clientAt(0);
        this.target = TARGET_SIZES[this.config.target] ? this.config.target : 'hud';
        this.size = TARGET_SIZES[this.target];
        this.label = this.config.statusName || 'HUD';
        this.layoutTheme = null;         // the active layout's own theme, if it has one
        this.layouts = new Layouts(ctx.dataDir, this.log, this.size);
        this.widgets = new Map();        // widget.id -> { w, ref, sheet | null, last, lastPaint }
        this.bsFs = new Map();           // Beerus Space widget id -> the shader it was made with (a level of bsdash.js shaderAt)
        this.sheets = [];                // the packed image layers: { ref, klass, z, x, y, w, h, members, buf }
        this.boostFes = null; this.boostFesAt = 0;    // bar, from the sport display signal
        this.boostDme = null; this.boostDmeAt = 0;    // bar, from the engine unit (fallback)
        this.needsBoost = false;         // a shown widget uses boost (the engine unit is only asked then)
        this.intakeDme = null; this.intakeDmeAt = 0;  // C, intake air from the engine unit (config.dme.intake)
        this.needsIntake = false;        // a shown widget uses the intake temperature
        this.hvSoc = null; this.hvSocAt = 0;  // %, a plug-in hybrid's battery charge (HV_SOC)
        this.needsHv = false;            // a shown widget uses it
        this.fuelObd = null; this.fuelObdAt = 0;  // %, the fuel level from the engine unit (FUEL_OBD)
        this.needsFuel = false;          // a shown widget uses the fuel level
        this.boostPeak = null;           // bar, the highest boost since the last 0-60 run started ({{boostPeak}})
        this.runs = new Runs(ctx.dataDir, this.log);   // the 0-60 timer (runs.js)
        this.runs.onStart = () => { this.boostPeak = null; };
        this.tripKm = 0;                 // this drive (since the app started with the car): km driven and
        this.tripMs = 0;                 // ms moving, for {{avgSpeed}}
        this.tripT = 0;
        this.driveMode = null;           // 'comfort' | 'sport' | 'eco', once the car has said
        this.driveRaw = null;            // a drive mode value the car sent that we don't know (shown in the status)
        this.driveVariant = null;        // 'plus' (Sport+ / Comfort+ / Eco Pro+), 'individual', 'adaptive' (Comfort), or null
        this.drivePhev = null;           // a plug-in hybrid's 'hybrid' / 'electric' (phevSlotOf), else null
        // the last drive mode, from the previous drive: the first layout is then the right one for it, not the default one
        // that is dropped and drawn again when the car says the mode (the car's own report still wins)
        this.modeFile = path.join(ctx.dataDir || '.', 'last_mode.json');
        try {
            const m = JSON.parse(fs.readFileSync(this.modeFile, 'utf8'));
            if (m && MODE_KEY[m.mode]) { this.driveMode = m.mode; this.driveVariant = m.variant || null; this.drivePhev = m.phev || null; }
        } catch (e) { /* none yet */ }
        // a plug-in hybrid's battery, electric range and power (hybrid.js), and whether the car is one (kept for the next start)
        this.hybrid = new Hybrid(this.log, path.join(ctx.dataDir || '.', 'hybrid.json'));
        // petrol, diesel or an M car, and the units its own speedometer has, for BMW's iDrive 8 clusters (carkind.js)
        this.carKind = carKind(this.log, path.join(ctx.dataDir || '.', 'car.json'));
        this.carKind.onChange(() => this._kindCheck());
        this.phevSeen = this.hybrid.seen || !!this.drivePhev;   // the page shows In Hybrid / In Electric
        if (this.drivePhev) this.hybrid.is('its last drive mode');
        this.carUnits = { press: null, temp: null, psiSeen: false };   // the car's display units, for the TPMS values
        this.program = null;             // 'S' / 'M' from the MDrive gearbox display, else null (D)
        this.gradeMode = null;           // the same display for the shift grades: D / S / M, null while unknown
        this.trip = this.target === 'panel' && Trip ? new Trip(this.log) : null;   // BMW's trip computer (trip.js)
        this.fuelL = null; this.rangeKm = null; this.ambient = null;   // KombiIF tank / range, outside temperature
        this.tyres = { p: {}, t: {} };                                  // TPMS pressure (bar) and temperature (C) per corner FL FR RL RR
        this.activeName = null;          // the layout shown now ('off' = nothing)
        this.pixelBytes = 0;             // what the layout's image layers and glyph atlases cost of cluster-render's pixel memory
        this.atlases = new Map();        // "<conn>:<font>" -> { ref, c, ci, cols, rows, cellW, cellH, chars, bytes }: R8 assets, kept across rebuilds
        this.targetState = null;         // { state, holder, reason } of our target
        this.guardPrev = null;           // the target's last state on the first connection (theme guard: a repeated 'shown')
        this.rpmF = null; this.rpmShown = null; this.lastTickT = 0;
        this.themeName = null;
        this.flash = false;
        this.problem = null;             // why nothing shows (a bad layout), for the status line
        this.statusListeners = [];
        this.lastStatus = null;
        this.modeDiag = {};              // issue #8 (M cars): the raw drive-mode candidates by short name, shown while byMode is on
        this.modeDiagLogged = {};        // how many distinct values of each went to the log (20 at most)
        this.lastDiag = '';
        this.diagTimer = null;
        this.mDrive = false;             // issue #8: the drive mode comes from M Drive (an M car)
        this.fesWorks = false;           // FES has shown a mode other than Comfort: its mode is right on this car
        this.diagAt = {};                // when each busy candidate (Engine, Sport2: boost rides on it) was last looked at

        this.slotsFile = path.join(ctx.dataDir || '.', 'slots.json');
        this.shows = new SC.MediaStore(ctx.dataDir, this.log, SC.TARGETS[this.target === 'hud' ? 'hud' : 'cluster']);
        // "Picture on BMW's own dash": with the theme off, the same picture or clip on the map target, under BMW's gauges
        this.oem = this.target === 'panel' && OemPicture && ctx.settings.item('oemPicture') ? new OemPicture({
            id: ctx.spec.id, socketPath: this.socketPath, log: this.log, shows: this.shows, fps: SC.CLIP_FPS,
            wanted: () => this.setting('oemPicture') === true && this.activeName === 'off' && !this.vehHeld && !this.guardHit && !this.waitPick && !this._wazeOnMap(),
            parked: () => this._parkedNow(),
            overMap: () => this.setting('oemOverMap') === true,
        }) : null;
        // the owner's own mask from a photo of their dash (the phone page's Dash colour tab, oem_tint_custom.js): other scales
        this.tintCustom = this.target === 'panel' && OemTint && TintCustom && ctx.settings.item('oemTint') ? new TintCustom(ctx.dataDir, this.log) : null;
        // BMW colour's own setup for a drive mode (oem_modes.js): used in place of the settings, which are every mode's
        this.oemModes = this.target === 'panel' && OemTint && OemModes && ctx.settings.item('oemTint') ? new OemModes(ctx.dataDir, this.log, (k, v) => this._oemOk(k, v)) : null;
        // the steering wheel's scroll wheel used: the colour and our menu hide for BMW's own station and media lists (oem_aside.js)
        this.oemAside = this.target === 'panel' && OemTint && OemAside && ctx.settings.item('oemList') ? new OemAside({
            log: this.log,
            // (our redrawings of its clusters too: the owner, Dec 28 2026: "scroll media with the steering wheel button just like we did in
            // the past for bmw colour"; the whole cluster makes room then, _asideCluster)
            // (and every other theme: the owner, Dec 28 2026: "the menu without huds ... can we make that work for all clusters")
            on: () => this.setting('oemList') !== false && ((this._asideCan() && !this.ghost && !this.cover && !this.vehHeld && !this.fxWelcome) || (!!this.tint && (this.tint.state === 'showing' || this.tint.state === 'waiting'))),
            // with a HUD BMW opens its lists there (the owner, Dec 25 2026, his X3), so the colour can stay
            hud: () => this.popupWatch && this.popupWatch.hudLists(),
            changed: () => { if (this._asideCan() || this.asideHid) this._guard('aside', () => this._asideCluster(this.oemAside.active())); if (this.tint) this.tint.sync(); if (this.menu) this.menu.tick(); },
        }) : null;
        this.tint = this.target === 'panel' && OemTint && ctx.settings.item('oemTint') ? new OemTint({
            id: ctx.spec.id, socketPath: this.socketPath, log: this.log,
            // a plug-in hybrid's dash changes with the drive mode: Hybrid's and Electric's own masks (Dec 24 2026)
            custom: () => this.tintCustom && this.tintCustom.get(maskSlot(this.driveMode, this.drivePhev)),
            customVersion: () => this.tintCustom ? this.tintCustom.version(maskSlot(this.driveMode, this.drivePhev)) : 0,
            hasLine: () => !!this.tintCustom && this.tintCustom.hasLine(),
            hybrid: () => !!this.hybrid && this.hybrid.seen,
            // the M fade style alone (no colour picked) draws on BMW's white: 360
            hue: () => { const v = this._oemVal('oemTint'); return isNum(v) && v >= 0 ? v : this._oemStyle() !== 'plain' ? 360 : -1; },
            style: () => this._oemStyle(),
            fades: () => !!this.oemModes && this.oemModes.any() && this.oemModes.all('oemStyle').concat(this.setting('oemStyle')).some((v) => v === 'hue' || v === 'mfade'),
            // (ID8 Track: the page hidden while its plate sweeps open or shut)
            aside: () => (!!this.oemAside && this.oemAside.active()) || (this.activeName === 'trk' && !(this.trkSt >= 0.98)),
            // the Hue style's two colours: at each dial's 0, at its top (Dec 22 2026)
            fade: () => [this._hueSetting('oemFadeA', 180), this._hueSetting('oemFadeB', 285)],
            // the Presets style's pick (oemPreset: M fade, M stripes, Ice, Sunset, Aurora, Toxic; Dec 22 2026)
            preset: () => this._oemPreset(),
            wanted: () => this.activeName === 'off' && !this.vehHeld && !this.guardHit && !this.waitPick && !this.layouts.has('oemcolor'),      // the oemcolor layout redraws BMW's dials in the colour instead
            values: () => {
                const us = this.setting('units') === 'us', kmh = this._raw('speed'), rpmRaw = this._raw('rpm'), red = this.setting('redline') || 7000;
                const rpm = isNum(this.rpmF) ? this.rpmF : rpmRaw;
                const fuel = this._raw('fuel'), oil = this._raw('oil');
                // the owner's own dash: its speedo's top number (in the car's units) and its rev counter's (thousands)
                const cu = this.tintCustom && this.tintCustom.get(maskSlot(this.driveMode, this.drivePhev)), sTop = cu ? cu.speedTop : (us ? 200 : 300), rTop = cu ? cu.revTop * 1000 : 8000;
                return [isNum(kmh) ? (us ? kmh * 0.621371 : kmh) / sTop : 0, isNum(rpm) ? rpm / rTop : 0, red / rTop,
                    isNum(fuel) ? fuel / 100 : -1, isNum(oil) ? (oil - 50) / 100 : -1];
            },
        }) : null;
        // BMW's own cluster in a colour: BMW takes its right-hand menu away, so ours goes in its place (oem_menu.js, the owner, Dec 18 2026)
        this.menu = this.tint && OemMenu ? new OemMenu({
            id: ctx.spec.id, socketPath: this.socketPath, log: this.log, dataDir: ctx.dataDir,
            wanted: () => { const on = this._menuWanted(); this._msSync(); return on; },
            aside: () => !!this.oemAside && this.oemAside.active(),
            state: () => this._menuState(),
            hold: () => !!this.ghost,                // the change between BMW's clusters: its page stays where it was until it is over
            opened: (page) => { if (this.trip && (page === 'trip' || page === 'fuel')) this.trip.note(page); if (this.activeName === 'ms' || this.activeName === 'trk') this._msItem(); },
            // on a plug-in hybrid: its own pages too (battery, ranges, power, energy flow)
            pages: () => (this.activeName === 'ms' ? (this._wl().car ? MS_PAGES_HYBRID : MS_PAGES) : this.activeName === 'trk' ? (this._wl().car ? TRK_PAGES_HYBRID : TRK_PAGES) : null),
            // M Sport: in its centre plate (shared/msdash.js); ID8 Track: in its big left plate (shared/trkdash.js)
            at: () => (this.activeName === 'ms' ? MS_MENU_AT : this.activeName === 'trk' ? TRK_MENU_AT : null),
            g: () => { const S = this._gSigns(null), lat = this._raw('gLat'), lon = this._raw('gLong'); return isNum(lat) && isNum(lon) ? [S[0] * lat, S[1] * lon] : null; },
        }) : null;
        // BMW's own HUD in Sport Plus: our M style rev counter right of BMW's own items (hud_mrev.js, the owner, Dec 18 2026)
        this.mrev = this.target === 'hud' && HudMRev ? new HudMRev({
            id: ctx.spec.id, socketPath: this.socketPath, log: this.log,
            // Waze's map on the HUD at its full size (the owner, Dec 18 2026: "remove our waze window i prefer the full waze
            // on the hud"): the counter steps aside while the map shows
            wanted: () => this._ownHud() && this.driveMode === 'sport' && this.driveVariant === 'plus' && !(this.wzHud && this.wzHud.showing()),
            values: () => ({ rpm: isNum(this.rpmF) ? this.rpmF : this._raw('rpm'), redline: this.setting('redline') || 7000, shiftBefore: this.setting('shiftBefore') || 0 }),
        }) : null;
        // the welcome and goodbye animations and the weather in the theme (cluster_fx.js: its own connection, its own layers)
        this.weatherSrc = this.target === 'panel' && Weather && ctx.settings.item('weather') ? new Weather({
            dataDir: ctx.dataDir, log: this.log, ua: 'ANIMOTION/' + ((ctx.spec && ctx.spec.version) || '1') + ' (https://animotionapp.co.uk)',
            place: () => this._weatherPlace(), host: process.env.MGU_WEATHER_HOST || undefined,
        }) : null;
        this.fx = this.target === 'panel' && ClusterFx && (ctx.settings.item('intro') || ctx.settings.item('weather')) ? new ClusterFx({
            id: ctx.spec.id, socketPath: this.socketPath, log: this.log,
            wanted: () => this._fxWanted(),
            look: () => ({ key: this.activeName, layout: this.fxLayout }),
            weather: () => this._fxWeather(),
            speed: () => this._raw('speed'),
            // the weather moves with the theme's clock while it runs (_marioClock calls fx.frame), else at its rate
            driven: () => !!this.marioClockTimer && this._level(this.activeName) < 2 && Date.now() - (this.clkSent || 0) < 500,
            period: () => ({ smooth: 16, low: 50 }[this.setting('animRate')] || 33),
        }) : null;
        this.mst = this.target === 'panel' && ctx.settings.item('intro') ? new MStripes({ id: ctx.spec.id, socketPath: this.socketPath, log: this.log, fs: bmwShader(ST_FS) }) : null;
        this.rvStep = true;                // short moves are made from here, not by the service's animations: BMW's cluster runs about half a second off the head unit's clock, they were over before they were drawn (m_stripes.js, Dec 28 2026)
        this.fxWelcome = true;           // the next theme built opens with the welcome (the app's start, the car back on, out of Park)
        this.fxDrove = false;            // over 10 km/h since the last goodbye: putting it in Park says goodbye
        this.fxParkSince = 0; this.fxParked = false; this.fxLayout = null;
        if (this.fx) this.fxT = setInterval(() => this._guard('fx', () => this._fxTick()), 250);
        // Musixmatch through the activation server (its host from licence_config.js; none while activation is off)
        let mxmHost = '';
        try { mxmHost = require('./licence_config').HOST || ''; } catch (e) { /* not in this package */ }
        this.lyrics = new Lyrics({ dataDir: ctx.dataDir, log: this.log, host: process.env.MGU_LYRICS_HOST || undefined, insecure: !!process.env.MGU_LYRICS_HOST,
            mxmHost: process.env.MGU_LYRICS_MXM_HOST || mxmHost });
        // the phone link (relay.js): the phone page on GitHub Pages sends through ntfy.sh, the car follows it (needs the internet)
        this.relay = this.target === 'panel' || this.target === 'hud' ? new Relay({ dataDir: ctx.dataDir, log: this.log, take: (kind, buf, h) => this._relayTake(kind, buf, h), target: this.target === 'hud' ? 'hud' : 'cluster',
            // the app's log from the HUD's code too (Dec 16 2026): the HUD's data is the app's folder's "hud", its id the app's + "_hud"
            files: { log: Relay.appLog(this.target === 'panel' ? ctx.dataDir : path.dirname(ctx.dataDir || '.'), String(ctx.spec.id).replace(/_hud$/, '')) },
            host: process.env.MGU_RELAY_HOST || undefined, kind: process.env.MGU_RELAY_KIND || undefined, insecure: !!process.env.MGU_RELAY_HOST, pageUrl: process.env.MGU_RELAY_PAGE || undefined }) : null;
        // "msgRoom" Auto: the theme opens a real window (cluster-render's cut-out) while the cluster shows one of BMW's pop-ups
        this.popupWatch = this.target === 'panel' ? new PopupWatch({
            ask: () => { if (this.client.ready) this.client.status(); },
            cut: (on) => this._msgCut(on),
            log: this.log, dataDir: ctx.dataDir,
            enabled: () => this._msgMode() === 'auto' && this.client.ready && this.client.cuts === true,
            // the slot report alone, for BMW colour's stepping aside (oem_aside.js: is there a HUD for BMW's lists)
            report: () => !!this.oemAside && this.oemAside.o.on() && this.client.ready,
            list: (open) => { if (this.oemAside) this.oemAside.list(open); },
            road: (on) => { this.roadUp = on === true; this.roadKnown = on !== null; if (REVEAL_SET[this.activeName]) this._bmwWin(); },
            fast: () => !!REVEAL_SET[this.activeName],
        }) : null;
        // Theme guard: a theme after which the cluster went down twice within GUARD_MS of showing is turned off (BMW's own
        // cluster shows) until it is picked again or the app is updated; kept in <data>/theme_guard.json
        this.guardFile = path.join(ctx.dataDir || '.', 'theme_guard.json');
        this.guardBlocked = {}; this.guardStrikes = {}; this.guardShown = null;
        try {
            const g = JSON.parse(fs.readFileSync(this.guardFile, 'utf8'));
            Object.keys(g || {}).forEach((k) => { if (g[k] === ((ctx.spec && ctx.spec.version) || '')) this.guardBlocked[k] = g[k]; });
        } catch (e) { /* none yet */ }
        // each theme's level (0 full, 1 light, 2 still), for this version of the app: <data>/theme_levels.json
        this.levelFile = path.join(ctx.dataDir || '.', 'theme_levels.json');
        this.levels = {};
        try {
            const lj = JSON.parse(fs.readFileSync(this.levelFile, 'utf8'));
            if (lj && lj.v === ((ctx.spec && ctx.spec.version) || '')) this.levels = lj.levels || {};
        } catch (e) { /* none yet */ }
        // cautious start (the owner, Dec 9 2026: a weak cluster's first crash at full): on a new install each theme starts
        // at light and steps up to full once it has run PROVE_MS without trouble; proven themes stay full on this car.
        // A car that already ran the app (its data folder has the drive mode, theme guard or VIN files) counts as known.
        this.provenFile = path.join(ctx.dataDir || '.', 'theme_proven.json');
        this.proven = null;
        try { this.proven = JSON.parse(fs.readFileSync(this.provenFile, 'utf8')); } catch (e) { /* first run of this version */ }
        if (!this.proven || typeof this.proven !== 'object') {
            const was = this.target !== 'panel' || ['last_mode.json', 'theme_guard.json', 'licence_vin.json', 'theme_levels.json'].some((f) => { try { return fs.existsSync(path.join(ctx.dataDir || '.', f)); } catch (e) { return false; } });
            this.proven = { known: was, themes: {} };
            try { fs.writeFileSync(this.provenFile, JSON.stringify(this.proven)); } catch (e) { /* read-only */ }
            if (this.target === 'panel') this.log.info(was ? 'cautious start: off (this car has run the app before)' : 'cautious start: new car, each theme starts light and goes full after ' + PROVE_MS / 60000 + ' minutes without trouble');
        }
        this.proven.themes = this.proven.themes || {};
        // a new install (the owner, Dec 10 2026: a cluster that went black needed BimmerCode to wake): BMW's own cluster
        // shows until the owner starts the themes on the welcome (page.js), which asks for a backup and says what to do if
        // the cluster ever goes black. Kept in <data>/welcomed.json; cars that ran the app before skip it.
        this.welcomeFile = path.join(ctx.dataDir || '.', 'welcomed.json');
        this.waitPick = this.target === 'panel' && !this.proven.known && !fs.existsSync(this.welcomeFile);
        if (this.waitPick) this.log.info('new install: BMW\'s own cluster until the themes are started on the welcome');
        // a crash: BMW's own cluster for the rest of this drive (guardRest, the theme's name; cleared at switch-off or when
        // a theme is picked), and the centre screen says what happened (guardNotice, read by page.js)
        this.guardRest = null;
        this.guardNotice = null;
        // a theme that was still in its first GUARD_MS on the cluster when the app last stopped (the cluster crashed and
        // took the head unit or the app with it, so no 'unavailable' came): it starts on BMW's own cluster instead (the
        // owner, Dec 9 2026: another car's cluster went black on a theme and the app tried it again at every start)
        this.liveFile = path.join(ctx.dataDir || '.', 'theme_live.json');
        try {
            const lv = JSON.parse(fs.readFileSync(this.liveFile, 'utf8'));
            if (lv && lv.name && lv.name !== 'off' && lv.target === this.target && lv.stopMb >= MEM_STOP_MB) {
                // the car stopped the app at its memory threshold while the theme was new (the owner's log, Dec 23 2026:
                // themes picked one after another, "exit code 0 rss=224MB"): not the cluster, so the theme stays as it is
                this.log.info('theme guard: the app was stopped at ' + lv.stopMb + ' MB (the car\'s memory limit) while ' + lv.name + ' was new: not a crash, ' + lv.name + ' stays as it is');
            } else if (lv && lv.name && lv.name !== 'off' && lv.target === this.target) {
                this.log.warn('theme guard: ' + lv.name + ' was just showing when the app last stopped (the cluster may have crashed)');
                this._stepDown(lv.name, true);
                this.guardRest = lv.name;
                this.guardNotice = { name: lv.name, at: Date.now() };
            }
        } catch (e) { /* none: a clean stop */ }
        try { fs.unlinkSync(this.liveFile); } catch (e) { /* none */ }
        // an orderly stop past the car's memory threshold with a new theme up: said in its marker, so the next start
        // doesn't take it for a crash of the cluster (a crash that takes the app down runs no exit handler)
        if (this.target === 'panel') process.on('exit', (code) => {
            const mb = Math.round(process.memoryUsage().rss / 1048576);
            if (code !== 0 || mb < MEM_STOP_MB) return;
            try { const lv = JSON.parse(fs.readFileSync(this.liveFile, 'utf8')); lv.stopMb = mb; fs.writeFileSync(this.liveFile, JSON.stringify(lv)); } catch (e) { /* no new theme up */ }
        });
        // (one for the cluster and the HUD: each has its own copy of this file)
        if (!memTidy && MemTidy) memTidy = global.ANIMOTION_TIDY || (global.ANIMOTION_TIDY = new MemTidy(this.log));
        this.slotPicks = {};             // { layout: { slot id: sensor id } }: the readout slots' picks (page.js Readouts)
        try { this.slotPicks = JSON.parse(fs.readFileSync(this.slotsFile, 'utf8')) || {}; } catch (e) { /* none yet */ }
        this.layoutSlots = [];           // the active layout's "slots"
        this.placed = [];                // every layer made for the layout: { c, ref, x, y, w, h } (where the layout puts it)
        this.mapLayout = false;          // the active layout has a map window (a widget with holeWhen "mapUp")
        // the Waze map inside the theme (Cluster Themes, config.waze; waze.js): "mapUp" is on while it shows
        this.waze = this.config.waze ? new Waze(Object.assign({ dataDir: ctx.dataDir }, this.config.waze), this.log, () => this._guard('waze', () => {
            if (this.mapLayout && this.setting('mapUp') !== this.mapShown) { if (this.mapLive) this._mapLive(); else this._rebuild(); } else this._status();
        })) : null;
        this.mapShown = false;           // "mapUp" when the layout was built (or last opened / closed, mapLive)
        this.mapLive = false;            // the active layout opens and closes its map window without a rebuild
        this.mapRect = null;             // where the active layout hosts the map (_mapHostRect), null: no window
        this.parkRect = null;            // where the map waits, hidden, while the window is shut (_parkRect), null: nowhere
        this.hostKey = '';               // the map host sent (_mapHost), '' none
        this.hostCi = null;              // the connection it went on
        // the screen shared with the other app (screen.js): stepping aside while the driver gave it to the other one
        this.screen = new Screen(this.target === 'panel' ? 'cluster' : 'hud', ctx.dataDir, this.log,
            () => !!(this.started && this.activeName && this.activeName !== 'off'), () => this._guard('screen', () => this._rebuild()),
            () => this.scenesApart === true);
        // cluster-render 0.5.1+ gives the panel its own scene id, so the cluster and the HUD can show at once; null until
        // its status says (sceneIdsOf), false while they share one (older versions, or a panel fallen back after the guard)
        this.scenesApart = null;
        // Waze's map on the HUD in a window of ours (waze_hud.js): the HUD of the all-in-one app only
        this.wzHud = this.target === 'hud' && this.config.wazeHud ? new WazeHud(Object.assign({ dataDir: ctx.dataDir }, this.config.wazeHud), this.log,
            () => this._guard('waze HUD', () => {
                if (!this.started) return;
                this._wzShowFollow();
                if (this._wzOn() !== this.wzActive || this._wzHide() !== this.wzHidden) this._rebuild(); else this._wzWant();
            })) : null;
        this.wzActive = false;           // the layout was built with Waze's map in its window
        this.wzHidden = false;           // our HUD steps aside while Waze's map shows (wazeOnHud "hide")
        this.claimBy = null;             // the id of another kit app holding the HUD now (hud_claim), we step aside
        this.testAt = null;              // the shift-light test's start (Date.now()), while it runs
        this.nightOn = false;            // the layout was built with the night colours (nightDim)

        this.vstate = new VehicleState(this.log, () => this._guard('vehicle state', () => this._vehicleState()));
        this.cue = new ShiftCue(ctx.dataDir, this.log);
        this.slotBumps = {};             // { slot id: sensor id }: a hot temperature shown there for now (smart_temps.js)
        this._setupVehicleData();
        this.layouts.onChange(() => this._rebuild());
        this._posViews();
        ctx.settings.onChange((key) => {
            this.carKind.own(key);
            if (key === 'screenTest') { this._screenTest(); return; }
            // a theme picked while the screen test shows: the test is over (its own change builds the picked theme)
            if (this.target === 'panel' && ['hudLayout', 'inComfort', 'inSport', 'inEco'].indexOf(key) >= 0 && this._testing()) this._guard('screen test off', () => ctx.settings.set('screenTest', false));
            // a theme or layout picked anywhere (the page asks first, the kit's All settings list doesn't): no longer stepping aside
            if (['hudLayout', 'inComfort', 'inSport', 'inEco', 'inHybrid', 'inElectric', 'byMode'].indexOf(key) >= 0 && this.screen.yielded) this.screen.release();
            if (['hudLayout', 'inComfort', 'inSport', 'inEco', 'inHybrid', 'inElectric'].indexOf(key) >= 0 && this.guardBlocked[this.setting(key)]) this._guardClear(this.setting(key));
            if (['hudLayout', 'inComfort', 'inSport', 'inEco', 'inHybrid', 'inElectric'].indexOf(key) >= 0 && this.guardRest) { this.log.info('theme guard: a theme picked, drawing again'); this.guardRest = null; }
            if (['hudLayout', 'inComfort', 'inSport', 'inEco', 'inHybrid', 'inElectric'].indexOf(key) >= 0 && this.waitPick) this.startThemes();
            if (PLACE_KEYS.indexOf(key) >= 0) this._guard('place', () => { if (this.wzActive) this._rebuild(); else this._place(); });
            else if (LIVE_KEYS.indexOf(key) >= 0) this.widgets.forEach((x) => { x.last = null; });
            else if (key === 'autoStart') { /* read by main.js at the next start only */ }
            else if (key === 'memCheck') { if (this.target === 'panel' && this.setting('memCheck') === true) this._memCheck(); }
            else if (key === 'wazeShow') { if (this.wzHud && !this.wzShowSync) this.wzHud.setOn(this.setting('wazeShow') !== false); }
            else if (key === 'intro') { if (this.setting('intro') !== false) this._guard('welcome', () => this.fxPreview()); }
            else if (key === 'weather') { if (this.fx) this._guard('weather', () => this.fx.sync()); }
            else if (key === 'animRate') {
                // the clock's timer at the new rate (made again by the rebuild), and the weather's
                if (this.marioClockTimer) { clearInterval(this.marioClockTimer); this.marioClockTimer = null; }
                if (this.fx && this.fx.timer) { clearInterval(this.fx.timer); this.fx.timer = null; this.fx._clock(); }
                this._rebuild();
            }
            else if (THEME_KEYS.indexOf(key) >= 0 && this.activeName && this._layoutName() === this.activeName && this._themeFine()) {
                // a theme pick writes up to four of these, 150 ms apart (hudLayout, inComfort, inSport, inEco): only the
                // ones that change what this screen shows build it again. Each extra build sent the theme's pictures again
                // behind Waze's video (Game Boi's 1.4 MB sheet four times a pick; the owner's car, Dec 11 2026: text 7-10 s
                // late after a switch). Picked again while something of it failed: built again, as before.
                this.log.info('theme setting ' + key + ': "' + this.activeName + '" stays, not built again');
                this._status();
            }
            // the HUD's own settings (hud_..., the all-in-one app's HUD): nothing of the cluster's, so not built again (the
            // owner's car, Dec 13 2026: each three BC presses set hud_wazeShow and built the whole Mario cluster again)
            else if (/^hud_/.test(key) || key === 'demo' || key === 'oemList') this._status();
            else this._rebuild(THEME_KEYS.indexOf(key) >= 0);
        });
    }
    /** The theme up now is whole: no problem loading it, nothing refused, no layer in error or stalled past its check. */
    _themeFine() {
        if (this.problem || this.refused) return false;
        for (const st of this.layerStates.values()) if (st && (st.state === 'error' || (st.state === 'stalled' && st.long))) return false;
        return true;
    }

    /* ---------------- readout slots ---------------- */

    /** The sensor (sensors.js) slot `id` of `layout` shows: the pick, else the layout's default. */
    slotSensor(layout, id, slots, own) {
        // a hot temperature bumped into this slot for now (smart_temps.js); own: the driver's pick regardless
        const bump = !own && layout === this.activeName && this.slotBumps && this.slotBumps[id];
        if (bump && sensors.get(bump)) return sensors.get(bump);
        const pick = (this.slotPicks[layout] || {})[id];
        if (pick && sensors.get(pick)) return sensors.get(pick);
        const def = (slots || []).find((x) => x.id === id);
        return def ? sensors.get(def.default) : null;
    }
    /** The slots of `layout` ([{ id, where, default }]), [] when it has none or can't be read. */
    slotsOf(layout) {
        if (layout === this.activeName) return this.layoutSlots;
        try { return this.layouts.load(layout).slots || []; } catch (e) { return []; }
    }
    /** Show `sensorId` in slot `id` of `layout` (null: back to its default); saved in <data>/slots.json, shown at once. */
    setSlot(layout, id, sensorId) {
        const m = this.slotPicks[layout] || (this.slotPicks[layout] = {});
        if (sensorId) m[id] = sensorId; else delete m[id];
        if (!Object.keys(m).length) delete this.slotPicks[layout];
        try { fs.writeFileSync(this.slotsFile, JSON.stringify(this.slotPicks, null, 1)); } catch (e) { this.log.warn('slots: cannot save ' + this.slotsFile + ' (' + e.message + ')'); }
        this.widgets.forEach((x) => { x.last = null; });       // the slot texts paint again on the next tick
        if (layout === this.activeName && this.shownW) this._setNeeds(this.shownW);
    }
    /** needsBoost / needsIntake from the widgets shown: their own text and the sensors their readout slots show
     *  (before Nov 8 2026 only the text counted, so a slot picked to intake never asked the engine unit). */
    _setNeeds(shown) {
        this.shownW = shown;
        const ids = [];
        shown.forEach((w) => [w].concat(Array.isArray(w.tiles) ? w.tiles : []).forEach((b) => {
            const sn = b && b.slot ? this.slotSensor(this.activeName, b.slot, this.layoutSlots) : null;
            if (sn) ids.push(sn.id);
        }));
        const j = JSON.stringify(shown) + ' ' + ids.join(' ');
        this.needsBoost = /boost/.test(j);
        this.needsIntake = /intake/.test(j);
        this.needsHv = /hvSoc|wlsky|fosky|mssky|m7sky|trksky/.test(j); this.wlOn = /wlsky|fosky|mssky|m7sky|trksky/.test(j);
        this.needsFuel = /fuel|wlsky|fosky|mssky|m7sky|trksky/i.test(j);
    }
    /** A sensor's value now, as its slot shows it ('--' without one). */
    sensorValue(sn) { return sn ? this._token(sn.tok) : '--'; }
    sensorUnit(sn) {
        if (!sn) return '';
        return sn.unit ? sn.unit(this._us(sn.unit.kind)) : this._token('ampm');
    }

    /* ---------------- the HUD's place ---------------- */

    /**
     * Move (hudX, hudY px) and scale (hudScale %) every layer of the layout, kept on the target: the move is cut
     * so the layout's box stays inside it. The scale is cluster-render's layer sx / sy about the layout's centre.
     */
    _place() {
        if (!this.placed.length) return;
        const b = this._placedBox(), cx = b.x + b.w / 2, cy = b.y + b.h / 2;
        const wz = this.wzActive ? this._wzFit(b) : null;
        const off0 = wz ? wz.off : this._offset(), sc0 = wz ? wz.sc : this._scale();
        this.placed.forEach((l) => {
            const bf = l.band && wz && wz.band ? wz.band : null, off = bf ? bf.off : off0, sc = bf ? bf.sc : sc0;
            const o = { x: l.x + off.x, y: l.y + off.y };
            if (sc !== 1 || l.scaled) { o.sx = sc; o.sy = sc; o.px = cx - l.x; o.py = cy - l.y; l.scaled = sc !== 1; }
            l.c.set(l.ref, o);
        });
    }
    /**
     * "Waze's map on the HUD" (wazeShow) follows the tool: its map on the HUD is the tool's own switch (its app's "Show
     * on: HUD", kept by the tool), so the setting shows what the tool says, and turning the setting asks the tool
     * (waze_hud.js setOn; the owner, Dec 13 2026: a setting to turn Waze's HUD display on or off).
     */
    _wzShowFollow() {
        if (!this.wzHud || !this.wzHud.known() || this.wzHud.pendingOn() || !this.ctx.settings.item('wazeShow')) return;
        const on = this.wzHud.enabled();
        if ((this.setting('wazeShow') !== false) !== on) { this.wzShowSync = true; this.ctx.settings.set('wazeShow', on); this.wzShowSync = false; }
    }
    /** The window's size and the rooms for our layout, from the setting (big unless small). */
    /** BMW's own HUD shows, ours on it (the rev counter): the HUD's layout off, nobody else holding it. */
    _ownHud() {
        return this.target === 'hud' && this.activeName === 'off' && !this.vehHeld && !this.guardHit && !(this.screen && this.screen.yielded)
            && !this.claimBy && !this.mergedYield && this.size[0] === 800 && this.size[1] === 480;
    }
    _wzSize() {
        const z = WZ_HUD.sizes[this.setting('wazeOnHud') === 'small' ? 'small' : 'big'];
        return this.wzBand && z.sport ? z.sport : z;                 // a Sport layout's rev bar above the window
    }
    /** Waze's map shows on the HUD now and the setting says ours steps aside for it. */
    _wzHide() { return !!(this.wzHud && this.wzHud.showing() && this.setting('wazeOnHud') === 'hide'); }
    /** Waze's map shows on the HUD now and gets a window here: the 800x480 HUD, a layout on it. */
    _wzOn() {
        if (!this.wzHud || !this.wzHud.showing()) return false;
        if (this.size[0] !== 800 || this.size[1] !== 480) return false;
        const n = this._layoutName();
        return !!n && n !== 'off' && n !== 'screentest';
    }
    /**
     * Where we want Waze's HUD map: in our window while its map on the HUD is turned on and a layout of ours shows, also
     * while the phone's map is away (so it comes back in the window, and the driver's settings aren't changed back and
     * forth with every reconnect) and while its map on the HUD is turned off (so it comes back on in the window); the
     * driver's own back once our HUD is off.
     */
    _wzWant() {
        if (!this.wzHud) return;
        let n = this._layoutName();
        // the switch-off guard (the car switching off, 12, or not on yet, 8): the window keeps the map, so a quick off and on
        // doesn't give the driver's own size back and take the window again 5 s later (the owner's car, 1.9.58, Dec 13 2026,
        // 19:31: the map jumped twice); if the car does switch off, the app stops and stop() gives the driver's own back
        if (n === 'off' && this.vstate.hold() && !(this.screen && this.screen.yielded) && !this.claimBy && !this.mergedYield) n = this._chosenName();
        // the map on the HUD turned off (three BC presses, the setting or the Waze app): the window keeps its size and place,
        // so the map comes back on in it at once, not at the driver's own size first (the owner's car, 1.9.64, Dec 13 2026,
        // 20:53: it came back at his 60 %, moved 0,-50 for 1 to 4 s before the window's 49 %); stop() still gives it back
        const keep = this.wzHud.known() && this.size[0] === 800 && this.size[1] === 480 && !!n && n !== 'off';
        if (!keep && this.wzHud.want) {
            // why (for the car's log: a start-up blip let go of the window for a second, Dec 13 2026)
            this.log.info('waze HUD: our window lets go (' + (!this.wzHud.known() ? 'Maps on cluster not reporting' : !this.wzHud.enabled() ? 'the map on the HUD is off' : !n || n === 'off' ?
                'our HUD off: ' + (this.screen && this.screen.yielded ? 'another app has the HUD' : this.claimBy ? this.claimBy + ' claims the HUD' :
                    this.mergedYield ? 'the all-in-one app draws it' : this.vstate.hold() ? 'the switch-off guard' : 'layout off') : 'not an 800x480 HUD') + ')');
        }
        this.wzHud.place(keep ? this._wzPlace() : null);
    }
    /**
     * The window and the rooms for our layout on the HUD, with the driver's Position (hudX / hudY, hudScale) applied to
     * all of it as to a layout (the owner, Dec 13 2026: "hud position setting needs to be counted for"): scaled about
     * the middle of the window and the rooms together, then moved, held on the HUD. Waze takes its size in whole % of
     * the HUD's width (30 to 85), so the map is the nearest it gives, centred where the scaled window's middle lands.
     * { pct, map: { x, y, w, h }, rooms: [...], move: { x, y }, scale }
     */
    _wzGeom() {
        const z = this._wzSize(), f = WZ_HUD.frame, s = this._scale(true), pk = this._posKeys(true);
        const bw = Math.floor(800 * z.pct / 100), bh = Math.floor((bw * 480 + 544) / 1088);
        let x0 = z.x - f, y0 = z.y - f, x1 = z.x + bw + f, y1 = z.y + bh + f;
        z.rooms.concat(z.band ? [z.band] : []).forEach((c) => { x0 = Math.min(x0, c.x); y0 = Math.min(y0, c.y); x1 = Math.max(x1, c.x + c.w); y1 = Math.max(y1, c.y + c.h); });
        const px = (x0 + x1) / 2, py = (y0 + y1) / 2;
        const want = this.ctx.settings.item(pk.x) ? { x: this.setting(pk.x) || 0, y: this.setting(pk.y) || 0 } : { x: 0, y: 0 };
        const lo = (v0, p) => p + s * (v0 - p);
        const mv = {
            x: Math.round(Math.max(-lo(x0, px), Math.min(this.size[0] - lo(x1, px), want.x))),
            y: Math.round(Math.max(-lo(y0, py), Math.min(this.size[1] - lo(y1, py), want.y))),
        };
        const T = (x, y) => ({ x: px + s * (x - px) + mv.x, y: py + s * (y - py) + mv.y });
        const pct = Math.max(30, Math.min(85, Math.round(z.pct * s)));
        const w = Math.floor(800 * pct / 100), h = Math.floor((w * 480 + 544) / 1088), c = T(z.x + bw / 2, z.y + bh / 2);
        const map = { x: Math.max(0, Math.min(800 - w, Math.round(c.x - w / 2))), y: Math.max(0, Math.min(480 - h, Math.round(c.y - h / 2))), w, h };
        const room = (r) => { const a = T(r.x, r.y); return { x: a.x, y: a.y, w: r.w * s, h: r.h * s }; };
        return { pct, map, rooms: z.rooms.map(room), band: z.band ? room(z.band) : null, move: mv, scale: s };
    }
    /** The map's rect on the HUD: { x, y, w, h } (as the tool works it out from the % and the move, map_feed.cpp quad()). */
    _wzRect() { return this._wzGeom().map; }
    /** What to ask Maps on cluster for: its width in % and its move from the HUD's centre. */
    _wzPlace() {
        const g = this._wzGeom(), r = g.map;
        return { pct: g.pct, x: r.x - Math.floor((800 - r.w) / 2), y: r.y - Math.floor((480 - r.h) / 2) };
    }
    /** The window's frame: a box in the theme's line colour round the map, see-through inside, on top of the map. */
    _wzFrame() {
        const r = this._wzRect(), f = WZ_HUD.frame;
        const w = { id: '_wzframe', type: 'box', x: r.x - f, y: r.y - f, w: r.w + 2 * f, h: r.h + 2 * f, fill: [0, 0, 0, 0], line: 'line',
            headColor: [0, 0, 0, 0], border: 2, radius: WZ_HUD.radius, z: 2 };
        this._create(w, null);
        const x = this.widgets.get('_wzframe');
        if (x) this.placed = this.placed.filter((p) => !(p.ref === x.ref && p.c === x.c));
        try { const L = color(this.theme, 'line'); this.wzLine = '#' + [L[0], L[1], L[2]].map((v) => ('0' + Math.round(v).toString(16)).slice(-2)).join(''); } catch (e) { this.wzLine = '#ffffff'; }
        this.log.info('waze HUD: the map in a ' + (this.setting('wazeOnHud') === 'small' ? 'small' : 'big') + ' window at ' + r.x + ',' + r.y + ' ' + r.w + 'x' + r.h + ', the layout beside it');
    }
    /** The layout's drawn part: its widgets' boxes, less blank texts (frames of nothing) and the window's frame. */
    _contentBox(band) {
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        this.widgets.forEach((x) => {
            const w = x.w;
            if (!w || w.id === '_wzframe' || !isNum(w.x) || !isNum(w.w)) return;
            if (band !== undefined && !!w.wzBand !== !!band) return;
            if (w.type === 'text' && typeof w.text === 'string' && !w.text.trim()) return;
            x0 = Math.min(x0, w.x); y0 = Math.min(y0, w.y); x1 = Math.max(x1, w.x + w.w); y1 = Math.max(y1, w.y + w.h);
        });
        return x0 === Infinity ? null : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }
    /** The layout into the room beside the window where it comes out biggest: { sc, off } for _place (scaled about the placed box's centre). */
    _wzFit(b) {
        const g = this._wzGeom(), rest = this._wzFitIn(b, this.wzBand ? this._contentBox(false) : this._contentBox(), g.rooms, g.scale);
        if (this.wzBand && g.band) { const bb = this._contentBox(true); if (bb) rest.band = this._wzFitIn(b, bb, [g.band], g.scale); }
        return rest;
    }
    /** A part of the layout (its box cb) into the room where it comes out biggest, at most at the HUD's size. */
    _wzFitIn(b, cb, rooms, scale) {
        cb = cb || b;
        const m = { x: 0, y: 0 };                                     // the rooms are moved already
        const g = { rooms, scale };
        let col = null, sc = 0;
        g.rooms.forEach((r) => { const s1 = Math.min(g.scale, r.w / cb.w, r.h / cb.h); if (s1 > sc + 0.001) { sc = s1; col = r; } });
        this.wzScale = sc;
        const cx = b.x + b.w / 2, cy = b.y + b.h / 2, ccx = cb.x + cb.w / 2, ccy = cb.y + cb.h / 2;
        const tx = col.x + col.w / 2, half = sc * cb.h / 2;
        const ty = Math.max(col.y + half, Math.min(col.y + col.h - half, ccy));      // where it is, if it fits there
        return { sc, off: { x: Math.round(tx - (cx + sc * (ccx - cx)) + m.x), y: Math.round(ty - (cy + sc * (ccy - cy)) + m.y) } };
    }
    _placedBox() {
        const ls = this.placed;
        if (!ls.length) return { x: 0, y: 0, w: 0, h: 0 };
        const x0 = Math.min.apply(null, ls.map((l) => l.x)), y0 = Math.min.apply(null, ls.map((l) => l.y));
        const x1 = Math.max.apply(null, ls.map((l) => l.x + l.w)), y1 = Math.max.apply(null, ls.map((l) => l.y + l.h));
        return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }
    /**
     * "Leave room for the driver camera" (cluster): a row of shift lights or rev segments that crosses the camera's spot
     * on newer cars (visible.CAMERA) becomes two mirrored wings either side of it, filling from the outer ends in
     * towards the camera. The empty middle as { s, e } px from the widget's left; null when off or not crossing it.
     */
    _wings(w) {
        const C = visible.CAMERA;
        if (!this._cameraOn() || !(w.y < C[3] && w.x < C[0] && w.x + w.w > C[2])) return null;
        return { s: C[0] - w.x, e: C[2] - w.x };
    }
    /** The same for an arc (Rally's revarc, symmetric about 12 o'clock): half the empty middle in radians, 0 = none. */
    _arcWing(w) {
        const C = visible.CAMERA;
        if (!this._cameraOn() || !w.center || w.y + w.center[1] - w.r >= C[3]) return 0;
        const cx = w.x + w.center[0], half = Math.max(cx - C[0], C[2] - cx), inner = w.r - (w.band || 40);
        return half < inner ? Math.asin(half / inner) : 0;
    }
    _cameraOn() { return this.target === 'panel' && !!this.ctx.settings.item('cameraNotch') && this.setting('cameraNotch') === true; }
    /** The message area is kept see-through (MSG_ROOM): the cluster, the setting on (and in this app's list). */
    /**
     * Theme guard: the target shown (a theme on the cluster since now), or gone ('unavailable': the cluster's display
     * service went away; 'disconnected': cluster-render itself). Gone within GUARD_MS of a theme showing counts against
     * that theme, twice turns it off. Not while the car is switching off.
     */
    _guardTarget(state, was) {
        const now = Date.now(), name = this.activeName;
        if (state === 'shown') {
            // shown again while it already was shown (cluster-render says so again, as when the car's renderer is going
            // away: Dec 16 2026, the renderer restarting four and a half minutes into Game Boi Batman read as "the cluster
            // went down 0.0 s after gbk showed", a strike against a theme that had been fine): the theme's clock goes on
            if (was === 'shown' && this.guardShown && this.guardShown.name === name) return;
            if (name && name !== 'off') {
                if (this.guardShown && this.guardShown.name === name && now - this.guardShown.at > GUARD_CALM_MS) this.guardStrikes[name] = 0;
                this.guardShown = { name, at: now };
                this._guardLive(name);
                this._proveStart(name);
            }
            return;
        }
        if (state !== 'unavailable' && state !== 'disconnected') return;
        const g = this.guardShown;
        this.guardShown = null;
        if (!g || now - g.at > GUARD_MS || this.vstate.hold() || this.vehHeld) return;
        // once is enough (was twice: a cluster that crashed may not come back to count the second time)
        const n = this.guardStrikes[g.name] = (this.guardStrikes[g.name] || 0) + 1;
        this.log.warn('theme guard: the cluster went down ' + ((now - g.at) / 1000).toFixed(1) + ' s after ' + g.name + ' showed');
        this.guardStrikes[g.name] = 0;
        clearTimeout(this.proveT);
        this._stepDown(g.name, false);
        // not drawn again straight away (a cluster that just fell over can fall over again, and one went to sleep for
        // good, Dec 2026): BMW's own for the rest of this drive, the lighter level from the next one
        if (this.target === 'panel') {
            this.guardRest = g.name;
            this.guardNotice = { name: g.name, at: now };
            this.log.warn('theme guard: BMW\'s own cluster for the rest of this drive; ' + g.name + ' at its lighter level from the next one');
        }
        this._rebuild();
    }
    /**
     * The theme on the cluster for its first GUARD_MS, kept in <data>/theme_live.json: still there at the next start means
     * the app stopped while it was new on the cluster (read in the constructor). Gone once it has held GUARD_MS, when
     * another theme or BMW's own takes over, or at switch-off.
     */
    _guardLive(name) {
        clearTimeout(this.liveT);
        if (!name || name === 'off' || this.target !== 'panel') { try { fs.unlinkSync(this.liveFile); } catch (e) { /* none */ } return; }
        try { fs.writeFileSync(this.liveFile, JSON.stringify({ name, target: this.target, at: Date.now() })); } catch (e) { /* read-only */ }
        this.liveT = setTimeout(() => { try { fs.unlinkSync(this.liveFile); } catch (e) { /* none */ } }, GUARD_MS);
    }
    /** The theme clock's timer: base ms (the theme's own: 16 or 33), slowed to the chosen rate (Lighter 33, Low power or
     *  the light level 50), so the app isn't woken 60 times a second only to skip ticks. */
    _clockEvery(base) {
        const r = this.setting('animRate'), lvl = this._level(this._layoutName());
        return Math.max(base, r === 'low' || lvl === 1 ? 50 : r === 'smooth' ? 0 : 33);
    }
    /** Background layers on the slower clock now: Lighter or Low power (or the light level). */
    _slowBg() {
        return this.setting('animRate') !== 'smooth' || this._level(this._layoutName()) === 1;
    }
    /** This layer type is on the slower clock now: Lighter, any SLOW_TYPES; Low power or the light level, SLOW_LOW only. */
    _slowType(type) {
        if (!SLOW_TYPES[type] || !this._slowBg()) return false;
        return this.setting('animRate') === 'low' || this._level(this._layoutName()) === 1 ? !!SLOW_LOW[type] : true;
    }
    /** The key of the clock a layer follows: its connection's, or that connection's slower one for a slow background. */
    _clkKey(x) { return this._slowType(x.w.type) ? x.ci + ':slow' : x.ci; }
    /** Links a layer's u_clock to its connection's shared clock value (made once per connection and clock). */
    _clkLink(c, ref, x) {
        if (!c.values) return;
        if (!this.marioClk) this.marioClk = new Map();
        const k = this._clkKey(x);
        let cv = this.marioClk.get(k);
        if (!cv) { cv = c.value({ target: this.target, type: 'float', v: 0 }); if (cv) this.marioClk.set(k, cv); }
        if (cv) c.link(ref, 'u_clock', cv);
    }
    /** This theme's level here (0 full, 1 light, 2 still); light at least while it is new on a new car (cautious start). */
    _level(name) {
        const v = this.levels[name], base = v === 1 || v === 2 ? v : 0;
        return this._cautious(name) ? Math.max(1, base) : base;
    }
    _cautious(name) { return !!(this.proven && !this.proven.known && name && name !== 'off' && !this.proven.themes[name]); }
    /**
     * A cautious theme on the cluster (shown): once it has shown PROVE_MS with no crash it is proven on this car and is
     * built again at full. Any rebuild to another theme, or a crash, stops the count.
     */
    _proveStart(name) {
        clearTimeout(this.proveT);
        if (!this._cautious(name)) return;
        const seq = this.buildSeq;
        this.proveT = setTimeout(() => this._guard('prove', () => {
            if (this.activeName !== name || this.buildSeq !== seq || !this._cautious(name)) return;
            this.proven.themes[name] = Date.now();
            try { fs.writeFileSync(this.provenFile, JSON.stringify(this.proven)); } catch (e) { /* read-only */ }
            this.log.info('cautious start: ' + name + ' ran ' + PROVE_MS / 60000 + ' minutes without trouble: full from now on');
            if (this.marioClockTimer) { clearInterval(this.marioClockTimer); this.marioClockTimer = null; }
            this._rebuild();
        }), PROVE_MS);
    }
    /**
     * A crash on theme `name` (startup: found from the marker): one level lighter (full, light, still), kept for this
     * version of the app; past still, the theme is turned off (BMW's own shows) until it is picked again.
     */
    _stepDown(name, startup) {
        const ver = (this.ctx.spec && this.ctx.spec.version) || '';
        const lv = this._level(name);
        if (lv < 2) {
            this.levels[name] = lv + 1;
            this.log.warn('theme guard: ' + name + ' steps down to ' + LEVEL_NAME[lv + 1] + (lv + 1 === 1 ? ' (fewer effects, 20 redraws a second)' : ' (no animation)'));
        } else {
            this.guardBlocked[name] = ver;
            this.guardCrash = name;
            try { fs.writeFileSync(this.guardFile, JSON.stringify(this.guardBlocked)); } catch (e) { /* read-only: for this run only */ }
            this.log.warn('theme guard: ' + name + ' crashed even without animation: turned off, BMW\'s own cluster shows until it is picked again');
        }
        try { fs.writeFileSync(this.levelFile, JSON.stringify({ v: ver, levels: this.levels })); } catch (e) { /* read-only */ }
        if (this.marioClockTimer) { clearInterval(this.marioClockTimer); this.marioClockTimer = null; }    // made again at the level's rate
        if (!startup) this._status();
    }

    /**
     * Game Boi Goku's texture: the art (w x h) over a flame mask (w x h) in one RGBA image w x 2h. The mask is the art's
     * alpha smeared upward six times, 6 layer px apart and fainter each time, what GOKU_FS used to work out with six texture
     * reads in a loop every frame. Made once per art (kept with the texture).
     */
    /**
     * Game Boi Batman's timing (shared/gbkdash.js), once a tick for its layers: the bats' flights (Sport: every 30 to 60 s,
     * and when the revs pass 5000, at most every 12 s; none at the light level or while Waze's window is open), lightning
     * (Sport, every 6 to 14 s: two flashes), the bat-signal (every 25 to 40 s in Comfort, dim; 15 to 25 s in Sport, bright;
     * the first a few seconds in), the LCD glitch (Sport, 5000 to 6500 rpm, and as lightning strikes), the rain.
     */
    /**
     * Game Boi Doctor Strange's portal (shared/gbsdash.js), once a tick: prog 0..1 opens over PORTAL.openS s in Sport and
     * closes over PORTAL.closeS s out of it; a rebuild in Sport starts open (no portal each time the layout is built).
     */
    _gbsFx() {
        const now = Date.now();
        if (this.gbsFxAt === now && this.gbsFxV) return this.gbsFxV;
        const P = GBS.layout.PORTAL, sport = this.driveMode === 'sport';
        let g = this.gbs;
        if (!g) { g = this.gbs = { prog: sport ? 1 : 0, at: now }; }
        const dt = Math.min(0.25, Math.max(0, (now - g.at) / 1000));
        g.at = now;
        const was = g.prog;
        // (not while BMW's drive-mode pop-up has the screen: the portal opens once it is ours again, owner's log Dec 14 2026)
        if (this.targetState && this.targetState.state !== 'shown') { this.gbsFxAt = now; this.gbsFxV = { prog: Math.round(g.prog * 1000) / 1000 }; return this.gbsFxV; }
        g.prog = sport ? Math.min(1, g.prog + dt / P.openS) : Math.max(0, g.prog - dt / P.closeS);
        if (was === 0 && g.prog > 0) this.log.info('Game Boi Doctor Strange: the portal opens');
        if (was === 1 && g.prog < 1) this.log.info('Game Boi Doctor Strange: the portal closes');
        this.gbsFxAt = now;
        this.gbsFxV = { prog: Math.round(g.prog * 1000) / 1000 };
        return this.gbsFxV;
    }
    _gbkFx() {
        const now = Date.now();
        if (this.gbkFxAt === now && this.gbkFxV) return this.gbkFxV;
        const g = this.gbk || (this.gbk = { flyAt: -100, nextFly: now + 20000 + Math.random() * 20000, flyEnd: 0, rpmHi: false,
            nextStrike: now + 4000, strikeAt: 0, seed: 0.3, nextSig: now + 5000, sigAt: -100, sigStr: 0 });
        const clock = isNum(this.marioTs) ? this.marioTs : 0, sport = this.driveMode === 'sport' ? 1 : 0;
        const map = (this.mapShift || 0) > 0, light = this._level(this.activeName) >= 1;
        const rpm = this._raw('rpm'), hi = isNum(rpm) && rpm > 5000;
        let flying = clock - g.flyAt >= 0 && clock - g.flyAt <= GBK.layout.FLY_S;
        // they fly round the cluster now and then in every mode (the owner, Dec 17 2026: "the little bats on the cluster i want
        // them flying around occasionally"): every 45 to 90 s, in Sport every 30 to 60 s and when the revs pass 5000
        if (!flying && !map && !light) {
            const kick = sport && hi && !g.rpmHi && now - g.flyEnd > 12000;
            if (now >= g.nextFly || kick) {
                g.flyAt = clock; flying = true; g.nextFly = now + (sport ? 30000 + Math.random() * 30000 : 45000 + Math.random() * 45000);
                g.flyEnd = now + GBK.layout.FLY_S * 1000;
                this.log.info('Game Boi Batman: the bats fly' + (kick ? ' (revs past 5000)' : sport ? '' : ' (Comfort)'));
            }
        }
        g.rpmHi = hi;
        // lightning: two flashes over about 0.45 s
        let flash = 0;
        if (sport && !light && now >= g.nextStrike) { g.strikeAt = now; g.seed = Math.round(Math.random() * 20) / 20; g.nextStrike = now + 6000 + Math.random() * 8000; }
        if (!sport) g.nextStrike = Math.max(g.nextStrike, now + 3000);
        const se = now - g.strikeAt;
        if (sport && se >= 0 && se < 450) flash = se < 90 ? 1 : se < 170 ? 0.2 : se < 260 ? 0.85 : Math.max(0, 0.85 - (se - 260) / 190);
        flash = Math.round(flash * 20) / 20;
        // the bat-signal
        if (now >= g.nextSig) { g.sigAt = clock; g.sigStr = sport ? 1 : 0.5; g.nextSig = now + (sport ? 15000 + Math.random() * 10000 : 25000 + Math.random() * 15000); }
        const glitch = sport ? Math.round(Math.max(Math.min(1, Math.max(0, ((isNum(rpm) ? rpm : 0) - 5000) / 1500)), flash > 0.5 ? 0.6 : 0) * 10) / 10 : 0;
        this.gbkFxAt = now;
        this.gbkFxV = { flying, flyAt: flying ? g.flyAt : -100, map, sport, flash, glitch, rain: sport ? 1 : 0.85, sigAt: g.sigAt, sigStr: g.sigStr, seed: g.seed };
        return this.gbkFxV;
    }
    _gbAura(art, w) {
        const W = art.w, H = art.h, src = art.rgba, out = Buffer.alloc(W * H * 2 * 4);
        src.copy(out, 0, 0, W * H * 4);
        const pic = w.pic || [0, 0, w.w, w.h], sc = Math.min(pic[2] / W, pic[3] / H);
        for (let y = 0; y < H; y++) {
            for (let x = 0; x < W; x++) {
                let a = 0;
                for (let i = 1; i <= 6; i++) {
                    const yy = y + Math.round(i * 6 / sc);
                    if (yy < H) a = Math.max(a, src[(yy * W + x) * 4 + 3] / 255 * (1 - i / 7));
                }
                const o = ((H + y) * W + x) * 4;
                out[o] = out[o + 1] = out[o + 2] = 255; out[o + 3] = Math.round(a * 255);
            }
        }
        return { w: W, h: H * 2, rgba: out };
    }
    /** The welcome's "Start ANIMOTION": the themes draw from now on (and at every start on this car). */
    startThemes() {
        if (!this.waitPick) return;
        this.waitPick = false;
        try { fs.writeFileSync(this.welcomeFile, JSON.stringify({ at: Date.now() })); } catch (e) { /* read-only: this run only */ }
        this.log.info('welcome: themes started');
        this._rebuild();
    }
    _guardClear(name) {
        if (this.guardCrash === name) this.guardCrash = null;
        // picked again after it crashed at every level: tried at still first (the friend's cluster stayed black)
        if (this.guardBlocked[name]) { this.levels[name] = 2; try { fs.writeFileSync(this.levelFile, JSON.stringify({ v: (this.ctx.spec && this.ctx.spec.version) || '', levels: this.levels })); } catch (e) { /* read-only */ } }
        delete this.guardBlocked[name]; this.guardStrikes[name] = 0;
        try { fs.writeFileSync(this.guardFile, JSON.stringify(this.guardBlocked)); } catch (e) { /* read-only */ }
        this.log.info('theme guard: ' + name + ' picked again, trying it');
    }
    _msgOn() {
        const v = this._msgMode();
        msgFloor = v === 'clear' ? 0 : MSG_SOFT;
        return v === 'soft' || v === 'clear' || v === 'auto';
    }
    /** The bottom bar (shared/stripbar.js) stays whole over the message area: a pop-up opens its own window there (_msgCut). */
    _msgWhole() { return this._msgMode() === 'auto' && this.client.cuts === true; }
    /** The "msgRoom" setting on the cluster: auto, soft, clear or off. */
    _msgMode() { return this.target === 'panel' && this.ctx.settings.item('msgRoom') ? this.setting('msgRoom') : 'off'; }
    /**
     * BMW's own message and speed limit sign in our redrawings of its clusters (bmwShader). The message's window: "msgRoom" Clear:
     * always; Auto: while BMW has a message there (_bmwMsg). The sign's ("roadSign"): Auto once this car has ever shown a limit (kept in road_sign.json), so a car
     * without the camera keeps the line whole there.
     */
    _bmwWin() {
        if (this.target !== 'panel' || !REVEAL_SET[this.activeName]) return;
        const mode = this._msgMode(), why = mode === 'auto' ? this._bmwMsg() : mode === 'clear' ? 'always' : '', msg = !!why;
        const sign = this._signOn();
        const offer = sign && cruise.get().offer === true;
        const v = [msg ? 1 : 0, sign ? 1 : 0, mode === 'off' ? 1 : MSG_SOFT, offer ? 1 : 0], k = v.join(',');
        if (k === this.bwSent) return;
        const was = String(this.bwSent || '').split(',');
        let sent = false;
        this.widgets.forEach((x) => { if (REVEAL_TYPES[x.w.type] && x.c && x.ref) { x.c.uniform(x.ref, 'u_bw', v, { type: 'vec4' }); sent = true; } });
        if (!sent) return;
        this.bwSent = k;
        if (this.mst) this.mst.windows(v);
        if (was[3] !== undefined && was[3] !== String(v[3]) && (this.setLines = (this.setLines || 0) + 1) <= 60) this.log.info('bmw windows: SET beside the sign ' + (offer ? 'shows' : 'gone'));
        if (was[0] !== String(v[0]) || was[1] !== String(v[1])) this.log.info('bmw windows: message ' + (msg ? 'open (' + why + ')' : 'shut' + (this.roadUp ? ' (the road name is there)' : '')) + ', sign ' + (sign ? 'open' : 'shut'));
    }
    /**
     * What BMW has in the box at its bottom middle now, for the log, '' for nothing of ours to open for:
     *  - a Check Control message: the car's own list of them (KombiIF.statusMenuCCMessage), the numbers in it. The owner's log and film of
     *    Dec 29 2026, 18:14: 2131 in it for as long as "Full drive power available shortly" stood there. (statusActiveCCMessage says 65535
     *    all the time on his car. The window had opened for the low range alone: refuelled, it stayed shut over that message.)
     *  - the seat belts, from the start until some 66 s after it (65.5 and at most 66.6 s, his two starts of that day), which no list has
     *  - and its short notes ("Steering wheel heating activated.", the owner's photo of Dec 30 2026), which nothing names: so with a
     *    cluster-render that tells of the slots it is open for whatever BMW has there, always, but for one thing:
     *  - not while BMW's road name is there (popup_watch.js): it only shows with none of them. Asked for three times a second, so a
     *    message that has only just come goes first.
     * Without the slots, a car that never sends the list either: by the low range, as before.
     */
    _bmwMsg() {
        const t = Date.now(), km = this.rangeKm, l = this.ccList;
        if (isNum(km)) this.lowRange = km <= LOW_RANGE_KM[0] || (this.lowRange === true && km <= LOW_RANGE_KM[1]);
        const up = l ? l.filter((n) => isNum(n) && n > 0 && n < 65534) : [], key = up.join(',');
        if (up.some((n) => (this.ccWere || []).indexOf(n) < 0)) this.ccNewAt = t;
        this.ccWere = up;
        const left = this.beltAt ? this.beltAt + BELT_BOX_MS - t : 0;
        if (this.roadUp && t - (this.ccNewAt || 0) > 1500 && t - (this.beltAt || 0) > 1500) return '';
        if (this.ccUp) return 'the car says one is up';
        if (up.length) return 'message ' + key;
        if (left > 0 && left <= BELT_BOX_MS) return 'the seat belts';
        if (this.roadKnown && !this.roadUp) return 'no road name there: a note of BMW\'s, or nothing';
        if (!l) return this.msgPop && !this.roadUp ? 'a pop-up' : this.lowRange ? 'range ' + km + ' km' : '';
        return '';
    }
    /** The car has just become ready to drive (10, after another state; an engine stopped at the lights stays at 10): BMW's seat belt box. */
    _beltBox() {
        const s = this.vstate.state, was = this.readyWas;
        this.readyWas = s;
        if (s === 10 && was !== undefined && was !== 10) {
            this.beltAt = Date.now();
            clearTimeout(this.beltT);
            this.beltT = setTimeout(() => this._guard('bmw windows', () => this._bmwWin()), BELT_BOX_MS + 50);
            if (this.beltT.unref) this.beltT.unref();
        } else if (s !== 10) this.beltAt = 0;
        else return;
        this._guard('bmw windows', () => this._bmwWin());
    }
    /** BMW's own speed limit sign shows in this cluster ("roadSign"), its SET beside it: ours says no SET of its own then. */
    _signOn() {
        if (this.target !== 'panel' || !SIGN_THEMES[this.activeName]) return false;
        const set = this.ctx.settings.item('roadSign') ? this.setting('roadSign') : 'auto';
        return set === 'on' || (set === 'auto' && this._signSeen());
    }
    _signSeen() {
        if (this.signKept === undefined) { try { this.signKept = JSON.parse(fs.readFileSync(path.join(this.ctx.dataDir, 'road_sign.json'), 'utf8')).seen === true; } catch (e) { this.signKept = false; } }
        const st = cruise.get();
        if (!this.signKept && isNum(st.limit)) {
            this.signKept = true;
            this.log.info('bmw windows: this car shows speed limits (' + st.limit + ')');
            try { fs.writeFileSync(path.join(this.ctx.dataDir, 'road_sign.json'), JSON.stringify({ seen: true })); } catch (e) { /* read-only */ }
        }
        return this.signKept;
    }
    /** The Check Control message the car's own cluster says it shows: its number (65535, 0: none). Every change in the log, as his car's values are not known yet (Dec 28 2026). */
    _ccFeed(what, v) {
        if (what === 'list' && v) this.ccList = [v.numberCheckControlMessage1, v.numberCheckControlMessage2, v.numberCheckControlMessage3];
        const t = JSON.stringify(v);
        if (!this.ccSaid) this.ccSaid = {};
        if (this.ccSaid[what] !== t) { this.ccSaid[what] = t; if ((this.ccLines = (this.ccLines || 0) + 1) <= 80) this.log.info('check control: ' + what + ' ' + String(t).slice(0, 240)); }
        if (!v || typeof v !== 'object') return;
        const n = v.numberDisplayControlCheckControlMessage;
        if (what === 'active') this.ccUp = isNum(n) && n > 0 && n < 65535;
        this._guard('bmw windows', () => this._bmwWin());
    }
    /** cluster-render's cut-out over the message area (every app's layers, PROTOCOL.md "Cut-outs"): on while a pop-up shows. */
    _msgCut(on) {
        this.msgPop = on;
        if (REVEAL_SET[this.activeName]) { this._bmwWin(); if (on) return; }           // BMW's clusters: their own window, BMW's shape
        const [x, y, w, h] = MSG_ROOM;
        this.client.cutout('panel', on ? { x, y, w, h } : null, 7);
        this._statusSoon();
    }

    /**
     * Once, the first start with two views (Dec 13 2026): the place set so far was set with Waze's window (it is where the
     * owner moved it), so it becomes the Waze view's, and the view with no window starts centred at the same size.
     */
    _posViews() {
        const st = this.ctx.settings;
        if (this.target !== 'hud' || !st.item('wzX') || !st.item('hudX')) return;
        const mark = path.join(this.ctx.dataDir, 'pos_views.json');
        if (fs.existsSync(mark)) return;
        try {
            const P = POS_KEYS.plain, W = POS_KEYS.wz;
            const had = { x: this.setting(P.x) || 0, y: this.setting(P.y) || 0, s: st.item(P.s) ? this.setting(P.s) : 100 };
            const wzSet = (this.setting(W.x) || 0) !== 0 || (this.setting(W.y) || 0) !== 0 || (st.item(W.s) && this.setting(W.s) !== 100);
            if (!wzSet && (had.x || had.y || had.s !== 100)) {
                st.set(W.x, had.x); st.set(W.y, had.y); if (st.item(W.s)) st.set(W.s, had.s);
                st.set(P.x, 0); st.set(P.y, 0);
                this.log.info('HUD position: two views now; with Waze x ' + had.x + ' y ' + had.y + ' at ' + had.s + ' %, without it centred at ' + had.s + ' %');
            }
            fs.writeFileSync(mark, JSON.stringify({ at: Date.now() }));
        } catch (e) { this.log.warn('HUD position: two views: ' + e.message); }
    }
    /** The Position settings of a view: Waze's (wz true) or the plain one; Waze's falls back to the plain one where it isn't. */
    _posKeys(wz) {
        return wz && this.ctx.settings.item('wzX') ? POS_KEYS.wz : POS_KEYS.plain;
    }
    /** The view the Position tab moves now: 'wz' while Waze's map has its window here, else 'plain'. */
    posView() { return this.wzActive && this.ctx.settings.item('wzX') ? 'wz' : 'plain'; }
    _scale(wz) {
        if (this.activeName === 'screentest') return 1;
        const k = this._posKeys(wz === undefined ? this.wzActive : wz).s;
        if (!this.ctx.settings.item(k)) return 1;
        const v = this.setting(k);
        return isNum(v) && v >= 50 && v <= 150 ? v / 100 : 1;
    }
    /**
     * The move asked for (the view with no Waze window), cut so the layout (at its scale) stays on the target, and on the
     * HUD inside the part the driver sees (visible.HUD_WINDOW) as far as the layout as built already was: a place set
     * with Waze's window, or for another layout, no longer puts it off the glass (the owner's car, Dec 13 2026: Mario at
     * x 100 with Waze's map turned off, its rev arc past the right of what he can see).
     */
    _offset() {
        const k = this._posKeys(false);
        if (!this.ctx.settings.item(k.x) || this.activeName === 'screentest') return { x: 0, y: 0 };      // the screen test: the real pixels
        const want = { x: this.setting(k.x) || 0, y: this.setting(k.y) || 0 };
        if (!this.placed.length) return want;
        const b = this._placedBox(), sc = this._scale(false);
        const cx = b.x + b.w / 2, cy = b.y + b.h / 2, hw = b.w * sc / 2, hh = b.h * sc / 2;
        const clamp = (v, lo, hi) => (lo > hi ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, v)));
        let x0 = 0, y0 = 0, x1 = this.size[0], y1 = this.size[1];
        if (this.target === 'hud' && this.size[0] === 800 && this.size[1] === 480) {
            const v = visible.HUD_WINDOW;
            x0 = v.x; y0 = v.y; x1 = v.x + v.w; y1 = v.y + v.h;
        }
        // the room: that part, and the layout's own box where it was built (a layout drawn past the window isn't pushed in);
        // a layout bigger than the room (a Sport rev bar at 120 %) is centred in it
        x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h);
        return {
            x: Math.round(clamp(want.x, x0 + hw - cx, x1 - hw - cx)),
            y: Math.round(clamp(want.y, y0 + hh - cy, y1 - hh - cy)),
        };
    }
    /** Where the HUD sits now, for the page: { x, y, scale, box } (box: the layout's own, unmoved). */
    placeInfo() {
        const o = this._offset();
        if (!this.wzActive) return { x: o.x, y: o.y, scale: this._scale(false), box: this._placedBox(), mx: o.x, my: o.y, view: this.posView() };
        // Waze's map in its window: the layout as _place puts it beside the window, and the window (the Position tab draws both)
        const b = this._placedBox(), f = this._wzFit(b), g = this._wzGeom();
        // the parts placed apart, as boxes of the unmoved layout (a little room round them for glows): page.js cuts them
        // out of the picture (previews.crop) and draws each where its own move and size put it
        const pad = (cb) => cb ? { x: cb.x - 8, y: cb.y - 8, w: cb.w + 16, h: cb.h + 16 } : null;
        const band = f.band ? { x: f.band.off.x, y: f.band.off.y, scale: f.band.sc, part: pad(this._contentBox(true)) } : null;
        return { x: f.off.x, y: f.off.y, scale: f.sc, box: b, mx: g.move.x, my: g.move.y, view: this.posView(), wz: Object.assign({ line: this.wzLine || '#ffffff', pct: g.pct }, g.map),
            part: band ? pad(this._contentBox(false)) : null, band };
    }

    /** Whether `kind` ('temp', 'pressure', 'power', else speed and the rest) shows in US units (sensors.imperial). */
    _us(kind) { return sensors.imperial((k) => this.setting(k), kind); }

    /** ID8 or ID8 Track is up: every car has its own scales and units there (carkind.js). */
    _id8(name) { return this.target === 'panel' && (name === 'ms' || name === 'trk'); }
    /** A setting as ID8 and ID8 Track take it: what was picked, else as this car has it. */
    _carSet(key) { return this.carKind.auto(key, this._saved(key)); }
    /** What decides how ID8 and ID8 Track are built for this car; another one than they were built with: built again. */
    _kindSig() { return this.carKind.kind() + '|' + this._carSet('units') + '|' + this._carSet('tempUnit'); }
    _kindCheck() {
        if (!this._id8(this.activeName) || this.sigUp === undefined || this.sigUp === this._kindSig()) return;
        clearTimeout(this.kindT);
        this.kindT = setTimeout(() => { if (this._id8(this.activeName) && this.sigUp !== this._kindSig()) { this.log.info('car: ' + this.activeName + ' built again for it (' + this._kindSig() + ')'); this._rebuild(); } }, 50);
    }
    /** The setting shown now picked again by hand (page.js): it stays as picked, whatever the car says. */
    ownPick(key) { if (key in CAR_AUTO) { this.carKind.own(key); this._kindCheck(); } }

    /** A setting's value now: on ID8 and ID8 Track, units, temperature and redline nobody picked are the car's own. */
    setting(key) { return key in CAR_AUTO && this._id8(this.activeName) ? this._carSet(key) : this._saved(key); }
    /** A setting's value, or its default when the saved value isn't one the schema allows. */
    _saved(key) {
        // "mapUp": not saved, the Waze map is showing inside the theme now (the setting on, waze.js says so)
        if (key === 'mapUp') return !!(this.waze && this.waze.up && this._mapWanted());
        // "ribScale": not saved, the Ribbon's scale numbers to show: thousands on the bar, "c" while the camera dip is on
        if (key === 'ribScale') return String(this._barMax() / 1000) + (this._cameraOn() ? 'c' : '');
        const s = this.ctx.settings.item(key);
        const v = this.ctx.settings.get(key);
        if (!s) return v;
        const ok = s.type === 'bool' ? typeof v === 'boolean'
            : s.type === 'choice' ? (s.options || []).some((o) => o[0] === v)
                : s.type === 'number' ? isNum(v) && (!s.steps || s.steps.indexOf(v) >= 0) : true;
        return ok ? v : s.default;
    }

    _setupVehicleData() {
        const extra = {
            // BMW's vehicle state, for the switch-off guard (vehicle_state.js)
            'de.bmw.infrastructure.VehicleCondition': { VehicleCondition: (v) => { this.vstate.feed(v); this._beltBox(); } },
            'de.bmw.infrastructure.VehicleInformation': { DataPowerTrain2CRC: (v) => this._rpmAllowed(v) },         // BMW's own redline now (_bmwRed)
            // fuel and range (cauliflowermossgrape's live_data, MIT): litres (255 = none) and km (4095 = none)
            'de.bmw.infotainment.KombiIF': {
                statusRangeTankStatus: (v) => {
                    const f = v && v.fluidLevelFuelTank, r = v && v.range;
                    this.fuelL = isNum(f) && f >= 0 && f < 255 ? f : null;
                    this.rangeKm = isNum(r) && r >= 0 && r < 4095 ? r : null;
                    if (this.trip) this.trip.feedTank(v);
                },
                displayRangeElectricVehicle: (v) => this.hybrid.feedRange(v),
                statusActiveCCMessage: (v) => this._ccFeed('active', v),
                statusMenuCCMessage: (v) => this._ccFeed('list', v),
            },
            // a plug-in hybrid's electric motor and battery (hybrid.js), sent on change: asked again every 5 s
            'de.bmw.infotainment.drivingexcitement.Efficiencytainment2': {
                $pollMs: 5000,
                statusPowerRelativHybrid: (v) => this.hybrid.feedPower(v),
                statusChargeOfBatteryHybrid: (v) => this.hybrid.feedSoc(v),
            },
            // tyre pressure and temperature per corner, in the car's own display units (_tyreBar / _tyreC).
            // The car never notifies these (BMW's own x_call only ever reads them), so they are polled.
            'de.bmw.infotainment.vehicle.TPMS': {
                $pollMs: 10000,
                statusTyrePressure: (v) => TYRE_CORNERS.forEach((k) => { this.tyres.p[k] = this._tyreBar(v && v['actualValuePressureTyre' + k + 'H']); }),
                statusTyreTemperature: (v) => TYRE_CORNERS.forEach((k) => { this.tyres.t[k] = this._tyreC(v && v['actualValueTemperatureTyre' + k + 'H']); }),
            },
            // the car's display units: the TPMS reports pressure as 0.1 x raw in the car's pressure unit and temperature
            // as the car's degrees + 40 (car_vitals, MIT; a car set to psi / F showed 32 psi as 464 psi until this was read)
            'de.bmw.infotainment.vehicle.Vehicle': {
                statusNewCurrentUnitsStatusExt: (v) => {
                    this.hybrid.feedDistance(v && v.unitOfMeasurementSpeedometerDigital);
                    this.carKind.feedUnits(this.hybrid.dist, unitName(TEMP_UNITS, v && v.unitOfMeasurementTemperature));
                    const press = unitName(PRESS_UNITS, v && v.unitOfMeasurementAirPressure), temp = unitName(TEMP_UNITS, v && v.unitOfMeasurementTemperature);
                    if (press === this.carUnits.press && temp === this.carUnits.temp) return;
                    this.carUnits.press = press; this.carUnits.temp = temp;
                    this.log.info('car units: pressure ' + (press || '?') + ', temperature ' + (temp || '?'));
                },
            },
            // the car's own word on its engine (petrol, diesel), for its rev scale (carkind.js)
            'de.bmw.infotainment.vehicle.Vehicle2': { statusVehiclePartType: (v) => this.carKind.feedPart(v) },
            // S / M next to the gear: the gearbox status carries no programme on some cars, the M drive display does
            'de.bmw.infotainment.misc.MDrive': {
                // issue #8: an M car's drive mode (M Setup's engine mode). Used unless FES has ever shown a mode other
                // than Comfort (then this car's FES works and stays in charge)
                controlDisplayMSystems: (v) => {
                    this._diag('MDrive', v);
                    const m = mEngineModeOf(v);
                    if (m) this.mCar = true;                       // an M car (M Setup): its dash has the M style fuel bar
                    if (!m || this.fesWorks) return;
                    if (!this.mDrive) this.log.info('drive mode: from M Drive (M Setup\'s engine mode)');
                    this.mDrive = true;
                    this._driveMode(m.mode, m.variant, 'M Drive ' + JSON.stringify(v && typeof v === 'object' ? v.controlDisplayEngineMode : v));
                },
                dataDisplayGearbox: (v) => {
                    const raw = v && v.displayProgramGearbox;
                    this.program = PROGRAMS[raw] || null;
                    this._progRaw(raw, v && v.displayDriveLogicGearbox);
                    // for the shift grades (as Redline): D / S (the gearbox shifts: AUTO) or M, null while the car hasn't said
                    this.gradeMode = PROGRAMS[raw] || (raw === 0 || /^D/i.test(String(raw)) ? 'D' : null);
                },
            },
            // the Button test (finding the BC button on the stalk): the stalks' and the wheel's raw values (the unit's catalog:
            // de.bmw.body.Light IndicatorSteeringColumn.operationColumnStalks, de.bmw.body.Wiper wiperSteeringColumn)
            'de.bmw.body.Light': {
                IndicatorSteeringColumn: (v) => { this._btn('Stalk L', v); this._bc('L', v); },
                IndicatorSteeringColumnComplete: (v) => { this._btn('Stalk L+', v); this._bc('L+', v); },
            },
            'de.bmw.body.Wiper': { wiperSteeringColumn: (v) => this._btn('Stalk R', v, ['aliveWiperSwitch']) },
            'de.bmw.infotainment.controlelements.SteeringWheelPushButton': {
                statusSpecialFunctionButton: (v) => this._btn('Wheel *', v),
                statusSpecialFunctionButton2: (v) => this._btn('Wheel *2', v),
                operationSteerWheelFAV: (v) => this._btn('Wheel FAV', v),
                // the scroll wheel: BMW's own station and media lists (oem_aside.js)
                statusRotarySteps: (v) => { this._btn('Scroll wheel', v); if (this.oemAside) this.oemAside.steps(v); },
                statusRotaryPress: (v) => { this._btn('Scroll press', v); if (this.oemAside) this.oemAside.press(v); },
            },
            // outside temperature: raw * 0.5 - 40 deg C, 255 = none (car_vitals, MIT)
            'de.bmw.infrastructure.EnvironmentalInformation': {
                ExteriorTemperature: (v) => {
                    const t = v && v.temperatureExterior;
                    this.ambient = isNum(t) && t !== 255 ? t * 0.5 - 40 : null;
                },
            },
            'de.bmw.infotainment.drivingexcitement.FES': {
                operationPaddleSwitch: (v) => this._guard('paddle', () => this._paddle(v)),
                statusSwitchDriveDynamicSport2: (v) => {
                    this._diag('Sport2', v, ['displayBoostPressure', 'displayMaximumValueBoostPressure']);
                    const raw = v && v.displayBoostPressure;
                    if (typeof raw !== 'number' || raw === BOOST_SCALE.invalid) return;
                    this.boostFes = raw * BOOST_SCALE.factor + BOOST_SCALE.offset;
                    this.boostFesAt = Date.now();
                },
                // the HMI's sport display: power and torque in % of the car's maximum (car_vitals, MIT); 255 = none
                statusVehicleDynamicEngine: (v) => {
                    this._diag('Engine', v, ['displaySportEnginePower', 'displaySportEngineTorque']);
                    const p = v && v.displaySportEnginePower, t = v && v.displaySportEngineTorque;
                    this.sportPower = isNum(p) && p >= 0 && p <= 150 ? p : null;
                    this.sportTorque = isNum(t) && t >= 0 && t <= 150 ? t : null;
                    this.sportAt = Date.now();
                },
                statusFESVehicleDynamicSwitchHMI: (v) => {
                    this._diag('HMI', v);
                    const raw = v && v.actualValueModeDrivingExperience;
                    const m = driveModeOf(raw), variant = m ? driveVariantOf(raw) : null;
                    if (!m) {
                        // a value we don't know (M cars: Efficient / Sport / Sport+, issue #8): logged and shown on the
                        // Settings tab's status line, so a driver can tell us what the car sends
                        const t = String(JSON.stringify(raw)).slice(0, 60);
                        if (t !== this.driveRaw) { this.driveRaw = t; this.log.info('drive mode not recognised: ' + t); this._status(); }
                        return;
                    }
                    this.driveRaw = null;
                    if (m !== 'comfort') this.fesWorks = true;      // not an M car whose FES is stuck on Comfort
                    if (this.mDrive && !this.fesWorks) return;     // an M car: M Drive has the mode
                    if (/^PHEV_/.test(String(DRIVE_MODE_NAMES[Number(raw)] || raw).trim().toUpperCase())) { this.phevSeen = true; this.hybrid.is('drive mode ' + (DRIVE_MODE_NAMES[Number(raw)] || raw)); }
                    this._driveMode(m, variant, raw, phevSlotOf(raw));
                },
            },
        };
        // BMW's trip computer and fuel consumption (trip.js), for the cluster's right-hand menu. Optional (app.json)
        if (this.trip) {
            const T = this.trip;
            extra['de.bmw.infotainment.KombiIF'].statusBordcomputerAverage = (v) => T.feedOld(v);
            // re-read every 2 s: the live consumption isn't notified while driving on every unit (his car, Dec 26: the fuel
            // page's mpg stayed empty), as the media position wasn't
            extra['de.bmw.infotainment.resetlogic.ResetLogic'] = {
                $pollMs: 2000,
                bcDataAll: (v) => T.feedAll(v), averageConsumption: (v) => T.feedAverage(v), currentConsumption: (v) => T.feedCurrent(v),
                gwsz: (v) => T.feedTotal(v), statusCoastingIgr: (v) => T.feedIgr(v),
            };
            extra['de.bmw.infotainment.ConsumptionHistory2'] = { counterDistance: (v) => T.feedSince(v), unitDistance: (v) => T.feedSinceUnit(v) };
        }
        // now playing (the Vector layouts' music panel): the head unit's own media state, front screen only. Optional
        // (app.json): not every unit may have it, and whether CarPlay fills it is not known yet. Added last, so the
        // one-at-a-time SOME/IP setup (signals.js) reaches every vehicle signal before it, whatever this one does
        extra[MEDIA_IF] = {
            $instance: 'HMI_CID',        // the front screen (the unit names its instances; there is no "1")
            // read the song's position every second too: the head unit notifies it seldom (the Lyric HUD stood still between)
            $pollMs: 1000,
            playerMetadata: (v) => this._mediaFeed('meta', v),
            trackProgress: (v) => this._mediaFeed('progress', v),
        };
        // CarPlay's own record of the song: its title, where the line above has the artist and the album (all of the owner's logs)
        extra[PLAYER_IF] = { $instance: 'CarPlayMedia', currentItemMetadata: (v) => this._playerFeed(v) };
        this.car = new Car(this.ctx, ['rpm', 'speed', 'temps', 'accel', 'gear', 'torque'], extra);
        // the next turn beside Track, the arrival under its map and ID8's (route_cards.js)
        if (this.target === 'panel') {
            this._guard('route cards', () => {
                this.routeCards = new (require('./route_cards').RouteCards)({
                    id: this.ctx.spec.id, socketPath: this.socketPath, log: this.log,
                    where: () => this._routeWhere(),
                    data: () => { const s = this._navSource(), v = s.view('route'); return { turn: v && v.show, trip: s.arrival(), waze: this.wazeCard ? this.wazeCard.get(this.activeName) : null }; },
                });
            });
        }
        // "Play demo": this.car becomes the show's stand-in (the car's own data unless the show plays)
        this.demo = new DemoShow(this.car, this._demoHooks(), this.log);
        this.car = this.demo.car;
        this.car.setRedline(this.setting('redline'));
        this.gBuf = [];                  // [t, lat, long] of the last G_AVG_MS
        this.gSm = null;                 // { lat, long, at }: their average
        this.car.onSample((d, t) => this._gSample(d, t), () => { this.gBuf = []; this.gSm = null; this.resetG(); });
        // the speed shown leads the car's last reading by its trend (see _speedSample / _speedNow)
        this.spLead = { v: null, t: 0, slope: 0, iv: 100, n: 0, sum: 0, max: 0, logAt: Date.now() };
        this.rpLead = { v: null, t: 0, slope: 0, iv: 40 };
        this.car.onSample((d, t) => this._rpmSample(d, t), () => { this.rpLead.v = null; this.rpLead.slope = 0; });
        this.car.onSample((d, t) => this._speedSample(d, t), () => { this.spLead.v = null; this.spLead.slope = 0; });
        this.resetG();
        this.score = new ShiftScore(this.car, () => ({
            redline: this.setting('redline'), shiftBefore: this.setting('shiftBefore'), coldGuard: this.setting('coldGuard'),
            mode: this.car.data().demo ? null : this.gradeMode || null,
        }), this.log);
    }

    /**
     * Connection i to cluster-render, made on first use: 0 is the app's own (named after the app); a widget's
     * "conn" asks for 1..3, named <app id>_2 .. _4, each with its own 8 layers. Layers made before a connection
     * is up are replayed by the client when it connects.
     */
    _clientAt(i) {
        while (this.clients.length <= i) {
            const ci = this.clients.length;
            const c = new ClusterRender(ci ? this.ctx.spec.id + '_' + (ci + 1) : this.ctx.spec.id, this.socketPath);
            this.clients.push(c);
            this._wireClientEvents(c, ci);
            if (this.started) { this.log.info('connection ' + (ci + 1) + ' to cluster-render'); c.connect(); }
        }
        return this.clients[i];
    }

    _wireClientEvents(c, ci) {
        const tag = ci ? ' [connection ' + (ci + 1) + ']' : '';
        c.on('ready', () => {
            this.log.info('cluster-render ready' + tag + ' (backend=' + c.backend + (c.hostLayers ? ', hosts from layers' : '') + ')');
            if (ci === 0) this._carScreens(c);
            if (ci === 0 && this.waze && this.target === 'panel') this.waze.hosting(c.hostLayers === true);
            if (ci === 0) this._rebuild(); else this._status();
        });
        c.on('disconnected', () => {
            this.log.warn('cluster-render disconnected' + tag + ', client will retry');
            if (ci === 0) this._guardTarget('disconnected');
            if (ci === this.hostCi && this.waze) this.waze.hostState(null);
            this._status();
        });
        // the Waze map hosted in the theme's window (_mapHost): our host's state, and where the map is
        c.on('hosting', (target, ev) => {
            if (target !== 'map' || ci !== this.hostCi || !this.waze) return;
            this.waze.hostState(ev.state, (ev.reason || '') + (ev.by ? ' (' + ev.by + ')' : ''));
        });
        c.on('host', (target, ev) => {
            // the map now where our host asked: live. cluster-render sends no "hosting" event when a live host only moves
            // (parked corner -> window, same connection), so the window waited for one forever (the owner's car, Dec 11
            // 2026 17:51-17:53: BC opened nothing, or Game Boi's console widened round an empty window)
            const hr = this.hostRect;
            if (target === 'map' && this.waze && hr && ci === this.hostCi && ev.into === 'panel' && ev.shown !== 0 &&
                ev.x === hr.x && ev.y === hr.y && ev.w === hr.w && ev.h === hr.h) this.waze.hostState('live', '');
            if (target !== 'map' || ci !== 0) return;
            this.log.info('cluster-render: the map ' + (ev.into ? 'hosted on ' + ev.into + ' at ' + ev.x + ',' + ev.y + ' ' + ev.w + 'x' + ev.h + (ev.shown === 0 ? ', shown nowhere' : '') : 'on its own slot'));
        });
        c.on('layer', (ref, state, reason) => {
            const key = ci + ':' + ref;
            const old = this.layerStates.get(key);
            const same = old && old.state === state;
            const st = { state, reason, since: same ? old.since : Date.now(), long: same ? old.long : false };
            this.layerStates.set(key, st);
            const name = () => { const w = this._widgetOf(ci, ref); return 'layer ' + ref + tag + (w ? ' (' + w + ')' : ''); };
            if (state === 'error' || (state === 'waiting' && !same)) this.log.warn(name() + ' ' + state + (reason ? ': ' + reason : ''));
            if (state === 'stalled' && !same) {
                // normal for a moment after a rebuild (pixels on their way); a problem only if it lasts
                clearTimeout(this.stallTimers.get(key));
                this.stallTimers.set(key, setTimeout(() => this._guard('stall check', () => {
                    this.stallTimers.delete(key);
                    const now = this.layerStates.get(key);
                    if (now !== st) return;
                    if (!this._ownsLayer(ci, ref)) return;     // dropped since (its "stalled" came after the drop)
                    st.long = true;
                    this.log.warn(name() + ' still stalled after ' + STALL_WARN_MS / 1000 + ' s: no pixels reached cluster-render' + (reason ? ' (' + reason + ')' : ''));
                }), STALL_WARN_MS));
            } else if (state !== 'stalled') {
                clearTimeout(this.stallTimers.get(key)); this.stallTimers.delete(key);
                if (old && old.state === 'stalled' && old.long) this.log.info(name() + ' ' + state + ' after ' + ((Date.now() - old.since) / 1000).toFixed(1) + ' s stalled');
            }
            this._statusSoon();
        });
        c.on('target', (name, state, holder, reason) => {
            if (name !== this.target) return;
            this.targetState = { state, holder, reason };
            const was = ci === 0 ? this.guardPrev : null;   // the first connection's last state, for the theme guard
            if (ci === 0) this.guardPrev = state;
            // a waiting animation: once the cluster has stayed ours POPUP_SETTLE_MS (BMW's pop-up comes back once, _popSettle)
            if (state === 'shown') { if (this.swoopGo || this.ntGustWait || this.g5Wait) this._popSettle(POPUP_SETTLE_MS); }
            else if (this.popT) { clearTimeout(this.popT); this.popT = null; }
            if (ci === 0) this._guardTarget(state, was);
            this.log.info('target ' + name + tag + ' ' + state + (holder ? ' (holder ' + holder + ')' : '') + (reason ? ': ' + reason : ''));
            this._statusSoon();
        });
        c.on('refused', (op, ref, reason, line) => {
            // a picture of a pick already left again (its upload was still waiting its turn): nothing up now needs it. Taken for the
            // renderer being full, one put every later change under the curtain until the next start (bench, 1.9.166)
            if (ref && c.layers && !c.layers.has(ref) && /^(asset|bind|layer|image|effect|set|uniform|animate|drop)$/.test(op)) { this.log.info('left behind: ' + op + ' on ' + ref + tag + ' (' + reason + ')'); return; }
            if (/pixel memory is full/.test(String(reason))) {
                this.memRefusals = (this.memRefusals || 0) + 1;
                if (global.ANIMOTION_SPARE) this._guard('spare picture', () => global.ANIMOTION_SPARE());      // (the HUD's refusal lets it go too)
            }
            if (this.ghost && op === 'set') { this.noHold = true; this.log.info('change: the service won\'t hold other videos (' + reason + ')'); return; }
            if (this.ghost && op === 'animate') { this.rvStep = true; this.log.info('change: the service won\'t run the opening (' + reason + '); moved from here'); return; }
            const w = this._widgetOf(ci, ref);
            this.log.warn('refused ' + op + ' on ' + ref + tag + (w ? ' (' + w + ')' : '') + ': ' + reason + (line ? ' [' + line + ']' : ''));
            if (op === 'drop' && /no such layer/.test(String(reason))) return;      // a layer the service had refused anyway
            if (this.ghost && /pixel memory is full/.test(String(reason))) this._revealNoMemory();
            if (this._memRetry(op, reason)) { if (op === 'asset') this._forgetAsset(ci, ref); return; }
            if (!this.gtextOff && this._gtextRefused(ci, op, ref, w)) {
                this.gtextOff = true;
                this.log.warn('speed readouts: the car refused a GPU readout\'s ' + (op === 'asset' ? 'atlas' : op) + ' (' + reason + '); the plain readouts until the app restarts');
                if (!this.gtextRebuildT) this.gtextRebuildT = setTimeout(() => { this.gtextRebuildT = null; this._rebuild(); }, 300);
                this._statusSoon();
                return;
            }
            if ((op === 'animate' || op === 'value') && this.bsClk && this.bsClk.size && this.bsSvcClock !== false) {
                // the service won't run Beerus Space's clock: hud.js sends it instead (built again)
                this.bsSvcClock = false;
                this.log.warn('Beerus Space: the service refused its clock (' + reason + '); sending it from here');
                this.bsClk.clear();
                if (!this.bsRebuildT) this.bsRebuildT = setTimeout(() => { this.bsRebuildT = null; this._rebuild(); }, 400);
                return;
            }
            if (this._gbcRefused(w, op, reason, ci)) { this._statusSoon(); return; }
            if (this._bsRefused(w, op, reason, line, ci)) { this._statusSoon(); return; }
            if (!this.refused) this.refused = (w || op) + ': ' + reason;   // the first one, until the next rebuild
            this._statusSoon();
        });
        c.on('budget', (capKb, maxKb, reason) => this.log.info('budget' + tag + ' ' + capKb + '/' + maxKb + ' kb/s (' + reason + ')'));
        c.on('status', (text) => {
            if (this.ghost && this.ghost.asked > 0) { this.ghost.asked--; this._guard('reveal status', () => this._revealStatus(text)); return; }
            if (ci === 0 && this.popupWatch && this.popupWatch.expecting()) this._guard('pop-up watch', () => this.popupWatch.onStatus(text));
            else this.log.info('cluster-render status: ' + text);
            this._stallsFromStatus(text);
            const ids = sceneIdsOf(text);
            if (!ids) return;
            const apart = ids.panel !== ids.hud;
            if (apart === this.scenesApart) return;
            this.scenesApart = apart;
            this.log.info(apart ? 'cluster and HUD on their own scenes (panel ' + ids.panel + ', hud ' + ids.hud + '): both apps can show at once'
                : 'cluster and HUD share scene ' + ids.panel + ': one app at a time');
            this.screen.beat();
        });
    }

    /**
     * cluster-render's status lists every layer of every client with its state. After a reconnect it may show our layers
     * without a per-layer event for each (car log Nov 14 2026: "still stalled after 5 s" 3 s after the status had them all
     * shown): when the status shows as many of a connection's layers as we made, none of them is stalled any more.
     */
    _stallsFromStatus(text) {
        const lines = String(text).split('\n');
        this.clients.forEach((c, ci) => {
            const re = new RegExp('^layer \\d+ \\w+ of ' + c.app.replace(/[^\w-]/g, '') + ' on ' + this.target + ',.*: shown$');
            const shown = lines.filter((l) => re.test(l.trim())).length;
            const mine = this._layerRefs().filter((r) => r.ci === ci).length;
            if (!mine || shown < mine) return;
            this.layerStates.forEach((st, key) => {
                if (key.indexOf(ci + ':') !== 0 || st.state !== 'stalled') return;
                clearTimeout(this.stallTimers.get(key)); this.stallTimers.delete(key);
                if (st.long) this.log.info('layer ' + key.slice(key.indexOf(':') + 1) + (ci ? ' [connection ' + (ci + 1) + ']' : '') + ' shown (cluster-render status)');
                this.layerStates.set(key, { state: 'shown', reason: null, since: Date.now(), long: false });
            });
        });
    }

    start() {
        this.log.info('connecting to cluster-render at ' + this.socketPath);
        this.started = true;
        this.clients.forEach((c) => c.connect());
        if (this.target === 'panel') global.ANIMOTION_SPARE = () => { if (this.spare) { this.noSpare = true; this._spareDrop('the renderer needs the room'); } };
        this.tickTimer = setInterval(() => this._guard('tick', () => this._tick()), TICK_MS);
        // the cruise control's set speed the moment the car says it, not at the next frame
        cruise.onChange(() => { this._guard('bmw windows', () => this._bmwWin()); if (this.client.ready && !this._opening()) this.widgets.forEach((x) => { if (x.w.type === 'cruise') this._guard('cruise', () => this._cruisePaint(x, false)); }); });
        if (this.oem) this._guard('oem picture', () => this.oem.start());
        if (this.tint) this._guard('bmw colour', () => this.tint.start());
        if (this.menu) this._guard('bmw menu', () => this.menu.start());
        if (this.mrev) this._guard('hud rev counter', () => this.mrev.start());
        // Auto theme: check for sunrise / sunset once a minute; the status line too
        this.themeTimer = setInterval(() => this._guard('theme check', () => {
            if (this._dayKey() !== this.dayKey) this._rebuild();
            this._status();
            if (this.client.ready) this.client.status();      // the scene ids (scenesApart) can change: guard, update
        }), 60000);
        this.statusTimer = setInterval(() => this._guard('status', () => { if (this.spare && this._heldBytes() + SPARE_ROOM > PIXEL_BYTES) this._spareDrop('its room is wanted'); this._status(); }), 5000);
        if (this.popupWatch) this.popupWatch.start();
        if (this.relay) this._guard('relay', () => this.relay.start());
        if (this.target === 'hud') this.claimTimer = setInterval(() => this._guard('hud claim', () => this._hudClaim()), CLAIM_MS);
        if (this.config.merged || this.config.yieldToMerged) { this._mergedBeat(); this.mergedTimer = setInterval(() => this._guard('all-in-one', () => this._mergedBeat()), CLAIM_MS); }
        this._status();
        this._startDme();
        if (this.waze) { this.waze.start(); this._wazeWant(); }
        if (this.wzHud) this.wzHud.start();
        if (this.routeCards) this.routeCards.start();
        if (this.target === 'panel') this.phoneT = setInterval(() => this._guard('phone card', () => this._phoneCardTick()), 1000);
        this.screen.start();
    }

    /** The Waze map is wanted: "Show Waze map inside the theme" on, or the Waze view up (a BC press). */
    // M Hybrid ("mapAuto" layouts): Waze in the middle by itself, as BMW's map on the owner's dash, until BC shuts it (wazeShut)
    _mapWanted() {
        if (this._msCentre()) return this.menu.page === 'waze';
        return this.ctx.settings.get('mapInTheme') === true || this.wazeView === true || (this.mapAuto === true && this.wazeShut !== true);
    }
    /** M Sport's centre plate is its rotating list (Waze and the menu's pages; BC steps it): its menu is on. */
    _msCentre() { return (this.activeName === 'ms' || this.activeName === 'trk') && !!this.menu && this.menu.active(); }
    /**
     * ID8 or ID8 Track up with Waze as its page, from a theme without that list: Waze's window opens (1.9.157: only a step onto
     * the page opened it, so a pick showed an empty box, "Window shut").
     */
    _msSync() {
        if (this.ghost) return;
        const k = this._msCentre() ? this.activeName + '|' + this.menu.page : '';
        if (k === this.msKey) return;
        this.msKey = k;
        if (k && this.menu.page === 'waze') { this.wazeView = true; this.wazeShut = false; this._wazeWant(); this._mapStep(); }
    }
    /** M Sport: the centre plate's item changed: Waze's window open on 'waze', shut on a page. */
    _msItem() {
        const w = this.menu.page === 'waze';
        this.log.info((this.activeName === 'trk' ? 'ID8 Track left: ' : 'M Sport centre: ') + this.menu.page);
        this.wazeView = w; this.wazeShut = !w;
        this._wazeWant();
        this._mapStep();
        this._status();
    }

    /** A "mapWin" theme opens its window (Game Boi: the console widens first): the BC button opened it, or "Show Waze map
     *  inside the theme" is on and Maps on cluster has a map to show. */
    _mapGoal() {
        if (this.ghost) return false;
        if (this._msCentre()) { const s = this.waze && this.waze.st; return this.menu.page === 'waze' && !!s && /^(showing|starting|frozen)$/.test(s.state); }
        if (this.wazeView === true) return true;
        const st = this.waze && this.waze.st;
        return (this.ctx.settings.get('mapInTheme') === true || (this.mapAuto === true && this.wazeShut !== true)) && !!st && /^(showing|starting|frozen)$/.test(st.state);
    }

    /**
     * BMW's clusters with Waze's box empty: what it is waiting for ('' : nothing to say), the line Game Boi's window says under
     * "WAZE" (the owner, Dec 27 2026: "when waze isnt displaying in its box can we have it say the waze comment we normally
     * put"). ID8 and ID8 Track: on their Waze page. The themes with Waze in the middle by itself (ID7, M Hybrid): only with Maps
     * on cluster running and its map on, so a car without it keeps BMW's clean middle; BC puts it away with the window. Only
     * after WAZE_HINT_MS, so a window that opens as usual never flashes it.
     */
    _wazeHint() {
        const s = this.waze && this.waze.st;
        let on = false;
        if (this.ghost || this.setting('mapUp') === true) on = false;
        else if (this.activeName === 'ms' || this.activeName === 'trk') on = this._msCentre() && this.menu.page === 'waze';
        else if (this.mapAuto === true) on = this.wazeShut !== true && !!s && !/^(off|unsupported)$/.test(s.state);
        if (!on) { this.wzHintAt = 0; return ''; }
        const now = Date.now();
        if (!this.wzHintAt) this.wzHintAt = now;
        if (now - this.wzHintAt < WAZE_HINT_MS) return '';
        const t = this.waze ? this.waze.info() : { text: 'Maps on cluster isn\'t running' };
        return t.up ? '' : String(t.text).toUpperCase().replace(/[^ -~]/g, '');
    }
    /** That in lines of at most n letters. */
    _wazeLines(n) {
        const out = [''];
        this._wazeHint().split(' ').forEach((w) => { const l = out[out.length - 1]; if (l && (l + ' ' + w).length > n) out.push(w); else out[out.length - 1] = l ? l + ' ' + w : w; });
        return out;
    }

    /**
     * Every clock tick and tick: a "mapWin" layout's Waze window. Opening, the console widens first (Game Boi: "shift" px
     * each way over extMs, the layers marked "mapSide" sliding with it, those marked "mapHide" gone), then the window grows
     * from its middle over winMs once the map is there; closing, the window shuts first, then the console narrows. The
     * map stays hosted until the window has shut (so it doesn't vanish mid-animation).
     */
    _mapStep(force) {
        const cfg = this.mapWinCfg;
        if (!cfg) return;
        const now = Date.now(), dt = Math.min(120, Math.max(0, now - (this.mapStepAt || now)));
        this.mapStepAt = now;
        const want = this._mapGoal(), up = this.setting('mapUp') === true, shift = cfg.shift || 0;
        if (this.mapExt === undefined) { this.mapExt = 0; this.mapWinF = 0; }
        const extGoal = !shift ? 1 : want || this.mapWinF > 0 ? 1 : 0;
        // after a change between BMW's clusters: the map straight in once it is there, not growing again (the owner, Dec 28 2026)
        const quick = this.mapQuick > 0 && now - this.mapQuick < 2500;
        const there = !quick || !this.waze || !this.waze.hostMode || !!(this.waze.host && this.waze.host.state === 'live');
        const winGoal = want && up && this.mapExt >= 1 && there ? 1 : 0;
        const toward = (v, g, ms) => g > v ? Math.min(g, v + dt / ms) : Math.max(g, v - dt / ms);
        const wasWin = this.mapWinF;
        this.mapWinF = toward(this.mapWinF, winGoal, quick && winGoal ? 60 : cfg.winMs || 450);
        if (this.mapQuick && (this.mapWinF >= 1 || !quick)) this.mapQuick = 0;
        if (!shift) this.mapExt = 1;            // nothing to widen: the window opens straight away
        else if (!(extGoal === 0 && this.mapWinF > 0)) this.mapExt = toward(this.mapExt, extGoal, cfg.extMs || 700);
        if (wasWin > 0 && this.mapWinF === 0 && !this._mapWanted()) this._wazeWant();      // shut: the map can go home now
        const ease = (v) => v * v * (3 - 2 * v);
        const sh = shift ? Math.round(shift * ease(this.mapExt)) : 0;
        if (sh !== this.mapShift || force) {
            this.mapShift = sh;
            this._mapMovers().forEach((m) => {
                const vis = !m.hide || sh < shift * 0.15;
                const o = { x: m.x + m.side * sh };
                if (m.hide) o.visible = vis ? 1 : 0;
                m.c.set(m.ref, o);
            });
            this.widgets.forEach((x) => { if (x.c && x.ref && GB_CONSOLES[x.w.type]) this._guard('widget ' + x.w.id, () => this._update(x, now, false)); });
            if (this.fx) this.fx.slide(sh);                 // the weather in the Game Boi picture window slides with it
        }
        const f = ease(this.mapWinF), R = cfg.rect;
        // Batman (citysky): its searchlight plays the widening part ("shift": 1 gives the layout that phase), then the window;
        // SpiderMan (spidersky) the same way: the man's web shot, then the window
        const cb = [Math.round(ease(this.mapExt) * 100) / 100, Math.round(f * 100) / 100, 0, 0], cbk = cb.join(',');
        // Beerus Space: Beerus glides aside, then the window bursts open (bsdash.js); only to a level of its shader that has u_cb
        this.widgets.forEach((x) => {
            if (!(SKY_TYPES[x.w.type] || CB_BS[x.w.type]) || !x.c || !x.ref || x.cb === cbk) return;
            if (CB_BS[x.w.type] && (this.bsFs.get(x.w.id) || '').indexOf('u_cb') < 0) return;
            x.cb = cbk;
            x.c.uniform(x.ref, 'u_cb', cb, { type: 'vec4' });
        });
        // a scroll ("unroll": true) opens at its full width, its rollers parting from the middle
        const ww = cfg.unroll ? (f > 0 ? R[2] : 0) : Math.round(R[2] * f), wh = Math.round(R[3] * f);
        const win = ww > 1 && wh > 1 ? [R[0] + Math.round((R[2] - ww) / 2), R[1] + Math.round((R[3] - wh) / 2), ww, wh] : [0, 0, 0, 0];
        const role = this.driveMode === 'sport' && cfg.ringSport ? cfg.ringSport : cfg.ring;
        const rc = Array.isArray(role) ? role : color(this.theme, role || 'fg');
        const ring = [rc[0] / 255, rc[1] / 255, rc[2] / 255, cfg.radius || 18];
        const key = win.join(',') + '|' + ring.join(',');
        if (key === this.mapWinSent && !force) return;
        this.mapWinSent = key;
        this.widgets.forEach((x) => {
            if (!x.c || !x.ref || x.sheet || !x.w.mapWin || !x.wz) return;
            x.c.uniform(x.ref, 'u_wzw', win, { type: 'vec4' });
            x.c.uniform(x.ref, 'u_wzc', ring, { type: 'vec4' });
        });
    }

    /** The layers that slide as the console widens: { c, ref, x, side, hide }, own layers and sheets whose members agree. */
    _mapMovers() {
        if (this.mapMoversList) return this.mapMoversList;
        const out = [];
        this.widgets.forEach((x) => {
            if (x.sheet || !x.c || !x.ref || !x.w.mapSide) return;
            out.push({ c: x.c, ref: x.ref, x: x.w.x, side: x.w.mapSide, hide: x.w.mapHide === true });
        });
        (this.sheets || []).forEach((sh) => {
            if (!sh.ref || !sh.members.length) return;
            // the members that say agree (one added by the app itself, the demo tag, says nothing and goes along)
            const said = sh.members.filter((w) => w.mapSide), side = said.length ? said[0].mapSide : 0;
            if (!side || !said.every((w) => w.mapSide === side)) return;
            out.push({ c: sh.c, ref: sh.ref, x: sh.x, side, hide: said.every((w) => w.mapHide === true) });
        });
        this.mapMoversList = out;
        this.log.info('waze window: ' + out.length + ' layers slide (' + out.map((m) => m.x + (m.side > 0 ? '+' : '-') + (m.hide ? 'h' : '')).join(' ') + ')');
        return out;
    }

    /** Waze's map on the panel only while the setting is on (or the Waze view is up) and the theme shown has a map window. */
    _wazeWant() {
        if (!this.waze) return;
        const on = !!(this.started && (this._mapWanted() || (this.mapWinCfg && this.mapWinF > 0)) && this.mapLayout);
        // Window shut, theme up: the map parked in a 64x32 corner under the hood instead of going home. At home (its
        // 1088x480 slot under our theme, unseen) Waze's frames are "packed" and held for budget, and our pictures waited
        // 7-10 s after a switch; hosted in the panel they went through in about 2 s (the owner's car, Dec 11 2026, 16:35-
        // 16:39: Batman's digits and sky, waiting at 0 writes, all written 1.4 s after the window opened). 64x32 is also
        // a sliver of the bytes. (A Developer setting, "wazePark", until 1.9.169: always on.)
        const park = !on && this.started && this.waze.hostMode === true ? this.parkRect : null;
        // the host first, then want: a parked map is hosted too, so want(true) before the move would count it as in
        // the window already (waze.js waits for the new host to go live and Waze to say so after that)
        this._mapHost(on ? this.mapRect : park);
        this.waze.want(on);
    }

    /**
     * A hidden place for the map while the window is shut: 64x32 (cluster-render's least) in a top corner the hood
     * hides on every line (visible.hoodY at least 32 px lower), under a widget of ours that covers it there (the
     * service hosts only under a layer of the same connection). Null when the layout has none: the map goes home as before.
     */
    _parkRect(layout) {
        const W = 64, H = 32;
        const hidden = (x) => { for (let i = 0; i <= W; i += 8) if (visible.hoodY(x + i) < H + 32) return false; return true; };
        for (const x of [0, 1920 - W]) {
            if (!hidden(x)) continue;
            // a backdrop over the corner (the Waze window's own widget counts: its window is cut lower down); one shown
            // by a setting only if every such one is on the same connection (Charizard's console or its safe twin)
            const over = layout.widgets.filter((v) => isNum(v.x) && isNum(v.y) && isNum(v.w) && isNum(v.h) &&
                v.x <= x && v.y <= 0 && v.x + v.w >= x + W && v.y + v.h >= H);
            const fixed = over.find((v) => !v.toggle), conns = over.map((v) => this._connOf(v));
            const conn = fixed ? this._connOf(fixed) : over.length && conns.every((c) => c === conns[0]) ? conns[0] : null;
            if (conn !== null) return { conn, x, y: 0, w: W, h: H, src_x: 0, src_y: 0, src_w: W, src_h: H, park: true };
        }
        return null;
    }

    /**
     * Where the layout's map window hosts the map: the first widget with holeWhen "mapUp" and a hole, the hole inset
     * by holeInset (what shows through), on that widget's connection. The map's part: 1:1 (scaled down where the
     * window is bigger than the map), across from the map's middle, where Waze draws the car (the owner, Dec 11 2026:
     * Beerus's window right of centre showed the map's columns 524..884, the car 20 px from its left edge, cut off);
     * up and down still the map's pixels under the window. Null under 64x32.
     */
    _mapHostRect(layout) {
        const mw = layout.mapWin && Array.isArray(layout.mapWin.rect) && layout.mapWin.rect.length === 4 && layout.mapWin.rect.every(isNum) ? layout.mapWin : null;
        const w = mw ? null : layout.widgets.find((x) => x.holeWhen === 'mapUp' && Array.isArray(x.hole) && x.hole.length === 4 && x.hole.every(isNum));
        if (!w && !mw) return null;
        const inset = mw ? 0 : isNum(w.holeInset) ? w.holeInset : 6, hole = mw ? mw.rect : w.hole;
        const r = { conn: mw ? (mw.conn || 0) : this._connOf(w), x: Math.round(hole[0] + inset), y: Math.round(hole[1] + inset),
            w: Math.round(hole[2] - 2 * inset), h: Math.round(hole[3] - 2 * inset) };
        if (r.w < 64 || r.h < 32) return null;
        const k = Math.max(1, r.w / MAP_SLOT[2], r.h / MAP_SLOT[3]);
        r.src_w = Math.min(MAP_SLOT[2], Math.round(r.w / k));
        r.src_h = Math.min(MAP_SLOT[3], Math.round(r.h / k));
        const clamp = (v, hi) => Math.max(0, Math.min(hi, Math.round(v)));
        r.src_x = clamp((MAP_SLOT[2] - r.src_w) / 2, MAP_SLOT[2] - r.src_w);
        // up and down: the map's rows that put Waze's arrow (MAP_ARROW_Y rows down its 480) MAP_ARROW_AT of the way down the
        // window, as near as its rows allow, in every theme (the owner, Dec 17 2026: "make sure the waze window is aligned
        // for all new clusters"; the rows under the window or the map's middle ("centre", Gear 5's) had put the arrow from
        // 64 % down (One Piece Luffy) to 96 % (Mario), half off the window)
        r.src_y = clamp(MAP_ARROW_Y - MAP_ARROW_AT * r.src_h, MAP_SLOT[3] - r.src_h);
        // "arrow" [x, y] (the OEM clusters' slanting plates; the owner, Dec 27 2026: "waze needs to be center in the cutout"):
        // where on the panel Waze's arrow goes. The map has only 480 - MAP_ARROW_Y rows under its arrow, too few for a tall
        // window at 1:1 (the arrow sat 72 % down in ID8's), so it is drawn bigger, just enough to reach the window's edges
        if (mw && Array.isArray(mw.arrow) && mw.arrow.length === 2 && mw.arrow.every(isNum)) {
            const dx = mw.arrow[0] - r.x, dy = mw.arrow[1] - r.y, mid = MAP_SLOT[2] / 2;
            if (dx > 0 && dy > 0 && dx < r.w && dy < r.h) {
                const z = Math.max(1, dy / MAP_ARROW_Y, (r.h - dy) / (MAP_SLOT[3] - MAP_ARROW_Y), dx / mid, (r.w - dx) / mid);
                r.src_w = Math.min(MAP_SLOT[2], Math.round(r.w / z)); r.src_h = Math.min(MAP_SLOT[3], Math.round(r.h / z));
                r.src_x = clamp(mid - dx / z, MAP_SLOT[2] - r.src_w);
                r.src_y = clamp(MAP_ARROW_Y - dy / z, MAP_SLOT[3] - r.src_h);
            }
        }
        // "srcY": the map's rows from there ("bottom": its lowest), for a window high on the panel whose rows under it miss
        // the car: Waze draws its arrow about 366 rows down its 480 (One Piece Luffy's scroll, 160 rows down the panel,
        // showed rows 40..360 and no arrow: the owner, Dec 17 2026, "my waze icon is off the page")
        if (mw && (isNum(mw.srcY) || mw.srcY === 'bottom')) r.src_y = clamp(mw.srcY === 'bottom' ? MAP_SLOT[3] - r.src_h : mw.srcY, MAP_SLOT[3] - r.src_h);
        return r;
    }

    /**
     * Ask cluster-render to host Waze's map in the theme's window (r from _mapHostRect), or end it (null). Sent only when
     * it changes; the client keeps it and sends it again after a reconnect, and only to a service with host_layers.
     */
    _mapHost(r) {
        if (!this.waze || this.target !== 'panel' || this.ghost) return;      // (after the change: _revealEnd)
        const key = r ? [r.conn, r.x, r.y, r.w, r.h, r.src_x, r.src_y, r.src_w, r.src_h].join(',') : '';
        if (key === this.hostKey) return;
        const same = this.hostCi !== null && r && r.conn === this.hostCi && this.hostRect && !!this.hostRect.park === !!r.park && this.hostRect.x === r.x && this.hostRect.y === r.y;
        if (same) {
            // the same window, another picture or part of it: sent over the one that stands, so the map stays up
            this.hostKey = key; this.hostRect = r;
            this._clientAt(r.conn).host('panel', { target: 'map', x: r.x, y: r.y, w: r.w, h: r.h, src_x: r.src_x, src_y: r.src_y, src_w: r.src_w, src_h: r.src_h });
            this.log.info('waze: the map\'s part: ' + r.src_w + 'x' + r.src_h + ' at ' + r.src_x + ',' + r.src_y);
            return;
        }
        if (this.hostCi !== null && this.clients[this.hostCi]) this.clients[this.hostCi].unhost('map');
        const was = this.hostKey;
        this.hostKey = key;
        this.hostCi = r ? r.conn : null;
        this.hostRect = r || null;
        this.waze.hostState(null);
        if (!r) { if (was) this.log.info('waze: map host ended'); return; }
        this._clientAt(r.conn).host('panel', { target: 'map', x: r.x, y: r.y, w: r.w, h: r.h, src_x: r.src_x, src_y: r.src_y, src_w: r.src_w, src_h: r.src_h });
        this.log.info('waze: map ' + (r.park ? 'parked (window shut: hidden, little to send)' : 'host') + ' at ' + r.x + ',' + r.y + ' ' + r.w + 'x' + r.h + ', the map\'s ' + r.src_w + 'x' + r.src_h + ' at ' + r.src_x + ',' + r.src_y +
            ', connection ' + (r.conn + 1) + (this.clients[r.conn].ready ? (this.clients[r.conn].hostLayers ? '' : ' (kept: this cluster-render can\'t host)') : ' (sent once connected)'));
    }

    /** The car sends its own crank torque: once five different readings over 5 Nm have come (1.9.163: one stray reading had been
     *  enough for good, and the power page then stood at 0 on a car whose field is empty; not one engine reading in the
     *  owner's log of Dec 27). A field a car leaves empty reads 0 all drive, as his X3 M's does; the demo's is made up. */
    _ownTorque(d) {
        if (d.demo || !isNum(d.torque)) return false;
        if (d.torque > 5 && d.torque !== this.tqLast) {
            this.tqLast = d.torque; this.tqSeen = (this.tqSeen || 0) + 1;
            if (this.tqSeen === 5) this.log.info('power page: the car sends its own torque, now ' + Math.round(d.torque) + ' Nm');
        }
        return (this.tqSeen || 0) >= 5;
    }

    /** Boost, intake, fuel % and hybrid battery from the car's units (config.dme), over the read-only link. */
    _startDme() {
        const dme = this.config.dme;
        const hasBoost = !!(dme && Array.isArray(dme.boost) && dme.boost.length);
        const hasIntake = !!(dme && Array.isArray(dme.intake) && dme.intake.length);
        let rd = null, busy = false, baro = 101.3, baroAt = 0, intakeAsk = 0, hvAsk = 0, hvMiss = 0, fuelAsk = 0, fuelMiss = 0, kindAsk = 0, kindMiss = 0;
        try {
            // the kit's read-only link: anything but a read (22 / OBD 01) is refused before it leaves the head unit.
            // silentAfter Infinity: never skip a unit that stopped answering; the retry timers below pace that.
            const { ReadOnlyDiag } = require('./kit/readonly-diag');
            const { DidReader } = require('./kit/dids');
            const link = new ReadOnlyDiag(this.ctx.signals, this.log, { silentAfter: Infinity });
            Promise.resolve().then(() => link.init()).catch((e) => this.log.info('engine unit link not available: ' + (e && e.message || e)));
            rd = new DidReader(link, { ecu: (dme && dme.ecu) || 18 });
        } catch (e) { this.log.info('engine unit boost off: ' + (e && e.message || e)); return; }
        const rate = FuelRate && this.trip ? new FuelRate(this.log) : null;
        this.dmeTimer = setInterval(() => this._guard('engine unit boost', () => {
            const now = Date.now();
            const wantBoost = hasBoost && this.needsBoost && now - this.boostFesAt >= FRESH_MS;
            const wantIntake = hasIntake && this.needsIntake && now - intakeAsk >= 2000;   // a temperature: every 2 s is plenty
            const wantHv = this.needsHv && (this.hybrid.seen || !this.wlOn) && now - hvAsk >= (hvMiss >= 3 ? HV_RETRY_MS : HV_EVERY_MS);
            const wantFuel = this.needsFuel && now - fuelAsk >= (fuelMiss >= 3 ? FUEL_RETRY_MS : FUEL_EVERY_MS);
            // the live consumption, while our menu's Fuel page shows, the engine runs and the car itself says nothing
            const d = this.car.data(), onFuel = !!this.tripV && this.tripV.page === 'fuel' && now - this.tripV.at < 1500;
            const wantRate = !!rate && onFuel && isNum(d.rpm) && d.rpm > 300 && !this.trip.ownLive() && rate.due(now);
            // the torque, while the power page shows and the car itself sends none (his X3 M: neither the crank torque nor the sport display)
            const onSport = () => !!this.powerPageAt && Date.now() - this.powerPageAt < 700;
            const wantTorque = !!rate && onSport() && isNum(d.rpm) && d.rpm > 300 && !this._ownTorque(d) && rate.torqueDue(now);
            // petrol or diesel: asked until it says so once, then never again (car.json); an M car's VIN says enough
            const wantKind = this.target === 'panel' && !!ENGINE_PID && !this.carKind.obd && kindMiss < 20 && this.carKind.kind() !== 'm' && now - kindAsk >= (kindMiss < 5 ? 3000 : 60000);
            if (busy || d.demo || (!wantBoost && !wantIntake && !wantHv && !wantFuel && !wantRate && !wantTorque && !wantKind)) return;
            busy = true;
            (async () => {
                if (wantKind) { kindAsk = now; const n = await rd.read(ENGINE_PID.type); if (isNum(n)) this.carKind.feedObd(n); if (!this.carKind.obd) kindMiss++; }
                if (wantFuel) {
                    fuelAsk = now;
                    const v = await rd.read(FUEL_OBD);
                    if (isNum(v)) {
                        if (fuelMiss >= 3 || !isNum(this.fuelObd)) this.log.info('fuel level: ' + v.toFixed(0) + ' % from the engine unit (OBD 2F)');
                        this.fuelObd = v; this.fuelObdAt = Date.now(); fuelMiss = 0;
                    } else if (++fuelMiss === 3) {
                        this.log.info('fuel level: the engine unit gives no OBD 2F (' + ((rd.raws[rd.key(FUEL_OBD)] || {}).why || '?') + '); litres / tank size, asked again every 5 min');
                    }
                }
                if (wantTorque) {
                    // several within this turn of the timer (400 ms), about seven a second: a bar that moves with the pedal
                    for (let i = 0; i < 3 && onSport() && !rate.tqOff; i++) {
                        const t = Date.now(), rpm = this.car.data().rpm;
                        const nm = await rate.torque(rd, { rpm }, t);
                        if (isNum(nm)) this.obdTq = { nm, at: Date.now() };
                        const left = 135 - (Date.now() - t);
                        if (i < 2 && left > 0) await new Promise((r) => setTimeout(r, left));
                    }
                }
                if (wantRate) {
                    const v = await rate.read(rd, { rpm: d.rpm, speed: d.speed, mCar: this.mCar }, now);
                    if (isNum(v)) this.trip.feedEngine(v, isNum(d.speed) ? d.speed : null, Date.now());
                }
                if (wantHv) {
                    hvAsk = now;
                    const v = await rd.read(HV_SOC);
                    if (isNum(v)) {
                        if (hvMiss >= 3 || !isNum(this.hvSoc)) this.log.info('hybrid battery: ' + v.toFixed(1) + ' % from the battery unit (SME 0x07, DDBC)');
                        this.hvSoc = v; this.hvSocAt = Date.now(); hvMiss = 0; this.hybrid.feedUnit(v);
                    } else if (++hvMiss === 3) {
                        this.log.info('hybrid battery: no answer from the battery unit (' + ((rd.raws[rd.key(HV_SOC)] || {}).why || '?') + '); asked once a minute');
                    }
                }
                if (wantIntake) {
                    intakeAsk = now;
                    const t = await rd.value('intake', dme.intake);
                    if (isNum(t)) { this.intakeDme = t; this.intakeDmeAt = Date.now(); }
                }
                if (!wantBoost) return;
                if (now - baroAt > 60000 && Array.isArray(dme.baro)) {
                    baroAt = now;
                    const b = await rd.value('baro', dme.baro);
                    if (isNum(b)) baro = b;
                }
                const m = await rd.value('boost', dme.boost);
                if (isNum(m)) { this.boostDme = (m - baro) / 100; this.boostDmeAt = Date.now(); }
            })().catch((e) => this.log.info('engine unit boost: ' + (e && e.message || e))).then(() => { busy = false; });
        }), 400);
    }

    stop() {
        clearTimeout(this.gtextRebuildT);
        clearTimeout(this.beltT); clearInterval(this.phoneT);
        clearInterval(this.tickTimer);
        clearInterval(this.themeTimer);
        clearInterval(this.statusTimer);
        clearInterval(this.dmeTimer); clearInterval(this.revealT); this.revealT = null;
        clearInterval(this.claimTimer); clearInterval(this.mergedTimer); clearInterval(this.doorsT); this.doorsT = null;
        clearTimeout(this.statusAskT);
        clearTimeout(this.modeT); clearTimeout(this.kindT);
        clearInterval(this.scTimer); this.scTimer = null;
        clearTimeout(this.diagTimer); this.diagTimer = null;
        this.vstate.stop();
        if (this.oem) this._guard('oem picture stop', () => this.oem.stop());
        if (this.oemAside) this.oemAside.stop();
        if (this.tint) this._guard('bmw colour stop', () => this.tint.stop());
        if (this.mst) this.mst.close();
        if (this.menu) this._guard('bmw menu stop', () => this.menu.stop());
        if (this.mrev) this._guard('hud rev counter stop', () => this.mrev.stop());
        this.stallTimers.forEach((t) => clearTimeout(t)); this.stallTimers.clear();
        if (this.popupWatch) this._guard('pop-up watch stop', () => this.popupWatch.stop());
        if (this.relay) this._guard('relay stop', () => this.relay.stop());
        if (this.waze) this._guard('waze stop', () => this.waze.stop());
        if (this.wzHud) this._guard('waze HUD stop', () => this.wzHud.stop());
        if (this.directions) this._guard('directions stop', () => this.directions.stop());
        if (this.coverArt) this.coverArt.stop();
        if (this.wazeCard) this.wazeCard.stop();
        if (this.routeCards) this._guard('route cards stop', () => this.routeCards.stop());
        this._guard('screen stop', () => this.screen.stop());
        this.clients.forEach((c) => c.close());
        this.atlases.clear();
        if (this.gEnvTex) this.gEnvTex.clear();
        if (this.marioTex) this.marioTex.clear();
        if (this.marioClk) this.marioClk.clear();
        clearInterval(this.marioClockTimer); this.marioClockTimer = null;
        clearInterval(this.scrollTimer); this.scrollTimer = null;
    }

    /**
     * The glyph atlas of a font on a connection: an R8 asset of the font's characters in equal cells (cols x
     * rows), made on first use and kept while the connection lives (the client re-sends it by itself after a
     * reconnect). A widget's effect layer samples it; nothing is drawn by the asset itself.
     */
    _atlas(fontName, ci) {
        const key = ci + ':' + fontName;
        if (this.atlases.has(key)) return this.atlases.get(key);
        const font = textRaster.loadFont(fontName), glyphs = font.metrics.glyphs;
        const chars = Object.keys(glyphs).filter((ch) => ch.length === 1 && ch >= ' ' && ch <= '~').sort().slice(0, 64);
        if (!chars.length) throw new Error('font "' + fontName + '" has no printable glyphs for an atlas');
        const cellW = Math.max(1, Math.ceil(Math.max.apply(null, chars.map((ch) => glyphs[ch].advance)))) + 2;
        const cellH = font.metrics.cellHeight;
        const cols = Math.max(1, Math.min(16, Math.floor(2048 / cellW))), rows = Math.ceil(chars.length / cols);
        const w = cols * cellW, h = rows * cellH;
        const buf = Buffer.alloc(w * h, 0);
        chars.forEach((ch, i) => {
            const cell = textRaster.mask(cellW, cellH, ch, { font: fontName, align: 'center' });
            const cx = (i % cols) * cellW, cy = Math.floor(i / cols) * cellH;
            for (let y = 0; y < cellH; y++) cell.copy(buf, (cy + y) * w + cx, y * cellW, (y + 1) * cellW);
        });
        const c = this._clientAt(ci);
        const ref = c.asset({ target: this.target, format: 'r8', w, h, sampling: 'bilinear' });
        if (!ref) throw new Error('font "' + fontName + '": atlas asset refused (' + w + 'x' + h + ')');
        c.pixels(ref, null, buf);
        const a = { ref, c, ci, cols, rows, cellW, cellH, chars, bytes: w * h * 2 };
        this.atlases.set(key, a);
        this.log.info('glyph atlas "' + fontName + '"' + (ci ? ' on connection ' + (ci + 1) : '') + ': ' + chars.length + ' glyphs in ' +
            cellW + 'x' + cellH + ' cells, ' + w + 'x' + h + ' R8 asset, ' + mib(a.bytes) + ' of pixel memory');
        return a;
    }

    /**
     * A gtext widget's glyph atlas (shaders.js GTEXT): the characters a readout can show (digits, '-', ' ') of its font, each
     * in a cell of its own, drawn by hud_text.js exactly as a text widget's are: r the ink, g a two-tone font's fill, b the
     * glow's halo (the same blur, radius from the font size). One RGBA asset per connection, font, height and look, kept
     * across rebuilds like the glyph atlases. Each glyph's ink starts PAD px into its cell (room for the halo either side).
     */
    _gAtlas(w, ci) {
        const duo = !!(w.outline && textRaster.loadFont(w.font).alpha2), glow = !!w.glow;
        const font = textRaster.loadFont(w.font), size = font.metrics.size;
        const r = glow ? Math.max(2, Math.round(size / 24)) : 0, PAD = 2 * r + 2;
        const key = ci + ':g:' + w.font + ':' + w.h + ':' + (glow ? r : 0) + ':' + (duo ? 1 : 0);
        if (this.atlases.has(key)) return this.atlases.get(key);
        // the digits; a layout may list other characters a GPU text needs ("chars": Night Tree's labels and gear letters; every
        // GPU text of one font and height in a theme lists the same, as they share this atlas)
        const chars = ((typeof w.chars === 'string' && w.chars) || '0123456789-').concat(' ').split('').filter((ch, i, all) => all.indexOf(ch) === i && (ch === ' ' || font.metrics.glyphs[ch]));
        const adv = Math.max.apply(null, chars.map((ch) => textRaster.glyphOf(font, ch).advance));
        const ox = Math.min(0, Math.min.apply(null, chars.map((ch) => Math.round(textRaster.glyphOf(font, ch).ox))));
        const cellW = Math.ceil(adv - ox) + 2 * PAD + 2, cellH = w.h;
        const cols = Math.max(1, Math.min(chars.length, Math.floor(2048 / cellW))), rows = Math.ceil(chars.length / cols);
        const W2 = cols * cellW, H2 = rows * cellH;
        // drawn once: BMW's clusters go back and forth (a third of a second on the car, Dec 28 2026)
        const memo = this.gSheets || (this.gSheets = new Map()), mk = key + ':' + chars.join(''), kept = memo.get(mk), buf = kept || Buffer.alloc(W2 * H2 * 4, 0);
        if (!kept && REVEAL_SET[this.activeName]) { if (memo.size >= 4) memo.delete(memo.keys().next().value); memo.set(mk, buf); }
        if (!kept) chars.forEach((ch, i) => {
            const g = textRaster.glyphOf(font, ch);
            const o = { font: w.font, align: 'left', x: PAD - Math.round(g.ox), offsetY: 0 };
            const ink = textRaster.mask(cellW, cellH, ch, o);
            const fill = duo ? textRaster.mask(cellW, cellH, ch, Object.assign({}, o, { fill: true })) : null;
            const halo = glow ? textRaster.blur(ink, cellW, cellH, r, 2) : null;
            const cx = (i % cols) * cellW, cy = Math.floor(i / cols) * cellH;
            for (let y = 0; y < cellH; y++) {
                for (let x = 0; x < cellW; x++) {
                    const k = y * cellW + x, d = ((cy + y) * W2 + cx + x) * 4;
                    buf[d] = ink[k]; buf[d + 1] = fill ? fill[k] : 0; buf[d + 2] = halo ? halo[k] : 0; buf[d + 3] = 255;
                }
            }
        });
        const c = this._clientAt(ci);
        const ref = c.asset({ target: this.target, format: 'rgba8', w: W2, h: H2, sampling: 'nearest' });
        if (!ref) throw new Error('gtext "' + w.id + '": atlas asset refused (' + W2 + 'x' + H2 + ')');
        c.pixels(ref, null, buf);
        const a = { ref, c, ci, cols, rows, cellW, cellH, chars, pad: PAD, duo, glow, bytes: W2 * H2 * 4 * 2 };
        this.atlases.set(key, a);
        this.log.info('speed atlas "' + w.font + '"' + (ci ? ' on connection ' + (ci + 1) : '') + ': ' + chars.length + ' glyphs in ' + cellW + 'x' + cellH +
            ' cells, ' + W2 + 'x' + H2 + ' RGBA asset, ' + mib(a.bytes) + ' of pixel memory; each new value is two uniforms, no pixels');
        return a;
    }
    /** A gtext readout's glyph cells and their left edges in the layer for `s` (hud_text.js mask's layout: advances, spacing, align). */
    _gCodes(x, s) {
        const a = x.atlas, w = x.w, font = textRaster.loadFont(w.font), sp = w.spacing || 0;
        const text = String(s).slice(0, 4), width = textRaster.measure(text, w.font, sp);
        let pen = w.align === 'right' ? w.w - width : w.align === 'center' ? Math.round((w.w - width) / 2) : 0;
        const gc = [-1, -1, -1, -1], gl = [0, 0, 0, 0];
        text.split('').forEach((ch, i) => {
            const g = textRaster.glyphOf(font, ch), k = a.chars.indexOf(ch);
            if (k >= 0 && ch !== ' ') { gc[i] = k; gl[i] = Math.round(pen + g.ox) - a.pad; }
            pen += g.advance + sp;
        });
        return { gc, gl };
    }
    /**
     * "pixel memory is full" right after a theme switch: the last theme's pictures were dropped, but on other connections,
     * and the service reads each connection on its own, so the new theme's pictures can arrive before those drops are
     * done (the bench, Dec 12 2026: Beerus's 4.8 MiB sky on connection 2 still held when Batman's 6.1 MiB sky came on
     * connection 0, with the HUD and Waze's map on its own slot 16.0 of 16 MiB: Batman's rpm_l and gear refused, 7.9 MiB
     * once settled), and the car frees dropped memory late too (the owner's log, Dec 10 2026). So the theme is built once
     * more 600 ms later, under the welcome, instead of showing without those layers (or the speed readouts falling back to
     * the plain ones for good). Once per switch: a refusal within 10 s of the retry is handled as before.
     */
    /**
     * An asset the service refused (pixel memory full) is not there: out of the caches, so the next build sends it again
     * instead of binding the readouts to it ("no such asset", the bench's X3 with Waze's map on the HUD, Dec 13 2026).
     */
    _forgetAsset(ci, ref) {
        this.atlases.forEach((a, key) => { if (a.ci === ci && a.ref === ref) this.atlases.delete(key); });
        [this.bsTex, this.gbTex, this.marioTex, this.gEnvTex].forEach((m) => {
            if (!m) return;
            Array.from(m.keys()).forEach((key) => { if ((Number(String(key).split(':')[0]) || 0) === ci && m.get(key) === ref) m.delete(key); });
        });
    }
    _memRetry(op, reason) {
        // the same burst's other refusals while the build is about to be made again (the readout atlas refused with the
        // layers, then its bind "no such asset"): the next build makes them all again. Until Dec 13 2026 they fell
        // through, and the atlas's turned the GPU readouts off until the app restarted (the bench's X3, Waze's map on
        // the HUD taking a little more of the pixel memory).
        if (this.memRetryT) return true;
        if (!/pixel memory is full/.test(String(reason)) || (op !== 'layer' && op !== 'asset')) return false;
        if (!this.switchAt || Date.now() - this.switchAt > 5000) return false;
        if (this.memRetryAt && Date.now() - this.memRetryAt < 10000) return false;
        this.memRetryAt = Date.now();
        this.log.info('pixel memory full during the switch to "' + this.activeName + '" (the last theme\'s pictures not freed yet): built again in 0.6 s');
        clearTimeout(this.memRetryT);
        this.memRetryT = setTimeout(() => { this.memRetryT = null; this._rebuild(); }, 600);
        return true;
    }
    /** Whether a refusal is a gtext readout's: its atlas asset, or its layer or binding. */
    _gtextRefused(ci, op, ref, wid) {
        if (op === 'asset') {
            let hit = false;
            this.atlases.forEach((a, k) => { if (a.ci === ci && a.ref === ref && k.indexOf(':g:') > 0) hit = true; });
            return hit;
        }
        const x = wid && this.widgets.get(wid);
        return !!(x && x.w && x.w.type === 'gtext' && (op === 'layer' || op === 'bind'));
    }
    _dropAssets(next) {
        // what the next theme will use again (its fonts' atlases, its pictures by connection and art): kept, so a switch
        // between themes that share them (the three Game Boi consoles share their digits) doesn't upload them again
        // behind Waze's video (the owner's car, Dec 11 2026: text 7-10 s late after a switch); the rest freed now,
        // before the build, so the two themes' pictures never stand in memory together
        const use = this._assetsOf(next);
        const keep = (map, key) => {
            if (map === 'atlases') {
                const k = String(key), i = k.indexOf(':'), ci = k.slice(0, i), rest = k.slice(i + 1);
                if (rest.startsWith('g:')) { const f = rest.split(':'); return use.has(ci + ':g:' + f[1] + ':' + f[2]); }
                return use.has(ci + ':' + rest);
            }
            return use.has(String(key));
        };
        let n = 0, kept = 0;
        this.atlases.forEach((a, key) => {
            if (keep('atlases', key)) { kept++; return; }
            if (a.c && a.c.ready && a.ref) { this._guard('drop atlas', () => a.c.drop(a.ref)); n++; }
            this.atlases.delete(key);
        });
        [this.bsTex, this.gbTex, this.marioTex, this.gEnvTex].forEach((m) => {
            if (!m) return;
            Array.from(m.keys()).forEach((key) => {
                if (keep(m, key)) { kept++; return; }
                const ref = m.get(key), c = this.clients[Number(String(key).split(':')[0]) || 0];
                if (c && c.ready && ref) { this._guard('drop asset', () => c.drop(ref)); n++; }
                m.delete(key);
            });
        });
        if (n || kept) this.log.info('another theme: ' + n + ' kept asset' + (n === 1 ? '' : 's') + ' of the last one freed' + (kept ? ', ' + kept + ' it uses too kept' : ''));
    }
    /** The assets a layout will use, as their keys' "<connection>:<name>" (fonts, arts; a speed atlas as ci:g:font:h). */
    _assetsOf(name) {
        const use = new Set();
        let layout = null;
        try { layout = name && name !== 'off' ? this.layouts.load(name) : null; } catch (e) { layout = null; }
        if (!layout) return use;
        const SKY = { bssky: 'bs-sky', bsaura: 'bs-sky', bsplanet: 'bs-pl', citysky: 'city-sky', spidersky: 'spider-sky', darksky: 'dark-sky', ntsky: 'nt-sky', g5sky: 'g5-sky', aotsky: 'aot-sky', wlsky: 'wl-sky', fosky: 'fo-sky', mssky: 'ms-sky', m7sky: 'm7-sky', trksky: 'trk-sky' };
        layout.widgets.forEach((w) => {
            const ci = (w.conn || 0) + ':';
            if (w.font) { use.add(ci + w.font); use.add(ci + 'g:' + w.font + ':' + w.h); }
            if (w.art) { use.add(ci + w.art); use.add(ci + w.art + ':aura'); }
            if (SKY[w.type]) use.add(ci + SKY[w.type]);
            if (w.id) use.add(ci + w.id);
        });
        return use;
    }
    _atlasBytes() {
        let n = 0;
        this.atlases.forEach((a) => { n += a.bytes; });
        return n;
    }

    /**
     * A G-meter's envelope asset (R8, G_ENV_TEX x 1, 128 bytes of pixel memory), kept per connection and widget id across
     * rebuilds like the glyph atlases (the client re-sends it after a reconnect); the update fills it. Null if refused.
     */
    /** The Mario redline panic: on from Mario.REDLINE rpm, off again under REDLINE - HYST (so it does not flicker). */
    _marioPanic() {
        const rpm = this._raw('rpm');
        if (!isNum(rpm)) return !!this.marioPanicOn;
        if (!this.marioPanicOn && rpm >= Mario.REDLINE) this.marioPanicOn = true;
        else if (this.marioPanicOn && rpm < Mario.REDLINE - Mario.HYST) this.marioPanicOn = false;
        return !!this.marioPanicOn;
    }

    /** Seconds per beat of the rainbow's pulse: a steady 110 a minute (the app cannot hear the music; it was a setting until 1.9.169). */
    _marioBeat() { return 60 / 110; }

    /** 0..1: how far the ghosts have puffed away. The Waze map opening takes them away over POOF_MS, closing it brings them back. */
    _marioPoofInit() {
        if (this.marioPoof === undefined) { this.marioPoof = this.setting('mapUp') === true ? 1 : 0; this.marioPoofAt = Date.now(); }
    }

    /** Every tick: moves the poof toward the map's state, sends it to the ghosts, and hides the art marked "hideWhenMap" while they are gone. */
    _marioTick() {
        if (this.marioPoof === undefined) return;
        const now = Date.now(), dt = Math.min(250, now - this.marioPoofAt) / POOF_MS;
        this.marioPoofAt = now;
        const goal = this.setting('mapUp') === true ? 1 : 0;
        this.marioPoof = goal > this.marioPoof ? Math.min(goal, this.marioPoof + dt) : Math.max(goal, this.marioPoof - dt);
        const v = Math.round(this.marioPoof * 50) / 50;
        // the rainbow fades in while a track is playing (its position still moving), out when it stops
        const playing = this._mediaOn() && Date.now() - this.media.moved < 2500 ? 1 : 0;
        if (this.marioMus === undefined) this.marioMus = 0;
        this.marioMus = playing > this.marioMus ? Math.min(1, this.marioMus + dt * 2) : Math.max(0, this.marioMus - dt * 2);
        const mus = Math.round(this.marioMus * 20) / 20, beat = this._marioBeat(), mk = mus + '|' + beat;
        this.widgets.forEach((x) => {
            if (!x.c || !x.ref) return;
            if (x.w.type === 'marioghost' && x.musSent !== mk) { x.musSent = mk; x.c.uniform(x.ref, 'u_mus', [mus, beat]); }
            if (x.w.type === 'marioghost' && x.poofSent !== v) { x.poofSent = v; x.c.uniform(x.ref, 'u_poof', [v]); }
            else if (x.w.hideWhenMap) {
                const vis = v < 0.6;
                if (x.shown !== vis) { x.shown = vis; x.c.set(x.ref, { visible: vis }); }
            }
        });
    }

    /**
     * The ghosts' clock, in seconds, about 30 times a second: one shared value per connection that all that connection's ghosts
     * follow (a service whose hello has values), else each ghost's own uniform.
     */
    /**
     * Night Tree: a lantern's numbers swing with it (shared/ntdash.js sway(), the shader's twin, at the clock t the
     * shader gets): each GPU text with "lamp" in the layout is moved round its lantern's cord top, a pixel at a time.
     */
    _ntSway(t) {
        const L = NT.layout.LAMPS;
        this.widgets.forEach((x) => {
            const w = x.w;
            if (!w || !w.lamp || w.type !== 'gtext' || !x.c || !x.ref) return;
            const lp = L[w.lamp], i = NT.ORDER.indexOf(w.lamp);
            if (!lp || i < 0) return;
            const th = NT.sway(i, t, this.ntTS || 0, this.ntTG || 0, this.ntStorm || 0), c = Math.cos(th), s = Math.sin(th);
            const rx = w.x + w.w / 2 - lp[0], ry = w.y + w.h / 2 - lp[5];
            const nx = Math.round(w.x + (c * rx - s * ry - rx)), ny = Math.round(w.y + (s * rx + c * ry - ry));
            if (nx === x.swX && ny === x.swY) return;
            x.swX = nx; x.swY = ny;
            x.c.set(x.ref, { x: nx, y: ny });
        });
    }
    _marioClock() {
        if (!this.marioT0) {
            this.marioT0 = Date.now();
            // the bench (tools, not the car): the app as if up for this many seconds (the theme clock long run, a quarter of it in
            // Sport Plus), for the long-uptime glitches (a customer's Luffy, Dec 20 2026)
            const ago = +process.env.ANIMOTION_CLOCK_AGO || 0;
            if (ago > 0) { this.marioT0 -= ago * 1000; this.ntTS = ago * 0.25; this.ntTG = ago / 9; }
        }
        // how evenly the clock really runs (the head unit's event loop): logged with the speed readings (_speedSample)
        const nowMs = Date.now(), cg = this.clkGap || (this.clkGap = { last: 0, n: 0, sum: 0, max: 0 });
        // how often the clock goes out: "Theme animation" Smooth (every tick, 60), Lighter (30), Low power (20); a theme at
        // the light level at most 20; at still, never (the picture holds where its first tick left it)
        const rate = this.setting('animRate'), lvl = this._level(this.activeName);
        if (lvl >= 2) {
            if (this.stillSent === this.buildSeq) { this._frameWidgets(nowMs); return; }     // the readouts still update
            this.stillSent = this.buildSeq;
            this.marioTs = 5;
        }
        const period = Math.max(rate === 'low' || lvl === 1 ? 50 : rate === 'smooth' ? 0 : 33, 0);
        if (lvl < 2 && period > (this.marioClockMs || 33) && nowMs - (this.clkSent || 0) < period - 6) return;
        this.clkSent = nowMs;
        this._mapStep();                 // the Waze window's opening, at the clock's rate (was every 16 ms tick)
        if (cg.last) { const gap = nowMs - cg.last; cg.n++; cg.sum += gap; cg.max = Math.max(cg.max, gap); }
        cg.last = nowMs;
        const light = period > 0;
        // ms steps (not 10 ms: at Beerus Space's 60 Hz that would step unevenly and judder). When the head unit was busy and
        // a tick came late, the clock doesn't jump to the real time (everything would skip forward): it runs at most 1.5x
        // a tick ahead per tick and so catches up over the next few frames; after a long gap (2 s) it jumps.
        // the clock kept small (1.9.112): it counted from the app's start, and the app lives on across drives (the head unit
        // sleeps, it doesn't restart), so after days it reached millions of seconds and the shaders' float maths lost the
        // detail (a customer's Luffy, Dec 20 2026: its blowing leaves as red squares in Sport Plus). It starts again at every
        // switch-off (_vehicleState) and, on a drive longer than CLOCK_WRAP_S, once then (one step in the motions)
        if ((Date.now() - this.marioT0) / 1000 > CLOCK_WRAP_S) this._clockRestart('after ' + Math.round((Date.now() - this.marioT0) / 60000) + ' min');
        const real = (Date.now() - this.marioT0) / 1000, step = Math.max(light ? period : 0, this.marioClockMs || 33) / 1000;
        if (lvl >= 2) { /* still: one tick at t = 5 s */ }
        else if (this.marioTs === undefined || real - this.marioTs > 2 || real < this.marioTs) this.marioTs = real;
        else this.marioTs += Math.min(real - this.marioTs, step * 1.5);
        const t = Math.round(this.marioTs * 1000) / 1000, sent = new Set(), held = new Set();
        // the slower clock (slow backgrounds): only when its own period is up; at still, with the rest (its one tick)
        this.clkTick = (this.clkTick || 0) + 1;
        const slowOn = lvl < 2 && this._slowBg(), slowDue = !slowOn || this.clkTick % 2 === 0;
        this._frameWidgets(nowMs);
        if (this.ntOn) {
            // One Piece Luffy (Night Tree): the storm's own clocks (shared/ntdash.js): tS runs at the storm's strength, tG counts
            // the gusts (one every 11 s calm, every 4 s in Sport Plus). The shader's motions are t * a + tS * b, so as the storm
            // eases in or out between the modes nothing races (1.9.78 had t * (a + b * storm): with t hundreds of seconds, a
            // change of storm swept everything along at speed; the owner, Dec 15 2026: "the wind inbetween switches is too fast")
            const dtc = this.ntClkT === undefined ? 0 : t - this.ntClkT, st = this.ntStorm || 0;
            this.ntClkT = t;
            if (dtc > 0 && dtc < 2) { this.ntTS = (this.ntTS || 0) + st * dtc; this.ntTG = (this.ntTG || 0) + dtc / (11 - 7 * st); }
        }
        if (this.ntSwayOn) this._guard('night tree sway', () => this._ntSway(t));
        this.widgets.forEach((x) => {
            if (!CLOCK_TYPES[x.w.type] || !x.c || !x.ref) return;
            // cluster-render hasn't taken what went before (it is behind drawing): this tick's clock isn't sent, so
            // the readouts' changes waiting behind it go first; the clock catches up on the next ticks
            const cl = this.clients[x.ci];
            if (held.has(x.ci) || (cl && cl.backlog && cl.backlog() > CLOCK_BACKLOG)) { if (!held.has(x.ci)) { held.add(x.ci); cg.held = (cg.held || 0) + 1; } return; }
            const slow = slowOn && this._slowType(x.w.type);
            if (slow && !slowDue) return;
            const key = slow ? x.ci + ':slow' : x.ci, v = this.marioClk && this.marioClk.get(key);
            if (BS_TYPES[x.w.type] && (this.bsFs.get(x.w.id) || '').indexOf('u_clock') < 0) return;      // a Beerus level without the clock
            if (BS_TYPES[x.w.type] && this.bsClk && this.bsClk.has(x.ci)) return;                         // the service runs its clock
            // BMW's clusters: their clock only blinks the rev bar past the red (ID7's nothing), and each tick had the whole picture drawn
            // again, 20 to 30 times a second (the owner, Dec 29 2026, "look at the animation its laggy": the stripes over it moved 5 times)
            if (REVEAL_TYPES[x.w.type] && !this._bmwBlink(x.w.type)) { if (x.w.type === 'm7sky' && !this._opening()) this._mhTick(x); return; }
            if (v) { if (!sent.has(key)) { sent.add(key); x.c.setValue(v, [t]); } } else x.c.uniform(x.ref, 'u_clock', [t]);
            if (x.w.type === 'ntsky' || x.w.type === 'nthud') this._ntTick(x);
            if (SWEEP_SKY[x.w.type]) this._g5Tick(x);
            if (WL_TYPES[x.w.type]) this._wlTick(x);
            if (x.w.type === 'm7sky') this._mhTick(x);
            if (HUD_SWEEP[x.w.type]) this._g5Hud(x, false);
        });
        if (this.fx && lvl < 2) this.fx.frame();          // the weather in the same frame as the theme (cluster_fx.js frame)
    }

    /** ID8 or ID8 Track with the revs at the red or just short of it (and half a second after): its blink needs the clock. */
    _bmwBlink(type) {
        if (type === 'm7sky') return false;
        const rpm = this._raw('rpm'), now = Date.now();
        if (isNum(rpm) && rpm >= (this.redDrawn || 6000) - 400) this.blinkAt = now;
        return now - (this.blinkAt || 0) < 500;
    }

    /** The ghosts move in their shader (u_time); only the panic switch is sent, and only when it changes. */
    _marioMotion(x) {
        const p = this._marioPanic() ? 1 : 0;
        if (x.panic === p) return;
        x.panic = p;
        x.c.uniform(x.ref, 'u_ctl', [p, x.w.seed || 0, x.w.size, x.w.wobble ? 1 : 0], { type: 'vec4' });
    }

    /** The level (0 = full) Beerus Space's layer type runs at on this car (bsdash.js shaderAt), remembered in
     *  <data>/bs_levels.json for the full shaders it was found with (a new version of them starts again at 0). */
    _bsLevel(type) {
        if (!this.bsLevels) {
            const sig = String(BS.bssky.length) + '.' + BS.bsaura.length + '.' + BS.bsplanet.length;
            this.bsLevelFile = path.join(this.ctx.dataDir || '.', 'bs_levels.json');
            let saved = null;
            try { saved = JSON.parse(fs.readFileSync(this.bsLevelFile, 'utf8')); } catch (e) { /* none yet */ }
            this.bsLevels = saved && saved.sig === sig && saved.levels ? saved.levels : {};
            this.bsWhy = saved && saved.sig === sig && saved.why ? saved.why : {};
            this.bsSig = sig;
        }
        return this.bsLevels[type] || 0;
    }

    /** A Beerus Space layer refused (the car: "effect did not compile"): its type steps down a level and the layout is built
     *  again; the car's reason (and its compiler's line) goes on the status line. True when it was one. */
    /** Game Boi Charizard's console: true once the car refused the warped one (gbcdash), so the theme shows Game Boi's plain
     *  console with the heat on a layer over it instead. Kept in <data>/gbc_safe.json until gbcdash's shader changes. */
    _gbcSafe() {
        if (this.gbcSafeV === undefined) {
            this.gbcSafeFile = path.join(this.ctx.dataDir || '.', 'gbc_safe.json');
            this.gbcSig = String(GBC.gbcdash.length) + ':' + GBC.gbcdash.split('').reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) | 0, 7);
            let j = null;
            try { j = JSON.parse(fs.readFileSync(this.gbcSafeFile, 'utf8')); } catch (e) { /* none yet */ }
            this.gbcSafeV = !!(j && j.sig === this.gbcSig && j.safe);
        }
        return this.gbcSafeV;
    }
    /** A refusal of the warped console: switch to the plain one (once), say why, and build again. */
    _gbcRefused(id, op, reason, ci) {
        if (op === 'drop' || op === 'uniform' || op === 'bind' || op === 'link' || this._gbcSafe()) return false;
        let hit = false;
        this.widgets.forEach((y) => {
            if (y.w.type !== 'gbcdash') return;
            const st = this.layerStates.get(y.ci + ':' + y.ref);
            if (y.w.id === id || (!id && /compile/i.test(String(reason)) && y.ci === ci && !(st && st.state === 'shown'))) hit = true;
        });
        if (!hit) return false;
        this.gbcSafeV = true;
        try { fs.writeFileSync(this.gbcSafeFile, JSON.stringify({ sig: this.gbcSig, safe: true, why: op + ': ' + reason })); } catch (e) { /* read-only */ }
        this.log.warn('Game Boi Charizard: the warped console was refused (' + reason + '); using the plain console with the heat over it');
        if (!this.bsRebuildT) this.bsRebuildT = setTimeout(() => { this.bsRebuildT = null; this._rebuild(); }, 400);
        return true;
    }

    _bsRefused(id, op, reason, line, ci) {
        if (op === 'drop' || op === 'uniform' || op === 'bind' || op === 'link') return false;
        const x = id && this.widgets.get(id);
        let types = x && BS_TYPES[x.w.type] ? [x.w.type] : [];
        // the service's refusal may not name the layer (Dec 3 2026: "refused layer: effect did not compile" with no widget):
        // then every Beerus layer on that connection not drawn yet is taken as refused
        if (!x && /compile/i.test(String(reason))) {
            this.widgets.forEach((y) => {
                const st = this.layerStates.get(y.ci + ':' + y.ref);
                if (BS_TYPES[y.w.type] && y.ci === ci && !(st && st.state === 'shown') && types.indexOf(y.w.type) < 0) types.push(y.w.type);
            });
        }
        if (!types.length) return false;
        types.forEach((type) => this._bsStepDown(type, op, reason, line));
        return true;
    }

    _bsStepDown(type, op, reason, line) {
        const lvl = this._bsLevel(type);
        if (this.bsStepped && this.bsStepped[type] === this.buildSeq) return;      // once per type per build
        this.bsStepped = this.bsStepped || {};
        this.bsStepped[type] = this.buildSeq;
        this.bsWhy[type] = 'L' + lvl + ' ' + op + ': ' + reason + (line ? ' (' + String(line).slice(0, 140) + ')' : '');
        if (lvl < BS.MAX_LEVEL[type]) this.bsLevels[type] = lvl + 1;
        try { fs.writeFileSync(this.bsLevelFile, JSON.stringify({ sig: this.bsSig, levels: this.bsLevels, why: this.bsWhy })); } catch (e) { /* read-only */ }
        this.log.warn('Beerus Space ' + type + ' refused at level ' + lvl + (lvl < BS.MAX_LEVEL[type] ? ', trying level ' + (lvl + 1) : '') + ': ' + reason + (line ? ' [' + line + ']' : ''));
        if (lvl < BS.MAX_LEVEL[type] && !this.bsRebuildT) this.bsRebuildT = setTimeout(() => { this.bsRebuildT = null; this._rebuild(); }, 400);
    }

    /** What the Beerus Space layers run at here, for the status line: "Beerus sky L0 fire L0 planets L1 (planets: L0 layer: ...)" */
    _bsNote() {
        if (!this.widgets || ![...this.widgets.values()].some((x) => BS_TYPES[x.w.type]) && !(this.bsLevels && Object.keys(this.bsLevels).length)) return '';
        this._bsLevel('bssky');
        const n = (t) => 'L' + (this.bsLevels[t] || 0);
        const why = Object.keys(this.bsWhy || {}).map((t) => t.replace('bs', '') + ' ' + this.bsWhy[t]).join('; ');
        const clock = this.bsClk && this.bsClk.size ? ', clock on the cluster' : this.bsSvcClock === false ? ', clock from the head unit' : '';
        return ', Beerus sky ' + n('bssky') + ' fire ' + n('bsaura') + ' planets ' + n('bsplanet') + clock + (why ? ' (' + why + ')' : '');
    }

    /** A Beerus Space picture or mask (hud/art/<name>.json, R8 or RGBA, tools/bake_bs_art.py) as an asset, kept per connection
     *  and art across rebuilds (the client re-sends it after a reconnect). Null if missing or refused. */
    _bsAsset(x, name) {
        if (!this.bsTex) this.bsTex = new Map();
        const key = x.ci + ':' + name;
        if (this.bsTex.has(key)) return this.bsTex.get(key);
        // (ID8's and Track's picture: this kind of car's)
        const own = WL_TYPES[x.w.type] && WL_TYPES[x.w.type].KINDS, a = BS.art(hudData, own ? own[x.kind].art : name);
        if (!a) { this.log.warn('widget "' + x.w.id + '": art "' + name + '" missing'); return null; }
        const ref = x.c.asset({ target: this.target, format: a.fmt, w: a.w, h: a.h, sampling: 'bilinear' });
        if (!ref) { this.log.warn('widget "' + x.w.id + '": asset "' + name + '" refused'); return null; }
        x.c.pixels(ref, null, a.buf);
        this.bsTex.set(key, ref);
        return ref;
    }

    _gEnvAsset(x) {
        if (!this.gEnvTex) this.gEnvTex = new Map();
        const key = x.ci + ':' + x.w.id;
        if (this.gEnvTex.has(key)) return this.gEnvTex.get(key);
        const ref = x.c.asset({ target: this.target, format: 'r8', w: G_ENV_TEX, h: 1 });
        if (!ref) { this.log.warn('widget "' + x.w.id + '": envelope asset refused; the G-meter draws without it'); return null; }
        x.c.pixels(ref, null, Buffer.alloc(G_ENV_TEX, 0));
        this.gEnvTex.set(key, ref);
        return ref;
    }

    /** The glyph codes of a text in an atlas widget's cells, aligned; -1 is an empty cell. */
    _atlasCodes(x, s) {
        const a = x.atlas, n = x.cells, text = String(s).slice(0, n);
        const pad = n - text.length, w = x.w;
        const lead = w.align === 'right' ? pad : w.align === 'center' ? Math.floor(pad / 2) : 0;
        const codes = [];
        for (let i = 0; i < 32; i++) {
            const j = i - lead;
            const ch = j >= 0 && j < text.length ? text[j] : null;
            const k = ch === null ? -1 : a.chars.indexOf(ch);
            codes.push(i < n && ch !== null ? (k < 0 ? a.chars.indexOf(' ') : k) : -1);
        }
        return codes;
    }

    _guard(what, fn) {
        try { fn(); } catch (e) { this.log.error('hud ' + what + ': ' + (e && e.stack || e)); }
    }

    /* ---------------- status line (the center screen's first row) ---------------- */

    /** fn(text) whenever the status line changes. */
    onStatus(fn) { this.statusListeners.push(fn); if (this.lastStatus) fn(this.lastStatus); }

    /** The layout name to show now: per drive mode when that's on and known, else the plain setting. */
    _layoutName() {
        if (this.screen && this.screen.yielded) return 'off';
        if (this.claimBy) return 'off';
        if (this.mergedYield) return 'off';             // the all-in-one app draws this target (config.yieldToMerged)
        if (this.vstate.hold()) return 'off';           // the switch-off guard (_vehKeep keeps what is up at 8)
        return this._chosenName();
    }
    /** The layout the driver picked for now, before anything that makes us step aside. */
    _chosenName() {
        if (this._testing()) return 'screentest';
        if (this.target === 'panel' && this.waitPick) { this.guardHit = null; return 'off'; }
        if (this.target === 'panel' && this.guardRest) { this.guardHit = this.guardRest; return 'off'; }
        let n = this._pickedName();
        // BMW's own dash in a colour: BMW's dials redrawn in that colour (layout oemcolor), as G's Dash's Colors theme does
        if (n === 'off' && this.target === 'panel' && this._oemRgb() && this.layouts.has('oemcolor')) n = 'oemcolor';
        if (n && n !== 'off' && this.guardBlocked[n]) { this.guardHit = n; return 'off'; }
        this.guardHit = null;
        return n;
    }
    /** The layout the settings pick for now; a HUD layout with a Sport twin (SPORT_TWIN) swaps by itself: the Sport one
     *  while the car is in Sport, the plain one otherwise, whichever of the two is picked for the mode. */
    _pickedName() {
        const n = this._settingName();
        if (this.target !== 'hud' || !this.driveMode) return n;
        if (this.driveMode === 'sport') return SPORT_TWIN[n] || n;
        const back = Object.keys(SPORT_TWIN).filter((k) => SPORT_TWIN[k] === n)[0];      // out of Sport: the plain one
        return back || n;
    }
    _settingName() {
        if (this.config.merged && this.target === 'hud' && this.setting('on') === false) return 'off';   // "HUD from this app" off
        if (this._wzHide()) return 'off';                                                // Waze's map on the HUD, ours hidden
        if (this.follow && this.setting('follow') === true) {                             // "HUD matches the cluster"
            const m = FOLLOW[this.follow()];
            if (m !== undefined) return m;
        }
        if (this.setting('byMode') === true && this.drivePhev) {
            const v = this.setting(PHEV_KEY[this.drivePhev]);
            if (v && v !== 'same') return v;
        }
        if (this.setting('byMode') === true && this.driveMode && MODE_KEY[this.driveMode]) {
            const v = this.setting(MODE_KEY[this.driveMode]);
            if (v) return v;
        }
        return this.setting('hudLayout');
    }

    /**
     * Another kit app (Redline) holding the HUD: step aside while its claim is fresh, come back when it lets go.
     * Every second; also tells the other apps whether we are on (HudClaim.standing).
     */
    _hudClaim() {
        const others = HudClaim.others(CLAIM_ID);
        const by = others.length ? others[0] : null;
        if (by !== this.claimBy) {
            this.claimBy = by;
            this.log.info(by ? 'HUD claim: ' + by + ' has the HUD, stepping aside' : 'HUD claim: the HUD is free again');
            this._rebuild();
        }
        const want = this._chosenName();
        HudClaim.standing(CLAIM_ID, !!(want && want !== 'off'));
    }

    /**
     * Every second, with config.merged or config.yieldToMerged: the all-in-one app writes whether it draws this target
     * (MERGED_DIR/allinone-<target>.json); Custom Clusters / Custom HUDs read it and step aside while it does.
     */
    _mergedBeat() {
        const file = path.join(MERGED_DIR, 'allinone-' + this.target + '.json');
        if (this.config.merged) {
            const n = this._pickedName(), on = !!(n && n !== 'off');
            if (on || this.mergedSaid) {
                this.mergedSaid = on;
                try { fs.mkdirSync(MERGED_DIR); } catch (e) { /* there */ }
                try { fs.writeFileSync(file, JSON.stringify({ on, at: Date.now() })); } catch (e) { /* no /dev/shm: nothing to tell */ }
            }
            return;
        }
        let yieldNow = false;
        try {
            const b = JSON.parse(fs.readFileSync(file, 'utf8')), now = Date.now();
            yieldNow = b.on === true && now - b.at < MERGED_FRESH_MS && now >= b.at - 1000;
        } catch (e) { /* no all-in-one app */ }
        if (yieldNow !== !!this.mergedYield) {
            this.mergedYield = yieldNow;
            this.log.info(yieldNow ? 'the all-in-one app draws the ' + this.label + ': stepping aside' : 'the all-in-one app let go: drawing again');
            this._rebuild();
        }
    }

    /**
     * The switch-off guard (vehicle_state.js) at a rebuild: true = keep the layers that are up and make none (the car's
     * drive readiness starting, 8, or a state we don't know); the rebuild waits for the state to clear. Otherwise the
     * rebuild goes on, and draws nothing while the state holds new layers back (_layoutName 'off').
     */
    _vehKeep() {
        if (this.vstate.hold() && !this.vstate.drop() && this.widgets.size) {
            if (!this.vehPending) this.log.info('vehicle state ' + this.vstate.text() + ': the layers that are up stay, no new ones until the car is on');
            this.vehPending = true;
            return true;
        }
        this.vehHeld = this.vstate.hold();
        if (this.vehHeld) this._guardLive(null);       // switching off: not a crash
        if (!this.vehHeld) this.vehPending = false;
        return false;
    }
    /** The themes' clock from 0 again (and the Luffy storm's own clocks, which run on it). */
    _clockRestart(why) {
        this.marioT0 = Date.now(); this.marioTs = undefined; this.ntClkT = undefined; this.ntTS = 0; this.ntTG = 0;
        this.log.info('theme clock: from 0 again (' + why + ')');
    }
    /** The vehicle state changed: drop at switch-off, build again once it is back to normal. */
    _vehicleState() {
        if (this.ghost && (this.vstate.drop() || this.vstate.hold())) { this._revealEnd('the car switches off'); if (this.mst) this.mst.off(); }
        if (this.vstate.drop() && this.onCarOff) this.onCarOff();          // main.js: a switched-off code counts from here
        if (this.vstate.drop() && this.marioT0) this._clockRestart('the car switched off');
        if (this.vstate.drop() && this.guardRest) { this.log.info('theme guard: the car switched off; ' + this.guardRest + ' (lighter) at the next drive'); this.guardRest = null; }
        if (this.vstate.drop()) this._rebuild();
        else if (!this.vstate.hold() && (this.vehHeld || this.vehPending)) { if (this.vehHeld) this.fxWelcome = true; this._rebuild(); }
        else this._status();
    }

    _layoutLabel(name) {
        const lay = this.ctx.settings.item('hudLayout');
        const o = lay && (lay.options || []).find((x) => x[0] === name);
        return o ? o[1] : name;
    }

    /** The first widget on that layer, for the logs; a sheet is named by its first member plus how many more it holds. */
    _widgetOf(ci, ref) {
        let id = null, n = 0;
        this.widgets.forEach((x) => { if (x.ci === ci && x.ref === ref) { if (!id) id = x.w.id; n++; } });
        return n > 1 ? id + ' +' + (n - 1) : id;
    }

    /** Every layer of the layout now (effects, sheets and own image layers), each once: { c, ci, ref, key }. */
    /** Whether a layer is one of the current build's (a widget's or a sheet's), by connection and ref. */
    _ownsLayer(ci, ref) {
        let yes = false;
        this.widgets.forEach((x) => { if (x.ci === ci && x.ref === ref) yes = true; });
        return yes;
    }
    _layerRefs() {
        const refs = [], seen = {};
        this.widgets.forEach((x) => {
            const key = x.ci + ':' + x.ref;
            if (!seen[key]) { seen[key] = true; refs.push({ c: x.c, ci: x.ci, ref: x.ref, key }); }
        });
        return refs;
    }

    /** How many connections the layout now uses. */
    _connCount() {
        const seen = {};
        this.widgets.forEach((x) => { seen[x.ci] = true; });
        return Object.keys(seen).length;
    }

    /** The connection a widget asks for ("conn", 0..3; 0 the app's own). */
    _connOf(w) {
        const n = isNum(w.conn) ? Math.floor(w.conn) : 0;
        return Math.max(0, Math.min(MAX_CONN - 1, n));
    }

    /** Layers per connection in a plan: [n on connection 1, n on 2, ...]. */
    _connCounts(plan) {
        const counts = [];
        plan.forEach((e) => { counts[e.conn] = (counts[e.conn] || 0) + 1; });
        for (let i = 0; i < counts.length; i++) counts[i] = counts[i] || 0;
        return counts;
    }

    _layerCount(n) { return n === 1 ? '1 layer' : n + ' layers'; }

    _statusSoon() {
        if (this._statusT) return;
        this._statusT = setTimeout(() => { this._statusT = null; this._guard('status', () => this._status()); }, 500);
    }

    /** ", 3 of 5 layers drawn (2 waiting: <reason>)" while some layers aren't shown; "" when all are. Counts layers, not widgets. */
    _drawnNote() {
        const ts = this.targetState;
        if (ts && (ts.state === 'waiting' || ts.state === 'parked') && ts.holder) {
            return ts.holder === 'foreign' ? ', waiting: another app has this display' : ', waiting: BMW is using this display';
        }
        const refused = (this.refused ? ', refused ' + this.refused : '') + this._bsNote();
        const refs = this._layerRefs();
        if (!refs.length) return refused;
        let shown = 0, why = null, whyN = 0;
        refs.forEach((r) => {
            const st = this.layerStates.get(r.key);
            if (st && st.state === 'shown') shown++;
            else if (st) { whyN++; if (!why) why = st.state + (st.reason ? ': ' + st.reason : ''); }
        });
        if (shown === refs.length || (!why && !shown)) return refused;
        return ', ' + shown + ' of ' + this._layerCount(refs.length) + ' drawn' + (why ? ' (' + whyN + ' ' + why + ')' : '') + refused;
    }

    statusText() {
        if (!this.client.ready) {
            let there = false;
            try { there = fs.existsSync(this.socketPath); } catch (e) { /* treat as missing */ }
            return there ? this.label + ': connecting to cluster-render' : this.label + ' off: cluster-render is not installed or not running';
        }
        if (this.problem) return this.label + ': ' + this.problem;
        if (this.noTarget) return this.label + ' off: ' + this.noTarget;
        const byMode = this.setting('byMode') === true;
        const mode = byMode ? (this.driveRaw ? ' (drive mode not recognised: the car sends ' + this.driveRaw + ')'
            : this.driveMode ? ' (' + MODE_NAME[this.driveMode] + ')' : ' (drive mode not seen yet)') : '';
        const what = this.target === 'panel' ? 'cluster' : 'HUD';
        if (this.activeName === 'off' && this.vehHeld) return this.label + ' paused: the car is off or switching on / off (vehicle state ' + this.vstate.text() + '); it comes back when the car is on';
        if (this.activeName === 'off' && this.claimBy) return this.label + ' off: ' + this.claimBy.charAt(0).toUpperCase() + this.claimBy.slice(1) + ' has the HUD; it comes back when that app lets go';
        if (this.activeName === 'off' && this.screen.yielded) return this.label + ' off: ' + this.screen.otherName + ' has the screen, pick one here to take it back';
        if (this.activeName === 'off' && this.waitPick) return this.label + ' off: BMW\'s own cluster shows until you start the themes (the welcome on this screen)';
        if (this.activeName === 'off' && this.guardRest) return this.label + ' off: the cluster restarted while ' + this._layoutLabel(this.guardRest) + " showed, so BMW's own cluster shows for the rest of this drive; it comes back lighter next drive, or pick a theme to try now";
        if (this.activeName === 'off' && this.guardHit) return this.label + ' off: ' + this._layoutLabel(this.guardHit) + " made the cluster restart, so BMW's own " + what + ' shows; pick it again to try it again';
        if (this.activeName === 'off') return this.label + ' off' + mode + ": BMW's own " + what + ' shows' + (this.oem && this.oem.info() ? '; ' + this.oem.info() : '') + (this.tint && this.tint.info() ? '; ' + this.tint.info() : '') + (this.menu && this.menu.info() ? '; ' + this.menu.info() : '') + (this.mrev && this.mrev.info() ? '; ' + this.mrev.info() : '');
        const fxNote = this.fx && this.fx.info() ? '; ' + this.fx.info() : '';
        const name = this._layoutLabel(this.activeName);
        const d = this.car.data();
        const demo = d.demoShow ? ', playing the demo' : d.demo ? ', demo data' : '';
        const drawn = this._drawnNote();
        const conns = this._connCount();
        const layers = ', ' + this._layerCount(this._layerRefs().length) + (conns > 1 ? ' on ' + conns + ' connections' : '')
            + (this.pixelBytes ? ', ' + mib(this.pixelBytes) + ' of 16 MiB pixels' : '');
        const pop = this.popupWatch && this._msgMode() === 'auto' ? (this.client.cuts ? ', ' + this.popupWatch.info() : ', pop-up windows need cluster-render 0.8.19 or newer') : '';
        const link = this.relay && this.activeName === 'sc' ? ', ' + this.relay.info() : '';
        const lvl = this._level(this.activeName);
        const lvlNote = !lvl ? '' : this._cautious(this.activeName) && !this.levels[this.activeName] ? ' (light: new on this car, full after ' + PROVE_MS / 60000 + ' minutes)'
            : ' (' + LEVEL_NAME[lvl] + ': the cluster restarted on a fuller level)';
        if (this.layoutTheme) return this.label + ' on' + mode + ': ' + name + ' theme' + lvlNote + layers + demo + drawn + pop + link + fxNote;
        const theme = THEMES[this.themeName] ? THEMES[this.themeName].name : this.themeName;
        const auto = this.setting('hudTheme') === 'auto' ? ' (Auto)' : '';
        if (this.activeName === 'screentest') return this.label + ' on: the screen test grid, off by itself after ' + Math.round(SCREEN_TEST_MS / 60000) + ' minutes' + drawn;
        return this.label + ' on' + mode + ': ' + name + ' layout, ' + theme + ' theme' + auto + layers + demo + drawn;
    }

    /**
     * What this car offers (the owner, Dec 9 2026: other ID7 models): the screens cluster-render says it can draw on (its
     * hello's targets, names and sizes when it gives them), once per change in the log and in <data>/car_screens.json, so
     * any customer's log tells which car and screens it ran on. A car whose cluster-render has no target for this app
     * (no digital cluster: Live Cockpit Plus' dials; no head-up display) gets a plain reason on the status line instead
     * of a theme that never shows.
     */
    _carScreens(c) {
        const t = c.targets;
        if (!t) return;
        // a comma-separated list of names ("hud,map,panel", the protocol's), else a list or { name: size }
        const names = typeof t === 'string' ? t.split(',').map((x) => x.trim()).filter(Boolean)
            : Array.isArray(t) ? t.map((x) => (x && (x.name || x.target)) || String(x)) : Object.keys(t);
        const size = (n) => {
            if (typeof t === 'string') return '';
            const v = Array.isArray(t) ? t.find((x) => x && (x.name || x.target) === n) : t[n];
            const wh = Array.isArray(v) ? v : v && (v.size || (v.w && [v.w, v.h]) || (v.width && [v.width, v.height]));
            return Array.isArray(wh) && wh.length >= 2 ? ' ' + wh[0] + 'x' + wh[1] : '';
        };
        const line = names.map((n) => n + size(n)).join(', ') || 'none';
        if (line !== this.carScreensLine) {
            this.carScreensLine = line;
            this.log.info('car screens (cluster-render): ' + line);
            try { fs.writeFileSync(path.join(this.ctx.dataDir || '.', 'car_screens_' + this.target + '.json'), JSON.stringify({ targets: t, at: Date.now() })); } catch (e) { /* read-only */ }
        }
        // logged only: on the owner's own X3 (which has the digital cluster) cluster-render's list didn't name "panel" the
        // way the bench does, and 1.9.10 switched his cluster off as if the car had none (Dec 9 2026). Nothing is turned
        // off from this list; a car without the screen shows that by its target never coming up.
        const want = this.target === 'panel' ? 'panel' : 'hud';
        if (names.length && names.indexOf(want) < 0) this.log.info('car screens: "' + want + '" not in cluster-render\'s list (' + line + '); drawing anyway');
        if (this.noTarget) { this.noTarget = null; this._status(); }
    }

    _status() {
        // the Waze map's state rides along while that setting is on (and redraws the page's Map tab when it changes)
        const s = this.statusText() + (this.waze && this._mapWanted() ? '; Waze: ' + this.waze.info().text : '');
        const d = this.modeDiagLines().join('\n');
        if (s === this.lastStatus && d === this.lastDiag) return;
        this.lastStatus = s; this.lastDiag = d;
        this.statusListeners.forEach((fn) => { try { fn(s); } catch (e) { this.log.warn('status listener: ' + e); } });
    }

    /**
     * Issue #8: M cars keep FES's drive mode on Comfort whatever their M Setup says, so the real mode is somewhere
     * else. While "Change with the drive mode" is on, the Settings tab shows the raw contents of the candidates
     * (FES HMI switch, MDrive's engine mode, FES engine display, FES sport display 2) for a driver to photograph in each
     * mode. Fields that change all the time while driving (boost, power, torque) are left out. Never throws.
     */
    /** A drive mode from the car (FES, or M Drive on M cars): the layout for it, or the status line. */
    /** A Game Boi Batman swoop layer in the layout showing now (the swoop into Sport needs one to show). */
    _gbSwarmLive() {
        let on = false;
        this.widgets.forEach((x) => { if (x && x.w && x.w.type === 'gbswarm') on = true; });
        return on;
    }
    /** One Piece Luffy (Night Tree) in the layout showing now: its cluster sky or its HUD lantern. */
    _ntLive() {
        let on = false;
        this.widgets.forEach((x) => { if (x && x.w && (x.w.type === 'ntsky' || x.w.type === 'nthud')) on = true; });
        return on;
    }
    /** One Piece Gear 5 (shared/g5dash.js): Sport Plus shows its Gear 5 picture, every other mode the sunset at Enies Lobby. */
    _g5Plus() { return this.driveMode === 'sport' && this.driveVariant === 'plus'; }
    _sweepName() { let n = SWEEP_SKY.g5sky; if (this.widgets) this.widgets.forEach((x) => { if (x && x.w && (SWEEP_SKY[x.w.type] || HUD_SWEEP[x.w.type])) n = SWEEP_SKY[x.w.type] || HUD_SWEEP[x.w.type]; }); return n; }
    _g5Live() { let yes = false; if (this.widgets) this.widgets.forEach((x) => { if (x && x.w && (SWEEP_SKY[x.w.type] || HUD_SWEEP[x.w.type])) yes = true; }); return yes; }
    /** The sweep's front (panel x) while the clouds of Gear 5 cross, else null (and the picture it brought is the one shown). */
    /** The animations waiting for BMW's pop-up (the bats' swoop, the leaves, the sweeps): started once the cluster has been
     *  ours ms with no pop-up in between (the 'target' handler cancels it on any other state). */
    _popSettle(ms) {
        if (this.popT) clearTimeout(this.popT);
        this.popT = setTimeout(() => this._guard('pop-up settle', () => {
            this.popT = null;
            if (this.targetState && this.targetState.state !== 'shown') return;
            if (this.swoopGo) { if (this.swoopT) clearTimeout(this.swoopT); this.swoopT = null; this.swoopGo(); }
            if (this.ntGustWait) this.ntGustWait();
            if (this.g5Wait) this.g5Wait();
        }), ms);
    }
    _g5Front() {
        if (!this.g5WipeAt) return null;
        const pr = (Date.now() - this.g5WipeAt) / 1000 / G5.WIPE_S;
        if (pr < 0) return -10000;
        if (pr >= 1) { this.g5Scene = this.g5WipeTo; this.g5WipeAt = null; return null; }
        // the HUD: across its sun's layer (g5Box: its x and w), the band coming in from beyond its left edge to beyond its right
        if (this.target === 'hud' && this.g5Box) return Math.round(this.g5Box[0] - G5.HUD_BAND + pr * (this.g5Box[1] + 2 * G5.HUD_BAND));
        return Math.round(-300 + pr * 2520);
    }
    /** Which picture is under a widget's middle now: 0 Comfort's, 1 Sport Plus's ("showWhen": "g5c" / "g5s"). */
    _g5Side(w) {
        const f = this._g5Front();
        if (this.g5Scene === undefined) this.g5Scene = this._g5Plus() ? 1 : 0;
        if (f === null) return this.g5Scene;
        // the band of clouds is about 150 px either side of the front (+ its 55 px roll): a number goes under as its leading
        // edge reaches it and comes back once its trailing edge has passed, so none floats over the clouds (-1: under them)
        const band = this.target === 'hud' ? G5.HUD_BAND : G5_BAND;
        if (w.x > f + band) return 1 - this.g5WipeTo;
        if (w.x + w.w < f - band) return this.g5WipeTo;
        return -1;
    }
    /** Into or out of Sport Plus: the clouds of Gear 5 (or the sunset's fire) sweep across from Luffy, once the cluster is
     *  back from BMW's drive-mode pop-up (at most SWOOP_WAIT_MS); the other picture and its numbers come in behind them. */
    _g5Wipe(to) {
        if (this.g5WipeAt) { this.g5Scene = this.g5WipeTo; this.g5WipeAt = null; }
        if (this.g5T) clearTimeout(this.g5T);
        this.g5T = null;
        const go = () => {
            this.g5Wait = null;
            if (this.g5T) clearTimeout(this.g5T);
            this.g5T = null;
            this.g5WipeTo = to; this.g5WipeAt = Date.now();
            const aot = this._sweepName() === SWEEP_SKY.aotsky;
            this.log.info(this._sweepName() + ': ' + (aot ? (to ? 'the titan shift: steam and lightning sweep in' : 'Levi\'s cut sweeps back') : (to ? 'the clouds of Gear 5 sweep in' : 'the sunset sweeps back')));
        };
        const hidden = this.targetState && this.targetState.state !== 'shown';
        this.g5Wait = go;
        this.log.info(this._sweepName() + ': the sweep waits ' + (hidden ? 'for the ' + (this.target === 'hud' ? 'HUD' : 'cluster') + ' back from BMW\'s pop-up' : 'a moment for BMW\'s pop-up'));
        this.g5T = setTimeout(() => this._guard('gear 5 sweep', go), SWOOP_WAIT_MS);
        if (!hidden) this._popSettle(POPUP_GRACE_MS);
    }
    /** On the theme clock: the picture shown and the sweep (u_g5); the numbers on either side of it follow ("g5c" / "g5s"). */
    _g5Tick(x, force) {
        const f = this._g5Front();
        if (this.g5Scene === undefined) this.g5Scene = this._g5Plus() ? 1 : 0;
        const u = [this.g5Scene, f === null ? -10000 : f, this.g5WipeTo || 0, 0], k = u.join('|');
        if (!force && k === x.g5) return;
        const was = x.g5;
        x.g5 = k;
        x.c.uniform(x.ref, 'u_g5', u, { type: 'vec4' });
        if (was && (f !== null || (was.split('|')[1] !== '-10000'))) this._g5Texts();
    }
    /** One Piece Gear 5's HUD layer: u_h (the picture shown, the revs 0..1 of the redline, Sport's heat, the sweep's front in
     *  the layer's px) and u_w (the picture the sweep brings); the numbers either side of the sweep follow (_g5Texts). */
    _g5Hud(x, force) {
        const f = this._g5Front();
        if (this.g5Scene === undefined) this.g5Scene = this._g5Plus() ? 1 : 0;
        const rpm = this._raw('rpm'), red = Math.max(this.setting('redline') || 7000, 3000);
        const revs = Math.round(Math.min(1, Math.max(0, (isNum(rpm) ? rpm : 0) / red)) * 200) / 200;
        const u = [this.g5Scene, revs, this.driveMode === 'sport' ? 1 : 0, f === null ? -10000 : f - x.w.x], k = u.join('|');
        const sweep = u[3] + '|' + (this.g5WipeTo || 0);
        if (force || k !== x.last) { x.last = k; x.c.uniform(x.ref, 'u_h', u, { type: 'vec4' }); }
        if (force || sweep !== x.g5) {
            const was = x.g5;
            x.g5 = sweep;
            x.c.uniform(x.ref, 'u_w', [this.g5WipeTo || 0, 0, 0, 0], { type: 'vec4' });
            if (was && !force) this._g5Texts();
        }
    }
    /** The numbers of either picture, shown or emptied as the sweep passes them. */
    _g5Texts() {
        const now = Date.now();
        this.widgets.forEach((x) => {
            const sw = x && x.w && x.w.showWhen;
            if (!(sw in SWEEP_SHOW) || !x.c || !x.ref) return;
            const on = this._shownNow(x.w);
            if (x.g5On === on) return;
            x.g5On = on;
            this._guard('widget ' + x.w.id, () => this._update(x, now, true));
        });
    }
    /**
     * Wasteland (shared/wldash.js): what it shows now, worked out at most every 100 ms: a plug-in hybrid or not, the engine
     * running, the electric motor's drive and charge, the battery (on another car the fuel), the look (0 Electric, 1 Hybrid,
     * 2 Sport), the rev scale's top and its red mark; `show`: the "showWhen": "wl:..." words that hold (car, rows, map; m0..m2 the look now, n0..n2 not it).
     */
    _wl() {
        const now = Date.now();
        if (this.wlNow && now - this.wlNow.at < 100 && now >= this.wlNow.at) return this.wlNow;
        const demo = !!this.car.data().demo, us = this.setting('units') === 'us', rpm = this._raw('rpm'), kmh = this._raw('speed'), fuel = this._raw('fuel');
        const sport = this.driveMode === 'sport', look = sport ? 2 : this.drivePhev === 'electric' || (!this.drivePhev && this.driveMode === 'eco') ? 0 : 1;
        const o = this.hybrid.now(rpm, kmh);
        o.soc = this._raw('hvSoc'); o.rangeKm = this.hybrid.rangeKm(us);
        if (demo) {
            // the demo drive is a plug-in hybrid: electric at town speeds, the engine above (and in Sport)
            const g = this._raw('gLong'), a = isNum(g) ? g : 0, v = isNum(kmh) ? kmh : 0;
            o.car = true; o.engine = look !== 0 && (sport || v > 75); o.rangeKm = 38;
            o.drive = a > 0.02 ? Math.min(1, 0.12 + a * 2.2) : v > 3 && a > -0.03 ? 0.12 : 0; o.charge = a < -0.03 ? Math.min(1, -a * 2.5) : 0;
            if (o.engine && a < 0.12) o.drive = 0;
            o.state = hybridState(o.engine, o.drive, o.charge, v, true);
        }
        o.look = look; o.top = REVEAL_SET[this.activeName] || (this.setting('redline') || 7000) > 7000 ? 8 : 7;       // (BMW's clusters: their scale's 8, whatever the redline)
        o.red = Math.round(this._redMarks(o.top * 1000)[0] * 1000) / 1000;
        o.level = o.car ? (isNum(o.soc) ? o.soc / 100 : 0) : isNum(fuel) ? fuel : 0;
        const oil = this._raw('oil');
        o.fuel = isNum(fuel) ? Math.min(1, Math.max(0, fuel)) : 0; o.oil = isNum(oil) ? Math.min(1, Math.max(0, (oil - 40) / 110)) : 0;
        const map = (this.mapWinCfg && this._mapGoal()) || this.mapExt > 0 || this.mapWinF > 0;
        o.show = { car: o.car, rows: !map, map: !!map, m0: look === 0, m1: look === 1, m2: look === 2, n0: look !== 0, n1: look !== 1, n2: look !== 2 };
        o.at = now;
        this.wlNow = o;
        return o;
    }
    /** Wasteland's layer, at every frame of its clock: each value eased to where it should be, sent only when it moved. */
    _wlTick(x, force) {
        const now = Date.now(), o = this._wl(), first = !x.wl || force;
        if (!first && now - x.wl.at < 8) return;
        const dt = first ? 0 : Math.min(0.25, Math.max(0, (now - x.wl.at) / 1000)), cl = (v) => Math.min(1, Math.max(0, v));
        // ID8 and ID8 Track: this kind of car's scales, in its units (also while the next cluster opens over them)
        const K = x.kind && WL_TYPES[x.w.type].KINDS[x.kind], top = K ? K.top : o.top;
        const us = (K ? this._carSet('units') : this.setting('units')) === 'us', kmh = this._raw('speed'), rpm = this._raw('rpm'), v = isNum(kmh) ? kmh : 0;
        const goal = { sp: scaleFrac(us ? v * 0.621371 : v, (K || WL_TYPES[x.w.type] || WL).SPEEDS[us ? 'us' : 'metric']), rv: cl((isNum(rpm) ? this._rpmNow(rpm) : 0) / (top * 1000)),
            en: o.engine ? 1 : 0, dr: o.drive, ch: o.charge, lv: o.level, car: o.car ? 1 : 0, look: o.look, oil: o.oil, fu: o.fuel };
        const T = { sp: 0.10, rv: 0.05, en: 0.16, dr: 0.18, ch: 0.18, lv: 0.6, car: 0.3, look: 0.35, oil: 1.0, fu: 1.0 }, e = first ? {} : x.wl;
        Object.keys(goal).forEach((k) => { const c = e[k]; e[k] = first || Math.abs(goal[k] - c) < 0.0015 ? goal[k] : c + (goal[k] - c) * (1 - Math.exp(-dt / T[k])); });
        e.road = first ? 0 : (e.road + v / 3.6 * dt * 0.11) % 1;
        e.at = now; x.wl = e;
        const n = (q) => Math.round(q * 1000) / 1000;
        [['u_nv', [n(e.sp), n(e.rv), n(e.oil), n(e.fu)]], ['u_hy', [n(e.en), n(e.dr), n(e.ch), n(e.lv)]], ['u_hz', [n(e.car), n(e.look), n(e.road), n(e.look)]], ['u_ha', [top, us ? 0 : 1, K ? (this._carSet('tempUnit') === 'f' ? 1 : 0) : top - 5, o.look]]].forEach((u) => {
            const k = u[1].join('|');
            if (!first && x['wl' + u[0]] === k) return;
            x['wl' + u[0]] = k;
            x.c.uniform(x.ref, u[0], u[1], { type: 'vec4' });
        });
    }
    /**
     * BMW M (ID7) (shared/m7dash.js): which of its texts show ("showWhen": "mh:..."): power (a plug-in hybrid with the engine off:
     * the right dial is BMW's power meter), revs (otherwise), car (a plug-in hybrid: the battery gauge), oil (not one: the oil
     * temperature in the battery's place), map / nomap (the Waze window open or shut).
     */
    _mhShow() {
        const o = this._wl(), power = !!o.car && !o.engine;
        const map = !!((this.mapWinCfg && this._mapGoal()) || this.mapExt > 0 || this.mapWinF > 0);
        // the gear letter makes way for the right-hand menu's page, which BMW puts in its place (nomenu)
        const menu = !!(this.menu && this.menu.active() && this.menu.page !== 'off');
        return { power, revs: !power, car: !!o.car, oil: !o.car, map, nomap: !map, menu, nomenu: !menu };
    }
    /** A needle along one of the M Hybrid scales at v (0..1): [ring x, y, end x, y], the end stop px short of the number (len: at most). */
    _mhNeedle(key, v, stop, len) {
        const T = MHG.needles[key], i = Math.min(1, Math.max(0, v)) * (T.length - 1), k = Math.min(Math.floor(i), T.length - 2), t = i - k;
        const g = [0, 1, 2, 3].map((j) => T[k][j] + (T[k + 1][j] - T[k][j]) * t);
        const dx = g[2] - g[0], dy = g[3] - g[1], L = Math.hypot(dx, dy) || 1, run = Math.max(8, len ? Math.min(len, L - stop) : L - stop);
        const r = (q) => Math.round(q * 10) / 10;
        return [r(g[0]), r(g[1]), r(g[0] + dx / L * run), r(g[1] + dy / L * run)];
    }
    /**
     * BMW colour on M Hybrid (the owner, Dec 25 2026: "i also want this to work with the colour wheel"): the same picks as on
     * BMW's own dash (oemTint, oemStyle, oemPreset, oemFadeA / B, and each drive mode's own setup): one colour, Hue's two from
     * each dial's 0 to its top, a preset's three; BMW's own white without one. As u_ta / u_tb / u_tc (u_ta.w the kind).
     */
    _mhTint() {
        const st = this._oemStyle(), one = this._oemRgb(), W1 = [1, 1, 1];
        let a = one || W1, b = W1, c = W1, kind = 0;
        if (st === 'hue' && hueRgb) { a = hueRgb(this._hueSetting('oemFadeA', 180)); b = hueRgb(this._hueSetting('oemFadeB', 285)); kind = 1; }
        else if (st === 'mfade' && OEM_PRESETS) { const P = OEM_PRESETS[this._oemPreset()] || OEM_PRESETS.mfade; a = P.t0; b = P.t1; c = P.t2; kind = 2; }
        const r = (v) => Math.round(v * 1000) / 1000;
        return [['u_ta', a.map(r).concat([kind])], ['u_tb', b.map(r).concat([0])], ['u_tc', c.map(r).concat([0])]];
    }
    /** M Hybrid's layer, at every frame of its clock: the needles eased to their values (the speed, the revs or the electric power, the fuel, the battery or the oil). */
    _mhTick(x, force) {
        const now = Date.now(), o = this._wl(), first = !x.mh || force;
        if (!first && now - x.mh.at < 8) return;
        const dt = first ? 0 : Math.min(0.25, Math.max(0, (now - x.mh.at) / 1000)), cl = (v) => Math.min(1, Math.max(0, v));
        const us = this.setting('units') === 'us', kmh = this._raw('speed'), rpm = isNum(this.rpmF) ? this.rpmF : this._raw('rpm'), fuel = this._raw('fuel'), oil = this._raw('oil');
        // BMW M (ID7, m7sky): the rev needle rests on OFF with the engine off, as BMW's (no power meter), and the speed
        // follows the photo's mph scale whatever the units (the big speed is in the units)
        const m7 = x.w.type === 'm7sky', power = !m7 && !!o.car && !o.engine, READY = MH_READY;
        // the power meter: CHARGE below READY, eDRIVE above it (BMW's own, on a plug-in hybrid with the engine off)
        const pv = o.charge > LITTLE_POWER ? READY * (1 - cl(o.charge)) : READY + (1 - READY) * cl(o.drive);
        const goal = { sp: cl((isNum(kmh) ? (us || m7 ? kmh * 0.621371 : kmh) : 0) / (us || m7 ? 200 : 300)), rv: power ? pv : cl((isNum(rpm) ? rpm : 0) / 8000),
            pw: power ? 1 : 0, dv: o.charge > LITTLE_POWER ? 0 : 1, fu: isNum(fuel) ? cl(fuel) : 0,
            bt: o.car ? (isNum(o.soc) ? cl(o.soc / 100) : 0) : isNum(oil) ? cl((oil - 50) / 100) : 0 };
        const T = { sp: 0.09, rv: 0.07, pw: 0.25, dv: 0.3, fu: 0.8, bt: 0.8 }, e = first ? {} : x.mh;
        Object.keys(goal).forEach((k) => { const c = e[k]; e[k] = first || Math.abs(goal[k] - c) < 0.0008 ? goal[k] : c + (goal[k] - c) * (1 - Math.exp(-dt / T[k])); });
        e.at = now; x.mh = e;
        const [red, orange] = this._redMarks(8000), n = (q) => Math.round(q * 1000) / 1000;
        [['u_ns', this._mhNeedle('speed', e.sp, 30)], ['u_nr', this._mhNeedle('rev', e.rv, 22)], ['u_nf', this._mhNeedle('fuel', e.fu, 24, 46)],
            ['u_nb', this._mhNeedle('batt', e.bt, 24, 46)], ['u_mh', [n(e.pw), n(e.dv), n(red), n(orange)]], ['u_mg', [o.car ? 1 : 0, us ? 0 : 1, this._mhShow().menu ? 1 : 0, 0]]].concat(this._mhTint()).forEach((u) => {
            const k = u[1].join('|');
            if (!first && x['mh' + u[0]] === k) return;
            x['mh' + u[0]] = k;
            x.c.uniform(x.ref, u[0], u[1], { type: 'vec4' });
        });
    }
    /** The storm a drive mode brings: Comfort 0, Sport 0.45, Sport Plus 1. */
    _ntGoalOf(m, variant) { return m === 'sport' ? (variant === 'plus' ? 1 : 0.45) : 0; }
    /** The storm eased toward its goal over about 2 s; the old goal is held while the leaves wait for BMW's pop-up and until
     *  they cover the panel (_ntGust). */
    _ntStormStep(cur, dt, force) {
        const now = Date.now(), mg = this._ntGoalOf(this.driveMode, this.driveVariant);
        const sg = this.ntGoalAt && now < this.ntGoalAt ? this.ntGoalHold : mg;
        if (cur === undefined || force) return sg;
        return Math.abs(sg - cur) < 0.005 ? sg : cur + (sg - cur) * (1 - Math.exp(-dt / 2.0));
    }
    /** The flurry of leaves on a change of mode: when the cluster is back from BMW's drive-mode pop-up (at most SWOOP_WAIT_MS). */
    _ntGust(from) {
        if (this.ntGustT) clearTimeout(this.ntGustT);
        if (!(this.ntGoalAt && Date.now() < this.ntGoalAt)) this.ntGoalHold = from;
        this.ntGoalAt = Infinity;
        const go = () => {
            this.ntGustWait = null;
            if (this.ntGustT) clearTimeout(this.ntGustT);
            this.ntGustT = null;
            this.ntGustAt = Date.now();
            this.ntGoalAt = this.ntGustAt + Math.round(NT.LEAF_S * 400);
            this.log.info('One Piece Luffy: the leaves blow across');
        };
        const hidden = this.targetState && this.targetState.state !== 'shown';
        this.ntGustWait = go;
        this.log.info('One Piece Luffy: the leaves wait ' + (hidden ? 'for the ' + (this.target === 'hud' ? 'HUD' : 'cluster') + ' back from BMW\'s pop-up' : 'a moment for BMW\'s pop-up'));
        this.ntGustT = setTimeout(() => this._guard('leaf gust', go), SWOOP_WAIT_MS);
        if (!hidden) this._popSettle(POPUP_GRACE_MS);
    }
    /** On the theme clock: the storm's clocks (u_ns) and the flurry's progress (u_nw; u_h.w on the HUD). */
    _ntTick(x) {
        const pr = this.ntGustAt ? (Date.now() - this.ntGustAt) / 1000 / NT.LEAF_S : -1, on = pr >= 0 && pr < 1;
        const g = on ? Math.round(pr * 400) / 400 : -1;
        if (x.w.type === 'nthud') { x.gust = g; this._ntHud(x, false); return; }
        x.c.uniform(x.ref, 'u_ns', [this.ntStorm || 0, this.ntSwayOn ? 1 : 0, Math.round((this.ntTS || 0) * 1000) / 1000, Math.round((this.ntTG || 0) * 10000) / 10000], { type: 'vec4' });
        if (g !== x.nw) { x.nw = g; x.c.uniform(x.ref, 'u_nw', [g, 0, 0, 0], { type: 'vec4' }); }
    }
    /** One Piece Luffy's HUD lantern layer: u_h (sport, the revs 0..1 of the redline, the storm, the flurry). */
    _ntHud(x, force) {
        const now = Date.now(), dt = Math.min(0.2, Math.max(0, (now - (x.hAt || now)) / 1000));
        x.hAt = now;
        x.st = this._ntStormStep(x.st, dt, force);
        this.ntStorm = Math.round(x.st * 100) / 100; this.ntOn = true;
        const rpm = this._raw('rpm'), red = this.setting('redline') || 7000;
        const u = [this.driveMode === 'sport' ? 1 : 0, Math.round(Math.min(1, Math.max(0, (isNum(rpm) ? rpm : 0) / Math.max(red, 3000))) * 200) / 200, this.ntStorm, x.gust === undefined ? -1 : x.gust];
        const key = u.join('|');
        if (!force && key === x.last) return;
        x.last = key;
        x.c.uniform(x.ref, 'u_h', u, { type: 'vec4' });
    }
    _driveMode(m, variant, raw, phev, held) {
        phev = phev || null;
        if (this.demoKeep) { this.demoKeep.mode = m; this.demoKeep.variant = variant; this.demoKeep.phev = phev; return; }   // the demo show has the mode; kept for after
        if (m === this.driveMode && variant === this.driveVariant && phev === this.drivePhev) return;
        // Game Boi Batman (the owner, Dec 14 2026: "for the sports transition can we have a collection of bats flying past
        // and then the sports display appears"): into Sport a flock of bats sweeps across first (gbswarm, shared/gbkdash.js).
        // A theme that stays the same layout (the cluster) holds the Sport look until they cover the middle; one that swaps
        // to its Sport layout (the HUD, after MODE_HOLD_MS) times the flock to cover the swap.
        // One Piece Luffy (the owner, Dec 15 2026: "lets have a animation like batman but here we have a bunch of leaves from
        // the right tree brush past the screen when switching modes"): any change of the storm (Comfort, Sport, Sport Plus)
        // sends a flurry of the right maple's leaves across; the wind changes behind them (_ntGust)
        if (!held && this.driveMode && this._ntLive()) {
            const from = this._ntGoalOf(this.driveMode, this.driveVariant), to = this._ntGoalOf(m, variant);
            if (from !== to) this._ntGust(from);
        }
        // One Piece Gear 5 (the owner, Dec 16 2026: "the purple image will be sports+ and the red will be comfort"): into or out
        // of Sport Plus its other picture sweeps in behind the clouds of Gear 5 (_g5Wipe)
        if (!held && this._g5Live()) {
            const from = this._g5Plus() ? 1 : 0, to = m === 'sport' && variant === 'plus' ? 1 : 0;
            if (from !== to) this._g5Wipe(to);
        } else if (!held) this.g5Scene = m === 'sport' && variant === 'plus' ? 1 : 0;
        if (this.swoopT && !held && m === 'sport' && variant === this.swoopV) return;      // already swooping into it (the car says it again)
        if (this.swoopT) { clearTimeout(this.swoopT); this.swoopT = null; this.swoopGo = null; }
        if (!held && m === 'sport' && this.driveMode !== 'sport' && this._gbSwarmLive()) {
            const keep = [this.driveMode, this.driveVariant, this.drivePhev];
            this.driveMode = m; this.driveVariant = variant; this.drivePhev = phev;
            const same = this._layoutName() === this.activeName;
            [this.driveMode, this.driveVariant, this.drivePhev] = keep;
            if (same) {
                // BMW's own drive-mode pop-up takes the cluster for about 0.6 s as the mode changes (the owner's log, Dec 14
                // 2026: "slot locked" from just before the mode until "shown" again), so the flock sets off when we have the
                // cluster back, not while it is hidden (at most SWOOP_WAIT_MS; then Sport comes in without it)
                this.swoopV = variant;
                const apply = () => this._driveMode(m, variant, raw, phev, true);
                const go = () => {
                    this.swoopGo = null;
                    this.gbSwarmAt = Date.now();
                    this.log.info('Game Boi Batman: the bats swoop into Sport');
                    this.swoopT = setTimeout(() => this._guard('bat swoop', () => { this.swoopT = null; apply(); }), GBK.layout.SWOOP_HOLD);
                };
                const hidden = this.targetState && this.targetState.state !== 'shown';
                this.swoopGo = go;
                this.log.info('Game Boi Batman: the swoop waits ' + (hidden ? 'for the cluster back from BMW\'s pop-up' : 'a moment for BMW\'s pop-up'));
                this.swoopT = setTimeout(() => this._guard('bat swoop', () => { this.swoopT = null; if (this.swoopGo) { this.swoopGo = null; apply(); } }), SWOOP_WAIT_MS);
                if (!hidden) this._popSettle(POPUP_GRACE_MS);
                return;
            }
            this.gbSwarmAt = Date.now() + MODE_HOLD_MS - Math.round(GBK.layout.SWOOP_S * 1000 * 0.55);
            this.log.info('Game Boi Batman: the bats swoop into Sport (with the Sport layout)');
        }
        this.log.info('drive mode ' + MODE_NAME[m] + (variant ? ' ' + variant : '') + (phev ? ' (' + phev + ')' : '') + ' (' + raw + ')');
        this.driveMode = m; this.driveVariant = variant; this.drivePhev = phev;
        if (this.tint) this._guard('bmw colour', () => this.tint.sync());      // the mode's own colours and mask at once
        try { fs.writeFileSync(this.modeFile, JSON.stringify({ mode: m, variant: variant || null, phev: phev || null })); } catch (e) { /* read-only: no memory */ }
        // the theme follows once the mode has held MODE_HOLD_MS, so stepping through the modes doesn't flick through themes
        clearTimeout(this.modeT);
        if (this._layoutName() === this.activeName) { this._status(); return; }
        this.modeT = setTimeout(() => this._guard('drive mode', () => { this.modeT = null; if (this._layoutName() !== this.activeName) this._rebuild(); }), this.activeName ? MODE_HOLD_MS : 0);
    }

    _diag(name, v, drop) {
        try {
            // nothing to show while byMode is off; the busy candidates (drop: they notify with every boost or power
            // change) are looked at once a second at most, never on every notification
            if (this.setting('byMode') !== true) return;
            if (drop) {
                const now = Date.now();
                if (now - (this.diagAt[name] || 0) < 1000) return;
                this.diagAt[name] = now;
            }
            let o = v;
            if (v && typeof v === 'object' && drop) { o = {}; Object.keys(v).forEach((k) => { if (drop.indexOf(k) < 0) o[k] = v[k]; }); }
            const t = String(JSON.stringify(o)).replace(/"/g, '').slice(0, 84);
            if (this.modeDiag[name] === t) return;
            this.modeDiag[name] = t;
            const n = this.modeDiagLogged[name] = (this.modeDiagLogged[name] || 0) + 1;
            if (n <= 20) this.log.info('drive mode check ' + name + ': ' + t);
            // at most two page redraws a second, however often a value changes
            if (!this.diagTimer) this.diagTimer = setTimeout(() => { this.diagTimer = null; try { this._status(); } catch (e) { /* next status */ } }, 500);
        } catch (e) { /* a diagnostic never stops the app */ }
    }
    /**
     * The Button test: a signal's raw value (without its counters: drop), kept for the Settings tab and every change logged
     * (the app log and <data>/buttons.log, 2000 lines at most) while the buttonTest setting is on.
     */
    /**
     * The BC button on the left stalk (found with the Button test, Dec 5 2026): IndicatorSteeringColumn(Complete) goes
     * 0 -> 64 (0x40) while it is held (either signal counts; the press is down while either says so). A short press
     * opens or closes the theme's Waze window (wazeView, not saved); held BC_HOLD_MS the cluster steps to the next theme in
     * "Theme" (Off, BMW's own cluster, included), in the setting that picks the theme now (the drive mode's own when
     * "Change with SPORT / COMFORT" is on and that mode has one); the window stays open or shut. Setting "bcThemes".
     * On BMW's own cluster BC is left to BMW: neither a press nor a hold does anything here.
     * Three quick presses (each within BC_CLICK_MS of the last) turn Waze's map on the HUD on or off (the owner, Dec 13 2026),
     * so one press waits BC_CLICK_MS before it opens or closes the window; two quick presses do nothing.
     */
    /**
     * Our right-hand menu is wanted: BMW's own cluster with BMW colour on (the colour's own conditions), and the colour
     * really drawing: on a cluster-render with no render state (the colour can't be drawn) BMW keeps its own menu.
     */
    _menuWanted() {
        // ID8: in its centre plate, in turn with Waze (the owner, Dec 26 2026); ID8 Track: in its left one
        if (this.activeName === 'ms' || this.activeName === 'trk') return !this.vehHeld && !this.guardHit && !this.waitPick;
        const h = this._oemVal('oemTint'), ts = this.tint && this.tint.state;
        return this.activeName === 'off' && ((isNum(h) && h >= 0) || this._oemStyle() !== 'plain') && (ts === 'showing' || ts === 'waiting')
            && !this.vehHeld && !this.guardHit && !this.waitPick && !this.layouts.has('oemcolor');
    }
    /** A text role's colour; ID8's blue unit in the colour picked for BMW's blue (BMW colour, OEM clusters). */
    _oemInk(role) {
        const c = color(this.theme, role);
        if (role !== 'msBlue' || !OemMenuPages || !OemMenuPages.hued) return c;
        const tc = this._oemClColours();
        return tc[1] ? OemMenuPages.hued(c, tc[0]) : c;
    }
    /** BMW colour, OEM clusters (settings oemClA, oemClB; -1 BMW's own): [hue A 0..1, A on, hue B 0..1, B on] for the shaders. */
    _oemClColours() {
        const a = this.setting('oemClA'), b = this.setting('oemClB'), ok = (v) => isNum(v) && v >= 0 && v < 360;
        return [ok(a) ? Math.round(a) / 360 : 0, ok(a) ? 1 : 0, ok(b) ? Math.round(b) / 360 : 0, ok(b) ? 1 : 0];
    }
    /** What the menu's pages show (oem_menu_paint.js), rounded to what they draw, so it repaints only on a change. */
    _menuState() {
        const r1 = (v) => (isNum(v) ? Math.round(v * 10) / 10 : null), r0 = (v) => (isNum(v) ? Math.round(v) : null);
        const page = this.menu ? this.menu.page : '';
        const h = this._oemVal('oemTint');
        // the menu's accent: the colour picked; with the M fade alone, its red
        const st0 = this._oemStyle();
        const c = isNum(h) && h >= 0 && h < 360 && hueRgb ? hueRgb(h) : st0 === 'mfade' ? this._presetAccent() : st0 === 'hue' && hueRgb ? hueRgb(this._hueSetting('oemFadeB', 285)) : [1, 1, 1];
        const st = { accent: c.map((v) => Math.round(v * 255)), picked: isNum(h) && h >= 0 && h < 360, units: { temp: this._us('temp') ? 'F' : 'C', pressure: this._us('pressure') ? 'psi' : 'bar' } };
        if (this.activeName === 'ms' || this.activeName === 'trk') { st.style = 'id8'; const tc = this._oemClColours(); st.tint = [tc[1] ? tc[0] : -1, tc[3] ? tc[2] : -1]; }   // (the OEM clusters' colours)
        if (page === 'media') {
            const m = this.media, e = this._mediaElapsed();
            st.media = this._mediaOn() ? { title: m.titleFull || m.title, artist: m.titleFull ? m.artistFull : m.artist, elapsed: e === null ? null : Math.floor(e), total: m.total || 0, cover: this._coverKey() } : {};
        } else if (page === 'gear') {
            const d = this.car.data();
            st.gear = d.stage === 'P' || d.stage === 'R' || d.stage === 'N' ? { letter: d.stage }
                : { num: isNum(d.gear) && d.gear > 0 ? d.gear : null, prog: d.stage === 'D' ? this._program(d) : '' };
        } else if (page === 'sport') {
            // BMW's power page: the bars from the car's own sport display % (else the crank torque and app.json's peaks),
            // the values from the crank torque when the car sends it, else that % of the peaks
            // (neither: worked out from the engine unit's own readings, fuelrate.js torque(); the bars against the engine's peaks)
            this.powerPageAt = Date.now();      // (not sportAt, the sport display's: a car that sends it was asked for its torque all drive, the page shut)
            const e = this.mCar ? { torqueNm: 600, powerKw: 375 } : this.config.engine || {}, d = this.car.data(), tp = this._raw('torquePct'), pp = this._raw('powerPct');
            const own = this._ownTorque(d), live = !own && this.obdTq && Date.now() - this.obdTq.at < 1500 ? this.obdTq.nm : null, nm = own ? Math.max(0, d.torque) : live;
            const tq = isNum(nm) ? nm : isNum(tp) ? tp / 100 * (e.torqueNm || 500) : null;
            const pw = isNum(nm) && isNum(d.rpm) ? nm * d.rpm / 9549 : isNum(pp) ? pp / 100 * (e.powerKw || 285) : null;
            const top = this.sportTop || (this.sportTop = { nm: e.torqueNm || 500, kw: e.powerKw || 285 });
            if (isNum(live)) { top.nm = Math.max(top.nm, live); if (isNum(pw)) top.kw = Math.max(top.kw, pw); }        // (more than its papers say: the bar's end moves out)
            const tb = isNum(live) ? live / top.nm * 100 : tp, pb = isNum(live) && isNum(pw) ? pw / top.kw * 100 : pp;
            st.sport = { tqP: isNum(tb) ? Math.round(tb) : null, pwP: isNum(pb) ? Math.round(pb) : null, tq: isNum(tq) ? Math.round(tq / 5) * 5 : null, pw: isNum(pw) ? Math.round(pw) : null, us: this.setting('units') === 'us' };
        } else if (page === 'waze') st.waze = this._wazeHint();
        else if (page === 'oilboost') { st.oil = r0(this._raw('oil')); st.boost = isNum(this._raw('boost')) ? Math.round(this._raw('boost') * 50) / 50 : null; }
        else if (page === 'mode') st.setup = this._setup();
        else if ((page === 'trip' || page === 'fuel') && this.trip) {
            // twice a second at most (the live consumption changes all the time), and the trip page only for what it shows
            const nowT = Date.now();
            if (!this.tripV || this.tripV.page !== page || nowT - this.tripV.at >= 500) {
                const v = this.trip.values();
                if (page === 'trip') { delete v.now; delete v.nowUnit; delete v.regen; delete v.avg; }
                this.tripV = { page, at: nowT, v };
            }
            st.trip = this.tripV.v;
            const f = this.ctx.settings.item('oemFuel') ? this.setting('oemFuel') : 'auto';
            if (page === 'fuel') st.fuelStyle = f === 'm' || f === 'curve' ? f : this.mCar ? 'm' : 'curve';
        }
        else if (page === 'temps') { st.oil = r0(this._raw('oil')); st.coolant = r0(this._raw('coolant')); st.ambient = r1(this._raw('ambient')); }
        else if (page === 'battery' || page === 'ranges' || page === 'power' || page === 'flow') {
            const o = this._wl(), us = this.setting('units') === 'us', fr = this._raw('range'), mode = this.drivePhev ? String(this.drivePhev).toUpperCase() : this.driveMode === 'sport' ? 'SPORT' : 'HYBRID';
            st.units.dist = us ? 'mi' : 'km';
            st.hybrid = { soc: r0(o.soc), eRange: isNum(o.rangeKm) ? Math.round(us ? o.rangeKm * 0.621371 : o.rangeKm) : null, fuelRange: isNum(fr) ? Math.round(us ? fr * 0.621371 : fr) : null,
                drive: isNum(o.drive) ? Math.round(o.drive * 20) / 20 : null, charge: isNum(o.charge) ? Math.round(o.charge * 20) / 20 : null, engine: !!o.engine, state: o.state || '', mode };
        }
        else if (page === 'tyres') {
            st.tyres = { p: {}, t: {} };
            ['FL', 'FR', 'RL', 'RR'].forEach((k) => { st.tyres.p[k] = r1(this._tyre('p', k)); st.tyres.t[k] = r0(this._tyre('t', k)); });
        }
        return st;
    }
    _bc(sig, v) {
        let n = v;
        if (v && typeof v === 'object') n = Object.keys(v).map((k) => v[k]).filter((x) => typeof x === 'number')[0];
        if (typeof n !== 'number' || this.target !== 'panel') return;
        // BMW's own cluster: BC does what BMW's does, nothing of ours (the owner, Dec 9 2026); but with BMW colour on BMW's
        // right-hand menu is gone and ours is there instead (oem_menu.js): each short press steps it (the owner, Dec 18 2026).
        // No three presses here any more (1.9.114, the owner, Dec 21 2026: "the our waze window in the huds doesnt contain
        // the waze anymore we need to revert this change i only asked for no waze window on bmw own hud"): 1.9.108's three
        // presses on BMW's own cluster turned Waze's map on the HUD off in Waze's own app, and stepping the menu three times
        // quickly did it too; the map stayed off, so our themes' HUD window came up empty. Three presses work in our themes
        if (this.activeName === 'off') {
            clearTimeout(this.bcTimer); clearTimeout(this.bcClickTimer); this.bcCount = 0;
            if (!this.menu || !this.menu.active()) { this.bcSig = {}; this.bcDownAt = 0; return; }
            if (!this.bcSig) this.bcSig = {};
            const was0 = Object.keys(this.bcSig).some((k) => this.bcSig[k]);
            this.bcSig[sig] = (n & 0x40) !== 0;
            const down0 = Object.keys(this.bcSig).some((k) => this.bcSig[k]);
            if (down0 === was0) return;
            const t0 = Date.now();
            if (down0) { if (!(this.bcUpAt && t0 - this.bcUpAt < 150)) this.bcDownAt = t0; return; }   // < 150 ms after a release: a bounce
            this.bcUpAt = t0;
            if (this.bcDownAt && t0 - this.bcDownAt < BC_HOLD_MS) this._guard('BC menu', () => this.menu.next());
            this.bcDownAt = 0;
            return;
        }
        if (!this.bcSig) this.bcSig = {};
        const was = Object.keys(this.bcSig).some((k) => this.bcSig[k]);
        this.bcSig[sig] = (n & 0x40) !== 0;
        const down = Object.keys(this.bcSig).some((k) => this.bcSig[k]);
        if (down === was) return;
        const now = Date.now();
        if (down) {
            if (this.bcUpAt && now - this.bcUpAt < 150) { this.bcDownAt = this.bcDownAt || now; return; }   // a bounce
            this.bcDownAt = now; this.bcHeld = false;
            clearTimeout(this.bcTimer);
            this.bcTimer = setTimeout(() => this._guard('BC hold', () => { this.bcHeld = true; this.bcCount = 0; clearTimeout(this.bcClickTimer); this._bcTheme(); }), BC_HOLD_MS);
            return;
        }
        this.bcUpAt = now;
        clearTimeout(this.bcTimer);
        if (!this.bcHeld && this.bcDownAt && now - this.bcDownAt < BC_HOLD_MS) this._bcClick();
        this.bcDownAt = 0;
    }
    /** A short press counted: three in a row Waze's map on the HUD, else (once no more come) one the Waze window. */
    _bcClick() {
        // M Sport and ID8 Track: each press steps their menu at once, as BMW's (the owner, Dec 27 2026: the menus lagged
        // the BC button; waiting BC_CLICK_MS for a triple press delayed every step, and quick presses merged into one)
        if ((this.activeName === 'ms' || this.activeName === 'trk') && this.menu && this.menu.active()) {
            this.bcCount = 0; clearTimeout(this.bcClickTimer); this._guard('BC menu', () => this.menu.next()); return;
        }
        this.bcCount = (this.bcCount || 0) + 1;
        clearTimeout(this.bcClickTimer);
        if (this.bcCount >= 3) { this.bcCount = 0; this._guard('BC x3', () => this._bcHud()); return; }
        this.bcClickTimer = setTimeout(() => {
            const n = this.bcCount; this.bcCount = 0;
            if (n === 1) this._guard('BC press', () => this._bcWaze());
            else this.log.info('BC button: pressed ' + n + ' times (one: the Waze window, three: Waze\'s map on the HUD)');
        }, BC_CLICK_MS);
    }
    /** Three BC presses: Waze's map on the HUD on or off (the HUD's own switch, onBcHud; the setting follows). */
    _bcHud() {
        if (this.ctx.settings.item('bcThemes') && this.setting('bcThemes') === false) return;
        if (!this.onBcHud) { this.log.info('BC button x3: no HUD here'); return; }
        this.onBcHud();
    }
    /** Waze's map on the HUD turned on or off from outside (three BC presses on the cluster). */
    toggleWazeHud() {
        if (!this.wzHud || !this.wzHud.known()) { this.log.info('BC button x3: Maps on cluster is not running, nothing to turn'); return; }
        const on = !(this.wzHud.pendingOn() ? this.wzHud.wantOn : this.wzHud.enabled());
        this.log.info('BC button x3: Waze\'s map on the HUD ' + (on ? 'on' : 'off'));
        this.wzHud.setOn(on);
        // the setting shows it too (without asking the tool a second time)
        if (this.ctx.settings.item('wazeShow')) { this.wzShowSync = true; try { this.ctx.settings.set('wazeShow', on); } finally { this.wzShowSync = false; } }
    }
    /** A short BC press: the theme's Waze window opens or closes (Mario: its own window; every theme of ours has one). */
    _bcWaze() {
        if (this.ctx.settings.item('bcThemes') && this.setting('bcThemes') === false) return;
        if (!this.waze) { this.log.info('BC button: no Waze here'); return; }
        if (this.mapAuto === true) {
            // the window opened by itself: BC shuts it (until the next theme or start), and opens it again
            const open = this._mapGoal();
            this.wazeShut = open; this.wazeView = !open;
        } else this.wazeView = this.wazeView !== true;
        this.log.info('BC button: Waze window ' + (this.wazeView ? 'open' : 'closed') + (this.mapLayout ? '' : ' (this theme has no window)'));
        if (this.screen && this.screen.yielded) this.screen.release();
        this._wazeWant();
        this._mapStep();
        this._status();
    }
    /** BC held: the next theme (the Waze window stays open or shut). */
    _bcTheme() {
        if (this.ctx.settings.item('bcThemes') && this.setting('bcThemes') === false) return;
        const key = this._bcKey(), item = this.ctx.settings.item('hudLayout');
        const opts = ((item && item.options) || []).map((o) => o[0]);
        if (!opts.length) return;
        const cur = this._settingName(), next = opts[(opts.indexOf(cur) + 1) % opts.length];
        this.log.info('BC button held: theme ' + cur + ' -> ' + next + ' (' + key + ')');
        this.ctx.settings.set(key, next);       // rebuilds (settings.onChange)
    }
    /** The setting that picks the theme now (as _settingName reads them). */
    _bcKey() {
        if (this.setting('byMode') === true && this.drivePhev) {
            const v = this.setting(PHEV_KEY[this.drivePhev]);
            if (v && v !== 'same') return PHEV_KEY[this.drivePhev];
        }
        if (this.setting('byMode') === true && this.driveMode && MODE_KEY[this.driveMode] && this.setting(MODE_KEY[this.driveMode])) return MODE_KEY[this.driveMode];
        return 'hudLayout';
    }
    _btn(name, v, drop) {
        try {
            let o = v;
            if (v && typeof v === 'object') { o = {}; Object.keys(v).forEach((k) => { if (!drop || drop.indexOf(k) < 0) o[k] = v[k]; }); }
            const vals = o && typeof o === 'object' ? Object.keys(o).map((k) => o[k]) : [o];
            const t = vals.map((x) => typeof x === 'number' ? x + ' (0x' + x.toString(16) + ')' : String(JSON.stringify(x)).replace(/"/g, '')).join(' ');
            if (!this.btnVals) { this.btnVals = {}; this.btnLast = ''; this.btnLines = 0; }
            const was = this.btnVals[name];
            if (was === t) return;
            this.btnVals[name] = t;
            if (this.setting('buttonTest') !== true) return;
            const line = name + ': ' + (was === undefined ? '' : was + ' -> ') + t;
            this.btnLast = new Date().toTimeString().slice(0, 8) + '  ' + line;
            this.log.info('button test ' + line + '  ' + String(JSON.stringify(v)).slice(0, 160));
            if (this.btnLines++ < 2000) { try { fs.appendFileSync(path.join(this.ctx.dataDir || '.', 'buttons.log'), new Date().toISOString() + ' ' + line + '  ' + JSON.stringify(v) + '\n'); } catch (e) { /* no room */ } }
            if (!this.diagTimer) this.diagTimer = setTimeout(() => { this.diagTimer = null; try { this._status(); } catch (e) { /* next status */ } }, 300);
        } catch (e) { /* a diagnostic never stops the app */ }
    }
    btnLines_() {
        if (this.setting('buttonTest') !== true) return [];
        const v = this.btnVals || {};
        return ['Button test: press the BC button, watch what changes',
            'Stalk L  ' + (v['Stalk L'] || '--') + '   Stalk R  ' + (v['Stalk R'] || '--'),
            'Wheel  ' + ['Wheel *', 'Wheel *2', 'Wheel FAV'].map((k) => v[k] || '--').join(' / '),
            'Last: ' + ((this.btnLast) || 'nothing yet')];
    }
    /**
     * The drive mode check's lines for the Settings tab (one per signal), [] while byMode is off. names: the
     * candidates the app listens to (its app.json; main.js gives them to the page), so none shows "--" for ever.
     */
    modeDiagLines(names) {
        const btn = this.btnLines_ ? this.btnLines_() : [];
        const media = this._mediaDiag();
        if (this.setting('byMode') !== true) return media.concat(btn);
        return (names || ['HMI', 'MDrive', 'Engine', 'Sport2']).map((n, i) => (i ? '' : 'Drive mode check: ') + n + '  ' + (this.modeDiag[n] || '--')).concat(media, btn);
    }
    /** The Lyric HUD's check (on the page while it is picked): the song as the car sends it, its length and place, the lookup. */
    _mediaDiag() {
        if (this.target !== 'hud' || this._chosenName() !== 'lyrics') return [];
        const m = this.media, r = (m && m.raw) || [];
        const mmss = (t) => (t > 0 ? Math.floor(t / 60) + ':' + ('0' + Math.floor(t % 60)).slice(-2) : '--');
        const ly = this.lyrics || {};
        return [
            'Song check: 1 "' + (r[0] || '') + '" (type ' + r[1] + ')',
            '2 "' + (r[2] || '') + '" (type ' + r[3] + ')' + (r[4] ? '  rows "' + r[4] + '"' : ''),
            'Read as "' + ((m && m.title) || '') + '" by ' + ((m && m.artist) || '?') + ' · ' + mmss(m && m.total) + ' at ' + mmss(this._mediaElapsed()),
            'Lyrics: ' + (ly.state || 'none'),
            ly.note || '',
        ];
    }

/* ---------------- theme, units, values ---------------- */

    _themeName() {
        if (this.layoutTheme === 'sc') {
            // Showcase: one theme per colour (the scColor setting; 'mode' keeps the drive mode's, the plain sc theme)
            const k = 'sc_' + this._scColorName();
            return THEMES[k] ? k : 'sc';
        }
        if (this.layoutTheme) {
            // a theme with holiday editions (Ribbon): "<theme>_<holiday>" while the "holiday" setting picks one
            const base = THEMES[this.layoutTheme];
            if (!base || !base.holidays || !this.ctx.settings.item('holiday')) return this.layoutTheme;
            const d = this._localDate(), h = holidays.pick(this.setting('holiday'), d.y, d.m, d.d);
            return h && THEMES[this.layoutTheme + '_' + h] ? this.layoutTheme + '_' + h : this.layoutTheme;
        }
        const t = this.setting('hudTheme');
        if (t !== 'auto') return t;
        return sun.isNight(Date.now(), ...this._sunPlace()) ? 'night' : this.setting('dayTheme');
    }

    /** The holiday the HUD is drawn in now (hud_holiday.js; the "holiday" setting, as Cluster Themes'), or null. */
    _hudHoliday() {
        if (this.target !== 'hud' || !this.ctx.settings.item('holiday')) return null;
        const d = this._localDate();
        return holidays.pick(this.setting('holiday'), d.y, d.m, d.d) || null;
    }

    /** What the time of day and the date decide, as the last build saw it. (Kept apart from what a build sets on its way: with BMW's own
     *  dash or HUD it stops before the holiday's part, so between Christmas and New Year it was built again every minute.) */
    _dayKey() { return [this._themeName(), this._nightDim(), this._hudHoliday(), this._holidayNow()].join('|'); }
    /** The holiday the "holiday" setting picks today (holidays.js), or null: the light string's, on either target. */
    _holidayNow() {
        if (!this.ctx.settings.item('holiday')) return null;
        const d = this._localDate();
        return holidays.pick(this.setting('holiday'), d.y, d.m, d.d) || null;
    }

    /** The holiday whose light string (garland.js) this layout gets, or null: not on a calibration layout, nor on a
     *  theme with holiday editions of its own (Ribbon hangs its own bulbs). */
    _garlandHoliday(name, shown) {
        if (CAL_LAYOUTS[name] || shown.some((w) => ['grid', 'gridlabels', 'swatch', 'swatchimg'].indexOf(w.type) >= 0)) return null;
        const base = this.layoutTheme && THEMES[this.layoutTheme];
        if (base && base.holidays) return null;
        return this.holidayAt || null;
    }

    /** The light string's twinkle: while the car stands (under 3 km/h) a few bulbs dim for a moment, only their rects
     *  sent, at most 4 times a second; while it moves every bulb is lit and nothing is sent. */
    _garlandTick(x, now) {
        if (!x.tw) return;
        const sp = this.car.data().speed;
        const changed = x.tw.step(now, isNum(sp) && sp < 3);
        if (!changed.length) return;
        const rects = x.tw.rects(changed);
        if (rects.length) this._blit(x, rects, Buffer.concat(rects.map((r) => Garland.paint(x.w, x.tw.lvl, r))));
    }

    /** Night colours now: Cluster Themes' "nightDim" on Auto, a theme of the layout's own, and the sun down. */
    _nightDim() {
        if (!this.ctx.settings.item('nightDim') || this.setting('nightDim') !== 'auto' || !this.layoutTheme) return false;
        // M Hybrid and the OEM themes (BMW M (ID7), M Sport, ID8 Track): BMW's own whites, dimmed by the panel's backlight as BMW's
        // are (their layers aren't dimmed; the owner, Dec 26 2026: the speed and gear dark where BMW's are bright white)
        if (this.activeName === 'm7' || this.activeName === 'ms' || this.activeName === 'trk') return false;
        return sun.isNight(Date.now(), ...this._sunPlace());
    }

    /** Start the shift-light test: the rpm the lights, bars and readouts see climbs to the shift point and holds there
     *  (about 4 s). Only while the car stands (or on demo data). Returns false when it can't run now. */
    testShift() {
        const d = this.car.data(), sp = d.speed;
        if (isNum(sp) && sp > 3 && !d.demo) return false;
        this.testAt = Date.now();
        this.log.info('shift-light test');
        return true;
    }
    shiftTesting() { return this.testAt !== null; }

    /* ---------------- "Play demo" (demo_script.js) ---------------- */

    /** Why the demo can't start now ('moving', 'off': nothing would show, 'notready': cluster-render not connected), else null. */
    demoBlocked() {
        if (this.demo.playing()) return null;
        if (!this.demo.standing()) return 'moving';
        if (this.screen.yielded || this.claimBy) return 'off';
        if (!this.client.ready) return 'notready';
        return this._demoModes().length || this._chosenName() !== 'off' ? null : 'off';
    }
    /** Start the show (about a minute; at: ms into it, the bench's screenshots); false when it can't run now. */
    playDemo(at) { return !this.demoBlocked() && this.demo.start(at); }
    stopDemo() { this.demo.stop('Stop pressed'); }
    demoPlaying() { return this.demo.playing(); }
    /** ms of the show left, 0 when it doesn't play. */
    demoLeft() { return this.demo.left(); }
    /** With "Change with the drive mode" on: Comfort then Sport, leaving out one whose layout is off (it would show nothing). */
    _demoModes() {
        if (this.setting('byMode') !== true) return [];
        return ['comfort', 'sport'].filter((m) => { const v = this.setting(MODE_KEY[m]); return v && v !== 'off'; });
    }
    /** The show's hooks (demo_script.js): the drive's own shift grade, G-meter and peak boost are put aside while it plays. */
    _demoHooks() {
        return {
            redline: () => this.setting('redline'),
            shiftPoint: () => this.score.shiftPoint(90).rpm,
            warnOil: () => Number(this.setting('warnOil')) || 0,
            modes: () => this._demoModes(),
            begin: () => {
                const s = this.score;
                this.demoSaved = { own: s.own, peak: s.peak, peakT: s.peakT, limiterHits: s.limiterHits, boostPeak: this.boostPeak,
                    gEnv: this.gEnv.slice(), gBest: Object.assign({}, this.gBest), gTrail: this.gTrail.slice() };
            },
            end: () => {
                const k = this.demoSaved, s = this.score;
                this.demoSaved = null;
                if (!k) return;
                s.own = k.own; s.peak = k.peak; s.peakT = k.peakT; s.limiterHits = k.limiterHits; this.boostPeak = k.boostPeak;
                this.gEnv = k.gEnv; this.gBest = k.gBest; this.gTrail = k.gTrail; this.gEnvAt = Date.now();
                this.widgets.forEach((x) => { x.last = null; });
            },
            // the drive mode the show is in (null: the car's own again); redrawn when the layout changes, or always with force
            drive: (m, force) => {
                if (m && !this.demoKeep) this.demoKeep = { mode: this.driveMode, variant: this.driveVariant, phev: this.drivePhev };
                if (m) { this.driveMode = m; this.driveVariant = null; this.drivePhev = null; }
                else if (this.demoKeep) { this.driveMode = this.demoKeep.mode; this.driveVariant = this.demoKeep.variant; this.drivePhev = this.demoKeep.phev || null; this.demoKeep = null; }
                // a calibration layout carries the DEMO tag only while the show plays (CAL_LAYOUTS): Play and Stop rebuild it
                if (force || this._layoutName() !== this.activeName || CAL_LAYOUTS[this.activeName]) this._rebuild(); else this._status();
            },
        };
    }

    /** The test's rpm now, or null when no test runs (it ends by itself). */
    _testRpm(now) {
        if (this.testAt === null) return null;
        const t = now - this.testAt;
        if (t > TEST_CLIMB_MS + TEST_HOLD_MS || t < 0) { this.testAt = null; return null; }
        const top = this._shiftPointRaw() + 200;
        return TEST_FROM + (top - TEST_FROM) * Math.min(1, t / TEST_CLIMB_MS);
    }
    _shiftPointRaw() { return this.score.shiftPoint(this.car.data().oil).rpm; }

    /** A readout over its warning limit ("warnOil" C, "warnCoolant" C, "warnBoost" bar; 0 = off): which sensor, else null. */
    _warning(w) {
        const t = String(w.text || '');
        let id = null;
        if (t.indexOf('{{slot:') >= 0 && w.slot) id = (this.slotSensor(this.activeName, w.slot, this.layoutSlots) || {}).id;
        else if (t.indexOf('{{oil}}') >= 0) id = 'oil';
        else if (t.indexOf('{{coolant}}') >= 0) id = 'coolant';
        else if (t.indexOf('{{boost}}') >= 0) id = 'boost';
        return this._overLimit(id);
    }
    /** `id` (oil / coolant / boost) if that reading is over its warning limit now, else null. */
    _overLimit(id) {
        if (!WARN[id]) return null;
        const lim = this.setting(WARN[id]), v = this._raw(id);
        return isNum(lim) && lim > 0 && isNum(v) && v > lim ? id : null;
    }

    _barMax(w) { return Math.ceil(this.setting('redline') / 1000) * 1000 + ((w && w.over) || 0); }

    /** The shift point now ({ rpm, cold }) and whether the rpm is at or past it. */
    _shift() {
        const d = this.car.data();
        const sp = this.score.shiftPoint(d.oil);
        const rpm = isNum(this.rpmF) ? this.rpmF : d.rpm;
        // the count-in (setting "shiftCue"): "now" is the cue's early, latched flash (shift_cue.js), else the rpm at the point
        sp.now = this._countIn() ? this.cue.now.shift : isNum(rpm) && rpm >= sp.rpm;
        sp.oilCold = isNum(d.oil) && d.oil < 80;
        return sp;
    }

    /** The shift lights count in (setting "shiftCue" on "countin", the default), else the fixed rpm band. */
    _countIn() { return !this.ctx.settings.item('shiftCue') || this.setting('shiftCue') !== 'rpm'; }

    /** Every tick: the count-in cue from the rpm (the test's while it runs) and the reaction time (shift_cue.js). */
    _cueTick(now) {
        const d = this.car.data(), test = this._testRpm(now), testing = isNum(test);
        if (d.demo !== this.cueDemo) { this.cueDemo = d.demo; this.cue.reset(); }
        const share = this.score.redline();
        const sp = this.score.shiftPoint(d.oil).rpm, lead = this.cue.lead(share && share.leadMs);
        // learned only on the car's own data, not in the test, and only from flashes the driver could see
        const learn = d.demo || testing || !this._countIn() ? null : { mode: this.gradeMode };
        const seen = () => this.activeName !== 'off' && !!this.client.ready && Array.from(this.widgets.values()).some((x) => CUE_TYPES[x.w.type]);
        this.cue.tick(testing ? test : d.rpm, now, sp, this.setting('redline'), lead, testing ? undefined : d.gear, this.rpmF, seen, learn);
    }

    /** Boost in bar: the sport display's value while fresh, else the engine unit's, else null. */
    _boost() {
        const now = Date.now();
        if (this.demo && this.demo.playing()) return this.car.data().boost;
        if (isNum(this.boostFes) && now - this.boostFesAt < FRESH_MS) return this.boostFes;
        if (isNum(this.boostDme) && now - this.boostDmeAt < FRESH_MS) return this.boostDme;
        return null;
    }

    /** A tyre's pressure ('p', bar) or temperature ('t', C) at corner FL FR RL RR; steady made-up values on the demo drive. */
    /** A TPMS pressure raw (0.1 x the car's unit, 65532 and up = none) in bar: by the car's unit when known, else by the
     *  unit whose plausible tyre pressures the value falls in (bar 0.5-6, psi 7-60, kPa 60-600; psi also means F). */
    _tyreBar(raw) {
        if (!isNum(raw) || raw < 0 || raw >= 65532) return null;
        const v = raw / 10, k = PRESS_TO_BAR[this.carUnits.press];
        if (k) return v * k;
        if (v >= 0.5 && v <= 6) return v;
        if (v >= 7 && v < 60) { this.carUnits.psiSeen = true; return v / 14.5038; }
        if (v >= 60 && v <= 600) return v / 100;
        return v;
    }

    /** A TPMS temperature raw (the car's degrees + 40, 65535 = none) in C (the car sends F when set to F). */
    _tyreC(raw) {
        if (!isNum(raw) || raw < 0 || raw >= 65535) return null;
        const v = raw - 40, f = this.carUnits.temp ? this.carUnits.temp === 'F' : this.carUnits.psiSeen;
        return f ? (v - 32) * 5 / 9 : v;
    }

    /** The gearbox display's raw value, to know when the gears are shifted by hand (_byHand). */
    _progRaw(raw, logic) {
        const k = PROGRAM_KIND[raw] || (/^D/i.test(String(raw)) ? 'D' : 'X'), d = this.car ? this.car.data() : {};
        if (k === 'D') this.progAuto = true;                       // (this car does say when the gearbox shifts by itself)
        this.progKind = k;
        if (d.stage === 'D' && this.progAuto && k !== 'D' && !(k === 'S' && !this.mCar)) this.progFollows = true;
        const s = raw + ', logic ' + logic;
        if (s !== this.progSaid && (this.progLines = (this.progLines || 0) + 1) <= 40) { this.progSaid = s; this.log.info('gearbox shows: ' + s + ' (gear ' + (d.stage || '?') + ' ' + d.gear + ')'); }
    }
    /** A shift paddle (FES operationPaddleSwitch). */
    _paddle(v) {
        const raw = v && v.operationPaddleSwitch, p = typeof raw === 'number' ? PADDLE_NUM[raw] || '' : String(raw);
        if (PADDLE_TIP.test(p)) this.padAt = Date.now(); else if (PADDLE_BACK.test(p)) this.padAt = 0;
        if ((PADDLE_TIP.test(p) || PADDLE_BACK.test(p)) && (this.padLines = (this.padLines || 0) + 1) <= 30) { const d = this.car.data(); this.log.info('paddle: ' + raw + ' (gear ' + (d.stage || '?') + ' ' + d.gear + ', gearbox ' + this.progKind + ')'); }
    }
    /**
     * The driver shifts: a paddle pulled in D, or the gearbox in M (the owner, Jan 1 2027: "when the paddles on the steering wheel is
     * pressed the cluster needs to shoot to manual gears, at the moment it stays on D"). A pull counts at once; after that the gearbox's
     * own word does: M (an M car's S too: its sequential gears), or no value where it said D before (his X3 M left D for a few shifts
     * and came back without ever saying M: logs of Dec 26 to 30). A car that never says shows the gear for 8 s after the last pull.
     */
    _byHand(d) {
        if (d.stage && d.stage !== 'D') return false;
        const k = d.demo ? d.program : this.progKind || d.program;
        if (k === 'M' || (k === 'S' && this.mCar) || (k === 'X' && this.progAuto)) return true;
        const t = this.padAt && !d.demo ? Date.now() - this.padAt : Infinity;
        return t < PADDLE_NOW_MS || (!this.progFollows && t < PADDLE_KEEP_MS);
    }
    /** The shifter programme letter next to the gear: S or M from the M drive display, else from the gearbox status, else D. */
    _program(d) {
        const p = this.program || d.program;
        if (p !== 'S' && this._byHand(d)) return 'M';
        return p === 'S' || p === 'M' ? p : 'D';
    }

    _tyre(kind, corner) {
        const v = this.tyres[kind][corner];
        if (isNum(v)) return v;
        if (!this.car.data().demo) return null;
        const rear = corner === 'RL' || corner === 'RR';
        return kind === 'p' ? (rear ? 2.5 : 2.3) : (rear ? 27 : 24);
    }

    /** Peak hold for a gauge: the highest value of the last `hold` ms (true: 3 s), as 0..1. */
    _peakHold(x, v, now, hold) {
        const ms = hold === true ? 3000 : hold;
        if (!isNum(x.peakV) || v >= x.peakV || now - x.peakAt > ms) { x.peakV = v; x.peakAt = now; }
        return x.peakV;
    }

    /** One car sample: the g average (G_BAD, G_AVG_MS). */
    _gSample(d, t) {
        if (!isNum(d.gLong) || Math.abs(d.gLong) > G_BAD || (isNum(d.gLat) && Math.abs(d.gLat) > G_BAD)) return;
        this.gBuf.push([t, isNum(d.gLat) ? d.gLat : 0, d.gLong]);
        while (this.gBuf.length && t - this.gBuf[0][0] > G_AVG_MS) this.gBuf.shift();
        const n = this.gBuf.length;
        this.gSm = { lat: this.gBuf.reduce((a, s) => a + s[1], 0) / n, long: this.gBuf.reduce((a, s) => a + s[2], 0) / n, at: Date.now() };
    }

    /** Forget the G-meter's envelope, trail and bests (the page's Reset button, the demo / car switch). */
    resetG() {
        this.gEnv = new Array(G_SECTORS).fill(0);    // car frame: sector n at n * 7.5 degrees, atan2(long, lat)
        this.gBest = { left: 0, right: 0, accel: 0, brake: 0, total: 0 };
        this.gTrail = [];                            // [t, lat, long], newest first
        this.gEnvAt = Date.now();                    // changes when the envelope does (widgets resend it)
    }

    /** The G-meter's range in g: the setting, else the layout's "max", else 1.2. */
    _gRange(w) {
        const v = Number(this.setting('gRange'));
        return v > 0 ? v : (w && w.max) || 1.2;
    }

    /** The g every tick (car frame, lat + = left, long + = speeding up): the envelope, bests and trail. */
    _gTick(now) {
        const lat = this._raw('gLat'), lon = this._raw('gLong');
        if (!isNum(lat) || !isNum(lon)) return;
        const r = Math.sqrt(lat * lat + lon * lon), B = this.gBest;
        if (lat > B.left) B.left = lat;
        if (-lat > B.right) B.right = -lat;
        if (lon > B.accel) B.accel = lon;
        if (-lon > B.brake) B.brake = -lon;
        if (r > B.total) B.total = r;
        if (r > 0.05) {
            const n = Math.round(Math.atan2(lon, lat) / (2 * Math.PI) * G_SECTORS);
            for (let o = -G_SPREAD; o <= G_SPREAD; o++) {
                const i = ((n + o) % G_SECTORS + G_SECTORS) % G_SECTORS;
                const v = Math.round(r * Math.cos(o * 2 * Math.PI / G_SECTORS) * 50) / 50;
                if (v > this.gEnv[i]) { this.gEnv[i] = v; this.gEnvAt = now; }
            }
        }
        const secs = Number(this.setting('gTrail')), step = secs > 0 ? secs * 1000 / (G_TRAIL - 1) : 0;
        if (!step) { this.gTrail = []; return; }
        if (!this.gTrail.length || now - this.gTrail[0][0] >= step) {
            this.gTrail.unshift([now, lat, lon]);
            if (this.gTrail.length > G_TRAIL - 1) this.gTrail.length = G_TRAIL - 1;
        }
    }

    /** Screen signs for the G-meter: [sx, sy], drawn x = sx * lat, drawn y (down) = sy * long. */
    _gSigns(w) {
        const fx = (this.setting('gFlipLat') === true) !== !!(w && w.flipX), fy = (this.setting('gFlipLong') === true) !== !!(w && w.flipY);
        return [fx ? 1 : -1, fy ? 1 : -1];
    }

    /** What the page's G-meter tab shows: the g now, the trail and envelope as drawn, the bests, the range. */
    gState() {
        const S = this._gSigns(null), lat = this._raw('gLat'), lon = this._raw('gLong');
        return {
            x: isNum(lat) ? S[0] * lat : null, y: isNum(lon) ? S[1] * lon : null,
            trail: this.gTrail.map((p) => [S[0] * p[1], S[1] * p[2]]), env: this._gEnvDrawn(S),
            best: this.gBest, max: this._gRange(null), live: isNum(lat) && isNum(lon),
        };
    }

    /** The envelope by drawn sector: sector m at m * 7.5 degrees counter-clockwise from + x, + y up. */
    _gEnvDrawn(S) {
        const out = new Array(G_SECTORS);
        for (let m = 0; m < G_SECTORS; m++) {
            const a = m * 2 * Math.PI / G_SECTORS;
            // drawn up vector u = (sx * lat, -sy * long), so the car's direction is (sx cos a, -sy sin a)
            const n = Math.round(Math.atan2(-S[1] * Math.sin(a), S[0] * Math.cos(a)) / (2 * Math.PI) * G_SECTORS);
            out[m] = this.gEnv[((n % G_SECTORS) + G_SECTORS) % G_SECTORS];
        }
        return out;
    }

    _raw(name) {
        if (name === 'boost') return this._boost();
        if (name === 'gLat' || name === 'gLong') {
            // the 150 ms average while samples come in; else the car's last reading, unless it is a bad one
            if (this.gSm && Date.now() - this.gSm.at < 1000) return name === 'gLat' ? this.gSm.lat : this.gSm.long;
            const g = this.car.data()[name];
            return isNum(g) && Math.abs(g) <= G_BAD ? g : null;
        }
        if (name === 'intake') {
            if (isNum(this.intakeDme) && Date.now() - this.intakeDmeAt < 10000) return this.intakeDme;
            return this.car.data().demo ? 31 : null;
        }
        if (name === 'rpm' && isNum(this.rpmF)) return this.rpmF;
        if (name === 'hvSoc') return isNum(this.hvSoc) && Date.now() - this.hvSocAt < HV_STALE_MS ? this.hvSoc : this.car.data().demo ? 64 : this.hybrid.soc();
        if (name === 'fuel' || name === 'range' || name === 'ambient') {
            // the kit's demo drive has none of these: made-up but steady values while it runs
            const demo = this.car.data().demo;
            if (name === 'fuel') {
                if (isNum(this.fuelObd) && Date.now() - this.fuelObdAt < FUEL_STALE_MS) return this.fuelObd / 100;
                return isNum(this.fuelL) ? Math.min(1, this.fuelL / this._tankLitres()) : demo ? 0.62 : null;
            }
            if (name === 'range') return isNum(this.rangeKm) ? this.rangeKm : demo ? 368 : null;
            return isNum(this.ambient) ? this.ambient : demo ? 24 : null;
        }
        if (name === 'torquePct' || name === 'powerPct') {
            // the car's own sport display % while it sends one, else from the crank torque and app.json
            // config.engine's peaks (an M40i makes 500 Nm, 285 kW)
            if (Date.now() - (this.sportAt || 0) < FRESH_MS) {
                const v = name === 'powerPct' ? this.sportPower : this.sportTorque;
                if (isNum(v)) return v;
            }
            const e = this.config.engine || {}, d = this.car.data();
            if (!isNum(d.torque)) return null;
            if (name === 'torquePct') return Math.max(0, d.torque) / (e.torqueNm || 500) * 100;
            return isNum(d.rpm) ? Math.max(0, d.torque) * d.rpm / 9549 / (e.powerKw || 285) * 100 : null;
        }
        if (name === 'mediaPct') { const e = this._mediaElapsed(); return e === null ? null : e / this.media.total * 100; }   // the song's progress
        if (name.indexOf('setupLevel:') === 0) { const s = this._setup(); return s ? SETUP_LEVEL[s[name.slice(11)]] || 0 : 0; }
        const d = this.car.data();
        if (name === 'speed') return isNum(d.speed) ? this._speedNow(d.speed) : null;
        return Object.prototype.hasOwnProperty.call(d, name) ? d[name] : null;
    }

    /**
     * Speed lead (Dec 8 2026, the owner: the cluster themes' speedo still lagged behind the car after 1.5.2's glide). The
     * head unit hands us the speed some time after the car measured it, and only every SPEED_IV ms or so, so a reading is
     * already old when it arrives and older still by the next one. Each reading's trend (km/h per ms, from the readings
     * before it) carries the speed forward from it for up to about one reading interval (60..300 ms), then the lead
     * fades out over the next interval, so the number and the needles keep up while the car speeds up or brakes and
     * settle on the car's own value when it holds a speed. Off with "Smooth gauges" off. Every 30 s of driving the log
     * says how often readings came.
     */
    _speedSample(d, t) {
        const s = this.spLead;
        if (!isNum(d.speed) || !isNum(t)) return;
        if (s.v === null) { s.v = d.speed; s.t = t; return; }
        if (d.speed === s.v) return;                     // an rpm or acceleration sample: no new speed
        this.spChangedAt = Date.now();
        const dt = t - s.t;
        if (dt <= 0) return;
        if (dt > 1000) s.slope = 0;                      // after a gap: no trend yet
        else {
            const inst = Math.max(-SPEED_SLOPE_MAX, Math.min(SPEED_SLOPE_MAX, (d.speed - s.v) / dt));
            s.slope += (inst - s.slope) * 0.6;
            s.iv += (dt - s.iv) * 0.2;
            if (!d.demo && d.speed > 5) { s.n++; s.sum += dt; s.max = Math.max(s.max, dt); }
        }
        s.v = d.speed; s.t = t;
        const now = Date.now();
        // a GPU speed readout (gtext) takes the new reading now, not at the theme clock's next frame (every ~65 ms on the car)
        if (this.client.ready) this.widgets.forEach((x) => { if (x.w.type === 'gtext' && x.ref && x.atlas) this._guard('widget ' + x.w.id, () => this._update(x, now, false)); });
        if (now - s.logAt > 30000) {
            if (s.n >= 20) {
                const cg = this.clkGap, clk = cg && cg.n ? '; theme clock every ' + Math.round(cg.sum / cg.n) + ' ms (longest ' + cg.max + ' ms, '
                    + ({ smooth: 'Smooth', low: 'Low power' }[this.setting('animRate')] || 'Lighter') + (cg.held ? ', ' + cg.held + ' held back' : '') + ')' : '';
                this.log.info('speed readings: every ' + Math.round(s.sum / s.n) + ' ms on average (longest ' + s.max + ' ms), lead up to ' + Math.round(this._speedLeadMs()) + ' ms' + clk);
            }
            if (this.clkGap) { this.clkGap.n = 0; this.clkGap.sum = 0; this.clkGap.max = 0; this.clkGap.held = 0; }
            s.n = 0; s.sum = 0; s.max = 0; s.logAt = now;
        }
    }

    /**
     * The revs carried forward by their trend, as the speed is (the owner, Dec 29 2026: "our rpm is slightly delayed"): BMW's cluster
     * has them straight from the engine, ours some 100 ms later. A reading leads by RPM_LEAD_MS, at most 250 rpm, faded out when no new
     * one comes; nothing at a steady speed or idle. "Smooth gauges" off: the plain reading.
     */
    _rpmSample(d, t) {
        const s = this.rpLead;
        if (!isNum(d.rpm) || !isNum(t)) return;
        if (s.v === null) { s.v = d.rpm; s.t = t; return; }
        if (d.rpm === s.v) { if (t - s.t > 40) s.slope = 0; return; }
        const dt = t - s.t;
        if (dt <= 0) return;
        const inst = Math.max(-12, Math.min(12, (d.rpm - s.v) / Math.max(dt, 10)));      // rpm a ms
        // a turn round (a gear change, off the pedal) drops the old trend at once: no overshoot past it
        s.slope = dt > 400 ? 0 : inst * s.slope < 0 ? inst * 0.4 : Math.abs(inst) < Math.abs(s.slope) ? inst : s.slope + (inst - s.slope) * 0.5;      // (easing off counts at once)
        s.v = d.rpm; s.t = t;
    }
    _rpmNow(raw) {
        const s = this.rpLead;
        if (!isNum(raw) || !s || s.v === null || raw !== s.v || Math.abs(s.slope) < 0.4 || this.setting('smoothGauges') === false) return raw;
        const age = Math.max(0, Date.now() - s.t), L = age <= RPM_LEAD_MS ? RPM_LEAD_MS : Math.max(0, 2 * RPM_LEAD_MS - age);
        return Math.max(0, raw + Math.max(-250, Math.min(250, s.slope * L * Math.min(1, Math.max(0, (Math.abs(s.slope) - 0.4) / 0.6)))));
    }
    _speedLeadMs() { return Math.max(60, Math.min(300, this.spLead.iv * 1.2)); }

    /** The speed to show: `raw` (km/h, the car's last reading) carried forward by its trend (above). */
    /**
     * The whole number a speed reads as, steady: the owner's car at a constant 30 to 31 mph flicked between the two with every
     * reading (every 21 ms; his video, Dec 27 2026). It goes on in the direction it last went 0.1 past the half, and turns back
     * only 0.3 past it: speeding up or slowing down it is as quick as before, holding a speed it stays put.
     */
    _steady(key, v) {
        const m = this.spShown || (this.spShown = {}), s = m[key] || (m[key] = { n: Math.round(v), dir: 0 });
        const d = v - s.n, dir = d > 0 ? 1 : -1;
        if (Math.abs(d) >= 1.5 || Math.abs(d) > (dir === s.dir ? 0.6 : 0.8) || (v < 0.3 && s.n)) { const n = Math.round(v); if (n !== s.n) { s.dir = n > s.n ? 1 : -1; s.n = n; } }
        return s.n;
    }
    _speedNow(raw) {
        const s = this.spLead;
        if (s.v === null || raw !== s.v || !s.slope || this.setting('smoothGauges') === false) return raw;
        const L = this._speedLeadMs(), age = Date.now() - s.t;
        const ext = age <= L ? Math.max(0, age) : age < 2 * L ? L * (1 - (age - L) / L) : 0;
        // holding a speed (under about 0.03 g) the trend is only the readings' own jitter: no lead, full from 0.06 g
        return Math.max(0, raw + s.slope * ext * Math.min(1, Math.max(0, (Math.abs(s.slope) - 0.001) / 0.001)));
    }

    /** Where the red and orange marks start on a rev scale that ends at `max` rpm, as fractions 0..1: red from the
     *  redline, but always covering at least the last 500 rpm (the M40i's scale ends right at its 7000 redline),
     *  orange over the 700 rpm before the red. */
    _redMarks(max) {
        const redFrom = Math.min(this.setting('redline'), max - 500) / max;
        return [redFrom, redFrom - 700 / max];
    }

    /**
     * Where BMW's own redline is, for our redrawings of its clusters (u_cm.z, u_cm.w). The setting ("redline"); left on the 7,000 every
     * car starts with, as BMW has it for this kind of car (carkind.js): 7,200 on an M car (the owner's X3 M, his photos: yellow from
     * 6,700, red from 7,200), 6,500 on another petrol one, 5,000 on a diesel, the last two the same warm or cold.
     * An M car with its engine running has it lower while it is cold. All of it is read off the owner's films of his X3 M's own dash beside
     * the log (a whole cold start on Dec 29 2026, 18:14; his others of Dec 28 and 29 agree):
     *  - it sweeps down to 3,500 as the engine starts, with "Full drive power available shortly" (BMW's message 2131), and stays there
     *    until the engine unit steps its reduction down (KLEINE, 44 s on), then 18 rpm a second from 3,600: 4,070 as the message goes;
     *  - then it settles at 5,000, quickly at first and slower towards it (4,160, 14 s later 4,760, 23 s later 4,990);
     *  - it stays there until the oil passes 58, and goes up with it: 5,110 at 62.5, 5,210 at 64, 5,390 at 65, all of it by 70 (between
     *    those last two a straight line; at 65, five minutes after the start, it was still 5,400);
     *  - with the engine "in order" (IN_ORDNUNG) all of it at once: a warm engine started again never has it lowered (his film of 18:26).
     * With the engine off 7,200 whatever the oil. A higher redline picked by hand is its warm end. (rPMEngineMaximumAllowed is not it:
     * 2,500 with the engine off, 8,150 while
     * BMW's own dash had its red from 3,500.)
     */
    _bmwRed(kind, top) {
        const red = this._carSet('redline') || 7000, oil = this._raw('oil'), t = Date.now();
        const cold = kind === 'm' && !this.car.data().demo && (this._raw('rpm') || 0) > 300, low = cold && this._lowFuel();
        if (!cold) { this.redRunAt = 0; this.redPeak = 0; this.redIdle = true; } else if (this.redIdle) { this.redRunAt = t; this.redIdle = false; }
        // the engine unit lowers nothing: a warm start says so straight away, whatever our oil reading; later on only with the oil warm
        // (it said so for 16 s at oil 30 once, Dec 29 2026)
        const order = cold && this.redOrder && (this.redWarm || (isNum(oil) && oil >= RED_ORDER_OIL));
        const soon = cold && !order && this._ccUp(CC_FULL_POWER_SOON), small = this.redSmallAt ? Math.max(0, (t - this.redSmallAt) / 1000) : 0;
        let now = red;
        if (soon) now = Math.min(red, RED_OIL[0][1], this.redSmallAt ? RED_SMALL + RED_SMALL_UP * small : RED_SOON);
        // (the engine has only just started: the message, or its "in order", is a moment behind the revs)
        else if (cold && !order && isNum(oil) && (this.redSmallAt || t - (this.redRunAt || 0) >= 2000)) {
            let i = 1;
            while (i < RED_OIL.length - 1 && oil > RED_OIL[i][0]) i++;
            const a = RED_OIL[i - 1], b = RED_OIL[i], top1 = isNum(b[1]) ? b[1] : red;
            // it doesn't come down again for a degree less
            now = this.redPeak = Math.min(red, Math.max(this.redPeak || 0, a[1] + (top1 - a[1]) * Math.min(1, Math.max(0, (oil - a[0]) / (b[0] - a[0])))));
        }
        // "Low fuel level. Drive power adjusted": BMW locks an M car's red until it is refuelled, warm oil or not (the owner). Where,
        // differs: 4,480 on Dec 28 2026 at 19:32 (oil 44), 4,150 on Dec 29 from 09:50 (oil 14) to 10:01 (warm). The later one
        if (low) now = Math.min(now, RED_LOW_FUEL);
        const was = this.redLive, dt = Math.max(0, t - (this.redLiveAt || t)) / 1000;          // (however long another cluster showed: BMW's went on meanwhile)
        this.redLiveAt = t;
        const ease = (from, s) => (now - from < 8 ? now : from + (now - from) * (1 - Math.exp(-s / RED_EASE_S)));
        if (!cold || !isNum(was)) this.redLive = now;
        else if (now < was) this.redLive = Math.max(now, was - RED_DOWN * dt);
        else if (order) this.redLive = Math.min(now, was + RED_BACK * dt);                 // (refuelled, warm: BMW's was back at once)
        else if (soon) this.redLive = Math.min(now, was + 80 * dt);
        else this.redLive = ease(was, dt);
        // not drawn since before the message went (another cluster, or this one only just picked): where BMW's has got to by now
        if (cold && !order && !soon && !low && this.redSmallSeen && small < 120 && (!isNum(was) || dt > 3)) this.redLive = ease(Math.min(now, RED_SMALL + RED_SMALL_UP * Math.min(small, RED_SMALL_S)), Math.max(0, small - RED_SMALL_S));
        const step = Math.round(now / 100) * 100;
        if (step !== this.redWas) { if ((this.redSaid = (this.redSaid || 0) + 1) <= 60) this.log.info('redline: to ' + step + ' from ' + (isNum(was) ? Math.round(was) : '?') + ' (oil ' + oil + ', ' + Math.round(this._raw('rpm') || 0) + ' rpm' + (soon ? ', full power soon' : '') + (low ? ', low fuel: ' + this._fuelSaid() : '') + ')'); this.redWas = step; }
        return (this.redDrawn = Math.min(Math.max(this.redLive, 3000), top * 1000 - (kind === 'm' ? 0 : 200)));
    }
    /** The fuel as finely as the car says it, for the log: what BMW's low-fuel lock goes by isn't known yet. */
    _fuelSaid() {
        const f = this._raw('fuel'), l = this.fuelL, r = this.rangeKm;
        return (isNum(f) ? Math.round(f * 1000) / 10 + ' %' : '? %') + (isNum(l) ? ', ' + l + ' l' : '') + (isNum(r) ? ', range ' + r + ' km' : '');
    }
    /** BMW's "Low fuel level. Drive power adjusted" (2039). Its list holds three: a full one without it doesn't say it has gone. */
    _lowFuel() {
        const l = this.ccList;
        if (l) this.fuelLow = l.indexOf(CC_LOW_FUEL_POWER) >= 0 || (this.fuelLow === true && l.every((n) => n > 0 && n < 65534));
        return this.fuelLow === true;
    }
    /** What the engine says of its revs, in the log (each change): to find BMW's own steps. */
    _rpmAllowed(v) {
        if (!v) return;
        const t = [v.rPMEngineMaximumAllowed, v.reductionDownControlRPMDrive2, v.statusEngineRunDrive].join(' ');
        // the engine's own step from its big reduction to the small one: BMW's red sets off with it
        const r = v.reductionDownControlRPMDrive2, order = /^IN_ORD/.test(r), small = /^KLEINE/.test(r) || r === 1;
        this.redWarm = order && (this.redWarm || !this.redSmallAt);              // in order without the small step first: a warm engine
        this.redOrder = order;
        if (!order && !small) { this.redSmallAt = 0; this.redBig = true; } else if (small && !this.redSmallAt) { this.redSmallAt = Date.now(); this.redSmallSeen = !!this.redBig; }
        if (t !== this.rpmSaidT && (this.rpmSaid = (this.rpmSaid || 0) + 1) <= 40) this.log.info('redline: the engine allows ' + (isNum(v.rPMEngineMaximumAllowed) ? v.rPMEngineMaximumAllowed * 50 : '?') + ' rpm, lowered ' + v.reductionDownControlRPMDrive2 + ', running ' + v.statusEngineRunDrive + ', oil ' + this._raw('oil'));
        this.rpmSaidT = t;
    }
    /** BMW's message number n is up (its list of them). */
    _ccUp(n) { return !!this.ccList && this.ccList.indexOf(n) >= 0; }

    /** The scale label nearest the value now: 'speed' (SPEED_SCALE index) or 'rpm' (thousands); null without data. */
    _nearMark(kind) {
        if (kind === 'rpm') { const r = this._raw('rpm'); return isNum(r) ? Math.round(r / 1000) : null; }
        const v = this._raw('speed');
        if (!isNum(v)) return null;
        const us = this.setting('units') === 'us';
        return Math.round(scaleFrac(us ? v * 0.621371 : v, SPEED_SCALE[us ? 'us' : 'metric']) * 8);
    }

    /** The setup rows for the drive mode now, or null before the car has said. */
    _setup() {
        if (!this.driveMode) return null;
        if (this.driveVariant === 'individual') return SETUP.individual;
        return SETUP[this.driveMode === 'sport' && this.driveVariant === 'plus' ? 'sportplus' : this.driveMode];
    }

    /** {{token}} -> display text. */
    _token(tok) {
        const us = this.setting('units') === 'us', usT = this._us('temp'), usP = this._us('pressure');
        const fix = (v, n) => (isNum(v) ? v.toFixed(n) : '--');
        if (tok.indexOf('slot') === 0 && tok.indexOf(':') > 0) {
            const kind = tok.slice(0, tok.indexOf(':')), sn = this.slotSensor(this.activeName, tok.slice(kind.length + 1), this.layoutSlots);
            if (kind === 'slot') return this.sensorValue(sn);
            if (kind === 'slotHead') return sn ? sn.head : '';
            if (kind === 'slotHeadS') return sn ? sn.short || sn.head : '';     // M's slot rows: LAST SHIFT -> SHIFTED
            // the heading with the unit, for a slot with no unit of its own: "FUEL %" (a temperature's ° is on its value)
            if (kind === 'slotHeadU') { const u = sn && !sn.suffix ? this.sensorUnit(sn) : ''; return sn ? sn.head + (u ? ' ' + u : '') : ''; }
            if (kind === 'slotUnit') return this.sensorUnit(sn);
            if (kind === 'slotSuffix') return sn && sn.suffix ? sn.suffix : '';
        }
        if (tok.indexOf('tyreP:') === 0) { const v = this._tyre('p', tok.slice(6)); return isNum(v) ? (usP ? fix(v * 14.5038, 0) : fix(v, 1)) : '--'; }
        if (tok.indexOf('tyreT:') === 0) { const v = this._tyre('t', tok.slice(6)); return isNum(v) ? String(Math.round(usT ? v * 9 / 5 + 32 : v)) : '--'; }
        switch (tok) {
            case 'u:pressure': return usP ? 'psi' : 'bar';
            case 'intake': { const v = this._raw('intake'); return fix(isNum(v) ? (usT ? v * 9 / 5 + 32 : v) : v, 0); }
            case 'boostPeak': { const v = this.boostPeak; return usP ? fix(isNum(v) ? v * 14.5038 : v, 1) : fix(v, 2); }
            case 'run': { const v = this.runs.shown(Date.now()); return isNum(v) ? v.toFixed(this.runs.state === 'run' ? 1 : 2) : '0.00'; }
            case 'runBest': { const v = this.runs.best[us ? 'us' : 'metric']; return v > 0 ? v.toFixed(2) : '-.--'; }
            case 'runState': return this.runs.word();
            case 'runLabel': return us ? '0-60 MPH' : '0-100 KM/H';
            case 'warm': { const o = this._raw('oil'); return isNum(o) ? (o < 80 ? 'WARMING UP' : 'ENGINE WARM') : ''; }
            case 'scLine1': return !this.shows || this.shows.hasPicture() ? '' : this.shows.hasClip() ? (this._parkedNow() ? '' : this.target === 'hud' ? 'VIDEO PLAYS IN PARK' : 'YOUR VIDEO PLAYS IN PARK') : this.target === 'hud' ? 'ADD A PICTURE OR VIDEO' : 'SCAN WITH YOUR PHONE';
            case 'scLine2': return this.shows && (this.shows.hasPicture() || this.shows.hasClip()) ? '' : this.target === 'hud' ? 'Phone tab, centre screen' : 'to send a picture or a video';
            case 'scLine3': return this.shows && (this.shows.hasPicture() || this.shows.hasClip()) || !this.relay ? '' : this.relay.state === 'on' ? 'The car is online' : this.relay.state === 'offline' ? 'Get the car online first' : 'Connecting...';
            case 'badgeRs': return badges.text(this.setting('badge'), false) || '992 GT3 RS';   // the model name alone (X3 M), the theme's own name without one
            case 'badge': return badges.text(this.setting('badge'), this.setting('badgeBMW') === true);
            case 'speed': { const v = this._raw('speed'); return fix(isNum(v) ? this._steady(us ? 'mph' : 'kmh', us ? v * 0.621371 : v) : v, 0); }
            case 'speedMph': { const v = this._raw('speed'); return fix(isNum(v) ? this._steady('mph', v * 0.621371) : v, 0); }   // always mph, whatever the Units setting
            case 'u:speed': return us ? 'MPH' : 'KM/H';
            case 'mediaTitle': return this._mediaOn() ? this.media.title : '';
            // the Lyric HUD: the line being sung (wrapped over two rows), the next one, and what is going on without one
            case 'lyric1': case 'lyric2': case 'lyricNext': case 'lyricInfo': case 'lyricSong': return this._lyricText(tok);
            case 'mediaTitleCaps': return this._mediaOn() ? String(this.media.title).toUpperCase().replace(/[^A-Z0-9-]+/g, ' ').replace(/ +/g, ' ').trim() : '';
            case 'mediaLeftCaps': { const e = this._mediaElapsed(); if (e === null) return ''; const t = Math.max(0, Math.floor(this.media.total - e)); return '-' + Math.floor(t / 60) + ' ' + ('0' + (t % 60)).slice(-2); }   // the Mario font has no colon
            case 'mediaLineCaps': { if (!this._mediaOn()) return ''; const m = this.media; return [m.artist, m.title].filter(Boolean).join(' - ').toUpperCase().replace(/[^A-Z0-9-]+/g, ' ').replace(/ +/g, ' ').trim(); }   // ARTIST - SONG
            case 'mediaArtist': return this._mediaOn() ? this.media.artist : '';
            case 'mediaElapsed': { const e = this._mediaElapsed(); return e === null ? '' : clockOf(e); }
            case 'mediaLeft': { const e = this._mediaElapsed(); return e === null ? '' : '-' + clockOf(this.media.total - e); }
            case 'speed2': { const v = this._raw('speed'); return fix(isNum(v) ? this._steady(us ? 'kmh' : 'mph', us ? v : v * 0.621371) : v, 0); }   // the other unit
            case 'u:speed2Lc': return us ? 'km/h' : 'mph';
            case 'u:speed2': return us ? 'KM/H' : 'MPH';
            case 'oilC': { const v = this._raw('oil'); return fix(v, 0); }          // always °C (Game Boi)
            case 'oil': case 'coolant': { const v = this._raw(tok); return fix(isNum(v) ? (usT ? v * 9 / 5 + 32 : v) : v, 0); }
            case 'boost': { const v = this._raw('boost'); return usP ? fix(isNum(v) ? v * 14.5038 : v, 1) : fix(v, 2); }
            case 'u:boost': return usP ? 'PSI' : 'BAR';
            case 'u:boostLc': return usP ? 'psi' : 'bar';
            case 'holiday': return this.theme.greeting || '';
            case 'greeting': {                  // the HUD's holiday greeting (hud_holiday.js), only while the car stands
                const sp = this.car.data().speed;
                return this.theme.hudGreeting && isNum(sp) && sp < 3 ? this.theme.hudGreeting : '';
            }
            case 'u:temp': return usT ? '°F' : '°C';
            case 'u:speedLc': return us ? 'mph' : 'km/h';
            case 'u:distLc': return us ? 'mi' : 'km';
            case 'u:dist': return us ? 'MI' : 'KM';
            case 'avgSpeed': { const v = this._avgSpeed(); return fix(isNum(v) ? (us ? v * 0.621371 : v) : v, 0); }
            case 'range': { const v = this._raw('range'); return fix(isNum(v) ? (us ? v * 0.621371 : v) : v, 0); }
            case 'ambient': {
                const v = this._raw('ambient');
                if (!isNum(v)) return '--';
                const n = Math.round(usT ? v * 9 / 5 + 32 : v);
                return (n > 0 ? '+' : '') + n;
            }
            case 'u:torque': return us ? 'lb-ft' : 'Nm';
            case 'power': {          // kW from the crank torque and rpm; hp in US units or with the Power setting on hp
                const d = this.car.data(), rpm = this._raw('rpm');
                if (!isNum(d.torque) || !isNum(rpm)) return '--';
                const kw = Math.max(0, d.torque) * rpm / 9549;
                return String(Math.round(this._us('power') ? kw * 1.341 : kw));
            }
            case 'hvSoc': { const v = this._raw('hvSoc'); return isNum(v) ? String(Math.round(v)) : '--'; }
            case 'hyRange': { const v = this._wl().rangeKm; return fix(isNum(v) ? (us ? v * 0.621371 : v) : v, 0); }   // a plug-in hybrid's electric range
            case 'wlState': return this._wl().state;
            case 'wlScale': return this._wl().engine ? 'x1000 rpm' : 'CHARGE       eDRIVE';       // what the right dial's numbers are
            case 'wlBadge': case 'mBadge': { const v = this.setting('mBadge'); return v && v !== 'none' ? v : ''; }   // the model badge (Settings, Cluster: M badge)
            case 'wlMode': {                                                                 // the drive mode in words, a plug-in hybrid's eDrive mode first
                const ph = this._wl().car && this.driveMode !== 'sport' && this.drivePhev;
                return ph ? (this.drivePhev === 'electric' ? 'ELECTRIC' : 'HYBRID') : this._token('mode');
            }
            case 'wlHead': return this._token('mBadge') || (this._wl().car ? 'Plug-in Hybrid' : this._token('modeTitle'));
            case 'fuelPct': { const v = this._raw('fuel'); return isNum(v) ? String(Math.round(v * 100)) : '--'; }
            case 'ambientN': { const v = this._raw('ambient'); return isNum(v) ? String(Math.round(usT ? v * 9 / 5 + 32 : v)) : '--'; }
            case 'ambientH': { const v = this._raw('ambient'); return isNum(v) ? (usT ? String(Math.round(v * 9 / 5 + 32)) : v.toFixed(1)) : '--'; }   // the car's own half degrees
            case 'torque': { const v = this._raw('torque'); return fix(isNum(v) ? (us ? v * 0.737562 : v) : v, 0); }
            case 'torquePct': case 'powerPct': { const v = this._raw(tok); return isNum(v) ? String(Math.min(100, Math.round(v))) : '--'; }
            case 'boostHi': return usP ? '20' : '1.4';
            case 'boostMid': return usP ? '10' : '0.7';
            case 'ampmLc': return this._token('ampm').toLowerCase();
            case 'modeTitle': return this._token('mode').toLowerCase().replace(/(^|[ \-])([a-z])/g, (m, b, c) => b + c.toUpperCase());   // "Sport Plus" (blackletter reads in mixed case)
            case 'gLat': case 'gLong': { const v = this._raw(tok); return isNum(v) ? Math.abs(v).toFixed(2) : '--'; }
            case 'gSide': case 'gFwd': {
                // the car's left / right (gFlipLat: its sign the other way round); brake on top doesn't change the words
                const v = this._raw(tok === 'gSide' ? 'gLat' : 'gLong');
                if (!isNum(v)) return '--';
                const a = Math.abs(v).toFixed(2);
                if (a === '0.00') return a;
                if (tok === 'gFwd') return a + (v > 0 ? ' ACC' : ' BRK');
                return a + ((v > 0) !== (this.setting('gFlipLat') === true) ? ' L' : ' R');
            }
            case 'gBest': return this.gBest.total > 0 ? this.gBest.total.toFixed(2) : '--';
            case 'gMax': return this._gRange(null).toFixed(1);
            case 'rpm': case 'rpm10': return isNum(this.rpmShown) ? String(this.rpmShown) : (tok === 'rpm' ? '--' : '----');
            case 'shiftAt': return String(this._shift().rpm);
            case 'lastShift': return this.score.last ? String(this.score.last.rpm) : '--';
            case 'lastGears': { const l = this.score.last; return l && l.from !== '?' ? l.from + ' > ' + l.to : ''; }
            case 'verdict': return this.score.last ? this.score.last.verdict : '';
            case 'shiftPrompt': return this._shift().now ? 'SHIFT' : '';
            case 'coldNote': {
                const sp = this._shift();
                if (!sp.oilCold) return '';
                return sp.cold ? 'COLD · LIMIT ' + sp.rpm : 'OIL COLD · GO EASY';
            }
            case 'gearnum': {
                const d = this.car.data();
                if (d.stage === 'P' || d.stage === 'R' || d.stage === 'N') return d.stage;
                return isNum(d.gear) && d.gear > 0 ? String(d.gear) : (d.gear === 0 ? 'N' : '-');
            }
            case 'stage': {          // the selector letter alone: P R N, or D / S / M by the shifter programme
                const d = this.car.data();
                return d.stage === 'D' || (!d.stage && isNum(d.gear) && d.gear > 0) ? this._program(d) : (d.stage || '-');
            }
            case 'gearMario': {      // P / R / N, or D: the gear number only in Sport Plus (the manual-shift mode)
                const d = this.car.data();
                if (d.stage === 'P' || d.stage === 'R' || d.stage === 'N') return d.stage;
                const g = isNum(d.gear) && d.gear > 0 ? String(d.gear) : '';
                return this.driveMode === 'sport' && this.driveVariant === 'plus' && g ? g : (d.stage === 'D' || g ? 'D' : '-');
            }
            // BMW's own: P / R / N, D (S in the gearbox's sport programme) with the gear small and faint before it, the gear itself by hand
            case 'gearBmw': {
                const d = this.car.data();
                if (d.stage === 'P' || d.stage === 'R' || d.stage === 'N') return d.stage;
                const g = isNum(d.gear) && d.gear > 0 ? String(d.gear) : '';
                return g && this._byHand(d) ? g : (d.stage || g ? (this._program(d) === 'S' ? 'S' : 'D') : '-');
            }
            case 'gearFaint': {
                const d = this.car.data();
                return (!d.stage || d.stage === 'D') && isNum(d.gear) && d.gear > 0 && !this._byHand(d) ? String(d.gear) : '';
            }
            case 'gearSport': {      // P / R / N; the gear number in Sport (and in manual, M), D otherwise
                const d = this.car.data();
                if (d.stage === 'P' || d.stage === 'R' || d.stage === 'N') return d.stage;
                const g = isNum(d.gear) && d.gear > 0 ? String(d.gear) : '';
                return (this.driveMode === 'sport' || this._program(d) === 'M') && g ? g : (d.stage || g ? 'D' : '-');
            }
            case 'wazeInfo': {       // the Waze view's line while the map isn't in its window: what Maps on cluster says
                const t = this.waze ? this.waze.info().text : 'Maps on cluster isn\'t running';
                return String(t).toUpperCase().replace(/[^ -~°]/g, '');
            }
            case 'wazeHint0': return this._wazeHint() ? 'WAZE' : '';           // BMW's clusters (_wazeHint)
            case 'wazeHint1': return this._wazeLines(26)[0];
            case 'wazeHint2': return this._wazeLines(26)[1] || '';
            case 'wazeHint3': return this._wazeLines(26)[2] || '';
            case 'gearManual': {     // P / R / N, D while the gearbox shifts itself, the gear number in manual (M)
                const d = this.car.data();
                if (d.stage === 'P' || d.stage === 'R' || d.stage === 'N') return d.stage;
                const g = isNum(d.gear) && d.gear > 0 ? String(d.gear) : '';
                return this._program(d) === 'M' && g ? g : (d.stage || g ? 'D' : '-');
            }
            case 'gearInD': {        // the gear number while driving, else nothing (the M "2D")
                const d = this.car.data();
                return (d.stage === 'D' || (!d.stage && isNum(d.gear))) && isNum(d.gear) && d.gear > 0 ? String(d.gear) : '';
            }
            case 'mode': {
                if (!this.driveMode) return '';
                if (this.driveVariant === 'adaptive') return 'ADAPTIVE';
                const base = this.driveMode === 'sport' ? 'SPORT' : this.driveMode === 'eco' ? 'ECO PRO' : 'COMFORT';
                return base + (this.driveVariant === 'plus' ? ' PLUS' : this.driveVariant === 'individual' ? ' INDIVIDUAL' : '');
            }
            case 'gear': {
                const d = this.car.data();
                if (d.stage === 'P' || d.stage === 'R' || d.stage === 'N') return d.stage;
                const g = isNum(d.gear) && d.gear > 0 ? String(d.gear) : '';
                return d.stage === 'D' ? this._program(d) + g : g;
            }
            case 'tripDist': { const v = this.tripKm * (us ? 0.621371 : 1); return v < 99.95 ? v.toFixed(1) : String(Math.round(v)); }      // this drive's distance
            case 'dayName': return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][this._now().getDay()];
            case 'dayMonth': { const d = this._now(); return d.getDate() + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()]; }
            case 'time': case 'ampm': {
                const now = this._now();
                const h = now.getHours(), m = now.getMinutes();
                if (tok === 'ampm') return this.setting('clock') === '12h' ? (h < 12 ? 'AM' : 'PM') : '';
                if (this.setting('clock') === '24h') return pad2(h) + ':' + pad2(m);
                return ((h % 12) || 12) + ':' + pad2(m);
            }
            default:
                if (tok.indexOf('lin:') === 0) { const i = Number(tok.slice(4)); return isNum(i) ? String(i * (us ? 20 : 30)) : ''; }   // Showcase's even scale: 0..200 mph, 0..300 km/h
                if (tok.indexOf('spd:') === 0) { const v = SPEED_SCALE[us ? 'us' : 'metric'][Number(tok.slice(4))]; return v === undefined ? '' : String(v); }   // speed scale labels
                if (tok.indexOf('wlRow:') === 0) {
                    // Wasteland's three rows, one set of text boxes for both kinds of car: "wlRow:<row><I icon, V value, L label, M second label>"
                    const car = this._wl().car, q = tok.slice(6);
                    const t = car ? { '1I': 'B', '1V': '{{hvSoc}} %', '1L': 'Battery', '2I': 'E', '2V': '{{hyRange}} {{u:distLc}}', '2L': 'Electric range', '3I': 'F', '3V': '{{range}} {{u:distLc}}', '3L': 'Total range', '3M': 'Fuel {{fuelPct}} %' }
                        : { '1I': 'F', '1V': '{{fuelPct}} %', '1L': 'Fuel', '2I': 'T', '2V': '{{oil}} {{u:temp}}', '2L': 'Oil', '3I': 'R', '3V': '{{range}} {{u:distLc}}', '3L': 'Range', '3M': 'to empty' };
                    return this._resolve(t[q] || '');
                }
                if (tok.indexOf('wlTab:') === 0) return (this._wl().car ? ['ELECTRIC', 'HYBRID', 'SPORT'] : ['ECO PRO', 'COMFORT', 'SPORT'])[Number(tok.slice(6))] || '';
                if (tok.indexOf('temp:') === 0) { const c = Number(tok.slice(5)); return isNum(c) ? String(usT ? Math.round((c * 9 / 5 + 32) / 10) * 10 : Math.round(c)) : '--'; }   // gauge labels: °F to the 10
                if (tok.indexOf('setup:') === 0) { const s = this._setup(); return s ? s[tok.slice(6)] || '' : '--'; }
                if (tok.indexOf('signal:') === 0) { const v = this._raw(tok.slice(7)); return isNum(v) ? (Math.round(v * 10) / 10).toString() : '--'; }
                return '{{' + tok + '}}';
        }
    }

    /** The fuel tank's size in litres: the "tankLitres" setting, else config.tankLitres (the car sends litres only). */
    _tankLitres() {
        const s = this.ctx.settings.item('tankLitres') ? this.setting('tankLitres') : null;
        return isNum(s) && s > 0 ? s : (this.config.tankLitres || 65);
    }

    /**
     * Local time. The head unit's clock runs on UTC (issues #6, #8: the clock 5 to 7 hours ahead), so the "timeZone"
     * setting wins (minutes from UTC, or a named zone that follows its own daylight saving: shared/tz.js;
     * TZ_AUTO = the unit's own), then config.utcOffsetMinutes.
     */
    _now() {
        const setting = this.ctx.settings.item('timeZone') ? this.setting('timeZone') : TZ_AUTO;
        const zoned = tz.offset(setting);            // a fixed offset, or a named zone with its daylight saving
        const off = isNum(zoned) ? zoned : this.config.utcOffsetMinutes;
        if (!isNum(off)) return new Date();
        const d = new Date(Date.now() + off * 60000);
        return { getHours: () => d.getUTCHours(), getMinutes: () => d.getUTCMinutes(), getDay: () => d.getUTCDay(), getDate: () => d.getUTCDate(), getMonth: () => d.getUTCMonth() };
    }

    /** Today's local date { y, m (1..12), d } by the same time zone as the clock (_now). */
    _localDate() {
        const setting = this.ctx.settings.item('timeZone') ? this.setting('timeZone') : TZ_AUTO;
        const zoned = tz.offset(setting);
        const off = isNum(zoned) ? zoned : this.config.utcOffsetMinutes;
        if (!isNum(off)) { const n = new Date(); return { y: n.getFullYear(), m: n.getMonth() + 1, d: n.getDate() }; }
        const n = new Date(Date.now() + off * 60000);
        return { y: n.getUTCFullYear(), m: n.getUTCMonth() + 1, d: n.getUTCDate() };
    }

    /**
     * Where sunrise and sunset are worked out (the Auto theme, Night colours): config.location if a layout author set
     * one, else the middle of the zone the "timeZone" setting names (shared/tz.js), else the middle of the US.
     */
    _sunPlace() {
        const c = this.config.location;
        if (c && isNum(c.lat) && isNum(c.lon)) return [c.lat, c.lon];
        const setting = this.ctx.settings.item('timeZone') ? this.setting('timeZone') : TZ_AUTO;
        const p = tz.place(isNum(setting) && setting !== TZ_AUTO ? setting : this.config.utcOffsetMinutes);
        return p ? [p.lat, p.lon] : [tz.FALLBACK.lat, tz.FALLBACK.lon];
    }

    /**
     * Where the weather is for, when the owner hasn't sent the phone's location: a layout author's config.location, or the
     * middle of a zone the owner picked in "timeZone". Nothing else (no guess from the clock's offset, no fallback): the
     * owner's car, Dec 11 2026, with "timeZone" on Automatic showed the middle of the US's clear night (shooting stars)
     * in the Game Boi box on a UK morning. Unknown, the theme shows no weather.
     */
    /**
     * "Measure cluster memory" (memCheck), parked only: mem_probe.js measures the room left in cluster-render's pixel
     * memory, how it counts an asset and how soon a drop frees memory, with what this process holds, into the log; then
     * the switch goes off again. Any of our layers refused for memory while it ran: built again.
     */
    _memCheck() {
        const off = () => this._guard('memCheck off', () => this.ctx.settings.set('memCheck', false));
        if (this.memChecking) return;
        if (!memProbe || !memProbe.probe) { this.log.warn('memory check: not in this build'); return off(); }
        if (!this._parkedSlow()) { this.log.warn('memory check: only while parked'); return off(); }
        this.memChecking = true;
        const t0 = Date.now(), before = this.memRefusals || 0;
        this.log.info('memory check: starting (a few seconds; nothing is drawn)');
        memProbe.probe({ ClusterRender, app: this.ctx.spec.id, socketPath: this.socketPath, target: this.target, log: this.log, stillOk: () => this._parkedSlow() })
            .then((r) => {
                this.log.info(memProbe.describe(r) + ' (' + (Date.now() - t0) + ' ms)');
                if ((this.memRefusals || 0) > before) { this.log.info('memory check: a layer of ours was refused while it ran: building again'); this._rebuild(); }
            })
            .catch((e) => this.log.warn('memory check: ' + e.message))
            .then(() => { this.memChecking = false; off(); });
    }
    /** The screen test shows now (setting screenTest; both engines read the one setting). */
    _testing() { return !!this.ctx.settings.item('screenTest') && this.setting('screenTest') === true && this.layouts.has('screentest'); }
    /**
     * "Screen test grid" (screenTest; the owner, Dec 24 2026, for a customer's 1 Series, whose cluster is 10.25" where every
     * theme was made for the 12.3" one): numbered lines over BMW's own cluster and over the HUD, at the real pixels (the HUD's
     * Position isn't applied), so one photo shows which part of each screen the driver sees. It comes before the picked theme,
     * the HUD being off and Waze's window; the switch goes off by itself after SCREEN_TEST_MS, when a theme is picked, and at
     * the app's start (main.js). What the car says about its screens goes in the log with it.
     */
    _screenTest() {
        clearTimeout(this.screenTestT); this.screenTestT = null;
        const on = this._testing();
        if (this.target === 'panel') {
            this.log.info('screen test: ' + (on ? 'on for ' + Math.round(SCREEN_TEST_MS / 1000) + ' s (lines every 50 px; each 100 px square named, C12 = x 1200 y 200; drawn at ' + this.size.join('x') + ' on the cluster, down to y 660, and 800x480 on the HUD)' : 'off'));
            if (on) {
                this.log.info('screen test: the car says ' + (this.carScreensLine || 'nothing about its screens yet') + '; drive mode ' + (this.driveMode || 'not known'));
                this.screenTestT = setTimeout(() => this._guard('screen test off', () => { if (this._testing()) this.ctx.settings.set('screenTest', false); }), SCREEN_TEST_MS);
                if (this.screenTestT.unref) this.screenTestT.unref();
            }
        }
        if (this._layoutName() !== this.activeName) this._rebuild();
    }
    _weatherPlace() {
        const c = this.config.location;
        if (c && isNum(c.lat) && isNum(c.lon)) return [c.lat, c.lon];
        const setting = this.ctx.settings.item('timeZone') ? this.setting('timeZone') : TZ_AUTO;
        const z = isNum(setting) && tz.ZONES[setting];
        return z ? [z[3][0], z[3][1]] : null;
    }
    _resolve(template) { return String(template).replace(/\{\{([a-zA-Z0-9:]+)\}\}/g, (_, t) => this._token(t)); }

    /* ---------------- layers ---------------- */

    /** pick: only another cluster was asked for (nothing else about this one changed). */
    _rebuild(pick) {
        if (this.doorsT && !this.doorsGo && pick !== true) this.doorsOther = true;
        if (this._guardYes('doors', () => this._doorsFirst())) return;
        this._guard('rebuild', () => this._rebuildInner());
        this._guard('doors', () => this._doorsRest());
        this._guard('day', () => { this.dayKey = this._dayKey(); });
        this.builtAt = Date.now();
        this._status();
        if (memTidy) memTidy.soon((this.target === 'panel' ? 'the cluster' : 'the HUD') + ' built (' + (this.activeName || this._layoutName()) + ')');
    }

    _guardYes(name, fn) { let r = false; this._guard(name, () => { r = fn() === true; }); return r; }
    /**
     * One of BMW's clusters picked over another: the M stripes shut first, over the live one, and only then is the next one built
     * (that holds this loop up for a few tenths of a second: the doors would stop half way). true: they are on their way, the build
     * follows by itself, of whatever is picked by then.
     */
    _doorsFirst() {
        const next = this._layoutName();
        if (this.doorsT) {
            if (this.doorsGo || !this.client.ready || this.vstate.drop() || this.vstate.hold()) { clearInterval(this.doorsT); this.doorsT = null; return false; }
            return true;
        }
        // (the doors shut already, waiting to open: built behind them as they are; opening: shut again from where they are)
        if (this.cover && !this.cover.t0) return false;
        if (this.target !== 'panel' || !this.mst || !this.client.ready || next === this.activeName || !REVEAL_SET[next] || !REVEAL_SET[this.activeName] || this.ghost || this.asideHid || this.asideTo !== undefined
            || !this.widgets.size || !(this.targetState && this.targetState.state === 'shown') || this.setting('intro') === false || this.fxWelcome || this.vstate.drop() || this.vstate.hold() || !this.mst.shut()) return false;
        const at = Date.now();
        clearInterval(this.coverT); this.cover = null;
        this.doorsOther = false; this.doorsFrom = this.activeName;
        global.ANIMOTION_OPENING = at + 1500;                      // (the centre screen's page waits: page.js)
        this.doorsT = setInterval(() => this._guard('doors', () => {
            const now = Date.now();
            if (!this.mst.covered(now) && now - at < 1500) return;
            // picked back meanwhile, and nothing else changed: the one that is up is the one wanted (his log of Dec 30 2026, 10:27:51:
            // built again for nothing, beside its own pictures, and the renderer full)
            if (this._layoutName() === this.activeName && !this.doorsOther && this._themeFine()) {
                clearInterval(this.doorsT); this.doorsT = null;
                this.log.info('change: back to ' + this.activeName + ', still up');
                this._coverOpen({ since: at, name: this.activeName, gap: 0, quick: true });
                return;
            }
            if (this.routeCards) this.routeCards.drop();              // (their room for the next cluster's picture)
            this.doorsGo = true;
            try { this.pickedAt = at; this._rebuild(); } finally { this.doorsGo = false; this.pickedAt = 0; }
        }), 16);
        return true;
    }
    /**
     * A build is done and the doors are shut with no change of two clusters behind them (no room for both, or built again): they open
     * once this one is all there (_builtUp). The one animation: it had been the doors' and the curtain's on top of each other (his log of
     * Dec 30 2026, 10:27:41 and 10:28:11, ID7 to Track).
     */
    _doorsRest() {
        const m = this.mst;
        if (!m || m.phase !== 'shut' || this.ghost || (this.doorsT && !this.doorsGo) || this.asideHid || this.asideTo !== undefined) return;
        if (!REVEAL_SET[this.activeName] || !this.widgets.size) { clearInterval(this.coverT); this.cover = null; m.off(); return; }
        const c = this.cover;
        this._coverOpen({ since: c ? c.since : this.pickedAt || Date.now(), name: c ? c.from : this.doorsFrom || this.activeName, gap: 0, quick: true, wait: true });
    }
    /** Every layer of the cluster just built shows, its picture too (which the service has waiting first, then shown). */
    _builtUp(c, now) {
        if (this.memRetryT || !this.client.ready) return false;
        let sky = null, up = true;
        this._layerRefs().forEach((q) => { const st = this.layerStates.get(q.key); if (!st || st.state !== 'shown') up = false; });
        this.widgets.forEach((x) => { if (REVEAL_TYPES[x.w.type]) sky = this.layerStates.get(x.ci + ':' + x.ref); });
        if (sky && sky.state === 'waiting') c.waited = true;
        return up && !!sky && (c.waited || now - c.at > 700);
    }

    /* ---- BMW's change between its clusters (REVEAL_SET): the last theme stays up, live, while the next one's layers and
     * picture (3.5 MB, about a second behind the car's upload limit) are made unseen over it; then the next one opens from the
     * middle and the last one's layers and pictures go. ---- */
    /** A switch is about to be built. 'new': this theme's layers were set aside to stay up (nothing to drop); 'kept': the ones
     *  set aside before stay (the pick changed again before the opening began); false: an ordinary build. */
    _revealBegin(next) {
        const g = this.ghost;
        const can = this.target === 'panel' && !!REVEAL_SET[next] && this.setting('intro') !== false && !this.fxWelcome;
        if (this.spare && this.activeName && next !== this.activeName && this.spare.name !== next) this._spareDrop('');
        // (too big beside the one still up, as M Hybrid was: the curtain, before the renderer refuses it: a refusal counted
        // against the change being waited for, and put ID8 and Track under the curtain until the next start)
        const nart = g && !g.t0 && can && next !== g.name ? BS.artSize(hudData, REVEAL_SET[next]) : null;
        const need2 = g ? g.held + (nart ? nart.w * nart.h * 2 : 0) + sheetRoom(next) : 0;
        if (g && !g.t0 && can && need2 < (this.revealCap || REVEAL_BYTES) && !(this.revealNo && this.revealNo.has(this._pair(g.name, next)))) {
            g.need = need2;
            this.log.info('change: ' + next + ' instead'); g.since = g.picked = Date.now(); g.done = 0; g.waited = false; g.quick = next === g.name;
            g.cover = !!this.mst && this.mst.shut();
            if (g.quick) this._assetsBack(g.assets);          // back to the one still up: its own pictures
            else g.assets.forEach((a) => { if (a.m.get(a.k) === a.v) a.m.delete(a.k); });          // and away from it again: they stay its own
            return 'kept';
        }
        if (g) this._revealEnd('built again');
        // an ordinary build after all: a picture still loaded for it is used, not sent again
        const plain = () => { if (this.spare && this.spare.name === next) { this._assetsBack(this.spare.assets); this.spare = null; } return false; };
        if (!can || !REVEAL_SET[this.activeName] || next === this.activeName || !this.widgets.size || !(this.targetState && this.targetState.state === 'shown')) return next === this.activeName ? false : plain();
        // both pictures in the renderer's memory together (each counted twice, as its images are): sure not to fit, the curtain
        const art = BS.artSize(hudData, REVEAL_SET[next]), spare = this.spare;       // (the spare's is in there already)
        const own = this._heldBytes() - (spare ? spare.assets.reduce((n, a) => n + (art ? art.w * art.h * 2 : 0), 0) : 0), need = own + (art ? art.w * art.h * 2 : 0) + sheetRoom(next);
        if (need >= (this.revealCap || REVEAL_BYTES) || (this.revealNo && this.revealNo.has(this._pair(this.activeName, next)))) { this.log.info('change: ' + mib(need) + ' for both, more than the renderer has: one after the other'); return plain(); }
        const use = this._assetsOf(next), old = [];
        const mine = (k) => use.has(String(k));
        this.atlases.forEach((a, k) => {
            const p = String(k).split(':'), keep = p[1] === 'g' ? use.has(p[0] + ':g:' + p[2] + ':' + p[3]) : mine(k);
            if (!keep) { if (a.ref) old.push({ c: a.c, ref: a.ref, m: this.atlases, k, v: a }); this.atlases.delete(k); }
        });
        [this.bsTex, this.gbTex, this.marioTex, this.gEnvTex].forEach((m) => { if (m) Array.from(m.keys()).forEach((k) => {
            if (mine(k)) return;
            const ref = m.get(k), c = this.clients[Number(String(k).split(':')[0]) || 0];
            if (ref && c) old.push({ c, ref, m, k, v: ref });
            m.delete(k);
        }); });
        if (spare) { this._assetsBack(spare.assets); this.spare = null; }
        const refs = this._layerRefs(), counts = {};
        refs.forEach((r) => { counts[r.ci] = (counts[r.ci] || 0) + 1; });
        this.ghost = { name: this.activeName, theme: this.theme, widgets: this.widgets, refs, counts, assets: old, since: Date.now(), picked: this.pickedAt || Date.now(), t0: 0, asked: 0, askAt: 0, done: 0, waited: false, quick: !!spare, need, held: own, box: this._revealBoxes() };
        this._holdOthers();
        global.ANIMOTION_OPENING = Date.now() + REVEAL_WAIT_MS + REVEAL_MS + 200;       // (the centre screen's page waits: page.js)
        clearInterval(this.coverT); this.cover = null;             // (picked again while the doors opened: they shut from there)
        this.ghost.cover = !!this.mst && this.mst.shut();
        this.widgets = new Map();
        this.mapWinF = 0;
        clearInterval(this.revealT);
        this.revealT = setInterval(() => this._guard('change', () => this._revealStep()), 16);
        this.log.info('change: ' + this.activeName + ' stays while ' + next + ' is made (' + mib(need) + ' of picture memory for both' + (spare ? ', its picture still loaded' : '') + ')');
        return 'new';
    }
    /** A widget cut by the opening itself, in its shader (u_rv): BMW's clusters' pictures and their GPU speed readouts. */
    _revealed(w) { return !!REVEAL_TYPES[w.type] || (w.type === 'gtext' && this.target === 'panel' && !!REVEAL_SET[this.activeName]); }
    /** What this process holds of the renderer's picture memory, counted twice as it does. */
    _heldBytes() { let n = 0; ClusterRender.all().forEach((c) => { const q = c.memBytes(); n += (q.images + q.assets) * 2; }); return n; }
    /** Pictures and number sheets set aside, back where the build looks for them. */
    _assetsBack(list) { list.forEach((a) => { if (!a.m.has(a.k)) a.m.set(a.k, a.v); }); }
    /**
     * Waze's videos (its map in the cluster and on the HUD) held to a few pictures a second while the next cluster's is sent and
     * the change opens: a shown layer's others_fps, on the last cluster's own picture, so it ends with that layer.
     */
    _holdOthers() {
        if (this.noHold) return;
        const x = Array.from(this.ghost.widgets.values()).find((v) => REVEAL_TYPES[v.w.type] && v.c && v.ref && v.c.othersFps);
        if (x) x.c.set(x.ref, { others_fps: REVEAL_HOLD_FPS });
    }
    /** The last cluster's pictures, kept loaded for going back while there is room, and dropped again. */
    _spareKeep(name, assets) {
        const all = ClusterRender.all().length, held = this._heldBytes();
        if (!all || !assets.length || this.noSpare) return false;
        if (held + SPARE_ROOM > PIXEL_BYTES) { this.log.info('change: ' + name + '\'s picture let go (' + mib(held) + ' held in all: no room to keep it)'); return false; }
        this.spare = { name, assets };
        this.log.info('change: ' + name + '\'s picture stays loaded (' + mib(held) + ' held in all)');
        return true;
    }
    _spareDrop(why) {
        const sp = this.spare;
        if (!sp) return;
        this.spare = null;
        sp.assets.forEach((a) => { if (a.c && a.m.get(a.k) !== a.v) a.c.drop(a.ref); });
        if (why) this.log.info('change: ' + sp.name + '\'s picture let go (' + why + ')');
    }
    /** The layers now up but the picture: { c, ref, d } with d how far from the panel's middle each one's own middle is. */
    _revealBoxes() {
        const out = [], seen = new Set();
        this.widgets.forEach((x) => {
            const k = x.ci + ':' + x.ref;
            if (!x.c || !x.ref || seen.has(k) || x.rv) return;
            seen.add(k);
            const b = x.sheet || x.w;
            out.push({ c: x.c, ref: x.ref, d: Math.abs(slantOf(b.x + b.w / 2, b.y + b.h / 2)), o: -1 });
        });
        return out;
    }
    _revealRoom(plan) { const g = this.ghost.counts; return this._connCounts(plan).every((n, ci) => n + (g[ci] || 0) <= LAYER_BUDGET); }
    /** The renderer's status while waiting: the new picture written? ("asset 234 r8 1920x1890 of custom_allinone on panel: 1 writes, ...") */
    _revealStatus(text) {
        const a = BS.artSize(hudData, REVEAL_SET[this.activeName]);
        if (!a) return;
        const m = new RegExp('^asset \\d+ r8 ' + a.w + 'x' + a.h + ' of ' + this.client.app.replace(/[^\w-]/g, '') + ' on panel: (\\d+) writes', 'gm');
        // (every one of that size: the last theme's own is listed too when the pick went back to it)
        const n = []; let q;
        while ((q = m.exec(String(text)))) n.push(+q[1]);
        if (n.length) { this.ghost.told = true; if (!this.ghost.done && n.every((w) => w > 0)) this.ghost.done = Date.now(); }
    }
    _revealReady(now) {
        const g = this.ghost, wait = now - g.since;
        if (wait > REVEAL_WAIT_MS) return true;
        let sky = null, up = true;
        this._layerRefs().forEach((q) => { const st = this.layerStates.get(q.key); if (!st || st.state !== 'shown') up = false; });
        this.widgets.forEach((x) => { if (REVEAL_TYPES[x.w.type]) sky = this.layerStates.get(x.ci + ':' + x.ref); });
        if (!g.done) {
            // the service says it of the layer itself: waiting (for its picture), then shown. Its status, asked on the connection
            // the picture isn't in the way on, says it too (asked on the picture's own, 1.9.164, the answer came after the picture:
            // the change gave up asking at 1.7 s and opened on a picture not there yet)
            if (sky && sky.state === 'waiting') g.waited = true;
            else if (sky && sky.state === 'shown' && (g.waited || g.quick)) g.done = now;
            if (!g.done && now - g.askAt > 150 && g.asked < 3) { g.askAt = now; g.asked++; (this.clients[1] && this.clients[1].ready ? this.clients[1] : this.client).status(); }
        }
        if (g.cover && !this.mst.covered(now)) return false;      // the doors shut first
        if (g.done) return up || now - g.done > 300;
        // a renderer whose status doesn't list the pictures: by the upload limit seen on the car (3.5 MB/s at the least)
        return !g.told && !g.waited && wait > 1700 && this.client.backlog() === 0;
    }
    /** The opening in the cut layers' shaders, run by the service on its own clock: from here it moved about 15 times a second on
     *  the owner's car (Dec 28 2026), whenever this loop came round. rvStep: a service that won't; then from here as before. */
    _revealRun() {
        const g = this.ghost, r3 = (v) => Math.round(v * 1000) / 1000;
        const keys = (last) => { const out = []; for (let i = 0; i <= REVEAL_KEYS; i++) { const h = r3(revealAt(i / REVEAL_KEYS)); out.push([Math.round(i * REVEAL_MS / REVEAL_KEYS), last ? 0 : r3(1 - h), last ? h : 0, 0, 0]); } return out; };
        const run = (x, last) => { if (x.rv && x.c && x.ref) x.rvA = this.rvStep ? 0 : x.c.animate(x.ref, { property: 'uniform', name: 'u_rv', keys: keys(last), interp: 'linear' }); };
        g.widgets.forEach((x) => run(x, true));
        this.widgets.forEach((x) => run(x, false));
    }
    /** The change is opening now: nothing else of ours is drawn meanwhile (0.6 s; the centre screen's page not since the pick, page.js). */
    _opening() { return (!!this.ghost && this.ghost.t0 > 0) || (!!this.cover && this.cover.t0 > 0) || this.asideHid === true || this._striped(); }
    /**
     * BMW's stripes are over the cluster (the doors, or the opening's): its values wait, at most STRIPED_MS. Each one that changes has the
     * whole picture drawn again (72 to 80 ms on the bench's X3 M, the stripes 7), and the stripes stood still for that long.
     */
    _striped() {
        const m = this.mst, now = Date.now(), f = this.fx;
        if (m && m.phase && now - m.at < STRIPED_MS) return true;
        return !!f && f.mode === 'opening' && !!REVEAL_SET[this.activeName] && now - f.t0 < STRIPED_MS;
    }
    /** Its values as they are now, once: just before it is uncovered. */
    _valuesNow() { const now = Date.now(); this.widgets.forEach((x) => this._guard('widget ' + x.w.id, () => this._update(x, now, false))); }
    /** Under the doors the next cluster is up: they open once its page is painted and Waze's map is in it (or it has been long enough). */
    _coverOpen(g) {
        clearInterval(this.coverT);
        const c = this.cover = { at: Date.now(), t0: 0, since: g.picked || g.since, from: g.name, gap: g.gap || 0, least: g.quick ? COVER_LEAST_MS : COVER_NEW_MS, wait: !!g.wait, upAt: 0, waited: false };      // (a picture just sent: a little longer, it must stand there when they part)
        global.ANIMOTION_OPENING = c.at + (c.wait ? COVER_WAIT_MS : 0) + COVER_MOST_MS + ST_OPEN_MS + 200;
        this.coverT = setInterval(() => this._guard('change', () => this._coverStep()), 16);
    }
    _coverStep() {
        const c = this.cover, now = Date.now();
        if (!c || c.t0) return;
        if (c.wait && !c.upAt) {
            if (now - c.at < COVER_WAIT_MS && !this._builtUp(c, now)) return;
            c.upAt = now;
            if (this.mapWinCfg && this.setting('mapUp') === true) this.mapQuick = now;       // the map straight in (_mapStep)
            if (this.mapLayout) this._guard('map after the change', () => this._wazeWant());
            if (this.menu) this._guard('menu after the change', () => this.menu.tick());
        }
        const up = now - (c.upAt || c.at);
        if (up < c.least) return;
        const map = this.mapQuick > 0 && this._mapGoal(), page = !!this.menu && this.menu.veiled === true && this.menu.active();
        if ((map || page) && up < COVER_MOST_MS) { this._mapStep(); return; }
        this._valuesNow();
        c.t0 = now;
        clearInterval(this.coverT);
        global.ANIMOTION_OPENING = now + 3000;                    // (at most: they say when they are gone)
        this.log.info('change: ' + c.from + ' to ' + this.activeName + ' opens after ' + (now - c.since) + ' ms, covered' + (map ? ', the map not there yet' : '') + (c.gap > 60 ? ' (held up ' + c.gap + ' ms at a time)' : ''));
        this.mst.open(() => {
            if (this.cover !== c) return;
            this.cover = null;
            global.ANIMOTION_OPENING = Date.now() + 100;
            this.log.info('change: open after ' + (Date.now() - now) + ' ms');
        });
    }
    _revealStep() {
        const g = this.ghost, now = Date.now();
        if (!g) { clearInterval(this.revealT); this.revealT = null; return; }
        if (g.at) g.gap = Math.max(g.gap || 0, now - g.at);
        g.at = now;
        if (!this.client.ready) return;
        if (!g.t0) {
            if (!this._revealReady(now)) return;
            this.widgets.forEach((x) => this._guard('widget ' + x.w.id, () => this._update(x, now, false)));       // its values as they are now
            if (g.cover) {          // under the doors: the next one up, the last one gone, its map and page to their places, then open
                this._revealBoxes().forEach((l) => l.c.set(l.ref, { opacity: 1 }));
                this._revealEnd();
                this._coverOpen(g);
                return;
            }
            g.t0 = now; g.fresh = this._revealBoxes();
            this._revealRun();
            this.log.info('change: ' + g.name + ' to ' + this.activeName + ' opens after ' + (now - g.since) + ' ms' + (g.gap > 60 ? ' (held up ' + g.gap + ' ms at a time)' : ''));
        }
        const f = Math.min(1, (now - g.t0) / REVEAL_MS), h = revealAt(f), half = revealHalf(h);
        if (this.rvStep) {
            const v = Math.round((1 - h) * 1000) / 1000;
            this.widgets.forEach((x) => { if (x.rv && x.ref) x.c.uniform(x.ref, 'u_rv', [v, 0, 0, 0], { type: 'vec4' }); });
            g.widgets.forEach((x) => { if (x.rv && x.ref) x.c.uniform(x.ref, 'u_rv', [0, 1 - v, 0, 0], { type: 'vec4' }); });
        }
        const at = (d) => (half > d ? 1 : 0);             // (swapped as the stripes pass over it)
        const send = (l, v) => { if (l.o !== v) { l.o = v; l.c.set(l.ref, { opacity: v }); } };
        g.fresh.forEach((l) => send(l, f >= 1 ? 1 : at(l.d)));
        g.box.forEach((l) => send(l, f >= 1 ? 0 : 1 - at(l.d)));
        if (this.menu && this.menu.veil && half > this.menu.fromMiddle()) this.menu.veil();
        if (now - g.t0 >= REVEAL_MS + (this.rvStep ? 0 : 40)) this._revealEnd();       // (a little over: the service began a moment later)
    }
    /** The change is over (or given up: why): the new theme all there, the last one's layers gone (its pictures too, unless there
     *  is room to keep them), the map and the menu to their new places. */
    _revealEnd(why) {
        const g = this.ghost;
        if (!g) return;
        this.ghost = null;
        clearInterval(this.revealT); this.revealT = null;
        global.ANIMOTION_OPENING = 0;
        // (given up with the doors shut: they stay, and open over what is built next: _doorsRest)
        if (this.mst && !(g.cover && (!why || this.mst.phase === 'shut'))) this.mst.off();
        // all shown, said plainly, then the opening ended (the client would run it again after a reconnect)
        this.widgets.forEach((x) => {
            if (!x.rv || !x.ref) return;
            x.c.uniform(x.ref, 'u_rv', [0, 0, 0, 0], { type: 'vec4' });
            if (x.rvA) { x.c.stop(x.ref, x.rvA); x.rvA = 0; }
        });
        if (why) {
            this.log.info('change: cut short (' + why + ')');
            this._revealBoxes().forEach((l) => l.c.set(l.ref, { opacity: 1 }));
        }
        g.refs.forEach((r) => { if (r.c) r.c.drop(r.ref); });
        // its picture may stay loaded; the rest (its number sheet: 0.1 to 0.35 MB, sent again in no time) goes either way
        const left = g.assets.filter((a) => a.c && a.m.get(a.k) !== a.v), big = left.filter((a) => a.m === this.bsTex);        // (not one in use again: picked back before it opened)
        left.forEach((a) => { if (a.m !== this.bsTex) a.c.drop(a.ref); });
        if (why || !this._spareKeep(g.name, big)) big.forEach((a) => a.c.drop(a.ref));
        if (!why && this.mapWinCfg && this.setting('mapUp') === true) this.mapQuick = Date.now();       // the map straight in (_mapStep)
        if (this.mapLayout && !why) this._guard('map after the change', () => this._wazeWant());
        if (this.menu && !why) this._guard('menu after the change', () => this.menu.tick());
    }
    /**
     * One of BMW's clusters of ours makes room for BMW's own station and media lists (oem_aside.js: the steering wheel's scroll wheel,
     * on a car that shows them on the cluster): the doors shut, every layer hides (kept made: nothing is sent again), BMW's own dash
     * shows with its list; the same the other way once the list has closed. Nothing of ours is drawn meanwhile (_opening).
     */
    _asideCluster(on) {
        if (on === (this.asideTo === undefined ? this.asideHid === true : this.asideTo)) return;
        clearInterval(this.asideT);
        this.asideTo = on;
        const swap = () => {
            clearInterval(this.asideT);
            this.asideTo = undefined;
            if (on) {
                this.asideHid = true;
                this._asideVeil(true);
                if (this.fx) this.fx.sync();          // (its weather and its curtain go too)
                if (this.mst) this.mst.off();
                return;
            }
            this.asideHid = false;
            this._asideVeil(false);
            if (this.fx) this.fx.sync();
            const now = Date.now();
            this.widgets.forEach((x) => this._guard('widget ' + x.w.id, () => this._update(x, now, true)));
            if (doors) this.asideT = setTimeout(() => { this.mst.open(); }, 200);
        };
        // (BMW's looks behind the M stripes; any other theme at once: its own curtain takes seconds, the list is wanted now)
        const doors = !!REVEAL_SET[this.activeName] && this.setting('intro') !== false && !!this.mst && this.mst.shut();
        if (!doors) { swap(); return; }
        const since = Date.now();
        this.asideT = setInterval(() => this._guard('aside', () => { if (this.mst.covered(Date.now()) || Date.now() - since > 1200) swap(); }), 16);
    }
    /** A cluster of ours that can step aside for BMW's lists: any but BMW's own dash and the screen test. */
    _asideCan() { return this.target === 'panel' && !!this.activeName && this.activeName !== 'off' && this.activeName !== 'screentest' && this.widgets.size > 0; }
    /**
     * Every layer of ours on the cluster off (kept made, nothing sent again) and back as each one should be by then: a theme shows and
     * hides layers of its own meanwhile (a pop-up, a song's cover, Mario's coins), so what it asks for is kept, not sent.
     */
    _asideVeil(on) {
        const drawn = (l) => l && l.kind !== 'asset' && l.kind !== 'canvas' && l.kind !== 'value' && l.kind !== 'font' && l.kind !== 'scene' && (l.opts.target || 'panel') === 'panel';
        const shown = (l) => l.opts.visible !== false && l.opts.visible !== 0;
        this.clients.forEach((c) => {
            if (on === !!c.veiled) return;
            if (!on) {
                c.veiled = false; delete c.set; delete c._layerMsg;
                c.layers.forEach((l, ref) => { if (drawn(l) && shown(l)) c.set(ref, { visible: true }); });
                return;
            }
            c.layers.forEach((l, ref) => { if (drawn(l) && shown(l)) { c.set(ref, { visible: false }); l.opts.visible = true; } });
            c.veiled = true;
            const P = Object.getPrototypeOf(c);
            c.set = function (ref, opts) {
                const l = this.layers.get(ref);
                if (opts.visible === undefined || !drawn(l)) return P.set.call(this, ref, opts);
                P.set.call(this, ref, Object.assign({}, opts, { visible: false }));
                l.opts.visible = opts.visible;
            };
            // (one made meanwhile, or all of them again after a reconnect)
            c._layerMsg = function (ref, l) {
                if (!drawn(l)) return P._layerMsg.call(this, ref, l);
                const was = l.opts.visible; l.opts.visible = false;
                try { return P._layerMsg.call(this, ref, l); } finally { if (was === undefined) delete l.opts.visible; else l.opts.visible = was; }
            };
        });
    }
    /** Another cluster while BMW's list is up: this one is built anew, nothing to put back. */
    _asideOver() {
        if (!this.asideHid && this.asideTo === undefined) return;
        clearInterval(this.asideT); this.asideTo = undefined; this.asideHid = false; this._asideVeil(false);
        if (this.oemAside) this.oemAside.stop();
        if (this.mst) this.mst.off();
    }
    _pair(a, b) { return [String(a), String(b)].sort().join('/'); }
    /** The renderer has no room for both pictures: a change that needs as much goes under the curtain from here on, smaller
     *  ones still open from the middle (1.9.162: one refusal, ID8 to M Hybrid, had put them all under it until the next start). */
    _revealNoMemory() {
        // (that pair, and anything clearly bigger: Track to ID7 refused had taken ID8 and Track, as big within 0.1 MiB, with it)
        this.revealCap = Math.min(this.revealCap || REVEAL_BYTES, this.ghost.need);
        (this.revealNo = this.revealNo || new Set()).add(this._pair(this.ghost.name, this.activeName));
        this.log.info('change: no room for ' + mib(this.ghost.need) + ' of pictures: ' + this.ghost.name + ' and ' + this.activeName + ' change under the curtain from now on');
        this._revealEnd('no pixel memory for both');
        if (this.mst && this.mst.phase === 'shut') this._coverOpen({ since: Date.now(), name: this.activeName, gap: 0, quick: true, wait: true });
        else if (this.fx) { this.fxWelcome = true; this._guard('cover', () => this.fx.cover()); }
    }
    /** The last theme's speed, revs and gauges go on while it is still up (in its own colours). */
    _ghostLive(now) {
        const g = this.ghost, t = this.theme;
        this.theme = g.theme;
        try {
            g.widgets.forEach((x) => {
                if (x.w.type === 'mssky' || x.w.type === 'trksky') this._wlTick(x);
                else if (x.w.type === 'm7sky') this._mhTick(x);
                else if (x.w.type === 'gtext') this._update(x, now, false);
            });
        } finally { this.theme = t; }
    }
    _rebuildInner() {
        if (!this.client.ready) return; // the 'ready' handler calls us again
        if (this._vehKeep()) return;
        // another theme (picked, BC held, the drive mode's): the welcome covers the change, so the old theme's layers go
        // and the new one's are made under the curtain, then it opens in the new theme's style (the owner, Dec 9 2026:
        // smoother than watching the cluster load). Covered before the old layers are dropped.
        const next = this._layoutName();
        this._asideOver();
        // another kind of car than the last build's (its engine unit said so just now): BMW's iDrive 8 pictures are other ones
        const kind = this.carKind.kind(), turned = this.kindUp !== undefined && this.kindUp !== kind;
        if (turned) { if (this.ghost) this._revealEnd('another kind of car'); this._spareDrop('another kind of car'); }
        this.kindUp = kind; this.sigUp = this._kindSig();
        const reveal = this._revealBegin(next);
        const doors = !!this.mst && this.mst.phase === 'shut' && !!REVEAL_SET[next];       // (BMW's stripes cover it already)
        if (!reveal && !doors && this.fx && this.target === 'panel' && this.activeName && next !== this.activeName && next !== 'off' && next !== 'screentest' && this.setting('intro') !== false) {
            this.fxWelcome = true;
            this._guard('cover', () => this.fx.cover(next));
        }
        this._layerRefs().forEach((r) => {
            r.c.drop(r.ref);
            // a dropped layer's stall check goes too: the repeat builds of one pick dropped layers before their pixels,
            // and each was logged "still stalled" 5 s later though it was gone (the owner's logs, Dec 10-11 2026)
            clearTimeout(this.stallTimers.get(r.key)); this.stallTimers.delete(r.key); this.layerStates.delete(r.key);
        });
        if (this.activeName && next !== this.activeName && reveal !== 'new') this._dropAssets(next);
        if (turned && this.bsTex) Array.from(this.bsTex.keys()).filter((k) => /:(ms|trk)-sky$/.test(k)).forEach((k) => {
            const ref = this.bsTex.get(k);
            if (ref) this._guard('drop art', () => this._clientAt(Number(k.split(':')[0])).drop(ref));
            this.bsTex.delete(k);
        });
        this.placed = [];
        this.widgets.clear();
        this.bsFs.clear();
        this.buildSeq = (this.buildSeq || 0) + 1;
        this.navShown = false;           // the nav widget shows a turn ("navHide" texts are empty then)
        this.sheets = [];
        this.pixelBytes = 0;
        this.layerStates.clear();
        this.stallTimers.forEach((t) => clearTimeout(t)); this.stallTimers.clear();
        this.refused = null;
        clearTimeout(this.statusAskT); this.statusAskT = null;
        this.car.setRedline(this.setting('redline'));
        const name = this._layoutName();
        if (name !== this.activeName) {
            this.switchAt = Date.now();      // _memRetry: a refusal soon after is the last theme's memory not freed yet
            // a theme change while the cluster already shows counts as this theme showing (the guard and its marker)
            const shown = this.targetState && this.targetState.state === 'shown';
            if (shown && name !== 'off') { this.guardShown = { name, at: Date.now() }; this._guardLive(name); } else this._guardLive(null);
            clearTimeout(this.proveT);
            if (shown && name !== 'off') setImmediate(() => this._proveStart(name));      // once this build has its seq
        }
        this.activeName = name;
        this.car.setRedline(this.setting('redline'));     // (ID8's and Track's own, _carSet)
        if (this.onShown) this._guard('shown', () => this.onShown(name));        // Custom Clusters: its HUD follows
        this.holidayAt = this._holidayNow();     // the light string's holiday (garland.js); the minute timer rebuilds when it changes
        this.mapLayout = false;
        this.mapRect = null;
        this.parkRect = null;
        this.mapWinCfg = null;
        this.mapShown = this.setting('mapUp');
        if (name === 'off') {
            this._wazeWant();
            this.wzActive = false; this._wzWant();
            this.wzHidden = this._wzHide();
            this.problem = null; this.layoutTheme = null; this.needsBoost = false; this.needsIntake = false; this.needsHv = false; this.needsFuel = false;
            this.log.info(this.wzHidden ? 'off while Waze\'s map is on the HUD (HUD setting: hide our HUD), Waze at its own size' :
                'off: nothing drawn, BMW\'s own ' + (this.target === 'panel' ? 'cluster' : 'HUD') + ' shows');
            return;
        }
        let layout;
        try { layout = this.layouts.load(name); } catch (e) {
            this.problem = e.message;
            this.log.warn('layout "' + name + '" unusable (' + e.message + '); showing nothing');
            this._wazeWant();
            this.wzActive = false; this._wzWant();
            return;
        }
        // the car refused a GPU readout (_gtextRefused): the same readouts drawn as plain text, as before 1.9.29
        if (this.gtextOff && layout.widgets.some((w) => w.type === 'gtext')) {
            layout = Object.assign({}, layout, { widgets: layout.widgets.map((w) => w.type === 'gtext' ? Object.assign({}, w, { type: 'text' }) : w) });
        }
        this.problem = null;
        this.fxLayout = layout;
        if (this.fx && this.fxWelcome) {
            // the welcome: the curtain covers the theme while its layers are made, then opens in the theme's style
            this.fxWelcome = false;
            if (this.setting('intro') !== false) { this.fx.cover(); clearTimeout(this.fxOpenT); this.fxOpenT = setTimeout(() => this._guard('welcome', () => { if (REVEAL_SET[this.activeName]) { this._valuesNow(); global.ANIMOTION_OPENING = Date.now() + 1700; } this.fx.welcome(); }), 900); }
        }
        this.mapWinCfg = this.target === 'panel' && layout.mapWin && Array.isArray(layout.mapWin.rect) ? layout.mapWin : null;
        this.mapMoversList = null; this.mapWinSent = null; this.mapShift = undefined;
        this.mapLayout = !!this.mapWinCfg || layout.widgets.some((w) => w.holeWhen === 'mapUp');
        const auto = layout.mapAuto === true;
        if (auto !== this.mapAuto) this.wazeShut = false;       // a new theme with the map by itself: it opens again
        this.mapAuto = auto;
        this.mapRect = this.mapLayout ? this._mapHostRect(layout) : null;
        this.parkRect = this.target === 'panel' ? this._parkRect(layout) : null;
        // "mapLive" holds only while nothing else changes with the map (a widget toggled on mapUp needs the rebuild); a
        // "mapWin" layout's window is always opened and closed live (_mapStep)
        this.mapLive = (layout.mapLive === true || !!this.mapWinCfg) && !layout.widgets.some((w) => typeof w.toggle === 'string' && w.toggle.indexOf('mapUp') >= 0);
        this._wazeWant();
        this.layoutSlots = layout.slots || [];
        this.layoutTheme = layout.theme && THEMES[layout.theme] ? layout.theme : null;
        // leaving Beerus Space or City: their pictures go (4.7 / 2.7 MiB of the service's pixel memory, which every app
        // shares); an art the new layout still uses stays
        if (this.bsTex && this.bsTex.size) {
            const keep = {};
            if (layout.widgets.some((w) => BS_TYPES[w.type])) { keep['bs-sky'] = true; keep['bs-pl'] = true; }
            if (layout.widgets.some((w) => w.type === 'citysky')) keep['city-sky'] = true;
            if (layout.widgets.some((w) => w.type === 'spidersky')) keep['spider-sky'] = true;
            if (layout.widgets.some((w) => w.type === 'darksky')) keep['dark-sky'] = true;
            if (layout.widgets.some((w) => w.type === 'ntsky')) keep['nt-sky'] = true;
            if (layout.widgets.some((w) => w.type === 'g5sky')) keep['g5-sky'] = true;
            if (layout.widgets.some((w) => w.type === 'aotsky')) keep['aot-sky'] = true;
            if (layout.widgets.some((w) => w.type === 'wlsky')) keep['wl-sky'] = true;
            if (layout.widgets.some((w) => w.type === 'fosky')) keep['fo-sky'] = true;
            if (layout.widgets.some((w) => w.type === 'mssky')) keep['ms-sky'] = true;
            if (layout.widgets.some((w) => w.type === 'trksky')) keep['trk-sky'] = true;
            if (layout.widgets.some((w) => w.type === 'm7sky')) keep['m7-sky'] = true;
            Array.from(this.bsTex.keys()).forEach((k) => {
                const ref = this.bsTex.get(k), name = k.slice(k.indexOf(':') + 1);
                if (keep[name]) return;
                if (ref) this._guard('drop art', () => this._clientAt(Number(k.split(':')[0])).drop(ref));
                this.bsTex.delete(k);
            });
        }
        // and its service-run clock stops (dropping the value ends its animation and links)
        if (this.bsClk && this.bsClk.size && !layout.widgets.some((w) => BS_TYPES[w.type])) {
            this.bsClk.forEach((e, ci) => this._guard('drop clock', () => this._clientAt(Number(ci)).drop(e.v)));
            this.bsClk.clear();
        }
        this.themeName = this._themeName();
        this.theme = THEMES[this.themeName] || THEMES.classic;
        this.hudHoliday = this._hudHoliday();      // the HUD's holiday colours (hud_holiday.js), null for none
        if (this.hudHoliday) this.theme = hudHoliday.theme(this.theme, this.hudHoliday);
        if (name === 'oemcolor' && this._oemRgb()) this.theme = tintTheme(this.theme, this._oemRgb());
        this.nightOn = this._nightDim();
        if (this.nightOn) this.theme = dimTheme(this.theme, NIGHT_DIM);
        this.log.info('layout "' + layout.name + '", theme ' + this.theme.name + (this.layoutTheme ? '' : ' (' + this.setting('hudTheme') + ')'));
        // full screen (Nov 14 2026): the layout's strip widgets (design/genlib.py full_screen) cover BMW's strip except a
        // window over its gear letter, and the theme's own strip row ("stripRow" l / r) shows the clock, range and outside
        // temperature. With the gear letter uncovered BMW draws no black box on our X3 (car test of 0.17.6), but M cars and
        // the G22 still get two (issues #11, #1), so every theme now ends at y 660 with BMW's own strip under it; the setting
        // that left the strip widgets out (keepStrip) did nothing by then and went in 1.9.169.
        // Copies, since the strip row's connection is set below.
        const shown = layout.widgets.filter((w) => !(w.toggle && !this._toggleOn(w.toggle)) && !(w.themes && w.themes.indexOf(this.themeName) < 0)
            && !(DECOR_TYPES[w.type] && this._level(name) >= 1))
            .map((w) => (w.stripRow ? Object.assign({}, w) : w));
        // Waze's map in its window and a Sport layout's rev bar at the top: the bar and what goes with it (its RPM label
        // and number, its scale numbers) go above the window on their own sheets (the owner, Dec 13 2026: "in sport mode
        // have the rpm at the top of the HUD's boundary ... above Waze"); copies, marked wzBand
        this.wzBand = false;
        if (this._wzOn()) {
            const bar = shown.filter((w) => w.id === 'bar' && isNum(w.y) && w.y < 240)[0];
            if (bar) {
                const top = bar.y + bar.h + 24;
                shown.forEach((w, i) => { if (isNum(w.y) && isNum(w.h) && w.y + w.h <= top) shown[i] = Object.assign({}, w, { wzBand: true }); });
                this.wzBand = true;
            }
        }
        this.shown = shown;              // for a scale to find its rev bar (driver camera wings)
        this._setNeeds(shown);
        // plan the layers first (a sheet's size is only known once every member is placed), then make them
        // in that order: within a class and z, cluster-render puts the newer layer on top. Small sheets
        // first; a bigger limit only when the layer budget needs it (see the header).
        const area = this.size[0] * this.size[1];
        const over = (p) => this._connCounts(p).some((k) => k > LAYER_BUDGET);
        // a layout's "packWaste" (the Nov 7 2026 themes): a widget joins a sheet only while the sheet's box stays within
        // that many times its members' own area, so far-apart readouts don't share one mostly empty sheet (pixel
        // memory); relaxed along with the size limit when the layer budget needs it. Without it: the size limit only.
        let waste = isNum(layout.packWaste) ? layout.packWaste : Infinity;
        // the strip row goes on the connection where it costs the fewest pixels without going over the layer budget
        const row = shown.filter((w) => w.stripRow);
        if (row.length) {
            let best = null;
            for (let ci = 0; ci < MAX_CONN; ci++) {
                row.forEach((w) => { w.conn = ci; });
                const p = this._plan(shown, Math.floor(area / SHEET_AREA_FRAC), waste);
                if (over(p)) continue;
                const px = p.reduce((a, e) => a + (e.kind === 'sheet' ? e.w * e.h : 0), 0), conns = this._connCounts(p).length;
                if (!best || px < best.px || (px === best.px && conns < best.conns)) best = { ci, px, conns };
            }
            if (!best) {
                // the layout alone is already over at the first size limit: the least used connection (a new one if one is left)
                const base = this._connCounts(this._plan(shown.filter((w) => !w.stripRow), Math.floor(area / SHEET_AREA_FRAC), waste));
                let ci = base.length < MAX_CONN ? base.length : 0;
                base.forEach((k, i) => { if (k < (ci < base.length ? base[ci] : 0)) ci = i; });
                best = { ci };
            }
            row.forEach((w) => { w.conn = best.ci; });
        }
        // the holiday light string (garland.js): its own image layers on a connection with room for them
        const gk = this._garlandHoliday(name, shown);
        if (gk) {
            // an empty model badge (Badge tab "none") is not in the string's way
            const noBadge = !this._token('badge');
            const gs = Garland.place(this.target, shown.filter((w) => !(noBadge && w.type === 'text' && w.text === '{{badge}}')), { camera: this._cameraOn(), colors: hudHoliday.garland(gk, this.target, this.nightOn),
                cost: (l) => ({ counts: this._connCounts(this._plan(l, Math.floor(area / SHEET_AREA_FRAC), waste)) }) });
            gs.forEach((g) => shown.push(g));
            this.log.info('holiday lights (' + gk + '): ' + (gs.length ? gs.length + ' stretch' + (gs.length > 1 ? 'es' : '') + ', ' +
                gs.reduce((a, g) => a + g.g.bulbs.length, 0) + ' bulbs (' + gs.map((g) => g.w + 'x' + g.h + ' at ' + g.x + ',' + g.y + ' scale ' + g.g.s).join(', ') + ')' +
                ', connection ' + ((gs[0].conn || 0) + 1) : 'no room'));
        }
        // the demo show's DEMO tag (demo_script.js), after the light string (an empty tag must not take its place), at a free spot that costs the fewest layers and pixels. It is in every
        // layout (drawn empty until the show plays), so pressing Play changes one small image and rebuilds nothing;
        // the calibration layouts only get it while the show plays (there it would cost a layer)
        if (this.demo && (this.demo.playing() || !CAL_LAYOUTS[name])) {
            const cost = (l) => { const p = this._plan(l, Math.floor(area / SHEET_AREA_FRAC), waste); return { over: over(p), layers: p.length, px: p.reduce((a, e) => a + (e.kind === 'sheet' ? e.w * e.h : 0), 0) }; };
            const tag = DemoShow.tagWidget(this.target, shown, cost);
            // never at the theme's cost: a tag that would take a connection past cluster-render's 8 layers is left out (Mario's
            // first connection holds 8: the tag made it 9 and the service refused one of the theme's own layers, Dec 8 2026)
            if (tag && (!cost(shown.concat([tag])).over || cost(shown).over)) shown.push(tag);
            else if (tag) this.log.info('layout "' + name + '": no room for the DEMO tag (it would need a 9th layer on a connection)');
        }
        let maxPx = Math.floor(area / SHEET_AREA_FRAC), plan = this._plan(shown, maxPx, waste);
        while (over(plan) && (maxPx !== Infinity || waste !== Infinity)) {
            maxPx = maxPx * 2 >= area ? Infinity : maxPx * 2;
            waste = waste * 2 > 64 ? Infinity : waste * 2;
            plan = this._plan(shown, maxPx, waste);
        }
        if (this.ghost && !this._revealRoom(plan)) this._revealEnd('no room for both on a connection');
        let effects = 0, own = 0, sheets = 0, bytes = 0, px = 0;
        plan.forEach((e) => {
            if (e.kind === 'sheet') { sheets++; bytes += e.w * e.h * 4; px += e.w * e.h * 8; this._guard('sheet ' + e.members[0].id, () => this._createSheet(e)); }
            else {
                if (IMAGE_TYPES[e.w.type]) { own++; px += e.w.w * e.w.h * 8; } else effects++;
                this._guard('widget ' + e.w.id, () => this._create(e.w, null));
            }
        });
        this._guard('bmw windows', () => this._bmwWin());
        this.wzActive = this._wzOn();
        this.wzHidden = false;
        if (this.wzActive) this._guard('waze HUD window', () => this._wzFrame());
        this._wzWant();
        if (this.wzActive || this._offset().x || this._offset().y || this._scale(false) !== 1) this._place();
        const atlasBytes = this._atlasBytes();
        px += atlasBytes;
        this.pixelBytes = px;
        const n = this._layerRefs().length, counts = this._connCounts(plan);
        this.log.info('layout "' + layout.name + '": ' + shown.length + ' widgets, ' + this._layerCount(n) + ' (' + effects + ' effects, ' +
            sheets + ' image sheets' + (own ? ', ' + own + ' own image layers' : '') + ')' +
            (counts.length > 1 ? ' on ' + counts.length + ' connections (' + counts.join(' + ') + ')' : '') + ', sheet limit ' +
            (maxPx === Infinity ? 'unlimited' : maxPx + ' px') + ', whole-sheet writes ' + bytes + ' bytes, pixel memory ' + mib(px) + ' of 16 MiB' +
            (atlasBytes ? ' (' + this.atlases.size + ' glyph atlas' + (this.atlases.size > 1 ? 'es' : '') + ' ' + mib(atlasBytes) + ')' : ''));
        counts.forEach((k, ci) => {
            if (k > LAYER_BUDGET) this.log.warn('layout "' + layout.name + '" needs ' + k + ' layers on connection ' + (ci + 1) + ', cluster-render draws at most ' + LAYER_BUDGET + ' per connection');
        });
        if (px > PIXEL_BYTES) this.log.warn('layout "' + layout.name + '" needs ' + mib(px) + ' of pixel memory; cluster-render has 16 MiB for every app together (each image counts twice)');
        // everything ANIMOTION holds now, every connection (cluster, HUD, curtain), art and atlases included (for the memory
        // calibration: the memory check's line says how the service counts an asset)
        { let im = 0, as = 0; ClusterRender.all().forEach((x) => { if (x.ready) { const q = x.memBytes(); im += q.images; as += q.assets; } });
          this.log.info('memory held by ANIMOTION: images ' + mib(im) + ' (counted twice: ' + mib(im * 2) + '), assets ' + mib(as)); }
        this.statusAskT = setTimeout(() => { this.statusAskT = null; this._guard('status request', () => this.client.status()); }, STATUS_ASK_MS);
    }

    /**
     * The layers of a layout, in the order to make them: { kind: 'layer', w } for an effect or an "own"
     * image widget, { kind: 'sheet', klass, z, x, y, w, h, members } for a packed image layer. Widgets are
     * taken in file order; an image widget joins the first sheet of its (class, z) group that was opened
     * after every earlier entry of that group its rect intersects (so what overlaps it stays under it, as
     * file order says) and whose union box with it stays within maxPx pixels, else a new sheet is opened
     * at the end.
     */
    _plan(widgets, maxPx, waste) {
        if (!isNum(waste)) waste = Infinity;
        const plan = [];
        const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
        const union = (s, w) => {
            const x = Math.min(s.x, w.x), y = Math.min(s.y, w.y);
            return { x, y, w: Math.max(s.x + s.w, w.x + w.w) - x, h: Math.max(s.y + s.h, w.y + w.h) - y };
        };
        widgets.forEach((w) => {
            const klass = w.class || 'content', z = w.z || 0, conn = this._connOf(w);
            if (!IMAGE_TYPES[w.type] || w.own === true || w.type === 'nav') { plan.push({ kind: 'layer', w, klass, z, conn }); return; }
            let after = -1;
            plan.forEach((e, i) => {
                if (e.klass !== klass || e.z !== z || e.conn !== conn) return;
                if (e.kind === 'layer' ? hit(e.w, w) : e.members.some((m) => hit(m, w))) after = i;
            });
            let sheet = null, box = null;
            for (let i = after + 1; i < plan.length && !sheet; i++) {
                const s = plan[i];
                if (s.kind !== 'sheet' || s.klass !== klass || s.z !== z || s.conn !== conn) continue;
                const u = union(s, w);
                const own = s.members.reduce((a, m) => a + m.w * m.h, 0) + w.w * w.h;
                // the strip row: one sheet a side of BMW's gear window, never shared with the rest (a sheet's box must not
                // reach over the window: car test Nov 14 2026, BMW blacks out its gear slot while its strip is covered)
                if (!s.members.every((m) => (m.stripRow || '') === (w.stripRow || ''))) continue;
                if (!s.members.every((m) => !!m.wzBand === !!w.wzBand)) continue;      // the rev bar above Waze's window apart
                if (u.w * u.h <= maxPx && (u.w * u.h <= waste * own || w.stripRow)) { sheet = s; box = u; }
            }
            if (!sheet) { sheet = { kind: 'sheet', klass, z, conn, x: w.x, y: w.y, w: w.w, h: w.h, members: [], ref: 0, c: null, ci: conn, buf: null }; plan.push(sheet); }
            else { sheet.x = box.x; sheet.y = box.y; sheet.w = box.w; sheet.h = box.h; }
            sheet.members.push(w);
        });
        return plan;
    }

    /** One image layer for a sheet: every member painted into a local buffer, then sent whole once. */
    _createSheet(s) {
        const c = this._clientAt(s.conn);
        const ref = c.image(Object.assign({ target: this.target, klass: s.klass, z: s.z, x: s.x, y: s.y, w: s.w, h: s.h, iw: s.w, ih: s.h }, this.ghost ? { opacity: 0 } : null));
        if (!ref) { this.log.warn('sheet ' + s.klass + '/' + s.z + ' at ' + s.x + ',' + s.y + ' ' + s.w + 'x' + s.h + ': layer refused'); return; }
        s.ref = ref; s.c = c; s.ci = s.conn;
        this.placed.push({ c, ref, x: s.x, y: s.y, w: s.w, h: s.h, band: !!(s.members[0] && s.members[0].wzBand) });
        s.buf = Buffer.alloc(s.w * s.h * 4, 0);
        this.sheets.push(s);
        s.members.forEach((w) => this._guard('widget ' + w.id, () => this._create(w, s)));
        let buf = s.buf;
        s.buf = null;                    // from here on _blit sends dirty rects
        if (this._msgOn() && !(s.members[0].stripRow && this._msgWhole()) && msgTouches(s.x, s.y, s.w, s.h)) buf = msgPixels(buf, null, s.x, s.y, s.w, s.h);
        c.pixels(ref, null, buf);
    }

    /**
     * Every pixel painter goes through here: the widget's pixels (rects in the widget's own px, or null for
     * the whole widget) to its own layer, or into its sheet: the local buffer while the sheet is being
     * filled on create, else dirty rects translated by the sheet's offset.
     */
    _blit(x, rects, buf) {
        const w = x.w, s = x.sheet;
        const msg = this._msgOn() && !(x.w.stripRow && this._msgWhole());
        if (!s) { x.c.pixels(x.ref, rects, msg && msgTouches(w.x, w.y, w.w, w.h) ? msgPixels(buf, rects, w.x, w.y, w.w, w.h) : buf); return; }
        const rs = rects && rects.length ? rects : [{ x: 0, y: 0, w: w.w, h: w.h }];
        const dx = w.x - s.x, dy = w.y - s.y;
        const moved = rs.map((r) => ({ x: r.x + dx, y: r.y + dy, w: r.w, h: r.h }));
        if (!s.buf) { s.c.pixels(s.ref, moved, msg && msgTouches(s.x, s.y, s.w, s.h) ? msgPixels(buf, moved, s.x, s.y, s.w, s.h) : buf); return; }
        let off = 0;
        moved.forEach((r) => {
            for (let y = 0; y < r.h; y++) {
                buf.copy(s.buf, ((r.y + y) * s.w + r.x) * 4, off, off + r.w * 4);
                off += r.w * 4;
            }
        });
    }

    /**
     * A whole repaint of an image widget: the first time (or while its sheet is being filled) the whole widget
     * goes up; after that only the one rectangle around the pixels that changed, or nothing at all.
     */
    _blitDiff(x, buf) {
        const w = x.w, was = x.px;
        x.px = buf;
        if (!was || (x.sheet && x.sheet.buf)) { this._blit(x, null, buf); return; }
        const c = changes(was, buf, w.w, w.h);
        if (c) this._blit(x, [c.rect], c.px);
    }

    /** "key" is on while that bool setting is on; "!key" while it is off. */
    /**
     * A widget's "toggle": a setting's value, "key=value", "!" for not; several joined by "&" must all hold. The model badge
     * any cluster can show (Settings, Cluster: M badge, Dec 25 2026): the stripes { type: 'artimg', art: 'm-stripes',
     * toggle: '!mBadge=none&!mBadge=M' } beside a text '{{mBadge}}' with the same toggle, and the plain M a text '{{mBadge}}'
     * with toggle 'mBadge=M' (the layout is built again when the setting changes).
     */
    _toggleOn(t) {
        if (t.indexOf('&') > 0) return t.split('&').every((p) => this._toggleOn(p));
        const not = t.charAt(0) === '!';
        const k = not ? t.slice(1) : t, eq = k.indexOf('=');
        if (k === 'gbcSafe') return not ? !this._gbcSafe() : this._gbcSafe();      // Game Boi Charizard's plain console (below)
        const on = eq > 0 ? String(this.setting(k.slice(0, eq))) === k.slice(eq + 1) : this.setting(k) !== false;
        return not ? !on : on;
    }

    /** A widget: on its own layer (sheet null: an effect, or an image widget with "own": true), or a member of a sheet. */
    _create(w, sheet) {
        let ref, c;
        if (sheet) { ref = sheet.ref; c = sheet.c; }
        else {
            c = this._clientAt(this._connOf(w));
            const base = { target: this.target, klass: w.class || 'content', z: w.z || 0, x: w.x, y: w.y, w: w.w, h: w.h };
            const rv = this._revealed(w);
            if (this.ghost && !rv) base.opacity = 0;            // shown as the opening reaches it (_revealStep)
            if (IMAGE_TYPES[w.type]) ref = c.image(Object.assign({ iw: w.w, ih: w.h }, w.type === 'nav' ? this._navImage(w) : null, base));
            else if (w.type === 'scvideo') ref = c.video(Object.assign({ vw: this.shows.vw, vh: this.shows.vh, fps: SC.CLIP_FPS, stall_ms: 600000, visible: 0 }, base));
            else {
                // Beerus Space: the shader at the level the car compiles (_bsRefused steps a refused one down); none: no layer
                let fs = w.type === 'stripbar' ? STRIPBAR.FS[w.skin] : BS_TYPES[w.type] ? BS.shaderAt(w.type, this._bsLevel(w.type)) : w.type === 'swatch' ? calibration.SWATCH : w.type === 'gbpic' && w.fx === 'saiyan' ? GB.gbgoku : w.type === 'gbpic' && w.fx === 'bat' ? GBK.gbkpic : w.type === 'gbpic' && w.fx === 'strange' ? GBS.gbspic
                    : w.type === 'gbdash' && w.skin === 'bat' ? GB.gbdashBat : w.type === 'gbdash' && w.skin === 'mystic' ? GB.gbdashMystic : w.type === 'gbsfx' ? (w.hud ? GBS.gbsfxHud : GBS.gbsfx) : (w.type === 'gbbats' || w.type === 'gbstorm' || w.type === 'gbswarm' || w.type === 'gbroam') ? GBK[w.type] : shaders[w.type];
                if (!fs) { this.log.info('widget "' + w.id + '": left out at Beerus level ' + this._bsLevel(w.type)); return; }
                if (WL_TYPES[w.type] && WL_TYPES[w.type].skyFor) fs = WL_TYPES[w.type].skyFor(this.kindUp);
                let wz = false;
                if (w.mapWin && this.mapWinCfg) {
                    const cut = winShader(fs, w.x, w.y, w.w, w.h, this.mapWinCfg.glow === true, this.mapWinCfg.style);
                    if (cut) { fs = cut; wz = true; } else this.log.warn('widget "' + w.id + '": its shader could not take the Waze window');
                }
                w.wzOn = wz;
                // (the bottom bar stays whole where a pop-up opens its own window (_msgCut): see-through, BMW's own street showed behind ours)
                if (this._msgOn() && !REVEAL_TYPES[w.type] && !(w.stripRow && this._msgWhole()) && msgTouches(w.x, w.y, w.w, w.h)) {
                    const cut = msgShader(fs, w.x, w.y, w.w, w.h);
                    if (cut) fs = cut; else this.log.warn('widget "' + w.id + '": its shader could not leave room for the car\'s messages');
                }
                if (REVEAL_TYPES[w.type]) { fs = bmwShader(fs, w.type) || fs; this.bwSent = ''; }
                if (rv) fs = revealShader(fs, w) || fs;
                ref = c.effect(Object.assign({ fs }, base, TIME_TYPES[w.type] ? { time: true, blend: w.type === 'mariosky' ? undefined : 'premultiplied' } : null));
                if (ref) this.bsFs.set(w.id, fs);
            }
            if (!ref) { this.log.warn('widget "' + w.id + '": layer refused'); return; }
            this.placed.push({ c, ref, x: w.x, y: w.y, w: w.w, h: w.h, band: !!w.wzBand });
        }
        const cut = !sheet && this._revealed(w);
        if (cut) c.uniform(ref, 'u_rv', [this.ghost ? 1 : 0, 0, 0, 0], { type: 'vec4' });
        const x = { w, ref, c, rv: cut, ci: sheet ? sheet.ci : this._connOf(w), sheet: sheet || null, last: null, lastPaint: 0, px: null, wz: !sheet && w.wzOn === true };
        if (WL_TYPES[w.type] && WL_TYPES[w.type].KINDS) x.kind = this.kindUp;
        if (x.wz) { c.uniform(ref, 'u_wzw', [0, 0, 0, 0], { type: 'vec4' }); c.uniform(ref, 'u_wzc', [0, 0, 0, 18], { type: 'vec4' }); }
        this.widgets.set(w.id, x);
        const t = this.theme;
        if (w.type === 'atext') {
            const a = this._atlas(w.font, x.ci);
            x.atlas = a;
            x.cells = Math.max(1, Math.min(32, isNum(w.cells) ? Math.floor(w.cells) : Math.floor(w.w / a.cellW)));
            c.bind(ref, 'u_font', a.ref);
            c.uniform(ref, 'u_cells', [x.cells]);
            c.uniform(ref, 'u_grid', [a.cols, a.rows]);
            c.uniform(ref, 'u_color', rgba(color(t, w.color || 'fg')));
            c.uniform(ref, 'u_text', this._atlasCodes(x, ''), { type: 'vec4' });
            if (w.w !== x.cells * a.cellW || w.h !== a.cellH) {
                this.log.info('widget "' + w.id + '": ' + x.cells + ' cells of ' + (w.w / x.cells).toFixed(1) + 'x' + w.h +
                    ' px; the glyphs keep their shape at w ' + x.cells * a.cellW + ', h ' + a.cellH);
            }
        } else if (w.type === 'gtext') {
            const a = this._gAtlas(w, x.ci);
            x.atlas = a;
            c.bind(ref, 'u_font', a.ref);
            c.uniform(ref, 'u_cell', [a.cellW, a.cellH, a.cols, a.rows], { type: 'vec4' });
            c.uniform(ref, 'u_size', [w.w, w.h]);
            c.uniform(ref, 'u_glow', [a.glow ? this.theme.glow : 0]);
            c.uniform(ref, 'u_gc', [-1, -1, -1, -1], { type: 'vec4' });
            c.uniform(ref, 'u_gl', [0, 0, 0, 0], { type: 'vec4' });
            x.last = null; x.lastLook = null;
        } else if (w.type === 'gridlabels') this._paintGridLabels(x);
        else if (w.type === 'nav') this._navCreate(x);
        else if (w.type === 'garland') { x.tw = new Garland.Twinkle(w); this._blit(x, null, Garland.paint(w, x.tw.lvl, null)); }
        else if (w.type === 'icon') this._blit(x, null, paintIcon(w.icon, w.w, w.h, color(t, w.color || 'fg')));
        else if (w.type === 'cruise') { x.last = null; this._cruisePaint(x, true); }
        else if (w.type === 'scpic') this._scPicPaint(x);
        else if (w.type === 'scframe') {
            c.uniform(ref, 'u_scsize', [w.w, w.h]);
            c.uniform(ref, 'u_scaux', [0, 0, 0, 0], { type: 'vec4' });
        } else if (w.type === 'scvideo') this._scPlayer();
        else if (w.type === 'artimg') { x.artName = null; this._artPaint(x); }
        else if (w.type === 'sdash') {
            c.uniform(ref, 'u_size', [w.w, w.h]);
            c.uniform(ref, 'u_geo', w.geo);
            c.uniform(ref, 'u_k', w.k);
            c.uniform(ref, 'u_w', [w.band]);
            c.uniform(ref, 'u_inner', [w.inner || w.band + 18]);
            c.uniform(ref, 'u_scale', w.scale || [w.geo[2], w.geo[0]]);
            c.uniform(ref, 'u_ticks', w.ticks);
            const [redFrom, orange] = this._redMarks(w.rpmMax || 8000);
            c.uniform(ref, 'u_redFrom', [redFrom]);
            c.uniform(ref, 'u_orange', [orange]);
            c.uniform(ref, 'u_fuelSeg', w.fuelSeg);
            c.uniform(ref, 'u_oilSeg', w.oilSeg);
            c.uniform(ref, 'u_hole', this._hole(w));
            c.uniform(ref, 'u_holeR', [this._holeRadius(w)]);
            c.uniform(ref, 'u_strip', w.strip);
            c.uniform(ref, 'u_topEnd', [w.topEnd]);
            c.uniform(ref, 'u_road', w.road ? [w.road[0], w.road[1], 0, 1] : [0, 1, 0, 0]);
        } else if (w.type === 'mview') {
            // the left scale's line: the points where its pieces meet (layer px), each piece straight or an arc ("arcs":
            // [centre x, y, radius, sweep radians], radius 0 = straight), and the arc length at each point (the shader
            // mirrors it for the right)
            const path = w.path.slice(0, 16), pts = [], arc = [], cum = [];
            let acc = 0;
            path.forEach((pt, i) => {
                if (i) {
                    const g = (w.arcs || [])[i - 1];
                    acc += g && g[2] ? Math.abs(g[2] * g[3]) : Math.hypot(pt[0] - path[i - 1][0], pt[1] - path[i - 1][1]);
                }
                const g = (w.arcs || [])[i];
                pts.push(pt[0] - w.x, pt[1] - w.y); cum.push(acc);
                arc.push(g && g[2] ? g[0] - w.x : 0, g && g[2] ? g[1] - w.y : 0, g && g[2] ? g[2] : 0, g && g[2] ? g[3] : 0);
            });
            while (pts.length < 32) pts.push(0);
            while (arc.length < 64) arc.push(0);
            while (cum.length < 16) cum.push(0);
            c.uniform(ref, 'u_size', [w.w, w.h]);
            c.uniform(ref, 'u_path', pts, { type: 'vec2' });
            c.uniform(ref, 'u_arc', arc, { type: 'vec4' });
            c.uniform(ref, 'u_cum', cum, { type: 'float' });
            c.uniform(ref, 'u_n', [path.length]);
            c.uniform(ref, 'u_scale', [w.scale[0], w.scale[1], 0, acc]);
            const us = this.setting('units') === 'us';
            c.uniform(ref, 'u_ticks', us ? [10, 2, 8, 2] : [11, 3, 8, 2]);   // a mark every 10 mph / 10 km/h; every 500 rpm
            const [redFrom, orange] = this._redMarks(MVIEW_RPM);
            c.uniform(ref, 'u_redFrom', [redFrom]);
            c.uniform(ref, 'u_orange', [orange]);
            c.uniform(ref, 'u_dial', [w.dial[0] - w.x, w.dial[1] - w.y, w.dial[2], 0]);
            c.uniform(ref, 'u_dialAng', w.dialAng);
            c.uniform(ref, 'u_line', [w.line[0] - w.x, w.line[1] - w.x, w.line[2] - w.y, w.line[3] - w.x]);
            c.uniform(ref, 'u_hole', this._hole(w));
            c.uniform(ref, 'u_holeR', [this._holeRadius(w)]);
            const pn = w.panel;     // [[top x, y], [middle x, y], [bottom x, y], inset]
            c.uniform(ref, 'u_panel', pn ? [pn[0][0] - w.x, pn[0][1] - w.y, pn[1][0] - w.x, pn[1][1] - w.y] : [0, 0, 0, 1]);
            c.uniform(ref, 'u_panelB', pn ? [pn[2][0] - w.x, pn[2][1] - w.y, pn[3], 0] : [0, 2, 0, 0]);
            c.uniform(ref, 'u_oval', [isNum(w.holeOval) ? w.holeOval : 0]);
            c.uniform(ref, 'u_tint', this.activeName === 'oemcolor' ? this._oemRgb() : [1, 1, 1]);
        } else if (w.type === 'vdash') {
            // the bracket lines (target px): [x0, y0, x1, y1, width, brightness 0..1]
            const seg = [], segW = [];
            (w.segs || []).slice(0, 20).forEach((g) => {
                seg.push(g[0] - w.x, g[1] - w.y, g[2] - w.x, g[3] - w.y);
                segW.push(Math.max(1, Math.floor(g[4] || 2)) + Math.min(0.99, Math.max(0, isNum(g[5]) ? g[5] : 0.99)));
            });
            const nseg = segW.length;
            while (seg.length < 80) seg.push(0);
            while (segW.length < 20) segW.push(0);
            c.uniform(ref, 'u_size', [w.w, w.h]);
            c.uniform(ref, 'u_seg', seg, { type: 'vec4' });
            c.uniform(ref, 'u_segW', segW, { type: 'float' });
            c.uniform(ref, 'u_nseg', [nseg]);
            const T = w.tach;      // [cx, cy, inner r, outer r, start deg, sweep deg, segments]
            c.uniform(ref, 'u_tach', [T[0] - w.x, T[1] - w.y, T[2], T[3]]);
            c.uniform(ref, 'u_redFrom', [this._redMarks(VDASH_RPM)[0]]);
            const rc = [];
            [0, 1, 2, 3].forEach((i) => { const g = (w.rings || [])[i]; rc.push.apply(rc, g && g.color ? g.color : [1, 1, 1]); });
            c.uniform(ref, 'u_ringC', rc, { type: 'vec3' });
            const pn = w.panel, vn = w.vinyl, pr = w.prog;
            c.uniform(ref, 'u_panel', pn ? [pn[0] - w.x, pn[1] - w.y, pn[2], pn[3]] : [0, 0, 0, 0]);
            x.vinyl = vn ? [vn[0] - w.x, vn[1] - w.y, vn[2]] : [0, 0, 0];
            x.prog = pr ? [pr[0] - w.x, pr[1] - w.y, pr[2]] : [0, 0, 0];
            c.uniform(ref, 'u_hole', this._hole(w));
            c.uniform(ref, 'u_holeC', [isNum(w.holeCut) ? w.holeCut : 40]);
        } else if (w.type === 'mdash') {
            const ty = w.tyres || [0, 0, 0], L = w.gaugeL || {}, R = w.gaugeR || {}, b = w.blade || {};
            const bars = Array.isArray(w.segbars) ? w.segbars.slice(0, 4) : [];
            c.uniform(ref, 'u_size', [w.w, w.h]);
            c.uniform(ref, 'u_card', w.card || [0, 0, 0, 0]);
            c.uniform(ref, 'u_cardTop', w.cardTop || [0, 0, -99999]);
            c.uniform(ref, 'u_cardCutR', w.cardCutR || [0, 0, 0]);
            c.uniform(ref, 'u_cardFill', [isNum(w.cardFill) ? w.cardFill : 0]);
            c.uniform(ref, 'u_blade', [isNum(b.xm) ? b.xm - w.x : 99999, (b.ym || 0) - w.y, b.kTop || 0, b.kBot || 0]);
            c.uniform(ref, 'u_bladeB', [b.round || 40, isNum(w.bladeGap) ? w.bladeGap : 14]);
            c.uniform(ref, 'u_line', w.line || [0, -99, 0, 1]);
            c.uniform(ref, 'u_tyre', [ty[0] - w.x, ty[1] - w.y, ty[2] || 0]);
            c.uniform(ref, 'u_mark', w.mark && !this._cameraOn() ? w.mark : [0, 0, 0]);   // no M stripes where the driver camera sits
            c.uniform(ref, 'u_red', rgb(t.hot));
            [0, 1, 2, 3].forEach((i) => {
                const s = bars[i];
                c.uniform(ref, 'u_seg' + i, s ? [s.x - w.x, s.y - w.y, s.w, s.h] : [0, 0, 0, 0]);
            });
            c.uniform(ref, 'u_segMax', [0, 1, 2, 3].map((i) => (bars[i] && bars[i].max) || 1));
            c.uniform(ref, 'u_segSlant', [isNum(w.segSlant) ? w.segSlant : 9]);
            c.uniform(ref, 'u_hole', this._hole(w));
            c.uniform(ref, 'u_holeR', [this._holeRadius(w)]);
            x.gauges = [['u_gaugeL', L], ['u_gaugeR', R]];
            x.bars = bars;
        } else if (w.type === 'mtach') {
            const max = w.max || 8000, [redFrom, orange] = this._redMarks(max);
            const right = w.side === 'right';
            c.uniform(ref, 'u_size', [w.w, w.h]);
            c.uniform(ref, 'u_side', [right ? 1 : -1]);
            c.uniform(ref, 'u_geoA', [w.y0 - w.y, w.y8 - w.y, w.ym - w.y, right ? w.x + w.w - w.xm : w.xm - w.x]);
            c.uniform(ref, 'u_geoB', [w.kTop, w.kBot, w.round || 40]);
            c.uniform(ref, 'u_wid', [w.wBot, w.wTop, w.wBend || 0]);
            c.uniform(ref, 'u_ticks', [max / 1000]);
            c.uniform(ref, 'u_orange', [orange]);
            c.uniform(ref, 'u_redFrom', [redFrom]);
            c.uniform(ref, 'u_red', rgb(t.hot));
        }
        else if (w.type === 'grid') {
            c.uniform(ref, 'u_size', [w.w, w.h]);
            c.uniform(ref, 'u_step', [w.step || 50]);
            c.uniform(ref, 'u_major', [w.major || 2]);
            c.uniform(ref, 'u_minor', rgba([255, 255, 255, 90]));
            c.uniform(ref, 'u_majorC', rgba([0, 255, 140, 255]));
        } else if (w.type === 'stripe') this._paintStripe(x);
        else if (w.type === 'scale') this._paintScale(x);
        else if (w.type === 'shiftbar') {
            const max = this._barMax(), red = this.setting('redline');
            const midAt = t.bar.midAt === 'shift' ? (red - 1500) / max : t.bar.midAt;
            c.uniform(ref, 'u_size', [w.w, w.h]);
            const wg = this._wings(w);         // driver camera wings: half the segments on each side
            c.uniform(ref, 'u_segs', [wg ? Math.round((w.segments || 40) / 2) : w.segments || 40]);
            c.uniform(ref, 'u_skip', wg ? [wg.s, wg.e] : [0, 0]);
            c.uniform(ref, 'u_low', rgb(t.bar.low));
            c.uniform(ref, 'u_mid', rgb(t.bar.mid));
            c.uniform(ref, 'u_high', rgb(t.bar.high));
            c.uniform(ref, 'u_midAt', [midAt]);
            c.uniform(ref, 'u_highAt', [(red - 500) / max]);
            c.uniform(ref, 'u_track', rgba(t.track));
            c.uniform(ref, 'u_flash', [0]);
        } else if (w.type === 'mariobar') {
            const max = this._barMax(w), red = this.setting('redline');
            c.uniform(ref, 'u_size', [w.w, w.h]);
            c.uniform(ref, 'u_geo', [w.left, w.pitch, w.flatCy, w.rise], { type: 'vec4' });
            c.uniform(ref, 'u_seg', [w.n, w.pw, w.segH, w.rampSteps], { type: 'vec4' });
            c.uniform(ref, 'u_slant', [w.slant]);
            c.uniform(ref, 'u_midAt', [t.bar.midAt === 'shift' ? (red - 1500) / max : t.bar.midAt]);
            c.uniform(ref, 'u_highAt', [(red - 500) / max]);
            c.uniform(ref, 'u_low', rgb(t.bar.low));
            c.uniform(ref, 'u_mid', rgb(t.bar.mid));
            c.uniform(ref, 'u_high', rgb(t.bar.high));
            c.uniform(ref, 'u_track', rgba(t.track));
            c.uniform(ref, 'u_flash', [0]);
        } else if (w.type === 'mariosky') {
            c.uniform(ref, 'u_hole', this._hole(w), { type: 'vec4' });
            c.uniform(ref, 'u_holeR', [this._holeRadius(w)]);
        } else if (w.type === 'gbdash') {
            c.uniform(ref, 'u_d', [0, 0, 0, 0], { type: 'vec4' });
            c.uniform(ref, 'u_e', [0, 0, 0, 0], { type: 'vec4' });
            if (w.skin === 'mystic') { const P = GBS.layout.PORTAL; c.uniform(ref, 'u_portal', [P.x, P.y, GBS.radius(this._gbsFx().prog), P.soft], { type: 'vec4' }); x.portal = null; }
            x.lcd = null;
            x.carX = 0;
        } else if (w.type === 'gbcdash' || w.type === 'gbcheat' || w.type === 'gbcpic' || w.type === 'gbchud') {
            if (w.type === 'gbchud') {
                // the Game Boi HUD's part, melting: the layer is the part plus room under it for the drips (partH: the part)
                const bar = w.part === 'bar', fg = color(t, 'fg'), dim = color(t, 'dim');
                c.uniform(ref, 'u_size', [w.w, w.h]);
                c.uniform(ref, 'u_c', [fg[0] / 255, fg[1] / 255, fg[2] / 255, 1], { type: 'vec4' });
                c.uniform(ref, 'u_dim', [dim[0] / 255, dim[1] / 255, dim[2] / 255, 0.35], { type: 'vec4' });
                c.uniform(ref, 'u_bar', [w.segments || 20, w.gap || 6, w.frame || 4, typeof w.melt === 'number' ? w.melt : 1], { type: 'vec4' });
                c.uniform(ref, 'u_gbm', [w.partH || w.h, 0, 0, 0], { type: 'vec4' });
                c.uniform(ref, 'u_d', [0, 7000, 0, bar ? 1 : 0], { type: 'vec4' });
            } else if (w.type === 'gbcdash') {
                const lcd = GBC.LCD;      // amber in every drive mode
                c.uniform(ref, 'u_d', [0, 0, 0, 0], { type: 'vec4' });
                c.uniform(ref, 'u_e', [0, 0, 0, 0], { type: 'vec4' });
                c.uniform(ref, 'u_gbm', [0, 0, 0, 0], { type: 'vec4' });
                c.uniform(ref, 'u_lcd', [lcd[0][0] / 255, lcd[0][1] / 255, lcd[0][2] / 255, 1], { type: 'vec4' });
                c.uniform(ref, 'u_off', [lcd[1][0] / 255, lcd[1][1] / 255, lcd[1][2] / 255, 1], { type: 'vec4' });
                x.carX = 0;
            } else if (w.type === 'gbcheat') {
                const lcd = GBC.LCD;
                c.uniform(ref, 'u_size', [w.w, w.h, w.x, w.y], { type: 'vec4' });
                c.uniform(ref, 'u_gbm', [0, 0, 0, 0], { type: 'vec4' });
                c.uniform(ref, 'u_lcd', [lcd[0][0] / 255, lcd[0][1] / 255, lcd[0][2] / 255, 1], { type: 'vec4' });
            } else {
                // the dragon is an RGBA asset, kept across rebuilds (one per connection and art), as gbpic's picture
                if (!this.gbTex) this.gbTex = new Map();
                const tk = x.ci + ':' + w.art;
                let tex = this.gbTex.get(tk), art = Mario.artRgba(hudData, w.art);
                if (!tex && art) {
                    tex = c.asset({ target: this.target, w: art.w, h: art.h, sampling: 'bilinear' });
                    if (tex) { c.pixels(tex, null, art.rgba); this.gbTex.set(tk, tex); }
                }
                if (!tex || !art) this.log.warn('widget "' + w.id + '": art "' + w.art + '" missing; no picture');
                else { c.bind(ref, 'u_tex', tex); c.uniform(ref, 'u_art', [art.w, art.h]); }
                c.uniform(ref, 'u_size', [w.w, w.h, 0, 0], { type: 'vec4' });
                c.uniform(ref, 'u_pic', w.pic || [0, 0, w.w, w.h], { type: 'vec4' });
                c.uniform(ref, 'u_fire', w.fire || [0, 0, 1, 1], { type: 'vec4' });
                c.uniform(ref, 'u_fx', [w.cell || 4, w.lines ? 1 : 0, 0, 0], { type: 'vec4' });
                c.uniform(ref, 'u_s', [w.mode === 'sport' ? 1 : 0, 0]);
                x.shown = null;
                x.revs = null;
            }
            // the clock: the Mario ghosts' (a value shared per connection, else a uniform), about 30 times a second
            c.uniform(ref, 'u_clock', [0]);
            if (c.values) {
                this._clkLink(c, ref, x);
            }
            if (!this.marioClockTimer) { this.marioClockMs = 33; this.marioClockTimer = setInterval(() => this._guard('mario clock', () => this._marioClock()), this._clockEvery(33)); }
        } else if (HUD_SWEEP[w.type]) {
            // One Piece Gear 5's HUD and Attack on Titan's: the sun (or Gear 5's clouds) round the speed (shared/g5dash.js); "sun": its centre in the layer
            const sun = Array.isArray(w.sun) ? w.sun : [w.w / 2, w.h / 2];
            c.uniform(ref, 'u_size', [w.w, w.h, sun[0], sun[1]], { type: 'vec4' });
            c.uniform(ref, 'u_h', [this._g5Plus() ? 1 : 0, 0, 0, -10000], { type: 'vec4' });
            c.uniform(ref, 'u_w', [0, 0, 0, 0], { type: 'vec4' });
            x.last = null; x.g5 = null;
            this.g5Box = [w.x, w.w];
            c.uniform(ref, 'u_clock', [0]);
            if (c.values) this._clkLink(c, ref, x);
            if (!this.marioClockTimer) { this.marioClockMs = 33; this.marioClockTimer = setInterval(() => this._guard('mario clock', () => this._marioClock()), this._clockEvery(33)); }
        } else if (w.type === 'nthud') {
            // One Piece Luffy's HUD: its lantern (part lamp) and, in Sport, the string of lanterns that counts the revs (shared/ntdash.js)
            c.uniform(ref, 'u_size', [w.w, w.h, w.part === 'revs' ? 1 : 0, 0], { type: 'vec4' });
            c.uniform(ref, 'u_h', [0, 0, 0, -1], { type: 'vec4' });
            x.last = null; x.gust = -1;
            c.uniform(ref, 'u_clock', [0]);
            if (c.values) this._clkLink(c, ref, x);
            if (!this.marioClockTimer) { this.marioClockMs = 33; this.marioClockTimer = setInterval(() => this._guard('mario clock', () => this._marioClock()), this._clockEvery(33)); }
        } else if (w.type === 'gbswarm' || w.type === 'gbroam') {
            // Game Boi Batman's swoop into Sport (shown only while the flock crosses) and the HUD's roaming bats (setting gbkBats)
            c.uniform(ref, 'u_size', [w.w, w.h, w.seed || 0, 0], { type: 'vec4' });
            // "keep": [x, y, w, h] in target px, a box the bats stay out of (the Batman HUD: BMW's own speed readout)
            c.uniform(ref, 'u_keep', Array.isArray(w.keep) ? [w.keep[0] - w.x, w.keep[1] - w.y, w.keep[2], w.keep[3]] : [0, 0, 0, 0], { type: 'vec4' });
            if (w.type === 'gbswarm') { c.uniform(ref, 'u_sw', [0, w.hud ? 1 : 0, w.px || 4, 0], { type: 'vec4' }); c.set(ref, { visible: 0 }); x.shown = false; }
            else { c.uniform(ref, 'u_r', [w.n || 2, w.px || 2, 0, 0], { type: 'vec4' }); x.shown = true; }
            x.last = null;
            c.uniform(ref, 'u_clock', [0]);
            if (c.values) this._clkLink(c, ref, x);
            if (!this.marioClockTimer) { this.marioClockMs = 33; this.marioClockTimer = setInterval(() => this._guard('mario clock', () => this._marioClock()), this._clockEvery(33)); }
        } else if (w.type === 'gbbats' || w.type === 'gbstorm' || w.type === 'gbsfx') {
            // Game Boi Batman's bats and storm (shared/gbkdash.js), Game Boi Doctor Strange's portal (shared/gbsdash.js): the
            // layer's place on the panel, the theme clock
            c.uniform(ref, 'u_size', w.type === 'gbsfx' ? [w.w, w.h, w.x, w.y] : [w.w, w.h, w.bat || 0, 0], { type: 'vec4' });
            if (w.type === 'gbsfx') { const P = w.hud ? GBS.layout.HUD_PORTAL : GBS.layout.PORTAL; c.uniform(ref, 'u_portal', [P.x, P.y, 0, 0], { type: 'vec4' }); c.set(ref, { visible: 0 }); }
            if (w.type === 'gbbats') c.uniform(ref, 'u_f', [0, 0, 0, 0], { type: 'vec4' });
            else { c.uniform(ref, 'u_k', [0, 0, 0, 0], { type: 'vec4' }); c.uniform(ref, 'u_sig', [-100, 0, 0, 0], { type: 'vec4' }); }
            x.shown = w.type !== 'gbsfx'; x.last = null; x.at = null;
            c.uniform(ref, 'u_clock', [0]);
            if (c.values) this._clkLink(c, ref, x);
            if (!this.marioClockTimer) { this.marioClockMs = 33; this.marioClockTimer = setInterval(() => this._guard('mario clock', () => this._marioClock()), this._clockEvery(33)); }
        } else if (w.type === 'gbhud') {
            const bar = w.part === 'bar', fg = color(t, 'fg'), dim = color(t, 'dim');
            c.uniform(ref, 'u_size', [w.w, w.h]);
            c.uniform(ref, 'u_c', [fg[0] / 255, fg[1] / 255, fg[2] / 255, 1], { type: 'vec4' });
            c.uniform(ref, 'u_dim', [dim[0] / 255, dim[1] / 255, dim[2] / 255, 0.35], { type: 'vec4' });
            c.uniform(ref, 'u_bar', [w.segments || 20, w.gap || 6, w.frame || 4]);
            c.uniform(ref, 'u_d', [0, 7000, 0, bar ? 1 : 0], { type: 'vec4' });
        } else if (w.type === 'gbpic') {
            // the picture is an RGBA asset, kept across rebuilds (one per connection and art)
            if (!this.gbTex) this.gbTex = new Map();
            const goku = w.fx === 'saiyan', bat = w.fx === 'bat' || w.fx === 'strange', tk = x.ci + ':' + w.art + (goku ? ':aura' : '');
            let tex = this.gbTex.get(tk), art = Mario.artRgba(hudData, w.art);
            if (art && goku) art = this._gbAura(art, w);       // the art over its baked flame mask (gbdash.js GOKU_FS)
            // Game Boi Batman's art comes with its mask under it (tools/bake_gbk_picture.py), drawn 1:1 (crisp cells)
            if (!tex && art) {
                tex = c.asset({ target: this.target, w: art.w, h: art.h, sampling: 'bilinear' });
                if (tex) { c.pixels(tex, null, art.rgba); this.gbTex.set(tk, tex); }
            }
            if (!tex || !art) this.log.warn('widget "' + w.id + '": art "' + w.art + '" missing; no picture');
            else { c.bind(ref, 'u_tex', tex); c.uniform(ref, 'u_art', [art.w, goku || bat ? art.h / 2 : art.h]); }
            c.uniform(ref, 'u_size', [w.w, w.h, 0, 0], { type: 'vec4' });
            c.uniform(ref, 'u_pic', w.pic || [0, 0, w.w, w.h], { type: 'vec4' });
            if (goku) c.uniform(ref, 'u_hair', w.hair || [0.22, 0.38]);
            if (bat) { c.uniform(ref, 'u_k', [w.mode === 'sport' ? 1 : 0, 0, 0, 0], { type: 'vec4' }); x.k = null; }
            // Game Boi Doctor Strange: his frames sheet (cols, a frame's w, h in cells, px a cell)
            if (w.fx === 'strange') c.uniform(ref, 'u_fr', w.fr || [7, 20, 21, 12], { type: 'vec4' });
            c.uniform(ref, 'u_s', [w.mode === 'sport' ? 1 : 0, 0]);
            x.shown = null;
            x.hard = 0;
            // its clock: the Mario ghosts' (a value shared per connection, else a uniform), sent about 30 times a second
            c.uniform(ref, 'u_clock', [0]);
            if (c.values) {
                this._clkLink(c, ref, x);
            }
            if (!this.marioClockTimer) { this.marioClockMs = 33; this.marioClockTimer = setInterval(() => this._guard('mario clock', () => this._marioClock()), this._clockEvery(33)); }
        } else if (w.type === 'stripbar') {
            c.uniform(ref, 'u_box', [w.x, w.y, w.w, w.h], { type: 'vec4' });
            x.lk = this._wl().look;
            c.uniform(ref, 'u_lk', [x.lk]);
        } else if (SKY_TYPES[w.type]) {
            // Batman's picture, or SpiderMan's city or its man (each its own atlas, kept per connection)
            const a = this._bsAsset(x, SKY_TYPES[w.type]);
            if (a) c.bind(ref, 'u_ctex', a);
            c.uniform(ref, 'u_cm', [0, 0, 0, 0], { type: 'vec4' });
            c.uniform(ref, 'u_cb', [0, 0, 0, 0], { type: 'vec4' });
            if (SWEEP_SKY[w.type]) { c.uniform(ref, 'u_nv', [0, 0, 0, 0], { type: 'vec4' }); c.uniform(ref, 'u_g5', [this._g5Plus() ? 1 : 0, -10000, 0, 0], { type: 'vec4' }); x.nv = null; x.g5 = null; }
            if (WL_TYPES[w.type]) { ['u_nv', 'u_hy', 'u_hz', 'u_ha'].forEach((k) => c.uniform(ref, k, [0, 0, 0, 0], { type: 'vec4' })); x.wl = null; }
            if (w.type === 'mssky' || w.type === 'trksky') { c.uniform(ref, 'u_tc', [0, 0, 0, 0], { type: 'vec4' }); x.tc = null; }
            if (w.type === 'm7sky') { ['u_ns', 'u_nr', 'u_nf', 'u_nb', 'u_mh', 'u_mg'].forEach((k) => c.uniform(ref, k, [0, 0, 0, 0], { type: 'vec4' })); ['u_ta', 'u_tb', 'u_tc'].forEach((k) => c.uniform(ref, k, [1, 1, 1, 0], { type: 'vec4' })); x.mh = null; }
            if (w.type === 'ntsky') { c.uniform(ref, 'u_nv', [0, 0, 0, 0], { type: 'vec4' }); c.uniform(ref, 'u_ns', [0, this.gtextOff ? 0 : 1, this.ntTS || 0, this.ntTG || 0], { type: 'vec4' }); c.uniform(ref, 'u_nw', [-1, 0, 0, 0], { type: 'vec4' }); x.nv = null; x.ns = null; x.nw = -1; }
            x.last = null; x.cb = null;
            // the clock: the Mario ghosts' (a value shared per connection, else a uniform), 60 times a second as Beerus Space's
            // (the owner, Dec 8 2026: at 30 the cape and the light in Sport looked choppy)
            c.uniform(ref, 'u_clock', [0]);
            if (c.values) {
                this._clkLink(c, ref, x);
            }
            if (this.marioClockTimer && this.marioClockMs !== 16) { clearInterval(this.marioClockTimer); this.marioClockTimer = null; }
            if (!this.marioClockTimer) { this.marioClockMs = 16; this.marioClockTimer = setInterval(() => this._guard('mario clock', () => this._marioClock()), this._clockEvery(16)); }
        } else if (w.type === 'citywin') {
            const v4c = (k) => { const q = color(t, k); return [q[0] / 255, q[1] / 255, q[2] / 255, (isNum(q[3]) ? q[3] : 255) / 255]; };
            c.uniform(ref, 'u_size', [w.w, w.h]);
            c.uniform(ref, 'u_value', [0]);
            c.uniform(ref, 'u_seg', [w.segments || 10, isNum(w.gap) ? w.gap : 4, w.cols || 1, w.colGap || 0], { type: 'vec4' });
            c.uniform(ref, 'u_at', w.at || [2, 2]);
            c.uniform(ref, 'u_lit', v4c('fg'), { type: 'vec4' });
            c.uniform(ref, 'u_amb', v4c('cityAmber'), { type: 'vec4' });
            c.uniform(ref, 'u_red', v4c('hot'), { type: 'vec4' });
            c.uniform(ref, 'u_off', v4c('cityOff'), { type: 'vec4' });
        } else if (w.type === 'darkring') {
            // a gauge cut into a Joker pool: a ring (centre, radii in the layer) or a strip (x, y, w, h in the layer)
            const v4c = (k) => { const q = color(t, k); return [q[0] / 255, q[1] / 255, q[2] / 255, (isNum(q[3]) ? q[3] : 255) / 255]; };
            const s = w.strip;
            c.uniform(ref, 'u_size', [w.w, w.h]);
            c.uniform(ref, 'u_value', [0]);
            c.uniform(ref, 'u_seg', [w.segments || 10, isNum(w.gap) ? w.gap : 2, w.start || 0, w.sweep || 360], { type: 'vec4' });
            c.uniform(ref, 'u_ring', s ? [s[0], s[1], s[2], -s[3]] : w.ring, { type: 'vec4' });
            c.uniform(ref, 'u_at', w.at || [2, 2]);
            c.uniform(ref, 'u_lit', v4c(w.lit || 'fg'), { type: 'vec4' });
            c.uniform(ref, 'u_amb', v4c(w.amb || 'cityAmber'), { type: 'vec4' });
            c.uniform(ref, 'u_red', v4c(w.red || 'hot'), { type: 'vec4' });
        } else if (w.type === 'bssky' || w.type === 'bsaura' || w.type === 'bsplanet') {
            // a simpler level may not declare every uniform or the sampler: only what its shader has is sent
            const fs = this.bsFs.get(w.id) || '', has = (u) => fs.indexOf(u) >= 0;
            c = { uniform: (r, u, v, o) => { if (has(u)) x.c.uniform(r, u, v, o); }, bind: (r, u, a) => { if (has(u)) x.c.bind(r, u, a); },
                link: (r, u, v) => { if (has(u)) x.c.link(r, u, v); }, value: (o) => x.c.value(o), values: x.c.values };
            // the pictures and masks are assets, kept across rebuilds (one per connection and art)
            const bind = (u, art) => { if (!has(u)) return; const a = this._bsAsset(x, art); if (a) c.bind(ref, u, a); };
            // one atlas per layer: the car compiles an effect only with one sampler
            if (CB_BS[w.type]) { c.uniform(ref, 'u_cb', [0, 0, 0, 0], { type: 'vec4' }); x.cb = null; }
            if (w.type === 'bssky') {
                bind('u_bstex', 'bs-sky');
                c.uniform(ref, 'u_bsmode', [0, 0, 0, 0], { type: 'vec4' });
            } else if (w.type === 'bsaura') {
                bind('u_bstex', 'bs-sky');
                const wf = [];
                BS.layout.WISPS.forEach((p) => wf.push(p[0], p[1]));
                c.uniform(ref, 'u_bswisp', wf, { type: 'vec4' });
                x.shown = null;
            } else {
                bind('u_bstex', 'bs-pl');
                const o = BS.layout.ORBIT[w.planet] || BS.layout.ORBIT.rpm;
                c.uniform(ref, 'u_bsorb', [o[0], o[1], o[2], o[3]], { type: 'vec4' });
                c.uniform(ref, 'u_bsamb', BS.COLORS.amber, { type: 'vec4' });
                c.uniform(ref, 'u_bsred', BS.COLORS.red, { type: 'vec4' });
            }
            x.last = null;
            // the clock: as the Mario ghosts' (a value shared per connection, else a uniform), sent from here 60 times a
            // second. Setting "Beerus Space motion: on the cluster (test)": a shared value the SERVICE animates (0 to 60 s,
            // looping, linear) instead, which would move on every frame drawn. 1.6.4 made that the default with an hour-long
            // key and the car accepted it but never moved it (Dec 4 2026: animations stopped), so it is a test for now, with a
            // one-minute key; the motions' periods are not all whole divisors of a minute yet, so some jump once a minute.
            c.uniform(ref, 'u_clock', [0]);
            let svcClock = false;
            const wantSvc = this.setting('bsClock') === 'cluster';
            if (!wantSvc && this.bsClk && this.bsClk.size) {
                this.bsClk.forEach((e, ci) => this._guard('drop clock', () => this._clientAt(Number(ci)).drop(e.v)));
                this.bsClk.clear();
            }
            if (wantSvc && c.values && this.bsSvcClock !== false) {
                if (!this.bsClk) this.bsClk = new Map();
                let e = this.bsClk.get(x.ci);
                if (!e) {
                    const v = x.c.value({ target: this.target, type: 'float', v: 0 });
                    const anim = v ? x.c.animate(v, { property: 'value', keys: [[0, 0], [60000, 60]], loop: true, interp: 'linear' }) : 0;
                    if (v && anim) { e = { v, anim }; this.bsClk.set(x.ci, e); }
                }
                if (e) { c.link(ref, 'u_clock', e.v); svcClock = true; }
            }
            if (!svcClock) {
                if (c.values) {
                    this._clkLink(c, ref, x);
                }
                if (this.marioClockTimer && this.marioClockMs !== 16) { clearInterval(this.marioClockTimer); this.marioClockTimer = null; }
                if (!this.marioClockTimer) { this.marioClockMs = 16; this.marioClockTimer = setInterval(() => this._guard('mario clock', () => this._marioClock()), this._clockEvery(16)); }
            }
            c = x.c;
        } else if (w.type === 'mariogl' || w.type === 'mariogr') {
            c.uniform(ref, 'u_d', [0, 0, 50, -1], { type: 'vec4' });
            c.uniform(ref, 'u_f', [0, 0, 0, 0], { type: 'vec4' });
        } else if (w.type === 'marioghost') {
            // the ghost's picture is an RGBA asset, kept across rebuilds like the glyph atlases (one per connection and art)
            if (!this.marioTex) this.marioTex = new Map();
            const tk = x.ci + ':' + w.art;
            let tex = this.marioTex.get(tk);
            if (!tex) {
                const art = Mario.artRgba(hudData, w.art);
                tex = art && c.asset({ target: this.target, w: art.w, h: art.h, sampling: 'bilinear' });
                if (tex) { c.pixels(tex, null, art.rgba); this.marioTex.set(tk, tex); }
            }
            if (!tex) this.log.warn('widget "' + w.id + '": art "' + w.art + '" missing; the ghost is not drawn');
            else c.bind(ref, 'u_tex', tex);
            c.uniform(ref, 'u_tint', [1, 1, 1, 0], { type: 'vec4' });
            c.uniform(ref, 'u_box', [w.w, w.h, w.rx, w.ry], { type: 'vec4' });
            c.uniform(ref, 'u_move', [w.dx || 0, w.dy || 0, (w.ms || 1e6) * 2 / 1000, w.amp || 0], { type: 'vec4' });
            c.uniform(ref, 'u_ctl', [0, w.seed || 0, w.size, w.wobble ? 1 : 0], { type: 'vec4' });
            x.panic = 0;
            this._marioPoofInit();
            x.poofSent = Math.round(this.marioPoof * 50) / 50;
            c.uniform(ref, 'u_clock', [0]);
            c.uniform(ref, 'u_mus', [0, this._marioBeat()]);
            x.musSent = '0';
            if (c.values) {
                this._clkLink(c, ref, x);
            }
            if (!this.marioClockTimer) { this.marioClockMs = 33; this.marioClockTimer = setInterval(() => this._guard('mario clock', () => this._marioClock()), this._clockEvery(33)); }
            c.uniform(ref, 'u_poof', [x.poofSent]);
        } else if (w.type === 'mariotrack') {
            c.uniform(ref, 'u_size', [w.w, w.h, 0, 0], { type: 'vec4' });
            c.uniform(ref, 'u_tp', [0, 1]);     // not u_p: the car's renderer keeps u_m, u_v, u_p and refuses a shader using them
            x.shown = undefined; x.last = undefined;
        } else if (w.type === 'gmeter') {
            // 14 uniform vectors (shaders.js gmeter): u_geo [w, h, range, step] and u_dot [x, y, trail points, envelope
            // on] go from the update below; the dot's amber [255, 176, 40] and its 0.5 / 0.8 g marks are constants in the shader;
            // the envelope is the R8 asset _gEnvAsset() bound to u_env
            const L = color(t, w.line || 'dim');
            c.uniform(ref, 'u_line', rgba([L[0], L[1], L[2], isNum(w.lineAlpha) ? w.lineAlpha : 150]));
            c.uniform(ref, 'u_c1', rgb(color(t, w.dot || 'fg')));
            c.uniform(ref, 'u_c3', rgb(t.hot));
            c.uniform(ref, 'u_envC', rgb(color(t, w.envColor || 'fg')));
            c.uniform(ref, 'u_trail', new Array(32).fill(0), { type: 'vec4' });
            x.gEnv = this._gEnvAsset(x);
            if (x.gEnv) c.bind(ref, 'u_env', x.gEnv);
        } else if (w.type === 'revarc') {
            const max = this._barMax(), red = this.setting('redline');
            const midAt = t.bar.midAt === 'shift' ? (red - 1500) / max : t.bar.midAt;
            c.uniform(ref, 'u_size', [w.w, w.h]);
            c.uniform(ref, 'u_center', w.center);
            c.uniform(ref, 'u_r', [w.r]);
            c.uniform(ref, 'u_w', [w.band || 40]);
            c.uniform(ref, 'u_start', [w.start * Math.PI / 180]);
            c.uniform(ref, 'u_sweep', [w.sweep * Math.PI / 180]);
            const wa = this._arcWing(w);       // driver camera wings: half the segments on each side
            c.uniform(ref, 'u_segs', [wa ? Math.round((w.segments || 30) / 2) : w.segments || 30]);
            c.uniform(ref, 'u_wing', [wa]);
            c.uniform(ref, 'u_low', rgb(t.bar.low));
            c.uniform(ref, 'u_mid', rgb(t.bar.mid));
            c.uniform(ref, 'u_high', rgb(t.bar.high));
            c.uniform(ref, 'u_midAt', [midAt]);
            c.uniform(ref, 'u_highAt', [(red - 500) / max]);
            c.uniform(ref, 'u_track', rgba(t.track));
            c.uniform(ref, 'u_flash', [0]);
            c.uniform(ref, 'u_value', [0]);
        } else if (w.type === 'meter') {
            const cs = w.colors || ['fg', 'fg', 'hot'];
            c.uniform(ref, 'u_size', [w.w, w.h]);
            c.uniform(ref, 'u_segs', [w.segments || 20]);
            c.uniform(ref, 'u_gap', [isNum(w.gap) ? w.gap : 4]);
            c.uniform(ref, 'u_vertical', [w.vertical ? 1 : 0]);
            c.uniform(ref, 'u_c1', rgb(color(t, cs[0])));
            c.uniform(ref, 'u_c2', rgb(color(t, cs[1] || cs[0])));
            c.uniform(ref, 'u_c3', rgb(color(t, cs[2] || cs[1] || cs[0])));
            c.uniform(ref, 'u_at', w.at || [1, 1]);
            c.uniform(ref, 'u_track', rgba(color(t, w.trackColor || 'track')));
            c.uniform(ref, 'u_peak', [-1]);
            c.uniform(ref, 'u_peakC', rgb(color(t, w.peakColor || 'fg')));
        } else if (w.type === 'arc') {
            c.uniform(ref, 'u_size', [w.w, w.h]);
            c.uniform(ref, 'u_peak', [-1]);
            c.uniform(ref, 'u_peakC', rgb(color(t, w.peakColor || 'fg')));
            c.uniform(ref, 'u_color', rgb(color(t, w.color || 'arc')));
            c.uniform(ref, 'u_track', rgba(t.track));
            c.uniform(ref, 'u_width', [w.width || 7]);
            c.uniform(ref, 'u_start', [(w.start === undefined ? 225 : w.start) * Math.PI / 180]);
            c.uniform(ref, 'u_sweep', [(w.sweep === undefined ? 270 : w.sweep) * Math.PI / 180]);
        } else if (w.type === 'segbar') {
            c.uniform(ref, 'u_size', [w.w, w.h]);
            c.uniform(ref, 'u_segs', [w.max]);
            c.uniform(ref, 'u_on', rgba(color(t, w.color || 'hot')));
            c.uniform(ref, 'u_offC', rgba(color(t, 'track')));
            c.uniform(ref, 'u_slant', [w.slant || 0]);
        } else if (w.type === 'revbar') {
            c.uniform(ref, 'u_size', [w.w, w.h]);
            c.uniform(ref, 'u_top', [w.top || 8]);
            c.uniform(ref, 'u_barH', [w.barH]);
            c.uniform(ref, 'u_slant', [w.slant || 12]);
            c.uniform(ref, 'u_max', [this._barMax(w)]);
            c.uniform(ref, 'u_red', [this.setting('redline')]);
            c.uniform(ref, 'u_from', rgb(t.rev.from));
            c.uniform(ref, 'u_to', rgb(t.rev.to));
            c.uniform(ref, 'u_hot', rgb(t.hot));
            c.uniform(ref, 'u_track', rgba(t.track));
            c.uniform(ref, 'u_tick', rgba(t.dim));
            c.uniform(ref, 'u_fg', rgba(t.fg));
        } else if (w.type === 'lights') {
            c.uniform(ref, 'u_size', [w.w, w.h]);
            // driver camera wings: half the lights (and the blue tail) on each side, filling in towards the camera
            const wg = this._wings(w), n = w.count || 12;
            c.uniform(ref, 'u_n', [wg ? Math.ceil(n / 2) : n]);
            c.uniform(ref, 'u_tail', [wg ? Math.ceil((w.tail || 0) / 2) : w.tail || 0]);
            c.uniform(ref, 'u_skip', wg ? [wg.s, wg.e] : [0, 0]);
            // a holiday string of bulbs (hud_holiday.js "lightBulbs" [red, green, gold, blue]): u_round 2 = round lights in
            // those colours in turn, through the same four colour uniforms
            const B = t.lightBulbs;
            c.uniform(ref, 'u_round', [B ? 2 : w.round ? 1 : 0]);
            c.uniform(ref, 'u_green', rgb(B ? B[1] : LIGHTS.green));
            c.uniform(ref, 'u_yellow', rgb(B ? B[2] : LIGHTS.yellow));
            c.uniform(ref, 'u_red', rgb(B ? B[0] : LIGHTS.red));
            c.uniform(ref, 'u_blue', rgb(B ? B[3] : LIGHTS.blue));
            c.uniform(ref, 'u_off', [w.off === undefined ? 0.14 : w.off]);
        } else if (w.type === 'ribbon') {
            const R = t.ribbon || { stops: [t.fg, t.fg, t.fg, t.hot, t.hot], at: [0.5, 0.8, 0.9, 1] };
            c.uniform(ref, 'u_size', [w.w, w.h]);
            c.uniform(ref, 'u_org', [w.x, w.y]);
            c.uniform(ref, 'u_curve', w.curve.concat([this._cameraOn() ? w.dip || 0 : 0]));
            c.uniform(ref, 'u_span', w.span);
            [0, 1, 2, 3, 4].forEach((i) => c.uniform(ref, 'u_c' + i, rgb(R.stops[i])));
            c.uniform(ref, 'u_at', R.at);
            c.uniform(ref, 'u_track', rgba(t.track));
            c.uniform(ref, 'u_dot', rgb(t.dim));
            c.uniform(ref, 'u_red', rgb(t.hot));
            c.uniform(ref, 'u_wire', rgb(t.wire || t.dim));
            c.uniform(ref, 'u_n', [this._barMax() / 1000]);
            c.uniform(ref, 'u_bulbs', [t.bulbs ? 1 : 0]);
            c.uniform(ref, 'u_value', [0]);
            c.uniform(ref, 'u_flash', [0]);
        } else if (w.type === 'deco') {
            const D = t.decoColors || [t.accent, t.fg, t.dim], keep = (w.keep || []).slice(0, 4);
            c.uniform(ref, 'u_size', [w.w, w.h]);
            c.uniform(ref, 'u_mode', [t.deco || 0]);
            c.uniform(ref, 'u_bg', rgba(color(t, w.color || 'bg')));
            c.uniform(ref, 'u_a', rgb(D[0]));
            c.uniform(ref, 'u_b', rgb(D[1]));
            c.uniform(ref, 'u_c', rgb(D[2]));
            c.uniform(ref, 'u_pill', w.pill ? [w.pill[0] - w.x, w.pill[1] - w.y, w.pill[2], w.pill[3]] : [0, 0, 0, 0]);
            c.uniform(ref, 'u_pc', rgb(color(t, 'accent')));
            [0, 1, 2, 3].forEach((i) => {
                const k = keep[i];
                c.uniform(ref, 'u_k' + i, k ? [k[0] - w.x, k[1] - w.y, k[2] - w.x, k[3] - w.y] : [0, 0, 0, 0]);
            });
        } else if (w.type === 'fill') {
            c.uniform(ref, 'u_size', [w.w, w.h]);
            c.uniform(ref, 'u_color', rgba(color(t, w.color || 'bg')));
            c.uniform(ref, 'u_hole', this._hole(w));
            c.uniform(ref, 'u_holeR', [this._holeRadius(w)]);
        } else if (w.type === 'box') {
            c.uniform(ref, 'u_size', [w.w, w.h]);
            c.uniform(ref, 'u_fill', rgba(color(t, w.fill || 'panel')));
            c.uniform(ref, 'u_line', rgba(color(t, w.line || 'line')));
            c.uniform(ref, 'u_head', rgba(color(t, w.headColor || 'head')));
            c.uniform(ref, 'u_headH', [w.head || 0]);
            c.uniform(ref, 'u_border', [w.border === undefined ? 2 : w.border]);
            c.uniform(ref, 'u_radius', [w.radius || 0]);
        } else if (w.type === 'swatch') {
            c.uniform(ref, 'u_size', [w.w, w.h]);
            c.uniform(ref, 'u_n', [w.steps || 11]);
        } else if (w.type === 'swatchimg') this._blit(x, null, calibration.swatchImage(w.w, w.h, w.steps || 11));
        else if (w.type === 'boxes') {
            // the box list goes up as two vec4 arrays (x, y, w, h and headH, border, radius, headKind), 12 slots
            const list = (Array.isArray(w.boxes) ? w.boxes : []).filter((b) => b && isNum(b.x) && isNum(b.y) && isNum(b.w) && isNum(b.h)
                && !(b.toggle && !this._toggleOn(b.toggle))).slice(0, 12);
            const rects = [], styles = [];
            for (let i = 0; i < 12; i++) {
                const b = list[i];
                rects.push(b ? b.x - w.x : 0, b ? b.y - w.y : 0, b ? b.w : 0, b ? b.h : 0);
                styles.push(b ? b.head || 0 : 0, b ? (b.border === undefined ? 2 : b.border) : 0, b ? b.radius || 0 : 0, b && b.headColor === 'accent' ? 1 : 0);
            }
            c.uniform(ref, 'u_size', [w.w, w.h]);
            c.uniform(ref, 'u_bg', rgba(color(t, w.color || 'bg')));
            c.uniform(ref, 'u_hole', this._hole(w));
            c.uniform(ref, 'u_holeR', [this._holeRadius(w)]);
            c.uniform(ref, 'u_n', [list.length]);
            c.uniform(ref, 'u_box', rects, { type: 'vec4' });
            c.uniform(ref, 'u_boxStyle', styles, { type: 'vec4' });
            c.uniform(ref, 'u_fill', rgba(color(t, w.fill || 'panel')));
            c.uniform(ref, 'u_line', rgba(color(t, w.line || 'line')));
            c.uniform(ref, 'u_head', rgba(color(t, w.head || 'head')));
            c.uniform(ref, 'u_accent', rgba(color(t, w.accent || 'accent')));
        } else if (w.type === 'tiles') {
            const list = this._tiles(w), rects = [];
            for (let i = 0; i < TILE_MAX; i++) {
                const b = list[i];
                rects.push(b ? b.x - w.x : 0, b ? b.y - w.y : 0, b ? b.w : 0, b ? b.h : 0);
            }
            const zc = w.colors || ['bar1', 'bar2', 'hot'];
            c.uniform(ref, 'u_size', [w.w, w.h]);
            c.uniform(ref, 'u_bg', rgba(color(t, w.color || 'bg')));
            c.uniform(ref, 'u_n', [list.length]);
            c.uniform(ref, 'u_tile', rects, { type: 'vec4' });
            c.uniform(ref, 'u_geo', [isNum(w.radius) ? w.radius : 8, isNum(w.border) ? w.border : 1.5, isNum(w.strip) ? w.strip : 3, w.barH || 6]);
            c.uniform(ref, 'u_fill', rgba(color(t, w.fill || 'panel')));
            c.uniform(ref, 'u_warn', rgba(color(t, w.warn || 'warn')));
            c.uniform(ref, 'u_line', rgba(color(t, w.line || 'line')));
            c.uniform(ref, 'u_track', rgba(color(t, w.trackColor || 'track')));
            c.uniform(ref, 'u_accent', rgb(color(t, w.accent || 'accent')));
            c.uniform(ref, 'u_c1', rgb(color(t, zc[0])));
            c.uniform(ref, 'u_c2', rgb(color(t, zc[1] || zc[0])));
            c.uniform(ref, 'u_c3', rgb(color(t, zc[2] || zc[1] || zc[0])));
            c.uniform(ref, 'u_at', w.at || [0.6, 0.85]);
        }
        this._update(x, Date.now(), true);
    }

    /** A tiles widget's tiles in use: [{ x, y, w, h, slot, bar }], the ones with a valid rect, toggles on, TILE_MAX at most. */
    _tiles(w) {
        return (Array.isArray(w.tiles) ? w.tiles : []).filter((b) => b && isNum(b.x) && isNum(b.y) && isNum(b.w) && isNum(b.h)
            && !(b.toggle && !this._toggleOn(b.toggle))).slice(0, TILE_MAX);
    }

    /** A widget's map hole in layer px, inset by "holeInset" (6) a side, while "holeWhen" is on; else no hole. */
    _hole(w) {
        const on = w.holeWhen === true || (w.holeWhen && this.setting(w.holeWhen) === true);   // true: always cut
        const h = w.hole && on ? w.hole : null;
        if (!h) return [0, 0, 0, 0];
        const inset = isNum(w.holeInset) ? w.holeInset : 6;
        return [h[0] + inset - w.x, h[1] + inset - w.y, Math.max(0, h[2] - 2 * inset), Math.max(0, h[3] - 2 * inset)];
    }

    _holeRadius(w) { return isNum(w.holeRadius) ? w.holeRadius : 28; }

    /**
     * Now playing from HmiMediaState: playerMetadata (two lines, each tagged TITLE / ARTIST / ALBUM, or three rows)
     * and trackProgress (elapsed, total). Only the front screen's (sink FRONT). The first few values are logged, so a
     * car's log shows what it really sends (the time unit, which source fills it).
     */
    _mediaFeed(kind, v) {
        if (!v || typeof v !== 'object') return;
        if (v.sink !== undefined && v.sink !== 0 && v.sink !== 'FRONT') return;
        const m = this.media || (this.media = { title: '', artist: '', elapsed: 0, total: 0, at: 0, moved: 0 });
        this.mediaLogged = (this.mediaLogged || 0) + 1;
        if (this.mediaLogged <= 6) this.log.info('media ' + kind + ': ' + JSON.stringify(v).slice(0, 300));
        if (kind === 'meta') {
            const type = (t) => MEDIA_TYPES[t] || String(t || '').toUpperCase();
            const line = (s) => String(s === undefined || s === null ? '' : s).replace(/\s+/g, ' ').trim();
            const lines = [[line(v.firstLineText), type(v.firstLineType)], [line(v.secondLineText), type(v.secondLineType)]];
            let title = '', artist = '';
            lines.forEach(([t, k]) => { if (!t) return; if (k === 'TITLE' && !title) title = t; else if (k === 'ARTIST' && !artist) artist = t; });
            if (!title) title = (lines.find(([t, k]) => t && k !== 'ARTIST' && t !== artist) || [''])[0];
            if (!artist) artist = (lines.find(([t]) => t && t !== title) || [''])[0];
            if (!title && v.threeRowText) {
                const rows = String(v.threeRowText).split(/[\r\n]+/).map(line).filter(Boolean);
                title = rows[0] || ''; artist = rows[1] || '';
            }
            // the lines name the artist and the album, not the song: CarPlay's own record has it (_playerFeed), if it is this one's
            this.mediaMeta = v;
            const p = this.player, same = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
            if (p && p.title && !lines.some(([t, k]) => t && k === 'TITLE') && !v.threeRowText &&
                lines.some(([t, k]) => (k === 'ARTIST' && same(t, p.artist)) || (k === 'ALBUM' && same(t, p.album)))) { title = p.title; artist = p.artist || artist; }
            // the song as the car sends it, for our menu's media page, which draws Arabic too (arabic.js); the themes' own
            // fonts have Latin letters only: a title they can't show gives its place to the artist (the owner's car, Dec 27
            // 2026: an Arabic title was dropped whole and every theme took it for nothing playing)
            const otherSong = title !== (m.titleFull || '') && !mediaReadable(title);
            m.titleFull = title; m.artistFull = artist;
            m.latin = mediaReadable(title);
            artist = mediaReadable(artist) ? mediaText(artist) : '';
            if (m.latin) title = mediaText(title); else { title = title ? artist || 'Playing' : ''; artist = ''; }
            // what the car sent, for the Lyric HUD's check on the page (_mediaDiag)
            m.raw = [mediaText(v.firstLineText), v.firstLineType, mediaText(v.secondLineText), v.secondLineType, v.threeRowText ? mediaText(String(v.threeRowText).replace(/[\r\n]+/g, ' / ')) : ''];
            if (title !== m.title || artist !== m.artist || otherSong) {
                if (title) this.log.info('media: now ' + (m.latin ? '' : '(title in another script, on the menu\'s media page) ') + '"' + title + '" by ' + (artist || '?') + ' (lines: ' + JSON.stringify(m.raw.slice(0, 4)) + (m.raw[4] ? ', rows ' + m.raw[4] : '') + ', track ' + v.trackId + ')');
                // a new song: its progress may already have come (the head unit sends either first); kept when it is this track's
                const same = m.progTrack !== undefined && v.trackId !== undefined && String(m.progTrack) === String(v.trackId);
                if (!same) { m.elapsed = 0; m.total = 0; m.moved = 0; m.base = 0; m.baseAt = Date.now(); m.playing = true; m.fine = false; }
                m.since = Date.now();
            }
            m.title = title; m.artist = artist; m.track = v.trackId;
        } else {
            const e = Number(v.elapsed), t = Number(v.total);
            if (!isFinite(e) || !isFinite(t) || v.hasProgress === false) { m.total = 0; return; }
            // milliseconds or seconds: a track over ~3 hours in seconds is unlikely, so a big total is ms
            const k = t > 10800 ? 1000 : 1, now = Date.now(), pos = e / k;
            const newTrack = m.progTrack === undefined || String(m.progTrack) !== String(v.trackId) || !m.total;
            this._mediaClock(m, pos, now, newTrack, k === 1000);
            if (pos !== m.elapsed) m.moved = now;
            m.elapsed = pos; m.total = t / k; m.at = now; m.progTrack = v.trackId;
        }
    }

    /** The key of the playing song's cover, '' without one: CarPlay's file for it, read while the media page shows (cover_art.js). */
    _coverKey() {
        const p = this.player, m = this.media, mine = !!(p && p.title && m && m.titleFull === p.title);
        if (!this.coverArt) this.coverArt = new CoverArt({ log: this.log, changed: () => { if (this.menu) this._guard('album cover', () => this.menu.tick()); } });
        // (the record comes once without the file at a new song, then with it)
        this.coverArt.want(mine ? p.cover : '');
        return this.coverArt.key;
    }
    /** CarPlay's own record of the song playing (MediaPlayer, instance CarPlayMedia): a list of { key, value }. */
    _playerFeed(v) {
        if (!Array.isArray(v)) return;
        const o = {}, val = (x) => (x && typeof x === 'object' ? (x.stringValue !== undefined ? x.stringValue : x.numeric !== undefined ? x.numeric : '') : x);
        v.forEach((e) => { if (e) { const k = PLAYER_KEYS[e.key] || String(e.key), s = val(e.value); if (s !== undefined && s !== null) o[k] = String(s).replace(/\s+/g, ' ').trim(); } });
        const keys = v.map((e) => (e ? PLAYER_KEYS[e.key] || String(e.key) : '?')).join(' ');
        if (keys !== this.playerSaid && (this.playerLines = (this.playerLines || 0) + 1) <= 8) { this.playerSaid = keys; this.log.info('carplay song: the car has ' + (keys || 'nothing')); }
        const p = { title: o.TITLE || '', artist: o.ARTIST || '', album: o.ALBUM || '', cover: o.COVER_FILE || '' }, was = this.player || {};
        this.player = p;
        if ((p.title !== was.title || p.artist !== was.artist || p.album !== was.album) && this.mediaMeta) this._mediaFeed('meta', this.mediaMeta);
    }

    /** The Lyric HUD's texts (lyrics.js): looked up once per song, the line for the song's position now. */
    _lyricText(tok) {
        const m = this.media, on = this._mediaOn() && m.latin !== false;      // (lyrics in another script can't be drawn)
        if (!on) { this.lyrics.song('', '', 0); return tok === 'lyricInfo' ? 'NOTHING PLAYING' : ''; }
        // the song's length picks the right version of it: wait for it (5 s at most: some sources never send one)
        if (m.total > 0 || Date.now() - (m.since || 0) > 5000) this.lyrics.song(m.title, m.artist, m.total || 0);
        if (tok === 'lyricSong') {
            // Musixmatch's lyrics are credited (its terms): the song and "LYRICS BY MUSIXMATCH" take turns, 6 s each
            if (this.lyrics.source === 'musixmatch' && this.lyrics.state === 'synced' && Math.floor(Date.now() / 6000) % 2 === 1) return 'LYRICS BY MUSIXMATCH';
            const t = (m.title + (m.artist ? '  -  ' + m.artist : '')).replace(/[^\x20-\x7e]/g, ''); return t.length > 44 ? t.slice(0, 41) + '...' : t;
        }
        const e = this._mediaElapsed(), shift = (Number(this.setting('lyricShift')) || 0) / 1000;   // the timing setting, ms (+: earlier)
        const a = this.lyrics.at(e === null ? null : e + shift);
        if (tok === 'lyricInfo') {
            return { synced: '', looking: 'LOOKING UP THE LYRICS', missing: 'NO TIMED LYRICS FOR THIS SONG', instrumental: 'INSTRUMENTAL',
                offline: 'NO INTERNET FOR LYRICS', none: '' }[a.state] || '';
        }
        if (tok === 'lyricNext') return a.next.length > 34 ? a.next.slice(0, 31) + '...' : a.next;
        // the line in up to two rows of about LYRIC_ROW characters, split at a word
        const words = String(a.line || (a.state === 'synced' && !a.line ? '' : '')).split(' ');
        let r1 = '', r2 = '';
        words.forEach((w) => { if (!r2 && (r1 + ' ' + w).trim().length <= LYRIC_ROW) r1 = (r1 + ' ' + w).trim(); else r2 = (r2 + ' ' + w).trim(); });
        if (r2.length > LYRIC_ROW) r2 = r2.slice(0, LYRIC_ROW - 3) + '...';
        return tok === 'lyric1' ? r1 : r2;
    }

    /** Something is playing that has a title (the music panel shows it; "showWhen": "media"). */
    _mediaOn() { return !!(this.media && this.media.title); }

    /**
     * The song's clock (Dec 8 2026, the owner's video: the Lyric HUD stood on one line for 14 s). It used to count on from
     * the last position only for 2.5 s after the position last changed, and the head unit sends it seldom, so the clock
     * stopped between. Now it runs from the last position for as long as the song plays, and a position decides only:
     *   - playing or paused: it moved on since the last one (playing), or it stayed the same for over 1.2 s (paused);
     *   - where the clock is: a jump of more than 1.5 s (a seek, a new song) puts it there; otherwise a position the head
     *     unit counts in whole seconds (it floors them) keeps the clock within the second it names: moved up when the clock
     *     is behind it, pulled back when a second or more ahead, left alone inside it (so it doesn't step back a second at
     *     every report); a position in ms ("fine") is taken as it comes.
     */
    _mediaClock(m, pos, now, newTrack, fine) {
        const est = this._mediaElapsed();
        if (newTrack || est === null || m.base === undefined) { m.base = pos; m.baseAt = now; m.playing = true; m.fine = fine; return; }
        const de = pos - m.elapsed, dt = (now - m.at) / 1000;
        if (de > 0.2 || de < -0.5) m.playing = true;                  // moved on (or back: a seek)
        else if (de === 0 && dt >= 1.2 && now - m.moved >= 1200) m.playing = false;
        m.fine = fine;
        const set = (p) => { m.base = p; m.baseAt = now; };
        if (!m.playing) { set(pos); return; }
        if (fine || Math.abs(pos - est) > 1.5) { set(pos); return; }
        if (est < pos) set(pos);                                      // behind the second it names
        else if (est >= pos + 1) set(pos + 0.95);                     // a second or more ahead of it
    }

    /** The track's elapsed seconds now: the song's clock (_mediaClock), running while it plays. */
    _mediaElapsed() {
        const m = this.media;
        if (!m || !m.total || m.base === undefined) return null;
        const run = m.playing ? (Date.now() - m.baseAt) / 1000 : 0;
        return Math.max(0, Math.min(m.total, m.base + run));
    }

    /** Showcase's colour (rgb 0..255): the "scColor" setting's, or the drive mode's with 'mode'. */
    _scColor() {
        return SC.COLORS[this._scColorName()];
    }
    /** Showcase's colour by name: the setting's, or with 'mode' the drive mode's (blue, green in Eco Pro, red in Sport). */
    _scColorName() {
        const c = this.ctx.settings.item('scColor') ? this.setting('scColor') : 'mode';
        if (SC.COLORS[c]) return c;
        return this.driveMode === 'sport' ? 'red' : this.driveMode === 'eco' ? 'green' : 'blue';
    }
    /** Showcase: the picture (SC.PW x SC.PH at the widget's size), or nothing (transparent: the frame's dark window) without one. */
    _scPicPaint(x) {
        x.mediaV = this._scKey();
        const w = x.w, ok = this.shows.hasPicture() && w.w === this.shows.pw && w.h === this.shows.ph;
        if (ok) { this._blit(x, null, this.shows.pic); return; }
        // no picture: the window dark and opaque (the cluster's own dials would show through a see-through one), and
        // without a clip either the phone link's QR code on its left
        const buf = Buffer.alloc(w.w * w.h * 4);
        for (let i = 0; i < buf.length; i += 4) { buf[i] = 4; buf[i + 1] = 6; buf[i + 2] = 14; buf[i + 3] = 255; }
        const code = !this.shows.hasClip() && this.target === 'panel' ? this._qrRgba(SC.QR[2]) : null;
        if (code) {
            const [qx, qy, qs] = SC.QR;
            for (let y = 0; y < qs; y++) code.copy(buf, ((qy + y) * w.w + qx) * 4, y * qs * 4, (y + 1) * qs * 4);
        }
        this._blit(x, null, buf);
    }
    /** What the Showcase picture layer shows: redrawn when it changes. */
    _scKey() { return this.shows.version + '|' + (this.relay ? this.relay.url() : ''); }
    /** The phone link's QR code, px x px RGBA (null without the link), kept for the address. */
    _qrRgba(px) {
        if (!this.relay) return null;
        const url = this.relay.url(), k = url + '|' + px;
        if (this.qrCache && this.qrCache.k === k) return this.qrCache.buf;
        let buf = null;
        try { buf = qr.rgba(qr.encode(url), px); } catch (e) { this.log.warn('QR code: ' + e.message); }
        this.qrCache = { k, buf };
        return buf;
    }
    /**
     * The phone link brought an upload (relay.js): kept, or the reason it wasn't (shown on the phone). A clip comes as a
     * file's path, ours to keep or remove.
     */
    _relayTake(kind, buf, h) {
        const gone = () => { if (typeof buf === 'string') { try { fs.unlinkSync(buf); } catch (e) { /* gone */ } } };
        if (kind === 'loc') {
            // the phone page's Weather button: where the phone is, for the weather in the theme ({ lat, lon } as JSON)
            let j = null;
            try { j = JSON.parse(Buffer.isBuffer(buf) ? buf.toString('utf8') : ''); } catch (e) { /* not JSON */ }
            return j && this.fxPlace(Number(j.lat), Number(j.lon)) ? null : 'The car could not keep the location';
        }
        // the owner, Dec 9 2026: the phone kept saying the car wasn't parked while it was: for testing, uploads are taken
        // whatever the car's speed and gear; what the car read is logged, to find why the check failed (_parkedSlow)
        if (kind !== 'clear') { const d = this.car.data(); this.log.info('phone upload (' + kind + '): speed ' + d.speed + ' km/h, gear ' + (d.stage || 'not known') + ', parked check ' + (this._parkedSlow() ? 'passes' : 'fails')); }
        if (kind === 'pic') { if (!this.shows.savePicture(buf)) return 'The picture is the wrong size: update the phone page'; this._hudShowcase(true); return null; }
        if (kind === 'clip') { if (typeof buf !== 'string') return 'Broken clip'; if (!this.shows.takeClip(buf)) return 'The clip is the wrong size: update the phone page'; this._hudShowcase(true); return null; }
        if (kind === 'dashmask') {
            // the phone page's Dash colour tab: a mask from the owner's photo of their own dash (oem_tint_custom.js)
            if (!this.tintCustom) return 'BMW dash colour is on the cluster: scan the cluster\'s code (Phone tab, Cluster)';
            if (!Buffer.isBuffer(buf)) return 'Broken upload';
            return this.tintCustom.save(buf, h);
        }
        if (kind === 'clear') {
            // the phone's Remove buttons: the picture or the clip; Dash colour's "Back to the standard mask"
            const what = h && h.what;
            if (what === 'dashmask') { if (!this.tintCustom) return 'BMW dash colour is on the cluster: scan the cluster\'s code (Phone tab, Cluster)'; this.tintCustom.clear(); return null; }
            if (what === 'pic' || what === 'clip') {
                this.shows.clear(what === 'pic' ? 'picture' : 'clip');
                if (!this.shows.hasPicture() && !this.shows.hasClip()) this._hudShowcase(false);
                return null;
            }
            return 'Nothing to remove';
        }
        gone();
        return 'This car does not know "' + kind + '": update Custom Clusters';
    }
    /**
     * The HUD's phone link (the owner, Dec 12 2026: a video sent to the HUD never showed, because "Match the cluster theme"
     * kept the theme's HUD up and came back on at every start). on: a picture or clip arrived, so the HUD shows Showcase
     * (matching off, Showcase for every drive mode); main.js leaves matching off at the next start while the HUD is on
     * Showcase. off: the phone removed the last of them, so the HUD matches the cluster again. The clip still plays only in Park.
     */
    _hudShowcase(on) {
        if (this.target !== 'hud') return;
        const s = this.ctx.settings, has = (k) => { try { return !!s.item(k); } catch (e) { return false; } };
        if (on) {
            if (has('follow')) s.set('follow', false);
            ['hudLayout', 'inComfort', 'inSport', 'inEco'].forEach((k) => { if (has(k) && this.setting(k) !== 'sc') s.set(k, 'sc'); });
            this.log.info('phone: picture or clip for the HUD, the HUD shows Showcase (Match the cluster theme off until another HUD is picked)');
        } else if (has('follow') && this.setting('hudLayout') === 'sc') {
            s.set('follow', true);
            this.log.info('phone: nothing left to show, the HUD matches the cluster theme again');
        }
    }
    /** Waze on Cluster's map showing on its own slot (the middle of BMW's dash): the picture there keeps out of its way. */
    _wazeOnMap() {
        const st = this.waze && this.waze.st;
        return !!(st && (st.state === 'showing' || st.state === 'starting') && (st.target || 'map') === 'map' && !st.hosted);
    }
    /** The car in Park (or, with no gear known, standing still): the clip plays. */
    /* ---------------- the welcome and goodbye, the weather in the theme (cluster_fx.js) ---------------- */

    /** One of our themes shows on the cluster and the car is on: the fx connection may have layers. */
    _fxWanted() {
        return this.target === 'panel' && !!this.activeName && this.activeName !== 'off' && !this.vehHeld && !this.vstate.hold() && !this.guardHit
            && !(this.screen && this.screen.yielded) && this.client.ready && !this.asideHid;
    }
    /** The weather to show now: the "weather" setting's preview, else the weather where the car is (and the sun). */
    _fxWeather() {
        const set = this.ctx.settings.item('weather') ? this.setting('weather') : 'off';
        if (!set || set === 'off') return null;
        if (set === 'storm') return { kind: 'rain', storm: true, strength: 1 };
        if (set !== 'auto') return { kind: set, strength: set === 'stars' || set === 'dusk' ? 1 : 0.75 };
        const w = this.weatherSrc ? this.weatherSrc.now() : null;
        if (w && (w.kind === 'rain' || w.kind === 'snow')) return { kind: w.kind, storm: w.storm, strength: w.strength };
        if (w && w.storm) return { kind: 'rain', storm: true, strength: 0.6 };
        if (w && w.kind === 'fog') return { kind: 'fog', strength: 0.7 };
        // dry: the sun by the place (sun.js): a glow round sunrise and sunset, shooting stars on a clear night
        const p = this.weatherSrc && this.weatherSrc.where();
        if (!p) return null;                     // nowhere known (_weatherPlace): no glow or stars from somewhere else either
        const pl = [p.lat, p.lon], now = Date.now();
        for (const off of [-1, 0, 1]) {
            const t = sun.sunTimes(now + off * 86400000, pl[0], pl[1]);
            if (t && (Math.abs(now - t.sunrise) < 40 * 60000 || Math.abs(now - t.sunset) < 40 * 60000)) return { kind: 'dusk', strength: 1 };
        }
        if (w && w.kind === 'clear' && sun.isNight(now, pl[0], pl[1])) return { kind: 'stars', strength: 1 };
        return null;
    }
    /** Every 250 ms: the weather (the goodbye in Park is gone: the owner, Dec 9 2026). */
    _fxTick() {
        this._fxWxCheck = (this._fxWxCheck || 0) + 1;
        if (this._fxWxCheck % 40 === 0) this.fx.sync();                  // the weather, every 10 s
        if (this.mst) this.mst.want(!!REVEAL_SET[this.activeName] && this._fxWanted() && this.setting('intro') !== false);
        this._bmwWin();
    }
    /** "intro" switched on: the welcome plays, so it can be seen. */
    fxPreview() { if (this.fx && this._fxWanted()) { this.fx.cover(); clearTimeout(this.fxOpenT); this.fxOpenT = setTimeout(() => this._guard('welcome', () => this.fx.welcome()), 800); } }
    /** The phone page sent where it is (its Weather button). */
    fxPlace(lat, lon) {
        if (this.weatherSrc) return this.weatherSrc.setPlace(lat, lon);
        // the HUD's link: kept where the cluster's weather reads it (the same data folder)
        if (!isNum(lat) || !isNum(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return false;
        try { fs.writeFileSync(path.join(this.ctx.dataDir || '.', 'location.json'), JSON.stringify({ lat: Math.round(lat * 100) / 100, lon: Math.round(lon * 100) / 100, at: Date.now() })); return true; } catch (e) { return false; }
    }

    _parkedNow() {
        const d = this.car.data(), v = this._raw('speed');
        if (d.demo === true) return true;
        if (d.stage) return d.stage === 'P';
        return isNum(v) && v < 1;
    }
    /**
     * Stopped enough to take a picture or clip from the phone: in Park (whatever the last speed said), or under 5 km/h,
     * or no speed, or a slow speed the car hasn't changed for 4 s (the owner, Dec 9 2026: the phone said the car wasn't
     * parked while it was: the head unit can stop sending the speed as the car stops, so its last reading stays above 0).
     */
    _parkedSlow() {
        const d = this.car.data(), v = this._raw('speed');
        if (d.demo === true || d.stage === 'P' || !isNum(v) || v < 5) return true;
        return v < 20 && Date.now() - (this.spChangedAt || 0) > 4000;
    }
    /** The clip's player: the next frame CLIP_FPS times a second to every shown scvideo layer; stops itself once there is none. */
    _scPlayer() {
        if (this.scTimer) return;
        this.scBuf = this.scBuf || Buffer.alloc(this.shows.fb);
        this.scTimer = setInterval(() => this._guard('clip', () => {
            let any = false;
            this.widgets.forEach((x) => {
                if (x.w.type !== 'scvideo') return;
                any = true;
                if (!x.shown || !x.c.ready) return;
                const i = x.frameI || 0;
                if (this.shows.readFrame(i, this.scBuf)) x.c.frame(x.ref, this.scBuf, i + 1);
                x.frameI = (i + 1) % Math.max(1, this.shows.frames);
            });
            if (!any) { clearInterval(this.scTimer); this.scTimer = null; }
        }), Math.round(1000 / SC.CLIP_FPS));
    }
    /** "showWhen": "media" / "!media" (the music panel or what shows instead), "mapUp" / "!mapUp": empty otherwise. */
    _shownNow(w) {
        const sw = w.showWhen;
        if (sw === 'media') return this._mediaOn();
        if (sw === '!media') return !this._mediaOn();
        if (sw === 'mapUp') return this.setting('mapUp') === true;
        if (sw === '!mapUp') return this.setting('mapUp') !== true;
        // a "mapWin" theme opened by BC whose map isn't there yet (Game Boi: the widened console says what Waze is doing)
        if (sw in SWEEP_SHOW) return this._g5Side(w) === SWEEP_SHOW[sw];      // One Piece Gear 5: its picture's numbers
        if (typeof sw === 'string' && sw.indexOf('mh:') === 0) { const o = this._mhShow(); return sw.slice(3).split('+').every((k) => o[k] === true); }      // M Hybrid (_mhShow)
        if (typeof sw === 'string' && sw.indexOf('wl:') === 0) { const o = this._wl(); return sw.slice(3).split('+').every((k) => o.show[k] === true); }      // Wasteland (_wl)
        if (sw === 'wazeWait') return this.wazeView === true && this.setting('mapUp') !== true && this.mapExt >= 1;
        return true;
    }

    /**
     * A "mapLive" layout's map window, opened or closed as the Waze map comes or goes: only its own layers' u_hole changes
     * (no widget of it toggles on mapUp), so the theme stays up instead of being built again (seconds on the car).
     */
    _mapLive() {
        this.mapShown = this.setting('mapUp');
        this.widgets.forEach((x) => { if (!x.sheet && x.c && x.w.holeWhen === 'mapUp') x.c.uniform(x.ref, 'u_hole', this._hole(x.w)); });
        this._status();
    }

    _tick() {
        const now = Date.now(), gap = this.tickWas ? now - this.tickWas : 0;
        this.tickWas = now;
        // the app held up: how long, and whether the memory collector was it (the owner, Dec 29 2026: a cruise value late)
        if (gap > 300 && gap < 60000 && this.target === 'panel' && (this.heldN = (this.heldN || 0) + 1) <= 60) this.log.info('held up ' + gap + ' ms' + (memTidy && now - memTidy.at < gap + 400 ? ', the memory tidied in it: ' + memTidy.tookMs + ' ms' : '') + (now - (this.builtAt || 0) < 4000 ? ', a cluster being built' : ''));
        this._mapStep();
        this._marioTick();
        this._smoothRpm(now);
        this._cueTick(now);
        if (now - (this.bumpAt || 0) >= 1000) { this.bumpAt = now; smartTemps.bumpTick(this); }
        // the 0-60 timer only on the car's own data (the demo drive would set a best time)
        if (!this.car.data().demo) this.runs.update(this.car.data().speed, now, this.setting('units') === 'us' ? 'us' : 'metric');
        this._trip(now);
        this._gTick(now);
        const b = this._boost();
        if (isNum(b) && (!isNum(this.boostPeak) || b > this.boostPeak)) this.boostPeak = b;
        if (!this.client.ready) return;
        // shift light: blink the whole bar at 8 Hz once the rpm reaches the redline
        const rpm = this._raw('rpm');
        const flashing = isNum(rpm) && rpm >= this.setting('redline') - 150;
        this.flash = flashing ? Math.floor(now / 62.5) % 2 === 0 : false;
        // the count-in's latched flash: the shift bars and arcs flash with it at 5 Hz (shift_cue.js)
        if (!flashing && this._countIn() && this.cue.now.shift) this.flash = this.cue.blink(now);
        // a theme with an animation clock: the readouts go out with its frames (_frameWidgets), not on this timer
        if (!this.marioClockTimer && !this._opening()) this.widgets.forEach((x) => this._guard('widget ' + x.w.id, () => this._update(x, now, false)));
    }

    /**
     * The readouts (speed, rpm, gauges) updated just before the theme clock goes out, about 30 times a second, so
     * cluster-render draws them in the same frame as the animation instead of in frames of their own between its frames
     * (the owner, Dec 9 2026: on Lighter the speedo was much better but still a little behind).
     */
    _frameWidgets(now) {
        if (!this.client.ready || now - (this.fwAt || 0) < 28 || this._opening()) return;
        this.fwAt = now;
        this.widgets.forEach((x) => this._guard('widget ' + x.w.id, () => this._update(x, now, false)));
        if (this.ghost) this._guard('last theme', () => this._ghostLive(now));
    }

    /** This drive's distance and moving time (the car's own data only; standing still doesn't count). */
    _trip(now) {
        const d = this.car.data(), dt = this.tripT ? Math.min(1000, now - this.tripT) : 0;
        this.tripT = now;
        if (d.demo || !isNum(d.speed) || d.speed < 2) return;
        this.tripKm += d.speed * dt / 3600000;
        this.tripMs += dt;
    }

    /** km/h: the average moving speed this drive, from the first minute on (null before it, 54 on the demo). */
    _avgSpeed() {
        if (this.car.data().demo) return 54;
        return this.tripMs >= 60000 ? this.tripKm / (this.tripMs / 3600000) : null;
    }

    /** BMW-like tach: a 120 ms filter, and a readout that moves in 50 rpm steps, only by 40 rpm or more. */
    _smoothRpm(now) {
        const test = this._testRpm(now);
        const raw = isNum(test) ? test : this.car.data().rpm;
        const dt = this.lastTickT ? Math.min(500, now - this.lastTickT) : 0;
        this.lastTickT = now;
        if (!isNum(raw)) { this.rpmF = null; this.rpmShown = null; return; }
        this.rpmF = isNum(this.rpmF) ? this.rpmF + (raw - this.rpmF) * (1 - Math.exp(-dt / 120)) : raw;
        if (!isNum(this.rpmShown) || Math.abs(this.rpmF - this.rpmShown) >= 40) this.rpmShown = Math.max(0, Math.round(this.rpmF / 50) * 50);
    }

    /** True when a Game Boi console's car went round from the road's end to its start (no glide back across the road). */
    _carWrapped(x, carX, travel) {
        const g = x.gl && x.gl.u_d;
        return !!g && Math.abs(carX - g.to[3]) > travel / 2;
    }

    /** The drive mode as BMW colour's setups name it: 'comfort', 'sport', 'sportplus', 'eco', 'hybrid', 'electric' or ''. */
    oemSlot() { return oemSlotOf ? oemSlotOf(this.driveMode, this.driveVariant, this.drivePhev) : ''; }
    /** The setup showing in the drive mode now: a mode's name, or '' for every mode's. */
    oemUsed() { return this.oemModes ? this.oemModes.used(this.oemSlot(), this.driveMode) : ''; }
    /** A BMW colour choice as the drive mode has it: its own setup's, else the setting. */
    _oemVal(k) {
        const v = this.oemModes ? this.oemModes.get(this.oemUsed(), k) : undefined;
        return v === undefined ? this.setting(k) : v;
    }
    /** A value a BMW colour setting takes (a kept setup is read from a file). */
    _oemOk(k, v) {
        const s = this.ctx.settings.item(k);
        return !!s && (s.type === 'choice' ? (s.options || []).some((o) => o[0] === v) : isNum(v) && (!s.steps || s.steps.indexOf(v) >= 0));
    }
    /** BMW dash colour's style: 'plain' (one colour), 'mfade' (red to yellow on the dials, oem_style_map.js) or 'hue' (the same
     * with the owner's two colours, oemFadeA and oemFadeB). */
    _oemStyle() { const v = this._oemVal('oemStyle'); return v === 'mfade' || v === 'hue' ? v : 'plain'; }
    /** The Presets style's pick (oemPreset), M fade when unknown. */
    _oemPreset() { const v = this._oemVal('oemPreset'), P = OEM_PRESETS; return P && P[v] ? v : 'mfade'; }
    /** The menu's accent with a preset: its top colour (M fade: its red, as before). */
    _presetAccent() { const k = this._oemPreset(), P = OEM_PRESETS; return k === 'mfade' || !P ? [1, 0.3, 0.16] : P[k].t2; }
    /** A hue setting (0..345), or d. */
    _hueSetting(k, d) { const v = this._oemVal(k); return isNum(v) && v >= 0 && v < 360 ? v : d; }
    /** The BMW colour picked (oemTint, a hue 0..359) as rgb 0..1, or null for BMW's own white. */
    _oemRgb() {
        const h = this._oemVal('oemTint');
        return isNum(h) && h >= 0 && h < 360 && hueRgb ? hueRgb(h) : null;
    }

    /**
     * A gauge uniform that glides: the service animates it from where it is now to v over the time since its last
     * update (see GLIDE_MIN), so the needle moves every frame. The first value, a forced one (rebuild, theme) and
     * "smoothGauges" off set it at once.
     */
    _glide(x, name, v, force) {
        const opts = v.length > 1 ? { type: 'vec' + v.length } : undefined;
        const now = Date.now(), g = x.gl || (x.gl = {}), s = g[name];
        if (force || !s || this.setting('smoothGauges') === false || !x.c.animate) {
            if (s && s.anim) x.c.stop(x.ref, s.anim);
            x.c.uniform(x.ref, name, v, opts);
            g[name] = { from: v.slice(), to: v.slice(), t: now, ms: 1, anim: 0 };
            return;
        }
        const f = Math.min(1, (now - s.t) / s.ms), at = s.from.map((a, i) => a + (s.to[i] - a) * f);
        const ms = Math.round(Math.max(GLIDE_MIN, Math.min(GLIDE_MAX, now - s.t)));
        const r = (n) => Math.round(n * 10000) / 10000;
        // the plain value first (a service without uniform animations still shows it), then the glide on top of it
        x.c.uniform(x.ref, name, v, opts);
        const anim = x.c.animate(x.ref, { property: 'uniform', name, keys: [[0].concat(at.map(r)), [ms].concat(v.map(r))], interp: 'linear', anim: s.anim });
        if (!anim) { g[name] = { from: v.slice(), to: v.slice(), t: now, ms: 1, anim: 0 }; return; }
        g[name] = { from: at, to: v.slice(), t: now, ms, anim };
    }

    /** A picture from hud/art. "artKm": the same picture for km/h (Mario's dial: its numbers and unit are in the picture),
     *  shown while Units is km/h; painted again only when that changes. */
    _artPaint(x) {
        const w = x.w, name = w.artKm && this.setting('units') !== 'us' ? w.artKm : w.art;
        if (x.artName === name) return;
        x.artName = name;
        const a = Mario.artRgba(hudData, name);
        if (a) this._blit(x, null, a.rgba); else this.log.warn('widget "' + w.id + '": art "' + name + '" missing');
    }

    _update(x, now, force) {
        const w = x.w;
        if (w.type === 'atext') {
            if (!force && now - x.lastPaint < (w.rate || TEXT_MS)) return;
            const s = this._resolve(w.text);
            if (!force && s === x.last) return;
            x.last = s; x.lastPaint = now;
            x.c.uniform(x.ref, 'u_text', this._atlasCodes(x, s), { type: 'vec4' });
        } else if (w.type === 'gtext') {
            // no rate limit: a new value is two small uniforms, nothing to upload
            const s = !this._shownNow(w) ? '' : this._resolve(w.text);
            const sportNow = this.driveMode === 'sport', a = x.atlas;
            const c1 = color(this.theme, w.color || 'fg');
            const c2 = w.color2 ? color(this.theme, (sportNow && w.sportColor2) || w.color2) : c1;
            const ol = a.duo ? color(this.theme, (sportNow && w.sportOutline) || w.outline) : null;
            const look = c1.join() + '|' + c2.join() + '|' + (ol ? ol.join() : '');
            if (force || look !== x.lastLook) {
                x.lastLook = look;
                x.c.uniform(x.ref, 'u_c1', rgba(c1), { type: 'vec4' });
                x.c.uniform(x.ref, 'u_c2', rgba(c2), { type: 'vec4' });
                x.c.uniform(x.ref, 'u_ol', ol ? rgba(ol) : [0, 0, 0, -1], { type: 'vec4' });
            }
            if (!force && s === x.last) return;
            x.last = s; x.lastPaint = now;
            const g = this._gCodes(x, s);
            x.c.uniform(x.ref, 'u_gc', g.gc, { type: 'vec4' });
            x.c.uniform(x.ref, 'u_gl', g.gl, { type: 'vec4' });
        } else if (w.type === 'artimg') { if (w.artKm) this._artPaint(x); }
        else if (w.type === 'nav') this._navUpdate(x, now, force);
        else if (w.type === 'cruise') this._cruisePaint(x, force);
        else if (w.type === 'garland') this._garlandTick(x, now);
        else if (w.type === 'text') {
            if (!force && now - x.lastPaint < (w.rate || TEXT_MS)) return;
            let s = (w.navHide && this.navShown) || smartTemps.hidden(this, w) || !this._shownNow(w) ? '' : this._resolve(w.text);   // nav turn showing / "showWhen"
            // "sportColor" / "sportColor2" / "sportOutline": the roles to use while the car is in Sport (Beerus Space: blue in
            // Comfort, purple in Sport)
            const sportNow = this.driveMode === 'sport';
            let role = (sportNow && w.sportColor) || w.color || 'fg';
            if (w.colorBy === 'verdict' && this.score.last) role = VERDICT[this.score.last.verdict] || role;
            if (w.near && this._nearMark(w.near[0]) === w.near[1]) role = w.nearColor || 'fg';
            // a readout slot goes red / blue at the shift point only while it shows engine speed or the shift point
            const shiftish = !w.slot || ['rpm', 'shiftAt'].indexOf((this.slotSensor(this.activeName, w.slot, this.layoutSlots) || {}).id) >= 0;
            if ((w.hotWhen || w.coldWhen) && shiftish) {
                const sp = this._shift();
                if (w.coldWhen && sp[w.coldWhen]) role = VERDICT.COLD;
                if (w.hotWhen && sp[w.hotWhen]) role = 'hot';
            }
            role = smartTemps.role(this, w, role);       // temperature bands (cold, warming, hot), outside ice
            // over its warning limit: the value flashes in the shift red
            // ("warnFlash": false: not on a tile that turns red itself, the Dyno theme's)
            if (w.warnFlash !== false && this._warning(w) && Math.floor(now / WARN_FLASH_MS) % 2 === 0) role = 'hot';
            // "scroll": true: a text wider than the box runs through it (a song title): still for 2 s, then 36 px a second,
            // still for 1.5 s at the end, then back to the start
            let scrollX = 0, wide = 0;
            if (w.scroll && s) {
                wide = Math.ceil(textRaster.measure(s, w.font, w.spacing)) + 4;
                if (wide > w.w) {
                    if (x.scrollText !== s) { x.scrollText = s; x.scrollT0 = now; }
                    const run = wide - w.w, tt = (now - x.scrollT0) / 1000, cyc = 2 + run / 36 + 1.5;
                    const u = tt % cyc;
                    scrollX = Math.round(Math.min(run, Math.max(0, (u - 2) * 36)));
                    // a scrolling text repaints on its own 30 Hz timer: the 20 Hz tick would make it step unevenly
                    if (!this.scrollTimer) this.scrollTimer = setInterval(() => this._guard('scroll', () => {
                        const n = Date.now();
                        this.widgets.forEach((y) => { if (y.w.type === 'text' && y.w.scroll && y.scrollText) this._update(y, n, false); });
                    }), 33);
                } else { wide = 0; x.scrollText = null; }
            } else x.scrollText = null;
            const key = s + '|' + role + '|' + scrollX + (w.outline ? '|' + sportNow : '') + (role === 'msBlue' ? '|' + this._oemInk(role) : '');
            if (!force && key === x.last) return;
            x.last = key; x.lastPaint = now;
            if (wide) {
                const bk = s + '|' + role;
                if (!x.scrollBig || x.scrollBig.k !== bk) x.scrollBig = { k: bk, buf: textRaster.drawText(wide, w.h, s, { font: w.font, offsetY: 0, color: color(this.theme, role), align: 'left', spacing: w.spacing, glow: 0 }) };
                const big = x.scrollBig.buf;
                const out = Buffer.alloc(w.w * w.h * 4);
                for (let r = 0; r < w.h; r++) big.copy(out, r * w.w * 4, (r * wide + scrollX) * 4, (r * wide + scrollX + w.w) * 4);
                this._blitDiff(x, out);
                return;
            }
            // "fit": smaller fonts to fall back on when the text is wider than the box (a readout slot showing a
            // longer value than its default) or has a character the font lacks (Retro's seven-segment digits have no
            // letters, + or °), on the same baseline
            let font = w.font, offsetY = 0;
            // "ellipsis": a longer text (a song title) is cut to fit, ending in ...
            if (w.ellipsis && textRaster.measure(s, font, w.spacing) > w.w) {
                let t = s;
                while (t.length > 1 && textRaster.measure(t.replace(/\s+$/, '') + '...', font, w.spacing) > w.w) t = t.slice(0, -1);
                s = t.replace(/\s+$/, '') + '...';
            }
            const has = (n) => { const g = textRaster.loadFont(n).metrics.glyphs; return s.split('').every((ch) => ch === ' ' || g[ch]); };
            if (w.fit && (textRaster.measure(s, font, w.spacing) > w.w || !has(font))) {
                const f = w.fit.find((n) => has(n) && textRaster.measure(s, n, w.spacing) <= w.w) || w.fit[w.fit.length - 1];
                offsetY = textRaster.loadFont(w.font).metrics.baseline - textRaster.loadFont(f).metrics.baseline;
                font = f;
            }
            const buf = textRaster.drawText(w.w, w.h, s, {
                font, offsetY, color: this._oemInk(role), align: w.align, spacing: w.spacing,
                color2: w.color2 && role !== 'hot' ? color(this.theme, (sportNow && w.sportColor2) || w.color2) : null,
                glow: w.glow ? this.theme.glow : 0,
                // a two-tone font (alpha2): the glyph's outline in this role, its fill in role / color2
                outline: w.outline ? color(this.theme, (sportNow && w.sportOutline) || w.outline) : null,
            });
            this._blitDiff(x, buf);
        } else if (w.type === 'badge') {
            if (!force && now - x.lastPaint < TEXT_MS) return;
            const s = (w.navHide && this.navShown) || (w.tone === 'demo' && !(this.demo && this.demo.playing())) ? '' : this._resolve(w.text);
            let tone = VERDICT.COLD, fresh = false;
            if (w.tone === 'demo') { tone = DEMO_AMBER; fresh = true; }  // the demo show's DEMO tag
            if (w.tone === 'verdict' && this.score.last) {
                tone = VERDICT[this.score.last.verdict] || this.theme.fg;
                fresh = now - this.score.last.at < 2500;
            }
            const key = s + '|' + tone + '|' + fresh;
            if (!force && key === x.last) return;
            x.last = key; x.lastPaint = now;
            this._blitDiff(x, this._paintBadge(w, s, tone, fresh));
        } else if (w.type === 'tiles') {
            // per tile: its bar (the slot's sensor, TILE_BAR) and whether that reading is over its warning limit
            const list = this._tiles(w), vals = [];
            let key = '';
            for (let i = 0; i < TILE_MAX; i++) {
                const b = list[i];
                let v = -1, warn = 0, z = 0;
                if (b) {
                    const sn = b.slot ? this.slotSensor(this.activeName, b.slot, this.layoutSlots) : null;
                    const bar = sn && b.bar !== false ? TILE_BAR[sn.id] : null;
                    if (bar) {
                        let raw = this._raw(bar.raw);
                        if (bar.abs && isNum(raw)) raw = Math.abs(raw);
                        const max = bar.max === 'rpm' ? this._barMax() : bar.max;
                        v = isNum(raw) ? Math.round(Math.min(1, Math.max(0, (raw - bar.min) / (max - bar.min))) * 200) / 200 : 0;
                        z = bar.z ? 1 : 0;
                    }
                    warn = sn && this._overLimit(sn.id) ? 1 : 0;
                }
                vals.push(v, warn, z, 0);
                key += v + ',' + warn + ',' + z + ';';
            }
            if (!force && key === x.last) return;
            x.last = key;
            x.c.uniform(x.ref, 'u_tileV', vals, { type: 'vec4' });
        } else if (w.type === 'gmeter') {
            // the car's lateral g is + turning left, longitudinal + speeding up (G-Force's labels). Drawn as G-Force
            // draws it: the dot moves the way the car accelerates, into the turn and up when speeding up (the shader
            // draws + x right, + y down). The settings "gFlipLat" / "gFlipLong" swap left / right and accel / brake;
            // a layout's "flipX" / "flipY" swap again on top
            // range and envelope go only when they change; the trail with every move of the dot (its first point)
            const S = this._gSigns(w), gx = this._raw('gLat'), gy = this._raw('gLong');
            const q = (v) => Math.round(v * 50) / 50;
            const qx = isNum(gx) ? q(S[0] * gx) : 0, qy = isNum(gy) ? q(S[1] * gy) : 0;
            const max = this._gRange(w), step = max > 1.2 ? 0.5 : 0.25;
            const envKey = this.gEnvAt + '|' + S.join(',') + '|' + max;
            const tr = this.gTrail, trKey = tr.length ? qx + ',' + qy + '|' + tr[0][0] + '|' + tr.length + '|' + S.join(',') : 'none';
            const key = qx + '|' + qy + '|' + max + '|' + envKey + '|' + trKey;
            if (!force && key === x.last) return;
            x.last = key;
            const n = tr.length ? tr.length + 1 : 0;
            x.c.uniform(x.ref, 'u_dot', [qx, qy, n, x.w.envelope === false ? 0 : 1]);
            if (force || x.gMax !== max) { x.gMax = max; x.c.uniform(x.ref, 'u_geo', [x.w.w, x.w.h, max, step]); }
            if ((force || x.gEnvKey !== envKey) && x.gEnv) {
                // one byte a sector: its radius capped at the range, / the range (under 0.2 px off on a 210 px meter)
                x.gEnvKey = envKey;
                const env = this._gEnvDrawn(S), px = Buffer.alloc(G_ENV_TEX, 0);
                for (let m = 0; m < G_SECTORS; m++) px[m] = Math.round(Math.min(1, Math.max(0, (env[m] || 0) / max)) * 255);
                x.c.pixels(x.gEnv, null, px);
            }
            if (force || x.gTrKey !== trKey) {
                // point 0 is the dot itself, so the trail joins it; then the samples, newest first
                x.gTrKey = trKey;
                const pts = [qx, qy];
                tr.forEach((p) => pts.push(q(S[0] * p[1]), q(S[1] * p[2])));
                while (pts.length < 32) pts.push(0);
                x.c.uniform(x.ref, 'u_trail', pts, { type: 'vec4' });
            }
        } else if (w.type === 'ribbon') {
            const rpm = this._raw('rpm');
            const v = isNum(rpm) ? Math.min(1, Math.max(0, rpm / this._barMax())) : 0;
            const q = Math.round(v * 400) / 400;                    // 400 steps along the line: smooth, few messages
            const key = q + (this.flash ? 'f' : '');
            if (!force && key === x.last) return;
            x.last = key;
            x.c.uniform(x.ref, 'u_value', [q]);
            x.c.uniform(x.ref, 'u_flash', [this.flash ? 1 : 0]);
        } else if (w.type === 'shiftbar' || w.type === 'revarc' || w.type === 'mariobar') {
            const rpm = this._raw('rpm');
            const segs = w.type === 'mariobar' ? w.n : w.segments || (w.type === 'revarc' ? 30 : 40);
            const v = isNum(rpm) ? Math.min(1, Math.max(0, rpm / this._barMax())) : 0;
            const q = Math.round(v * segs * 2) / (segs * 2);        // only resend on half-segment steps
            const key = q + (this.flash ? 'f' : '');
            if (!force && key === x.last) return;
            x.last = key;
            x.c.uniform(x.ref, 'u_value', [q]);
            x.c.uniform(x.ref, 'u_flash', [this.flash ? 1 : 0]);
        } else if (w.type === 'arc' || w.type === 'meter' || w.type === 'citywin' || w.type === 'darkring') {
            // a meter with a "slot" (Dyno) shows the bar of whatever sensor that readout slot shows (TILE_BAR)
            let sig = w.signal, mn = w.min, mx = w.max, ab = false;
            if (w.slot) {
                const sn = this.slotSensor(this.activeName, w.slot, this.layoutSlots);
                const bar = sn ? TILE_BAR[sn.id] : null;
                sig = bar ? bar.raw : null; mn = bar ? bar.min : 0; mx = bar ? (bar.max === 'rpm' ? this._barMax() : bar.max) : 1; ab = !!(bar && bar.abs);
            }
            let raw = sig ? this._raw(sig) : null;
            if (ab && isNum(raw)) raw = Math.abs(raw);
            const v = isNum(raw) && mx !== mn ? Math.min(1, Math.max(0, (raw - mn) / (mx - mn))) : 0;
            const q = Math.round(v * 200) / 200;
            const pk = w.peak ? this._peakHold(x, q, now, w.peak) : -1;
            const key = q + '|' + pk;
            if (!force && key === x.last) return;
            x.last = key;
            x.c.uniform(x.ref, 'u_value', [q]);
            if (w.peak) x.c.uniform(x.ref, 'u_peak', [pk > q ? pk : -1]);
        } else if (w.type === 'sdash') {
            const us = this.setting('units') === 'us';
            const sp = this._raw('speed'), rpm = this._raw('rpm'), fuel = this._raw('fuel'), oil = this._raw('oil');
            const q = (v) => Math.round(Math.min(1, Math.max(0, v)) * 500) / 500;
            const vals = [
                q(isNum(sp) ? scaleFrac(us ? sp * 0.621371 : sp, SPEED_SCALE[us ? 'us' : 'metric']) : 0),
                q(isNum(rpm) ? rpm / (w.rpmMax || 8000) : 0),
                q(isNum(fuel) ? fuel : 0),
                q(isNum(oil) ? (oil - 50) / 100 : 0),
            ];
            // the road's dashes: one dash and gap per ROAD_DASH_M metres driven, 1/64 steps (so standing still writes nothing)
            if (w.road) {
                const now = Date.now(), dt = x.roadT ? Math.min(1, (now - x.roadT) / 1000) : 0;
                x.roadT = now;
                x.roadPhase = ((x.roadPhase || 0) + (isNum(sp) ? Math.max(0, sp) / 3.6 : 0) * dt / ROAD_DASH_M) % 1;
                vals.push(Math.round(x.roadPhase * 64) / 64);
            }
            const key = vals.join('|');
            if (!force && key === x.last) return;
            x.last = key;
            if (w.road) x.c.uniform(x.ref, 'u_road', [w.road[0], w.road[1], vals[4], 1]);
            this._glide(x, 'u_speed', [vals[0]], force);
            this._glide(x, 'u_rpm', [vals[1]], force);
            x.c.uniform(x.ref, 'u_fuel', [vals[2]]);
            x.c.uniform(x.ref, 'u_oil', [vals[3]]);
        } else if (w.type === 'scpic') {
            if (this._scKey() !== x.mediaV) this._scPicPaint(x);
        } else if (w.type === 'scframe') {
            const a = this._scColor();
            const us = this.setting('units') === 'us', kmh = this._raw('speed'), rpmRaw = this._raw('rpm'), red = this.setting('redline') || 7000;
            const rpm = isNum(this.rpmF) ? this.rpmF : rpmRaw, cl = (v) => Math.min(1, Math.max(0, v));
            const spd = isNum(kmh) ? (us ? kmh * 0.621371 / 200 : kmh / 300) : 0;
            const b = [Math.round(cl(spd) * 400) / 400, isNum(rpm) ? Math.round(cl(rpm / 8000) * 400) / 400 : 0, cl(red / 8000), this.flash && isNum(rpmRaw) && rpmRaw >= red - 300 ? 1 : 0];
            // the small scales: fuel (0..1 of the tank) and oil (50..150 C)
            const fuel = this._raw('fuel'), oil = this._raw('oil');
            const aux = [isNum(fuel) ? Math.round(cl(fuel / 100) * 100) / 100 : 0, isNum(oil) ? Math.round(cl((oil - 50) / 100) * 100) / 100 : 0, 0, 0];
            const key = a.join(',') + '|' + b.join(',') + '|' + aux.join(',');
            if (!force && key === x.last) return;
            x.last = key;
            x.c.uniform(x.ref, 'u_sccol', [a[0] / 255, a[1] / 255, a[2] / 255, 1], { type: 'vec4' });
            x.c.uniform(x.ref, 'u_scbar', b, { type: 'vec4' });
            x.c.uniform(x.ref, 'u_scaux', aux, { type: 'vec4' });
        } else if (w.type === 'scvideo') {
            const on = this.shows.hasClip() && this._parkedNow();
            if (x.shown !== on || force) { x.shown = on; x.c.set(x.ref, { visible: on ? 1 : 0 }); if (on) x.frameI = 0; }
        } else if (w.type === 'gbdash') {
            if (w.skin === 'mystic') {
                // Game Boi Doctor Strange: the portal turns the console purple as it opens (shared/gbdash.js SKINS.mystic)
                const P = GBS.layout.PORTAL, r = Math.round(GBS.radius(this._gbsFx().prog));
                if (force || r !== x.portal) { x.portal = r; x.c.uniform(x.ref, 'u_portal', [P.x, P.y, r, P.soft], { type: 'vec4' }); }
            }
            const kmh = this._raw('speed'), rpmRaw = this._raw('rpm'), fuel = this._raw('fuel'), oil = this._raw('oil'), red = this.setting('redline') || 7000;
            const rpm = isNum(this.rpmF) ? this.rpmF : rpmRaw, cl = (v) => Math.min(1, Math.max(0, v));
            const now = Date.now(), dt = x.t0 ? Math.min(0.5, (now - x.t0) / 1000) : 0;
            x.t0 = now;
            // the car drives along the road, faster the faster we go (1.6 px per km/h per second), and stops where it is
            const travel = GB.layout.G.CAR.travel;
            if (w.carBySpeed) {
                // Game Boi Charizard: the car sits where the speed puts it (0 mph left, 120 mph and up by the window), easing there
                const goal = travel * Math.min(1, Math.max(0, (isNum(kmh) ? Math.max(0, kmh) * 0.621371 : 0) / 120));
                x.carX = (x.carX || 0) + (goal - (x.carX || 0)) * Math.min(1, dt * 3);
                this.gbCarX = x.carX;
            } else { x.carX = ((x.carX || 0) + (isNum(kmh) ? Math.max(0, Math.min(kmh, 250)) * 1.6 : 0) * dt) % travel; this.gbCarX = x.carX; }
            // the LCD: lime, amber in Sport ("lcd": a fixed one; "lcdComfort" / "lcdSport": the layout's own pair, Game Boi Goku's)
            const lcd = GB.LCDS[w.lcd && GB.LCDS[w.lcd] ? w.lcd : this.driveMode === 'sport' ? (GB.LCDS[w.lcdSport] ? w.lcdSport : 'amber') : (GB.LCDS[w.lcdComfort] ? w.lcdComfort : 'lime')];
            if (x.lcd !== lcd || force) {
                x.lcd = lcd;
                x.c.uniform(x.ref, 'u_lcd', [lcd[0][0] / 255, lcd[0][1] / 255, lcd[0][2] / 255, 1], { type: 'vec4' });
                x.c.uniform(x.ref, 'u_off', [lcd[1][0] / 255, lcd[1][1] / 255, lcd[1][2] / 255, 1], { type: 'vec4' });
            }
            const flash = this.flash && isNum(rpmRaw) && rpmRaw >= red - 300 ? 1 : 0, blink = Math.floor(now / 160) % 2;
            const wo = this.setting('warnOil'), oilHot = isNum(oil) && wo > 0 && oil > wo && blink ? 1 : 0;      // the Oil temperature warning setting (0: off)
            const fuelLow = isNum(fuel) && fuel < 0.15 && blink ? 1 : 0;
            const d = [isNum(rpm) ? Math.round(rpm / 10) * 10 : 0, isNum(oil) ? Math.round(cl((oil - 50) / 100) * 100) / 100 : 0, isNum(fuel) ? Math.round(cl(fuel) * 100) / 100 : 0, Math.round(x.carX)];
            const e = [this.mapShift || 0, flash, oilHot, fuelLow];      // x: the console widened for Waze (px each way)
            const key = d.join('|') + '|' + e.join('|');
            if (!force && key === x.last) return;
            x.last = key;
            this._glide(x, 'u_d', d, force || this._carWrapped(x, d[3], travel));
            x.c.uniform(x.ref, 'u_e', e, { type: 'vec4' });
        } else if (w.type === 'gbcdash') {
            const kmh = this._raw('speed'), rpmRaw = this._raw('rpm'), fuel = this._raw('fuel'), oil = this._raw('oil'), red = this.setting('redline') || 7000;
            const rpm = isNum(this.rpmF) ? this.rpmF : rpmRaw, cl = (v) => Math.min(1, Math.max(0, v));
            const now = Date.now(), dt = x.t0 ? Math.min(0.5, (now - x.t0) / 1000) : 0;
            x.t0 = now;
            // the car drives along the road, faster the faster we go, as Game Boi's (1.6 px per km/h per second, round again at
            // the end; it stops where it is when we stop: the owner's ask, Dec 8 2026; it used to sit where the speed put it)
            const travel = GB.layout.G.CAR.travel, mph = isNum(kmh) ? Math.max(0, kmh) * 0.621371 : 0;
            x.carX = ((x.carX || 0) + (isNum(kmh) ? Math.max(0, Math.min(kmh, 250)) * 1.6 : 0) * dt) % travel;
            this.gbCarX = x.carX;
            const sport = this.driveMode === 'sport' ? 1 : 0;
            const melt = sport * cl((mph - 72) / 48);       // in Sport the car melts from 72 mph, fully at 120
            const flash = this.flash && isNum(rpmRaw) && rpmRaw >= red - 300 ? 1 : 0, blink = Math.floor(now / 160) % 2;
            const wo = this.setting('warnOil'), oilHot = isNum(oil) && wo > 0 && oil > wo && blink ? 1 : 0;
            const fuelLow = isNum(fuel) && fuel < 0.15 && blink ? 1 : 0;
            const d = [isNum(rpm) ? Math.round(rpm / 10) * 10 : 0, isNum(oil) ? Math.round(cl((oil - 50) / 100) * 100) / 100 : 0, isNum(fuel) ? Math.round(cl(fuel) * 100) / 100 : 0, Math.round(x.carX)];
            const e = [0, flash, oilHot, fuelLow];
            const m = [sport, Math.round(melt * 50) / 50, this.mapShift || 0, 0];      // z: the console widened for Waze
            const key = d.join('|') + '|' + e.join('|') + '|' + m.join('|');
            if (!force && key === x.last) return;
            x.last = key;
            this._glide(x, 'u_d', d, force || this._carWrapped(x, d[3], travel));
            x.c.uniform(x.ref, 'u_e', e, { type: 'vec4' });
            x.c.uniform(x.ref, 'u_gbm', m, { type: 'vec4' });
        } else if (w.type === 'gbcheat') {
            // the car's place comes from the console (gbdash); in Sport it melts from 72 mph, fully at 120
            const carX = isNum(this.gbCarX) ? this.gbCarX : 0, kmh = this._raw('speed');
            const sport = this.driveMode === 'sport' ? 1 : 0, cl = (v) => Math.min(1, Math.max(0, v));
            const mph = isNum(kmh) ? Math.max(0, kmh) * 0.621371 : 0;
            const m = [sport, Math.round(sport * cl((mph - 72) / 48) * 50) / 50, Math.round(carX), this.mapShift || 0];
            const key = m.join('|');
            if (!force && key === x.last) return;
            x.last = key;
            x.c.uniform(x.ref, 'u_gbm', m, { type: 'vec4' });
        } else if (w.type === 'gbchud') {
            if (w.part !== 'bar') return;
            const rpmRaw = this._raw('rpm'), rpm = isNum(this.rpmF) ? this.rpmF : rpmRaw, red = this.setting('redline') || 7000;
            const flash = this.flash && isNum(rpmRaw) && rpmRaw >= red - 300 ? 1 : 0;
            const d = [isNum(rpm) ? Math.round(rpm / 20) * 20 : 0, red - 500, flash, 1];
            const key = d.join('|');
            if (!force && key === x.last) return;
            x.last = key;
            x.c.uniform(x.ref, 'u_d', d, { type: 'vec4' });
        } else if (w.type === 'gbcpic') {
            // Small D in Comfort and Eco Pro (and before the car says), Big D in Sport; the fire flickers faster with the revs
            const on = (w.mode === 'sport') === (this.driveMode === 'sport');
            if (x.shown !== on) { x.shown = on; x.c.set(x.ref, { visible: on }); }
            const rpm = this._raw('rpm'), revs = isNum(rpm) ? Math.round(Math.min(1, Math.max(0, (rpm - 1000) / 5500)) * 10) / 10 : 0;
            if (revs !== x.revs || force) { x.revs = revs; x.c.uniform(x.ref, 'u_s', [w.mode === 'sport' ? 1 : 0, revs]); }
        } else if (w.type === 'gbhud') {
            if (w.part !== 'bar') return;
            const rpmRaw = this._raw('rpm'), rpm = isNum(this.rpmF) ? this.rpmF : rpmRaw, red = this.setting('redline') || 7000;
            const flash = this.flash && isNum(rpmRaw) && rpmRaw >= red - 300 ? 1 : 0;
            const d = [isNum(rpm) ? Math.round(rpm / 20) * 20 : 0, red - 500, flash, 1];
            const key = d.join('|');
            if (!force && key === x.last) return;
            x.last = key;
            x.c.uniform(x.ref, 'u_d', d, { type: 'vec4' });
        } else if (w.type === 'gbswarm') {
            // the flock crossing (hud.js _driveMode sets gbSwarmAt; a start in the future waits for the HUD's layout swap)
            const pr = this.gbSwarmAt ? (Date.now() - this.gbSwarmAt) / 1000 / GBK.layout.SWOOP_S : -1, on = pr >= 0 && pr < 1;
            if (x.shown !== on || force) { x.shown = on; x.c.set(x.ref, { visible: on ? 1 : 0 }); }
            if (!on) return;
            const u = [Math.round(pr * 200) / 200, w.hud ? 1 : 0, w.px || 4, 0], key = u.join('|');
            if (!force && key === x.last) return;
            x.last = key;
            x.c.uniform(x.ref, 'u_sw', u, { type: 'vec4' });
        } else if (w.type === 'nthud') {
            this._ntHud(x, force);
        } else if (HUD_SWEEP[w.type]) {
            this._g5Hud(x, force);
        } else if (w.type === 'gbroam') {
            const on = this.setting('gbkBats') !== false;
            if (x.shown !== on || force) { x.shown = on; x.c.set(x.ref, { visible: on ? 1 : 0 }); }
        } else if (w.type === 'gbsfx') {
            // (w.hud: the HUD's portal round its gear box, shared/gbsdash.js HUD_PORTAL; the HUD has no map shift)
            const fx = this._gbsFx(), P = w.hud ? GBS.layout.HUD_PORTAL : GBS.layout.PORTAL, on = fx.prog > 0.001 && (!!w.hud || !((this.mapShift || 0) > 0));
            if (x.shown !== on || force) { x.shown = on; x.c.set(x.ref, { visible: on ? 1 : 0 }); }
            const rad = w.hud ? P.r * fx.prog * fx.prog : GBS.radius(fx.prog);
            const u = [P.x, P.y, Math.round(rad), Math.round(fx.prog * 100) / 100], key = u.join('|');
            if (!force && key === x.last) return;
            x.last = key;
            x.c.uniform(x.ref, 'u_portal', u, { type: 'vec4' });
        } else if (w.type === 'gbbats') {
            if (w.ride) {
                // the Game Boi Batman HUD's bat: flies under the rev bar at the tip of the lit segments ("bar": its x, w), flapping
                const rpm = this._raw('rpm'), r = isNum(this.rpmF) ? this.rpmF : rpm, bar = w.bar || [140, 520];
                const fr = Math.min(1, Math.max(0, (isNum(r) ? r : 0) / 8000));
                const bx = Math.max(w.x, Math.round(bar[0] + fr * bar[1] - w.w / 2)), ts = isNum(this.marioTs) ? this.marioTs : 0;
                if (force || !x.at || x.at[0] !== bx) { x.at = [bx, w.y]; x.c.set(x.ref, { x: bx, y: w.y }); }
                const f = [1, Math.floor(ts * 9) % 2, 0, 1], key = f.join('|');
                if (!force && key === x.last) return;
                x.last = key;
                x.c.uniform(x.ref, 'u_f', f, { type: 'vec4' });
                return;
            }
            // one bat: on its perch, or (a flight) its layer moved along its path this frame (shared/gbkdash.js flight)
            const fx = this._gbkFx();
            const fl = fx.flying ? GBK.flight(w.bat || 0, (isNum(this.marioTs) ? this.marioTs : 0) - fx.flyAt) : null;
            const at = fl ? [fl.x, fl.y] : [w.x, w.y];
            if (force || !x.at || x.at[0] !== at[0] || x.at[1] !== at[1]) { x.at = at; x.c.set(x.ref, { x: at[0], y: at[1] }); }
            const f = fl ? [1, fl.wing, fl.left, 0] : [0, 0, 0, 0];
            const key = f.join('|');
            if (!force && key === x.last) return;
            x.last = key;
            x.c.uniform(x.ref, 'u_f', f, { type: 'vec4' });
        } else if (w.type === 'gbstorm') {
            const fx = this._gbkFx(), on = !fx.map;
            if (x.shown !== on || force) { x.shown = on; x.c.set(x.ref, { visible: on ? 1 : 0 }); }
            const k = [fx.sport, fx.glitch, fx.flash, fx.rain], sg = [fx.sigAt, fx.sigStr, fx.seed, 0];
            const key = k.join('|') + '|' + sg.join('|');
            if (!force && key === x.last) return;
            x.last = key;
            x.c.uniform(x.ref, 'u_k', k, { type: 'vec4' });
            x.c.uniform(x.ref, 'u_sig', sg, { type: 'vec4' });
        } else if (w.type === 'gbpic') {
            // Comfort's picture in Comfort and Eco Pro (and before the car says), Sport's in Sport
            const on = (w.mode === 'sport') === (this.driveMode === 'sport');
            if (x.shown !== on) { x.shown = on; x.c.set(x.ref, { visible: on }); }
            const rpm = this._raw('rpm');
            let hard = isNum(rpm) && rpm > 6000 ? 1 : this.driveVariant === 'plus' ? 0.6 : 0;      // shake: Sport, harder in Sport Plus, hardest past 6000 rpm
            if (w.fx === 'saiyan') {
                // Game Boi Goku: the energy that drives the hair and flames: the speed in Comfort (0..80 mph), the revs in Sport
                const kmh = this._raw('speed'), cl = (v) => Math.min(1, Math.max(0, v));
                hard = Math.round((w.mode === 'sport' ? cl(((isNum(rpm) ? rpm : 0) - 1500) / 5500) : cl((isNum(kmh) ? kmh * 0.621371 : 0) / 80)) * 20) / 20;
            }
            if (w.fx === 'strange') {
                // Game Boi Doctor Strange: energy (the speed in Comfort, the revs in Sport: how fast he casts), the portal
                const kmh = this._raw('speed'), cl = (v) => Math.min(1, Math.max(0, v)), sport = w.mode === 'sport' ? 1 : 0;
                const en = Math.round((sport ? cl(((isNum(rpm) ? rpm : 0) - 1500) / 5000) : cl((isNum(kmh) ? kmh * 0.621371 : 0) / 80)) * 10) / 10;
                const k = [sport, en, Math.round(this._gbsFx().prog * 20) / 20, 0], key = k.join('|');
                if (key !== x.k || force) { x.k = key; x.c.uniform(x.ref, 'u_k', k, { type: 'vec4' }); }
                return;
            }
            if (w.fx === 'bat') {
                // Game Boi Batman: the cape's energy (the speed in Comfort, 0..80 mph; the revs in Sport), his eyes glow in
                // Sport, lightning lights him (_gbkFx)
                const kmh = this._raw('speed'), cl = (v) => Math.min(1, Math.max(0, v)), fx = this._gbkFx(), sport = w.mode === 'sport' ? 1 : 0;
                const en = Math.round((sport ? cl(((isNum(rpm) ? rpm : 0) - 1500) / 5000) : cl((isNum(kmh) ? kmh * 0.621371 : 0) / 80)) * 20) / 20;
                const k = [sport, en, sport, fx.flash];
                const key = k.join('|');
                if (key !== x.k || force) { x.k = key; x.c.uniform(x.ref, 'u_k', k, { type: 'vec4' }); }
                return;
            }
            if (hard !== x.hard || force) { x.hard = hard; x.c.uniform(x.ref, 'u_s', [w.mode === 'sport' ? 1 : 0, hard]); }
        } else if (w.type === 'stripbar') {
            // the bottom bar's colour goes over with the theme's (_wlTick: the look over 0.35 s)
            const goal = this._wl().look, dt = Math.min(0.25, Math.max(0, (now - (x.lkAt || now)) / 1000));
            x.lkAt = now;
            const v = force || Math.abs(goal - x.lk) < 0.01 ? goal : x.lk + (goal - x.lk) * (1 - Math.exp(-dt / 0.35));
            if (v !== x.lk || force) { x.lk = v; x.c.uniform(x.ref, 'u_lk', [Math.round(v * 1000) / 1000]); }
        } else if (SKY_TYPES[w.type]) {
            // Sport lights the sky (SpiderMan: night falls); the cape flaps faster with the speed (0..120 mph) and the light pulses faster with the revs.
            // Eased here, every tick, toward where they should be (about 0.3 s): no 5 % steps that made the cape and the pulse
            // jump, and Sport's light fades in and out. (1.6.4 glided them in the service instead, and the car then showed the
            // light in the mode before: in Comfort after Sport. Plain uniforms only.)
            const kmh = this._raw('speed'), rpm = this._raw('rpm'), cl = (v) => Math.min(1, Math.max(0, v));
            // (One Piece Luffy: the Sport look, its blood moon, comes in behind the leaves too: held with the storm, _ntGust)
            const held = w.type === 'ntsky' && this.ntGoalAt && now < this.ntGoalAt;
            const goal = [(held ? this.ntGoalHold > 0 : this.driveMode === 'sport') ? 1 : 0, cl((isNum(kmh) ? kmh * 0.621371 : 0) / 120), cl(((isNum(rpm) ? rpm : 0) - 1000) / 5500), 0];
            const dt = Math.min(0.2, Math.max(0, (now - (x.cmAt || now)) / 1000));
            x.cmAt = now;
            const k = 1 - Math.exp(-dt / 0.3);
            x.cm = !x.cm || force ? goal.slice() : x.cm.map((v, i) => (Math.abs(goal[i] - v) < 0.004 ? goal[i] : v + (goal[i] - v) * k));
            const m = x.cm.map((v) => Math.round(v * 1000) / 1000);
            if (WL_TYPES[w.type]) { m[3] = this._wl().red; this._wlTick(x, force); }
            // M Sport: its shift marks end at the redline itself (Settings, redline) on its 0..8 scale
            // M Sport, ID8 Track: BMW's M stripes behind a menu page (not Waze, not the speedo), eased in and out
            if (w.type === 'mssky' || w.type === 'trksky') {
                const pg = this._msCentre() && this.menu && this.menu.page !== 'waze' && this.menu.page !== 'speedo' ? 1 : 0;
                x.stripe = !isNum(x.stripe) || force ? pg : x.stripe + (pg - x.stripe) * k;
                m[0] = Math.abs(x.stripe - pg) < 0.01 ? pg : Math.round(x.stripe * 100) / 100;
                // BMW colour, OEM clusters: the colours for BMW's blue and its red (-1: BMW's own)
                const tc = this._oemClColours(), tk = tc.join('|');
                if (force || tk !== x.tc) { x.tc = tk; x.c.uniform(x.ref, 'u_tc', tc, { type: 'vec4' }); }
            }
            if (w.type === 'mssky' || w.type === 'trksky') {
                // (sliding to its new place over about half a second, as BMW's does)
                const rg = this._bmwRed(x.kind, WL_TYPES[w.type].KINDS[x.kind].top) / 8000;
                x.redNow = !isNum(x.redNow) || force || Math.abs(rg - x.redNow) < 0.001 ? rg : x.redNow + (rg - x.redNow) * k;
                m[2] = Math.round(x.redNow * 10000) / 10000; m[3] = m[2];
            }
            // ID8 Track: its left side, 0 the speedo .. 1 the plate (a page or Waze in it), swept over 0.45 s either way
            if (w.type === 'trksky') {
                // (kept on the app, not the layer: Waze's window opening builds the layer again, and that mustn't skip the sweep)
                const goal = this._msCentre() && this.menu.page !== 'speedo' ? 1 : 0, was = this.trkSt, now2 = Date.now();
                const step = Math.min(0.2, Math.max(0, (now2 - (this.trkAt || now2)) / 1000)) / 0.45;
                this.trkAt = now2;
                this.trkSt = !isNum(was) ? goal : was + Math.sign(goal - was) * Math.min(Math.abs(goal - was), step);
                m[1] = Math.round(this.trkSt * 1000) / 1000;
                if (this.menu && (was < 0.98) !== (this.trkSt < 0.98)) this.menu.tick();      // the page shows once the plate is open
            }
            if (w.type === 'm7sky') this._mhTick(x, force);
            // Night Tree: its four gauge lanterns' values (speed, revs, fuel, oil; 0..1), eased as the sky's (bands light smoothly)
            if (w.type === 'ntsky' || SWEEP_SKY[w.type]) {
                const fuel = this._raw('fuel'), oil = this._raw('oil');
                const gv = [cl((isNum(kmh) ? kmh * 0.621371 : 0) / 160), cl((isNum(rpm) ? rpm : 0) / (SWEEP_SKY[w.type] ? Math.max(this.setting('redline') || 7000, 3000) : 7000)), cl(isNum(fuel) ? fuel : 0), cl(((isNum(oil) ? oil : 40) - 40) / 110)];
                x.nvv = !x.nvv || force ? gv.slice() : x.nvv.map((v, i) => (Math.abs(gv[i] - v) < 0.003 ? gv[i] : v + (gv[i] - v) * (1 - Math.exp(-dt / 0.15))));
                const nv = x.nvv.map((v) => Math.round(v * 1000) / 1000), nk = nv.join('|');
                if (force || nk !== x.nv) { x.nv = nk; x.c.uniform(x.ref, 'u_nv', nv, { type: 'vec4' }); }
                if (SWEEP_SKY[w.type]) this._g5Tick(x, force);
            }
            if (w.type === 'ntsky') {
                // the storm: Comfort 0, Sport 0.45, Sport Plus 1, eased over about a second (the lanterns' numbers swing with
                // the same value: _ntSway); the lanterns swing only while their numbers can move with them (GPU text)
                x.st = this._ntStormStep(x.st, dt, force);
                const ns = [Math.round(x.st * 100) / 100, this.gtextOff ? 0 : 1, this.ntTS || 0, this.ntTG || 0], nsk = ns[0] + '|' + ns[1];
                this.ntStorm = ns[0]; this.ntSwayOn = !!ns[1]; this.ntOn = true;
                if (force || nsk !== x.ns) { x.ns = nsk; x.c.uniform(x.ref, 'u_ns', ns, { type: 'vec4' }); }
            }
            const key = m.join('|');
            if (!force && key === x.last) return;
            x.last = key;
            x.c.uniform(x.ref, 'u_cm', m, { type: 'vec4' });
        } else if (w.type === 'bssky') {
            const m = [this.driveMode === 'sport' ? 1 : 0, this.driveVariant === 'plus' ? 1 : 0, 0, 0];
            const key = m.join('|');
            if (!force && key === x.last) return;
            x.last = key;
            x.c.uniform(x.ref, 'u_bsmode', m, { type: 'vec4' });
        } else if (w.type === 'bsaura') {
            const on = this.driveMode === 'sport';       // the fire burns in Sport only
            if (x.shown !== on || force) { x.shown = on; x.c.set(x.ref, { visible: on }); }
        } else if (w.type === 'bsplanet') {
            const sport = this.driveMode === 'sport', pal = BS.palette(w.planet, sport), cl = (v) => Math.min(1, Math.max(0, v));
            const kmh = this._raw('speed'), rpmRaw = this._raw('rpm'), rpm = isNum(this.rpmF) ? this.rpmF : rpmRaw;
            const blink = Math.floor(now / 400) % 2;
            let v, z, b;
            if (w.planet === 'speed') {
                const us = this.setting('units') === 'us', fuel = this._raw('fuel');
                v = [isNum(kmh) ? Math.round(cl(us ? kmh * 0.621371 / 200 : kmh / 320) * 440) / 440 : 0,
                    isNum(fuel) ? Math.round(cl(fuel) * 100) / 100 : 0, isNum(fuel) && fuel < 0.15 && blink ? 1 : 0, 0];
                z = [0, 0, 0, 0]; b = isNum(fuel) && fuel < 0.15 ? [0, 1, 0, 0] : [2, 2, 0, 0];      // under 15 %: the whole bar red
            } else {
                const oil = this._raw('oil'), wo = this.setting('warnOil');
                v = [isNum(rpm) ? Math.round(cl(rpm / 8000) * 440) / 440 : 0, isNum(oil) ? Math.round(cl((oil - 50) / 100) * 100) / 100 : 0,
                    isNum(oil) && wo > 0 && oil > wo && blink ? 1 : 0, 0];
                z = [6500 / 8000, 7200 / 8000, 7200 / 8000, 0]; b = [0.8, 1, 0, 0];                      // 130 C and over: those segments red
            }
            const p = [(sport ? 2 : 0) + (w.planet === 'speed' ? 0 : 1), w.planet === 'speed' ? 1 : 0, sport && isNum(rpmRaw) && rpmRaw > 6000 ? 1 : 0, BS.layout.ORBIT[w.planet][4]];
            const key = v.join('|') + '|' + p.join('|') + '|' + b.join('|') + '|' + sport;
            if (!force && key === x.last) return;
            const fs = this.bsFs.get(w.id) || '', U = (u, val) => { if (fs.indexOf(u) >= 0) x.c.uniform(x.ref, u, val, { type: 'vec4' }); };
            if (force || x.sport !== sport || x.last === null) {
                x.sport = sport;
                ['lit', 'trk', 'halo', 'mlt', 'mdk', 'r0', 'r1'].forEach((k) => U('u_bs' + k, pal[k]));
                U('u_bszone', z);
            }
            U('u_bsbar', b);
            x.last = key;
            if (fs.indexOf('u_bsval') >= 0) this._glide(x, 'u_bsval', v, force);
            U('u_bsplan', p);
        } else if (w.type === 'mariogl' || w.type === 'mariogr') {
            const sp = this._raw('speed'), rpm = this._raw('rpm'), cool = this._raw('coolant'), fuel = this._raw('fuel');
            const panic = this._marioPanic() ? 1 : 0, sport = this.driveMode === 'sport' ? 1 : 0;
            const d = [isNum(sp) ? Math.round(sp * 0.621371 * 4) / 4 : 0, isNum(rpm) ? Math.round(rpm / 10) * 10 : 0, isNum(cool) ? Math.round(cool * 2) / 2 : 50, isNum(fuel) ? Math.round(fuel * 100) : -1];
            const key = d.join('|') + '|' + panic + sport;
            if (!force && key === x.last) return;
            x.last = key;
            this._glide(x, 'u_d', d, force);
            x.c.uniform(x.ref, 'u_f', [panic, sport, 0, 0], { type: 'vec4' });
        } else if (w.type === 'marioghost') {
            this._marioMotion(x);
        } else if (w.type === 'mariotrack') {
            const e = this._mediaOn() ? this._mediaElapsed() : null, on = e !== null && this.media.total > 0;
            const pv = on ? Math.round(Math.min(1, e / this.media.total) * 800) / 800 : 0;
            if (x.shown !== on) { x.shown = on; x.c.set(x.ref, { visible: on }); }
            if (!force && pv === x.last) return;
            x.last = pv;
            x.c.uniform(x.ref, 'u_tp', [pv, 1]);
        } else if (w.type === 'vdash') {
            const T = w.tach, q = (v) => Math.round(Math.min(1, Math.max(0, v)) * 400) / 400;
            const frac = (g) => { const v = g && g.signal ? this._raw(g.signal) : null; return isNum(v) ? q((v - g.min) / (g.max - g.min)) : 0; };
            const rpm = this._raw('rpm');
            const rings = [0, 1, 2, 3].map((i) => (w.rings || [])[i]), bars = [0, 1, 2].map((i) => (w.bars || [])[i]);
            const rv = rings.map(frac), bv = bars.map(frac);
            const on = this._mediaOn() ? 1 : 0, e = this._mediaElapsed();
            const pv = on && e !== null && this.media.total > 0 ? q(e / this.media.total) : 0;
            const key = [isNum(rpm) ? q(rpm / VDASH_RPM) : 0].concat(rv, bv, [on, pv, this.setting('mapUp') ? 1 : 0]).join('|');
            if (!force && key === x.last) return;
            x.last = key;
            x.c.uniform(x.ref, 'u_tachA', [T[4], T[5], T[6], isNum(rpm) ? q(rpm / VDASH_RPM) : 0]);
            const ru = [], bu = [];
            rings.forEach((g, i) => ru.push(g ? g.cx - w.x : 0, g ? g.cy - w.y : 0, g ? g.r : 0, rv[i]));
            // the bars sit under the map window: gone while the map shows
            const mapUp = this.setting('mapUp') === true;
            bars.forEach((b, i) => bu.push(b ? b.x - w.x : 0, b ? b.y - w.y : 0, b && !mapUp ? b.w : 0, bv[i]));
            x.c.uniform(x.ref, 'u_ring', ru, { type: 'vec4' });
            x.c.uniform(x.ref, 'u_bar', bu, { type: 'vec4' });
            x.c.uniform(x.ref, 'u_vinyl', x.vinyl.concat([on]));
            x.c.uniform(x.ref, 'u_prog', x.prog.concat([pv]));
        } else if (w.type === 'mview') {
            const us = this.setting('units') === 'us';
            const sp = this._raw('speed'), rpm = this._raw('rpm'), fuel = this._raw('fuel'), oil = this._raw('oil');
            const q = (v) => Math.round(Math.min(1, Math.max(0, v)) * 1000) / 1000;
            const vals = [q(isNum(sp) ? (us ? sp * 0.621371 : sp) / MVIEW_SPEED[us ? 'us' : 'metric'] : 0),
                q(isNum(rpm) ? rpm / MVIEW_RPM : 0), q(isNum(fuel) ? fuel : 0), q(isNum(oil) ? (oil - 50) / 100 : 0)];
            const key = vals.join('|');
            if (!force && key === x.last) return;
            x.last = key;
            x.c.uniform(x.ref, 'u_speed', [vals[0]]);
            x.c.uniform(x.ref, 'u_rpm', [vals[1]]);
            x.c.uniform(x.ref, 'u_fuel', [vals[2]]);
            x.c.uniform(x.ref, 'u_oil', [vals[3]]);
        } else if (w.type === 'mdash') {
            const vals = x.gauges.map(([u, G]) => {
                const v = G.signal ? this._raw(G.signal) : null;
                return [u, G, isNum(v) ? Math.round(Math.min(1, Math.max(0, (v - G.min) / (G.max - G.min))) * 200) / 200 : 0];
            });
            // the setup level bars: the segment at round(signal) is lit (1-based; 0 = none)
            const lit = [0, 1, 2, 3].map((i) => {
                const s = x.bars[i], v = s && s.signal ? this._raw(s.signal) : null;
                return s && isNum(v) ? Math.max(0, Math.min(s.max || 1, Math.round(v))) : 0;
            });
            const key = vals.map((v) => v[2]).join('|') + '|' + lit.join('|');
            if (!force && key === x.last) return;
            x.last = key;
            vals.forEach(([u, G, v]) => x.c.uniform(x.ref, u, [G.cx || 0, G.cy || 0, G.r || 0, v]));
            x.c.uniform(x.ref, 'u_segLit', lit);
        } else if (w.type === 'mtach') {
            const rpm = this._raw('rpm'), sp = this._shift();
            const v = isNum(rpm) ? Math.min(1, Math.max(0, rpm / (w.max || 8000))) : 0;
            const key = Math.round(v * 600) + '|' + sp.now;
            if (!force && key === x.last) return;
            x.last = key;
            x.c.uniform(x.ref, 'u_value', [v]);
            x.c.uniform(x.ref, 'u_shiftNow', [sp.now ? 1 : 0]);
        } else if (w.type === 'segbar') {
            const v = this._raw(w.signal);
            const lit = isNum(v) ? Math.max(0, Math.min(w.max, Math.round(v))) : 0;
            if (!force && lit === x.last) return;
            x.last = lit;
            x.c.uniform(x.ref, 'u_lit', [lit]);
        } else if (w.type === 'revbar') {
            const rpm = this._raw('rpm'), sp = this._shift();
            const v = isNum(rpm) ? Math.round(Math.max(0, rpm) / 10) * 10 : 0;
            const peak = Math.round(this.score.peak / 10) * 10;
            const key = v + '|' + sp.rpm + '|' + peak + '|' + sp.now;
            if (!force && key === x.last) return;
            x.last = key;
            x.c.uniform(x.ref, 'u_value', [v]);
            x.c.uniform(x.ref, 'u_shift', [sp.rpm]);
            x.c.uniform(x.ref, 'u_peak', [peak]);
            x.c.uniform(x.ref, 'u_shiftNow', [sp.now ? 1 : 0]);
        } else if (w.type === 'lights') {
            const rpm = this._raw('rpm'), sp = this._shift(), n = this._wings(w) ? Math.ceil((w.count || 12) / 2) : w.count || 12;
            let lit, strobe;
            if (this._countIn()) {
                // the count-in: lit over the cue's span up to its flash point, then all red at 5 Hz while it is latched
                lit = Math.floor(this.cue.fraction(rpm) * n);
                strobe = this.cue.now.shift ? (this.cue.blink(now) ? 1 : 0) : 0;
                if (this.cue.now.shift && !strobe) lit = 0;
            } else {
                // the lights fill from "from" rpm (3000) up to the shift point; a "from" at or past it means the last 500 rpm
                const from = Math.min(isNum(w.from) ? w.from : 3000, sp.rpm - 500);
                lit = isNum(rpm) ? Math.floor(Math.min(1, Math.max(0, (rpm - from) / (sp.rpm - from))) * n) : 0;
                strobe = sp.now ? 1 : 0;
            }
            const key = lit + '|' + strobe;
            if (!force && key === x.last) return;
            x.last = key;
            x.c.uniform(x.ref, 'u_lit', [lit]);
            x.c.uniform(x.ref, 'u_strobe', [strobe]);
        }
    }

    /* ---------------- directions: the "nav" widget (nav.js, hud_nav.js: Redline's, MIT) ---------------- */

    /** The directions' modules, loaded on the first nav widget (an app without one never loads them). */
    _navMods() {
        if (!this.navMods) this.navMods = { Nav: require('./nav'), Pic: require('./hud_nav'), Canvas: require('./kit/canvas').Canvas };
        return this.navMods;
    }
    /** The directions' source (subscriptions, the event list), started with the first nav widget, kept until stop(). */
    _navSource() {
        if (!this.directions) {
            const shown = () => { let on = !!this.routeCards && (this.activeName === 'ms' || this.activeName === 'trk'); this.widgets.forEach((x) => { if (x.w.type === 'nav') on = true; }); return on; };
            this.directions = this._navMods().Nav.start(this.ctx, this.log, { wanted: () => this._navMode() !== 'off' && shown() });
        }
        return this.directions;
    }
    /**
     * Waze gives the car no turns and no arrival over CarPlay (the owner, Dec 30 2026: "how can we make waze work i dont use apple
     * maps"). The iPhone's full cluster page (Maps on cluster's "woc/phone") was asked for in 1.9.181 to 1.9.183: his phone took it
     * (carplay.active: area 2, result 0) and Waze drew the map alone there. Its card is only on the centre screen, which apps may
     * not see (his log of Jan 1 2027: /run/wayland is kept from them): the Store's tool animotion-screen reads that card and the
     * arrival box alone, while the phone's app guides and gives the car nothing (waze_card.js).
     */
    _phoneCardTick() {
        const n = this.activeName, s = n === 'ms' || n === 'trk' ? this._navSource() : null, g = !!s && s.gives() === false && this._navMode() !== 'off', t = Date.now();
        if (g) { this.cardAt = t; if (!this.wazeCard) this.wazeCard = new WazeCard({ log: this.log }); }
        // (a few seconds on: a change of cluster, a new route)
        if (this.wazeCard) this.wazeCard.want(g ? n : this.cardAt && t - this.cardAt < 6000 && (!s || s.gives() !== true) ? this.wazeCard.name : '');
    }
    /** Where the route's cards go now, null: nowhere (not on a cluster that has them, a change of clusters, BMW's own list or none of ours up). */
    _routeWhere() {
        const n = this.activeName;
        if ((n !== 'ms' && n !== 'trk') || this.ghost || (this.doorsT && this.mst && this.mst.phase === 'shut') || (this.cover && !this.cover.t0) || this.asideHid || this.asideTo !== undefined) return null;
        if (!(this.targetState && this.targetState.state === 'shown') || this.vstate.drop() || this.vstate.hold() || (this.oemAside && this.oemAside.active())) return null;
        return { name: n, turns: n === 'trk', map: this.setting('mapUp') === true, h24: this.setting('clock') === '24h' };
    }
    /** "navDirections": 'route' (the default), 'near' or 'off'. */
    _navMode() { const m = this.setting('navDirections'); return m === 'off' || m === 'near' ? m : 'route'; }
    /** The nav widget's image: the picture's own size, scaled into the widget's box when that is another size. */
    _navImage(w) {
        const P = this._navMods().Pic;
        return { iw: P.NW, ih: P.NH, sampling: w.w === P.NW && w.h === P.NH ? 'nearest' : 'bilinear' };
    }
    _navCreate(x) {
        const M = this._navMods();
        x.cv = new M.Canvas(M.Pic.NW, M.Pic.NH);
        this._navSource();
    }
    /** At most every TEXT_MS: what to show now; the picture redrawn only when that changed, only the changed rect sent. */
    _navUpdate(x, now, force) {
        if (!force && now - x.lastPaint < TEXT_MS) return;
        x.lastPaint = now;
        const M = this._navMods(), v = this._navSource().view(this._navMode()), m = v && v.show;
        const opts = { color: color(this.theme, x.w.color || 'fg'), align: x.w.align === 'left' ? 'left' : 'right' };
        this.navShown = !!m;
        const key = m ? M.Pic.navKey(m, opts) : '';
        if (!force && key === x.last) return;
        x.last = key;
        M.Pic.drawNav(x.cv, m || null, opts);
        const buf = Buffer.from(x.cv.d), was = x.px;
        x.px = buf;
        if (!was) { x.c.pixels(x.ref, null, buf); return; }
        const c = changes(was, buf, M.Pic.NW, M.Pic.NH);
        if (c) x.c.pixels(x.ref, [c.rect], c.px);
    }

    /** A rounded tag: fill in the tone colour (bright for a fresh grade), text centred on it. Empty text: nothing. */
    /** The cruise control readout ("cruise" widget, cruise_paint.js): painted again only when what it shows changes. */
    _cruisePaint(x, force) {
        const w = x.w, st = cruise.get(), label = !this._signOn(), fg = w.color ? color(this.theme, w.color) : cruisePaint.WHITE;   // BMW's white unless the layout says
        // the next limit flashes as BMW's does (the owner, Dec 17 2026), faster as the sign nears: every 1.2 s from 800 m
        // or more, down to 0.35 s at the sign, 0.9 s with no distance; each flash repaints only the small sign's corner
        let shown = true;
        if (st.on && st.next !== null && st.next !== undefined) {
            const per = st.nextM === null || st.nextM === undefined ? 900 : 350 + 850 * Math.min(1, Math.max(0, st.nextM / 800));
            shown = (Date.now() % per) < per * 0.6;
        }
        const k = (st.on ? [st.look, st.set, st.bars, st.barsLook, st.atLimit, st.next, shown, st.wheel, st.hands, label].join('|') : 'off') + '|' + fg.join(',');
        if (!force && k === x.last) return;
        x.last = k;
        this._blitDiff(x, cruisePaint.paint(w.w, w.h, st, { font: w.font, labelFont: w.labelFont, fg, bars: w.bars, set: label, nextShown: shown }));
    }

    _paintBadge(w, s, tone, fresh) {
        const W = w.w, H = w.h, buf = Buffer.alloc(W * H * 4, 0);
        if (!s) return buf;
        const r = Math.min(6, H / 2), fillA = fresh ? 0.45 : 0.2;
        for (let y = 0; y < H; y++) {
            for (let x = 0; x < W; x++) {
                // rounded-rect coverage, 1 px soft edge
                const qx = Math.max(Math.abs(x + 0.5 - W / 2) - (W / 2 - r), 0), qy = Math.max(Math.abs(y + 0.5 - H / 2) - (H / 2 - r), 0);
                const cov = Math.min(1, Math.max(0, r + 0.5 - Math.sqrt(qx * qx + qy * qy)));
                if (cov <= 0) continue;
                const o = (y * W + x) * 4;
                buf[o] = tone[0]; buf[o + 1] = tone[1]; buf[o + 2] = tone[2]; buf[o + 3] = Math.round(255 * fillA * cov);
            }
        }
        const font = textRaster.loadFont(w.font);
        const ty = Math.round((H - font.metrics.cellHeight) / 2);
        const m = textRaster.mask(W, H, s, { font: w.font, align: 'center', spacing: w.spacing, offsetY: ty });
        const tc = fresh ? this.theme.fg : tone;
        for (let i = 0; i < m.length; i++) {
            if (!m[i]) continue;
            const a = m[i] / 255, o = i * 4, ba = buf[o + 3] / 255;
            const outA = a + ba * (1 - a);
            for (let c = 0; c < 3; c++) buf[o + c] = Math.round((tc[c] * a + buf[o + c] * ba * (1 - a)) / outA);
            buf[o + 3] = Math.round(outA * 255);
        }
        return buf;
    }

    /** "x/y" at every step, uploaded as small rects (not the whole, mostly empty, image). */
    _paintGridLabels(x) {
        const w = x.w, W = w.w, H = w.h, step = w.step || 100, font = w.font;
        const cell = textRaster.loadFont(font).metrics.cellHeight;
        const rects = [], parts = [];
        for (let gy = 0; gy < H; gy += step) {
            for (let gx = 0; gx < W; gx += step) {
                // "cells": the square's name (C12: 1200/200), big enough for a phone photo of a 10" cluster
                const label = w.cells ? String.fromCharCode(65 + Math.floor((w.y + gy) / step)) + Math.floor((w.x + gx) / step) : (w.x + gx) + '/' + (w.y + gy);
                const lw = Math.min(W - gx - 2, textRaster.measure(label, font, 0) + 2);
                const lh = Math.min(H - gy - 2, cell);
                if (lw <= 0 || lh <= 0) continue;
                const buf = textRaster.drawText(lw, lh, label, { font, color: [255, 230, 0, 255] });
                // "back" (0..255): the label on a dark plate, so it reads over BMW's own dash
                if (w.back) for (let i = 0; i < buf.length; i += 4) {
                    const a = buf[i + 3] / 255;
                    buf[i] = Math.round(255 * a); buf[i + 1] = Math.round(230 * a); buf[i + 2] = 0;
                    buf[i + 3] = Math.max(buf[i + 3], w.back);
                }
                rects.push({ x: gx + 2, y: gy + 2, w: lw, h: lh });
                parts.push(buf);
            }
        }
        this._blit(x, rects, Buffer.concat(parts));
    }

    _paintStripe(x) {
        const w = x.w, buf = Buffer.alloc(w.w * w.h * 4, 0);
        for (let px = 0; px < w.w; px++) {
            const c = (this.theme.stripeColors || M_STRIPE)[Math.min(2, Math.floor(px * 3 / w.w))];
            for (let py = 0; py < w.h; py++) c.forEach((v, i) => { buf[(py * w.w + px) * 4 + i] = v; });
        }
        this._blit(x, null, buf);
    }

    _paintScale(x) {
        const w = x.w, n = this._barMax(w) / 1000 + 1, red = this.setting('redline');
        const m = Buffer.alloc(w.w * w.h, 0), hot = Buffer.alloc(w.w * w.h, 0);
        // the rev bar right above this scale (same x and width) in driver camera wings: no numbers (they'd only fit one wing)
        const bar = (this.shown || []).filter((b) => b.type === 'shiftbar' && b.x === w.x && b.w === w.w && b.y < w.y)
            .sort((a, b) => b.y - a.y)[0];
        if (bar && this._wings(bar)) { this._blit(x, null, Buffer.alloc(w.w * w.h * 4, 0)); return; }
        for (let i = 0; i < n; i++) {
            const label = String(i);
            const lw = textRaster.measure(label, w.font, 0);
            const cx = i / (n - 1) * w.w;
            const left = Math.round(Math.max(0, Math.min(w.w - lw, cx - lw / 2)));
            const one = textRaster.mask(w.w, w.h, label, { font: w.font, x: left });
            const into = w.redFrom && i * 1000 >= red ? hot : m;
            for (let k = 0; k < m.length; k++) if (one[k] > into[k]) into[k] = one[k];
        }
        const buf = textRaster.tint(m, w.w, w.h, { color: color(this.theme, w.color || 'dim'), font: w.font });
        if (w.redFrom) {
            const hb = textRaster.tint(hot, w.w, w.h, { color: this.theme.hot, font: w.font });
            for (let k = 0; k < hot.length; k++) if (hot[k]) hb.copy(buf, k * 4, k * 4, k * 4 + 4);
        }
        this._blit(x, null, buf);
    }
}

/** A theme with its whites and greys (any colour with little tint) at k brightness; colours keep theirs. */
function dimTheme(theme, k) {
    const out = {};
    Object.keys(theme).forEach((key) => {
        const c = theme[key];
        const grey = Array.isArray(c) && c.length >= 3 && Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2]) < 40;
        out[key] = grey ? [Math.round(c[0] * k), Math.round(c[1] * k), Math.round(c[2] * k)].concat(c.length > 3 ? [c[3]] : []) : c;
    });
    out.name = theme.name;
    return out;
}

/** A theme with its whites and greys (little tint) in rgb (0..1, BMW colour); colours (red zone, warnings) keep theirs. */
function tintTheme(theme, rgb) {
    const out = {};
    Object.keys(theme).forEach((key) => {
        const c = theme[key];
        const grey = Array.isArray(c) && c.length >= 3 && Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2]) < 40 && Math.max(c[0], c[1], c[2]) > 60;
        out[key] = grey ? [0, 1, 2].map((i) => Math.round(c[i] * rgb[i])).concat(c.length > 3 ? [c[3]] : []) : c;
    });
    out.name = theme.name;
    return out;
}

function pad2(n) { return n < 10 ? '0' + n : String(n); }
function mib(bytes) { return (bytes / 1048576).toFixed(1) + ' MiB'; }

module.exports = HudApp;
