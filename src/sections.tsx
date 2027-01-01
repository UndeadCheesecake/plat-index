import { archonForWeek, archonShardColor, bird3ShardColor } from './calendarData'
import { Fragment, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { fissureKind, isFavArbyType, isFavFissure, isFavReward, type FissureKind } from './favorites'
import { FISSURE_TIERS, isLive, isUpcoming, nextDailyReset, nextWeeklyReset, phaseFraction, rewardText, splitNode, tierRank } from './format'
import { CycleIcon, FactionIcon, MissionIcon, RelicIcon, Ring, ShardIcon, UiIcon } from './icons'
import { ItemImage, RewardChip, RewardChips, wikiUrlFor } from './images'
import { arbyTier } from './arbitration'
import nightwaveData from './data/nightwave.json'
import { openExternal } from './links'
import { ORACLE_BOARDS, describeBoard, watchKey, type BountyCycle } from './bounties'
import { useOwnEntries, type Checks, type OwnEntry, type Period, type Settings, type Values } from './store'
import type { Alert, Cycle, ExternalMission, Fissure, Invasion, Sortie, SyndicateJob, SyndicateMission, WorldState } from './types'
import { Card, Check, Chip, Empty, Progress, Section, Timer, useFlashOnChange } from './ui'
import { WikiLink, WikiName, WikiNode, WikiTerm, WikiText } from './wiki'

export interface Ctx {
  ws: WorldState
  now: number
  checks: Checks
  values: Values
  settings: Settings
  /** The next Arbitrations after the current one, from the hourly schedule. */
  arbNext: ExternalMission[]
  setFissuresFavOnly: (on: boolean) => void
  togglePin: (id: string) => void
  /** Zariman, Cavia and Hex bounties from browse.wf's oracle; null until loaded or outside the app. */
  bountyCycle?: BountyCycle | null
  updateSettings?: (fn: (s: Settings) => Settings) => void
}

function pinOf(ctx: Ctx, id: string, label: string) {
  return { pinned: ctx.settings.pinnedCards.includes(id), toggle: () => ctx.togglePin(id), label }
}

const WEEK_MS = 7 * 86400e3

/** Expiry in ms, or a fallback for items without one. */
function until(expiry: string | undefined, fallback: number): number {
  const t = expiry ? Date.parse(expiry) : NaN
  return Number.isNaN(t) ? fallback : t
}

/** A CSS tone for a faction name, so cards can carry its colour. */
export function factionTone(faction: string | undefined): string {
  const f = (faction ?? '').toLowerCase()
  if (f.includes('narmer')) return 'murmur'
  if (f.includes('grineer')) return 'grineer'
  if (f.includes('corpus')) return 'corpus'
  if (f.includes('infest')) return 'infested'
  if (f.includes('orokin') || f.includes('corrupted')) return 'orokin'
  if (f.includes('murmur') || f.includes('sentient')) return 'murmur'
  if (f.includes('scaldra') || f.includes('techrot')) return 'scaldra'
  return 'neutral'
}

function Faction(props: { name: string | undefined }) {
  const tone = factionTone(props.name)
  return (
    <span className={`faction tone-${tone}`}>
      <FactionIcon tone={tone} size={14} />
      <WikiTerm name={props.name} />
    </span>
  )
}

/** "Hydron, Sedna", each linked when it has a page. */
function NodeName({ node }: { node: { name: string; place: string } }) {
  return <><WikiNode name={node.name} />{node.place ? <>, <WikiTerm name={node.place} /></> : null}</>
}

function FavStar() {
  return (
    <span className="fav-star" title="Matches your favorites">
      <UiIcon name="favorites" size={13} />
    </span>
  )
}

// ---------------------------------------------------------------- Header strip

export function ResetStrip({ ws, now }: Ctx) {
  const baro = ws.voidTrader
  const baroHere = baro && isLive(baro, now)
  const items: { label: string; to: string | undefined; icon: ReactNode }[] = [
    { label: 'Daily reset', to: new Date(nextDailyReset(now)).toISOString(), icon: <UiIcon name="tracker" /> },
    { label: 'Weekly reset', to: new Date(nextWeeklyReset(now)).toISOString(), icon: <UiIcon name="weekly" /> },
    {
      label: baroHere ? "Baro leaves" : 'Baro arrives',
      to: baroHere ? baro?.expiry : baro?.activation,
      icon: <FactionIcon tone="orokin" />,
    },
    { label: 'Sortie', to: ws.sortie?.expiry, icon: <MissionIcon type="exterminate" /> },
  ]
  return (
    <div className="strip">
      {items
        .filter((i) => i.to)
        .map((i) => (
          <div key={i.label} className="strip-item">
            <span className="strip-icon">{i.icon}</span>
            <span className="strip-label">{i.label}</span>
            <Timer to={i.to} now={now} />
          </div>
        ))}
    </div>
  )
}

// ---------------------------------------------------------------- Tracker (daily / weekly checklist)

export const CHORES: { id: string; label: string; period: 'daily' | 'weekly'; hint?: string }[] = [
  { id: 'standing', label: 'Syndicate standing cap', period: 'daily' },
  { id: 'focus', label: 'Focus cap', period: 'daily' },
  { id: 'pinion', label: 'Buy Pinion from Archimedean Yonta', period: 'daily', hint: 'Chrysalith' },
  { id: 'netracells', label: 'Netracells (5)', period: 'weekly', hint: 'Sanctum Anatomica' },
  { id: 'archimedea', label: 'Deep Archimedea', period: 'weekly', hint: 'Sanctum Anatomica' },
  { id: 'temporal', label: 'Temporal Archimedea', period: 'weekly', hint: 'Höllvania' },
  { id: 'kahl', label: "Kahl's Garrison", period: 'weekly', hint: 'Drifter camp' },
  { id: 'ironwake', label: 'Iron Wake wares', period: 'weekly', hint: 'Palladino' },
  { id: 'maroo', label: "Maroo's Ayatan hunt", period: 'weekly', hint: "Maroo's Bazaar" },
  { id: 'clem', label: 'Help Clem', period: 'weekly' },
  { id: 'yonta', label: 'Kuva from Yonta', period: 'weekly', hint: 'Chrysalith' },
  { id: 'acrithis', label: "Acrithis's wares", period: 'weekly', hint: 'Dormizone' },
  { id: 'bird3', label: 'Archon Shard from Bird 3', period: 'weekly', hint: 'Sanctum Anatomica' },
  { id: 'nightcap', label: 'Nightcap trade', period: 'weekly', hint: 'Fibonacci, Deimos' },
  { id: 'teshin', label: 'Steel Path honors', period: 'weekly', hint: 'Teshin' },
  { id: 'descendia', label: 'The Descendia', period: 'weekly', hint: 'Höllvania' },
]

interface TrackRow {
  key: string
  label: ReactNode
  sub?: string
  until: number
  /** Set on the player's own entries: takes the entry off the list. */
  onRemove?: () => void
}

function TrackerColumn(props: { title: string; rows: TrackRow[]; resetTo: number; ctx: Ctx; onAdd: (label: string) => void }) {
  const [draft, setDraft] = useState('')
  const { checks, now } = props.ctx
  const done = props.rows.filter((r) => checks.isDone(r.key)).length
  const total = props.rows.length
  return (
    <div className="tracker-col">
      <div className="tracker-head">
        <Ring fraction={total ? done / total : 0} size={58} eased>
          <span className="ring-num">{done}/{total}</span>
        </Ring>
        <div>
          <h3>{props.title}</h3>
          <Timer to={new Date(props.resetTo).toISOString()} now={now} label="resets in" />
        </div>
      </div>
      {total === 0 ? (
        <Empty>Nothing to track. Pick chores in Settings.</Empty>
      ) : (
        <ul className="tracker-list">
          {props.rows.map((r) => (
            <li key={r.key} className={checks.isDone(r.key) ? 'done' : ''}>
              <Check done={checks.isDone(r.key)} onToggle={() => checks.toggle(r.key, r.until)} label={typeof r.label === 'string' ? r.label : undefined} />
              <span className="tracker-label">{typeof r.label === 'string' && !r.onRemove ? <WikiText text={r.label} /> : r.label}</span>
              {r.sub ? <span className="muted small"><WikiText text={r.sub} /></span> : null}
              {r.onRemove ? (
                <button type="button" className="icon-btn" onClick={r.onRemove} aria-label={`Remove ${r.label}`} title="Remove this entry"><UiIcon name="close" size={14} /></button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <form
        className="add-word"
        onSubmit={(e) => {
          e.preventDefault()
          if (!draft.trim()) return
          props.onAdd(draft.trim())
          setDraft('')
        }}
      >
        <input type="text" value={draft} maxLength={120} onChange={(e) => setDraft(e.target.value)} placeholder="Add your own…" aria-label={`Add your own ${props.title.toLowerCase()} entry`} />
        <button type="submit" className="btn" disabled={!draft.trim()}>Add</button>
      </form>
    </div>
  )
}

export function TrackerSection(ctx: Ctx) {
  const { ws, now, settings } = ctx
  const own = useOwnEntries()
  const daily = nextDailyReset(now)
  const weekly = nextWeeklyReset(now)
  const dailyRows: TrackRow[] = []
  const weeklyRows: TrackRow[] = []

  if (ws.sortie && isLive(ws.sortie, now)) dailyRows.push({ key: `sortie:${ws.sortie.id}`, label: 'Sortie', sub: ws.sortie.boss, until: until(ws.sortie.expiry, daily) })
  // Nightwave as one line per reset; the acts themselves are listed on the Nightwave card.
  const acts = (ws.nightwave?.activeChallenges ?? []).filter((c) => isLive(c, now))
  const actSum = (list: typeof acts) => `${list.length} ${list.length === 1 ? "act" : "acts"} · ${list.reduce((a, c) => a + (c.reputation ?? 0), 0).toLocaleString('en-US')} standing`
  const dailyActs = acts.filter((c) => c.isDaily)
  const weeklyActs = acts.filter((c) => !c.isDaily)
  if (dailyActs.length) dailyRows.push({ key: `nw:daily:${daily}`, label: 'Nightwave dailies', sub: actSum(dailyActs), until: daily })
  if (weeklyActs.length) weeklyRows.push({ key: `nw:weekly:${weekly}`, label: 'Nightwave weeklies', sub: actSum(weeklyActs), until: weekly })
  if (ws.archonHunt && isLive(ws.archonHunt, now)) weeklyRows.unshift({ key: `archon:${ws.archonHunt.id}`, label: 'Archon Hunt', sub: ws.archonHunt.boss, until: until(ws.archonHunt.expiry, weekly) })
  if ((ws.duviriCycle?.choices ?? []).length) {
    weeklyRows.push({ key: `circuit:normal:${weekly}`, label: 'The Circuit', sub: 'Normal', until: weekly })
    weeklyRows.push({ key: `circuit:hard:${weekly}`, label: 'The Circuit', sub: 'Steel Path', until: weekly })
  }
  for (const chore of CHORES.filter((c) => settings.chores.includes(c.id))) {
    const resetAt = chore.period === 'daily' ? daily : weekly
    const sub = chore.id === 'bird3' ? `${bird3ShardColor(now)} Archon Shard this week` : chore.hint
    const row = { key: `chore:${chore.id}:${resetAt}`, label: chore.label, sub, until: resetAt }
    if (chore.period === 'daily') dailyRows.push(row)
    else weeklyRows.push(row)
  }
  const ownRow = (period: Period, resetAt: number) => (e: OwnEntry): TrackRow =>
    ({ key: `own:${e.id}:${resetAt}`, label: e.label, until: resetAt, onRemove: () => own.remove(period, e.id) })
  dailyRows.push(...own.entries.daily.map(ownRow('daily', daily)))
  weeklyRows.push(...own.entries.weekly.map(ownRow('weekly', weekly)))

  return (
    <Section id="tracker" title="Tracker" icon="tracker" note="Tick things off. Ticks clear themselves at reset.">
      <div className="tracker">
        <TrackerColumn title="Daily" rows={dailyRows} resetTo={daily} ctx={ctx} onAdd={(label) => own.add('daily', label)} />
        <TrackerColumn title="Weekly" rows={weeklyRows} resetTo={weekly} ctx={ctx} onAdd={(label) => own.add('weekly', label)} />
      </div>
    </Section>
  )
}

// ---------------------------------------------------------------- Favorites

function FavGroup(props: { title: string; icon: ReactNode; count: number; children: ReactNode }) {
  if (props.count === 0) return null
  return (
    <div className="fav-group">
      <div className="fav-group-head">
        <span className="fav-group-icon">{props.icon}</span>
        <h3>{props.title}</h3>
        <span className="nav-count">{props.count}</span>
      </div>
      <div className="fav-list">{props.children}</div>
    </div>
  )
}

export function FavoritesSection(ctx: Ctx & { openSettings: () => void }) {
  const { ws, now, settings } = ctx
  // Anything ticked done leaves Favorites: it's been handled.
  const isDone = (key: string) => ctx.checks.isDone(key)
  const fissures = (ws.fissures ?? []).filter((f) => isLive(f, now) && isFavFissure(f, settings) && !isDone(`fissure:${f.id ?? `${f.node}:${f.expiry}`}`)).sort((a, b) => tierRank(a.tier) - tierRank(b.tier))
  const invasions = (ws.invasions ?? []).filter(
    (i) => !i.completed && (isFavReward(rewardText(i.attacker?.reward), settings) || isFavReward(rewardText(i.defender?.reward), settings)),
  )
  const arbitrations = [ws.arbitration, ...ctx.arbNext].filter(
    (a): a is ExternalMission => Boolean(a && a.node && (isLive(a, now) || isUpcoming(a, now)) && isFavArbyType(a.type, settings)),
  )
  const alerts = (ws.alerts ?? []).filter((a, i) => isLive(a, now) && !isDone(`alert:${a.id ?? i}`) && isFavReward(rewardText(a.mission?.reward), settings))
  const nothingSet = settings.favMissionTypes.length + settings.favArbyTypes.length + settings.favTiers.length + settings.favFactions.length + settings.favRewards.length === 0
  const total = fissures.length + invasions.length + arbitrations.length + alerts.length
  const pinnedAll = MINI_CARDS.filter((m) => settings.pinnedCards.includes(m.id))
  const pinned = pinnedAll.filter((m) => !m.done?.(ctx))
  const pinnedDone = pinnedAll.length - pinned.length

  return (
    <Section
      id="favorites"
      title="Favorites"
      icon="favorites"
      note={
        <button type="button" className="link" onClick={ctx.openSettings}>
          Edit favorites
        </button>
      }
    >
      {pinnedAll.length ? (
        <div className="fav-pinned">
          <div className="fav-group-head"><UiIcon name="favorites" size={16} /> Pinned cards <span className="muted small">Click a card's star to send it back.{pinnedDone ? ` ${pinnedDone} done for now, back after the reset.` : ''}</span></div>
          <div className="grid cards">{pinned.map((m) => <Fragment key={m.id}>{m.render(ctx)}</Fragment>)}</div>
        </div>
      ) : null}
      {nothingSet ? (
        <Empty>
          Pick the mission types, relic tiers and rewards you care about in{' '}
          <button type="button" className="link" onClick={ctx.openSettings}>Settings</button>, and they'll show up here.
        </Empty>
      ) : total === 0 ? (
        <Empty>None of your favorites are up right now. {settings.notify ? "You'll get a notification when one appears." : ''}</Empty>
      ) : (
        <div className="fav-groups">
          <FavGroup title="Void fissures" icon={<UiIcon name="fissures" size={16} />} count={fissures.length}>
            {fissures.map((f, i) => {
              const node = splitNode(f.node)
              const kind = fissureKind(f)
              return (
                <div key={f.id ?? `f${i}`} className="fav-row">
                  <RelicIcon tier={f.tier} />
                  <span className="fav-main">
                    <span className="fav-title"><MissionIcon type={f.missionType} size={15} /> <span>{f.tier} <WikiTerm name={f.missionType} /></span></span>
                    {kind !== 'normal' ? <span className={`tag kind-${kind}`}>{kind === 'hard' ? 'Steel Path' : 'Void Storm'}</span> : null}
                    <span className="fav-sub"><NodeName node={node} /></span>
                  </span>
                  <Faction name={f.enemy} />
                  <Timer to={f.expiry} now={now} />
                </div>
              )
            })}
          </FavGroup>
          <FavGroup title="Arbitration" icon={<UiIcon name="activities" size={16} />} count={arbitrations.length}>
            {arbitrations.map((a) => {
              const node = splitNode(a.node)
              const upcoming = isUpcoming(a, now)
              return (
                <div key={a.id ?? a.activation} className="fav-row">
                  <MissionIcon type={a.type} size={20} />
                  <span className="fav-main">
                    <span className="fav-title"><WikiTerm name={a.type} /></span>
                    <span className="fav-sub"><NodeName node={node} /></span>
                  </span>
                  <Faction name={a.enemy} />
                  {upcoming ? <Timer to={a.activation} now={now} label="starts in" /> : <Timer to={a.expiry} now={now} />}
                </div>
              )
            })}
          </FavGroup>
          <FavGroup title="Alerts" icon={<UiIcon name="bell" size={16} />} count={alerts.length}>
            {alerts.map((a, i) => (
              <div key={a.id ?? `a${i}`} className="fav-row">
                <MissionIcon type={a.mission?.type} size={20} />
                <span className="fav-main">
                  <span className="fav-title">{alertName(a)}</span>
                  <span className="fav-sub"><RewardChips reward={a.mission?.reward} size={20} /></span>
                </span>
                <Faction name={a.mission?.faction} />
                <Timer to={a.expiry} now={now} />
              </div>
            ))}
          </FavGroup>
          <FavGroup title="Invasions" icon={<UiIcon name="invasions" size={16} />} count={invasions.length}>
            {invasions.map((inv, i) => (
              <div key={inv.id ?? `i${i}`} className="fav-row">
                <FactionIcon tone={factionTone(inv.attacker?.faction)} size={20} />
                <span className="fav-main">
                  <span className="fav-title"><WikiNode name={splitNode(inv.node).name} /></span>
                  <span className="fav-sub">
                    {!inv.vsInfestation && inv.attacker?.reward ? <RewardChips reward={inv.attacker.reward} size={20} /> : null}
                    {inv.defender?.reward ? <RewardChips reward={inv.defender.reward} size={20} /> : null}
                  </span>
                </span>
                <span className="muted small">{(inv.completion ?? 50).toFixed(0)}%</span>
                <span />
              </div>
            ))}
          </FavGroup>
        </div>
      )}
    </Section>
  )
}

// ---------------------------------------------------------------- Cycles

// Earth and the Plains run on one clock, so only Earth is shown. Listed row by row for the
// two-column layout: Earth and Cambion on top, then Orb Vallis and Duviri, then the Zariman.
const CYCLES: { key: keyof WorldState; name: string; phase: (state: string) => number }[] = [
  { key: 'earthCycle', name: 'Earth', phase: (s) => (s === 'day' ? 100 * 60e3 : 50 * 60e3) },
  { key: 'cambionCycle', name: 'Cambion Drift', phase: (s) => (s === 'fass' ? 100 * 60e3 : 50 * 60e3) },
  { key: 'vallisCycle', name: 'Orb Vallis', phase: (s) => (s === 'warm' ? 400e3 : 1200e3) },
  { key: 'duviriCycle', name: 'Duviri', phase: () => 2 * 3600e3 },
  { key: 'zarimanCycle', name: 'Zariman', phase: () => 150 * 60e3 },
]

/** An empty card that keeps the cycle grid even (it held the Brage counter until 0.8). */
function EmptyCycleCard() {
  return <div className="cycle cycle-empty" aria-hidden />
}

function cycleTone(state: string | undefined): string {
  switch ((state ?? '').toLowerCase()) {
    case 'day':
    case 'warm':
    case 'fass':
      return 'day'
    case 'night':
    case 'cold':
    case 'vome':
      return 'night'
    case 'corpus':
      return 'corpus'
    case 'grineer':
      return 'grineer'
    default:
      return 'spiral'
  }
}

function CycleCard({ name, data, phase, now }: { name: string; data: Cycle | undefined; phase: (state: string) => number; now: number }) {
  const state = (data?.state ?? '').toLowerCase()
  // Glow softly when the phase flips (day to night, warm to cold, and so on).
  const flash = useFlashOnChange(state)
  return (
    <div className={`cycle tone-${cycleTone(state)}${flash ? ' flash' : ''}`}>
      <Ring fraction={phaseFraction(data?.expiry, phase(state), now)} size={54}>
        <CycleIcon state={state} size={22} />
      </Ring>
      <div className="cycle-text">
        <div className="cycle-name"><WikiTerm name={name} /></div>
        <div className="cycle-state">{capitalize(data?.state)}</div>
        <div className="cycle-timer"><Timer to={data?.expiry} now={now} /></div>
      </div>
    </div>
  )
}

export function CyclesSection({ ws, now }: Ctx) {
  const cycles = CYCLES.map((c) => ({ ...c, data: ws[c.key] as Cycle | undefined })).filter((c) => c.data?.state)
  return (
    <Section id="cycles" title="Cycle timers" icon="cycles">
      {cycles.length === 0 ? (
        <Empty>No cycle data right now.</Empty>
      ) : (
        <div className="grid cycles">
          {cycles.map((c) => (
            <CycleCard key={c.key} name={c.name} data={c.data} phase={c.phase} now={now} />
          ))}
          <EmptyCycleCard />
        </div>
      )}
    </Section>
  )
}

// ---------------------------------------------------------------- Fissures

function fissureSort(a: Fissure, b: Fissure): number {
  return tierRank(a.tier) - tierRank(b.tier) || Date.parse(a.expiry ?? '') - Date.parse(b.expiry ?? '')
}

export function FissuresSection(ctx: Ctx) {
  const { ws, now, settings } = ctx
  const [kind, setKind] = useState<FissureKind>('normal')
  const [tier, setTier] = useState<string | null>(null)
  const favOnly = settings.fissuresFavOnly
  const live = (ws.fissures ?? []).filter((f) => isLive(f, now))
  const newest = Math.max(0, ...(ws.fissures ?? []).map((f) => Date.parse(f.expiry ?? '') || 0))
  const stale = live.length === 0 || newest < now
  const ofKind = live.filter((f) => fissureKind(f) === kind)
  const shown = ofKind
    .filter((f) => tier === null || f.tier === tier)
    .filter((f) => !favOnly || isFavFissure(f, settings))
    .sort(fissureSort)
  const count = (k: FissureKind) => live.filter((f) => fissureKind(f) === k).length
  const tiers = FISSURE_TIERS.filter((t) => ofKind.some((f) => f.tier === t))
  const kinds: { id: FissureKind; label: string }[] = [
    { id: 'normal', label: 'Normal' },
    { id: 'hard', label: 'Steel Path' },
    { id: 'storm', label: 'Void Storms' },
  ]

  return (
    <Section id="fissures" title="Void fissures" icon="fissures">
      <div className="panel fissure-panel">
        <div className="panel-tabs" role="tablist" aria-label="Fissure type">
          {kinds.map((k) => (
            <button key={k.id} type="button" role="tab" aria-selected={kind === k.id} className={`panel-tab${kind === k.id ? ' active' : ''}`} onClick={() => { setKind(k.id); setTier(null) }}>
              {k.label} <span className="panel-tab-count">{count(k.id)}</span>
            </button>
          ))}
        </div>
        <div className="panel-filters">
          <Chip active={tier === null} onClick={() => setTier(null)}>All tiers</Chip>
          {tiers.map((t) => (
            <Chip key={t} active={tier === t} onClick={() => setTier(t)}>
              <RelicIcon tier={t} size={15} /> {t}
            </Chip>
          ))}
          <span className="filters-spacer" />
          <Chip active={favOnly} onClick={() => ctx.setFissuresFavOnly(!favOnly)}>
            <UiIcon name="favorites" size={13} /> Favorites only
          </Chip>
        </div>
        <div className="panel-scroll">
          {shown.length === 0 ? (
            <p className="panel-empty">{stale ? 'The fissure feed has no open fissures right now, so it is probably out of date. The list fills in again on the next refresh.' : favOnly ? 'No favorite fissures of this kind right now.' : 'No fissures of this kind open right now.'}</p>
          ) : (
            <table className="table flat">
              <thead>
                <tr>
                  <th className="check-col"><span className="sr-only">Done</span></th>
                  <th>Tier</th>
                  <th>Mission</th>
                  <th>Enemy</th>
                  <th>Node</th>
                  <th className="right">Ends in</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((f, i) => {
                  const node = splitNode(f.node)
                  const key = `fissure:${f.id ?? `${f.node}:${f.expiry}`}`
                  const done = ctx.checks.isDone(key)
                  const fav = isFavFissure(f, settings)
                  return (
                    <tr key={f.id ?? i} className={`${done ? 'done' : ''}${fav ? ' fav' : ''}`}>
                      <td className="check-col"><Check done={done} onToggle={() => ctx.checks.toggle(key, until(f.expiry, now + 3600e3))} label={`${f.tier} ${f.missionType} done`} /></td>
                      <td><span className="tier-cell"><RelicIcon tier={f.tier} size={20} /><span className={`tier tier-${(f.tier ?? '').toLowerCase()}`}>{f.tier ?? '?'}</span></span></td>
                      <td><span className="mission-cell"><MissionIcon type={f.missionType} size={16} /><WikiTerm name={f.missionType} />{fav ? <FavStar /> : null}</span></td>
                      <td><Faction name={f.enemy} /></td>
                      <td><WikiNode name={node.name} /><span className="muted">, <WikiTerm name={node.place} /></span></td>
                      <td className="right"><Timer to={f.expiry} now={now} /></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </Section>
  )
}

// ---------------------------------------------------------------- Invasions

/**
 * Rough time left on an invasion. The API has no end time, so this takes the average speed of the
 * bar since the invasion began and projects it to the end. A normal invasion starts at 50% and
 * ends at 0 or 100; one against the Infestation starts at 100% and runs down to 0.
 */
export function invasionEtaMs(inv: Invasion, now: number): number | null {
  const started = Date.parse(inv.activation ?? '')
  const c = inv.completion
  if (inv.completed || typeof c !== 'number' || !Number.isFinite(started)) return null
  const elapsed = now - started
  if (elapsed < 10 * 60_000) return null // too early to judge the speed
  const start = inv.vsInfestation ? 100 : 50
  const moved = Math.abs(c - start)
  if (moved < 0.5) return null // the bar has barely moved
  const target = inv.vsInfestation ? 0 : c > 50 ? 100 : 0
  return (Math.abs(target - c) / moved) * elapsed
}

export function formatEta(ms: number): string {
  const m = Math.round(ms / 60_000)
  if (m < 60) return `~${Math.max(1, m)}m left`
  const h = Math.floor(m / 60)
  if (h < 48) return `~${h}h ${m % 60}m left`
  return `~${Math.floor(h / 24)}d ${h % 24}h left`
}

function InvasionCard({ inv, ctx }: { inv: Invasion; ctx: Ctx }) {
  const node = splitNode(inv.node)
  const attacker = inv.attacker ?? {}
  const defender = inv.defender ?? {}
  // `completion` is the attacker's share of the tug of war, from 0 to 100.
  const completion = typeof inv.completion === 'number' ? inv.completion : 50
  const attackerReward = inv.vsInfestation ? '' : rewardText(attacker.reward)
  const defenderReward = rewardText(defender.reward)
  const fav = isFavReward(attackerReward, ctx.settings) || isFavReward(defenderReward, ctx.settings)
  const key = `inv:${inv.id ?? inv.node}`
  const eta = invasionEtaMs(inv, ctx.now)
  return (
    <Card
      title={<><WikiNode name={node.name} />{fav ? <FavStar /> : null}</>}
      sub={<WikiText text={`${node.place}${inv.desc ? ` · ${inv.desc}` : ''}`} />}
      check={{ done: ctx.checks.isDone(key), toggle: () => ctx.checks.toggle(key, ctx.now + WEEK_MS) }}
      tone={fav ? 'fav' : undefined}
    >
      <div className="invasion-sides">
        <div className={`side tone-${factionTone(attacker.faction)}`}>
          <div className="side-faction"><FactionIcon tone={factionTone(attacker.faction)} size={16} /><WikiTerm name={attacker.faction} /></div>
          <div className="side-reward">{attackerReward ? <RewardChips reward={attacker.reward} isFav={(l) => isFavReward(l, ctx.settings)} /> : <span className="muted">No reward</span>}</div>
        </div>
        <div className="vs">vs</div>
        <div className={`side right tone-${factionTone(defender.faction)}`}>
          <div className="side-faction"><WikiTerm name={defender.faction} /><FactionIcon tone={factionTone(defender.faction)} size={16} /></div>
          <div className="side-reward">{defenderReward ? <RewardChips reward={defender.reward} isFav={(l) => isFavReward(l, ctx.settings)} /> : <span className="muted">No reward</span>}</div>
        </div>
      </div>
      <Progress
        value={completion}
        left={`${completion.toFixed(1)}%`}
        right={`${(100 - completion).toFixed(1)}%`}
        middle={eta !== null ? <span title="Estimated from how fast the bar has moved since the invasion began">{formatEta(eta)}</span> : undefined}
        leftTone={`bg-${factionTone(attacker.faction)}`}
        rightTone={`bg-${factionTone(defender.faction)}`}
      />
    </Card>
  )
}

export function InvasionsSection(ctx: Ctx) {
  const open = (ctx.ws.invasions ?? []).filter((i) => !i.completed)
  return (
    <Section id="invasions" title="Invasions" icon="invasions" note={open.length ? `${open.length} active` : undefined}>
      {open.length === 0 ? (
        <Empty>No invasions running right now.</Empty>
      ) : (
        <div className="grid cards">
          {open.map((inv, i) => <InvasionCard key={inv.id ?? i} inv={inv} ctx={ctx} />)}
        </div>
      )}
    </Section>
  )
}

// ---------------------------------------------------------------- Construction

export function ConstructionSection({ ws }: Ctx) {
  const c = ws.constructionProgress
  const items = [
    { name: 'Balor Fomorian', faction: 'Grineer', pct: Number(c?.fomorianProgress) },
    { name: 'Razorback Armada', faction: 'Corpus', pct: Number(c?.razorbackProgress) },
  ].filter((i) => Number.isFinite(i.pct))
  return (
    <Section id="construction" title="Construction progress" icon="weekly">
      {items.length === 0 ? (
        <Empty>No construction data right now.</Empty>
      ) : (
        <div className="grid cards">
          {items.map((i) => (
            <Card key={i.name} title={<WikiTerm name={i.name} />} sub={i.pct >= 100 ? 'Ready to deploy' : 'Constructing'} tone={factionTone(i.faction)} icon={<FactionIcon tone={factionTone(i.faction)} size={20} />}>
              <Progress value={i.pct} left={`${i.pct.toFixed(1)}%`} leftTone={`bg-${factionTone(i.faction)}`} />
            </Card>
          ))}
        </div>
      )}
    </Section>
  )
}

// ---------------------------------------------------------------- Bounties

/** Cetus, Fortuna and Deimos list their Steel Path tier as the level 100 job (wiki: The Steel Path). */
function isSteelTier(job: SyndicateJob): boolean {
  return (job.enemyLevels ?? []).length > 0 && (job.enemyLevels ?? [])[0] >= 100
}

export function BellIcon({ on }: { on: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden>
      <path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z" fill={on ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M10 20.5a2 2 0 0 0 4 0" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  )
}

function OracleBoardTable({ ctx, tag, steel }: { ctx: Ctx; tag: string; steel: boolean }) {
  const { checks, settings, bountyCycle } = ctx
  if (!bountyCycle) return null
  const rows = describeBoard(bountyCycle, tag)
  const watch = settings.bountyWatch ?? []
  const expiry = bountyCycle.expiry
  return (
    <table className="table flat">
      <thead>
        <tr>
          <th className="check-col"><span className="sr-only">Done</span></th>
          <th>Bounty</th>
          <th>Mission</th>
          {tag === 'HexSyndicate' ? <th>Ally</th> : null}
          <th>Level</th>
          <th className="right"><span className="sr-only">Alert</span></th>
        </tr>
      </thead>
      <tbody>
        {rows.map((b, i) => {
          const key = `obounty:${tag}:${expiry}:${steel ? 'sp' : 'n'}:${i}`
          const done = checks.isDone(key)
          const watched = watch.includes(watchKey(b))
          return (
            <tr key={`${b.id}-${i}`} className={`${done ? 'done' : ''}${watched ? ' watched' : ''}`}>
              <td className="check-col"><Check done={done} onToggle={() => checks.toggle(key, expiry)} label={`${b.title}${steel ? ' (Steel Path)' : ''} done`} /></td>
              <td>
                <span className="bounty-title">{b.title}</span>
                {b.kind && b.kind !== 'Bounty' ? <span className="tag">{b.kind.replace(/ Bounty$/, '')}</span> : null}
                {b.task ? <div className="muted small"><WikiText text={b.task} /></div> : null}
              </td>
              <td>
                <NodeName node={splitNode(b.node)} />
                {b.faction ? <div className="muted small"><WikiTerm name={b.faction} /></div> : null}
              </td>
              {tag === 'HexSyndicate' ? <td>{b.ally ? <WikiTerm name={b.ally} /> : <span className="muted">—</span>}</td> : null}
              <td className="nowrap">{steel ? '100+' : b.levels}</td>
              <td className="right">
                {ctx.updateSettings ? (
                  <button
                    type="button"
                    className={`pin-btn${watched ? ' pinned' : ''}`}
                    aria-pressed={watched}
                    title={watched ? `Stop alerting for ${b.title}` : `Alert me whenever ${b.title} is on the board`}
                    aria-label={watched ? `Stop alerting for ${b.title}` : `Alert me when ${b.title} is up`}
                    onClick={() => ctx.updateSettings!((s) => ({ ...s, bountyWatch: toggleList(s.bountyWatch ?? [], watchKey(b)) }))}
                  >
                    <BellIcon on={watched} />
                  </button>
                ) : null}
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

function toggleList(list: string[], v: string): string[] {
  return list.includes(v) ? list.filter((x) => x !== v) : [...list, v]
}

/** Puts items in the saved order; ones the order doesn't know yet keep their place at the end. */
export function sortByOrder<T extends { id: string }>(items: T[], order: string[]): T[] {
  const rank = (id: string) => {
    const i = order.indexOf(id)
    return i < 0 ? order.length : i
  }
  return items.map((item, i) => ({ item, i })).sort((a, b) => rank(a.item.id) - rank(b.item.id) || a.i - b.i).map((x) => x.item)
}

/**
 * Drag to reorder a row of tabs with the pointer (HTML drag and drop is unreliable in WebKitGTK).
 * The row reorders live while dragging and the new order is saved on release. A press that
 * doesn't move is an ordinary click.
 */
function useTabDrag(ids: string[], save: (order: string[]) => void) {
  const [dragging, setDragging] = useState<string | null>(null)
  const [live, setLive] = useState<string[] | null>(null)
  const moved = useRef(false)
  const start = (e: ReactPointerEvent, id: string) => {
    if (e.button !== 0) return
    const x0 = e.clientX
    const y0 = e.clientY
    let order = ids
    moved.current = false
    const onMove = (ev: PointerEvent) => {
      if (!moved.current && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return
      if (!moved.current) {
        moved.current = true
        setDragging(id)
      }
      const over = (document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null)?.closest<HTMLElement>('[data-tab-id]')?.dataset.tabId
      if (!over || over === id) return
      const next = order.filter((x) => x !== id)
      const at = next.indexOf(over)
      next.splice(order.indexOf(over) > order.indexOf(id) ? at + 1 : at, 0, id)
      order = next
      setLive(next)
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      if (moved.current) save(order)
      setDragging(null)
      setLive(null)
      // Leave `moved` set until the click that follows this release has been ignored.
      window.setTimeout(() => (moved.current = false), 0)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }
  return {
    dragging,
    start,
    justDragged: () => moved.current,
    order: <T extends { id: string }>(items: T[]) => (live ? sortByOrder(items, live) : items),
  }
}

export function BountiesSection(ctx: Ctx) {
  const { ws, now, checks, settings, bountyCycle } = ctx
  const missions = (ws.syndicateMissions ?? []).filter((m) => (m.jobs?.length ?? 0) > 0 && isLive(m, now))
  const eventBounties = (ws.events ?? [])
    .filter((e) => (e.jobs?.length ?? 0) > 0 && isLive(e, now))
    .map((e) => ({ id: e.id, syndicate: e.description, expiry: e.expiry, jobs: e.jobs }) as SyndicateMission)
  const all = [...missions, ...eventBounties]
  const oracle = bountyCycle && bountyCycle.expiry > now ? ORACLE_BOARDS.filter((b) => (bountyCycle.bounties?.[b.tag]?.length ?? 0) > 0) : []
  const [picked, setPicked] = useState<string | null>(null)
  const [openJob, setOpenJob] = useState<number | null>(null)
  const [steel, setSteel] = useState(false)
  // One list of tabs, in the order the player dragged them into (settings.bountyTabOrder).
  const tabs = sortByOrder(
    [
      ...all.map((m) => ({ id: `syn:${m.syndicate}`, mission: m as SyndicateMission | undefined, oracleBoard: undefined as (typeof oracle)[number] | undefined })),
      ...oracle.map((b) => ({ id: `oracle:${b.tag}`, mission: undefined, oracleBoard: b })),
    ],
    settings.bountyTabOrder ?? [],
  )
  const active = tabs.find((t) => t.id === picked) ?? tabs[0]
  const current = active?.mission
  const board = active?.oracleBoard
  const watchCount = (settings.bountyWatch ?? []).length
  const drag = useTabDrag(tabs.map((t) => t.id), (order) => ctx.updateSettings?.((s) => ({ ...s, bountyTabOrder: order })))

  return (
    <Section id="bounties" title="Bounties" icon="bounties" note={watchCount ? `Alerting for ${watchCount} ${watchCount === 1 ? 'bounty' : 'bounties'}` : undefined}>
      {!current && !board ? (
        <Empty>No bounty boards right now.</Empty>
      ) : (
        <div className="panel">
          <div className="panel-tabs" role="tablist" aria-label="Syndicate" title="Drag a tab to move it">
            {drag.order(tabs).map((t) => {
              const isActive = t === active
              let label: ReactNode
              let done = 0
              let n = 0
              if (t.mission) {
                const m = t.mission
                const jobs = m.jobs ?? []
                n = jobs.length
                done = jobs.filter((_, i) => checks.isDone(`job:${m.syndicate}:${m.expiry}:${i}`)).length
                label = m.syndicate
              } else {
                const b = t.oracleBoard!
                n = bountyCycle?.bounties[b.tag]?.length ?? 0
                done = Array.from({ length: n }, (_, i) => i).filter((i) => checks.isDone(`obounty:${b.tag}:${bountyCycle?.expiry}:${steel ? 'sp' : 'n'}:${i}`)).length
                label = b.name
              }
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  data-tab-id={t.id}
                  className={`panel-tab${isActive ? ' active' : ''}${drag.dragging === t.id ? ' dragging' : ''}`}
                  onPointerDown={(e) => drag.start(e, t.id)}
                  onClick={() => {
                    if (drag.justDragged()) return
                    setPicked(t.id)
                    setOpenJob(null)
                  }}
                >
                  {label} <span className="panel-tab-count">{done}/{n}</span>
                </button>
              )
            })}
          </div>
          {board && bountyCycle ? (
            <>
              <div className="panel-bar">
                <span className="muted"><WikiTerm name={board.name} /> · <WikiText text={board.place} /> · rotates in</span> <Timer to={new Date(bountyCycle.expiry).toISOString()} now={now} />
                <span className="panel-bar-spacer" />
                <Chip active={!steel} onClick={() => setSteel(false)}>Normal</Chip>
                <Chip active={steel} onClick={() => setSteel(true)}>Steel Path</Chip>
              </div>
              {steel ? <p className="muted small bounty-steel-note">Steel Path versions: enemies from level 100, {board.steelBonus}. MR 10. Ticks are kept apart from the normal ones.</p> : null}
              <OracleBoardTable ctx={ctx} tag={board.tag} steel={steel} />
              <p className="muted small bounty-credit">Board from browse.wf's bounty feed. Tap the bell on a bounty to get a notification whenever it comes up.</p>
            </>
          ) : current ? (
            <>
              <div className="panel-bar">
                <span className="muted"><WikiTerm name={current.syndicate} /> · rotates in</span> <Timer to={current.expiry} now={now} />
              </div>
              <table className="table flat">
                <thead>
                  <tr>
                    <th className="check-col"><span className="sr-only">Done</span></th>
                    <th>Bounty</th>
                    <th>Level</th>
                    <th>Standing</th>
                    <th className="right">Rewards</th>
                  </tr>
                </thead>
                <tbody>
                  {(current.jobs ?? []).map((job, i) => {
                    const key = `job:${current.syndicate}:${current.expiry}:${i}`
                    const done = checks.isDone(key)
                    const levels = job.enemyLevels?.length ? `${job.enemyLevels[0]}–${job.enemyLevels[job.enemyLevels.length - 1]}` : '—'
                    const standing = (job.standingStages ?? []).reduce((a, b) => a + b, 0)
                    const open = openJob === i
                    const favHit = (job.rewardPool ?? []).some((r) => isFavReward(r, settings))
                    const sp = isSteelTier(job)
                    return (
                      <Fragment key={`${job.type}-${i}`}>
                        <tr className={`${done ? 'done' : ''}${sp ? ' steel-row' : ''}`}>
                          <td className="check-col"><Check done={done} onToggle={() => checks.toggle(key, until(current.expiry, now + 3 * 3600e3))} label={`${job.type ?? 'Bounty'} done`} /></td>
                          <td>
                            {job.type ?? `Bounty ${i + 1}`}
                            {sp ? <span className="tag steel-tag" title="The Steel Path tier: needs MR 10 and the Steel Path unlocked">Steel Path</span> : null}
                            {job.isVault ? <span className="tag">Vault</span> : null}
                            {job.timeBound ? <span className="tag">{job.timeBound === 'day' ? 'Day only' : 'Night only'}</span> : null}
                            {job.minMR ? <span className="muted small"> · MR {job.minMR}</span> : null}
                            {favHit ? <FavStar /> : null}
                          </td>
                          <td className="nowrap">{levels}</td>
                          <td className="nowrap">{standing ? standing.toLocaleString('en-US') : '—'}</td>
                          <td className="right">
                            <button type="button" className="link" aria-expanded={open} onClick={() => setOpenJob(open ? null : i)}>
                              {open ? 'Hide' : `${job.rewardPool?.length ?? 0} rewards`}
                            </button>
                          </td>
                        </tr>
                        {open ? (
                          <tr className="reward-row">
                            <td />
                            <td colSpan={4}>
                              {job.rewardPool?.length ? (
                                <RewardChips labels={job.rewardPool} isFav={(l) => isFavReward(l, settings)} size={22} />
                              ) : (
                                <span className="muted">No reward list for this bounty.</span>
                              )}
                            </td>
                          </tr>
                        ) : null}
                      </Fragment>
                    )
                  })}
                </tbody>
              </table>
            </>
          ) : null}
        </div>
      )}
    </Section>
  )
}

// ---------------------------------------------------------------- Nightwave

const NW = nightwaveData as Record<string, { title: string; desc: string }>

/**
 * A Nightwave act's proper name and description. New acts reach the API as raw ids ("Season Weekly
 * Rifle Offense") with a placeholder description ("[PH] ..."), so they are looked up in the game's
 * own text (ExportNightwave via warframe-public-export-plus, MIT).
 */
export function nightwaveText(c: { title?: string; desc?: string }): { title: string; desc: string } {
  const key = (c.title ?? '').replace(/[^A-Za-z0-9]/g, '')
  const known = NW[key]
  const raw = /^Season(Daily|Weekly)/.test(key) || /\[PH\]/.test(c.desc ?? '')
  if (known && (raw || !c.title)) return known
  return { title: c.title ?? 'Act', desc: /\[PH\]/.test(c.desc ?? '') ? (known?.desc ?? '') : (c.desc ?? '') }
}

export function NightwaveSection(ctx: Ctx) {
  const { ws, now, checks } = ctx
  const nw = ws.nightwave
  const challenges = (nw?.activeChallenges ?? []).filter((c) => isLive(c, now))
  const groups = [
    { name: 'Daily', items: challenges.filter((c) => c.isDaily) },
    { name: 'Weekly', items: challenges.filter((c) => !c.isDaily && !c.isElite) },
    { name: 'Elite weekly', items: challenges.filter((c) => !c.isDaily && c.isElite) },
  ].filter((g) => g.items.length > 0)
  const doneRep = challenges.filter((c) => checks.isDone(`nw:${c.id}`)).reduce((a, c) => a + (c.reputation ?? 0), 0)
  const totalRep = challenges.reduce((a, c) => a + (c.reputation ?? 0), 0)

  return (
    <Section
      id="nightwave"
      title="Nightwave"
      icon="nightwave"
      note={nw ? <>Season {nw.season ?? '?'}{nw.expiry ? <> · ends <Timer to={nw.expiry} now={now} /></> : null}{totalRep ? <> · {doneRep.toLocaleString('en-US')} / {totalRep.toLocaleString('en-US')} rep done</> : null}</> : undefined}
    >
      {!nw || groups.length === 0 ? (
        <Empty>No Nightwave acts right now.</Empty>
      ) : (
        <div className="nightwave">
          {groups.map((g) => (
            <div key={g.name} className="nw-group">
              <h3>
                {g.name}
                {g.items.every((c) => checks.isDone(`nw:${c.id}`)) ? <span className="muted small nw-all-done"> · all done</span> : null}
              </h3>
              <ul className="acts">
                {g.items.filter((c) => !checks.isDone(`nw:${c.id}`)).map((c, i) => {
                  const key = `nw:${c.id}`
                  const done = checks.isDone(key)
                  return (
                    <li key={c.id ?? i} className={`act${c.isElite ? ' elite' : ''}${done ? ' done' : ''}`}>
                      <Check done={done} onToggle={() => checks.toggle(key, until(c.expiry, now + WEEK_MS))} label={`${nightwaveText(c).title} done`} />
                      <div className="act-main">
                        <div className="act-title">{nightwaveText(c).title}</div>
                        <div className="act-desc"><WikiText text={nightwaveText(c).desc} /></div>
                      </div>
                      <div className="act-side">
                        <div className="act-rep">{(c.reputation ?? 0).toLocaleString('en-US')}</div>
                        <Timer to={c.expiry} now={now} />
                      </div>
                    </li>
                  )
                })}
              </ul>
              {g.items.some((c) => checks.isDone(`nw:${c.id}`)) ? (
                <div className="nw-finished">
                  {g.items.filter((c) => checks.isDone(`nw:${c.id}`)).map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      className="nw-finished-chip"
                      onClick={() => checks.toggle(`nw:${c.id}`, until(c.expiry, now + WEEK_MS))}
                      title="Finished. Click to untick."
                      aria-label={`${nightwaveText(c).title} done, click to untick`}
                    >
                      <UiIcon name="check" size={12} /> {nightwaveText(c).title}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </Section>
  )
}

// ---------------------------------------------------------------- Activities (daily)

function SortieCard({ sortie, title, prefix, ctx, pinId }: { sortie: Sortie | undefined; title: string; prefix: string; ctx: Ctx; pinId: string }) {
  const { now, checks } = ctx
  if (!sortie || !isLive(sortie, now)) return null
  const steps = sortie.variants?.length
    ? sortie.variants.map((v) => ({ type: v.missionType, node: v.node, extra: v.modifier }))
    : (sortie.missions ?? []).map((m) => ({ type: m.type, node: m.node, extra: undefined as string | undefined }))
  const key = `${prefix}:${sortie.id ?? sortie.expiry}`
  // The Archon Hunt drops one shard in its archon's colour (Amar Crimson, Nira Amber, Boreal Azure).
  const boss = prefix === 'archon' ? sortie.boss || archonForWeek(now) : sortie.boss
  const shard = prefix === 'archon' ? archonShardColor(boss) : null
  return (
    <Card
      title={<WikiTerm name={title} />}
      sub={<WikiText text={[boss, sortie.faction].filter(Boolean).join(' · ')} />}
      timer={<Timer to={sortie.expiry} now={now} />}
      pin={pinOf(ctx, pinId, title)}
      tone={factionTone(sortie.faction)}
      icon={shard ? <ShardIcon color={shard} size={26} title={`${shard} Archon Shard`} /> : <FactionIcon tone={factionTone(sortie.faction)} size={22} />}
      check={{ done: checks.isDone(key), toggle: () => checks.toggle(key, until(sortie.expiry, now + WEEK_MS)) }}
    >
      <ol className="steps">
        {steps.map((s, i) => {
          const node = splitNode(s.node)
          return (
            <li key={i}>
              <MissionIcon type={s.type} size={16} />
              <div>
                <span className="step-type"><WikiTerm name={s.type} /></span>
                <span className="muted"> · <WikiNode name={node.name} />{node.place ? <> (<WikiTerm name={node.place} />)</> : null}</span>
                {s.extra ? <div className="step-extra">{s.extra}</div> : null}
              </div>
            </li>
          )
        })}
      </ol>
      {shard ? (
        <p className="archon-reward" title="The final mission drops one shard in this colour, with a small chance of a Tauforged one">
          <ShardIcon color={shard} size={18} /> <span className="muted">Reward</span> <strong><WikiName text={`${shard} Archon Shard`} /></strong>
        </p>
      ) : null}
    </Card>
  )
}

/** The arbi.guide ranking badge for an Arbitration node; nothing for unranked nodes. */
function ArbyTier({ node, showUnranked }: { node: string | undefined; showUnranked?: boolean }) {
  const tier = arbyTier(node)
  if (!tier) return showUnranked ? <span className="arby-tier arby-none" title="arbi.guide has not ranked this node">Unranked</span> : null
  return <span className={`arby-tier arby-${tier.toLowerCase()}`} title={`Ranked ${tier} tier by the Arbitration Goons (arbi.guide)`}>{tier}</span>
}

function ArbitrationCard(ctx: Ctx) {
  const { ws, now, settings } = ctx
  const arbitration = ws.arbitration && isLive(ws.arbitration, now) && ws.arbitration.node ? ws.arbitration : null
  if (!arbitration) {
    // Keep a pinned card visible while the hourly schedule loads.
    return settings.pinnedCards.includes('arbitration') ? (
      <Card title="Arbitration" sub="Waiting for the hourly schedule" icon={<MissionIcon type="Defense" size={22} />} pin={pinOf(ctx, 'arbitration', 'Arbitration')} />
    ) : null
  }
  return (
    <Card
      title={<><WikiTerm name="Arbitration" />{isFavArbyType(arbitration.type, settings) ? <FavStar /> : null}<ArbyTier node={arbitration.node} showUnranked /></>}
      sub={<><WikiTerm name={arbitration.type} /> · <WikiTerm name={arbitration.enemy} /></>}
      timer={<Timer to={arbitration.expiry} now={now} />}
      tone={factionTone(arbitration.enemy)}
      icon={<MissionIcon type={arbitration.type} size={22} />}
      pin={pinOf(ctx, 'arbitration', 'Arbitration')}
    >
      <p><WikiNode name={splitNode(arbitration.node).name} /><span className="muted">, <WikiTerm name={splitNode(arbitration.node).place} /></span></p>
      {ctx.arbNext.length ? (
        <div className="arb-next">
          <div className="muted small">Next</div>
          {ctx.arbNext.map((n) => (
            <div key={n.id} className="arb-next-row">
              <MissionIcon type={n.type} size={14} />
              <span><WikiTerm name={n.type} />{isFavArbyType(n.type, settings) ? <FavStar /> : null}</span>
              <span className="muted"><WikiNode name={splitNode(n.node).name} /><ArbyTier node={n.node} /></span>
              <Timer to={n.activation} now={now} />
            </div>
          ))}
        </div>
      ) : null}
    </Card>
  )
}

function SteelPathCard(ctx: Ctx) {
  const { ws, now, checks } = ctx
  const steel = ws.steelPath?.currentReward
  if (!steel) return null
  const steelKey = `chore:teshin:${nextWeeklyReset(now)}`
  return (
    <Card
      title="Steel Path honors"
      sub={<WikiText text="Teshin's weekly offer" />}
      timer={<Timer to={ws.steelPath?.expiry} now={now} />}
      icon={<UiIcon name="favorites" size={22} />}
      check={{ done: checks.isDone(steelKey), toggle: () => checks.toggle(steelKey, nextWeeklyReset(now)) }}
      pin={pinOf(ctx, 'steelpath', 'Steel Path honors')}
    >
      <div className="row"><RewardChip label={steel.name ?? 'Reward'} />{steel.cost ? <span className="muted">{steel.cost} Steel Essence</span> : null}</div>
    </Card>
  )
}

function CircuitCard(ctx: Ctx) {
  const { ws, now, checks } = ctx
  const circuit = ws.duviriCycle?.choices ?? []
  if (!circuit.length) return null
  const reset = nextWeeklyReset(now)
  return (
    <Card
      title={<WikiTerm name="The Circuit" />}
      sub="This week's rotation"
      timer={<Timer to={new Date(reset).toISOString()} now={now} label="resets in" />}
      icon={<CycleIcon state="spiral" size={22} />}
      pin={pinOf(ctx, 'circuit', 'The Circuit')}
    >
      {circuit.map((c, i) => {
        const hard = /hard|steel/i.test(c.category ?? '')
        const key = `circuit:${hard ? 'hard' : 'normal'}:${reset}`
        return (
          <div key={i} className="circuit">
            <Check done={checks.isDone(key)} onToggle={() => checks.toggle(key, reset)} label={`${hard ? 'Steel Path' : 'Normal'} Circuit done`} />
            <div className="circuit-cat">{hard ? 'Steel Path' : 'Normal'}</div>
            <div>{(c.choices ?? []).map((n, j) => <Fragment key={n}>{j ? ', ' : ''}<WikiLink name={hard ? `${n} Incarnon Genesis` : n}>{n}</WikiLink></Fragment>)}</div>
          </div>
        )
      })}
    </Card>
  )
}

/** Small cards that can be pinned to Favorites. `home` is the section they live in otherwise. */
const sortieDone = (ctx: Ctx, sortie: Sortie | undefined, prefix: string) => Boolean(sortie && ctx.checks.isDone(`${prefix}:${sortie.id ?? sortie.expiry}`))

/**
 * The small cards that can be pinned to Favorites. `done` says the card is ticked off for this
 * reset: a pinned card that is done leaves Favorites, and comes back by itself at the next reset,
 * because the tick expires then.
 */
export const MINI_CARDS: { id: string; label: string; home: 'activities' | 'weekly'; render: (ctx: Ctx) => ReactNode; done?: (ctx: Ctx) => boolean }[] = [
  { id: 'sortie', label: 'Sortie', home: 'activities', render: (ctx) => <SortieCard sortie={ctx.ws.sortie} title="Sortie" prefix="sortie" ctx={ctx} pinId="sortie" />, done: (ctx) => sortieDone(ctx, ctx.ws.sortie, 'sortie') },
  { id: 'arbitration', label: 'Arbitration', home: 'activities', render: (ctx) => <ArbitrationCard {...ctx} /> },
  { id: 'steelpath', label: 'Steel Path honors', home: 'activities', render: (ctx) => <SteelPathCard {...ctx} />, done: (ctx) => ctx.checks.isDone(`chore:teshin:${nextWeeklyReset(ctx.now)}`) },
  { id: 'archonhunt', label: 'Archon Hunt', home: 'weekly', render: (ctx) => <SortieCard sortie={ctx.ws.archonHunt} title="Archon Hunt" prefix="archon" ctx={ctx} pinId="archonhunt" />, done: (ctx) => sortieDone(ctx, ctx.ws.archonHunt, 'archon') },
  {
    id: 'circuit', label: 'The Circuit', home: 'weekly', render: (ctx) => <CircuitCard {...ctx} />,
    done: (ctx) => {
      const reset = nextWeeklyReset(ctx.now)
      const kinds = (ctx.ws.duviriCycle?.choices ?? []).map((c) => (/hard|steel/i.test(c.category ?? '') ? 'hard' : 'normal'))
      return kinds.length > 0 && kinds.every((k) => ctx.checks.isDone(`circuit:${k}:${reset}`))
    },
  },
]

function HomeCards({ ctx, home }: { ctx: Ctx; home: 'activities' | 'weekly' }) {
  const mine = MINI_CARDS.filter((m) => m.home === home)
  const here = mine.filter((m) => !ctx.settings.pinnedCards.includes(m.id))
  return (
    <>
      <div className="grid cards">{here.map((m) => <Fragment key={m.id}>{m.render(ctx)}</Fragment>)}</div>
      {here.length < mine.length ? (
        <p className="muted small pinned-note">
          <UiIcon name="favorites" size={12} /> {mine.filter((m) => !here.includes(m)).map((m) => m.label).join(', ')} {mine.length - here.length === 1 ? 'is' : 'are'} pinned to Favorites.
        </p>
      ) : null}
    </>
  )
}

export function ActivitiesSection(ctx: Ctx) {
  return (
    <Section id="activities" title="Activities" icon="activities">
      <HomeCards ctx={ctx} home="activities" />
    </Section>
  )
}

/** Baro Ki'Teer: a big card with his whole stock while he is here, one line while he is away. */
/** Baro's stock as a big picture grid, or when he arrives. Shared by the World card and Timed Vendors. */
export function BaroBody({ ctx }: { ctx: Ctx }) {
  const { ws, now } = ctx
  const baro = ws.voidTrader
  const here = baro && isLive(baro, now)
  const coming = baro && isUpcoming(baro, now)
  const items = here ? (baro.inventory ?? []) : []
  return here ? (
    <div className="baro-big">
      <div className="baro-where"><FactionIcon tone="orokin" size={18} /> <span>At <WikiText text={baro.location ?? 'a relay'} /> · {items.length} items</span></div>
      {items.length ? (
        <div className="baro-grid">
          {items.map((item, i) => {
            const url = wikiUrlFor(item.item ?? '')
            return (
            <button type="button" key={i} className="baro-tile" disabled={!url} onClick={() => url && openExternal(url)} title={url ? `Open ${item.item} on the Warframe wiki` : undefined}>
              <ItemImage name={item.item} size={52} fallback={<span className="baro-tile-blank" />} />
              <span className="baro-tile-name">{item.item}</span>
              <span className="baro-tile-price">
                {item.ducats ? <span className="ducats">{item.ducats} ducats</span> : null}
                {item.credits ? <span className="muted">{item.credits.toLocaleString('en-US')} cr</span> : null}
              </span>
            </button>
            )
          })}
        </div>
      ) : (
        <Empty>His stock isn't listed yet.</Empty>
      )}
    </div>
  ) : (
    <p className="muted baro-away">
      {coming ? <>Arrives at <WikiText text={baro?.location ?? 'a relay'} /> in <Timer to={baro?.activation} now={now} />. His stock shows here when he lands.</> : 'Not here right now.'}
    </p>
  )
}

export function BaroSection(ctx: Ctx) {
  const { ws, now } = ctx
  const baro = ws.voidTrader
  const here = baro && isLive(baro, now)
  const coming = baro && isUpcoming(baro, now)
  return (
    <Section
      id="baro"
      title={baro?.character ?? "Baro Ki'Teer"}
      icon="gift"
      note={here ? <Timer to={baro.expiry} now={now} label="leaves in" /> : coming ? <Timer to={baro.activation} now={now} label="arrives in" /> : undefined}
    >
      <BaroBody ctx={ctx} />
    </Section>
  )
}

// ---------------------------------------------------------------- Alerts

const ALERT_TAGS: Record<string, string> = { LotusGift: 'Gift of the Lotus' }

/** An alert's own name, such as "Gift of the Lotus": DE's description, its tag, or else the mission type. */
export function alertName(a: Alert): string {
  const desc = a.mission?.description?.trim()
  if (desc) return desc
  if (a.tag) return ALERT_TAGS[a.tag] ?? a.tag.replace(/(?<=[a-z])(?=[A-Z])/g, ' ')
  return a.mission?.type ? `${a.mission.type} alert` : 'Alert'
}

export function AlertsSection(ctx: Ctx) {
  const { ws, now, checks, settings } = ctx
  const alerts = (ws.alerts ?? []).filter((a) => isLive(a, now))
  return (
    <Section id="alerts" title="Alerts" icon="bell" note={alerts.length ? `${alerts.length} active` : undefined}>
      {alerts.length === 0 ? (
        <Empty>No alerts right now.</Empty>
      ) : (
        <div className="panel">
          <ul className="alert-list">
            {alerts.map((a, i) => {
              const m = a.mission ?? {}
              const node = splitNode(m.node)
              const key = `alert:${a.id ?? i}`
              const done = checks.isDone(key)
              const reward = rewardText(m.reward)
              const fav = isFavReward(reward, settings)
              return (
                <li key={a.id ?? i} className={`alert-row${done ? ' done' : ''}`}>
                  <Check done={done} onToggle={() => checks.toggle(key, until(a.expiry, now + WEEK_MS))} label={`${m.type ?? 'Alert'} done`} />
                  <div className="alert-main">
                    <div className="alert-name">{alertName(a)}{fav ? <FavStar /> : null}</div>
                    {done ? null : (
                      <>
                        <div className="alert-title">
                          <MissionIcon type={m.type} size={15} /> <WikiTerm name={m.type ?? 'Mission'} /> <span className="muted">·</span> <Faction name={m.faction} />
                        </div>
                        <div className="alert-sub">
                          {m.minEnemyLevel ? `Lv ${m.minEnemyLevel}–${m.maxEnemyLevel} · ` : ''}<NodeName node={node} />
                        </div>
                        {reward ? <RewardChips reward={m.reward} isFav={(l) => isFavReward(l, settings)} /> : null}
                      </>
                    )}
                  </div>
                  <Timer to={a.expiry} now={now} />
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </Section>
  )
}

// ---------------------------------------------------------------- Weekly

export function WeeklySection(ctx: Ctx) {
  return (
    <Section id="weekly" title="Weekly missions" icon="weekly">
      <HomeCards ctx={ctx} home="weekly" />
    </Section>
  )
}

// ---------------------------------------------------------------- Deep / Temporal Archimedea

export function ArchimedeaSection(ctx: Ctx) {
  const { ws, now, checks } = ctx
  const list = (ws.archimedeas ?? []).filter((a) => isLive(a, now))
  return (
    <Section id="archimedea" title="Archimedea" icon="archimedea">
      {list.length === 0 ? (
        <Empty>No Archimedea data right now.</Empty>
      ) : (
        <div className="grid cards wide">
          {list.map((a, i) => {
            const name = archimedeaName(a.type, a.typeKey)
            const chore = name.startsWith('Temporal') ? 'temporal' : 'archimedea'
            const key = `chore:${chore}:${nextWeeklyReset(now)}`
            return (
              <Card
                key={a.id ?? i}
                title={<WikiTerm name={name} />}
                timer={<Timer to={a.expiry} now={now} />}
                icon={<UiIcon name="archimedea" size={22} />}
                check={{ done: checks.isDone(key), toggle: () => checks.toggle(key, nextWeeklyReset(now)) }}
              >
                <ol className="steps">
                  {(a.missions ?? []).map((m, j) => {
                    const normal = m.difficulties?.find((d) => !/elite/i.test(d.type ?? '')) ?? m.difficulties?.[0]
                    const elite = m.difficulties?.find((d) => /elite/i.test(d.type ?? ''))
                    return (
                      <li key={j}>
                        <MissionIcon type={m.missionType} size={16} />
                        <div>
                          <span className="step-type"><WikiTerm name={m.missionType} /></span>
                          <span className="muted"> · <WikiTerm name={cleanFaction(m.faction)} /></span>
                          {normal?.deviation?.name ? <div className="step-extra">Deviation: {normal.deviation.name}</div> : null}
                          {normal?.risks?.length ? <div className="step-extra">Risks: {normal.risks.map((r) => r.name).join(', ')}</div> : null}
                          {elite?.risks?.length ? <div className="step-extra elite">Elite risks: {elite.risks.map((r) => r.name).join(', ')}</div> : null}
                        </div>
                      </li>
                    )
                  })}
                </ol>
                {a.personalModifiers?.length ? (
                  <p className="small"><span className="muted">Personal modifiers:</span> {a.personalModifiers.map((p) => p.name).join(', ')}</p>
                ) : null}
                <div className="elite-line">
                  <Check
                    done={checks.isDone(`elite:${chore === 'temporal' ? 'temporal' : 'deep'}:${nextWeeklyReset(now)}`)}
                    onToggle={() => checks.toggle(`elite:${chore === 'temporal' ? 'temporal' : 'deep'}:${nextWeeklyReset(now)}`, nextWeeklyReset(now))}
                    label={`Elite ${name} done`}
                  />
                  <span className="small">Elite run done</span>
                </div>
              </Card>
            )
          })}
        </div>
      )}
    </Section>
  )
}

// ---------------------------------------------------------------- Events

export function EventsSection(ctx: Ctx) {
  const { ws, now, checks, settings } = ctx
  const events = (ws.events ?? []).filter((e) => isLive(e, now))
  return (
    <Section id="events" title="Events" icon="events">
      {events.length === 0 ? (
        <Empty>No events running right now.</Empty>
      ) : (
        <div className="grid cards">
          {events.map((e, i) => {
            const max = e.maximumScore ?? 0
            const cur = e.currentScore ?? 0
            const rewards = (e.rewards ?? []).map(rewardText).filter(Boolean)
            const key = `event:${e.id ?? i}`
            const fav = rewards.some((r) => isFavReward(r, settings))
            return (
              <Card
                key={e.id ?? i}
                title={<><WikiText text={e.description ?? 'Event'} />{fav ? <FavStar /> : null}</>}
                sub={<WikiText text={[e.node, e.faction].filter(Boolean).join(' · ')} />}
                timer={<Timer to={e.expiry} now={now} />}
                tone={factionTone(e.faction)}
                icon={<UiIcon name="events" size={22} />}
                check={{ done: checks.isDone(key), toggle: () => checks.toggle(key, until(e.expiry, now + WEEK_MS)) }}
              >
                {e.tooltip ? <p className="muted small"><WikiText text={e.tooltip} /></p> : null}
                {max > 0 ? <Progress value={(cur / max) * 100} left={`${cur.toLocaleString('en-US')} / ${max.toLocaleString('en-US')}`} /> : null}
                {e.health !== undefined && e.health !== null && e.health !== '' ? <p className="small">Health {e.health}%</p> : null}
                {rewards.length ? <div className="reward-chips">{(e.rewards ?? []).map((r, j) => <RewardChips key={j} reward={r} isFav={(l) => isFavReward(l, settings)} />)}</div> : null}
              </Card>
            )
          })}
        </div>
      )}
    </Section>
  )
}

// ---------------------------------------------------------------- helpers

function capitalize(s: string | undefined): string {
  if (!s) return ''
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/** The API sometimes sends untranslated keys (CT_LAB, or "C T_ L A B"); name them properly. */
export function archimedeaName(type: string | undefined, typeKey?: string): string {
  const t = `${type ?? ''} ${typeKey ?? ''}`.toLowerCase().replace(/\s+/g, '')
  if (t.includes('deep') || t.includes('ct_lab') || t.includes('lab')) return 'Deep Archimedea'
  if (t.includes('temporal') || t.includes('ct_hex') || t.includes('hex')) return 'Temporal Archimedea'
  return 'Archimedea'
}

/** Faction names the API leaves as internal codenames. */
export function cleanFaction(faction: string | undefined): string {
  const f = (faction ?? '').trim()
  if (/man in the wall/i.test(f)) return 'The Murmur'
  if (/^(FC_)?MITW$/i.test(f)) return 'The Murmur'
  return f.replace(/^FC_/, '').replace(/_/g, ' ')
}
