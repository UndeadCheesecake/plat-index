import { invoke } from '@tauri-apps/api/core'
import { useEffect, useRef, useState } from 'react'

// warframe.market prices for the Plat Farm tab. The Rust side does the fetching, keeps to the
// site's rate limit and caches prices for an hour (see src-tauri/src/market.rs); this side asks in
// small batches so rows fill in as prices arrive.

export interface MarketItem {
  /** warframe.market's id: own orders name their item by it. */
  id?: string
  slug: string
  name: string
  gameRef?: string
  maxRank?: number
  ducats?: number
  thumb?: string
  tags: string[]
}

export interface Price {
  sell: number | null
  sellMedian: number | null
  buy: number | null
  sellers: number
  fetchedAt: number
  /** Trades closed on warframe.market in the last 24 hours (every rank); null when unknown. */
  sold24h?: number | null
  volumeAt?: number
}

interface PriceAnswer {
  prices: Record<string, Price>
  pausedUntil: number | null
  error: string | null
  pending: number
}

export const MARKET_ASSETS = 'https://warframe.market/static/assets/'

export function marketPage(slug: string): string {
  return `https://warframe.market/items/${slug}`
}

export function thumbUrl(item: MarketItem | undefined): string[] {
  return item?.thumb ? [MARKET_ASSETS + item.thumb] : []
}

/** Names compared loosely: case, spaces and punctuation don't matter ("Spring-Loaded Blade"). */
export function nameKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '')
}

export interface MarketIndex {
  items: MarketItem[]
  bySlug: Map<string, MarketItem>
  byName: Map<string, MarketItem>
  byRef: Map<string, MarketItem>
  byId: Map<string, MarketItem>
}

export function indexItems(items: MarketItem[]): MarketIndex {
  const byName = new Map<string, MarketItem>()
  const byRef = new Map<string, MarketItem>()
  for (const it of items) {
    byName.set(nameKey(it.name), it)
    if (it.gameRef) byRef.set(it.gameRef.toLowerCase(), it)
  }
  const byId = new Map<string, MarketItem>()
  for (const it of items) if (it.id) byId.set(it.id, it)
  return { items, bySlug: new Map(items.map((i) => [i.slug, i])), byName, byRef, byId }
}

/**
 * The market item for a game item: by its game path when there is one (Baro's stock has
 * "/Lotus/StoreItems/..." paths), otherwise by name. Undefined when it isn't traded on the market.
 */
export function findItem(index: MarketIndex | null, name: string | undefined, uniqueName?: string): MarketItem | undefined {
  if (!index) return undefined
  if (uniqueName) {
    const ref = uniqueName.replace('/StoreItems/', '/').toLowerCase()
    const hit = index.byRef.get(ref)
    if (hit) return hit
  }
  if (!name) return undefined
  return index.byName.get(nameKey(name)) ?? index.byName.get(nameKey(`${name} Set`)) ?? index.byName.get(nameKey(`${name} Relic`))
}

/** Up to `limit` items whose name contains every word typed, shortest names first. */
export function searchItems(index: MarketIndex | null, query: string, limit = 8): MarketItem[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!index || words.length === 0) return []
  return index.items
    .filter((it) => {
      const n = it.name.toLowerCase()
      return words.every((w) => n.includes(w))
    })
    .sort((a, b) => a.name.length - b.name.length || a.name.localeCompare(b.name))
    .slice(0, limit)
}

/** Fewer trades than this a day makes an item a slow seller, hidden unless asked for. */
export const SLOW_SELLER = 5

/** True when the item is known to sell fewer than SLOW_SELLER a day. Unknown counts are not slow. */
export function isSlow(p: Price | undefined): boolean {
  return typeof p?.sold24h === 'number' && p.sold24h < SLOW_SELLER
}

/** What the market wants priced: unranked mods and arcanes, intact relics. */
export function priceRequest(it: MarketItem): { slug: string; ranked: boolean; subtype?: string } {
  return { slug: it.slug, ranked: (it.maxRank ?? 0) > 0, subtype: it.tags.includes('relic') ? 'intact' : undefined }
}

/**
 * What a row shows and sorts by, and what every plat-per-run, per-standing, per-Aya and Vosfor figure
 * uses: the cheapest seller who is online now, the price you could sell at without waiting.
 */
export function priceValue(p: Price | undefined): number | null {
  return p ? (p.sell ?? null) : null
}

// ---------------------------------------------------------------- item list

let indexPromise: Promise<MarketIndex> | null = null

function loadIndex(): Promise<MarketIndex> {
  if (!indexPromise) {
    indexPromise = invoke<MarketItem[]>('market_items').then(indexItems)
    // A failed load is tried again the next time someone asks.
    indexPromise.catch(() => (indexPromise = null))
  }
  return indexPromise
}

export function useMarketIndex(): { index: MarketIndex | null; error: string | null } {
  const [index, setIndex] = useState<MarketIndex | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    loadIndex()
      .then((i) => alive && setIndex(i))
      .catch((e) => alive && setError(String(e)))
    return () => {
      alive = false
    }
  }, [])
  return { index, error }
}

// ---------------------------------------------------------------- prices

/** Prices already fetched or read from the saved cache, shared by every view so a tab switch shows them at once. */
const known = new Map<string, Price>()
const BATCH = 12
const MINUTE = 60e3
/** Matches the backend: prices are fetched again after three hours, sales counts after twelve. */
export const PRICE_MAX_AGE = 180 * MINUTE
const PRICE_MIN_AGE = 10 * MINUTE
const VOLUME_MAX_AGE = 720 * MINUTE

