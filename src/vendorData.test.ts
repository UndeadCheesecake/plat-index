import { describe, expect, it } from 'vitest'
import { codaStock, valenceTier } from './vendorData'

describe('Coda vendor', () => {
  it('matches the stock seen on 14 December 2026 and its Thursday rotation', () => {
    const s = codaStock(Date.UTC(2026, 11, 14, 0, 2))
    expect(s.weapons).toContain('Coda Bubonico')
    expect(s.weapons).toContain('Coda Bassocyst')
    expect(s.weapons).toHaveLength(7)
    expect(new Date(s.end).toISOString()).toBe('2026-12-17T00:00:00.000Z')
    expect(codaStock(s.end + 1).weapons).toContain('Coda Hema')
  })
  it('colours valence', () => {
    expect(valenceTier(60)).toBe('legendary')
    expect(valenceTier(31.4)).toBe('normal')
    expect(valenceTier(undefined)).toBe('unknown')
  })
})
