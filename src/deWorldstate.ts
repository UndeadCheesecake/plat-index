import gameNames from './data/gameNames.json'
import missionTypes from './data/missionTypes.json'
import solNodes from './data/solNodes.json'
import storeNames from './data/storeNames.json'
import type {
  Alert, Archimedea, ArchonMission, CalendarSeason, CountedItem, DailyDeal, DuviriCycle, Fissure, Invasion, Keyed, Mission, Nightwave, Reward, Sortie,
  SteelPath, SyndicateJob, SyndicateMission, VaultTrader, VoidTrader, WorldEvent, WorldState, Cycle,
} from './types'

// Reads Digital Extremes' own world state (api.warframe.com/cdn/worldState.php) into the shapes in
// types.ts, which follow WFCD's parsed API. That API can lag more than an hour behind and leaves new
// nodes unnamed ("TauNode104"); it stays as the backup (useWorldState.ts). The rules and ids match
// WFCD's warframe-worldstate-parser (MIT), so ticks made on one source still count on the other.
//
// The game sends codes and paths only. Names: nodes from WFCD's warframe-worldstate-data (MIT), items
// from the game's Public Export (data/storeNames.json), the rest from data/gameNames.json.

const NODES = solNodes as unknown as Record<string, { value?: string | null; enemy?: string | null; type?: string | null }>
const TYPES = missionTypes as unknown as Record<string, { value?: string }>
const TIERS: Record<string, string> = { VoidT1: 'Lith', VoidT2: 'Meso', VoidT3: 'Neo', VoidT4: 'Axi', VoidT5: 'Requiem', VoidT6: 'Omnia' }
const TIER_NUM: Record<string, number> = { Lith: 1, Meso: 2, Neo: 3, Axi: 4, Requiem: 5, Omnia: 6 }

const STORE = storeNames as unknown as Record<string, Record<string, string>>

type NameOrPair = string | [string, string]
const NAMES = gameNames as unknown as {
  text: Record<string, NameOrPair>
  factions: Record<string, string>
  syndicates: Record<string, string>
  bosses: Record<string, [string, string]>
  modifiers: Record<string, [string, string]>
  steelPath: { rotation: { name: string; cost: number }[]; evergreen: { name: string; cost: number }[] }
  jobs: Record<string, string[]>
}

interface MongoDate { $date?: { $numberLong?: string } | number | string }
interface RawMission { _id?: { $oid?: string }; Node?: string; MissionType?: string; Modifier?: string; ActiveMissionTier?: string; Hard?: boolean; Activation?: MongoDate; Expiry?: MongoDate }

function toIso(d: MongoDate | undefined): string | undefined {
  const raw = d?.$date
  const ms = typeof raw === 'object' && raw ? Number(raw.$numberLong) : Number(raw)
  return Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString() : undefined
}

/** "MT_MOBILE_DEFENSE" → "Mobile Defense" when the table doesn't know it. */
function missionName(mt: string | undefined, nodeType: string | null | undefined): string | undefined {
  if (nodeType) return nodeType
  if (!mt) return undefined
  return TYPES[mt]?.value ?? mt.replace(/^MT_/, '').toLowerCase().replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
}

/** A node's display name, "Alator (Mars)", or the raw code when the table doesn't know it yet. */
export function nodeName(code: string | undefined): string | undefined {
  if (!code) return undefined
  return NODES[code]?.value ?? code
}

