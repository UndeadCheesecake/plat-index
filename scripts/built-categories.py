#!/usr/bin/env python3
"""Which Inventory sub-tab each built Warframe, weapon and companion goes in, from WFCD
warframe-items (MIT).

Usage: built-categories.py <wfcd-json-dir> <out.json> [<masterables.json>]
  <wfcd-json-dir>: data/json of the @wfcd/items npm package.
  <masterables.json>: also write every item that gives mastery, name -> [sub-tab, mastery rank
      needed], for the Inventory tab's "Show missing". From WFCD's "masterable" flag, which comes
      from Digital Extremes' public export.

The scanner saves a built item (from the Sell screen or an Arsenal picker) by its name only, as a
"component": nothing in that says whether "Nyx Prime" is a Warframe or "Torid" a primary. The
Inventory tab looks the name up here.
"""
import json
import os
import sys

src, out = sys.argv[1], sys.argv[2]
master_out = sys.argv[3] if len(sys.argv) > 3 else None
FILES = {
    'Misc': None,
    'Warframes': 'warframe', 'Primary': 'primary', 'Secondary': 'secondary', 'Melee': 'melee',
    'Sentinels': 'companion', 'SentinelWeapons': 'companion', 'Pets': 'companion',
    'Archwing': 'archwing', 'Arch-Gun': 'archwing', 'Arch-Melee': 'archwing',
}
names = {}
masterables = {}
for f, cat in FILES.items():
    path = os.path.join(src, f + '.json')
    if not os.path.exists(path):
        continue
    for it in json.load(open(path, encoding='utf-8')):
        name = it.get('name')
        if not name:
            continue
        c = cat
        # Necramechs are listed with the Warframes; in the game they sit with Archwing.
        if it.get('productCategory') == 'MechSuits':
            c = 'archwing'
        # Misc holds Kitgun chambers and the like: only its masterable items count. A chamber
        # is a secondary in the Arsenal.
        if c is None:
            if not it.get('masterable'):
                continue
            c = 'secondary' if it.get('productCategory') == 'Pistols' else 'other'
        else:
            names.setdefault(name, c)
        if it.get('masterable'):
            masterables.setdefault(name, [c, it.get('masteryReq') or 0])
with open(out, 'w', encoding='utf-8') as fh:
    json.dump(dict(sorted(names.items())), fh, ensure_ascii=False, indent=0)
print(f'{len(names)} built items')
if master_out:
    with open(master_out, 'w', encoding='utf-8') as fh:
        json.dump(dict(sorted(masterables.items())), fh, ensure_ascii=False, indent=0)
    print(f'{len(masterables)} items that give mastery')
