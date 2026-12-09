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
 *   POST /v1/activate           { code, vin, app } -> { licence, sig } | { error }
 *   GET  /v1/public-key         the public key (PEM), to build into the app
 *   POST /shopify/orders-paid   Shopify webhook (HMAC checked with SHOPIFY_WEBHOOK_SECRET): one code per order
 *   POST /admin/issue           Bearer ADMIN_KEY; { email?, note? } -> { code }
 *   POST /admin/revoke          Bearer ADMIN_KEY; { code }
 *   POST /admin/reset           Bearer ADMIN_KEY; { code }: frees it from its car (the customer changed car)
 *   GET  /admin/list            Bearer ADMIN_KEY; every code
 *   POST /v1/lyrics             { licence, sig, track, artist, duration } -> { lrc, copyright, pixel, script, length, source }
 *                               | { error: 'off' | 'none' | ... }: timed lyrics from Musixmatch for an activated car (the
 *                               licence is checked here: signature, app, code not switched off). The API key stays here.
 *
 * Settings (wrangler.toml [vars] or the dashboard): APP_ID, SHOP_URL, SHOP_NAME, GUIDE_URL, PRODUCT_MATCH (optional: only orders
 * with a line whose title or SKU contains it get a code). Secrets: ADMIN_KEY, SHOPIFY_WEBHOOK_SECRET, and optionally
 * RESEND_API_KEY + MAIL_FROM to email the code, and MUSIXMATCH_API_KEY (a Musixmatch plan with subtitles, i.e. timed
 * lyrics) for /v1/lyrics; without it /v1/lyrics answers { error: 'off' } and the cars use LRCLIB alone.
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
/** A licence from a car checked: signed by this Worker, for this app, its code there and not switched off. -> payload | null */
async function licenceOk(env, licence, sig) {
    try {
        const bytes = unb64(String(licence || ''));
        await signingKey(env);                                        // made on first use
        const k = await env.LICENCES.get('key:signing', 'json');      // its public half: x, y without d
        const pub = await crypto.subtle.importKey('jwk', { kty: k.kty, crv: k.crv, x: k.x, y: k.y, ext: true },
            { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
        if (!(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, derToRaw(unb64(String(sig || ''))), bytes))) return null;
        const p = JSON.parse(new TextDecoder().decode(bytes));
        if (p.app !== (env.APP_ID || 'animotion')) return null;
        const rec = await getCode(env, p.code);
        if (!rec || rec.revoked || (rec.vin && rec.vin !== p.vin)) return null;
        return p;
    } catch (e) { return null; }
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

/* ---------- activation ---------- */
async function activate(req, env) {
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
    if (!rec.vin) { rec.vin = vin; rec.activated = new Date().toISOString(); }
    rec.lastSeen = new Date().toISOString();
    await putCode(env, rec);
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
    return page(env, '<h1>Codes</h1><p>Type the admin key, then pick what to do.</p>'
        + '<label for="k">Admin key</label><input id="k" type="password" autocomplete="current-password">'
        + '<label for="n">Note (for a new code)</label><input id="n" placeholder="my X3">'
        + '<button id="mk">Make a code</button>'
        + '<label for="c">Code (to reset or switch off)</label><input id="c" placeholder="ANIM-XXXX-XXXX">'
        + '<button id="rs" style="background:#2a1f4d">Free from its car</button><button id="rv" style="background:#2a1f4d">Switch off</button><button id="ur" style="background:#2a1f4d">Switch back on</button>'
        + '<button id="ls" style="background:#2a1f4d">List every code</button><div id="out" class="code" style="font-size:15px;text-align:left;white-space:pre-wrap;display:none"></div>'
        + '<script>(function(){var $=function(i){return document.getElementById(i)};var out=$("out");'
        + 'function show(t){out.style.display="block";out.textContent=t}'
        + 'function call(path,body){fetch("/admin/"+path,{method:body?"POST":"GET",headers:{authorization:"Bearer "+$("k").value,"content-type":"application/json"},body:body?JSON.stringify(body):undefined})'
        + '.then(function(r){return r.json()}).then(function(j){if(j.error)return show("Error: "+j.error);'
        + 'if(path==="issue")return show("New code: "+j.code);'
        + 'if(path==="list")return show(j.codes.map(function(c){return c.code+"  "+(c.revoked?"OFF ":"")+(c.vin?"car "+c.vin.slice(-6):"not used")+"  "+(c.orderName?"#"+c.orderName+" ":"")+(c.email||c.note||"")}).join("\\n")||"No codes yet");'
        + 'show("Done: "+j.code.code+(j.code.revoked?" is off":" is on")+(j.code.vin?", on car "+j.code.vin.slice(-6):", free"))}).catch(function(e){show("Error: "+e)})}'
        + '$("mk").onclick=function(){call("issue",{note:$("n").value})};'
        + '$("rs").onclick=function(){call("reset",{code:$("c").value})};'
        + '$("rv").onclick=function(){call("revoke",{code:$("c").value})};'
        + '$("ur").onclick=function(){call("unrevoke",{code:$("c").value})};'
        + '$("ls").onclick=function(){call("list")};})();</script>');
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
    let body = {};
    try { body = await req.json(); } catch (e) { /* empty */ }
    if (what === 'issue') {
        const rec = await makeCode(env, { email: String(body.email || '').toLowerCase(), note: String(body.note || ''), source: 'admin' });
        return json({ code: rec.code });
    }
    const code = cleanCode(body.code), rec = code && await getCode(env, code);
    if (!rec) return json({ error: 'code not found' }, 404);
    if (what === 'revoke') rec.revoked = true;
    if (what === 'unrevoke') rec.revoked = false;
    if (what === 'reset') { rec.vin = null; rec.activated = null; }
    await putCode(env, rec);
    return json({ ok: true, code: rec });
}

export default {
    async fetch(req, env) {
        const url = new URL(req.url), p = url.pathname, m = req.method;
        try {
            if (m === 'GET' && p === '/') return form(env);
            if (m === 'POST' && p === '/lookup') return lookup(req, env);
            if (m === 'POST' && p === '/v1/activate') return activate(req, env);
            if (m === 'POST' && p === '/v1/lyrics') return lyrics(req, env);
            if (m === 'GET' && p === '/v1/public-key') return new Response(await publicPem(env), { headers: { 'content-type': 'text/plain' } });
            if (m === 'POST' && p === '/shopify/orders-paid') return ordersPaid(req, env);
            if (m === 'GET' && (p === '/admin' || p === '/admin/')) return adminPage(env);
            if (p.indexOf('/admin/') === 0) return admin(req, env, p.slice(7));
            return json({ error: 'not found' }, 404);
        } catch (e) {
            return json({ error: 'Server error, try again shortly' }, 500);
        }
    },
};