interface Raw { _id?: { $oid?: string }; Activation?: MongoDate; Expiry?: MongoDate }
interface RawStock { ItemType?: string; PrimePrice?: number; RegularPrice?: number }
interface RawTrader extends Raw { Node?: string; Manifest?: RawStock[] }
interface RawReward { items?: string[]; countedItems?: { ItemType: string; ItemCount: number }[]; credits?: number }
interface RawMissionInfo { location?: string; node?: string; missionType?: string; faction?: string; descText?: string; minEnemyLevel?: number; maxEnemyLevel?: number; missionReward?: RawReward }
interface RawAlert extends Raw { MissionInfo?: RawMissionInfo; Tag?: string }
interface RawSortie extends Raw { Boss?: string; Variants?: { missionType?: string; modifierType?: string; node?: string }[]; Missions?: RawMissionInfo[] }
interface RawInvasion extends Raw {
  Node?: string; LocTag?: string; Count: number; Goal: number; Completed?: boolean
  AttackerReward?: RawReward; DefenderReward?: RawReward
  AttackerMissionInfo?: { faction?: string }; DefenderMissionInfo?: { faction?: string }
}
interface RawJob { JobCurrentVersion?: { $oid?: string }; jobType?: string; rewards?: string; masteryReq?: number; minEnemyLevel?: number; maxEnemyLevel?: number; xpAmounts?: number[]; locationTag?: string; isVault?: boolean }
interface RawSyndicate extends Raw { Tag: string; Nodes?: string[]; Jobs?: RawJob[] }
interface RawAct extends Raw { Daily?: boolean; Challenge: string }
interface RawSeason extends Raw { Season?: number; Phase?: number; ActiveChallenges?: RawAct[] }
interface RawDeal extends Raw { StoreItem: string; Discount?: number; OriginalPrice?: number; SalePrice?: number; AmountTotal?: number; AmountSold?: number }
interface RawCircuit extends Raw { CategoryChoices?: { Category?: string; Choices?: string[] }[] }
interface RawCalendar extends Raw { Season?: string; YearIteration?: number; Days?: { day: number; events?: { type: string; challenge?: string; upgrade?: string; reward?: string; dialogueName?: string; dialogueConvo?: string }[] }[] }
interface RawConquest extends Raw { Type?: string; Variables?: string[]; Missions?: { faction?: string; missionType?: string; difficulties?: { type?: string; deviation?: string; risks?: string[] }[] }[] }
interface RawGoal extends Raw { Desc?: string; ToolTip?: string; Node?: string; Faction?: string; Goal?: number; Count?: number; HealthPct?: number; Jobs?: RawJob[] }
interface RawWorldState {
  Time?: number
  ActiveMissions?: RawMission[]; VoidStorms?: RawMission[]; VoidTraders?: RawTrader[]; PrimeVaultTraders?: RawTrader[]
  Alerts?: RawAlert[]; Goals?: RawGoal[]; Sorties?: RawSortie[]; LiteSorties?: RawSortie[]; Invasions?: RawInvasion[]
  SyndicateMissions?: RawSyndicate[]; SeasonInfo?: RawSeason; DailyDeals?: RawDeal[]; ProjectPct?: number[]
  EndlessXpSchedule?: RawCircuit[]; KnownCalendarSeasons?: RawCalendar[]; Conquests?: RawConquest[]
}

function parseFissures(data: RawWorldState): Fissure[] | null {
  if (!Array.isArray(data.ActiveMissions)) return null
  const make = (m: RawMission, storm: boolean): Fissure => {
    const node = m.Node ? NODES[m.Node] : undefined
    const tier = TIERS[(storm ? m.ActiveMissionTier : m.Modifier) ?? ''] ?? m.Modifier
    return {
      id: m._id?.$oid,
      node: nodeName(m.Node),
      missionType: missionName(m.MissionType, node?.type),
      enemy: node?.enemy ?? undefined,
      tier,
      tierNum: tier ? TIER_NUM[tier] : undefined,
      activation: toIso(m.Activation),
      expiry: toIso(m.Expiry),
      isHard: Boolean(m.Hard),
      isStorm: storm,
    }
  }
  return [...data.ActiveMissions.map((m) => make(m, false)), ...(data.VoidStorms ?? []).map((m) => make(m, true))]
}

/** Baro: the visit going on at `now`, or else the next one. The game sends his stock only while he is here. */
function parseTrader(data: RawWorldState, now: number): VoidTrader | null {
  const visits = (data.VoidTraders ?? [])
    .map((t): VoidTrader => ({
      id: t._id?.$oid,
      // The game's own data spells him "Baro'Ki Teel".
      character: "Baro Ki'Teer",
      location: nodeName(t.Node),
      activation: toIso(t.Activation),
      expiry: toIso(t.Expiry),
      inventory: (t.Manifest ?? []).flatMap((m) => (m.ItemType ? [{ uniqueName: m.ItemType, item: itemName(m.ItemType), ducats: m.PrimePrice, credits: m.RegularPrice }] : [])),
    }))
    .filter((t) => Date.parse(t.expiry ?? '') > now)
    .sort((a, b) => Date.parse(a.activation ?? '') - Date.parse(b.activation ?? ''))
  return visits[0] ?? null
}

