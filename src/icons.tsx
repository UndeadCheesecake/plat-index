import type { ReactNode } from 'react'
import { ItemImage } from './images'

// Plat Index's own line icons (24×24, drawn with currentColor). Simple, original shapes:
// they hint at a mission, faction or cycle without copying the game's artwork.

function Svg(props: { children: ReactNode; size?: number; className?: string; title?: string }) {
  const size = props.size ?? 18
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`icon ${props.className ?? ''}`}
      role={props.title ? 'img' : undefined}
      aria-hidden={props.title ? undefined : true}
      aria-label={props.title}
    >
      {props.title ? <title>{props.title}</title> : null}
      {props.children}
    </svg>
  )
}

const MISSION_PATHS: Record<string, ReactNode> = {
  survival: <><path d="M7 3h10M7 21h10" /><path d="M8 3c0 5 8 5 8 9s-8 4-8 9" /><path d="M16 3c0 5-8 5-8 9s8 4 8 9" /></>,
  defense: <path d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z" />,
  mobile: <><path d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z" /><path d="M9 12h6M13 10l2 2-2 2" /></>,
  exterminate: <><circle cx="12" cy="12" r="7" /><path d="M12 2v5M12 17v5M2 12h5M17 12h5" /></>,
  capture: <><circle cx="12" cy="9" r="4" /><path d="M5 21c1-4 4-6 7-6s6 2 7 6" /><path d="M16 5l3-2" /></>,
  rescue: <><circle cx="12" cy="7" r="3" /><path d="M7 21v-5a5 5 0 0 1 10 0v5" /><path d="M4 12h3M17 12h3" /></>,
  interception: <><path d="M5 21V4" /><path d="M5 4h11l-2 4 2 4H5" /></>,
  spy: <><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>,
  sabotage: <><circle cx="11" cy="14" r="6" /><path d="M15 9l3-3M18 3v3h3" /></>,
  disruption: <path d="M13 2L5 14h6l-1 8 8-12h-6z" />,
  excavation: <><path d="M12 3v10" /><path d="M8 9l4 4 4-4" /><path d="M4 21h16M7 17h10" /></>,
  assassination: <><path d="M12 3c-4 0-7 3-7 7 0 3 2 4 2 6h10c0-2 2-3 2-6 0-4-3-7-7-7z" /><circle cx="9.5" cy="10" r="1.2" /><circle cx="14.5" cy="10" r="1.2" /><path d="M9 20h6M10 16v4M14 16v4" /></>,
  hijack: <><rect x="3" y="8" width="13" height="8" rx="1" /><path d="M16 11h3l2 3v2h-5" /><circle cx="7" cy="18" r="1.5" /><circle cx="17" cy="18" r="1.5" /></>,
  skirmish: <><path d="M4 18l6-6M10 12l2 2M14 6l6-2-2 6-8 8-2-2z" /></>,
  cascade: <><path d="M4 6h16M6 12h12M8 18h8" /></>,
  flood: <><path d="M12 3c3 4 5 6.5 5 9a5 5 0 0 1-10 0c0-2.5 2-5 5-9z" /></>,
  alchemy: <><path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3" /><path d="M7 15h10" /></>,
  infested: <><circle cx="12" cy="12" r="4" /><path d="M12 2v4M12 18v4M2 12h4M18 12h4M5 5l3 3M16 16l3 3M19 5l-3 3M8 16l-3 3" /></>,
  generic: <><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="2" /></>,
}

export function missionIconKey(type: string | undefined): string {
  const t = (type ?? '').toLowerCase()
  if (t.includes('mobile defense')) return 'mobile'
  if (t.includes('defense') || t.includes('defection')) return 'defense'
  if (t.includes('survival') || t.includes('netracell')) return 'survival'
  if (t.includes('exterminat') || t.includes('purif')) return 'exterminate'
  if (t.includes('capture')) return 'capture'
  if (t.includes('rescue')) return 'rescue'
  if (t.includes('intercept') || t.includes('mirror')) return 'interception'
  if (t.includes('spy')) return 'spy'
  if (t.includes('sabotage')) return 'sabotage'
  if (t.includes('disruption')) return 'disruption'
  if (t.includes('excavation')) return 'excavation'
  if (t.includes('assassin') || t.includes('archon')) return 'assassination'
  if (t.includes('hijack')) return 'hijack'
  if (t.includes('skirmish') || t.includes('volatile') || t.includes('orphix')) return 'skirmish'
  if (t.includes('cascade')) return 'cascade'
  if (t.includes('flood')) return 'flood'
  if (t.includes('alchemy')) return 'alchemy'
  if (t.includes('infest')) return 'infested'
  return 'generic'
}

