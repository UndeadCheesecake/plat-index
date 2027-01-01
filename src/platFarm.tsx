import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { isLive, splitNode } from './format'
import { ItemImage } from './images'
import { openExternal } from './links'
import { PRICE_MAX_AGE, SLOW_SELLER, findItem, isSlow, marketPage, priceValue, searchItems, thumbUrl, useMarketIndex, usePrices, type MarketIndex, type MarketItem, type Price } from './market'
import { farmRows, runEarnings, type FarmRow } from './farmRuns'
import { PLAT_FARMS } from './platFarmData'
import type { DashCtx } from './panels'
import { UiIcon } from './icons'
import { SABOTAGE_TIERS, MIN_BIG_HIT, SPY_TIERS, notWorthCard, spyEarnings, spyRows, type Rotation, type SpyRow, type SpyTier } from './spy'
import {
  ARCANES,
  DEFAULT_SYNDICATES,
  LOID,
  SYNDICATES,
  ayaRows,
  dissolveRows,
  packValues,
  syndicateRows,
  vosforPlat,
  type AyaRow,
  type DissolveRow,
  type PackValue,
  type Syndicate,
} from './platSources'
import { Empty, Section } from './ui'
import { WikiButton, WikiNode, WikiTerm, WikiText } from './wiki'

interface Group {
  id: string
  title: string
  where: string
  items: MarketItem[]
  /** Names from the list that warframe.market doesn't trade. */
  missing: number
  removable?: boolean
  /** Farms with a drop table: what one run gives, shown when the card's toggle is on. */
  run?: { label: string; toggle: string; rows: FarmRow[]; on: boolean }
}

