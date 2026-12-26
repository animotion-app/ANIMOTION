'use strict';
/**
 * HUD colour themes. Layouts name colour *roles* ("fg", "dim", "arc", ...) and
 * the active theme fills them in, so every layout works in every theme.
 *
 * HUD rule (Nov 7 2026, from road photos: greys were hard to see even at night): the HUD is a projector, so a dim or
 * see-through colour comes out faint on the glass. Every HUD role is opaque and no lit colour is darker than
 * about 70 % brightness; only "track" (the unlit part of a bar) stays partly see-through, at 96..110 of 255.
 *
 * Colours are [r, g, b, a] 0-255. On the HUD, black is see-through glass, so a
 * theme only ever adds light. Dark blue is the weakest colour on a HUD in sun;
 * M's mid blue is kept brighter than the paint-chip M blue for that reason.
 *
 * bar: the shift bar's three zones. lowColor up to midAt, midColor up to the
 * red zone, highColor from there. midAt: 'shift' = where the shift zone starts
 * (redline - 1500), or a fraction of the bar (M climbs light blue -> blue at 50%).
 */
const THEMES = {
    classic: {
        name: 'Classic',
        fg: [243, 246, 250, 255], dim: [200, 208, 220, 255], track: [243, 246, 250, 96], arc: [243, 246, 250, 255],
        glow: 0.35, stripe: false,
        bar: { low: [243, 246, 250], mid: [255, 154, 60], high: [255, 75, 62], midAt: 'shift' },
        rev: { from: [185, 192, 204], to: [243, 246, 250] },
    },
    m: {
        name: 'M',
        fg: [243, 246, 250, 255], dim: [170, 205, 255, 255], track: [80, 150, 255, 110], arc: [79, 180, 255, 255],
        glow: 0.4, stripe: true,
        bar: { low: [79, 180, 255], mid: [51, 102, 255], high: [232, 38, 45], midAt: 0.5 },
        rev: { from: [51, 102, 255], to: [110, 170, 255] },
    },
    night: {
        name: 'Night',
        fg: [255, 179, 71, 255], dim: [235, 165, 70, 255], track: [255, 179, 71, 96], arc: [255, 179, 71, 255],
        glow: 0.3, stripe: false,
        bar: { low: [255, 179, 71], mid: [255, 179, 71], high: [255, 75, 62], midAt: 'shift' },
        rev: { from: [205, 135, 55], to: [255, 179, 71] },
    },
    // Cluster theme (a layout's own "theme"). The cluster is an LCD, not glass: black is solid black there,
    // and it covers BMW's gauges under it. Extra roles: bg (the screen), panel (box inside), line (box
    // frame), head (box header strip), ink (text on a header), accent (a highlighted header).
    // The car brightens dark tints (Nov 5 2026: a navy backdrop came out light steel blue), so until that curve
    // is measured every large area (bg, panel, well) is pure black in all the cluster themes.
    gt3: {
        name: 'GT3',
        fg: [244, 244, 244, 255], dim: [150, 154, 160, 255], track: [255, 255, 255, 26], arc: [244, 244, 244, 255],
        glow: 0, stripe: false,
        bar: { low: [57, 222, 72], mid: [255, 196, 0], high: [255, 42, 42], midAt: 'shift' },
        rev: { from: [57, 222, 72], to: [57, 222, 72] },
        bg: [0, 0, 0, 255], panel: [0, 0, 0, 255], line: [205, 208, 214, 255], head: [226, 228, 232, 255],
        ink: [12, 12, 14, 255], accent: [255, 196, 0, 255], well: [0, 0, 0, 255], wellLine: [70, 74, 80, 255],
    },
    // Sport (layout sport.json): BMW's Live Cockpit Sport view, blue speed and red revs round the map.
    // Extra roles: sblue / spink (the speed and rpm scale numbers), sred (the rpm caption).
    sportdash: {
        name: 'Sport',
        fg: [244, 247, 252, 255], dim: [150, 170, 205, 255], track: [70, 80, 100, 255], arc: [60, 215, 255, 255],
        glow: 0, stripe: false,
        bar: { low: [60, 215, 255], mid: [60, 215, 255], high: [255, 42, 42], midAt: 'shift' },
        rev: { from: [224, 26, 56], to: [224, 26, 56] },
        bg: [0, 0, 0, 255], panel: [0, 0, 0, 255], line: [60, 215, 255, 255], head: [226, 228, 232, 255],
        ink: [12, 12, 14, 255], accent: [60, 215, 255, 255], well: [0, 0, 0, 255], faint: [96, 110, 135, 255],
        sblue: [120, 170, 245, 255], spink: [236, 140, 140, 255], sred: [235, 60, 70, 255],
    },
    // M cluster look (layout m.json, after design/photos/ref-m8-cluster.png): black, white numbers with a chrome
    // fade, M red needles and setup bars. Extra roles: redTrack, chrome (bottom of a chrome fade), grey / grey2
    // (the dim gear number's fade), faint.
    mdash: {
        name: 'M',
        fg: [238, 241, 246, 255], dim: [132, 140, 152, 255], track: [104, 110, 120, 255], arc: [226, 36, 44, 255],
        glow: 0, stripe: false,
        bar: { low: [226, 36, 44], mid: [226, 36, 44], high: [255, 42, 42], midAt: 'shift' },
        rev: { from: [226, 36, 44], to: [226, 36, 44] },
        bg: [0, 0, 0, 255], panel: [0, 0, 0, 255], line: [196, 202, 212, 255], head: [226, 228, 232, 255],
        ink: [12, 12, 14, 255], accent: [226, 36, 44, 255], well: [0, 0, 0, 255], redTrack: [90, 16, 20, 255],
        chrome: [182, 188, 198, 255], grey: [160, 166, 176, 255], grey2: [104, 110, 122, 255], faint: [96, 104, 118, 255],
    },
    // Vector (layout vector.json, design/gen_vector.py): black with grey bracket lines, white numbers, coloured rings.
    vector: {
        name: 'Vector',
        fg: [238, 241, 246, 255], dim: [140, 148, 160, 255], track: [40, 43, 50, 255], arc: [238, 241, 246, 255],
        glow: 0, stripe: false,
        bar: { low: [238, 241, 246], mid: [238, 241, 246], high: [242, 31, 36], midAt: 'shift' },
        rev: { from: [242, 31, 36], to: [242, 31, 36] },
        bg: [0, 0, 0, 255], panel: [0, 0, 0, 255], line: [128, 135, 148, 255], head: [226, 228, 232, 255],
        ink: [12, 12, 14, 255], accent: [242, 31, 36, 255], well: [0, 0, 0, 255], faint: [96, 104, 118, 255],
    },
    // Minimal (layout minimal.json): white on black, nothing but the speed, the gear and a fuel line.
    minimal: {
        name: 'Minimal',
        fg: [240, 243, 248, 255], dim: [128, 134, 146, 255], track: [44, 48, 56, 255], arc: [240, 243, 248, 255],
        glow: 0, stripe: false,
        bar: { low: [240, 243, 248], mid: [240, 243, 248], high: [255, 42, 42], midAt: 'shift' },
        rev: { from: [240, 243, 248], to: [240, 243, 248] },
        bg: [0, 0, 0, 255], panel: [0, 0, 0, 255], line: [70, 74, 82, 255], head: [226, 228, 232, 255],
        ink: [12, 12, 14, 255], accent: [240, 243, 248, 255], well: [0, 0, 0, 255],
    },
    // Track (layout track.json): the race-dash frame of GT3 with amber headers, tyres and temps round a big gear.
    track: {
        name: 'Track',
        fg: [244, 244, 244, 255], dim: [150, 154, 160, 255], track: [255, 255, 255, 30], arc: [244, 244, 244, 255],
        glow: 0, stripe: false,
        bar: { low: [57, 222, 72], mid: [255, 196, 0], high: [255, 42, 42], midAt: 'shift' },
        rev: { from: [57, 222, 72], to: [57, 222, 72] },
        bg: [0, 0, 0, 255], panel: [0, 0, 0, 255], line: [205, 208, 214, 255], head: [255, 176, 0, 255],
        ink: [12, 12, 14, 255], accent: [226, 228, 232, 255], well: [0, 0, 0, 255],
    },
    // Drag (layout drag.json): a full-width shift bar, the 0-60 timer, green for go.
    drag: {
        name: 'Drag',
        fg: [244, 246, 250, 255], dim: [140, 148, 160, 255], track: [255, 255, 255, 30], arc: [80, 230, 110, 255],
        glow: 0, stripe: false,
        bar: { low: [80, 230, 110], mid: [255, 205, 0], high: [255, 42, 42], midAt: 'shift' },
        rev: { from: [80, 230, 110], to: [80, 230, 110] },
        bg: [0, 0, 0, 255], panel: [0, 0, 0, 255], line: [190, 196, 206, 255], head: [226, 228, 232, 255],
        ink: [12, 12, 14, 255], accent: [80, 230, 110, 255], well: [0, 0, 0, 255], go: [80, 230, 110, 255],
    },
    // Mario (layouts mario.json in Cluster Themes and HUD Widgets): night-sky blue and coin gold, a green -> gold -> red
    // rev bar. Black stays black (see the note above): the sky is a shader, not a theme colour.
    mario: {
        name: 'Mario',
        fg: [255, 255, 255, 255], dim: [191, 214, 255, 255], track: [217, 217, 217, 96], arc: [255, 209, 64, 255],
        glow: 0, stripe: false,
        bar: { low: [61, 219, 133], mid: [255, 150, 20], high: [255, 46, 46], midAt: 'shift' },
        rev: { from: [61, 219, 133], to: [255, 209, 64] },
        bg: [0, 0, 0, 255], panel: [0, 0, 0, 255], line: [255, 209, 64, 255], head: [255, 209, 64, 255],
        ink: [12, 12, 14, 255], accent: [41, 163, 255, 255], well: [0, 0, 0, 255], gear: [255, 255, 255, 255],
        gold: [255, 209, 64, 255], sky: [41, 163, 255, 255],
    },
    // the base the Game Boi, Beerus Space and Showcase themes build on (once the 992 GT3 RS theme's, removed Dec 2026)
    rs: {
        name: '992 GT3 RS',
        fg: [255, 255, 255, 255], dim: [150, 156, 164, 255], track: [255, 255, 255, 40], arc: [255, 204, 0, 255],
        glow: 0, stripe: false,
        bar: { low: [235, 235, 235], mid: [255, 204, 0], high: [255, 42, 42], midAt: 'shift' },
        rev: { from: [255, 204, 0], to: [255, 42, 42] },
        bg: [0, 0, 0, 255], panel: [0, 0, 0, 255], line: [255, 204, 0, 255], head: [255, 204, 0, 255],
        ink: [12, 12, 14, 255], accent: [255, 204, 0, 255], well: [0, 0, 0, 255], gear: [255, 204, 0, 255],
    },
    // Rally (layout rally.json): a sweeping rev arc over a huge gear, a G-meter, rally yellow.
    rally: {
        name: 'Rally',
        fg: [246, 246, 246, 255], dim: [160, 164, 170, 255], track: [255, 255, 255, 34], arc: [255, 210, 0, 255],
        glow: 0, stripe: false,
        bar: { low: [246, 246, 246], mid: [255, 210, 0], high: [255, 42, 42], midAt: 'shift' },
        rev: { from: [246, 246, 246], to: [255, 210, 0] },
        bg: [0, 0, 0, 255], panel: [0, 0, 0, 255], line: [205, 208, 214, 255], head: [255, 210, 0, 255],
        ink: [12, 12, 14, 255], accent: [255, 210, 0, 255], well: [0, 0, 0, 255],
    },
    // Retro (layouts retro80s.json, HUD retro.json): an 80s digital dash, amber seven-segment digits over their
    // unlit 8s, green-amber-red bar graphs. Kept bright enough for the HUD rule above.
    retro: {
        name: 'Retro',
        fg: [255, 178, 36, 255], dim: [226, 156, 40, 255], track: [255, 170, 40, 100], arc: [80, 255, 120, 255],
        glow: 0, stripe: false,
        bar: { low: [80, 255, 120], mid: [255, 178, 36], high: [255, 42, 42], midAt: 'shift' },
        rev: { from: [80, 255, 120], to: [255, 178, 36] },
        bg: [0, 0, 0, 255], panel: [0, 0, 0, 255], line: [255, 178, 36, 255], head: [80, 255, 120, 255],
        ink: [12, 12, 14, 255], accent: [80, 255, 120, 255], well: [0, 0, 0, 255],
        green: [80, 255, 120, 255], ghost: [255, 170, 40, 40],
    },
    // Cruise (layouts cruise.json): calm and quiet for the highway, soft white and a cool teal, no reds until needed.
    cruise: {
        name: 'Cruise',
        fg: [228, 234, 242, 255], dim: [176, 188, 204, 255], track: [255, 255, 255, 100], arc: [120, 212, 222, 255],
        glow: 0, stripe: false,
        bar: { low: [120, 212, 222], mid: [228, 234, 242], high: [255, 42, 42], midAt: 'shift' },
        rev: { from: [120, 212, 222], to: [120, 212, 222] },
        bg: [0, 0, 0, 255], panel: [0, 0, 0, 255], line: [96, 110, 126, 255], head: [120, 212, 222, 255],
        ink: [12, 12, 14, 255], accent: [120, 212, 222, 255], well: [0, 0, 0, 255],
    },
    // Dyno (layout dyno.json, Nov 8 2026): readout tiles in BMW M's colours: near-black tiles with an M light-blue
    // strip, bars light blue -> dark blue -> red (bar1, bar2, hot), a tile goes M red (warn) over its warning limit
    dyno: {
        name: 'Dyno',
        fg: [242, 245, 250, 255], dim: [150, 164, 184, 255], track: [255, 255, 255, 28], arc: [0, 150, 224, 255],
        glow: 0, stripe: false,
        bar: { low: [0, 150, 224], mid: [40, 92, 200], high: [226, 39, 46], midAt: 'shift' },
        rev: { from: [0, 150, 224], to: [0, 150, 224] },
        bg: [0, 0, 0, 255], panel: [14, 17, 23, 255], line: [46, 56, 72, 255], head: [0, 150, 224, 255],
        ink: [12, 12, 14, 255], accent: [0, 150, 224, 255], well: [0, 0, 0, 255],
        bar1: [0, 150, 224, 255], bar2: [40, 92, 200, 255], warn: [226, 39, 46, 255],
    },
    // Ribbon (layout ribbon.json, Nov 13 2026): calm and premium. One ribbon of light under the hood line fills with the
    // revs (cool white, warming to amber, red at the top), a huge thin speed, thin side columns. Extra roles: gear (the
    // gear number), ribbon (the line's gradient), greeting (the {{holiday}} text). holidays: true = the holiday
    // editions below (ribbon_<key>, shared/holidays.js) replace it while the "holiday" setting picks one.
    ribbon: {
        name: 'Ribbon',
        fg: [244, 241, 234, 255], dim: [107, 122, 140, 255], track: [29, 39, 51, 255], arc: [201, 180, 138, 255],
        glow: 0, stripe: false,
        bar: { low: [159, 211, 255], mid: [255, 196, 107], high: [255, 42, 42], midAt: 'shift' },
        rev: { from: [159, 211, 255], to: [255, 196, 107] },
        bg: [0, 0, 0, 255], panel: [0, 0, 0, 255], line: [107, 122, 140, 255], head: [201, 180, 138, 255],
        ink: [12, 12, 14, 255], accent: [201, 180, 138, 255], well: [0, 0, 0, 255], gear: [233, 215, 173, 255],
        ribbon: { stops: [[159, 211, 255], [255, 255, 255], [255, 196, 107], [255, 90, 60], [255, 42, 42]], at: [0.55, 0.8, 0.93, 1] },
        holidays: true,
        deco: 0,
        greeting: '',
    },
    ribbon_xmas: {
        name: 'Ribbon · Christmas',
        fg: [246, 241, 230, 255], dim: [127, 154, 136, 255], track: [29, 39, 51, 255], arc: [232, 194, 90, 255],
        glow: 0, stripe: false,
        bar: { low: [255, 58, 58], mid: [255, 211, 107], high: [255, 42, 42], midAt: 'shift' },
        rev: { from: [255, 58, 58], to: [255, 211, 107] },
        bg: [0, 0, 0, 255], panel: [0, 0, 0, 255], line: [127, 154, 136, 255], head: [232, 194, 90, 255],
        ink: [12, 12, 14, 255], accent: [232, 194, 90, 255], well: [0, 0, 0, 255], gear: [232, 194, 90, 255],
        ribbon: { stops: [[255, 58, 58], [47, 220, 106], [255, 211, 107], [79, 163, 255], [255, 26, 26]], at: [0.5, 0.8, 0.86, 1] },
        bulbs: true,
        wire: [31, 58, 42],
        deco: 1,
        decoColors: [[255, 255, 255], [255, 255, 255], [255, 255, 255]],
        greeting: 'MERRY CHRISTMAS',
    },
    ribbon_thanks: {
        name: 'Ribbon · Thanksgiving',
        fg: [251, 238, 221, 255], dim: [160, 138, 112, 255], track: [29, 39, 51, 255], arc: [224, 135, 58, 255],
        glow: 0, stripe: false,
        bar: { low: [201, 162, 74], mid: [255, 154, 60], high: [255, 42, 42], midAt: 'shift' },
        rev: { from: [201, 162, 74], to: [255, 154, 60] },
        bg: [0, 0, 0, 255], panel: [0, 0, 0, 255], line: [160, 138, 112, 255], head: [224, 135, 58, 255],
        ink: [12, 12, 14, 255], accent: [224, 135, 58, 255], well: [0, 0, 0, 255], gear: [224, 135, 58, 255],
        ribbon: { stops: [[201, 162, 74], [255, 217, 160], [255, 154, 60], [224, 69, 31], [255, 42, 26]], at: [0.5, 0.8, 0.93, 1] },
        deco: 5,
        decoColors: [[224, 135, 58], [201, 80, 42], [217, 164, 65]],
        greeting: 'HAPPY THANKSGIVING',
    },
    ribbon_newyear: {
        name: 'Ribbon · New Year',
        fg: [255, 248, 232, 255], dim: [154, 146, 126, 255], track: [29, 39, 51, 255], arc: [242, 207, 114, 255],
        glow: 0, stripe: false,
        bar: { low: [185, 162, 106], mid: [255, 210, 74], high: [255, 42, 42], midAt: 'shift' },
        rev: { from: [185, 162, 106], to: [255, 210, 74] },
        bg: [0, 0, 0, 255], panel: [0, 0, 0, 255], line: [154, 146, 126, 255], head: [242, 207, 114, 255],
        ink: [12, 12, 14, 255], accent: [242, 207, 114, 255], well: [0, 0, 0, 255], gear: [242, 207, 114, 255],
        ribbon: { stops: [[185, 162, 106], [255, 244, 214], [255, 210, 74], [255, 106, 58], [255, 42, 42]], at: [0.5, 0.8, 0.93, 1] },
        deco: 4,
        decoColors: [[242, 207, 114], [255, 255, 255], [217, 176, 74]],
        greeting: 'HAPPY NEW YEAR',
    },
    ribbon_july4: {
        name: 'Ribbon · Fourth of July',
        fg: [244, 246, 255, 255], dim: [125, 140, 171, 255], track: [29, 39, 51, 255], arc: [255, 75, 75, 255],
        glow: 0, stripe: false,
        bar: { low: [58, 107, 255], mid: [255, 128, 128], high: [255, 42, 42], midAt: 'shift' },
        rev: { from: [58, 107, 255], to: [255, 128, 128] },
        bg: [0, 0, 0, 255], panel: [0, 0, 0, 255], line: [125, 140, 171, 255], head: [255, 75, 75, 255],
        ink: [12, 12, 14, 255], accent: [255, 75, 75, 255], well: [0, 0, 0, 255], gear: [255, 75, 75, 255],
        ribbon: { stops: [[58, 107, 255], [255, 255, 255], [255, 128, 128], [255, 51, 51], [255, 26, 26]], at: [0.5, 0.8, 0.93, 1] },
        deco: 3,
        decoColors: [[255, 75, 75], [111, 149, 255], [255, 255, 255]],
        greeting: 'FOURTH OF JULY',
    },
};
// every theme: the shift-point red, used by "hot" (the gear and SHIFT at the shift point, the rev bar past it)
// Game Boi (layout gb.json): ink on the LCD (fg, dim), white on the bezel (light), grey for POWER (soft), dark on the body (label)
(function () {
    const ink = [16, 24, 10, 255];
    THEMES.gb = Object.assign({}, THEMES.rs, { name: 'Game Boi', fg: ink, dim: [85, 96, 58, 255], accent: ink, arc: ink, line: ink, head: ink, gear: ink, track: [163, 194, 61, 255], light: [245, 245, 245, 255], soft: [205, 205, 210, 255], label: [30, 30, 34, 255] });
})();
// Game Boi Charizard (layout gbc.json): as Game Boi, on the amber LCD in every drive mode
(function () {
    THEMES.gbc = Object.assign({}, THEMES.gb, { name: 'Game Boi Charizard', dim: [96, 66, 18, 255], track: [211, 150, 40, 255] });
})();
// Game Boi Batman (layout gbk.json): the black console's LCD lit yellow (fg), its unlit segments dim; white on the bezel,
// light grey on the black body (label), dark on the yellow A / B buttons (ink)
(function () {
    const y = [255, 212, 51, 255];
    THEMES.gbk = Object.assign({}, THEMES.gb, { name: 'Game Boi Batman', fg: y, dim: [120, 98, 26, 255], accent: y, arc: y, line: y, head: y, gear: y,
        track: [44, 38, 14, 255], light: [235, 235, 240, 255], soft: [150, 150, 160, 255], label: [176, 176, 186, 255], ink: [16, 16, 18, 255] });
})();
// Game Boi Doctor Strange (layout gbs.json): gold ink on the dark LCD (fg); violet once the portal opens in Sport (fgS)
(function () {
    const g = [255, 180, 58, 255];
    THEMES.gbs = Object.assign({}, THEMES.gb, { name: 'Game Boi Doctor Strange', fg: g, fgS: [214, 150, 255, 255], dim: [120, 84, 26, 255], accent: g, arc: g,
        line: g, head: g, gear: g, track: [52, 36, 14, 255], light: [235, 232, 245, 255], soft: [150, 146, 168, 255], label: [176, 172, 196, 255], ink: [16, 14, 22, 255] });
})();
// Game Boi HUD (layouts gb / gb_sport in Custom HUDs): the cluster's LCD colours lit on the black HUD, lime for Comfort, amber for Sport
(function () {
    const mk = (name, fg, dim) => Object.assign({}, THEMES.mario, { name, fg, dim, gold: fg, arc: fg, line: fg, head: fg, gear: fg, accent: fg, track: dim.slice(0, 3).concat(96) });
    THEMES.gb_hud = mk('Game Boi', [196, 232, 82, 255], [150, 182, 60, 255]);
    THEMES.gb_hud_sport = mk('Game Boi', [255, 190, 70, 255], [205, 145, 45, 255]);
    THEMES.gbb_hud = mk('Game Boi Goku', [206, 216, 226, 255], [150, 160, 172, 255]);            // Game Boi Goku: silver in Comfort
    THEMES.gbb_hud_sport = mk('Game Boi Goku', [102, 186, 255, 255], [70, 140, 210, 255]);      // and blue in Sport
    THEMES.gbc_hud = mk('Game Boi Charizard', [255, 190, 70, 255], [205, 145, 45, 255]);      // Game Boi Charizard: amber in every mode
    THEMES.gbk_hud = mk('Game Boi Batman', [255, 212, 51, 255], [190, 150, 30, 255]);          // Game Boi Batman: yellow in every mode
    THEMES.gbs_hud = mk('Game Boi Doctor Strange', [255, 180, 58, 255], [200, 136, 40, 255]);  // Game Boi Doctor Strange: gold in Comfort
    THEMES.gbs_hud_sport = mk('Game Boi Doctor Strange', [214, 150, 255, 255], [160, 100, 210, 255]);   // and violet in Sport
})();
// Beerus Space (layout bs.json): the cartoon font's two tones, white fading to ice blue inside a blue outline in Comfort,
// to pink inside a purple outline in Sport (text "sportColor2" / "sportOutline"); the glow in the outline colour
(function () {
    THEMES.bs = Object.assign({}, THEMES.rs, { name: 'Beerus Space', fg: [255, 255, 255, 255], dim: [158, 196, 255, 255], accent: [111, 208, 255, 255],
        arc: [111, 208, 255, 255], line: [111, 208, 255, 255], head: [111, 208, 255, 255], gear: [255, 255, 255, 255], track: [34, 53, 90, 255],
        bsFill2: [160, 220, 255, 255], bsLine: [30, 110, 230, 255], bsFill2S: [240, 160, 255, 255], bsLineS: [150, 40, 220, 255], glow: 0.45 });
})();
// City (layout city): window yellow for the lit windows and numbers, the signs' brass for the labels; cityAmber / hot the
// rev windows near the limit, cityOff an unlit window
THEMES.city = Object.assign({}, THEMES.rs, { name: 'Batman', fg: [255, 211, 106, 255], dim: [150, 126, 70, 255], label: [200, 168, 90, 255],
    accent: [255, 211, 106, 255], arc: [255, 211, 106, 255], line: [255, 211, 106, 255], head: [255, 211, 106, 255], gear: [255, 211, 106, 255],
    track: [24, 31, 50, 255], cityAmber: [255, 154, 31, 255], cityOff: [24, 31, 50, 255], cityGlow: [255, 238, 178, 255], glow: 0.35 });
