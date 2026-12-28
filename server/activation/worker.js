/**
 * ANIMOTION activation server (a Cloudflare Worker, KV storage). See server/activation/README.md.
 *
 * Codes: ANIM-XXXX-XXXX (32 letters and digits, no 0/O/1/I). One code, one car: the first activation ties it to the car's
 * VIN; the same car can activate again (a reinstall), another car is refused. The answer is a licence the car keeps:
 *   licence = base64(JSON { v: 1, app, code, vin, issued })   sig = base64(DER ECDSA P-256 SHA-256 over the licence bytes)
 * The app checks it with the public key built into it (shared/licence_config.js), so after activating it works offline.
 * The private key is made by this Worker the first time it is needed and kept in KV: it never leaves Cloudflare.
 *
 * Routes
 *   GET  /                      "Find your code": order number + email -> the code (for the order confirmation link)
 *   POST /lookup                the form above
 *   POST /v1/activate           { code, vin, app, ver? } -> { licence, sig } | { error }
 *   POST /v1/check              { licence, sig, nonce } -> { licence, sig }: a signed { v: 2, kind: 'check', app, code, vin,
 *                               state, nonce, at }: is this car's code still on? state 'ok' | 'off' (switched off) | 'moved' (on
 *                               another car now) | 'unknown'. Writes nothing. The app asks about once a day (shared/licence.js).
 *   GET  /v1/public-key         the public key (PEM), to build into the app
 *   POST /shopify/orders-paid   Shopify webhook (HMAC checked with SHOPIFY_WEBHOOK_SECRET): one code per order
 *   POST /admin/issue           Bearer ADMIN_KEY; { email?, note? } -> { code }
 *   POST /admin/revoke          Bearer ADMIN_KEY; { code }
 *   POST /admin/reset           Bearer ADMIN_KEY; { code }: frees it from its car (the customer changed car)
 *   GET  /admin/list            Bearer ADMIN_KEY; every code
 *   POST /admin/fulfil          Bearer ADMIN_KEY; { code }: fulfil that code's Shopify order now (it must be on a car)
 *   POST /admin/fulfil-activated  Bearer ADMIN_KEY: fulfil every order whose code is on a car and isn't fulfilled yet
 *   GET  /admin/report?days=30  Bearer ADMIN_KEY: Shopify orders and refunds against codes and cars, and what doesn't
 *                               match (read only). The cron keeps one a day in report:latest and emails ALERT_EMAIL
 *                               (with RESEND_API_KEY + MAIL_FROM) when something doesn't match. VAT_RATE (e.g. "20")
 *                               adds a net-of-VAT figure; REPORT_HOUR (UTC, default 7) sets when the daily one runs.
 *   POST /v1/review             { stars, text, name, car, found, agree: true } from the website's /review page: open to anyone, kept
 *                               as "waiting" until the owner shows it. found: where they found us (FOUND), for the owner only.
 *   GET  /v1/reviews            the reviews the owner has let through: { reviews: [{ stars, text, name, car, at, free? }] }
 *   GET  /admin/reviews         Bearer ADMIN_KEY; every review with its order number and state
 *   POST /admin/review          Bearer ADMIN_KEY; { id, state: 'shown' | 'hidden' | 'waiting' | 'deleted' }
 *   POST /v1/lyrics             { licence, sig, track, artist, duration } -> { lrc, copyright, pixel, script, length, source }
 *                               | { error: 'off' | 'none' | ... }: timed lyrics from Musixmatch for an activated car (the
 *                               licence is checked here: signature, app, code not switched off). The API key stays here.
 *
 * Settings (wrangler.toml [vars] or the dashboard): APP_ID, SHOP_URL, SHOP_NAME, GUIDE_URL, PRODUCT_MATCH (optional: only orders
 * with a line whose title or SKU contains it get a code). Secrets: ADMIN_KEY, SHOPIFY_WEBHOOK_SECRET, and optionally
 * RESEND_API_KEY + MAIL_FROM to email the code, and MUSIXMATCH_API_KEY (a Musixmatch plan with subtitles, i.e. timed
 * lyrics) for /v1/lyrics; without it /v1/lyrics answers { error: 'off' } and the cars use LRCLIB alone.
 *
 * Fulfilling orders: when a code from a Shopify order is first tied to a car, that order is marked fulfilled in Shopify
 * (the code knows its own order, so no matching on emails). Needs SHOP_DOMAIN (the store's xxx.myshopify.com) and
 * SHOPIFY_CLIENT_ID + SHOPIFY_CLIENT_SECRET (secret) of a Dev Dashboard app installed on the store with the
 * read_orders, write_merchant_managed_fulfillment_orders scopes. FULFIL_NOTIFY = "1" makes Shopify email the customer
 * its "fulfilled" email (off by default: they already have the code). Without the settings nothing is fulfilled.
 * Refunds: with AUTO_OFF = "1" the hourly cron switches off the code of an order that was refunded in full (or cancelled
 * with nothing kept) since it last looked, once per order: a code turned back on by hand stays on. A part refund changes
 * nothing. Shopify's read_orders covers the last 60 days: an older order's code is switched off on the admin page.
 * Activation never waits for Shopify: the order is fulfilled after the answer, and one that fails is tried again by
 * the hourly cron (wrangler.toml [triggers]) and shown as "to fulfil" in the admin list.
 */

const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const VIN_RE = /^[A-HJ-NPR-Z0-9]{17}$/;
const enc = new TextEncoder();

/* ---------- small helpers ---------- */
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const b64 = (bytes) => { let s = ''; new Uint8Array(bytes).forEach((b) => { s += String.fromCharCode(b); }); return btoa(s); };
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** A new code: ANIM-XXXX-XXXX, 40 random bits. */
export function newCode() {
    const r = crypto.getRandomValues(new Uint8Array(8));
    const ch = Array.from(r, (b) => ALPHABET[b & 31]).join('');
    return 'ANIM-' + ch.slice(0, 4) + '-' + ch.slice(4);
}
/** What a customer typed -> ANIM-XXXX-XXXX, or null. Spaces, dashes and case don't matter. */
export function cleanCode(s) {
    let t = String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (t.length === 12 && t.indexOf('ANIM') === 0) t = t.slice(4);
    if (t.length !== 8 || [...t].some((c) => ALPHABET.indexOf(c) < 0)) return null;
    return 'ANIM-' + t.slice(0, 4) + '-' + t.slice(4);
}

/* ---------- ECDSA: raw (WebCrypto) <-> DER (Node's crypto on the car) ---------- */
function derInt(b) {
    let i = 0;
    while (i < b.length - 1 && b[i] === 0) i++;
    let v = b.slice(i);
    if (v[0] & 0x80) { const p = new Uint8Array(v.length + 1); p.set(v, 1); v = p; }
    return [0x02, v.length, ...v];
}
export function rawToDer(raw) {
    const r = derInt(raw.slice(0, 32)), s = derInt(raw.slice(32));
    return new Uint8Array([0x30, r.length + s.length, ...r, ...s]);
}
function pem(spki) {
    const body = b64(spki).replace(/(.{64})/g, '$1\n').replace(/\n$/, '');
    return '-----BEGIN PUBLIC KEY-----\n' + body + '\n-----END PUBLIC KEY-----\n';
}