export function MissionIcon(props: { type: string | undefined; size?: number }) {
  return <Svg size={props.size} title={props.type}>{MISSION_PATHS[missionIconKey(props.type)]}</Svg>
}

const FACTION_PATHS: Record<string, ReactNode> = {
  grineer: <><path d="M5 9l7-6 7 6v6l-7 6-7-6z" /><path d="M9 11h6M10 15h4" /></>,
  corpus: <><circle cx="12" cy="12" r="8" /><path d="M12 4v16M4 12h16" /><circle cx="12" cy="12" r="3" /></>,
  infested: <><path d="M12 4c4 0 7 3 7 7 0 5-4 9-7 9s-7-4-7-9c0-4 3-7 7-7z" /><circle cx="10" cy="11" r="1.5" /><circle cx="14.5" cy="13" r="1" /><circle cx="11.5" cy="16" r="1" /></>,
  orokin: <><path d="M12 2l5 10-5 10-5-10z" /><path d="M7 12h10" /></>,
  murmur: <><path d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12z" /><path d="M12 8v8" /></>,
  scaldra: <><path d="M12 3l8 5v8l-8 5-8-5V8z" /><path d="M12 8v8M8 10l8 4M16 10l-8 4" /></>,
  neutral: <circle cx="12" cy="12" r="7" />,
}

export function FactionIcon(props: { tone: string; size?: number; title?: string }) {
  return <Svg size={props.size} title={props.title}>{FACTION_PATHS[props.tone] ?? FACTION_PATHS.neutral}</Svg>
}

const CYCLE_PATHS: Record<string, ReactNode> = {
  day: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M19 5l-1.5 1.5M6.5 17.5L5 19" /></>,
  night: <path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z" />,
  warm: <path d="M12 3c3 3 5 6 5 10a5 5 0 0 1-10 0c0-2 1-4 2-5 0 2 1 3 2 3 0-3 0-5 1-8z" />,
  cold: <path d="M12 2v20M4 7l16 10M20 7L4 17M9 3l3 3 3-3M9 21l3-3 3 3" />,
  fass: <><circle cx="12" cy="12" r="8" /><path d="M12 4v16" /><path d="M12 8a4 4 0 0 1 0 8" /></>,
  vome: <><circle cx="12" cy="12" r="8" /><path d="M12 4v16" /><path d="M12 8a4 4 0 0 0 0 8" /></>,
  corpus: FACTION_PATHS.corpus,
  grineer: FACTION_PATHS.grineer,
  spiral: <path d="M12 12a2 2 0 1 1 2-2 4 4 0 1 1-4-4 6 6 0 1 1-6 6 8 8 0 0 1 8-8" />,
}

export function CycleIcon(props: { state: string | undefined; size?: number }) {
  const s = (props.state ?? '').toLowerCase()
  return <Svg size={props.size}>{CYCLE_PATHS[s] ?? CYCLE_PATHS.spiral}</Svg>
}

/** A relic-shaped hexagon in the tier's colour, with the tier's first letter. */
export function RelicIcon(props: { tier: string | undefined; size?: number }) {
  const size = props.size ?? 22
  const letter = (props.tier ?? '?').charAt(0)
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} className={`icon relic tier-${(props.tier ?? '').toLowerCase()}`} aria-hidden>
      <path d="M12 2l8.5 5v10L12 22l-8.5-5V7z" fill="currentColor" fillOpacity={0.18} stroke="currentColor" strokeWidth={1.6} />
      <text x="12" y="16" textAnchor="middle" fontSize="10" fontWeight="700" fill="currentColor">{letter}</text>
    </svg>
  )
}

