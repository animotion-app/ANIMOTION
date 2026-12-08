// node server/activation/test.mjs : the Worker against an in-memory KV, and its licences checked the way the car checks them.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import crypto from 'node:crypto';
import worker, { cleanCode, newCode } from './worker.js';

const require = createRequire(import.meta.url);
const kv = new Map();
const KV = {
    async get(k, type) { const v = kv.has(k) ? kv.get(k) : null; return v !== null && type === 'json' ? JSON.parse(v) : v; },
    async put(k, v) { kv.set(k, String(v)); },
    async list({ prefix }) { return { keys: [...kv.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }; },
};
const env = { LICENCES: KV, ADMIN_KEY: 'adm', SHOPIFY_WEBHOOK_SECRET: 'whsec', APP_ID: 'animotion', SHOP_URL: 'https://shop.example/animotion' };
const call = (method, path, body, headers = {}) => worker.fetch(new Request('https://w.example' + path, { method, body, headers: Object.assign({ 'cf-connecting-ip': '1.2.3.4' }, headers) }), env);
const VIN = 'WBA5R1C50LFH12345', VIN2 = 'WBA5R1C50LFH99999';

// codes
for (let i = 0; i < 200; i++) assert.match(newCode(), /^ANIM-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
assert.equal(cleanCode(' anim 7k3f q9xz '), 'ANIM-7K3F-Q9XZ');
assert.equal(cleanCode('7K3FQ9XZ'), 'ANIM-7K3F-Q9XZ');
assert.equal(cleanCode('ANIM-0K3F-Q9XZ'), null);

// admin issue
let r = await call('POST', '/admin/issue', '{}');
assert.equal(r.status, 401);
r = await call('POST', '/admin/issue', JSON.stringify({ note: 'owner car' }), { authorization: 'Bearer adm' });
const { code } = await r.json();

// activate: bad VIN, ok, same car again, other car refused
r = await call('POST', '/v1/activate', JSON.stringify({ code, vin: 'short', app: 'animotion' }));
assert.equal(r.status, 400);
r = await call('POST', '/v1/activate', JSON.stringify({ code: code.toLowerCase().replace(/-/g, ' '), vin: VIN, app: 'animotion' }));
assert.equal(r.status, 200);
const lic = await r.json();
r = await call('POST', '/v1/activate', JSON.stringify({ code, vin: VIN, app: 'animotion' }));
assert.equal(r.status, 200);
r = await call('POST', '/v1/activate', JSON.stringify({ code, vin: VIN2, app: 'animotion' }));
assert.equal(r.status, 409);

// the car's check (shared/licence.js, Node 8 API)
const pemKey = await (await call('GET', '/v1/public-key')).text();
const { verifyLicence } = require('../../shared/licence.js');
const ok = verifyLicence(lic, pemKey, { app: 'animotion', vin: VIN });
assert.equal(ok.ok, true, ok.why);
assert.equal(verifyLicence(lic, pemKey, { app: 'animotion', vin: VIN2 }).ok, false);
const forged = Object.assign({}, lic, { licence: Buffer.from(JSON.stringify({ v: 1, app: 'animotion', code, vin: VIN2, issued: 'x' })).toString('base64') });
assert.equal(verifyLicence(forged, pemKey, { app: 'animotion', vin: VIN2 }).ok, false);
const other = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey.export({ type: 'spki', format: 'pem' });
assert.equal(verifyLicence(lic, other, { app: 'animotion', vin: VIN }).ok, false);

// revoke and reset
r = await call('POST', '/admin/reset', JSON.stringify({ code }), { authorization: 'Bearer adm' });
assert.equal(r.status, 200);
r = await call('POST', '/v1/activate', JSON.stringify({ code, vin: VIN2, app: 'animotion' }));
assert.equal(r.status, 200);
await call('POST', '/admin/revoke', JSON.stringify({ code }), { authorization: 'Bearer adm' });
r = await call('POST', '/v1/activate', JSON.stringify({ code, vin: VIN2, app: 'animotion' }));
assert.equal(r.status, 403);

// Shopify webhook: bad HMAC refused, good one makes one code, a retry makes none
const order = JSON.stringify({ id: 555, name: '#1001', email: 'Buyer@Example.com', line_items: [{ title: 'ANIMOTION', sku: 'ANIM' }] });
const sig = crypto.createHmac('sha256', 'whsec').update(order).digest('base64');
r = await call('POST', '/shopify/orders-paid', order, { 'x-shopify-hmac-sha256': 'nope' });
assert.equal(r.status, 401);
r = await call('POST', '/shopify/orders-paid', order, { 'x-shopify-hmac-sha256': sig });
assert.equal(r.status, 200);
const before = [...kv.keys()].filter((k) => k.startsWith('code:')).length;
await call('POST', '/shopify/orders-paid', order, { 'x-shopify-hmac-sha256': sig });
assert.equal([...kv.keys()].filter((k) => k.startsWith('code:')).length, before);

// lookup page: right email shows the code, wrong one doesn't
const form = (o, e) => { const f = new FormData(); f.set('order', o); f.set('email', e); return f; };
r = await call('POST', '/lookup', form('#1001', 'buyer@example.com'));
const html = await r.text();
const shopCode = kv.get('order:555');
assert.ok(html.includes(shopCode));
r = await call('POST', '/lookup', form('1001', 'someone@else.com'));
assert.ok(!(await r.text()).includes(shopCode));

// list
r = await call('GET', '/admin/list', undefined, { authorization: 'Bearer adm' });
assert.equal((await r.json()).codes.length, 2);
console.log('activation server: all checks passed');
