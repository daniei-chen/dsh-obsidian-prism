// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NativeThemeTransition, type NativeThemePreference } from '../src/theme/client/runtime/native-theme-transition.ts'
import { NativeThemeToggle } from '../src/theme/client/ui/NativeThemeToggle.tsx'
import { normalizePrismSettings } from '../src/theme/shared/schema.ts'

const runtimes: NativeThemeTransition[] = []
function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>(done => { resolve = done })
  return { promise, resolve }
}
async function microtasks() { await act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve() }) }
function setup() {
  Object.defineProperty(document, 'hidden', { configurable: true, value: false })
  let preference: NativeThemePreference = 'light', allowed = true
  const writes = vi.fn((value: NativeThemePreference) => { preference = value })
  const effects: Array<{ finish: () => void; skipTransition: ReturnType<typeof vi.fn>; updateCallbackDone: Promise<void> }> = []
  const cancel = vi.fn()
  const animate = vi.fn(() => ({ cancel }) as unknown as Animation)
  Object.defineProperty(document.documentElement, 'animate', { configurable: true, value: animate })
  const start = vi.fn((update: () => void) => {
    const end = deferred(), updateCallbackDone = Promise.resolve().then(update)
    const skipTransition = vi.fn(() => end.resolve())
    effects.push({ finish: end.resolve, skipTransition, updateCallbackDone })
    return { ready: updateCallbackDone, updateCallbackDone, finished: end.promise, skipTransition } as ViewTransition
  })
  Object.defineProperty(document, 'startViewTransition', { configurable: true, value: start })
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false })))
  const runtime = new NativeThemeTransition({ doc: document, win: window,
    read: () => ({ preference, active: { colorScheme: preference === 'dark' ? 'dark' : 'light' } }),
    write: writes, animate: () => allowed,
  })
  runtimes.push(runtime)
  return { runtime, writes, start, effects, animate, cancel, disallow: () => { allowed = false } }
}
afterEach(() => {
  cleanup()
  for (const runtime of runtimes.splice(0)) runtime.dispose()
  vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals()
  delete (document as Partial<Document>).startViewTransition
  delete (document.documentElement as Partial<HTMLElement>).animate
  document.documentElement.removeAttribute('data-prism-theme-transition')
})

