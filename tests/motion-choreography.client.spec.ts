// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  MotionChoreographyController,
  type MotionChoreographyConfig,
} from '../src/theme/client/runtime/motion-choreography.ts'
import type { PrismDomReceiver, PrismDomSubscribe } from '../src/theme/client/runtime/dom-observation.ts'
import { MOTION_OCCLUDED_ATTRIBUTE, MOTION_VISIBILITY_EVENT } from '../src/theme/shared/window-visibility.ts'

const SVG_NS = 'http://www.w3.org/2000/svg'
const CONFIG: MotionChoreographyConfig = {
  enabled: true,
  effectiveMotion: 'standard',
  performanceMode: 'balanced',
  composerRestyle: true,
}

let cleanups: Array<() => void> = []
let frames: Map<number, FrameRequestCallback> = new Map()
let nextFrame = 0
let documentHidden = false

function track(controller: MotionChoreographyController): MotionChoreographyController {
  cleanups.push(() => controller.destroy())
  return controller
}

function createObserverStub() {
  let receive: PrismDomReceiver | null = null
  const unsubscribe = vi.fn(() => { receive = null })
  const observe: PrismDomSubscribe = vi.fn((_interests, callback) => {
    receive = callback
    return { active: true, update: vi.fn(), unsubscribe }
  })
  return {
    observe,
    unsubscribe,
    deliver(records: readonly MutationRecord[]) {
      void receive?.(records)
    },
  }
}

function makeSvg(): SVGSVGElement {
  return document.createElementNS(SVG_NS, 'svg')
}

function attributeMutation(target: Node, attributeName: string): MutationRecord {
  return {
    type: 'attributes',
    target,
    attributeName,
    addedNodes: [] as unknown as NodeList,
    removedNodes: [] as unknown as NodeList,
  } as MutationRecord
}

function childListMutation(target: Node, added: Node[] = [], removed: Node[] = []): MutationRecord {
  return {
    type: 'childList',
    target,
    attributeName: null,
    addedNodes: added as unknown as NodeList,
    removedNodes: removed as unknown as NodeList,
  } as MutationRecord
}

function flushFrame(): void {
  const callbacks = [...frames.values()]
  frames.clear()
  for (const callback of callbacks) callback(0)
}

function injected(host: Element, icon?: string): Element | null {
  if (icon === undefined) return host.querySelector('[data-ag-cs-injected-icon="1"]')
  return host.querySelector(`[data-ag-cs-injected-icon="1"][data-anim-icon="${icon}"]`)
}

beforeEach(() => {
  vi.useFakeTimers()
  document.head.replaceChildren()
  document.body.replaceChildren()
  for (const attribute of [
    'data-ag-cs-motion',
    'data-ag-cs-battery-saving',
    'data-ag-cs-ignore-rm',
    MOTION_OCCLUDED_ATTRIBUTE,
    'data-ag-prism-native',
  ]) document.documentElement.removeAttribute(attribute)
  documentHidden = false
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => documentHidden)
  vi.stubGlobal('matchMedia', vi.fn(() => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })))
  frames = new Map()
  nextFrame = 0
  vi.stubGlobal('requestAnimationFrame', vi.fn((callback: FrameRequestCallback) => {
    const id = ++nextFrame
    frames.set(id, callback)
    return id
  }))
  vi.stubGlobal('cancelAnimationFrame', vi.fn((id: number) => { frames.delete(id) }))
})

afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  document.body.replaceChildren()
})

