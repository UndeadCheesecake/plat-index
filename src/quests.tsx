import { Fragment, useEffect, useState } from 'react'
import { ItemImage } from './images'
import { UiIcon } from './icons'
import { openExternal } from './links'
import { ARCS, QUESTS, TIMELINE, nextUp, wikiUrl, type Quest } from './questData'
import type { Ctx } from './sections'
import { Check, Chip, Section } from './ui'
import { WikiLink, WikiName, WikiText } from './wiki'

/** Quest ticks never expire. */
const FOREVER = Date.UTC(2100, 0, 1)
const qkey = (id: string) => `quest:${id}`

const byId = new Map(QUESTS.map((q) => [q.id, q]))
const arcOf = new Map(ARCS.flatMap((a) => a.quests.map((id) => [id, a] as const)))
/** Every quest in the official guide's order: the four story arcs, then side and Warframe quests. */
const ARC_ORDER = ARCS.flatMap((a) => a.quests)
/** Every quest in story order. */
const TIMELINE_ORDER = TIMELINE.flatMap((e) => ('quest' in e ? [e.quest] : []))

type View = 'arcs' | 'timeline' | 'list'
const VIEWS: { id: View; label: string; hint: string }[] = [
  { id: 'arcs', label: 'Story arcs', hint: 'The order from Warframe’s own quest guide.' },
  { id: 'timeline', label: 'Chronological', hint: 'The story in the order it happened, with boss fights and Nightwave series where they fit.' },
  { id: 'list', label: 'Quick list', hint: 'One line per quest: what it needs and what it gives. No story.' },
]

function usePref<T extends string | boolean>(key: string, initial: T): [T, (v: T) => void] {
  const [value, setValue] = useState<T>(() => {
    const raw = localStorage.getItem(key)
    if (raw === null) return initial
    return (typeof initial === 'boolean' ? raw === 'true' : raw) as T
  })
  useEffect(() => localStorage.setItem(key, String(value)), [key, value])
  return [value, setValue]
}

function QuestArt(props: { quest: Quest; className?: string }) {
  const q = props.quest
  const cls = props.className ?? 'quest-img'
  return (
    <ItemImage
      key={q.id}
      name={q.name}
      wikiFile={q.wikiImage}
      preferWiki
      className={cls}
      fallback={<div className={`${cls} placeholder`}><UiIcon name="quests" size={34} /></div>}
    />
  )
}

function QuestName({ q }: { q: Quest }) {
  return <WikiLink name={q.name} page={q.wiki ?? q.name} />
}

/** The quests before it, each linked to its page, then how it unlocks. */
function NeedsList({ q }: { q: Quest }) {
  const before = q.requires.map((id) => byId.get(id)).filter((r): r is Quest => Boolean(r))
  return (
    <>
      {before.map((r, i) => <Fragment key={r.id}>{i ? ' · ' : ''}<QuestName q={r} /></Fragment>)}
      {q.unlock ? <>{before.length ? ' · ' : ''}<WikiText text={q.unlock} /></> : null}
    </>
  )
}

const needsAny = (q: Quest) => q.requires.length > 0 || Boolean(q.unlock)

function Needs({ q }: { q: Quest }) {
  if (!needsAny(q)) return null
  return <p className="quest-meta"><span className="muted">Needs:</span> <NeedsList q={q} /></p>
}

function Rewards({ q }: { q: Quest }) {
  if (!q.rewards?.length) return null
  return (
    <div className="quest-rewards">
      <span className="muted small">Rewards</span>
      <div className="quest-reward-list">{q.rewards.map((r) => <span key={r} className="quest-reward"><WikiName text={r} /></span>)}</div>
    </div>
  )
}

function LoreLink({ q }: { q: Quest }) {
  return (
    <button type="button" className="link more-lore" onClick={() => openExternal(wikiUrl(q))}>
      More lore on the wiki →
    </button>
  )
}