// City HUD (layouts city / city_sport): the emblem's warm light, the numbers window yellow, the unit in brass
(function () {
    const mk = (name, fg, glow) => Object.assign({}, THEMES.mario, { name, fg, dim: [150, 126, 70, 255], label: [210, 178, 100, 255], gold: fg, arc: fg,
        line: fg, head: fg, gear: fg, accent: fg, track: [150, 126, 70, 96], glow });
    THEMES.city_hud = mk('Batman', [255, 211, 106, 255], 0.35);
    THEMES.city_hud_sport = mk('Batman', [255, 226, 140, 255], 0.55);
})();
// SpiderMan (layout spider): LED amber for the lit windows and numbers on the dark signs, a deeper amber for the labels;
// cityAmber / hot the rev windows near the limit; cityOff clear (the unlit windows are painted in the picture, by day and by
// night); spiderWeb the Waze window's web-line ring
THEMES.spider = Object.assign({}, THEMES.rs, { name: 'SpiderMan', fg: [255, 204, 100, 255], dim: [160, 120, 60, 255], label: [214, 160, 80, 255],
    accent: [255, 204, 100, 255], arc: [255, 204, 100, 255], line: [255, 204, 100, 255], head: [255, 204, 100, 255], gear: [255, 204, 100, 255],
    track: [40, 34, 48, 255], cityAmber: [255, 154, 31, 255], hot: [255, 59, 47, 255], cityOff: [0, 0, 0, 0], spiderWeb: [236, 242, 255, 255], glow: 0.35 });
