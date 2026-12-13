// @vitest-environment jsdom
// SPDX-License-Identifier: GPL-3.0-only
import React from 'react'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { create } from '../src/theme/client/deferred/adaptation-prompt.ts'
import type { NativeFeatureConfig, NativeFeatureController } from '../src/theme/client/runtime/native-adaptation.ts'
import { EnhancerSettings } from '../src/theme/client/ui/EnhancerSettings.tsx'
import { normalizePrismSettings } from '../src/theme/shared/schema.ts'
import i18n from '../src/theme/client/runtime/adaptation-upstream/prompt-enhancer-i18n.cjs'

const override = process.env.PRISM_UPSTREAM_SEGMENT_FIXTURE ?? process.env.PRISM_UPSTREAM_CHANNEL_FIXTURE
const fixture = resolve(override ?? '.artifacts/upstream-prism-audit')
const required = override !== undefined || process.env.PRISM_REQUIRE_UPSTREAM_CHANNEL_FIXTURE === '1'
it.skipIf(!required && !existsSync(resolve(fixture, '.git')))('accounts for every line and exact Git blob of the three pinned enhancer scripts', () => {
  const pin = '6a8919dd41ee5db907692d79cbf7094f18787456'
  const name = 'prompt-enhancer-runtime-review'
  const review = JSON.parse(readFileSync(`docs/upstream-evidence/${name}.json`, 'utf8'))
  const { reviewSources, importReviewSegments } = createRequire(resolve('package.json'))('./scripts/audit-upstream-segments.mjs')
  const sources = reviewSources(review, name)
  expect(review).toMatchObject({ schemaVersion: 1, kind: 'source-review', upstreamCommit: pin, completeParity: false })
  expect(sources.map((s: { file: string }) => s.file).sort()).toEqual(['client', 'i18n', 'panel'].map(part => `vendor/prompt-enhancer/prompt-enhancer-${part}.js`))
  for (const [index, source] of sources.entries()) {
    const bytes = execFileSync('git', ['-C', fixture, 'cat-file', 'blob', `${pin}:${source.file}`])
    const lines = bytes.toString('utf8').split('\n')
    if (lines.at(-1) === '') lines.pop()
    const imported = importReviewSegments(bytes, { ...source, evidence: name })
    expect(source).toMatchObject({ bytes: bytes.length, lines: lines.length, sha256: createHash('sha256').update(bytes).digest('hex') })
    let next = 1
    for (const [part, segment] of source.segments.entries()) {
      expect(segment.startLine).toBe(next)
      expect(segment.endLine).toBeGreaterThanOrEqual(next)
      expect(segment.sha256).toBe(createHash('sha256').update(lines.slice(next - 1, segment.endLine).join('\n')).digest('hex'))
      expect(imported[part]).toMatchObject({ pointer: `/sourceFiles/${index}/segments/${part}`, state: 'reviewed', sourceStatus: segment.status })
      expect(segment.nativeFiles.length).toBeGreaterThan(0)
      for (const file of segment.nativeFiles) expect(statSync(file).isFile()).toBe(true)
      next = segment.endLine + 1
    }
    expect(next).toBe(lines.length + 1)
  }
})

const id = (name: string) => `[data-testid="prism-prompt-enhancer-${name}"]`
const el = (name: string) => document.querySelector<HTMLButtonElement>(id(name))!
const click = (name: string) => el(name).click()
const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms)
const raw = '  Fix src/a.ts\nKeep this part.  '
const improved = 'Fix src/a.ts and test the change.'
const answer = { ok: true, enhanced: '\ufeff```text\r\n' + improved + '\r\n```' }
const settings = { ok: true, profiles: [], revision: 'abc', bindingRevision: 'endpoint-1', config: { profileId: 'p1', model: 'm1', includeRecentContext: false, recentContextCount: 1 } }
const response = (data: unknown) => new Response(JSON.stringify(data))
const pane = (phase = 'active') => `<main data-conversation-content data-conversation-session="A" data-content-phase="${phase}">
  <div data-conversation-scroll></div><form data-composer-card><div data-composer-input contenteditable="true" data-phase="plain"></div>
  <div data-ag-cs-composer-footer><button type="submit">Send</button></div></form></main>`
