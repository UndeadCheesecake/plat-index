import sources from './data/platSources.json'
import { findItem, isSlow, priceValue, type MarketIndex, type MarketItem, type Price } from './market'

// Syndicate offerings, arcane Vosfor values and Loid's Arcane Collections, from DE's public export
// (via calamity-inc's warframe-public-export-plus), matched to warframe.market slugs when the data
// was generated (scripts/plat-sources.py). Nothing here is fetched at runtime.

export type Rarity = 'common' | 'uncommon' | 'rare' | 'legendary'

export interface SyndicateOffer {
  slug: string
  standing: number
  rank: number
}

export interface Syndicate {
  id: string
  name: string
  items: SyndicateOffer[]
}

export interface ArcaneInfo {
  slug: string
  rarity: string
  /** Vosfor from dissolving one unranked copy. */
  vosfor: number
}

export interface LoidPack {
  id: string
  name: string
  rolls: number
  weights: Partial<Record<Rarity, number>>
  items: { slug: string; rarity: string }[]
}

interface Sources {
  syndicates: Syndicate[]
  arcanes: ArcaneInfo[]
  loid: { vosfor: number; credits: number; packs: LoidPack[] }
}

const DATA = sources as Sources
export const SYNDICATES = DATA.syndicates
export const ARCANES = DATA.arcanes
export const LOID = DATA.loid

/** Syndicates shown until the player picks: the ones whose offerings are mostly arcanes. */
export const DEFAULT_SYNDICATES = ['cetus', 'solaris', 'vox', 'quills', 'entratilab', 'zariman', 'hex']

// ---------------------------------------------------------------- syndicates

export interface SyndicateRow {
  item: MarketItem
  standing: number
  rank: number
  /** Plat per 1,000 standing, null until priced. */
  perK: number | null
}

export function syndicateRows(s: Syndicate, index: MarketIndex | null, prices: Map<string, Price>): SyndicateRow[] {
  const rows: SyndicateRow[] = []
  for (const o of s.items) {
    const item = index?.bySlug.get(o.slug)
    if (!item) continue
    const p = priceValue(prices.get(o.slug))
    rows.push({ item, standing: o.standing, rank: o.rank, perK: p === null ? null : (p * 1000) / o.standing })
  }
  return rows.sort((a, b) => (b.perK ?? -1) - (a.perK ?? -1))
}

// ---------------------------------------------------------------- Loid

export interface PackValue {
  pack: LoidPack
  /** Expected plat from one collection (all rolls), null until enough is priced. */
  value: number | null
  /** The dearest arcanes it can give, dearest first. */
  best: { item: MarketItem; price: number }[]
}

/**
 * What one Arcane Collection is worth on average: every roll picks a rarity by its weight, then one
 * arcane of that rarity at random. Rarities with nothing priced yet are left out of the weighting.
 */
export function packValue(pack: LoidPack, index: MarketIndex | null, prices: Map<string, Price>): PackValue {
  const byRarity = new Map<string, number[]>()
  const best: { item: MarketItem; price: number }[] = []
  for (const it of pack.items) {
    const p = priceValue(prices.get(it.slug))
    const item = index?.bySlug.get(it.slug)
    if (p === null || !item) continue
    byRarity.set(it.rarity, [...(byRarity.get(it.rarity) ?? []), p])
    best.push({ item, price: p })
  }
  let weight = 0
  let sum = 0
  for (const [rarity, w] of Object.entries(pack.weights)) {
    const list = byRarity.get(rarity)
    if (!w || !list?.length) continue
    weight += w
    sum += (w * list.reduce((a, b) => a + b, 0)) / list.length
  }
  best.sort((a, b) => b.price - a.price)
  return { pack, value: weight > 0 ? (pack.rolls * sum) / weight : null, best }
}

export function packValues(index: MarketIndex | null, prices: Map<string, Price>): PackValue[] {
  return LOID.packs.map((p) => packValue(p, index, prices)).sort((a, b) => (b.value ?? -1) - (a.value ?? -1))
}

/** Plat one Vosfor is worth when spent on the best collection. */
export function vosforPlat(values: PackValue[]): number | null {
  const top = values.find((v) => v.value !== null)
  return top?.value ? top.value / LOID.vosfor : null
}

// ---------------------------------------------------------------- Vosfor

export interface DissolveRow {
  item: MarketItem
  vosfor: number
  price: number | null
  /** What its Vosfor buys in plat through the best collection. */
  vosforValue: number | null
  slow: boolean
  dissolve: boolean
}

/**
 * Every tradable arcane, cheapest first, marked for dissolving when it sells for less than its Vosfor
 * buys at Loid, or when hardly anyone buys it.
 */
export function dissolveRows(index: MarketIndex | null, prices: Map<string, Price>, perVosfor: number | null): DissolveRow[] {
  const rows: DissolveRow[] = []
  for (const a of ARCANES) {
    const item = index?.bySlug.get(a.slug)
    if (!item) continue
    const p = prices.get(a.slug)
    const price = priceValue(p)
    const vosforValue = perVosfor === null ? null : a.vosfor * perVosfor
    const slow = isSlow(p)
    const dissolve = price !== null && (slow || (vosforValue !== null && price < vosforValue))
    rows.push({ item, vosfor: a.vosfor, price, vosforValue, slow, dissolve })
  }
  return rows.sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity) || a.item.name.localeCompare(b.item.name))
}

// ---------------------------------------------------------------- Aya

export interface AyaRow {
  item: MarketItem
  aya: number
  price: number | null
  perAya: number | null
}

/** Relics cost Aya; Varzia's other stock is Regal Aya or Market packs. One Aya each unless the worldstate says a small number. */
export function ayaCost(entry: { ducats?: number; credits?: number }): number {
  return [entry.ducats, entry.credits].find((v): v is number => typeof v === 'number' && v > 0 && v <= 10) ?? 1
}

export function ayaRows(
  stock: { item?: string; uniqueName?: string; ducats?: number; credits?: number }[],
  index: MarketIndex | null,
  prices: Map<string, Price>,
): AyaRow[] {
  const rows: AyaRow[] = []
  for (const s of stock) {
    const item = findItem(index, s.item, s.uniqueName)
    if (!item || !item.tags.includes('relic') || rows.some((r) => r.item.slug === item.slug)) continue
    const aya = ayaCost(s)
    const price = priceValue(prices.get(item.slug))
    rows.push({ item, aya, price, perAya: price === null ? null : price / aya })
  }
  return rows.sort((a, b) => (b.perAya ?? -1) - (a.perAya ?? -1))
}
