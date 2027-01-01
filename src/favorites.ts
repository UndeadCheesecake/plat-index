import type { Settings } from './store'
import type { Fissure } from './types'

export type FissureKind = 'normal' | 'hard' | 'storm'

export function fissureKind(f: Fissure): FissureKind {
  if (f.isStorm) return 'storm'
  if (f.isHard) return 'hard'
  return 'normal'
}

function has(list: string[], value: string | undefined): boolean {
  if (!value) return false
  const v = value.toLowerCase()
  return list.some((x) => x.toLowerCase() === v)
}

/**
 * A fissure is a favorite when its kind is wanted and it matches every favorite list that is
 * set (mission type, tier, faction). With no list set at all, nothing is a favorite: an empty
 * filter would otherwise flag every fissure.
 */
export function isFavFissure(f: Fissure, s: Settings): boolean {
  if (!s.favFissureKinds.includes(fissureKind(f))) return false
  const lists = [
    [s.favMissionTypes, f.missionType],
    [s.favTiers, f.tier],
    [s.favFactions, f.enemy],
  ] as const
  const active = lists.filter(([list]) => list.length > 0)
  if (active.length === 0) return false
  return active.every(([list, value]) => has(list, value))
}

/** A mission of one of the favorite void fissure (relic) mission types. */
export function isFavMissionType(type: string | undefined, s: Settings): boolean {
  return has(s.favMissionTypes, type)
}

/** Mission types an Arbitration can be, for the separate Arbitration favorites. */
export const ARBY_TYPES = ['Survival', 'Defense', 'Interception', 'Excavation', 'Disruption', 'Defection', 'Infested Salvage', 'Mobile Defense']

/** An Arbitration of a favorite Arbitration type. "Dark Sector Defense" counts as Defense. */
export function isFavArbyType(type: string | undefined, s: Settings): boolean {
  return has(s.favArbyTypes ?? [], type?.replace(/^Dark Sector\s+/i, ''))
}

/** True when the reward text contains any favorite reward word. */
export function isFavReward(text: string, s: Settings): boolean {
  const t = text.toLowerCase()
  return s.favRewards.some((w) => w.trim() && t.includes(w.trim().toLowerCase()))
}
