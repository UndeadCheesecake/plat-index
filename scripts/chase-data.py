#!/usr/bin/env python3
"""Builds src/data/chaseData.json and src/data/scanNames.json: what the Chase tab knows about items.

Usage: chase-data.py <export-plus-dir> <wfcd-json-dir> <out-dir>
  <export-plus-dir>: the warframe-public-export-plus npm package (MIT; Digital Extremes' Public
      Export with names): recipes (ExportRecipes), what syndicates sell for how much standing
      (ExportSyndicates), and resources with the game's own text on where they are found.
  <wfcd-json-dir>:  data/json of the @wfcd/items npm package (MIT): where blueprints, parts,
      mods and arcanes drop, and which category an item is in.
Both come from the npm registry; nothing here is read from the Warframe wiki.

chaseData.json:
  items:     name -> {cat, credits, time, bp (standing or credits for the blueprint), parts}
             parts are [name, count]; a part that is itself crafted has an entry here too
             ("Baruuk Chassis"), so the tab can walk down to the resources.
  other:     name -> label: things with no recipe that can be chased (mods, arcanes, and
             weapons, Warframes and companions bought, traded or taken from a Lich).
  sources:   name -> ["where", ...]: where a blueprint, part, mod or arcane comes from, best first.
  resources: name -> {where, made?}: the game's text on where a resource is found, and for
             refined resources what they are made from.
scanNames.json: names the inventory scanner can match on the Resources, Blueprints and
  Components pages, which warframe.market's list (tradable items only) leaves out.
"""
import json, os, re, sys


# ---------------------------------------------------------------- inputs

wpe, wfcd, out_dir = sys.argv[1:4]


def export(name):
    return json.load(open(os.path.join(wpe, name + '.json'), encoding='utf-8'))


DICT = export('dict.en')


def clean(name):
    """'<ARCHWING> Odonata' is Odonata; 'ADRA MUTAGEN' is Adra Mutagen."""
    name = re.sub(r'^<[^>]*>\s*', '', name).strip()
    if name.isupper() and len(name) > 3:
        name = ' '.join('-'.join(p.capitalize() for p in w.split('-')) for w in name.split(' '))
    return name


# Every named thing in the export, by its path.
export_name, export_desc = {}, {}
for f in ('ExportResources', 'ExportWarframes', 'ExportWeapons', 'ExportRailjackWeapons', 'ExportSentinels', 'ExportUpgrades', 'ExportGear', 'ExportCustoms', 'ExportDrones', 'ExportKeys', 'ExportArcanes'):
    try:
        table = export(f)
    except FileNotFoundError:
        continue
    for path, v in table.items():
        if isinstance(v, dict) and v.get('name'):
            export_name[path] = clean(DICT.get(v['name'], v['name']))
            if v.get('description'):
                export_desc[path] = DICT.get(v['description'], '')
recipes_raw = export('ExportRecipes')
# What a syndicate sells, by store path: its standing price.
standing_of = {}
for syn in export('ExportSyndicates').values():
    for fav in syn.get('favours') or []:
        if fav.get('standingCost'):
            standing_of[fav['storeItem'].replace('/StoreItems/', '/')] = fav['standingCost']


def load(name):
    path = os.path.join(wfcd, name + '.json')
    return json.load(open(path, encoding='utf-8')) if os.path.exists(path) else []


CATS = {
    'Warframes': 'Warframe', 'Primary': 'Primary', 'Secondary': 'Secondary', 'Melee': 'Melee',
    'Archwing': 'Archwing', 'Arch-Gun': 'Arch-gun', 'Arch-Melee': 'Arch-melee', 'Sentinels': 'Sentinel',
    'SentinelWeapons': 'Sentinel weapon', 'Pets': 'Companion',
}
cat_of, unique = {}, {}
for f, label in CATS.items():
    for it in load(f):
        if it.get('name'):
            # Pets.json lists a companion's parts (Mutagens, Gyros) too: those are parts, not companions.
            if it.get('type') not in ('Pet Parts', 'Pet Resource'):
                cat_of.setdefault(it['name'], label)
            unique[it['uniqueName']] = it['name']

# Where blueprints and parts drop: WFCD's Components.json, joined to their item by uniqueName.
sources = {}


def add_source(name, where):
    # One line per place: a bounty's stages or a relic's refinements are the same place.
    lst = sources.setdefault(name, [])
    place = re.sub(r' \([0-9.]+%\)$', '', where)
    if all(re.sub(r' \([0-9.]+%\)$', '', w) != place for w in lst):
        lst.append(where)


