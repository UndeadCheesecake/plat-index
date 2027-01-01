import { describe, expect, it } from 'vitest'
import { PRICE_MAX_AGE, findItem, indexItems, nameKey, needsFetch, priceValue, searchItems, type MarketItem, type Price } from './market'
import { PLAT_FARMS } from './platFarmData'

const ITEMS: MarketItem[] = [
  { slug: 'ash_prime_set', name: 'Ash Prime Set', tags: ['set'], gameRef: '/Lotus/Powersuits/Ninja/AshPrime', ducats: 170 },
  { slug: 'arcane_energize', name: 'Arcane Energize', tags: [], maxRank: 5 },
  { slug: 'spring_loaded_blade', name: 'Spring-Loaded Blade', tags: [] },
  { slug: 'primed_pressure_point', name: 'Primed Pressure Point', tags: [], gameRef: '/Lotus/Upgrades/Mods/Melee/Expert/WeaponMeleeDamageModExpert', maxRank: 10 },
]
const index = indexItems(ITEMS)

describe('warframe.market item lookup', () => {
  it('matches names loosely', () => {
    expect(nameKey('Spring-Loaded Blade')).toBe(nameKey('spring loaded blade'))
    expect(findItem(index, 'Spring Loaded Blade')?.slug).toBe('spring_loaded_blade')
  })
  it("matches Baro's store paths before names", () => {
    expect(findItem(index, 'Something else', '/Lotus/StoreItems/Upgrades/Mods/Melee/Expert/WeaponMeleeDamageModExpert')?.slug).toBe('primed_pressure_point')
  })
  it('finds a set by the frame name', () => {
    expect(findItem(index, 'Ash Prime')?.slug).toBe('ash_prime_set')
  })
  it('leaves out what the market does not trade', () => {
    expect(findItem(index, 'Forma')).toBeUndefined()
  })
  it('searches by every word', () => {
    expect(searchItems(index, 'ash set').map((i) => i.slug)).toEqual(['ash_prime_set'])
    expect(searchItems(index, '')).toEqual([])
  })
  it('prices by the median seller, else the cheapest', () => {
    expect(priceValue({ sell: 40, sellMedian: 41, buy: 30, sellers: 5, fetchedAt: 0 })).toBe(40)
    expect(priceValue({ sell: null, sellMedian: null, buy: null, sellers: 0, fetchedAt: 0 })).toBeNull()
  })
  it('keeps every farm list short enough to stay polite to warframe.market', () => {
    const total = PLAT_FARMS.reduce((n, f) => n + f.items.length, 0)
    expect(total).toBeLessThanOrEqual(60)
    for (const f of PLAT_FARMS) expect(new Set(f.items).size).toBe(f.items.length)
  })
})

describe('slow sellers', () => {
  it('counts fewer than five a day as slow, unknown as not slow', async () => {
    const { isSlow } = await import('./market')
    expect(isSlow({ sell: 1, sellMedian: 1, buy: null, sellers: 1, fetchedAt: 0, sold24h: 4 })).toBe(true)
    expect(isSlow({ sell: 1, sellMedian: 1, buy: null, sellers: 1, fetchedAt: 0, sold24h: 5 })).toBe(false)
    expect(isSlow({ sell: 1, sellMedian: 1, buy: null, sellers: 1, fetchedAt: 0 })).toBe(false)
  })
})

describe('what to fetch', () => {
  const now = 1_000_000_000
  const p = (age: number, volumeAge: number | null): Price => ({ sell: 1, sellMedian: 1, buy: null, sellers: 1, fetchedAt: now - age, volumeAt: volumeAge === null ? undefined : now - volumeAge })
  const have = new Map([
    ['fresh', p(60e3, 60e3)],
    ['stale', p(PRICE_MAX_AGE + 1, 60e3)],
    ['noCount', p(60e3, null)],
  ])
  const slugs = ['fresh', 'stale', 'noCount', 'new']
  it('asks for missing and stale prices first, and nothing that is fresh', () => {
    expect(needsFetch(slugs, have, now, 'price')).toEqual(['stale', 'new'])
  })
  it('then asks for missing sales counts', () => {
    expect(needsFetch(slugs, have, now, 'volume')).toEqual(['noCount', 'new'])
  })
  it('Refresh refetches prices older than ten minutes', () => {
    expect(needsFetch(slugs, have, now, 'price', true)).toEqual(['stale', 'new'])
    expect(needsFetch(['fresh'], new Map([['fresh', p(11 * 60e3, 0)]]), now, 'price', true)).toEqual(['fresh'])
  })
})