/** The signing key: made once, kept in KV (key:signing as a JWK, key:public as PEM). */
async function signingKey(env) {
    const kept = await env.LICENCES.get('key:signing', 'json');
    if (kept) return crypto.subtle.importKey('jwk', kept, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
    const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
    const spki = new Uint8Array(await crypto.subtle.exportKey('spki', pair.publicKey));
    // a second request racing this one could make another key: only the first one kept counts, so read it back
    if (!(await env.LICENCES.get('key:signing'))) {
        await env.LICENCES.put('key:signing', JSON.stringify(jwk));
        await env.LICENCES.put('key:public', pem(spki));
    }
    const now = await env.LICENCES.get('key:signing', 'json');
    return crypto.subtle.importKey('jwk', now, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
}
async function publicPem(env) {
    let p = await env.LICENCES.get('key:public');
    if (!p) { await signingKey(env); p = await env.LICENCES.get('key:public'); }
    return p;
}
async function signLicence(env, payload) {
    const bytes = enc.encode(JSON.stringify(payload));
    const key = await signingKey(env);
    const raw = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, bytes));
    return { licence: b64(bytes), sig: b64(rawToDer(raw)) };
}

/** A DER ECDSA signature (what the car keeps) as the raw r || s WebCrypto checks. */
export function derToRaw(der) {
    const b = der instanceof Uint8Array ? der : new Uint8Array(der);
    if (b[0] !== 0x30) throw new Error('not DER');
    let i = 2;
    const part = () => {
        if (b[i] !== 0x02) throw new Error('not DER');
        const n = b[i + 1]; let v = b.slice(i + 2, i + 2 + n); i += 2 + n;
        while (v.length > 32 && v[0] === 0) v = v.slice(1);
        const out = new Uint8Array(32); out.set(v, 32 - v.length); return out;
    };
    const r = part(), s = part(), raw = new Uint8Array(64);
    raw.set(r, 0); raw.set(s, 32);
    return raw;
}
/** A licence from a car: signed by this Worker, for this app. Its code may be switched off since. -> payload | null */
async function licencePayload(env, licence, sig) {
    try {
        const bytes = unb64(String(licence || ''));
        await signingKey(env);                                        // made on first use
        const k = await env.LICENCES.get('key:signing', 'json');      // its public half: x, y without d
        const pub = await crypto.subtle.importKey('jwk', { kty: k.kty, crv: k.crv, x: k.x, y: k.y, ext: true },
            { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
        if (!(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, derToRaw(unb64(String(sig || ''))), bytes))) return null;
        const p = JSON.parse(new TextDecoder().decode(bytes));
        return p.v === 1 && p.app === (env.APP_ID || 'animotion') ? p : null;
    } catch (e) { return null; }
}
/** The same, and its code is there, not switched off and not on another car. -> payload | null */
async function licenceOk(env, licence, sig) {
    const p = await licencePayload(env, licence, sig);
    if (!p) return null;
    const rec = await getCode(env, p.code);
    return !rec || rec.revoked || (rec.vin && rec.vin !== p.vin) ? null : p;
}
/** Is this car's code still on? The answer is signed and carries the car's nonce, so an old one can't be played back. It
 * reads only (KV's free plan has few writes a day, and a write here could undo a switch-off made a moment before). */
async function check(req, env) {
    let body;
    try { body = await req.json(); } catch (e) { return json({ error: 'Bad request' }, 400); }
    const nonce = String(body.nonce || '');
    if (!/^[0-9a-f]{16,64}$/.test(nonce)) return json({ error: 'Bad request' }, 400);
    const p = await licencePayload(env, body.licence, body.sig);
    if (!p) return json({ error: 'not activated' }, 403);
    const rec = await getCode(env, p.code);
    const state = !rec ? 'unknown' : rec.revoked ? 'off' : rec.vin && rec.vin !== p.vin ? 'moved' : 'ok';
    return json(await signLicence(env, { v: 2, kind: 'check', app: p.app, code: p.code, vin: p.vin, state, nonce, at: new Date().toISOString() }));
}

/* ---------- lyrics (Musixmatch) ---------- */
const MXM = 'https://api.musixmatch.com/ws/1.1/';
/**
 * Timed lyrics for the song an activated car is playing, from Musixmatch's matcher.subtitle.get (title, artist, length
 * within 4 s, LRC). Nothing is kept here (Musixmatch's terms). The car must show "lyrics by Musixmatch" and call the
 * tracking pixel when it shows them, so both come back with the lines.
 */
async function lyrics(req, env) {
    let body;
    try { body = await req.json(); } catch (e) { return json({ error: 'bad request' }, 400); }
    if (!(await licenceOk(env, body.licence, body.sig))) return json({ error: 'not activated' }, 403);
    if (!env.MUSIXMATCH_API_KEY) return json({ error: 'off' }, 503);
    const track = String(body.track || '').slice(0, 200), artist = String(body.artist || '').slice(0, 200), secs = Math.round(Number(body.duration) || 0);
    if (!track) return json({ error: 'bad request' }, 400);
    const q = new URLSearchParams({ q_track: track, q_artist: artist, subtitle_format: 'lrc', format: 'json', apikey: env.MUSIXMATCH_API_KEY });
    if (secs > 0) { q.set('f_subtitle_length', String(secs)); q.set('f_subtitle_length_max_deviation', '4'); }
    let j;
    try {
        const r = await fetch(MXM + 'matcher.subtitle.get?' + q.toString(), { headers: { accept: 'application/json' } });
        j = await r.json();
    } catch (e) { return json({ error: 'musixmatch unreachable' }, 502); }
    const st = j && j.message && j.message.header && j.message.header.status_code;
    const sub = j && j.message && j.message.body && j.message.body.subtitle;
    if (st === 401 || st === 402) return json({ error: 'off', why: 'musixmatch ' + st }, 503);      // a bad key, or the plan's limit
    if (st !== 200 || !sub || !sub.subtitle_body) return json({ error: 'none', status: st || 0 }, 404);
    return json({ lrc: sub.subtitle_body, copyright: sub.lyrics_copyright || '', pixel: sub.pixel_tracking_url || '', script: sub.script_tracking_url || '',
        length: sub.subtitle_length || 0, source: 'musixmatch' });
}

/* ---------- storage ---------- */
async function getCode(env, code) { return env.LICENCES.get('code:' + code, 'json'); }
async function putCode(env, rec) { await env.LICENCES.put('code:' + rec.code, JSON.stringify(rec)); }
async function makeCode(env, fields) {
    for (let i = 0; i < 5; i++) {
        const code = newCode();
        if (await getCode(env, code)) continue;
        const rec = Object.assign({ code, created: new Date().toISOString(), vin: null, activated: null, revoked: false }, fields);
        await putCode(env, rec);
        return rec;
    }
    throw new Error('could not make a unique code');
}

/** A light limit per caller: n tries per 10 minutes (KV is eventually consistent, so this is a brake, not a wall). */
async function limited(env, req, what, n) {
    const ip = req.headers.get('cf-connecting-ip') || 'unknown';
    const k = 'rl:' + what + ':' + ip + ':' + Math.floor(Date.now() / 600000);
    const c = parseInt((await env.LICENCES.get(k)) || '0', 10);
    if (c >= n) return true;
    await env.LICENCES.put(k, String(c + 1), { expirationTtl: 900 });
    return false;
}

/* ---------- fulfilling the Shopify order ---------- */
const SHOP_API = '2026-10';
const MAX_FULFIL_TRIES = 72;   // hourly: three days, then it waits for the admin page

function shopOn(env) { return !!(env.SHOP_DOMAIN && env.SHOPIFY_CLIENT_ID && env.SHOPIFY_CLIENT_SECRET); }
/** An Admin API token from the client credentials grant: lives about 24 h, kept in KV and renewed an hour before it ends. */
async function shopToken(env, fresh) {
    if (!fresh) {
        const kept = await env.LICENCES.get('shop:token', 'json');
        if (kept && kept.token && kept.until > Date.now() + 3600e3) return kept.token;
    }
    const r = await fetch('https://' + env.SHOP_DOMAIN + '/admin/oauth/access_token', {
        method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'client_credentials', client_id: env.SHOPIFY_CLIENT_ID, client_secret: env.SHOPIFY_CLIENT_SECRET }).toString(),
    });
    let j = null;
    try { j = await r.json(); } catch (e) { /* below */ }
    if (!r.ok || !j || !j.access_token) throw new Error('Shopify token: ' + r.status + ' ' + ((j && (j.error_description || j.error)) || ''));
    const life = (Number(j.expires_in) || 86399) * 1000;
    await env.LICENCES.put('shop:token', JSON.stringify({ token: j.access_token, until: Date.now() + life }), { expirationTtl: Math.max(60, Math.floor(life / 1000)) });
    return j.access_token;
}
async function shopGql(env, query, variables) {
    for (let attempt = 0; attempt < 2; attempt++) {
        const token = await shopToken(env, attempt > 0);
        const r = await fetch('https://' + env.SHOP_DOMAIN + '/admin/api/' + (env.SHOPIFY_API_VERSION || SHOP_API) + '/graphql.json', {
            method: 'POST', headers: { 'content-type': 'application/json', 'x-shopify-access-token': token },
            body: JSON.stringify({ query, variables }),
        });
        if (r.status === 401 && attempt === 0) continue;               // the kept token was withdrawn: get a new one once
        let j = null;
        try { j = await r.json(); } catch (e) { /* below */ }
        if (!r.ok || !j) throw new Error('Shopify ' + r.status);
        if (j.errors && j.errors.length) throw new Error('Shopify: ' + j.errors.map((e) => e.message).join('; '));
        return j.data;
    }
    throw new Error('Shopify 401');
}
const ORDER_Q = 'query($id:ID!){order(id:$id){id name cancelledAt displayFulfillmentStatus '
    + 'fulfillmentOrders(first:20){nodes{id status supportedActions{action}}}}}';
