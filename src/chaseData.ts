import type { Entry } from './inventoryData'
import { NORMAL_ROTATION, circuitWeek } from './circuitData'
import syndicateList from './data/syndicates.json'

// The Chase tab's data and logic: what an item is made of, what the player already has (from the
// Inventory scan), where the rest comes from, and how far a syndicate's standing has to go.
// Recipes and resource locations come from the Warframe wiki, drop places from WFCD's
// warframe-items (scripts/chase-data.py builds src/data/chaseData.json).

export interface Recipe {
  cat?: string
  credits: number
  time: number
  parts: [string, number][]
  bpStanding?: number
  bpCredits?: number
  /** Platinum for the built item in the in-game market. */
  market?: number
}

export interface ChaseData {
  items: Record<string, Recipe>
  other: Record<string, string>
  sources: Record<string, string[]>
  resources: Record<string, { where?: string; made?: [string, number][]; makes?: number }>
}

let loaded: Promise<ChaseData> | null = null
/** The bundled data, loaded the first time the tab needs it (it is about 0.7 MB). */
export function loadChaseData(): Promise<ChaseData> {
  loaded ??= import('./data/chaseData.json').then((m) => (m.default ?? m) as unknown as ChaseData)
  return loaded
}

// ---------------------------------------------------------------- syndicates

export interface SyndicateDef {
  id: string
  name: string
  aliases: string[]
  place: string
  ranks: string[]
  /** The most standing at each rank (index = rank). */
  max: number[]
  /** Faction syndicates: rank -1 and -2 ("Outcast", "Enemy"). */
  negRanks?: string[]
  earn: string[]
  /** World state bounty board (syndicateMissions[].syndicate). */
  bounties?: string
  /** browse.wf bounty board tag (Hex, Cavia, Holdfasts). */
  oracle?: string
  /** Faction syndicate: its daily syndicate missions. */
  missions?: string
  /** Cycle alarms (cycleAlarms ids) that matter here, like 'cetus:night' for Eidolons. */
  alarms?: string[]
}

export const SYNDICATES = syndicateList as SyndicateDef[]
export const SYNDICATE_BY_ID = new Map(SYNDICATES.map((s) => [s.id, s]))

/** The daily standing cap: 16,000 plus 500 for each Mastery Rank. */
export function dailyCap(mr: number | undefined): number | null {
  if (mr === undefined || mr === null || Number.isNaN(mr)) return null
  return 16000 + 500 * Math.max(0, Math.min(40, Math.round(mr)))
}

export interface StandingNow {
  rank: number
  standing: number
  at: number
  source: 'scan' | 'screenshot' | 'manual'
}

/** The newest of what was typed in and what was read from the Syndicates screen. */
export function currentStanding(id: string, manual: Record<string, StandingNow> | undefined, read: { id: string; rank: number; standing: number; at: number; source: string }[]): StandingNow | null {
  const m = manual?.[id]
  const r = read.find((x) => x.id === id)
  const fromRead: StandingNow | null = r ? { rank: r.rank, standing: r.standing, at: r.at, source: r.source === 'screenshot' ? 'screenshot' : 'scan' } : null
  if (m && fromRead) return m.at >= fromRead.at ? m : fromRead
  return m ?? fromRead
}

export interface StandingGoal {
  /** Standing still to earn before the next rank-up (or to the top of the last rank). */
  toGo: number
  max: number
  next: string | null
  /** Days at the daily cap, when the cap is known. */
  days: number | null
  maxed: boolean
}

export function standingGoal(def: SyndicateDef, now: StandingNow, cap: number | null): StandingGoal {
  const low = -(def.negRanks?.length ?? 0)
  const rank = Math.max(low, Math.min(def.max.length - 1, now.rank))
  if (rank < 0) {
    // Below zero the standing counts down to -22,000 or -44,000; earning it back to 0 climbs a rank.
    const toGo = Math.max(0, -now.standing)
    return { toGo, max: -def.max[-rank], next: rankTitle(def, rank + 1), days: cap ? Math.ceil(toGo / cap) : null, maxed: false }
  }
  const max = def.max[rank]
  const toGo = Math.max(0, max - now.standing)
  const last = rank >= def.ranks.length - 1
  return { toGo, max, next: last ? null : def.ranks[rank + 1], days: cap ? Math.ceil(toGo / cap) : null, maxed: last && toGo === 0 }
}

/** "Respected" for rank 1, "Enemy" for rank -2. */
export function rankTitle(def: SyndicateDef, rank: number): string {
  return rank < 0 ? (def.negRanks?.[-rank - 1] ?? '') : (def.ranks[rank] ?? '')
}

