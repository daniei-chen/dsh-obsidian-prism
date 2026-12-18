// @vitest-environment jsdom
import { fireEvent } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { NativeTabMotion } from '../src/native-tab-motion.ts'
import {
  inSidebarCorridor,
  SidePanelHoverSession,
} from '../src/theme/shared/side-panel-vtabs-collapse.ts'
import {
  collectVtabsActiveTabs,
  isVtabsTabActive,
} from '../src/theme/shared/side-panel-vtabs-dom.ts'
import {
  isVtabsNativeSashTarget,
  isVtabsPrimaryPointer,
} from '../src/theme/shared/side-panel-vtabs-sash.ts'

const originalAnimate = Object.getOwnPropertyDescriptor(Element.prototype, 'animate')
const flights: { target: Element; cancel: ReturnType<typeof vi.fn>; finish: () => void }[] = []
let motion: NativeTabMotion

function hoverFixture(mode: 'closed' | 'preview') {
  document.body.innerHTML = `
    <button id="trigger">Tabs</button>
    <div id="panel"><button id="row">Browser</button></div>
    <div id="sash" data-sash-handle></div>`
  const trigger = document.querySelector<HTMLElement>('#trigger')!
  const panel = document.querySelector<HTMLElement>('#panel')!
  const sash = document.querySelector<HTMLElement>('#sash')!
  const preview = vi.fn()
  const close = vi.fn()
  const session = new SidePanelHoverSession({ trigger, panel, mode, preview, close }).attach()
  return { trigger, panel, sash, preview, close, session }
}

function motionFixture() {
  document.body.innerHTML = `<section data-sidebar-right-session="s"><div data-dockkit-strip="p">${
    ['a', 'b'].map((id, index) => `
      <div role="tab" data-active="${index === 0}">
        <span data-sidebar-right-tab="${id}" data-sidebar-right-occurrence="${id}:1"><svg></svg></span>
      </div>`).join('')
  }</div></section>`
  const strip = document.querySelector<HTMLElement>('[data-dockkit-strip]')!
  strip.getBoundingClientRect = () => new DOMRect(100, 50, 320, 40)
  const tabs = [...strip.querySelectorAll<HTMLElement>('[role="tab"]')]
  tabs.forEach((tab, index) => { tab.getBoundingClientRect = () => new DOMRect(104 + index * 100, 55, 96, 30) })
  motion.sync()
  const select = (index: number) => {
    tabs.forEach((tab, i) => tab.setAttribute('data-active', String(i === index)))
    motion.sync()
  }
  return { strip, tabs, select }
}

beforeEach(() => {
  vi.useFakeTimers()
  document.documentElement.setAttribute('data-ag-cs-motion', 'standard')
  flights.length = 0
  Object.defineProperty(Element.prototype, 'animate', {
    configurable: true,
    value(this: Element) {
      const { promise, resolve } = Promise.withResolvers<void>()
      const cancel = vi.fn()
      flights.push({ target: this, cancel, finish: resolve })
      return { cancel, finished: promise }
    },
  })
  motion = new NativeTabMotion(document)
})

afterEach(() => {
  motion.clear()
  vi.useRealTimers()
  document.body.replaceChildren()
  for (const attribute of [
    'data-ag-cs-motion', 'data-ag-cs-resizing', 'data-ag-cs-sidebar-collapsed',
    'data-ag-cs-side-panel-vertical-tabs', 'data-ag-dock-sheet-yield',
    'data-has-browser-hole', 'data-has-drawer-browser-hole',
  ]) document.documentElement.removeAttribute(attribute)
  document.body.removeAttribute('data-has-browser-hole')
  if (originalAnimate) Object.defineProperty(Element.prototype, 'animate', originalAnimate)
  else Reflect.deleteProperty(Element.prototype, 'animate')
})

it('lets the latest keyboard navigation supersede pointer intent and cancels it on pointerdown', () => {
  const first = hoverFixture('closed')
  fireEvent.pointerEnter(first.trigger, { pointerType: 'mouse' })
  fireEvent.pointerDown(first.trigger, { pointerType: 'mouse', button: 0, buttons: 1 })
  fireEvent.keyDown(document, { key: 'Tab' })
  first.trigger.focus()
  vi.advanceTimersByTime(180)
  expect(first.preview).toHaveBeenCalledOnce()
  first.session.dispose()

  const second = hoverFixture('closed')
  fireEvent.keyDown(document, { key: 'Tab' })
  second.trigger.focus()
  fireEvent.pointerDown(document.body, { pointerType: 'mouse', button: 0 })
  vi.advanceTimersByTime(180)
  expect(second.preview).not.toHaveBeenCalled()
  second.session.dispose()
})

