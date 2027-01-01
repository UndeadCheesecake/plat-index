import { describe, expect, it } from 'vitest'
import { isFavArbyType, isFavFissure, isFavMissionType, isFavReward } from './favorites'
import { nextDailyReset, nextWeeklyReset, phaseFraction } from './format'
import { DEFAULT_SETTINGS, type Settings } from './store'

const s = (over: Partial<Settings>): Settings => ({ ...DEFAULT_SETTINGS, ...over })

describe('isFavFissure', () => {
  const axiSurvival = { missionType: 'Survival', tier: 'Axi', enemy: 'Orokin' }
  it('needs at least one favorite list', () => {
    expect(isFavFissure(axiSurvival, s({}))).toBe(false)
  })
  it('matches every list that is set', () => {
    expect(isFavFissure(axiSurvival, s({ favMissionTypes: ['Survival'] }))).toBe(true)
    expect(isFavFissure(axiSurvival, s({ favMissionTypes: ['Survival'], favTiers: ['Lith'] }))).toBe(false)
    expect(isFavFissure(axiSurvival, s({ favMissionTypes: ['survival'], favTiers: ['Axi'] }))).toBe(true)
  })
  it('respects the fissure kinds', () => {
    const fav = { favMissionTypes: ['Survival'] }
    expect(isFavFissure({ ...axiSurvival, isStorm: true }, s(fav))).toBe(false)
    expect(isFavFissure({ ...axiSurvival, isStorm: true }, s({ ...fav, favFissureKinds: ['storm'] }))).toBe(true)
    expect(isFavFissure({ ...axiSurvival, isHard: true }, s({ ...fav, favFissureKinds: ['normal'] }))).toBe(false)
  })
})

describe('mission and reward favorites', () => {
  it('matches mission types case-insensitively', () => {
    expect(isFavMissionType('Disruption', s({ favMissionTypes: ['disruption'] }))).toBe(true)
    expect(isFavMissionType(undefined, s({ favMissionTypes: ['disruption'] }))).toBe(false)
  })
  it('matches reward words inside reward text', () => {
    expect(isFavReward('Orokin Reactor Blueprint', s({}))).toBe(true)
    expect(isFavReward('3x Fieldron', s({}))).toBe(false)
    expect(isFavReward('anything', s({ favRewards: ['  '] }))).toBe(false)
  })
})

describe('resets', () => {
  it('finds the next daily and weekly reset in UTC', () => {
    const sundayNoon = Date.parse('2026-12-13T12:00:00Z')
    expect(new Date(nextDailyReset(sundayNoon)).toISOString()).toBe('2026-12-14T00:00:00.000Z')
    expect(new Date(nextWeeklyReset(sundayNoon)).toISOString()).toBe('2026-12-14T00:00:00.000Z')
    const mondayMidnight = Date.parse('2026-12-14T00:00:00Z')
    expect(new Date(nextWeeklyReset(mondayMidnight)).toISOString()).toBe('2026-12-21T00:00:00.000Z')
  })
  it('computes how far through a phase a cycle is', () => {
    const now = Date.parse('2026-12-14T12:00:00Z')
    expect(phaseFraction('2026-12-14T12:30:00Z', 60 * 60e3, now)).toBeCloseTo(0.5)
    expect(phaseFraction(undefined, 60e3, now)).toBe(0)
  })
})

describe('isFavArbyType', () => {
  it('uses the Arbitration list, not the fissure list, and counts Dark Sector missions', () => {
    expect(isFavArbyType('Defense', s({ favMissionTypes: ['Defense'] }))).toBe(false)
    expect(isFavArbyType('Defense', s({ favArbyTypes: ['Defense'] }))).toBe(true)
    expect(isFavArbyType('Dark Sector Defense', s({ favArbyTypes: ['Defense'] }))).toBe(true)
  })
})