const FULFIL_M = 'mutation($f:FulfillmentInput!){fulfillmentCreate(fulfillment:$f){fulfillment{id status}userErrors{field message}}}';
/** Fulfils every open part of one order. -> 'done' (fulfilled now) | 'already' | 'cancelled' | 'gone' (no such order) */
export async function fulfilOrder(env, orderId) {
    const id = /^gid:/.test(String(orderId)) ? String(orderId) : 'gid://shopify/Order/' + orderId;
    const d = await shopGql(env, ORDER_Q, { id });
    const o = d && d.order;
    if (!o) return 'gone';
    if (o.cancelledAt) return 'cancelled';
    const open = o.fulfillmentOrders.nodes.filter((f) => f.supportedActions.some((a) => a.action === 'CREATE_FULFILLMENT'));
    if (!open.length) {
        if (o.displayFulfillmentStatus === 'FULFILLED') return 'already';
        throw new Error('nothing to fulfil (' + o.displayFulfillmentStatus + ': ' + o.fulfillmentOrders.nodes.map((f) => f.status).join(',') + ')');
    }
    for (const f of open) {        // one fulfillment per fulfillment order: they can sit at different locations
        const r = await shopGql(env, FULFIL_M, { f: { notifyCustomer: env.FULFIL_NOTIFY === '1', lineItemsByFulfillmentOrder: [{ fulfillmentOrderId: f.id }] } });
        const e = r.fulfillmentCreate.userErrors;
        if (e && e.length) throw new Error(e.map((x) => x.message).join('; '));
    }
    return 'done';
}
/**
 * Fulfils one code's order if it is due (from Shopify, on a car, not fulfilled, not switched off) and keeps the outcome
 * on the code: fulfilled (time), fulfil ('done' | 'already' | 'cancelled' | 'gone' | 'pending' | 'failed'), fulfilError.
 * A pending one also has a fulfil:<code> key for the cron. -> the outcome, or null when nothing was due.
 */
async function fulfilCode(env, code, force) {
    const rec = await getCode(env, code);
    if (!rec || !rec.order || !rec.vin || rec.revoked || rec.fulfilled) { await env.LICENCES.delete('fulfil:' + code); return null; }
    if (!shopOn(env)) return null;
    if (rec.fulfil === 'failed' && !force) return null;
    let out;
    try { out = await fulfilOrder(env, rec.order); }
    catch (e) {
        rec.fulfilTries = (rec.fulfilTries || 0) + 1;
        rec.fulfil = rec.fulfilTries >= MAX_FULFIL_TRIES ? 'failed' : 'pending';
        rec.fulfilError = String(e && e.message || e).slice(0, 300);
        await putCode(env, rec);
        if (rec.fulfil === 'pending') await env.LICENCES.put('fulfil:' + code, rec.order); else await env.LICENCES.delete('fulfil:' + code);
        return rec.fulfil;
    }
    rec.fulfil = out;
    rec.fulfilled = new Date().toISOString();
    delete rec.fulfilError;
    await putCode(env, rec);
    await env.LICENCES.delete('fulfil:' + code);
    return out;
}
/** The cron: every pending order once more. */
async function fulfilPending(env) {
    if (!shopOn(env)) return { tried: 0 };
    let cursor, tried = 0;
    const done = {};
    do {
        const page = await env.LICENCES.list({ prefix: 'fulfil:', cursor });
        for (const k of page.keys) {
            const out = await fulfilCode(env, k.name.slice(7));
            if (out) { tried++; done[out] = (done[out] || 0) + 1; }
        }
        cursor = page.list_complete ? null : page.cursor;
    } while (cursor);
    return Object.assign({ tried }, done);
}

/* ---------- refunds switch the code off ---------- */
const REFUND_Q = 'query($after:String,$q:String){orders(first:50,after:$after,query:$q,sortKey:UPDATED_AT){'
    + 'nodes{id name cancelledAt displayFinancialStatus totalPriceSet{shopMoney{amount}} totalRefundedSet{shopMoney{amount}}}pageInfo{hasNextPage endCursor}}}';
/** Refunded in full, or cancelled with nothing kept. -> 'refunded' | 'cancelled' | null */
export function goneWhy(o) {
    if (o.displayFinancialStatus === 'REFUNDED') return 'refunded';
    if (!o.cancelledAt) return null;
    return o.displayFinancialStatus === 'VOIDED' || pence(o.totalRefundedSet.shopMoney.amount) >= pence(o.totalPriceSet.shopMoney.amount) ? 'cancelled' : null;
}
/** The cron, with AUTO_OFF = "1": the codes of orders refunded since the last look are switched off, once per order. The first
 * run only notes the time, so nothing from before it was turned on changes. A run that fails looks at the same time again. */
async function refundsOff(env) {
    if (env.AUTO_OFF !== '1' || !shopOn(env)) return null;
    const now = Date.now(), since = await env.LICENCES.get('refunds:since');
    if (!since) { await env.LICENCES.put('refunds:since', new Date(now).toISOString()); return { off: [] }; }
    const from = new Date(Date.parse(since) - 3600e3).toISOString();      // an hour of overlap: Shopify's search lags a little
    const off = [];
    let after = null, pages = 0;
    do {
        const d = await shopGql(env, REFUND_Q, { after, q: "updated_at:>='" + from + "'" });
        for (const o of d.orders.nodes) {
            const why = goneWhy(o);
            if (!why) continue;
            const code = await env.LICENCES.get('order:' + String(o.id).split('/').pop());
            const rec = code && await getCode(env, code);
            if (!rec || rec.autoOff) continue;                             // done before: turned back on by hand, it stays on
            rec.autoOff = new Date(now).toISOString();
            if (!rec.revoked) { rec.revoked = true; rec.offWhy = why; off.push(code); }
            await putCode(env, rec);
        }
        after = d.orders.pageInfo.hasNextPage ? d.orders.pageInfo.endCursor : null;
    } while (after && ++pages < 40);
    if (!after) await env.LICENCES.put('refunds:since', new Date(now).toISOString());
    return { off };
}

