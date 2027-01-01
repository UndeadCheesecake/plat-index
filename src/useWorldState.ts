import { invoke } from '@tauri-apps/api/core'
import { useCallback, useEffect, useRef, useState } from 'react'
import { fillGaps, nameNodes, parseGameState } from './deWorldstate'
import { isGamingMode, onGamingModeChange } from './system'
import type { GameDownload, WorldState, WorldStateResponse } from './types'

/** The feed changes every minute or two; a fissure lasts an hour. Every 2 minutes is plenty. */
const REFRESH_MS = 2 * 60_000
/** While the window is hidden or minimized. */
const HIDDEN_REFRESH_MS = 10 * 60_000
/** After failures the wait doubles up to this, so an unreachable server isn't asked every minute. */
const MAX_BACKOFF_MS = 15 * 60_000

/**
 * Calls `load` now and then again and again: every `visibleMs` while the window shows, every
 * `hiddenMs` while it is hidden, and with the wait doubling after each failure (up to 15 min).
 * `load` resolves true when it got an answer. Returns a stop function.
 */
export function politePoll(load: () => Promise<boolean>, visibleMs: number, hiddenMs = HIDDEN_REFRESH_MS): () => void {
  let timer = 0
  let failures = 0
  let stopped = false
  let last = 0
  const run = async () => {
    last = Date.now()
    const ok = await load().catch(() => false)
    failures = ok ? 0 : failures + 1
    schedule()
  }
  const wait = () => {
    const base = document.hidden ? hiddenMs : visibleMs
    return failures ? Math.min(MAX_BACKOFF_MS, Math.max(base, visibleMs * 2 ** failures)) : base
  }
  const schedule = () => {
    window.clearTimeout(timer)
    if (!stopped) timer = window.setTimeout(() => void run(), wait())
  }
  // Coming back to the window: catch up if the visible pace is due, without doubling up.
  const onShow = () => {
    if (!document.hidden && !failures && Date.now() - last >= visibleMs) void run()
  }
  document.addEventListener('visibilitychange', onShow)
  void run()
  return () => {
    stopped = true
    window.clearTimeout(timer)
    document.removeEventListener('visibilitychange', onShow)
  }
}

/** While the game's feed answers, the community API is asked at most this often, and only to fill a gap. */
const GAP_MS = 10 * 60_000
let gapFill: { at: number; data: WorldState | undefined } | null = null

const askCommunity = () => invoke<WorldStateResponse>('fetch_worldstate').then((r): WorldStateResponse => ({ ...r, data: nameNodes(r.data), source: 'community' }))

const stamp = (r: WorldStateResponse) => Date.parse(r.data.timestamp ?? '') || 0

/**
 * The world state from the game's own feed. The community API is the backup: it fills in sections
 * the game's feed lacks, and stands in when the feed can't be reached. Then the newest of its
 * answer and the last good copy of the game's is shown.
 */
export async function loadWorldState(wantArbitration: boolean, now = Date.now()): Promise<WorldStateResponse> {
  let gameError: unknown = null
  let game: WorldStateResponse | null = null
  try {
    const got = await invoke<GameDownload>('fetch_de_worldstate')
    const state = parseGameState(got.text, now)
    if (!state) throw new Error("the game's world state is not in a known format")
    game = { data: state.data, fetchedAt: got.fetchedAt, fromCache: got.fromCache, error: got.error, source: 'game' }
    if (!got.fromCache) {
      if (!state.missing.length && !wantArbitration) return game
      if (!gapFill || now - gapFill.at >= GAP_MS) {
        const api = await askCommunity().catch(() => null)
        gapFill = { at: now, data: api && !api.fromCache ? api.data : undefined }
      }
      return { ...game, data: fillGaps(state, gapFill.data) }
    }
  } catch (error) {
    gameError = error
  }
  const community = await askCommunity().catch((error: unknown) => {
    if (!game) throw new Error([gameError, error].filter(Boolean).map(String).join('; '))
    return null
  })
  if (!community) return game!
  return game && stamp(game) >= stamp(community) ? game : community
}

export interface WorldStateHook {
  response: WorldStateResponse | null
  /** Set when there is nothing to show at all: no download and no cached copy. */
  fatalError: string | null
  loading: boolean
  refresh: () => void
}

/** `wantArbitration`: the hourly schedule can't be had, so the community API's Arbitration is wanted. */
export function useWorldState(wantArbitration = false): WorldStateHook {
  const [response, setResponse] = useState<WorldStateResponse | null>(null)
  const [fatalError, setFatalError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const inFlight = useRef(false)
  const want = useRef(wantArbitration)
  want.current = wantArbitration

  /** True when a feed answered (a cached copy means it didn't). */
  const refresh = useCallback(async (): Promise<boolean> => {
    if (inFlight.current) return true
    inFlight.current = true
    setLoading(true)
    try {
      const next = await loadWorldState(want.current)
      setResponse(next)
      setFatalError(null)
      return !next.fromCache
    } catch (error) {
      setFatalError(String(error))
      return false
    } finally {
      inFlight.current = false
      setLoading(false)
    }
  }, [])

  useEffect(() => politePoll(refresh, REFRESH_MS), [refresh])

  return { response, fatalError, loading, refresh: () => void refresh() }
}

/** When the page last scrolled; the clock holds its tick while the user is scrolling. */
let lastScroll = 0
if (typeof window !== 'undefined') {
  window.addEventListener('scroll', () => (lastScroll = performance.now()), { capture: true, passive: true })
  window.addEventListener('wheel', () => (lastScroll = performance.now()), { capture: true, passive: true })
}

/**
 * The current time, ticking once a second, for countdowns. A tick redraws every timer on the page,
 * so it waits while a scroll is in progress and catches up right after; scrolling stays smooth.
 */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    let timer = 0
    const schedule = () => {
      window.clearTimeout(timer)
      // Hidden: tick every 30 s instead of every second, so cycle alarms (which ring within a
      // 3 minute window) still go off while the app is minimized.
      // Gaming Mode, window not in front: every 5 s, so the page redraws a fifth as often while a game runs.
      const toNextSecond = 1000 - (Date.now() % 1000) + 5
      const delay = document.hidden ? 30_000 : isGamingMode() && !document.hasFocus() ? 4000 + toNextSecond : toNextSecond
      timer = window.setTimeout(tick, delay)
    }
    const tick = () => {
      const since = performance.now() - lastScroll
      if (since < 300) {
        timer = window.setTimeout(tick, 300 - since + 20)
        return
      }
      setNow(Date.now())
      schedule()
    }
    // A hidden window (another workspace, minimized where the desktop reports it) draws nothing, so
    // the clock slows down there and catches up the moment the window shows again.
    const onVisibility = () => {
      if (!document.hidden) setNow(Date.now())
      schedule()
    }
    document.addEventListener('visibilitychange', onVisibility)
    // Back in front: catch up at once instead of waiting out a slow tick.
    const onFocus = () => {
      setNow(Date.now())
      schedule()
    }
    window.addEventListener('focus', onFocus)
    const offGaming = onGamingModeChange(schedule)
    schedule()
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('focus', onFocus)
      offGaming()
    }
  }, [])
  return now
}