let controller: NativeFeatureController | undefined
const writeText = vi.fn(async (_text: string) => {})
beforeEach(() => {
  vi.useFakeTimers()
  Object.defineProperty(document, 'hidden', { configurable: true, value: false })
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
  document.body.innerHTML = `<textarea>unrelated</textarea>${pane('cached')}<aside>${pane()}</aside>${pane()}`
})
afterEach(() => {
  controller?.destroy()
  controller = undefined
  cleanup()
  document.body.replaceChildren()
  Reflect.deleteProperty(navigator, 'clipboard')
  Reflect.deleteProperty(document, 'hidden')
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  writeText.mockClear()
})
function start() {
  const view = document.body.lastElementChild as HTMLElement
  const editor = view.querySelector<HTMLElement>('[data-composer-input]')!
  const input = { draft: raw, phase: 'plain', attachmentIds: [] as string[], occurrences: [] as unknown[], draftRev: 7 }
  editor.textContent = raw
  const change = (text: string) => { input.draft = text; input.draftRev++; editor.textContent = text }
  const submit = vi.fn(), setDraft = vi.fn(change), restart = vi.fn(), allowReturnFocus = vi.fn()
  view.addEventListener('submit', submit)
  const state = { sessionId: 'A', running: false, awaitingInput: false, input, inputActions: { setDraft, submit } }
  const config: NativeFeatureConfig = { doc: document, win: window, read: () => state, restart, allowReturnFocus,
    settings: normalizePrismSettings({ promptEnhancer: 'on' }), locale: 'en', enabled: true }
  const transport = vi.fn(async (_path: string, init: RequestInit) => response(JSON.parse(String(init.body)).action === 'get-config' ? settings : answer))
  vi.stubGlobal('fetch', transport)
  controller = create(config)
  const calls = () => transport.mock.calls.map(([path, init]) => {
    expect(path).toBe('/prism-api/enhancer/rpc')
    return JSON.parse(String(init.body))
  })
  const held = (action: 'get-config' | 'enhance') => {
    const pending = Promise.withResolvers<Response>()
    if (action === 'enhance') transport.mockResolvedValueOnce(response(settings))
    transport.mockReturnValueOnce(pending.promise)
    return (value: unknown) => pending.resolve(response(value))
  }
  return { view, editor, input, state, config, setDraft, submit, restart, allowReturnFocus, change, calls, transport, held }
}

