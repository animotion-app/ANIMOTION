# ANIMOTION activation

One code, one car. The repo is public, so anyone can install ANIMOTION from the MGU Store, but the app only draws once it is activated with a code. Codes come from the Shopify store (free or paid), one per order.

```
Shopify order paid ──webhook──▶ activation server ──▶ code ANIM-XXXX-XXXX (email, or the "find your code" page)
car: ANIMOTION opens ▶ activation screen ▶ code + the car's VIN ──▶ server ties the code to that VIN ──▶ signed licence
car keeps the licence, checks it with the public key built into the app ▶ works offline from then on
```

- **Server:** `worker.js`, a Cloudflare Worker with one KV store. Free plan is plenty.
- **App:** `shared/licence.js` (VIN, activation, the check), `shared/activate_page.js` (the screen), `shared/licence_config.js` (server address and public key). While `licence_config.js` is empty the check is off.
- **Signing key:** made by the Worker the first time it is needed and kept in its KV store. It never leaves Cloudflare and is not in this repo. The app only has the public half.

## 1. Put the server on Cloudflare

Live setup (Dec 8 2026): the Worker `animotion-activate` builds from this repo, branch **main** (not the repo's default branch), path `server/activation`, deploy command `npx wrangler deploy`. A merge into main redeploys it.

1. Make a free account at cloudflare.com.
2. **Workers & Pages → Create → Create Worker**, name it `animotion-activate`, Deploy, then **Edit code**: replace everything with `worker.js` and Deploy.
3. **Storage & Databases → KV → Create**: name it `LICENCES`.
4. The Worker's **Settings → Bindings → Add → KV namespace**: variable name `LICENCES`, the namespace `LICENCES`.
5. **Settings → Variables and Secrets**, add:
   - `APP_ID` = `animotion` (text)
   - `SHOP_NAME` = `ANIMOTION` (text)
   - `SHOP_URL` = your Shopify product page (text)
   - `ADMIN_KEY` (secret): a long random password only you know. It lets you make and switch off codes.
   - `SHOPIFY_WEBHOOK_SECRET` (secret): from step 2 below.
6. Open `https://animotion-activate.<you>.workers.dev/` — the "find your code" page should show.

Or from a computer with Node: `npx wrangler kv namespace create LICENCES`, put the id in `wrangler.toml`, `npx wrangler secret put ADMIN_KEY`, `npx wrangler secret put SHOPIFY_WEBHOOK_SECRET`, `npx wrangler deploy`.

## 2. Connect Shopify

1. Make the ANIMOTION product (price £0 for free, or a price).
2. **Settings → Notifications → Webhooks → Create webhook**: event **Order payment**, format JSON, URL `https://animotion-activate.<you>.workers.dev/shopify/orders-paid`. Save.
3. Shopify shows a signing secret above the webhook list ("Your webhooks will be signed with ..."): put that in the Worker as `SHOPIFY_WEBHOOK_SECRET`.
4. **Settings → Notifications → Order confirmation → Edit code**: add a line such as
   `Your ANIMOTION activation code: https://animotion-activate.<you>.workers.dev/ (enter order {{ order_name }} and your email)`.
5. If the shop sells other things too, set `PRODUCT_MATCH` (text) to a word in the product title or SKU, e.g. `ANIMOTION`, so only those orders get a code.
6. Optional, to email the code straight away: a free resend.com account, `RESEND_API_KEY` (secret) and `MAIL_FROM` (text, e.g. `ANIMOTION <codes@yourdomain.com>`).

## 3. Build the key into the app

Open `https://animotion-activate.<you>.workers.dev/v1/public-key` and put it, with the host, into `shared/licence_config.js`:

```js
HOST: 'animotion-activate.<you>.workers.dev',
SHOP_URL: 'https://your-shop/products/animotion',
PUBLIC_KEY: '-----BEGIN PUBLIC KEY-----\nMFkw...\n-----END PUBLIC KEY-----\n',
```

Bump the app's version and release. From that version on every car shows the activation screen until it has a code. **Make your own code first** (below) so your car keeps working.

## 4. Lyrics from Musixmatch (the Lyric HUD)

The Lyric HUD asks this server for timed lyrics first (`POST /v1/lyrics` with the car's licence: only activated cars get an
answer), and LRCLIB after it. The server asks Musixmatch with its key, which stays here: never put it in the app or this
repo, which is public.

1. Get a Musixmatch API plan that includes **subtitles** (timed lyrics): developer.musixmatch.com. The free plan has
   lyrics excerpts only, no subtitles; timed lyrics need a commercial plan.
2. The Worker's **Settings → Variables and Secrets → Add**: `MUSIXMATCH_API_KEY` (secret), your key. Or
   `npx wrangler secret put MUSIXMATCH_API_KEY`.
3. That's it: within the hour every activated car with the Lyric HUD uses it (a car that found the key missing tries
   again after an hour). Without the key, or when the plan's limit is reached, the cars use LRCLIB alone.

Musixmatch's terms, as the app follows them: nothing is stored on the server, the car keeps their lyrics only for the song
playing, calls the tracking pixel each time they show, and the HUD credits them ("LYRICS BY MUSIXMATCH" in turn with the
song). Check your plan's own terms too.

The Worker builds from the repo's **main** branch: merge this change into main as well as own-pack.

## Managing codes

Easiest: open `https://animotion-activate.abbas-03-aa.workers.dev/admin` (works on a phone), type the admin key, and make, list, free or switch off codes.

Or with curl. All admin calls need `Authorization: Bearer <ADMIN_KEY>`.

```sh
W=https://animotion-activate.<you>.workers.dev; K=your-admin-key
curl -X POST $W/admin/issue  -H "Authorization: Bearer $K" -d '{"note":"my X3"}'      # a new code (your car, giveaways)
curl -X POST $W/admin/reset  -H "Authorization: Bearer $K" -d '{"code":"ANIM-XXXX-XXXX"}'  # customer changed car
curl -X POST $W/admin/revoke -H "Authorization: Bearer $K" -d '{"code":"ANIM-XXXX-XXXX"}'  # switch a code off
curl       $W/admin/list     -H "Authorization: Bearer $K"                               # every code
```

A revoked code stops new activations. A car that already activated keeps working offline (it has its licence); a reinstall would need the code again.

## Tests

`node server/activation/test.mjs` runs the Worker against an in-memory store and checks its licences with `shared/licence.js` (the car's check).

## Limits, honestly

The app is plain JavaScript in a public repo, so someone with root on their head unit could edit the check out. This stops codes being shared between cars, which is what matters for a shop; it isn't DRM.
