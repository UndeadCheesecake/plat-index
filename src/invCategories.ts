import type { Entry, Row } from './inventoryData'
import builtNames from './data/builtCategories.json'
import masterableNames from './data/masterables.json'
import type { MarketItem } from './market'

// The Inventory tab's sub-tabs. "Market" (everything that can be sold) comes first, then "All",
// then one per category, in the order the game's own inventory lists them. A category comes from
// the row's kind when the scanner gives one, and otherwise from warframe.market's tags, so it
// works for kinds the scanner adds later too.

export type Category = 'warframe' | 'primary' | 'secondary' | 'melee' | 'companion' | 'archwing' | 'primePart' | 'blueprint' | 'component' | 'resource' | 'mod' | 'arcane' | 'relic' | 'other'
export type Tab = 'market' | 'all' | Category

export const CATEGORIES: { id: Category; label: string }[] = [
  { id: 'warframe', label: 'Warframes' },
  { id: 'primary', label: 'Primary' },
  { id: 'secondary', label: 'Secondary' },
  { id: 'melee', label: 'Melee' },
  { id: 'companion', label: 'Companions' },
  { id: 'archwing', label: 'Archwing' },
  { id: 'primePart', label: 'Prime parts' },
  { id: 'blueprint', label: 'Blueprints' },
  { id: 'component', label: 'Components' },
  { id: 'resource', label: 'Resources' },
  { id: 'mod', label: 'Mods' },
  { id: 'arcane', label: 'Arcanes' },
  { id: 'relic', label: 'Relics' },
  { id: 'other', label: 'Other' },
]

/**
 * Built Warframes, weapons and companions by name (scripts/built-categories.py, WFCD warframe-items).
 * The scanner saves one from the Sell screen or an Arsenal picker by its name only, as a "component".
 */
const BUILT = new Map(Object.entries(builtNames as Record<string, Category>).map(([n, c]) => [n.toLowerCase(), c]))

/**
 * Everything that gives mastery: name, sub-tab and the mastery rank it needs
 * (scripts/built-categories.py, WFCD warframe-items' "masterable", from DE's public export).
 */
export const MASTERABLES: { name: string; cat: Category; mr: number }[] = Object.entries(masterableNames as unknown as Record<string, [Category, number]>).map(([name, [cat, mr]]) => ({ name, cat, mr }))
const MASTER = new Map(MASTERABLES.map((m) => [m.name.toLowerCase(), m.cat]))

const norm = (name: string) => name.toLowerCase().replace(/\s+/g, ' ').trim()

/** A built item's slot by its name: "Nyx Prime" a Warframe, "Torid" a primary. */
export function builtCategory(name: string): Category | null {
  const n = norm(name)
  return BUILT.get(n) ?? MASTER.get(n) ?? null
}

/** The key of a "missing" row, so it never clashes with a saved entry's. */
export const MISSING_PREFIX = 'missing:'

/**
 * Rows for what gives mastery but no scan has seen: everything in MASTERABLES with no saved
 * entry of the same name. They have a count of 0, no price and MISSING_PREFIX keys.
 */
export function missingRows(entries: Pick<Entry, 'name'>[]): Row[] {
  const owned = new Set(entries.map((e) => norm(e.name)))
  return MASTERABLES.filter((m) => !owned.has(norm(m.name))).map((m) => ({
    key: MISSING_PREFIX + m.name.toLowerCase(),
    entry: { name: m.name, kind: 'component', count: 0, seenAt: 0, source: m.mr ? `MR ${m.mr}` : 'missing' },
    tradable: false,
    plat: null,
    live: false,
    sellers: null,
    ducats: null,
    total: null,
    dpp: null,
    rankNote: null,
  }))
}

export const isMissing = (r: Pick<Row, 'key'>) => r.key.startsWith(MISSING_PREFIX)