// Joker (layout dark): the numbers and words are the shadows a stencil throws into the searchlights (a dark night blue);
// dmSpeed / dmRev the light through the speed and rev rings (the searchlights' cool white with a hint of green / pink),
// dmAmb / dmRed the revs near the limit, low fuel and hot oil; dmSpot the Waze window's searchlight
THEMES.dark = Object.assign({}, THEMES.rs, { name: 'Joker', fg: [14, 16, 34, 235], dim: [30, 32, 56, 220], label: [14, 16, 34, 235],
    accent: [205, 220, 255, 255], arc: [145, 240, 203, 255], line: [145, 240, 203, 255], head: [14, 16, 34, 255], gear: [14, 16, 34, 235],
    track: [14, 16, 34, 160], dmSpeed: [145, 240, 203, 255], dmRev: [206, 167, 255, 255], dmAmb: [233, 205, 155, 255], dmRed: [255, 120, 130, 255],
    hot: [255, 120, 130, 255], cityAmber: [233, 205, 155, 255], cityOff: [0, 0, 0, 0], dmSpot: [214, 228, 255, 255], glow: 0 });
// One Piece Gear 5 (layout g5): two-tone numbers (a fill and an outline) that belong to each picture: Comfort's speed dark in
// the sun with a sunlit rim, the revs light over the sunset sky, the gear and mode carved in the stone, fuel and oil in
// dark ink on the castle wall; Sport Plus's light holo text with a dark violet rim. g5Ring the Waze window's rim
THEMES.g5 = Object.assign({}, THEMES.rs, { name: 'One Piece Gear 5', fg: [255, 238, 210, 255], dim: [200, 170, 140, 220], label: [255, 238, 210, 255],
    g5Sun: [74, 16, 4, 255], g5SunRim: [255, 236, 170, 255], g5Sky: [255, 240, 214, 255], g5SkyRim: [56, 10, 4, 255],
    g5Stone: [30, 20, 14, 255], g5StoneRim: [214, 160, 116, 255], g5Wall: [34, 24, 22, 255], g5WallRim: [238, 222, 208, 255],
    g5Holo: [236, 246, 255, 255], g5HoloL: [150, 230, 255, 255], g5HoloRim: [28, 8, 66, 255], g5Ring: [255, 190, 120, 255],
    hot: [255, 70, 50, 255], glow: 0 });
