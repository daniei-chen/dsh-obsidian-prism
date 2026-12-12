// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WorkbenchEnhancer } from '../src/theme/client/runtime/workbench-enhancer.ts'
import { DEFAULT_PRISM_SETTINGS } from '../src/theme/shared/schema.ts'

describe('reading shortcuts respect native focus and conversation ownership', () => {
  let controller: WorkbenchEnhancer
  let content: HTMLElement
  let port: HTMLElement
  let flow: HTMLElement
  let turns: HTMLElement[]
  let scroll: ReturnType<typeof vi.fn>
  const press = (target: EventTarget, options: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true,
      bubbles: true, cancelable: true, ...options })
    target.dispatchEvent(event)
    return event
  }

  beforeEach(() => {
    vi.useFakeTimers()
    document.documentElement.setAttribute('data-ag-prism-native', '')
    document.documentElement.removeAttribute('data-ag-cs-active-turn')
    document.body.innerHTML = '<main data-conversation-content data-content-phase="active" data-conversation-session="reading"><div data-conversation-scroll><div data-chat-flow>'
      + '<div data-user-message data-chat-anchor-key="first"><p>First</p></div>'
      + '<div data-user-message data-chat-anchor-key="second"><p>Second</p></div></div></div></main>'
    content = document.querySelector('main')!
    port = content.querySelector('[data-conversation-scroll]')!
    flow = content.querySelector('[data-chat-flow]')!
    turns = [...flow.querySelectorAll<HTMLElement>('[data-user-message]')]
    scroll = vi.fn()
    for (const turn of turns) turn.scrollIntoView = scroll
    controller = new WorkbenchEnhancer(DEFAULT_PRISM_SETTINGS, 'en', document, window,
      () => ({ active: true, update() {}, unsubscribe() {} }))
    controller.attach()
  })

  afterEach(() => {
    controller.destroy()
    document.documentElement.removeAttribute('data-ag-prism-native')
    document.documentElement.removeAttribute('data-ag-cs-active-turn')
    document.body.replaceChildren()
    vi.useRealTimers()
  })

  it('navigates only the originating transcript, including text-node targets', () => {
    const other = document.createElement('main')
    other.innerHTML = '<div data-chat-flow><div data-user-message data-chat-anchor-key="foreign">Foreign</div></div>'
    other.hidden = true
    document.body.prepend(other)
    expect(press(turns[0]!.querySelector('p')!.firstChild!).defaultPrevented).toBe(true)
    expect(document.documentElement.getAttribute('data-ag-cs-active-turn')).toBe('first')
    expect(press(turns[0]!).defaultPrevented).toBe(true)
    expect(document.documentElement.getAttribute('data-ag-cs-active-turn')).toBe('second')
    expect(press(turns[1]!, { key: 'ArrowUp' }).defaultPrevented).toBe(true)
    expect(document.documentElement.getAttribute('data-ag-cs-active-turn')).toBe('first')
    expect(scroll).toHaveBeenCalledTimes(3)
  })

  it('accepts body key events after clicking real prose without adding or moving focus', () => {
    const focus = vi.spyOn(HTMLElement.prototype, 'focus')
    try {
      expect(press(document.body).defaultPrevented).toBe(false)
      turns[0]!.querySelector('p')!.click()
      expect(document.activeElement).toBe(document.body)
      expect(press(document.activeElement!).defaultPrevented).toBe(true)
      expect(document.documentElement.getAttribute('data-ag-cs-active-turn')).toBe('first')
      expect(press(document.activeElement!).defaultPrevented).toBe(true)
      expect(document.documentElement.getAttribute('data-ag-cs-active-turn')).toBe('second')
      expect(press(document.activeElement!, { key: 'ArrowUp' }).defaultPrevented).toBe(true)
      expect(document.documentElement.getAttribute('data-ag-cs-active-turn')).toBe('first')
      expect(focus).not.toHaveBeenCalled()
      expect(document.querySelector('[tabindex]')).toBeNull()
      expect(scroll).toHaveBeenCalledTimes(3)
    } finally { focus.mockRestore() }
  })

  it('supports the originating native scrollport when the browser focuses it', () => {
    // This tabindex belongs to the native scrollport, never the plain chat flow.
    port.tabIndex = 0
    port.focus()
    expect(press(port).defaultPrevented).toBe(false)
    const foreign = content.cloneNode(true) as HTMLElement
    document.body.prepend(foreign)
    turns[0]!.querySelector('p')!.click()
    expect(press(document.activeElement!).defaultPrevented).toBe(true)
    expect(turns[0]!.getAttribute('data-ag-cs-sonar')).toBe('1')
    expect(foreign.querySelector('[data-ag-cs-sonar]')).toBeNull()
    expect(port.getAttribute('tabindex')).toBe('0')
    expect(flow.hasAttribute('tabindex')).toBe(false)
    expect(document.activeElement).toBe(port)
  })

  it('keeps a still-focused editor in control and retires reading context on native focus', () => {
    const editor = document.createElement('textarea')
    flow.append(editor)
    editor.focus()
    // jsdom does not perform the browser's default blur on a prose click.
    turns[0]!.querySelector('p')!.click()
    expect(document.activeElement).toBe(editor)
    expect(press(document.activeElement!).defaultPrevented).toBe(false)
    expect(press(document.body).defaultPrevented).toBe(false)
    editor.blur()
    turns[0]!.querySelector('p')!.click()
    editor.focus()
    editor.blur()
    expect(press(document.body).defaultPrevented).toBe(false)
    expect(scroll).not.toHaveBeenCalled()
    // Model the browser's normal editor -> prose blur, then use actual body origin.
    turns[0]!.querySelector('p')!.click()
    expect(press(document.activeElement!).defaultPrevented).toBe(true)
  })

  it('retires the body fallback on outside pointer/focus/click and window blur', () => {
    const outside = document.createElement('div')
    outside.tabIndex = 0
    document.body.append(outside)
    const paragraph = turns[0]!.querySelector('p')!
    for (const leave of [
      () => outside.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true })),
      () => { outside.focus(); outside.blur() },
      () => outside.click(),
      () => window.dispatchEvent(new Event('blur')),
    ]) {
      paragraph.click()
      leave()
      expect(press(document.body).defaultPrevented).toBe(false)
    }
    expect(scroll).not.toHaveBeenCalled()
  })

  it('does not arm a body fallback from consumed, modified or secondary clicks', () => {
    const paragraph = turns[0]!.querySelector('p')!
    for (const options of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }]) {
      paragraph.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...options }))
      expect(press(document.body).defaultPrevented).toBe(false)
    }
    paragraph.addEventListener('click', event => event.preventDefault(), { once: true })
    paragraph.click()
    expect(press(document.body).defaultPrevented).toBe(false)
    expect(scroll).not.toHaveBeenCalled()
  })

  it.each(['hidden', 'inert', 'inactive', 'leaving', 'session', 'detach', 'replace-flow', 'url'])(
    'revalidates clicked transcript identity before body navigation after %s', state => {
      turns[0]!.querySelector('p')!.click()
      const href = window.location.href
      try {
        if (state === 'hidden') content.hidden = true
        if (state === 'inert') port.setAttribute('inert', '')
        if (state === 'inactive') content.setAttribute('data-content-phase', 'home')
        if (state === 'leaving') content.setAttribute('data-phase', 'leaving')
        if (state === 'session') content.setAttribute('data-conversation-session', 'replacement')
        if (state === 'detach') content.remove()
        if (state === 'replace-flow') flow.replaceWith(flow.cloneNode(true))
        if (state === 'url') window.history.replaceState(null, '', '/reading-other-route')
        expect(press(document.body).defaultPrevented).toBe(false)
        expect(scroll).not.toHaveBeenCalled()
        expect(document.documentElement.hasAttribute('data-ag-cs-active-turn')).toBe(false)
      } finally { window.history.replaceState(null, '', href) }
    },
  )

  it('requires a fresh reading click after disable/re-enable or destroy', () => {
    turns[0]!.querySelector('p')!.click()
    controller.update({ ...DEFAULT_PRISM_SETTINGS, enabled: false }, 'en')
    controller.update(DEFAULT_PRISM_SETTINGS, 'en')
    expect(press(document.body).defaultPrevented).toBe(false)
    turns[0]!.querySelector('p')!.click()
    controller.destroy()
    expect(press(document.body).defaultPrevented).toBe(false)
    expect(scroll).not.toHaveBeenCalled()
  })

  it.each([
    '<input>', '<textarea></textarea>', '<select><option>Option</option></select>',
    '<button><span>Button</span></button>', '<a href="/native"><span>Link</span></a>',
    '<div contenteditable="plaintext-only"><span>Draft</span></div>',
    '<div role="dialog"><span>Dialog</span></div>', '<div role="menu"><span>Menu</span></div>',
    '<div role="slider"><span>Effort</span></div>', '<div role="combobox"><span>Model</span></div>',
    '<div role="button" tabindex="0"><span>Action</span></div>', '<div role="checkbox"><span>Check</span></div>',
    '<div role="tab"><span>Tab</span></div>', '<label><span>Input label</span><input></label>',
    '<div class="monaco-editor"><span>Code</span></div>', '<div class="cm-editor"><span>Code</span></div>',
    '<div class="xterm"><span>Terminal</span></div>', '<div data-composer-card><span>Composer</span></div>',
  ])('leaves native controls unconsumed: %s', html => {
    const holder = document.createElement('div')
    holder.innerHTML = html
    flow.append(holder)
    const target = holder.querySelector('span, input, textarea, option') ?? holder.firstElementChild!
    target.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(press(target).defaultPrevented).toBe(false)
    expect(press(document.body).defaultPrevented).toBe(false)
    expect(scroll).not.toHaveBeenCalled()
  })

  it.each(['self', 'ancestor'] as const)('skips non-visible turn %s across both navigation directions', placement => {
    const hiddenTurn = document.createElement('div')
    hiddenTurn.setAttribute('data-user-message', '')
    hiddenTurn.setAttribute('data-chat-anchor-key', 'concealed')
    hiddenTurn.scrollIntoView = vi.fn()
    const wrapper = document.createElement('section')
    wrapper.append(hiddenTurn)
    flow.insertBefore(wrapper, turns[1]!)
    const hiddenOwner = placement === 'self' ? hiddenTurn : wrapper
    const modes = [
      () => { hiddenOwner.hidden = true },
      () => hiddenOwner.setAttribute('inert', ''),
      () => hiddenOwner.setAttribute('aria-hidden', 'true'),
      () => { hiddenOwner.style.display = 'none' },
      () => { hiddenOwner.style.visibility = 'hidden' },
      () => { hiddenOwner.style.visibility = 'collapse' },
      () => { hiddenOwner.style.contentVisibility = 'hidden' },
      () => { hiddenOwner.style.opacity = '0' },
    ]
    for (const hide of modes) {
      hiddenOwner.removeAttribute('hidden')
      hiddenOwner.removeAttribute('inert')
      hiddenOwner.removeAttribute('aria-hidden')
      hiddenOwner.removeAttribute('style')
      hide()
      document.documentElement.removeAttribute('data-ag-cs-active-turn')
      expect(controller.jumpUserTurn(1, flow)).toBe(true)
      expect(document.documentElement.getAttribute('data-ag-cs-active-turn')).toBe('first')
      expect(press(flow).defaultPrevented).toBe(true)
      expect(document.documentElement.getAttribute('data-ag-cs-active-turn')).toBe('second')
      expect(press(flow, { key: 'ArrowUp' }).defaultPrevented).toBe(true)
      expect(document.documentElement.getAttribute('data-ag-cs-active-turn')).toBe('first')
      expect(hiddenTurn.scrollIntoView).not.toHaveBeenCalled()
      expect(hiddenTurn.hasAttribute('data-ag-cs-sonar')).toBe(false)
    }
  })

  it('leaves empty/hidden candidate sets unconsumed and keeps offscreen auto content eligible', () => {
    for (const turn of turns) turn.hidden = true
    turns[0]!.querySelector('p')!.click()
    expect(press(document.body).defaultPrevented).toBe(false)
    expect(controller.jumpUserTurn(1, flow)).toBe(false)
    expect(scroll).not.toHaveBeenCalled()
    expect(document.documentElement.hasAttribute('data-ag-cs-active-turn')).toBe(false)
    turns[1]!.hidden = false
    turns[1]!.style.contentVisibility = 'auto'
    expect(controller.jumpUserTurn(1, flow)).toBe(true)
    expect(turns[1]!.getAttribute('data-ag-cs-sonar')).toBe('1')
  })

  it('keeps unkeyed native turn identities stable while visibility changes', () => {
    for (const turn of turns) turn.removeAttribute('data-chat-anchor-key')
    const third = document.createElement('div')
    third.setAttribute('data-user-message', '')
    third.scrollIntoView = vi.fn()
    flow.append(third)
    turns[0]!.hidden = true
    expect(controller.jumpUserTurn(1, flow)).toBe(true)
    expect(document.documentElement.getAttribute('data-ag-cs-active-turn')).toBe('1')
    expect(turns[1]!.getAttribute('data-ag-cs-sonar')).toBe('1')
    expect(controller.jumpUserTurn(1, flow)).toBe(true)
    expect(document.documentElement.getAttribute('data-ag-cs-active-turn')).toBe('2')
    turns[0]!.hidden = false
    expect(controller.jumpUserTurn(-1, flow)).toBe(true)
    expect(document.documentElement.getAttribute('data-ag-cs-active-turn')).toBe('1')
    expect(scroll).toHaveBeenCalledTimes(2)
    expect(third.scrollIntoView).toHaveBeenCalledOnce()
  })

  it('public jumps ignore inactive/hidden routes even without an explicit scope', () => {
    const inactive = content.cloneNode(true) as HTMLElement
    inactive.setAttribute('data-phase', 'leaving')
    const hidden = content.cloneNode(true) as HTMLElement
    hidden.hidden = true
    document.body.prepend(inactive, hidden)
    expect(controller.jumpUserTurn(1, inactive.querySelector('[data-chat-flow]')!)).toBe(false)
    expect(controller.jumpUserTurn(1)).toBe(true)
    expect(turns[0]!.getAttribute('data-ag-cs-sonar')).toBe('1')
    expect(inactive.querySelector('[data-ag-cs-sonar]')).toBeNull()
    expect(hidden.querySelector('[data-ag-cs-sonar]')).toBeNull()
  })

  it.each(['hidden', 'inert', 'aria-hidden', 'inactive', 'leaving', 'no-content', 'empty'])('yields when transcript is %s', state => {
    if (state === 'hidden') content.hidden = true
    if (state === 'inert') flow.setAttribute('inert', '')
    if (state === 'aria-hidden') turns[0]!.setAttribute('aria-hidden', 'true')
    if (state === 'inactive') content.setAttribute('data-content-phase', 'home')
    if (state === 'leaving') content.setAttribute('data-phase', 'leaving')
    if (state === 'no-content') content.removeAttribute('data-conversation-content')
    if (state === 'empty') flow.replaceChildren()
    expect(press(state === 'empty' ? flow : turns[0]!).defaultPrevented).toBe(false)
    expect(scroll).not.toHaveBeenCalled()
  })

  it('preserves modified, composing, previously consumed and outside events', () => {
    for (const options of [{ altKey: false }, { ctrlKey: true }, { metaKey: true }, { shiftKey: true },
      { isComposing: true }, { key: ' ' }]) expect(press(turns[0]!, options).defaultPrevented).toBe(false)
    const consumed = new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true, cancelable: true })
    consumed.preventDefault()
    turns[0]!.dispatchEvent(consumed)
    expect(press(document).defaultPrevented).toBe(false)
    expect(press(document.body).defaultPrevented).toBe(false)
    expect(scroll).not.toHaveBeenCalled()
    controller.update({ ...DEFAULT_PRISM_SETTINGS, enabled: false }, 'en')
    expect(press(turns[0]!).defaultPrevented).toBe(false)
  })
})
