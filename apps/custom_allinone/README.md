# ANIMOTION

<img src="icon.png" width="72" align="left" alt="ANIMOTION icon">

The cluster and the HUD in one app (first called All-in-One; it took over from Custom Clusters and Custom HUDs, Dec 5 2026).

- **Cluster themes:** Mario, Game Boi, Game Boi Charizard, Beerus Space, Batman, SpiderMan, or BMW's own dash (with your picture, or in a colour of your choice). Each theme can change with the drive mode.
- **HUD layouts:** Mario, Game Boi, Game Boi Charizard and Beerus Space (each with a rev bar in Sport), Batman (the emblem, speed and gear), SpiderMan (the spider logo, speed and gear; a rev bar in Sport), Showcase (your picture or clip) and the Lyric HUD. With "HUD: Match the cluster theme" on (the default), the HUD shows the layout that goes with the cluster theme, and its Sport version in Sport. Picking a HUD layout yourself turns the matching off until the app next starts.
- **BC button:** a short press opens or closes the Waze window in the cluster theme (Game Boi and Game Boi Charizard widen to make room); held, the next theme.
- **Categories:** All, Anime (Beerus Space), Game Boi (Game Boi, Game Boi Charizard) Games (Mario) and Heroes (Batman, SpiderMan), chips on the Themes and HUD layouts tabs (`CATS` in main.js).
- **Activation:** one code per car (`shared/licence.js`, `shared/activate_page.js`, server in `server/activation/`). Off until `shared/licence_config.js` names the server and its key.
- **Screens:** the centre-screen designs (Beerus Space, Mario, Batman, SpiderMan, Game Boi, Game Boi Charizard, Pocket Dash, Showcase; they were Custom Screens), a tab on the page; a tap opens one across the screen, Menu (top left) comes back (`shared/screens_tab.js`).
- **The page:** the cluster's tabs (themes, HUD, screens, BMW colour, map, phone, settings); the HUD tab opens the HUD's own (layouts, position, colours, phone, settings), and its Cluster tab goes back.

Data: `hud/` the cluster's layouts, fonts, art and previews, `hudw/` the HUD's (each packed by the build). The two engines run side by side (`main.js`); the HUD's own settings are `hud_` + key in the one settings file (`shared/settings_view.js`).
