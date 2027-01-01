import { describe, expect, it } from 'vitest'
import { fixItemName } from './itemNames'

describe('fixItemName', () => {
  it('turns internal frame names into real ones', () => {
    expect(fixItemName('Sentient Chassis Component')).toBe('Caliban Chassis Blueprint')
    expect(fixItemName('Sentient Helmet Component')).toBe('Caliban Neuroptics Blueprint')
    expect(fixItemName('Sentient Systems')).toBe('Caliban Systems Blueprint')
    expect(fixItemName('Sentient Blueprint')).toBe('Caliban Blueprint')
    expect(fixItemName('SentientChassisComponent')).toBe('Caliban Chassis Blueprint')
    expect(fixItemName('/Lotus/StoreItems/Types/Recipes/WarframeRecipes/SentientSystemsComponent')).toBe('Caliban Systems Blueprint')
    expect(fixItemName('2x Glass Chassis Blueprint')).toBe('2x Gara Chassis Blueprint')
  })
  it('leaves real names alone', () => {
    expect(fixItemName('Gara Chassis Blueprint')).toBe('Gara Chassis Blueprint')
    expect(fixItemName('Orokin Catalyst Blueprint')).toBe('Orokin Catalyst Blueprint')
    expect(fixItemName('Volt Neuroptics Blueprint')).toBe('Volt Neuroptics Blueprint')
    expect(fixItemName('Sentient Core')).toBe('Sentient Core')
  })
})

describe('expandThousands', () => {
  it('writes k amounts out in full', async () => {
    const { expandThousands, fixItemName } = await import('./itemNames')
    expect(expandThousands('10k Kuva')).toBe('10,000 Kuva')
    expect(expandThousands('2.5K Credits')).toBe('2,500 Credits')
    expect(expandThousands('10,000 Kuva')).toBe('10,000 Kuva')
    expect(expandThousands('Kuva Kohm')).toBe('Kuva Kohm')
    expect(fixItemName('10k Kuva')).toBe('10,000 Kuva')
  })
})
