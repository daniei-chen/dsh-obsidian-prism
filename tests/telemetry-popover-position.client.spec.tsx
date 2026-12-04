// @vitest-environment jsdom
import { Profiler, useRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { useTelemetryPopoverPosition } from '../src/theme/client/ui/useTelemetryPopoverPosition.ts'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function rect(left: number, top: number, width: number, height: number): DOMRect {
  return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }
}

function Host({ open = true, layoutKey = 'context:bar', missing, avoidComposer = false }: {
  open?: boolean
  layoutKey?: string
  missing?: 'anchor' | 'panel'
  avoidComposer?: boolean
}) {
  const anchorRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const position = useTelemetryPopoverPosition({ open, layoutKey, anchorRef, panelRef, avoidComposer })
  return (
    <div>
      {missing !== 'anchor' && <button ref={anchorRef} type="button" data-testid="anchor">context</button>}
      {open && missing !== 'panel' && <div ref={panelRef} data-testid="panel" style={position ?? { visibility: 'hidden' }} />}
    </div>
  )
}

function geometry(anchor = rect(283, 620, 28, 28), panel = rect(0, 0, 366, 300)) {
  const measured = { anchor, panel }
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return this.dataset['testid'] === 'anchor' ? measured.anchor : measured.panel
  })
  return measured
}

function viewport(width: number, height: number): void {
  vi.stubGlobal('innerWidth', width)
  vi.stubGlobal('innerHeight', height)
}

function observeSizes() {
  const made: Array<{ observed: Element[]; disconnect: ReturnType<typeof vi.fn>; notify: () => void }> = []
  vi.stubGlobal('ResizeObserver', class {
    readonly observed: Element[] = []
    readonly disconnect = vi.fn()
    constructor(callback: ResizeObserverCallback) {
      made.push({ observed: this.observed, disconnect: this.disconnect, notify: () => { callback([], this as unknown as ResizeObserver) } })
    }
    observe(element: Element) { this.observed.push(element) }
  })
  return made
}

