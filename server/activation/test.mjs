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
    async delete(k) { kv.delete(k); },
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
// the car's model code (VIN letters 4 to 7) is kept; an app version only when the app sends a sane one
assert.equal(JSON.parse(kv.get('code:' + code)).model, '5R1C');
assert.equal(JSON.parse(kv.get('code:' + code)).appVersion, undefined);
r = await call('POST', '/v1/activate', JSON.stringify({ code, vin: VIN, app: 'animotion', ver: '<b>x</b>' }));
assert.equal(r.status, 200);
assert.equal(JSON.parse(kv.get('code:' + code)).appVersion, undefined);
r = await call('POST', '/v1/activate', JSON.stringify({ code, vin: VIN, app: 'animotion', ver: '1.9.68' }));
assert.equal(JSON.parse(kv.get('code:' + code)).appVersion, '1.9.68');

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

// ---------- fulfilling Shopify orders on first activation (Shopify stood in for by a stub fetch) ----------
const shop = { orders: {}, tokens: 0, fulfils: [], down: false, revokeToken: false, calls: 0 };
const fo = (n, status = 'OPEN') => ({ id: 'gid://shopify/FulfillmentOrder/' + n, status, supportedActions: status === 'OPEN' ? [{ action: 'CREATE_FULFILLMENT' }] : [] });
const addOrder = (n, extra = {}) => { shop.orders['gid://shopify/Order/' + n] = Object.assign({ id: 'gid://shopify/Order/' + n, name: '#' + n, cancelledAt: null, displayFulfillmentStatus: 'UNFULFILLED', fulfillmentOrders: { nodes: [fo(n)] } }, extra); };
globalThis.fetch = async (u, opt = {}) => {
    u = String(u); shop.calls++;
    if (shop.down) return new Response('busy', { status: 503 });
    if (u === 'https://test-shop.myshopify.com/admin/oauth/access_token') {
        const b = new URLSearchParams(opt.body);
        assert.equal(b.get('grant_type'), 'client_credentials'); assert.equal(b.get('client_id'), 'cid'); assert.equal(b.get('client_secret'), 'csec');
        shop.tokens++; return new Response(JSON.stringify({ access_token: 'tok' + shop.tokens, scope: 'read_orders,write_merchant_managed_fulfillment_orders', expires_in: 86399 }));
    }
    assert.ok(u.startsWith('https://test-shop.myshopify.com/admin/api/2026-10/graphql.json'), u);
    if (shop.revokeToken) { shop.revokeToken = false; return new Response('{"errors":"bad token"}', { status: 401 }); }
    assert.equal(opt.headers['x-shopify-access-token'], 'tok' + shop.tokens);
    const { query, variables } = JSON.parse(opt.body);
    if (query.includes('fulfillmentCreate')) {
        const f = variables.f, foId = f.lineItemsByFulfillmentOrder[0].fulfillmentOrderId;
        shop.fulfils.push({ foId, notify: f.notifyCustomer });
        const o = Object.values(shop.orders).find((x) => x.fulfillmentOrders.nodes.some((n) => n.id === foId));
        const node = o.fulfillmentOrders.nodes.find((n) => n.id === foId);
        node.status = 'CLOSED'; node.supportedActions = [];
        if (o.fulfillmentOrders.nodes.every((n) => n.status === 'CLOSED')) o.displayFulfillmentStatus = 'FULFILLED';
        return new Response(JSON.stringify({ data: { fulfillmentCreate: { fulfillment: { id: 'f', status: 'SUCCESS' }, userErrors: [] } } }));
    }
    return new Response(JSON.stringify({ data: { order: shop.orders[variables.id] || null } }));
};
const waits = [];
const ctx = { waitUntil: (p) => waits.push(p) };
const settle = async () => { while (waits.length) await waits.shift(); };
const callC = (method, path, body, headers = {}) => worker.fetch(new Request('https://w.example' + path, { method, body, headers: Object.assign({ 'cf-connecting-ip': '9.9.9.' + (shop.calls % 200) }, headers) }), env, ctx);
const ADM = { authorization: 'Bearer adm' };
const paid = async (id, name, email = 'buyer2@example.com') => {
    const o = JSON.stringify({ id, name: '#' + name, email, line_items: [{ title: 'ANIMOTION Complete MGU App Pack' }] });
    const r = await callC('POST', '/shopify/orders-paid', o, { 'x-shopify-hmac-sha256': crypto.createHmac('sha256', 'whsec').update(o).digest('base64') });
    assert.equal(r.status, 200);
    return kv.get('order:' + id);
};
const recOf = (c) => JSON.parse(kv.get('code:' + c));
const act = (c, vin) => callC('POST', '/v1/activate', JSON.stringify({ code: c, vin, app: 'animotion' }));

