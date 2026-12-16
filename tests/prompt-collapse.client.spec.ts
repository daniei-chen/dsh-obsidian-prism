// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  PROMPT_BUBBLE_SELECTOR,
  PROMPT_COLLAPSE_COPY,
  PROMPT_CONTROLS_SELECTOR,
  PROMPT_HEIGHT_VARIABLE,
  PROMPT_STATE_ATTRIBUTE,
  PROMPT_TOGGLE_SELECTOR,
  PromptCollapseController,
} from '../src/theme/client/runtime/prompt-collapse.ts'
import type {
  PrismDomSubscribe,
  PrismDomSubscription,
  PrismObserveSize,
} from '../src/theme/client/runtime/dom-observation.ts'
import { PRISM_LOCALE_CODES, type PrismLocaleCode } from '../src/theme/shared/i18n.ts'

const controllers: PromptCollapseController[] = []

interface Box {
  left: number
  top: number
  width: number
  height: number
  scrollHeight?: number
}

function bounds(box: Box) {
  return {
    left: box.left,
    top: box.top,
    right: box.left + box.width,
    bottom: box.top + box.height,
    width: box.width,
    height: box.height,
    x: box.left,
    y: box.top,
    toJSON: () => ({}),
  }
}

function setGeometry(element: HTMLElement, box: Box): void {
  Object.defineProperty(element, 'getBoundingClientRect', {
    configurable: true,
    value: () => bounds(box),
  })
  Object.defineProperty(element, 'scrollHeight', {
    configurable: true,
    get: () => box.scrollHeight ?? box.height,
  })
}

function makeFixture(text = 'A long prompt that exceeds the collapsed height threshold.') {
  document.body.innerHTML = `
    <main data-phase="active">
      <section data-conversation-scroll>
        <div data-chat-flow-kind="user" data-chat-turn="1" data-user-message="">
          <div data-message-bubble="" data-user-bubble="">
            <span data-user-text>${text}</span>
          </div>
        </div>
      </section>
    </main>`
  const scrollport = document.querySelector<HTMLElement>('[data-conversation-scroll]')!
  const turn = document.querySelector<HTMLElement>('[data-chat-flow-kind="user"]')!
  const bubble = document.querySelector<HTMLElement>(PROMPT_BUBBLE_SELECTOR)!
  setGeometry(scrollport, { left: 0, top: 0, width: 800, height: 600 })
  return { scrollport, turn, bubble, text: bubble.querySelector<HTMLElement>('[data-user-text]')! }
}

function makeBubble(label: string, box: Box) {
  const turn = document.createElement('div')
  turn.setAttribute('data-chat-flow-kind', 'user')
  turn.setAttribute('data-chat-turn', '1')
  turn.setAttribute('data-user-message', '')
  const bubble = document.createElement('div')
  bubble.setAttribute('data-message-bubble', '')
  bubble.setAttribute('data-user-bubble', '')
  const text = document.createElement('span')
  text.textContent = label
  bubble.append(text)
  turn.append(bubble)
  document.querySelector<HTMLElement>('main')?.append(turn)
  setGeometry(bubble, box)
  return { turn, bubble, text }
}

function makeObserverHarness() {
  const subscriptions: Array<{
    receive: (records: readonly MutationRecord[]) => void
    unsubscribe: ReturnType<typeof vi.fn>
  }> = []
  const sizeCallbacks = new Map<Element, (entry: ResizeObserverEntry) => void>()
  const sizeReleases: Array<ReturnType<typeof vi.fn>> = []
  const subscribe = vi.fn<PrismDomSubscribe>((_interests, receive) => {
    const unsubscribe = vi.fn()
    subscriptions.push({ receive, unsubscribe })
    const subscription: PrismDomSubscription = {
      active: true,
      update: vi.fn(),
      unsubscribe,
    }
    return subscription
  })
  const observeSize = vi.fn<PrismObserveSize>((target, receive) => {
    sizeCallbacks.set(target, receive)
    const release = vi.fn(() => { sizeCallbacks.delete(target) })
    sizeReleases.push(release)
    return release
  })
  return { subscribe, observeSize, subscriptions, sizeCallbacks, sizeReleases }
}

