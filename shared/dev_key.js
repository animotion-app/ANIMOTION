'use strict';
/**
 * The admin key for the phone page's "For the developer" card (the car's signal list, the app's log): one key, the
 * owner's alone (Dec 9 2026; before, each car showed its own 6-digit code on its screen, so any owner could use it).
 * Only a check of the key is here, never the key: PBKDF2-SHA256 of it with this salt, ITER rounds. The key is 25 random
 * letters and digits (about 125 bits), so the check can't be worked back to it, and the repo can be public.
 * A new key: run tools/new_dev_key.js (prints the key once and writes this file).
 */
module.exports = { SALT: '5ed54c9b22300408379a36c4b87e403f', HASH: '8934ba142d1d59623329cec1cdfa884ad3fbe49b83c484fa1ed1f9b579098fd5', ITER: 50000 };
