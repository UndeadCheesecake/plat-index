import { beforeEach, describe, expect, it, vi } from 'vitest'

// The chime must never go through the page's own <audio> on Linux unless the shell says it is safe:
// in 0.8.6 that path crashed WebKit's page process and left a grey window.

const invoke = vi.fn()
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...args: unknown[]) => invoke(...args) }))

const played: string[] = []
class FakeAudio {
  currentTime = 0
  constructor(public src: string) {}
  play() {
    played.push(this.src)
    return Promise.resolve()
  }
}

async function load(inApp: boolean) {
  vi.resetModules()
  const store = new Map<string, string>()
  const classes = new Set<string>()
  const g = globalThis as Record<string, unknown>
  g.window = { ...(inApp ? { __TAURI_INTERNALS__: {} } : {}), addEventListener: () => undefined }
  g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) }
  g.document = { hidden: false, addEventListener: () => undefined, documentElement: { classList: { toggle: (c: string, on: boolean) => (on ? classes.add(c) : classes.delete(c)) } } }
  g.Audio = FakeAudio
  return { mod: await import('./system'), classes }
}

const flush = () => new Promise((r) => setTimeout(r, 0))

describe('chime', () => {
  beforeEach(() => {
    invoke.mockReset()
    played.length = 0
  })
  it('lets the desktop play it when the shell can', async () => {
    invoke.mockResolvedValue('native')
    const { mod } = await load(true)
    mod.playChimeSafely()
    await flush()
    expect(invoke).toHaveBeenCalledWith('play_chime')
    expect(played).toEqual([])
  })
  it('plays it in the page only when the shell answers webview', async () => {
    invoke.mockResolvedValue('webview')
    const { mod } = await load(true)
    mod.playChimeSafely()
    await flush()
    expect(played).toEqual(['/chime.wav'])
  })
  it('stays silent, without touching the page audio, when the shell has no way to play it', async () => {
    invoke.mockImplementation((cmd: string) => (cmd === 'play_chime' ? Promise.reject('no sound player found') : Promise.resolve()))
    const { mod } = await load(true)
    mod.playChimeSafely()
    await flush()
    await flush()
    expect(played).toEqual([])
    expect(invoke).toHaveBeenCalledWith('log_event', expect.objectContaining({ level: 'warn', area: 'media' }))
  })
  it('uses page audio outside the app (browser preview)', async () => {
    const { mod } = await load(false)
    mod.playChimeSafely()
    expect(played).toEqual(['/chime.wav'])
    expect(invoke).not.toHaveBeenCalled()
  })
})

describe('Gaming Mode', () => {
  it('is stored, sets the page class and tells listeners', async () => {
    invoke.mockResolvedValue(undefined)
    const { mod, classes } = await load(true)
    expect(mod.isGamingMode()).toBe(false)
    const seen = vi.fn()
    const off = mod.onGamingModeChange(seen)
    mod.setGamingMode(true)
    expect(mod.isGamingMode()).toBe(true)
    expect(classes.has('gaming')).toBe(true)
    expect(seen).toHaveBeenCalledTimes(1)
    off()
    mod.setGamingMode(false)
    expect(classes.has('gaming')).toBe(false)
    expect(seen).toHaveBeenCalledTimes(1)
  })
})
