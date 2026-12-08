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
assert.equal((await r.json()).codes.length, 2);   // (lyrics checks below add their own)
// lyrics: a fresh code and car, the car's licence; Musixmatch stood in for by a stub fetch
r = await call('POST', '/admin/issue', JSON.stringify({ note: 'lyrics' }), { authorization: 'Bearer adm' });
const lcode = (await r.json()).code;
r = await call('POST', '/v1/activate', JSON.stringify({ code: lcode, vin: 'WBA5R1C50LFH55555', app: 'animotion' }));
const llic = await r.json();
const ask = (b) => call('POST', '/v1/lyrics', JSON.stringify(b));
r = await ask({ licence: llic.licence, sig: llic.sig, track: 'Song', artist: 'Artist', duration: 200 });
assert.equal(r.status, 503); assert.equal((await r.json()).error, 'off');               // no key: off
env.MUSIXMATCH_API_KEY = 'mxmkey';
let asked = null;
globalThis.fetch = async (u) => { asked = String(u); return new Response(JSON.stringify({ message: { header: { status_code: 200 }, body: { subtitle: {
    subtitle_body: '[00:01.00] one\n[00:03.50] two', lyrics_copyright: 'Lyrics powered by www.musixmatch.com', pixel_tracking_url: 'https://px.example/p', subtitle_length: 200 } } } })); };
r = await ask({ licence: llic.licence, sig: llic.sig, track: 'Song', artist: 'Artist', duration: 200 });
assert.equal(r.status, 200);
const ly = await r.json();
assert.equal(ly.lrc, '[00:01.00] one\n[00:03.50] two'); assert.equal(ly.pixel, 'https://px.example/p');
assert.ok(asked.includes('matcher.subtitle.get') && asked.includes('q_track=Song') && asked.includes('f_subtitle_length=200') && asked.includes('apikey=mxmkey'));
r = await ask({ licence: llic.licence, sig: lic.sig, track: 'Song' });                    // another car's signature
assert.equal(r.status, 403);
const forgedL = Buffer.from(JSON.stringify({ v: 1, app: 'animotion', code: lcode, vin: 'WBA5R1C50LFH55555' })).toString('base64');
r = await ask({ licence: forgedL, sig: llic.sig, track: 'Song' });                          // a made-up licence
assert.equal(r.status, 403);
await call('POST', '/admin/revoke', JSON.stringify({ code: lcode }), { authorization: 'Bearer adm' });
r = await ask({ licence: llic.licence, sig: llic.sig, track: 'Song' });                    // switched off
assert.equal(r.status, 403);
globalThis.fetch = async () => new Response(JSON.stringify({ message: { header: { status_code: 404 }, body: '' } }));
r = await call('POST', '/admin/issue', JSON.stringify({}), { authorization: 'Bearer adm' });
const c3 = (await r.json()).code;
r = await call('POST', '/v1/activate', JSON.stringify({ code: c3, vin: 'WBA5R1C50LFH66666', app: 'animotion' }));
const l3 = await r.json();
r = await ask({ licence: l3.licence, sig: l3.sig, track: 'Nothing', artist: 'Nobody' });
assert.equal(r.status, 404); assert.equal((await r.json()).error, 'none');
console.log('activation server: all checks passed');
