# All-in-One (test)

The cluster and the HUD in one app, tried with **Game Boi Charizard** first.

- **The HUD follows the cluster.** With "HUD: Match the cluster theme" on (the default), the HUD shows the layout that goes with the cluster theme, and its Sport version in Sport. Picking a HUD layout yourself turns the matching off.
- **One page.** The HUD tab on the cluster's page opens the HUD's own page (layouts, position, colours, settings); its Cluster tab goes back.
- **No clash.** While this app draws the cluster or the HUD, Custom Clusters and Custom HUDs step aside on that one, and come back when it stops.

`apps/custom_allinone/app.json` is written by `tools/gen_allinone.py` from Custom Clusters' and Custom HUDs' app.json: add themes to `THEMES` / `HUDS` there and run it again. The data folders come from those two apps at build time ("packs").
