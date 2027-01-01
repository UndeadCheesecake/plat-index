import { describe, expect, it } from 'vitest'
import data from './data/chaseData.json'
import { SYNDICATE_BY_ID, capLeftToday, currentStanding, rankRange, rankTitle, standingBounds, mergeOwned, owned, dailyCap, isPart, jobKey, nextCircuitWeek, planItem, planSummary, searchChase, standingGoal, syndicateSource, type ChaseData } from './chaseData'
import type { Entry } from './inventoryData'

const D = data as unknown as ChaseData
const e = (name: string, count: number, kind: Entry['kind'] = 'resource'): Entry => ({ name, kind, count, seenAt: 1, source: 'scan' })

describe('chase data', () => {
  it('knows Baruuk all the way down to resources', () => {
    expect(D.items.Baruuk.parts.map(([p]) => p)).toEqual(['Baruuk Neuroptics', 'Baruuk Chassis', 'Baruuk Systems', 'Orokin Cell'])
    expect(D.items['Baruuk Chassis'].parts).toContainEqual(['Vega Toroid', 3])
    expect(D.sources['Baruuk Chassis Blueprint']).toEqual(['Vox Solaris · Hand'])
  })

  it('finds items and syndicates by name', () => {
    const hits = searchChase(D, 'baru')
    expect(hits[0]).toMatchObject({ kind: 'item', name: 'Baruuk', label: 'Warframe', hint: 'Vox Solaris' })
    expect(searchChase(D, 'ostron').some((h) => h.kind === 'standing' && h.id === 'ostron')).toBe(true)
    // Parts on their own are not chases; the item they build is.
    expect(searchChase(D, 'baruuk chassis')).toEqual([])
  })

  it('finds weapons with no recipe: Lich, Sister, Coda, Baro and syndicate ones', () => {
    expect(searchChase(D, 'kuva sobek')[0]).toMatchObject({ kind: 'item', name: 'Kuva Sobek', label: 'Primary' })
    expect(D.sources['Kuva Sobek'][0]).toMatch(/Kuva Lich/)
    expect(searchChase(D, 'tenet envoy')[0]).toMatchObject({ name: 'Tenet Envoy' })
    expect(searchChase(D, 'coda hema')[0]).toMatchObject({ name: 'Coda Hema' })
    expect(D.sources['Prisma Gorgon']).toEqual(["Baro Ki'Teer"])
    expect(D.sources['Vaykor Hek']).toEqual(['Steel Meridian · General'])
    expect(searchChase(D, 'braton')[0]).toMatchObject({ name: 'Braton' })
    // A companion's parts still aren't chases on their own.
    expect(searchChase(D, 'adra mutagen')).toEqual([])
  })
})

describe('planItem', () => {
  it('shows what is owned, what is missing and the materials still to farm', () => {
    const now = Date.UTC(2026, 11, 21)
    const entries = [e('Baruuk Blueprint', 1, 'blueprint'), e('Baruuk Neuroptics', 1, 'component'), e('Vega Toroid', 1), e('Orokin Cell', 14), e('Salvage', 5000)]
    const p = planItem(D, 'Baruuk', entries, now)
    expect(p.parts.map((r) => [r.name, r.state])).toEqual([
      ['Baruuk Blueprint', 'blueprint'],
      ['Baruuk Neuroptics', 'built'],
      ['Baruuk Chassis', 'missing'],
      ['Baruuk Systems', 'missing'],
    ])
    const chassis = p.parts.find((r) => r.name === 'Baruuk Chassis')!
    expect(chassis.syndicate).toMatchObject({ rank: 3, standing: 5000 })
    expect(chassis.syndicate?.def.id).toBe('vox')
    expect(chassis.circuitTier).toBe(5)
    // Two missing parts at 5,000 Vox Solaris standing each.
    expect(p.standing.map((s) => [s.def.id, s.amount, s.rank])).toEqual([['vox', 10000, 3]])
    const m = new Map(p.materials.map((x) => [x.name, x]))
    // Neuroptics is built: its Sola Toroids are not needed.
    expect(m.has('Sola Toroid')).toBe(false)
    expect(m.get('Vega Toroid')).toMatchObject({ need: 3, have: 1 })
    expect(m.get('Orokin Cell')).toMatchObject({ need: 1, have: 14 })
    expect(m.get('Hespazym Alloy')?.made).toContainEqual(['Hesperon', 20])
    expect(p.credits).toBe(25000 + 15000 + 15000)
    expect(planSummary(p)).toMatchObject({ done: 2, total: 4 })
  })

  it('treats Prime parts as parts that drop from relics', () => {
    expect(isPart(D, 'Nikana Prime', 'Nikana Prime Blade')).toBe(true)
    expect(isPart(D, 'Nikana Prime', 'Orokin Cell')).toBe(false)
    const p = planItem(D, 'Nikana Prime', [e('Nikana Prime Blade', 1, 'primePart')], Date.now())
    expect(p.parts.find((r) => r.name === 'Nikana Prime Blade')?.state).toBe('built')
    expect(p.parts.find((r) => r.name === 'Nikana Prime Hilt')?.sources.some((s) => / Relic/.test(s))).toBe(true)
  })

  it('gives mods and arcanes their drop places', () => {
    const p = planItem(D, 'Arcane Energize', [e('Arcane Energize', 2, 'arcane')], Date.now())
    expect(p.recipe).toBeNull()
    expect(p.owned).toBe(2)
    expect(p.sources[0]).toMatch(/Hydrolyst/)
  })
})

