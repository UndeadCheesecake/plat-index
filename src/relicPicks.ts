// Which relic reward to pick: plat and ducats for each card the reward screen showed.

export interface ScannedReward {
  /** What the OCR read on the card. */
  text: string
  name: string | null
  slug: string | null
  ducats: number | null
  score: number
  /** Which card from the left, counting cards that weren't read. */
  slot: number | null
}

/** Where the price strip goes under the cards (desktop pixels), and the cards within it. */
export interface Strip {
  x: number
  y: number
  width: number
  height: number
  cards: number
  /** Card spacing and card width as fractions of the strip's width. */
  pitch: number
  cardWidth: number
}

export interface RelicScan {
  at: number
  source: string
  method: string | null
  rewards: ScannedReward[]
  error: string | null
  strip: Strip | null
  /** The card the player had picked (framed) on the picture, counted from the left. */
  picked?: number | null
  /** How many relics the endless mission has opened ("Endless Bonus" line); null when not shown. */
  relicsOpened?: number | null
}

export interface RelicStatus {
  watching: boolean
  eeLog: string | null
  screenshotDirs: string[]
  last: RelicScan | null
  /** Why the in-game overlay can't be drawn here, when it can't. */
  overlayNote: string | null
}

/** A live price: the cheapest online seller, the middle of the five cheapest, how many sell. */
export interface LivePrice {
  cheapest: number | null
  median: number | null
  sellers: number
}

export interface PricedReward extends ScannedReward {
  /** Live price (the cheapest online seller), when fetched. */
  live: number | null
  /** Middle of the five cheapest online sellers, and how many sellers are online. */
  median: number | null
  sellers: number
  /** WFCD's daily average, when known. */
  daily: number | null
  /** What the card shows and compares: the live price, else the daily average. */
  plat: number | null
  bestPlat: boolean
  bestDucats: boolean
}

/** Prices each reward and marks the most plat and the most ducats (only when there is a choice). */
export function pickRewards(rewards: ScannedReward[], live: (slug: string) => LivePrice | null, daily: (name: string) => number | null): PricedReward[] {
  const priced = rewards.map((r) => {
    const lp = r.slug ? live(r.slug) : null
    const l = lp?.cheapest ?? null
    const d = r.name ? daily(r.name) : null
    return { ...r, live: l, median: lp?.median ?? null, sellers: lp?.sellers ?? 0, daily: d, plat: l ?? (d === null ? null : Math.round(d)), bestPlat: false, bestDucats: false }
  })
  const named = priced.filter((r) => r.name)
  const topPlat = Math.max(...named.map((r) => r.plat ?? 0))
  const topDucats = Math.max(...named.map((r) => r.ducats ?? 0))
  const distinct = (vals: (number | null)[]) => new Set(vals.map((v) => v ?? 0)).size > 1
  const platChoice = distinct(named.map((r) => r.plat))
  const ducatChoice = distinct(named.map((r) => r.ducats))
  for (const r of priced) {
    r.bestPlat = Boolean(r.name) && topPlat > 0 && (r.plat ?? 0) === topPlat && (platChoice || named.length === 1)
    r.bestDucats = Boolean(r.name) && topDucats > 0 && (r.ducats ?? 0) === topDucats && (ducatChoice || named.length === 1)
  }
  return priced
}

/** A one-line summary for the desktop notification: the pick first, then the others. */
export function scanSummary(rewards: PricedReward[]): { title: string; body: string } | null {
  const named = rewards.filter((r) => r.name)
  if (named.length === 0) return null
  const best = named.find((r) => r.bestPlat) ?? named[0]
  const line = (r: PricedReward) => `${r.name}: ${r.plat !== null ? `${r.plat} p` : 'no price'}${r.ducats ? `, ${r.ducats} ducats` : ''}`
  return {
    title: best.plat ? `Pick ${best.name} (${best.plat} p)` : 'Relic rewards',
    body: named.map(line).join('\n'),
  }
}

/** One slip of the in-game strip, under card `slot`. */
export interface OverlaySlip {
  slot: number
  name: string | null
  plat: number | null
  median: number | null
  sellers: number
  /** The plat is WFCD's daily average, not a live price (yet). */
  daily: boolean
  ducats: number | null
  tradable: boolean
  bestPlat: boolean
  bestDucats: boolean
}

export interface OverlayPayload {
  /** The strip's size in desktop pixels; the window can come out taller. */
  width: number
  height: number
  cards: number
  pitch: number
  cardWidth: number
  slips: OverlaySlip[]
}

/** What the in-game strip shows for a priced screen; null when it has nowhere to go. */
export function overlayPayload(strip: Strip | null, rewards: PricedReward[]): OverlayPayload | null {
  if (!strip || !rewards.some((r) => r.name)) return null
  const slips = rewards
    .filter((r) => r.slot !== null)
    .map((r) => ({
      slot: r.slot!,
      name: r.name,
      plat: r.plat,
      median: r.median,
      sellers: r.sellers,
      daily: r.live === null && r.daily !== null,
      ducats: r.ducats,
      tradable: Boolean(r.slug),
      bestPlat: r.bestPlat,
      bestDucats: r.bestDucats,
    }))
  return { width: strip.width, height: strip.height, cards: strip.cards, pitch: strip.pitch, cardWidth: strip.cardWidth, slips }
}

