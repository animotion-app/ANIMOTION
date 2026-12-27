# ANIMOTION activation

One code, one car. The repo is public, so anyone can install ANIMOTION from the MGU Store, but the app only draws once it is activated with a code. Codes come from the Shopify store (free or paid), one per order.

```
Shopify order paid ──webhook──▶ activation server ──▶ code ANIM-XXXX-XXXX (email, or the "find your code" page)
car: ANIMOTION opens ▶ activation screen ▶ code + the car's VIN ──▶ server ties the code to that VIN ──▶ signed licence
car keeps the licence, checks it with the public key built into the app ▶ works offline from then on (asks about once a day, when online, whether the code is still on)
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

## 5. Fulfilling orders when the car activates

When a code from a Shopify order is first tied to a car, the server marks **that order** fulfilled in Shopify. The code
already knows its own order (saved when the order was paid), so a customer with two orders, or a different email, can't
fulfil the wrong one. Codes made on the admin page have no order and are left alone. A reinstall, or a move to a new car
after "Free from its car", doesn't fulfil anything again.

The car never waits for Shopify: the order is fulfilled just after the car gets its licence. If Shopify fails, the code
shows **to fulfil** on the admin list and the hourly cron tries again (for three days; after that **FULFIL FAILED**, and
the admin page's **Fulfil this code's order** button tries once more). **Fulfil every activated order** catches up on
orders activated before this existed.

Setup (Shopify no longer gives a store a fixed token: the server swaps the app's ID and secret for a token each day):

1. Shopify admin → **Settings → Apps → Develop apps → Build apps in Dev Dashboard → Create app**, name it
   `ANIMOTION fulfilment`.
2. Its version: scopes `read_orders,write_merchant_managed_fulfillment_orders`, no app URL needed. Release it, then
   **Install** it on the store.
3. From the app's **Settings**, copy the **Client secret** into the Worker's **Settings → Variables and Secrets** as
   `SHOPIFY_CLIENT_SECRET` (secret). `SHOP_DOMAIN` and `SHOPIFY_CLIENT_ID` are in `wrangler.toml`.
4. Optional: `FULFIL_NOTIFY` = `1` (text) to have Shopify email the customer its "fulfilled" email.

**The test copy:** Worker `animotion-activate-test`, built from the **testing** branch, root `server/activation`,
deploy command `npx wrangler deploy --env test` (https://animotion-activate-test.abbas-03-aa.workers.dev). Its own code store (`LICENCES_TEST`), no webhook, and `TEST_SERVER`
lets its admin page make a code for a given order number to try fulfilling end to end.

## 6. Orders against codes: the report (growth playbook, Prompt 04)

Shopify's paid orders and refunds are the money's truth; this server's codes are the activation's truth. The report sets
one against the other. It only reads: it never changes an order or a code, and it shows codes and order numbers, never
emails or VINs.

- **On the admin page:** "Orders vs codes (last 30 days)". Or `GET /admin/report?days=30` with the admin key (1 to 60 days:
  Shopify's `read_orders` scope covers the last 60).
- **What it counts:** orders (paid, free, cancelled), money taken, refunded and net (in pence; set `VAT_RATE` = `20` to
  add a net-of-VAT figure), codes (from orders, made by hand, on a car, switched off), the activation rate and fulfilled orders.
- **Which cars:** each activation keeps the car's BMW model code (VIN letters 4 to 7, which say the model, not who owns it)
  and, when the app sends `ver`, the app's version. The report counts the cars still switched on by model code and by
  version; the admin list shows the model code next to each car. Codes activated before Dec 14 2026 get their model
  code from the VIN they already have. The whole VIN stays out of the report.
- **What it flags:**
  - `no-code`: a paid order with no code. The "Order payment" webhook may be down: check Shopify, then make the code by hand.
  - `refunded-active`: refunded or cancelled, but its code still works. Switch it off on the admin page.
  - `not-fulfilled`: on a car, but Shopify was never told. Use "Fulfil this code's order".
  - `unknown-order`: a code whose order isn't among the shop's orders (deleted, a test order, or another product).
- **Daily:** the hourly cron makes one report a day after `REPORT_HOUR` (UTC, default 7), keeps it as `report:latest`, and
  emails `ALERT_EMAIL` when something doesn't match (needs `RESEND_API_KEY` and `MAIL_FROM`). Nothing to fix, no email.

## 7. Buyers' reviews

The website's **/review** page sends a review here (`POST /v1/review`): stars, words, first name, car, and the order number and
checkout email to check it. Only an order whose code has been on a car can leave one, and one each: sending again replaces it.
The email is only used to find the order and isn't kept with the review.

- **Letting one through:** the admin page, **Reviews**: Show, Hide or Delete. Nothing shows on the website until you press Show;
  it is there within a minute or two, with no publishing. A review sent again waits again.
- **An email for each new one** goes to `ALERT_EMAIL` (needs `RESEND_API_KEY` and `MAIL_FROM`).
- **Fairness (UK law):** show poor reviews too. Hide one only for abuse, personal details, or not being about ANIMOTION, and
  never write one. If someone was given anything for a review, it has to say so.
- **Someone asks for theirs to go:** Delete removes it for good.
- `GET /v1/reviews` is what the website reads: stars, words, name, car and date, no order numbers or emails.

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

Switching a code off stops new activations, and stops the app in the car it is on (ANIMOTION 1.9.121 and newer): the car asks
about once a day while online (`POST /v1/check`) and goes back to BMW's own screens when it is next switched off. A car with
no internet, or an older version, keeps working. **Turn on** undoes it: the car notices within the hour.

**Refunds:** with `AUTO_OFF` = `1` (text) a full refund in Shopify switches that order's code off within the hour, once per
order (a code turned back on by hand stays on). A part refund changes nothing. Shopify only shows the server the last 60
days of orders: after refunding an older one, switch its code off here. The first run only notes the time, so refunds from
before it was turned on stay as they are.

## Tests

`node server/activation/test_check.mjs` asks the Worker with the car's own `shared/licence.js` (the daily check, refunds). `node server/activation/test.mjs` runs the Worker against an in-memory store and checks its licences with `shared/licence.js` (the car's check). `node server/activation/test_reviews.mjs` checks the reviews.

## Limits, honestly

The app is plain JavaScript in a public repo, so someone with root on their head unit could edit the check out. This stops codes being shared between cars, which is what matters for a shop; it isn't DRM.
