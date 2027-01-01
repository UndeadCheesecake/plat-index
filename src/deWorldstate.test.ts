import { describe, expect, it } from 'vitest'
import { fillGaps, itemName, nameNodes, nodeName, parseGameState, pickTrader } from './deWorldstate'

const ms = (n: number) => ({ $date: { $numberLong: String(n) } })

/** A game world state with these parts. */
const raw = (parts: object) => JSON.stringify({ Time: 1798210971, ActiveMissions: [], ...parts })
const parse = (parts: object, now?: number) => parseGameState(raw(parts), now)!

describe('parseGameState', () => {
  it('reads fissures, Steel Path and void storms from the game world state', () => {
    const list = parse({
      ActiveMissions: [
        { _id: { $oid: 'a' }, Node: 'SolNode1', MissionType: 'MT_CAPTURE', Modifier: 'VoidT2', Activation: ms(1000), Expiry: ms(2000) },
        { _id: { $oid: 'b' }, Node: 'SolNode1', MissionType: 'MT_CAPTURE', Modifier: 'VoidT6', Hard: true, Expiry: ms(3000) },
      ],
      VoidStorms: [{ _id: { $oid: 'c' }, Node: 'CrewBattleNode1', ActiveMissionTier: 'VoidT4', Expiry: ms(4000) }],
    }).data.fissures!
    expect(list).toHaveLength(3)
    expect(list[0]).toMatchObject({ id: 'a', node: 'Galatea (Neptune)', enemy: 'Corpus', missionType: 'Capture', tier: 'Meso', tierNum: 2, isHard: false, isStorm: false })
    expect(list[0].expiry).toBe(new Date(2000).toISOString())
    expect(list[1]).toMatchObject({ tier: 'Omnia', isHard: true })
    expect(list[2]).toMatchObject({ tier: 'Axi', isStorm: true })
  })

  it('returns null for text that is not a world state', () => {
    expect(parseGameState('<html>')).toBeNull()
    expect(parseGameState('{}')).toBeNull()
  })

  it('names new nodes and keeps unknown codes', () => {
    expect(nodeName('TauNode104')).toBe('Void Cascade (Fornax)')
    expect(nodeName('NoSuchNode9')).toBe('NoSuchNode9')
  })
})

describe('Baro from the game world state', () => {
  const start = Date.UTC(2026, 11, 25, 14)
  const end = Date.UTC(2026, 11, 27, 14)
  // As the game sent it on 25 December 2026, cut to a few of the 75 items.
  const visit = {
    _id: { $oid: '5d1e07a0a38e4a4fdd7cefca' }, Activation: ms(start), Expiry: ms(end), Character: "Baro'Ki Teel", Node: 'SaturnHUB',
    Manifest: [
      { ItemType: '/Lotus/StoreItems/Upgrades/Skins/Scarves/SolsticeBaroCape', PrimePrice: 425, RegularPrice: 200000 },
      { ItemType: '/Lotus/StoreItems/Types/Game/Projections/T4VoidProjectionPBronze', PrimePrice: 50, RegularPrice: 45000 },
    ],
  }
  const read = (traders: unknown[], now: number) => parse({ VoidTraders: traders }, now).data.voidTrader

  it('reads where he is, until when, and his stock by name', () => {
    expect(read([visit], start + 1)).toEqual({
      id: '5d1e07a0a38e4a4fdd7cefca', character: "Baro Ki'Teer", location: 'Kronia Relay (Saturn)',
      activation: '2026-12-25T14:00:00.000Z', expiry: '2026-12-27T14:00:00.000Z',
      inventory: [
        { uniqueName: visit.Manifest[0].ItemType, item: "Ki'Teer Solstice Syandana", ducats: 425, credits: 200000 },
        { uniqueName: visit.Manifest[1].ItemType, item: 'Axi A2 Relic', ducats: 50, credits: 45000 },
      ],
    })
  })

  it('takes the next visit when this one is over, and none when there is none', () => {
    const next = { Activation: ms(end + 1000), Expiry: ms(end + 2000), Node: 'ErisHUB' }
    expect(read([next, visit], start + 1)?.location).toBe('Kronia Relay (Saturn)')
    expect(read([next, visit], end + 1)).toMatchObject({ activation: new Date(end + 1000).toISOString(), inventory: [] })
    expect(read([visit], end + 1)).toBeUndefined()
    expect(parse({}).data.voidTrader).toBeUndefined()
  })

  it('names every kind of thing he sells, and splits a name it does not know', () => {
    expect(itemName('/Lotus/StoreItems/Types/StoreItems/SuitCustomizations/ColourPickerTwitchBItemA')).toBe('Eminence Color Palette')
    expect(itemName('/Lotus/StoreItems/Types/Items/ShipDecos/Plushies/Deimos/PlushySunMonsterCommon')).toBe('Fass Floof')
    expect(itemName('/Lotus/StoreItems/Types/Keys/MummyQuestKeyBlueprint')).toBe('Sands of Inaros Blueprint')
    expect(itemName('/Lotus/StoreItems/Types/BoosterPacks/BaroTreasureBox')).toBe('Void Surplus')
    expect(itemName('/Lotus/StoreItems/Weapons/New/PrismaNewGun')).toBe('Prisma New Gun')
  })

  it('beats an API snapshot from before he landed, and falls back to the API', () => {
    const game = read([visit], start + 1)!
    const api = { ...game, inventory: [] }
    expect(pickTrader(game, api)).toBe(game)
    expect(pickTrader(null, api)).toBe(api)
    expect(pickTrader({ ...game, inventory: [] }, game)).toBe(game)
    expect(pickTrader(game, undefined)).toBe(game)
  })
})