// Attack on Titan (layout aot): the numbers in light stone with a dark rim, the words in the sunset's amber, in both pictures;
// aotRing the Waze window's ring of fire
THEMES.aot = Object.assign({}, THEMES.rs, { name: 'Attack on Titan', fg: [248, 236, 214, 255], dim: [200, 170, 140, 220], label: [255, 190, 104, 255],
    aotInk: [248, 238, 218, 255], aotAmber: [255, 190, 104, 255], aotRim: [20, 10, 6, 255], aotRing: [255, 140, 60, 255],
    hot: [255, 70, 50, 255], glow: 0 });
// Wasteland (layout wl), the plug-in hybrids' theme: white numbers with a dark rim, the words in the plain's green (Sport: ember)
THEMES.wl = Object.assign({}, THEMES.rs, { name: 'Wasteland', fg: [244, 252, 242, 255], dim: [176, 206, 176, 230], label: [150, 236, 128, 255],
    wlInk: [246, 252, 244, 255], wlRim: [4, 14, 6, 255], wlSoft: [196, 220, 194, 255], wlAcc: [154, 244, 122, 255],
    wlInkS: [255, 246, 238, 255], wlRimS: [18, 6, 3, 255], wlSoftS: [232, 204, 188, 255], wlAccS: [255, 150, 84, 255], wlRing: [140, 236, 104, 255], wlRingS: [255, 130, 60, 255],
    hot: [255, 70, 50, 255], glow: 0 });
