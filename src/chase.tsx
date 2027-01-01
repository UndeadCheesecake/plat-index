import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import './chase.css'
import {
  SYNDICATES,
  SYNDICATE_BY_ID,
  capLeftToday,
  currentStanding,
  dailyCap,
  jobKey,
  lastScanned,
  loadChaseData,
  mergeOwned,
  planItem,
  planSummary,
  searchChase,
  rankRange,
  rankTitle,
  standingBounds,
  standingGoal,
  type ChaseData,
  type ChaseHit,
  type ItemPlan,
  type TabReading,
  type StandingNow,
  type SyndicateDef,
} from './chaseData'
import { ALARM_LEADS, CYCLE_ALARMS, alarmLeads, phaseStart } from './cycleAlarms'
import { countdown, isLive, nextDailyReset } from './format'
import { describeBoard, watchKey, ORACLE_BOARDS } from './bounties'
import { ItemImage } from './images'
import type { Entry } from './inventoryData'
import { openExternal } from './links'
import { notify } from './notify'
import type { DashCtx } from './panels'
import { BellIcon } from './sections'
import { toggleIn, type Settings } from './store'
import type { Cycle, SyndicateMission, WorldState } from './types'
import { Chip, Empty, Section } from './ui'
import { WikiLink, WikiText, wikiHref, wikiPageOf } from './wiki'

export type Chase = { id: string; kind: 'item'; name: string; target?: number; added: number } | { id: string; kind: 'standing'; syndicate: string; added: number }

interface SyndicateReading {
  id: string
  rank: number
  standing: number
  max: number
  at: number
  source: string
}

interface Readings {
  standings: SyndicateReading[]
  tabs: TabReading[]
}

const inTauri = () => '__TAURI_INTERNALS__' in window

/** The saved inventory, kept fresh as pages are read. */
function useInventory(): Entry[] {
  const [entries, setEntries] = useState<Entry[]>([])
  useEffect(() => {
    if (!inTauri()) return
    let alive = true
    const load = () => invoke<Entry[]>('inventory_items').then((e) => alive && setEntries(e)).catch(() => {})
    load()
    const un = listen('inventory-page', () => load())
    return () => {
      alive = false
      void un.then((f) => f())
    }
  }, [])
  return entries
}

/** What the Foundry showed last, kept fresh. */
function useFoundry(): Entry[] {
  const [list, setList] = useState<Entry[]>([])
  useEffect(() => {
    if (!inTauri()) return
    let alive = true
    const tag = (l: Entry[]) => l.map((e) => ({ ...e, source: 'foundry' }))
    invoke<Entry[]>('foundry_items').then((l) => alive && setList(tag(l))).catch(() => {})
    const un = listen<Entry[]>('foundry-read', (e) => setList(tag(e.payload)))
    return () => {
      alive = false
      void un.then((f) => f())
    }
  }, [])
  return list
}

/**
 * Looks for the Foundry in the game while something crafted is chased and the Inventory tab's
 * Watch is on. Runs on every tab.
 */