it('keeps a crossing alive through the whole facing union, not only the narrow seam', () => {
  const state = hoverFixture('preview')
  vi.spyOn(state.trigger, 'getBoundingClientRect').mockReturnValue(new DOMRect(170, 10, 28, 28))
  vi.spyOn(state.panel, 'getBoundingClientRect').mockReturnValue(new DOMRect(80, 46, 240, 200))
  fireEvent.pointerLeave(state.trigger, { clientX: 171, clientY: 40, relatedTarget: document.body })
  fireEvent.pointerMove(document.body, { clientX: 90, clientY: 80 })
  vi.advanceTimersByTime(400)
  expect(state.close).not.toHaveBeenCalled()
  expect(inSidebarCorridor(new DOMRect(170, 10, 28, 28), new DOMRect(80, 46, 240, 200), 90, 80)).toBe(true)
  fireEvent.pointerMove(document.body, { clientX: 10, clientY: 10 })
  vi.advanceTimersByTime(260)
  expect(state.close).toHaveBeenCalledOnce()
  state.session.dispose()
})

it('holds a hover preview during a native sash drag and dismisses after the native gesture ends', () => {
  const state = hoverFixture('preview')
  expect(isVtabsNativeSashTarget(state.sash)).toBe(true)
  expect(isVtabsPrimaryPointer({ button: 2 } as MouseEvent)).toBe(false)
  fireEvent.pointerLeave(state.trigger, { clientX: 10, clientY: 10, relatedTarget: document.body })
  fireEvent.pointerDown(state.sash, { pointerType: 'mouse', button: 0, buttons: 1 })
  vi.advanceTimersByTime(500)
  expect(state.close).not.toHaveBeenCalled()
  fireEvent.pointerUp(state.sash, { pointerType: 'mouse', button: 0 })
  vi.advanceTimersByTime(259)
  expect(state.close).not.toHaveBeenCalled()
  vi.advanceTimersByTime(1)
  expect(state.close).toHaveBeenCalledOnce()
  state.session.dispose()
})

it('reads Harness active markers without treating hidden tabs or false ARIA as active', () => {
  document.body.innerHTML = `<section data-sidebar-right-session="s"><div data-dockkit-strip="p">
    <div role="tab" data-active="true"><span data-sidebar-right-tab="a" data-sidebar-right-occurrence="a:1"></span></div>
    <div role="tab" aria-selected="false" data-state="active"><span data-sidebar-right-tab="b" data-sidebar-right-occurrence="b:1"></span></div>
    <div role="tab" data-state="active" style="display: none"><span data-sidebar-right-tab="c" data-sidebar-right-occurrence="c:1"></span></div>
  </div></section>`
  const tabs = [...document.querySelectorAll<HTMLElement>('[role="tab"]')]
  expect(tabs.map(isVtabsTabActive)).toEqual([true, false, true])
  expect(collectVtabsActiveTabs(document).map(view => view.tab)).toEqual(['a'])
})

it('retires a native-tab flight when the strip is replaced or native layout state changes', async () => {
  const { strip, select } = motionFixture()
  select(1)
  expect(document.querySelector('[data-prism-tab-flight]')).not.toBeNull()

  const replacement = strip.cloneNode(true) as HTMLElement
  strip.replaceWith(replacement)
  replacement.getBoundingClientRect = () => new DOMRect(100, 50, 320, 40)
  ;[...replacement.querySelectorAll<HTMLElement>('[role="tab"]')]
    .forEach((tab, index) => { tab.getBoundingClientRect = () => new DOMRect(104 + index * 100, 55, 96, 30) })
  motion.sync()
  expect(document.querySelector('[data-prism-tab-flight]')).toBeNull()
  expect(flights[0]?.cancel).toHaveBeenCalledOnce()

  const replacementTabs = [...replacement.querySelectorAll<HTMLElement>('[role="tab"]')]
  replacementTabs.forEach((tab, index) => tab.setAttribute('data-active', String(index === 0)))
  motion.sync()
  expect(document.querySelector('[data-prism-tab-flight]')).not.toBeNull()
  document.documentElement.setAttribute('data-ag-cs-sidebar-collapsed', '1')
  await Promise.resolve()
  expect(document.querySelector('[data-prism-tab-flight]')).toBeNull()

  replacementTabs.forEach((tab, index) => tab.setAttribute('data-active', String(index === 1)))
  motion.sync()
  expect(document.querySelector('[data-prism-tab-flight]')).not.toBeNull()
  document.body.setAttribute('data-has-browser-hole', 'true')
  await Promise.resolve()
  expect(document.querySelector('[data-prism-tab-flight]')).toBeNull()
})
