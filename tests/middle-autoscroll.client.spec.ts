// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MiddleAutoscrollController, computeMiddleAutoscrollVelocity } from '../src/theme/client/runtime/middle-autoscroll.ts'
import { WorkbenchEnhancer, MIN_CODE_FOLD_LINES, SIDEBAR_FOLD_LIMIT } from '../src/theme/client/runtime/workbench-enhancer.ts'
import { DEFAULT_PRISM_SETTINGS } from '../src/theme/shared/schema.ts'
import type { PrismDomSubscribe } from '../src/theme/client/runtime/dom-observation.ts'
import scrollShield from '../src/theme/client/runtime/adaptation-upstream/context-guard-shield.cjs'

let clock: number
let nextFrame: number
let frames: Map<number, FrameRequestCallback>
let disposables: { destroy(): void }[]

function metrics(element: HTMLElement, values: Record<string, number>): void {
  for (const [key, value] of Object.entries(values)) Object.defineProperty(element, key, { configurable: true, value })
}

function fixture(sessionId = 'session-a') {
  const content = document.createElement('main')
  content.setAttribute('data-conversation-content', '')
  content.setAttribute('data-conversation-session', sessionId)
  content.setAttribute('data-content-phase', 'active')
  content.innerHTML = '<div data-conversation-scroll style="overflow-y:auto"><div data-chat-following-tail><div data-chat-flow><p data-assistant-markdown>Readable message</p></div></div><div data-composer-seat><div contenteditable="true" data-composer-input>Draft</div></div><button data-scroll-to-bottom data-prism-scroll-native>Bottom</button></div>'
  document.body.appendChild(content)
  const port = content.querySelector<HTMLElement>('[data-conversation-scroll]')!
  metrics(port, { scrollHeight: 3000, clientHeight: 600, scrollWidth: 600, clientWidth: 600 })
  port.scrollTop = 500
  return { content, port, flow: port.querySelector<HTMLElement>('[data-chat-flow]')!,
    message: port.querySelector<HTMLElement>('p')!, editor: port.querySelector<HTMLElement>('[data-composer-input]')!,
    tail: port.querySelector<HTMLButtonElement>('[data-scroll-to-bottom]')! }
}

function mouse(target: EventTarget, type: string, options: MouseEventInit = {}): MouseEvent {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: 200, clientY: 200, ...options })
  target.dispatchEvent(event)
  return event
}

function middle(target: EventTarget, options: MouseEventInit = {}): MouseEvent {
  return mouse(target, 'mousedown', { button: 1, buttons: 4, ...options })
}

function move(dy: number, buttons = 4, dx = 0): void {
  mouse(window, 'pointermove', { clientX: 200 + dx, clientY: 200 + dy, buttons })
}

function frame(ms = 16): void {
  clock += ms
  const pending = [...frames.values()]
  frames.clear()
  for (const run of pending) run(clock)
}

function controller(onStart?: () => void): MiddleAutoscrollController {
  const instance = new MiddleAutoscrollController({ doc: document, win: window, now: () => clock, onStart })
  disposables.push(instance)
  return instance
}

function cruise(target: EventTarget, instance: MiddleAutoscrollController): void {
  expect(middle(target).defaultPrevented).toBe(true)
  clock += 60
  mouse(target, 'pointerup', { button: 1 })
  mouse(target, 'mouseup', { button: 1 })
  expect(instance.getState()).toEqual({ active: true, mode: 'cruise' })
  expect(mouse(target, 'auxclick', { button: 1 }).defaultPrevented).toBe(true)
}

const noObservation: PrismDomSubscribe = () => ({ active: true, update: () => {}, unsubscribe: () => {} })
function enhancer(settings = DEFAULT_PRISM_SETTINGS): WorkbenchEnhancer {
  const instance = new WorkbenchEnhancer(settings, 'en', document, window, noObservation)
  disposables.push(instance)
  instance.attach()
  return instance
}

