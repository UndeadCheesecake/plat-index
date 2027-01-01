import { describe, expect, it } from 'vitest'
import { countdown, isLive, isUpcoming, msUntil, rewardText, splitNode, tierRank } from './format'

const NOW = Date.parse('2026-12-14T12:00:00Z')

describe('countdown', () => {
  it('formats days, hours, minutes and seconds', () => {
    expect(countdown(2 * 86400e3 + 4 * 3600e3 + 59e3)).toBe('2d 4h')
    expect(countdown(3 * 3600e3 + 5 * 60e3)).toBe('3h 05m')
    expect(countdown(4 * 60e3 + 9e3)).toBe('4m 09s')
  })
  it('says now once the time has passed and a dash without a time', () => {
    expect(countdown(0)).toBe('now')
    expect(countdown(-5000)).toBe('now')
    expect(countdown(null)).toBe('—')
  })
})

describe('msUntil', () => {
  it('handles missing and broken dates', () => {
    expect(msUntil(undefined, NOW)).toBeNull()
    expect(msUntil('not a date', NOW)).toBeNull()
    expect(msUntil('2026-12-14T12:01:00Z', NOW)).toBe(60e3)
  })
})

describe('isLive / isUpcoming', () => {
  it('hides expired and not-yet-started items', () => {
    expect(isLive({ expiry: '2026-12-14T11:00:00.000Z' }, NOW)).toBe(false)
    expect(isLive({ activation: '2026-12-14T13:00:00.000Z' }, NOW)).toBe(false)
    expect(isLive({ activation: '2026-12-14T11:00:00.000Z', expiry: '2026-12-14T13:00:00.000Z' }, NOW)).toBe(true)
    expect(isLive({}, NOW)).toBe(true)
    expect(isUpcoming({ activation: '2026-12-14T13:00:00.000Z' }, NOW)).toBe(true)
  })
})

describe('rewardText', () => {
  it('joins items, counted items and credits', () => {
    expect(
      rewardText({
        items: ['Orokin Reactor Blueprint'],
        countedItems: [{ count: 3, type: 'Fieldron' }, { count: 1, type: 'Detonite Injector' }],
        credits: 15000,
      }),
    ).toBe('Orokin Reactor Blueprint + 3x Fieldron + Detonite Injector + 15,000cr')
  })
  it('falls back to asString and to empty', () => {
    expect(rewardText({ asString: 'Something' })).toBe('Something')
    expect(rewardText(undefined)).toBe('')
  })
})

describe('splitNode / tierRank', () => {
  it('splits a node into name and planet', () => {
    expect(splitNode('Mot (Void)')).toEqual({ name: 'Mot', place: 'Void' })
    expect(splitNode('Plains of Eidolon')).toEqual({ name: 'Plains of Eidolon', place: '' })
  })
  it('orders relic tiers', () => {
    expect(tierRank('Lith')).toBeLessThan(tierRank('Axi'))
    expect(tierRank('Omnia')).toBeLessThan(tierRank('Something new'))
  })
})