/**
 * Which Baro to show: the game's, unless only the parsed API has a stock for the same visit. The API
 * can serve a snapshot from before he landed, with an empty stock, long after he did.
 */
export function pickTrader(game: VoidTrader | null | undefined, api: VoidTrader | undefined): VoidTrader | undefined {
  if (!game) return api
  const sameVisit = Date.parse(game.activation ?? '') === Date.parse(api?.activation ?? '')
  return !game.inventory?.length && sameVisit && api?.inventory?.length ? api : game
}

const lastPart = (path: string) => path.slice(path.lastIndexOf('/') + 1)
/** "TierATable" to "Tier A Table": a code nobody has named yet, made readable. */
const splitWords = (code: string) => code.replace(/(?<=[a-z0-9])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/g, ' ')
const entry = (key: string): NameOrPair | undefined => NAMES.text[key.toLowerCase()]

/** An item's name: the game's Public Export first, then WFCD's table, then the code in words. */
export function itemName(path: string): string {
  const own = path.replace('/Lotus/StoreItems/', '/Lotus/')
  const cut = own.lastIndexOf('/')
  const known = STORE[own.slice(0, cut)]?.[own.slice(cut + 1)]
  const other = entry(path) ?? entry(own)
  return known ?? (typeof other === 'object' ? other[0] : other) ?? splitWords(lastPart(own))
}

/** A text by its path or code, with its description when it has one. */
function textOf(key: string | undefined): { name: string; description?: string } | undefined {
  if (!key) return undefined
  const hit = entry(key)
  return typeof hit === 'object' ? { name: hit[0], description: hit[1] } : { name: hit ?? splitWords(lastPart(key)) }
}

const nameOf = (key: string | undefined) => textOf(key)?.name
const factionName = (code: string | undefined) => (code ? NAMES.factions[code] ?? code : undefined)

function timed(raw: Raw): { id?: string; activation?: string; expiry?: string } {
  return { id: raw._id?.$oid, activation: toIso(raw.Activation), expiry: toIso(raw.Expiry) }
}

/** The game writes "no reward" as an empty list. */
function parseReward(raw: RawReward | undefined): Reward | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const countedItems: CountedItem[] = [
    ...(raw.items ?? []).map((path) => ({ count: 1, type: itemName(path) })),
    ...(raw.countedItems ?? []).map((i) => ({ count: i.ItemCount, type: itemName(i.ItemType) })),
  ]
  return countedItems.length || raw.credits ? { countedItems, credits: raw.credits ?? 0 } : undefined
}

function parseMission(raw: RawMissionInfo): Mission {
  return {
    node: nodeName(raw.location ?? raw.node),
    type: missionName(raw.missionType, null),
    faction: factionName(raw.faction),
    description: nameOf(raw.descText),
    minEnemyLevel: raw.minEnemyLevel,
    maxEnemyLevel: raw.maxEnemyLevel,
    reward: parseReward(raw.missionReward),
  }
}

function parseSortie(raw: RawSortie | undefined): Sortie | undefined {
  if (!raw) return undefined
  const [boss, faction] = NAMES.bosses[raw.Boss ?? ''] ?? [raw.Boss, undefined]
  return {
    ...timed(raw),
    boss,
    faction,
    variants: (raw.Variants ?? []).map((v) => {
      const [modifier, modifierDescription] = NAMES.modifiers[v.modifierType ?? ''] ?? [v.modifierType, undefined]
      return { missionType: missionName(v.missionType, null), modifier, modifierDescription, node: nodeName(v.node) }
    }),
    missions: (raw.Missions ?? []).map((m): ArchonMission => ({ node: nodeName(m.node), type: missionName(m.missionType, null) })),
  }
}

