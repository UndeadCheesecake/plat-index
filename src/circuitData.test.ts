import { describe, expect, it } from 'vitest'
import { NORMAL_ROTATION, STEEL_ROTATION, circuitWeek, rotationIndex, upcomingWeeks } from './circuitData'

describe('circuit rotation', () => {
  it('finds this week from the API choices', () => {
    expect(rotationIndex(NORMAL_ROTATION, ['Nidus', 'Octavia', 'Harrow'])).toBe(8)
    expect(rotationIndex(STEEL_ROTATION, ['Lex Incarnon Genesis', 'Magistar', 'Boltor', 'Bronco', 'Ceramic Dagger'])).toBe(3)
    expect(rotationIndex(NORMAL_ROTATION, ['Nope'])).toBe(-1)
  })
  it('lists the weeks ahead, wrapping round', () => {
    const w = upcomingWeeks(NORMAL_ROTATION, 10, 0)
    expect(w[0].items).toEqual(['Garuda', 'Baruuk', 'Hildryn'])
    expect(w[1].items).toEqual(['Excalibur', 'Trinity', 'Ember'])
    expect(w[1].start).toBe(7 * 86_400_000)
  })
})

describe('circuitWeek', () => {
  it('follows the browse.wf schedule', () => {
    const w0 = circuitWeek(Date.UTC(2024, 11, 18))
    expect(NORMAL_ROTATION[w0.normal]).toEqual(['Nidus', 'Octavia', 'Harrow'])
    expect(STEEL_ROTATION[w0.steel][0]).toBe('Boar')
    const later = circuitWeek(Date.UTC(2024, 11, 23, 0, 0, 1))
    expect(NORMAL_ROTATION[later.normal]).toEqual(['Gara', 'Khora', 'Revenant'])
    expect(later.weekStart).toBe(Date.UTC(2024, 11, 23))
  })
})
