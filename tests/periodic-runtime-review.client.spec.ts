// @vitest-environment jsdom
// SPDX-License-Identifier: GPL-3.0-only
// RMvdesi / Obsidian Prism retained UI; Harness adaptation review, 2026-12-12.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import { createNativePeriodicBridge, periodicNativeContext, type PeriodicDirectory, type NativePeriodicOptions } from '../src/theme/client/runtime/native-periodic-bridge.ts'
import { createNativePeriodicPicker as create2d } from '../src/theme/client/runtime/native-periodic-2d.ts'
import { createNativePeriodicPicker as create3d } from '../src/theme/client/runtime/native-periodic.ts'
import { publishNativePeriodicTelemetry } from '../src/theme/client/runtime/periodic-telemetry.ts'
import catalog from '../src/theme/client/runtime/periodic-upstream/model-catalog.cjs'
import hostBridge from '../src/theme/client/runtime/periodic-upstream/host-bridge.cjs'
import view from '../src/theme/client/runtime/periodic-upstream/periodic-2d-view.cjs'
import style from '../src/theme/client/runtime/periodic-upstream/periodic-2d-style.cjs'
import sync from '../src/theme/client/runtime/periodic-upstream/periodic-2d-sync.cjs'
import i18n from '../src/theme/client/runtime/periodic-upstream/periodic-i18n-9loc.cjs'

const cleanups: (() => void)[] = []
beforeEach(() => {
  vi.useFakeTimers()
  document.body.innerHTML = '<div data-composer-card><button aria-haspopup="menu" aria-label="Select model"><span data-provider-id="a" data-model-id="m">Visible native model</span></button><textarea></textarea></div>'
  document.documentElement.setAttribute('data-ag-cs-motion', 'off')
})
afterEach(() => {
  cleanups.splice(0).reverse().forEach(cleanup => cleanup())
  vi.restoreAllMocks(); vi.useRealTimers()
  document.body.replaceChildren()
  for (const attr of ['data-ag-cs-motion', 'data-ag-cs-telemetry', 'data-theme']) document.documentElement.removeAttribute(attr)
})
function fixture() {
  const state: PeriodicDirectory = { current: { provider: 'a', model: 'm', reasoningEffort: 'vendor:/deep' }, pending: null,
    groups: [{ id: 'a', name: 'Provider A', models: [{ id: 'm', name: 'Gemini 4 Carbon', description: 'Native model description',
      reasoning: { defaultEffort: 'vendor:/deep', efforts: [{ id: 'low', name: 'Native quick' }, { id: 'vendor:/deep', name: 'Native deep' }] } }] },
    { id: 'b', name: 'Provider B', models: [{ id: 'm', name: 'Gemini 4 Carbon' }] }] }
  const select = vi.fn(async () => ({ ok: true })), onError = vi.fn()
  const options: NativePeriodicOptions = { getState: () => state, select, onError, sessionId: 'periodic-review', doc: document, win: window, getLocale: () => 'tr' }
  return { state, select, onError, options }
}
function distinctEffortsFixture() {
  const result = fixture()
  result.state.groups = [result.state.groups[0]!, { id: 'b', name: 'Provider B', models: [{ id: 'm', name: 'Different model', reasoning: {
    defaultEffort: 'b:/deep', efforts: [{ id: 'b:/quick', name: 'B quick' }, { id: 'b:/deep', name: 'B deep' }, { id: 'b:/max', name: 'B maximum' }],
  } }] }]
  return result
}
const root = () => document.querySelector<HTMLElement>('#ag-prism-periodic-picker-root')!
const auxId = (provider: string) => 'native:' + JSON.stringify([provider, 'm'])
function auxButton(provider: string) {
  return [...root().querySelectorAll<HTMLButtonElement>('[data-aux-id]')].find(button => button.getAttribute('data-aux-id') === auxId(provider))!
}

