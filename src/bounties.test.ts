import { describe, expect, it } from 'vitest'
import { describeBoard, humanizeChallenge, parseBountyCycle, watchKey, watchedMatches } from './bounties'

const cycle = parseBountyCycle(JSON.stringify({
  expiry: 1797337966353,
  bounties: {
    HexSyndicate: [
      { node: 'SolNode851', challenge: '/Lotus/Types/Challenges/Vania/VaniaMercyEasy', ally: '/Lotus/Types/Gameplay/1999Wf/ProtoframeAllies/QuincyAllyAgent' },
      { node: 'SolNode852', challenge: '/Lotus/Types/Challenges/Vania/Lich/LichVaniaDestroySpeakers' },
    ],
    ZarimanSyndicate: [{ node: 'SolNode231', challenge: '/Lotus/Types/Challenges/Zariman/ZarimanFindMelicaCacheChallenge' }],
  },
}))!

describe('bounty oracle boards', () => {
  it('names Hex bounties, their place and ally from the export data', () => {
    const [a, b] = describeBoard(cycle, 'HexSyndicate')
    expect(a).toMatchObject({ title: 'Dramatic Finish', task: 'Kill 2 Enemies with Finishers', node: 'Hell-Scrub: Scaldra', ally: 'Quincy', levels: '65–70' })
    expect(b).toMatchObject({ title: 'Noise Pollution', kind: 'Antivirus Bounty', ally: undefined })
  })
  it('adds the mission type outside Höllvania', () => {
    expect(describeBoard(cycle, 'ZarimanSyndicate')[0].node).toMatch(/\(.+\)$/)
  })
  it('finds watched bounties', () => {
    const key = watchKey(describeBoard(cycle, 'HexSyndicate')[0])
    expect(key.startsWith('Vania/VaniaMercyEasy@')).toBe(true)
    expect(watchedMatches(cycle, [key]).map((m) => m.bounty.title)).toEqual(['Dramatic Finish'])
    // The same bounty on another mission type is a different watch.
    expect(watchedMatches(cycle, ['Vania/VaniaMercyEasy@Defense'])).toEqual([])
    expect(watchedMatches(cycle, ['Vania/VaniaMercyEasy'])).toEqual([])
    expect(watchedMatches(cycle, [])).toEqual([])
  })
  it('rejects junk', () => {
    expect(parseBountyCycle('nope')).toBeNull()
    expect(parseBountyCycle('{}')).toBeNull()
  })
})

describe('humanizeChallenge', () => {
  it('turns unknown challenge paths into words', () => {
    expect(humanizeChallenge('EntratiLab/EntratiLabNearConduitVulnerabilityChallenge')).toBe('Near Conduit Vulnerability')
    expect(humanizeChallenge('Vania/VaniaDestroyVehiclesVeryHard')).toBe('Destroy Vehicles')
    expect(humanizeChallenge('Zariman/ZarimanKeepBarracksAliveHardChallenge')).toBe('Keep Barracks Alive')
  })
})
