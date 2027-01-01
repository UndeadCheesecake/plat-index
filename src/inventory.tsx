import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { memo, useDeferredValue, useEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from 'react'
import { ItemImage } from './images'
import {
  KINDS,
  buildRows,
  entryKey,
  filterRows,
  fromCsv,
  hint,
  kindOf,
  overlayLabels,
  priceReq,
  readInScan,
  reqKey,
  scanLabels,
  sortRows,
  toCsv,
  totals,
  type Entry,
  type InventoryStatus,
  type Kind,
  type PageResult,
  type PriceReq,
  type RelicDrops,
  type Row,
  type ScanSession,
  type SortKey,
} from './inventoryData'
import { CATEGORIES, MASTERABLES, inTab, isBuilt, isMissing, missingRows, tabCounts, type Tab } from './invCategories'
import { openExternal } from './links'
import { Listings } from './listings'
import { SellDialog } from './sellDialog'
import { openSell, sellOrdersByItem, useAccount, useSelling, type Order } from './selling'
import { marketPage, primePrices, searchItems, thumbUrl, useMarketIndex, type MarketIndex, type Price, type PrimePrice } from './market'
import type { DashCtx } from './panels'
import type { Settings } from './store'
import { Chip, Empty, Section } from './ui'
import { WikiButton } from './wiki'

// The Inventory tab: the backend reads the game's inventory screens as they are scrolled
// (src-tauri/src/inventory.rs) and saves what they show. This side prices it, sorts it, lets the
// player fix or add rows, and puts price labels over the tiles in the game.

// ---------------------------------------------------------------- a small store shared by the tab and the watcher

let entries: Entry[] = []
let status: InventoryStatus | null = null
let statusError: string | null = null
let lastPage: PageResult | null = null
const live = new Map<string, Price>()
let daily = new Map<string, PrimePrice>()
let pricing = { pending: 0, error: null as string | null, pausedUntil: null as number | null }
/** The scan in progress, or the last one (kept over a restart, for the "Scanned" marks). */
const SCAN_KEY = 'invScan'
let scan: ScanSession | null = (() => {
  try {
    const raw = localStorage.getItem(SCAN_KEY)
    // A scan can't still be running after a restart.
    return raw ? { ...(JSON.parse(raw) as ScanSession), on: false } : null
  } catch {
    return null
  }
})()
if (scan && scan.endedAt === null) scan = { ...scan, endedAt: scan.startedAt }
function setScan(next: ScanSession | null) {
  scan = next
  try {
    if (next) localStorage.setItem(SCAN_KEY, JSON.stringify(next))
    else localStorage.removeItem(SCAN_KEY)
  } catch {
    // Only the marks after a restart are lost.
  }
  emit()
}
const scanning = () => scan?.on === true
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
  return { entries, status, statusError, lastPage, live, daily, pricing, scan }
}

function setEntries(list: Entry[]) {
  entries = list
  emit()
}

async function loadEntries() {
  try {
    setEntries(await invoke<Entry[]>('inventory_items'))
  } catch (e) {
    statusError = String(e)
    emit()
  }
}

interface PriceAnswer {
  prices: Record<string, Price>
  pausedUntil: number | null
  error: string | null
  pending: number
}

const PRICE_MAX_AGE = 3 * 60 * 60 * 1000
/** An item asked for without a price coming back (no sellers, or the request failed) waits this long. */
const RETRY_AFTER = 30 * 60 * 1000
let priceRun = 0
/** When each price was last asked for, so a page that stays on screen costs no new requests. */
const askedAt = new Map<string, number>()

/** True when this price is old (or missing) and wasn't just asked for. */
function priceDue(r: PriceReq, now = Date.now()): boolean {
  const k = reqKey(r)
  return now - (live.get(k)?.fetchedAt ?? 0) > PRICE_MAX_AGE && now - (askedAt.get(k) ?? 0) > RETRY_AFTER
}

/**
 * Live prices for these requests: saved ones at once, then the stale ones from warframe.market,
 * twelve per backend call. The backend keeps to the site's rate limit (2.5 a second) and caches
 * for three hours, so a big inventory takes a couple of minutes the first time only.
 */
async function fetchPrices(reqs: PriceReq[], run: number, first = false) {
  // While scanning, every request goes to reading the screen; prices follow when it stops.
  if (scanning()) return
  const unique = [...new Map(reqs.map((r) => [reqKey(r), r])).values()]
  const unknown = unique.map(reqKey).filter((k) => !live.has(k))
  if (unknown.length) {
    try {
      const saved = await invoke<Record<string, Price>>('market_cached', { slugs: unknown })
      for (const [k, p] of Object.entries(saved)) live.set(k, p)
      emit()
    } catch {
      // Fetched below.
    }
  }
  const now = Date.now()
  const todo = unique.filter((r) => priceDue(r, now))
  pricing = { ...pricing, pending: todo.length, error: null }
  emit()
  for (let i = 0; i < todo.length; i += 12) {
    if ((run !== priceRun && !first) || scanning()) return
    const batch = todo.slice(i, i + 12)
    for (const r of batch) askedAt.set(reqKey(r), Date.now())
    for (let tries = 0; tries < 4; tries++) {
      try {
        const answer = await invoke<PriceAnswer>('market_prices', { items: batch, volume: false })
        for (const [k, p] of Object.entries(answer.prices)) live.set(k, p)
        pricing = { pending: Math.max(0, todo.length - i - batch.length + answer.pending), error: answer.error, pausedUntil: answer.pausedUntil }
        emit()
        if (answer.error || answer.pausedUntil) return
        if (answer.pending === 0) break
      } catch (e) {
        pricing = { ...pricing, error: String(e) }
        emit()
        return
      }
    }
  }
  pricing = { ...pricing, pending: 0 }
  emit()
}

