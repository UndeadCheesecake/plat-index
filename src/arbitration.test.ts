import { describe, expect, it } from 'vitest'
import { arbitrationAt, arbyTier, isPlaceholderArbitration, parseArbys } from './arbitration'

const text = '1727884800,SettlementNode11\n1727888400,ClanNode10\nbroken line\n1727892000,SolNode64\n'

describe('arbitration schedule', () => {
  it('parses lines and skips junk', () => {
    expect(parseArbys(text)).toHaveLength(3)
  })
  it('finds the current hour and the next ones with node names', () => {
    const s = parseArbys(text)
    const { current, next } = arbitrationAt(s, 1727888400e3 + 600e3)
    expect(current?.node).toBe('Memphis (Phobos)')
    expect(current?.enemy).toBe('Infested')
    expect(next.map((n) => n.node)).toEqual(['Umbriel (Uranus)'])
  })
  it('has no current entry past the end of the schedule', () => {
    expect(arbitrationAt(parseArbys(text), 1727892000e3 + 2 * 3600e3).current).toBeNull()
  })
  it('spots the placeholder', () => {
    expect(isPlaceholderArbitration({ node: 'SolNode000', type: 'Unknown', enemy: 'Tenno' })).toBe(true)
    expect(isPlaceholderArbitration({ node: 'Memphis (Phobos)', type: 'Defection', enemy: 'Infested' })).toBe(false)
  })
})

describe('arbyTier', () => {
  it('ranks known nodes by code or name and leaves others unranked', () => {
    expect(arbyTier('SolNode106')).toBe('S')
    expect(arbyTier('Alator (Mars)')).toBe('S')
    expect(arbyTier('NoSuchNode1')).toBeUndefined()
    expect(arbyTier(undefined)).toBeUndefined()
  })
})
