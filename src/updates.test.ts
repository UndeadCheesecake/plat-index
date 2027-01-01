import { describe, expect, it } from 'vitest'
import { noteLines, updateStatus, type UpdateInfo, type UpdateState } from './updates'

const info = (i: Partial<UpdateInfo>): UpdateInfo => ({ supported: true, reason: null, version: null, notes: null, ...i })
const state = (s: Partial<UpdateState>): UpdateState => ({ info: null, checking: false, error: null, ...s })

describe('updateStatus', () => {
  it('names the newer version', () => {
    expect(updateStatus(state({ info: info({ version: '1.2.0' }) }), '1.1.0')).toBe('Plat Index v1.2.0 is ready to install.')
  })
  it('keeps offering a found update after a later check fails', () => {
    expect(updateStatus(state({ info: info({ version: '1.2.0' }), error: 'offline' }), '1.1.0')).toContain('1.2.0')
  })
  it('does not claim to be up to date when the check failed', () => {
    expect(updateStatus(state({ info: info({}), error: 'offline' }), '1.1.0')).toContain("Couldn't check")
  })
  it('says why a copy cannot update itself', () => {
    expect(updateStatus(state({ info: info({ supported: false, reason: 'Only the AppImage updates itself.' }) }), '1.1.0')).toBe('Only the AppImage updates itself.')
  })
})

describe('noteLines', () => {
  it('drops dashes and blank lines', () => {
    expect(noteLines('- One\n\n* Two\nThree')).toEqual(['One', 'Two', 'Three'])
    expect(noteLines(null)).toEqual([])
  })
})
