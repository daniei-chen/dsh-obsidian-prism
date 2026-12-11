// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createPrismDomTasks } from '../src/theme/client/runtime/dom-tasks.ts'

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

describe('Prism DOM tasks', () => {
  it('promotes a pending fallback scan without running it twice and retires old handles', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    const tasks = createPrismDomTasks(null)
    try {
      const obsolete = vi.fn(), scan = vi.fn()
      const first = tasks.schedule('scan', obsolete, { priority: 'background', delay: 55 })
      const second = tasks.schedule('scan', scan, { priority: 'background', delay: 55 })
      first.cancel()
      await vi.advanceTimersByTimeAsync(10)
      second.promote('user-visible', 25)
      await vi.advanceTimersByTimeAsync(23)
      expect(scan).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(50)
      expect(scan).toHaveBeenCalledOnce()
      expect(obsolete).not.toHaveBeenCalled()
      tasks.schedule('scan', scan, { priority: 'background', delay: 55 })
      tasks.dispose()
      await vi.advanceTimersByTimeAsync(100)
      expect(scan).toHaveBeenCalledOnce()
    } finally { tasks.dispose() }
  })

  it('releases queued work when the document or feature is disposed during a cooperative yield', async () => {
    for (const disposeOwner of [false, true]) {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
      const tasks = createPrismDomTasks(null)
      const controller = new AbortController()
      const rendered: number[] = []
      const running = tasks.runChunked([1, 2, 3], value => {
        rendered.push(value)
        vi.advanceTimersByTime(4)
      }, { signal: controller.signal })
      expect(rendered).toEqual([1])
      if (disposeOwner) tasks.dispose()
      else controller.abort()
      await running
      expect(rendered).toEqual([1])
      expect(vi.getTimerCount()).toBe(0)
      tasks.dispose()
      vi.useRealTimers()
    }
  })

  it.each([['performance', [1]], ['balanced', [1, 2]], ['quality', [1, 2, 3]]])(
    'uses the %s capability as the default slice budget', async (mode, firstSlice) => {
      const root = document.documentElement
      root.setAttribute('data-ag-cs-perf-mode', mode)
      let time = 0
      vi.spyOn(window.performance, 'now').mockImplementation(() => time)
      const tasks = createPrismDomTasks(window)
      try {
        const controller = new AbortController()
        const consumed: number[] = []
        const running = tasks.runChunked([1, 2, 3, 4], value => {
          consumed.push(value)
          time += value === 1 ? 3 : 1
        }, { signal: controller.signal })
        expect(consumed).toEqual(firstSlice)
        controller.abort()
        await running
        expect(consumed).toEqual(firstSlice)
      } finally {
        tasks.dispose()
        root.removeAttribute('data-ag-cs-perf-mode')
      }
    },
  )
})