function QuestCard(props: { quest: Quest; index?: number; done: boolean; ready: boolean; spoilers: boolean; note?: string; onToggle: () => void }) {
  const q = props.quest
  if (props.done) {
    // Done quests fold to one line to save space.
    return (
      <article className="quest done folded">
        <div className="quest-folded">
          {props.index !== undefined ? <span className="quest-num inline">{props.index}</span> : null}
          <h3><QuestName q={q} /></h3>
          <Check done onToggle={props.onToggle} label={`${q.name} done`} />
        </div>
      </article>
    )
  }
  return (
    <article className={`quest${props.ready ? ' ready' : ''}`}>
      <div className="quest-art">
        <QuestArt quest={q} />
        {props.index !== undefined ? <span className="quest-num">{props.index}</span> : null}
        <span className="quest-check"><Check done={props.done} onToggle={props.onToggle} label={`${q.name} done`} /></span>
      </div>
      <div className="quest-body">
        <h3><QuestName q={q} /></h3>
        <div className="quest-tags">
          {q.standalone ? <span className="tag standalone">Standalone</span> : null}
          {props.ready && !props.done ? <span className="tag ready-tag">Up next</span> : null}
          {q.unlocks ? <span className="tag unlocks-tag"><WikiName text={q.unlocks} /></span> : null}
        </div>
        {props.spoilers ? <p className="quest-summary">{q.summary}</p> : <p className="quest-summary muted">Story hidden. Turn on Spoilers to read it.</p>}
        {props.note ? <p className="quest-meta quest-note">{props.note}</p> : null}
        {props.spoilers ? <Rewards q={q} /> : null}
        {q.parts?.length ? <p className="quest-meta"><span className="muted">Chapters:</span> {q.parts.join(' → ')}</p> : null}
        <Needs q={q} />
        <LoreLink q={q} />
      </div>
    </article>
  )
}

function CurrentQuest(props: { quest: Quest; spoilers: boolean; onDone: () => void; viewLabel: string }) {
  const q = props.quest
  const arc = arcOf.get(q.id)
  return (
    <article className="quest-hero">
      <div className="quest-hero-art">
        <QuestArt quest={q} className="quest-hero-img" />
      </div>
      <div className="quest-hero-body">
        <div className="quest-next-label">Your current quest · {props.viewLabel}{arc && props.viewLabel === 'Story arcs' ? ` · ${arc.title}` : ''}</div>
        <h2><QuestName q={q} /></h2>
        <div className="quest-tags">
          {q.standalone ? <span className="tag standalone">Standalone</span> : null}
          {q.unlocks ? <span className="tag unlocks-tag">Gives: <WikiName text={q.unlocks} /></span> : null}
        </div>
        {/* The quest you are about to play never hides its story. */}
        <p className="quest-hero-summary">{q.summary}</p>
        {q.parts?.length ? <p className="quest-meta"><span className="muted">Chapters:</span> {q.parts.join(' → ')}</p> : null}
        <Needs q={q} />
        {props.spoilers ? <Rewards q={q} /> : null}
        <div className="quest-hero-actions">
          <button type="button" className="btn primary" onClick={props.onDone}>
            <UiIcon name="check" size={15} /> Mark done
          </button>
          <LoreLink q={q} />
        </div>
      </div>
    </article>
  )
}

