// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NativeAdaptation, type NativeDraftContext } from '../src/theme/client/runtime/native-adaptation.ts'
import { normalizePrismSettings } from '../src/theme/shared/schema.ts'
import perf from '../src/theme/client/runtime/adaptation-upstream/host-perf-accelerator.cjs'

let runtime: NativeAdaptation | undefined
afterEach(() => { runtime?.destroy(); runtime = undefined; vi.useRealTimers(); vi.restoreAllMocks(); document.body.innerHTML = '' })
function setup(patch = {}) {
  document.body.innerHTML = '<main data-conversation-content><div data-conversation-turns><div data-conversation-turn>synthetic history</div></div></main><div data-composer-card><div data-composer-left></div><div data-composer-input data-lexical-editor="true" contenteditable="true"></div></div><button id="elsewhere">Other</button>'
  Object.defineProperty(document, 'hidden', { configurable: true, value: false })
  const draft = { draft: '', phase: 'plain', attachmentIds: [], occurrences: [] }
  const setDraft = vi.fn((text: string) => { state.input = { ...state.input, draft: text }; document.querySelector('[data-composer-input]')!.textContent = text })
  const state: NativeDraftContext = { sessionId: 'native-one', running: false, input: draft,
    inputActions: { setDraft, submit: vi.fn() }, pressure: { projectedTokens: 90, sampledContext: { contextWindow: 100 } } }
  const settings = normalizePrismSettings(patch)
  runtime = new NativeAdaptation({ doc: document, win: window, read: () => state, restart: vi.fn(), settings, locale: 'en' })
  return { state, settings, setDraft, editor: document.querySelector<HTMLElement>('[data-composer-input]')!, other: document.querySelector<HTMLButtonElement>('#elsewhere')! }
}

describe('original upstream controllers on native input ownership', () => {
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
})
