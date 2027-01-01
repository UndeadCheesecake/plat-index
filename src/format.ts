import { fixItemName } from './itemNames'
import type { Reward, Timed } from './types'

/** Milliseconds until `iso`, or null when there is no usable date. */
export function msUntil(iso: string | undefined, now: number): number | null {
  if (!iso) return null
  const t = Date.parse(iso)
  return Number.isNaN(t) ? null : t - now
}

/** "2d 4h", "3h 12m", "4m 09s", or "now" once the time has passed. */
export function countdown(ms: number | null): string {
  if (ms === null) return '—'
  if (ms <= 0) return 'now'
  const s = Math.floor(ms / 1000)
  const d = Math.floor(s / 86400)
  const h = Math.floor((s % 86400) / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  if (d > 0) return `${d}d ${h}h`
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`
  return `${m}m ${String(sec).padStart(2, '0')}s`
}

/** True while the item has started (or has no start) and has not yet expired. */
export function isLive(item: Timed, now: number): boolean {
  const start = msUntil(item.activation, now)
  const end = msUntil(item.expiry, now)
  if (end !== null && end <= 0) return false
  if (start !== null && start > 0) return false
  return true
}

/** True when the item has a start time that is still ahead. */
export function isUpcoming(item: Timed, now: number): boolean {
  const start = msUntil(item.activation, now)
  return start !== null && start > 0
}

/** A one-line description of a reward: "3x Orokin Catalyst Blueprint + 15,000cr". */
export function rewardText(reward: Reward | undefined): string {
  if (!reward) return ''
  const parts: string[] = []
  for (const item of reward.items ?? []) if (item) parts.push(fixItemName(item))
  for (const counted of reward.countedItems ?? []) {
    if (!counted.type) continue
    const type = fixItemName(counted.type)
    parts.push(counted.count && counted.count > 1 ? `${counted.count}x ${type}` : type)
  }
  if (reward.credits) parts.push(`${reward.credits.toLocaleString('en-US')}cr`)
  if (parts.length > 0) return parts.join(' + ')
  return reward.asString ? fixItemName(reward.asString) : ''
}

/** "Mot (Void)" → { name: "Mot", place: "Void" }. */
export function splitNode(node: string | undefined): { name: string; place: string } {
  if (!node) return { name: 'Unknown node', place: '' }
  const match = /^(.*?)\s*\(([^)]*)\)\s*$/.exec(node)
  return match ? { name: match[1], place: match[2] } : { name: node, place: '' }
}

export const FISSURE_TIERS = ['Lith', 'Meso', 'Neo', 'Axi', 'Requiem', 'Omnia'] as const

/** Sort key for a relic tier, unknown tiers last. */
export function tierRank(tier: string | undefined): number {
  const i = FISSURE_TIERS.indexOf((tier ?? '') as (typeof FISSURE_TIERS)[number])
  return i === -1 ? FISSURE_TIERS.length : i
}

/** Daily content resets at 00:00 UTC. */
export function nextDailyReset(now: number): number {
  const d = new Date(now)
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1)
}

/** Weekly content resets Monday 00:00 UTC. */
export function nextWeeklyReset(now: number): number {
  const d = new Date(now)
  const daysAhead = ((8 - d.getUTCDay()) % 7) || 7
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + daysAhead)
}

/** How far through its current phase a cycle is, from 0 to 1, given the phase length. */
export function phaseFraction(expiry: string | undefined, phaseMs: number, now: number): number {
  const left = msUntil(expiry, now)
  if (left === null || phaseMs <= 0) return 0
  return Math.max(0, Math.min(1, 1 - left / phaseMs))
}