/** Every rank a syndicate has, lowest first: -2, -1, 0, 1, ... */
export function rankRange(def: SyndicateDef): number[] {
  const low = -(def.negRanks?.length ?? 0)
  return Array.from({ length: def.ranks.length - low }, (_, i) => low + i)
}

/** The lowest and highest standing a rank holds. */
export function standingBounds(def: SyndicateDef, rank: number): [number, number] {
  if (rank < 0) return [-def.max[-rank], 0]
  return [rank === 0 && def.negRanks?.length ? -def.max[0] : 0, def.max[rank]]
}

/** One tab of Profile > Syndicates as the app last read it. */
export interface TabReading {
  name: string
  at: number
  capLeft: number | null
  ids: string[]
  unknown: number
}

/** "N Remaining" of the daily cap as read on the tab that shows this syndicate, if read since the last reset. */
export function capLeftToday(id: string, tabs: TabReading[], lastReset: number): { left: number; at: number } | null {
  const t = tabs.filter((x) => x.ids.includes(id) && x.capLeft !== null && x.at >= lastReset).sort((a, b) => b.at - a.at)[0]
  return t ? { left: t.capLeft!, at: t.at } : null
}

/** "Vox Solaris · Hand" from the drop data: the syndicate and the rank it sells at. */
export function syndicateSource(src: string): { def: SyndicateDef; rank: number } | null {
  const m = src.match(/^(.+?) · (.+)$/)
  if (!m) return null
  const def = SYNDICATES.find((s) => s.aliases.some((a) => a.toLowerCase() === m[1].toLowerCase()))
  if (!def) return null
  const rank = def.ranks.findIndex((r) => r.toLowerCase() === m[2].toLowerCase())
  return rank >= 0 ? { def, rank } : null
}

// ---------------------------------------------------------------- what the player owns

/**
 * The inventory scan and the Foundry together: for each name the newest reading wins (the
 * Foundry shows exact totals of materials, the Sell pages what was there when scrolled).
 */
export function mergeOwned(inventory: Entry[], foundry: Entry[]): Entry[] {
  const newest = new Map<string, number>()
  for (const e of [...inventory, ...foundry]) {
    const k = e.name.toLowerCase()
    newest.set(k, Math.max(newest.get(k) ?? 0, e.seenAt))
  }
  const fromFoundry = new Set(foundry.filter((f) => f.seenAt >= (newest.get(f.name.toLowerCase()) ?? 0)).map((f) => f.name.toLowerCase()))
  return [...inventory.filter((e) => !fromFoundry.has(e.name.toLowerCase())), ...foundry.filter((f) => fromFoundry.has(f.name.toLowerCase()))]
}

/** How many of an item the Inventory scan saw, all ranks together. */
export function owned(entries: Entry[], name: string): number {
  const k = name.toLowerCase()
  return entries.filter((e) => e.name.toLowerCase() === k).reduce((a, e) => a + e.count, 0)
}

/** When the scan last saw a page of this kind, or null when it never did. */
export function lastScanned(entries: Entry[], kinds: string[]): number | null {
  const ts = entries.filter((e) => kinds.includes(e.kind) && e.source !== 'manual').map((e) => e.seenAt)
  return ts.length ? Math.max(...ts) : null
}

// ---------------------------------------------------------------- search

export type ChaseHit = { kind: 'item'; name: string; label: string; hint?: string } | { kind: 'standing'; id: string; name: string; label: string; hint?: string }

/** Items a chase can be: things with a recipe (not just a part of something else), mods and arcanes. */
export function chaseableItems(data: ChaseData): Map<string, string> {
  const partOf = new Set<string>()
  for (const r of Object.values(data.items)) for (const [p] of r.parts) partOf.add(p)
  const out = new Map<string, string>()
  for (const [name, r] of Object.entries(data.items)) {
    if (r.cat) out.set(name, r.cat)
    else if (!partOf.has(name)) out.set(name, 'Item')
  }
  for (const [name, label] of Object.entries(data.other)) if (!out.has(name)) out.set(name, label)
  return out
}

let chaseable: { data: ChaseData; map: Map<string, string>; names: string[] } | null = null

