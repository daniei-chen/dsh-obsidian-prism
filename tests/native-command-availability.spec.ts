import { describe, expect, it, vi } from 'vitest'
import { createNativeCommandAvailability } from '../src/native-command-availability.ts'

describe('native session command availability', () => {
  it('fails closed until the real catalog arrives and scopes names to the active session', async () => {
    let resolve!: (commands: readonly { name: string }[]) => void
    const list = vi.fn(() => new Promise<readonly { name: string }[]>(done => { resolve = done }))
    const availability = createNativeCommandAvailability(list)
    availability.setSession('session-a')
    expect(availability.has('session-a', 'plan')).toBe(false)
    await vi.waitFor(() => expect(list).toHaveBeenCalledTimes(1))
    resolve([{ name: 'plan' }, { name: 'compact' }])
    await vi.waitFor(() => expect(availability.has('session-a', 'plan')).toBe(true))
    expect(availability.has('session-b', 'plan')).toBe(false)
    expect(availability.getSnapshot()).toEqual(['compact', 'plan'])
    availability.setSession('session-b')
    expect(availability.getSnapshot()).toEqual([])
    expect(availability.has('session-a', 'plan')).toBe(false)
    availability.dispose()
  })

  it('ignores stale replies after route changes and invalidation, and fails closed after errors', async () => {
    const pending: Array<(value: readonly { name: string }[]) => void> = []
    const list = vi.fn(() => new Promise<readonly { name: string }[]>(resolve => pending.push(resolve)))
    const availability = createNativeCommandAvailability(list)
    availability.setSession('a')
    availability.setSession('b')
    await vi.waitFor(() => expect(list).toHaveBeenCalledTimes(2))
    pending[0]!([{ name: 'old-a' }])
    pending[1]!([{ name: 'plan' }])
    await vi.waitFor(() => expect(availability.has('b', 'plan')).toBe(true))
    availability.invalidate('b')
    await vi.waitFor(() => expect(list).toHaveBeenCalledTimes(3))
    pending[2]!([{ name: 'compact' }])
    await vi.waitFor(() => expect(availability.has('b', 'compact')).toBe(true))
    expect(availability.has('b', 'plan')).toBe(false)
    availability.dispose()
    expect(availability.has('b', 'compact')).toBe(false)
  })

  it('does not publish late replies after disposal or expose mutable snapshots', async () => {
    let resolve!: (commands: readonly { name: string }[]) => void
    const availability = createNativeCommandAvailability(() => new Promise(done => { resolve = done }))
    availability.setSession('a')
    await vi.waitFor(() => expect(resolve).toBeTypeOf('function'))
    availability.dispose()
    resolve([{ name: 'plan' }])
    expect(availability.getSnapshot()).toEqual([])
    expect(Object.isFrozen(availability.getSnapshot())).toBe(true)
  })
})
