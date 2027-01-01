/**
 * The world state API names some rewards by the game's internal code name when it has no
 * translation for them, so Caliban's parts arrive as "Sentient Chassis" and the like.
 * Internal names below come from WFCD's warframe-items (MIT): each frame's part recipes.
 */
const FRAME_CODE_NAMES: Record<string, string> = {
  berserker: 'Valkyr', brawler: 'Atlas', 'broken frame': 'Xaku', choir: 'Jade', 'concrete frame': 'Qorvex',
  cyte09: 'Cyte-09', fairy: 'Titania', geode: 'Citrine', glass: 'Gara', gunslinger: 'Mesa', harlequin: 'Mirage',
  ironframe: 'Hildryn', magician: 'Limbo', mummy: 'Inaros', necro: 'Nekros', pacifist: 'Baruuk',
  pagemaster: 'Dante', paladin: 'Oberon', 'pax duviricus': 'Kullervo', priest: 'Harrow', ranger: 'Ivara',
  sentient: 'Caliban', tengu: 'Zephyr', trapper: 'Vauban', 'wolf frame': 'Voruna', wraith: 'Sevagoth',
}

const PART = /^(.+?) (chassis|systems|helmet|neuroptics)(?: component)?(?: blueprint)?$/i
const MAIN = /^(.+?) blueprint$/i

/** "Sentient Chassis Component" → "Caliban Chassis Blueprint". Other names come back unchanged. */
/** Writes amounts out in full: "10k Kuva" becomes "10,000 Kuva", so every list reads the same way. */
export function expandThousands(text: string): string {
  return text.replace(/\b(\d+(?:\.\d+)?)\s?k\b/gi, (_, n: string) => Math.round(Number(n) * 1000).toLocaleString('en-US'))
}

export function fixItemName(input: string): string {
  const raw = expandThousands(input)
  const count = /^(\d[\d,]*x?\s+)(.*)$/.exec(raw)
  const prefix = count ? count[1] : ''
  // A raw path or a squashed name like "SentientChassisComponent": keep the last part, split the words.
  const name = (count ? count[2] : raw).split('/').pop()!.replace(/(?<=[a-z])(?=[A-Z])/g, ' ').trim()
  const part = PART.exec(name)
  if (part) {
    const frame = FRAME_CODE_NAMES[part[1].toLowerCase()]
    if (frame) {
      const p = part[2].toLowerCase()
      const label = p === 'helmet' || p === 'neuroptics' ? 'Neuroptics' : p === 'chassis' ? 'Chassis' : 'Systems'
      return `${prefix}${frame} ${label} Blueprint`
    }
  }
  const main = MAIN.exec(name)
  if (main) {
    const frame = FRAME_CODE_NAMES[main[1].toLowerCase()]
    if (frame) return `${prefix}${frame} Blueprint`
  }
  return raw
}