function resizeEntry(width: number, height: number): ResizeObserverEntry {
  return {
    contentRect: {
      width,
      height,
      left: 0,
      top: 0,
      right: width,
      bottom: height,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    },
  } as ResizeObserverEntry
}

function mount(
  locale: PrismLocaleCode = 'en',
  observers?: ReturnType<typeof makeObserverHarness>,
) {
  const controller = new PromptCollapseController(
    document,
    window,
    locale,
    observers?.subscribe,
    observers?.observeSize,
  )
  controllers.push(controller)
  controller.configure(true, locale)
  controller.attach()
  return controller
}

function portalButton(index = 0): HTMLButtonElement {
  return [...document.querySelectorAll<HTMLButtonElement>(PROMPT_TOGGLE_SELECTOR)][index]!
}

async function flushMutations(): Promise<void> {
  await Promise.resolve()
  await new Promise(resolve => setTimeout(resolve, 0))
}

beforeEach(() => {
  document.body.replaceChildren()
  document.documentElement.removeAttribute('data-ag-cs-style')
  vi.restoreAllMocks()
})

afterEach(() => {
  for (const controller of controllers.splice(0).toReversed()) controller.destroy()
  document.body.replaceChildren()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('long native user prompt collapse controller', () => {
  it('leaves short prompts and their native node identity untouched', () => {
    const { bubble, turn } = makeFixture('Short prompt')
    setGeometry(bubble, { left: 40, top: 40, width: 600, height: 80 })
    const parent = bubble.parentElement
    const children = [...bubble.childNodes]
    const originalHtml = bubble.innerHTML
    const originalText = bubble.textContent

    mount()

    expect(bubble.hasAttribute(PROMPT_STATE_ATTRIBUTE)).toBe(false)
    expect(bubble.hasAttribute('style')).toBe(false)
    expect(document.querySelector(PROMPT_CONTROLS_SELECTOR)).toBeNull()
    expect(bubble.parentElement).toBe(parent)
    expect(bubble.parentElement).toBe(turn)
    expect([...bubble.childNodes]).toEqual(children)
    expect(bubble.innerHTML).toBe(originalHtml)
    expect(bubble.textContent).toBe(originalText)
  })

  it('collapses overflowing bubbles, uses real typed buttons, and keeps per-bubble state', () => {
    const fixture = makeFixture('A'.repeat(400))
    setGeometry(fixture.bubble, { left: 40, top: 40, width: 600, height: 220 })
    const second = makeBubble('B'.repeat(400), { left: 40, top: 300, width: 600, height: 260 })
    const firstParent = fixture.bubble.parentElement
    const firstChildren = [...fixture.bubble.childNodes]
    const firstHtml = fixture.bubble.innerHTML
    const firstText = fixture.bubble.textContent

    mount()

    expect(fixture.bubble.getAttribute(PROMPT_STATE_ATTRIBUTE)).toBe('collapsed')
    expect(fixture.bubble.style.getPropertyValue(PROMPT_HEIGHT_VARIABLE)).toBe('220px')
    expect(second.bubble.getAttribute(PROMPT_STATE_ATTRIBUTE)).toBe('collapsed')
    expect(second.bubble.style.getPropertyValue(PROMPT_HEIGHT_VARIABLE)).toBe('260px')
    expect(fixture.bubble.parentElement).toBe(firstParent)
    expect([...fixture.bubble.childNodes]).toEqual(firstChildren)
    expect(fixture.bubble.innerHTML).toBe(firstHtml)
    expect(fixture.bubble.textContent).toBe(firstText)
    expect(fixture.bubble.hasAttribute('aria-hidden')).toBe(false)
    expect(fixture.bubble.hidden).toBe(false)

    const portal = document.querySelector<HTMLElement>(PROMPT_CONTROLS_SELECTOR)
    expect(portal).not.toBeNull()
    expect(portal!.parentElement).toBe(document.body)
    expect(portal!.getAttribute('data-ag-prism-root')).toBe('prompt-collapse')
    expect(portal!.getAttribute('data-ag-no-i18n')).toBe('')
    expect(portal!.getAttribute('translate')).toBe('no')
    expect(portal!.contains(fixture.bubble)).toBe(false)

    const buttons = [...document.querySelectorAll<HTMLButtonElement>(PROMPT_TOGGLE_SELECTOR)]
    expect(buttons).toHaveLength(2)
    for (const button of buttons) {
      expect(button.tagName).toBe('BUTTON')
      expect(button.type).toBe('button')
      expect(button.getAttribute('data-ag-owned')).toBe('1')
      expect(button.getAttribute('data-ag-prism-prompt-offscreen')).toBeNull()
      expect(button.getAttribute('aria-expanded')).toBe('false')
      expect(button.getAttribute('aria-label')).toBe('Show full prompt')
      expect(button.getAttribute('title')).toBe('Show full prompt')
      expect(button.textContent).toBe('Show full prompt')
    }

    portalButton(0).click()

    expect(fixture.bubble.getAttribute(PROMPT_STATE_ATTRIBUTE)).toBe('expanded')
    expect(portalButton(0).getAttribute('aria-expanded')).toBe('true')
    expect(portalButton(0).getAttribute('aria-label')).toBe('Collapse prompt')
    expect(portalButton(0).textContent).toBe('Collapse prompt')
    expect(second.bubble.getAttribute(PROMPT_STATE_ATTRIBUTE)).toBe('collapsed')
    expect(portalButton(1).getAttribute('aria-expanded')).toBe('false')
    expect(portalButton(1).textContent).toBe('Show full prompt')
    expect(fixture.bubble.parentElement).toBe(firstParent)
    expect([...fixture.bubble.childNodes]).toEqual(firstChildren)
    expect(fixture.bubble.innerHTML).toBe(firstHtml)

    portalButton(0).click()
    expect(fixture.bubble.getAttribute(PROMPT_STATE_ATTRIBUTE)).toBe('collapsed')
    expect(portalButton(0).getAttribute('aria-expanded')).toBe('false')
    expect(portalButton(0).textContent).toBe('Show full prompt')
  })

  it('remeasures on width changes, preserves expanded state, and retires controls when content fits', () => {
    const fixture = makeFixture('Long prompt')
    setGeometry(fixture.bubble, { left: 40, top: 40, width: 600, height: 220 })
    const observers = makeObserverHarness()
    const controller = mount('en', observers)
    const callback = observers.sizeCallbacks.get(fixture.bubble)!

    expect(fixture.bubble.getAttribute(PROMPT_STATE_ATTRIBUTE)).toBe('collapsed')
    expect(fixture.bubble.style.getPropertyValue(PROMPT_HEIGHT_VARIABLE)).toBe('220px')
    portalButton().click()
    expect(fixture.bubble.getAttribute(PROMPT_STATE_ATTRIBUTE)).toBe('expanded')

    setGeometry(fixture.bubble, { left: 40, top: 40, width: 760, height: 150 })
    callback(resizeEntry(760, 150))
    expect(fixture.bubble.getAttribute(PROMPT_STATE_ATTRIBUTE)).toBe('expanded')
    expect(fixture.bubble.style.getPropertyValue(PROMPT_HEIGHT_VARIABLE)).toBe('150px')
    expect(portalButton().getAttribute('aria-expanded')).toBe('true')

    setGeometry(fixture.bubble, { left: 40, top: 40, width: 900, height: 80 })
    callback(resizeEntry(900, 80))
    expect(fixture.bubble.hasAttribute(PROMPT_STATE_ATTRIBUTE)).toBe(false)
    expect(fixture.bubble.hasAttribute('style')).toBe(false)
    expect(document.querySelector(PROMPT_CONTROLS_SELECTOR)).toBeNull()

    setGeometry(fixture.bubble, { left: 40, top: 40, width: 540, height: 240 })
    callback(resizeEntry(540, 240))
    expect(fixture.bubble.getAttribute(PROMPT_STATE_ATTRIBUTE)).toBe('collapsed')
    expect(fixture.bubble.style.getPropertyValue(PROMPT_HEIGHT_VARIABLE)).toBe('240px')
    expect(document.querySelector(PROMPT_CONTROLS_SELECTOR)).not.toBeNull()
    controller.destroy()
  })

  it('includes vertical borders when remeasuring a collapsed bubble after a width change', () => {
    const fixture = makeFixture('Bordered prompt')
    fixture.bubble.style.borderTopWidth = '1px'
    fixture.bubble.style.borderBottomWidth = '2px'
    setGeometry(fixture.bubble, { left: 40, top: 40, width: 600, height: 220 })
    const observers = makeObserverHarness()
    const controller = mount('en', observers)
    const callback = observers.sizeCallbacks.get(fixture.bubble)!

    setGeometry(fixture.bubble, { left: 40, top: 40, width: 420, height: 108, scrollHeight: 150 })
    callback(resizeEntry(420, 108))

    expect(fixture.bubble.getAttribute(PROMPT_STATE_ATTRIBUTE)).toBe('collapsed')
    expect(fixture.bubble.style.getPropertyValue(PROMPT_HEIGHT_VARIABLE)).toBe('153px')
    controller.destroy()
  })

  it('reconciles React bubble replacements without leaking state or controls', async () => {
    const fixture = makeFixture('Old prompt')
    setGeometry(fixture.bubble, { left: 40, top: 40, width: 600, height: 220 })
    const controller = mount()
    portalButton().click()
    expect(fixture.bubble.getAttribute(PROMPT_STATE_ATTRIBUTE)).toBe('expanded')

    const replacement = document.createElement('div')
    replacement.setAttribute('data-message-bubble', '')
    replacement.setAttribute('data-user-bubble', '')
    replacement.textContent = 'Replacement prompt'
    setGeometry(replacement, { left: 40, top: 40, width: 560, height: 280 })
    fixture.bubble.replaceWith(replacement)
    await flushMutations()

    expect(fixture.bubble.isConnected).toBe(false)
    expect(fixture.bubble.hasAttribute(PROMPT_STATE_ATTRIBUTE)).toBe(false)
    expect(fixture.bubble.hasAttribute('style')).toBe(false)
    expect(replacement.getAttribute(PROMPT_STATE_ATTRIBUTE)).toBe('collapsed')
    expect(replacement.style.getPropertyValue(PROMPT_HEIGHT_VARIABLE)).toBe('280px')
    expect(document.querySelectorAll(PROMPT_TOGGLE_SELECTOR)).toHaveLength(1)
    expect(portalButton().getAttribute('aria-expanded')).toBe('false')
    expect(portalButton().textContent).toBe('Show full prompt')
    controller.destroy()
  })

  it('skips hidden, inert, aria-hidden, inactive, and editor contexts, then activates on mutation', async () => {
    const main = document.createElement('main')
    document.body.append(main)
    const hiddenWrap = document.createElement('div')
    hiddenWrap.hidden = true
    const hiddenBubble = document.createElement('div')
    hiddenBubble.setAttribute('data-message-bubble', '')
    hiddenBubble.setAttribute('data-user-bubble', '')
    hiddenWrap.append(hiddenBubble)
    main.append(hiddenWrap)

    const inertWrap = document.createElement('div')
    inertWrap.setAttribute('inert', '')
    const inertBubble = document.createElement('div')
    inertBubble.setAttribute('data-message-bubble', '')
    inertBubble.setAttribute('data-user-bubble', '')
    inertWrap.append(inertBubble)
    main.append(inertWrap)

    const ariaWrap = document.createElement('div')
    ariaWrap.setAttribute('aria-hidden', 'true')
    const ariaBubble = document.createElement('div')
    ariaBubble.setAttribute('data-message-bubble', '')
    ariaBubble.setAttribute('data-user-bubble', '')
    ariaWrap.append(ariaBubble)
    main.append(ariaWrap)

    const inactive = document.createElement('section')
    inactive.setAttribute('data-conversation-content', '')
    inactive.setAttribute('data-content-phase', 'inactive')
    const inactiveBubble = document.createElement('div')
    inactiveBubble.setAttribute('data-message-bubble', '')
    inactiveBubble.setAttribute('data-user-bubble', '')
    inactive.append(inactiveBubble)
    main.append(inactive)

    const phase = document.createElement('section')
    phase.setAttribute('data-phase', 'inactive')
    const phaseBubble = document.createElement('div')
    phaseBubble.setAttribute('data-message-bubble', '')
    phaseBubble.setAttribute('data-user-bubble', '')
    phase.append(phaseBubble)
    main.append(phase)

    const editor = document.createElement('div')
    editor.setAttribute('data-composer-card', '')
    const editorBubble = document.createElement('div')
    editorBubble.setAttribute('data-message-bubble', '')
    editorBubble.setAttribute('data-user-bubble', '')
    editor.append(editorBubble)
    main.append(editor)

    for (const bubble of [hiddenBubble, inertBubble, ariaBubble, inactiveBubble, phaseBubble, editorBubble]) {
      setGeometry(bubble, { left: 40, top: 40, width: 600, height: 220 })
    }

    const controller = mount()

    expect(document.querySelector(PROMPT_CONTROLS_SELECTOR)).toBeNull()
    for (const bubble of [hiddenBubble, inertBubble, ariaBubble, inactiveBubble, phaseBubble, editorBubble]) {
      expect(bubble.hasAttribute(PROMPT_STATE_ATTRIBUTE)).toBe(false)
    }

    hiddenWrap.removeAttribute('hidden')
    await flushMutations()
    expect(hiddenBubble.getAttribute(PROMPT_STATE_ATTRIBUTE)).toBe('collapsed')
    expect(document.querySelectorAll(PROMPT_TOGGLE_SELECTOR)).toHaveLength(1)
    expect(inertBubble.hasAttribute(PROMPT_STATE_ATTRIBUTE)).toBe(false)
    controller.destroy()
  })

  it('uses all nine locale labels, updates live locale changes, and toggles cleanly', () => {
    const fixture = makeFixture('Long prompt')
    setGeometry(fixture.bubble, { left: 40, top: 40, width: 600, height: 220 })
    const controller = mount('en')

    expect(Object.keys(PROMPT_COLLAPSE_COPY)).toEqual([...PRISM_LOCALE_CODES])
    controller.configure(true, 'zh-CN')
    expect(portalButton().textContent).toBe(PROMPT_COLLAPSE_COPY['zh-CN'].expand)

    for (const locale of PRISM_LOCALE_CODES) {
      controller.configure(false, locale)
      expect(fixture.bubble.hasAttribute(PROMPT_STATE_ATTRIBUTE)).toBe(false)
      expect(document.querySelector(PROMPT_CONTROLS_SELECTOR)).toBeNull()

      controller.configure(true, locale)
      const copy = PROMPT_COLLAPSE_COPY[locale]
      expect(portalButton().textContent).toBe(copy.expand)
      expect(portalButton().getAttribute('aria-label')).toBe(copy.expand)
      expect(portalButton().getAttribute('title')).toBe(copy.expand)
      expect(portalButton().getAttribute('aria-expanded')).toBe('false')

      portalButton().click()
      expect(portalButton().textContent).toBe(copy.collapse)
      expect(portalButton().getAttribute('aria-label')).toBe(copy.collapse)
      expect(portalButton().getAttribute('title')).toBe(copy.collapse)
      expect(portalButton().getAttribute('aria-expanded')).toBe('true')
    }
  })

  it('positions the fixed control within the scrollport and hides it when scrolled away', () => {
    const fixture = makeFixture('Long prompt')
    setGeometry(fixture.bubble, { left: 40, top: 40, width: 600, height: 220 })
    mount()

    expect(portalButton().getAttribute('data-ag-prism-prompt-offscreen')).toBeNull()
    expect(portalButton().style.top).toBe('264px')
    expect(portalButton().style.right).toBe(`${window.innerWidth - 640}px`)

    setGeometry(fixture.scrollport, { left: 0, top: 300, width: 800, height: 300 })
    document.dispatchEvent(new Event('scroll'))
    expect(portalButton().getAttribute('data-ag-prism-prompt-offscreen')).toBe('1')

    setGeometry(fixture.scrollport, { left: 0, top: 0, width: 800, height: 600 })
    document.dispatchEvent(new Event('scroll'))
    expect(portalButton().getAttribute('data-ag-prism-prompt-offscreen')).toBeNull()
  })

  it('preserves unrelated inline styles and releases shared observers, listeners, and DOM on destroy', () => {
    const fixture = makeFixture('Long prompt')
    setGeometry(fixture.bubble, { left: 40, top: 40, width: 600, height: 220 })
    fixture.bubble.style.opacity = '0.65'
    const observers = makeObserverHarness()
    const winAdd = vi.spyOn(window, 'addEventListener')
    const winRemove = vi.spyOn(window, 'removeEventListener')
    const docAdd = vi.spyOn(document, 'addEventListener')
    const docRemove = vi.spyOn(document, 'removeEventListener')

    const controller = mount('en', observers)
    expect(observers.subscribe).toHaveBeenCalledOnce()
    expect(observers.observeSize).toHaveBeenCalledOnce()
    expect(observers.sizeCallbacks.has(fixture.bubble)).toBe(true)

    controller.destroy()
    controller.destroy()
    controller.configure(true, 'en')
    controller.attach()

    expect(observers.subscriptions[0]!.unsubscribe).toHaveBeenCalledOnce()
    expect(observers.sizeReleases[0]).toHaveBeenCalledOnce()
    expect(fixture.bubble.hasAttribute(PROMPT_STATE_ATTRIBUTE)).toBe(false)
    expect(fixture.bubble.style.getPropertyValue(PROMPT_HEIGHT_VARIABLE)).toBe('')
    expect(fixture.bubble.style.opacity).toBe('0.65')
    expect(document.querySelector(PROMPT_CONTROLS_SELECTOR)).toBeNull()
    expect(document.querySelector(PROMPT_TOGGLE_SELECTOR)).toBeNull()

    const resizeAdd = winAdd.mock.calls.find(([type]) => type === 'resize')
    const resizeRemove = winRemove.mock.calls.find(([type, listener]) => type === 'resize' && listener === resizeAdd?.[1])
    const scrollAdd = docAdd.mock.calls.find(([type]) => type === 'scroll')
    const scrollRemove = docRemove.mock.calls.find(([type, listener]) => type === 'scroll' && listener === scrollAdd?.[1])
    expect(resizeAdd).toBeDefined()
    expect(resizeRemove).toBeDefined()
    expect(scrollAdd).toBeDefined()
    expect(scrollRemove).toBeDefined()
  })

  it('uses local observers when no shared observation is supplied and disconnects both on destroy', () => {
    const fixture = makeFixture('Long prompt')
    setGeometry(fixture.bubble, { left: 40, top: 40, width: 600, height: 220 })
    const observed: Element[] = []
    const unobserve = vi.fn()
    const disconnectResize = vi.fn()
    let resizeCallback: ResizeObserverCallback | undefined
    class LocalResizeObserver {
      constructor(callback: ResizeObserverCallback) { resizeCallback = callback }
      observe(target: Element) { observed.push(target) }
      unobserve(target: Element) { unobserve(target) }
      disconnect() { disconnectResize() }
    }
    vi.stubGlobal('ResizeObserver', LocalResizeObserver)
    const disconnectMutation = vi.spyOn(window.MutationObserver.prototype, 'disconnect')

    const controller = mount()

    expect(observed).toEqual([fixture.bubble])
    expect(resizeCallback).toBeDefined()
    setGeometry(fixture.bubble, { left: 40, top: 40, width: 520, height: 320 })
    resizeCallback!([
      { target: fixture.bubble, contentRect: resizeEntry(520, 320).contentRect },
    ] as unknown as ResizeObserverEntry[], {} as ResizeObserver)
    expect(fixture.bubble.style.getPropertyValue(PROMPT_HEIGHT_VARIABLE)).toBe('320px')

    controller.destroy()
    expect(unobserve).toHaveBeenCalledWith(fixture.bubble)
    expect(disconnectResize).toHaveBeenCalledOnce()
    expect(disconnectMutation).toHaveBeenCalled()
    expect(document.querySelector(PROMPT_CONTROLS_SELECTOR)).toBeNull()
  })
})