// not set up: activation works, nothing is asked of Shopify
addOrder(7001);
const k1 = await paid(7001, 1101);
let n0 = shop.calls;
assert.equal((await act(k1, 'WBA5R1C50LFH70011')).status, 200); await settle();
assert.equal(shop.calls, n0); assert.equal(recOf(k1).fulfil, undefined);

Object.assign(env, { SHOP_DOMAIN: 'test-shop.myshopify.com', SHOPIFY_CLIENT_ID: 'cid', SHOPIFY_CLIENT_SECRET: 'csec' });

// first activation fulfils its own order, once, without emailing the customer
addOrder(7002);
const k2 = await paid(7002, 1102);
r = await act(k2, 'WBA5R1C50LFH70022');
assert.equal(r.status, 200); assert.ok((await r.json()).licence);
await settle();
assert.deepEqual(shop.fulfils, [{ foId: 'gid://shopify/FulfillmentOrder/7002', notify: false }]);
assert.equal(recOf(k2).fulfil, 'done'); assert.ok(recOf(k2).fulfilled); assert.equal(kv.has('fulfil:' + k2), false);
assert.equal(shop.tokens, 1);
// a reinstall on the same car, and a move to a new car after a reset: no second fulfilment
assert.equal((await act(k2, 'WBA5R1C50LFH70022')).status, 200); await settle();
await callC('POST', '/admin/reset', JSON.stringify({ code: k2 }), ADM);
assert.equal((await act(k2, 'WBA5R1C50LFH70023')).status, 200); await settle();
assert.equal(shop.fulfils.length, 1);

// the same customer's second order: its own code fulfils its own order only
addOrder(7003);
const k3 = await paid(7003, 1103);
assert.equal((await act(k3, 'WBA5R1C50LFH70033')).status, 200); await settle();
assert.deepEqual(shop.fulfils.map((f) => f.foId), ['gid://shopify/FulfillmentOrder/7002', 'gid://shopify/FulfillmentOrder/7003']);
assert.equal(shop.tokens, 1);                                          // the kept token was used again

// an admin code has no order: nothing asked of Shopify
r = await callC('POST', '/admin/issue', JSON.stringify({ note: 'test car', email: 'buyer2@example.com' }), ADM);
const ka = (await r.json()).code;
n0 = shop.calls;
assert.equal((await act(ka, 'WBA5R1C50LFH70044')).status, 200); await settle();
assert.equal(shop.calls, n0);

// Shopify down: the car still activates, the order waits, the cron fulfils it later
addOrder(7005);
const k5 = await paid(7005, 1105);
shop.down = true;
r = await act(k5, 'WBA5R1C50LFH70055');
assert.equal(r.status, 200); assert.ok((await r.json()).licence);
await settle();
assert.equal(recOf(k5).fulfil, 'pending'); assert.equal(recOf(k5).fulfilTries, 1); assert.ok(recOf(k5).fulfilError);
assert.equal(kv.get('fulfil:' + k5), '7005');
r = await callC('GET', '/admin/list', undefined, ADM);
assert.equal((await r.json()).codes.find((c) => c.code === k5).fulfil, 'pending');
await worker.scheduled({}, env, ctx); await settle();                // still down
assert.equal(recOf(k5).fulfilTries, 2);
shop.down = false;
shop.revokeToken = true;                                               // and the kept token was withdrawn meanwhile
await worker.scheduled({}, env, ctx); await settle();
assert.equal(recOf(k5).fulfil, 'done'); assert.equal(kv.has('fulfil:' + k5), false);
assert.equal(shop.fulfils.at(-1).foId, 'gid://shopify/FulfillmentOrder/7005');
assert.equal(shop.tokens, 2);

