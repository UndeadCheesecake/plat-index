import { isBuilt } from './invCategories'
import { nameKey, type MarketIndex, type MarketItem, type Price, type PrimePrice } from './market'

// The Inventory tab's data: what the backend saved (src-tauri/src/inventory.rs), priced, sorted
// and filtered, plus the CSV the tab copies out and reads in.

export type Kind = 'primePart' | 'mod' | 'arcane' | 'relic' | 'resource' | 'blueprint' | 'component' | 'other'

export const KINDS: { id: Kind; label: string; plural: string }[] = [
  { id: 'primePart', label: 'Prime parts', plural: 'Prime parts' },
  { id: 'mod', label: 'Mods', plural: 'mods' },
  { id: 'arcane', label: 'Arcanes', plural: 'arcanes' },
  { id: 'relic', label: 'Relics', plural: 'relics' },
  { id: 'resource', label: 'Resources', plural: 'resources' },
  { id: 'blueprint', label: 'Blueprints', plural: 'blueprints' },
  { id: 'component', label: 'Built', plural: 'built parts and items' },
  { id: 'other', label: 'Other', plural: 'other items' },
]

export interface Entry {
  name: string
  slug?: string
  kind: Kind
  count: number
  /** Arcanes: the rank these are at. Relics: the refinement (1 Exceptional, 2 Flawless, 3 Radiant). */
  rank?: number
  ducats?: number
  seenAt: number
  source: string
}

export function entryKey(name: string, rank?: number | null): string {
  return rank !== undefined && rank !== null ? `${name.toLowerCase()}#${rank}` : name.toLowerCase()
}

export interface Tile {
  text: string
  name: string | null
  slug: string | null
  ducats: number | null
  score: number
  count: number
  countText: string | null
  rank: number | null
  x: number
  y: number
  w: number
  h: number
}

export interface Page {
  screen: 'sell' | 'refinement' | 'arcanes' | 'modsStation' | 'arsenal'
  kind: Kind
  tiles: Tile[]
  width: number
  height: number
}

export interface WindowRect {
  x: number
  y: number
  width: number
  height: number
}

export interface PageResult {
  at: number
  source: string
  page: Page | null
  error: string | null
  changed: number
  window: WindowRect | null
}

export interface InventoryStatus {
  watching: boolean
  /** Scan mode (Scan now pressed) is on. */
  scanning?: boolean
  note: string | null
  last: PageResult | null
}

/** What warframe.market is asked for; `rank` only for a maxed arcane or mod. */
export interface PriceReq {
  slug: string
  ranked: boolean
  subtype?: string
  rank?: number
}

/** Where a price is kept: the same key as the backend's (src-tauri/src/market.rs). */
export function reqKey(r: PriceReq): string {
  if (r.rank) return `${r.slug}@r${r.rank}`
  return r.subtype && r.subtype !== 'intact' ? `${r.slug}#${r.subtype}` : r.slug
}

/** A relic's refinements by the rank the scanner gives them. */
export const REFINEMENTS = ['intact', 'exceptional', 'flawless', 'radiant'] as const

/** "Exceptional" for a relic entry's rank 1, and so on; null for an intact relic or anything else. */
export function refinementName(kind: Kind, rank?: number | null): string | null {
  if (kind !== 'relic' || !rank) return null
  const r = REFINEMENTS[rank]
  return r ? r[0].toUpperCase() + r.slice(1) : null
}

/**
 * What to price an item at: relics intact, mods and arcanes unranked, except a maxed arcane,
 * which sells for far more and is priced at its max rank.
 */
export function priceReq(item: MarketItem, rank?: number | null): PriceReq {
  const max = item.maxRank ?? 0
  const relic = item.tags.includes('relic')
  // A refined relic is asked for at its own refinement.
  const req: PriceReq = { slug: item.slug, ranked: max > 0, subtype: relic ? (REFINEMENTS[rank ?? 0] ?? 'intact') : undefined }
  if (relic) return req
  if (max > 0 && rank !== undefined && rank !== null && rank >= max) req.rank = max
  return req
}

