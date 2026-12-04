// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WorkbenchEnhancer } from '../src/theme/client/runtime/workbench-enhancer.ts'
import { DEFAULT_PRISM_SETTINGS } from '../src/theme/shared/schema.ts'

describe('native outline observation', () => {
  let controller: WorkbenchEnhancer
  let flow: HTMLElement

  beforeEach(() => {
    vi.useFakeTimers()
    document.body.innerHTML = '<div data-chat-flow><div data-user-message><div data-user-bubble>First heading</div></div><div data-user-message><div data-user-bubble>Second heading</div></div></div>'
    flow = document.querySelector('[data-chat-flow]')!
    controller = new WorkbenchEnhancer(DEFAULT_PRISM_SETTINGS, 'en', document, window)
    controller.attach()
    document.querySelector<HTMLButtonElement>('.ag-cs-nav-outline-trigger')!.click()
  })

  afterEach(() => {
    controller.destroy()
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  const items = () => [...document.querySelectorAll<HTMLButtonElement>('button.ag-cs-nav-outline-item')]

  it('quiesces with the outline open and preserves buttons, focus and DOM across unchanged full passes', async () => {
    await vi.advanceTimersByTimeAsync(180)
    const initial = items()
    expect(initial.map(item => item.textContent)).toEqual(['1. First heading', '2. Second heading'])
    initial[1]!.focus()
    const changes = vi.fn()
    const observer = new MutationObserver(changes)
    observer.observe(document.querySelector('.ag-cs-nav-outline-popover')!, { subtree: true, childList: true, characterData: true })
    const sync = vi.spyOn(controller, 'syncAll')
    try {
      await vi.advanceTimersByTimeAsync(0)
      expect(vi.getTimerCount()).toBe(0)
      controller.syncAll()
      controller.syncAll()
      await vi.advanceTimersByTimeAsync(600)
      expect(sync).toHaveBeenCalledTimes(2)
      expect(items()).toEqual(initial)
      expect(document.activeElement).toBe(initial[1])
      expect(changes).not.toHaveBeenCalled()
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      observer.disconnect()
    }
  })

  it('updates character-data headings and reordered indices while preserving each native target', async () => {
    await vi.advanceTimersByTimeAsync(180)
    const initial = items()
    const [first, second] = [...flow.children] as HTMLElement[]
    const focusFirst = vi.fn()
    const focusSecond = vi.fn()
    first!.scrollIntoView = focusFirst
    second!.scrollIntoView = focusSecond
    initial[0]!.focus()
    first!.querySelector('[data-user-bubble]')!.firstChild!.textContent = 'Edited heading'
    await vi.advanceTimersByTimeAsync(180)
    expect(items()[0]).toBe(initial[0])
    expect(items()[0]!.textContent).toBe('1. Edited heading')
    expect(document.activeElement).toBe(initial[0])

    flow.prepend(second!)
    await vi.advanceTimersByTimeAsync(180)
    expect(items()).toEqual([initial[1], initial[0]])
    expect(items().map(item => item.textContent)).toEqual(['1. Second heading', '2. Edited heading'])
    items()[1]!.click()
    expect(focusFirst).toHaveBeenCalledOnce()
    expect(focusSecond).not.toHaveBeenCalled()
    expect(document.documentElement.getAttribute('data-ag-cs-active-turn')).toBe('1')
    await vi.advanceTimersByTimeAsync(750)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('rebinds equal-label replacement turns, updates empty search results, and cannot rebuild after teardown', async () => {
    await vi.advanceTimersByTimeAsync(180)
    const previous = flow.firstElementChild!
    const replacement = previous.cloneNode(true) as HTMLElement
    const focusReplacement = vi.fn()
    replacement.scrollIntoView = focusReplacement
    previous.replaceWith(replacement)
    await vi.advanceTimersByTimeAsync(180)
    items()[0]!.click()
    expect(focusReplacement).toHaveBeenCalledOnce()

    const search = document.querySelector<HTMLInputElement>('.ag-cs-nav-outline-search')!
    search.focus()
    search.value = 'missing'
    search.dispatchEvent(new Event('input', { bubbles: true }))
    const empty = document.querySelector('.ag-cs-nav-outline-list')!.firstElementChild
    controller.syncAll()
    expect(document.querySelector('.ag-cs-nav-outline-list')!.firstElementChild).toBe(empty)
    expect(items()).toHaveLength(0)
    expect(document.activeElement).toBe(search)
    replacement.querySelector('[data-user-bubble]')!.textContent = 'Now matching missing'
    await vi.advanceTimersByTimeAsync(180)
    expect(items().map(item => item.textContent)).toEqual(['1. Now matching missing'])

    flow.appendChild(document.createElement('div'))
    await vi.advanceTimersByTimeAsync(0)
    const sync = vi.spyOn(controller, 'syncAll')
    controller.destroy()
    replacement.textContent = 'Late change'
    await vi.advanceTimersByTimeAsync(1000)
    expect(sync).not.toHaveBeenCalled()
    expect(document.querySelector('.ag-cs-nav-outline-popover')).toBeNull()
    expect(document.querySelector('.ag-cs-nav-outline-trigger')).toBeNull()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('removes the outline with its native conversation and opens fresh targets after a later mount', async () => {
    await vi.advanceTimersByTimeAsync(180)
    const retired = items()[0]!
    const retiredTurn = flow.firstElementChild as HTMLElement
    const scrollRetired = vi.fn()
    retiredTurn.scrollIntoView = scrollRetired
    flow.remove()
    await vi.advanceTimersByTimeAsync(180)
    expect(document.querySelector('.ag-cs-nav-outline-trigger')).toBeNull()
    expect(document.querySelector('.ag-cs-nav-outline-popover')).toBeNull()
    retired.click()
    expect(scrollRetired).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
    document.body.appendChild(flow)
    await vi.advanceTimersByTimeAsync(180)
    document.querySelector<HTMLButtonElement>('.ag-cs-nav-outline-trigger')!.click()
    await vi.advanceTimersByTimeAsync(180)
    expect(items().map(item => item.textContent)).toEqual(['1. First heading', '2. Second heading'])
    expect(vi.getTimerCount()).toBe(0)
    controller.destroy()
    items()[0]?.click()
    retired.click()
    expect(scrollRetired).not.toHaveBeenCalled()
  })
})
