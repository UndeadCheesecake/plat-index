import { useMemo, useRef, useState } from 'react'
import { ItemImage } from './images'
import type { Entry } from './inventoryData'
import { openExternal } from './links'
import { thumbUrl, type MarketIndex } from './market'
import { SignInPanel } from './sellDialog'
import {
  PROFILE_URL,
  book,
  checkable,
  deleteOrder,
  loadOrders,
  openSell,
  setAllVisible,
  signOut,
  subtypeLabel,
  undercutOf,
  undercutPrice,
  updateOrder,
  useSelling,
  closeOrder,
  resetEarnings,
  useEarnings,
  setTradeStatusOnSite,
  shownStatus,
  TRADE_STATUSES,
  useTradeStatus,
  type Me,
  type Order,
  type TradeStatus,
  type Undercut,
} from './selling'
import { WikiLink } from './wiki'

// The player's warframe.market orders, under the Inventory tab: what is listed, whether the
// inventory still has it, and an Undercuts check that compares each visible listing with the
// cheapest other online seller. The check asks warframe.market once per item, through the same
// 2.5-a-second gate as everything else, and only when the button is pressed.

interface Check {
  done: number
  total: number
  found: Undercut[]
  errors: number
  at: number
  stopped: boolean
}

function haveOf(entries: Entry[], slug: string, rank?: number): number {
  return entries.filter((e) => e.slug === slug && (rank === undefined || e.rank === undefined || e.rank === null || e.rank === rank)).reduce((n, e) => n + e.count, 0)
}

