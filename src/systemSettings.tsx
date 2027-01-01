import { invoke } from '@tauri-apps/api/core'
import { useEffect, useState } from 'react'
import { appHealth, isGamingMode, setGamingMode, type AppHealth } from './system'
import { Chip } from './ui'

const inApp = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

interface RenderInfo {
  supported: boolean
  mode: string
  xwayland: boolean
  activeMode: string
  activeXwayland: boolean
  nvidia: string | null
  wayland: boolean
}

interface UnreadTiles {
  enabled: boolean
  folder: string
  count: number
}

const MODES: { id: string; label: string; hint: string }[] = [
  { id: 'software', label: 'Software rendering (GPU off)', hint: 'The default. No GPU compositing: the CPU draws the page, so the graphics card can idle. Pick a GPU mode above for smoother scrolling.' },
  { id: 'auto', label: 'GPU, automatic', hint: "GPU drawing with WebKit's DMA-BUF renderer off, plus NVIDIA's explicit sync off on NVIDIA under Wayland." },
  { id: 'hardware', label: 'Hardware accelerated', hint: "WebKit's own defaults, nothing switched off. Smoothest scrolling where the driver copes; parts of the page can show up blank on some drivers." },
  { id: 'nvidia', label: 'NVIDIA compatibility', hint: 'DMA-BUF renderer off and explicit sync off on any desktop. Try this first if the window turns grey or blank on an NVIDIA card.' },
]

