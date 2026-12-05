#!/usr/bin/env python3
"""
Writes apps/custom_allinone/app.json: the all-in-one app, the cluster and the HUD in one app (Dec 5 2026), from
apps/custom_clusters/app.json and apps/custom_huds/app.json.

  - the cluster's settings as they are, its theme choices cut to THEMES (Off, BMW's own, first);
  - the HUD's own settings as "hud_" + key, labels "HUD: ...", its layout choices cut to HUDS; the settings both apps
    have (units, clock, redline, ...) once, the cluster's; two more: hud_on (the HUD from this app) and hud_follow
    (the HUD matches the cluster theme);
  - both apps' signals and shared code (and settings_view.js); the data folders from the two apps ("packs": hud/ the
    cluster's, hudw/ the HUD's, so nothing is copied in the repo);
  - config: the cluster's with "merged": true, and "hud": the HUD's with "merged": true.

    python3 tools/gen_allinone.py            (edit THEMES / HUDS to add themes)
"""
import json, os

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
THEMES = ['gbc']          # cluster themes in the test app (the rest once it works on the car)
HUDS = ['gbc']            # HUD layouts in it
HUD_OWN = ['hudLayout', 'byMode', 'inComfort', 'inSport', 'inEco', 'hudTheme', 'dayTheme', 'hudX', 'hudY', 'hudScale',
           'showClock', 'showOil', 'showCoolant', 'showBoost', 'navDirections']
VERSION = '0.2.0'

def load(app):
    return json.load(open(os.path.join(ROOT, 'apps', app, 'app.json'), encoding='utf-8'))

def cut(item, keep):
    """A theme choice cut to keep (and Off / Same); the default the first kept theme if it isn't there."""
    item = dict(item)
    item['options'] = [o for o in item['options'] if o[0] in ('off', 'same') or o[0] in keep]
    if item['default'] not in [o[0] for o in item['options']]:
        item['default'] = keep[0]
    return item

cl, hu = load('custom_clusters'), load('custom_huds')
LAYOUT_KEYS = ('hudLayout', 'inComfort', 'inSport', 'inEco', 'inHybrid', 'inElectric')
settings = []
for s in cl['settings']:
    settings.append(cut(s, THEMES) if s['key'] in LAYOUT_KEYS else s)
settings.append({'key': 'hud_on', 'label': 'HUD: Show the HUD from this app', 'type': 'bool', 'default': True})
settings.append({'key': 'hud_follow', 'label': 'HUD: Match the cluster theme', 'type': 'bool', 'default': True})
for s in hu['settings']:
    if s['key'] not in HUD_OWN:
        continue
    s = cut(s, HUDS) if s['key'] in LAYOUT_KEYS else dict(s)
    s['key'] = 'hud_' + s['key']
    s['label'] = 'HUD: ' + s.get('label', s['key'])
    settings.append(s)

signals = json.loads(json.dumps(cl['signals']))
for iface, fields in hu['signals'].items():
    mine = signals.setdefault(iface, {})
    for f, v in fields.items():
        mine.setdefault(f, v)
shared = list(cl['shared'])
for f in hu['shared'] + ['settings_view.js']:
    if f not in shared:
        shared.append(f)

config = json.loads(json.dumps(cl['config']))
config['merged'] = True
config.pop('yieldToMerged', None)
config['hud'] = json.loads(json.dumps(hu['config']))
config['hud']['merged'] = True

app = {
    'id': 'custom_allinone',
    'title': 'All-in-One (test)',
    'description': 'Test of the cluster and the HUD in one app: Game Boi Charizard on the cluster and its HUD, which follows the cluster theme and swaps Comfort / Sport by itself. The HUD has its own tab on the page. While it draws, Custom Clusters and Custom HUDs step aside.',
    'version': VERSION,
    'internet': True,
    'maxDiskUsage': max(cl['maxDiskUsage'], hu['maxDiskUsage']),
    'vendor': cl['vendor'],
    'loggingId': 'CAI1',
    'autostart': True,
    'iconGlyph': 'CAI',
    'shared': shared,
    'packs': {'hud': 'apps/custom_clusters/hud', 'hudw': 'apps/custom_huds/hud'},
    'signals': signals,
    'screens': [{'name': 'MAIN', 'kind': 'canvas', 'title': 'All-in-One', 'buttons': [['BTN_SETTINGS', 'All settings']]}],
    'settings': settings,
    'config': config,
}
out = os.path.join(ROOT, 'apps', 'custom_allinone', 'app.json')
json.dump(app, open(out, 'w', encoding='utf-8', newline='\n'), indent=2, ensure_ascii=False)
open(out, 'a').write('\n')
print('app.json: %d settings, %d interfaces, %d shared files' % (len(settings), len(signals), len(shared)))
