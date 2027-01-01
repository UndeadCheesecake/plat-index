import { NORMAL_ROTATION, STEEL_ROTATION, circuitWeek, upcomingWeeks } from './circuitData'
import { nextWeeklyReset } from './format'
import { ItemImage, wikiUrlFor } from './images'
import { CycleIcon } from './icons'
import { openExternal } from './links'
import type { Ctx } from './sections'
import { Check, Section, Timer } from './ui'
import { WikiLink } from './wiki'

const iso = (t: number) => new Date(t).toISOString()
const day = (t: number) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })

function Pick({ name, wiki }: { name: string; wiki: string }) {
  return (
    <button type="button" className="circuit-pick" onClick={() => openExternal(wikiUrlFor(wiki)!)} title={`Open ${wiki} on the Warframe wiki`}>
      <ItemImage name={wiki} size={56} fallback={<span className="circuit-pick-blank" />} />
      <span>{name}</span>
    </button>
  )
}

function CircuitList(props: { ctx: Ctx; hard: boolean }) {
  const { now, checks } = props.ctx
  const week = circuitWeek(now)
  const rotation = props.hard ? STEEL_ROTATION : NORMAL_ROTATION
  const weeks = upcomingWeeks(rotation, props.hard ? week.steel : week.normal, week.weekStart)
  const reset = nextWeeklyReset(now)
  const key = `circuit:${props.hard ? 'hard' : 'normal'}:${reset}`
  const wikiName = (n: string) => (props.hard ? `${n} Incarnon Genesis` : n)
  const [current, ...later] = weeks
  return (
    <div className="circuit-col">
      <div className="circuit-col-head">
        <h3>{props.hard ? 'Steel Path' : 'Normal'}</h3>
        <span className="muted small">{props.hard ? 'Incarnon Genesis adapters' : 'Warframe parts'}</span>
      </div>
      <article className={`circuit-now${checks.isDone(key) ? ' done' : ''}`}>
        <div className="circuit-now-head">
          <span className="circuit-now-label">This week</span>
          <Timer to={iso(reset)} now={now} label="changes in" />
          <Check done={checks.isDone(key)} onToggle={() => checks.toggle(key, reset)} label={`${props.hard ? 'Steel Path' : 'Normal'} Circuit done`} />
        </div>
        <div className="circuit-picks">
          {current.items.map((n) => <Pick key={n} name={n} wiki={wikiName(n)} />)}
        </div>
      </article>
      <ol className="circuit-later">
        {later.map((w) => (
          <li key={w.start}>
            <div className="circuit-when">
              <span>{day(w.start)}</span>
              <Timer to={iso(w.start)} now={now} label="in" />
            </div>
            <div className="circuit-later-items">
              {w.items.map((n) => (
                <span key={n} className="circuit-chip">
                  <ItemImage name={wikiName(n)} size={20} />
                  <WikiLink name={wikiName(n)}>{n}</WikiLink>
                </span>
              ))}
            </div>
          </li>
        ))}
      </ol>
    </div>
  )
}

export function CircuitSection(ctx: Ctx) {
  return (
    <Section id="circuit" title="The Circuit" icon="weekly" note="Rewards change every Monday at 00:00 UTC. Click a reward for its wiki page.">
      <div className="circuit-cols">
        <CircuitList ctx={ctx} hard={false} />
        <CircuitList ctx={ctx} hard />
      </div>
      <p className="muted small circuit-credit">
        <CycleIcon state="spiral" size={12} /> Rotation from the Warframe wiki, week by week from browse.wf.
      </p>
    </Section>
  )
}