// Cut from what the game sent on 25 December 2026.
describe('the other sections', () => {
  const monday = Date.UTC(2026, 11, 21)
  const week = { Activation: ms(monday), Expiry: ms(monday + 7 * 86_400_000) }
  const now = Date.UTC(2026, 11, 25, 15)

  it('reads alerts with their rewards, level and mission', () => {
    const alert = parse({
      Alerts: [{ _id: { $oid: 'a1' }, ...week, Tag: 'LotusGift', MissionInfo: { location: 'SolNode30', missionType: 'MT_ARTIFACT', faction: 'FC_GRINEER', minEnemyLevel: 15, maxEnemyLevel: 20, descText: '/Lotus/Language/Alerts/LotusGiftDesc', missionReward: { credits: 10000, countedItems: [{ ItemType: '/Lotus/Types/Items/MiscItems/FormaUmbra', ItemCount: 1 }] } } }],
    }).data.alerts![0]
    expect(alert).toMatchObject({
      id: 'a1', tag: 'LotusGift',
      mission: { node: 'Olympus (Mars)', type: 'Disruption', faction: 'Grineer', description: 'Gift From The Lotus', minEnemyLevel: 15, maxEnemyLevel: 20, reward: { credits: 10000, countedItems: [{ count: 1, type: 'Umbra Forma' }] } },
    })
  })

  it('reads invasions: sides the right way round, completion, and no reward as none', () => {
    const [a, b] = parse({
      Invasions: [
        { _id: { $oid: 'i1' }, Activation: ms(now), Node: 'SolNode131', Count: 21000, Goal: 42000, LocTag: '/Lotus/Language/Menu/CorpusInvasionGeneric', Completed: false, AttackerReward: { countedItems: [{ ItemType: '/Lotus/Types/Items/Research/ChemComponent', ItemCount: 3 }] }, AttackerMissionInfo: { faction: 'FC_GRINEER' }, DefenderReward: [], DefenderMissionInfo: { faction: 'FC_CORPUS' } },
        { _id: { $oid: 'i2' }, Activation: ms(now), Node: 'SolNode53', Count: -7500, Goal: 30000, Completed: true, AttackerReward: [], AttackerMissionInfo: { faction: 'FC_CORPUS' }, DefenderReward: [], DefenderMissionInfo: { faction: 'FC_INFESTATION' } },
      ],
    }).data.invasions!
    expect(a).toMatchObject({ id: 'i1', node: 'Pallas (Ceres)', desc: 'Corpus Siege', completion: 75, vsInfestation: false, completed: false, attacker: { faction: 'Corpus', reward: { countedItems: [{ count: 3, type: 'Detonite Injector' }] } }, defender: { faction: 'Grineer' } })
    expect(a.defender!.reward).toBeUndefined()
    expect(b).toMatchObject({ completion: 75, vsInfestation: true, completed: true, attacker: { faction: 'Infested' } })
  })

  it('reads Sortie and Archon Hunt', () => {
    const { sortie, archonHunt } = parse({
      Sorties: [{ _id: { $oid: 's' }, ...week, Boss: 'SORTIE_BOSS_NEF', Variants: [{ missionType: 'MT_RESCUE', modifierType: 'SORTIE_MODIFIER_SNIPER_ONLY', node: 'SolNode49' }] }],
      LiteSorties: [{ _id: { $oid: 'l' }, ...week, Boss: 'SORTIE_BOSS_AMAR', Missions: [{ missionType: 'MT_DEFENSE', node: 'SolNode11' }] }],
    }).data
    expect(sortie).toMatchObject({ id: 's', boss: 'Nef Anyo', faction: 'Corpus', variants: [{ missionType: 'Rescue', modifier: 'Weapon Restriction: Sniper Only', node: 'Larissa (Neptune)' }] })
    expect(archonHunt).toMatchObject({ id: 'l', boss: 'Archon Amar', missions: [{ node: 'Tharsis (Mars)', type: 'Defense' }] })
  })

  it('reads bounty boards with their reward lists, vaults and Narmer hours', () => {
    const expiry = Date.UTC(2026, 11, 25, 17, 30, 56)
    const { syndicateMissions, zarimanCycle } = parse({
      SyndicateMissions: [
        { Tag: 'EntratiSyndicate', Expiry: ms(expiry), Nodes: [], Jobs: [{ rewards: '/Lotus/Types/Game/MissionDecks/DeimosMissionRewards/VaultBountyTierATableARewards', isVault: true, locationTag: 'ChamberB', minEnemyLevel: 30, maxEnemyLevel: 40 }] },
        { Tag: 'CetusSyndicate', Expiry: ms(expiry), Nodes: [], Jobs: [
          { jobType: '/Lotus/Types/Gameplay/Eidolon/Jobs/AttritionBountySab', rewards: '/Lotus/Types/Game/MissionDecks/EidolonJobMissionRewards/TierATableBRewards', masteryReq: 0, minEnemyLevel: 5, maxEnemyLevel: 15, xpAmounts: [380, 380, 380] },
          { jobType: '/Lotus/Types/Gameplay/Eidolon/Jobs/Narmer/AssassinateBountyAss', rewards: '/Lotus/Types/Game/MissionDecks/EidolonJobMissionRewards/NarmerTableBRewards', minEnemyLevel: 50, maxEnemyLevel: 70 },
        ] },
        { Tag: 'NewLokaSyndicate', Expiry: ms(expiry), Nodes: ['SolNode75'] },
      ],
    }).data
    expect(syndicateMissions!.map((m) => m.syndicate)).toEqual(['Ostrons', 'Entrati', 'New Loka'])
    const [ostron, narmer] = syndicateMissions![0].jobs!
    expect(ostron).toMatchObject({ enemyLevels: [5, 15], standingStages: [380, 380, 380], minMR: 0 })
    expect(ostron.rewardPool).toEqual(expect.arrayContaining(['Pressure Point', '100x Cryotic', '1,500 Credits', '50 Endo']))
    expect(narmer.timeBound).toBe('day')
    expect(syndicateMissions![1].jobs![0]).toMatchObject({ type: 'Isolation Vault Chamber B', isVault: true })
    expect(syndicateMissions![2].nodes).toEqual([nodeName('SolNode75')])
    // The flip is due at 17:30:00 by the 2022 start; the board that really ended it came 56 s later.
    expect(zarimanCycle).toMatchObject({ state: 'corpus', isCorpus: true, expiry: new Date(expiry).toISOString() })
  })

  it('reads Nightwave under the ids the community API uses, so ticks carry over', () => {
    const nw = parse({
      SeasonInfo: { ...week, Season: 18, Phase: 0, ActiveChallenges: [
        { ...week, Daily: true, Challenge: '/Lotus/Types/Challenges/Seasons/Daily/SeasonDailyKillEnemiesWithMelee' },
        { ...week, Challenge: '/Lotus/Types/Challenges/Seasons/WeeklyHard/SeasonWeeklyHardNobodyNamedThis' },
      ] },
    }).data.nightwave!
    expect(nw.season).toBe(18)
    expect(nw.activeChallenges![0]).toMatchObject({ id: `${monday + 7 * 86_400_000}seasondailykillenemieswithmelee`, title: 'Sword Dance', desc: 'Kill 150 Enemies with a Melee Weapon', isDaily: true, reputation: 1000 })
    expect(nw.activeChallenges![1]).toMatchObject({ title: 'SeasonWeeklyHardNobodyNamedThis', isElite: true, reputation: 7000 })
  })

  it("reads Darvo, Varzia, the Circuit, construction and Teshin's week", () => {
    const { data } = parse({
      DailyDeals: [{ ...week, StoreItem: '/Lotus/StoreItems/Weapons/Corpus/Pistols/CorpusMinigun/CorpusMinigun', Discount: 30, OriginalPrice: 175, SalePrice: 122, AmountTotal: 100, AmountSold: 5 }],
      PrimeVaultTraders: [{ ...week, Node: 'TradeHUB1', Manifest: [
        { ItemType: '/Lotus/StoreItems/Powersuits/Wraith/SevagothPrime', PrimePrice: 3 },
        { ItemType: '/Lotus/StoreItems/Types/Game/Projections/T1VoidProjectionSevagothHydroidVaultABronze', RegularPrice: 1 },
      ] }],
      EndlessXpSchedule: [{ CategoryChoices: [{ Category: 'EXC_NORMAL', Choices: ['Saryn'] }, { Category: 'EXC_HARD', Choices: ['Dera'] }] }],
      ProjectPct: [72.91124, 25.89312, 0],
    }, now)
    expect(data.dailyDeals![0]).toMatchObject({ item: 'Cestra', salePrice: 122, originalPrice: 175, total: 100, sold: 5 })
    expect(data.vaultTrader!.inventory).toMatchObject([{ item: 'Sevagoth Prime', ducats: 3 }, { item: expect.stringMatching(/^Lith \S+ Relic$/), ducats: 1 }])
    expect(data.duviriCycle!.choices).toMatchObject([{ category: 'normal', choices: ['Saryn'] }, { category: 'hard', choices: ['Dera'] }])
    expect(data.constructionProgress).toEqual({ fomorianProgress: '72.91', razorbackProgress: '25.89' })
    expect(data.steelPath).toMatchObject({ currentReward: { name: 'Rifle Riven Mod' }, activation: '2026-12-21T00:00:00.000Z', expiry: '2026-12-27T23:59:59.000Z' })
  })

  it('reads the 1999 calendar and Archimedea', () => {
    const { calendar, archimedeas } = parse({
      KnownCalendarSeasons: [{ ...week, Season: 'CST_SPRING', YearIteration: 2, Days: [{ day: 94, events: [{ type: 'CET_CHALLENGE', challenge: '/Lotus/Types/Challenges/Calendar1999/CalendarKillScaldraEnemiesWithMeleeEasy' }] }, { day: 113, events: [{ type: 'CET_REWARD', reward: '/Lotus/StoreItems/Types/Recipes/Components/FormaBlueprint' }] }] }],
      Conquests: [{ ...week, Type: 'CT_LAB', Variables: ['ContactDamage'], Missions: [{ faction: 'FC_MITW', missionType: 'MT_DEFENSE', difficulties: [{ type: 'CD_NORMAL', deviation: 'HostileSecurity', risks: ['AntiMaterialWeapons'] }, { type: 'CD_HARD', deviation: 'HostileSecurity', risks: ['AntiMaterialWeapons', 'EMPBlackHole'] }] }] }],
    }).data
    expect(calendar).toMatchObject([{ season: 'Spring', yearIteration: 2, days: [
      { date: '1999-04-04T00:00:00.000Z', events: [{ type: 'To Do', challenge: { title: 'Make it personal' } }] },
      { date: '1999-04-23T00:00:00.000Z', events: [{ type: 'Big Prize!', reward: 'Forma Blueprint' }] },
    ] }])
    expect(archimedeas).toMatchObject([{ type: 'CT_LAB', personalModifiers: [{ name: 'Secondary Wounds' }], missions: [{ missionType: 'Defense', difficulties: [{ type: 'Normal', risks: [{ name: 'Commanding Culverins' }] }, { type: 'Elite', risks: [{}, { name: 'Alluring Arcocanids' }] }] }] }])
  })

  it('reads an event with its score, health and every reward', () => {
    const event = parse({
      Goals: [{ _id: { $oid: 'g' }, ...week, Node: 'SolNode30', Desc: '/Lotus/Language/JadeShadows/JadeShadowsEventName', Goal: 100, Count: 40, HealthPct: 0.123456, Reward: { items: ['/Lotus/StoreItems/Types/Recipes/Components/FormaBlueprint'] }, InterimRewards: [{ credits: 5 }], BonusReward: { credits: 1000 } }],
    }).data.events![0]
    expect(event).toMatchObject({ id: 'g', node: 'Olympus (Mars)', description: 'Operation: Belly of the Beast', maximumScore: 100, currentScore: 40, health: 12.35 })
    expect(event.rewards).toEqual([{ countedItems: [{ count: 1, type: 'Forma Blueprint' }], credits: 0 }])
  })

  it('lists what it could not read, and the community API fills only that', () => {
    const state = parse({ Alerts: [], Invasions: [{}, null], ProjectPct: [1, 2, 0] })
    expect(state.missing).toEqual(expect.arrayContaining(['invasions', 'nightwave', 'sortie']))
    expect(state.missing).not.toContain('alerts')
    const full = fillGaps(state, { alerts: [{ id: 'old' }], invasions: [{ id: 'api' }], constructionProgress: { fomorianProgress: '9' }, arbitration: { node: 'Hydron (Sedna)' } })
    expect(full.alerts).toEqual([])
    expect(full.invasions).toEqual([{ id: 'api' }])
    expect(full.constructionProgress?.fomorianProgress).toBe('1.00')
    expect(full.arbitration?.node).toBe('Hydron (Sedna)')
  })

  it("names the community API's unnamed nodes", () => {
    expect(nameNodes({ fissures: [{ node: 'TauNode104' }] }).fissures![0].node).toBe('Void Cascade (Fornax)')
  })
})