/* ---------- the report: Shopify orders against codes and cars (growth playbook, Prompt 04) ----------
 * Shopify paid orders and refunds are the money's truth, this store is the activation's truth: the report sets one
 * against the other and lists what doesn't match. It reads only: it never changes an order or a code. No emails or VINs
 * in it (codes and order numbers only). Money in pence, GBP as the shop sells it, prices including any VAT.
 *   issues: no-code (a paid order with no code: the webhook may be down), refunded-active (refunded or cancelled, but
 *   its code still works), not-fulfilled (on a car, Shopify not told), unknown-order (a code whose order Shopify
 *   doesn't have in the window's orders). */
const REPORT_Q = 'query($first:Int!,$after:String,$q:String){orders(first:$first,after:$after,query:$q,sortKey:CREATED_AT,reverse:true){'
    + 'nodes{id name createdAt test cancelledAt displayFinancialStatus totalPriceSet{shopMoney{amount currencyCode}} '
    + 'totalRefundedSet{shopMoney{amount}} lineItems(first:10){nodes{title sku}}}pageInfo{hasNextPage endCursor}}}';
const PAID_STATES = ['PAID', 'PARTIALLY_PAID', 'PARTIALLY_REFUNDED'];
const pence = (s) => Math.round(parseFloat(s || '0') * 100);
export const pounds = (p) => '£' + (p / 100).toFixed(2);
function wantedNode(o, match) {
    if (!match) return true;
    const m = match.toLowerCase();
    return ((o.lineItems && o.lineItems.nodes) || []).some((li) => String(li.title || '').toLowerCase().includes(m) || String(li.sku || '').toLowerCase().includes(m));
}
async function allCodes(env) {
    const out = [];
    let cursor;
    do {
        const page = await env.LICENCES.list({ prefix: 'code:', cursor });
        for (const k of page.keys) { const c = await env.LICENCES.get(k.name, 'json'); if (c) out.push(c); }
        cursor = page.list_complete ? null : page.cursor;
    } while (cursor);
    return out;
}
export async function buildReport(env, days) {
    days = Math.max(1, Math.min(60, Number(days) || 30));          // Shopify's read_orders scope covers the last 60 days
    const since = new Date(Date.now() - days * 864e5);
    const codes = await allCodes(env);
    const shopCodes = codes.filter((c) => c.order);
    const r = {
        generated: new Date().toISOString(), days, since: since.toISOString().slice(0, 10), shopify: shopOn(env),
        orders: 0, paidOrders: 0, freeOrders: 0, cancelledOrders: 0, gross: 0, refunded: 0, net: 0,
        codes: codes.length, shopCodes: shopCodes.length, adminCodes: codes.length - shopCodes.length,
        activated: codes.filter((c) => c.vin).length, revoked: codes.filter((c) => c.revoked).length,
        fulfilled: shopCodes.filter((c) => c.fulfilled).length, issues: [],
    };
    // cars by BMW model code (VIN letters 4 to 7; codes activated before Dec 14 2026 have it from their VIN) and app version
    r.models = {}; r.appVersions = {};
    for (const c of codes) {
        if (!c.vin || c.revoked) continue;
        const m = c.model || c.vin.slice(3, 7);
        r.models[m] = (r.models[m] || 0) + 1;
        if (c.appVersion) r.appVersions[c.appVersion] = (r.appVersions[c.appVersion] || 0) + 1;
    }
    const shopActivated = shopCodes.filter((c) => c.vin).length;
    r.activationRate = shopCodes.length ? Math.round(100 * shopActivated / shopCodes.length) : null;
    if (r.shopify) {
        const byOrder = new Map(shopCodes.map((c) => [String(c.order), c]));
        const seen = new Set();
        let after = null, pages = 0;
        do {
            const d = await shopGql(env, REPORT_Q, { first: 100, after, q: "created_at:>='" + r.since + "'" });
            for (const o of d.orders.nodes) {
                if (o.test || !wantedNode(o, env.PRODUCT_MATCH)) continue;
                const id = String(o.id).split('/').pop(), c = byOrder.get(id);
                const total = pence(o.totalPriceSet.shopMoney.amount), back = pence(o.totalRefundedSet.shopMoney.amount);
                seen.add(id);
                r.orders++;
                if (o.cancelledAt) r.cancelledOrders++;
                else if (total > 0) r.paidOrders++; else r.freeOrders++;
                if (PAID_STATES.includes(o.displayFinancialStatus) || o.displayFinancialStatus === 'REFUNDED') { r.gross += total; r.refunded += back; }
                const gone = !!o.cancelledAt || o.displayFinancialStatus === 'REFUNDED' || o.displayFinancialStatus === 'VOIDED';
                if (!c && !gone && PAID_STATES.includes(o.displayFinancialStatus)) r.issues.push({ kind: 'no-code', order: o.name, why: 'paid, but no activation code: check the Shopify "Order payment" webhook' });
                if (c && gone && !c.revoked) r.issues.push({ kind: 'refunded-active', order: o.name, code: c.code, why: (o.cancelledAt ? 'cancelled' : 'refunded') + ', but the code still works: switch it off on the admin page' + (c.vin ? ' (it is on a car)' : '') });
            }
            after = d.orders.pageInfo.hasNextPage ? d.orders.pageInfo.endCursor : null;
        } while (after && ++pages < 50);
        for (const c of shopCodes) {
            if (c.created && new Date(c.created) >= since && !seen.has(String(c.order))) r.issues.push({ kind: 'unknown-order', order: '#' + (c.orderName || c.order), code: c.code, why: 'its order is not among the shop\'s orders: deleted, a test order, or another product' });
        }
    }
    for (const c of shopCodes) {
        if (c.vin && !c.revoked && !c.fulfilled) r.issues.push({ kind: 'not-fulfilled', order: '#' + (c.orderName || c.order), code: c.code, why: 'on a car, but the Shopify order is not fulfilled' + (c.fulfilError ? ': ' + c.fulfilError : '') });
    }
    r.net = r.gross - r.refunded;
    if (env.VAT_RATE) r.netExVat = Math.round(r.net / (1 + Number(env.VAT_RATE) / 100));
    return r;
}
/** The report as a few lines of text (the admin page and the alert email). */
export function reportText(r) {
    const lines = ['Last ' + r.days + ' days (from ' + r.since + ')'];
    if (r.shopify) {
        lines.push('Orders: ' + r.orders + ' (' + r.paidOrders + ' paid, ' + r.freeOrders + ' free, ' + r.cancelledOrders + ' cancelled)');
        lines.push('Taken: ' + pounds(r.gross) + ', refunded ' + pounds(r.refunded) + ', net ' + pounds(r.net) + (r.netExVat != null ? ' (' + pounds(r.netExVat) + ' ex VAT)' : ''));
    } else lines.push('Shopify is not set up here: codes only');
    lines.push('Codes: ' + r.codes + ' (' + r.shopCodes + ' from orders, ' + r.adminCodes + ' made by hand), ' + r.activated + ' on a car, ' + r.revoked + ' switched off');
    lines.push('Activated: ' + (r.activationRate == null ? 'n/a' : r.activationRate + '% of order codes') + ', orders fulfilled: ' + r.fulfilled);
    const counts = (o) => Object.keys(o).sort((a, b) => o[b] - o[a] || (a < b ? -1 : 1)).map((k) => k + ' x' + o[k]).join(', ');
    if (r.models && Object.keys(r.models).length) lines.push('Cars by BMW model code (VIN letters 4 to 7): ' + counts(r.models));
    if (r.appVersions && Object.keys(r.appVersions).length) lines.push('App versions at activation: ' + counts(r.appVersions));
    lines.push(r.issues.length ? r.issues.length + ' to look at:' : 'Everything matches.');
    for (const i of r.issues) lines.push('- ' + i.order + (i.code ? ' ' + i.code : '') + ': ' + i.why);
    return lines.join('\n');
}
/** The cron, once a day after REPORT_HOUR (UTC, default 7): keeps the latest report, and emails ALERT_EMAIL when something
 * doesn't match (needs RESEND_API_KEY and MAIL_FROM). */
