import { invoke } from '@tauri-apps/api/core'
import { isPermissionGranted, requestPermission, sendNotification } from '@tauri-apps/plugin-notification'
import { useEffect, useRef } from 'react'
import { playChimeSafely } from './system'
import { isFavArbyType, isFavFissure, isFavReward } from './favorites'
import { isLive, rewardText, splitNode } from './format'
import type { Settings } from './store'
import type { WorldState } from './types'

export interface FavAlert {
  key: string
  title: string
  body: string
}

/** Everything in the world state that matches the favorites right now, with a stable key each. */
export function favoriteAlerts(ws: WorldState, s: Settings, now: number): FavAlert[] {
  const out: FavAlert[] = []
  for (const f of ws.fissures ?? []) {
    if (!isLive(f, now) || !isFavFissure(f, s)) continue
    const node = splitNode(f.node)
    const kind = f.isStorm ? ' Void Storm' : f.isHard ? ' Steel Path' : ''
    out.push({ key: `fissure:${f.id ?? `${f.node}:${f.expiry}`}`, title: `${f.tier}${kind} ${f.missionType} fissure`, body: `${node.name} (${node.place}) · ${f.enemy}` })
  }
  const arb = ws.arbitration
  if (arb && arb.node && isLive(arb, now) && isFavArbyType(arb.type, s)) {
    out.push({ key: `arb:${arb.node}:${arb.expiry}`, title: `Arbitration: ${arb.type}`, body: `${arb.node} · ${arb.enemy ?? ''}` })
  }
  for (const a of ws.alerts ?? []) {
    const reward = rewardText(a.mission?.reward)
    if (!isLive(a, now) || !isFavReward(reward, s)) continue
    out.push({ key: `alert:${a.id}`, title: `Alert: ${a.mission?.type ?? 'mission'}`, body: reward || (a.mission?.node ?? '') })
  }
  for (const inv of ws.invasions ?? []) {
    if (inv.completed) continue
    const rewards = [rewardText(inv.attacker?.reward), rewardText(inv.defender?.reward)].filter(Boolean)
    if (!rewards.some((r) => isFavReward(r, s))) continue
    out.push({ key: `inv:${inv.id ?? inv.node}`, title: `Invasion: ${rewards.join(' / ')}`, body: inv.node ?? '' })
  }
  return out
}

const SEEN_KEY = 'worldscope.notified'

async function canNotify(): Promise<boolean> {
  try {
    if (await isPermissionGranted()) return true
    return (await requestPermission()) === 'granted'
  } catch {
    return false
  }
}

let alarmSound = false

/** Turns the chime that plays with every alert on or off. It rings even when Windows hides toasts during a full-screen game. */
export function setAlarmSound(on: boolean) {
  alarmSound = on
}

/** Plays the alert chime once (on Linux through the desktop's sound player, see system.ts). */
export function playChime() {
  playChimeSafely()
}

export async function notify(title: string, body: string): Promise<boolean> {
  if (alarmSound) playChime()
  if (!(await canNotify())) return false
  sendNotification({ title, body })
  return true
}

/** Sends a test notification through the app, and returns the system's error text when it fails. */
export async function testNotification(): Promise<string | null> {
  if (alarmSound) playChime()
  if (!(await canNotify())) return 'permission'
  try {
    await invoke('test_notification')
    return null
  } catch (e) {
    return String(e)
  }
}

/**
 * Sends one desktop notification per favorite that appears while the app runs. Favorites that
 * are already up when the app starts are only listed in the Favorites section, so opening the
 * app does not set off a burst of notifications.
 */
export function useFavoriteNotifications(ws: WorldState | undefined, settings: Settings, fetchedAt: number | undefined) {
  const seen = useRef<Set<string> | null>(null)

  useEffect(() => {
    if (!ws || fetchedAt === undefined) return
    const now = Date.now()
    const current = favoriteAlerts(ws, settings, now)
    if (seen.current === null) {
      let stored: string[] = []
      try {
        stored = JSON.parse(sessionStorage.getItem(SEEN_KEY) ?? '[]')
      } catch {
        stored = []
      }
      seen.current = new Set([...stored, ...current.map((a) => a.key)])
    } else if (settings.notify) {
      const fresh = current.filter((a) => !seen.current!.has(a.key))
      if (fresh.length > 3) {
        void notify(`${fresh.length} favorites are up`, fresh.slice(0, 4).map((a) => a.title).join('\n'))
      } else {
        for (const a of fresh) void notify(a.title, a.body)
      }
    }
    for (const a of current) seen.current.add(a.key)
    try {
      sessionStorage.setItem(SEEN_KEY, JSON.stringify([...seen.current].slice(-500)))
    } catch {
      // Not important: at worst a favorite is announced twice after a reload.
    }
    // Only a new download should trigger notifications, not a settings change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchedAt])
}
