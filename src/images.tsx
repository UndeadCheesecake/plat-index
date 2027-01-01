import { useReducer, type ReactNode } from 'react'
import gameIcons from './data/gameIcons.json'
import imageMap from './data/itemImages.json'
import { fixItemName } from './itemNames'
import { openExternal } from './links'
import { wikiHref, wikiPageOf } from './wiki'
import type { Reward } from './types'

// Item pictures: the game's own icons as browse.wf serves them (paths from warframe-public-export-plus,
// MIT), then WFCD's image server, then the Warframe wiki. The pictures themselves belong to Digital
// Extremes; the app shows a notice saying so.

const IMAGES = imageMap as Record<string, string>
const ICONS = gameIcons as { prefix: string; names: Record<string, string>; unique: Record<string, { name: string; icon: string }> }
const BROWSE = 'https://browse.wf'
const DE_CONTENT = 'https://content.warframe.com/PublicExport'
const CDN = 'https://cdn.warframestat.us/img/'
// The wiki serves originals straight from /images/, which its robots.txt allows. (Special:FilePath,
// a redirect per picture, is closed to bots by the same robots.txt, so the app never asks it.)
const WIKI_FILE = 'https://wiki.warframe.com/images/'

/**
 * Addresses for a game icon, the way browse.wf finds them: DE's own content server when the export
 * lists the picture's content hash ("path!hash"), then browse.wf's copy.
 */
function iconUrls(packed: string): string[] {
  const [rel, hash] = packed.split('!')
  const path = rel.startsWith('/') ? rel : ICONS.prefix + rel
  return hash ? [`${DE_CONTENT}${path}!${hash}`, BROWSE + path] : [BROWSE + path]
}

/** The game icon addresses for an item name, trying the bare item when a blueprint or part has none of its own. */
export function gameIconFor(name: string | undefined): string[] {
  if (!name) return []
  const key = splitCount(name).name.toLowerCase().replace(/\s+/g, ' ').trim()
  if (ICONS.names[key]) return iconUrls(ICONS.names[key])
  const words = key.replace(/ blueprint$/, '').split(' ')
  for (let n = words.length; n >= 1; n--) {
    const hit = ICONS.names[words.slice(0, n).join(' ')]
    if (hit) return iconUrls(hit)
  }
  return []
}

/**
 * An item the game names by store path (Varzia's stock): its proper name and icon.
 * "/Lotus/StoreItems/Powersuits/Wraith/SevagothPrime" is "/Lotus/Powersuits/Wraith/SevagothPrime" in the export.
 */
export function storeItem(uniqueName: string | undefined): { name: string; images: string[] } | null {
  if (!uniqueName) return null
  const hit = ICONS.unique[uniqueName] ?? ICONS.unique[uniqueName.replace('/Lotus/StoreItems/', '/Lotus/')]
  return hit ? { name: hit.name, images: iconUrls(hit.icon) } : null
}

// ---- remembering which addresses work, so a picture never re-tries a dead source on every visit

const failed = new Set<string>()

function markFailed(url: string) {
  failed.add(url)
}

/** Every address to try for a picture, best first. */
/**
 * A stand-in item whose picture fits better than the item's own: a Prime pack shows its (first)
 * Prime Warframe, a relic pack a relic, and "10,000 Kuva" the Kuva icon.
 */
export function pictureAlias(name: string | undefined): string | null {
  if (!name) return null
  const n = name.replace(/^Prime Vault\s+/i, '').trim()
  // One relic ("Axi A2 Relic") has its tier's picture.
  const tier = /^(lith|meso|neo|axi|requiem) \S+ relic$/i.exec(n)?.[1]
  if (tier) return `${tier} Relic`
  if (/\brelic\b.*\b(pack|bundle)\b/i.test(n)) return 'Axi Relic'
  if (/^[\d,.]+\s*k?\s+kuva$/i.test(n)) return 'Kuva'
  if (/\bprime\b/i.test(n) && /\b(pack|bundle|accessories)\b/i.test(n)) {
    // The first Warframe named: "Sevagoth Hydroid Prime Dual Pack" and "Ash Prime & Vauban Prime Pack" both start with it.
    const words = n.split(/\s*(?:&|\+|,|\/|\band\b)\s*|\s+/i).filter(Boolean)
    const stop = words.findIndex((w) => /^(prime|dual|single|pack|bundle|accessories|access)$/i.test(w))
    const lead = words.slice(0, stop < 0 ? words.length : stop)
    for (let k = 1; k <= lead.length; k++) {
      const candidate = `${lead.slice(0, k).join(' ')} Prime`
      if (ICONS.names[candidate.toLowerCase()]) return candidate
    }
    return lead.length ? `${lead[0]} Prime` : null
  }
  return null
}

