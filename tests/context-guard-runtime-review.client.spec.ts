// @vitest-environment jsdom
// SPDX-License-Identifier: GPL-3.0-only
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { create } from '../src/theme/client/deferred/adaptation-context.ts'
import type { NativeDraftContext, NativeFeatureController } from '../src/theme/client/runtime/native-adaptation.ts'
import { normalizePrismSettings } from '../src/theme/shared/schema.ts'
import guard from '../src/theme/client/runtime/adaptation-upstream/context-guard-client.cjs'

const fixtureOverride = process.env.PRISM_UPSTREAM_SEGMENT_FIXTURE ?? process.env.PRISM_UPSTREAM_CHANNEL_FIXTURE
const fixture = resolve(fixtureOverride ?? '.artifacts/upstream-prism-audit')
const fixtureRequired = fixtureOverride !== undefined || process.env.PRISM_REQUIRE_UPSTREAM_CHANNEL_FIXTURE === '1'
it.skipIf(!fixtureRequired && !existsSync(resolve(fixture, '.git')))('covers every pinned Context Guard blob and hashes contiguous source ranges', () => {
  const pin = '6a8919dd41ee5db907692d79cbf7094f18787456'
  const git = (...args: string[]) => execFileSync('git', ['-C', fixture, ...args])
  const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex')
  const files = git('ls-tree', '-r', '--name-only', pin, '--', 'vendor/context-guard').toString().trim().split('\n')
  const review = JSON.parse(readFileSync('docs/upstream-evidence/context-guard-runtime-review.json', 'utf8'))
  expect(review).toMatchObject({ upstreamCommit: pin, completeParity: false })
  expect(review.sourceFiles.map((source: { file: string }) => source.file).sort()).toEqual(files)
  for (const source of review.sourceFiles) {
    const bytes = git('cat-file', 'blob', `${pin}:${source.file}`)
    const lines = bytes.toString('utf8').split('\n')
    if (lines.at(-1) === '') lines.pop()
    expect(source).toMatchObject({ bytes: bytes.length, sha256: hash(bytes), lines: lines.length })
    let start = 1
    for (const segment of source.segments) {
      expect(segment.startLine).toBe(start)
      expect(segment.endLine).toBeGreaterThanOrEqual(start)
      expect(segment.sha256).toBe(hash(lines.slice(start - 1, segment.endLine).join('\n')))
      expect(segment.mapping.trim()).not.toBe('')
      expect(segment.limitation.trim()).not.toBe('')
      expect(segment.nativeFiles.length).toBeGreaterThan(0)
      for (const file of segment.nativeFiles) expect(statSync(file).isFile()).toBe(true)
      start = segment.endLine + 1
    }
    expect(start).toBe(lines.length + 1)
  }
})

