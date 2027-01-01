import drops from './data/farmDrops.json'
import { findItem, isSlow, priceValue, type MarketIndex, type MarketItem, type Price } from './market'
import type { PlatFarm } from './platFarmData'

// Expected plat per run for the farm cards: every reward's drop chance times its price, added up
// over what one run gives. Drop tables are DE's, via WFCD warframe-drop-data (scripts/farm-drops.py).

const TABLES = drops as Record<string, { name: string; chance: number }[]>

export interface FarmRow {
  item: MarketItem
  /** Which part of the run it drops from ("Teralyst", "Rotation C"). */
  part: string
  /** Percent chance in that table. */
  chance: number
  /** Rewards from that table per run. */
  weight: number
}

/** The rewards of a farm's run that warframe.market trades, one row per table it drops from. */
export function farmRows(farm: PlatFarm, index: MarketIndex | null): FarmRow[] {
  const rows: FarmRow[] = []
  for (const part of farm.run?.parts ?? []) {
    for (const r of TABLES[part.table] ?? []) {
      const item = findItem(index, r.name)
      if (item) rows.push({ item, part: part.label, chance: r.chance, weight: part.weight })
    }
  }
  return rows
}

export interface RunEarnings {
  /** Expected platinum from one run. */
  perRun: number
  /** The best reward of every part together; only for runs that give one reward per part. */
  bigHit: number | null
  bigHitRows: FarmRow[]
}

/** Slow sellers count for nothing unless `includeSlow`, so the figure is what you can really sell. */
export function runEarnings(rows: FarmRow[], prices: Map<string, Price>, includeSlow: boolean): RunEarnings {
  let perRun = 0
  const best = new Map<string, { row: FarmRow; value: number }>()
  let wholeParts = true
  for (const row of rows) {
    if (row.weight !== 1) wholeParts = false
    const p = prices.get(row.item.slug)
    if (!includeSlow && isSlow(p)) continue
    const value = priceValue(p) ?? 0
    perRun += row.weight * (row.chance / 100) * value
    const b = best.get(row.part)
    if (value > 0 && (!b || value > b.value)) best.set(row.part, { row, value })
  }
  if (!wholeParts || best.size < 2) return { perRun, bigHit: null, bigHitRows: [] }
  const picks = [...best.values()]
  return { perRun, bigHit: picks.reduce((a, b) => a + b.value, 0), bigHitRows: picks.map((b) => b.row) }
}
