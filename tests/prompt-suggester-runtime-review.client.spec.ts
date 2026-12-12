// @vitest-environment jsdom
// SPDX-License-Identifier: GPL-3.0-only
// Upstream behavior: RMvdesi / Obsidian Prism. Native adaptation review, 2026-12-12.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GhostSuggesterController } from '../src/theme/client/runtime/prompt-suggester.ts'
import { ConditionalController } from '../src/theme/client/runtime/conditional-controller.ts'

let controller: GhostSuggesterController | undefined
const overlay = () => document.querySelector<HTMLElement>('[data-testid="prism-ghost-overlay"]')
const result = (suggestion: unknown, ok = true) => new Response(JSON.stringify({ ok, suggestion }))

beforeEach(() => {
  vi.useFakeTimers()
  document.head.innerHTML = '<meta name="dsh-prism-api-token" content="fixture-token">'
  document.body.innerHTML = '<main data-phase="active"><div data-conversation-content><div data-assistant-markdown>Finished A</div></div></main><div data-composer-card><textarea></textarea></div>'
})
afterEach(() => {
  controller?.destroy(); controller = undefined
  vi.restoreAllMocks(); vi.useRealTimers()
})

function start() {
  controller = new GhostSuggesterController({ enabled: true, localeCode: 'en', ttlMinutes: 1,
    getSessionId: () => 'A', isStreaming: () => false })
  return controller
}
function key(target: EventTarget, init: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true, ...init })
  target.dispatchEvent(event)
  return event
}

function nativeChat(session: string, phase = 'active') {
  return `<div data-conversation-content data-conversation-region="chat" data-content-phase="${phase}" data-conversation-session="${session}">
    <div data-chat-flow><div data-chat-group-part="response"><p>Finished ${session}</p></div></div>
    <div data-composer-seat data-conversation-region="composer"><div data-composer-card>
      <div role="textbox" contenteditable="true" data-composer-input data-lexical-editor="true" data-phase="plain"><p><br></p></div>
    </div></div></div>`
}

