import { invoke } from '@tauri-apps/api/core'
import { useEffect, useState } from 'react'
import arbyTiers from './data/arbyTiers.json'
import solNodes from './data/solNodes.json'
import type { ExternalMission } from './types'

const NODES = solNodes as unknown as Record<string, { value?: string | null; enemy?: string | null; type?: string | null }>
const HOUR = 3600e3

// Node rankings from browse.wf's supplemental data (MIT), which credits the Arbitration Goons at arbi.guide.
const TIERS = arbyTiers as Record<string, string>
const TIER_BY_NAME: Record<string, string> = Object.fromEntries(
  Object.entries(TIERS).flatMap(([code, tier]) => (NODES[code]?.value ? [[NODES[code]!.value as string, tier]] : [])),
)

/** The community ranking (S best, then A to F) of an Arbitration node, by node code or display name; undefined when unranked. */
export function arbyTier(node: string | undefined): string | undefined {
  if (!node) return undefined
  return TIERS[node] ?? TIER_BY_NAME[node]
}

export type ArbySchedule = { start: number; node: string }[]

/** Parses browse.wf's `unix_seconds,NodeId` lines, skipping anything malformed. */
export function parseArbys(text: string): ArbySchedule {
  const out: ArbySchedule = []
  for (const line of text.split(/\r?\n/)) {
    const [ts, node] = line.split(',')
    const seconds = Number(ts)
    if (!node || !Number.isFinite(seconds)) continue
    out.push({ start: seconds * 1000, node: node.trim() })
  }
  return out.sort((a, b) => a.start - b.start)
}

function toMission(entry: { start: number; node: string }): ExternalMission {
  const info = NODES[entry.node]
  return {
    id: `arby:${entry.start}`,
    node: info?.value ?? entry.node,
    type: info?.type ?? 'Unknown',
    enemy: info?.enemy ?? 'Unknown',
    activation: new Date(entry.start).toISOString(),
    expiry: new Date(entry.start + HOUR).toISOString(),
  }
}

/** The Arbitration running at `now`, and the next few after it. */
export function arbitrationAt(schedule: ArbySchedule, now: number, upcoming = 3): { current: ExternalMission | null; next: ExternalMission[] } {
  // Binary search for the last entry that started at or before now.
  let lo = 0
  let hi = schedule.length - 1
  let idx = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (schedule[mid].start <= now) {
      idx = mid
      lo = mid + 1
    } else hi = mid - 1
  }
  const currentEntry = idx >= 0 && now < schedule[idx].start + HOUR ? schedule[idx] : null
  return {
    current: currentEntry ? toMission(currentEntry) : null,
    next: schedule.slice(idx + 1, idx + 1 + upcoming).map(toMission),
  }
}

/** True when the API's Arbitration is the parser's placeholder for "no data". */
export function isPlaceholderArbitration(a: ExternalMission | undefined): boolean {
  return !a || !a.node || a.node === 'SolNode000' || a.type === 'Unknown' || (a.enemy ?? '') === 'Tenno'
}

/** Loads the schedule once, and again every few hours. `failed` while there is none to show. */
export function useArbitrationSchedule(): { schedule: ArbySchedule; failed: boolean } {
  const [schedule, setSchedule] = useState<ArbySchedule>([])
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let alive = true
    const load = () =>
      invoke<string>('fetch_arbitration_schedule')
        .then((text) => alive && setSchedule(parseArbys(text)))
        .catch(() => alive && setFailed(true))
    void load()
    const timer = window.setInterval(load, 6 * HOUR)
    return () => {
      alive = false
      window.clearInterval(timer)
    }
  }, [])
  return { schedule, failed: failed && schedule.length === 0 }
}
