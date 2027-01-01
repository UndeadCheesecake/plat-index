import { describe, expect, it } from 'vitest'
import { dueAlarms } from './cycleAlarms'

const M = 60_000
const iso = (t: number) => new Date(t).toISOString()

describe('cycle alarms', () => {
  const now = Date.UTC(2026, 11, 14, 20, 0)
  const ws = { earthCycle: { state: 'day', activation: iso(now - 90 * M), expiry: iso(now + 10 * M) } }
  it('rings when night starts, not before', () => {
    expect(dueAlarms(ws as never, ['earth:night'], 0, now)).toEqual([])
    const atStart = { earthCycle: { state: 'night', activation: iso(now + 10 * M), expiry: iso(now + 60 * M) } }
    expect(dueAlarms(atStart as never, ['earth:night'], 0, now + 10 * M + 1000).map((d) => d.alarm.id)).toEqual(['earth:night'])
  })
  it('rings early with a lead time', () => {
    expect(dueAlarms(ws as never, ['earth:night'], 10, now).map((d) => d.alarm.id)).toEqual(['earth:night'])
    expect(dueAlarms(ws as never, ['earth:night'], 5, now)).toEqual([])
  })
  it('knows Duviri moods come in order', () => {
    const d = { duviriCycle: { state: 'fear', activation: iso(now - 115 * M), expiry: iso(now + 5 * M) } }
    expect(dueAlarms(d as never, ['duviri:joy', 'duviri:anger'], 5, now).map((x) => x.alarm.id)).toEqual(['duviri:joy'])
  })
})

describe('alarmLeads', () => {
  it('carries the old single warning over and allows several', async () => {
    const { alarmLeads } = await import('./cycleAlarms')
    expect(alarmLeads({ cycleAlarmLead: 5 })).toEqual([5])
    expect(alarmLeads({ cycleAlarmLead: 5, cycleAlarmLeads: [0, 10] })).toEqual([0, 10])
  })
})
