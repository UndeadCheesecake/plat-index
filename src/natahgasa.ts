import { invoke } from '@tauri-apps/api/core'
import { useEffect, useState } from 'react'
import { nextWeeklyReset } from './format'
import { gameIconFor } from './images'
import { politePoll } from './useWorldState'

// Natahgasa's weekly shop at the Tau relay. No public feed carries her stock (the game's world state
// and WFCD's API were checked on 23 December 2026), so it is read from her page on the Warframe wiki,
// where players write it down after each Monday reset. The page itself is open to bots in the wiki's
// robots.txt; the raw text and the API are not, so the app reads the page like a browser does.

const WEEK_MS = 7 * 86_400_000

export interface NatahgasaItem {
  name: string
  /** What it costs, such as 10,000 Chips and 40 Hydraulystic Fluid. */
  costs: { name: string; amount: number }[]
  images?: string[]
  /** The wiki page its arrow opens. */
  wiki: string
}

export interface NatahgasaStock {
  /** The day the wiki says the list was updated (midnight UTC). */
  updated: number
  items: NatahgasaItem[]
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']

function decode(text: string): string {
  return text
    .replace(/<[^>]+>/g, '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&quot;/g, '"')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()
}

/** "Updated December, 21st" has no year: the one that puts it closest to now. */
function updatedDay(html: string, now: number): number | null {
  const m = /Weekly Rotation[^<]*?Updated:?\s+([a-z]+)\.?,?\s+(\d{1,2})/i.exec(html)
  const month = m ? MONTHS.indexOf(m[1].toLowerCase()) : -1
  if (!m || month < 0) return null
  const year = new Date(now).getUTCFullYear()
  const days = [year - 1, year, year + 1].map((y) => Date.UTC(y, month, Number(m[2])))
  return days.reduce((a, b) => (Math.abs(b - now) < Math.abs(a - now) ? b : a))
}

/** Reads the offers and their prices from her wiki page; null when the page no longer looks as expected. */
export function parseNatahgasa(html: string, now: number): NatahgasaStock | null {
  const updated = updatedDay(html, now)
  if (updated === null) return null
  const items: NatahgasaItem[] = []
  for (const box of html.split(/<div class="offeringsBox"/).slice(1)) {
    const label = /<span class="offeringsBoxName">(.*?)<\/span>/s.exec(box)
    if (!label) continue
    const costs = [...box.matchAll(/data-param-name="([^"]+)"[^>]*data-param-source="Resources".*?<span class="[^"]*" style="color:[^"]*">([\d,. ]+)<\/span>/gs)]
      .map((m) => ({ name: decode(m[1]), amount: Number(m[2].replace(/\D/g, '')) }))
      .filter((c) => c.amount > 0)
    // "5 X 20000 Kuva" → "5 x 20,000 Kuva"
    const name = decode(label[1]).replace(/^(\d+) X /, '$1 x ').replace(/\b\d{5,}\b/g, (n) => Number(n).toLocaleString('en-US'))
    // Without the counts, but "3 Day Affinity Booster" keeps its 3.
    const bare = name.replace(/^\d+ x /, '').replace(/^[\d,]+ (?=Kuva|Endo|Credits)/, '')
    const title = /<div class="offeringsBoxLower"><a href="([^"]*)"[^>]*title="([^"]*)"/.exec(box)
    // A link to a page that doesn't exist yet carries "redlink=1".
    const wiki = title && !title[1].includes('redlink') ? decode(title[2]) : bare.replace(/^Tauforged /, '').replace(/^\d+ Day .*Booster$/, 'Booster')
    const picture = /class="offeringsBoxIcon".*?src="\/images\/thumb\/([^/"]+)\//s.exec(box)
    const known = gameIconFor(bare)
    const images = known.length ? known : picture ? [`https://wiki.warframe.com/images/${picture[1]}`] : undefined
    items.push({ name, costs, images, wiki })
  }
  return items.length ? { updated, items } : null
}

/** Whether the list was written down after the latest Monday 00:00 UTC reset. */
export function isThisWeek(stock: NatahgasaStock, now: number): boolean {
  return stock.updated >= nextWeeklyReset(now) - WEEK_MS
}

let last: NatahgasaStock | null = null

/**
 * Her stock from the wiki. Once this week's list is there, the page is asked again once a day at most
 * (for corrections); until then every 2 hours. The Rust side holds to that whatever this asks.
 */
export function useNatahgasa(): { stock: NatahgasaStock | null; loading: boolean; failed: boolean } {
  const [state, setState] = useState<{ stock: NatahgasaStock | null; loading: boolean; failed: boolean }>({ stock: last, loading: !last, failed: false })
  useEffect(() => {
    if (!('__TAURI_INTERNALS__' in window)) {
      setState({ stock: last, loading: false, failed: true })
      return
    }
    let alive = true
    const read = async (maxAgeHours: number) => parseNatahgasa(await invoke<string>('fetch_natahgasa', { maxAgeHours }), Date.now())
    const load = async () => {
      let stock: NatahgasaStock | null = null
      try {
        stock = await read(24)
        if (!stock || !isThisWeek(stock, Date.now())) stock = await read(2)
      } catch {
        // Offline, or the wiki is down: keep what there is.
      }
      if (stock) last = stock
      if (alive) setState({ stock: last, loading: false, failed: !stock })
      return stock !== null
    }
    const stop = politePoll(load, 30 * 60_000, 60 * 60_000)
    return () => {
      alive = false
      stop()
    }
  }, [])
  return state
}