export interface PriceState {
  prices: Map<string, Price>
  loading: boolean
  pausedUntil: number | null
  error: string | null
  refresh: () => void
}

/** Which slugs still need asking for: their price (first pass) or their sales count (second pass). */
export function needsFetch(slugs: string[], have: Map<string, Price>, now: number, pass: 'price' | 'volume', force = false): string[] {
  const maxAge = force ? PRICE_MIN_AGE : PRICE_MAX_AGE
  return slugs.filter((slug) => {
    const p = have.get(slug)
    if (!p || now - p.fetchedAt >= maxAge) return pass === 'price' || !p
    return pass === 'volume' && now - (p.volumeAt ?? 0) >= VOLUME_MAX_AGE
  })
}

/**
 * Prices for the given items. Saved prices show at once, however old; only items older than three
 * hours are fetched, every price first and the slower sales counts after, so the whole list fills
 * in before any count is asked for. Asks again every three hours while the view is open.
 */
export function usePrices(items: MarketItem[]): PriceState {
  const [, setTick] = useState(0)
  const [loading, setLoading] = useState(false)
  const [pausedUntil, setPausedUntil] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [round, setRound] = useState({ n: 0, force: false })
  const key = items.map((i) => i.slug).join(',')
  const itemsRef = useRef(items)
  itemsRef.current = items

  useEffect(() => {
    let alive = true
    const list = itemsRef.current
    if (list.length === 0) return
    const bySlug = new Map(list.map((it) => [it.slug, it]))
    ;(async () => {
      // Whatever was saved last time shows before anything is fetched.
      const unknown = list.filter((it) => !known.has(it.slug)).map((it) => it.slug)
      if (unknown.length) {
        try {
          const saved = await invoke<Record<string, Price>>('market_cached', { slugs: unknown })
          for (const [slug, p] of Object.entries(saved)) if (!known.has(slug)) known.set(slug, p)
          if (alive) setTick((t) => t + 1)
        } catch {
          // No saved prices: they are fetched below.
        }
      }
      setError(null)
      let stop = false
      for (const pass of ['price', 'volume'] as const) {
        const force = round.force && pass === 'price'
        // Never-priced items first, then the oldest, so a new list shows something everywhere quickly.
        const todo = needsFetch(list.map((it) => it.slug), known, Date.now(), pass, force).sort(
          (a, b) => (known.get(a)?.fetchedAt ?? 0) - (known.get(b)?.fetchedAt ?? 0),
        )
        if (todo.length && alive) setLoading(true)
        for (let i = 0; i < todo.length && alive && !stop; i += BATCH) {
          const batch = todo.slice(i, i + BATCH).map((slug) => priceRequest(bySlug.get(slug)!))
          // The backend fetches a few requests per call; ask again until this batch is done.
          for (let tries = 0; tries < 4 && alive; tries++) {
            try {
              const answer = await invoke<PriceAnswer>('market_prices', { items: batch, force: force && tries === 0, volume: pass === 'volume' })
              for (const [slug, p] of Object.entries(answer.prices)) known.set(slug, p)
              if (!alive) return
              setTick((t) => t + 1)
              setPausedUntil(answer.pausedUntil)
              if (answer.error) setError(answer.error)
              if (answer.pausedUntil || answer.error) stop = true
              if (stop || answer.pending === 0) break
            } catch (e) {
              if (alive) setError(String(e))
              stop = true
              break
            }
          }
        }
      }
      if (alive) setLoading(false)
    })()
    const timer = window.setTimeout(() => alive && setRound((r) => ({ n: r.n + 1, force: false })), PRICE_MAX_AGE)
    return () => {
      alive = false
      window.clearTimeout(timer)
    }
  }, [key, round])

  return {
    prices: known,
    loading,
    pausedUntil,
    error,
    refresh: () => setRound((r) => ({ n: r.n + 1, force: true })),
  }
}

/**
 * Prices for a few items right now, in one backend call, without sales counts: for the relic
 * reward screen, where a second request per item would only slow the answer down. Items priced
 * within the hour cost no request; the rest are fetched 2.5 a second, like everywhere else.
 */
export async function pricesNow(items: MarketItem[]): Promise<Map<string, Price>> {
  const out = new Map<string, Price>()
  if (items.length === 0) return out
  const answer = await invoke<PriceAnswer>('market_prices', { items: items.map(priceRequest), volume: false })
  for (const [slug, p] of Object.entries(answer.prices)) {
    known.set(slug, p)
    out.set(slug, p)
  }
  return out
}

export interface PrimePrice {
  name: string
  /** Average of recent trades, in platinum. */
  plat: number
  /** Trades yesterday and so far today. */
  volume: number
}

let primePromise: Promise<Map<string, PrimePrice>> | null = null
let primeAt = 0

/**
 * Daily average prices of every Prime part, from one cached request (WFCD's list, built from
 * warframe.market statistics). Instant, but a day behind; live prices replace them as they arrive.
 */
export function primePrices(): Promise<Map<string, PrimePrice>> {
  if (!primePromise || Date.now() - primeAt > 6 * 3_600_000) {
    primeAt = Date.now()
    primePromise = invoke<{ prices: PrimePrice[] }>('prime_prices').then((a) => new Map(a.prices.map((p) => [nameKey(p.name), p])))
    primePromise.catch(() => (primePromise = null))
  }
  return primePromise
}
