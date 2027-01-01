// Weekly vendor stock. Which weapons the adversary vendors carry follows from the game's own
// vendor data (ExportVendors via warframe-public-export-plus, MIT): the Hex sells one of two fixed
// sets of seven Coda weapons, swapping every 96 hours on a clock that starts at the Unix epoch.
// Checked against a vendor bot's listing for 14 December 2026. The valence of each weapon is
// rolled by the game's servers and is not in any public data, so the player types it in.

export const CODA_CYCLE_MS = 96 * 3600e3

export const CODA_BINS: string[][] = [
  ['Coda Bassocyst', 'Coda Tysis', 'Coda Caustacyst', 'Coda Synapse', 'Coda Hirudo', 'Coda Pathocyst', 'Coda Bubonico'],
  ['Coda Hema', 'Dual Coda Torxica', 'Coda Motovore', 'Coda Sporothrix', 'Coda Catabolyst', 'Coda Mire', 'Coda Pox'],
]

/** Ergo Glast's Tenet weapons (one fixed set in the game data). */
export const TENET_STOCK = ['Tenet Agendus', 'Tenet Exec', 'Tenet Livia', 'Tenet Grigori', 'Tenet Ferrox']

/**
 * Everything Acrithis can put in her weekly Pathos Clamp slots; she shows five a week. Per the
 * game's vendor data (ExportVendors, AcrithisVendorManifest bin 2) every one of them costs 10.
 */
export const ACRITHIS_PRICE = 10
export const ACRITHIS_POOL: { name: string }[] = [
  { name: '10,000 Kuva' },
  { name: 'Forma Blueprint' },
  { name: 'Orokin Catalyst Blueprint' },
  { name: 'Orokin Reactor Blueprint' },
  { name: 'Exilus Warframe Adapter' },
  { name: 'Exilus Weapon Adapter' },
  { name: 'Primary Arcane Adapter' },
  { name: 'Secondary Arcane Adapter' },
  { name: 'Melee Riven Mod' },
  { name: 'Pistol Riven Mod' },
  { name: 'Rifle Riven Mod' },
  { name: 'Shotgun Riven Mod' },
  { name: 'Companion Weapon Riven Mod' },
]

/** The Coda weapons on sale at `now`, and when that stock started and ends. */
export function codaStock(now: number): { weapons: string[]; start: number; end: number; next: string[] } {
  const cycle = Math.floor(now / CODA_CYCLE_MS)
  return {
    weapons: CODA_BINS[cycle % 2],
    start: cycle * CODA_CYCLE_MS,
    end: (cycle + 1) * CODA_CYCLE_MS,
    next: CODA_BINS[(cycle + 1) % 2],
  }
}

/** Valence colours: 60% is the most a weapon can roll. */
export function valenceTier(pct: number | undefined): 'legendary' | 'high' | 'normal' | 'unknown' {
  if (pct === undefined || Number.isNaN(pct)) return 'unknown'
  if (pct >= 60) return 'legendary'
  if (pct >= 50) return 'high'
  return 'normal'
}