# Relics that no longer drop: "Axi A1" -> vaulted.
vaulted = {}
for r in load('Relics'):
    m = re.match(r'^(Lith|Meso|Neo|Axi|Requiem|Vanguard) (\S+)', r.get('name', ''))
    if m:
        vaulted[f'{m.group(1)} {m.group(2)}'] = bool(r.get('vaulted'))

RARITY = {'Common': 'common', 'Uncommon': 'uncommon', 'Rare': 'rare'}


def drop_text(d):
    loc = d.get('location', '')
    chance = d.get('chance')
    m = re.match(r'^(Lith|Meso|Neo|Axi|Requiem|Vanguard) (\S+) Relic', loc)
    if m:
        # One line per relic, whatever its refinement; the part's rarity in it, and vaulted ones said so.
        base = f'{m.group(1)} {m.group(2)}'
        rarity = RARITY.get(d.get('rarity', ''), '')
        tail = ', '.join(x for x in (rarity, 'vaulted' if vaulted.get(base) else '') if x)
        return f'{base} Relic ({tail})' if tail else f'{base} Relic'
    if chance is not None and chance < 100:
        return f'{loc} ({chance:g}%)'
    return loc


def useful(d):
    # Conclave (PvP) reward tables list common resources; nobody farms Ferrite there.
    return '(Conclave)' not in d.get('location', '')


def ranked(drops):
    """Best sources first: sure things (shops, syndicates), relics that still drop, then by chance."""
    def key(d):
        c = d.get('chance') or 0
        m = re.match(r'^(Lith|Meso|Neo|Axi|Requiem|Vanguard) (\S+) Relic', d.get('location', ''))
        gone = bool(m and vaulted.get(f'{m.group(1)} {m.group(2)}'))
        intact = not (m and re.search(r'\((Exceptional|Flawless|Radiant)\)', d.get('location', '')))
        return (-(c >= 100), gone, not intact, -c)
    keep = [d for d in drops if useful(d)] or drops
    return sorted(keep, key=key)


for comp in load('Components'):
    parents = [unique.get(p) for p in comp.get('parentUniqueNames', [])]
    parents = [p for p in parents if p]
    if not parents or not comp.get('drops'):
        continue
    for parent in parents:
        part = comp['name']
        default = f'{parent} Blueprint' if part == 'Blueprint' else f'{parent} {part}'
        for d in ranked(comp['drops']):
            # The drop's own name says what drops: "Baruuk Chassis Blueprint" (a blueprint to
            # build the part) or "Nikana Prime Blade" (the part itself).
            got = re.sub(r'^\d+X ', '', d.get('type') or '')
            full = got if got.startswith(parent) else default
            if len(sources.get(full, [])) >= 8:
                continue
            add_source(full, drop_text(d))

for f in ('Mods', 'Arcanes', 'Resources', 'Misc', 'Fish'):
    for it in load(f):
        if it.get('name') and it.get('drops'):
            for d in ranked(it['drops']):
                if len(sources.get(it['name'], [])) >= 6:
                    break
                add_source(it['name'], drop_text(d))

# Syndicate offerings say "Vox Solaris, Hand": make that read "Vox Solaris rank Hand".
for name, lst in sources.items():
    sources[name] = [re.sub(r'^([A-Z][A-Za-z\' ]+), ([A-Z][A-Za-z\' :]+)$', r'\1 · \2', s) for s in lst]

# ---------------------------------------------------------------- recipes

# WFCD's price in platinum for a whole item in the in-game market.
market_of = {}
for f in CATS:
    for it in load(f):
        if it.get('name') and it.get('marketCost'):
            market_of[it['name']] = it['marketCost']

items, made_of = {}, {}
resource_table = export('ExportResources')
for path, r in recipes_raw.items():
    result = export_name.get(r.get('resultType'))
    if not result or not r.get('ingredients') or r.get('hidden'):
        continue
    parts = []
    for ing in r['ingredients']:
        name = export_name.get(ing['ItemType'])
        if not name:
            parts = None
            break
        parts.append([name, ing['ItemCount']])
    if not parts:
        continue
    if r['resultType'] in resource_table and '/Recipes/' not in r['resultType'] and resource_table[r['resultType']].get('productCategory') == 'MiscItems':
        # A refined resource ("Hespazym Alloy"): what it's made of, for the resource list.
        made_of.setdefault(result, (parts, r.get('num', 1)))
    if result in items:
        continue
    entry = {'credits': r.get('buildPrice', 0), 'time': r.get('buildTime', 0), 'parts': parts}
    if result in cat_of:
        entry['cat'] = cat_of[result]
    if standing_of.get(path):
        entry['bpStanding'] = standing_of[path]
    if r.get('creditsCost'):
        entry['bpCredits'] = r['creditsCost']
    if market_of.get(result):
        entry['market'] = market_of[result]
    items[result] = entry


