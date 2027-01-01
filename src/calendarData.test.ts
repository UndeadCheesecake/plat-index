import { describe, expect, it } from 'vitest'
import { archonShardColor, birthdayName, calendarDate, calendarKind, currentCalendar, shardColor, bird3ShardColor, archonForWeek } from './calendarData'

describe('calendar helpers', () => {
  it('classifies day events', () => {
    expect(calendarKind({ type: 'To Do', challenge: { title: 'x' } })).toBe('todo')
    expect(calendarKind({ type: 'Big Prize!', reward: 'Forma' })).toBe('prize')
    expect(calendarKind({ type: 'Override', upgrade: { title: 'Armor' } })).toBe('override')
    expect(calendarKind({ type: 'Birthday', dialogueConvo: 'LettieBirthdayConvo' })).toBe('birthday')
    expect(calendarKind({ type: 'CET_UPGRADE' })).toBe('override')
  })
  it('names birthdays and formats 1999 dates', () => {
    expect(birthdayName({ dialogueConvo: 'LettieBirthdayConvo' })).toBe('Lettie')
    expect(birthdayName({ dialogueName: '/Lotus/Types/Gameplay/1999Wf/Dialogue/AoiDialogue_rom.dialogue' })).toBe('Aoi')
    expect(calendarDate('1999-01-06T00:00:00.000Z')).toBe('Jan 6')
  })
  it('accepts one season or a list and prefers the live one', () => {
    const now = Date.parse('2026-12-14T12:00:00Z')
    const old = { season: 'Winter', expiry: '2026-12-01T00:00:00Z' }
    const live = { season: 'Spring', activation: '2026-12-10T00:00:00Z', expiry: '2026-12-20T00:00:00Z' }
    expect(currentCalendar({ calendar: [old, live] }, now)?.season).toBe('Spring')
    expect(currentCalendar({ calendar: live }, now)?.season).toBe('Spring')
    expect(currentCalendar({}, now)).toBeUndefined()
  })
})

describe('shards', () => {
  it('reads shard colours from names and unique names', () => {
    expect(shardColor('Emerald Archon Shard')).toEqual({ color: 'Emerald', tauforged: false })
    expect(shardColor('Tauforged Crimson Archon Shard')).toEqual({ color: 'Crimson', tauforged: true })
    expect(shardColor('Something', '/Lotus/StoreItems/Types/Gameplay/NarmerSorties/ArchonCrystalGreen')).toEqual({ color: 'Emerald', tauforged: false })
    expect(shardColor('Forma')).toBeNull()
  })
  it('maps archons to colours', () => {
    expect(archonShardColor('Archon Amar')).toBe('Crimson')
    expect(archonShardColor('Archon Nira')).toBe('Amber')
    expect(archonShardColor('Archon Boreal')).toBe('Azure')
    expect(archonShardColor('Vor')).toBeNull()
  })
})

describe('bird3ShardColor', () => {
  it('rotates Azure, Amber, Crimson at the Monday reset', () => {
    expect(bird3ShardColor(Date.UTC(2026, 11, 14, 20))).toBe('Azure')
    expect(bird3ShardColor(Date.UTC(2026, 11, 13, 23))).toBe('Crimson')
    expect(bird3ShardColor(Date.UTC(2026, 11, 21, 1))).toBe('Amber')
    expect(bird3ShardColor(Date.UTC(2022, 8, 5, 1))).toBe('Crimson')
  })
})

describe('archonForWeek', () => {
  it('rotates Amar, Nira, Boreal from the Boreal week of 14 Dec 2026', () => {
    expect(archonForWeek(Date.UTC(2026, 11, 14, 17))).toBe('Archon Boreal')
    expect(archonForWeek(Date.UTC(2026, 11, 21, 1))).toBe('Archon Amar')
    expect(archonForWeek(Date.UTC(2026, 11, 28, 1))).toBe('Archon Nira')
    expect(archonForWeek(Date.UTC(2026, 11, 13, 23))).toBe('Archon Nira')
  })
})

describe('repeatsTitle', () => {
  it('spots a description that only repeats the title', async () => {
    const { repeatsTitle } = await import('./tracking')
    expect(repeatsTitle('Increase Ability Strength +25%.', '+25% Ability Strength')).toBe(true)
    expect(repeatsTitle('Mag Dump', '+50% Magazine Capacity')).toBe(false)
  })
})
