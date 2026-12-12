import { EventEmitter } from 'node:events'
import { afterEach, describe, expect, it, vi } from 'vitest'
const { spawn } = vi.hoisted(() => ({ spawn: vi.fn() }))
vi.mock('node:child_process', () => ({ spawn }))
import { NativeWindowVisibility } from '../src/theme/host/window-visibility.ts'

let service: NativeWindowVisibility | undefined
function helper() {
  return Object.assign(new EventEmitter(), {
    stdin: Object.assign(new EventEmitter(), { write: vi.fn(), end: vi.fn() }),
    stdout: Object.assign(new EventEmitter(), { setEncoding: vi.fn() }),
    stderr: Object.assign(new EventEmitter(), { resume: vi.fn() }), kill: vi.fn(),
  })
}
afterEach(() => { service?.dispose(); service = undefined; vi.useRealTimers(); vi.clearAllMocks() })

describe.runIf(process.platform === 'win32')('native visibility helper lifetime', () => {
  it('coalesces readers, unions geometry and retires one hidden helper after the request lease', async () => {
    vi.useFakeTimers()
    const child = helper(); spawn.mockReturnValue(child)
    service = new NativeWindowVisibility()
    const first = service.snapshot(), second = service.snapshot()
    expect(first).toBe(second)
    expect(spawn).toHaveBeenCalledTimes(1)
    expect(spawn.mock.calls[0]![2]).toMatchObject({ windowsHide: true })
    child.stdout.emit('data', JSON.stringify({ available: true, minimized: false,
      target: { x: 0, y: 0, width: 100, height: 100 },
      covers: [{ x: 0, y: 0, width: 80, height: 100 }, { x: 0, y: 0, width: 60, height: 100 }] }) + '\n')
    expect(await first).toEqual({ available: true, minimized: false, coveredRatio: .8 })
    await vi.advanceTimersByTimeAsync(15000)
    expect(child.kill).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('bounds a stuck helper, returns unavailable and does not repeatedly restart a failed probe', async () => {
    vi.useFakeTimers()
    const child = helper(); spawn.mockReturnValue(child)
    service = new NativeWindowVisibility()
    const result = service.snapshot()
    await vi.advanceTimersByTimeAsync(8000)
    expect(await result).toEqual({ available: false })
    expect(child.kill).toHaveBeenCalledTimes(1)
    expect(await service.snapshot()).toEqual({ available: false })
    expect(spawn).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })
})