describe('host animated icon signatures, incremental scans, and lifecycle cleanup', () => {
  it('repairs removed injected icons and React-replaced originals without touching native display/hidden ownership', () => {
    const button = document.createElement('button')
    button.setAttribute('data-message-copy', '')
    button.setAttribute('aria-label', 'Copy')
    const original = makeSvg()
    original.style.display = 'inline-flex'
    original.setAttribute('hidden', '')
    button.append(original)
    document.body.append(button)
    const observer = createObserverStub()
    const controller = track(new MotionChoreographyController(document, observer.observe))
    controller.configure(CONFIG)
    controller.attach()

    const injectedBefore = injected(button, 'copy-check')
    expect(injectedBefore).not.toBeNull()
    expect(original.getAttribute('data-ag-cs-orig-svg')).toBe('1')
    expect(original.style.display).toBe('inline-flex')
    expect(original.getAttribute('hidden')).toBe('')

    injectedBefore!.remove()
    observer.deliver([childListMutation(button, [], [injectedBefore!])])
    flushFrame()
    const repaired = injected(button, 'copy-check')
    expect(repaired).not.toBeNull()
    expect(repaired).not.toBe(injectedBefore)
    expect(button.querySelectorAll('[data-anim-icon="copy-check"]')).toHaveLength(1)

    const replacement = makeSvg()
    replacement.style.display = 'block'
    replacement.setAttribute('hidden', '')
    replacement.setAttribute('data-ag-cs-orig-svg', 'foreign')
    const previousChildren = [...button.children]
    button.replaceChildren(replacement)
    observer.deliver([childListMutation(button, [replacement], previousChildren)])
    flushFrame()
    expect(button.querySelectorAll('[data-anim-icon="copy-check"]')).toHaveLength(1)
    expect(replacement.getAttribute('data-ag-cs-orig-svg')).toBe('1')
    expect(original.hasAttribute('data-ag-cs-orig-svg')).toBe(false)
    expect(replacement.style.display).toBe('block')
    expect(replacement.getAttribute('hidden')).toBe('')

    const beforeLabelChange = injected(button, 'copy-check')
    button.setAttribute('aria-label', 'Copy message')
    observer.deliver([attributeMutation(button, 'aria-label')])
    flushFrame()
    expect(injected(button, 'copy-check')).not.toBe(beforeLabelChange)
    expect(button.querySelectorAll('[data-anim-icon="copy-check"]')).toHaveLength(1)

    controller.destroy()
    expect(button.querySelectorAll('svg')).toHaveLength(1)
    expect(button.querySelector('svg')).toBe(replacement)
    expect(replacement.getAttribute('data-ag-cs-orig-svg')).toBe('foreign')
    expect(replacement.style.display).toBe('block')
    expect(replacement.getAttribute('hidden')).toBe('')
  })

  it('handles same-button send/stop switches and leaves model, native stop, foreign, and unconfirmed controls untouched', () => {
    const card = document.createElement('div')
    card.setAttribute('data-composer-card', '')
    const submit = document.createElement('button')
    submit.className = 'native_primary'
    submit.setAttribute('aria-label', '发送消息')
    const submitSvg = makeSvg()
    submit.append(submitSvg)
    card.append(submit)

    const modelRoot = document.createElement('div')
    modelRoot.setAttribute('data-model-selector-root', '')
    const modelControl = document.createElement('button')
    modelControl.setAttribute('data-sidebar-right-expand', '')
    modelControl.append(makeSvg())
    modelRoot.append(modelControl)

    const modelTrigger = document.createElement('button')
    modelTrigger.setAttribute('data-sidebar-right-expand', '')
    modelTrigger.setAttribute('data-testid', 'model-selector-trigger')
    modelTrigger.append(makeSvg())

    const orbitControl = document.createElement('button')
    orbitControl.setAttribute('data-sidebar-right-expand', '')
    const orbitSvg = makeSvg()
    orbitSvg.setAttribute('class', 'ag-spark-orbit-svg')
    orbitControl.append(orbitSvg)

    const stopControl = document.createElement('button')
    stopControl.setAttribute('data-testid', 'stop-button')
    stopControl.setAttribute('data-composer-submit', '')
    stopControl.setAttribute('data-message-copy', '')
    const stopSvg = makeSvg()
    stopControl.append(stopSvg)

    const confirmedExpand = document.createElement('button')
    confirmedExpand.setAttribute('data-sidebar-right-expand', '')
    const expandSvg = makeSvg()
    confirmedExpand.append(expandSvg)

    const toggleAux = document.createElement('button')
    toggleAux.setAttribute('data-testid', 'toggle-aux-sidebar')
    const toggleAuxSvg = makeSvg()
    toggleAux.append(toggleAuxSvg)

    const rightToggle = document.createElement('button')
    rightToggle.setAttribute('data-sidebar-right-toggle', '')
    const rightToggleSvg = makeSvg()
    rightToggle.append(rightToggleSvg)

    const foreign = document.createElement('button')
    foreign.setAttribute('data-details-close', '')
    const foreignSvg = makeSvg()
    foreignSvg.setAttribute('data-ag-cs-orig-svg', 'foreign')
    const foreignInjected = document.createElement('span')
    foreignInjected.setAttribute('data-ag-cs-injected-icon', '1')
    foreign.append(foreignSvg, foreignInjected)
    const foreignHtml = foreign.outerHTML

    document.body.append(card, modelRoot, modelTrigger, orbitControl, stopControl, confirmedExpand, toggleAux, rightToggle, foreign)
    const observer = createObserverStub()
    const controller = track(new MotionChoreographyController(document, observer.observe))
    controller.configure(CONFIG)
    controller.attach()

    expect(submit.getAttribute('data-ag-cs-icon-injected')).toBe('arrow-up-launch')
    expect(injected(submit, 'arrow-up-launch')).not.toBeNull()
    expect(confirmedExpand.getAttribute('data-ag-cs-icon-injected')).toBe('panel-right')
    expect(injected(confirmedExpand, 'panel-right')).not.toBeNull()

    submit.setAttribute('aria-label', '停止生成')
    observer.deliver([attributeMutation(submit, 'aria-label')])
    flushFrame()
    expect(submit.hasAttribute('data-composer-stop')).toBe(true)
    expect(submit.hasAttribute('data-ag-cs-icon-injected')).toBe(false)
    expect(submit.querySelector('.ag-anim-icon')).toBeNull()
    expect(submitSvg.hasAttribute('data-ag-cs-orig-svg')).toBe(false)

    submit.setAttribute('aria-label', '发送消息')
    observer.deliver([attributeMutation(submit, 'aria-label')])
    flushFrame()
    expect(submit.hasAttribute('data-composer-stop')).toBe(false)
    expect(submit.getAttribute('data-ag-cs-icon-injected')).toBe('arrow-up-launch')
    expect(injected(submit, 'arrow-up-launch')).not.toBeNull()

    expect(modelControl.hasAttribute('data-ag-cs-icon-injected')).toBe(false)
    expect(modelControl.querySelector('.ag-anim-icon')).toBeNull()
    expect(modelTrigger.hasAttribute('data-ag-cs-icon-injected')).toBe(false)
    expect(modelTrigger.querySelector('.ag-anim-icon')).toBeNull()
    expect(orbitControl.hasAttribute('data-ag-cs-icon-injected')).toBe(false)
    expect(orbitControl.querySelector('.ag-anim-icon')).toBeNull()
    expect(orbitSvg.hasAttribute('data-ag-cs-orig-svg')).toBe(false)
    expect(stopControl.hasAttribute('data-ag-cs-icon-injected')).toBe(false)
    expect(stopControl.querySelector('.ag-anim-icon')).toBeNull()
    expect(stopSvg.hasAttribute('data-ag-cs-orig-svg')).toBe(false)
    expect(toggleAux.hasAttribute('data-ag-cs-icon-injected')).toBe(false)
    expect(toggleAux.querySelector('.ag-anim-icon')).toBeNull()
    expect(toggleAuxSvg.hasAttribute('data-ag-cs-orig-svg')).toBe(false)
    expect(rightToggle.hasAttribute('data-ag-cs-icon-injected')).toBe(false)
    expect(rightToggle.querySelector('.ag-anim-icon')).toBeNull()
    expect(rightToggleSvg.hasAttribute('data-ag-cs-orig-svg')).toBe(false)
    expect(foreign.outerHTML).toBe(foreignHtml)

    controller.destroy()
    expect(submit.querySelector('.ag-anim-icon')).toBeNull()
    expect(submitSvg.hasAttribute('data-ag-cs-orig-svg')).toBe(false)
    expect(expandSvg.hasAttribute('data-ag-cs-orig-svg')).toBe(false)
  })

  it.each([
    ['hidden', 'wrapper', 'hidden', (wrapper: HTMLElement) => wrapper.setAttribute('hidden', ''), (wrapper: HTMLElement) => wrapper.removeAttribute('hidden')],
    ['inert', 'wrapper', 'inert', (wrapper: HTMLElement) => wrapper.setAttribute('inert', ''), (wrapper: HTMLElement) => wrapper.removeAttribute('inert')],
    ['aria-hidden', 'wrapper', 'aria-hidden', (wrapper: HTMLElement) => wrapper.setAttribute('aria-hidden', 'true'), (wrapper: HTMLElement) => wrapper.removeAttribute('aria-hidden')],
    ['disabled', 'host', 'disabled', (host: HTMLElement) => { (host as HTMLButtonElement).disabled = true }, (host: HTMLElement) => { (host as HTMLButtonElement).disabled = false }],
    ['aria-disabled', 'host', 'aria-disabled', (host: HTMLElement) => host.setAttribute('aria-disabled', 'true'), (host: HTMLElement) => host.removeAttribute('aria-disabled')],
    ['fieldset-disabled', 'fieldset', 'disabled', (wrapper: HTMLElement) => wrapper.setAttribute('disabled', ''), (wrapper: HTMLElement) => wrapper.removeAttribute('disabled')],
  ] as const)('restores injected icons for %s and reinjects when available again', (_name, wrapperKind, attributeName, disable, enable) => {
    const wrapper = document.createElement(wrapperKind === 'fieldset' ? 'fieldset' : 'div')
    const host = document.createElement('button')
    host.setAttribute('data-sidebar-toggle', '')
    const original = makeSvg()
    original.style.display = 'inline-flex'
    original.setAttribute('hidden', '')
    host.append(original)
    wrapper.append(host)
    document.body.append(wrapper)
    const observer = createObserverStub()
    const controller = track(new MotionChoreographyController(document, observer.observe))
    controller.configure(CONFIG)
    controller.attach()
    expect(injected(host, 'panel-left')).not.toBeNull()

    if (wrapperKind === 'host') disable(host)
    else disable(wrapper)
    const changed = wrapperKind === 'host' ? host : wrapper
    observer.deliver([attributeMutation(changed, attributeName)])
    flushFrame()
    expect(host.hasAttribute('data-ag-cs-icon-injected')).toBe(false)
    expect(host.querySelector('.ag-anim-icon')).toBeNull()
    expect(original.hasAttribute('data-ag-cs-orig-svg')).toBe(false)
    expect(original.style.display).toBe('inline-flex')
    expect(original.getAttribute('hidden')).toBe('')

    if (wrapperKind === 'host') enable(host)
    else enable(wrapper)
    observer.deliver([attributeMutation(changed, attributeName)])
    flushFrame()
    expect(host.getAttribute('data-ag-cs-icon-injected')).toBe('panel-left')
    expect(injected(host, 'panel-left')).not.toBeNull()
    expect(original.getAttribute('data-ag-cs-orig-svg')).toBe('1')
    expect(original.style.display).toBe('inline-flex')
    expect(original.getAttribute('hidden')).toBe('')

    controller.destroy()
    expect(host.querySelectorAll('svg')).toHaveLength(1)
    expect(original.hasAttribute('data-ag-cs-orig-svg')).toBe(false)
  })

  it('coalesces observer bursts into bounded incremental root scans and caps overflow to one full scan', () => {
    const first = document.createElement('button')
    first.setAttribute('data-sidebar-toggle', '')
    first.append(makeSvg())
    const second = document.createElement('button')
    second.setAttribute('data-sidebar-toggle', '')
    second.append(makeSvg())
    const overflowRoots = Array.from({ length: 33 }, () => document.createElement('div'))
    document.body.append(first, second, ...overflowRoots)
    const observer = createObserverStub()
    const controller = track(new MotionChoreographyController(document, observer.observe))
    controller.configure(CONFIG)
    controller.attach()

    const docQueries = vi.spyOn(document, 'querySelectorAll')
    const firstQueries = vi.spyOn(first, 'querySelectorAll')
    const syncPass = vi.spyOn(controller, 'syncPass')
    const firstBefore = injected(first, 'panel-left')
    const secondBefore = injected(second, 'panel-left')
    first.setAttribute('aria-label', 'First toggle')
    second.setAttribute('aria-label', 'Second toggle')
    observer.deliver([attributeMutation(first, 'aria-label')])
    observer.deliver([attributeMutation(second, 'aria-label')])

    expect(frames.size).toBe(1)
    expect(syncPass).not.toHaveBeenCalled()
    flushFrame()
    expect(syncPass).toHaveBeenCalledTimes(1)
    expect(injected(first, 'panel-left')).not.toBe(firstBefore)
    expect(injected(second, 'panel-left')).not.toBe(secondBefore)
    expect(document.querySelectorAll).not.toHaveBeenCalledWith(expect.stringContaining('data-sidebar-toggle'))
    expect(first.querySelectorAll).toHaveBeenCalledWith(expect.stringContaining('data-sidebar-toggle'))

    docQueries.mockClear()
    syncPass.mockClear()
    frames.clear()
    observer.deliver(overflowRoots.map(root => attributeMutation(root, 'aria-label')))
    expect(frames.size).toBe(1)
    flushFrame()
    expect(syncPass).toHaveBeenCalledTimes(1)
    const fullHostScans = docQueries.mock.calls.filter(([selector]) => String(selector).includes('data-sidebar-toggle'))
    expect(fullHostScans).toHaveLength(1)
  })

  it('applies 20 icons synchronously and defers overflow in bounded 16-icon frame batches without duplicates', () => {
    const makeButtons = (count: number) => Array.from({ length: count }, () => {
      const button = document.createElement('button')
      button.setAttribute('data-message-copy', '')
      button.append(makeSvg())
      return button
    })
    const firstBatch = makeButtons(20)
    document.body.append(...firstBatch)
    const firstController = track(new MotionChoreographyController(document))
    firstController.configure(CONFIG)
    expect(injected(firstBatch[0]!, 'copy-check')).not.toBeNull()
    expect(injected(firstBatch[19]!, 'copy-check')).not.toBeNull()
    expect(frames.size).toBe(0)
    firstController.destroy()

    document.body.replaceChildren()
    const buttons = makeButtons(40)
    document.body.append(...buttons)
    const controller = track(new MotionChoreographyController(document))
    controller.configure(CONFIG)
    const count = () => document.querySelectorAll('[data-ag-cs-injected-icon="1"]').length
    expect(count()).toBe(16)
    expect(frames.size).toBe(1)
    flushFrame()
    expect(count()).toBe(32)
    expect(frames.size).toBe(1)
    flushFrame()
    expect(count()).toBe(40)
    expect(frames.size).toBe(0)
    for (const button of buttons) {
      expect(button.querySelectorAll('[data-anim-icon="copy-check"]')).toHaveLength(1)
      expect(button.querySelectorAll('svg')).toHaveLength(2)
      expect(button.querySelector('svg')!.getAttribute('data-ag-cs-orig-svg')).toBe('1')
    }
    controller.destroy()
    expect(count()).toBe(0)
    for (const button of buttons) {
      expect(button.querySelectorAll('svg')).toHaveLength(1)
      expect(button.querySelector('svg')!.hasAttribute('data-ag-cs-orig-svg')).toBe(false)
    }
  })

  it('revalidates deferred icons for hidden, removed, and stale-original hosts before their batch runs', () => {
    const buttons = Array.from({ length: 25 }, () => {
      const button = document.createElement('button')
      button.setAttribute('data-message-copy', '')
      button.append(makeSvg())
      return button
    })
    document.body.append(...buttons)
    const controller = track(new MotionChoreographyController(document))
    controller.configure(CONFIG)
    expect(document.querySelectorAll('[data-ag-cs-injected-icon="1"]')).toHaveLength(16)

    buttons[0]!.setAttribute('hidden', '')
    buttons[1]!.remove()
    const replacement = makeSvg()
    buttons[2]!.replaceChildren(replacement)
    flushFrame()
    expect(buttons[0]!.querySelector('.ag-anim-icon')).toBeNull()
    expect(buttons[1]!.querySelector('.ag-anim-icon')).toBeNull()
    expect(buttons[2]!.querySelector('.ag-anim-icon')).toBeNull()
    expect(document.querySelectorAll('[data-ag-cs-injected-icon="1"]')).toHaveLength(22)
    expect(frames.size).toBe(1)

    flushFrame()
    expect(injected(buttons[2]!, 'copy-check')).not.toBeNull()
    expect(replacement.getAttribute('data-ag-cs-orig-svg')).toBe('1')
    expect(document.querySelectorAll('[data-ag-cs-injected-icon="1"]')).toHaveLength(23)
    for (const button of buttons.slice(2)) {
      expect(button.querySelectorAll('[data-anim-icon="copy-check"]')).toHaveLength(1)
    }
    expect(frames.size).toBe(0)
  })

  it('invalidates cached icon signatures on viewport/DPR changes without writing native inline style', () => {
    const button = document.createElement('button')
    button.setAttribute('data-composer-submit', '')
    const original = makeSvg()
    original.style.display = 'inline-flex'
    original.setAttribute('hidden', '')
    button.append(original)
    document.body.append(button)
    const observer = createObserverStub()
    const controller = track(new MotionChoreographyController(document, observer.observe))
    controller.configure(CONFIG)
    controller.attach()
    const first = injected(button, 'arrow-up-launch')
    expect(first).not.toBeNull()

    const width = vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(window.innerWidth + 120)
    const dpr = vi.spyOn(window, 'devicePixelRatio', 'get').mockReturnValue(2)
    window.dispatchEvent(new Event('resize'))
    expect(frames.size).toBe(0)
    controller.syncPass()
    const second = injected(button, 'arrow-up-launch')
    expect(second).not.toBeNull()
    expect(second).not.toBe(first)
    expect(button.querySelectorAll('[data-anim-icon="arrow-up-launch"]')).toHaveLength(1)
    expect(original.style.display).toBe('inline-flex')
    expect(original.getAttribute('hidden')).toBe('')
    width.mockRestore()
    dpr.mockRestore()

    controller.destroy()
    expect(button.querySelectorAll('svg')).toHaveLength(1)
    expect(original.hasAttribute('data-ag-cs-orig-svg')).toBe(false)
  })

  it('pauses icons for hidden, occlusion, and reduced-motion policy while ordinary blur continues motion', () => {
    const host = document.createElement('button')
    host.setAttribute('data-sidebar-toggle', '')
    const original = makeSvg()
    host.append(original)
    document.body.append(host)
    const observer = createObserverStub()
    const controller = track(new MotionChoreographyController(document, observer.observe))
    controller.configure(CONFIG)
    controller.attach()
    expect(injected(host, 'panel-left')).not.toBeNull()

    window.dispatchEvent(new Event('blur'))
    host.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }))
    expect(injected(host, 'panel-left')).not.toBeNull()
    expect(frames.size).toBe(0)

    document.documentElement.setAttribute(MOTION_OCCLUDED_ATTRIBUTE, '1')
    window.dispatchEvent(new Event(MOTION_VISIBILITY_EVENT))
    expect(host.hasAttribute('data-ag-cs-icon-injected')).toBe(false)
    expect(original.hasAttribute('data-ag-cs-orig-svg')).toBe(false)
    expect(frames.size).toBe(0)
    document.documentElement.removeAttribute(MOTION_OCCLUDED_ATTRIBUTE)
    window.dispatchEvent(new Event(MOTION_VISIBILITY_EVENT))
    expect(frames.size).toBe(1)
    flushFrame()
    expect(injected(host, 'panel-left')).not.toBeNull()

    document.documentElement.setAttribute('data-ag-cs-motion', 'off')
    window.dispatchEvent(new Event('ag-prism-rm-change'))
    expect(host.hasAttribute('data-ag-cs-icon-injected')).toBe(false)
    document.documentElement.removeAttribute('data-ag-cs-motion')
    window.dispatchEvent(new Event('ag-prism-rm-change'))
    flushFrame()
    expect(injected(host, 'panel-left')).not.toBeNull()

    const reducedQuery = vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
    vi.stubGlobal('matchMedia', reducedQuery)
    window.dispatchEvent(new Event('ag-prism-rm-change'))
    expect(host.hasAttribute('data-ag-cs-icon-injected')).toBe(false)
    const activeQuery = vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
    vi.stubGlobal('matchMedia', activeQuery)
    window.dispatchEvent(new Event('ag-prism-rm-change'))
    flushFrame()
    expect(injected(host, 'panel-left')).not.toBeNull()

    documentHidden = true
    document.dispatchEvent(new Event('visibilitychange'))
    expect(host.hasAttribute('data-ag-cs-icon-injected')).toBe(false)
    expect(frames.size).toBe(0)
    documentHidden = false
    document.dispatchEvent(new Event('visibilitychange'))
    expect(frames.size).toBe(1)
    flushFrame()
    expect(injected(host, 'panel-left')).not.toBeNull()

    controller.destroy()
    expect(host.querySelectorAll('svg')).toHaveLength(1)
    expect(original.hasAttribute('data-ag-cs-orig-svg')).toBe(false)
  })

  it('removes policy, visibility, viewport, observer, and deferred-frame work on destroy', () => {
    const buttons = Array.from({ length: 30 }, () => {
      const button = document.createElement('button')
      button.setAttribute('data-message-copy', '')
      button.append(makeSvg())
      return button
    })
    document.body.append(...buttons)
    const observer = createObserverStub()
    const controller = new MotionChoreographyController(document, observer.observe)
    const docAdd = vi.spyOn(document, 'addEventListener')
    const docRemove = vi.spyOn(document, 'removeEventListener')
    const winAdd = vi.spyOn(window, 'addEventListener')
    const winRemove = vi.spyOn(window, 'removeEventListener')
    controller.configure(CONFIG)
    controller.attach()
    expect(frames.size).toBe(1)

    const lifecycleTypes = new Set([
      'visibilitychange',
      MOTION_VISIBILITY_EVENT,
      'resize',
      'ag-prism-rm-change',
    ])
    const added = [
      ...docAdd.mock.calls.filter(([type]) => lifecycleTypes.has(type)).map(([type, listener]) => ({ target: 'doc', type, listener })),
      ...winAdd.mock.calls.filter(([type]) => lifecycleTypes.has(type)).map(([type, listener]) => ({ target: 'win', type, listener })),
    ]
    expect(added.length).toBeGreaterThanOrEqual(4)

    controller.destroy()
    expect(observer.unsubscribe).toHaveBeenCalledTimes(1)
    expect(frames.size).toBe(0)
    for (const entry of added) {
      const calls = entry.target === 'doc' ? docRemove.mock.calls : winRemove.mock.calls
      expect(calls.some(([type, listener]) => type === entry.type && listener === entry.listener)).toBe(true)
    }
    expect(document.querySelectorAll('[data-ag-cs-injected-icon="1"]')).toHaveLength(0)
    document.documentElement.setAttribute(MOTION_OCCLUDED_ATTRIBUTE, '1')
    window.dispatchEvent(new Event(MOTION_VISIBILITY_EVENT))
    document.dispatchEvent(new Event('visibilitychange'))
    observer.deliver([attributeMutation(buttons[0]!, 'aria-label')])
    flushFrame()
    expect(document.querySelectorAll('[data-ag-cs-injected-icon="1"]')).toHaveLength(0)
    expect(frames.size).toBe(0)
  })
})
