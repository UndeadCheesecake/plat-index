import { useState, type ReactNode } from 'react'
import {
  archonForWeek,
  archonShardColor,
  bird3ShardColor,
  birthdayName,
  calendarBase,
  calendarDate,
  calendarKind,
  calendarMonth,
  currentCalendar,
  shardColor,
  type CalendarKind,
} from './calendarData'
import { isLive, nextWeeklyReset } from './format'
import { ShardIcon, UiIcon } from './icons'
import { ItemImage } from './images'
import type { Ctx } from './sections'
import type { CalendarDayEvent, CalendarSeason } from './types'
import { Check, Chip, Empty, Section, Timer } from './ui'
import { WikiTerm, WikiText } from './wiki'

const TWO_WEEKS = 14 * 86400e3

function seasonUntil(c: CalendarSeason, now: number): number {
  const t = c.expiry ? Date.parse(c.expiry) : NaN
  return Number.isNaN(t) ? now + TWO_WEEKS : t
}

// ---------------------------------------------------------------- 1999 Calendar

interface CalendarItem {
  dayIndex: number
  date: string | undefined
  kind: CalendarKind
  events: CalendarDayEvent[]
}

/** One entry per day and kind: a prize day's two rewards, an override day's three upgrades. */
function calendarItems(c: CalendarSeason): CalendarItem[] {
  const out: CalendarItem[] = []
  ;(c.days ?? []).forEach((day, dayIndex) => {
    const byKind = new Map<CalendarKind, CalendarDayEvent[]>()
    for (const e of day.events ?? []) {
      const k = calendarKind(e)
      byKind.set(k, [...(byKind.get(k) ?? []), e])
    }
    for (const [kind, events] of byKind) out.push({ dayIndex, date: day.date, kind, events })
  })
  return out
}

export interface CalendarProgress {
  todoDone: number
  todoTotal: number
  picksDone: number
  picksTotal: number
  shardsOnOffer: number
}

export function calendarProgress(ctx: Ctx, c: CalendarSeason): CalendarProgress {
  const base = calendarBase(c)
  const items = calendarItems(c)
  const todos = items.filter((i) => i.kind === 'todo')
  const picks = items.filter((i) => i.kind === 'prize' || i.kind === 'override')
  return {
    todoDone: todos.filter((i) => ctx.checks.isDone(`cal:${base}:${i.dayIndex}:todo`)).length,
    todoTotal: todos.length,
    picksDone: picks.filter((i) => ctx.values.get(`calpick:${base}:${i.dayIndex}:${i.kind}`) !== undefined).length,
    picksTotal: picks.length,
    shardsOnOffer: items.filter((i) => i.kind === 'prize').flatMap((i) => i.events).filter((e) => shardColor(e.reward, e.uniqueName)).length,
  }
}

const KIND_LABEL: Record<CalendarKind, string> = {
  todo: 'To Do',
  prize: 'Big Prize',
  override: 'Override',
  birthday: 'Birthday',
  other: 'Other',
}

const KIND_ICON: Record<CalendarKind, string> = {
  todo: 'tracker',
  prize: 'gift',
  override: 'bolt',
  birthday: 'cake',
  other: 'calendar',
}

function Option(props: { chosen: boolean; dimmed: boolean; onPick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      className={`cal-option${props.chosen ? ' chosen' : ''}${props.dimmed ? ' dimmed' : ''}`}
      aria-pressed={props.chosen}
      onClick={props.onPick}
    >
      <span className="cal-radio" aria-hidden>{props.chosen ? <UiIcon name="check" size={12} /> : null}</span>
      <span className="cal-option-body">{props.children}</span>
    </button>
  )
}

