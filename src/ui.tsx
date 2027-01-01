import { createContext, isValidElement, useContext, useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { countdown, msUntil } from './format'
import { UiIcon } from './icons'

/** Set by the World page around each movable card: a drag handle on the left and a collapse toggle. */
export interface SectionChrome {
  collapsed: boolean
  toggleCollapsed: () => void
  /** Starts a drag. Pointer events rather than HTML drag and drop, which the Linux webview handles badly. */
  onHandlePointerDown: (e: PointerEvent) => void
}

export const SectionChromeContext = createContext<SectionChrome | null>(null)

export function Section(props: { id: string; title: string; icon?: string; note?: ReactNode; children: ReactNode }) {
  const chrome = useContext(SectionChromeContext)
  const collapsed = chrome?.collapsed ?? false
  return (
    <section className={`section${collapsed ? ' collapsed' : ''}`} id={props.id} aria-labelledby={`${props.id}-title`}>
      <header className="section-head">
        {chrome ? (
          <span
            className="drag-handle"
            onPointerDown={chrome.onHandlePointerDown}
            title="Drag to move this card"
            aria-label={`Move ${props.title}`}
            role="button"
          >
            <svg viewBox="0 0 12 18" width="10" height="16" aria-hidden>
              {[3, 9].map((x) => [3, 9, 15].map((y) => <circle key={`${x}${y}`} cx={x} cy={y} r="1.6" fill="currentColor" />))}
            </svg>
          </span>
        ) : null}
        {props.icon ? <span className="section-icon"><UiIcon name={props.icon} size={16} /></span> : null}
        <h2 id={`${props.id}-title`}>{props.title}</h2>
        {chrome ? (
          <button type="button" className="collapse-btn" aria-expanded={!collapsed} aria-label={collapsed ? `Show ${props.title}` : `Hide ${props.title}`} onClick={chrome.toggleCollapsed}>
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
              <path d={collapsed ? 'M6 9l6 6 6-6' : 'M6 15l6-6 6 6'} />
            </svg>
          </button>
        ) : null}
        {props.note ? <div className="section-note">{props.note}</div> : null}
      </header>
      {collapsed ? null : props.children}
    </section>
  )
}

/** A round tick box. Ticked items fade so what is left stands out. */
export function Check(props: { done: boolean; onToggle: () => void; label?: string }) {
  return (
    <button
      type="button"
      className={`check${props.done ? ' on' : ''}`}
      role="checkbox"
      aria-checked={props.done}
      aria-label={props.label ?? (props.done ? 'Mark as not done' : 'Mark as done')}
      title={props.done ? 'Done. Click to undo.' : 'Mark as done'}
      onClick={(e) => {
        e.stopPropagation()
        props.onToggle()
      }}
    >
      {props.done ? <UiIcon name="check" size={14} /> : null}
    </button>
  )
}

/**
 * True for a moment after `key` changes (not on first render): drives a soft glow when a timed
 * card rolls over to new content, such as a new sortie or the next cycle phase.
 */
export function useFlashOnChange(key: string | number | undefined | null): boolean {
  const prev = useRef(key)
  const [flash, setFlash] = useState(false)
  useEffect(() => {
    if (prev.current === key) return
    const had = prev.current
    prev.current = key
    // A card that just got its first data is not a change.
    if (had === undefined || had === null || had === '') return
    setFlash(true)
    const t = window.setTimeout(() => setFlash(false), 1600)
    return () => window.clearTimeout(t)
  }, [key])
  return flash
}

/** The `to` of a <Timer>, so a card flashes by itself when its countdown target moves. */
function timerTarget(timer: ReactNode): string | undefined {
  if (!isValidElement(timer)) return undefined
  const to = (timer.props as { to?: unknown }).to
  return typeof to === 'string' ? to : undefined
}

export function Card(props: {
  title: ReactNode
  sub?: ReactNode
  timer?: ReactNode
  icon?: ReactNode
  children?: ReactNode
  tone?: string
  check?: { done: boolean; toggle: () => void }
  /** A star that pins the card to Favorites, or sends it back. */
  pin?: { pinned: boolean; toggle: () => void; label: string }
  /** When this changes the card glows softly once. Defaults to the timer's end time. */
  changeKey?: string
}) {
  const flash = useFlashOnChange(props.changeKey ?? timerTarget(props.timer))
  const done = props.check?.done
  // A finished card folds down to its title line; the arrow opens it again for a look.
  const [peek, setPeek] = useState(false)
  const folded = Boolean(done) && !peek
  return (
    <article className={`card${props.tone ? ` tone-${props.tone}` : ''}${done ? ' done' : ''}${folded ? ' folded' : ''}${flash ? ' flash' : ''}`}>
      <div className="card-head">
        {props.icon ? <span className="card-icon">{props.icon}</span> : null}
        <div className="card-titles">
          <h3>{props.title}</h3>
          {props.sub && !folded ? <div className="card-sub">{props.sub}</div> : null}
        </div>
        {done && props.children ? (
          <button type="button" className="icon-btn fold-btn" onClick={() => setPeek(!peek)} aria-expanded={!folded} aria-label={folded ? 'Show details' : 'Fold'}>
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
              <path d={folded ? 'M6 9l6 6 6-6' : 'M6 15l6-6 6 6'} />
            </svg>
          </button>
        ) : null}
        {props.timer ? <div className="card-timer">{props.timer}</div> : null}
        {props.pin ? (
          <button
            type="button"
            className={`pin-btn${props.pin.pinned ? ' pinned' : ''}`}
            onClick={props.pin.toggle}
            aria-pressed={props.pin.pinned}
            title={props.pin.pinned ? `Move ${props.pin.label} back from Favorites` : `Show ${props.pin.label} in Favorites`}
            aria-label={props.pin.pinned ? `Unpin ${props.pin.label}` : `Pin ${props.pin.label} to Favorites`}
          >
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden>
              <path d="M12 3.2l2.6 5.5 6 .7-4.4 4.1 1.2 5.9L12 16.5 6.6 19.4l1.2-5.9L3.4 9.4l6-.7z" fill={props.pin.pinned ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
            </svg>
          </button>
        ) : null}
        {props.check ? <Check done={props.check.done} onToggle={props.check.toggle} /> : null}
      </div>
      {props.children && !folded ? <div className="card-body">{props.children}</div> : null}
    </article>
  )
}

/** A live countdown to `to`. Turns amber under 10 minutes and says "refreshing" once passed. */
export function Timer(props: { to: string | undefined; now: number; label?: string }) {
  const ms = msUntil(props.to, props.now)
  if (ms === null) return null
  const soon = ms > 0 && ms < 10 * 60_000
  const title = props.to ? new Date(props.to).toLocaleString() : undefined
  return (
    <span className={`timer${soon ? ' soon' : ''}${ms <= 0 ? ' done' : ''}`} title={title}>
      {props.label ? <span className="timer-label">{props.label} </span> : null}
      {ms <= 0 ? 'refreshing…' : countdown(ms)}
    </span>
  )
}

export function Empty(props: { children: ReactNode }) {
  return <div className="empty">{props.children}</div>
}

export function Chip(props: { active: boolean; onClick: () => void; children: ReactNode; count?: number }) {
  return (
    <button type="button" className={`chip${props.active ? ' active' : ''}`} aria-pressed={props.active} onClick={props.onClick}>
      {props.children}
      {props.count !== undefined ? <span className="chip-count">{props.count}</span> : null}
    </button>
  )
}

export function Progress(props: { value: number; left?: string; right?: string; middle?: ReactNode; leftTone?: string; rightTone?: string }) {
  const pct = Math.max(0, Math.min(100, props.value))
  return (
    <div className="progress">
      <div className="progress-bar" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
        <div className={`progress-fill ${props.leftTone ?? ''}`} style={{ width: `${pct}%` }} />
        <div className={`progress-rest ${props.rightTone ?? ''}`} style={{ width: `${100 - pct}%` }} />
      </div>
      {props.left || props.right ? (
        <div className="progress-labels">
          <span>{props.left}</span>
          {props.middle ? <span className="progress-middle">{props.middle}</span> : null}
          <span>{props.right}</span>
        </div>
      ) : null}
    </div>
  )
}
