// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SmoothCaretController, snapDevicePx } from '../src/theme/client/runtime/smooth-caret.ts'

describe('ui-prism FastDOM smooth typing caret', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    document.body.replaceChildren()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    if (Object.hasOwn(document, 'activeElement')) Reflect.deleteProperty(document, 'activeElement')
    vi.useRealTimers()
  })

  it('keeps a measured trailing-space caret inside the visible input at fractional DPI', () => {
    const card = document.createElement('div')
    card.setAttribute('data-composer-card', '')
    const host = document.createElement('div')
    const editor = document.createElement('div')
    editor.setAttribute('contenteditable', 'true')
    editor.style.padding = '0'
    editor.textContent = ' '.repeat(300)
    host.append(editor); card.append(host); document.body.append(card)
    const bounds = { left: 20, top: 30, right: 220, bottom: 70, width: 200, height: 40, x: 20, y: 30, toJSON: () => ({}) }
    vi.spyOn(host, 'getBoundingClientRect').mockReturnValue(bounds)
    vi.spyOn(editor, 'getBoundingClientRect').mockReturnValue(bounds)
    const range = document.createRange()
    range.setStart(editor.firstChild!, 300); range.collapse(true)
    Object.assign(range, { getBoundingClientRect: () => ({ ...bounds, left: 420.25, right: 420.25, width: 0, height: 20, bottom: 50 }) })
    vi.spyOn(document, 'getSelection').mockReturnValue({ rangeCount: 1, getRangeAt: () => range } as never)
    editor.focus()
    const controller = new SmoothCaretController(document)
    controller.syncNow()
    const caret = host.querySelector<HTMLElement>('.ag-cs-smooth-caret')!
    expect(caret.getAttribute('data-ag-cs-caret-visible')).toBe('1')
    expect(caret.style.transform).toBe('translate3d(198px, 0px, 0)')
    controller.destroy()
  })

  it('measures the insertion edge after an inline reference without mutating its editor', () => {
    const card = document.createElement('div')
    card.setAttribute('data-composer-card', '')
    const host = document.createElement('div')
    const editor = document.createElement('div')
    editor.setAttribute('contenteditable', 'true')
    editor.style.padding = '0'
    const reference = document.createElement('span')
    reference.setAttribute('contenteditable', 'false')
    reference.textContent = 'quoted message'
    editor.append(reference); host.append(editor); card.append(host); document.body.append(card)
    const bounds = { left: 20, top: 30, right: 320, bottom: 70, width: 300, height: 40, x: 20, y: 30, toJSON: () => ({}) }
    vi.spyOn(host, 'getBoundingClientRect').mockReturnValue(bounds)
    vi.spyOn(editor, 'getBoundingClientRect').mockReturnValue(bounds)
    const range = document.createRange()
    range.setStart(editor, 1); range.collapse(true)
    Object.assign(range, { getBoundingClientRect: () => ({ ...bounds, width: 0, height: 0 }) })
    const adjacent = range.cloneRange()
    const chipRect = { ...bounds, left: 20, right: 148.5, top: 32, bottom: 52, height: 20, width: 128.5 }
    Object.assign(adjacent, { getClientRects: () => [chipRect, { ...chipRect, right: 140.5, width: 120.5 }] })
    vi.spyOn(reference, 'getClientRects').mockReturnValue([chipRect] as unknown as DOMRectList)
    vi.spyOn(range, 'cloneRange').mockReturnValue(adjacent)
    vi.spyOn(document, 'getSelection').mockReturnValue({ rangeCount: 1, getRangeAt: () => range } as never)
    const unchanged = editor.innerHTML
    editor.focus()
    const controller = new SmoothCaretController(document)
    controller.syncNow()
    const caret = host.querySelector<HTMLElement>('.ag-cs-smooth-caret')!
    expect(caret.style.transform).toBe('translate3d(129px, 3px, 0)')
    expect(editor.innerHTML).toBe(unchanged)
    controller.destroy()
  })

  it('snaps coordinates to device pixels with DPR capped at 4', () => {
    expect(snapDevicePx(10.33, 1)).toBe(10)
    expect(snapDevicePx(10.26, 2)).toBe(10.5)
    expect(snapDevicePx(10.1, 8)).toBe(10)
    expect(snapDevicePx(Number.NaN, 0)).toBe(0)
  })

  it('measures mirror/textarea geometry in FastDOM and cleans up on blur, disable, and destroy', () => {
    const card = document.createElement('div')
    card.setAttribute('data-composer-card', '')
    const scroll = document.createElement('div')
    scroll.setAttribute('data-input-scroll', '')
    const grow = document.createElement('div')
    const textarea = document.createElement('textarea')
    textarea.value = 'hello'
    textarea.selectionStart = 5
    textarea.selectionEnd = 5
    const mirror = document.createElement('div')
    mirror.setAttribute('data-input-mirror', '')
    mirror.textContent = 'hello\n'
    grow.append(textarea, mirror)
    scroll.appendChild(grow)
    card.appendChild(scroll)
    document.body.appendChild(card)

    const rect = (left: number, top: number, right: number, bottom: number) => ({
      left,
      top,
      right,
      bottom,
      width: right - left,
      height: bottom - top,
      x: left,
      y: top,
      toJSON: () => ({}),
    })
    grow.getBoundingClientRect = () => rect(10, 20, 300, 80)
    textarea.getBoundingClientRect = () => rect(10, 20, 300, 80)
    scroll.getBoundingClientRect = () => rect(10, 20, 300, 80)

    const origCreateRange = document.createRange.bind(document)
    document.createRange = () => {
      const r = origCreateRange()
      r.getBoundingClientRect = () => ({ left: 62, top: 26, right: 62, bottom: 46, width: 0, height: 20, x: 62, y: 26, toJSON: () => ({}) })
      return r
    }

    const ctrl = new SmoothCaretController(document)
    ctrl.attach()
    textarea.focus()

    ctrl.syncNow(true)
    const caret = grow.querySelector<HTMLDivElement>('.ag-cs-smooth-caret')
    expect(caret).not.toBeNull()
    expect(textarea.getAttribute('data-ag-cs-smooth-caret')).toBe('1')
    expect(caret?.getAttribute('data-ag-cs-caret-visible')).toBe('1')
    expect(caret?.getAttribute('data-ag-cs-caret-typing')).toBe('1')
    expect(caret?.style.transform).toContain('translate3d(52px, 6px, 0)')

    vi.advanceTimersByTime(450)
    expect(caret?.hasAttribute('data-ag-cs-caret-typing')).toBe(false)

    // Non-collapsed selection hides caret
    textarea.selectionStart = 0
    textarea.selectionEnd = 5
    ctrl.syncNow(false)
    expect(caret?.getAttribute('data-ag-cs-caret-visible')).toBe('0')

    // Collapsed again, then out-of-viewport clip hides caret
    textarea.selectionStart = 5
    textarea.selectionEnd = 5
    Object.defineProperty(scroll, 'scrollHeight', { value: 200, configurable: true })
    Object.defineProperty(scroll, 'clientHeight', { value: 60, configurable: true })
    document.createRange = () => {
      const r = origCreateRange()
      r.getBoundingClientRect = () => ({
        left: 62,
        top: 180,
        right: 62,
        bottom: 200,
        width: 0,
        height: 20,
        x: 62,
        y: 180,
        toJSON: () => ({}),
      })
      return r
    }
    ctrl.syncNow(false)
    expect(caret?.getAttribute('data-ag-cs-caret-visible')).toBe('0')

    // Disable removes DOM nodes cleanly; re-enabling schedules a fresh measurement
    ctrl.setEnabled(false)
    expect(grow.querySelector('.ag-cs-smooth-caret')).toBeNull()
    document.createRange = () => {
      const r = origCreateRange()
      r.getBoundingClientRect = () => ({ left: 62, top: 26, right: 62, bottom: 46, width: 0, height: 20, x: 62, y: 26, toJSON: () => ({}) })
      return r
    }
    ctrl.setEnabled(true)
    vi.advanceTimersByTime(32)
    expect(grow.querySelector('.ag-cs-smooth-caret')).not.toBeNull()

    // Mirror edge cases: empty mirror (null textNode), non-text child, zero-height range, and createRange throw
    mirror.replaceChildren()
    ctrl.syncNow(false)
    mirror.replaceChildren(document.createElement('span'))
    ctrl.syncNow(false)
    mirror.textContent = 'hello'
    document.createRange = () => {
      const r = origCreateRange()
      r.getBoundingClientRect = () => ({ left: 10, top: 20, right: 10, bottom: 20, width: 0, height: 0, x: 10, y: 20, toJSON: () => ({}) })
      return r
    }
    ctrl.syncNow(false)
    document.createRange = () => { throw new Error('range broken') }
    ctrl.syncNow(false)

    ctrl.destroy()
    document.createRange = origCreateRange
  })

  it('supports contenteditable Selection fallback and input event scheduling', () => {
    const card = document.createElement('div')
    card.setAttribute('data-composer-card', '')
    const host = document.createElement('div')
    const ce = document.createElement('div')
    ce.setAttribute('contenteditable', 'true')
    ce.textContent = 'abc'
    host.appendChild(ce)
    card.appendChild(host)
    document.body.appendChild(card)

    host.getBoundingClientRect = () => ({ left: 0, top: 0, right: 200, bottom: 40, width: 200, height: 40, x: 0, y: 0, toJSON: () => ({}) })
    ce.getBoundingClientRect = () => ({ left: 0, top: 0, right: 200, bottom: 40, width: 200, height: 40, x: 0, y: 0, toJSON: () => ({}) })

    const ctrl = new SmoothCaretController(document)
    ctrl.attach()
    ce.focus()
    Object.defineProperty(document, 'activeElement', { value: ce, configurable: true })
    const range = document.createRange()
    range.setStart(ce.firstChild!, 3); range.collapse(true)
    Object.assign(range, { getBoundingClientRect: () => ({ left: 24, top: 4, right: 24, bottom: 24, width: 0, height: 20 }) })
    vi.spyOn(document, 'getSelection').mockReturnValue({ rangeCount: 1, getRangeAt: () => range } as never)

    ce.dispatchEvent(new Event('input', { bubbles: true }))
    vi.advanceTimersByTime(32)
    expect(host.querySelector('.ag-cs-smooth-caret')).not.toBeNull()

    ctrl.destroy()
    expect(host.querySelector('.ag-cs-smooth-caret')).toBeNull()
  })

  it('covers textarea line-metric fallback, contenteditable Selection ranges, missing RAF/CSS, and blur transitions', () => {
    const headless = new SmoothCaretController(undefined)
    headless.attach()
    headless.schedule(false)
    headless.syncNow(false)
    headless.destroy()

    const card = document.createElement('div')
    card.setAttribute('data-composer-card', '')
    const host = document.createElement('div')
    const ta = document.createElement('textarea')
    ta.value = 'line1\nline2'
    ta.selectionStart = 11
    ta.selectionEnd = 11
    host.appendChild(ta)
    card.appendChild(host)
    document.body.appendChild(card)

    host.getBoundingClientRect = () => ({ left: 0, top: 0, right: 200, bottom: 80, width: 200, height: 80, x: 0, y: 0, toJSON: () => ({}) })
    ta.getBoundingClientRect = () => ({ left: 0, top: 0, right: 200, bottom: 80, width: 200, height: 80, x: 0, y: 0, toJSON: () => ({}) })

    const origRAF = globalThis.requestAnimationFrame
    const origCAF = globalThis.cancelAnimationFrame
    const origGetCS = globalThis.getComputedStyle
    ;(globalThis as Record<string, unknown>).requestAnimationFrame = undefined
    ;(globalThis as Record<string, unknown>).cancelAnimationFrame = undefined
    ;(globalThis as Record<string, unknown>).getComputedStyle = undefined

    const ctrl = new SmoothCaretController(document)
    ctrl.attach()
    ta.focus()
    Object.defineProperty(document, 'activeElement', { value: ta, configurable: true })

    // Synchronous schedule fallback + overlapping typing timer
    ctrl.schedule(true)
    ctrl.schedule(true)
    expect(host.querySelector('.ag-cs-smooth-caret')).not.toBeNull()

    // Unfocused editor hides caret
    Object.defineProperty(document, 'activeElement', { value: document.body, configurable: true })
    ctrl.syncNow(false)
    expect(host.querySelector('.ag-cs-smooth-caret')?.getAttribute('data-ag-cs-caret-visible')).toBe('0')

    // Contenteditable with live collapsed vs non-collapsed Selection range
    const ceHost = document.createElement('div')
    const ce = document.createElement('div')
    ce.setAttribute('contenteditable', 'true')
    const ceTn = document.createTextNode('hello')
    ce.appendChild(ceTn)
    ceHost.appendChild(ce)
    card.appendChild(ceHost)
    const boxRect = () => ({ left: 0, top: 0, right: 200, bottom: 40, width: 200, height: 40, x: 0, y: 0, toJSON: () => ({}) })
    ceHost.getBoundingClientRect = boxRect
    ce.getBoundingClientRect = boxRect
    Object.defineProperty(document, 'activeElement', { value: ce, configurable: true })

    const origGetSel = document.getSelection.bind(document)
    let collapsed = true
    document.getSelection = (() => ({
      rangeCount: 1,
      getRangeAt: () => ({
        collapsed,
        startContainer: ceTn,
        getBoundingClientRect: () => ({ left: 20, top: 10, right: 20, bottom: 30, width: 0, height: 20, x: 20, y: 10, toJSON: () => ({}) }),
      }),
    })) as never
    ctrl.syncNow(false)
    expect(ceHost.querySelector('.ag-cs-smooth-caret')?.getAttribute('data-ag-cs-caret-visible')).toBe('1')

    collapsed = false
    ctrl.syncNow(false)
    expect(ceHost.querySelector('.ag-cs-smooth-caret')?.getAttribute('data-ag-cs-caret-visible')).toBe('0')

    // Disconnected caret recreated + null getSelection fallback + pending RAF cancelled on destroy
    ceHost.querySelector('.ag-cs-smooth-caret')?.remove()
    collapsed = true
    ctrl.syncNow(false)
    expect(ceHost.querySelector('.ag-cs-smooth-caret')).not.toBeNull()
    document.getSelection = () => null
    ctrl.syncNow(false)

    globalThis.requestAnimationFrame = origRAF
    globalThis.cancelAnimationFrame = origCAF
    globalThis.getComputedStyle = origGetCS
    document.getSelection = origGetSel
    ctrl.schedule(false)
    ctrl.destroy()
  })
})