export function Listings({ index, entries }: { index: MarketIndex | null; entries: Entry[] }) {
  const { account, orders, ordersError } = useSelling()
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const [check, setCheck] = useState<Check | null>(null)
  const stop = useRef(false)

  const rows = useMemo(() => (orders ?? []).map((o) => ({ order: o, item: o.itemId ? index?.byId.get(o.itemId) : undefined })), [orders, index])
  const sells = rows.filter((r) => r.order.type === 'sell')
  const anyVisible = sells.some((r) => r.order.visible)

  if (!account?.signedIn) {
    return (
      <div className="listings">
        <div className="listings-head">
          <h3>warframe.market listings</h3>
        </div>
        <p className="muted small">Sign in to list items straight from the rows above, see your listings here and check them for undercuts.</p>
        <SignInPanel account={account} compact />
      </div>
    )
  }

  const act = (label: string, job: () => Promise<unknown>) => {
    setBusy(label)
    setMessage(null)
    job()
      .catch((e) => setMessage(String(e)))
      .finally(() => setBusy(null))
  }

  const runCheck = async () => {
    const list = checkable(orders, index)
    stop.current = false
    // One price list per item: a mod listed at two ranks is one request.
    const books = new Map<string, Awaited<ReturnType<typeof book>> | null>()
    const state: Check = { done: 0, total: list.length, found: [], errors: 0, at: Date.now(), stopped: false }
    setCheck({ ...state })
    for (const { order, item } of list) {
      if (stop.current) {
        state.stopped = true
        break
      }
      const key = `${item.slug}|${order.rank ?? ''}|${order.subtype ?? ''}`
      if (!books.has(key)) {
        try {
          books.set(key, await book(item.slug, order.rank ?? null, order.subtype ?? null))
        } catch (e) {
          books.set(key, null)
          state.errors++
          // Asked to slow down: stop, rather than queue more.
          if (String(e).includes('slow down')) {
            setMessage(String(e))
            stop.current = true
          }
        }
      }
      const b = books.get(key)
      const u = b ? undercutOf(order, item, b) : null
      if (u) state.found = [...state.found, u].sort((a, z) => z.by - a.by)
      state.done++
      setCheck({ ...state })
    }
    state.at = Date.now()
    setCheck({ ...state })
  }

  const reprice = (u: Undercut, price: number) =>
    act(`price-${u.order.id}`, async () => {
      await updateOrder(u.order.id, { platinum: price })
      setCheck((c) => (c ? { ...c, found: c.found.filter((x) => x.order.id !== u.order.id) } : c))
    })

  const checking = check !== null && check.done < check.total && !check.stopped

  return (
    <div className="listings">
      <div className="listings-head">
        <h3>warframe.market listings</h3>
        <span className="muted small">
          Signed in as{' '}
          <button type="button" className="link" onClick={() => openExternal(PROFILE_URL(account.user!.slug))}>
            {account.user?.ingameName}
          </button>
          {' · '}
          <button type="button" className="link" onClick={() => act('signout', signOut)}>
            Sign out
          </button>
        </span>
        <StatusPicker me={account.user} />
        <EarningsField />
        <span className="listings-tools">
          <button type="button" className="refresh" disabled={busy !== null} onClick={() => act('refresh', () => loadOrders(true))}>
            Refresh
          </button>
          <button type="button" className="refresh" disabled={busy !== null || !sells.length} onClick={() => act('vis', () => setAllVisible(!anyVisible))} title={anyVisible ? 'Hide every sell order, for when you go offline' : 'Show every sell order again'}>
            {anyVisible ? 'Hide all' : 'Show all'}
          </button>
          {checking ? (
            <button type="button" className="refresh" onClick={() => (stop.current = true)}>
              Stop ({check!.done}/{check!.total})
            </button>
          ) : (
            <button type="button" className="btn primary listings-undercut" disabled={!checkable(orders, index).length} onClick={() => void runCheck()} title="Compare each visible listing with the cheapest other seller online now">
              Undercuts
            </button>
          )}
        </span>
      </div>
      {account.keychainNote ? <p className="small status-warn">{account.keychainNote}</p> : null}
      {ordersError ? <p className="small status-warn">{ordersError}</p> : null}
      {message ? <p className="small status-warn">{message}</p> : null}

      {check ? (
        <div className="undercuts">
          <div className="undercuts-head small">
            {checking
              ? `Checking ${check.done + 1} of ${check.total}…`
              : check.found.length
                ? `${check.found.length} of ${check.total} listing${check.total === 1 ? '' : 's'} undercut`
                : check.stopped
                  ? `Stopped after ${check.done} of ${check.total}; none undercut so far.`
                  : `None of your ${check.total} visible listing${check.total === 1 ? ' is' : 's are'} undercut right now.`}
            {check.errors ? <span className="status-warn"> · {check.errors} could not be checked</span> : null}
            <button type="button" className="link" onClick={() => setCheck(null)}>
              Close
            </button>
          </div>
          {check.found.length ? (
            <ul className="undercut-list">
              {check.found.map((u) => {
                const per = u.order.perTrade ?? 1
                const mine = Math.round(u.order.platinum / per)
                return (
                  <li key={u.order.id}>
                    <ItemImage name={u.item.name} src={thumbUrl(u.item)} size={24} />
                    <span className="undercut-name">
                      <WikiLink name={u.item.name} />
                      {u.order.rank !== undefined ? <span className="muted small"> · rank {u.order.rank}</span> : null}
                      {u.order.subtype ? <span className="muted small"> · {subtypeLabel(u.order.subtype)}</span> : null}
                    </span>
                    <span className="small">
                      you <b>{mine} p</b> · {u.cheapest.user} <b className="plat">{u.cheapest.platinum} p</b>
                      <span className="muted"> ({u.under} cheaper, {u.cheapest.status === 'ingame' ? 'in game' : 'online'})</span>
                    </span>
                    <span className="undercut-actions">
                      <button type="button" className="refresh" disabled={busy !== null} onClick={() => reprice(u, u.cheapest.platinum * per)}>
                        Match {u.cheapest.platinum}
                      </button>
                      {u.cheapest.platinum > 1 ? (
                        <button type="button" className="refresh" disabled={busy !== null} onClick={() => reprice(u, undercutPrice(u))}>
                          Beat · {u.cheapest.platinum - 1}
                        </button>
                      ) : null}
                      <button type="button" className="link small" onClick={() => openSell({ item: u.item, order: u.order, have: haveOf(entries, u.item.slug, u.order.rank) })}>
                        Edit
                      </button>
                    </span>
                  </li>
                )
              })}
            </ul>
          ) : null}
        </div>
      ) : null}

      {orders === null ? (
        <p className="muted small">Loading your orders…</p>
      ) : rows.length === 0 ? (
        <p className="muted small">No orders yet. Press Sell on a row above to list it.</p>
      ) : (
        <table className="inv-table listings-table">
          <thead>
            <tr>
              <th>Item</th>
              <th>Order</th>
              <th className="num">Price</th>
              <th className="num">Quantity</th>
              <th className="num">You have</th>
              <th>Shown</th>
              <th aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {rows.map(({ order, item }) => (
              <ListingRow
                key={order.id}
                order={order}
                name={item?.name ?? 'Unknown item'}
                thumb={item ? thumbUrl(item) : []}
                have={item ? haveOf(entries, item.slug, order.rank) : null}
                busy={busy !== null}
                confirm={confirmDelete === order.id}
                onEdit={item ? () => openSell({ item, order, have: haveOf(entries, item.slug, order.rank) }) : undefined}
                onSold={order.type === 'sell' ? () => act(`sold-${order.id}`, () => closeOrder(order, order.perTrade ?? 1)) : undefined}
                onToggle={() => act(`vis-${order.id}`, () => updateOrder(order.id, { visible: !order.visible }))}
                onFix={(n) => act(`fix-${order.id}`, () => updateOrder(order.id, { quantity: n }))}
                onAskDelete={() => setConfirmDelete(order.id)}
                onDelete={() => act(`del-${order.id}`, () => deleteOrder(order.id).finally(() => setConfirmDelete(null)))}
                onKeep={() => setConfirmDelete(null)}
              />
            ))}
          </tbody>
        </table>
      )}
      <p className="muted small plat-credit">
        Every change here is sent when you press its button, through the same 2.5-requests-a-second limit as the prices. Undercuts looks at sellers who are online now, at
        the same rank and kind as your listing.
      </p>
    </div>
  )
}

