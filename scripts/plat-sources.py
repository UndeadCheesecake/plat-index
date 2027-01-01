#!/usr/bin/env python3
"""Builds src/data/platSources.json for the Plat Farm tab.

Usage: plat-sources.py <export-dir> <market-items.json> <out.json>
  <export-dir>: ExportSyndicates, ExportBoosterPacks, ExportArcanes and dict.en .json from
    https://github.com/calamity-inc/warframe-public-export-plus (MIT)
  <market-items.json>: one download of https://api.warframe.market/v2/items
"""
import json, sys
ep, mkf, out = sys.argv[1], sys.argv[2], sys.argv[3]
L = lambda f: json.load(open(f"{ep}/{f}.json"))
S, B, A, D = L('ExportSyndicates'), L('ExportBoosterPacks'), L('ExportArcanes'), L('dict.en')
mk = json.load(open(mkf))['data']
gr = {x['gameRef']: x for x in mk if x.get('gameRef')}
strip = lambda u: u.replace('/StoreItems', '')

ORDER = ['CetusSyndicate', 'SolarisSyndicate', 'VoxSyndicate', 'QuillsSyndicate', 'EntratiSyndicate', 'NecraloidSyndicate',
         'EntratiLabSyndicate', 'ZarimanSyndicate', 'HexSyndicate', 'VentKidsSyndicate', 'LibrarySyndicate',
         'SteelMeridianSyndicate', 'ArbitersSyndicate', 'CephalonSudaSyndicate', 'PerrinSyndicate', 'RedVeilSyndicate', 'NewLokaSyndicate']
BAD = {'beacon', 'scene', 'pvp', 'archwing', 'necramech', 'component', 'emote'}
syn = []
for k in ORDER:
    s = S[k]
    best = {}
    for f in s.get('favours', []):
        x = gr.get(strip(f['storeItem']))
        if not x or BAD & set(x['tags']) or not f.get('standingCost'):
            continue
        cur = best.get(x['slug'])
        if not cur or f['standingCost'] < cur['standing']:
            best[x['slug']] = {'slug': x['slug'], 'standing': f['standingCost'], 'rank': f.get('requiredLevel', 0)}
    syn.append({'id': k.replace('Syndicate', '').lower(), 'name': D[s['name']], 'items': sorted(best.values(), key=lambda i: i['slug'])})

arc = []
for u, a in A.items():
    x = gr.get(u)
    if x and a.get('distillPointValue'):
        arc.append({'slug': x['slug'], 'rarity': a.get('rarity', '').lower(), 'vosfor': a['distillPointValue']})
arc.sort(key=lambda i: i['slug'])

packs = []
for k, p in B.items():
    if 'EntratiLabsArcanePack' not in k:
        continue
    w = p['rarityWeightsPerRoll']
    assert all(r == w[0] for r in w)
    items = []
    for c in p['components']:
        x = gr.get(strip(c['Item']))
        if x:
            items.append({'slug': x['slug'], 'rarity': c['Rarity'].lower()})
    packs.append({'id': k.split('EntratiLabsArcanePack')[1].lower(), 'name': D[p['name']], 'rolls': len(w),
                  'weights': {r.lower(): v for r, v in w[0].items() if v}, 'items': items})
packs.sort(key=lambda p: p['name'])
json.dump({'syndicates': syn, 'arcanes': arc, 'loid': {'vosfor': 200, 'credits': 50000, 'packs': packs}}, open(out, 'w'), separators=(',', ':'), ensure_ascii=False)
print(len(syn), sum(len(s['items']) for s in syn), len(arc), len(packs))
