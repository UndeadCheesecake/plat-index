import { describe, expect, it } from 'vitest'
import pkg from '../package.json'
import { RELEASES, compareVersions, releaseFor, releasesToShow, type ReleaseNote } from './whatsNew'

const note = (version: string): ReleaseNote => ({ version, greeting: '', items: [], signoff: '' })
const LIST = ['0.8.12', '0.9.0', '0.9.1', '0.9.10', '0.10.0'].map(note)
const versions = (r: ReleaseNote[]) => r.map((n) => n.version)

describe('compareVersions', () => {
  it('compares each number, not the text', () => {
    expect(compareVersions('0.9.10', '0.9.9')).toBe(1)
    expect(compareVersions('0.10.0', '0.9.10')).toBe(1)
    expect(compareVersions('0.9.0', '0.9')).toBe(0)
    expect(compareVersions('0.8.12', '0.9.0')).toBe(-1)
  })
})

describe('releasesToShow', () => {
  it('shows every version after the one last seen, newest first, up to the running one', () => {
    expect(versions(releasesToShow('0.9.0', '0.9.10', true, LIST))).toEqual(['0.9.10', '0.9.1'])
  })
  it('shows nothing once the running version was seen', () => {
    expect(releasesToShow('0.9.1', '0.9.1', true, LIST)).toEqual([])
  })
  it('keeps to the newest three after a long gap', () => {
    expect(versions(releasesToShow('0.8.0', '0.10.0', true, LIST))).toEqual(['0.10.0', '0.9.10', '0.9.1'])
  })
  it('shows only the running version to an existing install with no record', () => {
    expect(versions(releasesToShow(null, '0.9.1', true, LIST))).toEqual(['0.9.1'])
  })
  it('skips a fresh install', () => {
    expect(releasesToShow(null, '0.9.1', false, LIST)).toEqual([])
  })
})

describe('RELEASES', () => {
  it("has Glenn's notes for the version in package.json", () => {
    expect(releaseFor(pkg.version)?.items.length).toBeGreaterThan(0)
  })
  it('lists each version once', () => {
    expect(new Set(RELEASES.map((r) => r.version)).size).toBe(RELEASES.length)
  })
})
