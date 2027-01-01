import { expandThousands } from './itemNames'
import type { ReactNode } from 'react'
import { isLive, isUpcoming, nextWeeklyReset } from './format'
import { ItemImage, splitCount, storeItem } from './images'
import { isThisWeek, useNatahgasa } from './natahgasa'
import { openExternal } from './links'
import type { Ctx } from './sections'
import type { WorldState } from './types'
import { Empty, Section, Timer } from './ui'
import { ACRITHIS_POOL, ACRITHIS_PRICE } from './vendorData'
import { WikiButton, WikiName, WikiTerm, WikiText } from './wiki'

const iso = (t: number) => new Date(t).toISOString()
const WEEK = 7 * 86_400_000

/** One thing a trader sells, as every trader's list shows it. */
interface StockItem {
  name: string
  /** Known picture addresses, such as Varzia's packs from their store path. */
  images?: string[]
  /** Wiki page, when it differs from the name. */
  wiki?: string
  price?: ReactNode
  note?: ReactNode
}

/** The community API spells Varzia's packs from their code names ("M P V Hydroid Prime Single Pack"). */
export function varziaName(raw: string | undefined): string {
  return (raw ?? '')
    .replace(/^M P V /, 'Prime Vault ')
    .replace(/ Sent Accessories$/, ' Sentinel Accessories')
    .replace(/ Sentinel Power Suit$/, '')
    .replace(/ Sidearm Weapon$/, '')
    .trim()
}

/** Varzia's stock with proper names and pictures from the game's export, where it knows them. */
function varziaStock(ws: WorldState): StockItem[] {
  return (ws.vaultTrader?.inventory ?? []).map((item) => {
    const known = storeItem(item.uniqueName)
    const name = known?.name ?? varziaName(item.item)
    const pack = /MegaPrimeVault|PrimeVault/.test(item.uniqueName ?? '') || name.startsWith('Prime Vault ')
    return {
      name,
      images: known?.images,
      wiki: pack ? 'Prime Resurgence' : name,
      // Prime Vault packs are sold for real money in the Market. Varzia sells relics for Aya and
      // Prime items for Regal Aya; both prices are in `ducats`.
      price: pack ? <span className="muted">Market pack</span> : item.ducats ? <span className="aya">{item.ducats} {/\brelic\b/i.test(name) ? 'Aya' : 'Regal Aya'}</span> : null,
    }
  })
}

/** Everything the Timed Vendors tab shows pictures for, so they can load before the tab opens. */
export function vendorPictureItems(ws: WorldState): { name?: string; src?: string[] }[] {
  const sp = ws.steelPath
  return [
    ...(ws.voidTrader?.inventory ?? []).map((i) => ({ name: i.item })),
    ...[sp?.currentReward, ...(sp?.rotation ?? []), ...(sp?.evergreens ?? [])].map((r) => ({ name: r?.name })),
    ...(ws.dailyDeals ?? []).map((d) => ({ name: d.item })),
    ...varziaStock(ws).map((v) => ({ name: v.name, src: v.images })),
    ...ACRITHIS_POOL.map((a) => ({ name: a.name })),
  ]
}

/**
 * A trader's stock as a list. Clicking a row marks it bought (struck through) until the stock changes;
 * the small arrow opens the wiki.
 */
function StockList(props: { ctx: Ctx; vendor: string; stockId: string | number; until: number; items: StockItem[]; empty?: string }) {
  const { values } = props.ctx
  if (props.items.length === 0) return <Empty>{props.empty ?? 'Nothing listed right now.'}</Empty>
  const keyOf = (name: string) => `bought:${props.vendor}:${props.stockId}:${name}`
  const bought = props.items.filter((i) => values.get(keyOf(i.name)) === 1).length
  return (
    <>
      <ul className="stock-list">
        {props.items.map((item, i) => {
          const key = keyOf(item.name)
          const isBought = values.get(key) === 1
          return (
            <li key={`${item.name}-${i}`} className={isBought ? 'bought' : ''}>
              <button
                type="button"
                className="stock-row"
                aria-pressed={isBought}
                title={isBought ? 'Bought. Click to undo.' : 'Click when you have bought it'}
                onClick={() => values.set(key, isBought ? undefined : 1, props.until)}
              >
                <ItemImage name={expandThousands(item.name)} src={item.images} size={34} fallback={<span className="stock-blank" />} />
                <span className="stock-name" title={expandThousands(item.name)}>
                  <span className="stock-title">{expandThousands(item.name)}</span>
                  <span className="stock-price">
                    {item.price}
                    {item.note ? <span className="muted"> · {item.note}</span> : null}
                  </span>
                </span>
              </button>
              <WikiButton name={splitCount(item.wiki ?? item.name).name} />
            </li>
          )
        })}
      </ul>
      <p className="muted small stock-foot">{bought ? `${bought} of ${props.items.length} bought` : 'Click an item when you have bought it.'}</p>
    </>
  )
}