function parseInvasion(raw: RawInvasion): Invasion {
  // Each side's mission lists who you fight there, which is the other side.
  const attacker = raw.DefenderMissionInfo?.faction
  const defender = raw.AttackerMissionInfo?.faction
  const vsInfestation = /infest/i.test(attacker ?? '')
  return {
    ...timed(raw),
    node: nodeName(raw.Node),
    desc: nameOf(raw.LocTag),
    attacker: { reward: parseReward(raw.AttackerReward), faction: factionName(attacker) },
    defender: { reward: parseReward(raw.DefenderReward), faction: factionName(defender) },
    vsInfestation,
    count: raw.Count,
    requiredRuns: raw.Goal,
    completion: (1 + raw.Count / raw.Goal) * (vsInfestation ? 100 : 50),
    completed: Boolean(raw.Completed),
  }
}

function parseJob(raw: RawJob, expiry: string | undefined): SyndicateJob {
  const narmer = /narmer/i.test(raw.jobType ?? '')
  return {
    id: raw.JobCurrentVersion?.$oid ?? `${lastPart(raw.jobType ?? '')}${Date.parse(expiry ?? '')}`,
    expiry,
    type: raw.isVault ? `Isolation Vault ${splitWords(raw.locationTag ?? '')}`.trim() : nameOf(raw.jobType),
    enemyLevels: [raw.minEnemyLevel, raw.maxEnemyLevel].filter((n): n is number => typeof n === 'number'),
    standingStages: raw.xpAmounts,
    rewardPool: NAMES.jobs[raw.rewards ?? ''] ?? [],
    minMR: raw.masteryReq ?? 0,
    isVault: raw.isVault,
    timeBound: narmer ? (/eidolon/i.test(raw.jobType ?? '') ? 'day' : 'night') : undefined,
  }
}

function parseSyndicates(raw: RawSyndicate[]): SyndicateMission[] {
  return raw
    .map((s): SyndicateMission => {
      const t = timed(s)
      const name = NAMES.syndicates[s.Tag] ?? s.Tag
      return { ...t, id: `${Date.parse(t.expiry ?? '')}${s.Tag}`, syndicate: name, syndicateKey: name, nodes: (s.Nodes ?? []).map((n) => nodeName(n) ?? n), jobs: (s.Jobs ?? []).map((j) => parseJob(j, t.expiry)) }
    })
    .sort((a, b) => a.id!.localeCompare(b.id!))
}

function parseNightwave(raw: RawSeason): Nightwave {
  const t = timed(raw)
  return {
    ...t,
    id: `nightwave${Date.parse(t.expiry ?? '')}`,
    season: raw.Season,
    phase: raw.Phase,
    activeChallenges: (raw.ActiveChallenges ?? []).map((c) => {
      const when = timed(c)
      const act = textOf(c.Challenge)
      const isDaily = Boolean(c.Daily)
      const isElite = /hard/i.test(c.Challenge)
      return {
        ...when,
        id: `${Date.parse(when.expiry ?? '')}${lastPart(c.Challenge).toLowerCase()}`,
        // An act without a name keeps its code: nightwaveText() finds its text by that.
        title: entry(c.Challenge) ? act?.name : lastPart(c.Challenge),
        desc: act?.description ?? '[PH]',
        isDaily,
        isElite,
        reputation: 1000 + (isDaily ? 0 : 3500) + (isElite ? 2500 : 0),
      }
    }),
  }
}

/** Varzia. Regal Aya and Aya prices go in `ducats`, where the cards look for them. */
function parseVarzia(raw: RawTrader): VaultTrader {
  return {
    ...timed(raw),
    character: 'Varzia',
    location: nodeName(raw.Node),
    inventory: (raw.Manifest ?? []).flatMap((m) => (m.ItemType ? [{ uniqueName: m.ItemType, item: itemName(m.ItemType), ducats: m.PrimePrice ?? m.RegularPrice }] : [])),
  }
}

function parseDeal(raw: RawDeal): DailyDeal {
  const t = timed(raw)
  return {
    ...t,
    id: `${lastPart(raw.StoreItem)}${Date.parse(t.expiry ?? '')}`,
    item: itemName(raw.StoreItem),
    uniqueName: raw.StoreItem,
    originalPrice: raw.OriginalPrice,
    salePrice: raw.SalePrice,
    total: raw.AmountTotal,
    sold: raw.AmountSold,
    discount: raw.Discount,
  }
}

const CALENDAR_TYPES: Record<string, string> = { CET_CHALLENGE: 'To Do', CET_UPGRADE: 'Override', CET_REWARD: 'Big Prize!', CET_PLOT: 'Birthday' }

