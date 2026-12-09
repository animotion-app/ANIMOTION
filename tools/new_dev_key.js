#!/usr/bin/env node
'use strict';
/**
 * Makes a new admin key for the phone page's "For the developer" card and writes its check to shared/dev_key.js. The key
 * is printed once: keep it in a password manager (it can't be got back from the repo). The old key stops working with the
 * next release.     node tools/new_dev_key.js
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const grp = () => Array.from(crypto.randomBytes(5)).map((b) => A[b % 32]).join('');
const key = 'ANX-' + [grp(), grp(), grp(), grp(), grp()].join('-');
const salt = crypto.randomBytes(16), ITER = 200000;
const hash = crypto.pbkdf2Sync(key, salt, ITER, 32, 'sha256');
const file = path.join(__dirname, '..', 'shared', 'dev_key.js');
const src = fs.readFileSync(file, 'utf8').replace(/module\.exports = \{[^}]*\};/, "module.exports = { SALT: '" + salt.toString('hex') + "', HASH: '" + hash.toString('hex') + "', ITER: " + ITER + ' };');
fs.writeFileSync(file, src);
console.log('New admin key (shown once, keep it safe):\n\n  ' + key + '\n\nshared/dev_key.js updated: commit it and release for the new key to work.');
