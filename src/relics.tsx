import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { ItemImage } from './images'
import { openExternal } from './links'
import { marketPage, nameKey, pricesNow, primePrices, thumbUrl, useMarketIndex, type MarketIndex, type PrimePrice } from './market'
import { notify } from './notify'
import type { DashCtx } from './panels'
import { addRound, missionItems, missionNotice, overlayPayload, pickRewards, roundReward, scanSummary, setPick, tint, type LivePrice, type Mission, type PricedReward, type RelicScan, type RelicStatus } from './relicPicks'
import { SellDialog } from './sellDialog'
import { openSell, sellOrdersByItem, useAccount, useSelling } from './selling'
import type { Settings } from './store'
import { Empty, Section } from './ui'
import { WikiButton, WikiLink, WikiText } from './wiki'

// The Relics tab: when the relic reward screen opens, the backend reads the reward names off it
// (src-tauri/src/relics.rs). This side prices them, says which to pick, and sends a notification.

interface PricedScan extends RelicScan {
  priced: PricedReward[]
  /** Still waiting for live prices. */
  pricing: boolean
}

// ---------------------------------------------------------------- a small store shared by the tab and the watcher

let scans: PricedScan[] = []
let status: RelicStatus | null = null
/** This mission's relics (from EE.log) and how many of their rewards have a live price ready. */
let pool: { relics: string[]; tradable: number; priced: number } | null = null
let statusError: string | null = null
/** This mission's reward screens and picks, kept over a restart of the app. */
const MISSION_KEY = 'relicMission'
let mission: Mission | null = (() => {
  try {
    const raw = localStorage.getItem(MISSION_KEY)
    return raw ? (JSON.parse(raw) as Mission) : null
  } catch {
    return null
  }
})()
function setMission(m: Mission | null) {
  mission = m
  try {
    if (m) localStorage.setItem(MISSION_KEY, JSON.stringify(m))
    else localStorage.removeItem(MISSION_KEY)
  } catch {
    // A full or blocked storage only costs the summary after a restart.
  }
  emit()
}
const listeners = new Set<() => void>()
let version = 0
const emit = () => {
  version++
  listeners.forEach((l) => l())
}
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}
function useStore() {
  useSyncExternalStore(subscribe, () => version)
  return { scans, status, statusError, pool, mission }
}

interface RelicPool {
  relics: string[]
  items: { name: string; slug: string | null; ducats: number | null }[]
}

let poolRun = 0

/**
 * Fetches live prices for everything this mission's relics can give while the mission is still
 * running, so the reward screen finds them already fetched. Prices stay fresh for an hour; the
 * backend still keeps to warframe.market's rate limit (24 items take about 10 seconds).
 */
async function prefetchPool(p: RelicPool, index: MarketIndex | null) {
  const run = ++poolRun
  const items = p.items.map((i) => (i.slug ? index?.bySlug.get(i.slug) : undefined)).filter((x) => x !== undefined)
  pool = { relics: p.relics, tradable: items.length, priced: 0 }
  emit()
  const done = new Set<string>()
  // The backend fetches up to 12 a call; a few calls cover a squad's four relics.
  for (let tries = 0; tries < 4 && done.size < items.length && run === poolRun; tries++) {
    try {
      const got = await pricesNow(items.filter((i) => !done.has(i.slug)))
      for (const slug of got.keys()) done.add(slug)
    } catch {
      break
    }
    if (run === poolRun && pool) {
      pool = { ...pool, priced: done.size }
      emit()
    }
  }
}

async function priceScan(scan: RelicScan, index: MarketIndex | null): Promise<PricedScan> {
  const prime = await primePrices().catch(() => new Map<string, PrimePrice>())
  const daily = (name: string) => prime.get(nameKey(name))?.plat ?? null
  const first: PricedScan = { ...scan, priced: pickRewards(scan.rewards, () => null, daily), pricing: true }
  replace(first)
  showOverlay(first)
  const items = scan.rewards.map((r) => (r.slug ? index?.bySlug.get(r.slug) : undefined)).filter((x) => x !== undefined)
  let live = new Map<string, LivePrice>()
  try {
    const got = await pricesNow(items)
    live = new Map([...got].map(([slug, p]) => [slug, { cheapest: p.sell, median: p.sellMedian, sellers: p.sellers }]))
  } catch {
    // The daily averages stand.
  }
  const done: PricedScan = { ...scan, priced: pickRewards(scan.rewards, (slug) => live.get(slug) ?? null, daily), pricing: false }
  replace(done)
  showOverlay(done)
  return done
}

