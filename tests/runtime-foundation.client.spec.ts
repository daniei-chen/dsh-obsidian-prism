// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PrismFrameClock } from '../src/theme/client/runtime/frame-clock.ts'
import { UsageCollector } from '../src/theme/client/runtime/usage-collector.ts'
import { WallpaperController } from '../src/theme/client/runtime/wallpaper-controller.ts'
import { GhostSuggesterController } from '../src/theme/client/runtime/prompt-suggester.ts'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.head.replaceChildren()
  document.body.replaceChildren()
})

describe('Prism runtime foundation', () => {
  it('renders 60 frames on a 144 Hz display without dropping to a 48 Hz divisor', () => {
    const clock = new PrismFrameClock()
    const rendered: number[] = []
    for (let frame = 0; frame < 144; frame += 1) {
      const elapsed = clock.take(frame * 1000 / 144, '60')
      if (elapsed !== null) rendered.push(elapsed)
    }
    expect(rendered.length).toBeGreaterThanOrEqual(59)
    expect(rendered.length).toBeLessThanOrEqual(61)
    expect(rendered[0]).toBe(0)
    expect(clock.take(1000, 'native')).not.toBeNull()
    expect(clock.take(1001, 'native')).not.toBeNull()
    clock.reset()
    expect(clock.take(5000, '120')).toBe(0)
    expect(clock.take(5001, '120')).toBeNull()
    expect(clock.take(0, '120')).toBe(0)
  })

  it('aborts collection when disabled, ignores late data, and resumes once without duplicate subscriptions', async () => {
    const signals: AbortSignal[] = []
    const replies: Array<(value: unknown) => void> = []
    const list = vi.fn((_request: unknown, signal: AbortSignal) => {
      signals.push(signal)
      return new Promise((resolve) => { replies.push(resolve) })
    })
    const unsubscribe = vi.fn()
    const subscribe = vi.fn(() => unsubscribe)
    const collector = new UsageCollector({
      getConnection: () => ({ api: { sessions: { list } } }) as never,
      getSessions: () => ({ list: { subscribe, getSnapshot: () => ({ byId: {} }) } }) as never,
      getWorkspaces: () => undefined,
      storage: { getItem: () => null, setItem: vi.fn() },
    })
    collector.attach()
    collector.attach()
    expect(subscribe).toHaveBeenCalledTimes(1)
    const firstRun = collector.refresh()
    await vi.waitFor(() => { expect(list).toHaveBeenCalledTimes(1) })
    collector.setEnabled(false)
    expect(signals[0]?.aborted).toBe(true)
    expect(unsubscribe).toHaveBeenCalledTimes(1)
    await collector.refresh(true)
    expect(list).toHaveBeenCalledTimes(1)
    replies[0]?.({ result: { ok: true, value: { items: [{
      sessionId: 'stale', updatedAt: Date.now(),
      projections: { values: { tokenUsage: { outputTokens: 50 } } },
    }] } } })
    await firstRun
    expect(collector.getSnapshot().records).toEqual([])
    expect(collector.getSnapshot().loading).toBe(false)
    collector.setEnabled(true)
    collector.setEnabled(true)
    expect(subscribe).toHaveBeenCalledTimes(2)
    await vi.waitFor(() => { expect(list).toHaveBeenCalledTimes(2) })
    replies[1]?.({ result: { ok: true, value: { items: [] } } })
    await collector.refresh()
    collector.destroy()
    collector.setEnabled(true)
    expect(unsubscribe).toHaveBeenCalledTimes(2)
    expect(list).toHaveBeenCalledTimes(2)
  })

  it('cancels quota requests when disabled even when the provider ignores AbortSignal', async () => {
    let reply!: (value: null) => void
    let signal: AbortSignal | undefined
    const fetchSnapshot = vi.fn((nextSignal?: AbortSignal) => {
      signal = nextSignal
      return new Promise<null>((resolve) => { reply = resolve })
    })
    const collector = new UsageCollector({
      getConnection: () => undefined, getSessions: () => undefined, getWorkspaces: () => undefined,
      quotaProvider: { fetchSnapshot }, storage: { getItem: () => null, setItem: vi.fn() },
    })
    const pending = collector.refreshQuotas()
    collector.setEnabled(false)
    expect(signal?.aborted).toBe(true)
    reply(null)
    await pending
    await collector.refreshQuotas()
    expect(fetchSnapshot).toHaveBeenCalledTimes(1)
    expect(collector.getSnapshot().quotaLoading).toBe(false)
    collector.destroy()
  })

  it('does not reactivate wallpaper or suggestions when a boot response arrives after teardown', async () => {
    const flags = document.createElement('meta')
    flags.name = 'dsh-prism-boot-flags'
    flags.content = JSON.stringify({ wallpaperEnabled: true, suggesterEnabled: true })
    document.head.appendChild(flags)
    const replies: Array<(value: Response) => void> = []
    const signals: AbortSignal[] = []
    vi.spyOn(globalThis, 'fetch').mockImplementation((_url, init) => {
      signals.push(init?.signal as AbortSignal)
      return new Promise((resolve) => { replies.push(resolve) })
    })
    const wallpaper = new WallpaperController({ enabled: false })
    const suggestions = new GhostSuggesterController({
      enabled: false, localeCode: 'en', getSessionId: () => undefined, isStreaming: () => false,
    })
    const observe = vi.spyOn(MutationObserver.prototype, 'observe')
    const pending = [wallpaper.syncFromHostIfBootFlagEnabled(), suggestions.syncFromHostIfBootFlagEnabled()]
    wallpaper.destroy()
    suggestions.destroy()
    expect(signals).toHaveLength(2)
    expect(signals.every(signal => signal.aborted)).toBe(true)
    replies[0]?.(new Response(JSON.stringify({ enabled: true, mediaPath: '/image.png' })))
    replies[1]?.(new Response(JSON.stringify({ enabled: true })))
    await Promise.all(pending)
    expect(document.querySelector('[data-testid="prism-wallpaper-root"]')).toBeNull()
    expect(observe).not.toHaveBeenCalled()
  })

  it('keeps the active wallpaper blob URL alive until replacement or teardown', async () => {
    const createObjectURL = vi.fn(() => 'blob:active-wallpaper')
    const revokeObjectURL = vi.fn()
    vi.stubGlobal('URL', class extends URL {
      static override createObjectURL = createObjectURL
      static override revokeObjectURL = revokeObjectURL
    })
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(new Blob(['image'], { type: 'image/png' })))
    const wallpaper = new WallpaperController({ enabled: false })
    wallpaper.configure({ enabled: true, mediaPath: '/wallpaper.png', mediaKind: 'image' })
    await vi.waitFor(() => { expect(document.querySelector('img')?.src).toBe('blob:active-wallpaper') })
    expect(revokeObjectURL).not.toHaveBeenCalled()
    wallpaper.destroy()
    expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:active-wallpaper')
  })
})
