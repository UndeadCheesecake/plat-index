import { describe, expect, it } from 'vitest'
import { indexItems, type MarketItem, type Price } from './market'
import { ARCANES, LOID, SYNDICATES, ayaCost, ayaRows, dissolveRows, packValue, syndicateRows, vosforPlat, type LoidPack } from './platSources'

const price = (v: number, sold: number | null = 50): Price => ({ sell: v, sellMedian: v, buy: null, sellers: 5, fetchedAt: 0, sold24h: sold })

describe('bundled data', () => {
  it('has the syndicates, arcanes and all nine collections', () => {
    expect(SYNDICATES.map((s) => s.name)).toContain('Ostron')
    expect(SYNDICATES.find((s) => s.id === 'cetus')?.items.some((i) => i.slug === 'exodia_might')).toBe(true)
    expect(ARCANES.find((a) => a.slug === 'arcane_energize')?.vosfor).toBeGreaterThan(0)
    expect(LOID.packs).toHaveLength(9)
    for (const p of LOID.packs) expect(p.items.length).toBeGreaterThan(0)
  })
})

describe('syndicates', () => {
  it('sorts offerings by plat per 1,000 standing', () => {
    const items: MarketItem[] = [
      { slug: 'a', name: 'A', tags: ['arcane_enhancement'] },
      { slug: 'b', name: 'B', tags: ['mod'] },
    ]
    const rows = syndicateRows(
      { id: 's', name: 'S', items: [{ slug: 'a', standing: 10000, rank: 5 }, { slug: 'b', standing: 25000, rank: 3 }, { slug: 'gone', standing: 1, rank: 0 }] },
      indexItems(items),
      new Map([['a', price(10)], ['b', price(50)]]),
    )
    expect(rows.map((r) => [r.item.slug, r.perK])).toEqual([['b', 2], ['a', 1]])
  })
})

describe('Loid and Vosfor', () => {
  const items: MarketItem[] = ['c1', 'c2', 'r1', 'l1'].map((slug) => ({ slug, name: slug.toUpperCase(), tags: ['arcane_enhancement'] }))
  const index = indexItems(items)
  const pack: LoidPack = {
    id: 'p',
    name: 'Test Collection',
    rolls: 3,
    weights: { common: 0.6, rare: 0.3, legendary: 0.1 },
    items: [{ slug: 'c1', rarity: 'common' }, { slug: 'c2', rarity: 'common' }, { slug: 'r1', rarity: 'rare' }, { slug: 'l1', rarity: 'legendary' }],
  }
  it('averages each rarity and weights the rolls', () => {
    const prices = new Map([['c1', price(2)], ['c2', price(4)], ['r1', price(10)], ['l1', price(100)]])
    const v = packValue(pack, index, prices)
    // 3 × (0.6 × 3 + 0.3 × 10 + 0.1 × 100) = 44.4
    expect(v.value).toBeCloseTo(44.4)
    expect(v.best[0].item.slug).toBe('l1')
    expect(vosforPlat([v])).toBeCloseTo(44.4 / 200)
  })
  it('leaves unpriced rarities out of the weighting', () => {
    const v = packValue(pack, index, new Map([['c1', price(2)]]))
    expect(v.value).toBeCloseTo(6)
  })
  it('marks cheap and slow arcanes for dissolving', () => {
    const energize = ARCANES.find((a) => a.slug === 'arcane_energize')!
    const nullifier = ARCANES.find((a) => a.slug === 'arcane_nullifier')!
    const idx = indexItems([
      { slug: energize.slug, name: 'Arcane Energize', tags: ['arcane_enhancement'] },
      { slug: nullifier.slug, name: 'Arcane Nullifier', tags: ['arcane_enhancement'] },
    ])
    const rows = dissolveRows(idx, new Map([['arcane_energize', price(60)], ['arcane_nullifier', price(3)]]), 0.5)
    expect(rows.map((r) => [r.item.slug, r.dissolve])).toEqual([
      ['arcane_nullifier', 3 < nullifier.vosfor * 0.5],
      ['arcane_energize', false],
    ])
    const slow = dissolveRows(idx, new Map([['arcane_energize', price(60, 1)]]), 0.5)
    expect(slow.find((r) => r.item.slug === 'arcane_energize')?.dissolve).toBe(true)
  })
})

describe('Aya', () => {
  it('ranks Varzia relics by plat per Aya and skips the rest', () => {
    const index = indexItems([
      { slug: 'axi_a1_relic', name: 'Axi A1 Relic', tags: ['relic'] },
      { slug: 'lith_b2_relic', name: 'Lith B2 Relic', tags: ['relic'] },
      { slug: 'mesa_prime_set', name: 'Mesa Prime Set', tags: ['set'] },
    ])
    const rows = ayaRows(
      [{ item: 'Axi A1 Relic', ducats: 1 }, { item: 'Lith B2 Relic', ducats: 2 }, { item: 'Mesa Prime', ducats: 400 }],
      index,
      new Map([['axi_a1_relic', price(5)], ['lith_b2_relic', price(16)]]),
    )
    expect(rows.map((r) => [r.item.slug, r.perAya])).toEqual([['lith_b2_relic', 8], ['axi_a1_relic', 5]])
    expect(ayaCost({ ducats: 300 })).toBe(1)
  })
})
