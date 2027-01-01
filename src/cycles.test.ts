import { describe, expect, it } from 'vitest'
import { duviriState, earthCycle, rollForward, vallisCycle, withLiveCycles } from './cycles'

const H = 3600e3

describe('computed cycles', () => {
  it('earth flips every 4 hours from the epoch', () => {
    const t = Date.UTC(2026, 11, 14, 1, 0, 0) // 01:00 UTC: 1h into a day phase (00:00–04:00)
    const c = earthCycle(t)
    expect(c.state).toBe('day')
    expect(Date.parse(c.expiry!) - t).toBe(3 * H)
    expect(earthCycle(t + 4 * H).state).toBe('night')
  })
  it('vallis is warm for 400 s of every 1,600 s', () => {
    const anchor = Date.parse('2026-02-04T19:46:48Z')
    expect(vallisCycle(anchor + 100e3).state).toBe('warm')
    expect(vallisCycle(anchor + 500e3).state).toBe('cold')
    expect(Date.parse(vallisCycle(anchor + 500e3).expiry!) - (anchor + 500e3)).toBe(1_100_000)
  })
  it('duviri walks through five moods', () => {
    const base = 52_000
    expect(duviriState(base + 1000).state).toBe('sorrow')
    expect(duviriState(base + 2 * H + 1000).state).toBe('fear')
    expect(duviriState(base + 10 * H + 1000).state).toBe('sorrow')
  })
})

describe('rollForward', () => {
  const phases = { length: { day: 100 * 60e3, night: 50 * 60e3 }, next: { day: 'night', night: 'day' } }
  it('leaves a fresh cycle alone', () => {
    const c = { state: 'day', expiry: new Date(10 * 60e3).toISOString() }
    expect(rollForward(c, phases, 0)).toBe(c)
  })
  it('carries an expired cycle into the right phase', () => {
    const c = { state: 'day', expiry: new Date(0).toISOString() }
    const r = rollForward(c, phases, 10 * 60e3)
    expect(r?.state).toBe('night')
    expect(Date.parse(r!.expiry!)).toBe(50 * 60e3)
    const later = rollForward(c, phases, 60 * 60e3)
    expect(later?.state).toBe('day')
    expect(Date.parse(later!.expiry!)).toBe(150 * 60e3)
  })
  it('keeps the circuit choices when recomputing duviri', () => {
    const ws = withLiveCycles({ duviriCycle: { state: 'joy', choices: [{ category: 'normal', choices: ['Excalibur'] }] } }, 1000)
    expect(ws.duviriCycle?.choices?.[0].choices).toEqual(['Excalibur'])
    expect(ws.earthCycle?.state).toBeDefined()
  })
})

describe('plains clock', () => {
  const M = 60e3
  it('puts Earth, Cetus, Cambion and the Zariman on the Ostron bounty clock', () => {
    const now = Date.UTC(2026, 11, 14, 20, 18, 0)
    const nightEnd = now + 25 * M + 50 * M
    const ws = {
      syndicateMissions: [{ syndicate: 'Ostrons', syndicateKey: 'Ostrons', expiry: new Date(nightEnd).toISOString() }],
      cetusCycle: { state: 'day', expiry: new Date(now - 5 * M).toISOString() },
      cambionCycle: { state: 'fass', expiry: new Date(now - 5 * M).toISOString() },
      zarimanCycle: { state: 'grineer', expiry: new Date(nightEnd - 40e3).toISOString() },
    }
    const live = withLiveCycles(ws as never, now)
    expect(live.earthCycle?.state).toBe('day')
    expect(Date.parse(live.earthCycle!.expiry!) - now).toBe(25 * M)
    expect(live.cetusCycle?.state).toBe('day')
    expect(live.cambionCycle?.state).toBe('fass')
    expect(live.zarimanCycle?.state).toBe('grineer')
    expect(Date.parse(live.zarimanCycle!.expiry!)).toBe(nightEnd)
    // An hour later it is night everywhere, and a loop after that the Zariman has flipped.
    expect(withLiveCycles(ws as never, now + 60 * M).earthCycle?.state).toBe('night')
    expect(withLiveCycles(ws as never, now + 100 * M).zarimanCycle?.state).toBe('corpus')
  })
})