/** The picture shown when nothing else loads: the Solstice Glyph III, from the game or the wiki. */
export const GLYPH_FALLBACK: string[] = [...gameIconFor('Solstice Glyph III'), WIKI_FILE + 'SolsticeGlyphIII.png']

export function imageSources(name: string | undefined, opts: { wikiFile?: string; preferWiki?: boolean; src?: string[] } = {}): string[] {
  const file = imageFor(name)
  const alias = pictureAlias(name)
  const game = alias ? [...gameIconFor(alias), ...gameIconFor(name)] : gameIconFor(name)
  const cdn = file ? CDN + encodeURIComponent(file) : null
  const file2 = name || opts.wikiFile ? encodeURIComponent(opts.wikiFile ?? wikiFileFor(name ?? '')) : null
  const wiki = file2 ? WIKI_FILE + file2 : null
  // Quest art is better on the wiki (wide scenes); the game only has small icons for quests.
  const list = opts.preferWiki
    ? [wiki, ...game, cdn]
    : alias
      ? [...game, ...(opts.src ?? []), cdn, wiki]
      : [...(opts.src ?? []), ...game, cdn, wiki]
  return [...new Set(list.filter((x): x is string => Boolean(x)))]
}

/**
 * Downloads pictures ahead of time into the webview's cache, so a tab shows them the moment it opens.
 * Walks down each picture's sources until one loads, and remembers the ones that fail.
 */
export function preloadImages(items: { name?: string; wikiFile?: string; preferWiki?: boolean; src?: string[] }[]) {
  for (const it of items) queue.push(imageSources(it.name, it))
  pump()
}

// At most four picture downloads at a time, so a start-up preload never floods one site.
const queue: string[][] = []
let active = 0
function pump() {
  while (active < 4 && queue.length) {
    const sources = queue.shift()!.filter((u) => !failed.has(u))
    if (!sources.length) continue
    active++
    const done = () => {
      active--
      pump()
    }
    const tryAt = (i: number) => {
      if (i >= sources.length) return done()
      const img = new Image()
      img.referrerPolicy = 'no-referrer'
      // Only warms the cache. Holding the Image and decoding it up front kept every picture of
      // every tab decoded in memory (and GPU memory) for the whole session.
      img.onload = () => done()
      img.onerror = () => {
        markFailed(sources[i])
        tryAt(i + 1)
      }
      img.src = sources[i]
    }
    tryAt(0)
  }
}

/** The wiki's usual file name for an item picture: "Orokin Catalyst" → "OrokinCatalyst.png". */
export function wikiFileFor(name: string): string {
  return `${splitCount(name).name.replace(/['’:]/g, '').replace(/\s+/g, '')}.png`
}

/** The wiki address for a reward or a trader's item, or null when it has no page. */
export function wikiUrlFor(name: string): string | null {
  const page = wikiPageOf(splitCount(name).name)
  return page && wikiHref(page)
}

/** Placeholder pictures shared by many items: a blueprint scroll, a generic chassis… */
const GENERIC = /^(blueprint|chassis|neuroptics|systems|barrel|receiver|stock|blade|handle|hilt|link|grip|string|upper-limb|lower-limb|pouch|stars|ornament|guard|head|carapace|cerebrum|disc|boot|gauntlet|chain)\.png$/

/** "3x Fieldron" → { count: 3, name: "Fieldron" }; "100 Endo" → { count: 100, name: "Endo" }. */
export function splitCount(label: string): { count: number | null; name: string } {
  const t = label.trim()
  let m = /^([\d,]+)\s*x\s+(.+)$/i.exec(t) ?? /^([\d,]+)\s+(.+)$/.exec(t)
  if (m) return { count: Number(m[1].replace(/,/g, '')), name: m[2] }
  m = /^(.+?)\s+x\s*([\d,]+)$/i.exec(t)
  if (m) return { count: Number(m[2].replace(/,/g, '')), name: m[1] }
  return { count: null, name: t }
}

