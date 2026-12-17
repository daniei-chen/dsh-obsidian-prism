// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GhostSuggesterController } from '../src/theme/client/runtime/prompt-suggester.ts'

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

describe('ghost suggestion observation and request ownership', () => {
  let controller: GhostSuggesterController | undefined
  let input: HTMLTextAreaElement
  let turn: HTMLElement
  let sessionId: string | undefined
  let streaming: boolean

  beforeEach(() => {
    vi.useFakeTimers()
    document.head.innerHTML = '<meta name="dsh-prism-api-token" content="fixture-token">'
    document.body.innerHTML = '<div data-assistant-markdown>Finished A</div><div data-composer-root><textarea></textarea></div>'
    input = document.querySelector('textarea')!
    turn = document.querySelector('[data-assistant-markdown]')!
    sessionId = 'A'
    streaming = false
  })

  afterEach(() => {
    controller?.destroy()
    controller = undefined
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  function start() {
    controller = new GhostSuggesterController({
      enabled: true, localeCode: 'en', getSessionId: () => sessionId, isStreaming: () => streaming,
    })
    return controller
  }

  function pendingTransport() {
    const calls: Array<{
      sessionId: string
      requestId?: string
      automatic?: boolean
      signal: AbortSignal
      response: ReturnType<typeof deferred<Response>>
    }> = []
    vi.spyOn(globalThis, 'fetch').mockImplementation((_url, init) => {
      const body = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as {
        sessionId: string
        requestId?: string
        automatic?: boolean
      }
      const response = deferred<Response>()
      calls.push({
        sessionId: body.sessionId,
        requestId: body.requestId,
        automatic: body.automatic,
        signal: init!.signal!,
        response,
      })
      return response.promise
    })
    return calls
  }

  const result = (suggestion: string) => new Response(JSON.stringify({ ok: true, suggestion }), { status: 200 })
  const overlay = () => document.querySelector('[data-testid="prism-ghost-overlay"]')

  it('leaves a visible cached suggestion unchanged and schedules no work from its own DOM', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(result('Verify A'))
    start()
    await vi.advanceTimersByTimeAsync(750)
    const first = overlay()!
    const accept = first.querySelector<HTMLButtonElement>('button')!
    accept.focus()
    const mutations = vi.fn()
    const observer = new MutationObserver(mutations)
    observer.observe(input.parentElement!, { childList: true, characterData: true, subtree: true })
    try {
      await vi.advanceTimersByTimeAsync(0)
      expect(vi.getTimerCount()).toBe(1) // The visible suggestion owns only its expiry deadline.
      document.body.appendChild(document.createElement('div'))
      await vi.advanceTimersByTimeAsync(750)
      await vi.advanceTimersByTimeAsync(3000)
      expect(overlay()).toBe(first)
      expect(document.activeElement).toBe(accept)
      expect(mutations).not.toHaveBeenCalled()
      expect(fetch).toHaveBeenCalledOnce()
      expect(vi.getTimerCount()).toBe(1)

      input.value = 'draft'
      input.dispatchEvent(new Event('input', { bubbles: true }))
      expect(overlay()).toBeNull()
      input.value = ''
      input.dispatchEvent(new Event('input', { bubbles: true }))
      await vi.advanceTimersByTimeAsync(750)
      const cached = overlay()
      expect(cached?.textContent).toContain('Verify A')
      await vi.advanceTimersByTimeAsync(3000)
      expect(overlay()).toBe(cached)
      expect(fetch).toHaveBeenCalledOnce()
      expect(vi.getTimerCount()).toBe(1)
    } finally {
      observer.disconnect()
    }
  })

  it.each(['resolve', 'reject'] as const)('retires A on session selection and keeps B owned when A later %ss', async (settlement) => {
    const calls = pendingTransport()
    start()
    await vi.advanceTimersByTimeAsync(750)
    expect(calls.map(call => call.sessionId)).toEqual(['A'])
    sessionId = 'B'
    turn.firstChild!.textContent = 'Finished B'
    await vi.advanceTimersByTimeAsync(0)
    expect(calls[0]!.signal.aborted).toBe(true)
    await vi.advanceTimersByTimeAsync(750)
    expect(calls.map(call => call.sessionId)).toEqual(['A', 'B'])
    if (settlement === 'resolve') calls[0]!.response.resolve(result('Stale A'))
    else calls[0]!.response.reject(new Error('late A failure'))
    await vi.advanceTimersByTimeAsync(0)
    expect(overlay()).toBeNull()
    expect(calls[1]!.signal.aborted).toBe(false)

    input.value = 'interrupt B'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    expect(calls[1]!.signal.aborted).toBe(true)
    input.value = ''
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await vi.advanceTimersByTimeAsync(750)
    expect(calls.map(call => call.sessionId)).toEqual(['A', 'B', 'B'])
    calls[1]!.response.resolve(result('Cancelled B'))
    calls[2]!.response.resolve(result('Current B'))
    await vi.advanceTimersByTimeAsync(0)
    expect(overlay()?.textContent).toContain('Current B')
    expect(overlay()?.textContent).not.toContain('Cancelled B')

    sessionId = 'A'
    turn.textContent = 'Finished A'
    await vi.advanceTimersByTimeAsync(750)
    expect(calls.map(call => call.sessionId)).toEqual(['A', 'B', 'B', 'A'])
    expect(overlay()).toBeNull()
  })

  it.each(['resolve', 'reject'] as const)('rechecks the current session after a response %ss even before any DOM notification', async (settlement) => {
    const calls = pendingTransport()
    start()
    await vi.advanceTimersByTimeAsync(750)
    sessionId = 'B'
    if (settlement === 'resolve') calls[0]!.response.resolve(result('Stale A'))
    else calls[0]!.response.reject(new Error('A offline'))
    await vi.advanceTimersByTimeAsync(0)
    expect(overlay()).toBeNull()
    await vi.advanceTimersByTimeAsync(750)
    expect(calls.map(call => call.sessionId)).toEqual(['A', 'B'])
    calls[1]!.response.resolve(result('Current B'))
    await vi.advanceTimersByTimeAsync(0)
    expect(overlay()?.textContent).toContain('Current B')
  })

  it('rejects a displayed suggestion after a synchronous session switch before MutationObserver runs', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(result('Verify A'))
    const control = start()
    await vi.advanceTimersByTimeAsync(750)
    sessionId = 'B'
    expect(control.acceptSuggestion()).toBe(false)
    expect(input.value).toBe('')
    expect(overlay()).toBeNull()
  })

  it('keeps one pending request across unrelated DOM changes and cancels immediately on native session selection', async () => {
    const calls = pendingTransport()
    start()
    await vi.advanceTimersByTimeAsync(750)
    document.body.appendChild(document.createElement('span'))
    await vi.advanceTimersByTimeAsync(1500)
    expect(calls).toHaveLength(1)
    expect(calls[0]!.signal.aborted).toBe(false)
    sessionId = 'B'
    turn.setAttribute('data-session-selected', 'true')
    await vi.advanceTimersByTimeAsync(0)
    expect(calls[0]!.signal.aborted).toBe(true)
    await vi.advanceTimersByTimeAsync(750)
    expect(calls.map(call => call.sessionId)).toEqual(['A', 'B'])
  })

  it('restarts changed turn input in the same session and never caches the earlier response', async () => {
    const calls = pendingTransport()
    start()
    await vi.advanceTimersByTimeAsync(750)
    turn.firstChild!.textContent = 'Edited earlier text with the same session'
    await vi.advanceTimersByTimeAsync(0)
    expect(calls[0]!.signal.aborted).toBe(true)
    await vi.advanceTimersByTimeAsync(750)
    calls[0]!.response.resolve(result('Obsolete turn'))
    calls[1]!.response.resolve(result('Edited turn'))
    await vi.advanceTimersByTimeAsync(0)
    expect(overlay()?.textContent).toContain('Edited turn')
    turn.textContent = 'Finished A'
    await vi.advanceTimersByTimeAsync(750)
    expect(calls).toHaveLength(3)
    expect(overlay()).toBeNull()
  })

  it('retires cleared requests, sleeps after a current failure, and retries only after another change', async () => {
    const calls = pendingTransport()
    const control = start()
    await vi.advanceTimersByTimeAsync(750)
    control.clearCache()
    expect(calls[0]!.signal.aborted).toBe(true)
    calls[0]!.response.resolve(result('Cleared'))
    await vi.advanceTimersByTimeAsync(1500)
    expect(overlay()).toBeNull()
    expect(calls).toHaveLength(1)
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await vi.advanceTimersByTimeAsync(750)
    calls[1]!.response.reject(new Error('current offline'))
    await vi.advanceTimersByTimeAsync(3000)
    expect(calls).toHaveLength(2)
    expect(vi.getTimerCount()).toBe(0)
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await vi.advanceTimersByTimeAsync(750)
    expect(calls).toHaveLength(3)
    calls[2]!.response.resolve(result('Recovered'))
    await vi.advanceTimersByTimeAsync(0)
    expect(overlay()?.textContent).toContain('Recovered')
  })

  it('correlates automatic requests and rejects a mismatched request echo', async () => {
    const calls = pendingTransport()
    start()
    await vi.advanceTimersByTimeAsync(750)
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({ sessionId: 'A', automatic: true })
    expect(calls[0]!.requestId).toMatch(/^sg_[a-z0-9]+_[a-z0-9]+$/)

    calls[0]!.response.resolve(new Response(JSON.stringify({
      ok: true,
      suggestion: 'Wrong correlation',
      requestId: 'sg_other_request',
    }), { status: 200 }))
    await vi.advanceTimersByTimeAsync(0)
    expect(overlay()).toBeNull()

    input.dispatchEvent(new Event('input', { bubbles: true }))
    await vi.advanceTimersByTimeAsync(750)
    expect(calls).toHaveLength(2)
    expect(calls[1]!.requestId).not.toBe(calls[0]!.requestId)
    calls[1]!.response.resolve(new Response(JSON.stringify({
      ok: true,
      suggestion: 'Current correlation',
      requestId: calls[1]!.requestId,
    }), { status: 200 }))
    await vi.advanceTimersByTimeAsync(0)
    expect(overlay()?.textContent).toContain('Current correlation')
  })

  it('cancels work while the document is hidden and settles again when visible', async () => {
    let hidden = false
    const hiddenSpy = vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden)
    try {
      const calls = pendingTransport()
      start()
      await vi.advanceTimersByTimeAsync(749)
      hidden = true
      document.dispatchEvent(new Event('visibilitychange'))
      await vi.advanceTimersByTimeAsync(1000)
      expect(calls).toHaveLength(0)
      expect(vi.getTimerCount()).toBe(0)

      hidden = false
      document.dispatchEvent(new Event('visibilitychange'))
      await vi.advanceTimersByTimeAsync(750)
      expect(calls).toHaveLength(1)
      hidden = true
      document.dispatchEvent(new Event('visibilitychange'))
      expect(calls[0]!.signal.aborted).toBe(true)
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      hiddenSpy.mockRestore()
    }
  })

  it('consumes accepted Tab and Escape events through immediate propagation', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(result('Verify immediate propagation'))
    start()
    await vi.advanceTimersByTimeAsync(750)
    input.focus()

    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    const stopTab = vi.spyOn(tab, 'stopImmediatePropagation')
    input.dispatchEvent(tab)
    expect(tab.defaultPrevented).toBe(true)
    expect(stopTab).toHaveBeenCalledOnce()
    expect(input.value).toBe('Verify immediate propagation')

    input.value = ''
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await vi.advanceTimersByTimeAsync(750)
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    const stopEscape = vi.spyOn(escape, 'stopImmediatePropagation')
    input.dispatchEvent(escape)
    expect(escape.defaultPrevented).toBe(true)
    expect(stopEscape).toHaveBeenCalledOnce()
    expect(overlay()).toBeNull()
  })

  it('cancels for streaming, restarts after native state changes, and leaves no work after disable/re-enable/destroy', async () => {
    const calls = pendingTransport()
    const control = start()
    await vi.advanceTimersByTimeAsync(750)
    streaming = true
    turn.setAttribute('data-state', 'running')
    await vi.advanceTimersByTimeAsync(0)
    expect(calls[0]!.signal.aborted).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
    streaming = false
    turn.setAttribute('data-state', 'ok')
    await vi.advanceTimersByTimeAsync(750)
    expect(calls).toHaveLength(2)
    control.configure({ enabled: false })
    expect(calls[1]!.signal.aborted).toBe(true)
    control.configure({ enabled: true })
    await vi.advanceTimersByTimeAsync(750)
    expect(calls).toHaveLength(3)
    calls[1]!.response.reject(new Error('old disabled failure'))
    await vi.advanceTimersByTimeAsync(0)
    expect(calls[2]!.signal.aborted).toBe(false)
    control.destroy()
    expect(calls[2]!.signal.aborted).toBe(true)
    for (const call of [calls[0]!, calls[2]!]) call.response.resolve(result('Retired'))
    turn.textContent = 'More output'
    await vi.advanceTimersByTimeAsync(3000)
    expect(calls).toHaveLength(3)
    expect(overlay()).toBeNull()
    expect(vi.getTimerCount()).toBe(0)
  })
})
