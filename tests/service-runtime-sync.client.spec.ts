// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { createPrismServiceRuntimeSync } from '../src/theme/client/runtime/service-runtime-sync.ts'

describe('service runtime synchronization', () => {
  it('coalesces foreground refreshes but supersedes a read after a named peer mutation', async () => {
    const pending: Array<{ signal: AbortSignal; resolve: (state: string) => void }> = []
    const read = vi.fn((_area, signal) => new Promise<string>(resolve => pending.push({ signal, resolve })))
    const apply = vi.fn()
    const sync = createPrismServiceRuntimeSync({ read, apply })
    sync.refresh(); sync.refresh(); sync.refresh()
    expect(read).toHaveBeenCalledTimes(3)
    sync.refresh(['thought'])
    expect(read).toHaveBeenCalledTimes(4)
    expect(pending[0]!.signal.aborted).toBe(true)
    pending[0]!.resolve('stale'); pending[3]!.resolve('new')
    await vi.waitFor(() => expect(apply).toHaveBeenCalledExactlyOnceWith('thought', 'new'))
    sync.dispose()
    expect(pending[1]!.signal.aborted).toBe(true)
    expect(pending[2]!.signal.aborted).toBe(true)
  })
  it('applies peer settings without a settings panel, but never overwrites a newer local confirmation', async () => {
    const waiting: Array<(state: string) => void> = []
    const signals: AbortSignal[] = []
    const read = vi.fn((_area: string, signal: AbortSignal) => {
      signals.push(signal)
      return new Promise<string>(resolve => { waiting.push(resolve) })
    })
    const apply = vi.fn()
    const sync = createPrismServiceRuntimeSync({ read, apply })
    sync.refresh(['wallpaper', 'wallpaper'])
    expect(read).toHaveBeenCalledTimes(1)
    waiting[0]!('peer path')
    await Promise.resolve()
    expect(apply).toHaveBeenLastCalledWith('wallpaper', 'peer path')
    sync.refresh(['wallpaper'])
    sync.confirmed('wallpaper')
    expect(signals[1]!.aborted).toBe(true)
    waiting[1]!('old path')
    await Promise.resolve()
    expect(apply).toHaveBeenCalledTimes(1)
    sync.refresh(['thought'])
    sync.dispose()
    waiting[2]!('late translation flags')
    await Promise.resolve()
    expect(signals[2]!.aborted).toBe(true)
    expect(apply).toHaveBeenCalledTimes(1)
  })

  it('keeps the confirmed runtime after a failed refresh and can retry on foreground return', async () => {
    const read = vi.fn().mockRejectedValueOnce(new Error('host unavailable')).mockResolvedValue('fresh')
    const apply = vi.fn()
    const sync = createPrismServiceRuntimeSync({ read, apply })
    sync.refresh(['suggester'])
    await vi.waitFor(() => { expect(read).toHaveBeenCalledTimes(1) })
    expect(apply).not.toHaveBeenCalled()
    sync.refresh(['suggester'])
    await vi.waitFor(() => { expect(apply).toHaveBeenCalledWith('suggester', 'fresh') })
    sync.dispose()
    sync.refresh()
    expect(read).toHaveBeenCalledTimes(2)
  })

  it('preserves translated content and media when foreground refresh sees the same saved revision', async () => {
    const read = vi.fn().mockResolvedValue({ revision: 'saved-2' })
    const apply = vi.fn()
    const sync = createPrismServiceRuntimeSync({ read, apply, version: state => state.revision })
    sync.confirmed('thought', 'saved-2')
    sync.refresh(['thought'])
    await Promise.resolve()
    expect(apply).not.toHaveBeenCalled()
    read.mockResolvedValue({ revision: 'saved-3' })
    sync.refresh(['thought'])
    await vi.waitFor(() => { expect(apply).toHaveBeenCalledTimes(1) })
    sync.dispose()
  })
})
