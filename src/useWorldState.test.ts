import { beforeEach, describe, expect, it, vi } from 'vitest'

const invoke = vi.hoisted(() => vi.fn())
vi.mock('@tauri-apps/api/core', () => ({ invoke }))

const T = 1_798_210_971
/** Every section the app reads, so nothing is missing. */
const full = (time: number, extra: object = {}) => JSON.stringify({
  Time: time, ActiveMissions: [], Alerts: [], Goals: [], Invasions: [], DailyDeals: [], Conquests: [], ProjectPct: [1, 2, 0],
  Sorties: [{}], LiteSorties: [{}], SeasonInfo: {}, PrimeVaultTraders: [{}], KnownCalendarSeasons: [{}], EndlessXpSchedule: [{ CategoryChoices: [] }],
  SyndicateMissions: [{ Tag: 'CetusSyndicate', Expiry: { $date: { $numberLong: String((T + 3600) * 1000) } } }],
  VoidTraders: [{ Activation: { $date: { $numberLong: String((T + 86400) * 1000) } }, Expiry: { $date: { $numberLong: String((T + 90000) * 1000) } } }],
  ...extra,
})
const game = (time: number, fromCache = false, extra = {}) => ({ text: full(time, extra), fetchedAt: time * 1000, fromCache, error: fromCache ? 'down' : null })
const api = (time: number, fromCache = false, data = {}) => ({ data: { timestamp: new Date(time * 1000).toISOString(), ...data }, fetchedAt: time * 1000, fromCache, error: null })

function answers(map: Record<string, unknown>) {
  invoke.mockImplementation((cmd: string) => (map[cmd] ? Promise.resolve(map[cmd]) : Promise.reject(`${cmd} failed`)))
}
const asked = () => invoke.mock.calls.map((c) => c[0])

describe('loadWorldState', () => {
  let load: typeof import('./useWorldState').loadWorldState
  beforeEach(async () => {
    invoke.mockReset()
    vi.resetModules()
    load = (await import('./useWorldState')).loadWorldState
  })

  it("uses the game's feed alone when it has everything", async () => {
    answers({ fetch_de_worldstate: game(T), fetch_worldstate: api(T) })
    expect(await load(false, T * 1000)).toMatchObject({ source: 'game', fromCache: false })
    expect(asked()).toEqual(['fetch_de_worldstate'])
  })

  it('fills a gap from the community feed, asking it at most every 10 minutes', async () => {
    answers({ fetch_de_worldstate: game(T, false, { Invasions: undefined }), fetch_worldstate: api(T, false, { invasions: [{ id: 'x' }] }) })
    for (const min of [0, 2, 8]) expect((await load(false, T * 1000 + min * 60_000)).data.invasions).toEqual([{ id: 'x' }])
    expect(asked().filter((c) => c === 'fetch_worldstate')).toHaveLength(1)
    await load(false, T * 1000 + 11 * 60_000)
    expect(asked().filter((c) => c === 'fetch_worldstate')).toHaveLength(2)
  })

  it("switches to the community feed when the game's can't be reached", async () => {
    answers({ fetch_worldstate: api(T) })
    expect(await load(false)).toMatchObject({ source: 'community', fromCache: false })
    answers({ fetch_de_worldstate: { text: '<html>', fetchedAt: 1, fromCache: false, error: null }, fetch_worldstate: api(T) })
    expect(await load(false)).toMatchObject({ source: 'community' })
  })

  it('shows the newer copy when the game feed is down and the community one lags', async () => {
    answers({ fetch_de_worldstate: game(T, true), fetch_worldstate: api(T - 3600) })
    expect(await load(false)).toMatchObject({ source: 'game', fromCache: true })
    answers({ fetch_de_worldstate: game(T, true), fetch_worldstate: api(T + 600) })
    expect(await load(false)).toMatchObject({ source: 'community' })
  })

  it('shows the saved copy with both down, and fails only without one', async () => {
    answers({ fetch_de_worldstate: game(T, true) })
    expect(await load(false)).toMatchObject({ source: 'game', fromCache: true })
    answers({})
    await expect(load(false)).rejects.toThrow('fetch_worldstate failed')
  })
})
