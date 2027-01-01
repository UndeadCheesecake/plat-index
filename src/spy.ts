import sabotageData from './data/sabotageRewards.json'
import spyData from './data/spyRewards.json'
import { findItem, isSlow, priceValue, type MarketIndex, type MarketItem, type Price } from './market'

// Spy mission rewards: one per vault, from rotation A, B and C in turn, so a run that cracks all three
// vaults gets one drop from each. Star chart tiers come from WFCD's warframe-drop-data (DE's official
// drop tables); the Railjack Proxima tables from the Warframe wiki's Spy/Rewards page.
//
// Sabotage works the same way with resource caches: cache 1, 2 and 3 give rotation A, B and C. Void Sabotage
// also gives a relic for finishing the mission ("End"), and Galilea gives only that reward. Tables: scripts/sabotage-rewards.py.

export type Rotation = 'A' | 'B' | 'C' | 'End'
export const ROTATIONS: Rotation[] = ['A', 'B', 'C', 'End']

export interface SpyTier {
  id: string
  title: string
  nodes: string[]
  railjack?: boolean
  sabotage?: boolean
  rotations: Partial<Record<Rotation, { name: string; chance: number }[]>>
}

export const SPY_TIERS = spyData as SpyTier[]
export const SABOTAGE_TIERS = sabotageData as SpyTier[]

export interface SpyRow {
  item: MarketItem
  rotation: Rotation
  /** Percent chance for this vault's, cache's or mission's reward. */
  chance: number
}

/** What kinds of reward are listed: mods, relics and keys (the Mutalist Alad V Nav Coordinate is "misc"). */
const LISTED = ['mod', 'relic', 'misc']

/** The tier's mods, relics and keys that are traded on warframe.market. Everything else is left out. */
export function spyRows(tier: SpyTier, index: MarketIndex | null): SpyRow[] {
  const rows: SpyRow[] = []
  for (const rotation of ROTATIONS) {
    for (const r of tier.rotations[rotation] ?? []) {
      const item = findItem(index, r.name)
      if (item && LISTED.some((t) => item.tags.includes(t))) rows.push({ item, rotation, chance: r.chance })
    }
  }
  return rows
}

export interface SpyEarnings {
  /** Expected platinum from one run that cracks all three vaults (or finds all three caches). */
  perRun: number
  /** The best drop of each vault or cache together: the most one run can give. */
  bigHit: number
  bigHitRows: SpyRow[]
}

/** A run whose Big Hit Run is under this has no card. */
export const MIN_BIG_HIT = 15

/** True once every item of the run has been priced and its Big Hit Run is too small for a card. */
export function notWorthCard(rows: SpyRow[], prices: Map<string, Price>, includeSlow: boolean): boolean {
  return rows.length > 0 && rows.every((r) => prices.has(r.item.slug)) && spyEarnings(rows, prices, includeSlow).bigHit < MIN_BIG_HIT
}

/** Slow sellers count for nothing unless `includeSlow`, so the figure is what you can really sell. */
export function spyEarnings(rows: SpyRow[], prices: Map<string, Price>, includeSlow: boolean): SpyEarnings {
  let perRun = 0
  let bigHit = 0
  const bigHitRows: SpyRow[] = []
  for (const rotation of ROTATIONS) {
    let best: SpyRow | null = null
    let bestValue = 0
    for (const row of rows.filter((r) => r.rotation === rotation)) {
      const p = prices.get(row.item.slug)
      if (!includeSlow && isSlow(p)) continue
      const value = priceValue(p) ?? 0
      perRun += (row.chance / 100) * value
      if (value > bestValue) {
        best = row
        bestValue = value
      }
    }
    bigHit += bestValue
    if (best) bigHitRows.push(best)
  }
  return { perRun, bigHit, bigHitRows }
}
