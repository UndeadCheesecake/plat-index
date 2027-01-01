import type { ReactNode } from 'react'
import { currentCalendar } from './calendarData'
import { favoriteAlerts } from './notify'
import { QUESTS } from './questData'
import { QuestsSection } from './quests'
import { CircuitSection } from './circuit'
import { VendorsSection } from './vendors'
import { PlatFarmSection } from './platFarm'
import { RelicsSection } from './relics'
import { InventorySection } from './inventory'
import { ChaseSection } from './chase'
import {
  ActivitiesSection,
  AlertsSection,
  ArchimedeaSection,
  BaroSection,
  BountiesSection,
  ConstructionSection,
  CyclesSection,
  EventsSection,
  FavoritesSection,
  FissuresSection,
  InvasionsSection,
  NightwaveSection,
  TrackerSection,
  WeeklySection,
  type Ctx,
} from './sections'
import { DEFAULT_LAYOUT, DEFAULT_TABS, type Settings } from './store'
import { CalendarSection, ShardsSection, calendarProgress } from './tracking'
import { isLive } from './format'

export type DashCtx = Ctx & { openSettings: () => void; updateSettings: (fn: (s: Settings) => Settings) => void }
export type Col = 'left' | 'main'

export interface Panel {
  id: string
  label: string
  icon: string
  render: (ctx: DashCtx) => ReactNode
  badge?: (ctx: DashCtx) => ReactNode
  /** True when the card has nothing to show and should stay off the World page for now. */
  hidden?: (ctx: DashCtx) => boolean
}

const live = (list: { activation?: string; expiry?: string }[] | undefined, now: number) => (list ?? []).filter((x) => isLive(x, now)).length

/** Everything that can be a card on the World page or a tab of its own. */
export const PANELS: Panel[] = [
  { id: 'favorites', label: 'Favorites', icon: 'favorites', render: (c) => <FavoritesSection {...c} />, badge: (c) => favoriteAlerts(c.ws, c.settings, c.now).length || null },
  { id: 'baro', label: "Baro Ki'Teer", icon: 'gift', render: (c) => <BaroSection {...c} />, badge: (c) => (c.ws.voidTrader && isLive(c.ws.voidTrader, c.now) ? 'here' : null), hidden: (c) => !(c.ws.voidTrader && isLive(c.ws.voidTrader, c.now)) },
  { id: 'cycles', label: 'Cycle timers', icon: 'cycles', render: (c) => <CyclesSection {...c} /> },
  { id: 'activities', label: 'Activities', icon: 'activities', render: (c) => <ActivitiesSection {...c} /> },
  { id: 'alerts', label: 'Alerts', icon: 'bell', render: (c) => <AlertsSection {...c} />, badge: (c) => live(c.ws.alerts, c.now) || null },
  { id: 'events', label: 'Events', icon: 'events', render: (c) => <EventsSection {...c} />, badge: (c) => live(c.ws.events, c.now) || null },
  { id: 'weekly', label: 'Weekly missions', icon: 'weekly', render: (c) => <WeeklySection {...c} /> },
  { id: 'nightwave', label: 'Nightwave', icon: 'nightwave', render: (c) => <NightwaveSection {...c} /> },
  { id: 'fissures', label: 'Void fissures', icon: 'fissures', render: (c) => <FissuresSection {...c} />, badge: (c) => live(c.ws.fissures, c.now) || null },
  { id: 'invasions', label: 'Invasions', icon: 'invasions', render: (c) => <InvasionsSection {...c} /> },
  { id: 'construction', label: 'Construction', icon: 'weekly', render: (c) => <ConstructionSection {...c} /> },
  { id: 'bounties', label: 'Bounties', icon: 'bounties', render: (c) => <BountiesSection {...c} /> },
  { id: 'archimedea', label: 'Archimedea', icon: 'archimedea', render: (c) => <ArchimedeaSection {...c} /> },
  { id: 'tracker', label: 'Tracker', icon: 'tracker', render: (c) => <TrackerSection {...c} /> },
  { id: 'shards', label: 'Archon Shards', icon: 'shards', render: (c) => <ShardsSection {...c} /> },
  {
    id: 'calendar',
    label: '1999 Calendar',
    icon: 'calendar',
    render: (c) => <CalendarSection {...c} />,
    badge: (c) => {
      const cal = currentCalendar(c.ws, c.now)
      if (!cal) return null
      const p = calendarProgress(c, cal)
      return p.todoTotal ? `${p.todoDone}/${p.todoTotal}` : null
    },
  },
  { id: 'circuit', label: 'Circuit', icon: 'weekly', render: (c) => <CircuitSection {...c} /> },
  { id: 'vendors', label: 'Timed Vendors', icon: 'gift', render: (c) => <VendorsSection {...c} /> },
  { id: 'platfarm', label: 'Plat Farm', icon: 'plat', render: (c) => <PlatFarmSection {...c} /> },
  { id: 'relics', label: 'Relics', icon: 'fissures', render: (c) => <RelicsSection {...c} /> },
  { id: 'inventory', label: 'Inventory', icon: 'plat', render: (c) => <InventorySection {...c} /> },
  { id: 'chase', label: 'Chase', icon: 'target', render: (c) => <ChaseSection {...c} /> },
  {
    id: 'quests',
    label: 'Quests',
    icon: 'quests',
    render: (c) => <QuestsSection {...c} />,
    badge: (c) => `${QUESTS.filter((q) => c.checks.isDone(`quest:${q.id}`)).length}/${QUESTS.length}`,
  },
]

