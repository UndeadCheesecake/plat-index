#!/usr/bin/env python3
"""Builds src/data/wikiPages.json: which Warframe wiki page a name in the app opens.

Usage: wiki-pages.py <sitemap.xml.gz> <wfcd-json-dir>
  <sitemap.xml.gz>: https://wiki.warframe.com/images/sitemaps/NS_0-0.xml.gz, the list of article
      titles the wiki publishes for scripts (named in its robots.txt). One file, fetched by hand;
      no wiki page is opened. Redirects are not in it.
  <wfcd-json-dir>:  data/json of the @wfcd/items npm package (MIT): item names, and the wiki title
      of those whose page is called something else ("Rhino Prime" is Rhino/Prime).

Most names are their own page's title, so only the rest is stored:
  page:   name -> title, where src/wiki.tsx's rules (drop "Blueprint", "Chassis"...) get it wrong
  none:   names with no page; shown as plain text
  places: what a sentence may name (planets, missions, enemies, vendors) -> title, or 1 when the same
  nodes:  star chart nodes that have a page of their own
Prints how many names were checked. Run it again after an update adds items.
"""
import glob, gzip, json, os, re, sys, urllib.parse

sitemap, wfcd = sys.argv[1:3]
SRC = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'src')
DATA = os.path.join(SRC, 'data')


def load(name):
    return json.load(open(os.path.join(DATA, name + '.json'), encoding='utf-8'))


titles = set()
for loc in re.findall(r'<loc>([^<]+)</loc>', gzip.open(sitemap, 'rt', encoding='utf-8').read()):
    if '/w/' in loc:
        titles.add(urllib.parse.unquote(loc.split('/w/', 1)[1]).replace('_', ' ').replace('&amp;', '&'))
by_lower = {}
for t in sorted(titles):
    by_lower.setdefault(t.lower(), t)

# The rules src/wiki.tsx applies: read from there, so the two can't drift apart.
rules = open(os.path.join(SRC, 'wiki.tsx'), encoding='utf-8').read()
PART, PLAIN = (re.compile(re.search(rf'^const {n} = /(.+)/$', rules, re.M)[1]) for n in ('PART', 'PLAIN'))


def base(name):
    while PART.search(name):
        name = PART.sub('', name)
    return name


# ---------------------------------------------------------------- the names the app can show

names, titled = set(), {}
for path in glob.glob(os.path.join(wfcd, '*.json')):
    kind = os.path.basename(path)[:-5]
    # Of the thousands of cosmetics only those Baro, Varzia and Teshin sell are listed; no other tab shows any.
    if kind in ('All', 'Node', 'Relics', 'Honoria', 'Quests', 'Railjack'):
        continue
    cosmetic = kind in ('Skins', 'Glyphs', 'Sigils', 'Misc')
    for x in json.load(open(path, encoding='utf-8')):
        name = x['name'].strip()
        if cosmetic and not re.search(r"\b(Prisma|Prime|Ki'Teer|Baro|Mara|Lotus|Bishamo|Day Of The Dead)\b", name):
            continue
        # A bare part ("Barrel") is only ever shown with its weapon's name in front.
        if kind != 'Components' and not name.startswith('/'):
            names.add(name)
        url = x.get('wikiaUrl') or ''
        if '/w/' in url:
            titled.setdefault(name, urllib.parse.unquote(url.split('/w/', 1)[1]).replace('_', ' '))

chase = load('chaseData')
for key in ('items', 'other', 'resources', 'sources'):
    names.update(chase[key])
names.update(p[0] for i in chase['items'].values() for p in i.get('parts', []))
names.update(p[0] for r in chase['resources'].values() for p in r.get('made', []))
for group in ('scanNames', 'scanExtra'):
    for listed in load(group).values():
        names.update(listed)
names.update(load('builtCategories'))
names.update(s['name'] for s in load('syndicates'))
names.update(r['name'] for t in load('spyRewards') for rows in t['rotations'].values() for r in rows)
circuit = open(os.path.join(SRC, 'circuitData.ts'), encoding='utf-8').read()
steel = circuit.split('STEEL_ROTATION', 1)[1].split('\n]', 1)[0]
names.update(f'{n} Incarnon Genesis' for n in re.findall(r"'([^']+)'", steel))
# Teshin sells the armor's blueprints without the Hawk or Lark in front.
names.update(f'Bishamo {part}' for part in ('Cuirass', 'Greaves', 'Helmet', 'Pauldrons'))
quests = open(os.path.join(SRC, 'questData.ts'), encoding='utf-8').read()
for listed in re.findall(r'rewards: \[(.*?)\]', quests):
    names.update(re.findall(r'"([^"]+)"', listed))
names.update(re.findall(r"unlocks: '([^']+)'", quests))
names.update(f'{c} Archon Shard' for c in ('Crimson', 'Amber', 'Azure', 'Violet', 'Topaz', 'Emerald'))
names = {n for n in names if n and not re.fullmatch(r'(Lith|Meso|Neo|Axi|Requiem) \S+ Relic.*', n)}

