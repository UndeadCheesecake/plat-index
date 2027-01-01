import { useMemo, type ReactNode } from 'react'
import { openExternal } from './links'
import data from './data/wikiPages.json'

// Names that open their page on the Warframe wiki, in the player's own browser. These links
// load nothing from the wiki. wikiPages.json only lists names whose page is called something else,
// names with no page, and the places that can appear inside "where to farm" texts.

const PAGE = new Map(Object.entries(data.page))
const NONE = new Set(data.none)
const NODES = new Set(data.nodes)
const PLACES = data.places as Record<string, string | 1>

/** The last word of a part: "Baruuk Chassis" is on Baruuk's page. */
const PART = / (Set|Relic|Blueprint|Chassis|Neuroptics|Systems|Barrels?|Receivers?|Stock|Blades?|Handle|Hilt|Link|Harness|Wings|Cerebrum|Carapace|Grip|String|Upper Limb|Lower Limb|Limbs?|Head|Pouch|Stars|Guard|Disc|Gauntlet|Ornament|Boot|Buckle|Band|Chain|Motor|Subcortex|Rivet|Casing|Engine|Capsule|Weapon Pod|Heatsink|Core)$/

/** Cosmetics the wiki has no pages of their own for. scripts/wiki-pages.py reads this and PART from here. */
const PLAIN = /\b(Glyph|Sigil|Scene|Decoration|Floof|Emote|Emotile|Poster|Prex|Display|Noggle|Stencil|Trophy|Pattern|Holster|Sleeves|Hairstyle|Sumdali|Planter)\b/

/** The wiki page for a name, or null when it has none. `parent` is the item a loose part belongs to. */
export function wikiPageOf(name: string, parent?: string): string | null {
  const own = PAGE.get(name)
  if (own) return own
  if (NONE.has(name) || PLAIN.test(name)) return parent ? wikiPageOf(parent) : null
  let base = name
  while (PART.test(base)) base = base.replace(PART, '')
  if (base !== name) return PAGE.get(base) ?? wikiPageOf(base, parent)
  return base
}

export const wikiHref = (page: string) => `https://wiki.warframe.com/w/${encodeURIComponent(page.replace(/ /g, '_')).replace(/%2F/g, '/').replace(/%3A/g, ':')}`

export function WikiLink({ name, page, parent, children }: { name: string; page?: string; parent?: string; children?: ReactNode }) {
  const to = page ?? wikiPageOf(name, parent)
  if (!to) return <>{children ?? name}</>
  const href = wikiHref(to)
  return (
    <a
      className="wiki-link"
      href={href}
      title={`Open ${to} on the wiki`}
      onClick={(e) => {
        e.preventDefault()
        e.stopPropagation() // a row or a tick around the name keeps its own click
        openExternal(href)
      }}
    >
      {children ?? name}
    </a>
  )
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
let finder: RegExp | null = null
const placeFinder = () =>
  (finder ??= new RegExp(`(?<![\\p{L}\\d-])(?:(?:Lith|Meso|Neo|Axi) [A-Z]\\d+|${Object.keys(PLACES).sort((a, b) => b.length - a.length).map(esc).join('|')})(?![\\p{L}\\d-])`, 'gu'))

/** A sentence with the places, enemies and relics in it turned into links. */
export function WikiText({ text }: { text: string }) {
  return useMemo(() => {
    const out: ReactNode[] = []
    let at = 0
    for (const m of text.matchAll(placeFinder())) {
      const page = PLACES[m[0]]
      out.push(text.slice(at, m.index), <WikiLink key={m.index} name={m[0]} page={typeof page === 'string' ? page : m[0]} />)
      at = m.index + m[0].length
    }
    out.push(text.slice(at))
    return <>{out}</>
  }, [text])
}

/** A mission type, faction, planet or person as the world state names it: a link when it has a page. */
export function WikiTerm({ name }: { name: string | undefined }) {
  const page = name ? PLACES[name] : undefined
  return page ? <WikiLink name={name!} page={page === 1 ? name : page} /> : <>{name}</>
}

/** A star chart node. Most have no page, and stay plain text. */
export function WikiNode({ name }: { name: string }) {
  return NODES.has(name) ? <WikiLink name={name} page={name} /> : <WikiTerm name={name} />
}

/** An item name, or a short text that isn't one ("Lua access") with what it mentions linked. */
export function WikiName({ text }: { text: string }) {
  const name = text.replace(/^[\d,]+\s*x?\s+/i, '') // "3x Forma", "50,000 Kuva"
  return wikiPageOf(name) ? <WikiLink name={name}>{text}</WikiLink> : <WikiText text={text} />
}

/** A small arrow that opens the wiki, for rows whose own click does something else. */
export function WikiButton({ name, page }: { name: string; page?: string }) {
  const to = page ?? wikiPageOf(name)
  if (!to) return null
  const label = `Open ${to} on the wiki`
  return (
    <button
      type="button"
      className="icon-btn stock-wiki"
      title={label}
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation()
        openExternal(wikiHref(to))
      }}
    >
      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
      </svg>
    </button>
  )
}