describe('standing', () => {
  it('reads the syndicate and rank a part is sold at', () => {
    expect(syndicateSource('Vox Solaris · Hand')).toMatchObject({ rank: 3 })
    expect(syndicateSource('Lith B1 Relic (rare)')).toBeNull()
  })

  it('counts what is left and the days at the cap', () => {
    const def = SYNDICATE_BY_ID.get('ostron')!
    expect(dailyCap(20)).toBe(26000)
    expect(standingGoal(def, { rank: 3, standing: 31200, at: 1, source: 'manual' }, 26000)).toEqual({ toGo: 38800, max: 70000, next: 'Surah', days: 2, maxed: false })
    expect(standingGoal(def, { rank: 5, standing: 132000, at: 1, source: 'scan' }, null).maxed).toBe(true)
  })

  it('handles ranks below zero', () => {
    const def = SYNDICATE_BY_ID.get('steel')!
    expect(rankRange(def)).toEqual([-2, -1, 0, 1, 2, 3, 4, 5])
    expect(rankTitle(def, -2)).toBe('Enemy')
    expect(rankTitle(def, 5)).toBe('General')
    expect(standingBounds(def, -2)).toEqual([-44000, 0])
    expect(standingBounds(def, 0)).toEqual([-5000, 5000])
    expect(standingGoal(def, { rank: -2, standing: -11488, at: 1, source: 'scan' }, 20000)).toEqual({ toGo: 11488, max: -44000, next: 'Outcast', days: 1, maxed: false })
    expect(rankRange(SYNDICATE_BY_ID.get('ostron')!)).toEqual([0, 1, 2, 3, 4, 5])
  })

  it('takes the cap left from the tab read today', () => {
    const tabs = [
      { name: 'PRIMARY', at: 500, capLeft: 0, ids: ['steel', 'veil'], unknown: 0 },
      { name: 'OLD', at: 50, capLeft: 9000, ids: ['ostron'], unknown: 0 },
    ]
    expect(capLeftToday('veil', tabs, 100)).toEqual({ left: 0, at: 500 })
    expect(capLeftToday('ostron', tabs, 100)).toBeNull()
  })

  it('takes the newest of typed and read', () => {
    const read = [{ id: 'vox', rank: 2, standing: 9800, at: 200, source: 'scan' }]
    expect(currentStanding('vox', { vox: { rank: 1, standing: 1, at: 100, source: 'manual' } }, read)?.standing).toBe(9800)
    expect(currentStanding('vox', { vox: { rank: 3, standing: 5, at: 300, source: 'manual' } }, read)?.rank).toBe(3)
    expect(currentStanding('ostron', undefined, read)).toBeNull()
  })

  it('finds Baruuk in the Circuit rotation', () => {
    const w = nextCircuitWeek('Baruuk', Date.UTC(2026, 11, 21))
    expect(w).not.toBeNull()
    expect(w!.offset).toBeGreaterThanOrEqual(0)
    expect(nextCircuitWeek('Baruuk Prime', Date.now())).toBeNull()
  })

  it('keys a bounty by syndicate and name', () => {
    expect(jobKey('Ostrons', 'Capture the Grineer Commander', false)).toBe('job:Ostrons:capture the grineer commander')
    expect(jobKey('Ostrons', 'Capture the Grineer Commander', true)).toBe('job:Ostrons:sp:capture the grineer commander')
  })
})

describe('names the inventory scanner reads', () => {
  it('has every part and part blueprint Chase looks up', async () => {
    const extra = (await import('./data/scanExtra.json')).default as Record<string, string[]>
    const names = new Set(Object.values(extra).flat().map((n) => n.toLowerCase()))
    const missing: string[] = []
    for (const [item, r] of Object.entries(D.items)) {
      for (const [p] of r.parts) {
        if (!D.items[p] || !p.startsWith(item + ' ')) continue
        for (const n of [p, `${p} Blueprint`]) if (!names.has(n.toLowerCase())) missing.push(n)
      }
    }
    expect(missing).toEqual([])
    // A part read as "Built" with no slug counts as built.
    const p = planItem(D, 'Baruuk', [e('Baruuk Chassis', 1, 'component'), e('Baruuk Systems Blueprint', 2, 'blueprint')], Date.UTC(2026, 11, 21))
    expect(p.parts.filter((r) => r.name !== 'Baruuk Blueprint').map((r) => [r.name, r.state])).toEqual([
      ['Baruuk Neuroptics', 'missing'],
      ['Baruuk Chassis', 'built'],
      ['Baruuk Systems', 'blueprint'],
    ])
  })
})

describe('relics you own', () => {
  it('lists each owned relic once', () => {
    const p = planItem(D, 'Nikana Prime', [e('Axi N2 Relic', 2, 'relic')], Date.now())
    expect(p.parts.find((r) => r.name === 'Nikana Prime Hilt')?.relics).toEqual([['Axi N2 Relic', 2]])
  })
})

describe('mergeOwned', () => {
  it('takes the newest of the inventory scan and the Foundry for each name', () => {
    const inv = [{ ...e('Vega Toroid', 1), seenAt: 10 }, { ...e('Salvage', 5), seenAt: 30 }]
    const fdy = [{ ...e('Vega Toroid', 6), seenAt: 20, source: 'foundry' }, { ...e('Salvage', 9), seenAt: 20, source: 'foundry' }]
    const m = mergeOwned(inv, fdy)
    expect(owned(m, 'Vega Toroid')).toBe(6)
    expect(owned(m, 'Salvage')).toBe(5)
  })
})
