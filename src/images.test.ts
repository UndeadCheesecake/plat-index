import { describe, expect, it } from 'vitest'
import { imageFor, rewardParts, splitCount, pictureAlias } from './images'

describe('item pictures', () => {
  it('splits counts off names', () => {
    expect(splitCount('3x Fieldron')).toEqual({ count: 3, name: 'Fieldron' })
    expect(splitCount('1,000 Kuva')).toEqual({ count: 1000, name: 'Kuva' })
    expect(splitCount('Forma')).toEqual({ count: null, name: 'Forma' })
  })
  it('finds pictures, including Archon Shards and blueprints of known items', () => {
    expect(imageFor('Crimson Archon Shard')).toMatch(/crimson-archon-shard/)
    expect(imageFor('Tauforged Violet Archon Shard')).toMatch(/tauforged-violet/)
    expect(imageFor('3x Fieldron')).toMatch(/^fieldron/)
    expect(imageFor('Orokin Catalyst Blueprint')).toMatch(/orokin-catalyst/)
    expect(imageFor('Nothing Like This Exists')).toBeNull()
  })
  it('lists reward parts', () => {
    expect(rewardParts({ items: ['Forma'], countedItems: [{ count: 3, type: 'Fieldron' }], credits: 10000 }).map((p) => p.label)).toEqual([
      'Forma',
      '3x Fieldron',
      '10,000 Credits',
    ])
  })
})

describe('pictureAlias', () => {
  it('shows a Prime pack as its first Prime Warframe', () => {
    expect(pictureAlias('Hydroid Prime Pack')).toBe('Hydroid Prime')
    expect(pictureAlias('Axi A2 Relic')).toBe('Axi Relic')
    expect(pictureAlias('Sevagoth Prime Pack')).toBe('Sevagoth Prime')
    expect(pictureAlias('Prime Vault Ash Prime & Vauban Prime Dual Pack')).toBe('Ash Prime')
    expect(pictureAlias('Sevagoth & Gara Prime Accessories')).toBe('Sevagoth Prime')
    expect(pictureAlias('Prime Vault Sevagoth Hydroid Prime Dual Pack')).toBe('Sevagoth Prime')
    expect(pictureAlias('Prime Vault Navic Prime Sentinel Accessories')).toBe('Navic Prime')
  })
  it('shows relic packs as a relic and Kuva amounts as Kuva', () => {
    expect(pictureAlias('Radiant Requiem Relic Pack')).toBe('Axi Relic')
    expect(pictureAlias('10k Kuva')).toBe('Kuva')
    expect(pictureAlias('10,000 Kuva')).toBe('Kuva')
  })
  it('leaves ordinary items alone', () => {
    expect(pictureAlias('Forma Blueprint')).toBeNull()
    expect(pictureAlias('Hydroid Prime')).toBeNull()
  })
})
