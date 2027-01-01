import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { autoCheckOn, checkForUpdates, noteLines, setAutoCheck, startUpdateChecks, updateStatus, useUpdates } from './updates'

/** The Update button in the top bar, only there when a newer version is out, and its dialog. */
export function UpdateButton() {
  const { info } = useUpdates()
  const [open, setOpen] = useState(false)
  useEffect(() => startUpdateChecks(), [])
  if (!info?.version) return null
  return (
    <>
      <button type="button" className="btn primary update-btn" onClick={() => setOpen(true)}>
        Update to v{info.version}
      </button>
      {/* On the page itself: inside the top bar it would end up behind the page's content. */}
      {open ? createPortal(<UpdateDialog version={info.version} notes={info.notes} onClose={() => setOpen(false)} />, document.body) : null}
    </>
  )
}

const mb = (bytes: number) => Math.round(bytes / 1_000_000)

function UpdateDialog(props: { version: string; notes: string | null; onClose: () => void }) {
  const { onClose } = props
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<{ downloaded: number; total: number | null } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const goRef = useRef<HTMLButtonElement>(null)

  // Again after a failed try: the button loses the focus while it is disabled.
  useEffect(() => {
    if (!busy) goRef.current?.focus()
  }, [busy])
  useEffect(() => {
    const un = listen<{ downloaded: number; total: number | null }>('update-progress', (e) => setProgress(e.payload))
    return () => {
      void un.then((f) => f())
    }
  }, [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, onClose])

  const start = () => {
    setBusy(true)
    setError(null)
    setProgress(null)
    invoke('update_install').catch((e) => {
      setError(String(e))
      setBusy(false)
    })
  }

  const lines = noteLines(props.notes)
  const percent = progress?.total ? Math.min(100, Math.round((progress.downloaded / progress.total) * 100)) : null
  const downloaded = percent === 100
  return (
    <div className="sell-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <section className="sell-card update-card" role="dialog" aria-modal="true" aria-labelledby="update-title">
        <header className="sell-head">
          <div className="sell-title">
            <span className="sell-kicker">You have v{__APP_VERSION__}</span>
            <h2 id="update-title">Plat Index v{props.version}</h2>
          </div>
        </header>
        <div className="update-body">
          {lines.length ? <ul>{lines.map((l, i) => <li key={i}>{l}</li>)}</ul> : null}
          {busy ? (
            <div role="status">
              <div className="progress-bar" aria-hidden>
                <div className="progress-fill" style={{ width: `${percent ?? 0}%` }} />
                <div className="progress-rest" style={{ width: `${100 - (percent ?? 0)}%` }} />
              </div>
              <p className="small muted">
                {downloaded
                  ? 'Installing. Plat Index closes and opens again by itself.'
                  : progress
                    ? `Downloading: ${mb(progress.downloaded)}${progress.total ? ` of ${mb(progress.total)}` : ''} MB`
                    : 'Starting the download…'}
              </p>
            </div>
          ) : error ? (
            <p className="small status-warn" role="alert">{error}</p>
          ) : (
            <p className="small muted">Plat Index closes and opens again by itself. Your checks, inventory and settings are kept.</p>
          )}
        </div>
        <footer className="sell-foot">
          <button type="button" className="link" disabled={busy} onClick={onClose}>Not now</button>
          <button ref={goRef} type="button" className="btn primary" disabled={busy} onClick={start}>
            {busy ? 'Updating…' : error ? 'Try again' : 'Update and restart'}
          </button>
        </footer>
      </section>
    </div>
  )
}

/** The Updates section in Settings. */
export function UpdateSettings() {
  const updates = useUpdates()
  const [auto, setAuto] = useState(autoCheckOn)
  return (
    <section className="set-group">
      <h3>Updates</h3>
      <label className="toggle">
        <input type="checkbox" checked={auto} onChange={(e) => { setAutoCheck(e.target.checked); setAuto(e.target.checked) }} />
        <span>Check for new versions by itself</span>
      </label>
      <p className="muted small">Asks GitHub now and then. An Update button shows at the top when there is one; nothing installs until you click it.</p>
      <div className="row">
        <button type="button" className="refresh" disabled={updates.checking} onClick={() => void checkForUpdates()}>Check now</button>
        <span className="muted small" role="status">{updateStatus(updates, __APP_VERSION__)}</span>
      </div>
    </section>
  )
}