export const PANEL_BY_ID = new Map(PANELS.map((p) => [p.id, p]))

export interface Placement {
  tabs: string[]
  left: string[]
  main: string[]
}

/** Every panel in exactly one place; unknown ids dropped, new panels put where the defaults say. */
export function normalizePlacement(saved: Partial<Placement> | undefined): Placement {
  const seen = new Set<string>()
  const out: Placement = { tabs: [], left: [], main: [] }
  for (const where of ['tabs', 'left', 'main'] as const) {
    for (const id of saved?.[where] ?? []) {
      if (PANEL_BY_ID.has(id) && !seen.has(id)) {
        out[where].push(id)
        seen.add(id)
      }
    }
  }
  const defaults: Placement = { tabs: DEFAULT_TABS, left: DEFAULT_LAYOUT.left, main: DEFAULT_LAYOUT.main }
  for (const where of ['tabs', 'left', 'main'] as const) {
    defaults[where].forEach((id, i) => {
      if (seen.has(id)) return
      // A card added in a newer version goes after the card it follows by default, if that is here.
      const after = i > 0 ? out[where].indexOf(defaults[where][i - 1]) : -1
      if (after >= 0) out[where].splice(after + 1, 0, id)
      else out[where].push(id)
      seen.add(id)
    })
  }
  return out
}

export type DropSpot = { where: 'tabs' | Col; before: string | null }

/** Moves a panel to a spot: before another panel, or to the end of that list. */
export function movePanel(p: Placement, id: string, spot: DropSpot): Placement {
  const next: Placement = { tabs: p.tabs.filter((x) => x !== id), left: p.left.filter((x) => x !== id), main: p.main.filter((x) => x !== id) }
  const list = next[spot.where]
  const at = spot.before ? list.indexOf(spot.before) : -1
  if (at === -1) list.push(id)
  else list.splice(at, 0, id)
  return next
}

/** Where a panel dropped at (x, y) would land: a tab slot in the top bar, or a slot in a column. */
export function dropSpotAt(x: number, y: number, dragging: string): DropSpot | null {
  const el = document.elementFromPoint(x, y) as HTMLElement | null
  if (!el) return null
  const bar = el.closest('.tabs') as HTMLElement | null
  if (bar) {
    const tabs = [...bar.querySelectorAll<HTMLElement>('[data-panel]')].filter((t) => t.dataset.panel !== dragging)
    for (const t of tabs) {
      const r = t.getBoundingClientRect()
      if (x < r.left + r.width / 2) return { where: 'tabs', before: t.dataset.panel ?? null }
    }
    return { where: 'tabs', before: null }
  }
  const colEl = el.closest('.dash-col') as HTMLElement | null
  if (!colEl) return null
  const where: Col = colEl.classList.contains('dash-left') ? 'left' : 'main'
  const cards = [...colEl.querySelectorAll<HTMLElement>(':scope > .dash-card')].filter((c) => c.dataset.id !== dragging)
  for (const card of cards) {
    const r = card.getBoundingClientRect()
    if (y < r.top + r.height / 2) return { where, before: card.dataset.id ?? null }
  }
  return { where, before: null }
}