# ---------------------------------------------------------------- their pages

BY_HAND = {
    'Kuva': 'Kuva (Resource)',
    'Venari Prime': 'Venari',
    'Judgement Points': None,
}


def lookup(name):
    if name in BY_HAND:
        return BY_HAND[name]
    if name in titles:
        return name
    if titled.get(name) in titles:
        return titled[name]
    m = re.match(r'(.+) (Prime|Umbra)$', name)
    if m and f'{m[1]}/{m[2]}' in titles:
        return f'{m[1]}/{m[2]}'
    return by_lower.get(name.lower())


def page_of(name):
    found = lookup(name)
    if found or name in BY_HAND:
        return found
    short = PART.sub('', re.sub(r' (Neuroptics, Chassis and Systems|Blueprints|Blueprint and parts)$', '', name))
    if short != name:
        return page_of(short)
    if re.search(r'\bBishamo ', name):
        return 'Bishamo Armor Set'
    # One page for a family: Railjack weapons in every mark, debt-bonds, Zaw arcane grades...
    n = re.sub(r' \((Atmosphere|Dual Swords|Heavy Blade)\)$', '', name)
    n = re.sub(r' Mk (I|II|III)$', '', n)
    n = re.sub(r'^[\d,]+ ', '', n).replace('’', "'")
    n = re.sub(r'^(Lavan|Vidar|Zetki|Sigma) ', '', n)
    n = re.sub(r' Incarnon Genesis$', '', n)
    if n.endswith(' Debt-Bond'):
        n = 'Debt-Bond'
    elif n.endswith(' Sentient Core'):
        n = 'Sentient Core'
    elif n.startswith('Equinox '):
        n = 'Equinox'
    elif n.endswith(' Hound'):
        n = 'Hound (Companion)'
    elif n.lower().endswith(' moa'):
        n = 'MOA (Companion)'
    elif n.endswith(' Riven Mod'):
        n = 'Riven Mods'
    return lookup(n) if n != name else None


pages, none = {}, []
wanted = {n: page_of(n) for n in names}
for name in sorted(names, key=lambda n: (len(n), n)):  # a longer name leans on the shorter one
    page, short = wanted[name], base(name)
    if page is None:
        if not PLAIN.search(name) and (short == name or wanted.get(short, short)):
            none.append(name)
    elif pages.get(short, short) != page or PLAIN.search(name):
        pages[name] = page

# ---------------------------------------------------------------- what a sentence may name

