// node server/activation/test_check.mjs : "is the code still on?" (POST /v1/check) and refunds switching codes off: the real
// Worker behind a local web server, asked by the car's own shared/licence.js.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import crypto from 'node:crypto';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import worker, { goneWhy } from './worker.js';

const require = createRequire(import.meta.url);
const { Licence, verifyLicence, verifyCheck } = require('../../shared/licence.js');
const kv = new Map(); let writes = 0;
const KV = {
    async get(k, type) { const v = kv.has(k) ? kv.get(k) : null; return v !== null && type === 'json' ? JSON.parse(v) : v; },
    async put(k, v) { writes++; kv.set(k, String(v)); }, async delete(k) { kv.delete(k); },
    async list({ prefix }) { return { keys: [...kv.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }; },
};
const env = { LICENCES: KV, ADMIN_KEY: 'adm', SHOPIFY_WEBHOOK_SECRET: 'whsec', APP_ID: 'animotion' };
const ADM = { authorization: 'Bearer adm' };
const post = (p, body, headers = {}) => worker.fetch(new Request('https://w.example' + p, { method: 'POST', body: JSON.stringify(body), headers }), env, { waitUntil() {} });
let mode = 'on', tamper = null, hits = 0;                        // the web server: 'on' | '500' | '404' (an older server) | 'html'
const srv = http.createServer((req, res) => {
    const ch = []; req.on('data', (c) => ch.push(c)); req.on('end', async () => {
        hits++;
        if (mode === '500' || mode === '404') { res.writeHead(+mode); return res.end('{"error":"x"}'); }
        if (mode === 'html') { res.writeHead(200); return res.end('<html>Sign in to this Wi-Fi</html>'); }
        const r = await worker.fetch(new Request('http://w' + req.url, { method: req.method, body: Buffer.concat(ch) }), env, { waitUntil() {} });
        let t = await r.text(); if (tamper) t = tamper(t);
        res.writeHead(r.status); res.end(t);
    });
});
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const PUBLIC_KEY = await (await worker.fetch(new Request('https://w.example/v1/public-key'), env)).text();
const VIN = 'WBA5R1C50LFH12345', VIN2 = 'WBA5R1C50LFH99999';
const quiet = { info() {}, error() {}, warn() {} };
const car = (dir, vin = VIN, o = {}) => {              // the car's module, its VIN known, no diagnostic link, checks by hand
    fs.writeFileSync(path.join(dir, 'licence_vin.json'), JSON.stringify({ vin }));
    const L = new (class extends Licence { _readVin() {} })(Object.assign({ dataDir: dir, log: quiet, insecure: true, checkDueMs: 0,
        cfg: { HOST: '127.0.0.1:' + srv.address().port, PUBLIC_KEY, APP: 'animotion' } }, o));
    L.stop(); L.seen = []; L.onChange((s) => L.seen.push(s)); return L;
};
const dirNew = () => fs.mkdtempSync(path.join(os.tmpdir(), 'lic-'));
const ask = (L) => new Promise((ok) => L.checkNow(ok));
const activate = (L, c) => new Promise((ok) => L.activate(c, ok));
const issue = async () => (await (await post('/admin/issue', { note: 't' }, ADM)).json()).code;
const set = (what, code) => post('/admin/' + what, { code }, ADM);
const has = (d, f) => fs.existsSync(path.join(d, f));

const d1 = dirNew(), code = await issue();
let A = car(d1);
assert.equal(A.state, 'need');
assert.equal(await activate(A, code), null); assert.equal(A.state, 'ok');

// on: nothing changes, and the server writes nothing
let w0 = writes; A.seen = [];
assert.equal(await ask(A), 'ok'); assert.equal(A.state, 'ok'); assert.deepEqual(A.seen, []); assert.equal(writes, w0);
// one good answer lasts: no second question the same day; a clock that jumped either way asks again
{ const L = car(d1, VIN, { checkDueMs: 20 * 3600e3 }); assert.equal(await ask(L), null);
  const f = path.join(d1, 'licence_check.json'); for (const by of [-9e9, 9e9]) { fs.writeFileSync(f, JSON.stringify({ at: Date.now() + by, code })); assert.equal(await ask(L), 'ok'); } }

// switched off: heard during the drive, nothing changes until the car switches off
await set('revoke', code);
// no clear answer changes nothing: a server error, an older server, a Wi-Fi sign-in page, a changed answer, no internet
for (const m of ['500', '404', 'html']) { mode = m; const h = hits; assert.equal(await ask(A), null); assert.equal(hits, h + 1); } mode = 'on';
tamper = (t) => { const j = JSON.parse(t); const p = JSON.parse(Buffer.from(j.licence, 'base64')); p.state = 'off'; p.x = 1; j.licence = Buffer.from(JSON.stringify(p)).toString('base64'); return JSON.stringify(j); };
{ const h = hits; assert.equal(await ask(A), null); assert.equal(hits, h + 1); } tamper = null;
{ const L = car(d1, VIN, { cfg: { HOST: '127.0.0.1:1', PUBLIC_KEY, APP: 'animotion' } }); assert.equal(await ask(L), null); assert.equal(L.state, 'ok'); }
assert.equal(A.state, 'ok'); assert.equal(has(d1, 'licence_off.json'), false);
assert.equal(await ask(A), 'off'); assert.equal(A.state, 'ok'); assert.deepEqual(A.seen, []); assert.equal(has(d1, 'licence_off.json'), true);
A._check(); assert.equal(A.state, 'ok');                          // the VIN read again during the drive: still nothing
A.applyOff(); assert.equal(A.state, 'need'); assert.equal(A.off, true); assert.deepEqual(A.seen, ['need']); assert.match(A.why, /switched off/);
A.applyOff(); assert.deepEqual(A.seen, ['need']);
// the next start: off from the beginning, with no internet needed
let B = car(d1); assert.equal(B.state, 'need'); assert.equal(B.off, true); assert.match(B.why, /switched off/);
assert.equal(await ask(B), 'off'); assert.deepEqual(B.seen, []);
assert.match(await activate(B, code), /switched off/); assert.equal(B.state, 'need');
// an old "off" for this car played back as the answer to a new question: refused (the nonce)
const kept = JSON.parse(fs.readFileSync(path.join(d1, 'licence_off.json'), 'utf8'));
await set('unrevoke', code);
const d2 = dirNew(); let C = car(d2); assert.equal(await activate(C, code), null);
tamper = () => JSON.stringify(kept); assert.equal(await ask(C), null); assert.equal(C.state, 'ok'); tamper = null;
// turned back on: the car hears it by itself, and stays on at the next start
B.seen = [];
assert.equal(await ask(B), 'ok'); assert.equal(B.state, 'ok'); assert.equal(B.off, false); assert.deepEqual(B.seen, ['ok']); assert.equal(has(d1, 'licence_off.json'), false);
assert.equal(car(d1).state, 'ok');
// off and on again within one drive: nothing to see
await set('revoke', code); assert.equal(await ask(B), 'off'); await set('unrevoke', code); assert.equal(await ask(B), 'ok');
B.seen = []; B.applyOff(); assert.equal(B.state, 'ok'); assert.deepEqual(B.seen, []);
// off, then another code typed: on, and the first one's "off" doesn't count for it
await set('revoke', code); await ask(B); B.applyOff(); assert.equal(B.state, 'need');
const code2 = await issue(); assert.equal(await activate(B, code2), null); assert.equal(B.state, 'ok'); assert.equal(car(d1).state, 'ok');
fs.writeFileSync(path.join(d1, 'licence_off.json'), JSON.stringify(kept)); assert.equal(car(d1).state, 'ok');
// freed for another car and used there: the first car is told so, and nothing changes in it
await set('reset', code2); const d3 = dirNew(), D = car(d3, VIN2); assert.equal(await activate(D, code2), null);
assert.equal(await ask(B), 'moved'); assert.equal(B.state, 'ok'); assert.equal(await ask(D), 'ok');
// a code the server lost: nothing changes
kv.delete('code:' + code2); assert.equal(await ask(D), 'unknown'); assert.equal(D.state, 'ok');

// the answer can't be used as a licence, nor a licence as an answer; the server wants its own licence and a nonce
const licD = JSON.parse(fs.readFileSync(path.join(d3, 'licence.json'), 'utf8'));
let r = await post('/v1/check', Object.assign({ nonce: 'a'.repeat(24) }, licD)); const ans = await r.json();
assert.equal(verifyLicence(ans, PUBLIC_KEY, { app: 'animotion', vin: VIN2 }).ok, false);
assert.equal(verifyCheck(licD, PUBLIC_KEY, { app: 'animotion', code: code2, vin: VIN2 }), null);
assert.equal((await post('/v1/check', Object.assign({ nonce: 'a'.repeat(24) }, ans))).status, 403);
assert.equal((await post('/v1/check', licD)).status, 400);
assert.equal((await post('/v1/check', { nonce: 'a'.repeat(24), licence: licD.licence, sig: Buffer.from('30', 'hex').toString('base64') })).status, 403);

// ---------- refunds (AUTO_OFF) ----------
const money = (n) => ({ shopMoney: { amount: String(n) } });
const ord = (n, st, back, extra = {}) => Object.assign({ id: 'gid://shopify/Order/' + n, name: '#' + n, cancelledAt: null, displayFinancialStatus: st, totalPriceSet: money(39.99), totalRefundedSet: money(back) }, extra);
let nodes = [], asked = [], down = false;
globalThis.fetch = async (u, o) => {
    if (down) return new Response('busy', { status: 503 });
    if (String(u).includes('access_token')) return new Response(JSON.stringify({ access_token: 't', expires_in: 86399 }));
    const b = JSON.parse(o.body); if (b.query.includes('sortKey:UPDATED_AT')) { asked.push(b.variables.q); return new Response(JSON.stringify({ data: { orders: { nodes, pageInfo: { hasNextPage: false, endCursor: null } } } })); }
    return new Response(JSON.stringify({ data: { order: null, orders: { nodes: [], pageInfo: { hasNextPage: false } } } }));
};
const cron = async () => { const w = []; await worker.scheduled({}, env, { waitUntil: (p) => w.push(p) }); await Promise.all(w); };
const paid = async (id) => { const o = JSON.stringify({ id, name: '#' + id, email: 'a@b.c', line_items: [{ title: 'ANIMOTION' }] });
    await worker.fetch(new Request('https://w/shopify/orders-paid', { method: 'POST', body: o, headers: { 'x-shopify-hmac-sha256': crypto.createHmac('sha256', 'whsec').update(o).digest('base64') } }), env); return kv.get('order:' + id); };
const rec = (c) => JSON.parse(kv.get('code:' + c));
const k = {}; for (const n of [1, 2, 3, 4, 5, 6]) k[n] = await paid(n);
nodes = [ord(1, 'REFUNDED', 39.99), ord(2, 'PARTIALLY_REFUNDED', 10), ord(3, 'PAID', 0), ord(4, 'VOIDED', 0, { cancelledAt: 'x' }), ord(5, 'PAID', 0, { cancelledAt: 'x' }), ord(77, 'REFUNDED', 39.99)];
Object.assign(env, { SHOP_DOMAIN: 's.myshopify.com', SHOPIFY_CLIENT_ID: 'c', SHOPIFY_CLIENT_SECRET: 's' });
await cron(); assert.equal(rec(k[1]).revoked, false); assert.equal(asked.length, 0);      // not turned on: nothing happens
env.AUTO_OFF = '1';
await cron(); assert.equal(asked.length, 0); assert.equal(rec(k[1]).revoked, false);      // the first run only notes the time
down = true; const since = kv.get('refunds:since'); kv.delete('shop:token'); await cron(); assert.equal(kv.get('refunds:since'), since); down = false;   // Shopify down: the same time again
await cron(); assert.equal(asked.length, 1);
assert.deepEqual([1, 2, 3, 4, 5, 6].map((n) => rec(k[n]).revoked), [true, false, false, true, false, false]);
assert.deepEqual([rec(k[1]).offWhy, rec(k[4]).offWhy], ['refunded', 'cancelled']);
await set('unrevoke', k[1]); await cron(); assert.equal(rec(k[1]).revoked, false);        // turned back on by hand: it stays on
assert.equal(goneWhy(ord(9, 'PAID', 0, { cancelledAt: 'x', totalPriceSet: money(0) })), 'cancelled');        // a free order cancelled
// the whole way: a paid order on a car, refunded in Shopify, the car hears it and stops at switch-off
const E = car(dirNew(), VIN); assert.equal(await activate(E, k[6]), null);
nodes = [ord(6, 'REFUNDED', 39.99)]; await cron(); assert.equal(await ask(E), 'off'); assert.equal(E.state, 'ok'); E.applyOff(); assert.equal(E.state, 'need');
srv.close(); console.log('check and refunds: all good');
