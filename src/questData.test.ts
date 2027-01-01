import { describe, expect, it } from 'vitest'
import { ARCS, QUESTS, TIMELINE } from './questData'

const ids = new Set(QUESTS.map((q) => q.id))

describe('quest orders', () => {
  it('arcs name every quest exactly once', () => {
    const inArcs = ARCS.flatMap((a) => a.quests)
    expect(inArcs.filter((id) => !ids.has(id))).toEqual([])
    expect(new Set(inArcs).size).toBe(inArcs.length)
    expect([...ids].filter((id) => !inArcs.includes(id))).toEqual([])
  })
  it('the timeline names every quest exactly once', () => {
    const inTimeline = TIMELINE.flatMap((e) => ('quest' in e ? [e.quest] : []))
    expect(inTimeline.filter((id) => !ids.has(id))).toEqual([])
    expect(new Set(inTimeline).size).toBe(inTimeline.length)
    expect([...ids].filter((id) => !inTimeline.includes(id))).toEqual([])
  })
})
