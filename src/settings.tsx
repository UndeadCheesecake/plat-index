import { useEffect, useRef, useState } from 'react'
import { FISSURE_TIERS } from './format'
import { MissionIcon, RelicIcon, UiIcon } from './icons'
import { ALARM_LEADS, CYCLE_ALARMS, alarmLeads } from './cycleAlarms'
import { ARBY_TYPES } from './favorites'
import { playChime, testNotification } from './notify'
import { CHORES } from './sections'
import { BACKGROUNDS } from './backgrounds'
import { DEFAULT_LAYOUT, DEFAULT_SETTINGS, DEFAULT_TABS, toggleIn, type Settings } from './store'
import type { WorldState } from './types'
import { SystemSettings } from './systemSettings'
import { UpdateSettings } from './updateDialog'
import { Chip } from './ui'

const isWindows = /Windows/.test(navigator.userAgent)

const MISSION_TYPES = [
  'Survival', 'Defense', 'Mobile Defense', 'Exterminate', 'Capture', 'Rescue', 'Interception', 'Spy',
  'Sabotage', 'Disruption', 'Excavation', 'Hijack', 'Assassination', 'Defection', 'Alchemy',
  'Void Cascade', 'Void Flood', 'Void Armageddon', 'Mirror Defense', 'Skirmish', 'Volatile', 'Orphix',
]

const FACTIONS = ['Grineer', 'Corpus', 'Infested', 'Orokin', 'Corrupted', 'Murmur', 'Scaldra', 'Techrot']

const KINDS = [
  { id: 'normal', label: 'Normal' },
  { id: 'hard', label: 'Steel Path' },
  { id: 'storm', label: 'Void Storms' },
]