# Only what can be chased or built on the way: equipment, gear and resources, and their parts all
# the way down (the export also has recipes for decorations, skins and the like).
resource_names = {export_name[p] for p, v in resource_table.items() if p in export_name and '/Recipes/' not in p and v.get('productCategory') == 'MiscItems'}
# Built things that are also listed as resources: Forma, adapters, Catalysts and Reactors.
built_extras = {it['name'] for it in load('Misc') if it.get('name') and (it.get('type') == 'Equipment Adapter' or re.match(r'Orokin (Catalyst|Reactor)$', it['name']))}
wanted = set(cat_of) | {it['name'] for it in load('Gear') if it.get('name')} | built_extras
keep_items, todo = set(), [n for n in items if n in wanted]
while todo:
    n = todo.pop()
    if n in keep_items:
        continue
    keep_items.add(n)
    # A refined resource (Hespazym Alloy) is a material, listed under resources with what it's made of.
    todo += [p for p, _ in items[n]['parts'] if p in items and p not in resource_names]
items = {n: e for n, e in items.items() if n in keep_items}

# Equipment newer than the export: WFCD's top-level recipe (its parts' own materials aren't known).
wfcd_name = dict(unique)
for f in ('Components', 'Resources', 'Misc', 'Gear'):
    for it in load(f):
        if it.get('uniqueName') and it.get('name'):
            wfcd_name.setdefault(it['uniqueName'], it['name'])
for f in CATS:
    for it in load(f):
        n = it.get('name')
        if not n or n in items or n not in cat_of or not it.get('components') or not it.get('buildPrice'):
            continue
        parts = []
        for c in it['components']:
            part = export_name.get(c['uniqueName']) or wfcd_name.get(c['uniqueName'])
            if not part or part == 'Blueprint':
                continue
            if not part.lower().startswith(n.lower()) and '/Recipes/' in c['uniqueName']:
                part = f'{n} {part}'
            parts.append([part, c.get('itemCount', 1)])
        if len(parts) >= 2:
            entry = {'credits': it.get('buildPrice', 0), 'time': it.get('buildTime', 0), 'parts': parts, 'cat': cat_of[n]}
            if it.get('marketCost'):
                entry['market'] = it['marketCost']
            items[n] = entry


def where_from(desc):
    """The game's text on where a resource is found: the paragraph after its description."""
    paras = [p.strip() for p in desc.replace('\r', '').split('\n') if p.strip()]
    for p in reversed(paras[1:] if len(paras) > 1 else []):
        if re.match(r'(Location|Source|Sources|Blueprint|Drops?|Found|Obtained|Acquired|Dismantled|Rewarded|Can be|Earn)', p):
            return re.sub(r'\s+', ' ', re.sub(r'^(Location|Source|Sources):\s*', '', p))[:220]
    return ''


# Resources: every ingredient that isn't built itself.
res_out = {}
# Raw and refined resources; built parts are in ExportResources too, under /Recipes/.
resource_paths = {p for p, v in resource_table.items() if '/Recipes/' not in p and v.get('productCategory') == 'MiscItems'}
for path in resource_paths:
    name = export_name.get(path)
    if not name or (name in items and name not in made_of):
        continue
    e = {}
    where = where_from(export_desc.get(path, ''))
    if not where and '/Fish/' in path:
        # The game's fish say nothing on where they swim; their path says which open world.
        region = path.split('/Fish/')[1].split('/')[0]
        place = {'Eidolon': 'the Plains of Eidolon (Earth)', 'Solaris': 'the Orb Vallis (Venus)', 'Deimos': 'the Cambion Drift (Deimos)', 'Duviri': 'Duviri'}.get(region)
        if not place and region.startswith('Duviri'):
            place = 'Duviri'
        if place:
            leaf = path.rsplit('/', 1)[1]
            when = ' by day' if leaf.startswith('Day') else ' by night' if leaf.startswith('Night') else ''
            where = f'Fishing in {place}{when}'
    if where:
        e['where'] = where
    if name in made_of:
        e['made'] = [[n, c] for n, c in made_of[name][0]]
        e['makes'] = made_of[name][1]
        if name not in built_extras:
            items.pop(name, None)
    if e and name not in res_out:
        res_out[name] = e
