import { describe, expect, it } from 'vitest'
import { indexItems, type MarketItem } from './market'
import {
  checkable,
  cheapestOther,
  defaultRank,
  defaultSubtype,
  findOwnOrder,
  formProblem,
  orderFor,
  sellOrdersByItem,
  undercutOf,
  undercutPrice,
  type Book,
  type BookOrder,
  type ItemDetail,
  type Order,
} from './selling'

const relic: ItemDetail = { id: 'r1', slug: 'axi_a1_relic', name: 'Axi A1 Relic', maxRank: null, maxCharges: null, subtypes: ['intact', 'exceptional', 'flawless', 'radiant'], bulkTradable: true, maxAmberStars: null, maxCyanStars: null, ducats: null, thumb: null }
const arcane: ItemDetail = { ...relic, id: 'a1', slug: 'arcane_energize', name: 'Arcane Energize', maxRank: 5, subtypes: [], bulkTradable: false }
const part: ItemDetail = { ...relic, id: 'p1', slug: 'braton_prime_stock', name: 'Braton Prime Stock', subtypes: [], bulkTradable: false }
const items: MarketItem[] = [
  { id: 'p1', slug: 'braton_prime_stock', name: 'Braton Prime Stock', tags: ['prime'] },
  { id: 'a1', slug: 'arcane_energize', name: 'Arcane Energize', maxRank: 5, tags: ['arcane_enhancement'] },
]
const index = indexItems(items)
const order = (o: Partial<Order>): Order => ({ id: 'o', type: 'sell', platinum: 10, quantity: 1, visible: true, itemId: 'p1', ...o })
const row = (platinum: number, mine = false, user = 'x'): BookOrder => ({ platinum, quantity: 1, perTrade: 1, rank: null, subtype: null, user, status: 'ingame', reputation: 0, mine })
const bookOf = (...sell: BookOrder[]): Book => ({ sell, buy: [], fetchedAt: 1 })

describe('sell form', () => {
  it('starts relics intact and arcanes at the rank you have', () => {
    expect(defaultSubtype(relic)).toBe('intact')
    expect(defaultSubtype(part)).toBeUndefined()
    expect(defaultRank(arcane, 3)).toBe(3)
    expect(defaultRank(arcane, 9)).toBe(5)
    expect(defaultRank(arcane, null)).toBe(0)
    expect(defaultRank(part, 2)).toBeUndefined()
  })

  it('sends only the fields the item takes', () => {
    expect(orderFor(part, { type: 'sell', platinum: 7, quantity: 2, visible: true, rank: 3, subtype: 'radiant' })).toEqual({ itemId: 'p1', type: 'sell', platinum: 7, quantity: 2, visible: true })
    expect(orderFor(arcane, { type: 'sell', platinum: 40, quantity: 1, visible: false, rank: 5 })).toEqual({ itemId: 'a1', type: 'sell', platinum: 40, quantity: 1, visible: false, rank: 5 })
    expect(orderFor(relic, { type: 'buy', platinum: 3, quantity: 6, visible: true, perTrade: 3, subtype: 'bogus' })).toEqual({ itemId: 'r1', type: 'buy', platinum: 3, quantity: 6, visible: true, perTrade: 3, subtype: 'intact' })
  })

  it('catches bad numbers before sending', () => {
    expect(formProblem(NaN, 1)).toMatch(/price/)
    expect(formProblem(0, 1)).toMatch(/price/)
    expect(formProblem(5, 0)).toMatch(/quantity/)
    expect(formProblem(5, 5, 3)).toMatch(/multiple of 3/)
    expect(formProblem(5, 6, 3)).toBeNull()
  })
})

describe('own orders', () => {
  const list = [order({ id: 'a', itemId: 'a1', rank: 0 }), order({ id: 'b', itemId: 'a1', rank: 5, platinum: 90 }), order({ id: 'c', type: 'buy', itemId: 'p1' })]
  it('finds the order of the same item, type and rank', () => {
    expect(findOwnOrder(list, items[1], 'sell', 5)?.id).toBe('b')
    expect(findOwnOrder(list, items[1], 'sell', 2)).toBeUndefined()
    expect(findOwnOrder(list, items[0], 'sell')).toBeUndefined()
    expect(findOwnOrder(list, items[0], 'buy')?.id).toBe('c')
  })
  it('groups sell orders by item', () => {
    const m = sellOrdersByItem(list)
    expect(m.get('a1')?.map((o) => o.id)).toEqual(['a', 'b'])
    expect(m.has('p1')).toBe(false)
  })
  it('checks only visible sell orders of known items', () => {
    const l = [order({ id: '1' }), order({ id: '2', visible: false }), order({ id: '3', type: 'buy' }), order({ id: '4', itemId: 'gone' })]
    expect(checkable(l, index).map((c) => c.order.id)).toEqual(['1'])
  })
})

describe('undercuts', () => {
  it('flags a listing when someone else online asks less', () => {
    const u = undercutOf(order({ platinum: 15 }), items[0], bookOf(row(12, false, 'cheap'), row(14), row(15, true), row(20)))!
    expect(u.cheapest.user).toBe('cheap')
    expect(u.by).toBe(3)
    expect(u.under).toBe(2)
    expect(undercutPrice(u)).toBe(11)
  })
  it('is not undercut by its own order or by equal prices', () => {
    expect(undercutOf(order({ platinum: 12 }), items[0], bookOf(row(10, true), row(12), row(13)))).toBeNull()
    expect(undercutOf(order({ platinum: 12 }), items[0], bookOf(row(12, true)))).toBeNull()
    expect(cheapestOther(bookOf(row(5, true), row(8)))?.platinum).toBe(8)
  })
  it('compares bundles per item and reprices the whole bundle', () => {
    // 6 relics for 30 p is 5 p each; another seller at 4 p each undercuts it.
    const u = undercutOf(order({ platinum: 30, perTrade: 6 }), items[0], bookOf(row(4)))!
    expect(u.by).toBe(1)
    expect(undercutPrice(u)).toBe(18)
  })
})

describe('trade status', () => {
  it('shows what warframe.market said, else what was picked, else the sign-in answer', async () => {
    const { shownStatus } = await import('./selling')
    const me = { id: '1', ingameName: 'A', slug: 'a', status: 'online' }
    expect(shownStatus(null, me)).toBe('online')
    expect(shownStatus({ status: null, wanted: 'ingame', connected: false, error: null }, me)).toBe('ingame')
    expect(shownStatus({ status: 'invisible', wanted: 'ingame', connected: true, error: null }, me)).toBe('invisible')
    expect(shownStatus(null, null)).toBe(null)
  })
})
