#!/usr/bin/env python3
"""Builds src/data/sabotageRewards.json: the reward tables behind Plat Farm's Sabotage cards.

Usage: sabotage-rewards.py <missionRewards.json> <out.json>
  <missionRewards.json>: https://raw.githubusercontent.com/WFCD/warframe-drop-data/gh-pages/data/missionRewards.json
  (DE's official drop tables, parsed by WFCD).
Resource caches 1, 2 and 3 give rotations A, B and C. Void Sabotage also gives a mission reward ("End");
Galilea (Archwing) has no caches, only that reward. The app hides a card whose Big Hit Run is under 15 p.
Left out after pricing them on 1 January 2027 (Big Hit Run about 5 p): Desdemona and Formido; the Reactor Sabotage nodes drop nothing warframe.market trades.
"""
import json, sys

# title, place shown on the card, planet key in the file
WANT = [
    ('Naeglar', 'Eris', 'Eris Mortem'),
    ('Cervantes', 'Earth', 'Earth'),
    ('Marduk', 'Void', 'Void'),
    ('Stribog', 'Void', 'Void'),
    ('Galilea', 'Jupiter', 'Jupiter'),
]


def table(rewards):
    """One entry per item: the file repeats an item that fills several slots."""
    out = {}
    for r in rewards:
        out[r['itemName']] = round(out.get(r['itemName'], 0) + float(r['chance']), 2)
    assert 99 < sum(out.values()) < 101, out
    return [{'name': n, 'chance': c} for n, c in out.items()]


missions = json.load(open(sys.argv[1]))['missionRewards']
tiers = []
for title, place, planet in WANT:
    caches = missions[planet].get(f'{title} (Caches)', {'rewards': {}})['rewards']
    rotations = {k: table(v) for k, v in caches.items()}
    assert list(rotations) in (['A', 'B', 'C'], []), title
    end = missions[planet].get(title)
    if end and end['gameMode'] == 'Sabotage':
        rotations['End'] = table(end['rewards'])
    assert rotations, title
    tiers.append({'id': title.lower(), 'title': title, 'sabotage': True, 'nodes': [f'{title} ({place})'], 'rotations': rotations})
json.dump(tiers, open(sys.argv[2], 'w'), indent=1, ensure_ascii=False)
print([(t['id'], {k: len(v) for k, v in t['rotations'].items()}) for t in tiers])
