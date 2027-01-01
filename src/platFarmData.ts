// Farms whose drops sell well on warframe.market. Names are looked up in warframe.market's item list
// at run time, so a name the market doesn't know is simply left out rather than shown wrong.

export interface FarmRunPart {
  /** A table in farmDrops.json (DE's drop tables). */
  table: string
  label: string
  /** How many rewards from this table one run gives on average. */
  weight: number
}

export interface PlatFarm {
  id: string
  title: string
  /** Where and how the items drop, in a few words. */
  where: string
  items: string[]
  /** What one run gives: a toggle on the card swaps the list for every reward of the run and its expected plat. */
  run?: { label: string; toggle: string; parts: FarmRunPart[] }
}

export const PLAT_FARMS: PlatFarm[] = [
  {
    id: 'eidolon',
    title: 'Eidolon hunts',
    where: 'Plains of Eidolon at night: Teralyst, Gantulyst and Hydrolyst',
    items: ['Arcane Energize', 'Arcane Grace', 'Arcane Barrier', 'Arcane Aegis', 'Arcane Guardian', 'Arcane Avenger', 'Arcane Fury', 'Arcane Rage'],
    run: {
      label: 'per tri-cap',
      toggle: 'Tri-cap',
      parts: [
        { table: 'Eidolon Teralyst (Capture)', label: 'Teralyst', weight: 1 },
        { table: 'Eidolon Gantulyst (Capture)', label: 'Gantulyst', weight: 1 },
        { table: 'Eidolon Hydrolyst (Capture)', label: 'Hydrolyst', weight: 1 },
      ],
    },
  },
  {
    id: 'zariman',
    title: 'Zariman arcanes',
    where: 'Dropped by Void Angels in Zariman missions; the Holdfasts sell them for standing',
    items: ['Molt Augmented', 'Molt Efficiency', 'Molt Reconstruct', 'Molt Vigor', 'Cascadia Flare', 'Cascadia Overcharge'],
  },
  {
    id: 'cavia',
    title: 'Sanctum Anatomica arcanes',
    where: 'The Fragmented Suzerain and Whispers, Netracells (Melee Duplicate) and Ascension (Melee Afflictions)',
    items: ['Melee Duplicate', 'Melee Influence', 'Melee Animosity', 'Melee Exposure', 'Melee Retaliation', 'Melee Afflictions'],
  },
  {
    id: 'arbitration',
    title: 'Arbitration Honors',
    where: 'Galvanized mods, bought with Vitus Essence from Arbitrations',
    items: [
      'Galvanized Chamber',
      'Galvanized Aptitude',
      'Galvanized Scope',
      'Galvanized Diffusion',
      'Galvanized Hell',
      'Galvanized Shot',
      'Galvanized Savvy',
      'Galvanized Crosshairs',
      'Galvanized Acceleration',
      'Galvanized Steel',
      'Galvanized Reflex',
    ],
  },
  {
    id: 'archon',
    title: 'Archon mods',
    where: "Bought from Chipper in Kahl's Garrison for Stock",
    items: ['Archon Vitality', 'Archon Flow', 'Archon Continuity', 'Archon Intensify', 'Archon Stretch'],
  },
]
