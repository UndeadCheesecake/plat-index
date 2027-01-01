#!/usr/bin/env python3
"""Extra names for the inventory scanner, from WFCD warframe-items (MIT).

Usage: scan-extra.py <wfcd-json-dir> <out.json>
  <wfcd-json-dir>: data/json of the @wfcd/items npm package.

WFCD names a part by itself ("Barrel", "Chassis"); a tile shows it with its item's name in front
("Miter Barrel", "Nekros Chassis Blueprint"). This writes every part both ways, built and as a
blueprint, every craftable item's blueprint, and the built items themselves ("Gotva Prime"),
which can be in the inventory but can't be traded.
"""
import json
import os
import sys

src, out = sys.argv[1], sys.argv[2]
CATEGORIES = ['Warframes', 'Primary', 'Secondary', 'Melee', 'Archwing', 'Arch-Gun', 'Arch-Melee', 'Sentinels',
              'SentinelWeapons', 'Pets', 'Gear', 'Misc', 'Resources']


def load(name):
    path = os.path.join(src, name + '.json')
    return json.load(open(path, encoding='utf-8')) if os.path.exists(path) else []


parent_name = {}
built = set()
blueprints = set()
for cat in CATEGORIES:
    for it in load(cat):
        name, unique = it.get('name'), it.get('uniqueName')
        if not name or not unique:
            continue
        parent_name[unique] = name
        comps = it.get('components') or []
        if cat not in ('Gear', 'Misc', 'Resources'):
            built.add(name)
        if comps:
            blueprints.add(f'{name} Blueprint')

parts = set()
for c in load('Components'):
    name = c.get('name')
    if not name or name == 'Blueprint':
        continue
    for p in c.get('parentUniqueNames') or []:
        parent = parent_name.get(p)
        if not parent or name.startswith(parent):
            continue
        parts.add(f'{parent} {name}')
for p in list(parts):
    blueprints.add(f'{p} Blueprint')

with open(out, 'w', encoding='utf-8') as fh:
    json.dump({'component': sorted(parts | built), 'blueprint': sorted(blueprints)}, fh, ensure_ascii=False, indent=0)
print(f'{len(parts)} parts, {len(built)} built items, {len(blueprints)} blueprints')