describe('telemetry popover viewport positioning', () => {
  it.each([
    { name: 'desktop above and right-aligned', width: 1280, height: 800, anchor: rect(1100, 680, 28, 28), card: rect(0, 0, 396, 320), left: 732, top: 350 },
    { name: '390px sidebar case', width: 390, height: 700, anchor: rect(283, 620, 28, 28), card: rect(0, 0, 366, 300), left: 12, top: 310 },
    { name: 'right edge', width: 390, height: 700, anchor: rect(400, 620, 28, 28), card: rect(0, 0, 224, 130), left: 154, top: 480 },
    { name: 'top and left edges', width: 390, height: 700, anchor: rect(-20, 25, 28, 28), card: rect(0, 0, 304, 300), left: 12, top: 12 },
    { name: 'bottom edge', width: 390, height: 700, anchor: rect(283, 900, 28, 28), card: rect(0, 0, 224, 130), left: 87, top: 558 },
    { name: 'short viewport with oversized content', width: 320, height: 180, anchor: rect(250, 160, 28, 28), card: rect(0, 0, 396, 400), left: 12, top: 12 },
  ])('clamps $name', ({ width, height, anchor, card, left, top }) => {
    viewport(width, height)
    geometry(anchor, card)
    const ui = render(<Host />)
    const panel = ui.getByTestId('panel')
    expect(panel.style.position).toBe('fixed')
    expect(panel.style.left).toBe(`${left}px`)
    expect(panel.style.top).toBe(`${top}px`)
    expect(panel.style.maxWidth).toBe(`${width - 24}px`)
    expect(panel.style.maxHeight).toBe(`${height - 24}px`)
    expect(panel.style.visibility).toBe('')
  })

  it('tracks captured nested scroll, window resize, both element sizes and card replacement without RAF', () => {
    viewport(390, 700)
    const measured = geometry()
    const observers = observeSizes()
    const raf = vi.spyOn(window, 'requestAnimationFrame')
    const ui = render(<Host />)
    const panel = ui.getByTestId('panel')
    expect(observers[0]?.observed).toEqual([panel, ui.getByTestId('anchor')])

    measured.anchor = rect(283, 500, 28, 28)
    fireEvent.scroll(ui.container.firstElementChild!)
    expect(panel.style.top).toBe('190px')

    measured.panel = rect(0, 0, 224, 130)
    act(() => { observers[0]?.notify() })
    expect(panel.style.left).toBe('87px')
    expect(panel.style.top).toBe('360px')

    viewport(320, 180)
    fireEvent.resize(window)
    expect(panel.style.left).toBe('84px')
    expect(panel.style.top).toBe('38px')
    expect(panel.style.maxHeight).toBe('156px')

    measured.panel = rect(0, 0, 304, 300)
    ui.rerender(<Host layoutKey="context:ocean" />)
    expect(panel.style.left).toBe('12px')
    expect(panel.style.top).toBe('12px')
    expect(observers[0]?.disconnect).toHaveBeenCalledOnce()
    expect(raf).not.toHaveBeenCalled()
  })

  it('leaves the native composer and its pet stage unobstructed and releases their size observers', () => {
    viewport(1280, 900)
    const observers = observeSizes()
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.hasAttribute('data-composer-card')) return rect(400, 760, 760, 110)
      if (this.hasAttribute('data-mascot-stage')) return rect(400, 685, 760, 84)
      return this.dataset['testid'] === 'anchor' ? rect(820, 830, 60, 28) : rect(0, 0, 232, 152)
    })
    const ui = render(<div data-composer-card=""><div data-mascot-stage="" /><Host avoidComposer /></div>)
    const panel = ui.getByTestId('panel')
    expect(panel.style.left).toBe('648px')
    expect(panel.style.top).toBe('523px')
    expect(observers[0]?.observed).toHaveLength(4)
    ui.unmount()
    expect(observers[0]?.disconnect).toHaveBeenCalledOnce()
  })

  it('uses the visible viewport offsets and releases viewport listeners, observers and capture scroll on close/unmount', () => {
    viewport(900, 800)
    const visual = Object.assign(new EventTarget(), { width: 390, height: 300, offsetLeft: 40, offsetTop: 100 })
    vi.stubGlobal('visualViewport', visual)
    const measured = geometry(rect(280, 360, 28, 28), rect(0, 0, 366, 400))
    const observers = observeSizes()
    const add = vi.spyOn(window, 'addEventListener')
    const remove = vi.spyOn(window, 'removeEventListener')
    const removeVisual = vi.spyOn(visual, 'removeEventListener')
    const ui = render(<Host />)
    const panel = ui.getByTestId('panel')
    expect(panel.style.left).toBe('52px')
    expect(panel.style.top).toBe('112px')
    expect(panel.style.maxHeight).toBe('276px')

    visual.height = 500
    measured.panel = rect(0, 0, 224, 130)
    act(() => { visual.dispatchEvent(new Event('resize')) })
    expect(panel.style.left).toBe('84px')
    expect(panel.style.top).toBe('220px')
    visual.offsetTop = 250
    act(() => { visual.dispatchEvent(new Event('scroll')) })
    expect(panel.style.top).toBe('262px')

    ui.rerender(<Host open={false} />)
    expect(ui.queryByTestId('panel')).toBeNull()
    expect(observers[0]?.disconnect).toHaveBeenCalledOnce()
    const scroll = add.mock.calls.find(([type]) => type === 'scroll')
    expect(scroll?.[2]).toBe(true)
    expect(remove).toHaveBeenCalledWith('scroll', scroll?.[1], true)
    expect(remove).toHaveBeenCalledWith('resize', scroll?.[1])
    expect(removeVisual).toHaveBeenCalledWith('resize', scroll?.[1])
    expect(removeVisual).toHaveBeenCalledWith('scroll', scroll?.[1])

    const count = observers.length
    fireEvent.resize(window)
    expect(observers).toHaveLength(count)
    ui.rerender(<Host />)
    ui.unmount()
    expect(observers.at(-1)?.disconnect).toHaveBeenCalledOnce()
  })

  it('attaches nothing while closed and still tracks scrolling without ResizeObserver', () => {
    viewport(390, 700)
    vi.stubGlobal('ResizeObserver', undefined)
    const measured = geometry()
    const add = vi.spyOn(window, 'addEventListener')
    const ui = render(<Host open={false} />)
    expect(add.mock.calls.filter(([type]) => type === 'scroll' || type === 'resize')).toEqual([])
    ui.rerender(<Host />)
    measured.anchor = rect(283, 500, 28, 28)
    fireEvent.scroll(ui.container)
    expect(ui.getByTestId('panel').style.top).toBe('190px')
  })

  it.each(['anchor', 'panel'] as const)('waits for a replacement %s before measuring an open card', (missing) => {
    viewport(390, 700)
    const measured = geometry()
    const observers = observeSizes()
    const ui = render(<Host missing={missing} />)
    expect(observers).toHaveLength(0)
    expect(ui.queryByTestId(missing)).toBeNull()
    if (missing === 'anchor') expect(ui.getByTestId('panel').style.visibility).toBe('hidden')

    measured.anchor = rect(283, 500, 28, 28)
    ui.rerender(<Host layoutKey="context:ocean" />)
    const panel = ui.getByTestId('panel')
    expect(panel.style.visibility).toBe('')
    expect(panel.style.top).toBe('190px')
    expect(observers[0]?.observed).toEqual([panel, ui.getByTestId('anchor')])

    ui.rerender(<Host missing={missing} />)
    expect(observers[0]?.disconnect).toHaveBeenCalledOnce()
    if (missing === 'anchor') expect(panel.style.visibility).toBe('hidden')
  })

  it('refreshes size limits without card movement and avoids a commit for duplicate measurements', () => {
    viewport(900, 800)
    geometry(rect(620, 560, 28, 28), rect(0, 0, 224, 130))
    const observers = observeSizes()
    const onRender = vi.fn()
    const ui = render(<Profiler id="telemetry" onRender={onRender}><Host /></Profiler>)
    const panel = ui.getByTestId('panel')

    viewport(880, 800)
    fireEvent.resize(window)
    expect(panel.style.maxWidth).toBe('856px')
    viewport(880, 760)
    fireEvent.resize(window)
    expect(panel.style.maxHeight).toBe('736px')
    expect(panel.style.left).toBe('424px')
    expect(panel.style.top).toBe('420px')

    onRender.mockClear()
    act(() => { observers[0]?.notify() })
    expect(onRender).not.toHaveBeenCalled()
  })

  it('remeasures newly available panel width during resize even without ResizeObserver', () => {
    viewport(390, 700)
    vi.stubGlobal('ResizeObserver', undefined)
    let anchor = rect(350, 620, 28, 28)
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return this.dataset['testid'] === 'anchor'
        ? anchor
        : rect(0, 0, Math.min(396, Number.parseFloat(this.style.maxWidth)), 300)
    })
    const ui = render(<Host />)
    const panel = ui.getByTestId('panel')
    expect(panel.style.left).toBe('12px')
    viewport(700, 700)
    anchor = rect(650, 620, 28, 28)
    fireEvent.resize(window)
    expect(panel.style.maxWidth).toBe('676px')
    expect(panel.style.left).toBe('282px')
  })
})