export interface Row {
  key: string
  entry: Entry
  item?: MarketItem
  /** On warframe.market and not built: can be sold. A built weapon or Warframe has an item (for its picture) but isn't. */
  tradable: boolean
  /** Plat for one: the cheapest online seller, or the daily average until that arrives. */
  plat: number | null
  live: boolean
  sellers: number | null
  ducats: number | null
  total: number | null
  /** Ducats per plat: high means better kept for Baro. */
  dpp: number | null
  /** "maxed" when priced at max rank, "rank 0" when a part-ranked arcane is priced unranked. */
  rankNote: string | null
}

export function buildRows(entries: Entry[], index: MarketIndex | null, live: Map<string, Price>, daily: Map<string, PrimePrice>): Row[] {
  return entries.map((entry) => {
    const item = entry.slug ? index?.bySlug.get(entry.slug) : undefined
    const tradable = !!item && !isBuilt(item, entry)
    const req = item && tradable ? priceReq(item, entry.rank) : null
    const p = req ? live.get(reqKey(req)) : undefined
    const livePlat = p?.sell ?? null
    // The daily averages are for unranked items and intact relics.
    const dailyPlat = item && tradable && !req?.rank && (!req?.subtype || req.subtype === 'intact') ? (daily.get(nameKey(item.name))?.plat ?? null) : null
    const plat = livePlat ?? (dailyPlat !== null ? Math.round(dailyPlat) : null)
    const ducats = entry.ducats ?? item?.ducats ?? null
    const max = item?.maxRank ?? 0
    const rankNote = refinementName(entry.kind, entry.rank) ?? (entry.rank === undefined || entry.rank === null || max === 0 ? null : req?.rank ? 'maxed' : entry.rank > 0 ? `rank ${entry.rank}, priced unranked` : null)
    return {
      key: entryKey(entry.name, entry.rank),
      entry,
      item,
      tradable,
      plat,
      live: livePlat !== null,
      sellers: p ? p.sellers : null,
      ducats,
      total: plat !== null ? plat * entry.count : null,
      dpp: ducats && plat ? Math.round((ducats / plat) * 10) / 10 : null,
      rankNote,
    }
  })
}

export type SortKey = 'name' | 'count' | 'ducats' | 'plat' | 'total' | 'dpp'

/** Numbers biggest first, names A to Z; `flip` turns it round. Unpriced rows stay last either way. */
/** One collator for every comparison: `localeCompare` builds a new one each call, which is slow over hundreds of rows. */
const byName = new Intl.Collator().compare

export function sortRows(rows: Row[], key: SortKey, flip: boolean): Row[] {
  const value = (r: Row): number | null => (key === 'count' ? r.entry.count : key === 'name' ? 0 : r[key])
  return [...rows].sort((a, b) => {
    if (key === 'name') {
      const c = byName(a.entry.name, b.entry.name) || (a.entry.rank ?? 0) - (b.entry.rank ?? 0)
      return flip ? -c : c
    }
    const va = value(a)
    const vb = value(b)
    if (va === null && vb === null) return byName(a.entry.name, b.entry.name)
    if (va === null) return 1
    if (vb === null) return -1
    const c = vb - va || byName(a.entry.name, b.entry.name)
    return flip ? -c : c
  })
}

/** "market": everything warframe.market trades (what can be sold); "all": everything scanned. */
export type KindFilter = Kind | 'all' | 'market'

export function filterRows(rows: Row[], kind: KindFilter, query: string): Row[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const fits = (r: Row) => (kind === 'all' ? true : kind === 'market' ? !!r.item : r.entry.kind === kind)
  return rows.filter((r) => fits(r) && words.every((w) => r.entry.name.toLowerCase().includes(w)))
}

/** Under 4 ducats per plat: better sold. 10 or more: better kept for Baro. */
export function hint(r: Pick<Row, 'dpp' | 'ducats' | 'plat'>): 'sell' | 'ducats' | null {
  if (!r.ducats || !r.plat) return null
  if (r.dpp !== null && r.dpp >= 10) return 'ducats'
  if (r.dpp !== null && r.dpp < 4) return 'sell'
  return null
}

export function totals(rows: Row[]): { items: number; pieces: number; plat: number; ducats: number; unpriced: number } {
  let pieces = 0
  let plat = 0
  let ducats = 0
  let unpriced = 0
  for (const r of rows) {
    pieces += r.entry.count
    if (r.total !== null) plat += r.total
    else if (r.tradable) unpriced++
    if (r.ducats) ducats += r.ducats * r.entry.count
  }
  return { items: rows.length, pieces, plat, ducats, unpriced }
}