const cid = 'Session-A'
const banner = () => document.querySelector<HTMLElement>('.ag-pcg-cd')
const button = (action = 'compact-now') => document.querySelector<HTMLButtonElement>(`[data-ag-pcg-act="${action}"]`)!
const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms)
const enter = (target: HTMLElement, options: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...options })
  target.dispatchEvent(event)
  return event
}
function pane(id: string, phase = 'active') {
  return `<main data-conversation-content data-conversation-session="${id}" data-content-phase="${phase}">
    <div data-conversation-scroll><div data-user-message><div data-message-bubble>goal ${id}</div></div></div>
    <div data-composer-seat><div data-composer-card><div data-composer-input data-phase="plain" contenteditable="true"><p><br></p></div></div></div>
  </main>`
}
let controller: NativeFeatureController | undefined
beforeEach(() => {
  vi.useFakeTimers()
  Object.defineProperty(document, 'hidden', { configurable: true, value: false })
  document.body.innerHTML = pane('cached', 'cached') + `<aside>${pane(cid)}</aside>` + pane(cid)
})
afterEach(() => {
  controller?.destroy()
  controller = undefined
  document.body.replaceChildren()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function start() {
  const view = document.body.lastElementChild as HTMLElement
  const editor = view.querySelector<HTMLElement>('[data-composer-input]')!
  const port = view.querySelector<HTMLElement>('[data-conversation-scroll]')!
  const submit = vi.fn(), restart = vi.fn(), hasCommand = vi.fn((name: string) => name === 'compact')
  const edit = (text: string) => { state.input.draft = text; editor.textContent = text }
  const setDraft = vi.fn(edit)
  const state: NativeDraftContext = { sessionId: cid, running: false, inputActions: { setDraft, submit },
    input: { draft: '', attachmentIds: [], occurrences: [], phase: 'plain' }, pressure: { projectedTokens: 81, contextWindow: 100 } }
  const config = { doc: document, win: window, read: () => state, restart, enabled: true, hasCommand,
    settings: normalizePrismSettings({ contextGuard: 'on' }), locale: 'en' as const }
  controller = create(config)
  const refresh = async () => { controller!.refresh!(true); await tick() }
  return { view, editor, port, state, setDraft, submit, edit, restart, config, hasCommand, refresh }
}

describe('native verified pressure and interruptible countdown', () => {
  it('keeps cancel, snooze and compact bound to their original pane even across a same-session remount', async () => {
    const { view, refresh, setDraft, submit } = start()
    await tick(7100)
    const old = [button(), button('cancel-countdown'), button('snooze-countdown')]
    view.replaceWith(view.cloneNode(true))
    await refresh()
    expect(banner()?.textContent).toContain('8s')
    for (const item of old) item.click()
    await tick(1100)
    expect(setDraft).not.toHaveBeenCalled()
    expect(submit).not.toHaveBeenCalled()
    expect(banner()?.textContent).toContain('7s')
  })

  it.each(['session', 'pane', 'editor', 'actions', 'inactive', 'ambiguous', 'approval', 'takeover', 'streaming', 'dirty DOM', 'pressure', 'unregistered'])('rechecks %s before Compact now without waiting for refresh', async reason => {
    const { view, editor, state, setDraft, submit, hasCommand } = start()
    await tick()
    const now = button()
    if (reason === 'session') state.sessionId = 'session-a'
    if (reason === 'pane') view.replaceWith(view.cloneNode(true))
    if (reason === 'editor') editor.replaceWith(editor.cloneNode(true))
    if (reason === 'actions') state.inputActions = { setDraft, submit }
    if (reason === 'inactive') view.dataset.contentPhase = 'cached'
    if (reason === 'ambiguous') view.after(view.cloneNode(true))
    if (reason === 'approval') view.insertAdjacentHTML('beforeend', '<div data-approval-panel></div>')
    if (reason === 'takeover') document.body.insertAdjacentHTML('beforeend', '<div data-testid="interaction-takeover-card"></div>')
    if (reason === 'streaming') view.insertAdjacentHTML('beforeend', '<button data-composer-stop></button>')
    if (reason === 'dirty DOM') editor.textContent = 'not published yet'
    if (reason === 'pressure') state.pressure = { projectedTokens: 799, contextWindow: 1000 }
    if (reason === 'unregistered') hasCommand.mockReturnValue(false)
    now.click()
    await tick(50)
    expect(banner()).toBeNull()
    expect(setDraft).not.toHaveBeenCalled()
    expect(submit).not.toHaveBeenCalled()
  })

  it('requires actual capacity, honors exact threshold at expiry, and gives a changed threshold a fresh countdown', async () => {
    const { config, state, refresh, setDraft, submit } = start()
    const getMetrics = vi.fn()
    vi.stubGlobal('__agPrismMetricsBridge', { getMetrics })
    state.pressure = { projectedTokens: 100000, sampledContext: { provider: 'actual', model: 'unknown' } }
    await refresh()
    expect(banner()).toBeNull()
    expect(getMetrics).not.toHaveBeenCalled()
    state.pressure = { pressureTokens: 80, sampledContext: { provider: 'actual', model: 'registered', contextWindow: 100 } }
    await refresh()
    await tick(7900)
    state.pressure = { projectedTokens: 799, contextWindow: 1000 }
    await tick(150)
    expect(setDraft).not.toHaveBeenCalled()
    await refresh()
    expect(banner()).toBeNull()
    state.pressure = { projectedTokens: 90, contextWindow: 100 }
    await refresh()
    await tick(7000)
    controller!.configure({ ...config, settings: { ...config.settings, compactThreshold: '90' } })
    await tick(1100)
    expect(submit).not.toHaveBeenCalled()
    expect(banner()?.textContent).toContain('7s')
    controller!.configure({ ...config, settings: { ...config.settings, compactThreshold: 'off' } })
    await tick(8000)
    expect(banner()).toBeNull()
    expect(setDraft).not.toHaveBeenCalled()
  })

  it('rejects missing, estimated, mismatched, unverified and rejected async samples', async () => {
    const sample = vi.fn(), stage = vi.fn()
    const instance = guard.createContextGuardController({ doc: document, win: window, autoPoll: false,
      getSessionId: () => cid, getContextSnapshot: sample, canCompact: () => true, stageCompact: stage })
    try {
      for (const patch of [{ cascadeId: '' }, { cascadeId: 'session-a' }, { verifiedCid: false }, { source: 'local-estimate' },
        { connection: 'local-estimate' }, { usedFraction: Infinity }, { usedFraction: -1 }]) {
        sample.mockResolvedValueOnce({ cascadeId: cid, usedFraction: 0.9, ...patch })
        await instance.evaluateNow()
        expect(instance.getDebugState().lastSnapshot).toBeNull()
      }
      sample.mockResolvedValueOnce({ usedFraction: 0.99 })
      await instance.evaluateNow()
      expect(banner()).toBeNull()
      sample.mockResolvedValueOnce({ cascadeId: cid, usedFraction: 0.94 })
      await instance.evaluateNow()
      expect(banner()).not.toBeNull()
      sample.mockRejectedValueOnce(new Error('stale sample'))
      await instance.evaluateNow()
      await tick(9000)
      expect(banner()).toBeNull()
      expect(stage).not.toHaveBeenCalled()
    } finally { instance.destroy() }
  })
})

describe('native command ownership', () => {
  it.each(['new draft', 'beforeinput', 'no echo', 'editor', 'actions', 'approval', 'attachment', 'reference', 'inbox', 'running', 'capacity', 'command', 'navigation', 'disable', 'blur', 'destroy'])('aborts a staged command on %s without overwriting the draft', async reason => {
    const { state, submit, setDraft, editor, port, config, edit, hasCommand, refresh } = start()
    await tick()
    const now = button()
    now.click()
    expect(setDraft).toHaveBeenCalledExactlyOnceWith('/compact')
    expect(submit).not.toHaveBeenCalled()
    expect(Object.hasOwn(port, 'scrollTop')).toBe(true)
    if (reason === 'new draft') edit('new input')
    if (reason === 'beforeinput') editor.dispatchEvent(new Event('beforeinput', { bubbles: true }))
    if (reason === 'no echo') state.input.draft = ''
    if (reason === 'editor') editor.replaceWith(editor.cloneNode(true))
    if (reason === 'actions') state.inputActions = { setDraft, submit: vi.fn() }
    if (reason === 'approval') document.body.insertAdjacentHTML('beforeend', '<div data-permission-request></div>')
    if (reason === 'attachment') state.input.attachmentIds = ['image']
    if (reason === 'reference') state.input.occurrences = [{}]
    if (reason === 'inbox') state.awaitingInput = true
    if (reason === 'running') state.running = true
    if (reason === 'capacity') state.pressure = undefined
    if (reason === 'command') hasCommand.mockReturnValue(false)
    if (reason === 'navigation') {
      window.history.pushState(null, '', '#other')
      window.history.replaceState(null, '', '#original')
    }
    if (reason === 'disable') controller!.configure({ ...config, enabled: false })
    if (reason === 'blur') window.dispatchEvent(new Event('blur'))
    if (reason === 'destroy') controller!.destroy()
    now.click()
    await tick(50)
    expect(submit).not.toHaveBeenCalled()
    expect(state.inputActions.submit).not.toHaveBeenCalled()
    expect(setDraft).toHaveBeenCalledOnce()
    expect(Object.hasOwn(port, 'scrollTop')).toBe(false)
    if (reason === 'new draft') {
      expect(editor.textContent).toBe('new input')
      edit('')
      await refresh()
      expect(banner()).not.toBeNull()
    }
  })

  it('localizes a live countdown, lets the reader settle and pins only the owned scrollport until native return to bottom', async () => {
    const { config, refresh, setDraft, submit, view, port } = start()
    const cached = document.querySelector<HTMLElement>('[data-conversation-scroll]')!
    await tick(1000)
    const now = button()
    controller!.configure({ ...config, locale: 'zh-TW' })
    expect(button()).toBe(now)
    expect(now.textContent).toBe('立即壓縮')
    expect(banner()?.getAttribute('aria-live')).toBe('polite')
    const mutations = new MutationObserver(() => {})
    mutations.observe(banner()!, { subtree: true, childList: true, attributes: true })
    controller!.refresh!(true)
    await Promise.resolve()
    expect(mutations.takeRecords()).toHaveLength(0)
    mutations.disconnect()
    await tick(6800)
    port.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: -50 }))
    await tick(400)
    expect(setDraft).not.toHaveBeenCalled()
    await tick(500)
    expect(submit).toHaveBeenCalledOnce()
    expect(setDraft).toHaveBeenCalledExactlyOnceWith('/compact')
    expect(Object.hasOwn(cached, 'scrollTop')).toBe(false)
    port.scrollTop = 300
    expect(port.scrollTop).toBe(0)
    view.insertAdjacentHTML('beforeend', '<button data-scroll-to-bottom></button>')
    view.querySelector('[data-scroll-to-bottom]')!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    port.scrollTop = 300
    expect(port.scrollTop).toBe(300)
    await refresh()
    expect(banner()).toBeNull()
  })

  it('stops on composition before publication and restarts with a full countdown after IME and blur', async () => {
    const { editor, refresh, setDraft } = start()
    await tick(7000)
    editor.dispatchEvent(new Event('compositionstart', { bubbles: true }))
    expect(banner()).toBeNull()
    await tick(3000)
    expect(banner()).toBeNull()
    editor.dispatchEvent(new Event('compositionend', { bubbles: true }))
    await refresh()
    await tick(7000)
    window.dispatchEvent(new Event('blur'))
    window.dispatchEvent(new Event('focus'))
    await tick(1100)
    expect(banner()?.textContent).toContain('7s')
    editor.dispatchEvent(new Event('beforeinput', { bubbles: true }))
    expect(banner()).toBeNull()
    expect(setDraft).not.toHaveBeenCalled()
  })
})