function ago(ms: number): string {
  const m = Math.round(ms / 60_000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  return `${Math.round(m / 60)} h ago`
}

function resolve(index: MarketIndex | null, names: { name?: string; uniqueName?: string }[]): { items: MarketItem[]; missing: number } {
  const items: MarketItem[] = []
  let missing = 0
  for (const n of names) {
    const it = findItem(index, n.name, n.uniqueName)
    if (it && !items.some((x) => x.slug === it.slug)) items.push(it)
    else if (!it) missing++
  }
  return { items, missing }
}

/** Every farm card, in order: Baro (while he is here), the player's own list, then the farms. */
export function platGroups(ctx: DashCtx, index: MarketIndex | null): Group[] {
  const groups: Group[] = []
  const baro = ctx.ws.voidTrader
  if (baro && isLive(baro, ctx.now) && baro.inventory?.length) {
    const r = resolve(index, baro.inventory.map((i) => ({ name: i.item, uniqueName: i.uniqueName })))
    groups.push({ id: 'baro', title: `${baro.character ?? "Baro Ki'Teer"}'s stock`, where: 'Bought for ducats this weekend, sold for platinum', ...r })
  }
  const mine = (ctx.settings.platWatch ?? []).map((slug) => index?.bySlug.get(slug)).filter((x): x is MarketItem => Boolean(x))
  groups.push({ id: 'mine', title: 'My list', where: 'Items you added', items: mine, missing: 0, removable: true })
  for (const farm of PLAT_FARMS) {
    const list = resolve(index, farm.items.map((name) => ({ name })))
    if (farm.run && (ctx.settings.platRuns ?? []).includes(farm.id)) {
      const rows = farmRows(farm, index)
      const items = [...new Map(rows.map((r) => [r.item.slug, r.item])).values()]
      groups.push({ id: farm.id, title: farm.title, where: farm.where, items, missing: 0, run: { label: farm.run.label, toggle: farm.run.toggle, rows, on: true } })
    } else if (farm.run) {
      groups.push({ id: farm.id, title: farm.title, where: farm.where, ...list, run: { label: farm.run.label, toggle: farm.run.toggle, rows: [], on: false } })
    } else groups.push({ id: farm.id, title: farm.title, where: farm.where, ...list })
  }
  return groups
}

function PriceCell({ price, extra }: { price: Price | undefined; extra?: ReactNode }) {
  if (!price) return <span className="muted">…</span>
  const value = priceValue(price)
  const sold = typeof price.sold24h === 'number' ? <span className={isSlow(price) ? 'status-warn small' : 'muted small'}> · {price.sold24h} sold in 24 h</span> : null
  if (value === null) return <><span className="muted">no one online selling</span>{sold}</>
  return (
    <>
      <span className="plat">{value} p</span>
      {extra}
      <span className="muted small">
        {price.sellMedian !== null && price.sellMedian !== value ? ` · most at ${price.sellMedian} p` : ''}
        {price.buy !== null ? ` · buying at ${price.buy} p` : ''}
      </span>
      {sold}
    </>
  )
}

function ItemRow(props: { item: MarketItem; price: Price | undefined; tag?: ReactNode; extra?: ReactNode; onRemove?: () => void }) {
  const it = props.item
  return (
    <li>
      <button type="button" className="stock-row" title={`Open ${it.name} on warframe.market`} onClick={() => openExternal(marketPage(it.slug))}>
        <ItemImage name={it.name} src={thumbUrl(it)} size={34} />
        <span className="stock-name">
          <span className="stock-title">
            {it.name}
            {props.tag}
            {it.maxRank ? <span className="muted small"> · unranked</span> : null}
          </span>
          <span className="stock-price">
            <PriceCell price={props.price} extra={props.extra} />
            {it.ducats ? <span className="ducats small"> · {it.ducats} ducats</span> : null}
          </span>
        </span>
      </button>
      <WikiButton name={it.name} />
      {props.onRemove ? (
        <button type="button" className="icon-btn stock-wiki" onClick={props.onRemove} title={`Remove ${it.name}`} aria-label={`Remove ${it.name} from my list`}>
          <UiIcon name="close" size={14} />
        </button>
      ) : null}
    </li>
  )
}

function SlowNote({ hidden }: { hidden: number }) {
  return hidden ? <p className="muted small plat-slow-note">{hidden} slow seller{hidden === 1 ? '' : 's'} hidden</p> : null
}

function GroupCard(props: {
  group: Group
  prices: Map<string, Price>
  showSlow: boolean
  onRemove?: (slug: string) => void
  onToggle?: (id: string) => void
  children?: ReactNode
}) {
  const { group, prices } = props
  // Your own list always shows everything you added.
  const keep = (it: MarketItem) => props.showSlow || group.removable || !isSlow(prices.get(it.slug))
  const shown = group.items.filter(keep)
  // Dearest first, items without a price last.
  const rows = shown.sort((a, b) => (priceValue(prices.get(b.slug)) ?? -1) - (priceValue(prices.get(a.slug)) ?? -1))
  const best = rows.length ? priceValue(prices.get(rows[0].slug)) : null
  return (
    <div className="vendor-card plat-card">
      <div className="vendor-head">
        <h3>
          <WikiText text={group.title} />
          {best !== null ? <span className="muted"> · up to {best} p</span> : null}
        </h3>
        <RunToggle group={group} onToggle={props.onToggle} />
      </div>
      <p className="muted small plat-where"><WikiText text={group.where} /></p>
      {props.children}
      {rows.length === 0 ? (
        <Empty>{group.removable ? 'Search above to add items you want to watch.' : group.items.length ? 'Only slow sellers here right now.' : 'None of these are traded on warframe.market.'}</Empty>
      ) : (
        <ul className="stock-list plat-list">
          {rows.map((it) => (
            <ItemRow key={it.slug} item={it} price={prices.get(it.slug)} onRemove={props.onRemove ? () => props.onRemove?.(it.slug) : undefined} />
          ))}
        </ul>
      )}
      <SlowNote hidden={group.items.length - shown.length} />
    </div>
  )
}

function RunToggle(props: { group: Group; onToggle?: (id: string) => void }) {
  const run = props.group.run
  if (!run || !props.onToggle) return null
  return (
    <label className="plat-toggle plat-card-toggle" title={`Show every reward of a ${run.toggle.toLowerCase()} and the plat it earns on average`}>
      <input type="checkbox" checked={run.on} onChange={() => props.onToggle?.(props.group.id)} />
      {run.toggle}
    </label>
  )
}

function chanceText(r: FarmRow): string {
  return `${r.part}, ${r.chance}%`
}

/** A farm with a drop table: expected plat per run on top, then its rewards with their chances. */
function FarmRunCard(props: { group: Group; prices: Map<string, Price>; showSlow: boolean; onToggle?: (id: string) => void }) {
  const { group, prices } = props
  const run = group.run!
  const shown = run.rows.filter((r) => props.showSlow || !isSlow(prices.get(r.item.slug)))
  const earn = runEarnings(run.rows, prices, props.showSlow)
  const merged = new Map<string, { item: MarketItem; parts: FarmRow[] }>()
  for (const r of shown) {
    const m = merged.get(r.item.slug)
    if (m) m.parts.push(r)
    else merged.set(r.item.slug, { item: r.item, parts: [r] })
  }
  const sorted = [...merged.values()].sort((a, b) => (priceValue(prices.get(b.item.slug)) ?? -1) - (priceValue(prices.get(a.item.slug)) ?? -1))
  return (
    <div className="vendor-card plat-card">
      <div className="vendor-head">
        <h3>
          <WikiText text={group.title} />
          {earn.perRun > 0 ? (
            <span className="muted">
              {' '}
              · ~{earn.perRun >= 10 ? Math.round(earn.perRun) : Math.round(earn.perRun * 10) / 10} p {run.label}
            </span>
          ) : null}
        </h3>
        <RunToggle group={group} onToggle={props.onToggle} />
      </div>
      <p className="muted small plat-where"><WikiText text={group.where} /></p>
      {earn.bigHit ? (
        <p className="plat-bighit small">
          <strong>Big Hit Run: {earn.bigHit} p</strong>
          <span className="muted"> · {earn.bigHitRows.map((r) => r.item.name).join(' + ')}</span>
        </p>
      ) : null}
      {sorted.length === 0 ? (
        <Empty>{run.rows.length ? 'Only slow sellers here right now.' : 'Nothing here sells on warframe.market.'}</Empty>
      ) : (
        <ul className="stock-list plat-list">
          {sorted.map((m) => (
            <ItemRow
              key={m.item.slug}
              item={m.item}
              price={prices.get(m.item.slug)}
              tag={<span className="muted small"> · {m.parts.map(chanceText).join(' · ')}</span>}
            />
          ))}
        </ul>
      )}
      <SlowNote hidden={new Set(run.rows.map((r) => r.item.slug)).size - merged.size} />
    </div>
  )
}

const VAULT: Record<Rotation, string> = { A: 'Vault 1', B: 'Vault 2', C: 'Vault 3', End: 'Mission reward' }
const CACHE: Record<Rotation, string> = { A: 'Cache 1', B: 'Cache 2', C: 'Cache 3', End: 'Mission reward' }

function SpyCard(props: { tier: SpyTier; rows: SpyRow[]; prices: Map<string, Price>; showSlow: boolean }) {
  const { tier, prices } = props
  const source = tier.sabotage ? CACHE : VAULT
  const shown = props.rows.filter((r) => props.showSlow || !isSlow(prices.get(r.item.slug)))
  const earn = spyEarnings(props.rows, prices, props.showSlow)
  // One row per item, listing every vault or cache it can come from.
  const merged = new Map<string, { item: MarketItem; vaults: SpyRow[] }>()
  for (const r of shown) {
    const m = merged.get(r.item.slug)
    if (m) m.vaults.push(r)
    else merged.set(r.item.slug, { item: r.item, vaults: [r] })
  }
  const sorted = [...merged.values()].sort((a, b) => (priceValue(prices.get(b.item.slug)) ?? -1) - (priceValue(prices.get(a.item.slug)) ?? -1))
  const nodes = tier.nodes.map((n, i) => {
    const { name, place } = splitNode(n)
    return <Fragment key={n}>{i ? ' · ' : ''}<WikiNode name={name} />{place ? <>, <WikiTerm name={place} /></> : null}</Fragment>
  })
  return (
    <div className="vendor-card plat-card">
      <div className="vendor-head">
        <h3>
          <WikiText text={tier.title} />
          {earn.perRun > 0 ? <span className="muted"> · ~{Math.round(earn.perRun)} p per run</span> : null}
        </h3>
      </div>
      <p className="muted small plat-where">{tier.railjack ? <><WikiTerm name="Railjack" /> · </> : tier.sabotage ? <><WikiTerm name="Sabotage" /> · </> : null}{nodes}</p>
      {earn.bigHit > 0 ? (
        <p className="plat-bighit small">
          <strong>Big Hit Run: {earn.bigHit} p</strong>
          <span className="muted"> · {earn.bigHitRows.map((r) => r.item.name).join(' + ')}</span>
        </p>
      ) : null}
      {sorted.length === 0 ? (
        <Empty>No mods or relics here sell on warframe.market.</Empty>
      ) : (
        <ul className="stock-list plat-list">
          {sorted.map((m) => (
            <ItemRow
              key={m.item.slug}
              item={m.item}
              price={prices.get(m.item.slug)}
              tag={<span className="muted small"> · {m.vaults.map((r) => `${source[r.rotation]}, ${r.chance}%`).join(' · ')}</span>}
            />
          ))}
        </ul>
      )}
      <SlowNote hidden={new Set(props.rows.map((r) => r.item.slug)).size - new Set(shown.map((r) => r.item.slug)).size} />
    </div>
  )
}

const fmt = (n: number) => n.toLocaleString('en-US')
const round1 = (n: number) => (n >= 10 ? Math.round(n) : Math.round(n * 10) / 10)

function SyndicateCard(props: { syndicate: Syndicate; index: MarketIndex | null; prices: Map<string, Price>; showSlow: boolean }) {
  const { prices } = props
  const all = syndicateRows(props.syndicate, props.index, prices)
  const rows = all.filter((r) => props.showSlow || !isSlow(prices.get(r.item.slug)))
  const best = rows.find((r) => r.perK !== null)?.perK ?? null
  return (
    <div className="vendor-card plat-card">
      <div className="vendor-head">
        <h3>
          <WikiTerm name={props.syndicate.name} />
          {best !== null ? <span className="muted"> · up to {round1(best)} p per 1,000 standing</span> : null}
        </h3>
      </div>
      <p className="muted small plat-where">Tradable offerings, best plat per standing first</p>
      {rows.length === 0 ? (
        <Empty>{all.length ? 'Only slow sellers here right now.' : 'Nothing this syndicate sells is traded on warframe.market.'}</Empty>
      ) : (
        <ul className="stock-list plat-list">
          {rows.map((r) => (
            <ItemRow
              key={r.item.slug}
              item={r.item}
              price={prices.get(r.item.slug)}
              tag={<span className="muted small" title={r.rank ? `Needs rank ${r.rank}` : undefined}> · {fmt(r.standing)} standing</span>}
              extra={r.perK !== null ? <span className="small"> · {round1(r.perK)} p per 1k</span> : null}
            />
          ))}
        </ul>
      )}
      <SlowNote hidden={all.length - rows.length} />
    </div>
  )
}

function SyndicatePicker(props: { chosen: string[]; onToggle: (id: string) => void }) {
  return (
    <div className="chips plat-chips" role="group" aria-label="Syndicates to price">
      {SYNDICATES.map((s) => {
        const on = props.chosen.includes(s.id)
        return (
          <button key={s.id} type="button" className={`chip${on ? ' active' : ''}`} aria-pressed={on} onClick={() => props.onToggle(s.id)}>
            {s.name}
          </button>
        )
      })}
    </div>
  )
}

function LoidCard({ values }: { values: PackValue[] }) {
  const top = values[0]?.value ?? null
  return (
    <div className="vendor-card plat-card">
      <div className="vendor-head">
        <h3>
          <WikiText text="Loid's Arcane Collections" />
          {top !== null ? <span className="muted"> · best ~{Math.round(top)} p</span> : null}
        </h3>
      </div>
      <p className="muted small plat-where">
        {LOID.vosfor} Vosfor and {fmt(LOID.credits)} credits each in the <WikiTerm name="Sanctum Anatomica" />; Loid offers a few of these a day. Value is the average plat of the{' '}
        {LOID.packs[0]?.rolls ?? 3} arcanes in one, unranked.
      </p>
      <ul className="stock-list plat-list">
        {values.map((v) => (
          <li key={v.pack.id}>
            <div className="stock-row plat-static" title={v.best.length ? `Dearest: ${v.best.slice(0, 5).map((b) => `${b.item.name} ${b.price} p`).join(', ')}` : undefined}>
              <span className="stock-name">
                <span className="stock-title">{v.pack.name}</span>
                <span className="stock-price">
                  {v.value !== null ? <span className="plat">~{Math.round(v.value)} p</span> : <span className="muted">…</span>}
                  {v.best.length ? (
                    <span className="muted small">
                      {' '}
                      · best {v.best[0].item.name}, {v.best[0].price} p
                    </span>
                  ) : null}
                </span>
              </span>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}

function VosforCard(props: { rows: DissolveRow[]; prices: Map<string, Price>; perVosfor: number | null }) {
  const dissolve = props.rows.filter((r) => r.dissolve).length
  return (
    <div className="vendor-card plat-card">
      <div className="vendor-head">
        <h3>
          Dissolve into Vosfor
          {dissolve ? <span className="muted"> · {dissolve} worth dissolving</span> : null}
        </h3>
      </div>
      <p className="muted small plat-where">
        Cheapest arcanes first.{' '}
        {props.perVosfor !== null ? `Through the best collection, 1 Vosfor is worth about ${round1(props.perVosfor)} p. ` : ''}
        Dissolve when its Vosfor buys more than it sells for, or when it hardly sells.
      </p>
      <ul className="stock-list plat-list">
        {props.rows.map((r) => (
          <ItemRow
            key={r.item.slug}
            item={r.item}
            price={props.prices.get(r.item.slug)}
            tag={r.price !== null ? <span className={`plat-verdict${r.dissolve ? ' dissolve' : ''}`}>{r.dissolve ? 'Dissolve' : 'Sell'}</span> : null}
            extra={
              <span className="small">
                {' '}
                · {r.vosfor} Vosfor{r.vosforValue !== null ? ` ≈ ${round1(r.vosforValue)} p` : ''}
              </span>
            }
          />
        ))}
      </ul>
    </div>
  )
}

function AyaCard(props: { rows: AyaRow[]; prices: Map<string, Price>; showSlow: boolean; here: boolean }) {
  const rows = props.rows.filter((r) => props.showSlow || !isSlow(props.prices.get(r.item.slug)))
  const best = rows.find((r) => r.perAya !== null)?.perAya ?? null
  return (
    <div className="vendor-card plat-card">
      <div className="vendor-head">
        <h3>
          <WikiText text="Varzia's relics for Aya" />
          {best !== null ? <span className="muted"> · up to {round1(best)} p per Aya</span> : null}
        </h3>
      </div>
      <p className="muted small plat-where">Vaulted relics in Prime Resurgence this rotation, priced intact, best plat per Aya first</p>
      {rows.length === 0 ? (
        <Empty>{!props.here ? 'Varzia has no stock listed right now.' : props.rows.length ? 'Only slow sellers here right now.' : 'No relics for Aya in her stock right now.'}</Empty>
      ) : (
        <ul className="stock-list plat-list">
          {rows.map((r) => (
            <ItemRow
              key={r.item.slug}
              item={r.item}
              price={props.prices.get(r.item.slug)}
              tag={<span className="muted small"> · {r.aya} Aya</span>}
              extra={r.perAya !== null && r.aya !== 1 ? <span className="small"> · {round1(r.perAya)} p per Aya</span> : null}
            />
          ))}
        </ul>
      )}
      <SlowNote hidden={props.rows.length - rows.length} />
    </div>
  )
}

function AddItem(props: { index: MarketIndex | null; have: string[]; onAdd: (slug: string) => void }) {
  const [query, setQuery] = useState('')
  const hits = searchItems(props.index, query).filter((it) => !props.have.includes(it.slug))
  return (
    <div className="plat-add">
      <input
        type="search"
        value={query}
        placeholder={props.index ? 'Add an item, like Saryn Prime Set' : 'Loading the item list…'}
        disabled={!props.index}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && hits[0]) {
            props.onAdd(hits[0].slug)
            setQuery('')
          }
        }}
        aria-label="Search warframe.market items"
      />
      {hits.length ? (
        <ul className="plat-hits">
          {hits.map((it) => (
            <li key={it.slug}>
              <button
                type="button"
                onClick={() => {
                  props.onAdd(it.slug)
                  setQuery('')
                }}
              >
                <ItemImage name={it.name} src={thumbUrl(it)} size={22} />
                {it.name}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

type PartId = 'farms' | 'spy' | 'syndicates' | 'arcanes' | 'aya'

/**
 * Which parts of the tab have come near the screen. Prices are fetched only for those, top first,
 * so the cards in view fill in quickly instead of waiting behind everything further down.
 */
function useSeenParts(): { seen: Set<PartId>; watch: (id: PartId) => (el: HTMLElement | null) => void } {
  const [seen, setSeen] = useState<Set<PartId>>(() => new Set(['farms']))
  const observer = useRef<IntersectionObserver | null>(null)
  const pending = useRef(new Map<Element, PartId>())
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') {
      setSeen(new Set(['farms', 'spy', 'syndicates', 'arcanes', 'aya']))
      return
    }
    const io = new IntersectionObserver(
      (entries) => {
        const hit = entries.filter((e) => e.isIntersecting).map((e) => pending.current.get(e.target)).filter((x): x is PartId => Boolean(x))
        for (const e of entries) if (e.isIntersecting) io.unobserve(e.target)
        if (hit.length) setSeen((cur) => (hit.every((h) => cur.has(h)) ? cur : new Set([...cur, ...hit])))
      },
      // Start a little before a part scrolls into view.
      { rootMargin: '0px 0px 400px 0px' },
    )
    observer.current = io
    for (const el of pending.current.keys()) io.observe(el)
    return () => io.disconnect()
  }, [])
  const watch = useCallback(
    (id: PartId) => (el: HTMLElement | null) => {
      if (!el) return
      pending.current.set(el, id)
      observer.current?.observe(el)
    },
    [],
  )
  return { seen, watch }
}

export function PlatFarmSection(ctx: DashCtx) {
  const { index, error: indexError } = useMarketIndex()
  const groups = platGroups(ctx, index)
  const spy = [...SPY_TIERS, ...SABOTAGE_TIERS].map((tier) => ({ tier, rows: spyRows(tier, index) }))
  const chosen = ctx.settings.platSyndicates ?? DEFAULT_SYNDICATES
  const syndicates = SYNDICATES.filter((s) => chosen.includes(s.id))
  const varzia = ctx.ws.vaultTrader
  const varziaHere = Boolean(varzia && isLive(varzia, ctx.now) && varzia.inventory?.length)
  const varziaStock = varziaHere ? (varzia?.inventory ?? []) : []
  // Syndicates are priced only when picked, so the tab asks warframe.market for no more than it shows.
  const aya = ayaRows(varziaStock, index, new Map())
  const { seen: parts, watch: watchPart } = useSeenParts()
  const signature = [
    ...groups.map((g) => g.items.map((i) => i.slug).join()),
    ...spy.map((s) => s.rows.map((r) => r.item.slug).join()),
    chosen.join(),
    aya.map((r) => r.item.slug).join(),
    [...parts].join(),
    index ? 'i' : '',
  ].join('|')
  const all = useMemo(() => {
    const seen = new Map<string, MarketItem>()
    const add = (slug: string) => {
      const it = index?.bySlug.get(slug)
      if (it) seen.set(slug, it)
    }
    // In page order, so what is higher up is fetched first.
    if (parts.has('farms')) for (const g of groups) for (const it of g.items) seen.set(it.slug, it)
    if (parts.has('spy')) for (const s of spy) for (const r of s.rows) seen.set(r.item.slug, r.item)
    if (parts.has('syndicates')) for (const sy of syndicates) for (const i of sy.items) add(i.slug)
    if (parts.has('arcanes')) {
      for (const p of LOID.packs) for (const i of p.items) add(i.slug)
      for (const a of ARCANES) add(a.slug)
    }
    if (parts.has('aya')) for (const r of aya) seen.set(r.item.slug, r.item)
    return [...seen.values()]
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature])
  const { prices, loading, pausedUntil, error, refresh } = usePrices(all)
  const watch = ctx.settings.platWatch ?? []
  const showSlow = ctx.settings.platSlow ?? false
  const spyLow = spy.filter((s) => notWorthCard(s.rows, prices, showSlow))
  const setWatch = (fn: (list: string[]) => string[]) => ctx.updateSettings((s) => ({ ...s, platWatch: fn(s.platWatch ?? []) }))
  const oldest = all.reduce((min, it) => Math.min(min, prices.get(it.slug)?.fetchedAt ?? Infinity), Infinity)
  const priced = all.filter((it) => ctx.now - (prices.get(it.slug)?.fetchedAt ?? 0) < PRICE_MAX_AGE).length
  const packs = packValues(index, prices)
  const perVosfor = vosforPlat(packs)
  const toggleRun = (id: string) =>
    ctx.updateSettings((s) => {
      const cur = s.platRuns ?? []
      return { ...s, platRuns: cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id] }
    })
  const toggleSyndicate = (id: string) =>
    ctx.updateSettings((s) => {
      const cur = s.platSyndicates ?? DEFAULT_SYNDICATES
      return { ...s, platSyndicates: cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id] }
    })

  const note = (
    <span className="plat-status">
      {indexError ? (
        <span className="status-warn">Can't reach warframe.market</span>
      ) : pausedUntil ? (
        <span className="status-warn">warframe.market asked to slow down · trying again in {Math.max(1, Math.round((pausedUntil - ctx.now) / 60_000))} min</span>
      ) : loading ? (
        <span className="muted">Getting prices… {priced} of {all.length}</span>
      ) : Number.isFinite(oldest) ? (
        <span className="muted" title={error ?? undefined}>
          Prices from {ago(ctx.now - oldest)}
          {error ? ' · some could not be fetched' : ''}
        </span>
      ) : null}
      <label className="plat-toggle" title={`Also show items that sold fewer than ${SLOW_SELLER} times in the last 24 hours`}>
        <input type="checkbox" checked={showSlow} onChange={(e) => ctx.updateSettings((s) => ({ ...s, platSlow: e.target.checked }))} />
        Slow sellers
      </label>
      <button type="button" className="refresh" onClick={refresh} disabled={loading || !index} title="Fetch prices older than 10 minutes again">
        Refresh prices
      </button>
    </span>
  )

  return (
    <Section id="platfarm" title="Plat Farm" icon="plat" note={note}>
      <p className="muted small plat-intro">
        What farmable items sell for on warframe.market (PC): the cheapest seller who is online now, with the middle of the five
        cheapest ("most at") and the best buyer beside it. Mods and arcanes are priced unranked, relics intact. Items that sold fewer than {SLOW_SELLER} times in the last 24 hours are hidden unless
        you tick Slow sellers. Tick Tri-cap on the Eidolon card to see every capture reward and what a tri-cap earns on average: each drop's chance times its
        price, added up. Click an item to open it on warframe.market; the arrow opens its wiki page.
      </p>
      <div className="vendor-grid">
        {groups.map((g) =>
          g.id === 'mine' ? (
            <GroupCard key={g.id} group={g} prices={prices} showSlow={showSlow} onRemove={(slug) => setWatch((l) => l.filter((s) => s !== slug))}>
              <AddItem index={index} have={watch} onAdd={(slug) => setWatch((l) => (l.includes(slug) ? l : [...l, slug]))} />
            </GroupCard>
          ) : g.run?.on ? (
            <FarmRunCard key={g.id} group={g} prices={prices} showSlow={showSlow} onToggle={toggleRun} />
          ) : (
            <GroupCard key={g.id} group={g} prices={prices} showSlow={showSlow} onToggle={toggleRun} />
          ),
        )}
      </div>
      <h3 className="plat-divider" ref={watchPart('spy')}>Spy/Sabotage Missions</h3>
      <p className="muted small plat-intro">
        Mods and relics from each Spy reward table, and from the Sabotage missions that can pay. Each Spy vault you crack gives one reward: vault 1 from rotation A,
        vault 2 from B, vault 3 from C. Each hidden cache you find in a Sabotage mission does the same, the Void ones also give a relic at the end, and Galilea gives one mod. Plat per run is
        what a run with all three vaults or caches earns on average; the Big Hit Run is the best drop from every one at once.
      </p>
      <div className="vendor-grid">
        {spy
          .filter((s) => !spyLow.includes(s))
          .map((s) => (
            <SpyCard key={s.tier.id} tier={s.tier} rows={s.rows} prices={prices} showSlow={showSlow} />
          ))}
      </div>
      {spyLow.length ? (
        <p className="muted small plat-slow-note">
          Hidden, Big Hit Run under {MIN_BIG_HIT} p right now: {spyLow.map((s) => s.tier.title).join(', ')}.
        </p>
      ) : null}
      <h3 className="plat-divider" ref={watchPart('syndicates')}>Syndicates</h3>
      <p className="muted small plat-intro">
        What each syndicate's tradable offerings sell for, best plat per 1,000 standing first. Pick the syndicates you have standing with; only the ones picked
        are priced.
      </p>
      <SyndicatePicker chosen={chosen} onToggle={toggleSyndicate} />
      {syndicates.length ? (
        <div className="vendor-grid">
          {syndicates.map((s) => (
            <SyndicateCard key={s.id} syndicate={s} index={index} prices={prices} showSlow={showSlow} />
          ))}
        </div>
      ) : (
        <Empty>Pick a syndicate above to see what its offerings sell for.</Empty>
      )}
      <h3 className="plat-divider" ref={watchPart('arcanes')}>Arcanes and Vosfor</h3>
      <p className="muted small plat-intro">
        Which of Loid's Arcane Collections is worth the most, and which arcanes are worth more dissolved into Vosfor than sold. Every arcane is priced unranked.
      </p>
      <div className="vendor-grid">
        <LoidCard values={packs} />
        <VosforCard rows={dissolveRows(index, prices, perVosfor)} prices={prices} perVosfor={perVosfor} />
      </div>
      <h3 className="plat-divider" ref={watchPart('aya')}>Aya</h3>
      <div className="vendor-grid">
        <AyaCard rows={ayaRows(varziaStock, index, prices)} prices={prices} showSlow={showSlow} here={varziaHere} />
      </div>
      <p className="muted small plat-credit">
        Prices and sales: warframe.market. Drop chances: DE's drop tables via WFCD warframe-drop-data, and the Warframe wiki for the Railjack Spy tables. Syndicate offerings, Vosfor values and
        Loid's collections: DE's public export via warframe-public-export-plus. Not affiliated with warframe.market.
      </p>
    </Section>
  )
}
