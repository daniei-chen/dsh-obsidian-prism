// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { WallpaperThemePause } from '../src/theme/client/runtime/wallpaper-theme-pause.ts'
import { WallpaperHudController } from '../src/theme/client/runtime/wallpaper-hud.ts'
import { createPrismSettingsMutationLane } from '../src/theme/client/runtime/settings-mutation-lane.ts'

const pauses: WallpaperThemePause[] = []
const cleanups: Array<() => void> = []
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
function setupHudRestore() {
  const state = setup()
  const lane = createPrismSettingsMutationLane()
  const hud = new WallpaperHudController({ doc: document, win: window, lane, confirm: vi.fn(), preview: vi.fn(), errorText: () => 'Save failed' })
  cleanups.push(() => { hud.destroy(); lane.dispose() })
  const request = vi.fn(async (_url: string, init: RequestInit) => {
    const { action, params } = JSON.parse(String(init.body))
    if (action === 'set-config') state.patch({ ...params, revision: params.enabled ? 'restored' : 'paused' })
    return Response.json({ ok: true, ...state.config() })
  })
  vi.stubGlobal('fetch', request)
  // Create the paused revision with the fixture, then exercise the real restore path.
  state.runtime.onThemeCommit('light', 'dark')
  state.edit.mockImplementation((build, wanted) => hud.editIf(build, wanted))
  return { ...state, request, lane, hud }
}
afterEach(() => {
  for (const runtime of pauses.splice(0)) runtime.clear()
  for (const cleanup of cleanups.splice(0)) cleanup()
  document.body.replaceChildren(); document.documentElement.removeAttribute('data-ag-prism-wallpaper')
  vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals()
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

  it('counts only unhovered time over repeated visits, with the Dock minimum on late re-entry', async () => {
    const state = setup()
    state.runtime.onThemeCommit('light', 'dark'); await flush()
    const button = restore(), toast = button.parentElement!
    await vi.advanceTimersByTimeAsync(2000)
    toast.dispatchEvent(new MouseEvent('mouseenter'))
    await vi.advanceTimersByTimeAsync(9000)
    expect(restore()).toBe(button)
    toast.dispatchEvent(new MouseEvent('mouseleave'))
    await vi.advanceTimersByTimeAsync(3800)
    expect(restore()).toBe(button)
    toast.dispatchEvent(new MouseEvent('mouseenter'))
    await vi.advanceTimersByTimeAsync(1000)
    toast.dispatchEvent(new MouseEvent('mouseleave'))
    await vi.advanceTimersByTimeAsync(799); expect(restore()).toBe(button)
    await vi.advanceTimersByTimeAsync(1); expect(restore()).toBeNull()
    expect(state.edit).toHaveBeenCalledOnce()
  })

  it.each(['focus', 'hover'] as const)('resumes once after the final %s leaves, ignoring duplicate events', async last => {
    const state = setup()
    state.runtime.onThemeCommit('light', 'dark'); await flush()
    const button = restore(), toast = button.parentElement!
    await vi.advanceTimersByTimeAsync(2500)
    toast.dispatchEvent(new Event('pointerenter'))
    toast.dispatchEvent(new MouseEvent('mouseenter'))
    await vi.advanceTimersByTimeAsync(1000)
    button.focus()
    toast.dispatchEvent(new Event('pointerleave'))
    if (last === 'focus') toast.dispatchEvent(new MouseEvent('mouseleave'))
    else button.blur()
    // jsdom schedules selectionchange via a zero-delay timer on focus and blur.
    await vi.advanceTimersByTimeAsync(0)
    expect(vi.getTimerCount()).toBe(0)
    await vi.advanceTimersByTimeAsync(9000)
    expect(restore()).toBe(button)
    if (last === 'focus') button.blur()
    else toast.dispatchEvent(new MouseEvent('mouseleave'))
    await vi.advanceTimersByTimeAsync(500)
    toast.dispatchEvent(new MouseEvent('mouseleave'))
    expect(vi.getTimerCount()).toBe(1)
    await vi.advanceTimersByTimeAsync(2999); expect(restore()).toBe(button)
    await vi.advanceTimersByTimeAsync(1); expect(restore()).toBeNull()
  })

  it.each(['pointerleave', 'pointercancel'])('keeps a second touch active after %s and duplicate exits', async exit => {
    const state = setup()
    state.runtime.onThemeCommit('light', 'dark'); await flush()
    const button = restore(), toast = button.parentElement!
    const send = (type: string, pointerId: number) => toast.dispatchEvent(new PointerEvent(type, { pointerId, pointerType: 'touch' }))
    await vi.advanceTimersByTimeAsync(2000)
    send('pointerenter', 11); send('pointerenter', 22)
    send(exit, 11); send('pointerleave', 11)
    await vi.advanceTimersByTimeAsync(9000)
    expect(restore()).toBe(button)
    send('pointerleave', 22)
    await vi.advanceTimersByTimeAsync(3999); expect(restore()).toBe(button)
    await vi.advanceTimersByTimeAsync(1); expect(restore()).toBeNull()
  })

  it('keeps keyboard focus through a long pause and still respects a peer revision on restore', async () => {
    const state = setup()
    state.runtime.onThemeCommit('light', 'system'); await flush()
    const button = restore()
    button.focus()
    await vi.advanceTimersByTimeAsync(12000)
    expect(document.activeElement).toBe(button)
    state.patch({ revision: 'peer', opacity: 0.61 })
    button.click(); await flush()
    expect(state.config()).toMatchObject({ revision: 'peer', enabled: false, opacity: 0.61 })
    expect(state.restoreTheme).not.toHaveBeenCalled()
    expect(state.error).not.toHaveBeenCalled()
    expect(restore()).toBeNull(); expect(vi.getTimerCount()).toBe(0)
  })

  it('detaches paused handlers and prevents stale clicks and leave events from clearing a replacement', async () => {
    const state = setup()
    state.runtime.onThemeCommit('light', 'dark'); await flush()
    const old = restore(), toast = old.parentElement!
    toast.dispatchEvent(new Event('pointerenter'))
    old.focus()
    state.runtime.clear(); state.runtime.clear()
    await vi.advanceTimersByTimeAsync(0)
    expect(toast.isConnected).toBe(false); expect(vi.getTimerCount()).toBe(0)
    state.patch({ enabled: true })
    state.runtime.onThemeCommit('light', 'system'); await flush()
    const current = restore()
    current.focus()
    old.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
    toast.dispatchEvent(new Event('pointercancel'))
    old.click()
    await vi.advanceTimersByTimeAsync(0)
    expect(vi.getTimerCount()).toBe(0)
    await vi.advanceTimersByTimeAsync(10000)
    expect(restore()).toBe(current)
    current.click(); await flush()
    expect(state.restoreTheme).toHaveBeenCalledExactlyOnceWith('system')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('does not restart expiry while the restore write is still awaiting confirmation', async () => {
    const state = setup()
    state.runtime.onThemeCommit('light', 'dark'); await flush()
    const button = restore(), toast = button.parentElement!
    let finish!: (revision: string) => void
    state.edit.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    toast.dispatchEvent(new MouseEvent('mouseenter'))
    button.focus(); button.click()
    toast.dispatchEvent(new MouseEvent('mouseleave'))
    button.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
    await vi.advanceTimersByTimeAsync(10000)
    expect(restore()).toBe(button); expect(button.disabled).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
    finish('restored'); await flush()
    expect(state.restoreTheme).toHaveBeenCalledExactlyOnceWith('dark')
    expect(restore()).toBeNull()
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

  it.each(['pause', 'restore', 'theme'])('ignores a late %s rejection after clear', async phase => {
    const state = setup()
    const pending = Promise.withResolvers<never>()
    if (phase === 'pause') state.edit.mockReturnValueOnce(pending.promise)
    state.runtime.onThemeCommit('light', 'dark'); await flush()
    if (phase !== 'pause') {
      if (phase === 'theme') state.restoreTheme.mockReturnValueOnce(pending.promise)
      else state.edit.mockReturnValueOnce(pending.promise)
      restore().click(); await flush()
    }
    state.runtime.clear()
    pending.reject(new DOMException('Disposed', 'AbortError')); await flush()
    expect(state.error).not.toHaveBeenCalled()
    expect(restore()).toBeNull(); expect(vi.getTimerCount()).toBe(0)
  })

  it('reports a native theme failure once and dismisses the pending action', async () => {
    const state = setup(), failure = new Error('Theme write failed')
    state.runtime.onThemeCommit('light', 'dark'); await flush()
    state.restoreTheme.mockRejectedValueOnce(failure)
    restore().click(); await flush()
    expect(state.error).toHaveBeenCalledExactlyOnceWith(failure)
    expect(restore()).toBeNull(); expect(vi.getTimerCount()).toBe(0)
  })

  it.each(['failed', 'committed', 'conflict'])('reconciles a %s HUD restore without retrying the write', async outcome => {
    const state = setupHudRestore(); await flush()
    const failure = new Error('Disconnected')
    state.request.mockResolvedValueOnce(Response.json({ ok: true, ...state.config() }))
      .mockImplementationOnce(async (_, init) => {
        if (outcome === 'conflict') return Response.json({ ...state.config(), ok: false, code: 'settings-conflict', revision: 'peer' })
        if (outcome === 'committed') {
          const { params } = JSON.parse(String(init.body))
          state.patch({ enabled: true, revision: 'restored', lastMutationId: params.mutationId })
        }
        throw failure
      })
    restore().click(); await vi.advanceTimersByTimeAsync(0)
    const actions = state.request.mock.calls.map(([, init]) => JSON.parse(String(init.body)).action)
    expect(actions.filter(action => action === 'set-config')).toHaveLength(1)
    if (outcome === 'failed') {
      expect(state.error).toHaveBeenCalledOnce()
      expect(state.error.mock.calls[0]?.[0]).toMatchObject({ name: 'PrismApiError', code: 'offline', cause: failure })
    } else expect(state.error).not.toHaveBeenCalled()
    if (outcome === 'committed') expect(state.restoreTheme).toHaveBeenCalledExactlyOnceWith('dark')
    else expect(state.restoreTheme).not.toHaveBeenCalled()
    expect(restore()).toBeNull()
  })

  it('times out a queued restore before it can send a late mutation', async () => {
    const state = setupHudRestore(); await flush()
    let release!: () => void
    const barrier = new Promise<void>(resolve => { release = resolve })
    void state.lane.run(() => barrier)
    const writesBefore = state.request.mock.calls.filter(([, init]) => JSON.parse(String(init.body)).action === 'set-config').length
    restore().click()
    await vi.advanceTimersByTimeAsync(15_000)
    expect(restore()).toBeNull()
    expect(state.error).toHaveBeenCalledOnce()
    expect(state.error.mock.calls[0][0]).toMatchObject({ name: 'TimeoutError' })
    release(); await flush()
    expect(state.request.mock.calls.filter(([, init]) => JSON.parse(String(init.body)).action === 'set-config')).toHaveLength(writesBefore)
    expect(state.config().enabled).toBe(false)
    expect(state.restoreTheme).not.toHaveBeenCalled()
  })

  it('keeps HUD disposal during restore refresh out of the error callback', async () => {
    const state = setupHudRestore(); await flush()
    state.request.mockImplementationOnce(async (_url, init) => new Promise<Response>((_, reject) => {
      init.signal?.addEventListener('abort', () => reject(new DOMException('Disposed', 'AbortError')), { once: true })
    }))
    restore().click(); await flush()
    // Keep the pause action otherwise current: HUD lifetime cancellation itself
    // must not be surfaced as a restore failure.
    state.hud.destroy(); state.lane.dispose()
    await flush()
    expect(state.error).not.toHaveBeenCalled()
    expect(restore()).toBeNull(); expect(state.restoreTheme).not.toHaveBeenCalled()
  })

  it('reports a save failure without displaying an unconfirmed restore action', async () => {
    const state = setup(), failure = new Error('Wallpaper save failed')
    state.edit.mockRejectedValueOnce(failure)
    state.runtime.onThemeCommit('light', 'dark'); await flush()
    expect(state.error).toHaveBeenCalledExactlyOnceWith(failure)
    expect(restore()).toBeNull(); expect(vi.getTimerCount()).toBe(0)
  })
})
