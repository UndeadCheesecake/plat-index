import { invoke } from '@tauri-apps/api/core'
import { useSyncExternalStore } from 'react'

// Whether a newer Plat Index is out. The backend asks GitHub (src-tauri/src/updater.rs); nothing is
// downloaded or installed until the user clicks Update.

const inApp = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
const AUTO_KEY = 'worldscope.updateCheck'
/** After the start, so the check doesn't compete with the first page load. */
const FIRST_CHECK = 15_000
const CHECK_EVERY = 6 * 3600_000

export interface UpdateInfo {
  supported: boolean
  reason: string | null
  version: string | null
  notes: string | null
}

export interface UpdateState {
  info: UpdateInfo | null
  checking: boolean
  error: string | null
}

let state: UpdateState = { info: null, checking: false, error: null }
const listeners = new Set<() => void>()

function set(next: Partial<UpdateState>) {
  state = { ...state, ...next }
  for (const fn of listeners) fn()
}

function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

export function useUpdates(): UpdateState {
  return useSyncExternalStore(subscribe, () => state)
}

/** On unless switched off in Settings. */
export function autoCheckOn(): boolean {
  try {
    return localStorage.getItem(AUTO_KEY) !== '0'
  } catch {
    return true
  }
}

export function setAutoCheck(on: boolean): void {
  try {
    localStorage.setItem(AUTO_KEY, on ? '1' : '0')
  } catch {
    // Kept for this session only.
  }
}

export async function checkForUpdates(): Promise<void> {
  if (!inApp || state.checking) return
  set({ checking: true, error: null })
  try {
    set({ info: await invoke<UpdateInfo>('update_check'), checking: false })
  } catch (e) {
    // An update found earlier stays on offer: one failed check doesn't take it away.
    set({ checking: false, error: String(e) })
  }
}

/** Checks soon after the start and every few hours after. Returns a function that stops it. */
export function startUpdateChecks(): () => void {
  if (!inApp) return () => undefined
  const run = () => {
    if (autoCheckOn()) void checkForUpdates()
  }
  const first = window.setTimeout(run, FIRST_CHECK)
  const every = window.setInterval(run, CHECK_EVERY)
  return () => {
    window.clearTimeout(first)
    window.clearInterval(every)
  }
}

/** What Settings says under the Check now button. */
export function updateStatus(s: UpdateState, current: string): string {
  if (s.checking) return 'Checking…'
  if (s.info && !s.info.supported) return s.info.reason ?? "This copy can't update itself."
  if (s.info?.version) return `Plat Index v${s.info.version} is ready to install.`
  if (s.error) return "Couldn't check for updates. Try again later."
  if (s.info) return `You have the newest version (v${current}).`
  return `You have v${current}.`
}

/** The release notes as lines: `latest.json` carries one item per line, some with a list dash. */
export function noteLines(notes: string | null): string[] {
  return (notes ?? '')
    .split('\n')
    .map((l) => l.trim().replace(/^[-*]\s+/, ''))
    .filter(Boolean)
}