function ListingRow(p: {
  order: Order
  name: string
  thumb: string[]
  have: number | null
  busy: boolean
  confirm: boolean
  onEdit?: () => void
  /** One sold: one piece, or one trade of a bundle. */
  onSold?: () => void
  onToggle: () => void
  onFix: (n: number) => void
  onAskDelete: () => void
  onDelete: () => void
  onKeep: () => void
}) {
  const o = p.order
  const per = o.perTrade ?? 1
  // Listed more than the inventory holds: offer to bring it down (to a whole number of trades).
  const short = o.type === 'sell' && p.have !== null && p.have > 0 && o.quantity > p.have ? Math.floor(p.have / per) * per : null
  return (
    <tr className={o.visible ? '' : 'listing-hidden'}>
      <td className="inv-item" onClick={p.onEdit} title={p.onEdit ? 'Edit this order' : undefined} style={p.onEdit ? { cursor: 'pointer' } : undefined}>
        <div className="inv-item-in">
          <ItemImage name={p.name} src={p.thumb} size={24} />
          <span>
            <WikiLink name={p.name} />
            {o.rank !== undefined ? <span className="muted small"> · rank {o.rank}</span> : null}
            {o.subtype ? <span className="muted small"> · {subtypeLabel(o.subtype)}</span> : null}
          </span>
          {o.type === 'sell' && p.have === 0 ? (
            <span className="listing-unseen" title="You are selling this, but no scan has seen it in your inventory. It may be sold already, or not scanned yet: press Scan now and go through that screen in the game.">
              Not seen in your inventory · scan again
            </span>
          ) : null}
        </div>
      </td>
      <td>
        <span className={`inv-tag ${o.type === 'sell' ? 'tag-sell' : 'tag-ducats'}`}>{o.type === 'sell' ? 'Selling' : 'Buying'}</span>
      </td>
      <td className="num">
        <span className="plat">{o.platinum} p</span>
        {per > 1 ? <span className="muted small"> per {per}</span> : null}
      </td>
      <td className="num">{o.quantity}</td>
      <td className="num">
        {p.have === null || o.type !== 'sell' ? (
          <span className="muted">–</span>
        ) : p.have === 0 ? (
          <span className="muted" title="Not in the inventory list: scan it, or it may be sold">
            0?
          </span>
        ) : short !== null ? (
          <span className="status-warn">
            {p.have}{' '}
            {short > 0 ? (
              <button type="button" className="link small" disabled={p.busy} onClick={() => p.onFix(short)} title={`Set the listing to ${short}`}>
                set to {short}
              </button>
            ) : null}
          </span>
        ) : (
          p.have
        )}
      </td>
      <td>
        <label className="plat-toggle" title={o.visible ? 'Others can see this order' : 'Hidden: only you can see it'}>
          <input type="checkbox" checked={o.visible} disabled={p.busy} onChange={p.onToggle} />
          {o.visible ? 'Visible' : 'Hidden'}
        </label>
      </td>
      <td className="listing-actions">
        {p.confirm ? (
          <>
            <button type="button" className="refresh danger" disabled={p.busy} onClick={p.onDelete}>
              Delete
            </button>
            <button type="button" className="refresh" onClick={p.onKeep}>
              Keep
            </button>
          </>
        ) : (
          <>
            {p.onSold ? (
              <button
                type="button"
                className="refresh listing-sold"
                disabled={p.busy}
                onClick={p.onSold}
                title={
                  (o.perTrade ?? 1) > 1
                    ? `One trade sold: takes ${o.perTrade} off this listing and adds ${o.platinum} p to your earnings`
                    : `One sold: takes 1 off this listing${o.quantity === 1 ? ' (which ends it)' : ''} and adds ${o.platinum} p to your earnings`
                }
              >
                Sold
              </button>
            ) : null}
            {p.onEdit ? (
              <button type="button" className="refresh" onClick={p.onEdit}>
                Edit
              </button>
            ) : null}
            <button type="button" className="icon-btn inv-del" aria-label={`Delete the order for ${p.name}`} title="Delete" onClick={p.onAskDelete}>
              ×
            </button>
          </>
        )}
      </td>
    </tr>
  )
}