export function searchChase(data: ChaseData, query: string, limit = 12): ChaseHit[] {
  const q = query.trim().toLowerCase()
  if (q.length < 2) return []
  if (chaseable?.data !== data) {
    const map = chaseableItems(data)
    chaseable = { data, map, names: [...map.keys()].sort((a, b) => a.localeCompare(b)) }
  }
  const score = (name: string): number => {
    const n = name.toLowerCase()
    if (n === q) return 0
    if (n.startsWith(q)) return 1
    if (n.split(/\s+/).some((w) => w.startsWith(q))) return 2
    return n.includes(q) ? 3 : -1
  }
  const syn: ChaseHit[] = SYNDICATES.filter((s) => s.aliases.some((a) => score(a) >= 0)).map((s) => ({ kind: 'standing', id: s.id, name: s.name, label: 'Standing', hint: s.place }))
  const items = chaseable.names
    .map((name) => ({ name, s: score(name) }))
    .filter((x) => x.s >= 0)
    .sort((a, b) => a.s - b.s || a.name.length - b.name.length || a.name.localeCompare(b.name))
    .slice(0, limit)
    .map(({ name }): ChaseHit => ({ kind: 'item', name, label: chaseable!.map.get(name) ?? 'Item', hint: sourceHint(data, name) }))
  return [...items, ...syn].slice(0, limit)
}

/** A short "where from" for the search list: a syndicate, relics, the market or a drop. */
export function sourceHint(data: ChaseData, name: string): string | undefined {
  const r = data.items[name]
  const list = [...(data.sources[`${name} Blueprint`] ?? []), ...(data.sources[name] ?? []), ...(r?.parts ?? []).flatMap(([p]) => data.sources[p] ?? data.sources[`${p} Blueprint`] ?? [])]
  const syn = list.map(syndicateSource).find(Boolean)
  if (syn) return syn.def.name
  if (list.some((s) => / Relic\b/.test(s))) return 'Relics'
  if (r?.bpCredits) return 'Market'
  return list[0]?.replace(/ \([^)]*\)$/, '')
}

// ---------------------------------------------------------------- an item's plan

export type PartState = 'built' | 'blueprint' | 'missing'

export interface PartRow {
  name: string
  /** How many the recipe takes. */
  count: number
  have: number
  state: PartState
  /** True when the part is crafted from its own blueprint (a Warframe part), false for a Prime part that drops whole. */
  crafted: boolean
  sources: string[]
  /** Where a syndicate sells it, with the rank needed. */
  syndicate: { def: SyndicateDef; rank: number; standing: number | null } | null
  /** The Circuit tier that gives it, for Warframes in the Circuit's rotation. */
  circuitTier: number | null
  /** Relics in the inventory that can give it, with how many are owned. */
  relics: [string, number][]
}

export interface Material {
  name: string
  need: number
  have: number
  where: string | null
  drops: string[]
  made: [string, number][] | null
}

export interface ItemPlan {
  name: string
  recipe: Recipe | null
  label: string
  /** The main blueprint first, then the parts. Empty for mods and arcanes. */
  parts: PartRow[]
  materials: Material[]
  credits: number
  /** Standing to buy what is missing, by syndicate, when the cost is known. */
  standing: { def: SyndicateDef; amount: number; rank: number }[]
  /** For an item without a recipe (mod, arcane, resource): how many are owned and where it drops. */
  owned: number
  sources: string[]
  /** Next Circuit week with this Warframe, when it is in the rotation. */
  circuit: { start: number; offset: number } | null
}

const CIRCUIT_TIERS: Record<string, number> = { Neuroptics: 2, Chassis: 5, Systems: 8, Blueprint: 10 }

/** The next week (from this one) the normal Circuit offers this Warframe, or null. */
export function nextCircuitWeek(name: string, now: number): { start: number; offset: number } | null {
  const { normal, weekStart } = circuitWeek(now)
  for (let offset = 0; offset < NORMAL_ROTATION.length; offset++) {
    if (NORMAL_ROTATION[(normal + offset) % NORMAL_ROTATION.length].includes(name)) return { start: weekStart + offset * 7 * 86_400_000, offset }
  }
  return null
}

function partSuffix(item: string, part: string): string {
  return part.startsWith(item + ' ') ? part.slice(item.length + 1) : part
}

