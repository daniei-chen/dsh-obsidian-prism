import { describe, expect, it, vi } from 'vitest'
import { ConditionalController } from '../src/theme/client/runtime/conditional-controller.ts'

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: Error) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

function fixture() {
  const create = vi.fn((_config: { enabled: boolean; label: string }) => ({ configure: vi.fn(), destroy: vi.fn() }))
  const initial: { enabled: boolean; label: string } = { enabled: false, label: 'initial' }
  const owner = new ConditionalController(initial, create)
  return { owner, create }
}

describe('conditional controller ownership', () => {
  it('contains synchronous factory failures and retries on the next explicit activation', () => {
    const error = new Error('first construction failed')
    const create = vi.fn().mockImplementationOnce(() => { throw error })
      .mockReturnValue({ configure: vi.fn(), destroy: vi.fn() })
    const report = vi.fn()
    const owner = new ConditionalController({ enabled: false }, create, { onLoadError: report })
    expect(() => owner.configure({ enabled: true })).not.toThrow()
    expect(report).toHaveBeenCalledExactlyOnceWith(error)
    expect(owner.current).toBeUndefined()
    owner.configure({ enabled: false })
    owner.configure({ enabled: true })
    expect(owner.current).toBeDefined()
    owner.destroy()
  })

  it('contains a cached deferred factory failure after re-enable and can recover', async () => {
    const error = new Error('cached factory failed')
    const create = vi.fn().mockReturnValueOnce({ configure: vi.fn(), destroy: vi.fn() })
      .mockImplementationOnce(() => { throw error })
      .mockReturnValue({ configure: vi.fn(), destroy: vi.fn() })
    const report = vi.fn()
    const owner = new ConditionalController({ enabled: false }, { load: async () => create }, { onLoadError: report })
    owner.configure({ enabled: true })
    await vi.waitFor(() => expect(owner.current).toBeDefined())
    owner.configure({ enabled: false })
    expect(() => owner.configure({ enabled: true })).not.toThrow()
    expect(report).toHaveBeenCalledExactlyOnceWith(error)
    owner.configure({ enabled: false }); owner.configure({ enabled: true })
    expect(owner.current).toBeDefined()
    owner.destroy()
  })
  it('allocates nothing while disabled, reuses an enabled instance and releases each lifetime once', () => {
    const { owner, create } = fixture()
    owner.configure({ label: 'draft' })
    owner.configure({ enabled: false })
    expect(owner.current).toBeUndefined()
    expect(create).not.toHaveBeenCalled()
    owner.configure({ enabled: true })
    const first = owner.current!
    expect(create).toHaveBeenCalledWith({ enabled: true, label: 'draft' })
    owner.configure({ enabled: true, label: 'latest' })
    expect(owner.current).toBe(first)
    expect(create).toHaveBeenCalledTimes(1)
    owner.configure({ enabled: false })
    owner.configure({ enabled: false })
    expect(first.destroy).toHaveBeenCalledOnce()
    owner.configure({ enabled: true })
    const second = owner.current!
    expect(second).not.toBe(first)
    owner.destroy()
    owner.destroy()
    owner.configure({ enabled: true })
    expect(second.destroy).toHaveBeenCalledOnce()
    expect(create).toHaveBeenCalledTimes(2)
  })

  it.each(['disable', 'destroy'] as const)('rejects a late boot response after %s even if the transport ignores abort', async (action) => {
    const { owner, create } = fixture()
    const response = deferred<{ enabled: boolean; label: string }>()
    let signal: AbortSignal | undefined
    const done = owner.hydrate((nextSignal) => { signal = nextSignal; return response.promise })
    if (action === 'destroy') owner.destroy()
    else owner.configure({ enabled: false })
    expect(signal?.aborted).toBe(true)
    response.resolve({ enabled: true, label: 'stale' })
    await done
    expect(create).not.toHaveBeenCalled()
    expect(owner.current).toBeUndefined()
  })

  it('does not let an old response replace a freshly enabled instance or its configuration', async () => {
    const { owner, create } = fixture()
    const response = deferred<{ enabled: boolean; label: string }>()
    const done = owner.hydrate(() => response.promise)
    owner.configure({ enabled: false })
    owner.configure({ enabled: true, label: 'new intent' })
    const current = owner.current
    response.resolve({ enabled: true, label: 'stale' })
    await done
    expect(owner.current).toBe(current)
    expect(create).toHaveBeenCalledExactlyOnceWith({ enabled: true, label: 'new intent' })
    expect(current?.configure).not.toHaveBeenCalled()
    owner.destroy()
    expect(current?.destroy).toHaveBeenCalledOnce()
  })

  it('coalesces pending reads and retains partial live edits when boot configuration arrives', async () => {
    const { owner, create } = fixture()
    const response = deferred<{ enabled: boolean; label: string }>()
    const load = vi.fn(() => response.promise)
    const done = owner.hydrate(load)
    await owner.hydrate(load)
    owner.configure({ label: 'edited while loading' })
    expect(create).not.toHaveBeenCalled()
    response.resolve({ enabled: true, label: 'boot value' })
    await done
    expect(load).toHaveBeenCalledOnce()
    expect(create).toHaveBeenCalledExactlyOnceWith({ enabled: true, label: 'edited while loading' })
    owner.destroy()
  })

  it('does not read boot configuration after explicit disable or disposal and recovers from a failed read', async () => {
    const { owner, create } = fixture()
    await owner.hydrate(() => Promise.reject(new Error('offline')))
    expect(create).not.toHaveBeenCalled()
    owner.configure({ enabled: false })
    const load = vi.fn(async () => ({ enabled: true }))
    await owner.hydrate(load)
    owner.destroy()
    await owner.hydrate(load)
    expect(load).not.toHaveBeenCalled()
    const next = fixture()
    await next.owner.hydrate(() => Promise.reject(new Error('offline')))
    next.owner.configure({ enabled: true })
    expect(next.create).toHaveBeenCalledOnce()
    next.owner.destroy()
  })

  it('ignores a cancelled boot rejection after a live instance starts', async () => {
    const { owner, create } = fixture()
    const response = deferred<{ enabled: boolean; label: string }>()
    const pending = owner.hydrate(() => response.promise)
    owner.configure({ enabled: true, label: 'from settings' })
    const current = owner.current
    response.reject(new Error('cancelled read'))
    await pending
    expect(owner.current).toBe(current)
    expect(create).toHaveBeenCalledExactlyOnceWith({ enabled: true, label: 'from settings' })
    owner.destroy()
  })

  it('reports a current deferred load failure and ignores a failure from a closed lifetime', async () => {
    const { create } = fixture()
    const stale = deferred<typeof create>()
    const loadError = new Error('controller module unavailable')
    const load = vi.fn<() => Promise<typeof create>>()
      .mockReturnValueOnce(stale.promise)
      .mockRejectedValueOnce(loadError)
      .mockResolvedValueOnce(create)
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const owner = new ConditionalController<{ enabled: boolean; label: string }, ReturnType<typeof create>>(
      { enabled: false, label: 'initial' }, { load },
    )
    try {
      owner.configure({ enabled: true })
      owner.configure({ enabled: false })
      owner.configure({ enabled: true })
      stale.reject(new Error('closed lifetime'))
      await vi.waitFor(() => {
        expect(log).toHaveBeenCalledExactlyOnceWith('Prism deferred controller could not load', loadError)
      })
      expect(owner.current).toBeUndefined()

      owner.configure({ label: 'retry' })
      await vi.waitFor(() => {
        expect(create).toHaveBeenCalledExactlyOnceWith({ enabled: true, label: 'retry' })
      })
      expect(owner.current).toBeDefined()
    } finally {
      owner.destroy()
      log.mockRestore()
    }
  })

  it('caches the deferred factory and releases each independent instance through its owner', async () => {
    const { create } = fixture()
    const load = vi.fn(async () => create)
    const release = vi.fn((instance: ReturnType<typeof create>) => { instance.destroy() })
    const owner = new ConditionalController<{ enabled: boolean; label: string }, ReturnType<typeof create>>(
      { enabled: false, label: 'first' }, { load }, { release },
    )
    owner.configure({ enabled: true })
    await vi.waitFor(() => { expect(owner.current).toBeDefined() })
    const first = owner.current
    owner.configure({ enabled: false })
    expect(release).toHaveBeenCalledExactlyOnceWith(first)

    owner.configure({ enabled: true, label: 'second' })
    const second = owner.current
    expect(create).toHaveBeenLastCalledWith({ enabled: true, label: 'second' })
    expect(second).not.toBe(first)
    expect(load).toHaveBeenCalledOnce()
    owner.destroy()
    expect(release.mock.calls.map(([instance]) => instance)).toEqual([first, second])
  })

  it('announces each deferred instance after it becomes current', async () => {
    const create = vi.fn(() => ({ configure: vi.fn(), destroy: vi.fn() }))
    const onInstance = vi.fn()
    const owner = new ConditionalController({ enabled: false, label: 'first' }, { load: async () => create }, { onInstance })
    owner.configure({ enabled: true })
    expect(onInstance).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(owner.current).toBeDefined())
    expect(onInstance).toHaveBeenCalledExactlyOnceWith(owner.current)
    owner.configure({ enabled: false })
    owner.configure({ enabled: true, label: 'second' })
    expect(onInstance).toHaveBeenCalledTimes(2)
    expect(onInstance).toHaveBeenLastCalledWith(owner.current)
    owner.destroy()
  })
})
