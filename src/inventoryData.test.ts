import { describe, expect, it } from 'vitest'
import { buildRows, filterRows, fromCsv, hint, overlayLabels, priceReq, relicOpenValue, reqKey, sortRows, toCsv, totals, type Entry, type Page } from './inventoryData'
import { indexItems, type MarketItem, type Price } from './market'

const items: MarketItem[] = [
  { slug: 'axi_a22_relic', name: 'Axi A22 Relic', tags: ['relic', 'axi'] },
  { slug: 'arcane_energize', name: 'Arcane Energize', maxRank: 5, tags: ['arcane_enhancement'] },
  { slug: 'braton_prime_stock', name: 'Braton Prime Stock', ducats: 25, tags: ['prime', 'component'] },
  { slug: 'wisp_prime_systems_blueprint', name: 'Wisp Prime Systems Blueprint', ducats: 100, tags: ['prime', 'component'] },
]
const index = indexItems(items)
const price = (sell: number | null, sellers = 3): Price => ({ sell, sellMedian: sell, buy: null, sellers, fetchedAt: 1 })
const entry = (name: string, slug: string | undefined, kind: Entry['kind'], count: number, rank?: number): Entry => ({ name, slug, kind, count, rank, seenAt: 1, source: 'scan' })

describe('inventory pricing', () => {
  it('prices relics intact, arcanes unranked unless maxed', () => {
    expect(priceReq(items[0])).toEqual({ slug: 'axi_a22_relic', ranked: false, subtype: 'intact' })
    expect(priceReq(items[1], 2)).toEqual({ slug: 'arcane_energize', ranked: true, subtype: undefined })
    const maxed = priceReq(items[1], 5)
    expect(maxed.rank).toBe(5)
    expect(reqKey(maxed)).toBe('arcane_energize@r5')
  })

  it('builds rows with totals, ducats per plat and hints', () => {
    const live = new Map<string, Price>([
      ['braton_prime_stock', price(1)],
      ['wisp_prime_systems_blueprint', price(48)],
      ['arcane_energize@r5', price(90)],
    ])
    const daily = new Map([['axia22relic', { name: 'Axi A22 Relic', plat: 6.4, volume: 10 }]])
    const rows = buildRows(
      [
        entry('Braton Prime Stock', 'braton_prime_stock', 'primePart', 7),
        entry('Wisp Prime Systems Blueprint', 'wisp_prime_systems_blueprint', 'primePart', 1),
        entry('Arcane Energize', 'arcane_energize', 'arcane', 2, 5),
        entry('Axi A22 Relic', 'axi_a22_relic', 'relic', 2),
        entry('Forma Blueprint', undefined, 'other', 12),
      ],
      index,
      live,
      daily,
    )
    const by = new Map(rows.map((r) => [r.entry.name, r]))
    expect(by.get('Braton Prime Stock')!.total).toBe(7)
    expect(by.get('Braton Prime Stock')!.dpp).toBe(25)
    expect(hint(by.get('Braton Prime Stock')!)).toBe('ducats')
    expect(hint(by.get('Wisp Prime Systems Blueprint')!)).toBe('sell')
    expect(by.get('Arcane Energize')!.plat).toBe(90)
    expect(by.get('Arcane Energize')!.rankNote).toBe('maxed')
    // No live price yet: the daily average, rounded.
    expect(by.get('Axi A22 Relic')!.plat).toBe(6)
    expect(by.get('Axi A22 Relic')!.live).toBe(false)
    expect(by.get('Forma Blueprint')!.plat).toBeNull()

    expect(sortRows(rows, 'total', false).map((r) => r.entry.name)).toEqual(['Arcane Energize', 'Wisp Prime Systems Blueprint', 'Axi A22 Relic', 'Braton Prime Stock', 'Forma Blueprint'])
    expect(sortRows(rows, 'count', false)[0].entry.name).toBe('Forma Blueprint')
    expect(sortRows(rows, 'name', false)[0].entry.name).toBe('Arcane Energize')
    expect(sortRows(rows, 'name', true)[0].entry.name).toBe('Wisp Prime Systems Blueprint')
    // Unpriced rows stay last when flipped too.
    expect(sortRows(rows, 'plat', true).at(-1)!.entry.name).toBe('Forma Blueprint')
    expect(sortRows(rows, 'ducats', false)[0].entry.name).toBe('Wisp Prime Systems Blueprint')
    expect(filterRows(rows, 'primePart', '').length).toBe(2)
    expect(filterRows(rows, 'all', 'prime stock').map((r) => r.entry.name)).toEqual(['Braton Prime Stock'])
    const t = totals(rows)
    expect(t).toEqual({ items: 5, pieces: 24, plat: 7 + 48 + 180 + 12, ducats: 175 + 100, unpriced: 0 })
  })

  it('writes and reads CSV', () => {
    const rows = buildRows([entry('Axi A22 Relic', 'axi_a22_relic', 'relic', 2), entry('Arcane Energize', 'arcane_energize', 'arcane', 3, 5)], index, new Map(), new Map())
    const csv = toCsv(rows)
    expect(csv.split('\n')[0]).toBe('Item,Kind,Rank,Amount,Ducats each,Plat each,Total plat')
    const back = fromCsv(csv, index, 9)
    expect(back.unknown).toEqual([])
    expect(back.entries.map((e) => [e.name, e.kind, e.count, e.rank])).toEqual([
      ['Axi A22 Relic', 'relic', 2, undefined],
      ['Arcane Energize', 'arcane', 3, 5],
    ])
    // No header: name, amount. Names are matched loosely; unknown names are kept.
    const loose = fromCsv('braton prime stock;4\n"Mystery, Thing",2\nbad line', index, 9)
    expect(loose.entries.map((e) => [e.name, e.slug, e.count, e.kind])).toEqual([
      ['Braton Prime Stock', 'braton_prime_stock', 4, 'primePart'],
      ['Mystery, Thing', undefined, 2, 'other'],
    ])
    expect(loose.unknown).toEqual(['Mystery, Thing'])
  })

  it('places labels on the tiles as parts of the window', () => {
    const page: Page = {
      screen: 'sell',
      kind: 'primePart',
      width: 2000,
      height: 1000,
      tiles: [
        { text: 'Braton Prime Stock', name: 'Braton Prime Stock', slug: 'braton_prime_stock', ducats: 25, score: 1, count: 3, countText: '3', rank: null, x: 100, y: 200, w: 200, h: 100 },
        { text: '??', name: null, slug: null, ducats: null, score: 0, count: 1, countText: null, rank: null, x: 400, y: 200, w: 200, h: 100 },
      ],
    }
    const { labels } = overlayLabels(page, index, new Map([['braton_prime_stock', price(2)]]), new Map())
    expect(labels).toEqual([{ x: 0.05, y: 0.2, w: 0.1, h: 0.1, plat: 2, live: true, ducats: 25, count: 3, hint: 'ducats', tradable: true }])
  })
})

describe('relicOpenValue', () => {
  const tables = [
    { name: 'Lith A1', refinement: 'Intact', rewards: [['Saryn Prime Neuroptics Blueprint', 25.33], ['Forma Blueprint', 25.33], ['Vectis Prime Blueprint', 11], ['Akbolto Prime Link', 2]] as [string, number][] },
  ]
  const daily = new Map([
    ['sarynprimeneuropticsblueprint', { name: 'Saryn Prime Neuroptics Blueprint', plat: 10, volume: 5 }],
    ['vectisprimeblueprint', { name: 'Vectis Prime Blueprint', plat: 20, volume: 5 }],
    ['akboltoprimelink', { name: 'Akbolto Prime Link', plat: 100, volume: 5 }],
  ])
  it('sums chance times price, Forma as nothing', () => {
    expect(relicOpenValue('Lith A1 Relic', tables, daily)).toBe(Math.round(2.533 + 2.2 + 2))
  })
  it('gives null for an unknown relic', () => {
    expect(relicOpenValue('Axi Z9 Relic', tables, daily)).toBeNull()
  })
})