PLACES = '''Mercury|Venus|Earth|Mars|Phobos|Ceres|Jupiter|Europa|Saturn|Uranus|Neptune|Pluto|Sedna|Eris|Void|Lua|Deimos
Duviri|Cetus|Fortuna|Necralisk|Railjack|Kuva Fortress|Orb Vallis|Plains of Eidolon|Cambion Drift|Eris Mortem|Zariman Ten Zero|Zariman
Höllvania|Sanctum Anatomica|Veil Proxima|Granum Void|Dormizone|Chrysalith|Drifter Camp|Maroo's Bazaar|Iron Wake|Albrecht's Laboratories
Survival|Defense|Mobile Defense|Mirror Defense|Excavation|Capture|Disruption|Interception|Spy|Rescue|Sabotage|Assassination|Exterminate
Extermination|Hijack|Defection|Infested Salvage|Skirmish|Volatile|Orphix|Rush|Pursuit|Void Flood|Void Cascade|Void Armageddon|Alchemy
Netracells|Ascension|Bounty|The Circuit|Sanctuary Onslaught|Elite Sanctuary Onslaught|Nightmare Mode|Arbitrations|Sortie|Archon Hunt
Deep Archimedea|Temporal Archimedea|The Descendia|The Steel Path|Nightwave|Nightcap|Conclave|Ghoul Purge|The Index
Grineer|Corpus|Infested|Orokin|Corrupted|Sentient|Narmer|The Murmur|Scaldra|Techrot|Tenno|Crossfire
Baro Ki'Teer|Little Duck|Teshin|Darvo|Varzia|Acrithis|Natahgasa|Bird 3|Kahl|Palladino|Maroo|Clem|Archimedean Yonta|Konzu|Eudico|Loid|Otak
Archon Amar|Archon Nira|Archon Boreal|Profit-Taker Orb|Exploiter Orb|Balor Fomorian|Razorback Armada|Razorback|Fomorian
Ostron|Solaris United|Vox Solaris|The Quills|Cavia|The Holdfasts|The Hex|Entrati|Necraloid|Steel Meridian|Arbiters of Hexis|Cephalon Suda
The Perrin Sequence|Void Fissure|Void Angel|Steel Essence|Eidolon|Saya|Lotus|Ordis|Stalker|Requiem|Synthesis|Archwing|Focus|Riven Mods|Vosfor|Prime Resurgence|Aya|Ducats|Kuva Lich|Sisters of Parvos|Void Trader|Dormizone|Open World
Arthur|Eleanor|Lettie|Amir|Aoi|Quincy|Flare|Kaya|Minerva|Velimir|Lephantis|Hyena Pack|Raptors|Corrupted Vor|Captain Vor|Lieutenant Lech Kril|Councilor Vay Hek|Tyl Regor|Alad V|Mutalist Alad V|Ambulas|Phorid|Jackal|Nef Anyo|Kela De Thaym|General Sargas Ruk|Jordas Golem|The Ropalolyst|Arbitration
Red Veil|New Loka|Cephalon Simaris|Kahl's Garrison|Operational Supply'''.replace('\n', '|').split('|')
SAME_AS = {
    'Teralyst': 'Eidolon Teralyst', 'Gantulyst': 'Eidolon Gantulyst', 'Hydrolyst': 'Eidolon Hydrolyst',
    'Arbitration': 'Arbitrations', 'Razorback Armada': 'Razorback', 'Lettie': 'Leticia', 'Lech Kril': 'Lieutenant Lech Kril', 'Ducats': 'Orokin Ducats',
    'Void Trader': "Baro Ki'Teer", 'Kahl': 'Kahl-175', 'Elite Sanctuary Onslaught': 'Sanctuary Onslaught', 'Ayatan': 'Ayatan Treasures', 'Dark Sector': 'Dark Sectors',
    'Drifter Camp': "Drifter's Camp", 'Drifter camp': "Drifter's Camp", 'Profit-Taker': 'Profit-Taker Orb',
    'Void Fissures': 'Void Fissure', 'Void Angels': 'Void Angel', 'Ostrons': 'Ostron', 'Sargas Ruk': 'General Sargas Ruk', 'Vay Hek': 'Councilor Vay Hek',
    'Kela de Thaym': 'Kela De Thaym', 'Vor': 'Captain Vor', 'Steel Path': 'The Steel Path', 'Riven Mod': 'Riven Mods', 'Riven': 'Riven Mods',
    'Extermination': 'Exterminate', 'Zariman': 'Zariman Ten Zero', 'Fomorian': 'Balor Fomorian', 'Murmur': 'The Murmur',
    'Vox Solaris': 'Vox Solaris (Syndicate)', 'The Hex': 'The Hex (Syndicate)', 'Infestation': 'Infested',
    'Archon Amar': 'Archon', 'Archon Nira': 'Archon', 'Archon Boreal': 'Archon',
}

places = {}


def place(name, title=None):
    title = title or (name if name in titles else SAME_AS.get(name) or by_lower.get(name.lower()))
    if name in SAME_AS and SAME_AS[name] in titles:
        title = SAME_AS[name]
    if title in titles:
        places[name] = 1 if title == name else title
        return True
    return False


missing = [p for p in [*PLACES, *SAME_AS] if not place(p)]
mission_types = {v['value'] for v in load('missionTypes').values()}
missing += [m for m in sorted(mission_types) if m not in places and not place(m)]

# Enemies and people in the drop tables, unless an item has the same name ("Carrier").
items = set(chase['items']) | set(chase['other'])
for where in {w for listed in chase['sources'].values() for w in listed}:
    who = re.sub(r' \([\d.]+%\)$', '', where)
    who = re.sub(r', Rotation .*$', '', who)
    who = re.sub(r' \([^)]*\)$', '', who).split(' · ')[0]
    if '/' not in who and len(who) > 3 and who not in items and not re.search(r' Relic$', who) and who not in ('Weapon', 'Enemy', 'Boss'):
        place(who)

# Star chart nodes, except those whose title on the wiki is about something else.
known = names | set(places) | {'Lith', 'Spear', 'Silica', 'Basalt'}
nodes = sorted({v['value'].split(' (')[0] for v in load('solNodes').values() if ' (' in v['value']} & titles - known)

json.dump({'page': dict(sorted(pages.items())), 'none': sorted(none), 'places': dict(sorted(places.items())), 'nodes': nodes},
          open(os.path.join(DATA, 'wikiPages.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))

bad = [t for t in [*pages.values(), *(k if v == 1 else v for k, v in places.items())] if t not in titles]
print(f'{len(titles)} wiki pages; {len(names)} names: {sum(map(bool, wanted.values()))} have a page ({len(pages)} listed), {sum(not p for p in wanted.values())} do not ({len(none)} listed)')
print(f'{len(places)} places, {len(nodes)} nodes; not on the wiki: {missing}')
print('titles that do not exist:', bad)
if '--check' in sys.argv:  # name -> page for every name, for the test of src/wiki.tsx
    json.dump(wanted, open(sys.argv[sys.argv.index('--check') + 1], 'w', encoding='utf-8'), ensure_ascii=False)