export function SettingsPanel(props: {
  open: boolean
  onClose: () => void
  settings: Settings
  update: (fn: (prev: Settings) => Settings) => void
  ws: WorldState | undefined
  /** Untick every check mark and clear shard counters and Acrithis picks. */
  untickAll: () => void
  /** Show Cephalon Glenn's notes for this version again. */
  openWhatsNew: () => void
}) {
  const { settings, update } = props
  const [rewardDraft, setRewardDraft] = useState('')
  const [testResult, setTestResult] = useState<string | null>(null)
  const [confirmUntick, setConfirmUntick] = useState(false)
  const closeRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!props.open) return
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') props.onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [props.open, props])

  if (!props.open) return null

  // Offer any mission type the live data has that the fixed list lacks.
  const seenTypes = new Set<string>()
  for (const f of props.ws?.fissures ?? []) if (f.missionType) seenTypes.add(f.missionType)
  const types = [...MISSION_TYPES, ...[...seenTypes].filter((t) => !MISSION_TYPES.some((m) => m.toLowerCase() === t.toLowerCase())).sort()]

  const addReward = () => {
    const word = rewardDraft.trim()
    if (word && !settings.favRewards.some((w) => w.toLowerCase() === word.toLowerCase())) {
      update((s) => ({ ...s, favRewards: [...s.favRewards, word] }))
    }
    setRewardDraft('')
  }

  return (
    <div className="drawer-backdrop" onClick={props.onClose}>
      <aside className="drawer" role="dialog" aria-modal="true" aria-labelledby="settings-title" onClick={(e) => e.stopPropagation()}>
        <header className="drawer-head">
          <h2 id="settings-title"><UiIcon name="settings" /> Settings</h2>
          <button ref={closeRef} type="button" className="icon-btn" onClick={props.onClose} aria-label="Close settings">
            <UiIcon name="close" />
          </button>
        </header>

        <div className="drawer-body">
          <section className="set-group">
            <h3>Favorite void fissure missions</h3>
            <p className="muted small">Relic missions of these types are starred and listed under Favorites.</p>
            <div className="chips">
              {types.map((t) => (
                <Chip key={t} active={settings.favMissionTypes.includes(t)} onClick={() => update((s) => ({ ...s, favMissionTypes: toggleIn(s.favMissionTypes, t) }))}>
                  <MissionIcon type={t} size={14} /> {t}
                </Chip>
              ))}
            </div>
          </section>

          <section className="set-group">
            <h3>Favorite Arbitration missions</h3>
            <p className="muted small">Arbitrations of these types are starred and listed under Favorites, kept apart from the fissure picks.</p>
            <div className="chips">
              {ARBY_TYPES.map((t) => (
                <Chip key={t} active={settings.favArbyTypes.includes(t)} onClick={() => update((s) => ({ ...s, favArbyTypes: toggleIn(s.favArbyTypes, t) }))}>
                  <MissionIcon type={t} size={14} /> {t}
                </Chip>
              ))}
            </div>
          </section>

          <section className="set-group">
            <h3>Favorite relic tiers</h3>
            <p className="muted small">Leave empty to accept any tier.</p>
            <div className="chips">
              {FISSURE_TIERS.map((t) => (
                <Chip key={t} active={settings.favTiers.includes(t)} onClick={() => update((s) => ({ ...s, favTiers: toggleIn(s.favTiers, t) }))}>
                  <RelicIcon tier={t} size={16} /> {t}
                </Chip>
              ))}
            </div>
          </section>

          <section className="set-group">
            <h3>Fissure kinds</h3>
            <div className="chips">
              {KINDS.map((k) => (
                <Chip key={k.id} active={settings.favFissureKinds.includes(k.id)} onClick={() => update((s) => ({ ...s, favFissureKinds: toggleIn(s.favFissureKinds, k.id) }))}>
                  {k.label}
                </Chip>
              ))}
            </div>
          </section>

          <section className="set-group">
            <h3>Enemy factions</h3>
            <p className="muted small">Leave empty to accept any faction.</p>
            <div className="chips">
              {FACTIONS.map((f) => (
                <Chip key={f} active={settings.favFactions.includes(f)} onClick={() => update((s) => ({ ...s, favFactions: toggleIn(s.favFactions, f) }))}>
                  {f}
                </Chip>
              ))}
            </div>
          </section>

          <section className="set-group">
            <h3>Reward words</h3>
            <p className="muted small">Invasions, alerts and events whose rewards contain one of these words count as favorites.</p>
            <div className="chips">
              {settings.favRewards.map((w) => (
                <span key={w} className="chip active removable">
                  {w}
                  <button type="button" aria-label={`Remove ${w}`} onClick={() => update((s) => ({ ...s, favRewards: s.favRewards.filter((x) => x !== w) }))}>
                    <UiIcon name="close" size={12} />
                  </button>
                </span>
              ))}
            </div>
            <form
              className="add-word"
              onSubmit={(e) => {
                e.preventDefault()
                addReward()
              }}
            >
              <input value={rewardDraft} onChange={(e) => setRewardDraft(e.target.value)} placeholder="e.g. Wraith, Riven, Kuva" aria-label="Reward word" />
              <button type="submit" className="refresh" disabled={!rewardDraft.trim()}>Add</button>
            </form>
          </section>

          <section className="set-group">
            <h3>Notifications</h3>
            <label className="toggle">
              <input type="checkbox" checked={settings.notify} onChange={(e) => update((s) => ({ ...s, notify: e.target.checked }))} />
              <span>Notify me when a favorite appears</span>
            </label>
            <div className="row">
              <button
                type="button"
                className="refresh"
                onClick={async () => {
                  const err = await testNotification()
                  setTestResult(
                    err === null
                      ? `Sent. If nothing showed up, check that notifications are on for Plat Index${isWindows ? ' in Windows Settings, System, Notifications, and that Do not disturb is off' : ' in your system settings'}.`
                      : err === 'permission'
                        ? 'Notifications are blocked. Allow them for Plat Index in your system settings.'
                        : `The system refused the notification: ${err}`,
                  )
                }}
              >
                <UiIcon name="bell" size={14} /> Send a test
              </button>
              {testResult ? <span className="muted small">{testResult}</span> : null}
            </div>
            <label className="toggle">
              <input type="checkbox" checked={settings.alarmSound} onChange={(e) => { update((s) => ({ ...s, alarmSound: e.target.checked })); if (e.target.checked) playChime() }} />
              <span>Play a sound with every notification</span>
            </label>
            <p className="muted small">Windows hides notifications while a game runs full screen, so the sound is the surest way to hear an alarm in game.</p>
          </section>

          <section className="set-group">
            <h3>Cycle alarms</h3>
            <p className="muted small">Get a desktop notification when a cycle changes, for example when Earth turns night.</p>
            {[...new Set(CYCLE_ALARMS.map((a) => a.place))].map((place) => (
              <div key={place} className="alarm-row">
                <span className="alarm-place">{place}</span>
                <div className="chips">
                  {CYCLE_ALARMS.filter((a) => a.place === place).map((a) => (
                    <Chip key={a.id} active={settings.cycleAlarms.includes(a.id)} onClick={() => update((s) => ({ ...s, cycleAlarms: toggleIn(s.cycleAlarms, a.id) }))}>
                      {a.label}
                    </Chip>
                  ))}
                </div>
              </div>
            ))}
            <div className="alarm-row">
              <span className="alarm-place">Warn me<span className="muted small"> (any number)</span></span>
              <div className="chips">
                {ALARM_LEADS.map((m) => (
                  <Chip
                    key={m}
                    active={alarmLeads(settings).includes(m)}
                    onClick={() =>
                      update((s) => {
                        const next = toggleIn(alarmLeads(s).map(String), String(m)).map(Number).sort((a, b) => a - b)
                        // Keep at least one warning time on.
                        return next.length ? { ...s, cycleAlarmLeads: next } : s
                      })
                    }
                  >
                    {m === 0 ? 'When it changes' : `${m} min before`}
                  </Chip>
                ))}
              </div>
            </div>
          </section>

          <section className="set-group">
            <h3>Tracker chores</h3>
            <p className="muted small">Repeating tasks to show on the daily and weekly checklist.</p>
            <ul className="chore-list">
              {CHORES.map((c) => (
                <li key={c.id}>
                  <label className="toggle">
                    <input type="checkbox" checked={settings.chores.includes(c.id)} onChange={() => update((s) => ({ ...s, chores: toggleIn(s.chores, c.id) }))} />
                    <span>{c.label}</span>
                    <span className="muted small">{c.period}{c.hint ? ` · ${c.hint}` : ''}</span>
                  </label>
                </li>
              ))}
            </ul>
          </section>

          <section className="set-group">
            <h3>Look</h3>
            <p className="muted small">Background</p>
            <div className="bg-picker">
              {BACKGROUNDS.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  className={`bg-swatch${settings.background === b.id ? ' active' : ''}`}
                  style={{ backgroundImage: b.url ? `url(${b.url})` : undefined }}
                  aria-pressed={settings.background === b.id}
                  onClick={() => update((s) => ({ ...s, background: b.id }))}
                >
                  <span>{b.label}</span>
                </button>
              ))}
            </div>
            <div className="row" style={{ marginTop: 12 }}>
              <button type="button" className="refresh" onClick={() => update((s) => ({ ...s, layout: DEFAULT_LAYOUT, tabs: DEFAULT_TABS, collapsed: [] }))}>
                Reset cards and tabs
              </button>
              <span className="muted small">Drag cards by the dots left of their title. Drag a tab onto the World page to make it a card, or a card up to the tab bar.</span>
            </div>
          </section>

          <UpdateSettings />

          <SystemSettings open={props.open} />

          <section className="set-group">
            <h3>Progress</h3>
            <div className="row">
              {confirmUntick ? (
                <>
                  <button type="button" className="refresh danger" onClick={() => { props.untickAll(); setConfirmUntick(false) }}>
                    Yes, untick everything
                  </button>
                  <button type="button" className="link" onClick={() => setConfirmUntick(false)}>Cancel</button>
                </>
              ) : (
                <button type="button" className="refresh" onClick={() => setConfirmUntick(true)}>Untick everything</button>
              )}
              <span className="muted small">Clears every check mark, shard counter, Acrithis pick and bought mark.</span>
            </div>
          </section>

          <section className="set-group">
            <h3>What's new</h3>
            <div className="row">
              <button type="button" className="refresh" onClick={props.openWhatsNew}>What's new in v{__APP_VERSION__}</button>
              <span className="muted small">Cephalon Glenn's notes for this version. He insists.</span>
            </div>
          </section>

          <section className="set-group">
            <button type="button" className="link" onClick={() => update(() => DEFAULT_SETTINGS)}>Reset all settings to defaults</button>
          </section>
        </div>
      </aside>
    </div>
  )
}
