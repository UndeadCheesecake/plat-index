import { describe, expect, it } from 'vitest'
import { indexItems, type MarketItem, type Price } from './market'
import { SABOTAGE_TIERS, SPY_TIERS, notWorthCard, spyEarnings, spyRows, type SpyTier } from './spy'

const items: MarketItem[] = [
  { slug: 'serration', name: 'Serration', tags: ['mod'], maxRank: 10 },
  { slug: 'lith_a14_relic', name: 'Lith A14 Relic', tags: ['relic', 'lith'] },
  { slug: 'lith_g15_relic', name: 'Lith G15 Relic', tags: ['relic', 'lith'] },
  { slug: 'ivara_systems_blueprint', name: 'Ivara Systems Blueprint', tags: ['component'] },
]
const index = indexItems(items)
const tier: SpyTier = {
  id: 't',
  title: 'Test',
  nodes: [],
  rotations: {
    A: [{ name: 'Serration', chance: 50 }],
    B: [{ name: 'Lith A14 Relic', chance: 10 }, { name: 'Lith G15', chance: 10 }],
    C: [{ name: 'Ivara Systems Blueprint', chance: 22.56 }, { name: '100 Endo', chance: 30 }],
  },
}
const price = (v: number, sold: number | null = 50): Price => ({ sell: v, sellMedian: v, buy: null, sellers: 5, fetchedAt: 0, sold24h: sold })

describe('Spy missions', () => {
  it('keeps only mods and relics the market trades', () => {
    expect(spyRows(tier, index).map((r) => r.item.slug)).toEqual(['serration', 'lith_a14_relic', 'lith_g15_relic'])
  })
  it('works out plat per run and the big hit', () => {
    const prices = new Map([['serration', price(10)], ['lith_a14_relic', price(20)], ['lith_g15_relic', price(4, 1)]])
    const rows = spyRows(tier, index)
    const e = spyEarnings(rows, prices, false)
    expect(e.perRun).toBeCloseTo(0.5 * 10 + 0.1 * 20)
    expect(e.bigHit).toBe(30)
    expect(e.bigHitRows.map((r) => r.item.slug)).toEqual(['serration', 'lith_a14_relic'])
    // Slow sellers count once they are asked for.
    expect(spyEarnings(rows, prices, true).perRun).toBeCloseTo(0.5 * 10 + 0.1 * 20 + 0.1 * 4)
  })
  it('drops the card under a 15 p Big Hit Run, once every item is priced', () => {
    const rows = spyRows(tier, index)
    const at = (serration: number) => new Map([['serration', price(serration)], ['lith_a14_relic', price(5)], ['lith_g15_relic', price(9, 1)]])
    expect(notWorthCard(rows, at(9), false)).toBe(true)
    expect(notWorthCard(rows, at(10), false)).toBe(false)
    // The slow relic lifts it over the line when slow sellers are shown.
    expect(notWorthCard(rows, at(9), true)).toBe(false)
    expect(notWorthCard(rows, new Map([['serration', price(1)]]), false)).toBe(false)
  })
  it('has every tier from the wiki', () => {
    expect(SPY_TIERS.map((t) => t.title)).toEqual(expect.arrayContaining(['Tier 1', 'Tier 2', 'Tier 3', 'Kuva Fortress', 'Lua', 'Venus Proxima', 'Neptune Proxima', 'Pluto Proxima', 'Veil Proxima', 'Fornax']))
    expect(SPY_TIERS).toHaveLength(10)
  })
})

describe('Sabotage missions', () => {
  it('has three caches per mission, and a mission reward in the Void', () => {
    expect(SABOTAGE_TIERS.map((t) => [t.title, Object.keys(t.rotations).join()])).toEqual([
      ['Naeglar', 'A,B,C'],
      ['Cervantes', 'A,B,C'],
      ['Marduk', 'A,B,C,End'],
      ['Stribog', 'A,B,C,End'],
      ['Galilea', 'End'],
    ])
  })
  it('counts the mission reward and lists keys, but not Endo or blueprints', () => {
    const idx = indexItems([
      ...items,
      { slug: 'mutalist_alad_v_nav_coordinate', name: 'Mutalist Alad V Nav Coordinate', tags: ['misc'] },
      { slug: 'xiphos_avionics_blueprint', name: 'Xiphos Avionics Blueprint', tags: ['blueprint'] },
    ])
    const run: SpyTier = {
      id: 's',
      title: 'Test',
      nodes: [],
      sabotage: true,
      rotations: {
        A: [{ name: '200 Endo', chance: 100 }],
        C: [{ name: 'Mutalist Alad V Nav Coordinate', chance: 10 }, { name: 'Xiphos Avionics Blueprint', chance: 1 }],
        End: [{ name: 'Lith A14 Relic', chance: 50 }],
      },
    }
    const rows = spyRows(run, idx)
    expect(rows.map((r) => [r.item.slug, r.rotation])).toEqual([['mutalist_alad_v_nav_coordinate', 'C'], ['lith_a14_relic', 'End']])
    const e = spyEarnings(rows, new Map([['mutalist_alad_v_nav_coordinate', price(10)], ['lith_a14_relic', price(4)]]), false)
    expect(e.perRun).toBeCloseTo(0.1 * 10 + 0.5 * 4)
    expect(e.bigHit).toBe(14)
  })
})