async function dailyReport(env) {
    const now = new Date(), day = now.toISOString().slice(0, 10);
    if (now.getUTCHours() < Number(env.REPORT_HOUR || 7)) return null;
    if ((await env.LICENCES.get('report:day')) === day) return null;
    await env.LICENCES.put('report:day', day);
    const r = await buildReport(env, 30);
    await env.LICENCES.put('report:latest', JSON.stringify(r));
    if (r.issues.length && env.ALERT_EMAIL && env.RESEND_API_KEY && env.MAIL_FROM) {
        await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: { authorization: 'Bearer ' + env.RESEND_API_KEY, 'content-type': 'application/json' },
            body: JSON.stringify({ from: env.MAIL_FROM, to: [env.ALERT_EMAIL], subject: (env.SHOP_NAME || 'ANIMOTION') + ': ' + r.issues.length + ' order(s) to look at',
                html: '<pre style="font:14px/1.5 ui-monospace,monospace">' + esc(reportText(r)) + '</pre>' }),
        });
    }
    return r;
}

/* ---------- activation ---------- */
async function activate(req, env, ctx) {
    if (await limited(env, req, 'act', 20)) return json({ error: 'Too many tries. Wait 10 minutes.' }, 429);
    let body;
    try { body = await req.json(); } catch (e) { return json({ error: 'Bad request' }, 400); }
    const code = cleanCode(body.code), vin = String(body.vin || '').toUpperCase().trim();
    const app = env.APP_ID || 'animotion';
    if (body.app && body.app !== app) return json({ error: 'This code is for another app' }, 400);
    if (!code) return json({ error: 'That is not a valid code. It looks like ANIM-XXXX-XXXX.' }, 400);
    if (!VIN_RE.test(vin)) return json({ error: 'The car\'s VIN could not be read' }, 400);
    const rec = await getCode(env, code);
    if (!rec) return json({ error: 'Code not found. Check it and try again.' }, 404);
    if (rec.revoked) return json({ error: 'This code has been switched off. Contact the shop.' }, 403);
    if (rec.vin && rec.vin !== vin) return json({ error: 'This code is already used on another car.' }, 409);
    let first = false;
    if (!rec.vin) { rec.vin = vin; rec.activated = new Date().toISOString(); first = true; }
    rec.lastSeen = new Date().toISOString();
    // which BMW it is (Prompt 04, Dec 14 2026): VIN letters 4 to 7 are BMW's model code, not personal like the whole VIN.
    // An app that sends its version (ver) gets that kept too, so the report can say which models and versions are in use.
    rec.model = vin.slice(3, 7);
    const ver = String(body.ver || '').slice(0, 20);
    if (/^[\w.-]+$/.test(ver)) rec.appVersion = ver;
    const due = rec.order && !rec.fulfilled && shopOn(env);
    if (first && due) rec.fulfil = 'pending';
    await putCode(env, rec);
    if (first && due) {         // the order is fulfilled after this answer; the cron tries again if Shopify fails
        await env.LICENCES.put('fulfil:' + code, rec.order);
        const job = fulfilCode(env, code).catch(() => {});
        if (ctx && ctx.waitUntil) ctx.waitUntil(job); else await job;
    }
    const out = await signLicence(env, { v: 1, app, code, vin, issued: rec.activated });
    return json(out);
}

/* ---------- Shopify ---------- */
async function hmacOk(secret, bodyBytes, header) {
    if (!secret || !header) return false;
    const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
    let sig;
    try { sig = unb64(header); } catch (e) { return false; }
    return crypto.subtle.verify('HMAC', key, sig, bodyBytes);
}
function wanted(order, match) {
    if (!match) return true;
    const m = match.toLowerCase();
    return (order.line_items || []).some((li) => String(li.title || '').toLowerCase().includes(m) || String(li.sku || '').toLowerCase().includes(m));
}
async function ordersPaid(req, env) {
    const bytes = new Uint8Array(await req.arrayBuffer());
    if (!(await hmacOk(env.SHOPIFY_WEBHOOK_SECRET, bytes, req.headers.get('x-shopify-hmac-sha256')))) return json({ error: 'bad signature' }, 401);
    let order;
    try { order = JSON.parse(new TextDecoder().decode(bytes)); } catch (e) { return json({ error: 'bad body' }, 400); }
    if (!wanted(order, env.PRODUCT_MATCH)) return json({ ok: true, skipped: 'no matching product' });
    const id = String(order.id);
    const already = await env.LICENCES.get('order:' + id);           // Shopify retries webhooks: one code per order
    if (already) return json({ ok: true, code: 'exists' });
    const email = String(order.email || (order.customer && order.customer.email) || '').toLowerCase().trim();
    const name = String(order.name || order.order_number || '').replace(/^#/, '');
    const rec = await makeCode(env, { order: id, orderName: name, email, source: 'shopify' });
    await env.LICENCES.put('order:' + id, rec.code);
    if (name) await env.LICENCES.put('ordername:' + name, id);
    if (env.RESEND_API_KEY && env.MAIL_FROM && email) {
        try { await sendMail(env, email, rec.code, name); } catch (e) { /* the lookup page still has it */ }
    }
    return json({ ok: true });
}
async function sendMail(env, to, code, orderName) {
    const shop = env.SHOP_NAME || 'ANIMOTION';
    const html = '<p>Thanks for your order' + (orderName ? ' #' + esc(orderName) : '') + '.</p>'
        + '<p>Your ANIMOTION activation code:</p><p style="font-size:24px;font-weight:bold;letter-spacing:2px">' + esc(code) + '</p>'
        + '<p style="color:#d00000;font-weight:bold">Important: save your activation code somewhere safe. It is linked to your car, and if you ever need to reinstall ANIMOTION you will need this same code again.</p>'
        + '<p>In the MGU Store add the source <b>animotion-app/ANIMOTION</b>, install ANIMOTION, open it with the car online, and type this code. One code works on one car.</p>'
        + (env.GUIDE_URL ? '<p><a href="' + esc(env.GUIDE_URL) + '">Installation &amp; Activation Guide (PDF)</a></p>' : '');
    await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { authorization: 'Bearer ' + env.RESEND_API_KEY, 'content-type': 'application/json' },
        body: JSON.stringify({ from: env.MAIL_FROM, to: [to], subject: shop + ': your activation code', html }),
    });
}

/* ---------- buyers' reviews (the website, Dec 27 2026) ----------
 * review:<id> = { id, stars, text, name, car, found, free, at, state } (the first ones, from Dec 27, have the order id and orderName).
 * reviews:shown = what the website shows, one key, so a visit costs one read. Open to anyone since Dec 28 2026 (the owner: no
 * order number or email), so the owner reading each one is the only check. UK law (Digital Markets, Competition and Consumers
 * Act 2024): only people who have really used it, a free copy is always labelled (the owner's "Free copy" button on the admin page), and a poor review is not left out for being
 * poor: hide one only for being fake, abuse, personal details, or not being about ANIMOTION. */
