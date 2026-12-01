import { describe, expect, it, vi } from 'vitest'
import { ConditionalController } from '../src/client/runtime/conditional-controller.ts'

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
})
