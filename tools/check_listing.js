#!/usr/bin/env node
'use strict';
/**
 * Checks mgu-repo.json against the apps (run before pushing a branch the MGU Store reads).
 *
 * Each app's "build.shared" names what its build reads besides its own folder: the Store then downloads only those
 * files to build it, and counts a new commit as an update for the app only when it changes them (before, with no
 * "shared", every commit anywhere, the changelog included, was an update for every app; the owner, Dec 13 2026: "when
 * i push an update out for either app it always makes me update both"). So a file the build needs but the list leaves
 * out would break the app's install from the Store: this fails when
 *   - an apps/<id> folder has no entry, or an entry no folder;
 *   - a file in the app's app.json "shared" (shared/<file>) or "packs" is not under one of its "shared" paths;
 *   - "kit" (the build script and the runtime) is not in its list.
 *   node tools/check_listing.js
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const repo = JSON.parse(fs.readFileSync(path.join(ROOT, 'mgu-repo.json'), 'utf8'));
const bad = [];
const comps = repo.components || [];
if (repo.apps) bad.push('mgu-repo.json uses the "apps" folder form: list each app in "components" with its own "shared"');
const folders = fs.readdirSync(path.join(ROOT, 'apps')).filter((d) => fs.existsSync(path.join(ROOT, 'apps', d, 'app.json')));
folders.forEach((d) => { if (!comps.some((c) => c.id === d)) bad.push('apps/' + d + ' is not listed in mgu-repo.json'); });
comps.forEach((c) => {
    if (!folders.includes(c.id) || c.path !== 'apps/' + c.id) { bad.push(c.id + ': no apps/' + c.id + ' folder'); return; }
    const shared = (c.build && c.build.shared) || [];
    const covered = (rel) => shared.some((s) => rel === s || rel.startsWith(s + '/'));
    if (!covered('kit/tools/build.py')) bad.push(c.id + ': "shared" must include kit');
    const spec = JSON.parse(fs.readFileSync(path.join(ROOT, 'apps', c.id, 'app.json'), 'utf8'));
    (spec.shared || []).forEach((f) => { if (!covered('shared/' + f)) bad.push(c.id + ': app.json shares shared/' + f + ', not in its mgu-repo.json "shared"'); });
    Object.values(spec.packs || {}).forEach((rel) => { if (!rel.startsWith('apps/' + c.id + '/') && !covered(rel)) bad.push(c.id + ': app.json packs ' + rel + ', not in its mgu-repo.json "shared"'); });
});
if (bad.length) { bad.forEach((b) => console.log('LISTING: ' + b)); process.exit(1); }
console.log('mgu-repo.json ok: ' + comps.map((c) => c.id + ' (' + c.build.shared.join(', ') + ')').join('; '));