// Fallout (layout fo), the owner's design for plug-in hybrids: the dials' words in the design's amber (Sport: ember), the green
// screen's in its green, the drive mode it is in in cyan
THEMES.fo = Object.assign({}, THEMES.rs, { name: 'Fallout', fg: [255, 236, 200, 255], dim: [190, 160, 110, 230], label: [255, 196, 70, 255],
    foAmb: [255, 198, 72, 255], foAmbS: [255, 128, 64, 255], foRim: [12, 7, 2, 255], foSoft: [232, 206, 150, 255], foDim: [128, 116, 96, 255],
    foCyan: [96, 226, 255, 255], foGreen: [128, 255, 132, 255], foGreenRim: [3, 22, 6, 255], foRing: [255, 190, 70, 255], foRingS: [255, 100, 50, 255],
    hot: [255, 70, 50, 255], glow: 0 });
// M Hybrid (layout mh): the owner's X3 M dash for plug-in hybrids; BMW's white for the big speed and the gear letter (the scale's
// numbers and lines are the layer's own, in BMW colour when one is picked)
THEMES.mh = Object.assign({}, THEMES.rs, { name: 'M Hybrid', fg: [238, 238, 230, 255], dim: [176, 178, 180, 230], label: [238, 238, 230, 255],
    mhInk: [240, 240, 232, 255], mhRim: [0, 0, 0, 0], mhSoft: [190, 192, 194, 255], mhRing: [0, 0, 0, 0],
    hot: [240, 30, 30, 255], glow: 0 });
