#!/usr/bin/env python3
"""Builds src/data/farmDrops.json: the drop tables behind the Eidolon card's Tri-cap view.

Usage: farm-drops.py <all.slim.json> <out.json>
  <all.slim.json>: https://raw.githubusercontent.com/WFCD/warframe-drop-data/main/data/all.slim.json
  (DE's official drop tables, parsed by WFCD).
Each table keeps every reward with its percent chance; the app leaves out what warframe.market
doesn't trade, so untradable rewards (Endo, sculptures, shards) simply count for nothing.
"""
import json, sys

rows = json.load(open(sys.argv[1]))
tables = {}
for r in rows:
    if r.get('chance') is None:
        continue
    tables.setdefault(r['place'], []).append({'name': r['item'], 'chance': round(float(r['chance']), 2)})

WANT = [
    'Eidolon Teralyst (Capture)', 'Eidolon Gantulyst (Capture)', 'Eidolon Hydrolyst (Capture)',
]
out = {}
for place in WANT:
    t = tables[place]
    total = sum(x['chance'] for x in t)
    assert 0 < total <= 100.5, (place, total)
    out[place] = sorted(t, key=lambda x: -x['chance'])
json.dump(out, open(sys.argv[2], 'w'), indent=1, ensure_ascii=False)
print({k: round(sum(x['chance'] for x in v), 2) for k, v in out.items()})
