# ANIMOTION Arcade: game rooms

The phones and the car meet in a **game room** on the internet, so a phone can be on any network (mobile data, the
car's hotspot, anything). One Cloudflare Worker, one Durable Object per room. Development only for now: the worker is
**`animotion-arcade-dev`**, separate from the activation server, built from the **`testing`** branch (it was `arcade` until Dec 13 2026, when the Arcade moved into `testing`).

```
phone (controller page, WebSocket) ──▶ room (Durable Object) ──▶ car (kept-open stream)
car ──POST /send──▶ room ──▶ phones (what each phone shows: the lobby, steering, the drawing pad, the results)
(Arcade 0.10.7: both of the car's ways on one kept-open WebSocket, /cws, when the server has it; /car and /send otherwise)
```

- `worker.js`: the routes and the Durable Object (`ArcadeRoom`). `room.js`: the room's logic with no Cloudflare in it
  (the bench runs the same code). `phone.html`: the controller page phones open from the QR code.
- A room is 8 letters and digits (40 random bits); the car holds its secret key, so only the car can read or send for
  its room. The car keeps its room (`data/room.json`), so a code scanned yesterday still works; "New code" on the
  car's screen makes a fresh one. A room nobody uses for 6 hours is deleted.
- Up to four phones. A phone that reloads or drops gets its slot back (it keeps an id in the browser); a slot whose
  phone has been gone over a minute goes to a newcomer when the room is full.
- Nothing personal is kept: names typed on the phones and game moves, in memory while the room is in use.

## Put it on Cloudflare (once)

Like the activation worker, it builds straight from this repo:

1. Cloudflare dashboard, **Workers & Pages → Create → Import a repository**: `animotion-app/ANIMOTION`.
2. Project name **`animotion-arcade-dev`**; production branch **`testing`**; root directory **`server/arcade`**; build watch path
   `server/arcade/*` (so ANIMOTION's pushes to `testing` don't redeploy it, which would drop phones mid-game);
   deploy command `npx wrangler deploy`. Deploy.
3. That's all: `wrangler.toml` makes the Durable Object (SQLite-backed, on the free plan), no keys or secrets needed.
4. Check: `https://animotion-arcade-dev.abbas-03-aa.workers.dev/` says "ANIMOTION Arcade rooms (development)".

The app looks for it at the address in `apps/animotion_arcade/app.json` (`config.arcade.host`). A push to
`testing` that changes `server/arcade/` redeploys it.

## Test on a computer

```sh
node server/arcade/test.mjs                                            # the room's logic
node --import ./bench/arcade_loader.mjs bench/arcade_relay.mjs         # this worker on http://localhost:8790
MGU_ARCADE_HOST=localhost:8790 node kit/tools/emu.js animotion_arcade  # the app, the car's screen at http://localhost:8077
```

Open the join address the car's screen shows (`http://localhost:8790/j/<room>`) in a few browser tabs, one per phone.
`ARCADE_LATENCY_MS=60` on the relay adds a mobile-data-like delay each way.