// M Sport (layout ms): BMW's M Sport cluster; BMW's white for the big speed and the gear, its blue for the unit (the scales and
// bands are the layer's own)
THEMES.ms = Object.assign({}, THEMES.rs, { name: 'M Sport', fg: [238, 240, 244, 255], dim: [170, 176, 184, 230], label: [238, 240, 244, 255],
    msInk: [238, 240, 244, 255], msRim: [0, 0, 0, 0], msBlue: [40, 140, 200, 255], msRing: [0, 0, 0, 0],
    hot: [240, 30, 40, 255], glow: 0 });
// BMW M (ID7) (layout m7): the owner's X3 M photo made live; BMW's whites for the speed and gear, its grey for the unit,
// its blue for a plug-in hybrid's electric range
THEMES.m7 = Object.assign({}, THEMES.rs, { name: 'BMW M (ID7)', fg: [240, 240, 232, 255], dim: [176, 178, 180, 230], label: [240, 240, 232, 255],
    m7Ink: [240, 240, 232, 255], m7Rim: [0, 0, 0, 0], m7Soft: [200, 200, 196, 255], m7Blue: [60, 190, 255, 255], m7Ring: [0, 0, 0, 0],
    hot: [240, 30, 30, 255], glow: 0 });
// ID8 Track (layout trk): BMW's Track view; BMW's white for the gear and the speed (its bands and numbers are the layer's)
THEMES.trk = Object.assign({}, THEMES.rs, { name: 'ID8 Track', fg: [238, 240, 244, 255], dim: [170, 176, 184, 230], label: [238, 240, 244, 255],
    trkInk: [240, 242, 246, 255], trkRim: [0, 0, 0, 0], trkRing: [0, 0, 0, 0], hot: [240, 30, 40, 255], glow: 0 });