// an order fulfilled by hand already, and a cancelled one: noted, nothing fulfilled
addOrder(7006, { displayFulfillmentStatus: 'FULFILLED', fulfillmentOrders: { nodes: [fo(7006, 'CLOSED')] } });
addOrder(7007, { cancelledAt: '2026-12-13T10:00:00Z' });
const k6 = await paid(7006, 1106), k7 = await paid(7007, 1107);
const nf = shop.fulfils.length;
await act(k6, 'WBA5R1C50LFH70066'); await act(k7, 'WBA5R1C50LFH70077'); await settle();
assert.equal(recOf(k6).fulfil, 'already'); assert.equal(recOf(k7).fulfil, 'cancelled'); assert.equal(shop.fulfils.length, nf);

// an order with two parts (two fulfillment orders): both fulfilled
addOrder(7008, { fulfillmentOrders: { nodes: [fo(70081), fo(70082)] } });
const k8 = await paid(7008, 1108);
await act(k8, 'WBA5R1C50LFH70088'); await settle();
assert.equal(shop.orders['gid://shopify/Order/7008'].displayFulfillmentStatus, 'FULFILLED'); assert.equal(recOf(k8).fulfil, 'done');

// catch-up: codes activated before this existed (k1 above), one switched off, one not on a car
addOrder(7009); addOrder(7010);
const k9 = await paid(7009, 1109), k10 = await paid(7010, 1110);
await act(k9, 'WBA5R1C50LFH70099'); await settle();                   // (fulfilled here already; make it look old)
await callC('POST', '/admin/revoke', JSON.stringify({ code: k10 }), ADM);
const before7001 = shop.fulfils.length;
r = await callC('POST', '/admin/fulfil-activated', '{}', ADM);
const cu = await r.json();
assert.equal(cu.fulfilled, 1); assert.equal(cu.pending, 0);
assert.equal(shop.fulfils.length, before7001 + 1); assert.equal(shop.fulfils.at(-1).foId, 'gid://shopify/FulfillmentOrder/7001');
assert.equal(shop.orders['gid://shopify/Order/7010'].displayFulfillmentStatus, 'UNFULFILLED');
r = await callC('POST', '/admin/fulfil-activated', '{}', ADM);
assert.equal((await r.json()).fulfilled, 0);                           // a second run does nothing
// the one-code button
r = await callC('POST', '/admin/fulfil', JSON.stringify({ code: k10 }), ADM);
assert.equal(r.status, 400);                                           // not on a car
assert.equal((await callC('POST', '/admin/fulfil-activated', '{}', {})).status, 401);
// FULFIL_NOTIFY = "1" lets Shopify email the customer
env.FULFIL_NOTIFY = '1'; addOrder(7011);
const k11 = await paid(7011, 1111);
await act(k11, 'WBA5R1C50LFH70111'); await settle();
assert.equal(shop.fulfils.at(-1).notify, true);
// an order given by hand is ignored on the live server, kept on the test copy
r = await callC('POST', '/admin/issue', JSON.stringify({ order: '7012' }), ADM);
assert.equal(recOf((await r.json()).code).order, undefined);
env.TEST_SERVER = '1'; addOrder(7012);
r = await callC('POST', '/admin/issue', JSON.stringify({ order: '7012', orderName: '1112' }), ADM);
const k12 = (await r.json()).code;
await act(k12, 'WBA5R1C50LFH70122'); await settle();
assert.equal(recOf(k12).fulfil, 'done');
addOrder(7013);
globalThis.fetch = ((f) => async (u, o) => { if (o && o.body && String(o.body).includes('orders(first:1')) { const q = JSON.parse(o.body).variables.q; return new Response(JSON.stringify({ data: { orders: { nodes: q === 'name:#1113' ? [{ id: 'gid://shopify/Order/7013', name: '#1113' }] : [] } } })); } return f(u, o); })(globalThis.fetch);
r = await callC('POST', '/admin/issue', JSON.stringify({ orderName: '#1113' }), ADM);
const k13 = (await r.json()).code;
assert.equal(recOf(k13).order, '7013');
r = await callC('POST', '/admin/issue', JSON.stringify({ orderName: '9999' }), ADM);
assert.equal(r.status, 404);
// a Shopify failure on the admin page comes back as JSON with the reason, not Cloudflare's error page
const keep = globalThis.fetch;
globalThis.fetch = async (u) => String(u).includes('access_token') ? new Response(JSON.stringify({ error: 'shop_not_permitted' }), { status: 400 }) : keep(u);
await kv.delete('shop:token');
r = await callC('POST', '/admin/issue', JSON.stringify({ orderName: '1113' }), ADM);
assert.equal(r.status, 500); assert.match((await r.json()).error, /shop_not_permitted/);
globalThis.fetch = keep;
const testHtml = await (await callC('GET', '/admin')).text();
assert.ok(testHtml.includes('TEST SERVER')); new Function(testHtml.split('<script>')[1].split('</script>')[0]);
delete env.TEST_SERVER;
// the admin page's script still parses
const adminHtml = await (await callC('GET', '/admin')).text();
new Function(adminHtml.split('<script>')[1].split('</script>')[0]);
assert.ok(adminHtml.includes('Orders vs codes'));