function requestsFor(list: Entry[], index: MarketIndex | null): PriceReq[] {
  if (!index) return []
  return list.flatMap((e) => {
    const it = e.slug ? index.bySlug.get(e.slug) : undefined
    // A built weapon or Warframe can't be sold: no price asked for.
    return it && !isBuilt(it, e) ? [priceReq(it, e.rank)] : []
  })
}

let relicTables: RelicDrops[] | null = null
let relicTablesAt = 0
async function loadRelicTables() {
  // One try a minute at most; the backend caches the list for a week.
  if (Date.now() - relicTablesAt < 60_000) return
  relicTablesAt = Date.now()
  try {
    relicTables = await invoke<RelicDrops[]>('relic_drop_tables')
  } catch {
    // Labels show … until it loads.
  }
}

let overlayOn = true
let indexForPages: MarketIndex | null = null

/** Prices a page that was just read and puts the labels over the game. */
async function priceAndShow(result: PageResult) {
  const page = result.page
  if (!page) return
  // Scanning: no prices are asked for; each tile that was read gets a green check mark in the game.
  if (scanning()) {
    if (overlayOn && result.window && !status?.note && page.tiles.some((t) => t.name)) invoke('inventory_overlay_show', { at: result.at, rect: result.window, payload: scanLabels(page) }).catch(() => {})
    return
  }
  // An Arsenal picker: what you own, built. Nothing there is for sale, so no labels.
  if (page.screen === 'arsenal') return
  if (!indexForPages) return
  const index = indexForPages
  const show = () => {
    if (!overlayOn || !result.window || status?.note || !page.tiles.some((t) => t.name)) return
    invoke('inventory_overlay_show', { at: result.at, rect: result.window, payload: overlayLabels(page, index, live, daily, relicTables) }).catch(() => {})
  }
  if (page.screen === 'refinement') {
    // Choosing a relic: the average value of opening it, from the drop tables and daily prices.
    // No live price requests for these.
    if (!relicTables) await loadRelicTables()
    show()
    return
  }
  show()
  const reqs = page.tiles.flatMap((t) => {
    const it = t.slug ? index.bySlug.get(t.slug) : undefined
    return it && !isBuilt(it, { kind: page.kind, name: t.name ?? undefined }) ? [priceReq(it, page.kind === 'arcane' ? t.rank : null)] : []
  })
  const missing = reqs.filter((r) => priceDue(r))
  if (missing.length) {
    await fetchPrices(missing, priceRun, true)
    // Still the page on screen: put the live prices up.
    if (lastPage?.at === result.at) show()
  }
}

/**
 * Keeps the backend watching for inventory screens while the setting is on, and prices and labels
 * every page it reads. Lives in App, so it works on every tab.
 */
