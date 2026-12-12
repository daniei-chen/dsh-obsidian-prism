// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { WallpaperThemePause } from '../src/theme/client/runtime/wallpaper-theme-pause.ts'

const pauses: WallpaperThemePause[] = []
async function flush() { for (let index = 0; index < 10; index++) await Promise.resolve() }
function setup() {
  vi.useFakeTimers()
  document.documentElement.setAttribute('data-ag-prism-wallpaper', 'on')
  let enabled = true, light = true, revision = 0
  let config: Record<string, unknown> = { enabled: true, pauseOnLightTheme: true, revision: 'initial', artwork: 'kept', opacity: 0.37 }
  const edit = vi.fn(async (build: (state: Record<string, unknown>) => Record<string, unknown> | undefined, wanted: () => boolean) => {
    if (!wanted()) return undefined
    const patch = build(config)
    if (!patch) return undefined
    const saved = `revision-${++revision}`
    config = { ...config, ...patch, revision: saved }
    return saved
  })
  const restoreTheme = vi.fn(async () => {}), error = vi.fn()
  const runtime = new WallpaperThemePause({ doc: document, enabled: () => enabled, isLightPreference: () => light,
    edit, restoreTheme, copy: () => ({ paused: 'Wallpaper paused', restore: 'Restore wallpaper' }), error })
  pauses.push(runtime)
  return { runtime, edit, restoreTheme, error, config: () => config, patch: (patch: Record<string, unknown>) => { config = { ...config, ...patch } },
    disable: () => { enabled = false }, leaveLight: () => { light = false } }
}
const restore = () => document.querySelector<HTMLButtonElement>('[data-testid="prism-wallpaper-theme-restore"]')!
afterEach(() => {
  for (const runtime of pauses.splice(0)) runtime.clear()
  document.body.replaceChildren(); document.documentElement.removeAttribute('data-ag-prism-wallpaper')
  vi.useRealTimers(); vi.restoreAllMocks()
})

describe('native wallpaper theme pause revision and lifetime', () => {
  it('pauses only opted-in live wallpaper on explicit Light and restores the previous native preference', async () => {
    const state = setup()
    state.runtime.onThemeCommit('light', 'system'); await flush()
    expect(state.config()).toMatchObject({ enabled: false, artwork: 'kept', opacity: 0.37 })
    expect(document.querySelector('[role="status"]')?.textContent).toBe('Wallpaper paused')
    restore().click(); restore().click(); await flush()
    expect(state.edit).toHaveBeenCalledTimes(2)
    expect(state.config()).toMatchObject({ enabled: true, artwork: 'kept', opacity: 0.37 })
    expect(state.restoreTheme).toHaveBeenCalledExactlyOnceWith('system')
    expect(restore()).toBeNull(); expect(vi.getTimerCount()).toBe(0)
  })

  it.each(['disabled', 'not-live', 'not-opted-in', 'dark', 'system'] as const)('does not pause wallpaper for %s', async reason => {
    const state = setup()
    if (reason === 'disabled') state.disable()
    if (reason === 'not-live') document.documentElement.removeAttribute('data-ag-prism-wallpaper')
    if (reason === 'not-opted-in') state.patch({ pauseOnLightTheme: false })
    state.runtime.onThemeCommit(reason === 'dark' || reason === 'system' ? reason : 'light', 'dark'); await flush()
    expect(state.config().enabled).toBe(true); expect(restore()).toBeNull()
    expect(state.restoreTheme).not.toHaveBeenCalled()
  })

  it('expires the action at six seconds and invalidates a detached restore button', async () => {
    const state = setup()
    state.runtime.onThemeCommit('light', 'dark'); await flush()
    const button = restore()
    await vi.advanceTimersByTimeAsync(5999); expect(restore()).toBe(button)
    await vi.advanceTimersByTimeAsync(1); expect(restore()).toBeNull()
    button.click(); await flush()
    expect(state.edit).toHaveBeenCalledOnce(); expect(state.restoreTheme).not.toHaveBeenCalled()
  })

  it.each(['revision', 'enabled', 'pauseOnLightTheme'] as const)('does not overwrite newer wallpaper state after %s changes', async field => {
    const state = setup()
    state.runtime.onThemeCommit('light', 'dark'); await flush()
    state.patch({ [field]: field === 'revision' ? 'newer-revision' : field === 'enabled' })
    const before = { ...state.config() }
    restore().click(); await flush()
    expect(state.config()).toEqual(before); expect(state.restoreTheme).not.toHaveBeenCalled()
    expect(restore()).toBeNull()
  })

  it.each(['clear', 'disable', 'leave-light'] as const)('ignores an obsolete pause response after %s', async reason => {
    const state = setup()
    let complete!: (revision: string) => void
    state.edit.mockImplementationOnce(() => new Promise(resolve => { complete = resolve }))
    state.runtime.onThemeCommit('light', 'dark')
    if (reason === 'clear') state.runtime.clear()
    if (reason === 'disable') state.disable()
    if (reason === 'leave-light') state.leaveLight()
    complete('old-pause'); await flush()
    expect(restore()).toBeNull(); expect(vi.getTimerCount()).toBe(0)
  })

  it('does not restore the native theme after a stale asynchronous restore result', async () => {
    const state = setup()
    state.runtime.onThemeCommit('light', 'dark'); await flush()
    let complete!: (revision: string) => void
    state.edit.mockImplementationOnce(() => new Promise(resolve => { complete = resolve }))
    restore().click()
    state.runtime.onThemeCommit('dark', 'light')
    complete('obsolete-restore'); await flush()
    expect(state.restoreTheme).not.toHaveBeenCalled(); expect(restore()).toBeNull()
  })

  it('reports a save failure without displaying an unconfirmed restore action', async () => {
    const state = setup(), failure = new Error('Wallpaper save failed')
    state.edit.mockRejectedValueOnce(failure)
    state.runtime.onThemeCommit('light', 'dark'); await flush()
    expect(state.error).toHaveBeenCalledExactlyOnceWith(failure)
    expect(restore()).toBeNull(); expect(vi.getTimerCount()).toBe(0)
  })
})