// ---------- the report: Shopify orders against codes and cars (read only) ----------
for (const k of [...kv.keys()]) if (/^(code|order|ordername|fulfil|report):/.test(k)) kv.delete(k);
const rep = [];
const node = (n, amount, extra = {}) => Object.assign({ id: 'gid://shopify/Order/' + n, name: '#' + n, createdAt: new Date().toISOString(), test: false,
    cancelledAt: null, displayFinancialStatus: 'PAID', totalPriceSet: { shopMoney: { amount, currencyCode: 'GBP' } },
    totalRefundedSet: { shopMoney: { amount: '0.0' } }, lineItems: { nodes: [{ title: 'ANIMOTION Complete MGU App Pack', sku: null }] } }, extra);
const sent = [];
globalThis.fetch = ((f) => async (u, o) => {
    if (String(u).includes('api.resend.com')) { sent.push(JSON.parse(o.body)); return new Response('{}'); }
    if (o && o.body && String(o.body).includes('orders(first:$first')) return new Response(JSON.stringify({ data: { orders: { nodes: rep, pageInfo: { hasNextPage: false, endCursor: null } } } }));
    return f(u, o);
})(globalThis.fetch);
const put = (rec) => kv.set('code:' + rec.code, JSON.stringify(Object.assign({ created: new Date().toISOString(), vin: null, activated: null, revoked: false }, rec)));
rep.push(node(8001, '39.99'), node(8002, '39.99'), node(8003, '39.99', { displayFinancialStatus: 'REFUNDED', totalRefundedSet: { shopMoney: { amount: '39.99' } } }),
    node(8004, '0.0'), node(8005, '39.99'), node(8006, '39.99', { test: true }),
    node(8007, '19.99', { lineItems: { nodes: [{ title: 'T-shirt', sku: 'TEE' }] } }), node(8008, '39.99', { cancelledAt: new Date().toISOString(), displayFinancialStatus: 'VOIDED' }));
