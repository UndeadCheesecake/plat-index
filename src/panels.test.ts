import { describe, expect, it } from 'vitest'
import { PANELS, movePanel, normalizePlacement } from './panels'

describe('panel placement', () => {
  it('puts every panel in exactly one place and drops unknown ids', () => {
    const p = normalizePlacement({ tabs: ['quests', 'nope'], left: ['fissures'], main: [] })
    const all = [...p.tabs, ...p.left, ...p.main]
    expect(all.sort()).toEqual(PANELS.map((x) => x.id).sort())
    expect(p.left[0]).toBe('fissures')
    expect(all).not.toContain('nope')
  })
  it('moves a tab onto the page and a card into the tab bar', () => {
    const p = { tabs: ['tracker', 'quests'], left: ['cycles', 'alerts'], main: ['fissures'] }
    const tabToPage = movePanel(p, 'quests', { where: 'main', before: 'fissures' })
    expect(tabToPage.tabs).toEqual(['tracker'])
    expect(tabToPage.main).toEqual(['quests', 'fissures'])
    const cardToTab = movePanel(p, 'alerts', { where: 'tabs', before: 'tracker' })
    expect(cardToTab.tabs).toEqual(['alerts', 'tracker', 'quests'])
    expect(cardToTab.left).toEqual(['cycles'])
    expect(movePanel(p, 'cycles', { where: 'left', before: null }).left).toEqual(['alerts', 'cycles'])
  })
})

describe('new panels in saved layouts', () => {
  it('slots a new card in after the card it follows by default', () => {
    const p = normalizePlacement({ tabs: ['tracker'], left: ['cycles'], main: ['fissures', 'favorites', 'invasions'] })
    expect(p.main.slice(0, 4)).toEqual(['fissures', 'favorites', 'baro', 'invasions'])
  })
})

describe('alertName', () => {
  it('names an alert by its description, then its tag', async () => {
    const { alertName } = await import('./sections')
    expect(alertName({ mission: { description: 'Gift of the Lotus', type: 'Defense' } })).toBe('Gift of the Lotus')
    expect(alertName({ tag: 'LotusGift', mission: { type: 'Defense' } })).toBe('Gift of the Lotus')
    expect(alertName({ mission: { type: 'Defense' } })).toBe('Defense alert')
  })
})

describe('nightwaveText', () => {
  it('names raw Nightwave acts from the game text', async () => {
    const { nightwaveText } = await import('./sections')
    expect(nightwaveText({ title: 'Season Weekly Rifle Offense', desc: '[PH] Season weekly rifle offense Desc' })).toEqual({ title: 'Rifle Offense', desc: 'Kill 150 enemies with a Primary Rifle.' })
    expect(nightwaveText({ title: 'Eximus Eliminator', desc: 'Kill 10 Eximus' })).toEqual({ title: 'Eximus Eliminator', desc: 'Kill 10 Eximus' })
  })
})

describe('sortByOrder', () => {
  it('follows the saved order and keeps new tabs at the end', async () => {
    const { sortByOrder } = await import('./sections')
    const tabs = ['a', 'b', 'c', 'd'].map((id) => ({ id }))
    expect(sortByOrder(tabs, ['c', 'a']).map((t) => t.id)).toEqual(['c', 'a', 'b', 'd'])
    expect(sortByOrder(tabs, []).map((t) => t.id)).toEqual(['a', 'b', 'c', 'd'])
  })
})
