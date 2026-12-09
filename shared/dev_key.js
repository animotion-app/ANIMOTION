'use strict';
/**
 * The admin key for the phone page's "For the developer" card (the car's signal list, the app's log): one key, the
 * owner's alone (Dec 9 2026; before, each car showed its own 6-digit code on its screen, so any owner could use it).
 * Only a check of the key is here, never the key: PBKDF2-SHA256 of it with this salt, ITER rounds. The owner chose a
 * 6-digit code (Dec 9 2026). With the check public, a determined person could find it by trying every code on a computer;
 * it guards only the developer card, which already needs that car's own phone link (its QR code), so at worst someone
 * reads the signal list and log of a car they can already reach. A longer key (letters and digits) closes even that.
 * A new key: run tools/new_dev_key.js (prints the key once and writes this file).
 */
module.exports = { SALT: 'ec6a72aafa79858211ee4700a0f66135', HASH: '9688a9309ea86477be103ffc90a8b13b7ae05a3313cc7d634a7b76e93d9529c2', ITER: 200000 };
