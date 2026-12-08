// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NativeAdaptation, type NativeDraftContext } from '../src/theme/client/runtime/native-adaptation.ts'
import { normalizePrismSettings } from '../src/theme/shared/schema.ts'
import perf from '../src/theme/client/runtime/adaptation-upstream/host-perf-accelerator.cjs'
import guard from '../src/theme/client/runtime/adaptation-upstream/context-guard-client.cjs'
import media from '../src/theme/client/runtime/adaptation-upstream/host-media-reclaim.cjs'
import { create as focus } from '../src/theme/client/deferred/adaptation-focus.ts'
import { create as performance } from '../src/theme/client/deferred/adaptation-performance.ts'
import { create as context } from '../src/theme/client/deferred/adaptation-context.ts'

let runtime: NativeAdaptation | undefined
afterEach(() => { runtime?.destroy(); runtime = undefined; vi.useRealTimers(); vi.restoreAllMocks(); document.body.innerHTML = '' })
function setup(patch = {}) {
  document.body.innerHTML = '<main data-conversation-content><div data-conversation-turns><div data-conversation-turn>synthetic history</div></div></main><div data-composer-card><div data-composer-left></div><div data-composer-input data-lexical-editor="true" contenteditable="true"></div></div><button id="elsewhere">Other</button>'
  Object.defineProperty(document, 'hidden', { configurable: true, value: false })
  const draft = { draft: '', phase: 'plain', attachmentIds: [], occurrences: [] }
  const setDraft = vi.fn((text: string) => { state.input = { ...state.input, draft: text }; document.querySelector('[data-composer-input]')!.textContent = text })
  const state: NativeDraftContext = { sessionId: 'native-one', running: false, input: draft,
    inputActions: { setDraft, submit: vi.fn() }, pressure: { projectedTokens: 90, contextWindow: 100 } }
  const settings = normalizePrismSettings(patch)
  runtime = new NativeAdaptation({ doc: document, win: window, read: () => state, restart: vi.fn(), settings, locale: 'en', factories: { focus, performance, context } })
  return { state, settings, setDraft, editor: document.querySelector<HTMLElement>('[data-composer-input]')!, other: document.querySelector<HTMLButtonElement>('#elsewhere')! }
}