describe('periodic native selection contracts', () => {
  it('keeps opaque effort IDs, native labels/defaults and neutral data even for element-looking model names', () => {
    const { options } = fixture()
    const ctx = periodicNativeContext(options)
    const slots = catalog.matchHostAuxModels(ctx.modelOptions).allAuxModels
    expect(catalog.matchGoogleElementModels(ctx.modelOptions)).toHaveLength(0)
    expect(slots).toHaveLength(2)
    expect(slots[0]).toMatchObject({ id: auxId('a'), isKnownBenchmark: false, scores: null,
      title: 'Gemini 4 Carbon [Provider A]', nativeDescription: 'Native model description', defaultOption: ctx.modelOptions[1] })
    expect(slots[0].levels.map((level: { effort: string; label: string }) => [level.effort, level.label])).toEqual([
      ['low', 'Native quick'], ['vendor:/deep', 'Native deep'],
    ])
    expect(slots[1].levels).toMatchObject([{ effort: 'native-default', label: 'Default' }])
    expect(ctx.selectedModel).toBe(ctx.modelOptions[1])
  })

  it('refuses cloned, mutated, removed and now unsupported catalog options', () => {
    const { options, state, select } = fixture()
    const ctx = periodicNativeContext(options), target = ctx.modelOptions[0]!
    expect(Object.isFrozen(target.nativeSelection)).toBe(true)
    expect(Object.isFrozen(target)).toBe(true)
    expect(ctx.unwrappedSetSelectedModel({ nativeSelection: target.nativeSelection })).toBe(false)
    state.groups = [{ id: 'a', name: 'A', models: [{ id: 'm', name: 'M', reasoning: { defaultEffort: 'vendor:/deep', efforts: [{ id: 'vendor:/deep', name: 'Deep' }] } }] }]
    expect(ctx.unwrappedSetSelectedModel(target)).toBe(false)
    state.groups = []
    expect(ctx.unwrappedSetSelectedModel(ctx.modelOptions[2]!)).toBe(false)
    expect(select).not.toHaveBeenCalled()
  })

  it('prevents concurrent requests across newly read contexts and reports asynchronous native refusal', async () => {
    const { options, select, onError } = fixture()
    let finish!: (result: { ok: boolean; error?: { message: string } }) => void
    select.mockImplementation(() => new Promise(resolve => { finish = resolve }) as Promise<{ ok: true }>)
    const { bridge } = createNativePeriodicBridge(options)
    const first = bridge.readHostModelContext()
    expect(first.unwrappedSetSelectedModel(first.modelOptions[0]!)).toBe(true)
    const second = bridge.readHostModelContext()
    expect(second.unwrappedSetSelectedModel(second.modelOptions[2]!)).toBe(false)
    expect(select).toHaveBeenCalledTimes(1)
    finish({ ok: false, error: { message: 'Native permission refusal' } })
    await vi.advanceTimersByTimeAsync(0)
    expect(onError).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ message: 'Native permission refusal' }))
    expect(bridge.readHostModelContext().selectedModel?.nativeSelection.reasoningEffort).toBe('vendor:/deep')
  })

  it('uses the native callback once without DOM menu clicks, editor focus changes or optimistic native state writes', async () => {
    const { options, select } = fixture()
    const { bridge } = createNativePeriodicBridge(options), ctx = bridge.readHostModelContext()
    const menu = document.createElement('button'); menu.setAttribute('role', 'menuitem'); menu.textContent = ctx.modelOptions[0]!.label
    document.body.append(menu)
    const click = vi.fn(); menu.addEventListener('click', click)
    const editor = document.createElement('div'); editor.contentEditable = 'true'; editor.tabIndex = 0; document.body.append(editor); editor.focus()
    const setSelected = vi.spyOn(ctx, 'unwrappedSetSelectedModel')
    const before = ctx.selectedModel
    expect(hostBridge.commitModelOption(ctx, ctx.modelOptions[0], document, vi.fn(), null)).toBe(true)
    expect(setSelected).toHaveBeenCalledTimes(1)
    expect(ctx.selectedModel).toBe(before)
    expect(document.activeElement).toBe(editor)
    expect(click).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(0)
    expect(select).toHaveBeenCalledExactlyOnceWith({ provider: 'a', model: 'm', reasoningEffort: 'low' })
  })

  it('does not persist foreign effort memory or claim a dispatched request as an accepted model', async () => {
    const { options } = fixture(), { bridge } = createNativePeriodicBridge(options)
    const ctx = bridge.readHostModelContext(), slots = catalog.matchHostAuxModels(ctx.modelOptions).allAuxModels
    const storage = vi.spyOn(Storage.prototype, 'setItem')
    const result = bridge.syncHostWithActiveState({ activeHostCtx: ctx, selectedAuxIndex: 0, auxSlots: slots,
      activeEffortByAux: new Map([[0, 'low']]) })
    expect(result).toMatchObject({ requested: true, committed: false, hasModified: false, activeCommittedAuxBadge: null })
    expect(storage).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(0)
  })

  it('honors disabled native controls and catches synchronous errors without losing the next selection', async () => {
    const { options, select, onError } = fixture(), { bridge } = createNativePeriodicBridge(options)
    const ctx = bridge.readHostModelContext(), button = document.querySelector('button')!
    button.disabled = true
    expect(ctx.unwrappedSetSelectedModel(ctx.modelOptions[0]!)).toBe(false)
    button.disabled = false
    select.mockImplementationOnce(() => { throw new Error('Native synchronous failure') })
    expect(ctx.unwrappedSetSelectedModel(ctx.modelOptions[0]!)).toBe(true)
    await vi.advanceTimersByTimeAsync(0)
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: 'Native synchronous failure' }))
    expect(ctx.unwrappedSetSelectedModel(ctx.modelOptions[0]!)).toBe(true)
    await vi.advanceTimersByTimeAsync(0)
    expect(select).toHaveBeenCalledTimes(2)
  })

  it('respects the telemetry preference and refuses sub-token capacity without division by zero', () => {
    const { options } = fixture(), { bridge } = createNativePeriodicBridge(options)
    cleanups.push(publishNativePeriodicTelemetry(window, options.sessionId!, { usedTokens: 0, maxTokens: 0.2, cacheHitRate: null, tps: null }))
    expect(bridge.readHostContextTelemetry()).toMatchObject({ available: false, ratio: null })
    cleanups.push(publishNativePeriodicTelemetry(window, options.sessionId!, { usedTokens: 2400, maxTokens: 8000, cacheHitRate: 0, tps: 0 }))
    expect(bridge.readHostContextTelemetry()).toMatchObject({ available: true, usedTokens: 2400, pct: 30, cacheText: '0%', tpsText: '0 tok/s', pulse: null })
    document.documentElement.setAttribute('data-ag-cs-telemetry', 'off')
    expect(bridge.readHostContextTelemetry()).toMatchObject({ available: false, reason: 'disabled', usedTokens: null, pulsePoints: null })
  })
})

