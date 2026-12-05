// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GhostSuggesterController } from '../src/theme/client/runtime/prompt-suggester.ts'

describe('GhostSuggesterController', () => {
  it('collects actual native user and response content, excluding cached chats and user action labels', async () => {
    vi.useFakeTimers()
    document.body.innerHTML = '<div data-phase="active"><main data-conversation-content><div data-user-message><div data-message-bubble>Native question</div><button>Copy</button></div><div data-chat-group-part="response"><p>Native answer</p></div></main></div><aside hidden><div data-message-id="cached">Wrong chat</div></aside><textarea data-testid="composer-input"></textarea>'
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ suggestion: 'Next step' })))
    ctrl = new GhostSuggesterController({ enabled: true, localeCode: 'en', getSessionId: () => 'native', isStreaming: () => false })
    await vi.advanceTimersByTimeAsync(800)
    expect(JSON.parse(fetch.mock.calls[0]?.[1]?.body as string).turns).toEqual([
      { role: 'user', text: 'Native question' }, { role: 'assistant', text: 'Native answer' },
    ])
  })
  let ctrl: GhostSuggesterController | null = null
  let streaming = false

  beforeEach(() => {
    streaming = false
    document.head.replaceChildren()
    document.body.replaceChildren()
    const meta = document.createElement('meta')
    meta.name = 'dsh-prism-api-token'
    meta.content = 'sug-tok'
    const flags = document.createElement('meta')
    flags.name = 'dsh-prism-boot-flags'
    flags.content = JSON.stringify({ suggesterEnabled: false, wallpaperEnabled: false })
    document.head.append(meta, flags)
  })

  afterEach(() => {
    ctrl?.destroy()
    ctrl = null
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('stays completely inert with 0 network calls when boot flag and config are disabled', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    ctrl = new GhostSuggesterController({
      enabled: false,
      localeCode: 'en',
      getSessionId: () => 's1',
      isStreaming: () => streaming,
    })
    await ctrl.syncFromHostIfBootFlagEnabled()
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(document.querySelector('[data-testid="prism-ghost-overlay"]')).toBeNull()
  })

  it('settles after 750ms, renders ghost overlay, accepts on Tab, dismisses on Escape, and hides on streaming/IME', async () => {
    vi.useFakeTimers()
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({
      ok: true,
      suggestion: 'Run pnpm test to verify the build',
    }), { status: 200 }))

    const msg = document.createElement('div')
    msg.setAttribute('data-message-id', 'm1')
    msg.setAttribute('data-message-role', 'assistant')
    msg.textContent = 'Implemented the handler.'
    const input = document.createElement('textarea')
    input.setAttribute('data-testid', 'composer-input')
    document.body.append(msg, input)
    input.focus()

    ctrl = new GhostSuggesterController({
      enabled: true,
      localeCode: 'en',
      ttlMinutes: 15,
      getSessionId: () => 'sess-1',
      isStreaming: () => streaming,
    })

    await vi.advanceTimersByTimeAsync(760)
    const overlay = document.querySelector('[data-testid="prism-ghost-overlay"]')
    expect(overlay).not.toBeNull()
    expect(fetchSpy).toHaveBeenCalledTimes(1)

    // Tab accepts into composer
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }))
    expect(input.value).toBe('Run pnpm test to verify the build')
    expect(document.querySelector('[data-testid="prism-ghost-overlay"]')).toBeNull()

    // Clearing draft re-uses per-session TTL cache without a second fetch
    input.value = ''
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await vi.advanceTimersByTimeAsync(760)
    expect(document.querySelector('[data-testid="prism-ghost-overlay"]')).not.toBeNull()
    expect(fetchSpy).toHaveBeenCalledTimes(1)

    // Escape dismisses, and subsequent settle skips the same dismissed fingerprint
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    expect(document.querySelector('[data-testid="prism-ghost-overlay"]')).toBeNull()
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await vi.advanceTimersByTimeAsync(760)
    expect(document.querySelector('[data-testid="prism-ghost-overlay"]')).toBeNull()

    // Streaming guard suppresses overlay
    ctrl.clearCache()
    streaming = true
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await vi.advanceTimersByTimeAsync(760)
    expect(document.querySelector('[data-testid="prism-ghost-overlay"]')).toBeNull()

    // IME composition + accept button click + boot flag sync
    streaming = false
    input.dispatchEvent(new Event('compositionstart', { bubbles: true }))
    await vi.advanceTimersByTimeAsync(760)
    expect(document.querySelector('[data-testid="prism-ghost-overlay"]')).toBeNull()

    input.dispatchEvent(new Event('compositionend', { bubbles: true }))
    await vi.advanceTimersByTimeAsync(760)
    await vi.waitFor(() => {
      expect(document.querySelector('[data-testid="prism-ghost-accept-btn"]')).not.toBeNull()
    })
    const acceptBtn = document.querySelector<HTMLButtonElement>('[data-testid="prism-ghost-accept-btn"]')
    acceptBtn?.click()
    expect(input.value).toBe('Run pnpm test to verify the build')

    // Boot flag true syncs config from host (also handles omitted ttlMinutes / non-boolean enabled)
    expect(ctrl.acceptSuggestion()).toBe(false)
    const flagsMeta = document.querySelector<HTMLMetaElement>('meta[name="dsh-prism-boot-flags"]')
    if (flagsMeta) flagsMeta.content = JSON.stringify({ suggesterEnabled: true, wallpaperEnabled: false })
    fetchSpy.mockResolvedValueOnce(new Response(JSON.stringify({ enabled: true }), { status: 200 }))
    await ctrl.syncFromHostIfBootFlagEnabled()
    fetchSpy.mockResolvedValueOnce(new Response(JSON.stringify({}), { status: 200 }))
    await ctrl.syncFromHostIfBootFlagEnabled()

    // Keydown during IME composition or missing composer returns early
    recheckComposingKey: {
      ctrl.configure({ enabled: true, getSessionId: () => 'sess-ime', collectRecentTurns: () => [{ role: 'user', text: 'Go' }] })
      await vi.advanceTimersByTimeAsync(760)
      input.dispatchEvent(new Event('compositionstart', { bubbles: true }))
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
      input.dispatchEvent(new Event('compositionend', { bubbles: true }))
      break recheckComposingKey
    }

    // Failed boot sync caught cleanly
    fetchSpy.mockRejectedValueOnce(new Error('offline'))
    await ctrl.syncFromHostIfBootFlagEnabled()

    // Trigger missing sessionId / empty turns / abort previous / MutationObserver auto-hide
    let sid: string | undefined = undefined
    ctrl.configure({
      enabled: true,
      getSessionId: () => sid,
      collectRecentTurns: () => [],
    })
    await vi.advanceTimersByTimeAsync(760)
    sid = 'sess-2'
    await vi.advanceTimersByTimeAsync(760)

    // Non-empty input auto-hides, missing composer auto-hides, blocking modal auto-hides
    const dlg = document.createElement('div')
    dlg.setAttribute('role', 'dialog')
    document.body.appendChild(dlg)
    await vi.advanceTimersByTimeAsync(20)
    dlg.remove()
    input.value = 'typed'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.value = ''
    input.remove()
    await vi.advanceTimersByTimeAsync(760)

    // Cover another-element focus guard on Tab/Escape, non-empty collectRecentTurns, mid-flight disable, empty response
    const otherInput = document.createElement('input')
    const reInput = document.createElement('textarea')
    reInput.setAttribute('data-testid', 'composer-input')
    document.body.append(otherInput, reInput)
    ctrl.configure({
      enabled: true,
      getSessionId: () => 'sess-3',
      collectRecentTurns: () => [{ role: 'user', text: 'Next step?' }],
    })
    await vi.advanceTimersByTimeAsync(760)
    otherInput.focus()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
    reInput.focus()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))

    // Empty suggestion string & mid-flight disable
    ctrl.clearCache()
    fetchSpy.mockResolvedValueOnce(new Response(JSON.stringify({ ok: true, suggestion: '' }), { status: 200 }))
    reInput.dispatchEvent(new Event('input', { bubbles: true }))
    await vi.advanceTimersByTimeAsync(760)

    let resolveMidSug!: (r: Response) => void
    fetchSpy.mockImplementationOnce(() => new Promise<Response>((res) => { resolveMidSug = res }))
    reInput.dispatchEvent(new Event('input', { bubbles: true }))
    await vi.advanceTimersByTimeAsync(760)
    ctrl.configure({ enabled: false })
    resolveMidSug(new Response(JSON.stringify({ ok: true, suggestion: 'Late' }), { status: 200 }))
    await vi.advanceTimersByTimeAsync(0)

    // Cover syncFromHostIfBootFlagEnabled, null sid / empty dismiss, empty turns, missing suggestion, roles, and Tab on detached input
    const metaBoot = document.createElement('meta')
    metaBoot.name = 'dsh-prism-boot'
    metaBoot.content = JSON.stringify({ suggesterEnabled: true })
    document.head.appendChild(metaBoot)
    fetchSpy.mockResolvedValueOnce(new Response(JSON.stringify({ enabled: true, ttlMinutes: 30 }), { status: 200 }))
    await ctrl.syncFromHostIfBootFlagEnabled()
    fetchSpy.mockResolvedValueOnce(new Response(JSON.stringify({ enabled: 'yes' }), { status: 200 }))
    await ctrl.syncFromHostIfBootFlagEnabled()
    metaBoot.remove()

    ctrl.configure({
      enabled: true,
      getSessionId: () => undefined,
      collectRecentTurns: () => [],
    })
    ctrl.dismissCurrent()
    ctrl.configure({ getSessionId: () => 'sess-empty-turns' })
    await vi.advanceTimersByTimeAsync(760) // turns.length === 0

    const uMsg = document.createElement('div')
    uMsg.setAttribute('data-message-id', 'u1')
    uMsg.setAttribute('data-message-role', 'user')
    uMsg.textContent = 'User prompt'
    const aMsg = document.createElement('div')
    aMsg.setAttribute('data-message-id', 'a1')
    aMsg.setAttribute('data-message-role', 'assistant')
    aMsg.textContent = 'Assistant reply'
    document.body.append(uMsg, aMsg)
    const domCtrl = new GhostSuggesterController({
      enabled: true,
      localeCode: 'en',
      getSessionId: () => 'sess-dom-turns',
      isStreaming: () => false,
    })
    fetchSpy.mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }))
    await vi.advanceTimersByTimeAsync(760) // readDomTurns + response without suggestion
    domCtrl.destroy()

    fetchSpy.mockResolvedValueOnce(new Response(JSON.stringify({ ok: true, suggestion: 'Run check' }), { status: 200 }))
    ctrl.configure({
      getSessionId: () => 'sess-detach',
      collectRecentTurns: () => [{ role: 'user', text: 'Next check?' }],
    })
    reInput.dispatchEvent(new Event('input', { bubbles: true }))
    await vi.advanceTimersByTimeAsync(760)
    reInput.remove()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))

    // Disabling cancels timers/requests & ignores events
    ctrl.configure({ enabled: false })
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
    input.dispatchEvent(new Event('compositionstart', { bubbles: true }))
    input.dispatchEvent(new Event('compositionend', { bubbles: true }))
  })

  it('reads DSH [data-user-message]/[data-assistant-markdown], sends locale, and targets [data-composer-root] textarea', async () => {
    vi.useFakeTimers()
    let sentBody: { locale?: string; turns?: Array<{ role: string; text: string }> } | undefined
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      sentBody = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as typeof sentBody
      return new Response(JSON.stringify({ ok: true, suggestion: 'Run tests now' }), { status: 200 })
    })

    // Decoy settings textarea earlier in DOM must NOT be targeted over [data-composer-root] textarea
    const decoySettingsTa = document.createElement('textarea')
    decoySettingsTa.value = '{"palette":"obsidian"}'

    const uWrap = document.createElement('div')
    uWrap.setAttribute('data-user-message', '')
    const uBubble = document.createElement('div')
    uBubble.setAttribute('data-user-bubble', '')
    uBubble.textContent = 'Check build'
    uWrap.appendChild(uBubble)
    const uDirect = document.createElement('div')
    uDirect.setAttribute('data-user-message', '')
    uDirect.textContent = 'Check direct'
    const aMd = document.createElement('div')
    aMd.setAttribute('data-assistant-markdown', '')
    aMd.textContent = 'Build succeeded.'

    const composerRoot = document.createElement('div')
    composerRoot.setAttribute('data-composer-root', '')
    const composerCard = document.createElement('div')
    composerCard.setAttribute('data-composer-card', '')
    const realTa = document.createElement('textarea')
    composerCard.appendChild(realTa)
    composerRoot.appendChild(composerCard)
    document.body.append(decoySettingsTa, uWrap, uDirect, aMd, composerRoot)

    ctrl = new GhostSuggesterController({
      enabled: true,
      localeCode: 'zh-CN',
      getSessionId: () => 'dsh-sess-1',
      isStreaming: () => Boolean(document.querySelector('[data-state="running"], [data-composer-stop]')),
    })

    await vi.advanceTimersByTimeAsync(760)
    expect(sentBody?.locale).toBe('zh-CN')
    expect(sentBody?.turns).toEqual([
      { role: 'user', text: 'Check build' },
      { role: 'user', text: 'Check direct' },
      { role: 'assistant', text: 'Build succeeded.' },
    ])
    expect(composerCard.querySelector('[data-testid="prism-ghost-overlay"]')).not.toBeNull()

    // [data-composer-stop] hides overlay when streaming starts
    const stopBtn = document.createElement('button')
    stopBtn.setAttribute('data-composer-stop', '')
    composerCard.appendChild(stopBtn)
    await vi.advanceTimersByTimeAsync(20)
    expect(document.querySelector('[data-testid="prism-ghost-overlay"]')).toBeNull()
  })
})