function VendorCard(props: { who: string; title: string; timer?: ReactNode; children: ReactNode }) {
  return (
    <div className="vendor-card">
      <div className="vendor-head">
        <h3><WikiTerm name={props.who} /> <span className="muted">· <WikiText text={props.title} /></span></h3>
        {props.timer}
      </div>
      {props.children}
    </div>
  )
}

function BaroCard({ ctx }: { ctx: Ctx }) {
  const { ws, now } = ctx
  const baro = ws.voidTrader
  const here = baro && isLive(baro, now)
  const items: StockItem[] = here
    ? (baro.inventory ?? []).map((i) => ({
        name: i.item ?? '',
        price: (
          <>
            {i.ducats ? <span className="ducats">{i.ducats} ducats</span> : null}
            {i.credits ? <span className="muted">{i.ducats ? ' · ' : ''}{i.credits.toLocaleString('en-US')} cr</span> : null}
          </>
        ),
      }))
    : []
  return (
    <VendorCard
      who={baro?.character ?? "Baro Ki'Teer"}
      title={here && baro.location ? baro.location.replace(/ Relay \(.+\)$/, ' Relay') : 'Void Trader'}
      timer={here ? <Timer to={baro.expiry} now={now} label="leaves in" /> : baro && isUpcoming(baro, now) ? <Timer to={baro.activation} now={now} label="arrives in" /> : undefined}
    >
      {here ? (
        <StockList ctx={ctx} vendor="baro" stockId={baro.activation ?? ''} until={Date.parse(baro.expiry ?? '') || now + WEEK} items={items} empty="His stock isn't listed yet." />
      ) : (
        <Empty>{baro && isUpcoming(baro, now) ? `Arrives at ${baro.location ?? 'a relay'}. His stock shows here when he lands.` : 'Not here right now.'}</Empty>
      )}
    </VendorCard>
  )
}

function TeshinCard({ ctx }: { ctx: Ctx }) {
  const { ws, now } = ctx
  const sp = ws.steelPath
  const rotation = sp?.rotation ?? []
  const current = sp?.currentReward
  const idx = rotation.findIndex((r) => r.name === current?.name)
  // The rest of the eight-week loop, starting with next week.
  const upcoming = idx >= 0 ? rotation.map((_, k) => rotation[(idx + 1 + k) % rotation.length]).slice(0, rotation.length - 1) : []
  const ends = sp?.expiry ? Date.parse(sp.expiry) : nextWeeklyReset(now)
  const se = (cost?: number) => (cost ? <span className="ducats">{cost} Steel Essence</span> : null)
  const stock: StockItem[] = [
    ...(current?.name ? [{ name: current.name, price: se(current.cost), note: 'Honor of the week' }] : []),
    ...(sp?.evergreens ?? []).map((r) => ({ name: r.name ?? '', price: se(r.cost) })),
  ]
  return (
    <VendorCard who="Teshin" title="Steel Path Honors" timer={<Timer to={iso(ends)} now={now} label="next honor in" />}>
      <StockList ctx={ctx} vendor="teshin" stockId={ends} until={ends} items={stock} empty="No Steel Path data right now." />
      {upcoming.length ? (
        <details className="vendor-more">
          <summary>Coming weeks</summary>
          <ol className="teshin-next">
            {upcoming.map((r, k) => (
              <li key={`${r.name}-${k}`}>
                <span><WikiName text={expandThousands(r.name ?? '')} /></span>
                <span className="muted small">
                  {r.cost ? `${r.cost} SE · ` : ''}
                  {k === 0 ? 'next week' : `in ${k + 1} weeks`}
                </span>
              </li>
            ))}
          </ol>
        </details>
      ) : null}
    </VendorCard>
  )
}