/** The player's status on warframe.market, and buttons to change it. */
function StatusPicker({ me }: { me: Me | null }) {
  const st = useTradeStatus()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const shown = shownStatus(st, me)
  const label = TRADE_STATUSES.find((t) => t.id === shown)?.label ?? (shown === 'offline' ? 'Offline' : 'Unknown')
  const pick = (id: TradeStatus) => {
    setBusy(true)
    setErr(null)
    setTradeStatusOnSite(id)
      .catch((e) => setErr(String(e)))
      .finally(() => setBusy(false))
  }
  const holding = st?.connected && st.wanted && st.wanted !== 'invisible'
  return (
    <span className="wfm-status">
      <span className={`wfm-dot status-${shown ?? 'unknown'}`} aria-hidden />
      <span className="small">
        You are <strong>{label}</strong>
      </span>
      <span className="wfm-status-buttons" role="group" aria-label="warframe.market status">
        {TRADE_STATUSES.map((t) => (
          <button key={t.id} type="button" className={`wfm-status-btn${shown === t.id ? ' on' : ''}`} disabled={busy} aria-pressed={shown === t.id} title={t.hint} onClick={() => pick(t.id)}>
            {t.label}
          </button>
        ))}
      </span>
      {err || st?.error ? <span className="status-warn small">{err ?? st?.error}</span> : null}
      {holding ? <span className="muted small">Held while Plat Index is open; warframe.market shows you offline after it closes.</span> : null}
    </span>
  )
}

/** Platinum earned from sales marked with Sold (or Traded in the sell window), with a reset. */
function EarningsField() {
  const e = useEarnings()
  const [confirm, setConfirm] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const reset = () => {
    setErr(null)
    resetEarnings()
      .catch((x) => setErr(String(x)))
      .finally(() => setConfirm(false))
  }
  return (
    <span className="listings-earned" title={e?.since ? `Sales marked in Plat Index since ${new Date(e.since).toLocaleDateString()}` : 'Press Sold on a listing when you trade one'}>
      <span className="small muted">Earnings</span>
      <b className="plat">{(e?.total ?? 0).toLocaleString()} p</b>
      <span className="small muted">
        {e?.pieces ? `${e.pieces} sold` : 'nothing sold yet'}
      </span>
      {e?.sales ? (
        confirm ? (
          <span className="inv-confirm">
            <span className="small">Start from 0?</span>
            <button type="button" className="refresh danger" onClick={reset}>
              Reset
            </button>
            <button type="button" className="refresh" onClick={() => setConfirm(false)}>
              Keep
            </button>
          </span>
        ) : (
          <button type="button" className="link small" onClick={() => setConfirm(true)}>
            Reset…
          </button>
        )
      ) : null}
      {err ? <span className="status-warn small">{err}</span> : null}
    </span>
  )
}
