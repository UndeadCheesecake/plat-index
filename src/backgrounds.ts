import aurora from './assets/bg-aurora.jpg'
import corpus from './assets/bg-corpus.jpg'
import ember from './assets/bg-ember.jpg'
import kuva from './assets/bg-kuva.jpg'
import orokin from './assets/bg-orokin.jpg'
import platinum from './assets/bg-platinum.jpg'
import planet from './assets/bg-planet.jpg'
import starfield from './assets/bg-starfield.jpg'
import voidBg from './assets/bg-void.jpg'

export const BACKGROUNDS: { id: string; label: string; url: string | null }[] = [
  { id: 'void', label: 'Void', url: voidBg },
  { id: 'starfield', label: 'Starfield', url: starfield },
  { id: 'ember', label: 'Ember', url: ember },
  { id: 'planet', label: 'Planet', url: planet },
  { id: 'kuva', label: 'Kuva', url: kuva },
  { id: 'aurora', label: 'Aurora', url: aurora },
  { id: 'platinum', label: 'Platinum', url: platinum },
  { id: 'orokin', label: 'Orokin', url: orokin },
  { id: 'corpus', label: 'Corpus', url: corpus },
  { id: 'plain', label: 'Plain', url: null },
]

// Direct file path: no redirect per picture, lighter on the wiki.
const WIKI_FILE = 'https://wiki.warframe.com/images/'

/** Höllvania in the season the 1999 Calendar is in (pictures from the Warframe wiki). */
const HOLLVANIA: Record<string, string> = {
  winter: 'HollvaniaWinter.jpg',
  spring: 'HollvaniaSpring.jpg',
  summer: 'HollvaniaSummer.jpg',
  fall: 'HollvaniaFall.jpg',
  autumn: 'HollvaniaFall.jpg',
}

export function hollvaniaBackground(season: string | undefined): string {
  const key = (season ?? '').toLowerCase().replace(/^cst_/, '')
  return `${WIKI_FILE}${HOLLVANIA[key] ?? HOLLVANIA.winter}`
}


/** The Helminth chamber, behind the Archon Shards page (picture from the Warframe wiki). */
export const HELMINTH_BG = `${WIKI_FILE}Helminth.png`
