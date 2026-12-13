// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { NativeTabMotion } from '../src/native-tab-motion.ts'
import { MOTION_VISIBILITY_EVENT } from '../src/theme/shared/window-visibility.ts'

let motion: NativeTabMotion
const layer = () => document.querySelector<HTMLElement>('[data-prism-tab-flight]')
const original = Object.getOwnPropertyDescriptor(Element.prototype, 'animate')
const flights: { target: Element; cancel: ReturnType<typeof vi.fn>; finish: () => void }[] = []

beforeEach(() => {
  vi.useFakeTimers()
  document.documentElement.setAttribute('data-ag-cs-motion', 'standard')
  flights.length = 0
  Object.defineProperty(Element.prototype, 'animate', { configurable: true, value(this: Element) {
    const { promise, resolve } = Promise.withResolvers<void>()
    const cancel = vi.fn()
    flights.push({ target: this, cancel, finish: resolve })
    return { cancel, finished: promise }
  } })
  motion = new NativeTabMotion(document)
})

afterEach(() => {
  motion.clear()
  vi.useRealTimers()
  document.body.replaceChildren()
  document.documentElement.removeAttribute('data-ag-cs-motion')
  document.documentElement.removeAttribute('data-prism-motion-occluded')
  if (original) Object.defineProperty(Element.prototype, 'animate', original)
  else Reflect.deleteProperty(Element.prototype, 'animate')
})

function setup() {
  document.body.innerHTML = `<section data-sidebar-right-session="s"><div data-dockkit-strip="p">${['a','b'].map((id, i) => `
    <div tabindex="0" role="tab" aria-selected="${i === 0}"><span data-sidebar-right-tab="${id}" data-sidebar-right-occurrence="${id}:1"><svg></svg></span>
    <button data-dockkit-tab-close><svg></svg></button></div>`).join('')}</div></section>`
  const strip = document.querySelector<HTMLElement>('[data-dockkit-strip]')!
  strip.getBoundingClientRect = () => new DOMRect(100, 50, 320, 40)
  const tabs = [...strip.querySelectorAll<HTMLElement>('[role=tab]')]
  tabs.forEach((tab, i) => { tab.getBoundingClientRect = () => new DOMRect(104 + 100 * i, 55, 96 + i * 24, 30) })
  motion.sync()
  const select = (index: number) => {
    tabs.forEach((tab, i) => tab.setAttribute('aria-selected', String(i === index)))
    motion.sync()
  }
  return { tabs, select, strip }
}

it('follows the selected occurrence rather than focus, and a stale completion cannot retire its replacement', async () => {
  const { tabs, select } = setup()
  tabs[1]!.focus(); motion.sync()
  expect(flights).toHaveLength(0)
  select(1)
  const first = layer()!
  expect(first.style.pointerEvents).toBe('none')
  expect(first.firstElementChild).toBe(flights[0]!.target)
  expect(flights[1]?.target).toBe(tabs[1]!.querySelector('[data-sidebar-right-tab] svg'))
  expect(first.firstElementChild?.getAttribute('style')).toContain('width: 112px')
  select(0)
  const second = layer()!
  expect(first.isConnected).toBe(false)
  for (const effect of flights.slice(0, 2)) { expect(effect.cancel).toHaveBeenCalledOnce(); effect.finish() }
  await vi.advanceTimersByTimeAsync(10)
  expect(second.isConnected).toBe(true)
  expect(document.activeElement).toBe(tabs[1])
  await vi.advanceTimersByTimeAsync(3000)
  expect(layer()).toBeNull()
  expect(vi.getTimerCount()).toBe(0)
})

it('retires on occlusion or detached panes, but leaves active motion alone on blur', () => {
  const { strip, select } = setup()
  select(1)
  window.dispatchEvent(new Event('blur'))
  expect(layer()).not.toBeNull()
  document.documentElement.dataset.prismMotionOccluded = '1'
  window.dispatchEvent(new Event(MOTION_VISIBILITY_EVENT))
  expect(layer()).toBeNull()
  select(0)
  document.documentElement.removeAttribute('data-prism-motion-occluded')
  motion.sync()
  expect(layer()).toBeNull()
  select(1)
  expect(layer()).not.toBeNull()
  strip.remove(); motion.sync()
  expect(layer()).toBeNull()
})

it('skips reused or closed source tabs, low-motion modes and unrelated tablists', () => {
  const { tabs, select, strip } = setup()
  tabs[0]!.firstElementChild!.setAttribute('data-sidebar-right-occurrence', 'a:2')
  select(1)
  tabs[1]!.remove(); select(0)
  strip.append(tabs[1]!)
  for (const tier of ['off', 'subtle']) {
    document.documentElement.dataset.agCsMotion = tier
    select(1); select(0)
  }
  document.documentElement.dataset.agCsMotion = 'ultra'
  strip.parentElement!.removeAttribute('data-sidebar-right-session')
  select(1); select(0)
  expect(flights).toHaveLength(0)
})

it.each(['same-pane', 'reused-occurrence', 'different-session', 'different-pane'] as const)(
  'revalidates the previous occurrence in the replacement DockKit strip: %s', scenario => {
    const { strip } = setup()
    const replacement = strip.cloneNode(true) as HTMLElement
    strip.replaceWith(replacement)
    replacement.getBoundingClientRect = () => new DOMRect(200, 40, 420, 44)
    const [source, destination] = [...replacement.querySelectorAll<HTMLElement>('[role=tab]')]
    source!.getBoundingClientRect = () => new DOMRect(210, 45, 104, 31)
    destination!.getBoundingClientRect = () => new DOMRect(325, 45, 132, 31)
    source!.setAttribute('aria-selected', 'false')
    destination!.setAttribute('aria-selected', 'true')
    if (scenario === 'reused-occurrence') source!.firstElementChild!.setAttribute('data-sidebar-right-occurrence', 'a:2')
    if (scenario === 'different-session') replacement.parentElement!.dataset.sidebarRightSession = 'other'
    if (scenario === 'different-pane') replacement.dataset.dockkitStrip = 'other'
    motion.sync()
    if (scenario !== 'same-pane') {
      expect(flights).toHaveLength(0)
      return
    }
    expect(flights).toHaveLength(2)
    const indicator = layer()!.firstElementChild as HTMLElement
    expect(indicator.style.left).toBe('129px')
    expect(indicator.style.width).toBe('124px')
    expect(flights[1]?.target).toBe(destination!.querySelector('svg'))
    expect(strip.isConnected).toBe(false)
    window.dispatchEvent(new Event('resize'))
    expect(layer()).toBeNull()
  },
)
