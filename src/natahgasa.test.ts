import { describe, expect, it } from 'vitest'
import { isThisWeek, parseNatahgasa } from './natahgasa'

// The markup of wiki.warframe.com/w/Natahgasa on 23 December 2026, cut down.
const cost = (name: string, n: string) =>
  `<div class="offeringsBoxPrice"><span class="tooltip tooltip-full" data-param-name="${name}" data-param-source="Resources" aria-label="x"><a href="/w/x"><img src="/images/thumb/C.png/32px-C.png?e2" /></a></span><a href="/w/x" title="x"><span class="" style="color: white;">${n}</span></a></div>`
const box = (name: string, href: string, title: string, costs: string) =>
  `<div class="offeringsBox" style=""><div class="offeringsBoxIconPrice">${costs}</div><div class="offeringsBoxIcon" style="top:0px"><img alt="" src="/images/thumb/Pic${name.length}.png/150px-Pic.png?9b" /></div><div class="offeringsBoxLower"><a href="${href}" title="${title}"><span class="offeringsBoxName">${name}</span></a> </div></div>\n`
const page = (updated: string) =>
  `<dl><dt>Weekly Rotation - Updated ${updated}</dt></dl>` +
  box('Umbra Forma', '/w/Umbra_Forma', 'Umbra Forma', cost('Chimeric Distillate', '32') + '<br />' + cost('Lastbloom Signet', '214')) +
  box('Tauforged Azure Archon Shard', '/w/T?action=edit&amp;redlink=1', 'T (page does not exist)', cost('Chips', '38706')) +
  box('5 X 20000 Kuva', '/w/Kuva', 'Kuva', cost('Hydraulystic Fluid', '40'))

const WED = Date.UTC(2026, 11, 23, 10)

describe('parseNatahgasa', () => {
  it('reads each offer with its own costs', () => {
    const stock = parseNatahgasa(page('December, 21st'), WED)!
    expect(stock.updated).toBe(Date.UTC(2026, 11, 21))
    expect(stock.items.map((i) => i.name)).toEqual(['Umbra Forma', 'Tauforged Azure Archon Shard', '5 x 20,000 Kuva'])
    expect(stock.items[0].costs).toEqual([{ name: 'Chimeric Distillate', amount: 32 }, { name: 'Lastbloom Signet', amount: 214 }])
    expect(stock.items[1].costs).toEqual([{ name: 'Chips', amount: 38706 }])
    expect(stock.items.map((i) => i.wiki)).toEqual(['Umbra Forma', 'Azure Archon Shard', 'Kuva'])
    expect(stock.items[1].images).toEqual(['https://wiki.warframe.com/images/Pic28.png'])
    expect(stock.items[2].images?.[0]).toMatch(/Kuva/i)
  })

  it('keeps the days of a booster', () => {
    const [item] = parseNatahgasa(page('December, 21st') + box('3 Day Affinity Booster', '/w/3?action=edit&amp;redlink=1', 'x', cost('Chips', '5')), WED)!.items.slice(-1)
    expect(item).toMatchObject({ name: '3 Day Affinity Booster', wiki: 'Booster' })
  })

  it("tells this week's list from an old one, also over New Year", () => {
    const stock = parseNatahgasa(page('December, 21st'), WED)!
    expect(isThisWeek(stock, WED)).toBe(true)
    expect(isThisWeek(stock, Date.UTC(2026, 11, 28, 0, 1))).toBe(false)
    const newYear = Date.UTC(2027, 0, 2)
    const late = parseNatahgasa(page('December 28th'), newYear)!
    expect(late.updated).toBe(Date.UTC(2026, 11, 28))
    expect(isThisWeek(late, newYear)).toBe(true)
  })

  it('returns null for a page it cannot read', () => {
    expect(parseNatahgasa('<html></html>', WED)).toBeNull()
    expect(parseNatahgasa('<dt>Weekly Rotation - Updated December, 21st</dt>', WED)).toBeNull()
  })
})