resources = {export_name[p]: {} for p in resource_paths if p in export_name}

# Sources only for names the tab can show: parts, blueprints, mods, arcanes, resources.
keep = set()
for name, e in items.items():
    keep.add(name)
    keep.add(f'{name} Blueprint')
    for p, _ in e['parts']:
        keep.add(p)
        keep.add(f'{p} Blueprint')
for f in ('Mods', 'Arcanes'):
    for it in load(f):
        if it.get('name'):
            keep.add(it['name'])
keep |= set(res_out)
sources_out = {k: v for k, v in sources.items() if k in keep}

# Mods and arcanes can be chased too: they have sources but no recipe.
others = {}
for f, label in (('Mods', 'Mod'), ('Arcanes', 'Arcane')):
    for it in load(f):
        n = it.get('name')
        if n and n in sources_out and n not in items and 'Riven' not in n:
            others[n] = label

# Weapons, Warframes and companions with no recipe on the wiki can be chased too ("Kuva Sobek",
# "Prisma Gorgon", "Vaykor Hek"): where they come from, from their drops or what kind of item it is.
FAMILIES = [
    (r'^Kuva ', 'Kuva Lich: a Lich that carries it, vanquished or converted'),
    (r'^Tenet ', 'Sister of Parvos: a Sister that carries it, or Ergo Glast for Corrupted Holokeys'),
    (r'^(Dual )?Coda ', 'Technocyte Coda: one that carries it, or Eleanor in Höllvania for Live Heartcells'),
    (r'^Prisma |^Mara Detron$', "Baro Ki'Teer"),
    (r'^Dex ', 'Anniversary login gift'),
    (r'^Mk1-', 'Market'),
]
part_of = {p for e in items.values() for p, _ in e['parts']}
for f, label in CATS.items():
    for it in load(f):
        n = it.get('name')
        # A companion's parts (Mutagens, Gyros, Cores) are listed with the companions; they are parts, not chases.
        if not n or n in items or n in others or (f == 'Pets' and (n in part_of or it.get('type') in ('Pet Parts', 'Pet Resource'))):
            continue
        if not sources.get(n):
            for d in ranked(it.get('drops') or []):
                if len(sources.get(n, [])) >= 6:
                    break
                add_source(n, drop_text(d))
        if not sources.get(n):
            hint = next((h for pat, h in FAMILIES if re.search(pat, n)), None)
            if hint:
                sources[n] = [hint]
        if sources.get(n):
            sources[n] = [re.sub(r'^([A-Z][A-Za-z\' ]+), ([A-Z][A-Za-z\' :]+)$', r'\1 · \2', x) for x in sources[n]]
            sources_out[n] = sources[n]
        others[n] = label

os.makedirs(out_dir, exist_ok=True)
out = {'items': items, 'other': others, 'sources': sources_out, 'resources': res_out}
with open(os.path.join(out_dir, 'chaseData.json'), 'w', encoding='utf-8') as fh:
    json.dump(out, fh, ensure_ascii=False, separators=(',', ':'), sort_keys=True)

# Names the scanner should know: resources (raw and refined), blueprints and built parts.
res_names = set(res_out) | {n for n in resources if isinstance(n, str)}
for e in items.values():
    for p, _ in e['parts']:
        if p not in items and p not in cat_of:
            res_names.add(p)
bp_names, comp_names = set(), set()
for name, e in items.items():
    bp_names.add(f'{name} Blueprint')
    if name not in cat_of:
        comp_names.add(name)
scan = {'resource': sorted(res_names - comp_names), 'blueprint': sorted(bp_names), 'component': sorted(comp_names)}
with open(os.path.join(out_dir, 'scanNames.json'), 'w', encoding='utf-8') as fh:
    json.dump(scan, fh, ensure_ascii=False, indent=0)

print(f'{len(items)} recipes, {len(others)} mods, arcanes and other items, {len(sources_out)} with sources, {len(res_out)} resources;',
      f'scan names: {len(scan["resource"])} resources, {len(scan["blueprint"])} blueprints, {len(scan["component"])} components')