const FOUND = ['TikTok', 'Instagram', 'Facebook', 'YouTube', 'Reddit', 'BMW forum', 'Google', 'A friend', 'Other'];   // the website's src/lib/reviews.ts has the same list
const MAX_REVIEWS = 300;                                            // an open form: a flood stops here
const REVIEW_STATES = ['waiting', 'shown', 'hidden', 'deleted'];
const cors = (r) => { r.headers.set('access-control-allow-origin', '*'); r.headers.set('access-control-allow-headers', 'content-type'); r.headers.set('access-control-allow-methods', 'GET, POST, OPTIONS'); r.headers.set('access-control-max-age', '86400'); return r; };
/** One line of plain text: no control characters, single spaces. */
const line = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
/** Every review kept. */
async function allReviews(env) {
    const out = [];
    let cursor;
    do {
        const page = await env.LICENCES.list({ prefix: 'review:', cursor });
        for (const k of page.keys) { const r = await env.LICENCES.get(k.name, 'json'); if (r) out.push(r); }
        cursor = page.list_complete ? null : page.cursor;
    } while (cursor);
    return out;
}
/** What the website shows, made again from the reviews themselves. It used to be the old list with one taken out: KV can
 *  hand back a list up to a minute old, so a review just deleted could come back, with nothing left on the admin page to
 *  delete it by (Dec 27 2026). `changed`: the review just changed, as KV may still give its old copy. */
async function showReviews(env, reviews, changed) {
    const all = reviews.filter((x) => !changed || x.id !== changed.id).concat(changed || []);
    const list = all.filter((x) => x.state === 'shown').sort((a, b) => (a.at < b.at ? 1 : -1))
        .map((x) => Object.assign({ id: x.id, stars: x.stars, text: x.text, name: x.name, car: x.car, at: x.at }, x.free ? { free: true } : {}));
    const next = JSON.stringify(list);
    if (next !== JSON.stringify((await env.LICENCES.get('reviews:shown', 'json')) || []) || changed) await env.LICENCES.put('reviews:shown', next);
}
async function review(req, env, ctx) {
    if (await limited(env, req, 'review', 5)) return json({ error: 'Too many tries. Wait 10 minutes.' }, 429);
    let b;
    try { b = await req.json(); } catch (e) { return json({ error: 'Bad request' }, 400); }
    const stars = Number(b && b.stars), text = line(b && b.text, 1000), name = line(b && b.name, 40), car = line(b && b.car, 60);
    if (!Number.isInteger(stars) || stars < 1 || stars > 5) return json({ error: 'Choose from 1 to 5 stars.' }, 400);
    if (text.length < 10) return json({ error: 'Write a few words about how it is in your car.' }, 400);
    if (!name || !car) return json({ error: 'Add your first name and your car.' }, 400);
    if (b.agree !== true) return json({ error: 'Tick the box so we can show your review.' }, 400);
    if (b.website) return json({ ok: true });                       // a box people can't see: only a spam robot fills it in
    if ((await env.LICENCES.list({ prefix: 'review:' })).keys.length >= MAX_REVIEWS) return json({ error: 'We can\'t take more reviews right now. Please try again another day.' }, 503);
    const at = new Date();
    const id = String(at.getTime()) + String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000).padStart(3, '0');
    const found = Array.isArray(b.found) ? FOUND.filter((x) => b.found.includes(x)) : [];
    const r = { id, stars, text, name, car, found, free: b.free === true, at: at.toISOString(), state: 'waiting' };
    await env.LICENCES.put('review:' + id, JSON.stringify(r));
    if (env.ALERT_EMAIL && env.RESEND_API_KEY && env.MAIL_FROM) {
        const job = fetch('https://api.resend.com/emails', {
            method: 'POST', headers: { authorization: 'Bearer ' + env.RESEND_API_KEY, 'content-type': 'application/json' },
            body: JSON.stringify({ from: env.MAIL_FROM, to: [env.ALERT_EMAIL], subject: (env.SHOP_NAME || 'ANIMOTION') + ': a new ' + stars + '-star review to look at',
                html: '<p>' + esc(name) + ', ' + esc(car) + (r.free ? ' (free copy)' : '') + ', ' + stars + ' of 5:</p><blockquote>' + esc(text) + '</blockquote>' + (found.length ? '<p>Found us on: ' + esc(found.join(', ')) + '</p>' : '') + '<p>Show or hide it: open <a href="' + esc(new URL(req.url).origin) + '/admin">the admin page</a> and press Reviews.</p>' }),
        }).catch(() => {});
        if (ctx && ctx.waitUntil) ctx.waitUntil(job); else await job;
    }
    return json({ ok: true });
}
async function shownReviews(env) {
    const list = (await env.LICENCES.get('reviews:shown', { type: 'json', cacheTtl: 30 })) || [];
    const r = json({ reviews: list.slice(0, 60).map((x) => Object.assign({ stars: x.stars, text: x.text, name: x.name, car: x.car, at: x.at }, x.free ? { free: true } : {})) });
    r.headers.set('cache-control', 'no-store');                     // hidden or deleted: gone at the next visit, not a minute on
    return r;
}