export function useInventoryWatcher(settings: Settings) {
  const { index } = useMarketIndex()
  indexForPages = index
  overlayOn = settings.invOverlay ?? true
  const enabled = settings.invWatch ?? true
  useEffect(() => {
    void loadEntries()
    primePrices()
      .then((m) => {
        daily = m
        emit()
      })
      .catch(() => {})
  }, [])
  useEffect(() => {
    let alive = true
    invoke<InventoryStatus>('inventory_watch', { enabled })
      .then((s) => {
        if (!alive) return
        status = s
        if (!lastPage && s.last) lastPage = s.last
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
  }, [enabled])
  useEffect(() => {
    if (!overlayOn) invoke('inventory_overlay_hide').catch(() => {})
  }, [settings.invOverlay])
  useEffect(() => {
    const off = listen<PageResult>('inventory-page', (event) => {
      lastPage = event.payload
      if (status) status = { ...status, last: event.payload }
      if (scan?.on && event.payload.page?.tiles.some((t) => t.name)) setScan({ ...scan, pages: scan.pages + 1 })
      emit()
      if (event.payload.changed > 0) void loadEntries()
      void priceAndShow(event.payload)
    })
    return () => {
      void off.then((f) => f())
    }
  }, [])
}

// ---------------------------------------------------------------- the tab

function when(at: number, now: number): string {
  const s = Math.round((now - at) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  if (s < 86400) return `${Math.round(s / 3600)} h ago`
  return new Date(at).toLocaleDateString()
}

/** "5m ago", "3h ago", "12/19": short enough to keep a row on one line. */
function short(at: number, now: number): string {
  const s = Math.round((now - at) / 1000)
  if (s < 60) return 'now'
  if (s < 3600) return `${Math.round(s / 60)}m ago`
  if (s < 86400) return `${Math.round(s / 3600)}h ago`
  return new Date(at).toLocaleDateString(undefined, { month: 'numeric', day: 'numeric' })
}

function priceNoteShort(row: Row): string {
  if (!row.item) return ''
  if (!row.tradable) return 'built: yours to keep'
  if (row.live) return `${row.sellers} seller${row.sellers === 1 ? '' : 's'} online`
  if (row.plat !== null) return 'daily avg'
  return row.sellers === 0 ? 'no sellers' : 'getting price…'
}

/** The whole story, on hover. */
function priceNoteLong(row: Row, now: number): string {
  const price = !row.item ? 'not tradable' : !row.tradable ? 'built, so it can no longer be traded' : row.live ? `cheapest online seller on warframe.market, ${row.sellers} online` : row.plat !== null ? 'daily average price, live price coming' : row.sellers === 0 ? 'no one online selling' : 'getting price'
  return [price, row.rankNote, `${row.entry.source} ${when(row.entry.seenAt, now)}`].filter(Boolean).join(' · ')
}

const SCREEN_NAMES: Record<string, string> = { sell: 'Inventory, Sell', refinement: 'Void Relics', arcanes: 'Arcanes', modsStation: 'Inventory, Mods', arsenal: 'Arsenal' }

function PageNote({ p, now }: { p: PageResult; now: number }) {
  if (p.error) return <span className="status-warn">{when(p.at, now)} · {p.source}: {p.error}</span>
  if (!p.page) return null
  const named = p.page.tiles.filter((t) => t.name).length
  const kind = KINDS.find((k) => k.id === p.page!.kind)?.plural ?? 'items'
  return (
    <span className="muted">
      {when(p.at, now)} · {p.source}: {SCREEN_NAMES[p.page.screen]}, {named} {kind} read
      {p.page.tiles.length > named ? `, ${p.page.tiles.length - named} not matched` : ''}
      {p.changed ? ` · ${p.changed} new or changed` : ' · nothing new'}
    </span>
  )
}

function SortHead({ id, label, sort, flip, setSort, num }: { id: SortKey; label: string; sort: SortKey; flip: boolean; setSort: (k: SortKey) => void; num?: boolean }) {
  const on = sort === id
  const arrow = on ? ((id === 'name') !== flip ? '▲' : '▼') : '⇅'
  return (
    <th className={`${num ? 'num ' : ''}${on ? 'sorted' : ''}`} aria-sort={on ? ((id === 'name') !== flip ? 'ascending' : 'descending') : 'none'}>
      <button type="button" className="inv-sort" onClick={() => setSort(id)}>
        {label} <span className={on ? 'inv-arrow on' : 'inv-arrow'}>{arrow}</span>
      </button>
    </th>
  )
}

function save(entry: Entry, oldKey?: string) {
  invoke<Entry[]>('inventory_set', { entry, oldKey: oldKey ?? null })
    .then(setEntries)
    .catch((e) => {
      statusError = String(e)
      emit()
    })
}

function AmountCell({ row }: { row: Row }) {
  const [draft, setDraft] = useState<string | null>(null)
  const commit = () => {
    if (draft === null) return
    const n = Number.parseInt(draft, 10)
    setDraft(null)
    if (Number.isFinite(n) && n >= 0 && n !== row.entry.count) save({ ...row.entry, count: n, seenAt: Date.now(), source: 'manual' }, row.key)
  }
  return (
    <input
      className="inv-count"
      type="number"
      min={0}
      value={draft ?? String(row.entry.count)}
      aria-label={`How many ${row.entry.name}`}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
        if (e.key === 'Escape') setDraft(null)
      }}
    />
  )
}

function SellCell({ row, listed, signedIn }: { row: Row; listed: Order[] | undefined; signedIn: boolean }) {
  if (!row.item || !row.tradable) return <td className="inv-sell" />
  const item = row.item
  const rank = row.entry.rank ?? null
  // The listing for this rank, or any listing of the item when the row has no rank.
  const mine = listed?.find((o) => rank === null || (o.rank ?? 0) === rank)
  const have = row.entry.count
  if (mine) {
    return (
      <td className="inv-sell">
        <button type="button" className="sell-btn listed" onClick={() => openSell({ item, have, rank, plat: row.plat, order: mine })} title={mine.visible ? 'Listed on warframe.market: edit it' : 'Listed but hidden: edit it'}>
          {mine.visible ? 'Listed' : 'Hidden'} · {mine.platinum} p
        </button>
      </td>
    )
  }
  return (
    <td className="inv-sell">
      <button type="button" className="sell-btn" onClick={() => openSell({ item, have, rank, plat: row.plat })} title={signedIn ? `List ${row.entry.name} on warframe.market` : 'Sign in to warframe.market to list this'}>
        Sell
      </button>
    </td>
  )
}

type InvRowProps = { row: Row; now: number; listed: Order[] | undefined; signedIn: boolean; scanned: boolean; prices: boolean }

/** A row redraws only when what it shows changed: a big inventory stays quick to scroll and type in. */
function sameRow(a: InvRowProps, b: InvRowProps): boolean {
  const x = a.row
  const y = b.row
  return (
    a.now === b.now && a.prices === b.prices && a.listed === b.listed && a.signedIn === b.signedIn && a.scanned === b.scanned &&
    x.key === y.key && x.item === y.item && x.tradable === y.tradable && x.plat === y.plat && x.live === y.live && x.sellers === y.sellers && x.ducats === y.ducats && x.total === y.total && x.dpp === y.dpp && x.rankNote === y.rankNote &&
    x.entry.count === y.entry.count && x.entry.seenAt === y.entry.seenAt && x.entry.source === y.entry.source && x.entry.rank === y.entry.rank && x.entry.name === y.entry.name
  )
}

const InvRow = memo(InvRowInner, sameRow)

function InvRowInner({ row, now, listed, signedIn, scanned, prices }: InvRowProps) {
  const h = prices ? hint(row) : null
  const open = () => row.item && openExternal(marketPage(row.item.slug))
  const gone = isMissing(row)
  return (
    <tr className={gone ? 'inv-missing' : row.item ? 'inv-link' : ''}>
      <td className="inv-item" onClick={open} title={row.item ? `Open ${row.entry.name} on warframe.market` : 'Not traded on warframe.market'}>
        <div className="inv-item-in">
        <ItemImage name={row.entry.name} src={thumbUrl(row.item)} size={28} />
        <span>
          {row.entry.name}
          {row.entry.rank !== undefined && row.entry.rank !== null ? <span className="muted small"> · rank {row.entry.rank}</span> : null}
        </span>
        <WikiButton name={row.entry.name} />
        {scanned ? (
          <span className="inv-scanned" title={`Read by ${scan?.on ? 'this' : 'the last'} scan, ${when(row.entry.seenAt, now)}`} aria-label="Scanned">
            ✓
          </span>
        ) : null}
        {gone ? (
          <span className="inv-tag tag-missing" title="Gives mastery; no scan has seen it in your inventory. Type an amount to mark it as yours.">
            Missing
          </span>
        ) : null}
        {h === 'sell' ? <span className="inv-tag tag-sell" title="Under 4 ducats per plat: better sold">Sell</span> : null}
        {h === 'ducats' ? <span className="inv-tag tag-ducats" title="10 or more ducats per plat: better kept for Baro">Ducats</span> : null}
        </div>
      </td>
      <td className="num">
        <AmountCell row={row} />
      </td>
      <td className="num ducats">{row.ducats ?? <span className="muted">–</span>}</td>
      {prices ? null : (
        <td className="muted small inv-seen-cell" title={gone ? 'Mastery rank needed to use it' : `${row.entry.source} ${when(row.entry.seenAt, now)}`}>
          {gone ? (row.entry.source === 'missing' ? '' : row.entry.source) : short(row.entry.seenAt, now)}
        </td>
      )}
      {prices ? (
        <>
      <td className="num">{row.plat !== null ? <span className="plat">{row.plat} p</span> : <span className="muted">{row.tradable ? '…' : 'not tradable'}</span>}</td>
      <td className="num">{row.total !== null ? `${row.total} p` : <span className="muted">–</span>}</td>
      <td className="num">{row.dpp ?? <span className="muted">–</span>}</td>
      <td className="muted small inv-price-note">
        <div title={priceNoteLong(row, now)}>
          {priceNoteShort(row)}
          {row.rankNote ? ` · ${row.rankNote}` : ''}
          <span className="inv-seen"> · {short(row.entry.seenAt, now)}</span>
        </div>
      </td>
      <SellCell row={row} listed={listed} signedIn={signedIn} />
        </>
      ) : null}
      <td>
        {gone ? null : (
          <button type="button" className="icon-btn inv-del" aria-label={`Remove ${row.entry.name}`} title="Remove" onClick={() => save({ ...row.entry, count: 0 }, row.key)}>
            ×
          </button>
        )}
      </td>
    </tr>
  )
}

function AddItem({ index }: { index: MarketIndex | null }) {
  const [q, setQ] = useState('')
  const [count, setCount] = useState('1')
  const hits = useMemo(() => searchItems(index, q, 6).filter((it) => !it.tags.includes('set')), [index, q])
  const add = (slug: string) => {
    const it = index?.bySlug.get(slug)
    const n = Number.parseInt(count, 10)
    if (!it || !Number.isFinite(n) || n <= 0) return
    const kind = kindOf(it)
    const existing = entries.find((e) => e.slug === it.slug && e.rank === undefined)
    save({ name: it.name, slug: it.slug, kind, count: n + (existing?.count ?? 0), ducats: it.ducats, rank: kind === 'arcane' ? 0 : undefined, seenAt: Date.now(), source: 'manual' }, existing ? entryKey(existing.name, existing.rank) : undefined)
    setQ('')
  }
  return (
    <div className="inv-add">
      <input type="search" placeholder="Add an item by name…" value={q} onChange={(e) => setQ(e.target.value)} spellCheck={false} />
      <input type="number" min={1} value={count} onChange={(e) => setCount(e.target.value)} aria-label="Amount to add" />
      {hits.length ? (
        <div className="inv-hits">
          {hits.map((it) => (
            <button type="button" key={it.slug} className="inv-hit" onClick={() => add(it.slug)}>
              <ItemImage name={it.name} src={thumbUrl(it)} size={20} /> {it.name}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}

/** Needs no world state, so it works when the world state API is down. */
async function startScan(say: (m: string | null) => void) {
  say(null)
  try {
    const s = await invoke<InventoryStatus>('inventory_scan_mode', { enabled: true })
    status = s
    priceRun++
    invoke('inventory_overlay_hide').catch(() => {})
    setScan({ on: true, startedAt: Date.now(), endedAt: null, pages: 0 })
  } catch (e) {
    say(String(e))
  }
}

async function stopScan(index: MarketIndex | null) {
  try {
    status = await invoke<InventoryStatus>('inventory_scan_mode', { enabled: false })
  } catch {
    // Stopped here either way.
  }
  if (scan) setScan({ ...scan, on: false, endedAt: Date.now() })
  await loadEntries()
  // Now the prices for everything the scan found.
  void fetchPrices(requestsFor(entries, index), ++priceRun)
}

/** The table's rows before the first background draw. */
const NO_ROWS: Row[] = []
const NO_ENTRIES: Entry[] = []

/** "Show missing" on or off. */
const MISSING_KEY = 'invShowMissing'

/** The sub-tab last open. */
const TAB_KEY = 'invTab'

/** Rows shown before the table scrolls inside its own box. */
const SCROLL_ROWS = 25
/** A row's height in px until one has been measured (one line, 28 px picture). */
const ROW_GUESS = 37
/** Extra rows drawn above and below the visible ones, so a fast wheel never shows a gap. */
const OVERSCAN = 12

const MemoListings = memo(Listings)

function SpacerRow({ height, cols }: { height: number; cols: number }) {
  return (
    <tr className="inv-spacer" aria-hidden>
      <td colSpan={cols} style={{ height }} />
    </tr>
  )
}

/**
 * Which rows of a long table to draw: the ones in its scroll box plus OVERSCAN either side, with
 * spacer rows standing in for the rest so the scrollbar stays true. Redraws only when the window
 * moves by a few rows, not on every scrolled pixel.
 */
function useRowWindow(ref: RefObject<HTMLDivElement | null>, count: number, on: boolean) {
  const [top, setTop] = useState(0)
  const [rowH, setRowH] = useState(ROW_GUESS)
  const frame = useRef(0)
  const measured = useRef(false)
  /** Where the box was last scrolled to, so nothing has to ask the webview (which lays the page out to answer). */
  const lastTop = useRef(0)
  const step = Math.max(1, Math.floor(OVERSCAN / 2))
  const onScroll = () => {
    if (!on || frame.current) return
    frame.current = requestAnimationFrame(() => {
      frame.current = 0
      const el = ref.current
      if (!el) return
      // Measure a real row the first time the table scrolls (fonts and scaling differ between
      // machines). Not before: reading a size makes the webview lay the page out on the spot.
      let unit = rowH
      if (!measured.current) {
        measured.current = true
        const h = el.querySelector<HTMLTableRowElement>('tbody tr:not(.inv-spacer)')?.offsetHeight
        if (h && Math.abs(h - rowH) > 0.5) setRowH((unit = h))
      }
      // Snap to a few rows so small scrolls don't redraw.
      lastTop.current = el.scrollTop
      const at = Math.floor(lastTop.current / unit / step) * step
      setTop((t) => (t === at ? t : at))
    })
  }
  useEffect(() => () => cancelAnimationFrame(frame.current), [])
  // A shorter list (a filter, a search) can leave the box scrolled past its end: the browser
  // pulls it back and fires a scroll event, which moves the window. Until then keep the window
  // inside the list.
  if (!on) return { first: 0, last: count, before: 0, after: 0, onScroll }
  const first = Math.max(0, Math.min(top, Math.max(0, count - SCROLL_ROWS)) - OVERSCAN)
  const last = Math.min(count, top + SCROLL_ROWS + OVERSCAN + step)
  return { first, last, before: first * rowH, after: (count - last) * rowH, onScroll }
}

export function InventorySection(ctx: Pick<DashCtx, 'settings' | 'now' | 'updateSettings'>) {
  const { index } = useMarketIndex()
  const store = useStore()
  useAccount()
  const selling = useSelling()
  const listedByItem = useMemo(() => sellOrdersByItem(selling.orders), [selling.orders])
  const [tab, setTabState] = useState<Tab>(() => {
    const saved = localStorage.getItem(TAB_KEY)
    // A sub-tab that no longer exists opens Market instead of an empty table.
    return saved === 'all' || CATEGORIES.some((c) => c.id === saved) ? (saved as Tab) : 'market'
  })
  const setTab = (t: Tab) => {
    setTabState(t)
    try {
      localStorage.setItem(TAB_KEY, t)
    } catch {
      // Only remembered for this session then.
    }
  }
  // Forget works on what the backend saves by kind: everything, or one of its kinds.
  const forgetKind: Kind | 'all' | null = tab === 'all' ? 'all' : KINDS.some((k) => k.id === tab) ? (tab as Kind) : null
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<SortKey>('total')
  const [flip, setFlip] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [confirmClear, setConfirmClear] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [importText, setImportText] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  const enabled = ctx.settings.invWatch ?? true

  // Everything below (prices included) is worked out from the saved list in the background on the first draw
  // (React does it in small slices), so opening the tab shows it at once and never blocks.
  const listed = useDeferredValue(store.entries, NO_ENTRIES)
  // Prices for everything saved, refreshed every three hours while the tab is open.
  const reqKeyList = useMemo(() => requestsFor(listed, index).map(reqKey).sort().join(','), [listed, index])
  useEffect(() => {
    if (!index || !reqKeyList) return
    const run = ++priceRun
    // After the tab is on screen: the first look at the price cache isn't part of opening it.
    const first = window.setTimeout(() => void fetchPrices(requestsFor(entries, index), run), 0)
    const timer = window.setInterval(() => void fetchPrices(requestsFor(entries, index), ++priceRun), PRICE_MAX_AGE)
    return () => {
      window.clearTimeout(first)
      window.clearInterval(timer)
    }
  }, [index, reqKeyList])

  // New prices redraw the table in the background too.
  const priced = useDeferredValue(version)
  const rows = useMemo(() => buildRows(listed, index, store.live, store.daily), [listed, index, priced])
  const scannedCount = store.scan ? store.entries.filter((e) => readInScan(e, store.scan)).length : 0
  // Sorted once per change, not on every tick of the clock.
  const inThisTab = useMemo(() => rows.filter((r) => inTab(r, tab)), [rows, tab])
  // Prices, plat totals and Sell buttons belong to the Market sub-tab; the others list what you own.
  const prices = tab === 'market'
  const sortBy: SortKey = !prices && (sort === 'plat' || sort === 'total' || sort === 'dpp') ? 'name' : sort
  // "Show missing": what gives mastery and no scan has seen, listed after what you own.
  const [showMissing, setShowMissingState] = useState(() => localStorage.getItem(MISSING_KEY) === '1')
  const setShowMissing = (on: boolean) => {
    setShowMissingState(on)
    try {
      localStorage.setItem(MISSING_KEY, on ? '1' : '0')
    } catch {
      // Only remembered for this session then.
    }
  }
  const missing = useMemo(() => (listed === NO_ENTRIES ? NO_ROWS : missingRows(listed)), [listed])
  const missingHere = useMemo(() => (prices ? [] : missing.filter((r) => inTab(r, tab))), [missing, tab, prices])
  const masterableTab = tab === 'all' || MASTERABLES.some((m) => m.cat === tab)
  const shown = useMemo(() => {
    const owned = sortRows(filterRows(inThisTab, 'all', query), sortBy, flip)
    return showMissing && missingHere.length ? [...owned, ...sortRows(filterRows(missingHere, 'all', query), 'name', false)] : owned
  }, [inThisTab, query, sortBy, flip, showMissing, missingHere])
  const t = useMemo(() => totals(inThisTab), [inThisTab])
  // "5m ago" changes once a minute: the rows don't redraw every second.
  const minute = Math.floor(ctx.now / 60_000) * 60_000
  // Only the rows in view (and a screenful either side) are drawn: the table scrolls inside a
  // 25-row box, so a big inventory costs the same to open as a small one.
  const wrapRef = useRef<HTMLDivElement>(null)
  // The table is drawn just after the rest of the tab, in the background: React draws it in
  // small slices, so the window stays responsive while a big inventory opens.
  const tableRows = useDeferredValue(shown, NO_ROWS)
  const listingsReady = useDeferredValue(true, false)
  const win = useRowWindow(wrapRef, tableRows.length, tableRows.length > SCROLL_ROWS)
  const counts = useMemo(() => tabCounts(rows), [rows])

  const pickSort = (k: SortKey) => {
    if (k === sort) setFlip((f) => !f)
    else {
      setSort(k)
      setFlip(false)
    }
  }

  const doImport = (text: string, replace: boolean) => {
    const { entries: list, unknown } = fromCsv(text, index, Date.now())
    if (!list.length) {
      setMessage('No rows with an item name and an amount were found.')
      return
    }
    invoke<Entry[]>('inventory_import', { entries: list, replace })
      .then((all) => {
        setEntries(all)
        setImportOpen(false)
        setImportText('')
        setMessage(`Imported ${list.length} rows${unknown.length ? `; not on warframe.market: ${unknown.slice(0, 5).join(', ')}${unknown.length > 5 ? '…' : ''}` : ''}.`)
      })
      .catch((e) => setMessage(String(e)))
  }

  const copyCsv = () => {
    navigator.clipboard
      .writeText(toCsv(shown))
      .then(() => setMessage(`Copied ${shown.length} rows as CSV.`))
      .catch((e) => setMessage(`Could not copy: ${String(e)}`))
  }

  const clear = () => {
    if (!forgetKind) return
    invoke<Entry[]>('inventory_clear', { kind: forgetKind === 'all' ? null : forgetKind })
      .then(setEntries)
      .catch((e) => setMessage(String(e)))
    setConfirmClear(false)
  }

  const note = (
    <span className="plat-status">
      <label className="plat-toggle" title="Read the game's inventory screens as you scroll them">
        <input type="checkbox" checked={enabled} onChange={(e) => ctx.updateSettings((s) => ({ ...s, invWatch: e.target.checked }))} />
        Watch
      </label>
      <label className="plat-toggle" title="Show prices over the tiles in the game">
        <input type="checkbox" checked={ctx.settings.invOverlay ?? true} onChange={(e) => ctx.updateSettings((s) => ({ ...s, invOverlay: e.target.checked }))} />
        In-game prices
      </label>
      {store.scan?.on ? (
        <>
          <button type="button" className="refresh inv-stop" onClick={() => void stopScan(index)} title="Stop scanning; prices are fetched again">
            Stop scan
          </button>
          <span className="inv-scanning" role="status">
            <span className="inv-scanning-dot" aria-hidden />
            Scanning · {store.scan.pages} page{store.scan.pages === 1 ? '' : 's'} · {scannedCount} item{scannedCount === 1 ? '' : 's'}
          </span>
        </>
      ) : (
        <button type="button" className="refresh" onClick={() => void startScan(setMessage)} title="Read your inventory as you scroll through it in the game, with nothing else going on">
          Scan now
        </button>
      )}
    </span>
  )

  const st = store.status
  const pausedFor = store.pricing.pausedUntil ? Math.max(0, Math.round((store.pricing.pausedUntil - ctx.now) / 1000)) : 0

  return (
    <Section id="inventory" title="Inventory" icon="plat" note={note}>
      <p className="muted small plat-intro">
        Open Inventory from the Escape menu and choose Sell (Prime parts, Mods, Arcanes or Relics), or Void Relics or Arcanes in your Orbiter, and scroll through: each page is
        read once it stops moving and added here, and prices show over the tiles in the game. You scroll; the app only reads the picture. Prices: the cheapest online seller on
        warframe.market (PC), relics intact, mods and arcanes unranked unless maxed. Click a name to open it on warframe.market; the arrow opens its wiki page; type in Amount to fix a count; press Sell to list it on warframe.market.
      </p>
      <div className="relic-status small">
        {!enabled ? (
          <span className="muted">Not watching. Tick Watch to read inventory screens as you scroll them, or use Scan now.</span>
        ) : store.statusError ? (
          <span className="status-warn">{store.statusError}</span>
        ) : st?.note ? (
          <span className="status-warn">{st.note}</span>
        ) : st ? (
          <span className="muted">Watching for inventory screens</span>
        ) : (
          <span className="muted">Starting…</span>
        )}
        {store.lastPage ? (
          <>
            {' · '}
            <PageNote p={store.lastPage} now={ctx.now} />
          </>
        ) : null}
      </div>
      <p className={`small inv-scan-help${store.scan?.on ? ' on' : ''}`}>
        {store.scan?.on ? (
          <>
            <b>Scanning.</b> In the game, open Inventory from the Escape menu and choose Sell, then go through Prime parts, Mods, Arcanes and Relics (and Void Relics or Arcanes
            in your Orbiter): scroll a page, stop for a moment, scroll on. Each page is read the moment it stands still. Price checks and the in-game labels wait until you press
            Stop scan, so every turn goes to reading. Items this scan has read get a green <span className="inv-scanned">✓</span>.
          </>
        ) : (
          <>
            <b>Scan now</b> builds up your inventory: press it, then scroll through your inventory screens in the game and press Stop scan here when you are done. Prices are
            checked after. {store.scan?.endedAt ? <>Items the last scan read have a green <span className="inv-scanned">✓</span>.</> : null}
          </>
        )}
      </p>
      {message ? <p className="small inv-message">{message}</p> : null}

      <div className="inv-stats">
        <div className="inv-stat">
          <b>{t.items}</b>
          <span>items · {t.pieces} pieces</span>
        </div>
        {prices ? (
        <div className="inv-stat">
          <b className="plat">{t.plat.toLocaleString()} p</b>
          <span>{t.unpriced ? `${t.unpriced} still to price` : 'every piece at cheapest online'}</span>
        </div>
        ) : null}
        <div className="inv-stat">
          <b className="ducats">{t.ducats.toLocaleString()}</b>
          <span>ducats if all traded to Baro</span>
        </div>
        {prices ? (
        <div className="inv-stat">
          <b>{store.pricing.pending ? `${store.pricing.pending} left` : 'Up to date'}</b>
          <span>
            {store.pricing.error ? <span className="status-warn">{store.pricing.error}</span> : pausedFor ? `warframe.market asked to slow down: ${pausedFor} s` : 'prices, 2.5 a second at most'}
          </span>
        </div>
        ) : null}
      </div>

      <div className="inv-bar">
        <span className="inv-tabs" role="group" aria-label="Show">
          <span title="Everything that can be sold on warframe.market">
            <Chip active={tab === 'market'} onClick={() => setTab('market')} count={counts.get('market') ?? 0}>
              Market
            </Chip>
          </span>
          <Chip active={tab === 'all'} onClick={() => setTab('all')} count={rows.length}>
            All
          </Chip>
          {CATEGORIES.map((c) => (
            <span key={c.id} className={counts.get(c.id) ? undefined : 'inv-tab-empty'}>
              <Chip active={tab === c.id} onClick={() => setTab(c.id)} count={counts.get(c.id) ?? 0}>
                {c.label}
              </Chip>
            </span>
          ))}
        </span>
        {!prices && masterableTab ? (
          <label className="plat-toggle inv-missing-toggle" title="Also list the Warframes, weapons, companions and Archwing gear that give mastery and that no scan has seen in your inventory">
            <input type="checkbox" checked={showMissing} onChange={(e) => setShowMissing(e.target.checked)} />
            Show missing{missingHere.length ? ` (${missingHere.length})` : ''}
          </label>
        ) : null}
        <input className="inv-search" type="search" placeholder="Search items…" value={query} onChange={(e) => setQuery(e.target.value)} spellCheck={false} />
      </div>

      {showMissing && !prices && masterableTab ? (
        <p className="muted small inv-missing-note">
          Missing means no scan has seen it in your inventory: scan each Arsenal picker (Warframe, Primary, Secondary, Melee, companions, Archwing) to fill this in. Something you sold
          or fed to the Helminth still counts for mastery but shows here, and a few items the scanner can't read yet may show as missing too. List: WFCD warframe-items, from
          Digital Extremes' public export.
        </p>
      ) : null}
      {store.entries.length === 0 && !(showMissing && missingHere.length) ? (
        <Empty>Nothing saved yet. Press Scan now and scroll through your inventory screens in the game, or add items below.</Empty>
      ) : (
        <div ref={wrapRef} className={`inv-wrap${tableRows.length > SCROLL_ROWS ? ' inv-scroll' : ''}`} onScroll={win.onScroll}>
          <table className={`inv-table inv-main${prices ? '' : ' inv-noprice'}`}>
            {/* Fixed column widths: only the rows in view are drawn, so widths taken from the
                content would shift as the table scrolls. */}
            <colgroup>
              <col className="c-item" />
              <col className="c-amount" />
              <col className="c-ducats" />
              {prices ? (
                <>
                  <col className="c-plat" />
                  <col className="c-total" />
                  <col className="c-dpp" />
                  <col />
                  <col className="c-market" />
                </>
              ) : (
                <col />
              )}
              <col className="c-del" />
            </colgroup>
            <thead>
              <tr>
                <SortHead id="name" label="Item" sort={sortBy} flip={flip} setSort={pickSort} />
                <SortHead id="count" label="Amount" sort={sortBy} flip={flip} setSort={pickSort} num />
                <SortHead id="ducats" label="Ducats each" sort={sortBy} flip={flip} setSort={pickSort} num />
                {prices ? (
                  <>
                    <SortHead id="plat" label="Plat each" sort={sortBy} flip={flip} setSort={pickSort} num />
                    <SortHead id="total" label="Total plat" sort={sortBy} flip={flip} setSort={pickSort} num />
                    <SortHead id="dpp" label="Ducats per plat" sort={sortBy} flip={flip} setSort={pickSort} num />
                    <th>Price</th>
                    <th title="warframe.market">Market</th>
                  </>
                ) : (
                  <th>Seen</th>
                )}
                <th aria-label="Remove" />
              </tr>
            </thead>
            <tbody>
              {win.before ? <SpacerRow height={win.before} cols={prices ? 9 : 5} /> : null}
              {tableRows.slice(win.first, win.last).map((r) => (
                <InvRow key={r.key} row={r} now={minute} listed={r.item?.id ? listedByItem.get(r.item.id) : undefined} signedIn={!!selling.account?.signedIn} scanned={readInScan(r.entry, store.scan)} prices={prices} />
              ))}
              {win.after ? <SpacerRow height={win.after} cols={prices ? 9 : 5} /> : null}
            </tbody>
          </table>
          {shown.length === 0 && listed !== NO_ENTRIES ? (
            <Empty>
              {query
                ? 'No saved items match.'
                : tab === 'market'
                  ? 'Nothing that can be sold yet. Press Scan now and scroll through your inventory in the game.'
                  : 'Nothing here yet. Press Scan now and scroll through this part of your inventory in the game.'}
            </Empty>
          ) : null}
        </div>
      )}

      <div className="inv-tools">
        <AddItem index={index} />
        <button type="button" className="refresh" onClick={copyCsv} disabled={!shown.length}>
          Copy as CSV
        </button>
        <button type="button" className="refresh" onClick={() => setImportOpen((o) => !o)}>
          Import CSV…
        </button>
        {!forgetKind ? null : confirmClear ? (
          <span className="inv-confirm">
            <span className="small">Forget {forgetKind === 'all' ? 'everything' : `all ${KINDS.find((k) => k.id === forgetKind)?.plural}`}?</span>
            <button type="button" className="refresh danger" onClick={clear}>
              Forget
            </button>
            <button type="button" className="refresh" onClick={() => setConfirmClear(false)}>
              Keep
            </button>
          </span>
        ) : (
          <button type="button" className="refresh" onClick={() => setConfirmClear(true)} disabled={!t.items} title="Forget the saved amounts, to scan them again from scratch">
            {forgetKind === 'all' ? 'Forget all…' : `Forget ${KINDS.find((k) => k.id === forgetKind)?.plural}…`}
          </button>
        )}
      </div>
      {importOpen ? (
        <div className="inv-import">
          <p className="muted small">
            Paste CSV or pick a file: a column for the item's name and one for the amount (headers like Item and Amount; Rank for arcanes). Copy as CSV writes the same layout.
          </p>
          <textarea value={importText} onChange={(e) => setImportText(e.target.value)} rows={6} placeholder={'Item,Amount\nAxi A22 Relic,2\nArcane Energize,3'} spellCheck={false} />
          <div className="inv-import-buttons">
            <input
              ref={fileRef}
              type="file"
              accept=".csv,.txt,text/csv,text/plain"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) void f.text().then(setImportText)
                e.target.value = ''
              }}
            />
            <button type="button" className="refresh" onClick={() => fileRef.current?.click()}>
              Choose file…
            </button>
            <button type="button" className="refresh" disabled={!importText.trim()} onClick={() => doImport(importText, false)}>
              Add to inventory
            </button>
            <button type="button" className="refresh" disabled={!importText.trim()} onClick={() => doImport(importText, true)}>
              Replace inventory
            </button>
          </div>
        </div>
      ) : null}
      {/* Your warframe.market listings are part of the Market sub-tab. */}
      {prices && listingsReady ? <MemoListings index={index} entries={store.entries} /> : null}
      <SellDialog />
      <p className="muted small plat-credit">
        Prices: warframe.market; daily averages for Prime parts: WFCD. Screens are read on this computer and no picture leaves it. Warframe keeps your inventory on DE's servers, so
        this list is only what you have scrolled past; Forget a kind and scroll it again to start over. Not affiliated with warframe.market or Digital Extremes.
      </p>
    </Section>
  )
}
