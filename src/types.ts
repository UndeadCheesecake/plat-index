// The parts of the world state that Plat Index shows, read from the game's own feed (deWorldstate.ts)
// or, as the backup, from api.warframestat.us. Field names follow WFCD's warframe-worldstate-parser. Every field is optional on purpose:
// sections come and go with game updates, and a missing one must hide a card, not crash the app.

export interface Timed {
  id?: string
  activation?: string
  expiry?: string
}

export interface CountedItem {
  count?: number
  type?: string
  key?: string
}

export interface Reward {
  items?: string[]
  countedItems?: CountedItem[]
  credits?: number
  asString?: string
}

export interface Cycle extends Timed {
  state?: string
  isDay?: boolean
  isWarm?: boolean
  isCorpus?: boolean
}

export interface DuviriChoice {
  category?: string
  categoryKey?: string
  choices?: string[]
}

export interface DuviriCycle extends Cycle {
  choices?: DuviriChoice[]
}

export interface Fissure extends Timed {
  node?: string
  missionType?: string
  enemy?: string
  tier?: string
  tierNum?: number | string
  isStorm?: boolean
  isHard?: boolean
}

export interface InvasionSide {
  reward?: Reward
  faction?: string
  factionKey?: string
}

export interface Invasion extends Timed {
  node?: string
  desc?: string
  attacker?: InvasionSide
  defender?: InvasionSide
  vsInfestation?: boolean
  completion?: number
  completed?: boolean
  count?: number
  requiredRuns?: number
}

export interface SyndicateJob extends Timed {
  type?: string
  enemyLevels?: number[]
  standingStages?: number[]
  rewardPool?: string[]
  minMR?: number
  isVault?: boolean
  timeBound?: string
}

export interface SyndicateMission extends Timed {
  syndicate?: string
  syndicateKey?: string
  nodes?: string[]
  jobs?: SyndicateJob[]
}

export interface NightwaveChallenge extends Timed {
  title?: string
  desc?: string
  reputation?: number
  isDaily?: boolean
  isElite?: boolean
}

export interface Nightwave extends Timed {
  season?: number
  phase?: number
  activeChallenges?: NightwaveChallenge[]
}

export interface SortieVariant {
  missionType?: string
  modifier?: string
  modifierDescription?: string
  node?: string
}

export interface ArchonMission {
  node?: string
  type?: string
}

export interface Sortie extends Timed {
  boss?: string
  faction?: string
  rewardPool?: string
  variants?: SortieVariant[]
  missions?: ArchonMission[]
}

export interface Mission {
  node?: string
  type?: string
  faction?: string
  description?: string
  minEnemyLevel?: number
  maxEnemyLevel?: number
  reward?: Reward
}

export interface Alert extends Timed {
  mission?: Mission
  /** DE's event tag, such as LotusGift. */
  tag?: string
}

export interface WorldEvent extends Timed {
  description?: string
  tooltip?: string
  node?: string
  faction?: string
  maximumScore?: number
  currentScore?: number
  health?: number | string
  rewards?: Reward[]
  jobs?: SyndicateJob[]
}

export interface VoidTraderItem {
  item?: string
  uniqueName?: string
  ducats?: number
  credits?: number
}

export interface VoidTrader extends Timed {
  character?: string
  location?: string
  inventory?: VoidTraderItem[]
}

export interface ExternalMission extends Timed {
  node?: string
  type?: string
  enemy?: string
}

export interface SteelPathReward {
  name?: string
  cost?: number
}

export interface SteelPath extends Timed {
  currentReward?: SteelPathReward
  /** Teshin's eight weekly honors in order; the current one is currentReward. */
  rotation?: SteelPathReward[]
  /** Honors that are always for sale. */
  evergreens?: SteelPathReward[]
}

/** Varzia's Prime Resurgence stock. */
export interface VaultTrader extends Timed {
  character?: string
  location?: string
  inventory?: VoidTraderItem[]
}

/** Darvo's daily deal. */
export interface DailyDeal extends Timed {
  item?: string
  uniqueName?: string
  originalPrice?: number
  salePrice?: number
  total?: number
  sold?: number
  discount?: number
}

export interface Keyed {
  key?: string
  name?: string
  description?: string
}

export interface ArchimedeaDifficulty {
  type?: string
  deviation?: Keyed
  risks?: (Keyed & { isHard?: boolean })[]
}

export interface ArchimedeaMission {
  faction?: string
  missionType?: string
  difficulties?: ArchimedeaDifficulty[]
}

export interface Archimedea extends Timed {
  type?: string
  typeKey?: string
  missions?: ArchimedeaMission[]
  personalModifiers?: Keyed[]
}

export interface CalendarDayEvent {
  /** "To Do", "Big Prize!", "Override" or "Birthday" (CET_* when untranslated). */
  type?: string
  challenge?: { title?: string; description?: string }
  upgrade?: { title?: string; description?: string }
  reward?: string
  uniqueName?: string
  dialogueName?: string
  dialogueConvo?: string
}

export interface CalendarDay {
  /** The in-game 1999 date, as an ISO string. */
  date?: string
  events?: CalendarDayEvent[]
}

export interface CalendarSeason extends Timed {
  season?: string
  yearIteration?: number
  days?: CalendarDay[]
}

export interface WorldState {
  timestamp?: string
  earthCycle?: Cycle
  cetusCycle?: Cycle
  vallisCycle?: Cycle
  cambionCycle?: Cycle
  zarimanCycle?: Cycle
  duviriCycle?: DuviriCycle
  fissures?: Fissure[]
  invasions?: Invasion[]
  syndicateMissions?: SyndicateMission[]
  nightwave?: Nightwave
  sortie?: Sortie
  archonHunt?: Sortie
  alerts?: Alert[]
  events?: WorldEvent[]
  voidTrader?: VoidTrader
  arbitration?: ExternalMission
  steelPath?: SteelPath
  vaultTrader?: VaultTrader
  dailyDeals?: DailyDeal[]
  archimedeas?: Archimedea[]
  constructionProgress?: { fomorianProgress?: string | number; razorbackProgress?: string | number }
  /** The parser gives one season; tolerate a list too. */
  calendar?: CalendarSeason | CalendarSeason[]
}

export interface WorldStateResponse {
  data: WorldState
  fetchedAt: number
  fromCache: boolean
  error: string | null
  /** Where `data` came from. The backup's own answer has none. */
  source?: 'game' | 'community'
}

/** The game's world state as downloaded, or the last good copy from disk. */
export interface GameDownload {
  text: string
  fetchedAt: number
  fromCache: boolean
  error: string | null
}
