import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { arbitrationAt, isPlaceholderArbitration, useArbitrationSchedule } from './arbitration'
import { BACKGROUNDS, HELMINTH_BG, hollvaniaBackground } from './backgrounds'
import { currentCalendar } from './calendarData'
import { withLiveCycles } from './cycles'
import { WorldDashboard } from './dashboard'
import { ShardIcon, UiIcon } from './icons'
import { openExternal } from './links'
import { useCycleAlarms } from './cycleAlarms'
import { useBountyCycle, useBountyWatch } from './bounties'
import { useChaseJobWatch, useFoundryWatcher } from './chase'
import { usePreloadImages } from './preload'
import { smoothWheel } from './wheelScroll'
import { setAlarmSound, useFavoriteNotifications } from './notify'
import { RelicsSection, useRelicWatcher } from './relics'
import { InventorySection, useInventoryWatcher } from './inventory'
import { PANEL_BY_ID, dropSpotAt, movePanel, normalizePlacement, type DashCtx, type DropSpot } from './panels'
import { ResetStrip } from './sections'
import { SettingsPanel } from './settings'
import { toggleIn, useChecks, useSettings, useValues } from './store'
import type { WorldState } from './types'
import { useNow, useWorldState } from './useWorldState'
import { WhatsNew } from './glenn'
import { UpdateButton } from './updateDialog'

const TAB_KEY = 'worldscope.tab'

function ago(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 60) return 'just now'
  const m = Math.round(s / 60)
  if (m < 60) return `${m} min ago`
  return `${Math.round(m / 60)} h ago`
}

