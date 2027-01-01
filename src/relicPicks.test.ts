import { describe, expect, it } from 'vitest'
import { addRound, missionItems, missionNotice, overlayPayload, pickRewards, scanSummary, setPick, tint, type LivePrice, type ScannedReward } from './relicPicks'

const r = (name: string | null, slug: string | null, ducats: number | null): ScannedReward => ({ text: name ?? 'XQZ', name, slug, ducats, score: 1, slot: null })

describe('relic reward picks', () => {
  const rewards = [r('Forma Blueprint', null, null), r('Kronen Prime Handle', 'kronen_prime_handle', 45), r('Braton Prime Stock', 'braton_prime_stock', 15), r(null, null, null)]
  const live = (slug: string): LivePrice | null => (slug === 'kronen_prime_handle' ? { cheapest: 6, median: 7, sellers: 5 } : null)
  const daily = (name: string) => ({ 'Braton Prime Stock': 3.4, 'Kronen Prime Handle': 9 } as Record<string, number>)[name] ?? null

  it('prefers the live price and falls back to the daily average', () => {
    const p = pickRewards(rewards, live, daily)
    expect(p.map((x) => x.plat)).toEqual([null, 6, 3, null])
    expect(p.map((x) => x.bestPlat)).toEqual([false, true, false, false])
    expect(p.map((x) => x.bestDucats)).toEqual([false, true, false, false])
  })

  it('marks no best when every card is the same', () => {
    const p = pickRewards([r('Braton Prime Stock', 'braton_prime_stock', 15), r('Braton Prime Stock', 'braton_prime_stock', 15)], () => ({ cheapest: 4, median: 4, sellers: 3 }), () => null)
    expect(p.some((x) => x.bestPlat || x.bestDucats)).toBe(false)
  })

  it('sums up the screen for a notification', () => {
    const s = scanSummary(pickRewards(rewards, live, daily))
    expect(s?.title).toBe('Pick Kronen Prime Handle (6 p)')
    expect(s?.body.split('\n')).toEqual(['Forma Blueprint: no price', 'Kronen Prime Handle: 6 p, 45 ducats', 'Braton Prime Stock: 3 p, 15 ducats'])
    expect(scanSummary([])).toBeNull()
  })

  it('builds the in-game strip, one slip per card read', () => {
    const placed = rewards.map((x, i) => ({ ...x, slot: i }))
    const p = overlayPayload({ x: 0, y: 0, width: 1000, height: 100, cards: 4, pitch: 0.25, cardWidth: 0.24 }, pickRewards(placed, live, daily))
    expect(p?.slips.map((s) => [s.slot, s.plat, s.daily, s.tradable])).toEqual([
      [0, null, false, false],
      [1, 6, false, true],
      [2, 3, true, true],
      [3, null, false, false],
    ])
    expect(p?.slips[1].median).toBe(7)
    expect(overlayPayload(null, pickRewards(placed, live, daily))).toBeNull()
  })

  it('tints most plat, most ducats, and both', () => {
    expect(tint({ bestPlat: true, bestDucats: false })).toBe('tint-plat')
    expect(tint({ bestPlat: false, bestDucats: true })).toBe('tint-ducats')
    expect(tint({ bestPlat: true, bestDucats: true })).toBe('tint-both')
    expect(tint({ bestPlat: false, bestDucats: false })).toBe('')
  })
})

describe('mission summary', () => {
  const card = (name: string, slug: string | null, ducats: number | null, slot: number): ScannedReward => ({ text: name, name, slug, ducats, score: 1, slot })
  const prices: Record<string, number> = { paris_prime_grip: 2, volt_prime_blueprint: 12, lex_prime_blueprint: 3 }
  const price = (cards: ScannedReward[]) => pickRewards(cards, (slug) => (prices[slug] ? { cheapest: prices[slug], median: null, sellers: 3 } : null), () => null)
  const round1 = price([card('Paris Prime Grip', 'paris_prime_grip', 45, 0), card('Volt Prime Blueprint', 'volt_prime_blueprint', 45, 1), card('2X Forma Blueprint', null, null, 2)])
  const round2 = price([card('Lex Prime Blueprint', 'lex_prime_blueprint', 25, 0), card('Paris Prime Grip', 'paris_prime_grip', 45, 1)])

  it('counts what was picked, and guesses the most plat when the pick was not seen', () => {
    let m = addRound(null, { at: 1, picked: 0 }, round1)
    m = addRound(m, { at: 2 }, round2)
    const { items, plat, ducats } = missionItems(m)
    expect(items.map((i) => [i.name, i.count, i.guessed])).toEqual([
      ['Lex Prime Blueprint', 1, true],
      ['Paris Prime Grip', 1, false],
    ])
    expect(plat).toBe(5)
    expect(ducats).toBe(70)
    // The player says round 2 gave the Paris Prime Grip too; a later frame on screen doesn't undo that.
    m = setPick(m, 2, 1, 'you')
    m = setPick(m, 2, 0, 'screen')
    expect(missionItems(m).items).toEqual([{ name: 'Paris Prime Grip', slug: 'paris_prime_grip', ducats: 45, plat: 2, count: 2, guessed: false }])
    expect(missionNotice(m)?.title).toBe('Mission done: 2 relic rewards, 4 p')
  })

  it('prices a round again without losing its pick, and starts over after a mission ends', () => {
    let m = addRound(null, { at: 1, picked: null }, round1)
    m = setPick(m, 1, 1, 'screen')
    m = addRound(m, { at: 1, picked: null }, round1)
    expect(m.rounds).toHaveLength(1)
    expect(m.rounds[0].picked).toBe(1)
    m = { ...m, endedAt: 5 }
    m = addRound(m, { at: 9, picked: 0 }, round2)
    expect(m.startedAt).toBe(9)
    expect(m.rounds.map((r) => r.at)).toEqual([9])
  })

  it('keeps an endless mission together by its "Relics Opened" count', () => {
    const min = 60_000
    let m = addRound(null, { at: 0, picked: 0, relicsOpened: 1 }, round1)
    // The game wrote a mission-end line after the round, but the next round says 2 relics opened.
    m = { ...m, endedAt: 1 * min }
    m = addRound(m, { at: 5 * min, picked: 1, relicsOpened: 2 }, round2)
    expect(m.endedAt).toBeNull()
    expect(m.startedAt).toBe(0)
    expect(m.rounds.map((r) => r.at)).toEqual([0, 5 * min])
    expect(missionItems(m).items.map((i) => [i.name, i.count])).toEqual([
      ['Paris Prime Grip', 2],
    ])
    // Priced again after the mission ended: the same mission, still ended.
    const ended = { ...m, endedAt: 6 * min }
    expect(addRound(ended, { at: 5 * min, picked: 1, relicsOpened: 2 }, round2).endedAt).toBe(6 * min)
    // "1 Relic Opened" is a new endless mission, even though the last one never ended.
    m = addRound(m, { at: 9 * min, relicsOpened: 1 }, round2)
    expect(m.startedAt).toBe(9 * min)
    expect(m.rounds).toHaveLength(1)
    // A round long after an ended one is a new mission whatever it says.
    m = addRound({ ...m, endedAt: 10 * min }, { at: 60 * min, relicsOpened: 3 }, round1)
    expect(m.startedAt).toBe(60 * min)
  })
})