describe('deliberate clean restart', () => {
  it('hands one editable brief to the workspace, scoped to visible message text with code and credentials removed', async () => {
    const writes = vi.spyOn(Storage.prototype, 'setItem')
    const { view, edit, editor, state, restart, setDraft, submit, refresh } = start()
    state.pressure = undefined
    view.querySelector('[data-conversation-scroll]')!.insertAdjacentHTML('beforeend', `
      <div data-user-message><div data-message-bubble>later password="do not carry"</div></div>
      <div data-chat-group-part="response"><div data-assistant-markdown>progress
        <span hidden>secret note</span><pre>private code</pre><button>copy</button>
        <span data-reasoning-content>private thoughts</span>-----BEGIN PRIVATE KEY-----material-----END PRIVATE KEY-----
      </div></div><aside><div data-assistant-markdown>other pane</div></aside>`)
    edit('/clear finish token=private')
    await refresh()
    expect(enter(editor).defaultPrevented).toBe(true)
    expect(restart).toHaveBeenCalledOnce()
    const brief = restart.mock.calls[0]![0]
    for (const item of ['[Clean Restart]', 'goal Session-A', 'later', 'progress', 'Next: finish', '[REDACTED_KEY]']) expect(brief).toContain(item)
    expect(brief).not.toMatch(/cached|do not carry|private|secret note|copy|material|other pane/)
    expect(brief.length).toBeLessThanOrEqual(1200)
    expect(setDraft).toHaveBeenCalledExactlyOnceWith('')
    state.sessionId = 'unrelated'
    view.dataset.conversationSession = state.sessionId
    await refresh()
    await tick(10000)
    expect(setDraft).toHaveBeenCalledOnce()
    expect(submit).not.toHaveBeenCalled()
    expect(writes).not.toHaveBeenCalled()
  })

  it('leaves a synchronously switched session untouched and treats a blank request as blank', () => {
    const { editor, edit, state, restart, setDraft, submit } = start()
    edit('/clear fresh')
    restart.mockImplementation(() => { state.sessionId = 'new'; edit('new unsent draft') })
    enter(editor)
    expect(restart).toHaveBeenCalledExactlyOnceWith('')
    expect(setDraft).not.toHaveBeenCalled()
    expect(submit).not.toHaveBeenCalled()
    expect(state.input.draft).toBe('new unsent draft')
  })

  it.each(['inbox', 'approval', 'reference', 'attachment', 'running', 'stale input', 'side pane', 'IME', 'modifier'])('leaves drafts and navigation intact for %s', reason => {
    const { editor, edit, state, restart, setDraft, submit } = start()
    edit('/clear keep')
    if (reason === 'inbox') state.awaitingInput = true
    if (reason === 'approval') document.body.insertAdjacentHTML('beforeend', '<div data-approval-panel></div>')
    if (reason === 'reference') state.input.occurrences = [{}]
    if (reason === 'attachment') state.input.attachmentIds = [{}]
    if (reason === 'running') state.running = true
    if (reason === 'stale input') state.input.draft = '/clear blank'
    const target = reason === 'side pane' ? document.querySelector<HTMLElement>('aside [data-composer-input]')! : editor
    target.textContent = '/clear keep'
    const event = enter(target, { isComposing: reason === 'IME', ctrlKey: reason === 'modifier' })
    expect(event.defaultPrevented).toBe(!['side pane', 'IME', 'modifier'].includes(reason))
    expect(restart).not.toHaveBeenCalled()
    expect(setDraft).not.toHaveBeenCalled()
    expect(submit).not.toHaveBeenCalled()
  })
})