describe('prompt suggester native ownership and lifecycle review', () => {
  it('reads painted turns through boxless native slots without collecting hidden or adjacent controls', async () => {
    document.body.innerHTML = nativeChat('A')
    const flow = document.querySelector('[data-chat-flow]')!
    flow.innerHTML = '<div data-user-message><div data-message-bubble><span style="display:contents"><span data-slot style="display:contents">Question</span></span></div></div>'
      + '<div data-chat-group-part="response"><div data-slot style="display:contents"><div><p>Answer</p><p>Details</p>'
      + '<div hidden style="display:contents">Secret</div><div aria-hidden="true" style="display:contents">Invisible</div>'
      + '<button>Copy</button><div style="display:none"><span style="display:contents">Hidden panel</span></div></div></div></div>'
    for (const slot of flow.querySelectorAll<HTMLElement>('[style*="display:contents"]')) slot.checkVisibility = () => false
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(result('Next step'))
    start()
    await vi.advanceTimersByTimeAsync(750)
    expect(fetch).toHaveBeenCalledOnce()
    expect(JSON.parse(fetch.mock.calls[0]![1]!.body as string).turns).toEqual([
      { role: 'user', text: 'Question' }, { role: 'assistant', text: 'Answer\nDetails' },
    ])
  })

  it('samples a visible native plain-phase Lexical composer after 750ms and accepts only into its draft', async () => {
    document.body.innerHTML = `<main data-phase="active">${nativeChat('A')}</main>`
    const input = document.querySelector<HTMLElement>('[data-composer-input]')!
    const apply = vi.fn(), submit = vi.fn()
    input.addEventListener('dsh:prism:apply-draft', apply)
    input.addEventListener('keydown', submit)
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(result('Verify native plain draft'))
    const control = start()
    await vi.advanceTimersByTimeAsync(749)
    expect(fetch).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(fetch).toHaveBeenCalledOnce()
    expect(JSON.parse(fetch.mock.calls[0]![1]!.body as string)).toMatchObject({
      sessionId: 'A', turns: [{ role: 'assistant', text: 'Finished A' }],
    })
    expect(overlay()).not.toBeNull()
    input.focus()
    expect(key(input).defaultPrevented).toBe(true)
    expect(input.textContent).toBe('Verify native plain draft')
    expect(input.getAttribute('data-phase')).toBe('plain')
    expect(apply).toHaveBeenCalledOnce()
    expect(submit).not.toHaveBeenCalled()
    expect(fetch).toHaveBeenCalledOnce()
    control.destroy()
    await vi.advanceTimersByTimeAsync(120_000)
    expect(overlay()).toBeNull()
    expect(fetch).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('keeps the empty-input deadline through continuous unrelated updates and samples only once on an empty reply', async () => {
    document.body.innerHTML = `<aside>0</aside><main data-phase="active">${nativeChat('A')}</main>`
    const noise = document.querySelector('aside')!, input = document.querySelector<HTMLElement>('[data-composer-input]')!
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => result(''))
    input.textContent = 'Existing draft'
    start()
    await vi.advanceTimersByTimeAsync(1000)
    input.textContent = ''
    input.dispatchEvent(new InputEvent('input', { bubbles: true }))
    for (let i = 1; i <= 7; i++) {
      await vi.advanceTimersByTimeAsync(100)
      noise.style.transform = `translateX(${i}px)`
      noise.textContent = String(i)
      input.classList.toggle('caret')
    }
    await vi.advanceTimersByTimeAsync(49)
    expect(fetch).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(fetch).toHaveBeenCalledOnce()
    noise.textContent = 'more'
    await vi.advanceTimersByTimeAsync(1200)
    expect(fetch).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('restarts the full settle for a new assistant tail and a replaced composer', async () => {
    document.body.innerHTML = nativeChat('A')
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(result('New offer'))
    start()
    await vi.advanceTimersByTimeAsync(650)
    document.querySelector('[data-chat-group-part] p')!.firstChild!.textContent = 'Revised answer'
    await vi.advanceTimersByTimeAsync(650)
    const input = document.querySelector('[data-composer-input]')!
    input.replaceWith(input.cloneNode(true))
    await vi.advanceTimersByTimeAsync(749)
    expect(fetch).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(fetch).toHaveBeenCalledOnce()
    expect(JSON.parse(fetch.mock.calls[0]![1]!.body as string).turns).toEqual([{ role: 'assistant', text: 'Revised answer' }])
  })

  it('waits a fresh 750ms if only the native session getter changes just before the deadline', async () => {
    let session = 'A'
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(result('New offer'))
    controller = new GhostSuggesterController({ enabled: true, localeCode: 'en', getSessionId: () => session,
      isStreaming: () => false, collectRecentTurns: () => [{ role: 'assistant', text: `Finished ${session}` }] })
    await vi.advanceTimersByTimeAsync(749)
    session = 'B'
    await vi.advanceTimersByTimeAsync(750)
    expect(fetch).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(JSON.parse(fetch.mock.calls[0]![1]!.body as string).sessionId).toBe('B')
  })

  it.each([
    { target: 'shell', phase: 'hero' }, { target: 'shell', phase: 'settling' },
    { target: 'content', phase: 'cached' }, { target: 'content', phase: 'settling' },
    { target: 'input', phase: 'inert' }, { target: 'input', phase: 'sending' },
  ])('suppresses the native composer while its $target is $phase and only admits active/plain', async ({ target, phase }) => {
    document.body.innerHTML = '<main data-phase="active"><div data-conversation-content data-content-phase="active"><div data-chat-group-part="response">Finished A</div><div data-composer-card><div role="textbox" contenteditable="true" data-composer-input data-phase="plain"></div></div></div></main>'
    const host = document.querySelector(target === 'shell' ? 'main' : target === 'content' ? '[data-conversation-content]' : '[data-composer-input]')!
    const attribute = target === 'content' ? 'data-content-phase' : 'data-phase'
    host.setAttribute(attribute, phase)
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(result('Verify A'))
    start()
    await vi.advanceTimersByTimeAsync(1500)
    expect(fetch).not.toHaveBeenCalled()
    expect(overlay()).toBeNull()
    host.setAttribute(attribute, target === 'input' ? 'plain' : 'active')
    await vi.advanceTimersByTimeAsync(750)
    expect(fetch).toHaveBeenCalledOnce()
    expect(overlay()).not.toBeNull()
    host.setAttribute(attribute, phase)
    await vi.advanceTimersByTimeAsync(0)
    expect(overlay()).toBeNull()
    await vi.advanceTimersByTimeAsync(1500)
    expect(fetch).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('owns only the selected Lexical editor when cached and side composers precede it', async () => {
    document.body.innerHTML = `<main data-phase="active">${nativeChat('B', 'cached')}
      <aside>${nativeChat('side')}<div data-has-draft="true"></div></aside>${nativeChat('A')}</main>`
    const [cached, side, active] = document.querySelectorAll<HTMLElement>('[data-composer-input]')
    cached!.textContent = 'Unsent cached draft'
    side!.textContent = 'Side draft'
    const apply = vi.fn((event: Event) => { active!.textContent = (event as CustomEvent<{ text: string }>).detail.text })
    active!.addEventListener('dsh:prism:apply-draft', apply)
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(result('For A only'))
    start()
    await vi.advanceTimersByTimeAsync(750)
    expect(fetch).toHaveBeenCalledOnce()
    expect(JSON.parse(fetch.mock.calls[0]![1]!.body as string)).toMatchObject({
      sessionId: 'A', turns: [{ role: 'assistant', text: 'Finished A' }],
    })
    expect(overlay()?.parentElement).toBe(active!.parentElement)
    side!.focus()
    expect(key(side!).defaultPrevented).toBe(false)
    active!.focus()
    active!.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
    active!.setAttribute('inert', '')
    await vi.advanceTimersByTimeAsync(0)
    active!.removeAttribute('inert')
    side!.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
    await vi.advanceTimersByTimeAsync(1000)
    expect(overlay()).toBeNull()
    expect(key(active!).defaultPrevented).toBe(false)
    active!.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
    await vi.advanceTimersByTimeAsync(750)
    expect(key(active!).defaultPrevented).toBe(true)
    expect(apply).toHaveBeenCalledOnce()
    expect(active!.textContent).toBe('For A only')
    expect(side!.textContent).toBe('Side draft')
    expect(cached!.textContent).toBe('Unsent cached draft')
    expect(fetch).toHaveBeenCalledOnce()
  })

  it('leaves the native edit in charge of committing a scoped suggestion when a cached textarea is first', async () => {
    document.body.innerHTML = `<div hidden data-composer-root><textarea>Keep me</textarea></div>${nativeChat('A')}`
    const input = document.querySelector<HTMLElement>('[data-composer-input]')!
    const edit = vi.fn(() => document.activeElement === input)
    const apply = vi.fn()
    input.addEventListener('dsh:prism:apply-draft', apply)
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(result('Native edit'))
    Object.defineProperty(document, 'execCommand', { value: edit, configurable: true })
    try {
      const control = start()
      await vi.advanceTimersByTimeAsync(750)
      expect(control.acceptSuggestion()).toBe(true)
      expect(edit).toHaveBeenCalledExactlyOnceWith('insertText', false, 'Native edit')
      expect(apply).toHaveBeenCalledOnce()
      expect(input.textContent).toBe('') // Lexical may commit asynchronously.
      expect(document.querySelector('textarea')!.value).toBe('Keep me')
    } finally {
      Reflect.deleteProperty(document, 'execCommand')
    }
  })

  it('waits for the DOM session to match the host and rejects a synchronous switch before Tab', async () => {
    document.body.innerHTML = nativeChat('A')
    const root = document.querySelector<HTMLElement>('[data-conversation-content]')!
    const input = document.querySelector<HTMLElement>('[data-composer-input]')!
    root.dataset.conversationSession = 'B'
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(result('For A only'))
    start()
    await vi.advanceTimersByTimeAsync(1000)
    expect(fetch).not.toHaveBeenCalled()
    root.dataset.conversationSession = 'A'
    await vi.advanceTimersByTimeAsync(750)
    expect(overlay()).not.toBeNull()
    root.dataset.conversationSession = 'B'
    input.focus()
    expect(key(input).defaultPrevented).toBe(false)
    expect(input.textContent).toBe('')
    await vi.advanceTimersByTimeAsync(1000)
    expect(overlay()).toBeNull()
    expect(fetch).toHaveBeenCalledOnce()
  })

  it('never offers native turns to a settings editor when the composer is missing or ambiguous', async () => {
    document.body.innerHTML = `<textarea></textarea>${nativeChat('A')}`
    const input = document.querySelector('[data-composer-input]')!, card = input.parentElement!
    input.remove()
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(result('For A only'))
    start()
    await vi.advanceTimersByTimeAsync(1000)
    expect(fetch).not.toHaveBeenCalled()
    card.append(input, input.cloneNode(true))
    await vi.advanceTimersByTimeAsync(1000)
    expect(fetch).not.toHaveBeenCalled()
    expect(overlay()).toBeNull()
  })

  it('keeps a readonly Lexical editor, native ghost text and attachment drafts ahead of a helper textarea', async () => {
    document.body.innerHTML = nativeChat('A')
    const input = document.querySelector<HTMLElement>('[data-composer-input]')!
    const card = input.parentElement!
    card.prepend(document.createElement('textarea'))
    input.setAttribute('contenteditable', 'false')
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(result('Do not replace native content'))
    start()
    await vi.advanceTimersByTimeAsync(1000)
    input.setAttribute('contenteditable', 'true')
    input.firstElementChild!.setAttribute('data-lexical-ghost-text', '')
    await vi.advanceTimersByTimeAsync(1000)
    input.firstElementChild!.removeAttribute('data-lexical-ghost-text')
    card.dataset.hasDraft = 'true'
    await vi.advanceTimersByTimeAsync(1000)
    expect(fetch).not.toHaveBeenCalled()
    delete card.dataset.hasDraft
    await vi.advanceTimersByTimeAsync(750)
    expect(fetch).toHaveBeenCalledOnce()
    input.textContent = 'Draft appeared before mutation delivery'
    input.focus()
    expect(key(input).defaultPrevented).toBe(false)
    expect(input.textContent).toBe('Draft appeared before mutation delivery')
    expect(document.querySelector('textarea')!.value).toBe('')
  })

  it.each([
    '<div role="menu"></div>', '<div role="listbox"></div>', '<div role="dialog"></div>',
    '<div data-approval-panel></div>', '<div data-testid="interaction-takeover-card"></div>',
    '<div data-testid="slash-command-menu"></div>', '<div data-testid="model-selector-panel"></div>',
    '<div data-composer-draft="true"></div>', '<div data-composer-stop></div>',
  ])('retires an in-flight request before this native blocker can own input: %s', async html => {
    let finish!: (value: Response) => void
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise(resolve => { finish = resolve }))
    start()
    await vi.advanceTimersByTimeAsync(750)
    const signal = fetch.mock.calls[0]![1]!.signal!
    document.body.insertAdjacentHTML('beforeend', html)
    await vi.advanceTimersByTimeAsync(0)
    expect(signal.aborted).toBe(true)
    finish(result('Stale prompt'))
    await vi.advanceTimersByTimeAsync(1500)
    expect(overlay()).toBeNull()
    expect(fetch).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })

  it.each(['readonly', 'disabled', 'aria-disabled', 'hidden', 'inert'] as const)(
    'rechecks %s synchronously before consuming Tab or applying a draft', async attribute => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(result('Verify A'))
      const control = start()
      await vi.advanceTimersByTimeAsync(750)
      const input = document.querySelector('textarea')!
      input.setAttribute(attribute, attribute === 'aria-disabled' ? 'true' : '')
      expect(key(document).defaultPrevented).toBe(false)
      expect(control.acceptSuggestion()).toBe(false)
      expect(input.value).toBe('')
    },
  )

  it('does not treat hidden or inactive native menus as open and watches their visibility changes', async () => {
    document.body.insertAdjacentHTML('beforeend', '<div role="menu" hidden></div><div data-phase="cached"><div data-conversation-content data-content-phase="cached"><div role="listbox"></div></div></div>')
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(result('Verify A'))
    start()
    await vi.advanceTimersByTimeAsync(750)
    expect(overlay()).not.toBeNull()
    document.querySelector('[role="menu"]')!.removeAttribute('hidden')
    await vi.advanceTimersByTimeAsync(0)
    expect(overlay()).toBeNull()
    document.querySelector('[role="menu"]')!.setAttribute('hidden', '')
    await vi.advanceTimersByTimeAsync(750)
    expect(overlay()).not.toBeNull()
  })

  it.each([
    { isComposing: true }, { keyCode: 229 }, { ctrlKey: true }, { metaKey: true }, { altKey: true }, { shiftKey: true },
  ])('leaves native modified/composition keys untouched: %j', async init => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(result('Verify A'))
    start()
    await vi.advanceTimersByTimeAsync(750)
    expect(key(document, init).defaultPrevented).toBe(false)
    expect(key(document, { ...init, key: 'Escape' }).defaultPrevented).toBe(false)
    expect(overlay()).not.toBeNull()
    expect(document.querySelector('textarea')!.value).toBe('')
  })

  it('respects consumed keys and event targets even when the body has focus', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(result('Verify A'))
    start()
    await vi.advanceTimersByTimeAsync(750)
    const event = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    event.preventDefault()
    document.dispatchEvent(event)
    document.body.insertAdjacentHTML('beforeend', '<input id="settings-editor">')
    expect(key(document.querySelector('input')!).defaultPrevented).toBe(false)
    expect(document.querySelector('textarea')!.value).toBe('')
    expect(overlay()).not.toBeNull()
  })

  it('accepts from a child in the native contenteditable and only prepares an editable draft', async () => {
    document.querySelector('textarea')!.outerHTML = '<div contenteditable="true" role="textbox"><span></span></div>'
    const composer = document.querySelector<HTMLElement>('[contenteditable]')!
    const apply = vi.fn(); const submit = vi.fn()
    composer.addEventListener('dsh:prism:apply-draft', apply)
    composer.parentElement!.addEventListener('keydown', submit)
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(result('Verify A'))
    start()
    await vi.advanceTimersByTimeAsync(750)
    expect(key(composer.firstElementChild!).defaultPrevented).toBe(true)
    expect(composer.textContent).toBe('Verify A')
    expect(apply).toHaveBeenCalledOnce()
    expect(submit).not.toHaveBeenCalled()
  })

  it.each(['beforeinput', 'paste', 'cut'])('hides immediately on %s before the native draft updates', async type => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(result('Verify A'))
    start()
    await vi.advanceTimersByTimeAsync(750)
    const input = document.querySelector('textarea')!
    input.dispatchEvent(new Event(type, { bubbles: true }))
    expect(overlay()).toBeNull()
    input.value = 'Native edit'
    await vi.advanceTimersByTimeAsync(1500)
    expect(overlay()).toBeNull()
    expect(input.value).toBe('Native edit')
  })

  it('ignores composition in a different native field', async () => {
    document.body.insertAdjacentHTML('beforeend', '<input>')
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(result('Verify A'))
    start()
    await vi.advanceTimersByTimeAsync(750)
    document.querySelector('input')!.dispatchEvent(new Event('compositionstart', { bubbles: true }))
    expect(overlay()).not.toBeNull()
    expect(vi.getTimerCount()).toBe(1)
  })

  it('retires an unfinished composition when its native composer is replaced', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(result('Verify A'))
    start()
    await vi.advanceTimersByTimeAsync(750)
    const original = document.querySelector('textarea')!
    original.dispatchEvent(new Event('compositionstart', { bubbles: true }))
    expect(overlay()).toBeNull()
    original.replaceWith(document.createElement('textarea'))
    await vi.advanceTimersByTimeAsync(750)
    expect(overlay()).not.toBeNull()
    expect(key(document).defaultPrevented).toBe(true)
    expect(document.querySelector('textarea')!.value).toBe('Verify A')
  })

  it('expires the displayed suggestion without a retry loop, and cannot accept it after the deadline', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(result('Verify A'))
    const control = start()
    await vi.advanceTimersByTimeAsync(750)
    const button = overlay()!.querySelector('button')!
    await vi.advanceTimersByTimeAsync(59_999)
    expect(overlay()).not.toBeNull()
    await vi.advanceTimersByTimeAsync(1)
    expect(overlay()).toBeNull()
    button.click()
    expect(control.acceptSuggestion()).toBe(false)
    expect(document.querySelector('textarea')!.value).toBe('')
    expect(fetch).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('rejects a stale accept button after replacement and binds the offer to the original composer', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => result(fetch.mock.calls.length === 1 ? 'First' : 'Second'))
    start()
    await vi.advanceTimersByTimeAsync(750)
    const button = overlay()!.querySelector('button')!
    const original = document.querySelector('textarea')!
    original.replaceWith(document.createElement('textarea'))
    expect(key(document).defaultPrevented).toBe(false)
    await vi.advanceTimersByTimeAsync(750)
    expect(overlay()).not.toBeNull()
    button.click()
    expect(document.querySelector('textarea')!.value).toBe('')
    overlay()!.querySelector('button')!.click()
    expect(document.querySelector('textarea')!.value).toBe('First')
  })

  it('invalidates old cached and dismissed suggestions on confirmed settings and disable/re-enable', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(result('First'))
    const control = start()
    await vi.advanceTimersByTimeAsync(750)
    control.dismissCurrent()
    fetch.mockResolvedValue(result('Second'))
    control.configure({ enabled: true, ttlMinutes: 2 })
    await vi.advanceTimersByTimeAsync(750)
    expect(overlay()?.textContent).toContain('Second')
    control.configure({ enabled: false })
    expect(vi.getTimerCount()).toBe(0)
    fetch.mockResolvedValue(result('Third'))
    control.configure({ enabled: true })
    await vi.advanceTimersByTimeAsync(750)
    expect(overlay()?.textContent).toContain('Third')
    expect(fetch).toHaveBeenCalledTimes(3)
  })

  it('keeps an Escape dismissal through full configuration refreshes from the optional owner', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => result('First'))
    const owner = new ConditionalController({ enabled: false, localeCode: 'en' as const, ttlMinutes: 1,
      getSessionId: () => 'A', isStreaming: () => false }, config => {
      controller = new GhostSuggesterController(config)
      return controller
    })
    try {
      owner.configure({ enabled: true })
      await vi.advanceTimersByTimeAsync(750)
      expect(overlay()).not.toBeNull()
      const input = document.querySelector('textarea')!
      input.focus()
      expect(key(input, { key: 'Escape' }).defaultPrevented).toBe(true)
      expect(overlay()).toBeNull()
      owner.configure({ localeCode: 'en' })
      owner.configure({ enabled: true, ttlMinutes: 1.2 })
      await vi.advanceTimersByTimeAsync(2000)
      expect(fetch).toHaveBeenCalledOnce()
      expect(overlay()).toBeNull()
      // A confirmed service revision still retires the old cache explicitly.
      owner.current!.clearCache()
      owner.configure({ localeCode: 'en' })
      await vi.advanceTimersByTimeAsync(750)
      expect(fetch).toHaveBeenCalledTimes(2)
      expect(overlay()).not.toBeNull()
    } finally { owner.destroy() }
  })

  it.each([false, 123, { text: 'invalid' }])('ignores failed or malformed responses: %j', async suggestion => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(result(suggestion))
    start()
    await vi.advanceTimersByTimeAsync(1500)
    expect(overlay()).toBeNull()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('ignores text on an explicit failed response', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(result('Must not appear', false))
    start()
    await vi.advanceTimersByTimeAsync(750)
    expect(overlay()).toBeNull()
  })

  it('collects current transcript prose without native controls, reasoning, side chats or hidden content', async () => {
    document.querySelector('[data-conversation-content]')!.innerHTML = '<div data-user-message>Question<button>Copy</button></div><div data-chat-group-part="response"><p>First paragraph</p><p>Second paragraph</p><button>Retry</button><div data-reasoning-content>Private reasoning</div><aside><div data-assistant-markdown>Side answer</div></aside><div hidden>Hidden answer</div></div>'
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(result('Verify A'))
    start()
    await vi.advanceTimersByTimeAsync(750)
    expect(JSON.parse(fetch.mock.calls[0]![1]!.body as string).turns).toEqual([
      { role: 'user', text: 'Question' }, { role: 'assistant', text: 'First paragraph\nSecond paragraph' },
    ])
  })

  it('waits for an assistant tail rather than sampling an unresponded user message', async () => {
    document.querySelector('[data-conversation-content]')!.insertAdjacentHTML('beforeend', '<div data-user-message>New question</div>')
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(result('Verify A'))
    start()
    await vi.advanceTimersByTimeAsync(1500)
    expect(fetch).not.toHaveBeenCalled()
    document.querySelector('[data-conversation-content]')!.insertAdjacentHTML('beforeend', '<div data-assistant-markdown>New answer</div>')
    await vi.advanceTimersByTimeAsync(750)
    expect(fetch).toHaveBeenCalledOnce()
  })

  it('reads semantic message leaves rather than duplicating nested native message wrappers', async () => {
    document.querySelector('[data-conversation-content]')!.innerHTML = '<div data-message-id="group"><div data-user-message>Question</div><div data-chat-group-part="response"><div data-assistant-markdown>Answer</div><button>Retry</button></div></div>'
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(result('Verify A'))
    start()
    await vi.advanceTimersByTimeAsync(750)
    expect(JSON.parse(fetch.mock.calls[0]![1]!.body as string).turns).toEqual([
      { role: 'user', text: 'Question' }, { role: 'assistant', text: 'Answer' },
    ])
  })

  it('marks owned overlays for localization exclusion and preserves native focus on pointer acceptance', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(result('Verify A'))
    start()
    await vi.advanceTimersByTimeAsync(750)
    const node = overlay()!
    expect(node.getAttribute('translate')).toBe('no')
    expect(node.hasAttribute('data-ag-prism-root')).toBe(true)
    const button = node.querySelector('button')!
    expect(button.getAttribute('aria-label')).toBeTruthy()
    expect(button.tabIndex).toBe(-1)
    const event = new Event('pointerdown', { bubbles: true, cancelable: true })
    button.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
  })

  it('bounds session memory and evicts the least-recently-used cached offer', async () => {
    let session = 'session-0'
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => result('Verify current session'))
    controller = new GhostSuggesterController({ enabled: true, localeCode: 'en', getSessionId: () => session, isStreaming: () => false })
    const input = document.querySelector('textarea')!
    for (let index = 0; index < 25; index++) {
      session = `session-${index}`
      input.dispatchEvent(new Event('input', { bubbles: true }))
      await vi.advanceTimersByTimeAsync(750)
      expect(overlay()).not.toBeNull()
    }
    expect(fetch).toHaveBeenCalledTimes(25)
    session = 'session-1'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await vi.advanceTimersByTimeAsync(750)
    expect(fetch).toHaveBeenCalledTimes(25)
    session = 'session-0'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await vi.advanceTimersByTimeAsync(750)
    expect(fetch).toHaveBeenCalledTimes(26)
    controller.destroy()
    expect(vi.getTimerCount()).toBe(0)
  })
})
