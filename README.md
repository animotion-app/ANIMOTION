# Wrong branch: ANIMOTION is on own-pack

**This is the `main` branch. It holds ANIMOTION's activation server, not the app.** Installing from here only gives you a red page with these steps.

1. On the car's centre screen open the **MGU Store**, then **Sources**.
2. Open **animotion-app/ANIMOTION** and press **Remove**. This only removes the source: do not uninstall ANIMOTION.
3. Press **Add source** and type `animotion-app/ANIMOTION`.
4. Choose **Branch**, then **own-pack** (not main, and not testing).
5. Open **ANIMOTION** in the Store and press **Update** (or **Install**). Your activation stays on the car.

New here? See the [own-pack branch](https://github.com/animotion-app/ANIMOTION/tree/own-pack) and [animotionapp.co.uk](https://animotionapp.co.uk).

## For development

- `server/activation/`: the activation server. Cloudflare builds it from this branch: a merge into main deploys it.
- `apps/custom_allinone/`: the page above, under the app's id, so a car that installed the app from here gets it as an update. **Never put the app itself back here.** Its version stays below own-pack's.
- `kit/`: what that page is built with, as on own-pack.
- The rest (`shared/`, `tools/`, `bench/`, `docs/`, `art-src/`) is from early December and not used here, apart from `shared/licence.js`, which the server's tests read.
