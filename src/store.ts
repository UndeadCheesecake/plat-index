import { ARBY_TYPES } from './favorites'
import type { Chase } from './chase'
import type { StandingNow } from './chaseData'
import { useCallback, useEffect, useState } from 'react'

// Small persisted stores in localStorage. The Tauri webview keeps localStorage in the app's data
// folder, so checks and settings survive restarts.

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? ({ ...fallback, ...JSON.parse(raw) } as T) : fallback
  } catch {
    return fallback
  }
}

function useStored<T extends object>(key: string, fallback: T): [T, (update: (prev: T) => T) => void] {
  const [value, setValue] = useState<T>(() => read(key, fallback))
  useEffect(() => {
    // Keep two windows (or dev reloads) in step.
    const onStorage = (e: StorageEvent) => {
      if (e.key === key) setValue(read(key, fallback))
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  const update = useCallback(
    (fn: (prev: T) => T) => {
      setValue((prev) => {
        const next = fn(prev)
        try {
          localStorage.setItem(key, JSON.stringify(next))
        } catch {
          // Storage full or unavailable: keep it in memory for this session.
        }
        return next
      })
    },
    [key],
  )
  return [value, update]
}

// ---------------------------------------------------------------- checks

/** Check marks: a key mapped to the time (ms) the mark stops counting, usually the next reset. */
export type CheckMap = Record<string, number>

export interface Checks {
  isDone: (key: string) => boolean
  toggle: (key: string, until: number) => void
  /** Untick every mark at once. */
  clearAll: () => void
}

export function useChecks(now: number): Checks {
  const [map, setMap] = useStored<CheckMap>('worldscope.checks', {})

  // Drop marks whose reset has passed, so storage does not grow forever.
  useEffect(() => {
    const stale = Object.entries(map).some(([, until]) => until <= now)
    if (stale) setMap((prev) => Object.fromEntries(Object.entries(prev).filter(([, until]) => until > now)))
  }, [map, now, setMap])

  return {
    isDone: (key) => (map[key] ?? 0) > now,
    toggle: (key, until) =>
      setMap((prev) => {
        const next = { ...prev }
        if ((next[key] ?? 0) > Date.now()) delete next[key]
        else next[key] = until
        return next
      }),
    clearAll: () => setMap(() => ({})),
  }
}

// ---------------------------------------------------------------- numbers (counters and picks)

type ValueMap = Record<string, { v: number; until: number }>

export interface Values {
  get: (key: string) => number | undefined
  set: (key: string, value: number | undefined, until: number) => void
  /** Drop every value whose key starts with one of the prefixes. */
  clearPrefixes: (prefixes: string[]) => void
}

/** Numbers that expire like checks: shard counters, which calendar prize or override was picked. */
export function useValues(now: number): Values {
  const [map, setMap] = useStored<ValueMap>('worldscope.values', {})
  useEffect(() => {
    if (Object.values(map).some((e) => e.until <= now)) {
      setMap((prev) => Object.fromEntries(Object.entries(prev).filter(([, e]) => e.until > now)))
    }
  }, [map, now, setMap])
  return {
    get: (key) => {
      const e = map[key]
      return e && e.until > now ? e.v : undefined
    },
    set: (key, value, until) =>
      setMap((prev) => {
        const next = { ...prev }
        if (value === undefined) delete next[key]
        else next[key] = { v: value, until }
        return next
      }),
    clearPrefixes: (prefixes) =>
      setMap((prev) => Object.fromEntries(Object.entries(prev).filter(([k]) => !prefixes.some((p) => k.startsWith(p))))),
  }
}

// ---------------------------------------------------------------- the player's own checklist entries

export type Period = 'daily' | 'weekly'

export interface OwnEntry {
  id: string
  label: string
}

type OwnEntries = Record<Period, OwnEntry[]>

const NO_ENTRIES: OwnEntries = { daily: [], weekly: [] }

/** Entries the player typed into the Tracker. Kept apart from the settings, so resetting those doesn't delete them. */
export function useOwnEntries() {
  const [entries, update] = useStored<OwnEntries>('worldscope.ownEntries', NO_ENTRIES)
  return {
    entries,
    add: (period: Period, label: string) => {
      const entry = { id: crypto.randomUUID(), label }
      update((prev) => ({ ...prev, [period]: [...prev[period], entry] }))
    },
    remove: (period: Period, id: string) => update((prev) => ({ ...prev, [period]: prev[period].filter((e) => e.id !== id) })),
  }
}

// ---------------------------------------------------------------- settings

export interface Settings {
  /** Favorite void fissure (relic) mission types. */
  favMissionTypes: string[]
  /** Favorite Arbitration mission types, kept apart from the fissure ones. */
  favArbyTypes: string[]
  /** Set once the old shared mission list has been copied into the Arbitration one. */
  favArbySplit?: boolean
  favTiers: string[]
  /** Which fissure kinds count towards favorites: normal, hard (Steel Path), storm. */
  favFissureKinds: string[]
  favFactions: string[]
  /** Case-insensitive words matched against invasion, alert and event rewards. */
  favRewards: string[]
  notify: boolean
  /** Show only favorite fissures in the fissure table by default. */
  fissuresFavOnly: boolean
  /** Weekly chores the player wants on the checklist. */
  chores: string[]
  /** Card order on the World page, per column. Unknown or missing ids are filled in from the default. */
  layout: { left: string[]; main: string[] }
  /** Panels shown as their own tab in the top bar, after World. */
  tabs: string[]
  collapsed: string[]
  background: string
  /** Cycle changes to announce, like 'earth:night'. */
  cycleAlarms: string[]
  /** Minutes before the change to announce it; 0 rings when it happens. */
  /** Old single warning time; kept so 0.8.9 settings carry over into cycleAlarmLeads. */
  cycleAlarmLead: number
  /** Warning times in minutes before a cycle change; several can be on. Unset means [cycleAlarmLead]. */
  cycleAlarmLeads?: number[]
  /** Play a chime with every notification. */
  alarmSound: boolean
  /** Small cards (like Arbitration) shown under Favorites instead of their usual place. */
  pinnedCards: string[]
  /** Chores added in later versions that were already switched on once, so a user can turn them off. */
  choresIntroduced: string[]
  /** Bounty challenges (path after /Lotus/Types/Challenges/) to announce when they are on a board. */
  bountyWatch: string[]
  /** The order of the tabs in the Bounties card, by tab id; tabs not in it go last. */
  bountyTabOrder?: string[]
  /** warframe.market item slugs the player added to My list on the Plat Farm tab. */
  platWatch?: string[]
  /** Show items that sell fewer than five a day on the Plat Farm tab. */
  platSlow?: boolean
  /** Watch EE.log and Steam screenshots for the relic reward screen (on unless turned off). */
  relicWatch?: boolean
  /** Notify with the pick when a reward screen is read (on unless turned off). */
  relicNotify?: boolean
  /** Show the prices in the game under the reward cards (on unless turned off). */
  relicOverlay?: boolean
  /** Read the game's inventory screens as they are scrolled (on unless turned off). */
  invWatch?: boolean
  /** Show prices over the inventory tiles in the game (on unless turned off). */
  invOverlay?: boolean
  /** EE.log path when it isn't found by itself. */
  eeLogPath?: string
  /** Syndicates (by id) whose offerings the Plat Farm tab prices; unset means the arcane syndicates. */
  platSyndicates?: string[]
  /** Plat Farm cards (by id) switched to their run view, like the Eidolon card's Tri-cap. */
  platRuns?: string[]
  /** The Chase tab's list: items and syndicates the player is farming for. */
  chases?: Chase[]
  /** World state bounties (Cetus, Fortuna, Necralisk) to announce, by chaseData's jobKey. */
  chaseJobWatch?: string[]
  /** For the daily standing cap (16,000 + 500 per rank). */
  masteryRank?: number
  /** Syndicate rank and standing typed in on the Chase tab, by syndicate id. */
  standingManual?: Record<string, StandingNow>
}

/** Chores that came in an update: switched on once for everyone, then left to the user. */
const NEW_CHORES = ['pinion']

export const DEFAULT_TABS = ['tracker', 'shards', 'calendar', 'quests', 'circuit', 'vendors', 'platfarm', 'relics', 'inventory', 'chase']

export const DEFAULT_LAYOUT = {
  left: ['cycles', 'activities', 'alerts', 'events', 'weekly', 'nightwave'],
  main: ['favorites', 'baro', 'fissures', 'invasions', 'construction', 'bounties', 'archimedea'],
}

export const DEFAULT_SETTINGS: Settings = {
  favMissionTypes: [],
  favArbyTypes: [],
  favTiers: [],
  favFissureKinds: ['normal', 'hard'],
  favFactions: [],
  favRewards: ['Orokin Reactor', 'Orokin Catalyst', 'Forma', 'Exilus', 'Nitain'],
  notify: true,
  fissuresFavOnly: false,
  layout: DEFAULT_LAYOUT,
  tabs: DEFAULT_TABS,
  collapsed: [],
  background: 'void',
  cycleAlarms: [],
  cycleAlarmLead: 0,
  alarmSound: false,
  pinnedCards: [],
  choresIntroduced: [],
  bountyWatch: [],
  chores: ['standing', 'focus', 'pinion', 'netracells', 'archimedea', 'kahl', 'ironwake', 'maroo', 'clem', 'yonta', 'acrithis', 'bird3', 'nightcap', 'teshin'],
}

export function useSettings(): [Settings, (update: (prev: Settings) => Settings) => void] {
  const [settings, update] = useStored<Settings>('worldscope.settings', DEFAULT_SETTINGS)
  const missing = NEW_CHORES.filter((c) => !(settings.choresIntroduced ?? []).includes(c))
  useEffect(() => {
    if (missing.length === 0) return
    update((s) => ({
      ...s,
      chores: [...new Set([...s.chores, ...missing])],
      choresIntroduced: [...new Set([...(s.choresIntroduced ?? []), ...missing])],
    }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missing.join()])
  // 0.8.7 split favorite mission types into fissures and Arbitration: start the Arbitration list
  // from the old shared one, so nobody loses their picks.
  useEffect(() => {
    if (settings.favArbySplit) return
    update((s) => ({ ...s, favArbySplit: true, favArbyTypes: s.favMissionTypes.filter((t) => ARBY_TYPES.some((a) => a.toLowerCase() === t.toLowerCase())) }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.favArbySplit])
  // 0.8.9: a bounty bell is for one bounty on one mission type. Old bells named only the bounty and
  // rang on any mission, so they are dropped; ring the bell again on the mission you want.
  useEffect(() => {
    if (!(settings.bountyWatch ?? []).some((w) => !w.includes('@'))) return
    update((s) => ({ ...s, bountyWatch: (s.bountyWatch ?? []).filter((w) => w.includes('@')) }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.bountyWatch])
  return [settings, update]
}

export function toggleIn(list: string[], value: string): string[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value]
}
