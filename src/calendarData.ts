import { isLive } from './format'
import type { CalendarDayEvent, CalendarSeason, WorldState } from './types'

export type CalendarKind = 'todo' | 'prize' | 'override' | 'birthday' | 'other'

export function calendarKind(e: CalendarDayEvent): CalendarKind {
  const t = (e.type ?? '').toLowerCase()
  if (t.includes('to do') || t.includes('challenge') || e.challenge) return 'todo'
  if (t.includes('prize') || t.includes('reward') || e.reward) return 'prize'
  if (t.includes('override') || t.includes('upgrade') || e.upgrade) return 'override'
  if (t.includes('birthday') || t.includes('plot') || e.dialogueConvo) return 'birthday'
  return 'other'
}

/** The calendar season that is running now, if the world state has one. */
export function currentCalendar(ws: WorldState, now: number): CalendarSeason | undefined {
  const raw = ws.calendar
  const list = Array.isArray(raw) ? raw : raw ? [raw] : []
  return list.find((c) => isLive(c, now)) ?? list[0]
}

/** A key that is the same for the whole season and changes when a new one starts. */
export function calendarBase(c: CalendarSeason): string {
  return `${c.season ?? 'season'}:${c.yearIteration ?? 0}:${c.activation ?? c.expiry ?? ''}`
}

/** "LettieBirthdayConvo" → "Lettie". */
export function birthdayName(e: CalendarDayEvent): string {
  const convo = e.dialogueConvo ?? ''
  const m = /^([A-Z][a-z]+)/.exec(convo)
  if (m) return m[1]
  const file = /\/([A-Za-z]+)Dialogue/.exec(e.dialogueName ?? '')
  return file ? file[1] : 'Someone'
}

/** "Jan 6" for a 1999 calendar date. */
export function calendarDate(iso: string | undefined): string {
  if (!iso) return '?'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '?'
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
}

export function calendarMonth(iso: string | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' })
}

export const SHARD_COLORS = ['Crimson', 'Amber', 'Azure', 'Topaz', 'Violet', 'Emerald'] as const
export type ShardColor = (typeof SHARD_COLORS)[number]

const CRYSTAL_CODES: Record<string, ShardColor> = {
  Red: 'Crimson',
  Yellow: 'Amber',
  Blue: 'Azure',
  Orange: 'Topaz',
  Violet: 'Violet',
  Purple: 'Violet',
  Green: 'Emerald',
}

/** The shard colour named in a reward, or null when it is not an Archon Shard. */
export function shardColor(text: string | undefined, uniqueName?: string): { color: ShardColor; tauforged: boolean } | null {
  const t = text ?? ''
  if (/archon shard/i.test(t)) {
    const color = SHARD_COLORS.find((c) => t.toLowerCase().includes(c.toLowerCase()))
    if (color) return { color, tauforged: /tauforged/i.test(t) }
  }
  const m = /ArchonCrystal(Mythic)?([A-Z][a-z]+)/.exec(uniqueName ?? t)
  if (m && CRYSTAL_CODES[m[2]]) return { color: CRYSTAL_CODES[m[2]], tauforged: Boolean(m[1]) }
  return null
}

/** Which archon gives which shard colour. */
export function archonShardColor(boss: string | undefined): ShardColor | null {
  const b = (boss ?? '').toLowerCase()
  if (b.includes('amar')) return 'Crimson'
  if (b.includes('nira')) return 'Amber'
  if (b.includes('boreal')) return 'Azure'
  return null
}

const ARCHON_ORDER = ['Archon Amar', 'Archon Nira', 'Archon Boreal'] as const
const ARCHON_BOREAL_WEEK = Date.UTC(2026, 11, 14) // Monday 14 December 2026: Archon Boreal (api.warframestat.us)

/** Which archon runs the Archon Hunt in the week of `now`: Amar → Nira → Boreal, weekly. */
export function archonForWeek(now: number): (typeof ARCHON_ORDER)[number] {
  const weeks = Math.floor((now - ARCHON_BOREAL_WEEK) / (7 * 86_400_000))
  return ARCHON_ORDER[(((weeks + 2) % 3) + 3) % 3]
}

const BIRD3_ORDER = ['Azure', 'Amber', 'Crimson'] as const
const BIRD3_CRIMSON_WEEK = Date.UTC(2026, 11, 7) // Monday 7 December 2026: Crimson (also 5 Sep 2022, 222 weeks before)

/**
 * Bird 3's weekly shard. The colour moves Azure → Amber → Crimson at each Monday 00:00 UTC reset
 * (wiki.warframe.com/w/Bird_3); the anchor week was Crimson.
 */
export function bird3ShardColor(now: number): (typeof BIRD3_ORDER)[number] {
  const weeks = Math.floor((now - BIRD3_CRIMSON_WEEK) / (7 * 86_400_000))
  return BIRD3_ORDER[(((weeks + 2) % 3) + 3) % 3]
}