export function QuestsSection(ctx: Ctx) {
  const { checks } = ctx
  const [view, setView] = usePref<View>('worldscope.questView', 'arcs')
  // Spoilers are off until you turn them on.
  const [spoilers, setSpoilers] = usePref<boolean>('worldscope.questSpoilersOn', false)
  const [hideDone, setHideDone] = usePref<boolean>('worldscope.questHideDone', false)
  const done = (id: string) => checks.isDone(qkey(id))
  const toggle = (id: string) => checks.toggle(qkey(id), FOREVER)
  const open = nextUp(done)
  const doneCount = QUESTS.filter((q) => done(q.id)).length
  // The first quest not done yet, in the order of the view you are looking at.
  const order = view === 'timeline' ? TIMELINE_ORDER : ARC_ORDER
  const currentId = order.find((id) => !done(id))
  const current = currentId ? byId.get(currentId) : undefined
  const card = (q: Quest, index?: number, note?: string) => (
    <QuestCard key={q.id} quest={q} index={index} note={note} done={done(q.id)} ready={open.includes(q)} spoilers={spoilers} onToggle={() => toggle(q.id)} />
  )
  const listRows = ARCS.flatMap((arc) => arc.quests.map((id) => ({ arc, q: byId.get(id)! }))).map((row, i) => ({ ...row, n: i + 1 }))
  let timelineNumber = 0

  return (
    <Section id="quests" title="Quests" icon="quests" note={`${doneCount} of ${QUESTS.length} done`}>
      {current ? (
        <CurrentQuest quest={current} spoilers={spoilers} onDone={() => toggle(current.id)} viewLabel={view === 'timeline' ? 'Chronological' : 'Story arcs'} />
      ) : (
        <div className="quest-hero quest-hero-done"><div className="quest-hero-body"><h2>Every quest done.</h2><p className="muted">Nice work, Tenno.</p></div></div>
      )}
      <div className="filters">
        {VIEWS.map((v) => (
          <Chip key={v.id} active={view === v.id} onClick={() => setView(v.id)}>{v.label}</Chip>
        ))}
        <span className="filters-sep" />
        <Chip active={spoilers} onClick={() => setSpoilers(!spoilers)}>Spoilers</Chip>
        <Chip active={hideDone} onClick={() => setHideDone(!hideDone)}>Hide done</Chip>
      </div>
      <p className="muted small view-hint">{VIEWS.find((v) => v.id === view)?.hint}</p>

      {view === 'arcs'
        ? ARCS.map((arc) => {
            const list = arc.quests.map((id) => byId.get(id)!)
            const shown = list.filter((q) => !hideDone || !done(q.id))
            const arcDone = list.filter((q) => done(q.id)).length
            return (
              <div key={arc.id} className="quest-line">
                <div className="quest-line-head">
                  <h3>{arc.title}</h3>
                  <span className="muted small">{arc.note}</span>
                  <span className="quest-line-count">{arcDone}/{list.length}</span>
                </div>
                {shown.length === 0 ? (
                  <p className="muted">All done here.</p>
                ) : (
                  <div className="quest-grid">{shown.map((q) => card(q, arc.id.startsWith('arc') ? list.indexOf(q) + 1 : undefined))}</div>
                )}
              </div>
            )
          })
        : null}

      {view === 'timeline' ? (
        <div className="quest-grid timeline">
          {TIMELINE.map((e, i) => {
            if ('beat' in e) {
              return (
                <div key={`beat-${i}`} className="story-beat">
                  <span className="story-beat-dot" aria-hidden />
                  <strong><WikiText text={e.beat} /></strong>
                  <span className="muted small">{e.note}</span>
                </div>
              )
            }
            const q = byId.get(e.quest)!
            timelineNumber += 1
            if (hideDone && done(q.id)) return null
            return card(q, timelineNumber, e.note)
          })}
        </div>
      ) : null}

      {view === 'list' ? (
        <div className="table quest-table">
          <table>
            <thead>
              <tr>
                <th aria-label="Done" />
                <th>#</th>
                <th>Quest</th>
                <th>Group</th>
                <th>Needs</th>
                <th>Gives</th>
              </tr>
            </thead>
            <tbody>
              {listRows
                .filter(({ q }) => !hideDone || !done(q.id))
                .map(({ arc, q, n }) => {
                  const core = arc.id.startsWith('arc')
                  return (
                    <tr key={q.id} className={`${done(q.id) ? 'done' : ''}${q === current ? ' current' : ''}`}>
                      <td><Check done={done(q.id)} onToggle={() => toggle(q.id)} label={`${q.name} done`} /></td>
                      <td className="muted">{n}</td>
                      <td>
                        <QuestName q={q} />
                        {open.includes(q) && !done(q.id) ? <span className="tag ready-tag">Up next</span> : null}
                      </td>
                      <td><span className={`tier tier-${core ? 'core' : 'branch'}`}>{core ? arc.title.split(' · ')[0] : arc.title}</span></td>
                      <td className="small">{needsAny(q) ? <NeedsList q={q} /> : '—'}</td>
                      <td className="small">{q.unlocks ? <WikiName text={q.unlocks} /> : '—'}</td>
                    </tr>
                  )
                })}
            </tbody>
          </table>
        </div>
      ) : null}
    </Section>
  )
}