// One Piece Luffy (layout nt, was Night Tree): the numbers in dark ink on the lantern paper (as the kanji on the owner's lantern); ntSpot the
// Waze window's warm lantern light round it
THEMES.nt = Object.assign({}, THEMES.rs, { name: 'One Piece Luffy', fg: [34, 10, 4, 240], dim: [60, 24, 10, 220], label: [34, 10, 4, 240],
    track: [34, 10, 4, 160], hot: [255, 60, 40, 255], ntSpot: [255, 170, 80, 255], glow: 0 });
// Joker HUD (layouts dark / dark_sport, the Joker cluster's): the Joker colours, the speed and the rev bar in green,
// the unit, the gear and the labels in purple; Sport a little brighter
(function () {
    const mk = (name, fg, purple, glow) => Object.assign({}, THEMES.mario, { name, fg, dim: [40, 110, 70, 255], label: purple, gold: fg, arc: fg,
        line: fg, head: fg, gear: purple, accent: fg, track: [90, 40, 140, 96], glow });
    THEMES.dark_hud = mk('Joker', [57, 255, 120, 255], [178, 70, 255, 255], 0.45);
    THEMES.dark_hud_sport = mk('Joker', [90, 255, 140, 255], [205, 95, 255, 255], 0.6);
})();
// One Piece Luffy HUD (layouts nt / nt_sport, the cluster's): the numbers in lantern light (warm paper white), the unit and the
// gear in the lantern's orange; Sport the light gone red
(function () {
    const mk = (name, fg, warm, glow) => Object.assign({}, THEMES.mario, { name, fg, dim: [150, 90, 50, 255], label: warm, gold: fg, arc: fg,
        line: fg, head: fg, gear: warm, accent: fg, track: [150, 60, 30, 96], glow });
    THEMES.nt_hud = mk('One Piece Luffy', [255, 226, 168, 255], [255, 140, 60, 255], 0.45);
    THEMES.nt_hud_sport = mk('One Piece Luffy', [255, 196, 150, 255], [255, 80, 46, 255], 0.6);
})();
// One Piece Gear 5 HUD (layout g5, the cluster's): the sunset's numbers in warm sunlight, the unit and the gear in its orange;
// Sport Plus's (g5hHolo / g5hHoloL) in Egghead's holo light, white-cyan and violet
THEMES.g5_hud = Object.assign({}, THEMES.mario, { name: 'One Piece Gear 5', fg: [255, 230, 182, 255], dim: [150, 90, 50, 255],
    label: [255, 150, 70, 255], gold: [255, 230, 182, 255], arc: [255, 230, 182, 255], line: [255, 230, 182, 255], head: [255, 230, 182, 255],
    gear: [255, 150, 70, 255], accent: [255, 230, 182, 255], track: [150, 60, 30, 96], hot: [255, 70, 50, 255], glow: 0.5,
    g5hHolo: [214, 246, 255, 255], g5hHoloL: [200, 150, 255, 255] });
