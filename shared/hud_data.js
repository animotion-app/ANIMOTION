'use strict';
/**
 * The app's data folder hud/ (fonts, built-in layouts). The kit's build packs it into
 * hud.pack next to this file; kit/pack.js reads the pack, or the plain folder when there
 * is none (running from apps/ on the Mac). json(rel) returns {} for a missing file.
 */
const path = require('path');

// global.MGU_HUD_DATA: another data folder, for a second copy of the engine in the same app (Custom Clusters' HUD reads
// hudw/, the HUD layouts; its main.js loads that copy of the modules with this set)
module.exports = require('./kit/pack').open(path.join(__dirname, global.MGU_HUD_DATA || 'hud'));