/** Puts the price strip under the cards in the game, for a screen read live (not a Steam screenshot). */
function showOverlay(scan: PricedScan) {
  if (!overlayOn || status?.overlayNote || scan.source === 'Steam screenshot') return
  const payload = overlayPayload(scan.strip, scan.priced)
  if (payload && scan.strip) invoke('relic_overlay_show', { strip: scan.strip, payload }).catch(() => {})
}

function replace(scan: PricedScan) {
  const old = scans.find((s) => s.at === scan.at)
  // A pick seen while the scan was being priced stays.
  const merged = old && old.picked != null && scan.picked == null ? { ...scan, picked: old.picked } : scan
  scans = [merged, ...scans.filter((s) => s.at !== scan.at)].slice(0, 6)
  // Every screen with a reward on it is a round of the mission (Scan now included: the player
  // pressed it on a reward screen).
  if (scan.rewards.some((r) => r.name)) setMission(addRound(mission, merged, merged.priced))
  emit()
}

/** The player says which card they took on a round (or the screen showed it). */
function pickOn(at: number, slot: number, by: 'screen' | 'you') {
  const mine = mission?.rounds.find((r) => r.at === at)?.pickedBy === 'you'
  if (by === 'you' || !mine) scans = scans.map((s) => (s.at === at ? { ...s, picked: slot } : s))
  if (mission) setMission(setPick(mission, at, slot, by))
  else emit()
}

/** Ends the mission: the summary stays until the next reward screen starts a new one. */
function endMission(at = Date.now()) {
  if (mission && mission.endedAt === null) setMission({ ...mission, endedAt: at })
}

let indexForScans: MarketIndex | null = null
let notifyOn = true
let overlayOn = true

/**
 * Keeps the backend watching for reward screens while the setting is on, prices every screen it
 * reads, and sends a notification with the pick. Lives in App, so it works on every tab.
 */
export function useRelicWatcher(settings: Settings) {
  const { index } = useMarketIndex()
  indexForScans = index
  notifyOn = settings.relicNotify ?? true
  overlayOn = settings.relicOverlay ?? true
  const enabled = settings.relicWatch ?? true
  const eeLog = settings.eeLogPath ?? ''
  useEffect(() => {
    let alive = true
    invoke<RelicStatus>('relic_watch', { enabled, eeLog: eeLog || null })
      .then((s) => {
        if (!alive) return
        status = s
        statusError = null
        emit()
      })
      .catch((e) => {
        if (!alive) return
        statusError = String(e)
        emit()
      })
    return () => {
      alive = false
    }
  }, [enabled, eeLog])
  useEffect(() => {
    const offPick = listen<{ at: number; slot: number }>('relic-pick', (event) => pickOn(event.payload.at, event.payload.slot, 'screen'))
    const offEnd = listen<number>('relic-mission-end', (event) => {
      const was = mission
      endMission(event.payload)
      const notice = was && was.endedAt === null ? missionNotice(was) : null
      if (notice && notifyOn) void notify(notice.title, notice.body)
    })
    return () => {
      void offPick.then((f) => f())
      void offEnd.then((f) => f())
    }
  }, [])
  useEffect(() => {
    const off = listen<RelicPool>('relic-pool', (event) => void prefetchPool(event.payload, indexForScans))
    return () => {
      void off.then((f) => f())
    }
  }, [])
  useEffect(() => {
    const off = listen<RelicScan>('relic-scan', async (event) => {
      const scan = event.payload
      if (status) status = { ...status, last: scan }
      const priced = await priceScan(scan, indexForScans)
      const summary = scanSummary(priced.priced)
      // "Scan now" is pressed in this window, where the answer is on screen already.
      if (summary && notifyOn && scan.source !== 'Scan now') void notify(summary.title, summary.body)
    })
    return () => {
      void off.then((f) => f())
    }
  }, [])
}

// ---------------------------------------------------------------- the tab

/** The overlay needs the app on XWayland: keep the rendering mode, turn XWayland on, restart. */
async function switchToXwayland() {
  try {
    const r = await invoke<{ mode: string }>('get_render_settings')
    await invoke('set_render_settings', { mode: r.mode, xwayland: true })
    await invoke('restart_app')
  } catch (e) {
    statusError = String(e)
    emit()
  }
}