/** The tint class of a card: platinum blue for most plat, gold for most ducats, a blend for both. */
export function tint(r: { bestPlat: boolean; bestDucats: boolean }): string {
  return r.bestPlat && r.bestDucats ? 'tint-both' : r.bestPlat ? 'tint-plat' : r.bestDucats ? 'tint-ducats' : ''
}

// ---------------------------------------------------------------- the mission summary

/** One reward screen of a mission: its cards, priced, and which one the player took. */
export interface MissionRound {
  at: number
  rewards: PricedReward[]
  /** The slot of the card taken; null when it wasn't seen. */
  picked: number | null
  /** Who said which card was taken: the frame on the screen, or the player in the summary. */
  pickedBy: 'screen' | 'you' | null
}

export interface Mission {
  startedAt: number
  /** When EE.log said the mission was over (or End mission was pressed). */
  endedAt: number | null
  rounds: MissionRound[]
}

/** One line of "You got": an item and how many of it the mission gave. */
export interface MissionItem {
  name: string
  slug: string | null
  ducats: number | null
  plat: number | null
  count: number
  /** Some of these are a guess: the pick wasn't seen, so the most plat was assumed. */
  guessed: boolean
}

/** The reward a round gave: the card picked, else the best for plat as a guess. */
export function roundReward(round: MissionRound): { reward: PricedReward; guessed: boolean } | null {
  const named = round.rewards.filter((r) => r.name)
  if (named.length === 0) return null
  if (round.picked !== null) {
    const r = round.rewards.find((x) => x.slot === round.picked)
    if (r?.name) return { reward: r, guessed: false }
  }
  const best = named.find((r) => r.bestPlat) ?? named[0]
  return { reward: best, guessed: true }
}

/** Every item the mission gave, most plat in all first, with the totals. */
export function missionItems(m: Mission): { items: MissionItem[]; plat: number; ducats: number } {
  const byName = new Map<string, MissionItem>()
  for (const round of m.rounds) {
    const got = roundReward(round)
    if (!got) continue
    const r = got.reward
    const item = byName.get(r.name!) ?? { name: r.name!, slug: r.slug, ducats: r.ducats, plat: r.plat, count: 0, guessed: false }
    item.count++
    item.guessed ||= got.guessed
    // The newest price is the one to sell at.
    if (r.plat !== null) item.plat = r.plat
    byName.set(r.name!, item)
  }
  const items = [...byName.values()].sort((a, b) => (b.plat ?? 0) * b.count - (a.plat ?? 0) * a.count || a.name.localeCompare(b.name))
  return {
    items,
    plat: items.reduce((t, i) => t + (i.plat ?? 0) * i.count, 0),
    ducats: items.reduce((t, i) => t + (i.ducats ?? 0) * i.count, 0),
  }
}

/** An endless mission's next round can come this long after the one before (about five minutes a round). */
const ROUND_GAP_MS = 20 * 60_000

/**
 * Adds a priced reward screen to the mission (or updates it, when priced again); starts a new
 * mission after an ended one. The screen's "N Relics Opened" decides when it says: 1 is the first
 * round of a new mission, more is a round of the same endless mission even if it was ended.
 */
export function addRound(m: Mission | null, scan: { at: number; picked?: number | null; relicsOpened?: number | null }, rewards: PricedReward[]): Mission {
  const opened = scan.relicsOpened ?? null
  const known = m?.rounds.some((r) => r.at === scan.at) ?? false
  const last = m && m.rounds.length > 0 ? m.rounds[m.rounds.length - 1].at : null
  const sameEndless = opened !== null && opened > 1 && last !== null && scan.at - last < ROUND_GAP_MS
  const freshEndless = opened === 1 && !known && m !== null && m.rounds.length > 0
  const fresh: Mission = { startedAt: scan.at, endedAt: null, rounds: [] }
  let mission: Mission
  if (!m || freshEndless) mission = fresh
  else if (known || m.endedAt === null) mission = m
  else if (sameEndless) mission = { ...m, endedAt: null }
  else mission = fresh
  const old = mission.rounds.find((r) => r.at === scan.at)
  const screenPick = scan.picked ?? null
  const round: MissionRound = old
    ? { ...old, rewards, picked: old.pickedBy === null && screenPick !== null ? screenPick : old.picked, pickedBy: old.pickedBy ?? (screenPick !== null ? 'screen' : null) }
    : { at: scan.at, rewards, picked: screenPick, pickedBy: screenPick !== null ? 'screen' : null }
  const rounds = old ? mission.rounds.map((r) => (r.at === scan.at ? round : r)) : [...mission.rounds, round]
  return { ...mission, rounds }
}

/** Sets the card taken on a round; the player's own choice beats what the screen showed. */
export function setPick(m: Mission, at: number, slot: number, by: 'screen' | 'you'): Mission {
  return {
    ...m,
    rounds: m.rounds.map((r) => (r.at !== at || (by === 'screen' && r.pickedBy === 'you') ? r : { ...r, picked: slot, pickedBy: by })),
  }
}

/** The notification when a mission ends. */
export function missionNotice(m: Mission): { title: string; body: string } | null {
  const { items, plat, ducats } = missionItems(m)
  if (items.length === 0) return null
  const n = items.reduce((t, i) => t + i.count, 0)
  return {
    title: `Mission done: ${n} relic reward${n === 1 ? '' : 's'}, ${plat} p`,
    body: items.map((i) => `${i.count > 1 ? `${i.count}× ` : ''}${i.name}${i.plat !== null ? `: ${i.plat} p` : ''}`).join('\n') + (ducats ? `\n${ducats} ducats in all` : ''),
  }
}