describe('periodic retained renderer behavior', () => {
  it('keeps a 2D keyboard preview through shared effort controls and submits the previewed model', () => {
    const { options, state, select } = fixture()
    const reasoning = state.groups[0]!.models[0]!.reasoning!
    state.groups = state.groups.map(group => ({ ...group, models: [{ ...group.models[0]!, reasoning }] }))
    const picker = create2d(options); cleanups.push(() => picker.destroy())
    expect(picker.open()).toBe(true)
    const title = root().querySelector('[data-testid="ag-pp-well-title"]')!
    auxButton('b').focus()
    expect(title.textContent).toContain('Provider B')
    const low = root().querySelector<HTMLButtonElement>('[data-ag-pp-effort="low"]')!
    low.focus()
    expect(document.activeElement).toBe(low)
    expect(select).not.toHaveBeenCalled()
    low.click()
    expect(title.textContent).toContain('Provider B')
    expect(select).toHaveBeenCalledExactlyOnceWith({ provider: 'b', model: 'm', reasoningEffort: 'low' })
    auxButton('b').dispatchEvent(new Event('pointerenter'))
    expect(title.textContent).toContain('Provider B')
  })

  it('keeps the browsed 3D page and focused model through identical native refreshes, then follows an external selection', async () => {
    const { options, state, select } = fixture()
    state.groups = Array.from({ length: 8 }, (_, i) => ({ id: `p${i + 1}`, name: `Provider ${i + 1}`, models: [{ id: 'm', name: `Model ${i + 1}` }] }))
    state.current = { provider: 'p1', model: 'm' }
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    const picker = create3d(options); cleanups.push(() => picker.destroy())
    expect(picker.open()).toBe(true)
    root().querySelector<HTMLButtonElement>('[data-page-index="1"]')!.click()
    const p7 = auxButton('p7')
    p7.focus()
    // Includes the first bridge poll and further same-signature refreshes for pending/telemetry.
    await vi.advanceTimersByTimeAsync(700)
    state.pending = { external: true }
    await vi.advanceTimersByTimeAsync(700)
    state.pending = null
    cleanups.push(publishNativePeriodicTelemetry(window, options.sessionId!, { usedTokens: 100, maxTokens: 8000, cacheHitRate: null, tps: null }))
    await vi.advanceTimersByTimeAsync(700)
    expect(picker.getStatus()).toMatchObject({ auxPage: 1, selectedAuxIndex: 0 })
    expect(document.activeElement).toBe(p7)
    expect(p7.getAttribute('data-aux-id')).toBe(auxId('p7'))
    expect(select).not.toHaveBeenCalled()
    p7.click()
    expect(select).toHaveBeenCalledExactlyOnceWith({ provider: 'p7', model: 'm' })
    // The host can reject a dispatched request by continuing to project p1.
    await vi.advanceTimersByTimeAsync(700)
    expect(picker.getStatus()).toMatchObject({ auxPage: 1, selectedAuxIndex: 0 })
    state.current = { provider: 'p2', model: 'm' }
    await vi.advanceTimersByTimeAsync(700)
    expect(picker.getStatus()).toMatchObject({ auxPage: 0, selectedAuxIndex: 1 })
    expect(auxButton('p2').getAttribute('aria-pressed')).toBe('true')
  })

  it.each(['relatedTarget', 'no-relatedTarget'] as const)('keeps distinct 2D preview efforts attached across Tab/ShiftTab and clears on real blur (%s)', async mode => {
    const { options, select } = distinctEffortsFixture()
    if (mode === 'no-relatedTarget') {
      vi.spyOn(FocusEvent.prototype, 'relatedTarget', 'get').mockReturnValue(null)
      const suppressFocusout = (event: Event) => event.stopImmediatePropagation()
      document.addEventListener('focusout', suppressFocusout, true)
      cleanups.push(() => document.removeEventListener('focusout', suppressFocusout, true))
      const matches = Element.prototype.matches
      vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, selector: string) {
        if (selector === ':hover') throw new Error('Hover matching unavailable')
        return matches.call(this, selector)
      })
    }
    const picker = create2d(options); cleanups.push(() => picker.destroy())
    expect(picker.open()).toBe(true)
    const title = root().querySelector('[data-testid="ag-pp-well-title"]')!
    const b = auxButton('b')
    const close = root().querySelector<HTMLButtonElement>('[data-testid="ag-pp-close-btn"]')!
    const moveFocus = (from: HTMLElement, to: HTMLElement, backwards = false) => {
      from.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: backwards, bubbles: true }))
      // jsdom does not implement Tab navigation; focus() supplies the browser events.
      to.focus()
    }
    b.focus()
    const quick = root().querySelector<HTMLButtonElement>('[data-ag-pp-effort="b:/quick"]')!
    moveFocus(b, quick)
    await vi.advanceTimersByTimeAsync(0)
    expect(quick.isConnected).toBe(true)
    expect(document.activeElement).toBe(quick)
    expect(title.textContent).toContain('Provider B')
    root().querySelector('.ag-pp2d-aux-list')!.dispatchEvent(new Event('pointerleave'))
    await vi.advanceTimersByTimeAsync(0)
    expect(document.activeElement).toBe(quick)
    moveFocus(quick, b, true)
    expect(title.textContent).toContain('Provider B')
    expect(quick.isConnected).toBe(true)
    moveFocus(b, quick)
    moveFocus(quick, close)
    await vi.advanceTimersByTimeAsync(0)
    expect(title.textContent).toContain('Provider A')
    expect(root().querySelector('[data-ag-pp-effort="b:/quick"]')).toBeNull()
    expect(select).not.toHaveBeenCalled()
    b.focus()
    const max = root().querySelector<HTMLButtonElement>('[data-ag-pp-effort="b:/max"]')!
    moveFocus(b, max)
    await vi.advanceTimersByTimeAsync(0)
    expect(document.activeElement).toBe(max)
    max.click()
    expect(select).toHaveBeenCalledExactlyOnceWith({ provider: 'b', model: 'm', reasoningEffort: 'b:/max' })
  })

  it.each(['pointer', 'mouse'] as const)('keeps pointer previews through the effort bar and clears after leaving it (%s events)', async source => {
    const { options, select } = distinctEffortsFixture()
    if (source === 'mouse') {
      const matches = Element.prototype.matches
      vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, selector: string) {
        if (selector === ':hover') throw new Error('Hover matching unavailable')
        return matches.call(this, selector)
      })
    }
    const picker = create2d(options); cleanups.push(() => picker.destroy())
    expect(picker.open()).toBe(true)
    const title = root().querySelector('[data-testid="ag-pp-well-title"]')!
    const list = root().querySelector('.ag-pp2d-aux-list')!
    const bar = root().querySelector('[data-testid="ag-pp-effort-bar"]')!
    const enter = source === 'pointer' ? 'pointerenter' : 'mouseenter'
    const leave = source === 'pointer' ? 'pointerleave' : 'mouseleave'
    const pointerToEffort = () => {
      auxButton('b').dispatchEvent(new MouseEvent(enter))
      const quick = root().querySelector<HTMLButtonElement>('[data-ag-pp-effort="b:/quick"]')!
      list.dispatchEvent(new MouseEvent(leave, { relatedTarget: source === 'pointer' ? quick : null }))
      bar.dispatchEvent(new MouseEvent(enter))
      return quick
    }
    let quick = pointerToEffort()
    await vi.advanceTimersByTimeAsync(0)
    expect(title.textContent).toContain('Provider B')
    expect(quick.isConnected).toBe(true)
    expect(select).not.toHaveBeenCalled()
    bar.dispatchEvent(new MouseEvent(leave, { relatedTarget: source === 'pointer' ? document.querySelector('textarea') : null }))
    await vi.advanceTimersByTimeAsync(0)
    expect(title.textContent).toContain('Provider A')
    quick = pointerToEffort()
    await vi.advanceTimersByTimeAsync(0)
    quick.click()
    expect(select).toHaveBeenCalledExactlyOnceWith({ provider: 'b', model: 'm', reasoningEffort: 'b:/quick' })
  })

  it.each([['2D', create2d], ['3D', create3d]] as const)('%s releases the open marker on Escape and can reopen without blocking other effects', async (_mode, create) => {
    const { options } = fixture()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    const picker = create(options); cleanups.push(() => picker.destroy())
    expect(picker.open()).toBe(true)
    const html = document.documentElement
    const wasOpen = html.getAttribute('data-ag-pp-open')
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    await vi.advanceTimersByTimeAsync(400)
    expect(root()).toBeNull()
    expect(html.hasAttribute('data-ag-pp-open')).toBe(false)
    expect(html.hasAttribute('data-ag-pp-holding')).toBe(false)
    expect(wasOpen).toBe('1')
    expect(picker.open()).toBe(true)
    expect(html.getAttribute('data-ag-pp-open')).toBe('1')
    picker.destroy()
    expect(html.hasAttribute('data-ag-pp-open')).toBe(false)
  })

  it.each([['2D', create2d], ['3D', create3d]] as const)('%s follows a projected A → B → A between polls before applying a shared effort', async (_mode, create) => {
    const { options, state, select } = fixture()
    const reasoning = { defaultEffort: 'high', efforts: [{ id: 'off', name: 'Off' }, { id: 'high', name: 'High' }] }
    state.groups = ['a', 'b'].map(id => ({ id, name: id, models: [{ id: 'm', name: 'M', reasoning }] }))
    const a = { provider: 'a', model: 'm', reasoningEffort: 'high' }, b = { ...a, provider: 'b' }
    state.current = a
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    const picker = create(options); cleanups.push(() => picker.destroy())
    expect(picker.open()).toBe(true)
    await vi.advanceTimersByTimeAsync(400)
    auxButton('b').focus(); auxButton('b').click()
    state.current = b
    await vi.advanceTimersByTimeAsync(10)
    auxButton('a').focus(); auxButton('a').click()
    // ModelDirectory.select can settle before the Session projection supplies A again.
    await vi.advanceTimersByTimeAsync(100)
    state.current = a
    await vi.advanceTimersByTimeAsync(700)
    expect(select.mock.calls).toEqual([[b], [a]])
    const pressed = ['a', 'b'].filter(id => auxButton(id).getAttribute('aria-pressed') === 'true')
    root().querySelector<HTMLButtonElement>('[data-ag-pp-effort="off"]')!.click()
    expect(select.mock.calls).toEqual([[b], [a], [{ ...a, reasoningEffort: 'off' }]])
    expect(pressed).toEqual(['a'])
  })

  it.each([['2D', create2d], ['3D', create3d]] as const)('%s immediately restores native A after local B is synchronously refused during an unchanged external pending save', async (_mode, create) => {
    const { options, state, select } = fixture()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    const picker = create(options); cleanups.push(() => picker.destroy())
    expect(picker.open()).toBe(true)
    state.pending = { provider: 'external', model: 'save-in-flight' }
    document.querySelector('button')!.disabled = true
    await vi.advanceTimersByTimeAsync(700)
    expect(picker.getStatus().open).toBe(true)
    auxButton('b').click()
    expect(select).not.toHaveBeenCalled()
    expect(auxButton('a').getAttribute('aria-pressed')).toBe('true')
    expect(auxButton('b').getAttribute('aria-pressed')).toBe('false')
    await vi.advanceTimersByTimeAsync(700)
    expect(auxButton('a').getAttribute('aria-pressed')).toBe('true')
    expect(auxButton('b').getAttribute('aria-pressed')).toBe('false')
    expect(state.current).toEqual({ provider: 'a', model: 'm', reasoningEffort: 'vendor:/deep' })
    expect(select).not.toHaveBeenCalled()
  })

  it('opens the real 2D DOM, previews without selecting, submits an opaque effort and recovers after refusal', async () => {
    const { options, select } = fixture()
    select.mockResolvedValue({ ok: false })
    const picker = create2d(options); cleanups.push(() => picker.destroy())
    expect(picker.open()).toBe(true)
    expect(root().getAttribute('aria-label')).toBe(view.getI18nPack('tr').pickerAria)
    expect(root().querySelectorAll('.ag-pp2d-cell[data-available="1"]')).toHaveLength(0)
    expect(root().querySelector('[data-ag-pp-effort="vendor:/deep"]')?.textContent).toBe('Native deep')
    expect(root().querySelector('[data-ag-pp-effort="low"]')?.textContent).toBe('Native quick')
    auxButton('b').dispatchEvent(new Event('pointerenter'))
    expect(select).not.toHaveBeenCalled()
    auxButton('a').dispatchEvent(new Event('pointerenter'))
    root().querySelector<HTMLButtonElement>('[data-ag-pp-effort="low"]')!.click()
    await vi.advanceTimersByTimeAsync(100)
    expect(select).toHaveBeenCalledExactlyOnceWith({ provider: 'a', model: 'm', reasoningEffort: 'low' })
    expect(root().querySelector('[data-ag-pp-effort="vendor:/deep"]')?.getAttribute('aria-checked')).toBe('true')
    expect(root().querySelector('[data-ag-pp-effort="low"]')?.getAttribute('aria-checked')).toBe('false')
  })

  it('refreshes an open 2D catalog, native names and real telemetry and revokes old contexts on destroy', async () => {
    const { options, state, select } = fixture()
    const picker = create2d(options); cleanups.push(() => picker.destroy())
    expect(picker.open()).toBe(true)
    state.groups = [{ id: 'a', name: 'Provider A', models: [{ id: 'm', name: 'Renamed model', description: 'Updated native description',
      reasoning: { defaultEffort: 'vendor:/deep', efforts: [{ id: 'vendor:/deep', name: 'Updated depth' }, { id: 'max:/new', name: 'New native level' }] } }] }]
    cleanups.push(publishNativePeriodicTelemetry(window, options.sessionId!, { usedTokens: 1000, maxTokens: 8000, cacheHitRate: null, tps: null }))
    await vi.advanceTimersByTimeAsync(400)
    expect(root().querySelector('[data-testid="ag-pp-well-title"]')?.textContent).toContain('Renamed model [Provider A]')
    expect(root().querySelector('[data-ag-pp-effort="max:/new"]')?.textContent).toBe('New native level')
    expect(root().querySelector('[data-testid="ag-pp-well-sub"]')?.textContent).toContain('1k / 8k')
    expect(root().querySelectorAll('[data-aux-id]')).toHaveLength(1)
    expect(select).not.toHaveBeenCalled()
    auxButton('a').focus()
    await vi.advanceTimersByTimeAsync(0) // Flush jsdom selectionchange timers before testing our cleanup.
    auxButton('a').dispatchEvent(new FocusEvent('blur')) // Leave a deferred preview clear pending at destroy.
    picker.destroy()
    expect(document.querySelector('#ag-prism-periodic-picker-root')).toBeNull()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('releases native selection contexts, timers and callbacks even when the retained singleton destroys a picker', async () => {
    const { options, select } = fixture(), adapter = createNativePeriodicBridge(options)
    const controller = { open: vi.fn(() => true), destroy: vi.fn(), getStatus: () => ({ open: true }), onHostTriggerChanged: vi.fn() }
    const picker = adapter.bind(controller); cleanups.push(() => picker.destroy())
    expect(picker.open()).toBe(true)
    const ctx = adapter.bridge.readHostModelContext()
    controller.destroy()
    expect(ctx.unwrappedSetSelectedModel(ctx.modelOptions[0]!)).toBe(false)
    await vi.advanceTimersByTimeAsync(1000)
    expect(select).not.toHaveBeenCalled()
    expect(controller.onHostTriggerChanged).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('uses the real 3D controller fallback without exposing demonstration models when the native catalog empties', async () => {
    const { options, state, select } = fixture()
    select.mockResolvedValue({ ok: false })
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    const picker = create3d(options); cleanups.push(() => picker.destroy())
    expect(picker.open()).toBe(true)
    expect(root().querySelector('[data-aux-id="orchestrator"][data-available="1"]')).toBeNull()
    expect(root().querySelectorAll('.ag-pp-key[data-available="1"]')).toHaveLength(0)
    expect(root().querySelectorAll('[data-aux-id^="native:"][data-available="1"]').length).toBeGreaterThan(0)
    auxButton('b').click()
    await vi.advanceTimersByTimeAsync(400)
    expect(select).toHaveBeenCalledExactlyOnceWith({ provider: 'b', model: 'm' })
    expect(auxButton('a').getAttribute('aria-pressed')).toBe('true')
    expect(auxButton('b').getAttribute('aria-pressed')).toBe('false')
    state.groups = []
    await vi.advanceTimersByTimeAsync(400)
    expect(picker.getStatus().open).toBe(false)
    expect(select).toHaveBeenCalledTimes(1)
  })
})

const PIN = '6a8919dd41ee5db907692d79cbf7094f18787456'
const upstreamRoot = resolve(process.env.PRISM_UPSTREAM_CHANNEL_FIXTURE ?? '.artifacts/upstream-prism-audit')
const present = existsSync(resolve(upstreamRoot, '.git'))
const required = process.env.PRISM_REQUIRE_UPSTREAM_CHANNEL_FIXTURE === '1'
const sha = (bytes: string | Buffer) => createHash('sha256').update(bytes).digest('hex')
function pinned(name: string) { return execFileSync('git', ['show', `${PIN}:vendor/periodic-picker/${name}.js`], { cwd: upstreamRoot, encoding: null }) }
function oracle(name: string) {
  const sandbox = { module: { exports: {} as Record<string, any> }, Map, Set }
  runInNewContext(pinned(name).toString('utf8'), sandbox)
  return sandbox.module.exports
}

describe.skipIf(!present && !required)('periodic pinned-source evidence', () => {
  it('executes exact pinned 2D style, synchronization, locale resolution and all nine detail packs', () => {
    expect(oracle('periodic-2d-style').buildPicker2dCss()).toBe(style.buildPicker2dCss())
    const sourceView = oracle('periodic-2d-view')
    for (const language of ['tr-TR', 'zh-Hant', 'ja_JP', 'fr', 'de', 'es', 'ko', 'en', 'yue', 'unsupported']) {
      expect(sourceView.normalizePeriodicLang(language)).toBe(view.normalizePeriodicLang(language))
      expect(sourceView.getI18nPack(language)).toEqual(view.getI18nPack(language))
    }
    const sourceSync = oracle('periodic-2d-sync')
    for (const profile of [{ id: 'warm-dark' }, { id: 'crystal-light', isLight: true }, { accent: 'mono', isLight: true }, { accent: 'cobalt' }, { accent: 'iris' }, { accent: 'amber' }]) {
      expect(sourceSync.resolveHoldRingStops(profile)).toEqual(sync.resolveHoldRingStops(profile))
    }
    expect(oracle('periodic-i18n-9loc').PACKS).toEqual(i18n.PACKS)
  })

  it('validates every declared review segment against raw git show bytes without claiming unread gaps', () => {
    const evidence = JSON.parse(readFileSync(resolve('docs/upstream-evidence/periodic-runtime-review.json'), 'utf8'))
    expect(evidence.completeParity).toBe(false)
    expect(evidence.upstreamCommit).toBe(PIN)
    expect(evidence.sourceFiles).toHaveLength(7)
    for (const source of evidence.sourceFiles) {
      const bytes = execFileSync('git', ['show', `${PIN}:${source.file}`], { cwd: upstreamRoot, encoding: null })
      expect(sha(bytes), source.file).toBe(source.sha256)
      expect(bytes.length).toBe(source.bytes)
      const lines = bytes.toString('utf8').replace(/\n$/u, '').split('\n')
      expect(lines.length).toBe(source.lines)
      let previous = 0
      for (const segment of source.segments) {
        expect(segment.startLine).toBeGreaterThan(previous)
        expect(segment.endLine).toBeGreaterThanOrEqual(segment.startLine)
        expect(segment.endLine).toBeLessThanOrEqual(lines.length)
        expect(sha(lines.slice(segment.startLine - 1, segment.endLine).join('\n'))).toBe(segment.sha256)
        previous = segment.endLine
      }
    }
  })
})
