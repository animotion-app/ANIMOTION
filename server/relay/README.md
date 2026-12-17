# ANIMOTION phone relay

The phone page (`docs/phone`, on GitHub Pages) and the car (`shared/relay.js`) meet here to pass pictures, clips, the
weather location and the logs, end to end encrypted (only the phone that scanned the car's code and the car hold the
key). It replaced the public ntfy.sh in ANIMOTION 1.9.100 (Dec 17 2026): ntfy.sh's per-address limits took nothing from
the owner's phone on mobile data, while the Arcade's own Cloudflare worker worked from the same phone.

- `worker.js`: the routes (the part of ntfy's API the page and the car use) and the Durable Object, one per channel
  (`RelayTopic`, SQLite-backed: on Cloudflare's free plan). The car's kept-open line is a hibernating WebSocket whose
  ping Cloudflare answers itself, so a car waiting for its phone costs nothing.
- Only channels named as the car names them (`cc` and 24 hex digits); messages kept 12 hours, at most 64 MB a channel.
- The car's QR link says which relay: `#2.` this one, `#1.` ntfy.sh (a car on ANIMOTION before 1.9.100).

## Put it on Cloudflare (once)

1. Cloudflare dashboard, **Workers & Pages → Create → Import a repository**: `animotion-app/ANIMOTION`.
2. Project name **`animotion-relay`**; production branch **`testing`**; root directory **`server/relay`**; build watch path
   `server/relay/*`; deploy command `npx wrangler deploy`. Deploy.
3. Check: `https://animotion-relay.abbas-03-aa.workers.dev/v1/health` says `{"healthy":true}`.

Set up Dec 17 2026 (preview builds off). A push to `testing` that changes `server/relay/` redeploys it.

The app and the page look for it at that address (`shared/relay.js` HOST, `docs/phone/index.html` OWN_RELAY).

## Test on a computer

```sh
node bench/relay_server.mjs                                   # this worker on http://localhost:8797
MGU_RELAY_HOST=localhost:8797 node bench/server.js            # the app, following it
```

Open the phone page with `?relay=http://localhost:8797#<the car's link>` (a copy whose CSP allows localhost:8797).
`MGU_RELAY_KIND=ntfy` with `bench/fake-ntfy.js` tests the old ntfy.sh path.
