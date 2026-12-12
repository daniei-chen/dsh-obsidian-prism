// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { coveredWindowRatio, isPrismMotionSuspended } from '../src/theme/shared/window-visibility.ts'
import { PrismWindowVisibility } from '../src/theme/client/runtime/window-visibility.ts'

let controller: PrismWindowVisibility | undefined
afterEach(() => {
  controller?.destroy(); controller = undefined
  vi.useRealTimers(); vi.restoreAllMocks()
})

describe('window area motion policy', () => {
  it('clips rectangles and unions overlapping windows rather than adding their areas', () => {
    const target = { x: -1200, y: 300, width: 1000, height: 800 }
    expect(coveredWindowRatio(target, [{ x: -1400, y: 300, width: 990, height: 800 }])).toBe(.79)
    const cover = { x: -1200, y: 300, width: 800, height: 800 }
    expect(coveredWindowRatio(target, [cover, cover])).toBe(.8)
    expect(coveredWindowRatio(target, [cover, { x: -1000, y: 400, width: 500, height: 400 }])).toBe(.8)
    expect(coveredWindowRatio(target, [cover, { x: -400, y: 300, width: 200, height: 800 }])).toBe(1)
    expect(coveredWindowRatio(target, [{ ...cover, width: NaN }])).toBe(0)
  })

  it('continues at 79%, pauses at 80% and resumes without a focus or pointer event', async () => {
    vi.useFakeTimers()
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
    vi.spyOn(document, 'hasFocus').mockReturnValue(false)
    const read = vi.fn().mockResolvedValueOnce({ available: true, coveredRatio: .79, minimized: false })
      .mockResolvedValueOnce({ available: true, coveredRatio: .8, minimized: false })
      .mockResolvedValueOnce({ available: true, coveredRatio: .2, minimized: false })
    controller = new PrismWindowVisibility(document, read)
    controller.configure(true)
    await vi.advanceTimersByTimeAsync(0)
    expect(isPrismMotionSuspended(document)).toBe(false)
    window.dispatchEvent(new Event('blur'))
    await vi.advanceTimersByTimeAsync(0)
    expect(isPrismMotionSuspended(document)).toBe(true)
    await vi.advanceTimersByTimeAsync(1000)
    expect(isPrismMotionSuspended(document)).toBe(false)
    controller.destroy()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('treats unavailable measurement as unknown, still respects hidden, and ignores an old response after re-enable', async () => {
    vi.useFakeTimers()
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
    let finish!: (value: { available: true; coveredRatio: number; minimized: boolean }) => void
    const read = vi.fn().mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
      .mockResolvedValue({ available: false })
    controller = new PrismWindowVisibility(document, read)
    controller.configure(true); controller.configure(false); controller.configure(true)
    await vi.advanceTimersByTimeAsync(0)
    finish({ available: true, coveredRatio: 1, minimized: false })
    await vi.advanceTimersByTimeAsync(0)
    expect(isPrismMotionSuspended(document)).toBe(false)
    expect(read).toHaveBeenCalledTimes(2)
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    expect(isPrismMotionSuspended(document)).toBe(true)
    controller.destroy()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('does not wake idle renderers for repeated samples with the same pause state', async () => {
    vi.useFakeTimers()
    const changed = vi.fn()
    window.addEventListener('dsh:prism:motion-visibility', changed)
    const read = vi.fn().mockResolvedValue({ available: true, coveredRatio: .3, minimized: false })
    controller = new PrismWindowVisibility(document, read)
    try {
      controller.configure(true)
      await vi.advanceTimersByTimeAsync(3000)
      expect(read).toHaveBeenCalledTimes(4)
      expect(changed).not.toHaveBeenCalled()
      read.mockResolvedValue({ available: true, coveredRatio: .8, minimized: false })
      await vi.advanceTimersByTimeAsync(3000)
      expect(changed).toHaveBeenCalledTimes(1)
      controller.destroy()
      expect(changed).toHaveBeenCalledTimes(2)
    } finally { window.removeEventListener('dsh:prism:motion-visibility', changed) }
  })
})