function parseCalendar(raw: RawCalendar): CalendarSeason {
  const described = (key: string | undefined) => {
    const t = textOf(key)
    return t && { title: t.name, description: t.description }
  }
  const season = (raw.Season ?? '').replace(/^CST_/, '').toLowerCase()
  return {
    ...timed(raw),
    season: season.charAt(0).toUpperCase() + season.slice(1),
    yearIteration: raw.YearIteration,
    days: (raw.Days ?? []).map((d) => ({
      // Day 1 is 1 January 1999.
      date: new Date(Date.UTC(1999, 0, d.day)).toISOString(),
      events: (d.events ?? []).map((e) => ({
        type: CALENDAR_TYPES[e.type] ?? e.type,
        challenge: described(e.challenge),
        upgrade: described(e.upgrade),
        reward: e.reward && itemName(e.reward),
        uniqueName: e.reward,
        dialogueName: e.dialogueName,
        dialogueConvo: e.dialogueConvo,
      })),
    })),
  }
}

function parseArchimedea(raw: RawConquest): Archimedea {
  const keyed = (key: string): Keyed => ({ key, ...textOf(key) })
  return {
    ...timed(raw),
    id: `${raw.Type}${toIso(raw.Expiry)}`,
    type: raw.Type,
    typeKey: raw.Type,
    missions: (raw.Missions ?? []).map((m) => ({
      faction: factionName(m.faction),
      missionType: missionName(m.missionType, null),
      difficulties: (m.difficulties ?? []).map((d) => ({
        type: d.type === 'CD_HARD' ? 'Elite' : 'Normal',
        deviation: d.deviation ? keyed(d.deviation) : undefined,
        risks: (d.risks ?? []).map(keyed),
      })),
    })),
    personalModifiers: (raw.Variables ?? []).map(keyed),
  }
}

function parseEvent(raw: RawGoal): WorldEvent {
  const t = timed(raw)
  const number = (v: unknown) => (Number.isFinite(Number(v ?? NaN)) ? Math.trunc(Number(v)) : undefined)
  return {
    ...t,
    description: nameOf(raw.Desc),
    tooltip: nameOf(raw.ToolTip),
    node: nodeName(raw.Node),
    faction: factionName(raw.Faction),
    maximumScore: number(raw.Goal),
    currentScore: number(raw.Count),
    health: typeof raw.HealthPct === 'number' ? Number((raw.HealthPct * 100).toFixed(2)) : undefined,
    // Reward, InterimReward, BonusReward…: whatever steps this event has.
    rewards: Object.entries(raw).flatMap(([key, value]) => {
      const reward = /reward/i.test(key) && !Array.isArray(value) ? parseReward(value as RawReward) : undefined
      return reward?.countedItems?.length ? [reward] : []
    }),
    jobs: (raw.Jobs ?? []).map((j) => parseJob(j, t.expiry)),
  }
}

const WEEK_MS = 7 * 86_400_000

/** Teshin's weekly honor. The feeds don't carry it: it is a fixed eight-week loop from 16 November 2020. */
function steelPathAt(now: number): SteelPath {
  const { rotation, evergreen } = NAMES.steelPath
  const start = Date.UTC(2020, 10, 16)
  const week = Math.floor((now - start) / WEEK_MS)
  const from = start + week * WEEK_MS
  return {
    activation: new Date(from).toISOString(),
    // The last second of the week, as WFCD has it: "bought" marks are filed under this time.
    expiry: new Date(from + WEEK_MS - 1000).toISOString(),
    currentReward: rotation[week % rotation.length],
    rotation,
    evergreens: evergreen,
  }
}

/**
 * Which side holds the Zariman: 2.5 hours each, Corpus first from 14 June 2022, 05:00 UTC. The flips
 * have drifted from that start and really happen when the bounty boards change, so the board's end
 * is matched to the nearest flip.
 */
function zarimanFrom(boards: RawSyndicate[]): Cycle | undefined {
  const expiry = toIso(boards.find((s) => s.Tag === 'CetusSyndicate')?.Expiry)
  if (!expiry) return undefined
  const half = 9_000_000
  const end = Date.parse(expiry)
  const isCorpus = Math.round((end - 1_655_182_800_000) / half) % 2 === 1
  return { state: isCorpus ? 'corpus' : 'grineer', isCorpus, activation: new Date(end - half).toISOString(), expiry }
}