function when(at: number, now: number): string {
  const s = Math.round((now - at) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  return new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

function RewardCard({ r, index, picked }: { r: PricedReward; index: MarketIndex | null; picked: boolean }) {
  const item = r.slug ? index?.bySlug.get(r.slug) : undefined
  if (!r.name) {
    return (
      <div className="relic-card unread">
        <span className="muted small">Couldn't match</span>
        <span className="relic-raw">“{r.text}”</span>
      </div>
    )
  }
  const body = (
    <>
      <ItemImage name={r.name} src={thumbUrl(item)} size={48} />
      <span className="relic-name">{r.name}</span>
      <span className="relic-price">
        {r.plat !== null ? <span className="plat">{r.plat} p</span> : <span className="muted">{r.slug ? 'no price yet' : 'not tradable'}</span>}
        {r.live === null && r.daily !== null ? <span className="muted small" title="Daily average from WFCD; live price not fetched yet"> · daily avg</span> : null}
        {r.live !== null ? <span className="muted small"> · cheapest online{r.median !== null && r.median !== r.live ? ` · median ${r.median} p` : ''}</span> : null}
      </span>
      <span className="ducats small">{r.ducats ? `${r.ducats} ducats` : ' '}</span>
      <span className="relic-badges">
        {r.bestPlat ? <span className="relic-badge badge-plat">Most plat</span> : null}
        {r.bestDucats ? <span className="relic-badge badge-ducats">Most ducats</span> : null}
        {picked ? <span className="relic-badge badge-picked">Picked</span> : null}
      </span>
    </>
  )
  const cls = `relic-card ${tint(r)}`
  return (
    <div className="relic-slot">
      {r.slug ? (
        <button type="button" className={cls} title={`Open ${r.name} on warframe.market`} onClick={() => openExternal(marketPage(r.slug!))}>
          {body}
        </button>
      ) : (
        <div className={cls}>{body}</div>
      )}
      <WikiButton name={r.name} />
    </div>
  )
}

function ScanView({ scan, index, now, latest }: { scan: PricedScan; index: MarketIndex | null; now: number; latest: boolean }) {
  return (
    <div className={`relic-scan${latest ? ' latest' : ''}`}>
      <p className="muted small relic-scan-head">
        {when(scan.at, now)} · {scan.source}
        {scan.method && scan.method !== scan.source ? ` (${scan.method})` : ''}
        {scan.relicsOpened ? ` · endless round ${scan.relicsOpened}` : ''}
        {scan.pricing ? ' · getting live prices…' : ''}
      </p>
      {scan.error ? (
        <p className="status-warn small">{scan.error}</p>
      ) : scan.priced.length === 0 ? (
        <Empty>No reward names were found on that picture.</Empty>
      ) : (
        <div className="relic-cards">
          {scan.priced.map((r, i) => (
            <RewardCard key={i} r={r} index={index} picked={r.slot !== null && r.slot === scan.picked} />
          ))}
        </div>
      )}
    </div>
  )
}

/** What the mission gave, with a Sell button for each tradable item, and every round's cards. */
function MissionSummary({ m, index, now }: { m: Mission; index: MarketIndex | null; now: number }) {
  useAccount()
  const selling = useSelling()
  const listed = sellOrdersByItem(selling.orders)
  const { items, plat, ducats } = missionItems(m)
  const count = items.reduce((t, i) => t + i.count, 0)
  const ended = m.endedAt !== null
  return (
    <div className="relic-mission">
      <div className="relic-mission-head">
        <h3>{ended ? 'Mission summary' : 'This mission so far'}</h3>
        <span className="muted small">
          {ended ? `ended ${when(m.endedAt!, now)}` : `started ${when(m.startedAt, now)}`} · {count} reward{count === 1 ? '' : 's'} · <span className="plat">{plat} p</span>
          {ducats ? ` · ${ducats} ducats` : ''}
        </span>
        {ended ? (
          <button type="button" className="refresh" onClick={() => setMission(null)}>
            Clear
          </button>
        ) : (
          <button
            type="button"
            className="refresh"
            title="The app ends the mission when Warframe's log says so; press this if it didn't"
            onClick={() => {
              invoke('relic_mission_reset').catch(() => {})
              endMission()
            }}
          >
            End mission
          </button>
        )}
      </div>
      {items.length === 0 ? (
        <Empty>No reward read yet.</Empty>
      ) : (
        <ul className="relic-got">
          {items.map((it) => {
            const item = it.slug ? index?.bySlug.get(it.slug) : undefined
            const mine = item?.id ? listed.get(item.id)?.[0] : undefined
            return (
              <li key={it.name}>
                <ItemImage name={it.name} src={thumbUrl(item)} size={36} />
                <span className="relic-got-name">
                  {it.count > 1 ? <span className="relic-got-count">{it.count}× </span> : null}
                  <WikiLink name={it.name} />
                  {it.guessed ? (
                    <span className="muted small" title="The pick wasn't seen on the screen, so the card worth the most plat is assumed. Click the card you took under Rounds.">
                      {' '}
                      (guessed)
                    </span>
                  ) : null}
                </span>
                <span className="relic-got-price small">
                  {it.plat !== null ? <span className="plat">{it.plat} p</span> : <span className="muted">{it.slug ? 'no price' : 'not tradable'}</span>}
                  {it.ducats ? <span className="ducats"> · {it.ducats} ducats</span> : null}
                </span>
                {item ? (
                  mine ? (
                    <button type="button" className="sell-btn listed" onClick={() => openSell({ item, have: it.count, plat: it.plat, order: mine })} title="Listed on warframe.market: edit it">
                      {mine.visible ? 'Listed' : 'Hidden'} · {mine.platinum} p
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="sell-btn"
                      onClick={() => openSell({ item, have: it.count, plat: it.plat })}
                      title={selling.account?.signedIn ? `List ${it.name} on warframe.market` : 'Sign in to warframe.market to list this'}
                    >
                      Sell
                    </button>
                  )
                ) : (
                  <span />
                )}
              </li>
            )
          })}
        </ul>
      )}
      <details className="relic-rounds">
        <summary className="muted small">Rounds ({m.rounds.length}) · click the card you took to fix a pick</summary>
        <ol>
          {m.rounds.map((round) => {
            const got = roundReward(round)
            return (
              <li key={round.at}>
                <span className="muted small">{new Date(round.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                {round.rewards
                  .filter((r) => r.name && r.slot !== null)
                  .map((r) => {
                    const taken = got?.reward === r
                    return (
                      <button
                        key={r.slot}
                        type="button"
                        className={`relic-chip${taken ? (got?.guessed ? ' guessed' : ' taken') : ''}`}
                        onClick={() => pickOn(round.at, r.slot!, 'you')}
                        title={taken ? (got?.guessed ? 'Assumed (most plat); click another card if you took that' : 'Taken') : 'I took this one'}
                      >
                        {r.name}
                        {r.plat !== null ? ` · ${r.plat} p` : ''}
                      </button>
                    )
                  })}
              </li>
            )
          })}
        </ol>
      </details>
    </div>
  )
}

/** Needs no world state, so it works when the world state API is down. */
export function RelicsSection(ctx: Pick<DashCtx, 'settings' | 'now' | 'updateSettings'>) {
  const { index } = useMarketIndex()
  const store = useStore()
  const [busy, setBusy] = useState<string | null>(null)
  const [pathDraft, setPathDraft] = useState(ctx.settings.eeLogPath ?? '')
  const enabled = ctx.settings.relicWatch ?? true
  const notifyOnSetting = ctx.settings.relicNotify ?? true
  const st = store.status

  const run = (label: string, cmd: string, args?: Record<string, unknown>) => {
    setBusy(label)
    invoke<RelicScan>(cmd, args)
      .catch((e) => {
        // A refusal before any scan (no screenshots yet) shows like a failed scan.
        replace({ at: Date.now(), source: label, method: null, rewards: [], error: String(e), strip: null, priced: [], pricing: false })
      })
      .finally(() => setBusy(null))
  }

  const note = (
    <span className="plat-status">
      <label className="plat-toggle" title="Follow Warframe's EE.log and Steam screenshots for the relic reward screen">
        <input type="checkbox" checked={enabled} onChange={(e) => ctx.updateSettings((s) => ({ ...s, relicWatch: e.target.checked }))} />
        Watch
      </label>
      <label className="plat-toggle" title="Show the prices in the game, in a strip under the reward cards">
        <input type="checkbox" checked={ctx.settings.relicOverlay ?? true} onChange={(e) => ctx.updateSettings((s) => ({ ...s, relicOverlay: e.target.checked }))} />
        In-game overlay
      </label>
      <label className="plat-toggle" title="Send a desktop notification with the pick when a reward screen is read">
        <input type="checkbox" checked={notifyOnSetting} onChange={(e) => ctx.updateSettings((s) => ({ ...s, relicNotify: e.target.checked }))} />
        Notify
      </label>
      <button type="button" className="refresh" disabled={busy !== null} onClick={() => run('Scan now', 'relic_scan_now', { delayMs: 3000 })} title="Switch back to the game: the screen is read in 3 seconds">
        {busy === 'Scan now' ? 'Reading in 3 s…' : 'Scan now'}
      </button>
    </span>
  )

  return (
    <Section id="relics" title="Relic rewards" icon="fissures" note={note}>
      <p className="muted small plat-intro">
        When the relic reward screen opens, the app reads the reward names off it and shows what each sells for on warframe.market (PC), here and in a strip
        under the cards in the game, so you can pick the best one: blue for the most plat, gold for the most ducats. It notices the screen through Warframe's EE.log, which also names the relics your squad brings, so their prices are fetched during the mission; in Gaming Mode, or if the log is late, press F12 in the game and the Steam screenshot is read
        instead. Prices: the cheapest online seller, or the daily average until that arrives. The in-game strip needs Warframe in Borderless (or Fullscreen) mode. Click a card to open it on warframe.market; its arrow opens the wiki.
      </p>
      <div className="relic-status small">
        {!enabled ? (
          <span className="muted">Not watching. Tick Watch to read reward screens as they open.</span>
        ) : store.statusError ? (
          <span className="status-warn">{store.statusError}</span>
        ) : st ? (
          <>
            {st.eeLog ? <span className="muted">Following {st.eeLog}</span> : <span className="status-warn">EE.log not found: is Warframe installed through Steam? Set its path below.</span>}
            <span className="muted"> · {st.screenshotDirs.length ? 'watching Steam screenshots' : 'no Steam screenshot folder for Warframe yet'}</span>
            {(ctx.settings.relicOverlay ?? true) && st.overlayNote ? (
              <span className="relic-overlay-note">
                <span className="status-warn">{st.overlayNote}</span>{' '}
                <button type="button" className="refresh" onClick={() => void switchToXwayland()}>
                  Turn on and restart
                </button>
              </span>
            ) : null}
          </>
        ) : (
          <span className="muted">Starting…</span>
        )}
      </div>
      {store.pool && store.pool.relics.length ? (
        <p className="muted small relic-pool">
          This mission: <WikiText text={store.pool.relics.join(', ')} /> · live prices ready for {store.pool.priced} of {store.pool.tradable} rewards
        </p>
      ) : null}
      {store.mission ? <MissionSummary m={store.mission} index={index} now={ctx.now} /> : null}
      {store.scans.length === 0 ? (
        <Empty>No reward screen read yet. Open a relic in a Void Fissure and the rewards show up here.</Empty>
      ) : (
        store.scans.map((s, i) => <ScanView key={s.at} scan={s} index={index} now={ctx.now} latest={i === 0} />)
      )}
      <SellDialog />
      <details className="relic-advanced">
        <summary className="muted small">EE.log location</summary>
        <form
          className="relic-path"
          onSubmit={(e) => {
            e.preventDefault()
            ctx.updateSettings((s) => ({ ...s, eeLogPath: pathDraft.trim() || undefined }))
          }}
        >
          <input type="text" value={pathDraft} placeholder="Found automatically (leave empty)" onChange={(e) => setPathDraft(e.target.value)} spellCheck={false} />
          <button type="submit" className="refresh">
            Use
          </button>
        </form>
        <p className="muted small">
          Under Proton it is in steamapps/compatdata/230410/pfx/drive_c/users/steamuser/AppData/Local/Warframe/EE.log, inside the Steam library that holds
          Warframe.
        </p>
      </details>
      <p className="muted small plat-credit">
        Live prices: warframe.market. Daily averages: WFCD (the list WFInfo uses). Reward names are read on this computer; no picture leaves it. Not affiliated with
        warframe.market or Digital Extremes.
      </p>
    </Section>
  )
}
