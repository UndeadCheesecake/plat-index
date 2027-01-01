#!/usr/bin/env python3
"""Builds src/data/gameNames.json: the English text the app needs to read the game's own world state.

Usage: game-names.py <worldstate-data-dir> <export-plus-dir> <storeNames.json> <out.json>
  <worldstate-data-dir>: the warframe-worldstate-data npm package (MIT; WFCD).
  <export-plus-dir>: the warframe-public-export-plus npm package (MIT; Digital Extremes' Public
      Export with names).
  <storeNames.json>: the output of store-names.py. Names already in it are left out here.

The game sends codes and paths ("SORTIE_BOSS_NEF", "/Lotus/Types/Items/Research/ChemComponent").
Run it again after a game update, right after store-names.py, so new things get their names.

  text      {path or code, lower case: name, or [name, description]}
  factions, syndicates, bosses, modifiers: {code: name or [name, more]}
  steelPath Teshin's eight weekly honors and what he always sells
  jobs      {reward table: [labels]} for the Cetus, Orb Vallis, Cambion Drift and event bounties
"""
import json, os, re, sys

wsdata, export, store_file, out = sys.argv[1:5]


def load(*path):
    with open(os.path.join(*path), encoding='utf-8') as fh:
        return json.load(fh)


def ws(name):
    return load(wsdata, 'dist', 'data', name + '.json')


EN = load(export, 'dict.en.json')
STORE = load(store_file)


def store_name(path):
    folder, _, leaf = path.replace('/Lotus/StoreItems/', '/Lotus/').rpartition('/')
    return STORE.get(folder, {}).get(leaf)


KNOWN = {f'{folder}/{leaf}'.lower() for folder, leaves in STORE.items() for leaf in leaves}

# Never in a section the app shows.
SKIP = re.compile(r'^/lotus/(storeitems/levels|types/enemies|language/(alerts/tutorial|messages))/')
text = {}
for key, v in ws('languages').items():
    low = key.lower()
    if SKIP.match(low) or not v.get('value'):
        continue
    desc = v.get('desc')
    # The Public Export's name, in storeNames.json, is the game's own and newer.
    if not desc and low.replace('/lotus/storeitems/', '/lotus/') in KNOWN:
        continue
    text[low] = [v['value'], desc] if desc else v['value']

for path, v in load(export, 'ExportBundles.json').items():
    name = EN.get(v.get('name') or '')
    if name and path.lower() not in text:
        text[path.lower()] = name

RELICS = load(export, 'ExportRelics.json')
QUALITY = {'VPQ_SILVER': 'Exceptional', 'VPQ_GOLD': 'Flawless', 'VPQ_PLATINUM': 'Radiant'}
FUSION = load(export, 'ExportFusionBundles.json')


def reward_label(item):
    """'100 Cryotic', '1,500 Credits', 'Lith C5 Relic (Radiant)'; None when it has no name."""
    path, count = item['type'].replace('/Lotus/StoreItems/', '/Lotus/'), item.get('itemCount') or 1
    credits = re.search(r'/Credits/(\d+)Credits$', path)
    if credits:
        return f'{int(credits[1]) * count:,} Credits'
    if path in FUSION:
        return f"{FUSION[path]['fusionPoints'] * count:,} Endo"
    relic = RELICS.get(path)
    if relic and relic.get('quality') in QUALITY:
        name = f"{relic['era']} {relic['category']} Relic ({QUALITY[relic['quality']]})"
    else:
        known = text.get(item['type'].lower()) or text.get(path.lower())
        name = store_name(path) or (known[0] if isinstance(known, list) else known)
    if not name:
        print('no name:', path, file=sys.stderr)
        return None
    return f'{count:,}x {name}' if count > 1 else name


jobs = {}
for path, rotations in load(export, 'ExportRewards.json').items():
    if not re.search(r'^/Lotus/.*/(EidolonJob|VenusJob|Deimos)MissionRewards/', path):
        continue
    labels = [reward_label(i) for stage in rotations for i in stage]
    jobs[path] = list(dict.fromkeys(x for x in labels if x))

sortie = ws('sortieData')
steel = ws('steelPath')
data = {
    'text': dict(sorted(text.items())),
    'factions': {k: v['value'] for k, v in ws('factionsData').items()},
    'syndicates': {k: v['name'] for k, v in ws('syndicatesData').items()},
    'bosses': {k: [v['name'], v['faction']] for k, v in sortie['bosses'].items()},
    'modifiers': {k: [v, sortie['modifierDescriptions'].get(k, '')] for k, v in sortie['modifierTypes'].items()},
    'steelPath': {'rotation': steel['rotation'], 'evergreen': steel['evergreen']},
    'jobs': dict(sorted(jobs.items())),
}
with open(out, 'w', encoding='utf-8') as fh:
    json.dump(data, fh, ensure_ascii=False, separators=(',', ':'))
    fh.write('\n')
print({k: len(v) for k, v in data.items()}, os.path.getsize(out), 'bytes')
