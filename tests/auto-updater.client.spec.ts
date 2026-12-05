// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createPrismAutoUpdater } from '../src/theme/client/runtime/auto-updater.ts'

afterEach(() => { vi.useRealTimers() })
function fixture() {
  vi.useFakeTimers()
  let idle = true
  const actions = {
    check: vi.fn(async () => ({ candidate: { version: 'v0.0.5', downloadUrl: 'https://example.test/plugin.tgz' }, pendingVersion: null, managed: true })),
    install: vi.fn(async () => ({ restartRequired: true })),
    getOperation: () => null,
  }
  const onError = vi.fn()
  const updater = createPrismAutoUpdater({ actions, canInstall: () => idle, onError })
  return { actions, updater, onError, busy: (value: boolean) => { idle = !value } }
}

describe('opt-in idle native update policy', () => {
  it('has no disabled probes and waits for an idle visible window, without restarting', async () => {
    const f = fixture()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(f.actions.check).not.toHaveBeenCalled()
    f.busy(true); f.updater.configure(true)
    await vi.advanceTimersByTimeAsync(5_000)
    expect(f.actions.check).not.toHaveBeenCalled()
    f.busy(false)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(f.actions.install).toHaveBeenCalledExactlyOnceWith('v0.0.5', expect.any(Function))
    await vi.advanceTimersByTimeAsync(60_000)
    expect(f.actions.check).toHaveBeenCalledOnce()
    f.updater.dispose()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('does not install after opt-out during discovery or during a newly started turn', async () => {
    const f = fixture()
    let resolve!: (value: Awaited<ReturnType<typeof f.actions.check>>) => void
    f.actions.check.mockImplementationOnce(() => new Promise(accept => { resolve = accept }))
    f.updater.configure(true)
    await vi.advanceTimersByTimeAsync(5_000)
    f.updater.configure(false)
    resolve({ candidate: { version: 'v0.0.5', downloadUrl: 'https://example.test/a' }, pendingVersion: null, managed: true })
    await vi.advanceTimersByTimeAsync(0)
    expect(f.actions.install).not.toHaveBeenCalled()
    f.updater.configure(true)
    f.actions.check.mockImplementationOnce(async () => { f.busy(true); return { candidate: { version: 'v0.0.5', downloadUrl: '' }, pendingVersion: null, managed: true } })
    await vi.advanceTimersByTimeAsync(5_000)
    expect(f.actions.install).not.toHaveBeenCalled()
    f.updater.dispose()
  })

  it('backs off failed installs and cancels all listeners/timers on disposal', async () => {
    const f = fixture()
    f.actions.install.mockRejectedValueOnce(new Error('offline'))
    f.updater.configure(true)
    await vi.advanceTimersByTimeAsync(5_000)
    expect(f.onError).toHaveBeenCalledOnce()
    window.dispatchEvent(new Event('focus'))
    await vi.advanceTimersByTimeAsync(9 * 60_000)
    expect(f.actions.install).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(f.actions.install).toHaveBeenCalledTimes(2)
    f.updater.dispose()
    window.dispatchEvent(new Event('focus'))
    await vi.advanceTimersByTimeAsync(60 * 60_000)
    expect(f.actions.install).toHaveBeenCalledTimes(2)
  })
})
