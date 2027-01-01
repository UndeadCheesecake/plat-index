import { invoke } from '@tauri-apps/api/core'

// Things that talk to the app shell rather than show Warframe data: the chime, the diagnostics
// log, the page's visibility and Gaming Mode.

const inApp = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

function log(level: 'info' | 'warn' | 'error', area: string, message: string) {
  if (!inApp) return
  invoke('log_event', { level, area, message: message.slice(0, 1500) }).catch(() => undefined)
}

let pageChime: HTMLAudioElement | null = null

function playInPage() {
  try {
    pageChime ??= new Audio('/chime.wav')
    pageChime.currentTime = 0
    void pageChime.play().catch(() => undefined)
  } catch {
    // No audio output; the notification still goes out.
  }
}

/**
 * Plays the alert chime. In the app the shell decides how: on Linux the desktop's own sound player
 * plays it, because WebKit's media stack took the whole page down in 0.8.6 AppImages. Only when the
 * shell answers "webview" does the page play it itself.
 */
export function playChimeSafely(): void {
  if (!inApp) return playInPage()
  invoke<string>('play_chime')
    .then((how) => {
      if (how === 'webview') playInPage()
    })
    .catch((e) => log('warn', 'media', `chime: ${String(e)}`))
}

// ------------------------------------------------------------------ Gaming Mode

const GAMING_KEY = 'worldscope.gamingMode'
const listeners = new Set<() => void>()

export function isGamingMode(): boolean {
  try {
    return localStorage.getItem(GAMING_KEY) === '1'
  } catch {
    return false
  }
}

export function setGamingMode(on: boolean): void {
  try {
    localStorage.setItem(GAMING_KEY, on ? '1' : '0')
  } catch {
    // Kept for this session only.
  }
  document.documentElement.classList.toggle('gaming', on)
  log('info', 'settings', `Gaming Mode ${on ? 'on' : 'off'}`)
  for (const fn of listeners) fn()
}

export function onGamingModeChange(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

// ------------------------------------------------------------------ page diagnostics

let installed = false

/**
 * Sends JavaScript errors, unhandled promise rejections and visibility changes to the app's log,
 * and marks the page while it is hidden so CSS can stop animating. Call once, before the app renders.
 */
export function installPageDiagnostics(): void {
  if (installed || typeof window === 'undefined') return
  installed = true
  document.documentElement.classList.toggle('gaming', isGamingMode())
  const seen = new Map<string, number>()
  const once = (text: string) => {
    // The same error from a render loop is logged once a minute at most.
    const last = seen.get(text) ?? 0
    if (Date.now() - last < 60_000) return false
    seen.set(text, Date.now())
    if (seen.size > 200) seen.clear()
    return true
  }
  window.addEventListener('error', (e) => {
    const where = e.filename ? ` (${e.filename.replace(/^.*\//, '')}:${e.lineno}:${e.colno})` : ''
    const text = `${e.message}${where}`
    if (once(text)) log('error', 'js', text)
  })
  window.addEventListener('unhandledrejection', (e) => {
    const reason = e.reason instanceof Error ? `${e.reason.name}: ${e.reason.message}` : String(e.reason)
    const text = `unhandled promise rejection: ${reason}`
    if (once(text)) log('error', 'js', text)
  })
  const onVisibility = () => {
    document.documentElement.classList.toggle('app-hidden', document.hidden)
    log('info', 'visibility', document.hidden ? 'hidden' : 'visible')
  }
  document.addEventListener('visibilitychange', onVisibility)
  log('info', 'lifecycle', `page loaded (${document.hidden ? 'hidden' : 'visible'})`)
}

export interface AppHealth {
  pageCrashes: number
  pageHangs: number
  mediaOk: boolean
}

export async function appHealth(): Promise<AppHealth | null> {
  if (!inApp) return null
  try {
    return await invoke<AppHealth>('app_health')
  } catch {
    return null
  }
}