const SECTION_PATHS: Record<string, ReactNode> = {
  tracker: <><path d="M9 6h11M9 12h11M9 18h11" /><path d="M3.5 6l1.5 1.5L7.5 5M3.5 12l1.5 1.5 2.5-2.5M3.5 18l1.5 1.5 2.5-2.5" /></>,
  favorites: <path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z" />,
  cycles: CYCLE_PATHS.day,
  events: <><path d="M4 21V4h12l-2 4 2 4H4" /></>,
  activities: MISSION_PATHS.exterminate,
  weekly: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></>,
  fissures: <path d="M12 2l8.5 5v10L12 22l-8.5-5V7z" />,
  invasions: <path d="M4 20L20 4M14 4h6v6M10 20H4v-6" />,
  bounties: <><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M8 8h8M8 12h8M8 16h5" /></>,
  nightwave: <><path d="M3 12h3l2-5 4 10 3-7 2 2h4" /></>,
  archimedea: <><path d="M3 20h18M5 20V9l7-5 7 5v11" /><path d="M9 20v-6h6v6" /></>,
  settings: <><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" /><circle cx="12" cy="12" r="3" /></>,
  bell: <><path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z" /><path d="M10 21h4" /></>,
  check: <path d="M5 12.5l4.5 4.5L19 7" />,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /><path d="M8 14h2M14 14h2M8 17h2" /></>,
  shards: <><path d="M12 2l6 7-6 13-6-13z" /><path d="M6 9h12" /></>,
  overview: <><rect x="3" y="3" width="8" height="8" rx="1.5" /><rect x="13" y="3" width="8" height="5" rx="1.5" /><rect x="13" y="10" width="8" height="11" rx="1.5" /><rect x="3" y="13" width="8" height="8" rx="1.5" /></>,
  gift: <><rect x="3" y="8" width="18" height="5" rx="1" /><path d="M5 13v8h14v-8M12 8v13" /><path d="M12 8c-2-4-6-4-6-1 0 1 1 1 6 1zM12 8c2-4 6-4 6-1 0 1-1 1-6 1z" /></>,
  cake: <><path d="M4 21h16M5 21v-7h14v7" /><path d="M5 17c2 1 3-1 5 0s3 1 5 0 3-1 4 0" /><path d="M12 14v-3M12 8a1 1 0 0 0 0-2" /></>,
  bolt: <path d="M13 2L5 14h6l-1 8 8-12h-6z" />,
  minus: <path d="M6 12h12" />,
  quests: <><path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z" /><path d="M5 17a3 3 0 0 1 3-3h11" /><path d="M9 8h6" /></>,
  plus: <path d="M12 6v12M6 12h12" />,
  plat: <><ellipse cx="12" cy="7" rx="7" ry="3" /><path d="M5 7v5c0 1.7 3.1 3 7 3s7-1.3 7-3V7" /><path d="M5 12v5c0 1.7 3.1 3 7 3s7-1.3 7-3v-5" /></>,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  target: <><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="4" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" /></>,
}

export function UiIcon(props: { name: string; size?: number; className?: string }) {
  return <Svg size={props.size} className={props.className}>{SECTION_PATHS[props.name] ?? MISSION_PATHS.generic}</Svg>
}

/** A ring that fills as `fraction` goes from 0 to 1, with something in the middle. */
/** `eased` animates changes; leave it off for rings that the clock moves every second. */
export function Ring(props: { fraction: number; size?: number; eased?: boolean; children?: ReactNode }) {
  const size = props.size ?? 52
  const r = 22
  const c = 2 * Math.PI * r
  const f = Math.max(0, Math.min(1, props.fraction))
  return (
    <div className={`ring${props.eased ? ' eased' : ''}`} style={{ width: size, height: size }}>
      <svg viewBox="0 0 52 52" width={size} height={size} aria-hidden>
        <circle cx="26" cy="26" r={r} className="ring-track" />
        <circle cx="26" cy="26" r={r} className="ring-fill" strokeDasharray={c} strokeDashoffset={c * (1 - f)} transform="rotate(-90 26 26)" />
      </svg>
      <div className="ring-center">{props.children}</div>
    </div>
  )
}

const SHARD_HEX: Record<string, string> = {
  Crimson: '#e0525a',
  Amber: '#f2b84b',
  Azure: '#4ab3f0',
  Topaz: '#f08a3a',
  Violet: '#a46cf0',
  Emerald: '#4fcf86',
}

/** The shard's real picture, with a drawn crystal as the fallback. */
export function ShardIcon(props: { color: string | null | undefined; tauforged?: boolean; size?: number; title?: string }) {
  if (!props.color) return <ShardSvg {...props} />
  return <ItemImage name={`${props.tauforged ? 'Tauforged ' : ''}${props.color} Archon Shard`} size={props.size ?? 18} fallback={<ShardSvg {...props} />} noGlyph />
}

/** A cut-crystal shard in the shard's colour; Tauforged gets a gold outline. */
function ShardSvg(props: { color: string | null | undefined; tauforged?: boolean; size?: number; title?: string }) {
  const size = props.size ?? 18
  const fill = (props.color && SHARD_HEX[props.color]) || '#8b95a7'
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} className="icon shard" role={props.title ? 'img' : undefined} aria-hidden={props.title ? undefined : true} aria-label={props.title}>
      {props.title ? <title>{props.title}</title> : null}
      <path d="M12 2l6 7-6 13-6-13z" fill={fill} fillOpacity={0.85} stroke={props.tauforged ? '#d6b260' : fill} strokeWidth={props.tauforged ? 2 : 1.2} strokeLinejoin="round" />
      <path d="M6 9h12M12 2v20M9 9l3 13 3-13" fill="none" stroke="rgba(255,255,255,0.45)" strokeWidth={0.9} />
    </svg>
  )
}
