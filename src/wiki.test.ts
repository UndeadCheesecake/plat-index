import { describe, expect, it } from 'vitest'
import { wikiUrlFor } from './images'
import { QUESTS } from './questData'
import { wikiHref, wikiPageOf } from './wiki'

describe('wiki pages', () => {
  it('uses the name itself when the page is called that', () => {
    expect(wikiPageOf('Baruuk')).toBe('Baruuk')
    expect(wikiPageOf('Serration')).toBe('Serration')
  })

  it('finds pages that are called something else', () => {
    expect(wikiPageOf('Rhino Prime')).toBe('Rhino/Prime')
    expect(wikiPageOf('Kuva')).toBe('Kuva (Resource)')
    expect(wikiPageOf('Excalibur Umbra')).toBe('Excalibur/Umbra')
  })

  it('opens the whole item for one of its parts', () => {
    expect(wikiPageOf('Baruuk Chassis Blueprint')).toBe('Baruuk')
    expect(wikiPageOf('Rhino Prime Systems Blueprint')).toBe('Rhino/Prime')
    expect(wikiPageOf('Saryn Prime Set')).toBe('Saryn/Prime')
    expect(wikiPageOf('Axi A1 Relic')).toBe('Axi A1')
  })

  it('has no page for cosmetics the wiki only lists, unless a parent is given', () => {
    expect(wikiPageOf('Arcane Machine Glyph')).toBeNull()
    expect(wikiPageOf('Lua access')).toBeNull()
  })

  it('writes addresses the way the wiki does', () => {
    expect(wikiHref('Rhino/Prime')).toBe('https://wiki.warframe.com/w/Rhino/Prime')
    expect(wikiHref("Vor's Prize")).toBe("https://wiki.warframe.com/w/Vor's_Prize")
    expect(wikiUrlFor('3x Forma Blueprint')).toBe('https://wiki.warframe.com/w/Forma')
  })

  it('never points at an address the wiki closes to programs', () => {
    for (const q of QUESTS) expect(wikiHref(q.wiki ?? q.name)).not.toMatch(/Special:|[?]|api\.php/)
  })
})