/* ---------- the "find your code" page ---------- */
// the owner, Dec 9 2026: under the code, in red (also on the website's /activate page and in the email)
const SAVE_WARN = '<p class="warn">Important: save your activation code somewhere safe. It is linked to your car, and if you ever need to reinstall ANIMOTION you will need this same code again.</p>';
function page(env, inner) {
    const shop = esc(env.SHOP_NAME || 'ANIMOTION');
    return new Response('<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
        + '<title>' + shop + ' activation code</title><style>'
        + 'body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0d0820;color:#f4eeff;font:16px/1.5 system-ui,-apple-system,sans-serif}'
        + 'main{width:min(420px,92vw);background:#1a1233;border-radius:20px;padding:28px;box-shadow:0 0 60px #2a1050}'
        + 'h1{margin:0 0 6px;font-size:24px;color:#ffcc33}p{color:#a596cc;margin:6px 0 18px}label{display:block;font-size:14px;margin:12px 0 4px}'
        + 'input{width:100%;box-sizing:border-box;padding:12px;border-radius:12px;border:1px solid #3b2f66;background:#0d0820;color:#fff;font-size:16px}'
        + 'button{margin-top:18px;width:100%;padding:13px;border:0;border-radius:12px;background:#ff3fa4;color:#fff;font-weight:700;font-size:16px}'
        + '.code{font:700 28px/1.2 ui-monospace,monospace;letter-spacing:2px;color:#39ff88;text-align:center;padding:16px;background:#0d0820;border-radius:12px;margin:12px 0}'
        + '.warn{color:#ff4d4d;font-weight:700;background:#3a0f1c;border:1px solid #ff4d4d55;border-radius:12px;padding:12px 14px}'
        + '.err{color:#ff7a7a}a{color:#ff7ac4}ol{color:#a596cc;padding-left:20px}'
        + '</style></head><body><main>' + inner + '</main></body></html>', { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}
/** The installation and activation guide (GUIDE_URL), as a link line, or nothing. */
function guideLink(env) {
    return env.GUIDE_URL ? '<p><a href="' + esc(env.GUIDE_URL) + '">Installation &amp; Activation Guide (PDF)</a></p>' : '';
}
function form(env, err) {
    const shopLink = env.SHOP_URL ? '<p>No code yet? <a href="' + esc(env.SHOP_URL) + '">Get ANIMOTION</a>.</p>' : '';
    return page(env, '<h1>Your activation code</h1><p>Enter the order number and the email you used at checkout.</p>'
        + (err ? '<p class="err">' + esc(err) + '</p>' : '')
        + '<form method="post" action="/lookup"><label for="o">Order number</label><input id="o" name="order" placeholder="1001" required>'
        + '<label for="e">Email</label><input id="e" name="email" type="email" required><button>Show my code</button></form>' + guideLink(env) + shopLink);
}
async function lookup(req, env) {
    if (await limited(env, req, 'look', 10)) return form(env, 'Too many tries. Wait 10 minutes.');
    const f = await req.formData();
    const name = String(f.get('order') || '').replace(/[#\s]/g, ''), email = String(f.get('email') || '').toLowerCase().trim();
    const id = name && await env.LICENCES.get('ordername:' + name);
    const code = id && await env.LICENCES.get('order:' + id);
    const rec = code && await getCode(env, code);
    if (!rec || !email || rec.email !== email) return form(env, 'No order found with that number and email. Codes can take a minute to appear after you pay.');
    return page(env, '<h1>Your activation code</h1><div class="code">' + esc(rec.code) + '</div>' + SAVE_WARN
        + '<ol><li>In the MGU Store: Settings, Add source, <b>animotion-app/ANIMOTION</b>.</li><li>Install ANIMOTION.</li>'
        + '<li>Get the car online, open ANIMOTION and type the code.</li></ol><p>One code works on one car.'
        + (rec.vin ? ' This code is already activated.' : '') + '</p>' + guideLink(env));
}

/* ---------- admin ---------- */
/** GET /admin: a page to manage codes from a phone. The key is typed on the page and sent with each call; never stored. */
function adminPage(env) {
    const test = env.TEST_SERVER === '1';
    return page(env, '<h1>Codes' + (test ? ' (TEST SERVER)' : '') + '</h1><p>Type the admin key, then pick what to do.</p>'
        + '<label for="k">Admin key</label><input id="k" type="password" autocomplete="current-password">'
        + '<label for="n">Note (for a new code)</label><input id="n" placeholder="my X3">'
        + (test ? '<label for="on">Shopify order number (test server: the new code belongs to it)</label><input id="on" placeholder="1009">' : '')
        + '<button id="mk">Make a code</button>'
        + '<label for="c">Code (to reset or switch off)</label><input id="c" placeholder="ANIM-XXXX-XXXX">'
        + '<button id="rs" style="background:#2a1f4d">Free from its car</button><button id="rv" style="background:#2a1f4d">Switch off</button><button id="ur" style="background:#2a1f4d">Switch back on</button>'
        + '<button id="ff" style="background:#2a1f4d">Fulfil this code\'s order</button><button id="fa" style="background:#2a1f4d">Fulfil every activated order</button>'
        + '<button id="ls" style="background:#2a1f4d">List every code</button><button id="rp" style="background:#2a1f4d">Orders vs codes (last 30 days)</button><button id="rw" style="background:#2a1f4d">Reviews</button><div id="rev"></div><div id="out" class="code" style="font-size:15px;text-align:left;white-space:pre-wrap;display:none"></div>'
        + '<script>(function(){var $=function(i){return document.getElementById(i)};var out=$("out");'
        + 'function show(t){out.style.display="block";out.textContent=t}'
        + 'function call(path,body){fetch("/admin/"+path,{method:body?"POST":"GET",headers:{authorization:"Bearer "+$("k").value,"content-type":"application/json"},body:body?JSON.stringify(body):undefined})'
        + '.then(function(r){return r.json()}).then(function(j){if(j.error)return show("Error: "+j.error);'
        + 'if(path==="issue")return show("New code: "+j.code);'
        + 'if(path.indexOf("report")===0)return show(j.text);'
        + 'if(path==="fulfil-activated")return show("Fulfilled "+j.fulfilled+", already done "+j.already+", still to fulfil "+j.pending+(j.other?", other "+j.other:"")+(j.errors.length?"\\n"+j.errors.join("\\n"):""));'
        + 'if(path==="fulfil")return show(j.code.code+": "+(j.code.fulfil||"nothing to do")+(j.code.fulfilError?" ("+j.code.fulfilError+")":""));'
        + 'if(path==="list")return show(j.codes.map(function(c){return c.code+"  "+(c.revoked?"OFF "+(c.offWhy?"("+c.offWhy+") ":""):"")+(c.vin?"car "+c.vin.slice(-6)+" ("+(c.model||c.vin.slice(3,7))+")":"not used")+"  "+(c.order?(c.fulfilled?(c.fulfil==="cancelled"?"order cancelled ":c.fulfil==="gone"?"order gone ":"fulfilled "):c.fulfil==="failed"?"FULFIL FAILED ":c.vin?"to fulfil ":"open "):"")+(c.orderName?"#"+c.orderName+" ":"")+(c.email||c.note||"")}).join("\\n")||"No codes yet");'
        + 'show("Done: "+j.code.code+(j.code.revoked?" is off":" is on")+(j.code.vin?", on car "+j.code.vin.slice(-6):", free"))}).catch(function(e){show("Error: "+e)})}'
        + '$("mk").onclick=function(){var b={note:$("n").value};if($("on")&&$("on").value)b.orderName=$("on").value;call("issue",b)};'
        + '$("rs").onclick=function(){call("reset",{code:$("c").value})};'
        + '$("rv").onclick=function(){call("revoke",{code:$("c").value})};'
        + '$("ur").onclick=function(){call("unrevoke",{code:$("c").value})};'
        + '$("ff").onclick=function(){call("fulfil",{code:$("c").value})};'
        + '$("fa").onclick=function(){call("fulfil-activated",{})};'
        + '$("ls").onclick=function(){call("list")};'
        + '$("rp").onclick=function(){call("report?days=30")};'
        // the reviews: each with its order, words and Show / Hide / Delete. Text goes in as text, never as HTML.
        + 'function el(t,s,p){var e=document.createElement(t);e.textContent=s;p.appendChild(e);return e}'
        + 'function rq(path,body){return fetch("/admin/"+path,{method:body?"POST":"GET",headers:{authorization:"Bearer "+$("k").value,"content-type":"application/json"},body:body?JSON.stringify(body):undefined}).then(function(r){return r.json()}).then(function(j){if(j.error)throw new Error(j.error);return j})}'
        + 'function revs(){rq("reviews").then(function(j){var d=$("rev");d.textContent="";out.style.display="none";el("p",j.reviews.length?"Anyone can send a review, so only show ones from people you know have used ANIMOTION. If you gave someone theirs, press Free copy: it is labelled on the website and left out of the score. Hide one for being fake, for abuse or personal details, or if it isn\'t about ANIMOTION. A poor review has to be shown too. The website follows within about a minute.":"No reviews yet.",d);'
        + 'var n={};j.reviews.forEach(function(r){(r.found||[]).forEach(function(x){n[x]=(n[x]||0)+1})});var w=Object.keys(n).sort(function(a,b){return n[b]-n[a]});if(w.length)el("p","Where they found us: "+w.map(function(x){return x+" "+n[x]}).join(", "),d);'
        + 'j.reviews.forEach(function(r){var b=el("div","",d);b.style.cssText="border:1px solid #3b2f66;border-radius:12px;padding:12px;margin:12px 0";'
        + 'el("b",({waiting:"WAITING",shown:"SHOWING",hidden:"HIDDEN"}[r.state])+" - "+r.stars+" of 5"+(r.orderName?" - order #"+r.orderName:"")+(r.free?" - FREE COPY":""),b);el("p",r.text,b).style.color="#f4eeff";el("p",r.name+", "+r.car+", "+r.at.slice(0,10)+(r.found&&r.found.length?". Found us: "+r.found.join(", "):""),b);'
        + '[["Show","shown"],["Hide","hidden"],["Delete","deleted"]].forEach(function(a){if(a[1]===r.state)return;var t=el("button",a[0],b);t.style.cssText="width:auto;margin:0 8px 0 0;padding:9px 16px"+(a[1]==="shown"?"":";background:#2a1f4d");'
        + 't.onclick=function(){if(a[1]==="deleted"&&!confirm("Delete this review for good?"))return;rq("review",{id:r.id,state:a[1]}).then(revs).catch(function(e){show("Error: "+e.message)})}});'
        + 'var f=el("button",r.free?"Not a free copy":"Free copy",b);f.style.cssText="width:auto;margin:8px 0 0;padding:9px 16px;background:#2a1f4d";f.onclick=function(){rq("review",{id:r.id,free:!r.free}).then(revs).catch(function(e){show("Error: "+e.message)})}})}).catch(function(e){show("Error: "+e.message)})}'
        + '$("rw").onclick=revs;})();</script>');
}
function isAdmin(req, env) {
    const h = req.headers.get('authorization') || '';
    return !!env.ADMIN_KEY && h === 'Bearer ' + env.ADMIN_KEY;
}
async function admin(req, env, what) {
    if (!isAdmin(req, env)) return json({ error: 'not allowed' }, 401);
    if (what === 'list') {
        const out = [];
        let cursor;
        do {
            const page = await env.LICENCES.list({ prefix: 'code:', cursor });
            for (const k of page.keys) out.push(await env.LICENCES.get(k.name, 'json'));
            cursor = page.list_complete ? null : page.cursor;
        } while (cursor);
        return json({ codes: out });
    }
    if (what === 'report') {
        const r = await buildReport(env, new URL(req.url).searchParams.get('days'));
        return json(Object.assign(r, { text: reportText(r) }));
    }
    if (what === 'reviews') {
        const out = await allReviews(env);
        await showReviews(env, out);                                // opening the list puts right anything left on the website
        const rank = { waiting: 0, shown: 1, hidden: 2 };
        return json({ reviews: out.sort((a, b) => rank[a.state] - rank[b.state] || (a.at < b.at ? 1 : -1)) });
    }
    let body = {};
    try { body = await req.json(); } catch (e) { /* empty */ }
    if (what === 'review') {
        const id = String(body.id || ''), r = /^\d+$/.test(id) && await env.LICENCES.get('review:' + id, 'json');
        if (!r) return json({ error: 'review not found' }, 404);
        if (typeof body.free === 'boolean' && body.state === undefined) r.free = body.free;
        else if (REVIEW_STATES.includes(body.state)) r.state = body.state;
        else return json({ error: 'Bad request' }, 400);
        if (r.state === 'deleted') await env.LICENCES.delete('review:' + id); else await env.LICENCES.put('review:' + id, JSON.stringify(r));
        await showReviews(env, await allReviews(env), r);
        return json({ ok: true });
    }
    if (what === 'issue') {
        const fields = { email: String(body.email || '').toLowerCase(), note: String(body.note || ''), source: 'admin' };
        // the test copy only (TEST_SERVER = "1", no webhook points at it): a code tied to a Shopify order by hand,
        // by its id or its number (#1009 -> looked up in Shopify)
        if (env.TEST_SERVER === '1' && (body.order || body.orderName)) {
            let id = String(body.order || ''), name = String(body.orderName || '').replace(/[#\s]/g, '');
            if (!/^\d+$/.test(id) && name) {
                if (!shopOn(env)) return json({ error: 'Shopify is not set up here' }, 400);
                const d = await shopGql(env, 'query($q:String!){orders(first:1,query:$q){nodes{id name}}}', { q: 'name:#' + name });
                const o = d.orders.nodes[0];
                if (!o) return json({ error: 'no order #' + name }, 404);
                id = o.id.split('/').pop();
            }
            if (/^\d+$/.test(id)) Object.assign(fields, { order: id, orderName: name, source: 'test' });
        }
        const rec = await makeCode(env, fields);
        if (fields.order) await env.LICENCES.put('order:' + fields.order, rec.code);      // (test copy) so a refund finds it
        return json({ code: rec.code });
    }
    if (what === 'fulfil-activated') {
        if (!shopOn(env)) return json({ error: 'Shopify is not set up here (SHOP_DOMAIN, SHOPIFY_CLIENT_ID, SHOPIFY_CLIENT_SECRET)' }, 400);
        const res = { fulfilled: 0, already: 0, pending: 0, other: 0, errors: [] };
        let cursor;
        do {
            const page = await env.LICENCES.list({ prefix: 'code:', cursor });
            for (const k of page.keys) {
                const c = await env.LICENCES.get(k.name, 'json');
                if (!c || !c.order || !c.vin || c.revoked || c.fulfilled) continue;
                const out = await fulfilCode(env, c.code, true);
                if (out === 'done') res.fulfilled++;
                else if (out === 'already') res.already++;
                else if (out === 'pending' || out === 'failed') { res.pending++; const x = await getCode(env, c.code); res.errors.push('#' + (c.orderName || c.order) + ': ' + (x && x.fulfilError)); }
                else if (out) res.other++;
            }
            cursor = page.list_complete ? null : page.cursor;
        } while (cursor);
        return json(res);
    }
    const code = cleanCode(body.code), rec = code && await getCode(env, code);
    if (!rec) return json({ error: 'code not found' }, 404);
    if (what === 'fulfil') {
        if (!shopOn(env)) return json({ error: 'Shopify is not set up here' }, 400);
        if (!rec.order) return json({ error: 'this code is not from a Shopify order' }, 400);
        if (!rec.vin) return json({ error: 'this code is not on a car yet' }, 400);
        await fulfilCode(env, code, true);
        return json({ ok: true, code: await getCode(env, code) });
    }
    if (what === 'revoke') { rec.revoked = true; rec.offWhy = 'by hand'; }
    if (what === 'unrevoke') { rec.revoked = false; delete rec.offWhy; }
    if (what === 'reset') { rec.vin = null; rec.activated = null; }
    await putCode(env, rec);
    return json({ ok: true, code: rec });
}

export default {
    async fetch(req, env, ctx) {
        const url = new URL(req.url), p = url.pathname, m = req.method;
        try {
            if (m === 'GET' && p === '/') return await form(env);
            if (m === 'POST' && p === '/lookup') return await lookup(req, env);
            if (m === 'POST' && p === '/v1/activate') return await activate(req, env, ctx);
            if (m === 'POST' && p === '/v1/check') return await check(req, env);
            if (m === 'POST' && p === '/v1/lyrics') return await lyrics(req, env);
            if (p === '/v1/review' && m === 'OPTIONS') return cors(new Response(null, { status: 204 }));
            if (p === '/v1/review' && m === 'POST') return cors(await review(req, env, ctx));
            if (p === '/v1/reviews' && m === 'GET') return cors(await shownReviews(env));
            if (m === 'GET' && p === '/v1/public-key') return await new Response(await publicPem(env), { headers: { 'content-type': 'text/plain' } });
            if (m === 'POST' && p === '/shopify/orders-paid') return await ordersPaid(req, env);
            if (m === 'GET' && (p === '/admin' || p === '/admin/')) return await adminPage(env);
            if (p.indexOf('/admin/') === 0) return await admin(req, env, p.slice(7));
            return json({ error: 'not found' }, 404);
        } catch (e) {
            // the admin sees what went wrong (e.g. Shopify's answer); everyone else a plain message
            if (p.indexOf('/admin/') === 0 && isAdmin(req, env)) return json({ error: 'Server error: ' + String(e && e.message || e).slice(0, 300) }, 500);
            const fail = json({ error: 'Server error, try again shortly' }, 500);
            return p.indexOf('/v1/review') === 0 ? cors(fail) : fail;
        }
    },
    async scheduled(event, env, ctx) {
        ctx.waitUntil(fulfilPending(env).catch(() => {}));
        // refunds first: the day's report then doesn't list an order whose code has just been switched off
        ctx.waitUntil(refundsOff(env).catch(() => {}).then(() => dailyReport(env)).catch(() => {}));
    },
};