export function CalendarSection(ctx: Ctx) {
  const { ws, now, checks, values } = ctx
  const [filter, setFilter] = useState<CalendarKind | 'all'>('all')
  const [hideDone, setHideDone] = useState(false)
  const c = currentCalendar(ws, now)

  if (!c || !(c.days ?? []).length) {
    return (
      <Section id="calendar" title="1999 Calendar" icon="calendar">
        <Empty>No 1999 Calendar season in the world state right now.</Empty>
      </Section>
    )
  }

  const base = calendarBase(c)
  const until = seasonUntil(c, now)
  const items = calendarItems(c)
  const progress = calendarProgress(ctx, c)
  const isItemDone = (i: CalendarItem) =>
    i.kind === 'todo' || i.kind === 'birthday'
      ? checks.isDone(`cal:${base}:${i.dayIndex}:${i.kind}`)
      : values.get(`calpick:${base}:${i.dayIndex}:${i.kind}`) !== undefined
  const shown = items.filter((i) => (filter === 'all' || i.kind === filter) && (!hideDone || !isItemDone(i)))

  // Group by in-game month, keeping calendar order.
  const months: { name: string; items: CalendarItem[] }[] = []
  for (const item of shown) {
    const name = calendarMonth(item.date)
    const last = months[months.length - 1]
    if (last && last.name === name) last.items.push(item)
    else months.push({ name, items: [item] })
  }

  const count = (k: CalendarKind) => items.filter((i) => i.kind === k).length

  return (
    <Section
      id="calendar"
      title="1999 Calendar"
      icon="calendar"
      note={<>{c.season ?? 'Season'}{c.yearIteration !== undefined ? ` · year ${c.yearIteration + 1}` : ''} · ends <Timer to={c.expiry} now={now} /></>}
    >
      <div className="cal-summary">
        <div className="cal-stat"><span className="cal-stat-num">{progress.todoDone}/{progress.todoTotal}</span><span className="muted small">To Dos done</span></div>
        <div className="cal-stat"><span className="cal-stat-num">{progress.picksDone}/{progress.picksTotal}</span><span className="muted small">Prizes and overrides chosen</span></div>
        <div className="cal-stat"><span className="cal-stat-num"><ShardIcon color="Emerald" size={18} /> {progress.shardsOnOffer}</span><span className="muted small">Archon Shards on offer</span></div>
      </div>
      <div className="filters">
        <Chip active={filter === 'all'} onClick={() => setFilter('all')} count={items.length}>All</Chip>
        {(['todo', 'prize', 'override', 'birthday'] as const).map((k) => (
          <Chip key={k} active={filter === k} onClick={() => setFilter(k)} count={count(k)}>
            <UiIcon name={KIND_ICON[k]} size={13} /> {KIND_LABEL[k]}
          </Chip>
        ))}
        <span className="filters-sep" />
        <Chip active={hideDone} onClick={() => setHideDone(!hideDone)}>Hide done</Chip>
      </div>

      {months.length === 0 ? <Empty>Everything here is done.</Empty> : null}
      {months.map((m) => (
        <div key={m.name} className="cal-month">
          <h3 className="cal-month-name">{m.name}</h3>
          <ol className="cal-days">
            {m.items.map((item) => {
              const keyBase = `${base}:${item.dayIndex}:${item.kind}`
              const done = isItemDone(item)
              const picked = values.get(`calpick:${keyBase}`)
              return (
                <li key={keyBase} className={`cal-day kind-${item.kind}${done ? ' done' : ''}`}>
                  <div className="cal-date">
                    <span className="cal-date-text">{calendarDate(item.date)}</span>
                    <span className="cal-kind"><UiIcon name={KIND_ICON[item.kind]} size={14} /> {KIND_LABEL[item.kind]}</span>
                  </div>
                  <div className="cal-content">
                    {item.kind === 'todo'
                      ? item.events.map((e, i) => (
                          <div key={i} className="cal-todo">
                            <Check done={checks.isDone(`cal:${keyBase}`)} onToggle={() => checks.toggle(`cal:${keyBase}`, until)} label={`${e.challenge?.title ?? 'To Do'} done`} />
                            <div>
                              <div className="cal-title">{e.challenge?.title ?? 'Challenge'}</div>
                              {e.challenge?.description ? <div className="muted small"><WikiText text={e.challenge.description} /></div> : null}
                            </div>
                          </div>
                        ))
                      : null}
                    {item.kind === 'prize' || item.kind === 'override' ? (
                      <div className={`cal-options n${item.events.length}`}>
                        {item.events.map((e, i) => {
                          const shard = item.kind === 'prize' ? shardColor(e.reward, e.uniqueName) : null
                          return (
                            <Option
                              key={i}
                              chosen={picked === i}
                              dimmed={picked !== undefined && picked !== i}
                              onPick={() => values.set(`calpick:${keyBase}`, picked === i ? undefined : i, until)}
                            >
                              {item.kind === 'prize' ? (
                                <span className={`cal-reward${shard ? ' shard-reward' : ''}`}>
                                  {shard ? <ShardIcon color={shard.color} tauforged={shard.tauforged} size={28} /> : <ItemImage name={e.reward} size={28} fallback={<UiIcon name="gift" size={14} />} />}
                                  {e.reward ?? 'Reward'}
                                </span>
                              ) : (
                                <>
                                  <span className="cal-title">{e.upgrade?.title ?? 'Override'}</span>
                                  {e.upgrade?.description && !repeatsTitle(e.upgrade.title, e.upgrade.description) ? <span className="muted small">{e.upgrade.description}</span> : null}
                                </>
                              )}
                            </Option>
                          )
                        })}
                      </div>
                    ) : null}
                    {item.kind === 'birthday'
                      ? item.events.map((e, i) => (
                          <div key={i} className="cal-todo">
                            <Check done={checks.isDone(`cal:${keyBase}`)} onToggle={() => checks.toggle(`cal:${keyBase}`, until)} label={`Visited ${birthdayName(e)}`} />
                            <div className="cal-title"><WikiTerm name={birthdayName(e)} />'s birthday</div>
                          </div>
                        ))
                      : null}
                  </div>
                </li>
              )
            })}
          </ol>
        </div>
      ))}
    </Section>
  )
}

