import { invoke } from '@tauri-apps/api/core'
import { useEffect, useRef, useState } from 'react'
import { BOUNTY_CHALLENGES, BOUNTY_NODES } from './bountyGenerated'
import { notify } from './notify'
import type { Settings } from './store'

/** browse.wf's bounty oracle: the boards the worldstate API leaves empty. */
export interface BountyCycle {
  expiry: number
  rot?: string
  vaultRot?: string
  zarimanFaction?: string
  bounties: Record<string, { node: string; challenge: string; ally?: string }[]>
}

export interface OracleBoard {
  tag: string
  name: string
  place: string
  /** What the Steel Path version adds, from wiki.warframe.com/w/The_Steel_Path. */
  steelBonus: string
}

export const ORACLE_BOARDS: OracleBoard[] = [
  { tag: 'HexSyndicate', name: 'The Hex', place: 'Höllvania Central Mall', steelBonus: '+50% standing · 1 Steel Essence' },
  { tag: 'EntratiLabSyndicate', name: 'Cavia', place: "Albrecht's Laboratories", steelBonus: '+50% standing · 1 Steel Essence' },
  { tag: 'ZarimanSyndicate', name: 'The Holdfasts', place: 'Zariman Ten Zero', steelBonus: '+50% Voidplumes · 1 Steel Essence' },
]

const ALLIES: Record<string, string> = {
  AmirAllyAgent: 'Amir',
  AoiAllyAgent: 'Aoi',
  ArthurAllyAgent: 'Arthur',
  EleanorAllyAgent: 'Eleanor',
  LettieAllyAgent: 'Lettie',
  QuincyAllyAgent: 'Quincy',
}

export interface OracleBounty {
  /** The challenge path without /Lotus/Types/Challenges/, used as the watch key. */
  id: string
  title: string
  task: string
  kind: string
  node: string
  mission: string
  faction: string
  levels: string
  ally?: string
}

const shortChallenge = (path: string) => path.replace('/Lotus/Types/Challenges/', '')

/**
 * A readable name for a challenge the bundled data doesn't know yet (new in a game update):
 * "EntratiLab/EntratiLabNearConduitVulnerabilityChallenge" → "Near Conduit Vulnerability".
 */
export function humanizeChallenge(id: string): string {
  const last = id.split('/').pop() ?? id
  const words = last
    .replace(/^(EntratiLab|Vania|Zariman|Lich|Hex|Infested|Holdfast)+/, '')
    .replace(/Challenge$/, '')
    .replace(/(VeryHard|Hard|Normal|Easy)$/, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .trim()
  return words || last
}

/** Readable rows for one board. Unknown nodes or challenges fall back to their raw names. */
export function describeBoard(cycle: BountyCycle, tag: string): OracleBounty[] {
  return (cycle.bounties?.[tag] ?? []).map((b) => {
    const id = shortChallenge(b.challenge)
    const ch = BOUNTY_CHALLENGES[id]
    const node = BOUNTY_NODES[b.node]
    const allyKey = b.ally?.split('/').pop() ?? ''
    // In Höllvania the node name already says the mission ("Exterminate: Scaldra"); elsewhere add it.
    const place = node ? (tag === 'HexSyndicate' || !node.mission ? node.name : `${node.name} (${node.mission})`) : b.node
    return {
      id,
      title: ch?.name || humanizeChallenge(id),
      task: ch?.task ?? '',
      kind: ch?.kind ?? '',
      node: place,
      mission: node?.mission ?? '',
      faction: node?.faction ?? '',
      levels: node ? `${node.min}–${node.max}` : '—',
      ally: b.ally ? (ALLIES[allyKey] ?? allyKey.replace(/AllyAgent$/, '')) : undefined,
    }
  })
}

export function parseBountyCycle(text: string): BountyCycle | null {
  try {
    const data = JSON.parse(text) as BountyCycle
    return typeof data?.expiry === 'number' && data.bounties ? data : null
  } catch {
    return null
  }
}

/** Loads the board, then again when it rotates (every 2.5 hours), retrying while it is stale. */
export function useBountyCycle(): BountyCycle | null {
  const [cycle, setCycle] = useState<BountyCycle | null>(null)
  useEffect(() => {
    if (!('__TAURI_INTERNALS__' in window)) return
    let alive = true
    let timer = 0
    const load = () => {
      invoke<string>('fetch_bounty_cycle')
        .then((text) => {
          if (!alive) return
          const next = parseBountyCycle(text)
          if (next) setCycle(next)
          // Ask again a moment after the rotation; a minute later if the oracle is still on the old one.
          const wait = next && next.expiry > Date.now() ? next.expiry - Date.now() + 5_000 : 60_000
          timer = window.setTimeout(load, Math.min(wait, 3 * 3_600_000))
        })
        .catch(() => {
          if (alive) timer = window.setTimeout(load, 5 * 60_000)
        })
    }
    load()
    return () => {
      alive = false
      window.clearTimeout(timer)
    }
  }, [])
  return cycle
}

/** Watched bounties that are up on this board, across all oracle boards. */
/**
 * The watch key of a bounty: the bounty and its mission type together, so a bell on "Wake and
 * Banish" as an Exterminate does not ring when it comes up as a Defense.
 */
export function watchKey(b: OracleBounty): string {
  return `${b.id}@${b.mission || b.node}`
}

export function watchedMatches(cycle: BountyCycle, watch: string[]): { board: OracleBoard; bounty: OracleBounty }[] {
  if (!watch.length) return []
  return ORACLE_BOARDS.flatMap((board) =>
    describeBoard(cycle, board.tag)
      .filter((b) => watch.includes(watchKey(b)))
      .map((bounty) => ({ board, bounty })),
  )
}

const SEEN_KEY = 'worldscope.bountyWatchSeen'

/** Notifies once per rotation when a watched bounty is on a board. */
export function useBountyWatch(cycle: BountyCycle | null, settings: Settings) {
  const watch = settings.bountyWatch ?? []
  const last = useRef<string | null>(localStorage.getItem(SEEN_KEY))
  useEffect(() => {
    if (!cycle || !watch.length) return
    const stamp = String(cycle.expiry)
    if (last.current === stamp) return
    const hits = watchedMatches(cycle, watch)
    if (!hits.length) return
    last.current = stamp
    localStorage.setItem(SEEN_KEY, stamp)
    const names = hits.map((h) => `${h.bounty.title} (${h.board.name}, ${h.bounty.node})`).join('; ')
    void notify(hits.length === 1 ? 'Your watched bounty is up' : 'Your watched bounties are up', names)
  }, [cycle, watch])
}