// ---------------------------------------------------------------- CSV

const KIND_BY_LABEL = new Map<string, Kind>([
  ...KINDS.map((k) => [k.label.toLowerCase(), k.id] as [string, Kind]),
  ...KINDS.map((k) => [k.id.toLowerCase(), k.id] as [string, Kind]),
  ['prime part', 'primePart'],
  ['components', 'component'],
  ['mod', 'mod'],
  ['arcane', 'arcane'],
  ['relic', 'relic'],
])

function csvCell(v: string | number | null | undefined): string {
  const s = v === null || v === undefined ? '' : String(v)
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function toCsv(rows: Row[]): string {
  const head = ['Item', 'Kind', 'Rank', 'Amount', 'Ducats each', 'Plat each', 'Total plat']
  const kindLabel = (k: Kind) => KINDS.find((x) => x.id === k)?.label ?? k
  const lines = rows.map((r) => [r.entry.name, kindLabel(r.entry.kind), r.entry.rank ?? '', r.entry.count, r.ducats ?? '', r.plat ?? '', r.total ?? ''].map(csvCell).join(','))
  return [head.join(','), ...lines].join('\n')
}

function parseCsvLine(line: string): string[] {
  const out: string[] = []
  let cur = ''
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') {
        cur += '"'
        i++
      } else if (c === '"') quoted = false
      else cur += c
    } else if (c === '"') quoted = true
    else if (c === ',' || c === ';' || c === '\t') {
      out.push(cur)
      cur = ''
    } else cur += c
  }
  out.push(cur)
  return out.map((s) => s.trim())
}

/**
 * Reads a CSV with at least an item name and an amount (headers like "Item"/"Name" and
 * "Amount"/"Count"/"Quantity"; without headers: name, amount). Names are matched to
 * warframe.market's list, so ducats and prices come with them. Returns the entries and the
 * names that matched nothing (kept as "other").
 */
export function fromCsv(text: string, index: MarketIndex | null, now: number): { entries: Entry[]; unknown: string[] } {
  const lines = text.split(/\r?\n/).filter((l) => l.trim())
  if (!lines.length) return { entries: [], unknown: [] }
  const first = parseCsvLine(lines[0]).map((h) => h.toLowerCase())
  const find = (...names: string[]) => first.findIndex((h) => names.includes(h))
  let nameCol = find('item', 'name', 'item name')
  let countCol = find('amount', 'count', 'quantity', 'qty', 'owned')
  const kindCol = find('kind', 'type', 'category')
  const rankCol = find('rank')
  let body = lines.slice(1)
  if (nameCol < 0 || countCol < 0) {
    nameCol = 0
    countCol = 1
    body = lines
  }
  const entries: Entry[] = []
  const unknown: string[] = []
  for (const line of body) {
    const cells = parseCsvLine(line)
    const name = cells[nameCol]
    const count = Number.parseInt(cells[countCol] ?? '', 10)
    if (!name || !Number.isFinite(count) || count <= 0) continue
    const item = index?.byName.get(nameKey(name))
    const rankRaw = rankCol >= 0 ? Number.parseInt(cells[rankCol] ?? '', 10) : Number.NaN
    const kindRaw = kindCol >= 0 ? KIND_BY_LABEL.get((cells[kindCol] ?? '').toLowerCase()) : undefined
    const kind = kindRaw ?? (item ? kindOf(item) : 'other')
    if (!item) unknown.push(name)
    entries.push({
      name: item?.name ?? name,
      slug: item?.slug,
      kind,
      count,
      rank: (kind === 'arcane' || kind === 'relic') && Number.isFinite(rankRaw) && (kind === 'arcane' || rankRaw > 0) ? rankRaw : undefined,
      ducats: item?.ducats,
      seenAt: now,
      source: 'import',
    })
  }
  return { entries, unknown }
}

export function kindOf(item: MarketItem): Kind {
  if (item.tags.includes('relic')) return 'relic'
  if (item.tags.includes('arcane_enhancement')) return 'arcane'
  if (item.tags.includes('mod')) return 'mod'
  if (item.ducats) return 'primePart'
  return 'other'
}

// ---------------------------------------------------------------- the in-game labels

