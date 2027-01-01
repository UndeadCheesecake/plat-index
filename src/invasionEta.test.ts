import { describe, expect, it } from 'vitest'
import { formatEta, invasionEtaMs } from './sections'

const H = 3_600_000
const start = Date.UTC(2026, 11, 14, 0)

describe('invasionEtaMs', () => {
  it('projects the average speed to the end, like the worldstate parser', () => {
    // 75% after 4h: moved 25 points, 25 to go, so 4h more.
    expect(invasionEtaMs({ activation: new Date(start).toISOString(), completion: 75 }, start + 4 * H)).toBeCloseTo(4 * H)
    // Defender side: 40% after 2h: moved 10, 40 to go, so 8h.
    expect(invasionEtaMs({ activation: new Date(start).toISOString(), completion: 40 }, start + 2 * H)).toBeCloseTo(8 * H)
  })
  it('runs Infestation invasions from 100 down to 0', () => {
    expect(invasionEtaMs({ activation: new Date(start).toISOString(), completion: 80, vsInfestation: true }, start + H)).toBeCloseTo(4 * H)
  })
  it('gives nothing when finished, too new or not moving', () => {
    expect(invasionEtaMs({ activation: new Date(start).toISOString(), completion: 75, completed: true }, start + H)).toBeNull()
    expect(invasionEtaMs({ activation: new Date(start).toISOString(), completion: 50.2 }, start + H)).toBeNull()
    expect(invasionEtaMs({ activation: new Date(start).toISOString(), completion: 60 }, start + 60_000)).toBeNull()
  })
  it('formats as a rough time left', () => {
    expect(formatEta(45 * 60_000)).toBe('~45m left')
    expect(formatEta(4 * H + 9 * 60_000)).toBe('~4h 9m left')
    expect(formatEta(50 * H)).toBe('~2d 2h left')
  })
})
