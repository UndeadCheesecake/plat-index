import { useEffect, useRef, useState } from 'react'
import { GLENN_JOKES, markSeen, pendingReleases, releaseFor, type ReleaseNote } from './whatsNew'

/** Cephalon Glenn: a floating shell with one eye that winks now and then, and a bow tie. */
export function GlennPortrait({ size = 96 }: { size?: number }) {
  return (
    <svg className="glenn" width={size} height={size} viewBox="0 0 100 100" aria-hidden>
      <defs>
        <radialGradient id="glenn-core" cx="50%" cy="42%" r="60%">
          <stop offset="0%" stopColor="#1d2a3d" />
          <stop offset="100%" stopColor="#0a0f18" />
        </radialGradient>
        <radialGradient id="glenn-eye" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#e9fffb" />
          <stop offset="45%" stopColor="#6ff2d9" />
          <stop offset="100%" stopColor="#1aa58f" />
        </radialGradient>
      </defs>
      <ellipse className="glenn-glow" cx="50" cy="92" rx="22" ry="4" fill="#6ff2d9" opacity="0.25" />
      <g className="glenn-body">
        {/* side fins */}
        <path d="M14 44 L4 38 L8 52 Z M86 44 L96 38 L92 52 Z" fill="#d6b260" opacity="0.85" />
        {/* antenna with a little light */}
        <line x1="50" y1="14" x2="56" y2="5" stroke="#d6b260" strokeWidth="2" strokeLinecap="round" />
        <circle className="glenn-tip" cx="57" cy="4" r="2.6" fill="#f0a43a" />
        {/* shell */}
        <path d="M50 12 L80 28 L80 60 L50 76 L20 60 L20 28 Z" fill="url(#glenn-core)" stroke="#d6b260" strokeWidth="2.5" strokeLinejoin="round" />
        <path d="M50 18 L74 31 M50 18 L26 31" stroke="#d6b260" strokeWidth="1" opacity="0.45" />
        {/* eye */}
        <circle cx="50" cy="43" r="15" fill="none" stroke="#6ff2d9" strokeWidth="1.2" opacity="0.5" />
        <g className="glenn-eye">
          <circle cx="50" cy="43" r="10" fill="url(#glenn-eye)" />
          <circle cx="53" cy="40" r="2.4" fill="#fff" opacity="0.9" />
        </g>
        <path className="glenn-lid" d="M39 43 Q50 49 61 43" fill="none" stroke="#6ff2d9" strokeWidth="2.5" strokeLinecap="round" />
        {/* bow tie */}
        <path d="M50 82 L39 76 L39 88 Z M50 82 L61 76 L61 88 Z" fill="#c46bd6" stroke="#8a3f9a" strokeWidth="1" strokeLinejoin="round" />
        <circle cx="50" cy="82" r="2.6" fill="#8a3f9a" />
      </g>
    </svg>
  )
}

/** The "What's new" card: shows itself once after an update, or when opened from Settings. */
export function WhatsNew(props: { open: boolean; onClose: () => void; version: string }) {
  const { version } = props
  // Read once at start: the notes due since the last version Glenn presented.
  const [due] = useState(() => pendingReleases(version))
  const [dismissed, setDismissed] = useState(false)
  const [joke, setJoke] = useState<number | null>(null)
  const okRef = useRef<HTMLButtonElement>(null)

  const auto = !dismissed && due.length > 0
  const visible = props.open || auto
  const releases: ReleaseNote[] = props.open ? [releaseFor(version)].filter((r): r is ReleaseNote => Boolean(r)) : due

  // Nothing due (a fresh install, or already seen): remember this version so the next update shows.
  useEffect(() => {
    if (due.length === 0) markSeen(version)
  }, [due, version])

  const close = () => {
    markSeen(version)
    setDismissed(true)
    setJoke(null)
    props.onClose()
  }

  useEffect(() => {
    if (!visible) return
    okRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible])

  if (!visible) return null
  const newest = releases[0]
  const speech = joke !== null ? GLENN_JOKES[joke % GLENN_JOKES.length] : newest?.greeting ?? 'Nothing new to report. I checked. Twice.'

  return (
    <div className="glenn-backdrop" onClick={close}>
      <section className="glenn-card" role="dialog" aria-modal="true" aria-labelledby="glenn-title" onClick={(e) => e.stopPropagation()}>
        <header className="glenn-head">
          <GlennPortrait />
          <div className="glenn-speech">
            <span className="glenn-name" id="glenn-title">
              Cephalon Glenn <span className="muted">· What's new in v{version}</span>
            </span>
            <p key={speech} className="glenn-bubble">{speech}</p>
          </div>
        </header>

        <div className="glenn-body-text">
          {releases.map((r) => (
            <div key={r.version} className="glenn-release">
              {releases.length > 1 ? <h3>v{r.version}</h3> : null}
              <ul>
                {r.items.map((it) => (
                  <li key={it.text}>
                    {it.text}
                    {it.quip ? <span className="glenn-quip"> {it.quip}</span> : null}
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {newest ? <p className="glenn-signoff">{newest.signoff}</p> : null}
        </div>

        <footer className="glenn-foot">
          <button type="button" className="link" onClick={() => setJoke((j) => (j === null ? Math.floor(Math.random() * GLENN_JOKES.length) : j + 1))}>
            Tell me a joke, Glenn
          </button>
          <button ref={okRef} type="button" className="btn primary" onClick={close}>
            Got it, Glenn
          </button>
        </footer>
      </section>
    </div>
  )
}