describe('upstream theme reveal over native preferences', () => {
  it('commits through the native setter and reveals the complete viewport with upstream timing', async () => {
    const { runtime, writes, effects, animate } = setup()
    const done = runtime.set('dark', { x: 20, y: 30 })
    await microtasks()
    expect(writes).toHaveBeenCalledExactlyOnceWith('dark')
    expect(animate).toHaveBeenCalledWith({ clipPath: [
      'circle(0px at 20px 30px)', `circle(${Math.hypot(window.innerWidth - 20, window.innerHeight - 30)}px at 20px 30px)`,
    ] }, { duration: 360, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', pseudoElement: '::view-transition-new(root)' })
    expect(document.documentElement.hasAttribute('data-prism-theme-transition')).toBe(true)
    effects[0].finish(); await done
    expect(document.documentElement.hasAttribute('data-prism-theme-transition')).toBe(false)
  })

  it.each(['motion', 'hidden', 'unsupported'] as const)('writes immediately without allocating transitions when %s blocks animation', async block => {
    const { runtime, writes, start, disallow } = setup()
    if (block === 'motion') disallow()
    if (block === 'hidden') Object.defineProperty(document, 'hidden', { configurable: true, value: true })
    if (block === 'unsupported') delete (document as Partial<Document>).startViewTransition
    await runtime.set('dark')
    expect(writes).toHaveBeenCalledExactlyOnceWith('dark'); expect(start).not.toHaveBeenCalled()
    expect(document.documentElement.hasAttribute('data-prism-theme-transition')).toBe(false)
  })

  it('persists System without animation when its resolved appearance is already current', async () => {
    const { runtime, writes, start } = setup()
    await runtime.set('system')
    expect(writes).toHaveBeenCalledExactlyOnceWith('system'); expect(start).not.toHaveBeenCalled()
  })

  it('keeps the last requested preference when a second toggle precedes the first browser callback', async () => {
    const { runtime, writes, effects } = setup()
    const first = runtime.toggle(), second = runtime.toggle()
    await microtasks()
    expect(writes.mock.calls.map(([value]) => value)).toEqual(['dark', 'light'])
    expect(effects[0].skipTransition).toHaveBeenCalledOnce()
    effects[1].finish(); await Promise.all([first, second])
    expect(document.documentElement.hasAttribute('data-prism-theme-transition')).toBe(false)
  })

  it('preserves an accepted preference and restores existing markers when unloaded before the browser update', async () => {
    const { runtime, writes, effects, animate } = setup()
    document.documentElement.setAttribute('data-prism-theme-transition', 'previous-owner')
    const done = runtime.set('dark')
    runtime.dispose(); await done
    expect(writes).toHaveBeenCalledExactlyOnceWith('dark')
    expect(effects[0].skipTransition).toHaveBeenCalledOnce(); expect(animate).not.toHaveBeenCalled()
    expect(document.documentElement.getAttribute('data-prism-theme-transition')).toBe('previous-owner')
    await runtime.set('light'); expect(writes).toHaveBeenCalledTimes(1)
  })

  it('falls back once if the browser cannot start a transition', async () => {
    const { runtime, writes, start } = setup()
    start.mockImplementationOnce(() => { throw new Error('Transition unavailable') })
    await runtime.set('dark')
    expect(writes).toHaveBeenCalledExactlyOnceWith('dark')
    expect(document.documentElement.hasAttribute('data-prism-theme-transition')).toBe(false)
  })

  it('does not swallow a native preference write failure or leave transition markers', async () => {
    const { runtime, writes } = setup()
    writes.mockImplementationOnce(() => { throw new Error('Native settings unavailable') })
    await expect(runtime.set('dark')).rejects.toThrow('Native settings unavailable')
    expect(document.documentElement.hasAttribute('data-prism-theme-transition')).toBe(false)
  })

  it('cancels a live reveal cleanly when performance or motion preference changes', async () => {
    const { runtime, writes, cancel, effects } = setup()
    const done = runtime.set('dark'); await microtasks()
    runtime.cancel(); await done
    expect(writes).toHaveBeenCalledExactlyOnceWith('dark'); expect(cancel).toHaveBeenCalledOnce()
    expect(effects[0].skipTransition).toHaveBeenCalledOnce()
    expect(document.documentElement.hasAttribute('data-prism-theme-transition')).toBe(false)
  })

  it.each(['before-update', 'after-update'] as const)('bounds a stalled browser transition to 900ms %s and ignores its late callback', async phase => {
    vi.useFakeTimers()
    const { runtime, writes, start, animate } = setup()
    const pending = deferred()
    let update!: () => void
    const skipTransition = vi.fn()
    start.mockImplementationOnce(callback => {
      update = callback
      if (phase === 'after-update') callback()
      return { ready: pending.promise, updateCallbackDone: phase === 'after-update' ? Promise.resolve() : pending.promise,
        finished: pending.promise, skipTransition } as ViewTransition
    })
    document.documentElement.setAttribute('data-prism-theme-transition', 'native-owner')
    let completed = false
    const done = runtime.set('dark').then(() => { completed = true })
    await vi.advanceTimersByTimeAsync(899)
    expect(completed).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(document.documentElement.getAttribute('data-prism-theme-transition')).toBe('native-owner')
    expect(completed).toBe(true)
    await done
    expect(writes).toHaveBeenCalledExactlyOnceWith('dark')
    expect(skipTransition).toHaveBeenCalledOnce()
    update(); pending.resolve(); await microtasks()
    expect(writes).toHaveBeenCalledOnce(); expect(animate).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('settles cancellation even if the browser never settles its promises', async () => {
    vi.useFakeTimers()
    const { runtime, start, writes } = setup()
    const pending = deferred(), skipTransition = vi.fn()
    start.mockImplementationOnce(() => ({ ready: pending.promise, updateCallbackDone: pending.promise,
      finished: pending.promise, skipTransition }) as ViewTransition)
    let completed = false
    const done = runtime.set('dark').then(() => { completed = true })
    runtime.cancel(); await microtasks()
    expect(completed).toBe(true)
    await done
    expect(writes).toHaveBeenCalledExactlyOnceWith('dark')
    expect(skipTransition).toHaveBeenCalledOnce(); expect(vi.getTimerCount()).toBe(0)
  })

  it('reports a native write failure from the watchdog and releases its timer and marker', async () => {
    vi.useFakeTimers()
    const { runtime, start, writes } = setup()
    const pending = deferred(), failure = new Error('Native write refused at deadline')
    writes.mockImplementationOnce(() => { throw failure })
    start.mockImplementationOnce(() => ({ ready: pending.promise, updateCallbackDone: pending.promise,
      finished: pending.promise, skipTransition: vi.fn() }) as ViewTransition)
    const rejected = expect(runtime.set('dark')).rejects.toBe(failure)
    await vi.advanceTimersByTimeAsync(900)
    await rejected
    expect(writes).toHaveBeenCalledExactlyOnceWith('dark')
    expect(document.documentElement.hasAttribute('data-prism-theme-transition')).toBe(false)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('retires the old deadline and callback when another preference supersedes a stalled update', async () => {
    vi.useFakeTimers()
    const { runtime, start, writes, effects } = setup()
    const pending = deferred()
    let oldUpdate!: () => void
    start.mockImplementationOnce(update => {
      oldUpdate = update
      return { ready: pending.promise, updateCallbackDone: pending.promise, finished: pending.promise,
        skipTransition: vi.fn() } as ViewTransition
    })
    const first = runtime.set('dark')
    await vi.advanceTimersByTimeAsync(450)
    const second = runtime.set('light')
    await microtasks()
    oldUpdate(); pending.resolve(); await first
    await vi.advanceTimersByTimeAsync(450)
    expect(document.documentElement.hasAttribute('data-prism-theme-transition')).toBe(true)
    expect(writes.mock.calls.map(([value]) => value)).toEqual(['dark', 'light'])
    effects[0].finish(); await second
    expect(document.documentElement.hasAttribute('data-prism-theme-transition')).toBe(false)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('skips a reveal when the document becomes hidden before browser readiness', async () => {
    const { runtime, animate, effects, writes } = setup()
    const done = runtime.set('dark')
    Object.defineProperty(document, 'hidden', { configurable: true, value: true })
    await microtasks()
    expect(animate).not.toHaveBeenCalled()
    expect(effects[0].skipTransition).toHaveBeenCalledOnce()
    await done
    expect(writes).toHaveBeenCalledExactlyOnceWith('dark')
  })

  it('contains a rejected browser finish while propagating the actual native write error', async () => {
    const { runtime, start, writes } = setup()
    const failure = new Error('Native write failed')
    writes.mockImplementationOnce(() => { throw failure })
    start.mockImplementationOnce(update => {
      const updateCallbackDone = Promise.resolve().then(update)
      return { ready: updateCallbackDone, updateCallbackDone, finished: updateCallbackDone, skipTransition: vi.fn() } as ViewTransition
    })
    await expect(runtime.set('dark')).rejects.toBe(failure)
    expect(writes).toHaveBeenCalledExactlyOnceWith('dark')
    expect(document.documentElement.hasAttribute('data-prism-theme-transition')).toBe(false)
  })
})

describe('native quick theme control', () => {
  function component(enabled = true) {
    const transition = { toggle: vi.fn(async () => {}), set: vi.fn(async () => {}) } as unknown as NativeThemeTransition
    const state = { settings: normalizePrismSettings({ enabled }), localeCode: 'en' }
    const useStore = ((selector: (value: unknown) => unknown) => selector(state)) as never
    const useNativeTheme = ((selector: (value: unknown) => unknown) => selector({ preference: 'light', active: { colorScheme: 'light' } })) as never
    const view = render(<NativeThemeToggle useStore={useStore} useNativeTheme={useNativeTheme} transition={transition} />)
    return { ...view, transition }
  }
  it('switches normally and restores System with right-click, then accepts keyboard activation', () => {
    const { getByRole, transition } = component()
    const button = getByRole('button', { name: /right-click or hold for System/ })
    fireEvent.click(button); expect(transition.toggle).toHaveBeenCalledOnce()
    fireEvent.contextMenu(button); expect(transition.set).toHaveBeenCalledWith('system', expect.any(Object))
    fireEvent.click(button, { detail: 0 }); expect(transition.toggle).toHaveBeenCalledTimes(2)
  })
  it('restores System after a 550ms hold without toggling again on release', async () => {
    vi.useFakeTimers()
    const { getByRole, transition } = component()
    const button = getByRole('button')
    fireEvent(button, new MouseEvent('pointerdown', { button: 0, bubbles: true }))
    await act(async () => { await vi.advanceTimersByTimeAsync(550) })
    fireEvent.pointerUp(button); fireEvent.click(button)
    expect(transition.set).toHaveBeenCalledOnce(); expect(transition.toggle).not.toHaveBeenCalled()
  })
  it('releases a pending long press on unmount and leaves no disabled-theme control', async () => {
    vi.useFakeTimers()
    const view = component()
    fireEvent(view.getByRole('button'), new MouseEvent('pointerdown', { button: 0, bubbles: true }))
    view.unmount(); await act(async () => { await vi.advanceTimersByTimeAsync(600) })
    expect(view.transition.set).not.toHaveBeenCalled()
    const off = component(false); expect(off.queryByRole('button')).toBeNull()
  })
})