export interface Label {
  /** The tile, as fractions of the game window. */
  x: number
  y: number
  w: number
  h: number
  plat: number | null
  live: boolean
  ducats: number | null
  count: number
  hint: 'sell' | 'ducats' | null
  tradable: boolean
  /** A relic on the Void Relics screen: plat is what opening it gives on average, not its price. */
  opening?: boolean
  /** Scan mode: only a check mark that the tile was read, no price. */
  scanned?: boolean
}

/** Scan mode's labels: a check mark on every tile that was read, nothing else (no prices asked). */
export function scanLabels(page: Page): InventoryOverlayPayload {
  return {
    labels: page.tiles
      .filter((t) => t.name)
      .map((t) => ({ x: t.x / page.width, y: t.y / page.height, w: t.w / page.width, h: t.h / page.height, plat: null, live: false, ducats: null, count: t.count, hint: null, tradable: true, scanned: true })),
  }
}

export interface InventoryOverlayPayload {
  labels: Label[]
}

/** A label for every tile that was read, priced like the tab's rows. */
/** One refinement of a relic and its drops (reward name, chance in percent). */
export interface RelicDrops {
  name: string
  refinement: string
  rewards: [string, number][]
}

/**
 * What opening an intact relic gives on average, in plat, from the parts' daily average prices:
 * the sum of each reward's chance times its price. Forma and other untradable rewards count as 0.
 * Null when the relic isn't known or too few of its parts have a price.
 */
export function relicOpenValue(relicName: string, tables: RelicDrops[] | null, daily: Map<string, PrimePrice>, refinement = 'Intact'): number | null {
  if (!tables) return null
  const base = relicName.replace(/\s+relic$/i, '').trim().toLowerCase()
  const t = tables.find((r) => r.name.toLowerCase() === base && r.refinement === refinement)
  if (!t || !t.rewards.length) return null
  let sum = 0
  let unpriced = 0
  for (const [name, chance] of t.rewards) {
    if (/forma/i.test(name)) continue
    const p = daily.get(nameKey(name))?.plat
    if (p === undefined) unpriced++
    else sum += (chance / 100) * p
  }
  if (unpriced > t.rewards.length / 2) return null
  return Math.round(sum)
}

export function overlayLabels(page: Page, index: MarketIndex | null, live: Map<string, Price>, daily: Map<string, PrimePrice>, relics: RelicDrops[] | null = null): InventoryOverlayPayload {
  const labels: Label[] = []
  for (const t of page.tiles) {
    if (!t.name) continue
    // Choosing a relic to open (the Void Relics screen): what opening it is worth. Its own sale
    // price shows on Inventory, Sell, Relics.
    if (page.screen === 'refinement' && page.kind === 'relic') {
      labels.push({ x: t.x / page.width, y: t.y / page.height, w: t.w / page.width, h: t.h / page.height, plat: relicOpenValue(t.name, relics, daily), live: false, ducats: null, count: t.count, hint: null, tradable: true, opening: true })
      continue
    }
    const entry: Entry = { name: t.name, slug: t.slug ?? undefined, kind: page.kind, count: t.count, rank: page.kind === 'arcane' || page.kind === 'relic' ? (t.rank ?? undefined) : undefined, ducats: t.ducats ?? undefined, seenAt: 0, source: 'scan' }
    const [row] = buildRows([entry], index, live, daily)
    labels.push({
      x: t.x / page.width,
      y: t.y / page.height,
      w: t.w / page.width,
      h: t.h / page.height,
      plat: row.plat,
      live: row.live,
      ducats: row.ducats,
      count: t.count,
      hint: hint(row),
      tradable: row.tradable,
    })
  }
  return { labels }
}

/** A scan: Scan now pressed until Stop scan. */
export interface ScanSession {
  on: boolean
  startedAt: number
  endedAt: number | null
  /** Pages read during it. */
  pages: number
}

/** True when the scan read this entry (it was seen on a page after the scan started). */
export function readInScan(e: Pick<Entry, 'seenAt' | 'source'>, scan: ScanSession | null): boolean {
  if (!scan || (e.source !== 'scan' && e.source !== 'screenshot')) return false
  return e.seenAt >= scan.startedAt && (scan.endedAt === null || e.seenAt <= scan.endedAt + 5000)
}