const IDS = new Set<string>(CATEGORIES.map((c) => c.id))
/** Kind names a scanner might use for the same thing. */
const KIND_ALIASES: Record<string, Category> = { warframes: 'warframe', weapon: 'primary', primaryWeapon: 'primary', secondaryWeapon: 'secondary', meleeWeapon: 'melee', sentinel: 'companion', pet: 'companion', companions: 'companion', archgun: 'archwing', archmelee: 'archwing' }

const PART_TAGS = ['component', 'blueprint', 'set', 'mod', 'arcane_enhancement', 'relic']

/**
 * A whole weapon, Warframe or companion rather than a part or blueprint for one. Once built it is
 * the player's own: the app never prices it or offers to sell it. (warframe.market does list a few
 * whole weapons, Prisma, Wraith, Vandal and Syndicate ones and Gotva Prime, which trade only while
 * unranked and untouched; an inventory scan can't tell that, so they count as built too.)
 */
export function isBuilt(item: MarketItem | undefined, entry?: Pick<Entry, 'kind'> & { name?: string }): boolean {
  if (entry && ['warframe', 'warframes', 'weapon', 'primary', 'secondary', 'melee', 'companion', 'archwing'].includes(entry.kind)) return true
  // Saved as a built part or item, and its name is a whole Warframe or weapon.
  if (entry?.name && (entry.kind === 'component' || entry.kind === 'other') && builtCategory(entry.name)) return true
  if (!item) return false
  const t = item.tags
  if (PART_TAGS.some((p) => t.includes(p))) return false
  return t.includes('weapon') || t.includes('warframe') || t.includes('sentinel') || t.includes('hound') || t.includes('archwing')
}

function fromTags(item: MarketItem | undefined): Category | null {
  if (!item) return null
  const t = item.tags
  if (t.includes('archwing')) return 'archwing'
  if (t.includes('sentinel') || t.includes('hound') || t.includes('kubrow') || t.includes('kavat') || t.includes('moa')) return 'companion'
  if (t.includes('warframe')) return 'warframe'
  if (t.includes('primary')) return 'primary'
  if (t.includes('secondary')) return 'secondary'
  if (t.includes('melee')) return 'melee'
  return null
}

/** Each entry's category, worked out once (the tab asks for every row several times per draw). */
const cached = new WeakMap<object, { item: MarketItem | undefined; cat: Category }>()

export function categoryOf(row: Pick<Row, 'entry' | 'item'>): Category {
  const hit = cached.get(row.entry)
  if (hit && hit.item === row.item) return hit.cat
  const cat = categoryOfUncached(row)
  cached.set(row.entry, { item: row.item, cat })
  return cat
}

function categoryOfUncached(row: Pick<Row, 'entry' | 'item'>): Category {
  const kind = row.entry.kind as string
  // A built Warframe or weapon, by its name (the scanner saves those as components).
  if (kind === 'component' || kind === 'other' || !IDS.has(kind)) {
    const named = builtCategory(row.entry.name)
    if (named) return named
  }
  // A whole weapon or frame goes by its slot even when the scanner called it something general.
  if (isBuilt(row.item, row.entry) || kind === 'other' || !IDS.has(kind)) {
    const tagged = fromTags(row.item)
    if (tagged) return tagged
  }
  if (IDS.has(kind)) return kind as Category
  return KIND_ALIASES[kind] ?? 'other'
}

export function inTab(row: Row, tab: Tab): boolean {
  if (tab === 'all') return true
  if (tab === 'market') return row.tradable
  return categoryOf(row) === tab
}

export function tabCounts(rows: Row[]): Map<Tab, number> {
  const out = new Map<Tab, number>([['market', 0], ['all', rows.length]])
  for (const r of rows) {
    if (r.tradable) out.set('market', (out.get('market') ?? 0) + 1)
    const c = categoryOf(r)
    out.set(c, (out.get(c) ?? 0) + 1)
  }
  return out
}
