import { describe, expect, it } from 'vitest'
import { farmRows, runEarnings } from './farmRuns'
import { indexItems, type MarketItem, type Price } from './market'
import { PLAT_FARMS } from './platFarmData'

const price = (v: number, sold: number | null = 50): Price => ({ sell: v, sellMedian: v, buy: null, sellers: 5, fetchedAt: 0, sold24h: sold })
const arcanes = ['Arcane Energize', 'Arcane Grace', 'Arcane Tempo', 'Arcane Pulse', 'Arcane Pistoleer', 'Arcane Tanker', 'Ayatan Orta Sculpture']
const items: MarketItem[] = arcanes.map((name) => ({ slug: name.toLowerCase().replace(/ /g, '_'), name, tags: ['arcane_enhancement'] }))
const index = indexItems(items)
const farm = (id: string) => PLAT_FARMS.find((f) => f.id === id)!

describe('farm runs', () => {
  it('lists the tradable rewards of every table in a run', () => {
    const rows = farmRows(farm('eidolon'), index)
    expect(rows.find((r) => r.item.name === 'Arcane Energize')).toMatchObject({ part: 'Hydrolyst', chance: 5, weight: 1 })
    expect(rows.find((r) => r.item.name === 'Arcane Tempo')?.part).toBe('Teralyst')
    expect(rows.some((r) => r.item.name === 'Arcane Pistoleer')).toBe(false)
  })
  it('adds chance times price over a tri-cap, with a big hit', () => {
    const rows = farmRows(farm('eidolon'), index)
    const prices = new Map([['arcane_energize', price(100)], ['arcane_grace', price(60)], ['arcane_tempo', price(10)]])
    const e = runEarnings(rows, prices, true)
    const tempo = rows.find((r) => r.item.name === 'Arcane Tempo')!.chance
    expect(e.perRun).toBeCloseTo(0.05 * 100 + 0.05 * 60 + (tempo / 100) * 10)
    expect(e.bigHit).toBe(110)
  })
  it('has no big hit when a part gives less than one reward', () => {
    const rows = farmRows(farm('eidolon'), index).map((r) => ({ ...r, weight: r.part === 'Teralyst' ? 0.5 : 1 }))
    const e = runEarnings(rows, new Map([['arcane_tempo', price(20)]]), true)
    const tempo = rows.find((r) => r.item.name === 'Arcane Tempo')!.chance
    expect(e.perRun).toBeCloseTo(0.5 * (tempo / 100) * 20)
    expect(e.bigHit).toBeNull()
  })
  it('leaves slow sellers out unless asked', () => {
    const rows = farmRows(farm('eidolon'), index)
    const prices = new Map([['arcane_energize', price(100, 1)]])
    expect(runEarnings(rows, prices, false).perRun).toBe(0)
    expect(runEarnings(rows, prices, true).perRun).toBeCloseTo(5)
  })
})
