// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { NativeTabMotion } from '../src/native-tab-motion.ts'
import {
  findNativeTabResource,
  nativeTabPaneKey,
  nativeTabResourceFingerprint,
  sameNativeTabResource,
} from '../src/theme/shared/side-panel-vtabs-resource.ts'
import { sidePanelVtabsMotionPolicy } from '../src/theme/shared/side-panel-vtabs-motion.ts'

const originalAnimate = Object.getOwnPropertyDescriptor(Element.prototype, 'animate')
const flights: { target: Element; cancel: ReturnType<typeof vi.fn>; finish: () => void }[] = []
let motion: NativeTabMotion

function setup() {
  document.body.innerHTML = `<section data-sidebar-right-session="s"><div data-dockkit-strip="p">${['a', 'b'].map((id, index) => `
    <div role="tab" aria-selected="${index === 0}"><span data-sidebar-right-tab="${id}" data-sidebar-right-occurrence="${id}:1"><svg></svg></span></div>`).join('')}</div></section>`
  const strip = document.querySelector<HTMLElement>('[data-dockkit-strip]')!
  strip.getBoundingClientRect = () => new DOMRect(100, 50, 320, 40)
  const tabs = [...strip.querySelectorAll<HTMLElement>('[role="tab"]')]
  tabs.forEach((tab, index) => { tab.getBoundingClientRect = () => new DOMRect(104 + index * 100, 55, 96, 30) })
  motion.sync()
  const select = (index: number) => {
    tabs.forEach((tab, i) => tab.setAttribute('aria-selected', String(i === index)))
    motion.sync()
  }
  return { tabs, select }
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
    'data-ag-cs-motion', 'data-ag-cs-perf-mode', 'data-ag-cs-battery-saving',
    'data-ag-cs-resizing', 'data-ag-cs-win-blur', 'data-prism-motion-occluded',
  ]) document.documentElement.removeAttribute(attribute)
  if (originalAnimate) Object.defineProperty(Element.prototype, 'animate', originalAnimate)
  else Reflect.deleteProperty(Element.prototype, 'animate')
})

it('shares the native tier, resize, power and blurred performance gates', () => {
  expect(sidePanelVtabsMotionPolicy(document)).toMatchObject({ allowed: true, tier: 'standard' })
  for (const [name, value] of [
    ['data-ag-cs-motion', 'subtle'],
    ['data-ag-cs-perf-mode', 'performance'],
    ['data-ag-cs-perf-mode', 'eco'],
    ['data-ag-cs-battery-saving', '1'],
    ['data-ag-cs-resizing', '1'],
    ['data-prism-motion-occluded', '1'],
  ] as const) {
    document.documentElement.setAttribute(name, value)
    expect(sidePanelVtabsMotionPolicy(document).allowed).toBe(false)
    document.documentElement.removeAttribute(name)
  }
  document.documentElement.setAttribute('data-ag-cs-motion', 'ultra')
  expect(sidePanelVtabsMotionPolicy(document)).toMatchObject({ allowed: true, tier: 'ultra' })
})

it('retires an in-flight bar as soon as a native policy input rejects motion', async () => {
  const { select } = setup()
  select(1)
  expect(document.querySelector('[data-prism-tab-flight]')).not.toBeNull()
  document.documentElement.setAttribute('data-ag-cs-resizing', '1')
  await Promise.resolve()
  expect(document.querySelector('[data-prism-tab-flight]')).toBeNull()
  expect(flights[0]?.cancel).toHaveBeenCalledOnce()
})

it('stops a stale flight when the replacement strip no longer contains the source occurrence', () => {
  const { tabs, select } = setup()
  select(1)
  expect(document.querySelector('[data-prism-tab-flight]')).not.toBeNull()
  tabs[1]!.firstElementChild!.removeAttribute('data-sidebar-right-occurrence')
  tabs[0]!.setAttribute('aria-selected', 'true')
  tabs[1]!.setAttribute('aria-selected', 'false')
  motion.sync()
  expect(document.querySelector('[data-prism-tab-flight]')).toBeNull()
  expect(flights[0]?.cancel).toHaveBeenCalledOnce()
  expect(flights).toHaveLength(2)
})

it('fences Prism state by native resource content without retaining resources', () => {
  const records = [
    { id: 'tab-1', kind: 'terminal', contentId: 'shell:one' },
    { id: 'tab-2', kind: 'browser', contentId: 'https://example.test' },
  ]
  expect(nativeTabResourceFingerprint(records[0]!)).toBe('terminal\u0000shell:one')
  expect(sameNativeTabResource(records[0]!, { kind: 'terminal', contentId: 'shell:one' })).toBe(true)
  expect(sameNativeTabResource(records[0]!, { kind: 'terminal', contentId: 'shell:two' })).toBe(false)
  expect(findNativeTabResource(records, 'tab-1', { kind: 'terminal', contentId: 'shell:one' })?.id).toBe('tab-1')
  expect(findNativeTabResource(records, 'tab-1', { kind: 'browser', contentId: 'shell:one' })).toBeUndefined()
  expect(nativeTabPaneKey('session', 'pane')).toBe('["session","pane"]')
})
