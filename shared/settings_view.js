'use strict';
/**
 * settings_view.js - one app's settings seen as another engine's (Custom Clusters' HUD, Dec 5 2026).
 *
 * Custom Clusters runs the HUD engine too. The HUD's own settings live in the same settings file under "hud_" + key
 * (hud_hudLayout, hud_inSport, hud_hudX, ...; their labels start "HUD: "); the ones both share (units, clock, time zone,
 * redline, ...) are the cluster's. The view gives the HUD engine and its page the plain names: get / set / item /
 * onChange as the kit's Settings, a key it owns mapped to its "hud_" one, item() answering with the plain key and the
 * label without "HUD: ".
 *
 *   const view = settingsView(ctx.settings, 'hud_')
 *
 * The cluster's own theme choices (CLUSTER_ONLY) are never the HUD's: without a "hud_" one of its own, the HUD has none.
 *
 * Plain Node 8 (the car's 8.16.2).
 */
const CLUSTER_ONLY = ['inHybrid', 'inElectric'];

function settingsView(settings, prefix) {
    const not = (k) => CLUSTER_ONLY.indexOf(k) >= 0 && !settings.item(prefix + k);
    const own = (k) => !!settings.item(prefix + k);
    const real = (k) => (own(k) ? prefix + k : k);
    return {
        get schema() {
            return settings.schema.filter((s) => s.key.indexOf(prefix) === 0 || !settings.item(prefix + s.key)).filter((s) => !not(s.key)).map((s) => this.item(s.key.indexOf(prefix) === 0 ? s.key.slice(prefix.length) : s.key));
        },
        get(k) { return not(k) ? undefined : settings.get(real(k)); },
        set(k, v) { return settings.set(real(k), v); },
        item(k) {
            if (not(k)) return undefined;
            const s = settings.item(real(k));
            if (!s || !own(k)) return s;
            return Object.assign({}, s, { key: k, label: String(s.label || k).replace(/^HUD: /, '') });
        },
        display(k) { return settings.display ? settings.display(real(k)) : String(settings.get(real(k))); },
        cycle(k) { return settings.cycle ? settings.cycle(real(k)) : undefined; },
        onChange(fn) {
            settings.onChange((key, value) => {
                if (key.indexOf(prefix) === 0) fn(key.slice(prefix.length), value);
                else if (!own(key) && !not(key)) fn(key, value);
            });
        },
    };
}

module.exports = { settingsView };
