import { describe, expect, it, vi } from 'vitest'
import { createPrismSettingsMutationLane } from '../src/theme/client/runtime/settings-mutation-lane.ts'

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((done) => { resolve = done })
  return { promise, resolve }
}

describe('Prism plugin-owned settings mutation lane', () => {
  it('notifies peers only after marked work settles and excludes hydration, rejection and disposed work', async () => {
    const notify = vi.fn()
    const lane = createPrismSettingsMutationLane(notify)
    const pending = deferred()
    const mutation = lane.run(async () => { await pending.promise }, ['suggester'])
    await Promise.resolve()
    expect(notify).not.toHaveBeenCalled()
    pending.resolve()
    await mutation
    expect(notify).toHaveBeenCalledExactlyOnceWith(['suggester'])
    await lane.run(async () => {})
    await expect(lane.run(async () => { throw new Error('refused') }, ['wallpaper'])).rejects.toThrow('refused')
    lane.dispose()
    await lane.run(async () => {}, ['thought'])
    expect(notify).toHaveBeenCalledOnce()
  })

  it('orders different callers through reconciliation before admitting their subsequent work', async () => {
    const lane = createPrismSettingsMutationLane()
    const pending = deferred()
    const reconciled = deferred()
    const work: string[] = []
    const first = lane.run(async () => {
      work.push('old save')
      await pending.promise
      work.push('reconcile')
      await reconciled.promise
    })
    const second = lane.run(async () => { work.push('new panel hydration') })
    const third = lane.run(async () => { work.push('new save') })
    await Promise.resolve()
    expect(work).toEqual(['old save'])
    pending.resolve()
    await Promise.resolve()
    expect(work).toEqual(['old save', 'reconcile'])
    reconciled.resolve()
    await Promise.all([first, second, third])
    expect(work).toEqual(['old save', 'reconcile', 'new panel hydration', 'new save'])
    lane.dispose()
  })

  it('leaves later operations usable when a caller rejects', async () => {
    const lane = createPrismSettingsMutationLane()
    const first = lane.run(async () => { throw new Error('failed operation') })
    const next = vi.fn(async () => {})
    const second = lane.run(next)
    await expect(first).rejects.toThrow('failed operation')
    await second
    expect(next).toHaveBeenCalledOnce()
    lane.dispose()
  })

  it('aborts the active lifetime and prevents queued or future callbacks after plugin disposal', async () => {
    const lane = createPrismSettingsMutationLane()
    const pending = deferred()
    let signal: AbortSignal | undefined
    const first = lane.run(async (lifetime) => { signal = lifetime; await pending.promise })
    const skipped = vi.fn(async () => {})
    const second = lane.run(skipped)
    await Promise.resolve()
    expect(signal?.aborted).toBe(false)
    lane.dispose()
    expect(signal?.aborted).toBe(true)
    pending.resolve()
    await Promise.all([first, second, lane.run(skipped)])
    expect(skipped).not.toHaveBeenCalled()
  })

  it('keeps different plugin instances independent', async () => {
    const first = createPrismSettingsMutationLane()
    const second = createPrismSettingsMutationLane()
    const pending = deferred()
    const one = first.run(async () => { await pending.promise })
    const other = vi.fn(async () => {})
    await second.run(other)
    expect(other).toHaveBeenCalledOnce()
    pending.resolve()
    await one
    first.dispose()
    second.dispose()
  })
})