function DarvoCard({ ctx }: { ctx: Ctx }) {
  const { ws, now } = ctx
  const deal = (ws.dailyDeals ?? []).find((d) => isLive(d, now))
  const items: StockItem[] = deal
    ? [{
        name: deal.item ?? 'Deal',
        price: (
          <>
            <span className="plat">{deal.salePrice} platinum</span>
            {deal.originalPrice ? <span className="muted"> <s>{deal.originalPrice}</s></span> : null}
          </>
        ),
        note: deal.total ? `${deal.sold ?? 0} of ${deal.total} sold` : undefined,
      }]
    : []
  return (
    <VendorCard who="Darvo" title="Daily deal" timer={deal ? <Timer to={deal.expiry} now={now} label="ends in" /> : undefined}>
      <StockList ctx={ctx} vendor="darvo" stockId={deal?.expiry ?? ''} until={Date.parse(deal?.expiry ?? '') || now + 86_400_000} items={items} empty="No deal right now." />
    </VendorCard>
  )
}

function VarziaCard({ ctx }: { ctx: Ctx }) {
  const { ws, now } = ctx
  const v = ws.vaultTrader
  const live = v && isLive(v, now)
  return (
    <VendorCard
      who={v?.character ?? 'Varzia'}
      title="Prime Resurgence"
      timer={live ? <Timer to={v.expiry} now={now} label="rotates in" /> : v && isUpcoming(v, now) ? <Timer to={v.activation} now={now} label="opens in" /> : undefined}
    >
      <StockList ctx={ctx} vendor="varzia" stockId={v?.expiry ?? ''} until={Date.parse(v?.expiry ?? '') || now + WEEK} items={live ? varziaStock(ws) : []} empty="No Prime Resurgence stock listed right now." />
    </VendorCard>
  )
}

function AcrithisCard({ ctx }: { ctx: Ctx }) {
  const { now } = ctx
  const weekly = nextWeeklyReset(now)
  const items: StockItem[] = ACRITHIS_POOL.map((item) => ({
    name: item.name,
    price: <span className="ducats">{ACRITHIS_PRICE} Pathos Clamps</span>,
  }))
  return (
    <VendorCard who="Acrithis" title="Dormizone" timer={<Timer to={iso(weekly)} now={now} label="resets in" />}>
      <StockList ctx={ctx} vendor="acrithis" stockId={weekly - WEEK} until={weekly} items={items} />
    </VendorCard>
  )
}

/** Her stock comes from the wiki, where players write it down some time after each reset. */
function NatahgasaCard({ ctx }: { ctx: Ctx }) {
  const { now } = ctx
  const { stock, loading, failed } = useNatahgasa()
  const weekly = nextWeeklyReset(now)
  const current = stock && isThisWeek(stock, now) ? stock : null
  const items: StockItem[] = (current?.items ?? []).map((i) => ({
    name: i.name,
    images: i.images,
    wiki: i.wiki,
    price: <span className="ducats">{i.costs.map((c) => `${c.amount.toLocaleString('en-US')} ${c.name}`).join(' + ')}</span>,
  }))
  const day = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })
  const page = <button type="button" className="link" onClick={() => openExternal('https://wiki.warframe.com/w/Natahgasa')}>Warframe wiki</button>
  return (
    <VendorCard who="Natahgasa" title="Tau relay, Fornax Alliance Rank 5" timer={<Timer to={iso(weekly)} now={now} label="resets in" />}>
      {current ? (
        <>
          <StockList ctx={ctx} vendor="natahgasa" stockId={weekly - WEEK} until={weekly} items={items} />
          <p className="muted small stock-foot">Reported by players on the {page}, updated {day(current.updated)}.</p>
        </>
      ) : (
        <Empty>
          {loading ? 'Loading her stock…' : stock ? <>This week's stock isn't on the {page} yet (last updated {day(stock.updated)}). The app looks again every 2 hours.</> : failed ? <>Her stock couldn't be read from the {page} right now.</> : null}
        </Empty>
      )}
    </VendorCard>
  )
}

export function VendorsSection(ctx: Ctx) {
  return (
    <Section id="vendors" title="Timed Vendors" icon="gift" note="Click an item when you have bought it; the arrow opens the wiki. Marks clear when the stock changes.">
      <div className="vendor-grid">
        {/* Darvo sits under Baro, so the column is never empty while Baro is away. */}
        <div className="vendor-stack">
          <BaroCard ctx={ctx} />
          <DarvoCard ctx={ctx} />
        </div>
        <TeshinCard ctx={ctx} />
        <AcrithisCard ctx={ctx} />
      </div>
      <div className="vendor-wide">
        <NatahgasaCard ctx={ctx} />
      </div>
      <div className="vendor-wide">
        <VarziaCard ctx={ctx} />
      </div>
    </Section>
  )
}