beforeEach(() => {
  vi.useFakeTimers()
  document.body.replaceChildren()
  document.documentElement.removeAttribute('data-ag-prism-native')
  document.documentElement.removeAttribute('data-ag-cs-motion')
  Object.defineProperty(document, 'hidden', { configurable: true, value: false })
  clock = 1000
  nextFrame = 0
  frames = new Map()
  disposables = []
  vi.spyOn(window.performance, 'now').mockImplementation(() => clock)
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => {
    const id = ++nextFrame
    frames.set(id, callback)
    return id
  })
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(id => { frames.delete(id) })
})

afterEach(() => {
  for (const instance of disposables) instance.destroy()
  document.body.replaceChildren()
  document.documentElement.removeAttribute('data-ag-prism-native')
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('beta.10 native middle autoscroll', () => {
  it('admits this scrollport’s middle gesture through an active context shield and restores its pin afterwards', () => {
    const native = fixture()
    let shield: ReturnType<typeof scrollShield.engageScrollShield> | null = null
    shield = scrollShield.engageScrollShield({ doc: document, nowFn: () => clock, shieldMs: 2000, maxMs: 5000,
      getStartCid: () => 'session-a', detectCascadeId: () => 'session-a', isStreaming: () => false,
      isDestroyed: () => false, onUserScrollAt: vi.fn(), getActiveShield: () => shield,
      setActiveShield: (value: typeof shield) => { shield = value }, findConvView: () => native.content })
    try {
      native.port.scrollTop = 800
      expect(native.port.scrollTop).toBe(500)
      cruise(native.message, controller())
      expect(native.port.getAttribute('data-prism-middle-scroll')).toBe('1')
      move(80, 0); frame(); frame(150)
      const moved = native.port.scrollTop
      expect(moved).toBeGreaterThan(500)
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      expect(native.port.hasAttribute('data-prism-middle-scroll')).toBe(false)
      native.port.scrollTop = moved + 500
      expect(native.port.scrollTop).toBe(moved)
    } finally { shield?.release() }
    native.port.scrollTop = 900
    expect(native.port.scrollTop).toBe(900)
  })

  it('retains the upstream deadzone, direction, acceleration and speed cap', () => {
    for (const dy of [-8, -1, 0, 1, 8, Number.NaN, Number.POSITIVE_INFINITY]) expect(computeMiddleAutoscrollVelocity(dy)).toBe(0)
    expect(computeMiddleAutoscrollVelocity(60)).toBeCloseTo(52 * 4.2 + 52 ** 1.55 * .42)
    expect(computeMiddleAutoscrollVelocity(-60)).toBe(-computeMiddleAutoscrollVelocity(60))
    expect(computeMiddleAutoscrollVelocity(10000)).toBe(3200)
  })

  it.each(['light', 'dark'] as const)('renders the beta.10 %s reticle and directional feedback without taking focus', theme => {
    document.documentElement.setAttribute('data-ag-cs-theme', theme)
    const native = fixture()
    const instance = controller()
    const focused = document.activeElement
    try {
      middle(native.message)
      const ring = document.querySelector<HTMLElement>('.ag-cs-mid-scroll-reticle')!
      expect(ring.style.background).toBe(theme === 'dark' ? 'rgba(16, 19, 27, 0.82)' : 'rgba(248, 250, 254, 0.88)')
      expect(ring.style.pointerEvents).toBe('none')
      const [up, dot, down] = [...ring.children] as HTMLElement[]
      expect(dot!.style.background).toBe(theme === 'dark' ? 'rgb(138, 180, 248)' : 'rgb(37, 99, 235)')
      expect(up!.style.opacity).toBe('0.42')
      move(-60)
      expect(up!.style.opacity).toBe('0.98')
      expect(down!.style.opacity).toBe('0.34')
      move(60)
      expect(up!.style.opacity).toBe('0.34')
      expect(down!.style.opacity).toBe('0.98')
      move(0)
      expect(frames.size).toBe(0)
      expect(document.activeElement).toBe(focused)
      instance.stop()
      expect(ring.isConnected).toBe(false)
    } finally { document.documentElement.removeAttribute('data-ag-cs-theme') }
  })

  it('uses no idle scans, observers, animation frames or timers and leaves normal click/input alone', async () => {
    const native = fixture()
    const observe = vi.spyOn(MutationObserver.prototype, 'observe')
    const instance = controller()
    const query = vi.spyOn(document, 'querySelector')
    const queryAll = vi.spyOn(document, 'querySelectorAll')
    const closest = vi.spyOn(native.message, 'closest')
    const click = vi.fn()
    const input = vi.fn()
    native.tail.addEventListener('click', click)
    native.editor.addEventListener('input', input)
    expect(mouse(native.message, 'mousedown', { button: 0, buttons: 1 }).defaultPrevented).toBe(false)
    expect(mouse(native.message, 'mousedown', { button: 2, buttons: 2 }).defaultPrevented).toBe(false)
    native.tail.click()
    native.editor.focus()
    native.editor.dispatchEvent(new InputEvent('input', { bubbles: true, data: 'x' }))
    await vi.advanceTimersByTimeAsync(10000)
    expect(instance.isActive()).toBe(false)
    expect(click).toHaveBeenCalledOnce()
    expect(input).toHaveBeenCalledOnce()
    expect(document.activeElement).toBe(native.editor)
    expect(closest).not.toHaveBeenCalled()
    expect(query).not.toHaveBeenCalled()
    expect(queryAll).not.toHaveBeenCalled()
    expect(observe).not.toHaveBeenCalled()
    expect(window.requestAnimationFrame).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it.each([
    ['link', '<a href="/native"><span>Open</span></a>'],
    ['button', '<button><span>Copy</span></button>'],
    ['input', '<input>'], ['textarea', '<textarea></textarea>'], ['select', '<select><option>Choice</option></select>'],
    ['editable', '<div contenteditable="plaintext-only"><span>Draft</span></div>'],
    ['editor', '<div class="monaco-editor"><span>Code</span></div>'],
    ['terminal', '<div class="xterm"><span>Shell</span></div>'],
    ['tab', '<div role="tab"><span>Tab</span></div>'],
    ['slider', '<div role="slider"><span>Effort</span></div>'],
    ['disclosure', '<details><summary><span>Details</span></summary></details>'],
    ['dialog', '<div role="dialog"><p>Popover</p></div>'],
  ])('leaves middle clicks on %s descendants unconsumed', (_name, html) => {
    const native = fixture()
    native.message.innerHTML = html
    const instance = controller()
    const target = native.message.querySelector('span, option, p, input, textarea') ?? native.message.firstElementChild!
    expect(middle(target).defaultPrevented).toBe(false)
    expect(mouse(target, 'auxclick', { button: 1 }).defaultPrevented).toBe(false)
    expect(instance.isActive()).toBe(false)
    expect(frames.size).toBe(0)
  })

  it('excludes the native composer seat even when its non-editable background is in the shared scrollport', () => {
    const native = fixture()
    const instance = controller()
    expect(middle(native.editor.parentElement!).defaultPrevented).toBe(false)
    expect(instance.isActive()).toBe(false)
  })

  it.each(['ctrlKey', 'altKey', 'metaKey', 'shiftKey'] as const)('preserves modified %s middle presses and prevented/chorded presses', key => {
    const native = fixture()
    const instance = controller()
    expect(middle(native.message, { [key]: true }).defaultPrevented).toBe(false)
    expect(middle(native.message, { buttons: 5 }).defaultPrevented).toBe(false)
    const prevented = new MouseEvent('mousedown', { button: 1, buttons: 4, bubbles: true, cancelable: true })
    prevented.preventDefault()
    native.message.dispatchEvent(prevented)
    expect(instance.isActive()).toBe(false)
  })

  it('requires an active native session with messages, never a sidebar, page, settings or home scrollport', () => {
    const native = fixture()
    const instance = controller()
    const unrelated = document.createElement('aside')
    unrelated.style.overflowY = 'auto'
    metrics(unrelated, { scrollHeight: 4000, clientHeight: 600 })
    document.body.appendChild(unrelated)
    metrics(document.documentElement, { scrollHeight: 8000, clientHeight: 800 })
    for (const target of [document.body, unrelated]) expect(middle(target).defaultPrevented).toBe(false)
    native.content.setAttribute('data-content-phase', 'home')
    expect(middle(native.message).defaultPrevented).toBe(false)
    native.content.setAttribute('data-content-phase', 'active')
    native.content.removeAttribute('data-conversation-session')
    expect(middle(native.message).defaultPrevented).toBe(false)
    native.content.setAttribute('data-conversation-session', 'session-a')
    native.content.setAttribute('data-phase', 'leaving')
    expect(middle(native.message).defaultPrevented).toBe(false)
    native.content.removeAttribute('data-phase')
    native.flow.remove()
    expect(middle(native.port).defaultPrevented).toBe(false)
    expect(instance.isActive()).toBe(false)
  })

  it('yields to horizontal code/table scrollers and nested vertical readers without falling through to the conversation', () => {
    const native = fixture()
    const instance = controller()
    const nested = document.createElement('pre')
    nested.innerHTML = '<code>wide text</code>'
    native.message.replaceChildren(nested)
    metrics(nested, { scrollWidth: 2000, clientWidth: 500, scrollHeight: 100, clientHeight: 100 })
    nested.style.overflowX = 'auto'
    expect(middle(nested.firstElementChild!).defaultPrevented).toBe(false)
    metrics(nested, { scrollWidth: 500, scrollHeight: 800, clientHeight: 100 })
    nested.style.overflowY = 'auto'
    expect(middle(nested.firstElementChild!).defaultPrevented).toBe(false)
    nested.remove()
    metrics(native.port, { scrollWidth: 2000 })
    native.port.style.overflowX = 'auto'
    expect(middle(native.message).defaultPrevented).toBe(false)
    expect(instance.isActive()).toBe(false)
  })

  it('does not intercept hidden, non-scrollable or horizontal-only message ports, or native scrollbar gutters', () => {
    const native = fixture()
    const instance = controller()
    native.content.hidden = true
    expect(middle(native.message).defaultPrevented).toBe(false)
    native.content.hidden = false
    native.port.style.overflowY = 'hidden'
    expect(middle(native.message).defaultPrevented).toBe(false)
    native.port.style.overflowY = 'auto'
    metrics(native.port, { scrollHeight: 600 })
    expect(middle(native.message).defaultPrevented).toBe(false)
    metrics(native.port, { scrollHeight: 3000, clientWidth: 580 })
    native.port.getBoundingClientRect = () => new DOMRect(0, 0, 600, 600)
    expect(middle(native.port, { clientX: 590 }).defaultPrevented).toBe(false)
    expect(instance.isActive()).toBe(false)
  })

  it('hold-drags the clicked conversation only, keeps the deadzone asleep and exits immediately on release', () => {
    const first = fixture('session-a')
    const second = fixture('session-b')
    const start = vi.fn()
    const instance = controller(start)
    const observe = vi.spyOn(MutationObserver.prototype, 'observe')
    const focus = document.activeElement
    expect(middle(second.message).defaultPrevented).toBe(true)
    expect(start).toHaveBeenCalledOnce()
    expect(document.querySelector('.ag-cs-mid-scroll-reticle')?.getAttribute('aria-hidden')).toBe('true')
    expect(document.activeElement).toBe(focus)
    expect(frames.size).toBe(0)
    move(5)
    expect(frames.size).toBe(0)
    move(60)
    expect(instance.getState().mode).toBe('hold')
    expect(frames.size).toBe(1)
    move(60) // Compatibility mouse/pointer moves share one scheduled frame.
    expect(frames.size).toBe(1)
    frame(); frame()
    expect(second.port.scrollTop).toBeGreaterThan(500)
    expect(first.port.scrollTop).toBe(500)
    mouse(second.message, 'pointerup', { button: 1, clientY: 260 })
    expect(instance.isActive()).toBe(false)
    const stopped = second.port.scrollTop
    frame()
    expect(second.port.scrollTop).toBe(stopped)
    expect(frames.size).toBe(0)
    expect(document.querySelector('.ag-cs-mid-scroll-reticle')).toBeNull()
    expect(mouse(second.message, 'auxclick', { button: 1 }).defaultPrevented).toBe(true)
    expect(observe.mock.calls.length).toBeGreaterThan(0)
    expect(observe.mock.calls.every(([, options]) => options?.subtree !== true && !options?.characterData)).toBe(true)
  })

  it('click-cruises up and down, suspends all frames in the deadzone, and toggles off on another middle press', () => {
    const native = fixture()
    const instance = controller()
    cruise(native.message, instance)
    move(-80, 0)
    frame(); frame()
    expect(native.port.scrollTop).toBeLessThan(500)
    move(0, 0)
    expect(frames.size).toBe(0)
    const paused = native.port.scrollTop
    frame(1000)
    expect(native.port.scrollTop).toBe(paused)
    move(80, 0)
    frame(); frame()
    expect(native.port.scrollTop).toBeGreaterThan(paused)
    expect(middle(native.message).defaultPrevented).toBe(true)
    expect(instance.isActive()).toBe(false)
    expect(frames.size).toBe(0)
    expect(mouse(native.message, 'auxclick', { button: 1 }).defaultPrevented).toBe(true)
  })

  it('treats a long press or release displaced without move delivery as hold, and notices a lost middle release', () => {
    const native = fixture()
    const instance = controller()
    middle(native.message)
    clock += 261
    mouse(native.message, 'mouseup', { button: 1 })
    expect(instance.isActive()).toBe(false)
    middle(native.message)
    mouse(native.message, 'mouseup', { button: 1, clientY: 250 })
    expect(instance.isActive()).toBe(false)
    middle(native.message)
    move(60)
    move(70, 0)
    expect(instance.isActive()).toBe(false)
    middle(native.message)
    clock += 60
    move(60, 0)
    expect(instance.getState().mode).toBe('cruise')
  })

  it.each(['Escape', 'blur', 'visibility', 'wheel', 'touchstart', 'pointercancel', 'contextmenu', 'popstate', 'hashchange', 'PageDown'])('stops on %s with no later frames or reticle', reason => {
    const native = fixture()
    const instance = controller()
    cruise(native.message, instance)
    move(80, 0)
    frame()
    if (reason === 'Escape' || reason === 'PageDown') window.dispatchEvent(new KeyboardEvent('keydown', { key: reason, cancelable: true }))
    else if (reason === 'visibility') {
      Object.defineProperty(document, 'hidden', { configurable: true, value: true })
      document.dispatchEvent(new Event('visibilitychange'))
    } else window.dispatchEvent(new Event(reason, { cancelable: true }))
    const stopped = native.port.scrollTop
    expect(instance.isActive()).toBe(false)
    expect(frames.size).toBe(0)
    frame(500)
    expect(native.port.scrollTop).toBe(stopped)
    expect(document.querySelector('.ag-cs-mid-scroll-reticle')).toBeNull()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('cancels on a primary pointer before native click/focus/input and lets a middle link open during cruise', () => {
    const native = fixture()
    native.message.innerHTML = '<a href="/next">Next</a>'
    const link = native.message.firstElementChild!
    const instance = controller()
    cruise(native.port, instance)
    expect(mouse(native.editor, 'pointerdown', { button: 0, buttons: 1 }).defaultPrevented).toBe(false)
    expect(instance.isActive()).toBe(false)
    native.editor.focus()
    expect(document.activeElement).toBe(native.editor)
    cruise(native.port, instance)
    expect(middle(link).defaultPrevented).toBe(false)
    expect(instance.isActive()).toBe(false)
    const aux = mouse(link, 'auxclick', { button: 1 })
    expect(aux.defaultPrevented).toBe(false)
    aux.preventDefault() // Avoid jsdom attempting a navigation after the assertion.
    cruise(native.port, instance)
    expect(mouse(native.tail, 'mousedown', { button: 0 }).defaultPrevented).toBe(false)
    expect(instance.isActive()).toBe(false)
  })

  it.each(['session', 'phase', 'outer-phase', 'detach', 'replace-flow', 'hide'])('invalidates %s changes in the deadzone without polling', async reason => {
    const native = fixture()
    const instance = controller()
    cruise(native.message, instance)
    if (reason === 'session') native.content.setAttribute('data-conversation-session', 'session-b')
    else if (reason === 'phase') native.content.setAttribute('data-content-phase', 'home')
    else if (reason === 'outer-phase') native.content.setAttribute('data-phase', 'leaving')
    else if (reason === 'detach') native.content.remove()
    else if (reason === 'hide') native.content.hidden = true
    else native.flow.replaceWith(native.flow.cloneNode(true))
    await Promise.resolve()
    expect(instance.isActive()).toBe(false)
    expect(frames.size).toBe(0)
    expect(document.querySelector('.ag-cs-mid-scroll-reticle')).toBeNull()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('detects a history push before another scrolling write, while preserving native scroll/follow ownership', () => {
    const native = fixture()
    const instance = controller()
    const nativePointer = vi.fn()
    const nativeScroll = vi.fn()
    const tailClick = vi.fn()
    const descriptor = Object.getOwnPropertyDescriptor(native.port, 'scrollTop')
    native.port.addEventListener('pointerdown', nativePointer, true)
    native.port.addEventListener('scroll', nativeScroll)
    native.tail.addEventListener('click', tailClick)
    const pointer = mouse(native.message, 'pointerdown', { button: 1, buttons: 4 })
    expect(pointer.defaultPrevented).toBe(false)
    cruise(native.message, instance)
    move(-60, 0)
    frame()
    native.port.dispatchEvent(new Event('scroll'))
    expect(nativePointer).toHaveBeenCalledOnce()
    expect(nativeScroll).toHaveBeenCalledOnce()
    expect(Object.getOwnPropertyDescriptor(native.port, 'scrollTop')).toEqual(descriptor)
    expect(native.port.querySelector('[data-chat-following-tail]')).not.toBeNull()
    expect(tailClick).not.toHaveBeenCalled()
    const oldUrl = window.location.href
    const stopped = native.port.scrollTop
    try {
      window.history.pushState(null, '', '#session-b')
      frame()
      expect(instance.isActive()).toBe(false)
      expect(native.port.scrollTop).toBe(stopped)
      expect(tailClick).not.toHaveBeenCalled()
    } finally { window.history.replaceState(null, '', oldUrl) }
  })

  it.each([-1, 1])('clamps and stops at the %s boundary, including a shrinking conversation', direction => {
    const native = fixture()
    const instance = controller()
    native.port.scrollTop = direction < 0 ? 2 : 2398
    cruise(native.message, instance)
    move(direction * 500, 0)
    frame()
    expect(native.port.scrollTop).toBe(direction < 0 ? 0 : 2400)
    expect(instance.isActive()).toBe(false)
    expect(frames.size).toBe(0)
    native.port.scrollTop = 400
    cruise(native.message, instance)
    move(80, 0)
    metrics(native.port, { scrollHeight: 600 })
    frame()
    expect(instance.isActive()).toBe(false)
    expect(frames.size).toBe(0)
  })

  it('accumulates low-speed device-pixel rounding and yields when another owner rejects scroll writes', () => {
    const native = fixture()
    let top = 500
    Object.defineProperty(native.port, 'scrollTop', { configurable: true, get: () => top, set: value => { top = Math.floor(value) } })
    const instance = controller()
    cruise(native.message, instance)
    move(9, 0)
    for (let index = 0; index < 20; index++) frame()
    expect(native.port.scrollTop).toBeGreaterThan(500)
    expect(instance.isActive()).toBe(true)
    Object.defineProperty(native.port, 'scrollTop', { configurable: true, get: () => top, set: () => {} })
    move(80, 0)
    frame()
    expect(instance.isActive()).toBe(false)
    expect(frames.size).toBe(0)
  })

  it('removes active and entry listeners on destruction and cannot remount from pending events', async () => {
    const native = fixture()
    const instance = controller()
    cruise(native.message, instance)
    move(60, 0)
    instance.destroy()
    instance.destroy()
    expect(frames.size).toBe(0)
    native.content.setAttribute('data-conversation-session', 'session-b')
    await Promise.resolve()
    move(90, 0)
    expect(middle(native.message).defaultPrevented).toBe(false)
    expect(mouse(native.message, 'auxclick', { button: 1 }).defaultPrevented).toBe(false)
    frame()
    expect(native.port.scrollTop).toBe(500)
    expect(document.querySelector('.ag-cs-mid-scroll-reticle')).toBeNull()
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('workbench integration and primary-button guards', () => {
  it('binds once, follows enabled/disabled/re-enabled/disposed lifetimes and cancels competing tail glides', () => {
    const native = fixture()
    const instance = enhancer({ ...DEFAULT_PRISM_SETTINGS, enabled: false })
    expect(middle(native.message).defaultPrevented).toBe(false)
    instance.update(DEFAULT_PRISM_SETTINGS, 'en')
    instance.attach()
    native.port.scrollTop = 0
    const tail = vi.fn()
    native.tail.addEventListener('click', tail)
    native.tail.click()
    frame(100)
    expect(native.port.scrollTop).toBeGreaterThan(0)
    expect(tail).not.toHaveBeenCalled()
    expect(middle(native.message).defaultPrevented).toBe(true)
    expect(document.querySelectorAll('.ag-cs-mid-scroll-reticle')).toHaveLength(1)
    expect(frames.size).toBe(0)
    move(80)
    frame()
    const stopped = native.port.scrollTop
    instance.update({ ...DEFAULT_PRISM_SETTINGS, enabled: false }, 'en')
    expect(frames.size).toBe(0)
    expect(document.querySelector('.ag-cs-mid-scroll-reticle')).toBeNull()
    expect(middle(native.message).defaultPrevented).toBe(false)
    frame(1000)
    expect(native.port.scrollTop).toBe(stopped)
    expect(tail).not.toHaveBeenCalled()
    instance.update(DEFAULT_PRISM_SETTINGS, 'en')
    middle(native.message)
    expect(document.querySelector('.ag-cs-mid-scroll-reticle')).not.toBeNull()
    // A primary tail action ends cruise and forwards exactly one native click after its glide.
    native.tail.click()
    expect(document.querySelector('.ag-cs-mid-scroll-reticle')).toBeNull()
    frame(1000)
    expect(native.port.scrollTop).toBe(2400)
    expect(tail).toHaveBeenCalledOnce()
    instance.destroy()
    instance.update(DEFAULT_PRISM_SETTINGS, 'en')
    expect(middle(native.message).defaultPrevented).toBe(false)
    expect(frames.size).toBe(0)
  })

  it('lets all pointer buttons interrupt a tail glide without treating non-primary clicks as a tail action', () => {
    const native = fixture()
    const instance = enhancer()
    for (const button of [1, 2]) {
      expect(mouse(native.tail, 'click', { button }).defaultPrevented).toBe(false)
      expect(frames.size).toBe(0)
    }
    const complete = vi.fn()
    instance.smoothScrollToBottom(native.port, complete)
    frame(100)
    mouse(native.tail, 'pointerdown', { button: 2, buttons: 2 })
    const stopped = native.port.scrollTop
    frame(1000)
    expect(native.port.scrollTop).toBe(stopped)
    expect(complete).not.toHaveBeenCalled()
  })

  it('guards sidebar, code-fold, outline, historical-fold and turn-jump clicks while preserving primary/keyboard activation and search input', () => {
    const native = fixture()
    const sidebar = document.createElement('aside')
    sidebar.setAttribute('data-sidebar-workspaces', '')
    sidebar.innerHTML = Array.from({ length: SIDEBAR_FOLD_LIMIT + 2 }, () => '<div data-session-row>Session</div>').join('')
    document.body.appendChild(sidebar)
    const code = document.createElement('div')
    code.className = 'md-code-block'
    code.innerHTML = '<div><div><span>typescript</span><div><button>Copy</button></div></div></div><pre></pre>'
    code.querySelector('pre')!.textContent = Array.from({ length: MIN_CODE_FOLD_LINES }, () => 'line').join('\n')
    native.flow.appendChild(code)
    // Historical steps precede the latest user turn; every latest-reply step stays open.
    native.flow.insertAdjacentHTML('beforeend', '<div data-user-message><div data-user-bubble>First</div></div>'
      + '<div data-variant="think"><button data-open="true" data-disclosure-row>Historical step</button></div>'
      + '<div data-user-message><div data-user-bubble>Second</div></div>'
      + '<div data-variant="think"><button data-open="true" data-disclosure-row>Latest step one</button><button data-open="true" data-disclosure-row>Latest step two</button></div>')
    const turn = native.flow.querySelector<HTMLElement>('[data-user-message]')!
    turn.scrollIntoView = vi.fn()
    const step = native.flow.querySelector<HTMLButtonElement>('[data-disclosure-row]')!
    const foldStep = vi.fn()
    step.addEventListener('click', foldStep)
    const latestSteps = [...native.flow.querySelectorAll<HTMLButtonElement>('[data-disclosure-row]')].slice(1)
    const foldLatestStep = vi.fn()
    for (const latest of latestSteps) latest.addEventListener('click', foldLatestStep)
    const instance = enhancer({ ...DEFAULT_PRISM_SETTINGS, sidebarNavFold: 'on' })
    const more = sidebar.querySelector<HTMLButtonElement>('.ag-cs-sb-more-btn')!
    const fold = code.querySelector<HTMLButtonElement>('.ag-cs-code-fold-btn')!
    const trigger = document.querySelector<HTMLButtonElement>('.ag-cs-nav-outline-trigger')!
    for (const button of [1, 2]) {
      mouse(more, 'click', { button })
      mouse(fold, 'click', { button })
      mouse(trigger, 'click', { button })
    }
    expect(sidebar.querySelectorAll('[data-ag-sb-more-hidden]')).toHaveLength(2)
    expect(code.hasAttribute('data-ag-cs-code-folded')).toBe(false)
    expect(document.querySelector('.ag-cs-nav-outline-popover')).toBeNull()
    more.click(); fold.click(); trigger.click()
    expect(sidebar.querySelectorAll('[data-ag-sb-more-hidden]')).toHaveLength(0)
    expect(code.hasAttribute('data-ag-cs-code-folded')).toBe(true)
    const historical = document.querySelector<HTMLButtonElement>('.ag-cs-nav-outline-fold')!
    const item = document.querySelector<HTMLButtonElement>('.ag-cs-nav-outline-item')!
    for (const button of [1, 2]) { mouse(historical, 'click', { button }); mouse(item, 'click', { button }) }
    expect(foldStep).not.toHaveBeenCalled()
    expect(foldLatestStep).not.toHaveBeenCalled()
    expect(turn.scrollIntoView).not.toHaveBeenCalled()
    // click() also exercises detail=0 activation used by keyboard-generated clicks.
    historical.click(); item.click()
    expect(foldStep).toHaveBeenCalledOnce()
    expect(foldLatestStep).not.toHaveBeenCalled()
    for (const latest of latestSteps) expect(latest.getAttribute('data-open')).toBe('true')
    expect(turn.scrollIntoView).toHaveBeenCalledOnce()
    const search = document.querySelector<HTMLInputElement>('.ag-cs-nav-outline-search')!
    search.value = 'Second'
    search.dispatchEvent(new Event('input', { bubbles: true }))
    expect(document.querySelectorAll('button.ag-cs-nav-outline-item')).toHaveLength(1)
    expect(document.querySelector('.ag-cs-nav-outline-item')?.textContent).toContain('Second')
    instance.destroy()
  })

  it('guards the native navigation toggle without blocking primary activation', () => {
    document.documentElement.setAttribute('data-ag-prism-native', '1')
    document.body.innerHTML = '<div data-prism-nav-scrollport><nav><div><button>One</button></div><div><button>Two</button></div><div><button>Three</button></div><div><button>Four</button></div></nav></div>'
    enhancer({ ...DEFAULT_PRISM_SETTINGS, sidebarNavFold: 'on' })
    const toggle = document.querySelector<HTMLButtonElement>('.ag-cs-sb-more-btn')!
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    mouse(toggle, 'click', { button: 1 }); mouse(toggle, 'click', { button: 2 })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    toggle.click()
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(document.querySelectorAll('nav > [hidden]')).toHaveLength(0)
  })
})
