// The Circuit's weekly rewards, from wiki.warframe.com/w/The_Circuit (December 2026). The lists
// repeat every week at Monday 00:00 UTC. Where in the loop a week falls comes from browse.wf's
// schedule (MIT): the week of 16 December 2024 was Nidus, Octavia, Harrow and Boar, Gammacor...

export const NORMAL_ROTATION: string[][] = [
  ['Excalibur', 'Trinity', 'Ember'],
  ['Loki', 'Mag', 'Rhino'],
  ['Ash', 'Frost', 'Nyx'],
  ['Saryn', 'Vauban', 'Nova'],
  ['Nekros', 'Valkyr', 'Oberon'],
  ['Hydroid', 'Mirage', 'Limbo'],
  ['Mesa', 'Chroma', 'Atlas'],
  ['Ivara', 'Inaros', 'Titania'],
  ['Nidus', 'Octavia', 'Harrow'],
  ['Gara', 'Khora', 'Revenant'],
  ['Garuda', 'Baruuk', 'Hildryn'],
]

export const STEEL_ROTATION: string[][] = [
  ['Braton', 'Lato', 'Skana', 'Paris', 'Kunai'],
  ['Boar', 'Gammacor', 'Angstrum', 'Gorgon', 'Anku'],
  ['Bo', 'Latron', 'Furis', 'Furax', 'Strun'],
  ['Lex', 'Magistar', 'Boltor', 'Bronco', 'Ceramic Dagger'],
  ['Torid', 'Dual Toxocyst', 'Dual Ichor', 'Miter', 'Atomos'],
  ['Ack & Brunt', 'Soma', 'Vasto', 'Nami Solo', 'Burston'],
  ['Zylok', 'Sibear', 'Dread', 'Despair', 'Hate'],
  ['Dera', 'Sybaris', 'Cestra', 'Sicarus', 'Okina'],
  ['Vectis', 'Stug', 'Ballistica', 'Destreza', 'Obex'],
]

const norm = (s: string) => s.toLowerCase().replace(/incarnon genesis|incarnon|genesis/g, '').replace(/[^a-z0-9&]+/g, ' ').trim()

/** Which week of the rotation the API's choices are, or -1 when they match none. */
export function rotationIndex(rotation: string[][], choices: string[] | undefined): number {
  if (!choices?.length) return -1
  const picked = new Set(choices.map(norm))
  let best = -1
  let bestHits = 0
  rotation.forEach((week, i) => {
    const hits = week.filter((w) => picked.has(norm(w))).length
    if (hits > bestHits) {
      best = i
      bestHits = hits
    }
  })
  return bestHits >= Math.min(2, picked.size) ? best : -1
}

/** This week and the ones after it, each with the Monday it starts. */
export function upcomingWeeks(rotation: string[][], current: number, weekStart: number): { items: string[]; start: number; offset: number }[] {
  if (current < 0) return []
  return rotation.map((_, offset) => ({
    items: rotation[(current + offset) % rotation.length],
    start: weekStart + offset * 7 * 86_400_000,
    offset,
  }))
}

const WEEK = 7 * 86_400_000
const CIRCUIT_EPOCH = Date.UTC(2024, 11, 16) // a Monday
const NORMAL_AT_EPOCH = 8 // Nidus, Octavia, Harrow
const STEEL_AT_EPOCH = 1 // Boar, Gammacor, Angstrum, Gorgon, Anku

/** This week's place in both loops, and when the week started. */
export function circuitWeek(now: number): { normal: number; steel: number; weekStart: number } {
  const week = Math.floor((now - CIRCUIT_EPOCH) / WEEK)
  const mod = (n: number, m: number) => ((n % m) + m) % m
  return {
    normal: mod(NORMAL_AT_EPOCH + week, NORMAL_ROTATION.length),
    steel: mod(STEEL_AT_EPOCH + week, STEEL_ROTATION.length),
    weekStart: CIRCUIT_EPOCH + week * WEEK,
  }
}
