import { useEffect, useRef } from 'react'
import { notify } from './notify'
import type { Settings } from './store'
import type { Cycle, WorldState } from './types'

type CycleKey = 'earthCycle' | 'cetusCycle' | 'vallisCycle' | 'cambionCycle' | 'zarimanCycle' | 'duviriCycle'

export interface CycleAlarm {
  id: string
  place: string
  cycle: CycleKey
  state: string
  label: string
}

const DUVIRI_ORDER = ['sorrow', 'fear', 'joy', 'anger', 'envy']
const OTHER: Record<string, string> = { day: 'night', night: 'day', warm: 'cold', cold: 'warm', fass: 'vome', vome: 'fass', corpus: 'grineer', grineer: 'corpus' }

export const CYCLE_ALARMS: CycleAlarm[] = [
  { id: 'earth:night', place: 'Earth', cycle: 'earthCycle', state: 'night', label: 'Night' },
  { id: 'earth:day', place: 'Earth', cycle: 'earthCycle', state: 'day', label: 'Day' },
  // The Plains of Eidolon run their own, shorter day on Earth, so they sit under Earth with their own chips.
  { id: 'cetus:night', place: 'Earth', cycle: 'cetusCycle', state: 'night', label: 'Plains night' },
  { id: 'cetus:day', place: 'Earth', cycle: 'cetusCycle', state: 'day', label: 'Plains day' },
  { id: 'vallis:warm', place: 'Orb Vallis', cycle: 'vallisCycle', state: 'warm', label: 'Warm' },
  { id: 'vallis:cold', place: 'Orb Vallis', cycle: 'vallisCycle', state: 'cold', label: 'Cold' },
  { id: 'cambion:vome', place: 'Cambion Drift', cycle: 'cambionCycle', state: 'vome', label: 'Vome' },
  { id: 'cambion:fass', place: 'Cambion Drift', cycle: 'cambionCycle', state: 'fass', label: 'Fass' },
  { id: 'zariman:corpus', place: 'Zariman', cycle: 'zarimanCycle', state: 'corpus', label: 'Corpus' },
  { id: 'zariman:grineer', place: 'Zariman', cycle: 'zarimanCycle', state: 'grineer', label: 'Grineer' },
  ...DUVIRI_ORDER.map((m) => ({ id: `duviri:${m}`, place: 'Duviri', cycle: 'duviriCycle' as const, state: m, label: m[0].toUpperCase() + m.slice(1) })),
]

export const ALARM_LEADS = [0, 2, 5, 10]
const ALARM_WINDOW_MS = 3 * 60_000

/** The warning times picked in Settings, in minutes before the change (0 is at the change). Several can be on. */
export function alarmLeads(s: Pick<Settings, 'cycleAlarmLeads' | 'cycleAlarmLead'>): number[] {
  const list = s.cycleAlarmLeads ?? [s.cycleAlarmLead ?? 0]
  return list.length ? list : [0]
}

/** When the alarm's state next begins, or began if it is on now. Null if unknown. */
export function phaseStart(c: Cycle | undefined, alarm: CycleAlarm): number | null {
  const state = c?.state?.toLowerCase()
  if (!state) return null
  if (state === alarm.state) {
    const t = c?.activation ? Date.parse(c.activation) : NaN
    return Number.isNaN(t) ? null : t
  }
  const next = alarm.cycle === 'duviriCycle' ? DUVIRI_ORDER[(DUVIRI_ORDER.indexOf(state) + 1) % DUVIRI_ORDER.length] : OTHER[state]
  if (next !== alarm.state) return null
  const t = c?.expiry ? Date.parse(c.expiry) : NaN
  return Number.isNaN(t) ? null : t
}

/**
 * Alarms to ring at `now`: each fires once, in the 3 minutes after its moment. The window is wide
 * because a minimized window's timers can be slowed to about once a minute (WebView2 does this).
 */
export function dueAlarms(ws: WorldState, ids: string[], leadMin: number, now: number): { key: string; alarm: CycleAlarm; start: number }[] {
  const out: { key: string; alarm: CycleAlarm; start: number }[] = []
  for (const alarm of CYCLE_ALARMS) {
    if (!ids.includes(alarm.id)) continue
    const start = phaseStart(ws[alarm.cycle] as Cycle | undefined, alarm)
    if (start === null) continue
    const ring = start - leadMin * 60_000
    if (now >= ring && now < ring + ALARM_WINDOW_MS) out.push({ key: `${alarm.id}:${start}:${leadMin}`, alarm, start })
  }
  return out
}

/** Desktop notifications for the cycle changes picked in Settings. `ws` must have live cycles. */
export function useCycleAlarms(ws: WorldState | undefined, settings: Settings, now: number) {
  const rung = useRef(new Set<string>())
  const ids = settings.cycleAlarms ?? []
  const leads = alarmLeads(settings)
  useEffect(() => {
    if (!ws || ids.length === 0) return
    for (const due of leads.flatMap((lead) => dueAlarms(ws, ids, lead, now))) {
      if (rung.current.has(due.key)) continue
      rung.current.add(due.key)
      const mins = Math.round((due.start - now) / 60_000)
      const title = `${due.alarm.place}: ${due.alarm.label}`
      void notify(mins > 0 ? `${title} in ${mins} min` : `${title} now`, mins > 0 ? `${due.alarm.place} turns ${due.alarm.label.toLowerCase()} in ${mins} minutes.` : `${due.alarm.place} just turned ${due.alarm.label.toLowerCase()}.`)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [Math.floor(now / 5000)])
}