// ---------------------------------------------------------------- Archon Shards

interface ShardSource {
  id: string
  name: string
  where: string
  /** Shards you are sure to get from it this week. */
  guaranteed: number
  /** The most it can give in a week; undefined when it is repeatable without a cap. */
  max?: number
  odds: string
  /** Keys of the checks that mean "done this week"; several for Netracells' five runs. */
  checkKeys: string[]
  checkLabels?: string[]
  colorHint?: ReactNode
  /** One shard a week at most: the tick is the count, so there is no counter. */
  single?: boolean
  /** The colour, when the game decides it in advance. */
  color?: string | null
  until: number
  available: boolean
}

export function ShardsSection(ctx: Ctx) {
  const { ws, now, checks, values } = ctx
  const weekly = nextWeeklyReset(now)
  const archon = ws.archonHunt && isLive(ws.archonHunt, now) ? ws.archonHunt : null
  const archonBoss = archon?.boss || archonForWeek(now)
  const archonColor = archonShardColor(archonBoss)
  const bird3 = bird3ShardColor(now)
  const calendar = currentCalendar(ws, now)
  const calendarShards = calendar
    ? calendarItems(calendar)
        .filter((i) => i.kind === 'prize')
        .flatMap((i) =>
          i.events
            .map((e, idx) => ({ e, idx, shard: shardColor(e.reward, e.uniqueName), item: i }))
            .filter((x) => x.shard),
        )
    : []

  const sources: ShardSource[] = [
    {
      id: 'archon',
      max: 1,
      name: 'Archon Hunt',
      where: archonBoss ? `${archonBoss}, three missions ending in an assassination` : 'Three missions ending in an assassination',
      guaranteed: 1,
      odds: '1 guaranteed · 20% Tauforged',
      single: true,
      checkKeys: [`archon:${archon?.id ?? archon?.expiry ?? weekly}`],
      colorHint: archonColor ? <><ShardIcon color={archonColor} size={22} /> {archonColor}</> : null,
      color: archonColor,
      until: archon?.expiry ? Date.parse(archon.expiry) : weekly,
      available: true,
    },
    {
      id: 'bird3',
      max: 1,
      name: 'Bird 3',
      where: 'Sanctum Anatomica · 30,000 Cavia standing · Cavia rank 5',
      guaranteed: 1,
      odds: '1 guaranteed · Azure, Amber, Crimson in turn each week',
      single: true,
      colorHint: <><ShardIcon color={bird3} size={22} /> {bird3} this week</>,
      color: bird3,
      checkKeys: [`chore:bird3:${weekly}`],
      until: weekly,
      available: true,
    },
    {
      id: 'netracells',
      max: 5,
      name: 'Netracells',
      where: 'Sanctum Anatomica · 5 runs a week (Search Pulses)',
      guaranteed: 0,
      odds: 'About 50% per run · Tauforged possible',
      checkKeys: [0, 1, 2, 3, 4].map((i) => `netracell:${weekly}:${i}`),
      checkLabels: ['Run 1', 'Run 2', 'Run 3', 'Run 4', 'Run 5'],
      until: weekly,
      available: true,
    },
    {
      id: 'deep',
      max: 2,
      name: 'Deep Archimedea',
      where: 'Sanctum Anatomica · normal and Elite',
      guaranteed: 0,
      odds: 'Chance in the reward pools · Elite can give Tauforged',
      checkKeys: [`chore:archimedea:${weekly}`, `elite:deep:${weekly}`],
      checkLabels: ['Normal', 'Elite'],
      until: weekly,
      available: true,
    },
    {
      id: 'temporal',
      max: 2,
      name: 'Temporal Archimedea',
      where: 'Höllvania · normal and Elite',
      guaranteed: 0,
      odds: 'Any colour, including Topaz, Violet and Emerald · Tauforged possible',
      checkKeys: [`chore:temporal:${weekly}`, `elite:temporal:${weekly}`],
      checkLabels: ['Normal', 'Elite'],
      until: weekly,
      available: true,
    },
    {
      id: 'descendia',
      // Not counted in "possible": Infernum 21 gives one reward from a pool (Catalyst, Reactor,
      // Omni Forma, Eidolon Lens or a Crimson, Amber or Azure shard), and the world state does not
      // say which one this week's run holds, so a shard is a chance, not a given.
      name: 'The Descendia (Steel Path)',
      where: 'Höllvania · Infernum 21 · check the reward in game',
      guaranteed: 0,
      odds: 'Only some weeks: Infernum 21 rewards one item from a pool, and a Crimson, Amber or Azure shard is just one option',
      single: true,
      checkKeys: [`chore:descendia:${weekly}`],
      until: weekly,
      available: true,
    },
    {
      id: 'icebind',
      name: 'The Icebind',
      where: 'Six-player Cryobell mode · repeatable',
      guaranteed: 0,
      odds: 'Chance from the Crested Frozen Chest',
      checkKeys: [],
      until: weekly,
      available: true,
    },
  ]

  const counterKey = (id: string) => `shards:${id}:${weekly}`
  const got = (id: string) => values.get(counterKey(id)) ?? 0
  const calendarPicked = calendar
    ? calendarShards.filter((x) => ctx.values.get(`calpick:${calendarBase(calendar)}:${x.item.dayIndex}:prize`) === x.idx).length
    : 0
  // Everything on this tab with a ceiling: one per run or reward that can drop a shard this week, plus
  // the shard prizes on this Calendar season. The Icebind is repeatable, so it has no ceiling.
  const weeklyMax = sources.reduce((a, s) => a + (s.max ?? 0), 0)
  const total = sources.reduce((a, s) => a + got(s.id), 0) + calendarPicked
  const possible = weeklyMax + calendarShards.length
  const guaranteedLeft =
    sources.filter((s) => s.guaranteed > 0 && !s.checkKeys.every((k) => checks.isDone(k))).reduce((a, s) => a + s.guaranteed, 0)

  return (
    <Section id="shards" title="Archon Shards" icon="shards" note={<>Weekly reset in <Timer to={new Date(weekly).toISOString()} now={now} /></>}>
      <div className="cal-summary">
        <div className="cal-stat" title={`Gotten / possible. Weekly: Archon Hunt 1, Bird 3 1, Netracells 5, Deep Archimedea 2, Temporal Archimedea 2 (${weeklyMax}). Calendar season prizes: ${calendarShards.length}. The Descendia only sometimes has a shard as its Infernum 21 reward, and The Icebind is repeatable, so neither is counted.`}>
          <span className="cal-stat-num"><ShardIcon color="Crimson" size={18} /> {total}/{possible}</span>
          <span className="muted small">Shards gotten/possible (this week and this Calendar season)</span>
        </div>
        <div className="cal-stat"><span className="cal-stat-num">{guaranteedLeft}</span><span className="muted small">Guaranteed shards still to get</span></div>
        <div className="cal-stat"><span className="cal-stat-num">{calendarPicked}/{calendarShards.length}</span><span className="muted small">Calendar season (picked/offered)</span></div>
      </div>
      <div className="shard-list">
        {sources.map((s) => {
          const allDone = s.checkKeys.length > 0 && s.checkKeys.every((k) => checks.isDone(k))
          return (
            <div key={s.id} className={`shard-row${allDone ? ' done' : ''}`}>
              <span className="shard-pic">
                {s.color ? <ShardIcon color={s.color} size={40} /> : <ItemImage name="Archon Shard" size={40} fallback={<ShardIcon color={null} size={40} />} noGlyph />}
              </span>
              <div className="shard-main">
                <div className="shard-name">
                  <span><WikiText text={s.name} /></span>
                  {s.guaranteed ? <span className="tag">Guaranteed</span> : null}
                  {s.colorHint ? <span className="shard-color">{s.colorHint}</span> : null}
                </div>
                <div className="muted small"><WikiText text={s.where} /></div>
                <div className="muted small">{s.odds}</div>
              </div>
              <div className="shard-checks">
                {s.checkKeys.map((k, i) => (
                  <label key={k} className="shard-check">
                    <Check
                      done={checks.isDone(k)}
                      onToggle={() => {
                        if (s.single) {
                          // One shard a week from these: ticking adds it, unticking takes it away.
                          values.set(counterKey(s.id), checks.isDone(k) ? undefined : 1, weekly)
                        } else if (s.guaranteed && !checks.isDone(k) && got(s.id) === 0) {
                          // Ticking off a guaranteed source counts its shard, unless you already did.
                          values.set(counterKey(s.id), s.guaranteed, weekly)
                        }
                        checks.toggle(k, s.until)
                      }}
                      label={`${s.name}${s.checkLabels ? ` ${s.checkLabels[i]}` : ''} done`} />
                    {s.checkLabels ? <span className="small muted">{s.checkLabels[i]}</span> : null}
                  </label>
                ))}
              </div>
              {s.single ? (
                <div className="stepper single" title="One a week: tick it when you have it">
                  <span className="stepper-num">{got(s.id)}<span className="muted small">/1</span></span>
                </div>
              ) : (
              <div className="stepper" aria-label={`Shards from ${s.name}`}>
                <button type="button" className="icon-btn" aria-label="One fewer" disabled={got(s.id) === 0} onClick={() => values.set(counterKey(s.id), Math.max(0, got(s.id) - 1) || undefined, weekly)}>
                  <UiIcon name="minus" size={14} />
                </button>
                <span className="stepper-num" title="Shards you got from this source this week">{got(s.id)}</span>
                <button type="button" className="icon-btn" aria-label="One more" onClick={() => values.set(counterKey(s.id), got(s.id) + 1, weekly)}>
                  <UiIcon name="plus" size={14} />
                </button>
              </div>
              )}
            </div>
          )
        })}
        <div className="shard-row">
          <span className="shard-pic"><UiIcon name="calendar" size={30} /></span>
          <div className="shard-main">
            <div className="shard-name">1999 Calendar prizes</div>
            {calendarShards.length === 0 ? (
              <div className="muted small">No shard prizes this season.</div>
            ) : (
              <div className="shard-prizes">
                {calendarShards.map((x, i) => {
                  const picked = calendar ? ctx.values.get(`calpick:${calendarBase(calendar)}:${x.item.dayIndex}:prize`) === x.idx : false
                  return (
                    <span key={i} className={`shard-prize${picked ? ' picked' : ''}`}>
                      <ShardIcon color={x.shard!.color} tauforged={x.shard!.tauforged} size={22} />
                      {x.e.reward} <span className="muted">· {calendarDate(x.item.date)}</span>
                      {picked ? <UiIcon name="check" size={12} /> : null}
                    </span>
                  )
                })}
              </div>
            )}
            <div className="muted small">Choose them as the Big Prize on the 1999 Calendar tab to count them here.</div>
          </div>
          <div />
          <div className="stepper"><span className="stepper-num">{calendarPicked}</span></div>
        </div>
      </div>
    </Section>
  )
}

/** True when a description only says the title again ("+25% Ability Strength" under "Increase Ability Strength +25%"). */
export function repeatsTitle(title: string | undefined, description: string): boolean {
  const words = (t: string) => t.toLowerCase().match(/[a-z0-9]+/g) ?? []
  const inTitle = new Set(words(title ?? ''))
  const desc = words(description)
  return desc.length > 0 && desc.every((w) => inTitle.has(w))
}
