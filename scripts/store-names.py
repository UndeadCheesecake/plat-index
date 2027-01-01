#!/usr/bin/env python3
"""Builds src/data/storeNames.json: the English name of everything a trader in the world state can sell.

Usage: store-names.py <export-plus-dir> <out.json>
  <export-plus-dir>: the warframe-public-export-plus npm package (MIT; Digital Extremes' Public
      Export with names).

The game's world state lists Baro's stock by path only ("/Lotus/StoreItems/Upgrades/Skins/Scarves/
SolsticeBaroCape"). Names are grouped by folder, {folder: {last part: name}}, which is half the
size of full paths. Run it again after a game update, so new items get their names.
"""
import json, os, re, sys

src, out = sys.argv[1:3]


def load(name):
    with open(os.path.join(src, name + '.json'), encoding='utf-8') as fh:
        return json.load(fh)


EN = load('dict.en')


def clean(name):
    """'<ARCHWING> Odonata' is Odonata; 'FASS FLOOF' is Fass Floof."""
    name = re.sub(r'^<[^>]*>\s*', '', name).strip()
    if name.isupper() and len(name) > 4 and ' ' in name:
        name = ' '.join('-'.join(p.capitalize() for p in w.split('-')) for w in name.split(' '))
    return name


names = {}
for table in ('ExportCustoms', 'ExportFlavour', 'ExportResources', 'ExportUpgrades', 'ExportWeapons', 'ExportWarframes',
              'ExportSentinels', 'ExportGear', 'ExportKeys', 'ExportArcanes', 'ExportBoosterPacks', 'ExportBoosters'):
    for path, v in load(table).items():
        # A key with no English text is an unreleased or internal item.
        name = clean(EN.get(v.get('name') or '', ''))
        if not name:
            continue
        # The game calls a palette only "Eminence".
        if 'ColourPicker' in path and not re.search(r'palette|colou?rs?$', name, re.I):
            name += ' Color Palette'
        names[path] = name

for path, v in load('ExportRelics').items():
    # Traders sell relics intact; the other three refinements would only repeat the name.
    if v.get('quality') == 'VPQ_BRONZE':
        names[path] = f"{v['era']} {v['category']} Relic"

for path, v in load('ExportRecipes').items():
    if v.get('resultType') in names:
        names[path] = f"{names[v['resultType']]} Blueprint"

tree = {}
for path, name in sorted(names.items()):
    folder, leaf = path.rsplit('/', 1)
    tree.setdefault(folder, {})[leaf] = name
with open(out, 'w', encoding='utf-8') as fh:
    json.dump(tree, fh, ensure_ascii=False, separators=(',', ':'))
    fh.write('\n')
print(f'{len(names)} names in {len(tree)} folders')