describe('original upstream controllers on native input ownership', () => {
  it('resets a countdown when leaving and returning to the same chat before the delayed native refresh', async () => {
    vi.useFakeTimers()
    const originalPush = window.history.pushState
    const { state } = setup({ contextGuard: 'on' })
    await vi.advanceTimersByTimeAsync(7000)
    state.sessionId = 'native-two'
    window.history.pushState(null, '', '#native-two')
    expect(document.querySelector('.ag-pcg-cd')).toBeNull()
    state.sessionId = 'native-one'
    window.history.replaceState(null, '', '#native-one')
    await vi.advanceTimersByTimeAsync(1500)
    expect(state.inputActions.submit).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(7000)
    expect(state.inputActions.submit).toHaveBeenCalledOnce()
    runtime!.destroy()
    expect(window.history.pushState).toBe(originalPush)
    expect(window[Symbol.for('agPrism.historyHook') as never]).toBeUndefined()
  })

  it('discards a pending snapshot after navigation, even when it returns for the same session', async () => {
    setup()
    const samples: ReturnType<typeof Promise.withResolvers>[] = []
    const controller = guard.createContextGuardController({ doc: document, win: window, autoPoll: false,
      authoritativeSnapshot: true, getSessionId: () => 'native-one',
      getContextSnapshot: () => { const pending = Promise.withResolvers(); samples.push(pending); return pending.promise },
    })
    try {
      const first = controller.evaluateNow()
      window.history.pushState(null, '', '#different-route')
      expect(samples).toHaveLength(2)
      samples[0]!.resolve({ cascadeId: 'native-one', usedFraction: 0.95 })
      await first
      expect(controller.getDebugState().countdownActive).toBe(false)
      samples[1]!.resolve(null)
      await Promise.resolve(); await Promise.resolve()
      expect(controller.getDebugState().lastSnapshot).toBeNull()
    } finally { controller.destroy() }
  })

  it('hints large static image decoding without changing image sources, restores ownership on disable', () => {
    const { settings } = setup()
    const image = document.createElement('img')
    image.src = 'http://127.0.0.1/synthetic.png'
    image.setAttribute('decoding', 'sync')
    Object.defineProperties(image, { complete: { value: true }, naturalWidth: { value: 900 }, naturalHeight: { value: 700 } })
    document.querySelector('[data-conversation-content]')!.append(image)
    const controller = media.mountHostMediaReclaim({ doc: document, root: window, config: { ...settings, hostPerf: 'on' } })
    expect(image.getAttribute('decoding')).toBe('async')
    expect(image.src).toBe('http://127.0.0.1/synthetic.png')
    image.setAttribute('srcset', 'http://127.0.0.1/responsive.png 2x')
    controller.scanNow()
    expect(image.getAttribute('decoding')).toBe('sync')
    image.removeAttribute('srcset'); controller.scanNow()
    expect(image.getAttribute('decoding')).toBe('async')
    controller.destroy()
    expect(image.getAttribute('decoding')).toBe('sync')
    expect(image.src).toBe('http://127.0.0.1/synthetic.png')
    expect(controller.getStatus()).toMatchObject({ observedCount: 0, hintedCount: 0 })
  })
  it('strict focus blocks unsolicited focus, permits pointer/Tab/IME intent and restores the exact prototype', () => {
    const original = HTMLElement.prototype.focus
    const { editor, other } = setup({ strictInputFocus: 'on' })
    other.focus(); editor.focus(); expect(document.activeElement).toBe(other)
    editor.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true })); editor.focus(); expect(document.activeElement).toBe(editor)
    editor.dispatchEvent(new Event('compositionstart', { bubbles: true })); editor.focus(); expect(document.activeElement).toBe(editor)
    other.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true })); other.focus()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
    // Tab's browser default bypasses .focus(); dispatch the corresponding focusin.
    editor.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    runtime!.destroy(); expect(HTMLElement.prototype.focus).toBe(original)
    editor.focus(); expect(document.activeElement).toBe(editor)
  })

  it('uses the original eight-second countdown and native submit, and never writes a prompt before the deadline', async () => {
    vi.useFakeTimers()
    const { state, setDraft } = setup({ contextGuard: 'on' })
    await vi.advanceTimersByTimeAsync(100)
    expect(document.querySelector('.ag-pcg-cd')).not.toBeNull()
    expect(setDraft).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(8100)
    expect(setDraft).toHaveBeenCalledExactlyOnceWith('/compact')
    expect(state.inputActions.submit).toHaveBeenCalledTimes(1)
    runtime!.refresh(); await vi.advanceTimersByTimeAsync(130000)
    expect(state.inputActions.submit).toHaveBeenCalledTimes(1)
  })

  it.each(['unknown', 'draft', 'reference', 'attachment', 'running', 'approval', 'native-inbox', 'changed-session'] as const)('cancels compact safely for %s', async condition => {
    vi.useFakeTimers()
    const { state } = setup({ contextGuard: 'on' })
    await vi.advanceTimersByTimeAsync(100)
    if (condition === 'unknown') state.pressure = undefined
    if (condition === 'draft') state.input = { ...state.input, draft: 'unsent text' }
    if (condition === 'reference') state.input = { ...state.input, occurrences: [{}] }
    if (condition === 'attachment') state.input = { ...state.input, attachmentIds: ['image'] }
    if (condition === 'running') state.running = true
    if (condition === 'approval') document.body.insertAdjacentHTML('beforeend', '<div data-permission-request></div>')
    if (condition === 'native-inbox') state.awaitingInput = true
    if (condition === 'changed-session') { state.sessionId = 'native-two'; state.pressure = undefined }
    runtime!.refresh(); await vi.advanceTimersByTimeAsync(10000)
    expect(state.inputActions.submit).not.toHaveBeenCalled()
    expect(state.inputActions.setDraft).not.toHaveBeenCalled()
    expect(document.querySelector('.ag-pcg-cd')).toBeNull()
  })

  it('cancel and snooze actions prevent automatic submission', async () => {
    vi.useFakeTimers(); const { state } = setup({ contextGuard: 'on' })
    await vi.advanceTimersByTimeAsync(100)
    document.querySelector<HTMLButtonElement>('[data-ag-pcg-act="snooze-countdown"]')!.click()
    await vi.advanceTimersByTimeAsync(10000)
    expect(state.inputActions.submit).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(112000)
    runtime!.refresh(); await vi.advanceTimersByTimeAsync(100)
    document.querySelector<HTMLButtonElement>('[data-ag-pcg-act="cancel-countdown"]')!.click()
    await vi.advanceTimersByTimeAsync(130000)
    expect(state.inputActions.submit).not.toHaveBeenCalled()
  })

  it('pauses offscreen ambient animations but exempts the real active session indicator and removes all marks on disable', () => {
    const { settings } = setup()
    document.body.insertAdjacentHTML('beforeend', '<span class="animate-pulse" id="idle"></span><span data-prism-session-ring data-prism-session-running id="running"></span>')
    const observer = perf.mountHostPerfAccelerator({ doc: document, root: window, config: { ...settings, hostPerf: 'on' } })
    observer.scanNow()
    const idle = document.querySelector('#idle'), running = document.querySelector('#running')
    observer._onIntersect([{ target: idle, isIntersecting: false }, { target: running, isIntersecting: false }])
    expect(idle!.getAttribute('data-ag-hp-offscreen')).toBe('1')
    expect(running!.hasAttribute('data-ag-hp-offscreen')).toBe(false)
    observer.destroy()
    expect(document.querySelector('[data-ag-hp-offscreen]')).toBeNull()
    expect(document.getElementById('ag-prism-host-perf-css')).toBeNull()
  })

  it('tracks safe collapsed controls without containing message or code layout', () => {
    const { settings } = setup()
    document.body.insertAdjacentHTML('beforeend', '<button id="fold" aria-expanded="false">Details</button><pre id="code" aria-expanded="false">full code</pre><section id="history" aria-expanded="false"><div data-chat-flow-kind="assistant">message</div></section>')
    const controller = perf.mountHostPerfAccelerator({ doc: document, root: window, config: { ...settings, hostPerf: 'on' } })
    const nodes = ['fold', 'code', 'history'].map(id => document.getElementById(id)!)
    controller._onIntersect(nodes.map(target => ({ target, isIntersecting: false })))
    expect(nodes[0]!.getAttribute('data-ag-hp-offscreen')).toBe('1')
    expect(nodes.slice(1).some(node => node.hasAttribute('data-ag-hp-offscreen'))).toBe(false)
    controller.destroy()
    expect(nodes[0]!.hasAttribute('data-ag-hp-offscreen')).toBe(false)
  })
})