export function planItem(data: ChaseData, name: string, entries: Entry[], now: number): ItemPlan {
  const recipe = data.items[name] ?? null
  const label = recipe?.cat ?? data.other[name] ?? 'Item'
  const circuit = recipe?.cat === 'Warframe' ? nextCircuitWeek(name, now) : null
  const plan: ItemPlan = { name, recipe, label, parts: [], materials: [], credits: 0, standing: [], owned: owned(entries, name), sources: data.sources[name] ?? [], circuit }
  if (!recipe) return plan

  const need = new Map<string, number>()
  const addNeed = (n: string, c: number) => need.set(n, (need.get(n) ?? 0) + c)
  const standingBy = new Map<string, { def: SyndicateDef; amount: number; rank: number }>()

  const row = (partName: string, count: number, isMain: boolean): PartRow => {
    const sub = isMain ? recipe : data.items[partName]
    const bpName = `${isMain ? name : partName} Blueprint`
    const haveBuilt = isMain ? 0 : owned(entries, partName)
    const haveBp = owned(entries, bpName)
    const crafted = isMain || !!sub
    const state: PartState = !isMain && haveBuilt >= count ? 'built' : haveBp > 0 ? 'blueprint' : 'missing'
    const sources = crafted ? (data.sources[bpName] ?? data.sources[partName] ?? []) : (data.sources[partName] ?? [])
    const synSrc = sources.map(syndicateSource).find(Boolean) ?? null
    const standing = synSrc ? (sub?.bpStanding ?? recipe.bpStanding ?? null) : null
    const tierKey = isMain ? 'Blueprint' : partSuffix(name, partName)
    const circuitTier = circuit && CIRCUIT_TIERS[tierKey] ? CIRCUIT_TIERS[tierKey] : null
    if (state !== 'built' && sub) {
      // Still to craft: its own resources and credits count.
      for (const [m, c] of sub.parts) {
        if (isMain && isPart(data, name, m)) continue
        addNeed(m, c * (isMain ? 1 : count))
      }
      plan.credits += sub.credits * (isMain ? 1 : count)
    }
    if (state === 'missing' && synSrc && standing) {
      const s = standingBy.get(synSrc.def.id) ?? { def: synSrc.def, amount: 0, rank: 0 }
      s.amount += standing
      s.rank = Math.max(s.rank, synSrc.rank)
      standingBy.set(synSrc.def.id, s)
    }
    const relics = sources
      .map((s) => s.match(/^(.+? Relic)\b/)?.[1])
      .filter((r, i, all): r is string => !!r && all.indexOf(r) === i)
      .map((r): [string, number] => [r, owned(entries, r)])
      .filter(([, c]) => c > 0)
    return { name: isMain ? `${name} Blueprint` : partName, count, have: isMain ? haveBp : haveBuilt, state, crafted, sources, syndicate: synSrc ? { ...synSrc, standing } : null, circuitTier, relics }
  }

  plan.parts.push(row(name, 1, true))
  for (const [p, c] of recipe.parts) if (isPart(data, name, p)) plan.parts.push(row(p, c, false))
  plan.materials = [...need.entries()].map(([m, c]) => {
    const res = data.resources[m]
    return { name: m, need: c, have: owned(entries, m), where: res?.where ?? null, drops: (data.sources[m] ?? []).slice(0, 3), made: res?.made ?? null }
  })
  plan.standing = [...standingBy.values()]
  return plan
}

/** True when a recipe line is a part to build or find (not a resource): "Baruuk Chassis", "Nikana Prime Blade", a weapon. */
export function isPart(data: ChaseData, item: string, part: string): boolean {
  if (data.items[part]) return true
  if (part.startsWith(item + ' ') && (data.sources[part] || data.sources[`${part} Blueprint`])) return true
  return part.startsWith(item + ' ') && /\b(Blueprint|Barrel|Receiver|Stock|Blade|Hilt|Handle|Guard|Neuroptics|Chassis|Systems|Harness|Wings|Carapace|Cerebrum|Link|Grip|String|Gauntlet|Ornament|Head|Pouch|Boot|Disc|Stars|Band|Buckle|Chain|Limb)s?$/.test(part)
}

/** Materials still short, and how many parts are done, for the list on the left. */
export function planSummary(p: ItemPlan): { done: number; total: number; short: number } {
  if (!p.recipe) return { done: 0, total: 0, short: 0 }
  const done = p.parts.filter((r) => r.state !== 'missing').length
  return { done, total: p.parts.length, short: p.materials.filter((m) => m.have < m.need && m.name !== 'Credits').length }
}

// ---------------------------------------------------------------- bounty watching (world state boards)

/**
 * The watch key of a world state bounty (Cetus, Fortuna, Necralisk): the syndicate and the
 * bounty's name, Steel Path apart. Their boards always have the same level tiers; what changes
 * every rotation is which bounty each tier is.
 */
export function jobKey(syndicate: string, type: string | undefined, steel: boolean): string {
  return `job:${syndicate}:${steel ? 'sp:' : ''}${(type ?? '').toLowerCase()}`
}