export default function App() {
  const { schedule, failed: noSchedule } = useArbitrationSchedule()
  const { response, fatalError, loading, refresh } = useWorldState(noSchedule)
  const now = useNow()
  const checks = useChecks(now)
  const values = useValues(now)
  const [settings, updateSettings] = useSettings()
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [whatsNewOpen, setWhatsNewOpen] = useState(false)
  const placement = normalizePlacement({ tabs: settings.tabs, left: settings.layout?.left, main: settings.layout?.main })
  const [tab, setTab] = useState(() => localStorage.getItem(TAB_KEY) ?? 'world')
  const activeTab = tab === 'world' || placement.tabs.includes(tab) ? tab : 'world'
  useEffect(() => {
    localStorage.setItem(TAB_KEY, activeTab)
    document.querySelector('.content')?.scrollTo({ top: 0 })
  }, [activeTab])

  // ---- dragging panels between the tab bar and the World page
  const [dragging, setDragging] = useState<{ id: string; title: string } | null>(null)
  const [spot, setSpot] = useState<DropSpot | null>(null)
  const [ghostAt, setGhostAt] = useState<{ x: number; y: number } | null>(null)
  const pending = useRef<{ id: string; x: number; y: number } | null>(null)
  const suppressClick = useRef(false)
  const spotRef = useRef(spot)
  spotRef.current = spot
  const placementRef = useRef(placement)
  placementRef.current = placement

  const beginDrag = (id: string, x: number, y: number) => {
    setDragging({ id, title: PANEL_BY_ID.get(id)?.label ?? id })
    setGhostAt({ x, y })
  }

  useEffect(() => {
    // A press on a tab becomes a drag only after the pointer moves a little, so clicks still work.
    const move = (e: PointerEvent) => {
      const p = pending.current
      if (p && !dragging && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 6) {
        suppressClick.current = true
        beginDrag(p.id, e.clientX, e.clientY)
        pending.current = null
      }
      if (!dragging) return
      setGhostAt({ x: e.clientX, y: e.clientY })
      setSpot(dropSpotAt(e.clientX, e.clientY, dragging.id))
      const content = document.querySelector('.content')
      if (content) {
        const r = content.getBoundingClientRect()
        if (e.clientY > r.top && e.clientY < r.top + 50) content.scrollBy({ top: -18 })
        else if (e.clientY > r.bottom - 50) content.scrollBy({ top: 18 })
      }
    }
    const up = () => {
      pending.current = null
      if (!dragging) return
      const target = spotRef.current
      if (target && target.before !== dragging.id) {
        const next = movePanel(placementRef.current, dragging.id, target)
        updateSettings((s) => ({ ...s, tabs: next.tabs, layout: { left: next.left, main: next.main } }))
        // A tab dragged onto the page: show the page it landed on.
        if (target.where !== 'tabs' && activeTab === dragging.id) setTab('world')
      }
      setDragging(null)
      setSpot(null)
      setGhostAt(null)
      window.setTimeout(() => (suppressClick.current = false), 0)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && dragging) {
        setDragging(null)
        setSpot(null)
        setGhostAt(null)
      }
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('keydown', key)
    document.body.classList.toggle('is-dragging-card', Boolean(dragging))
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('keydown', key)
    }
  }, [dragging, activeTab, updateSettings])

  const startCardDrag = (id: string, e: ReactPointerEvent) => {
    if (e.button !== 0) return
    e.preventDefault()
    beginDrag(id, e.clientX, e.clientY)
  }

  // The hourly schedule beats the community API, whose Arbitration feed is often down. Recomputed each minute.
  const minute = Math.floor(now / 60_000)
  const arb = useMemo(() => arbitrationAt(schedule, minute * 60_000), [schedule, minute])
  const baseWs: WorldState | undefined = useMemo(() => {
    if (!response) return undefined
    const api = response.data.arbitration
    const arbitration = arb.current ?? (isPlaceholderArbitration(api) ? undefined : api)
    return { ...response.data, arbitration }
  }, [response, arb])
  // Cycles are recomputed every second, so they flip on time even when the snapshot is old.
  const ws = baseWs ? withLiveCycles(baseWs, now) : undefined
  const community = response?.source === 'community'
  const dataAgeMin = response?.data.timestamp ? Math.round((now - Date.parse(response.data.timestamp)) / 60_000) : 0

  useFavoriteNotifications(ws, settings, response?.fetchedAt)
  useCycleAlarms(ws, settings, now)
  useRelicWatcher(settings)
  useInventoryWatcher(settings)
  const bountyCycle = useBountyCycle()
  useBountyWatch(bountyCycle, settings)
  useChaseJobWatch(ws, settings)
  useFoundryWatcher(settings)
  useEffect(() => setAlarmSound(settings.alarmSound), [settings.alarmSound])
  usePreloadImages(ws)
  // Linux webview only: Windows' WebView2 already scrolls smoothly and quickly with the wheel.
  const contentRef = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!contentRef.current || !/Linux/.test(navigator.userAgent) || /Android/.test(navigator.userAgent)) return
    return smoothWheel(contentRef.current)
  }, [])

  const ctx: DashCtx | null = ws
    ? {
        ws,
        now,
        checks,
        values,
        settings,
        arbNext: arb.next,
        bountyCycle,
        setFissuresFavOnly: (on) => updateSettings((s) => ({ ...s, fissuresFavOnly: on })),
        togglePin: (id) => updateSettings((s) => ({ ...s, pinnedCards: toggleIn(s.pinnedCards ?? [], id) })),
        openSettings: () => setSettingsOpen(true),
        updateSettings,
      }
    : null
  const bg = BACKGROUNDS.find((b) => b.id === settings.background) ?? BACKGROUNDS[0]

  return (
    <div className="app" style={{ ['--bg-image' as string]: bg.url ? `url(${bg.url})` : 'none' }}>
      <header className="topbar">
        <div className="brand">
          <img className="brand-mark" src="/icon.png" alt="" aria-hidden width={26} height={26} />
          <span>Plat Index</span>
        </div>
        <nav className={`tabs${dragging ? ' drop-zone' : ''}`} aria-label="Views">
          <button type="button" className={`tab${activeTab === 'world' ? ' active' : ''}`} aria-current={activeTab === 'world' ? 'page' : undefined} onClick={() => setTab('world')}>
            <UiIcon name="overview" size={16} />
            World
          </button>
          {placement.tabs.map((id) => {
            const panel = PANEL_BY_ID.get(id)
            if (!panel) return null
            const badge = ctx ? panel.badge?.(ctx) : null
            return (
              <button
                key={id}
                type="button"
                data-panel={id}
                className={`tab${activeTab === id ? ' active' : ''}${dragging?.id === id ? ' is-dragging' : ''}${spot?.where === 'tabs' && spot.before === id ? ' drop-before' : ''}`}
                aria-current={activeTab === id ? 'page' : undefined}
                title="Click to open. Drag onto the World page to make it a card."
                onPointerDown={(e) => {
                  if (e.button === 0) pending.current = { id, x: e.clientX, y: e.clientY }
                }}
                onClick={() => {
                  if (!suppressClick.current) setTab(id)
                }}
              >
                {id === 'shards' ? <ShardIcon color="Crimson" tauforged size={18} /> : <UiIcon name={panel.icon} size={16} />}
                {panel.label}
                {badge ? <span className={`nav-count${id === 'favorites' ? ' fav' : ''}`}>{badge}</span> : null}
              </button>
            )
          })}
          {dragging ? <span className={`tab-drop-end${spot?.where === 'tabs' && spot.before === null ? ' drop-before' : ''}`}>Drop here for a tab</span> : null}
        </nav>
        <div className="topbar-status">
          <UpdateButton />
          {response ? (
            <span
              className={`status-text ${response.fromCache || dataAgeMin > 10 ? 'status-warn' : 'muted'}`}
              title={[response.fromCache ? "Can't reach the game's feed or the community one" : `Updated ${ago(now - response.fetchedAt)}`, dataAgeMin > 10 ? `the data is ${dataAgeMin} min old` : '', community ? "from the community feed (warframestat.us), because the game's own can't be reached" : '', response.error ?? ''].filter(Boolean).join(' · ')}
            >
              {response.fromCache ? "Can't reach the game's feed · data from " : 'Updated '}
              {ago(now - response.fetchedAt)}
              {!response.fromCache && dataAgeMin > 10 ? ` · the data is ${dataAgeMin} min old` : ''}
            </span>
          ) : null}
          <button type="button" className="refresh" onClick={refresh} disabled={loading}>
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
          <button type="button" className="icon-btn" onClick={() => setSettingsOpen(true)} aria-label="Settings" title="Settings">
            <UiIcon name="settings" size={18} />
          </button>
        </div>
      </header>

      {activeTab === 'calendar' ? (
        <div className="page-bg hollvania" aria-hidden style={{ backgroundImage: `url("${hollvaniaBackground(ws ? currentCalendar(ws, now)?.season : undefined)}")` }} />
      ) : activeTab === 'shards' ? (
        <div className="page-bg helminth-bg" aria-hidden style={{ backgroundImage: `url("${HELMINTH_BG}")` }} />
      ) : null}
      <main className="content" ref={contentRef}>
        {!ctx && activeTab === 'relics' ? (
          <div className="page">
            <RelicsSection settings={settings} now={now} updateSettings={updateSettings} />
          </div>
        ) : !ctx && activeTab === 'inventory' ? (
          <div className="page">
            <InventorySection settings={settings} now={now} updateSettings={updateSettings} />
          </div>
        ) : ctx ? (
          activeTab === 'world' ? (
            <>
              <ResetStrip {...ctx} />
              <WorldDashboard ctx={ctx} placement={placement} dragging={dragging?.id ?? null} spot={spot} startDrag={startCardDrag} updateSettings={updateSettings} />
            </>
          ) : (
            <div className="page">{PANEL_BY_ID.get(activeTab)?.render(ctx)}</div>
          )
        ) : fatalError ? (
          <div className="splash">
            <h2>Can't load the world state</h2>
            <p className="muted">{fatalError}</p>
            <button type="button" className="refresh" onClick={refresh} disabled={loading}>
              {loading ? 'Trying…' : 'Try again'}
            </button>
          </div>
        ) : (
          <div className="splash">
            <p className="muted">Loading the world state…</p>
          </div>
        )}
        <footer className="credit">
          <p>
            Data: Digital Extremes world state, with WFCD warframestat.us as the backup · Arbitration schedule and Hex, Cavia and Zariman bounties: browse.wf · Arbitration ranks: arbi.guide via browse.wf · Plat Farm and relic prices: warframe.market, WFCD · Pictures: WFCD warframe-items and the{' '}
            <button type="button" className="link" onClick={() => openExternal('https://wiki.warframe.com/')}>Warframe wiki</button>
          </p>
          <p>
            Warframe, its item names and pictures are trademarks and copyright of Digital Extremes Ltd. Plat Index is an
            unofficial fan-made tool, not made, endorsed or supported by Digital Extremes. Plat Index v{__APP_VERSION__}.
          </p>
        </footer>
      </main>
      {dragging && ghostAt ? (
        <div className="drag-ghost" style={{ left: ghostAt.x + 14, top: ghostAt.y + 8 }}>
          {dragging.title}
        </div>
      ) : null}
      <SettingsPanel open={settingsOpen} onClose={() => setSettingsOpen(false)} settings={settings} update={updateSettings} ws={ws} untickAll={() => { checks.clearAll(); values.clearPrefixes(['shards:', 'acrithis:', 'bought:']) }} openWhatsNew={() => { setSettingsOpen(false); setWhatsNewOpen(true) }} />
      <WhatsNew open={whatsNewOpen} onClose={() => setWhatsNewOpen(false)} version={__APP_VERSION__} />
    </div>
  )
}
