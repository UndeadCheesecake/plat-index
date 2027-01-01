import { useEffect, useMemo, useRef, useState } from 'react'
import { ItemImage } from './images'
import { openExternal } from './links'
import { marketPage, thumbUrl } from './market'
import {
  PROFILE_URL,
  bestOtherBuyer,
  book as fetchBook,
  cheapestOther,
  closeOrder,
  closeSell,
  createOrder,
  defaultRank,
  defaultSubtype,
  deleteOrder,
  findOwnOrder,
  formProblem,
  itemDetail,
  openSell,
  orderFor,
  signIn,
  signInWithToken,
  subtypeLabel,
  updateOrder,
  useSelling,
  type AccountStatus,
  type Book,
  type ItemDetail,
  type OrderType,
} from './selling'

// The sell window: opened from an inventory row's Sell button or from a listing, it lists an item
// on warframe.market or edits a listing, with the item's live price list beside the form. Every
// change is one press of a button; nothing is sent on its own.

function whenAgo(at: number): string {
  const s = Math.max(0, Math.round((Date.now() - at) / 1000))
  return s < 60 ? 'just now' : `${Math.round(s / 60)} min ago`
}

/** Signing in, for the sell window and the listings panel. */
export function SignInPanel({ account, compact }: { account: AccountStatus | null; compact?: boolean }) {
  const [pasteOpen, setPasteOpen] = useState(false)
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const start = () => {
    setError(null)
    signIn().catch((e) => setError(String(e)))
  }
  const paste = () => {
    setBusy(true)
    setError(null)
    signInWithToken(token)
      .then(() => setToken(''))
      .catch((e) => setError(String(e)))
      .finally(() => setBusy(false))
  }
  return (
    <div className={compact ? 'sell-signin compact' : 'sell-signin'}>
      {compact ? null : (
        <p className="small">
          Listing items needs your warframe.market account. You sign in on warframe.market's own page in a separate window: Plat Index never sees your password, and keeps
          the sign-in in your system's keychain.
        </p>
      )}
      {account?.message ? <p className="small status-warn">{account.message}</p> : null}
      <div className="sell-signin-row">
        <button type="button" className="btn primary" onClick={start} disabled={account?.signingIn}>
          {account?.signingIn ? 'Waiting for you to sign in…' : 'Sign in on warframe.market'}
        </button>
        <button type="button" className="link small" onClick={() => setPasteOpen((o) => !o)}>
          {pasteOpen ? 'Hide' : 'Window blank? Paste a token instead'}
        </button>
      </div>
      {account?.signingIn ? <p className="muted small">Sign in in the window that opened. It closes by itself once you're in.</p> : null}
      {pasteOpen ? (
        <div className="sell-paste">
          <ol className="small">
            <li>In your own browser, open warframe.market and sign in.</li>
            <li>Press F12. Firefox: Storage, Cookies. Chrome or Edge: Application, Cookies.</li>
            <li>Pick https://warframe.market and copy the value of the cookie named JWT.</li>
          </ol>
          <div className="sell-signin-row">
            <input type="password" placeholder="Paste the JWT value" value={token} onChange={(e) => setToken(e.target.value)} spellCheck={false} autoComplete="off" />
            <button type="button" className="refresh" disabled={busy || token.trim().length < 20} onClick={paste}>
              {busy ? 'Checking…' : 'Use this token'}
            </button>
          </div>
          <p className="muted small">The token stays valid while that browser stays signed in. Signing out here forgets it without signing your browser out.</p>
        </div>
      ) : null}
      {error ? <p className="small status-warn">{error}</p> : null}
    </div>
  )
}

function PriceList({ book, error, side, setSide, type, onPick, loading }: { book: Book | null; error: string | null; side: OrderType; setSide: (s: OrderType) => void; type: OrderType; onPick: (p: number) => void; loading: boolean }) {
  const rows = book ? (side === 'sell' ? book.sell : book.buy) : []
  return (
    <aside className="sell-book" aria-label="Current prices">
      <div className="sell-book-head">
        <span className="sell-label">Online now</span>
        <div className="sell-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={side === 'sell'} className={side === 'sell' ? 'on' : ''} onClick={() => setSide('sell')}>
            Sellers
          </button>
          <button type="button" role="tab" aria-selected={side === 'buy'} className={side === 'buy' ? 'on' : ''} onClick={() => setSide('buy')}>
            Buyers
          </button>
        </div>
      </div>
      {error ? <p className="small status-warn">{error}</p> : null}
      {!book && !error ? <p className="muted small">{loading ? 'Getting prices…' : ''}</p> : null}
      {book && rows.length === 0 ? <p className="muted small">No one online is {side === 'sell' ? 'selling' : 'buying'} this right now.</p> : null}
      {rows.length ? (
        <ol className="sell-book-list">
          {rows.map((r, i) => (
            <li key={`${r.user}-${i}`} className={r.mine ? 'mine' : ''}>
              <button type="button" className="sell-book-price" onClick={() => onPick(r.platinum)} title={`Use ${r.platinum} p as the ${type === 'sell' ? 'asking' : 'offered'} price`}>
                {r.platinum} p
              </button>
              <span className="sell-book-qty">×{r.quantity}</span>
              <span className={`sell-dot ${r.status}`} title={r.status === 'ingame' ? 'In game' : 'Online'} />
              <span className="sell-book-user">{r.mine ? 'You' : r.user}</span>
              {r.perTrade > 1 ? <span className="muted small">{r.perTrade} a trade</span> : null}
            </li>
          ))}
        </ol>
      ) : null}
      {book ? <p className="muted small sell-book-foot">Updated {whenAgo(book.fetchedAt)} · click a price to use it</p> : null}
    </aside>
  )
}

function NumberField({ label, value, setValue, min, max, id }: { label: string; value: string; setValue: (v: string) => void; min: number; max: number; id: string }) {
  const n = Number.parseInt(value, 10)
  const step = (d: number) => setValue(String(Math.min(max, Math.max(min, (Number.isFinite(n) ? n : min) + d))))
  return (
    <label className="sell-field" htmlFor={id}>
      <span className="sell-label">{label}</span>
      <span className="sell-stepper">
        <button type="button" onClick={() => step(-1)} aria-label={`${label}: one less`}>
          −
        </button>
        <input id={id} type="number" inputMode="numeric" min={min} max={max} value={value} onChange={(e) => setValue(e.target.value)} />
        <button type="button" onClick={() => step(1)} aria-label={`${label}: one more`}>
          +
        </button>
      </span>
    </label>
  )
}

export function SellDialog() {
  const { account, orders, target } = useSelling()
  const [detail, setDetail] = useState<ItemDetail | null>(null)
  const [detailError, setDetailError] = useState<string | null>(null)
  const [type, setType] = useState<OrderType>('sell')
  const [visible, setVisible] = useState(true)
  const [price, setPrice] = useState('')
  const [qty, setQty] = useState('1')
  const [perTrade, setPerTrade] = useState(1)
  const [rank, setRank] = useState<number | undefined>(undefined)
  const [subtype, setSubtype] = useState<string | undefined>(undefined)
  const [book, setBook] = useState<Book | null>(null)
  const [bookError, setBookError] = useState<string | null>(null)
  const [bookLoading, setBookLoading] = useState(false)
  const [side, setSide] = useState<OrderType>('sell')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<'delete' | 'sold' | null>(null)
  const [soldQty, setSoldQty] = useState('1')
  const closeRef = useRef<HTMLButtonElement>(null)
  const editing = target?.order
  const slug = target?.item.slug

  // A new item: load what it takes (ranks, subtypes, bundles) and start the form from the inventory row or the listing.
  useEffect(() => {
    if (!target) return
    setDetail(null)
    setDetailError(null)
    setBook(null)
    setBookError(null)
    setError(null)
    setNote(target.flash ?? null)
    setConfirm(null)
    const o = target.order
    setType(o?.type ?? 'sell')
    setSide(o?.type ?? 'sell')
    setVisible(o?.visible ?? true)
    setPrice(o ? String(o.platinum) : target.plat ? String(target.plat) : '')
    setQty(String(o?.quantity ?? Math.max(1, target.have ?? 1)))
    setPerTrade(o?.perTrade ?? 1)
    let alive = true
    itemDetail(target.item.slug)
      .then((d) => {
        if (!alive) return
        setDetail(d)
        setRank(o?.rank ?? defaultRank(d, target.rank))
        setSubtype(o?.subtype ?? defaultSubtype(d))
      })
      .catch((e) => alive && setDetailError(String(e)))
    return () => {
      alive = false
    }
  }, [target])

  // The price list: one request per item every two minutes at most; rank and subtype are picked out of it here.
  const loadBook = () => {
    if (!slug || !detail) return
    setBookLoading(true)
    fetchBook(slug, detail.maxRank ? (rank ?? 0) : null, subtype ?? null)
      .then((b) => {
        setBook(b)
        setBookError(null)
      })
      .catch((e) => setBookError(String(e)))
      .finally(() => setBookLoading(false))
  }
  useEffect(loadBook, [slug, detail, rank, subtype, orders])

  useEffect(() => {
    if (!target) return
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeSell()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [target])

  const existing = useMemo(() => (editing ? undefined : findOwnOrder(orders, target?.item, type, rank, subtype)), [editing, orders, target, type, rank, subtype])

  if (!target) return null
  const item = target.item
  const platinum = Number.parseInt(price, 10)
  const quantity = Number.parseInt(qty, 10)
  const problem = formProblem(platinum, quantity, detail?.bulkTradable ? perTrade : 1)
  const cheapest = book ? cheapestOther(book) : undefined
  const buyer = book ? bestOtherBuyer(book) : undefined
  const bundle = detail?.bulkTradable && perTrade > 1
  const each = bundle && Number.isFinite(platinum) ? Math.round(platinum / perTrade) : platinum
  const trades = bundle && Number.isFinite(quantity) ? quantity / perTrade : quantity
  const total = Number.isFinite(platinum) && Number.isFinite(trades) ? platinum * trades : null
  const pick = (p: number) => setPrice(String(Math.max(1, p) * (bundle ? perTrade : 1)))
  const signedIn = account?.signedIn

  // `done` is shown when the job keeps this window on the same order; a job that reopens it passes its note as `flash`.
  const run = (label: string, job: () => Promise<unknown>, done?: string) => {
    setBusy(label)
    setError(null)
    setNote(null)
    job()
      .then(() => done && setNote(done))
      .catch((e) => setError(String(e)))
      .finally(() => {
        setBusy(null)
        setConfirm(null)
      })
  }

  const submit = () => {
    if (!detail || problem) return
    if (editing) {
      run('save', () => updateOrder(editing.id, { platinum, quantity, visible, ...(detail.bulkTradable ? { perTrade } : {}) }).then((o) => openSell({ ...target, order: o, flash: 'Saved on warframe.market.' })))
    } else {
      const body = orderFor(detail, { type, platinum, quantity, visible, perTrade, rank, subtype })
      const flash = visible ? 'Listed. It shows on warframe.market now.' : 'Listed, hidden. Tick Visible when you are ready to trade.'
      run('create', () => createOrder(body).then((o) => openSell({ ...target, order: o, flash })))
    }
  }

  const sold = Math.min(Number.parseInt(soldQty, 10) || 0, editing?.quantity ?? 0)

  return (
    <div className="sell-backdrop" onMouseDown={(e) => e.target === e.currentTarget && closeSell()}>
      <section className="sell-card" role="dialog" aria-modal="true" aria-labelledby="sell-title">
        <header className="sell-head">
          <span className="sell-thumb">
            <ItemImage name={item.name} src={thumbUrl(item)} size={48} />
          </span>
          <div className="sell-title">
            <span className="sell-kicker">{editing ? (editing.type === 'sell' ? 'Your listing' : 'Your buy order') : 'New order'} · warframe.market</span>
            <h2 id="sell-title">{item.name}</h2>
            <span className="muted small">
              {target.have !== undefined ? `You have ${target.have}` : null}
              {target.have !== undefined && (detail?.ducats ?? item.ducats) ? ' · ' : null}
              {(detail?.ducats ?? item.ducats) ? `${detail?.ducats ?? item.ducats} ducats` : null}
              {' · '}
              <button type="button" className="link" onClick={() => openExternal(marketPage(item.slug))}>
                item page
              </button>
            </span>
          </div>
          <button ref={closeRef} type="button" className="icon-btn sell-x" aria-label="Close" onClick={closeSell}>
            ×
          </button>
        </header>

        <div className="sell-body">
          <div className="sell-form">
            {!signedIn ? (
              <SignInPanel account={account} />
            ) : detailError ? (
              <p className="small status-warn">{detailError}</p>
            ) : !detail ? (
              <p className="muted small">Loading the item…</p>
            ) : (
              <>
                <div className="sell-seg" role="radiogroup" aria-label="Order type">
                  {(['sell', 'buy'] as const).map((t) => (
                    <button key={t} type="button" role="radio" aria-checked={type === t} className={type === t ? 'on' : ''} disabled={!!editing} onClick={() => { setType(t); setSide(t) }}>
                      {t === 'sell' ? 'Selling' : 'Buying'}
                    </button>
                  ))}
                </div>

                {existing ? (
                  <p className="small sell-hint">
                    You already {existing.type === 'sell' ? 'list this' : 'buy this'} at {existing.platinum} p.{' '}
                    <button type="button" className="link" onClick={() => openSell({ ...target, order: existing })}>
                      Edit that order
                    </button>
                  </p>
                ) : null}

                <div className="sell-grid">
                  <NumberField id="sell-price" label={bundle ? `Price for ${perTrade}` : 'Price each'} value={price} setValue={setPrice} min={1} max={900000} />
                  <NumberField id="sell-qty" label="Quantity" value={qty} setValue={setQty} min={1} max={9999} />
                  {detail.maxRank ? (
                    <label className="sell-field">
                      <span className="sell-label">Rank</span>
                      <select value={rank ?? 0} disabled={!!editing} onChange={(e) => setRank(Number(e.target.value))}>
                        {Array.from({ length: detail.maxRank + 1 }, (_, r) => (
                          <option key={r} value={r}>
                            {r === detail.maxRank ? `${r} (max)` : r}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : null}
                  {detail.subtypes.length ? (
                    <label className="sell-field">
                      <span className="sell-label">Kind</span>
                      <select value={subtype} disabled={!!editing} onChange={(e) => setSubtype(e.target.value)}>
                        {detail.subtypes.map((s) => (
                          <option key={s} value={s}>
                            {subtypeLabel(s)}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : null}
                  {detail.bulkTradable ? (
                    <label className="sell-field">
                      <span className="sell-label">Per trade</span>
                      <select value={perTrade} onChange={(e) => setPerTrade(Number(e.target.value))}>
                        {[1, 2, 3, 4, 5, 6].map((n) => (
                          <option key={n} value={n}>
                            {n}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : null}
                </div>

                <div className="sell-chips">
                  {type === 'sell' && cheapest ? (
                    <>
                      <button type="button" className="sell-chip" onClick={() => pick(cheapest.platinum)}>
                        Match cheapest · {cheapest.platinum} p
                      </button>
                      {cheapest.platinum > 1 ? (
                        <button type="button" className="sell-chip" onClick={() => pick(cheapest.platinum - 1)}>
                          1 under · {cheapest.platinum - 1} p
                        </button>
                      ) : null}
                    </>
                  ) : null}
                  {type === 'buy' && buyer ? (
                    <button type="button" className="sell-chip" onClick={() => pick(buyer.platinum + 1)}>
                      1 over best buyer · {buyer.platinum + 1} p
                    </button>
                  ) : null}
                  {target.have && target.have > 0 && type === 'sell' ? (
                    <button type="button" className="sell-chip" onClick={() => setQty(String(target.have))}>
                      All {target.have}
                    </button>
                  ) : null}
                </div>

                <label className="sell-check">
                  <input type="checkbox" checked={visible} onChange={(e) => setVisible(e.target.checked)} />
                  Visible on warframe.market
                  <span className="muted small"> · {visible ? 'others can see it and whisper you' : 'saved, but only you can see it'}</span>
                </label>
              </>
            )}
          </div>
          <PriceList book={book} error={bookError} side={side} setSide={setSide} type={type} onPick={pick} loading={bookLoading} />
        </div>

        <footer className="sell-foot">
          <div className="sell-summary small">
            {error ? (
              <span className="status-warn">{error}</span>
            ) : note ? (
              <span className="sell-ok">
                {note}{' '}
                {account?.user ? (
                  <button type="button" className="link" onClick={() => openExternal(PROFILE_URL(account.user!.slug))}>
                    See your profile
                  </button>
                ) : null}
              </span>
            ) : signedIn && detail ? (
              problem ? (
                <span className="muted">{problem}</span>
              ) : (
                <span>
                  {bundle ? `${trades} trades of ${perTrade} at ${platinum} p (${each} p each)` : `${quantity} × ${platinum} p`} = <b className="plat">{total} p</b>
                  {cheapest && type === 'sell' ? <span className="muted"> · cheapest online {cheapest.platinum} p</span> : null}
                </span>
              )
            ) : null}
          </div>
          <div className="sell-actions">
            {signedIn && editing && confirm === 'delete' ? (
              <>
                <span className="small">Delete this order?</span>
                <button type="button" className="refresh danger" disabled={busy !== null} onClick={() => run('delete', () => deleteOrder(editing.id).then(closeSell))}>
                  Delete
                </button>
                <button type="button" className="refresh" onClick={() => setConfirm(null)}>
                  Keep
                </button>
              </>
            ) : signedIn && editing && confirm === 'sold' ? (
              <>
                <span className="small">How many traded?</span>
                <input className="sell-sold" type="number" min={1} max={editing.quantity} value={soldQty} onChange={(e) => setSoldQty(e.target.value)} aria-label="How many traded" />
                <button
                  type="button"
                  className="refresh"
                  disabled={busy !== null || sold < 1}
                  onClick={() =>
                    run('sold', () => closeOrder(editing, sold).then(() => (sold >= editing.quantity ? closeSell() : openSell({ ...target, order: { ...editing, quantity: editing.quantity - sold }, flash: `Marked ${sold} as traded.` }))))
                  }
                >
                  Mark {sold} traded
                </button>
                <button type="button" className="refresh" onClick={() => setConfirm(null)}>
                  Back
                </button>
              </>
            ) : (
              <>
                {signedIn && editing ? (
                  <>
                    <button type="button" className="refresh danger" onClick={() => setConfirm('delete')}>
                      Delete…
                    </button>
                    <button
                      type="button"
                      className="refresh"
                      onClick={() => {
                        setSoldQty(String(editing.perTrade ?? 1))
                        setConfirm('sold')
                      }}
                    >
                      Traded…
                    </button>
                  </>
                ) : (
                  <button type="button" className="refresh" onClick={closeSell}>
                    Cancel
                  </button>
                )}
                {signedIn ? (
                  <button type="button" className="btn primary" disabled={!detail || !!problem || busy !== null} onClick={submit}>
                    {busy === 'create' || busy === 'save' ? 'Sending…' : editing ? 'Save changes' : type === 'sell' ? 'List for sale' : 'Post buy order'}
                  </button>
                ) : null}
              </>
            )}
          </div>
        </footer>
      </section>
    </div>
  )
}