/** Settings sections for the app shell: Gaming Mode, Linux rendering, diagnostics. */
export function SystemSettings(props: { open: boolean }) {
  const [gaming, setGaming] = useState(isGamingMode)
  const [render, setRender] = useState<RenderInfo | null>(null)
  const [report, setReport] = useState<string | null>(null)
  const [unread, setUnread] = useState<UnreadTiles | null>(null)
  const [unreadError, setUnreadError] = useState<string | null>(null)
  const [restartError, setRestartError] = useState<string | null>(null)

  useEffect(() => {
    if (!props.open || !inApp) return
    invoke<RenderInfo>('get_render_settings').then(setRender).catch(() => setRender(null))
    invoke<UnreadTiles>('unread_tiles').then(setUnread).catch(() => setUnread(null))
  }, [props.open])

  const changeUnread = (command: string, args?: Record<string, unknown>) => {
    invoke<UnreadTiles>(command, args)
      .then((u) => {
        setUnread(u)
        setUnreadError(null)
      })
      .catch((e) => setUnreadError(String(e)))
  }

  const saveRender = (mode: string, xwayland: boolean) => {
    invoke('set_render_settings', { mode, xwayland })
      .then(() => setRender((r) => (r ? { ...r, mode, xwayland } : r)))
      .catch(() => undefined)
  }
  const pending = render && (render.mode !== render.activeMode || render.xwayland !== render.activeXwayland)
  const current = MODES.find((m) => m.id === render?.mode) ?? MODES[0]

  return (
    <>
      <section className="set-group">
        <h3>Gaming Mode</h3>
        <label className="toggle">
          <input type="checkbox" checked={gaming} onChange={(e) => { setGamingMode(e.target.checked); setGaming(e.target.checked) }} />
          <span>Go easy on the computer while you play</span>
        </label>
        <p className="muted small">
          Switches off animations and lets timers count down every 5 seconds while the window is not in front. Notifications,
          alarms, the chime and data refreshes carry on as usual. It changes nothing outside this app.
        </p>
      </section>

      {render?.supported ? (
        <section className="set-group">
          <h3>Rendering</h3>
          <div className="chips">
            {MODES.map((m) => (
              <Chip key={m.id} active={render.mode === m.id} onClick={() => saveRender(m.id, render.xwayland)}>
                {m.label}
              </Chip>
            ))}
          </div>
          <p className="muted small">{current.hint}</p>
          {render.wayland || render.xwayland ? (
            <label className="toggle">
              <input type="checkbox" checked={render.xwayland} onChange={(e) => saveRender(render.mode, e.target.checked)} />
              <span>Run through XWayland</span>
            </label>
          ) : null}
          <p className="muted small">
            {render.nvidia ? `NVIDIA driver ${render.nvidia} found. ` : ''}
            Rendering is set up before the window opens, so a change takes effect after a restart. Variables you set yourself (like
            WEBKIT_DISABLE_DMABUF_RENDERER) always win. WebKit's sandbox stays on in every mode.
          </p>
          {pending ? (
            <div className="row">
              <button
                type="button"
                className="refresh"
                onClick={() => invoke('restart_app').catch((e) => setRestartError(String(e)))}
              >
                Restart now
              </button>
              <span className="muted small">{restartError ? `Could not restart: ${restartError}. Close and open the app instead.` : 'Your checks and settings are kept.'}</span>
            </div>
          ) : null}
        </section>
      ) : null}

      {unread ? (
        <section className="set-group">
          <h3>Pictures of unread tiles</h3>
          <label className="toggle">
            <input type="checkbox" checked={unread.enabled} onChange={(e) => changeUnread('set_unread_tiles', { enabled: e.target.checked })} />
            <span>Save a picture of each inventory tile the scanner can't read</span>
          </label>
          <p className="muted small">
            They help to find out why an item was missed. Only the tile itself is saved, not the rest of the screen. The pictures
            stay on this computer, in {unread.folder}, and the app never sends them anywhere. The newest 100 are kept.
          </p>
          <div className="row">
            <button type="button" className="refresh" onClick={() => invoke('open_unread_tiles').then(() => setUnreadError(null)).catch((e) => setUnreadError(String(e)))}>
              Open the folder
            </button>
            {unread.count > 0 ? (
              <button type="button" className="link" onClick={() => changeUnread('delete_unread_tiles')}>
                Delete {unread.count === 1 ? 'the saved picture' : `all ${unread.count} pictures`}
              </button>
            ) : (
              <span className="muted small">None saved yet.</span>
            )}
            {unreadError ? <span className="muted small">That didn't work: {unreadError}</span> : null}
          </div>
        </section>
      ) : null}

      {inApp ? (
        <section className="set-group">
          <h3>Diagnostics</h3>
          <p className="muted small">
            The app keeps a small log (crashes, freezes, failed downloads, rendering choices) for working out what went wrong. It
            holds no account details. Save a report to send along with a bug.
          </p>
          <div className="row">
            <button
              type="button"
              className="refresh"
              onClick={() => invoke<string>('export_diagnostics').then((p) => setReport(`Saved to ${p}`)).catch((e) => setReport(`Could not save: ${String(e)}`))}
            >
              Save diagnostic report
            </button>
            <button
              type="button"
              className="link"
              onClick={() =>
                invoke<string>('diagnostic_report')
                  .then((text) => navigator.clipboard.writeText(text))
                  .then(() => setReport('Copied to the clipboard.'))
                  .catch((e) => setReport(`Could not copy: ${String(e)}`))
              }
            >
              Copy it
            </button>
            {report ? <span className="muted small">{report}</span> : null}
          </div>
        </section>
      ) : null}
    </>
  )
}

/** A note after the page was brought back from a crash or a freeze, with what to try. */
export function RecoveryNotice() {
  const [health, setHealth] = useState<AppHealth | null>(null)
  const [dismissed, setDismissed] = useState(false)
  useEffect(() => {
    void appHealth().then(setHealth)
  }, [])
  if (!health || dismissed || health.pageCrashes + health.pageHangs === 0) return null
  const what = health.pageHangs > 0 ? 'stopped answering' : 'crashed'
  return (
    <div className="recovery-notice" role="status">
      <span>
        The page {what} and was reloaded; your checks and settings are kept.
        {health.pageCrashes + health.pageHangs > 1 ? ' If it keeps happening, try Settings, Rendering, NVIDIA compatibility or Software rendering.' : ''}
      </span>
      <button type="button" className="link" onClick={() => setDismissed(true)}>Dismiss</button>
    </div>
  )
}
