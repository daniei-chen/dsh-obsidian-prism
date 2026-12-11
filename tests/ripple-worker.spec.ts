import { describe, expect, it, vi } from 'vitest'
import createRippleWorker from '../src/theme/client/runtime/upstream-ripple-worker.cjs'

function rendererEnvironment() {
  class ProbeWorker {
    onmessage: ((event: { data: unknown }) => void) | null = null
    onerror: ((event: Error) => void) | null = null
    postMessage = vi.fn()
    terminate = vi.fn()
    constructor() { workers.push(this) }
  }
  const workers: ProbeWorker[] = []
  const revokeObjectURL = vi.fn()
  const APIs = {
    Worker: ProbeWorker, Blob, OffscreenCanvas: class {},
    URL: { createObjectURL: vi.fn(() => 'blob:test-probe'), revokeObjectURL },
  }
  return { workers, APIs, revokeObjectURL }
}

describe('Harness ripple worker ownership', () => {
  it('settles an in-flight probe on disable and gives a new owner its own worker', async () => {
    const { workers, APIs, revokeObjectURL } = rendererEnvironment()
    const first = createRippleWorker(APIs as unknown as Window)
    const pending = first.probeWorkerWebGL2()
    expect(first.probeWorkerWebGL2({ force: true })).toBe(pending)
    first.disposeAll()
    expect(await pending).toMatchObject({ ok: false, reason: 'cancelled' })
    expect(workers[0].terminate).toHaveBeenCalledOnce()
    expect(revokeObjectURL).toHaveBeenCalledOnce()
    expect(first.getActiveWorkerCount()).toBe(0)

    const next = createRippleWorker(APIs as unknown as Window)
    const result = next.probeWorkerWebGL2()
    workers[1].onmessage?.({ data: { type: 'probe', ok: true } })
    expect(await result).toMatchObject({ ok: true })
    expect(next.getActiveWorkerCount()).toBe(0)
    expect(first.getActiveWorkerCount()).toBe(0)
  })

  it('cleans up the Blob URL if worker construction is blocked synchronously', async () => {
    const { APIs, revokeObjectURL } = rendererEnvironment()
    const owner = createRippleWorker({ ...APIs, Worker: class { constructor() { throw new Error('blocked') } } } as unknown as Window)
    expect(await owner.probeWorkerWebGL2()).toMatchObject({ ok: false, reason: 'blocked', retryable: false })
    expect(revokeObjectURL).toHaveBeenCalledOnce()
    expect(owner.getActiveWorkerCount()).toBe(0)
    const retry = owner.probeWorkerWebGL2({ force: true })
    expect(await retry).toMatchObject({ ok: false, reason: 'blocked' })
    expect(revokeObjectURL).toHaveBeenCalledTimes(2)
  })
})
