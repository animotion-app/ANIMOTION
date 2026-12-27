// node server/activation/test_reviews.mjs : buyers' reviews against an in-memory KV.
import assert from 'node:assert/strict';
import worker from './worker.js';

const kv = new Map(), stale = {};      // stale: an old copy KV still hands out for a key
const KV = {
    async get(k, type) { const v = k in stale ? stale[k] : kv.has(k) ? kv.get(k) : null; return v !== null && (type === 'json' || (type && type.type === 'json')) ? JSON.parse(v) : v; },
    async put(k, v) { kv.set(k, String(v)); },
    async delete(k) { kv.delete(k); },
    async list({ prefix }) { return { keys: [...kv.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }; },
};
const env = { LICENCES: KV, ADMIN_KEY: 'adm', APP_ID: 'animotion' }, ADM = { authorization: 'Bearer adm' };
let ip = 0;
const call = (method, path, body, headers = {}) => worker.fetch(new Request('https://w.example' + path, { method, body: body && JSON.stringify(body), headers: Object.assign({ 'cf-connecting-ip': '9.9.9.' + (ip++) }, headers) }), env);
const order = (id, name, email, more) => {
    const code = 'ANIM-TEST-' + name;
    kv.set('code:' + code, JSON.stringify(Object.assign({ code, order: id, orderName: name, email, vin: null, revoked: false }, more)));
    kv.set('order:' + id, code); kv.set('ordername:' + name, id);
};
order('501', '1101', 'a@example.com', { vin: 'WBA5R1C50LFH12345' });
order('502', '1102', 'b@example.com');                                                     // not in a car yet
order('503', '1103', 'c@example.com', { vin: 'WBA5R1C50LFH12346', revoked: true });         // refunded after using it
const good = { order: '#1101', email: ' A@Example.com ', stars: 5, text: 'Test words, line one.\nLine\u202e two.', name: 'Test', car: 'Test car', agree: true };
const shown = async () => (await (await call('GET', '/v1/reviews')).json()).reviews;

// who can't leave one
for (const [change, status] of [[{ email: 'b@example.com' }, 404], [{ order: '9999' }, 404], [{ email: '' }, 404], [{ order: '1102', email: 'b@example.com' }, 409],
    [{ stars: 0 }, 400], [{ stars: 6 }, 400], [{ stars: 4.5 }, 400], [{ stars: null }, 400], [{ text: 'ok' }, 400], [{ name: ' ' }, 400], [{ car: '' }, 400], [{ agree: false }, 400], [{ agree: 'yes' }, 400]]) {
    const r = await call('POST', '/v1/review', Object.assign({}, good, change));
    assert.equal(r.status, status, JSON.stringify(change));
    assert.equal(r.headers.get('access-control-allow-origin'), '*');
    assert.ok((await r.json()).error);
}
assert.equal([...kv.keys()].filter((k) => k.startsWith('review:')).length, 0);
let r = await worker.fetch(new Request('https://w.example/v1/review', { method: 'POST', body: 'nope' }), env);
assert.equal(r.status, 400);
assert.equal((await call('OPTIONS', '/v1/review')).status, 204);

// a buyer's review waits, then shows, without the order or the email
assert.equal((await call('POST', '/v1/review', good)).status, 200);
assert.deepEqual(await shown(), []);
const kept = JSON.parse(kv.get('review:501'));
assert.equal(kept.state, 'waiting'); assert.equal(kept.text, 'Test words, line one. Line two.');
assert.ok(!JSON.stringify(kept).includes('@'), 'the email is not kept');
assert.equal((await call('GET', '/admin/reviews')).status, 401);
assert.equal((await call('POST', '/admin/review', { id: '501', state: 'shown' })).status, 401);
assert.equal((await call('POST', '/admin/review', { id: '501', state: 'shown' }, ADM)).status, 200);
let list = await shown();
assert.deepEqual(Object.keys(list[0]).sort(), ['at', 'car', 'name', 'stars', 'text']);
assert.equal(list.length, 1); assert.equal(list[0].stars, 5);

// a refunded buyer can, a poor one shows as any other
assert.equal((await call('POST', '/v1/review', Object.assign({}, good, { order: '1103', email: 'c@example.com', stars: 1 }))).status, 200);
await call('POST', '/admin/review', { id: '503', state: 'shown' }, ADM);
assert.deepEqual((await shown()).map((x) => x.stars).sort(), [1, 5]);

// sent again: replaces theirs and waits; hide, bad states, delete
assert.equal((await call('POST', '/v1/review', Object.assign({}, good, { stars: 4 }))).status, 200);
assert.deepEqual((await shown()).map((x) => x.stars), [1]);
r = await (await call('GET', '/admin/reviews', undefined, ADM)).json();
assert.deepEqual(r.reviews.map((x) => [x.id, x.state, x.stars]), [['501', 'waiting', 4], ['503', 'shown', 1]]);
assert.equal((await call('POST', '/admin/review', { id: '501', state: 'x' }, ADM)).status, 400);
assert.equal((await call('POST', '/admin/review', { id: '../x', state: 'shown' }, ADM)).status, 404);
await call('POST', '/admin/review', { id: '503', state: 'hidden' }, ADM);
assert.deepEqual(await shown(), []);
await call('POST', '/admin/review', { id: '503', state: 'deleted' }, ADM);
assert.equal(kv.has('review:503'), false);

// deleting two in a row while KV still hands out the old list: the first doesn't come back
await call('POST', '/admin/review', { id: '501', state: 'shown' }, ADM);
assert.equal((await call('POST', '/v1/review', Object.assign({}, good, { order: '1103', email: 'c@example.com', stars: 2 }))).status, 200);
await call('POST', '/admin/review', { id: '503', state: 'shown' }, ADM);
assert.equal((await shown()).length, 2);
stale['reviews:shown'] = kv.get('reviews:shown');
await call('POST', '/admin/review', { id: '501', state: 'deleted' }, ADM);
await call('POST', '/admin/review', { id: '503', state: 'deleted' }, ADM);
delete stale['reviews:shown'];
assert.deepEqual(await shown(), []);
// one already stuck on the website (its record is gone) goes when the owner opens the list
kv.set('reviews:shown', JSON.stringify([{ id: '77', stars: 5, text: 'Test words', name: 'Test', car: 'Test car', at: '2026-12-27T12:00:00.000Z' }]));
assert.equal((await shown()).length, 1);
await call('GET', '/admin/reviews', undefined, ADM);
assert.deepEqual(await shown(), []);
assert.equal((await call('GET', '/v1/reviews')).headers.get('cache-control'), 'no-store');

// one caller can't hammer it
let last;
for (let i = 0; i < 11; i++) last = await worker.fetch(new Request('https://w.example/v1/review', { method: 'POST', body: '{}', headers: { 'cf-connecting-ip': '1.1.1.1' } }), env);
assert.equal(last.status, 429);
// the owner hears of a new one
const sent = []; globalThis.fetch = async (u, o) => { sent.push(JSON.parse(o.body)); return new Response('{}'); };
Object.assign(env, { ALERT_EMAIL: 'o@example.com', RESEND_API_KEY: 'k', MAIL_FROM: 'A <a@example.com>' });
await call('POST', '/v1/review', Object.assign({}, good, { text: 'Test <b>words</b> here' }));
assert.equal(sent.length, 1); assert.match(sent[0].html, /&lt;b&gt;/); assert.ok(!sent[0].html.includes('a@example.com'));
console.log('reviews: all checks passed');