describe('enhancer gestures and native draft ownership', () => {
  it('opens a local preview without RPC, requests on demand, edits, copies and restores only on explicit actions', async () => {
    const f = start()
    expect(document.querySelectorAll(id('controls'))).toHaveLength(1)
    expect(f.view.querySelector('[data-ag-cs-composer-footer]')?.contains(el('controls'))).toBe(true)
    window.dispatchEvent(new Event('dsh:prism:enhancer-changed'))
    controller!.refresh!(true)
    click('preview')
    await tick(2000)
    expect(el('panel').getAttribute('role')).toBe('dialog')
    expect(el('content').textContent).toBe(raw)
    expect(el('tab-original').getAttribute('aria-selected')).toBe('true')
    expect(el('edit').disabled).toBe(true)
    expect(el('replace').hidden).toBe(true)
    click('copy')
    await tick()
    expect(writeText).toHaveBeenCalledWith(raw)
    expect(el('copy').textContent).toBe('Copied')
    await tick(1600)
    expect(el('copy').textContent).toBe('Copy')
    expect(f.calls()).toEqual([])
    click('retry')
    await tick()
    expect(f.calls()).toEqual([{ action: 'get-config' }, { action: 'enhance', params: expect.objectContaining({ prompt: raw, model: 'm1', recentContext: [], expectedRevision: 'abc', expectedBindingRevision: 'endpoint-1' }) }])
    expect(el('content').textContent).toBe(improved)
    click('edit')
    const edit = document.querySelector<HTMLTextAreaElement>(id('edit-input'))!
    expect(document.activeElement).toBe(edit)
    const edited = '<b>editable</b>\nline 2'
    fireEvent.input(edit, { target: { value: edited } })
    expect(el('count').textContent).toBe(`${edited.length} chars`)
    controller!.configure({ ...f.config, locale: 'zh-TW' })
    expect(edit.value).toBe(edited)
    expect(el('edit').textContent).toBe('完成編輯')
    click('tab-original')
    expect(el('replace').disabled).toBe(true)
    fireEvent.keyDown(el('tab-original'), { key: 'ArrowRight' })
    expect(el('content').textContent).toBe(edited)
    expect(el('content').querySelector('b')).toBeNull()
    click('copy')
    await tick()
    expect(writeText).toHaveBeenLastCalledWith(edited)
    expect(f.setDraft).not.toHaveBeenCalled()
    click('replace')
    expect(el('panel')).toBeNull()
    expect(f.setDraft).toHaveBeenCalledExactlyOnceWith(edited)
    expect(f.allowReturnFocus).toHaveBeenCalledWith(f.editor, 500)
    click('restore')
    expect(f.input.draft).toBe(raw)
    expect(el('restore').hidden).toBe(true)
    expect(f.calls()).toHaveLength(2)
    expect(f.submit).not.toHaveBeenCalled()
    expect(f.restart).not.toHaveBeenCalled()
  })

  it('keeps the quick action, respects guarded span refusals and invalidates undo on a newer revision', async () => {
    const f = start()
    const insertText = vi.fn(() => false)
    Object.assign(f.state.inputActions, { insertText })
    click('btn'); await tick()
    expect(insertText).toHaveBeenCalledWith(improved, { start: 0, end: raw.length, draftRev: 7 })
    expect(f.setDraft).not.toHaveBeenCalled()
    expect(f.editor.textContent).toBe(raw)
    expect(el('restore').hidden).toBe(true)
    insertText.mockImplementation(() => { f.change(improved); return true })
    click('btn'); await tick()
    expect(el('restore').hidden).toBe(false)
    f.change('other'); f.change(improved)
    click('restore')
    expect(insertText).toHaveBeenCalledTimes(2)
    expect(el('status').textContent).toContain('edited manually')
    expect(f.submit).not.toHaveBeenCalled()
  })

  it('expires the single in-memory undo without browser storage or a delayed request', async () => {
    const storage = vi.spyOn(Storage.prototype, 'setItem')
    const f = start()
    click('btn'); await tick()
    expect(f.input.draft).toBe(improved)
    await tick(15 * 60_000 + 1)
    expect(el('restore').hidden).toBe(true)
    click('restore')
    expect(f.setDraft).toHaveBeenCalledTimes(1)
    expect(storage).not.toHaveBeenCalled()
    expect(f.calls()).toHaveLength(2)
  })

  it.each(['empty', 'oversize', 'running', 'approval', 'attachment', 'references', 'phase', 'composition', 'readonly', 'chip', 'ambiguous', 'cached', 'dialog', 'owner', 'session'])('refuses %s before any RPC', async reason => {
    const f = start(), action = el('btn')
    switch (reason) {
      case 'empty': f.change(' \n'); break
      case 'oversize': f.change('x'.repeat(10001)); break
      case 'running': f.state.running = true; break
      case 'approval': f.state.awaitingInput = true; break
      case 'attachment': f.input.attachmentIds.push('private'); break
      case 'references': f.input.occurrences.push({ id: 'file' }); break
      case 'phase': f.input.phase = 'command'; break
      case 'composition': fireEvent.compositionStart(f.editor); break
      case 'readonly': f.editor.setAttribute('aria-readonly', 'true'); break
      case 'chip': f.editor.innerHTML = '<span data-composer-chip>file</span>'; break
      case 'ambiguous': document.body.insertAdjacentHTML('beforeend', pane()); break
      case 'cached': f.view.dataset.contentPhase = 'cached'; break
      case 'dialog': document.body.insertAdjacentHTML('beforeend', '<div role="dialog"></div>'); break
      case 'owner': f.state.inputActions = { ...f.state.inputActions }; break
      case 'session': f.state.sessionId = 'a'; break
    }
    action.click(); await tick()
    expect(f.calls()).toEqual([])
    expect(f.setDraft).not.toHaveBeenCalled()
    expect(f.submit).not.toHaveBeenCalled()
  })

  it.each(['cancel', 'Escape', 'change', 'routing', 'disable', 'destroy', 'timeout', 'attachment', 'configuration'])('revalidates %s after config resolves, before sending the draft', async reason => {
    const f = start(), resolve = f.held('get-config')
    click('btn')
    expect(el('btn').getAttribute('aria-busy')).toBe('true')
    switch (reason) {
      case 'cancel': click('btn'); break
      case 'Escape': fireEvent.keyDown(f.editor, { key: 'Escape' }); break
      case 'change': f.change('new draft'); break
      case 'routing': history.pushState({}, '', '/other'); history.back(); break
      case 'disable': controller!.configure({ ...f.config, enabled: false }); break
      case 'destroy': controller!.destroy(); break
      case 'timeout': await tick(65000); break
      case 'attachment': f.input.attachmentIds.push('private'); break
      case 'configuration': window.dispatchEvent(new Event('dsh:prism:enhancer-changed')); break
    }
    resolve(settings); await tick()
    expect(f.calls()).toEqual([{ action: 'get-config' }])
    expect(f.transport.mock.calls[0][1].signal?.aborted).toBe(true)
    expect(f.setDraft).not.toHaveBeenCalled()
  })

  it.each(['cancel', 'session', 'owner', 'editor', 'pane', 'pending', 'attachment', 'reference', 'destroy'])('discards a late result after %s', async reason => {
    const f = start(), resolve = f.held('enhance')
    click('btn'); await tick()
    expect(f.calls()).toHaveLength(2)
    switch (reason) {
      case 'cancel': click('btn'); break
      case 'session': f.state.sessionId = 'B'; break
      case 'owner': f.state.inputActions = { ...f.state.inputActions }; break
      case 'editor': f.editor.replaceWith(f.editor.cloneNode(true)); break
      case 'pane': f.view.replaceWith(f.view.cloneNode(true)); break
      case 'pending': f.state.awaitingInput = true; break
      case 'attachment': f.input.attachmentIds.push('private'); break
      case 'reference': f.input.occurrences.push('file'); break
      case 'destroy': controller!.destroy(); break
    }
    resolve(answer); await tick()
    expect(el('panel')).toBeNull()
    expect(f.setDraft).not.toHaveBeenCalled()
    expect(f.submit).not.toHaveBeenCalled()
    expect(f.calls()).toHaveLength(2)
  })

  it('retires the old modal and cloned controls on a same-session remount', async () => {
    const f = start()
    const old = el('btn')
    click('preview')
    const retry = el('retry')
    f.view.replaceWith(f.view.cloneNode(true))
    await tick()
    expect(el('panel')).toBeNull()
    expect(document.querySelectorAll(id('controls'))).toHaveLength(1)
    old.click(); retry.click()
    expect(f.calls()).toEqual([])
    click('btn'); await tick()
    expect(f.setDraft).toHaveBeenCalledExactlyOnceWith(improved)
  })

  it('shows conflicts for late edits with copy only', async () => {
    const f = start(), resolve = f.held('enhance')
    click('btn'); await tick()
    f.change('new draft')
    resolve(answer); await tick()
    expect(el('notice').textContent).toContain('draft changed')
    expect(el('replace').disabled).toBe(true)
    expect(el('retry').disabled).toBe(true)
    click('copy'); await tick()
    expect(writeText).toHaveBeenCalledWith(improved)
    fireEvent.keyDown(el('copy'), { key: 'Escape' })
    expect(el('panel')).toBeNull()
    expect(f.input.draft).toBe('new draft')
    expect(f.setDraft).not.toHaveBeenCalled()
  })

  it('warns on language and token changes, preserves edits across retry errors and blocks empty output', async () => {
    const f = start(), resolve = f.held('enhance')
    click('btn'); await tick(); resolve({ ...answer, warning: 'language-mismatch', tokensPreserved: false }); await tick()
    expect(el('notice').textContent).toContain('Output language')
    expect(el('notice').textContent).toContain('Protected paths')
    click('edit')
    fireEvent.input(el('edit-input'), { target: { value: '  ' } })
    expect(el('replace').disabled).toBe(true)
    fireEvent.input(el('edit-input'), { target: { value: 'my edit' } })
    const retry = f.held('enhance')
    click('retry'); await tick()
    expect(f.calls()[3].params.prompt).toBe(raw)
    retry({ ok: true, enhanced: ' ' }); await tick()
    expect(el('notice').textContent).toContain('failed')
    expect(el('edit-input').value).toBe('my edit')
    click('retry'); await tick()
    expect(el('content').textContent).toBe(improved)
    f.input.draftRev++
    click('replace')
    expect(el('replace').disabled).toBe(true)
    expect(f.setDraft).not.toHaveBeenCalled()
    expect(f.calls()).toHaveLength(6)
  })

  it('collects only opt-in completed text turns from the exact active pane', async () => {
    const f = start()
    const pair = (name: string) => `<div data-chat-flow-kind="user"><div data-message-bubble>${name} question<button>button</button><span hidden>hidden</span><span data-attachment>file</span></div></div>
      <div data-chat-flow-kind="assistant"><div data-reasoning-content><div data-message-prose>private</div></div><div data-assistant-markdown>${name} reply<span data-step-process-body>process</span><span data-reasoning-content>thought</span><span data-testid="tool">tool</span></div></div>`
    f.view.querySelector('[data-conversation-scroll]')!.innerHTML = pair('older') + pair('visible') + `<aside>${pair('other')}</aside><div data-streaming="true">${pair('stream')}</div>`
    document.querySelector('[data-content-phase="cached"]')!.insertAdjacentHTML('beforeend', pair('cached'))
    const resolve = f.held('get-config')
    click('btn'); resolve({ ...settings, config: { ...settings.config, includeRecentContext: true } }); await tick()
    expect(f.calls()[1].params.recentContext).toEqual([{ role: 'user', text: 'visible question' }, { role: 'assistant', text: 'visible reply' }])
    click('restore'); click('btn'); await tick()
    expect(f.calls()[3].params.recentContext).toEqual([])
  })

  it('blocks replacement and restoration when attachments arrive, including with stale panel controls', async () => {
    const f = start()
    click('preview'); click('retry'); await tick()
    const old = el('replace'), retry = el('retry')
    f.input.attachmentIds.push('file')
    old.click(); retry.click()
    expect(f.input.draft).toBe(raw)
    expect(f.calls()).toHaveLength(2)
    expect(f.input.attachmentIds).toEqual(['file'])
    f.input.attachmentIds.pop()
    click('close'); old.click(); retry.click()
    expect(f.setDraft).not.toHaveBeenCalled()
    click('btn'); await tick()
    f.input.attachmentIds.push('new')
    click('restore')
    expect(f.input.draft).toBe(improved)
    expect(f.input.attachmentIds).toEqual(['new'])
    expect(f.setDraft).toHaveBeenCalledTimes(1)
  })

  it('reports a denied clipboard, dismisses through the backdrop and aborts on teardown', async () => {
    const f = start()
    writeText.mockRejectedValueOnce(new Error('denied'))
    click('preview'); click('copy'); await tick()
    expect(el('notice').textContent).toContain('Copy failed')
    expect(el('copy').textContent).toBe('Copy')
    click('panel-backdrop')
    const resolve = f.held('enhance')
    click('preview'); click('retry'); await tick()
    const stale = el('retry')
    controller!.destroy(); controller!.destroy()
    expect(f.transport.mock.calls[1][1].signal?.aborted).toBe(true)
    resolve(answer); stale.click(); await tick(70000)
    expect(document.querySelector('[data-ag-prism-pe-owned]')).toBeNull()
    expect(f.setDraft).not.toHaveBeenCalled()
    expect(f.calls()).toHaveLength(2)
  })

  it('uses all nine dictionaries for native panel feedback and the upstream locale aliases', () => {
    const f = start()
    click('preview')
    const aliases = ['zh-Hans', 'zh-Hant', 'en-GB', 'jp', 'kr', 'es-MX', 'fr', 'de', 'tr']
    const copies = aliases.map(tag => i18n.getClientText(tag))
    expect(new Set(copies.map(c => c.unavailable)).size).toBe(9)
    for (const tag of aliases) {
      controller!.configure({ ...f.config, locale: i18n.resolveLocale(tag) })
      expect(el('panel').querySelector('h3')!.textContent).toBe(i18n.getClientText(tag).panelTitle)
    }
    expect(f.calls()).toEqual([])
  })
})

it('waits for Load before reading native settings, then saves the selected revision without automatic follow-up RPC', async () => {
  vi.useRealTimers()
  const f = start()
  const ui = render(<EnhancerSettings locale="en" />)
  expect(f.calls()).toEqual([])
  fireEvent.click(ui.getByText('Load enhancer settings'))
  const model = await ui.findByLabelText('Model')
  fireEvent.change(model, { target: { value: 'other' } })
  f.transport.mockResolvedValueOnce(response(settings))
  fireEvent.click(ui.getByText('Save'))
  await ui.findByText('Saved')
  expect(f.calls()).toEqual([{ action: 'get-config' }, { action: 'save-config', params: { ...settings.config, model: 'other', expectedRevision: 'abc' } }])
})
