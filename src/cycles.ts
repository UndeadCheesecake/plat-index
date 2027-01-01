import type { Cycle, DuviriCycle, WorldState } from './types'

// Open-world cycles, computed here instead of trusting the API's copy. The API's timers come
// from a snapshot that can be minutes old, and once a cycle flips before the next snapshot
// arrives, every timer would sit on "refreshing". The formulas are the ones WFCD's parser uses.

const MIN = 60_000

function iso(ms: number): string {
  return new Date(ms).toISOString()
}

const CETUS_LOOP = 150 * MIN
const CETUS_NIGHT = 50 * MIN

/**
 * The moment some Plains night ends (any one: the loop repeats every 150 minutes). Ostron
 * bounties reset exactly when night ends, so their expiry is the best anchor; the API's own
 * Cetus timer is the fallback.
 */
export function cetusAnchor(ws: WorldState): number | null {
  const ostrons = ws.syndicateMissions?.find((m) => m.syndicateKey === 'Ostrons' || m.syndicate === 'Ostrons')
  const bounty = ostrons?.expiry ? Date.parse(ostrons.expiry) : NaN
  if (!Number.isNaN(bounty)) return bounty
  const c = ws.cetusCycle
  const exp = c?.expiry ? Date.parse(c.expiry) : NaN
  if (Number.isNaN(exp) || !c?.state) return null
  return c.state.toLowerCase() === 'night' ? exp : exp + CETUS_NIGHT
}

/** Plains of Eidolon: 100 minutes of day, then 50 of night, ending on the anchor. */
export function plainsCycle(now: number, anchor: number): { isDay: boolean; activation: number; expiry: number; loopEnd: number } {
  const since = (((now - anchor) % CETUS_LOOP) + CETUS_LOOP) % CETUS_LOOP
  const loopStart = now - since
  const loopEnd = loopStart + CETUS_LOOP
  const isDay = since < CETUS_LOOP - CETUS_NIGHT
  return isDay
    ? { isDay, activation: loopStart, expiry: loopEnd - CETUS_NIGHT, loopEnd }
    : { isDay, activation: loopEnd - CETUS_NIGHT, expiry: loopEnd, loopEnd }
}

/**
 * Earth before Update 38.5: 4 hours of day, then 4 of night, from the Unix epoch. Since 38.5
 * Earth follows the Plains, so this is only used when there is nothing to anchor the Plains to.
 */
export function earthCycle(now: number): Cycle {
  const cycle = 8 * 3600e3
  const inCycle = now % cycle
  const isDay = inCycle < 4 * 3600e3
  const left = 4 * 3600e3 - (inCycle % (4 * 3600e3))
  return { state: isDay ? 'day' : 'night', isDay, activation: iso(now + left - 4 * 3600e3), expiry: iso(now + left) }
}

/** Orb Vallis: a 1,600 s loop of 400 s warm then 1,200 s cold. */
export function vallisCycle(now: number): Cycle {
  const anchor = Date.parse('2026-02-04T19:46:48Z')
  const loop = 1_600_000
  const warm = 400_000
  const since = (((now - anchor) % loop) + loop) % loop
  const isWarm = since < warm
  const left = isWarm ? warm - since : loop - since
  return { state: isWarm ? 'warm' : 'cold', isWarm, activation: iso(now - (isWarm ? since : since - warm)), expiry: iso(now + left) }
}

const DUVIRI_STATES = ['sorrow', 'fear', 'joy', 'anger', 'envy']

/** Duviri: five 2-hour moods in a 10-hour loop. */
export function duviriState(now: number): Cycle {
  const stateMs = 7200e3
  const cycleMs = 5 * stateMs
  const delta = (((now - 52_000) % cycleMs) + cycleMs) % cycleMs
  const index = Math.floor(delta / stateMs)
  const left = stateMs - (delta % stateMs)
  return { state: DUVIRI_STATES[index], activation: iso(now + left - stateMs), expiry: iso(now + left) }
}

interface Phases {
  length: Record<string, number>
  next: Record<string, string>
}

const CETUS: Phases = { length: { day: 100 * MIN, night: 50 * MIN }, next: { day: 'night', night: 'day' } }
const CAMBION: Phases = { length: { fass: 100 * MIN, vome: 50 * MIN }, next: { fass: 'vome', vome: 'fass' } }
const ZARIMAN: Phases = { length: { corpus: 150 * MIN, grineer: 150 * MIN }, next: { corpus: 'grineer', grineer: 'corpus' } }

/**
 * Carries a cycle past its expiry, phase by phase, so a stale snapshot still shows the right
 * state and a real countdown. Unknown states are left alone.
 */
export function rollForward(c: Cycle | undefined, phases: Phases, now: number): Cycle | undefined {
  if (!c?.state || !c.expiry) return c
  let state = c.state.toLowerCase()
  let expiry = Date.parse(c.expiry)
  if (Number.isNaN(expiry) || !(state in phases.length)) return c
  if (expiry > now) return c
  let guard = 0
  while (expiry <= now && guard++ < 1000) {
    state = phases.next[state]
    expiry += phases.length[state]
  }
  return {
    ...c,
    state,
    activation: iso(expiry - phases.length[state]),
    expiry: iso(expiry),
    isDay: state === 'day' || state === 'fass',
    isCorpus: state === 'corpus',
  }
}

/** The world state with every cycle brought up to `now`. */
export function withLiveCycles(ws: WorldState, now: number): WorldState {
  const duviri = duviriState(now)
  const anchor = cetusAnchor(ws)
  let earth: Cycle = earthCycle(now)
  let cetus = rollForward(ws.cetusCycle, CETUS, now)
  let cambion = rollForward(ws.cambionCycle, CAMBION, now)
  let zariman = rollForward(ws.zarimanCycle, ZARIMAN, now)
  if (anchor !== null) {
    const p = plainsCycle(now, anchor)
    const timer = { isDay: p.isDay, activation: iso(p.activation), expiry: iso(p.expiry) }
    // Earth, Cetus and the Cambion Drift all run on the Plains clock now.
    earth = { ...timer, state: p.isDay ? 'day' : 'night' }
    cetus = { ...(ws.cetusCycle ?? {}), ...timer, state: p.isDay ? 'day' : 'night' }
    cambion = { ...(ws.cambionCycle ?? {}), ...timer, state: p.isDay ? 'fass' : 'vome' }
    // The Zariman flips with every Plains loop; the API tells which side holds it.
    if (zariman?.state && zariman.expiry) {
      const apiEnd = Date.parse(zariman.expiry)
      const flips = Math.round((p.loopEnd - apiEnd) / CETUS_LOOP)
      let state = zariman.state.toLowerCase()
      if (Math.abs(flips) % 2 === 1) state = state === 'corpus' ? 'grineer' : 'corpus'
      if (Number.isFinite(flips)) zariman = { ...zariman, state, isCorpus: state === 'corpus', activation: iso(p.loopEnd - CETUS_LOOP), expiry: iso(p.loopEnd) }
    }
  }
  return {
    ...ws,
    earthCycle: earth,
    vallisCycle: vallisCycle(now),
    cetusCycle: cetus,
    cambionCycle: cambion,
    zarimanCycle: zariman,
    // Keep the API's Circuit choices; only the mood and timer are recomputed.
    duviriCycle: { ...(ws.duviriCycle ?? {}), ...duviri } as DuviriCycle,
  }
}
