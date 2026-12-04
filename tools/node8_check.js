#!/usr/bin/env node
'use strict';
/**
 * The car runs Node 8.16.2: checks the built apps (dist/<id>/source/javascript, after kit/tools/build.py) for syntax newer
 * than ES2018 and for library calls Node 8 lacks. Exits 1 on any.          node tools/node8_check.js [app ...]
 * (Custom Clusters 1.11.1 and Custom HUDs 1.6.0 stopped on the car over crypto.randomInt, Node 14.10+.)
 */
const fs = require('fs');
const path = require('path');
let acorn = null;
for (const p of ['acorn', '/opt/npm-tools/node_modules/acorn', '/opt/node-tools/node_modules/acorn']) { try { acorn = require(p); break; } catch (e) { /* next */ } }
const NEWER = [
    [/crypto\.randomInt\b/, 'crypto.randomInt (Node 14.10)'], [/\.flatMap\(|\.flat\(/, 'Array flat (Node 11)'],
    [/Object\.fromEntries/, 'Object.fromEntries (Node 12)'], [/\.matchAll\(/, 'String matchAll (Node 12)'],
    [/\.trimStart\(|\.trimEnd\(/, 'trimStart / trimEnd (Node 10)'], [/Promise\.allSettled|Promise\.any\(/, 'Promise.allSettled / any (Node 12.9, 15)'],
    [/\bglobalThis\b/, 'globalThis (Node 12)'], [/(^|[^.\w])new URL\(/, 'global URL (Node 10; use require("url").URL)'],
    [/(^|[^.\w])(TextDecoder|TextEncoder)\b/, 'global TextDecoder (Node 11)'], [/\bqueueMicrotask\(/, 'queueMicrotask (Node 11)'],
    [/fs\.promises\b|require\(['"]fs\/promises/, 'fs.promises (Node 10)'], [/recursive:\s*true/, 'mkdir / rm recursive (Node 10.12)'],
    [/fs\.rmSync|fs\.rm\(/, 'fs.rm (Node 14.14)'], [/stream\.pipeline|\bpipeline\(/, 'stream.pipeline (Node 10)'],
    [/\.replaceAll\(/, 'replaceAll (Node 15)'], [/\.at\(-?\d/, 'Array / String at (Node 16.6)'], [/Symbol\.asyncIterator/, 'async iteration (Node 10)'],
    [/\bstructuredClone\(|\bAbortController\b/, 'structuredClone / AbortController (Node 15+)'], [/\.finally\(/, 'Promise finally (Node 10)'],
    [/\.hasOwn\(/, 'Object.hasOwn (Node 16.9)'], [/Buffer\.(alloc|from)\b.*\.(readBigUInt64|writeBigUInt64)/, 'BigInt buffers (Node 12)'],
];
const apps = process.argv.slice(2).length ? process.argv.slice(2) : fs.readdirSync(path.join(__dirname, '..', 'dist')).filter((d) => fs.existsSync(path.join(__dirname, '..', 'dist', d, 'source', 'javascript')));
const walk = (d) => fs.readdirSync(d).reduce((a, f) => { const p = path.join(d, f); return fs.statSync(p).isDirectory() ? (f === 'node_modules' ? a : a.concat(walk(p))) : (f.endsWith('.js') ? a.concat(p) : a); }, []);
let bad = 0, n = 0;
apps.forEach((app) => walk(path.join(__dirname, '..', 'dist', app, 'source', 'javascript')).forEach((f) => {
    n++;
    const src = fs.readFileSync(f, 'utf8'), rel = path.relative(path.join(__dirname, '..'), f);
    if (acorn) { try { acorn.parse(src, { ecmaVersion: 2018, sourceType: 'script', allowHashBang: true, allowReturnOutsideFunction: true }); } catch (e) { bad++; console.log(rel + ': syntax newer than Node 8: ' + e.message); } }
    src.split('\n').forEach((line, i) => {
        if (/^\s*(\/\/|\*)/.test(line)) return;
        NEWER.forEach(([re, what]) => { if (re.test(line)) { bad++; console.log(rel + ':' + (i + 1) + ': ' + what + ': ' + line.trim().slice(0, 100)); } });
    });
}));
console.log(bad ? bad + ' problem(s) for Node 8' : 'Node 8 ok: ' + n + ' files' + (acorn ? '' : ' (no acorn here: syntax not checked)'));
process.exit(bad ? 1 : 0);
