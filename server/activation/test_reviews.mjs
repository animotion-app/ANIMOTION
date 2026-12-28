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
const good = { stars: 5, text: 'Test words, line one.\nLine\u202e two.', name: 'Test', car: 'Test car', free: false, agree: true };
const shown = async () => (await (await call('GET', '/v1/reviews')).json()).reviews;
const reviews = async () => (await (await call('GET', '/admin/reviews', undefined, ADM)).json()).reviews;
const kept = () => [...kv.keys()].filter((k) => k.startsWith('review:'));
const send = async (more) => {
    const before = kept();
    assert.equal((await call('POST', '/v1/review', Object.assign({}, good, more))).status, 200);
    return kept().find((k) => !before.includes(k)).slice(7);
};
const set = (id, state) => call('POST', '/admin/review', { id, state }, ADM);

// what can't be sent
for (const change of [{ stars: 0 }, { stars: 6 }, { stars: 4.5 }, { stars: null }, { text: 'ok' }, { name: ' ' }, { car: '' }, { agree: false }, { agree: 'yes' }]) {
    const r = await call('POST', '/v1/review', Object.assign({}, good, change));
    assert.equal(r.status, 400, JSON.stringify(change));
    assert.equal(r.headers.get('access-control-allow-origin'), '*');
    assert.ok((await r.json()).error);
}
let r = await worker.fetch(new Request('https://w.example/v1/review', { method: 'POST', body: 'nope' }), env);
assert.equal(r.status, 400);
assert.equal((await call('OPTIONS', '/v1/review')).status, 204);
assert.equal((await call('POST', '/v1/review', Object.assign({}, good, { website: 'http://spam.example' }))).status, 200);   // a robot is thanked, nothing kept
assert.deepEqual(kept(), []);

// anyone's review waits for the owner, then shows; an order or email sent along is not kept
const one = await send({ order: '1101', email: 'a@example.com' });
assert.match(one, /^\d{16}$/);
assert.deepEqual(await shown(), []);
const rec = JSON.parse(kv.get('review:' + one));
assert.equal(rec.state, 'waiting'); assert.equal(rec.text, 'Test words, line one. Line two.');
assert.ok(!JSON.stringify(rec).includes('@') && !JSON.stringify(rec).includes('1101'));
assert.equal((await call('GET', '/admin/reviews')).status, 401);
assert.equal((await call('POST', '/admin/review', { id: one, state: 'shown' })).status, 401);
assert.equal((await set(one, 'shown')).status, 200);
assert.deepEqual(Object.keys((await shown())[0]).sort(), ['at', 'car', 'name', 'stars', 'text']);

// a free copy says so; a poor one shows as any other; the ones from before, kept under their order, stay
const two = await send({ free: true, stars: 4 }), three = await send({ stars: 1 });
await set(two, 'shown'); await set(three, 'shown');
kv.set('review:501', JSON.stringify({ id: '501', orderName: '1101', stars: 5, text: 'Test words', name: 'Test', car: 'Test car', at: '2026-12-27T12:00:00.000Z', state: 'shown' }));
await reviews();
assert.deepEqual((await shown()).map((x) => [x.stars, x.free]).sort(), [[1, undefined], [4, true], [5, undefined], [5, undefined]]);
await set('501', 'deleted');

// where they found us: only from the list, for the owner, never on the website
const four = await send({ found: ['TikTok', 'A friend', '<b>x</b>', 7] });
assert.deepEqual((await reviews()).find((x) => x.id === four).found, ['TikTok', 'A friend']);
const five = await send({ found: 'TikTok' });
assert.deepEqual((await reviews()).find((x) => x.id === five).found, []);
await set(four, 'shown');
assert.ok(!JSON.stringify(await shown()).includes('TikTok'));
// the owner marks one as a free copy, and back, without changing whether it shows
const free = (id, v) => call('POST', '/admin/review', { id, free: v }, ADM);
const isFree = async () => (await shown()).filter((x) => x.free).length;
assert.equal(await isFree(), 1);
assert.equal((await free(four, true)).status, 200); assert.equal(await isFree(), 2);
assert.equal((await free(four, false)).status, 200); assert.equal(await isFree(), 1);
assert.equal((await free(four, 'yes')).status, 400);
assert.equal((await call('POST', '/admin/review', { id: four, free: true })).status, 401);
await set(four, 'deleted'); await set(five, 'deleted');

// bad states and ids, hide
assert.equal((await set(one, 'x')).status, 400);
assert.equal((await set('../x', 'shown')).status, 404);
await set(three, 'hidden');
assert.equal((await shown()).length, 2);
assert.equal((await reviews()).length, 3);

// deleting two in a row while KV still hands out the old list: the first doesn't come back
stale['reviews:shown'] = kv.get('reviews:shown');
await set(one, 'deleted'); await set(two, 'deleted');
delete stale['reviews:shown'];
assert.deepEqual(await shown(), []);
await set(three, 'deleted');
assert.deepEqual(kept(), []);
// one already stuck on the website (its record is gone) goes when the owner opens the list
kv.set('reviews:shown', JSON.stringify([{ id: '77', stars: 5, text: 'Test words', name: 'Test', car: 'Test car', at: '2026-12-27T12:00:00.000Z' }]));
assert.equal((await shown()).length, 1);
await call('GET', '/admin/reviews', undefined, ADM);
assert.deepEqual(await shown(), []);
assert.equal((await call('GET', '/v1/reviews')).headers.get('cache-control'), 'no-store');

// one caller can't hammer it
let last;
for (let i = 0; i < 6; i++) last = await worker.fetch(new Request('https://w.example/v1/review', { method: 'POST', body: '{}', headers: { 'cf-connecting-ip': '1.1.1.1' } }), env);
assert.equal(last.status, 429);
// the owner hears of a new one
const sent = []; globalThis.fetch = async (u, o) => { sent.push(JSON.parse(o.body)); return new Response('{}'); };
Object.assign(env, { ALERT_EMAIL: 'o@example.com', RESEND_API_KEY: 'k', MAIL_FROM: 'A <a@example.com>' });
await call('POST', '/v1/review', Object.assign({}, good, { text: 'Test <b>words</b> here', free: true, found: ['Reddit'] }));
assert.equal(sent.length, 1); assert.match(sent[0].html, /Found us on: Reddit/); assert.match(sent[0].html, /&lt;b&gt;/); assert.match(sent[0].html, /free copy/);
// a flood stops
for (let i = 0; i < 300; i++) kv.set('review:9' + i, '{}');
assert.equal((await call('POST', '/v1/review', good)).status, 503);
console.log('reviews: all checks passed');