export function useFoundryWatcher(settings: Settings) {
  const [crafted, setCrafted] = useState(false)
  const names = (settings.chases ?? []).filter((c) => c.kind === 'item').map((c) => (c as { name: string }).name)
  useEffect(() => {
    if (!names.length) {
      setCrafted(false)
      return
    }
    let alive = true
    void loadChaseData().then((d) => alive && setCrafted(names.some((n) => !!d.items[n])))
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [names.join('|')])
  const on = crafted && settings.invWatch !== false
  useEffect(() => {
    if (!inTauri()) return
    invoke('foundry_watch', { enabled: on }).catch(() => {})
  }, [on])
}

/** What the Syndicates screen showed last, kept fresh. */
function useSyndicateReadings(): Readings {
  const [got, setGot] = useState<Readings>({ standings: [], tabs: [] })
  useEffect(() => {
    if (!inTauri()) return
    let alive = true
    invoke<Readings>('syndicate_standings').then((l) => alive && setGot(l)).catch(() => {})
    const un = listen<Readings>('syndicate-standing', (e) => setGot(e.payload))
    return () => {
      alive = false
      void un.then((f) => f())
    }
  }, [])
  return got
}

function useChaseData(): ChaseData | null {
  const [data, setData] = useState<ChaseData | null>(null)
  useEffect(() => {
    let alive = true
    void loadChaseData().then((d) => alive && setData(d))
    return () => {
      alive = false
    }
  }, [])
  return data
}

const fmt = (n: number) => n.toLocaleString('en-US')
const ago = (ms: number) => {
  const m = Math.round(ms / 60_000)
  if (m < 60) return `${Math.max(1, m)} min ago`
  const h = Math.round(m / 60)
  if (h < 48) return `${h} h ago`
  return `${Math.round(h / 24)} days ago`
}
const synPage = (def: SyndicateDef) => (def.id === 'vox' ? 'Vox Solaris (Syndicate)' : def.id === 'hex' ? 'The Hex (Syndicate)' : def.name)
const initials = (name: string) => name.replace(/^The /, '').split(/\s+/).map((w) => w[0]).join('').slice(0, 2)

function chaseName(c: Chase): string {
  return c.kind === 'item' ? c.name : (SYNDICATE_BY_ID.get(c.syndicate)?.name ?? c.syndicate)
}

// ---------------------------------------------------------------- the tab

export function ChaseSection(ctx: DashCtx) {
  const { settings, updateSettings } = ctx
  const data = useChaseData()
  const inventory = useInventory()
  const foundry = useFoundry()
  const entries = useMemo(() => mergeOwned(inventory, foundry), [inventory, foundry])
  const readings = useSyndicateReadings()
  const chases = settings.chases ?? []
  const [picked, setPicked] = useState<string | null>(null)
  const selected = chases.find((c) => c.id === picked) ?? chases[0]

  const add = (hit: ChaseHit) => {
    const id = hit.kind === 'item' ? `item:${hit.name}` : `syn:${hit.id}`
    if (!chases.some((c) => c.id === id)) {
      const next: Chase = hit.kind === 'item' ? { id, kind: 'item', name: hit.name, added: Date.now() } : { id, kind: 'standing', syndicate: hit.id, added: Date.now() }
      updateSettings((s) => ({ ...s, chases: [...(s.chases ?? []), next] }))
    }
    setPicked(id)
  }
  const remove = (id: string) => {
    updateSettings((s) => ({ ...s, chases: (s.chases ?? []).filter((c) => c.id !== id) }))
    setPicked(null)
  }

  const plans = useMemo(() => {
    const out = new Map<string, ItemPlan>()
    if (!data) return out
    for (const c of chases) if (c.kind === 'item') out.set(c.id, planItem(data, c.name, entries, ctx.now))
    return out
    // Recomputed when the inventory or the list changes, and once an hour for the Circuit week.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, entries, chases, Math.floor(ctx.now / 3_600_000)])

  const items = chases.filter((c) => c.kind === 'item')
  const standings = chases.filter((c) => c.kind === 'standing')

  return (
    <Section id="chase" title="Chase" icon="target" note="Things you are farming for">
      <p className="muted small chase-intro">
        Add a Warframe, weapon, mod, arcane or syndicate. Parts and materials you own come from your Inventory scan; the rest says where to get it.
      </p>
      <div className="chase-layout">
        <div className="chase-side">
          <AddBox data={data} onAdd={add} />
          {chases.length === 0 ? <p className="muted small chase-empty">Nothing chased yet. Type a name above, like Baruuk or Ostron.</p> : null}
          {items.length ? <div className="chase-kind">Items</div> : null}
          {items.map((c) => {
            const p = plans.get(c.id)
            const sum = p ? planSummary(p) : null
            const pct = p?.recipe && sum ? (sum.done / Math.max(1, sum.total)) * 100 : c.kind === 'item' && c.target ? Math.min(100, ((p?.owned ?? 0) / c.target) * 100) : 0
            const relics = p ? new Set(p.parts.filter((r) => r.state === 'missing').flatMap((r) => r.relics.map(([n]) => n))).size : 0
            const sub = !p ? 'Loading…' : p.recipe ? `${p.label} · ${sum!.done} of ${sum!.total} parts${relics ? ` · ${relics} ${relics === 1 ? 'relic' : 'relics'} owned` : ''}${sum!.short ? ` · ${sum!.short} short` : ''}` : `${p.label} · ${c.kind === 'item' && c.target ? `${p.owned} of ${c.target}` : `${p.owned} owned`}`
            return (
              <ChaseRow key={c.id} active={selected?.id === c.id} onClick={() => setPicked(c.id)} thumb={<ItemImage name={c.kind === 'item' ? c.name : ''} size={36} fallback={<span className="chase-initials">{initials(chaseName(c))}</span>} />} title={chaseName(c)} sub={sub} pct={pct} />
            )
          })}
          {standings.length ? <div className="chase-kind">Standing</div> : null}
          {standings.map((c) => {
            if (c.kind !== 'standing') return null
            const def = SYNDICATE_BY_ID.get(c.syndicate)
            const now = def ? currentStanding(def.id, settings.standingManual, readings.standings) : null
            const goal = def && now ? standingGoal(def, now, null) : null
            const sub = !def ? '' : now && goal ? `Rank ${now.rank} ${rankTitle(def, now.rank)} · ${fmt(now.standing)} / ${fmt(goal.max)}` : 'Rank not known yet'
            return (
              <ChaseRow key={c.id} active={selected?.id === c.id} onClick={() => setPicked(c.id)} thumb={<span className="chase-initials syn">{initials(chaseName(c))}</span>} title={chaseName(c)} sub={sub} pct={now && goal ? (goal.max < 0 ? (1 - now.standing / goal.max) * 100 : (now.standing / goal.max) * 100) : 0} />
            )
          })}
        </div>
        <div className="chase-detail-wrap">
          {!selected ? (
            <Empty>Pick or add a chase on the left.</Empty>
          ) : selected.kind === 'item' ? (
            data ? (
              <ItemDetail ctx={ctx} chase={selected} plan={plans.get(selected.id)!} entries={entries} onRemove={() => remove(selected.id)} onTrack={(id) => add({ kind: 'standing', id, name: SYNDICATE_BY_ID.get(id)?.name ?? id, label: 'Standing' })} />
            ) : (
              <Empty>Loading item data…</Empty>
            )
          ) : (
            <StandingDetail ctx={ctx} chase={selected} readings={readings} plans={[...plans.values()]} onRemove={() => remove(selected.id)} />
          )}
        </div>
      </div>
      <p className="muted small chase-credit">
        Recipes and where resources are found: Digital Extremes' Public Export via warframe-public-export-plus. Drop places and chances: DE's drop tables via WFCD warframe-items. Your amounts come from the Inventory tab's scan; rank and standing from the in-game Syndicates screen or what you type.
      </p>
    </Section>
  )
}

function ChaseRow(props: { active: boolean; onClick: () => void; thumb: ReactNode; title: string; sub: string; pct: number }) {
  return (
    <button type="button" className={`chase-row${props.active ? ' active' : ''}`} onClick={props.onClick} aria-pressed={props.active}>
      <span className="chase-thumb">{props.thumb}</span>
      <span className="chase-row-text">
        <span className="chase-row-title">{props.title}</span>
        <span className="chase-row-sub">{props.sub}</span>
        <span className="chase-bar"><i style={{ width: `${Math.max(0, Math.min(100, props.pct))}%` }} /></span>
      </span>
    </button>
  )
}

function AddBox({ data, onAdd }: { data: ChaseData | null; onAdd: (h: ChaseHit) => void }) {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [hl, setHl] = useState(0)
  const hits = useMemo(() => (data ? searchChase(data, q) : SYNDICATES.filter((s) => s.name.toLowerCase().includes(q.toLowerCase()) && q.length > 1).map((s): ChaseHit => ({ kind: 'standing', id: s.id, name: s.name, label: 'Standing', hint: s.place }))), [data, q])
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [])
  const pick = (h: ChaseHit) => {
    onAdd(h)
    setQ('')
    setOpen(false)
  }
  const groups: [string, ChaseHit[]][] = []
  for (const h of hits) {
    const g = h.kind === 'standing' ? 'Standing' : h.label
    const at = groups.find(([k]) => k === g)
    if (at) at[1].push(h)
    else groups.push([g, [h]])
  }
  const flat = groups.flatMap(([, l]) => l)
  return (
    <div className="chase-add" ref={box}>
      <input
        className="input chase-search"
        placeholder="Add a chase: item or syndicate…"
        value={q}
        aria-label="Add a chase"
        onChange={(e) => {
          setQ(e.target.value)
          setOpen(true)
          setHl(0)
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') setHl((h) => Math.min(flat.length - 1, h + 1))
          else if (e.key === 'ArrowUp') setHl((h) => Math.max(0, h - 1))
          else if (e.key === 'Enter' && flat[hl]) pick(flat[hl])
          else if (e.key === 'Escape') setOpen(false)
          else return
          e.preventDefault()
        }}
      />
      {open && q.trim().length >= 2 ? (
        <div className="chase-dropdown" role="listbox">
          {flat.length === 0 ? <div className="chase-dd-none muted small">{data ? 'Nothing by that name.' : 'Loading item data…'}</div> : null}
          {groups.map(([g, list]) => (
            <Fragment key={g}>
              <div className="chase-dd-group">{g}</div>
              {list.map((h) => (
                <button key={`${h.kind}:${h.name}`} type="button" role="option" aria-selected={flat[hl] === h} className={`chase-dd-option${flat[hl] === h ? ' hl' : ''}`} onMouseEnter={() => setHl(flat.indexOf(h))} onClick={() => pick(h)}>
                  <span>{h.name}</span>
                  {h.hint ? <span className="muted small">{h.hint}</span> : null}
                </button>
              ))}
            </Fragment>
          ))}
        </div>
      ) : null}
    </div>
  )
}

// ---------------------------------------------------------------- an item

const STATE_PILL: Record<string, [string, string]> = { built: ['ok', 'Built'], blueprint: ['bp', 'Blueprint'], missing: ['no', 'Missing'] }

function Sources({ list, max = 3 }: { list: string[]; max?: number }) {
  const [all, setAll] = useState(false)
  if (!list.length) return <span className="muted">Not in the drop tables: a vendor, a quest or trading.</span>
  const shown = all ? list : list.slice(0, max)
  return (
    <span>
      <WikiText text={shown.join(' · ')} />
      {list.length > max ? (
        <>
          {' '}
          <button type="button" className="link small" onClick={() => setAll(!all)}>{all ? 'fewer' : `+${list.length - max} more`}</button>
        </>
      ) : null}
    </span>
  )
}

function ItemDetail({ ctx, chase, plan, entries, onRemove, onTrack }: { ctx: DashCtx; chase: Extract<Chase, { kind: 'item' }>; plan: ItemPlan; entries: Entry[]; onRemove: () => void; onTrack: (syndicateId: string) => void }) {
  const { now, settings, updateSettings } = ctx
  const scanned = lastScanned(entries, ['resource', 'blueprint', 'component'])
  const stale = scanned === null || now - scanned > 3 * 86_400_000
  const chased = new Set((settings.chases ?? []).filter((c) => c.kind === 'standing').map((c) => (c as { syndicate: string }).syndicate))
  const ready = plan.materials.filter((m) => m.have >= m.need).length
  const circuitText = plan.circuit ? (plan.circuit.offset === 0 ? 'this week' : `in ${plan.circuit.offset} ${plan.circuit.offset === 1 ? 'week' : 'weeks'} (${new Date(plan.circuit.start).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })})`) : null
  return (
    <div className="panel chase-detail">
      <div className="chase-head">
        <span className="chase-thumb big"><ItemImage name={plan.name} size={52} fallback={<span className="chase-initials">{initials(plan.name)}</span>} /></span>
        <div className="chase-head-text">
          <h2><WikiLink name={plan.name} /></h2>
          <div className="muted small">
            {plan.label}
            {plan.recipe ? ` · crafting ${countdown(plan.recipe.time * 1000)}` : ''}
            {plan.recipe?.market ? ` · or ${plan.recipe.market} platinum in the in-game market` : ''}
          </div>
        </div>
        <button type="button" className="btn sm" onClick={() => openExternal(wikiHref(wikiPageOf(plan.name) ?? plan.name))}>Open wiki</button>
        <button type="button" className="btn sm" onClick={onRemove}>Remove</button>
      </div>

      {plan.recipe ? (
        <div className="chase-stats">
          <Stat big={`${plan.parts.filter((p) => p.state !== 'missing').length} of ${plan.parts.length}`} small="parts owned" />
          {plan.standing.map((s) => (
            <Stat key={s.def.id} big={fmt(s.amount)} tone="amber" small={`${s.def.name} standing to buy the rest`} />
          ))}
          <Stat big={`${ready} of ${plan.materials.length}`} small="materials ready" />
          {plan.credits ? <Stat big={fmt(plan.credits)} small="credits to build" /> : null}
        </div>
      ) : (
        <div className="chase-stats">
          <Stat big={String(plan.owned)} small="owned (Inventory scan)" />
          <label className="stat chase-target">
            <span className="small muted">I want</span>
            <input
              className="input"
              type="number"
              min={1}
              value={chase.target ?? ''}
              placeholder={plan.label === 'Arcane' ? '21' : '1'}
              onChange={(e) => {
                const t = Math.max(0, Math.round(Number(e.target.value) || 0))
                updateSettings((s) => ({ ...s, chases: (s.chases ?? []).map((c) => (c.id === chase.id ? { ...c, target: t || undefined } : c)) }))
              }}
            />
          </label>
        </div>
      )}

      {stale && plan.recipe ? (
        <div className="chase-note">
          <span>
            <b>{scanned === null ? 'Your parts and materials have not been scanned yet.' : `Parts and materials last scanned ${ago(now - scanned)}.`}</b>{' '}
            <span className="muted">
              Quickest: open the Foundry in the game and scroll to {plan.name}{plan.recipe?.cat === 'Warframe' ? ' and its parts' : ''} (the {plan.recipe?.cat === 'Warframe' ? 'Warframe' : plan.recipe?.cat === 'Companion' || plan.recipe?.cat === 'Sentinel' ? 'companion' : 'weapon'} tab). Every card there shows what you have of each part and material. Or scroll Inventory, Sell, Resources, Blueprints and Components. The Inventory tab's Watch has to be on.
            </span>
          </span>
        </div>
      ) : null}

      {plan.recipe ? (
        <>
          <div className="chase-sec">
            <h3>Parts</h3>
            <table className="table flat chase-table">
              <thead>
                <tr><th>Part</th><th>You have</th><th>Where to get it</th><th /></tr>
              </thead>
              <tbody>
                {plan.parts.map((p) => {
                  const [cls, text] = STATE_PILL[p.state]
                  const syn = p.syndicate
                  return (
                    <tr key={p.name}>
                      <td className="nowrap"><WikiLink name={p.name} parent={plan.name} />{p.count > 1 ? <span className="muted"> ×{p.count}</span> : null}</td>
                      <td><span className={`chase-pill ${cls}`}>{p.state === 'built' && p.crafted ? 'Built ✓' : p.state === 'built' ? 'Have ✓' : text}</span></td>
                      <td className="chase-src">
                        {p.state === 'built' ? (
                          <span className="muted">Done</span>
                        ) : p.state === 'blueprint' && p.crafted ? (
                          <span className="muted">Build it in the Foundry{p.name.endsWith(' Blueprint') ? '' : ' (materials below)'}</span>
                        ) : (
                          <>
                            {syn ? (
                              <div>
                                <b><WikiLink name={syn.def.name} page={synPage(syn.def)} /></b>, Rank {syn.rank} {syn.def.ranks[syn.rank]}
                                {syn.standing ? ` · ${fmt(syn.standing)} standing` : ''}
                              </div>
                            ) : null}
                            {p.circuitTier && circuitText ? (
                              <div>
                                {syn ? 'or ' : ''}<b><WikiLink name="The Circuit" /></b> tier {p.circuitTier} in {plan.name}'s week: <b className="gold">{circuitText}</b>
                              </div>
                            ) : null}
                            {p.relics.length ? (
                              <div>
                                <b className="gold">You have <WikiText text={p.relics.map(([r, c]) => `${r}${c > 1 ? ` ×${c}` : ''}`).join(', ')} /></b>
                              </div>
                            ) : null}
                            {!syn ? <Sources list={p.sources} /> : null}
                            {!syn && !p.sources.length && plan.recipe?.bpCredits && p.name === `${plan.name} Blueprint` ? <div>Market: {fmt(plan.recipe.bpCredits)} credits</div> : null}
                          </>
                        )}
                      </td>
                      <td className="right">
                        {p.state === 'missing' && syn && !chased.has(syn.def.id) ? (
                          <button type="button" className="btn sm" onClick={() => onTrack(syn.def.id)}>Track standing</button>
                        ) : null}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          {plan.materials.length ? (
            <div className="chase-sec">
              <h3>Materials <span className="muted small">for the parts not built yet</span></h3>
              <table className="table flat chase-table">
                <thead>
                  <tr><th>Material</th><th className="right">Need</th><th className="right">Have</th><th>Where to farm</th></tr>
                </thead>
                <tbody>
                  {plan.materials.map((m) => (
                    <tr key={m.name}>
                      <td className="nowrap"><WikiLink name={m.name} /></td>
                      <td className="right num">{fmt(m.need)}</td>
                      <td className={`right num ${m.have >= m.need ? 'green' : 'red'}`}>{fmt(m.have)}</td>
                      <td className="chase-src">
                        {m.made ? <div>Refine from {m.made.map(([n, c], i) => <Fragment key={n}>{i ? ', ' : ''}{c} <WikiLink name={n} /></Fragment>)}{m.where ? <>. <WikiText text={m.where} /></> : null}</div> : m.where ? <div><WikiText text={m.where} /></div> : null}
                        {m.drops.length && !m.made && !m.where ? <div><Sources list={m.drops} /></div> : null}
                        {!m.where && !m.drops.length && !m.made ? <span className="muted">—</span> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="muted small chase-foot">Credits aren't on any inventory page, so they are only counted up: {fmt(plan.credits)} in all.</p>
            </div>
          ) : null}
        </>
      ) : (
        <div className="chase-sec">
          <h3>Where it drops</h3>
          <ul className="chase-list">
            {plan.sources.length ? plan.sources.map((s) => <li key={s}><WikiText text={s} /></li>) : <li className="muted">Not in the drop tables: a vendor, Baro Ki'Teer, a quest or trading.</li>}
          </ul>
          {plan.sources.some((s) => /Eidolon/.test(s)) && SYNDICATE_BY_ID.get('quills') ? (
            <div className="chase-sec chase-grid2">
              <AlarmCard ctx={ctx} def={SYNDICATE_BY_ID.get('quills')!} />
            </div>
          ) : null}
        </div>
      )}
    </div>
  )
}

function Stat({ big, small, tone }: { big: string; small: string; tone?: string }) {
  return (
    <div className="stat chase-stat">
      <b className={tone}>{big}</b>
      <span>{small}</span>
    </div>
  )
}

// ---------------------------------------------------------------- a syndicate

/** How to scan Profile > Syndicates, tab by tab, and what each tab gave last time. */
function SyndicateScan({ readings, focus, now, fresh }: { readings: Readings; focus: string; now: number; fresh: boolean }) {
  const [open, setOpen] = useState(!fresh)
  const def = SYNDICATE_BY_ID.get(focus)
  const tabs = [...readings.tabs].sort((a, b) => b.at - a.at)
  const seen = tabs.some((t) => t.ids.includes(focus))
  const tabName = (t: TabReading) => t.name.charAt(0) + t.name.slice(1).toLowerCase()
  return (
    <div className="chase-note chase-scan">
      <div className="chase-scan-head">
        <b>{fresh ? 'Standings read from Profile, Syndicates' : 'Scan your standings'}</b>
        <button type="button" className="link small" onClick={() => setOpen(!open)}>{open ? 'Hide steps' : 'How to scan'}</button>
      </div>
      {open ? (
        <ol className="chase-steps small">
          <li>In the game, open the menu, then <b>Profile</b>, then <b>Syndicates</b>.</li>
          <li>The first tab, <b>Primary</b>, holds the six faction syndicates. Hold still on it for a moment.</li>
          <li>Click each icon in the row under SYNDICATES to go to the next tab, and hold still on each one.</li>
          <li>The app reads each tab while the Inventory tab's Watch is on. Without Watch, press F12 for a Steam screenshot on each tab.</li>
        </ol>
      ) : null}
      {!seen && def ? (
        <p className="small">
          {def.name} hasn't been read yet. {def.negRanks?.length ? 'It is on the Primary tab.' : 'It is on one of the tabs after Primary.'}
        </p>
      ) : null}
      {tabs.length ? (
        <ul className="chase-tabs-read small">
          {tabs.map((t) => (
            <li key={t.name}>
              <b>{tabName(t)}</b>
              <span className="muted">
                {' '}
                · {t.ids.map((id) => SYNDICATE_BY_ID.get(id)?.name ?? id).join(', ') || 'nothing told apart'}
                {t.unknown ? ` · ${t.unknown} ${t.unknown === 1 ? 'card' : 'cards'} not told apart yet` : ''}
                {t.capLeft !== null ? ` · ${fmt(t.capLeft)} cap left` : ''} · {ago(now - t.at)}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

function StandingDetail({ ctx, chase, readings, plans, onRemove }: { ctx: DashCtx; chase: Extract<Chase, { kind: 'standing' }>; readings: Readings; plans: ItemPlan[]; onRemove: () => void }) {
  const { settings, updateSettings, now, ws } = ctx
  const def = SYNDICATE_BY_ID.get(chase.syndicate)
  const [editing, setEditing] = useState(false)
  if (!def) return <Empty>Unknown syndicate.</Empty>
  const current = currentStanding(def.id, settings.standingManual, readings.standings)
  const cap = dailyCap(settings.masteryRank)
  const capLeft = capLeftToday(def.id, readings.tabs, nextDailyReset(now) - 86_400_000)
  const [lo, hi] = standingBounds(def, current?.rank ?? 0)
  const goal = current ? standingGoal(def, current, cap) : null
  const wanted = plans.filter((p) => p.standing.some((s) => s.def.id === def.id) || p.parts.some((r) => r.state === 'missing' && r.syndicate?.def.id === def.id))
  const setManual = (v: StandingNow | null) =>
    updateSettings((s) => {
      const next = { ...(s.standingManual ?? {}) }
      if (v) next[def.id] = v
      else delete next[def.id]
      return { ...s, standingManual: next }
    })
  return (
    <div className="panel chase-detail">
      <div className="chase-head">
        <span className="chase-thumb big"><span className="chase-initials syn">{initials(def.name)}</span></span>
        <div className="chase-head-text">
          <h2><WikiLink name={def.name} page={synPage(def)} /></h2>
          <div className="muted small">Standing · {def.place}</div>
        </div>
        <button type="button" className="btn sm" onClick={() => openExternal(wikiHref(synPage(def)))}>Open wiki</button>
        <button type="button" className="btn sm" onClick={onRemove}>Remove</button>
      </div>

      <div className="chase-stats">
        {current && goal ? (
          <>
            <Stat big={`Rank ${current.rank} · ${rankTitle(def, current.rank)}`} small={goal.next ? `next: ${goal.next}` : 'top rank'} />
            <Stat big={`${fmt(current.standing)} / ${fmt(goal.max)}`} small={goal.maxed ? 'full' : current.rank < 0 ? `${fmt(goal.toGo)} to get back to 0` : `${fmt(goal.toGo)} to go`} />
          </>
        ) : (
          <Stat big="Rank not known" small="open Syndicates in the game, or type it in" />
        )}
        <Stat big={capLeft ? fmt(capLeft.left) : cap ? fmt(cap) : '—'} tone="gold" small={`${capLeft ? `left today, read ${ago(now - capLeft.at)}` : `daily cap${settings.masteryRank !== undefined ? ` at MR ${settings.masteryRank}` : ''}`} · resets in ${countdown(nextDailyReset(now) - now)}`} />
        {goal?.days ? <Stat big={`≈ ${goal.days} ${goal.days === 1 ? 'day' : 'days'}`} small="at the daily cap" /> : null}
      </div>
      <SyndicateScan readings={readings} focus={def.id} now={now} fresh={!!current && current.source !== 'manual' && now - current.at < 86_400_000} />
      <p className="muted small chase-foot">
        {current ? `${current.source === 'manual' ? 'Typed in' : 'Read from Profile, Syndicates'} ${ago(now - current.at)}. ` : ''}
        <button type="button" className="link small" onClick={() => setEditing(!editing)}>{editing ? 'Done' : 'Type it in instead'}</button>
      </p>
      {editing ? (
        <div className="chase-edit">
          <label>
            <span className="small muted">Rank</span>
            <select
              className="input"
              value={current?.rank ?? 0}
              onChange={(e) => {
                const rank = Number(e.target.value)
                const [l, h] = standingBounds(def, rank)
                setManual({ rank, standing: Math.max(l, Math.min(h, current?.standing ?? 0)), at: Date.now(), source: 'manual' })
              }}
            >
              {rankRange(def).map((i) => (
                <option key={i} value={i}>{i} · {rankTitle(def, i)}</option>
              ))}
            </select>
          </label>
          <label>
            <span className="small muted">Standing</span>
            <input className="input" type="number" min={lo} max={hi} value={current?.standing ?? 0} onChange={(e) => setManual({ rank: current?.rank ?? 0, standing: Math.max(lo, Math.min(hi, Math.round(Number(e.target.value) || 0))), at: Date.now(), source: 'manual' })} />
          </label>
          <label>
            <span className="small muted">Your Mastery Rank</span>
            <input className="input" type="number" min={0} max={40} value={settings.masteryRank ?? ''} placeholder="for the daily cap" onChange={(e) => updateSettings((s) => ({ ...s, masteryRank: e.target.value === '' ? undefined : Math.max(0, Math.min(40, Math.round(Number(e.target.value)))) }))} />
          </label>
          {settings.standingManual?.[def.id] ? <button type="button" className="btn sm" onClick={() => setManual(null)}>Forget typed value</button> : null}
        </div>
      ) : null}

      <Missions ctx={ctx} def={def} ws={ws} />

      <div className="chase-sec chase-grid2">
        {def.alarms?.length ? <AlarmCard ctx={ctx} def={def} /> : null}
        <div className="chase-card">
          <h3>Ways to earn</h3>
          <ul className="chase-list">
            {def.earn.map((e) => <li key={e}><WikiText text={e} /></li>)}
          </ul>
          {wanted.length ? (
            <p className="small chase-foot">
              For your chases: {wanted.map((p, i) => <Fragment key={p.name}>{i ? ', ' : ''}<WikiLink name={p.name} /></Fragment>)}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  )
}

function Missions({ ctx, def, ws }: { ctx: DashCtx; def: SyndicateDef; ws: WorldState }) {
  const { settings, updateSettings, now, bountyCycle } = ctx
  if (def.oracle) {
    const board = ORACLE_BOARDS.find((b) => b.tag === def.oracle)
    const list = bountyCycle && bountyCycle.expiry > now ? describeBoard(bountyCycle, def.oracle) : []
    const watch = settings.bountyWatch ?? []
    return (
      <div className="chase-sec">
        <h3>Missions you want <span className="muted small">ring the bell to be told when one is on the board</span></h3>
        {list.length === 0 ? (
          <Empty>The {board?.name ?? def.name} board isn't loaded yet.</Empty>
        ) : (
          <table className="table flat chase-table">
            <thead><tr><th>Bounty</th><th>Where</th><th>Level</th><th /></tr></thead>
            <tbody>
              {list.map((b, i) => {
                const on = watch.includes(watchKey(b))
                return (
                  <tr key={`${b.id}-${i}`} className={on ? 'watched' : ''}>
                    <td>{b.title}{on ? <span className="chase-pill ok">watching</span> : null}</td>
                    <td className="chase-src">{b.node}</td>
                    <td className="nowrap">{b.levels}</td>
                    <td className="right"><BellButton on={on} label={b.title} onClick={() => updateSettings((s) => ({ ...s, bountyWatch: toggleIn(s.bountyWatch ?? [], watchKey(b)) }))} /></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
        {bountyCycle ? <p className="muted small chase-foot">Board changes in <b className="gold">{countdown(bountyCycle.expiry - now)}</b>. The bells are the same as on the Bounties card.</p> : null}
      </div>
    )
  }
  if (def.bounties) {
    const m = (ws.syndicateMissions ?? []).find((x) => (x.syndicate === def.bounties || x.syndicateKey === def.bounties) && isLive(x, now))
    const watch = settings.chaseJobWatch ?? []
    return (
      <div className="chase-sec">
        <h3>Missions you want <span className="muted small">ring the bell to be told when that bounty is on the board</span></h3>
        {!m?.jobs?.length ? (
          <Empty>No bounty board from the world state right now.</Empty>
        ) : (
          <table className="table flat chase-table">
            <thead><tr><th>Bounty</th><th>Level</th><th>Standing</th><th /></tr></thead>
            <tbody>
              {m.jobs.map((job, i) => {
                const steel = (job.enemyLevels?.[0] ?? 0) >= 100
                const key = jobKey(m.syndicate ?? def.bounties!, job.type, steel)
                const on = watch.includes(key)
                const standing = (job.standingStages ?? []).reduce((a, b) => a + b, 0)
                const levels = job.enemyLevels?.length ? `${job.enemyLevels[0]}–${job.enemyLevels[job.enemyLevels.length - 1]}` : '—'
                return (
                  <tr key={`${job.type}-${i}`} className={on ? 'watched' : ''}>
                    <td>
                      {job.type ?? `Bounty ${i + 1}`}
                      {steel ? <span className="tag steel-tag">Steel Path</span> : null}
                      {job.timeBound ? <span className="tag">{job.timeBound === 'day' ? 'Day only' : 'Night only'}</span> : null}
                      {on ? <span className="chase-pill ok">watching</span> : null}
                    </td>
                    <td className="nowrap">{levels}</td>
                    <td className="nowrap">{standing ? fmt(standing) : '—'}</td>
                    <td className="right"><BellButton on={on} label={job.type ?? 'this bounty'} onClick={() => updateSettings((s) => ({ ...s, chaseJobWatch: toggleIn(s.chaseJobWatch ?? [], key) }))} /></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
        {m?.expiry ? <p className="muted small chase-foot">Board changes in <b className="gold">{countdown(Date.parse(m.expiry) - now)}</b>. You get one notification each time a watched bounty comes up.</p> : null}
      </div>
    )
  }
  if (def.missions) {
    const m = (ws.syndicateMissions ?? []).find((x) => (x.syndicate === def.missions || x.syndicateKey === def.missions) && isLive(x, now))
    return (
      <div className="chase-sec">
        <h3>Today's syndicate missions</h3>
        {m?.nodes?.length ? (
          <div className="chips">{m.nodes.map((n) => <span key={n} className="chip">{n}</span>)}</div>
        ) : (
          <Empty>No syndicate missions in the world state right now.</Empty>
        )}
        {m?.expiry ? <p className="muted small chase-foot">New nodes in {countdown(Date.parse(m.expiry) - now)}.</p> : null}
      </div>
    )
  }
  return null
}

function BellButton({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) {
  return (
    <button type="button" className={`pin-btn${on ? ' pinned' : ''}`} aria-pressed={on} title={on ? `Stop alerting for ${label}` : `Alert me when ${label} is on the board`} aria-label={on ? `Stop alerting for ${label}` : `Alert me when ${label} is up`} onClick={onClick}>
      <BellIcon on={on} />
    </button>
  )
}

function AlarmCard({ ctx, def }: { ctx: DashCtx; def: SyndicateDef }) {
  const { settings, updateSettings, ws, now } = ctx
  const alarms = CYCLE_ALARMS.filter((a) => def.alarms?.includes(a.id))
  const leads = alarmLeads(settings)
  const isEidolon = def.id === 'ostron' || def.id === 'quills'
  return (
    <div className="chase-card">
      <h3>{isEidolon ? 'Eidolon alarm' : 'Cycle alarms'}</h3>
      {alarms.map((a) => {
        const on = (settings.cycleAlarms ?? []).includes(a.id)
        const start = phaseStart(ws[a.cycle] as Cycle | undefined, a)
        const nowOn = (ws[a.cycle] as Cycle | undefined)?.state?.toLowerCase() === a.state
        return (
          <div key={a.id} className="chase-alarm">
            <label className="chase-toggle">
              <input type="checkbox" checked={on} onChange={() => updateSettings((s) => ({ ...s, cycleAlarms: toggleIn(s.cycleAlarms ?? [], a.id) }))} />
              <span>{a.label}{isEidolon && a.state === 'night' ? ' (Eidolons)' : ''}</span>
            </label>
            <span className="muted small">{nowOn ? 'now' : start ? `starts in ${countdown(start - now)}` : ''}</span>
          </div>
        )
      })}
      <div className="muted small chase-foot">Warn me before it starts:</div>
      <div className="chips">
        {ALARM_LEADS.map((m) => (
          <Chip
            key={m}
            active={leads.includes(m)}
            onClick={() =>
              updateSettings((s) => {
                const next = toggleIn(alarmLeads(s).map(String), String(m)).map(Number).sort((a, b) => a - b)
                return next.length ? { ...s, cycleAlarmLeads: next } : s
              })
            }
          >
            {m === 0 ? 'At start' : `${m} min`}
          </Chip>
        ))}
      </div>
      <p className="muted small chase-foot">The same alarms as in Settings, Cycle alarms: switching one here switches it there.</p>
    </div>
  )
}

// ---------------------------------------------------------------- notifications

const JOB_SEEN_KEY = 'worldscope.chaseJobSeen'

/** Notifies once per board when a watched Cetus, Fortuna or Necralisk bounty is up. Runs on every tab. */
export function useChaseJobWatch(ws: WorldState | undefined, settings: Settings) {
  const watch = settings.chaseJobWatch ?? []
  const boards = (ws?.syndicateMissions ?? []).filter((m) => (m.jobs?.length ?? 0) > 0)
  const sig = boards.map((m) => `${m.syndicate}:${m.expiry}`).join('|')
  useEffect(() => {
    if (!watch.length || !boards.length) return
    let seen: string[] = []
    try {
      seen = JSON.parse(localStorage.getItem(JOB_SEEN_KEY) ?? '[]') as string[]
    } catch {
      seen = []
    }
    const hits: { key: string; text: string }[] = []
    for (const m of boards as SyndicateMission[]) {
      for (const job of m.jobs ?? []) {
        const steel = (job.enemyLevels?.[0] ?? 0) >= 100
        const key = jobKey(m.syndicate ?? '', job.type, steel)
        const once = `${key}@${m.expiry}`
        if (watch.includes(key) && !seen.includes(once)) {
          hits.push({ key: once, text: `${m.syndicate}: ${job.type ?? 'bounty'}${steel ? ' (Steel Path)' : ''}` })
        }
      }
    }
    if (!hits.length) return
    try {
      localStorage.setItem(JOB_SEEN_KEY, JSON.stringify([...seen, ...hits.map((h) => h.key)].slice(-200)))
    } catch {
      // Only a repeat notification is lost.
    }
    void notify(hits.length === 1 ? 'Your watched bounty is up' : 'Your watched bounties are up', hits.map((h) => h.text).join('\n'))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, watch.join()])
}
