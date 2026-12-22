'use strict';
/**
 * BMW dash colour's Presets (oemStyle 'mfade', oemPreset), shared by oem_tint.js (the car's layers) and page.js (the
 * settings tab's chips and preview). The owner, Dec 22 2026: "renam m fade to presets ... add the made as a preset
 * clickable and create more presets of colour scheme you think look good and name them all create 5", then "add m fade as
 * one of the present". Each: the band's three colours from each dial's 0 to its top (b0, bm, b1, rgb 0..1) and the ticks'
 * (t0, t1, t2: given for M fade, the owner's M photo; else the band's lightened by 35%).
 */
const PRESETS = {
    mfade: { name: 'M fade', t0: [1, 0.86, 0.26], t1: [1, 0.55, 0.16], t2: [1, 0.24, 0.15], b0: [0.95, 0.55, 0.05], bm: [0.905, 0.31, 0.04], b1: [0.86, 0.07, 0.03] },
    mstripe: { name: 'M stripes', b0: [0.25, 0.65, 1], bm: [0.08, 0.2, 0.85], b1: [0.9, 0.06, 0.08] },
    ice: { name: 'Ice', b0: [0.75, 0.95, 1], bm: [0.2, 0.7, 1], b1: [0.05, 0.25, 0.95] },
    sunset: { name: 'Sunset', b0: [1, 0.62, 0.1], bm: [0.98, 0.18, 0.45], b1: [0.55, 0.12, 0.9] },
    aurora: { name: 'Aurora', b0: [0.15, 0.95, 0.55], bm: [0.05, 0.75, 0.85], b1: [0.6, 0.25, 1] },
    toxic: { name: 'Toxic', b0: [0.85, 1, 0.1], bm: [0.3, 0.95, 0.2], b1: [0.02, 0.7, 0.45] },
};
const PRESET_ORDER = ['mfade', 'mstripe', 'ice', 'sunset', 'aurora', 'toxic'];
Object.keys(PRESETS).forEach((k) => {
    const P = PRESETS[k], light = (c) => c.map((v) => v + (1 - v) * 0.35);
    if (!P.t0) { P.t0 = light(P.b0); P.t1 = light(P.bm); P.t2 = light(P.b1); }
});
module.exports = { PRESETS, PRESET_ORDER };