export interface GameState {
  data: WorldState
  /** Sections the game's feed lacks right now or that could not be read: the community API may fill them in. */
  missing: (keyof WorldState)[]
}

/** The game's world state as the app shows it, or null when `text` isn't one. */
export function parseGameState(text: string, now = Date.now()): GameState | null {
  let raw: RawWorldState
  try {
    raw = JSON.parse(text)
  } catch {
    return null
  }
  if (!raw || !Array.isArray(raw.ActiveMissions) || !raw.Time) return null
  const data: WorldState = { timestamp: new Date(raw.Time * 1000).toISOString() }
  const missing: (keyof WorldState)[] = []
  // One section in a new format must not take the others down with it.
  const read = <K extends keyof WorldState>(key: K, parse: () => WorldState[K]) => {
    try {
      const value = parse()
      if (value === undefined) missing.push(key)
      else data[key] = value
    } catch {
      missing.push(key)
    }
  }
  read('fissures', () => parseFissures(raw) ?? undefined)
  read('alerts', () => raw.Alerts?.map((a): Alert => ({ ...timed(a), mission: parseMission(a.MissionInfo ?? {}), tag: a.Tag })))
  read('events', () => raw.Goals?.map(parseEvent))
  read('invasions', () => raw.Invasions?.map(parseInvasion))
  read('sortie', () => parseSortie(raw.Sorties?.[0]))
  read('archonHunt', () => parseSortie(raw.LiteSorties?.[0]))
  read('syndicateMissions', () => raw.SyndicateMissions && parseSyndicates(raw.SyndicateMissions))
  read('zarimanCycle', () => zarimanFrom(raw.SyndicateMissions ?? []))
  read('nightwave', () => raw.SeasonInfo && parseNightwave(raw.SeasonInfo))
  read('dailyDeals', () => raw.DailyDeals?.map(parseDeal))
  read('vaultTrader', () => (raw.PrimeVaultTraders?.[0] ? parseVarzia(raw.PrimeVaultTraders[0]) : undefined))
  read('constructionProgress', () => raw.ProjectPct && { fomorianProgress: (raw.ProjectPct[0] ?? 0).toFixed(2), razorbackProgress: (raw.ProjectPct[1] ?? 0).toFixed(2) })
  read('duviriCycle', () => {
    const choices = raw.EndlessXpSchedule?.[0]?.CategoryChoices
    return choices && ({ choices: choices.map((c) => ({ category: c.Category === 'EXC_HARD' ? 'hard' : 'normal', categoryKey: c.Category, choices: c.Choices })) } as DuviriCycle)
  })
  read('calendar', () => (raw.KnownCalendarSeasons?.length ? raw.KnownCalendarSeasons.map(parseCalendar) : undefined))
  read('archimedeas', () => raw.Conquests?.map(parseArchimedea))
  read('steelPath', () => steelPathAt(now))
  read('voidTrader', () => {
    const trader = parseTrader(raw, now)
    if (trader) data.voidTrader = trader
    // Here, but without a stock: the community API may have it.
    return trader && (trader.inventory?.length || Date.parse(trader.activation ?? '') > now) ? trader : undefined
  })
  return { data, missing }
}

/** The game's state with the gaps filled from the community API's. */
export function fillGaps(game: GameState, api: WorldState | undefined): WorldState {
  if (!api) return game.data
  const out: WorldState = { ...game.data, arbitration: api.arbitration }
  const fill = <K extends keyof WorldState>(key: K) => {
    out[key] = game.data[key] ?? api[key]
  }
  game.missing.forEach(fill)
  out.voidTrader = pickTrader(game.data.voidTrader, api.voidTrader)
  return out
}

/** The community API leaves new nodes as codes ("TauNode104"). */
export function nameNodes(api: WorldState): WorldState {
  return { ...api, fissures: api.fissures?.map((f) => (/^\w+Node\d+$/.test(f.node ?? '') ? { ...f, node: nodeName(f.node) } : f)) }
}