// Attack on Titan HUD (layout aot, the cluster's): Comfort's numbers in light stone, the unit and the gear in the sunset's amber;
// Sport Plus's (aotHot / aotHotL) in firelight
THEMES.aot_hud = Object.assign({}, THEMES.mario, { name: 'Attack on Titan', fg: [255, 238, 214, 255], dim: [150, 100, 60, 255],
    label: [255, 176, 90, 255], gold: [255, 238, 214, 255], arc: [255, 238, 214, 255], line: [255, 238, 214, 255], head: [255, 238, 214, 255],
    gear: [255, 176, 90, 255], accent: [255, 238, 214, 255], track: [150, 60, 30, 96], hot: [255, 70, 50, 255], glow: 0.5,
    aotHot: [255, 214, 170, 255], aotHotL: [255, 110, 60, 255] });
// SpiderMan HUD (layouts spider / spider_sport): the cluster's LED amber, the unit a deeper amber; Sport a little brighter
(function () {
    const mk = (name, fg, glow) => Object.assign({}, THEMES.mario, { name, fg, dim: [160, 120, 60, 255], label: [220, 168, 90, 255], gold: fg, arc: fg,
        line: fg, head: fg, gear: fg, accent: fg, track: [160, 120, 60, 96], glow });
    THEMES.spider_hud = mk('SpiderMan', [255, 204, 100, 255], 0.35);
    THEMES.spider_hud_sport = mk('SpiderMan', [255, 220, 140, 255], 0.55);
})();
// Beerus Space HUD (layouts bs / bs_sport in Custom HUDs): the cluster's two-tone font lit on the HUD (white to ice blue in a blue
// outline; Sport: to pink in purple); fg / dim colour the Sport rpm bar
(function () {
    const mk = (name, accent, dim, fill2, line) => Object.assign({}, THEMES.mario, { name, fg: accent, dim, gold: accent, arc: accent, line: accent, head: accent, gear: accent,
        accent, track: dim.slice(0, 3).concat(96), bsFill: [255, 255, 255, 255], bsFill2: fill2, bsLine: line, glow: 0.45 });
    THEMES.bs_hud = mk('Beerus Space', [111, 208, 255, 255], [60, 110, 170, 255], [160, 220, 255, 255], [40, 120, 240, 255]);
    THEMES.bs_hud_sport = mk('Beerus Space', [215, 123, 255, 255], [120, 60, 160, 255], [240, 160, 255, 255], [160, 50, 230, 255]);
})();
Object.keys(THEMES).forEach((k) => { THEMES[k].hot = [255, 42, 42, 255]; });

// Redline layout (after cauliflowermossgrape's Redline app): rev bar segments ramp rev.from -> rev.to up to
// the shift point; the shift lights run green -> yellow -> red in every theme; grade badges by verdict.
const LIGHTS = { green: [47, 210, 122], yellow: [255, 194, 26], red: [255, 42, 42], blue: [40, 110, 255] };
const VERDICT = {
    'SPOT ON': [47, 210, 122, 255], EARLY: [255, 194, 26, 255], LATE: [255, 138, 26, 255],
    LIMITER: [255, 42, 42, 255], 'COLD REV': [61, 139, 255, 255], COLD: [61, 139, 255, 255],
};

// The M tricolour stripe: light blue, dark blue, red (brightened for the HUD).
const M_STRIPE = [[79, 180, 255, 255], [47, 91, 216, 255], [232, 38, 45, 255]];

/** A colour from a role name ("fg") or a literal [r,g,b,a]. */
function color(theme, c) {
    if (Array.isArray(c)) return c;
    return theme[c] || theme.fg;
}

// Showcase (layout sc.json): white numbers, a blue-grey for labels, the accent ice blue (red in Sport: "sportColor")
(function () {
    THEMES.sc = Object.assign({}, THEMES.rs, { name: 'Showcase', fg: [245, 248, 255, 255], dim: [128, 146, 178, 255], accent: [110, 196, 255, 255],
        arc: [110, 196, 255, 255], line: [110, 196, 255, 255], head: [110, 196, 255, 255], gear: [245, 248, 255, 255], track: [30, 42, 66, 255], scRed: [255, 96, 80, 255] });
    // one per colour of the scColor setting (showcase.js COLORS): the scale numbers and accents in it, Sport no different
    const C = require('./showcase').COLORS;
    Object.keys(C).forEach((k) => {
        const c = C[k], dim = c.map((v) => Math.round(v * 0.62 + 40));
        THEMES['sc_' + k] = Object.assign({}, THEMES.sc, { accent: c.concat(255), arc: c.concat(255), line: c.concat(255), head: c.concat(255), dim: dim.concat(255), scRed: c.concat(255) });
    });
})();
// Showcase HUD (layout sc.json in Custom HUDs): white and a soft blue on the black HUD
(function () {
    THEMES.sc_hud = Object.assign({}, THEMES.mario, { name: 'Showcase', fg: [235, 245, 255, 255], dim: [140, 190, 240, 255], gold: [235, 245, 255, 255], arc: [110, 196, 255, 255],
        line: [110, 196, 255, 255], head: [110, 196, 255, 255], gear: [235, 245, 255, 255], accent: [110, 196, 255, 255], track: [70, 110, 160, 96] });
})();
// Lyric HUD (layout lyrics.json in Custom HUDs): the line in white, the rest in a soft blue
(function () { THEMES.ly_hud = Object.assign({}, THEMES.sc_hud, { name: 'Lyric HUD' }); })();
module.exports = { THEMES, M_STRIPE, LIGHTS, VERDICT, color };
