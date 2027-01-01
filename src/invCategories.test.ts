import { describe, expect, it } from 'vitest'
import { buildRows, type Entry } from './inventoryData'
import { MASTERABLES, categoryOf, inTab, isBuilt, isMissing, missingRows, tabCounts } from './invCategories'
import type { MarketIndex, MarketItem, Price } from './market'

const items: MarketItem[] = [
  { slug: 'gotva_prime', name: 'Gotva Prime', tags: ['weapon', 'primary'] },
  { slug: 'nyx_prime_chassis_blueprint', name: 'Nyx Prime Chassis Blueprint', tags: ['prime', 'component', 'blueprint', 'warframe'], ducats: 45 },
  { slug: 'magus_lockdown', name: 'Magus Lockdown', tags: ['arcane_enhancement'], maxRank: 5 },
  { slug: 'prisma_shade', name: 'Prisma Shade', tags: ['sentinel'] },
]
const index = { bySlug: new Map(items.map((i) => [i.slug, i])), byId: new Map(), byName: new Map() } as unknown as MarketIndex
const e = (slug: string, kind: Entry['kind']): Entry => ({ name: items.find((i) => i.slug === slug)!.name, slug, kind, count: 1, seenAt: 0, source: 'scan' })
const live = new Map<string, Price>([['gotva_prime', { sell: 64, sellMedian: 64, buy: null, sellers: 3, fetchedAt: 0 }]])

describe('inventory categories', () => {
  it('treats a built weapon as not tradable and leaves it unpriced', () => {
    expect(isBuilt(items[0])).toBe(true)
    expect(isBuilt(items[1])).toBe(false)
    const [row] = buildRows([e('gotva_prime', 'other')], index, live, new Map())
    expect(row.tradable).toBe(false)
    expect(row.plat).toBeNull()
    expect(row.item?.slug).toBe('gotva_prime')
    expect(categoryOf(row)).toBe('primary')
    expect(inTab(row, 'market')).toBe(false)
    expect(inTab(row, 'all')).toBe(true)
  })
  it('puts parts and arcanes in Market and their own tab', () => {
    const rows = buildRows([e('nyx_prime_chassis_blueprint', 'primePart'), e('magus_lockdown', 'arcane'), e('prisma_shade', 'other'), e('gotva_prime', 'other')], index, live, new Map())
    expect(rows.map((r) => categoryOf(r))).toEqual(['primePart', 'arcane', 'companion', 'primary'])
    const c = tabCounts(rows)
    expect(c.get('market')).toBe(2)
    expect(c.get('all')).toBe(4)
    expect(c.get('companion')).toBe(1)
  })
  it('files kinds it does not know by their tags, else Other', () => {
    expect(categoryOf({ entry: { ...e('gotva_prime', 'other'), kind: 'weapon' as Entry['kind'] }, item: undefined })).toBe('primary')
    expect(categoryOf({ entry: { ...e('gotva_prime', 'other'), name: 'Odd Trinket', kind: 'gizmo' as Entry['kind'] }, item: undefined })).toBe('other')
  })
})

describe('built items saved by name', () => {
  const c = (name: string, kind: Entry['kind'] = 'component') => categoryOf({ entry: { name, kind, count: 1, seenAt: 0, source: 'scan' }, item: undefined })
  it('files Warframes, weapons and companions from the Sell screen and Arsenal pickers', () => {
    expect(c('Nyx Prime')).toBe('warframe')
    expect(c('Saryn Prime')).toBe('warframe')
    expect(c('Torid')).toBe('primary')
    expect(c('Kuva Bramma')).toBe('primary')
    expect(c('Lex Prime')).toBe('secondary')
    expect(c('Nikana Prime')).toBe('melee')
    expect(c('Voidrig')).toBe('archwing')
    expect(c('Helios Prime')).toBe('companion')
    expect(c('Ignis Wraith', 'other')).toBe('primary')
  })
  it('leaves parts and blueprints where they are', () => {
    expect(c('Miter Barrel')).toBe('component')
    expect(c('Nyx Prime Chassis Blueprint', 'blueprint')).toBe('blueprint')
    expect(c('Mutagen Mass', 'resource')).toBe('resource')
  })
  it('never prices a built item saved by name, even when warframe.market lists it', () => {
    const [row] = buildRows([{ name: 'Gotva Prime', slug: 'gotva_prime', kind: 'component', count: 1, seenAt: 0, source: 'scan' }], index, live, new Map())
    expect(row.tradable).toBe(false)
    expect(row.plat).toBeNull()
  })
})

describe('missing items', () => {
  it('lists what gives mastery and is not saved, filed by slot', () => {
    const owned: Entry[] = [{ name: 'Nyx Prime', kind: 'component', count: 1, seenAt: 0, source: 'scan' }]
    const rows = missingRows(owned)
    const names = new Set(rows.map((r) => r.entry.name))
    expect(names.has('Nyx Prime')).toBe(false)
    expect(names.has('Saryn Prime')).toBe(true)
    expect(names.has('Torid')).toBe(true)
    const torid = rows.find((r) => r.entry.name === 'Torid')!
    expect(isMissing(torid)).toBe(true)
    expect(categoryOf(torid)).toBe('primary')
    expect(inTab(torid, 'market')).toBe(false)
    expect(rows.length).toBe(MASTERABLES.length - 1)
  })
  it('knows Kitgun chambers as secondaries', () => {
    expect(categoryOf({ entry: { name: 'Catchmoon', kind: 'component', count: 1, seenAt: 0, source: 'scan' }, item: undefined })).toBe('secondary')
  })
})