put({ code: 'ANIM-AAAA-AAAB', order: '8001', orderName: '8001', vin: 'WBA5R1C50LFH80011', fulfilled: '2026-12-14T00:00:00Z', fulfil: 'done' });
put({ code: 'ANIM-AAAA-AAAC', order: '8003', orderName: '8003', vin: 'WBA5R1C50LFH80033', fulfilled: '2026-12-14T00:00:00Z' });
put({ code: 'ANIM-AAAA-AAAD', order: '8004', orderName: '8004' });
put({ code: 'ANIM-AAAA-AAAE', order: '8005', orderName: '8005', vin: 'WBA5R1C50LFH80055', fulfil: 'pending', fulfilError: 'Shopify 503' });
put({ code: 'ANIM-AAAA-AAAF', order: '8099', orderName: '8099' });
put({ code: 'ANIM-AAAA-AAAG', note: 'my X3', vin: 'WBA5R1C50LFH80077', model: '5R1C', appVersion: '1.9.68' });
put({ code: 'ANIM-AAAA-AAAJ', vin: 'WBA7U2C00LGM80088', model: '7U2C', revoked: true });   // switched off: not counted
put({ code: 'ANIM-AAAA-AAAH', order: '8008', orderName: '8008', revoked: true });
env.PRODUCT_MATCH = 'ANIMOTION'; env.VAT_RATE = '20';
assert.equal((await callC('GET', '/admin/report?days=30')).status, 401);
r = await callC('GET', '/admin/report?days=30', undefined, ADM);
assert.equal(r.status, 200);
const rp = await r.json();
assert.deepEqual([rp.orders, rp.paidOrders, rp.freeOrders, rp.cancelledOrders], [6, 4, 1, 1]);     // test order and the T-shirt left out
assert.deepEqual([rp.gross, rp.refunded, rp.net, rp.netExVat], [15996, 3999, 11997, 9998]);
assert.deepEqual([rp.codes, rp.shopCodes, rp.adminCodes, rp.activated, rp.revoked, rp.fulfilled], [8, 6, 2, 5, 2, 2]);
assert.equal(rp.activationRate, 50);                                   // 3 of the 6 order codes are on a car
const kinds = rp.issues.map((i) => i.kind + ' ' + i.order).sort();
assert.deepEqual(kinds, ['no-code #8002', 'not-fulfilled #8005', 'refunded-active #8003', 'unknown-order #8099']);
assert.deepEqual(rp.models, { '5R1C': 4 });                           // older codes get it from their VIN
assert.deepEqual(rp.appVersions, { '1.9.68': 1 });
assert.match(rp.text, /Cars by BMW model code \(VIN letters 4 to 7\): 5R1C x4/);
assert.match(rp.text, /App versions at activation: 1\.9\.68 x1/);
assert.ok(!JSON.stringify(rp).includes('WBA5R1C5'), 'no VINs in the report');
assert.ok(!JSON.stringify(rp).toLowerCase().includes('@'), 'no emails in the report');
assert.match(rp.text, /Taken: £159\.96, refunded £39\.99, net £119\.97 \(£99\.98 ex VAT\)/);
assert.equal(rp.issues.find((i) => i.kind === 'not-fulfilled').why.includes('Shopify 503'), true);
// read only: no code changed
assert.equal(JSON.parse(kv.get('code:ANIM-AAAA-AAAC')).revoked, false);
// the daily report: once a day, an email only when something doesn't match and an address is set
Object.assign(env, { REPORT_HOUR: '0', ALERT_EMAIL: 'owner@example.com', RESEND_API_KEY: 're', MAIL_FROM: 'ANIMOTION <a@example.com>' });
await worker.scheduled({}, env, ctx); await settle();
assert.equal(sent.length, 1); assert.match(sent[0].subject, /4 order\(s\) to look at/); assert.deepEqual(sent[0].to, ['owner@example.com']);
assert.ok(kv.get('report:latest'));
await worker.scheduled({}, env, ctx); await settle();
assert.equal(sent.length, 1);                                          // not again the same day
kv.delete('report:day');                                               // a clean shop: every order has its code
rep.length = 0; rep.push(node(8001, '39.99'), node(8004, '0.0'), node(8008, '39.99', { cancelledAt: new Date().toISOString(), displayFinancialStatus: 'VOIDED' }));
for (const c of ['ANIM-AAAA-AAAC', 'ANIM-AAAA-AAAE', 'ANIM-AAAA-AAAF']) kv.delete('code:' + c);
await worker.scheduled({}, env, ctx); await settle();
assert.equal(sent.length, 1);                                          // everything matches: no email
assert.equal(JSON.parse(kv.get('report:latest')).issues.length, 0);
// Shopify not set up: the report still counts the codes
const shopKeep = env.SHOP_DOMAIN; delete env.SHOP_DOMAIN;
r = await callC('GET', '/admin/report', undefined, ADM);
const rp2 = await r.json();
assert.equal(rp2.shopify, false); assert.match(rp2.text, /codes only/); assert.equal(rp2.days, 30);
env.SHOP_DOMAIN = shopKeep;
console.log('activation server: all checks passed (fulfilment and report included)');