/** The picture file for an item name, trying the bare item when a blueprint or part has none of its own. */
export function imageFor(name: string | undefined): string | null {
  if (!name) return null
  const key = splitCount(name).name.toLowerCase().replace(/\s+/g, ' ').trim()
  const direct = IMAGES[key]
  if (direct && !GENERIC.test(direct)) return direct
  const words = key.replace(/ blueprint$/, '').split(' ')
  for (let n = words.length; n >= 1; n--) {
    const candidate = IMAGES[words.slice(0, n).join(' ')]
    if (candidate && !GENERIC.test(candidate)) return candidate
  }
  return direct ?? null
}

/**
 * An item picture: the game icon first, then WFCD's image server, then the Warframe wiki, then the
 * fallback. `wikiFile` names the wiki picture when it doesn't follow the usual naming; `src` puts a
 * known address first.
 */
export function ItemImage(props: { name: string | undefined; size?: number; fallback?: ReactNode; wikiFile?: string; className?: string; preferWiki?: boolean; src?: string[]; noGlyph?: boolean }) {
  const [, rerender] = useReducer((n: number) => n + 1, 0)
  // A picture that won't load shows the Solstice Glyph instead of a blank square. Only pictures
  // with a drawn stand-in of their own (Archon Shards) opt out with noGlyph.
  const sources = [...new Set([...imageSources(props.name, props), ...(props.noGlyph ? [] : GLYPH_FALLBACK)])].filter((u) => !failed.has(u))
  const size = props.size ?? 28
  if (sources.length === 0) return <>{props.fallback ?? null}</>
  return (
    <img
      key={sources[0]}
      className={props.className ?? 'item-img'}
      src={sources[0]}
      width={props.className ? undefined : size}
      height={props.className ? undefined : size}
      alt=""
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => {
        markFailed(sources[0])
        rerender()
      }}
    />
  )
}

export interface RewardPart {
  label: string
  name: string
  count: number | null
}

export function rewardParts(reward: Reward | undefined): RewardPart[] {
  if (!reward) return []
  const parts: RewardPart[] = []
  for (const raw of reward.items ?? []) {
    if (!raw) continue
    const item = fixItemName(raw)
    parts.push({ label: item, ...splitCount(item) })
  }
  for (const c of reward.countedItems ?? []) {
    if (!c.type) continue
    const type = fixItemName(c.type)
    parts.push({ label: c.count && c.count > 1 ? `${c.count}x ${type}` : type, name: type, count: c.count ?? null })
  }
  if (reward.credits) parts.push({ label: `${reward.credits.toLocaleString('en-US')} Credits`, name: 'Credits', count: reward.credits })
  if (parts.length === 0 && reward.asString) {
    const text = fixItemName(reward.asString)
    parts.push({ label: text, name: text, count: null })
  }
  return parts
}

/** A reward on its own tinted chip with its picture, so rewards stand apart from mission text. */
export function RewardChip(props: { label: string; name?: string; fav?: boolean; size?: number }) {
  const label = fixItemName(props.label)
  const name = props.name ? fixItemName(props.name) : label
  const url = wikiUrlFor(name)
  const cls = `reward-chip${props.fav ? ' fav' : ''}`
  const body = (
    <>
      <ItemImage name={name} size={props.size ?? 24} />
      <span>{label}</span>
    </>
  )
  if (!url) return <span className={`${cls} plain`}>{body}</span>
  return (
    <button type="button" className={cls} title={`Open ${splitCount(name).name} on the Warframe wiki`} onClick={() => openExternal(url)}>
      {body}
    </button>
  )
}

export function RewardChips(props: { reward?: Reward; labels?: string[]; isFav?: (label: string) => boolean; size?: number }) {
  const parts = props.reward ? rewardParts(props.reward) : (props.labels ?? []).map((l) => ({ label: l, ...splitCount(l) }))
  if (parts.length === 0) return null
  return (
    <span className="reward-chips">
      {parts.map((p, i) => (
        <RewardChip key={i} label={p.label} name={p.name} fav={props.isFav?.(p.label)} size={props.size} />
      ))}
    </span>
  )
}
