// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import type { ModelSelection } from '@deepseek-ai/dsh-api-remotes/client'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-runtime/client'
import { ModelSelect } from '../../ui-model-selection/src/client/ModelSelect.tsx'
import type {} from '../../ui-model-selection/src/client/index.ts'
import type { ModelDirectoryState } from '../../ui-model-selection/src/client/directory.ts'
import { DEFAULT_PRISM_SETTINGS } from '../src/shared/schema.ts'
import {
  AG_EFFORT_ORDER,
  detentTargetIndex,
  decayPointerSpeed,
  EFFORT_MEMORY_KEY,
  EFFORT_PARTICLES,
  EFFORT_SLIDER_SETTINGS_KEY,
  EffortSliderController,
  getRememberedModelEffort,
  indexFromPct,
  knobOffsetOf,
  loadEffortMemory,
  motionParamsForMode,
  motionSettled,
  motionStep,
  pctFromIndex,
  readEffortSliderSettings,
  releaseIndexFor,
  rememberModelEffort,
  resetEffortSliderSettings,
  saveEffortMemory,
  writeEffortSliderSettings,
  type EffortSliderConfig,
  type ModelBridgeSnapshot,
} from '../src/client/runtime/effort-slider.ts'
afterEach(() => {
  cleanup()
  localStorage.clear()
  document.body.innerHTML = ''
  vi.useRealTimers()
  vi.restoreAllMocks()
})

function makeModelSnapshot(overrides: Partial<ModelBridgeSnapshot> = {}): ModelBridgeSnapshot {
  return {
    current: { provider: 'deepseek', model: 'deepseek-v4-pro', reasoningEffort: 'medium' },
    effectiveEffort: 'medium',
    locked: false,
    open: true,
    pane: 'root',
    groups: [
      {
        id: 'deepseek',
        name: 'DeepSeek',
        models: [
          {
            id: 'deepseek-v4-flash',
            name: 'DeepSeek V4 Flash',
            contextWindow: 512_000,
            inputModalities: ['text'],
            reasoning: {
              efforts: [
                { id: 'low', name: 'Low' },
                { id: 'medium', name: 'Medium' },
                { id: 'high', name: 'High' },
                { id: 'xhigh', name: 'XHigh' },
              ],
              defaultEffort: 'medium',
            },
          },
          {
            id: 'deepseek-v4-pro',
            name: 'DeepSeek V4 Pro',
            contextWindow: 1_000_000,
            inputModalities: ['text', 'image'],
            reasoning: {
              efforts: [
                { id: 'low', name: 'Low' },
                { id: 'medium', name: 'Medium' },
                { id: 'high', name: 'High' },
                { id: 'xhigh', name: 'XHigh' },
              ],
              defaultEffort: 'medium',
            },
          },
          {
            id: 'deepseek-v4-flash-vision-exp',
            name: 'DeepSeek V4 Flash Vision Exp',
            contextWindow: 512_000,
            inputModalities: ['text', 'image'],
            reasoning: {
              efforts: [
                { id: 'low', name: 'Low' },
                { id: 'high', name: 'High' },
              ],
              defaultEffort: 'low',
            },
          },
        ],
      },
      {
        id: 'openai',
        name: 'OpenAI',
        models: [
          {
            id: 'gpt-5',
            name: 'GPT 5',
            reasoning: {
              efforts: [{ id: 'fixed', name: 'Fixed' }],
              defaultEffort: 'fixed',
            },
          },
        ],
      },
    ],
    ...overrides,
  }
}

function createMock2D() {
  const grad = { addColorStop: vi.fn() }
  return {
    save: vi.fn(),
    restore: vi.fn(),
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    arc: vi.fn(),
    roundRect: vi.fn(),
    clip: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    fillText: vi.fn(),
    setTransform: vi.fn(),
    createLinearGradient: vi.fn(() => grad),
    createRadialGradient: vi.fn(() => grad),
    globalAlpha: 1,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    font: '',
    textAlign: 'center' as CanvasTextAlign,
    textBaseline: 'middle' as CanvasTextBaseline,
  }
}


describe('Feature #18 effort-slider math, settings, and memory', () => {
  it('mounts one upstream slider by default, submits native choices, and restores the fallback when off', async () => {
    const directory = createSnapshotStore<ModelDirectoryState>({
      current: { provider: 'deepseek', model: 'deepseek-v4-pro', reasoningEffort: 'medium' },
      routable: true, failures: [], status: 'ready', error: null,
      groups: [{
        id: 'deepseek', name: 'DeepSeek', models: [{
          id: 'deepseek-v4-pro', name: 'DeepSeek V4 Pro', reasoning: {
            efforts: [{ id: 'medium', name: 'Medium' }, { id: 'high', name: 'High' }], defaultEffort: 'medium',
          },
        }],
      }],
    })
    const select = vi.fn(async (selection: ModelSelection) => {
      directory.set({ ...directory.getSnapshot(), current: selection })
      return true
    })
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockImplementation(((kind: string) => kind === '2d' ? createMock2D() : null) as never)
    const controller = new EffortSliderController(document)
    const config: EffortSliderConfig = {
      enabled: DEFAULT_PRISM_SETTINGS.enabled, effortSliderMaterial: 'crystal', effortSliderModule: DEFAULT_PRISM_SETTINGS.effortSliderModule,
      effortMemory: DEFAULT_PRISM_SETTINGS.effortMemory, localeCode: 'en', isDark: true,
      accentTone: 'follow', palette: 'obsidian', ambientIntensity: 1, reduceMotion: true,
    }
    controller.configure(config)
    try {
      const ui = render(<ModelSelect locked={false} available directory={directory} load={vi.fn()} select={select} t={key => key} />)
      controller.attach()
      fireEvent.click(ui.container.querySelector('[data-testid="model-selector-trigger"]')!)
      const panel = ui.container.querySelector<HTMLElement>('[data-model-selector-panel]')!
      expect(panel).not.toBeNull()
      const fallback = panel.querySelector<HTMLElement>('[data-model-native-effort]')!
      expect(fallback.hidden).toBe(true)
      expect(ui.getAllByRole('slider')).toHaveLength(1)
      const slider = ui.getByRole('slider')
      slider.focus()
      fireEvent.keyDown(slider, { key: 'End' })
      await waitFor(() => { expect(directory.getSnapshot().current?.reasoningEffort).toBe('high') })
      expect(select).toHaveBeenCalledWith({ provider: 'deepseek', model: 'deepseek-v4-pro', reasoningEffort: 'high' })
      expect(ui.getByRole('menu')).toBe(panel)
      expect(ui.getByRole('slider')).toBe(slider)
      expect(document.activeElement).toBe(slider)
      fireEvent.keyDown(slider, { key: 'ArrowUp' })
      expect(document.activeElement).toBe(slider)
      controller.configure({ ...config, effortSliderMaterial: 'crystal', effortSliderModule: 'off' })
      expect(fallback.hidden).toBe(false)
      expect(panel.querySelector('[data-effort-slot]')).toBeNull()
      fireEvent.click(ui.getByRole('menuitem', { name: /menu.effort/ }))
      const nativeChoices = [...panel.querySelectorAll('[data-effort-option]')]
      expect(nativeChoices).toHaveLength(2)
      fireEvent.click(nativeChoices[0]!)
      await waitFor(() => { expect(directory.getSnapshot().current?.reasoningEffort).toBe('medium') })
      expect(select).toHaveBeenLastCalledWith({ provider: 'deepseek', model: 'deepseek-v4-pro', reasoningEffort: 'medium' })
    } finally {
      controller.destroy()
    }
  })

  it('orders DSH tiers without moving unknown ids and submits provider default without inventing an id', () => {
    document.body.innerHTML = '<div data-model-selector-root><div data-model-selector-panel><div data-model-native-effort>Native</div></div></div>'
    const root = document.querySelector('[data-model-selector-root]')!
    const selections: ModelSelection[] = []
    root.addEventListener('dsh:prism:select-model', (event) => { selections.push((event as CustomEvent<ModelSelection>).detail) })
    const controller = new EffortSliderController(document)
    controller.attach()
    const snapshot = makeModelSnapshot({
      current: { provider: 'custom', model: 'm' }, effectiveEffort: undefined,
      providerDefaultLabel: '模型默认',
      groups: [{ id: 'custom', name: 'Custom', models: [{ id: 'm', name: 'M', reasoning: {
        efforts: [{ id: 'xhigh', name: 'Extra' }, { id: 'private', name: 'Private' }, { id: 'high', name: 'High' }, { id: 'low', name: 'Low' }, { id: 'max', name: 'Max' }, { id: 'medium', name: 'Medium' }],
      } }] }],
    })
    try {
      document.dispatchEvent(new CustomEvent('dsh:prism:model-state', { detail: snapshot }))
      const track = document.querySelector<HTMLElement>('[role="slider"]')!
      expect(track.getAttribute('aria-valuetext')).toBe('模型默认')
      expect(track.getAttribute('aria-valuemax')).toBe('6')
      const ordered: (string | undefined)[] = []
      for (let i = 0; i < 6; i += 1) {
        fireEvent.keyDown(track, { key: 'ArrowRight' })
        ordered.push(selections.at(-1)?.reasoningEffort)
      }
      expect(ordered).toEqual(['low', 'private', 'medium', 'high', 'xhigh', 'max'])
      fireEvent.keyDown(track, { key: 'Home' })
      expect(selections.at(-1)).toEqual({ provider: 'custom', model: 'm' })
      expect(getRememberedModelEffort('custom', 'm')).toBeUndefined()
      const fallback = document.querySelector<HTMLElement>('[data-model-native-effort]')!
      expect(fallback.hidden).toBe(true)
      controller.configure({ enabled: true, effortSliderModule: 'auto', effortSliderMaterial: 'starfield', effortMemory: 'on', localeCode: 'en', isDark: false, accentTone: 'follow', palette: 'obsidian', ambientIntensity: 1, reduceMotion: true })
      const external = document.createElement('style')
      external.id = 'ag-codex-effort-slider-styles'
      document.head.appendChild(external)
      try {
        document.dispatchEvent(new CustomEvent('dsh:prism:model-state', { detail: snapshot }))
        expect(document.querySelector('[role="slider"]')).toBeNull()
        expect(fallback.hidden).toBe(false)
      } finally { external.remove() }
    } finally { controller.destroy() }
  })

  it('captures dragging and retains the gesture across stale host snapshots until final reconciliation', () => {
    document.body.innerHTML = '<div data-model-selector-root><div data-model-selector-panel></div></div>'
    const controller = new EffortSliderController(document)
    controller.attach()
    try {
      const snapshot = makeModelSnapshot()
      document.dispatchEvent(new CustomEvent('dsh:prism:model-state', { detail: snapshot }))
      const track = document.querySelector<HTMLElement>('[role="slider"]')!
      track.getBoundingClientRect = () => ({ left: 0, top: 0, width: 228, height: 28 } as DOMRect)
      const capture = vi.fn()
      const release = vi.fn()
      track.setPointerCapture = capture
      track.hasPointerCapture = vi.fn(() => true)
      track.releasePointerCapture = release
      fireEvent.pointerDown(track, { button: 0, pointerId: 7, clientX: 214 })
      expect(capture).toHaveBeenCalledWith(7)
      expect(document.activeElement).toBe(track)
      expect(track.getAttribute('aria-valuetext')).toBe('XHigh')
      document.dispatchEvent(new CustomEvent('dsh:prism:model-state', { detail: { ...snapshot, selecting: true } }))
      expect(track.getAttribute('aria-valuetext')).toBe('XHigh')
      expect(getRememberedModelEffort('deepseek', 'deepseek-v4-pro')).toBe('xhigh')
      fireEvent.pointerUp(track, { pointerId: 7 })
      expect(release).toHaveBeenCalledWith(7)
      document.dispatchEvent(new CustomEvent('dsh:prism:model-state', { detail: { ...snapshot, selecting: true } }))
      expect(track.getAttribute('aria-valuetext')).toBe('XHigh')
      document.dispatchEvent(new CustomEvent('dsh:prism:model-state', { detail: { ...snapshot, selecting: false } }))
      expect(track.getAttribute('aria-valuetext')).toBe('Medium')
    } finally { controller.destroy() }
  })

  it('computes detent hysteresis, knob braking, pointer flick release, and 22 starfield particles', () => {
    expect(AG_EFFORT_ORDER).toEqual(['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'])
    expect(EFFORT_PARTICLES).toHaveLength(22)
    expect(pctFromIndex(0, 1)).toBe(0)
    expect(pctFromIndex(1, 4)).toBeCloseTo(1 / 3, 5)
    expect(indexFromPct(0.5, 1)).toBe(0)
    expect(indexFromPct(0.67, 4)).toBe(2)

    expect(detentTargetIndex(0, 0.5, 1)).toBe(0)
    expect(detentTargetIndex(-1, 0.67, 4)).toBe(2)
    expect(detentTargetIndex(1, 0.36, 4)).toBe(1) // within 1/3 hysteresis stays at 1
    expect(detentTargetIndex(1, 0.46, 4)).toBe(2) // past +1/3 advances
    expect(detentTargetIndex(2, 0.54, 4)).toBe(1) // past -1/3 retreats

    expect(knobOffsetOf(0.5)).toBe('calc(14px + (100% - 28px) * 0.5)')
    expect(knobOffsetOf(0.5, Number.NaN)).toBe('calc(14px + (100% - 28px) * 0.5)')

    const st = { x: 0, v: 0, a: 0, target: 1 }
    motionStep(st, 0, motionParamsForMode('full'))
    expect(st.x).toBe(0)
    const nanVel = { x: 0, v: Number.NaN, a: 0, target: 1 }
    motionStep(nanVel, 0.016, motionParamsForMode('full'))
    expect(Number.isFinite(nanVel.v)).toBe(true)
    for (let i = 0; i < 120; i += 1) {
      motionStep(st, 0.016, motionParamsForMode('fast'))
    }
    expect(motionSettled(st, motionParamsForMode('fast'))).toBe(true)
    expect(st.x).toBe(1)

    // Clamping boundaries
    const clampHigh = { x: 0.99, v: 50, a: 0, target: 0.5 }
    motionStep(clampHigh, 0.05, motionParamsForMode('full'))
    const clampLow = { x: 0.01, v: -50, a: 0, target: 0.5 }
    motionStep(clampLow, 0.05, motionParamsForMode('full'))
    const bounceHigh = { x: 0.98, v: 50, a: 0, target: 0.5 }
    motionStep(bounceHigh, 0.05, motionParamsForMode('full'))
    expect(bounceHigh.x).toBeLessThanOrEqual(1)

    expect(decayPointerSpeed(2, 0.01)).toBe(2)
    expect(decayPointerSpeed(2, 0.1)).toBeGreaterThan(0)
    expect(decayPointerSpeed(2, 0.5)).toBe(0)
    expect(decayPointerSpeed(0.0001, 0.08)).toBe(0)
    expect(releaseIndexFor(0.3, 1, 0.02, 4)).toBeGreaterThanOrEqual(1)
    expect(motionParamsForMode('quick').maxSpeed).toBe(1e6)
  })

  it('persists effort slider settings and bounded 64-entry effort memory', () => {
    expect(readEffortSliderSettings()).toEqual({ v: 1, motion: 'fast', ticks: 'highlight' })
    localStorage.setItem(EFFORT_SLIDER_SETTINGS_KEY, '{bad')
    expect(readEffortSliderSettings()).toEqual({ v: 1, motion: 'fast', ticks: 'highlight' })

    const updated = writeEffortSliderSettings({ motion: 'full', ticks: 'dim' })
    expect(updated).toEqual({ v: 1, motion: 'full', ticks: 'dim' })
    expect(readEffortSliderSettings()).toEqual({ v: 1, motion: 'full', ticks: 'dim' })
    expect(resetEffortSliderSettings()).toEqual({ v: 1, motion: 'fast', ticks: 'highlight' })

    localStorage.setItem(EFFORT_MEMORY_KEY, '{corrupt')
    expect(loadEffortMemory()).toEqual({ v: 1, models: {} })
    const many: Record<string, string> = {}
    for (let i = 0; i < 70; i += 1) many[`p/m${i}`] = 'HIGH'
    saveEffortMemory({ v: 1, models: many })
    expect(Object.keys(loadEffortMemory().models).length).toBe(64)

    // >64 entries + non-string/empty-key sanitization in loadEffortMemory
    const dirty: Record<string, unknown> = { '  ': 'high', 'p/badNum': 123, 'p/emptyVal': '   ' }
    for (let i = 0; i < 66; i += 1) dirty[`p/extra${i}`] = 'medium'
    localStorage.setItem(EFFORT_MEMORY_KEY, JSON.stringify({ v: 1, models: dirty }))
    expect(Object.keys(loadEffortMemory().models).length).toBe(64)

    rememberModelEffort('', '', 'low')
    rememberModelEffort('deepseek', 'deepseek-v4-pro', 'xhigh')
    expect(getRememberedModelEffort('', '')).toBeUndefined()
    expect(getRememberedModelEffort('deepseek', 'deepseek-v4-pro')).toBe('xhigh')
  })

  it('mounts EffortSliderController on ModelSelect panel, supports drag/keyboard/starfield/settings/auto-yield/effortMemory', () => {
    const root = document.createElement('div')
    root.setAttribute('data-model-selector-root', '')
    const panel = document.createElement('div')
    panel.setAttribute('data-model-selector-panel', '')
    const pane = document.createElement('div')
    pane.setAttribute('data-model-selector-pane', 'root')
    const section = document.createElement('div')
    section.setAttribute('data-model-selector-effort-section', '')
    pane.appendChild(section)
    panel.appendChild(pane)
    root.appendChild(panel)
    document.body.appendChild(root)

    const selectEvents: Array<Record<string, unknown>> = []
    root.addEventListener('dsh:prism:select-model', (ev) => {
      selectEvents.push((ev as CustomEvent<Record<string, unknown>>).detail)
    })

    const origRaf = globalThis.requestAnimationFrame
    const origCancelRaf = globalThis.cancelAnimationFrame
    const getCtxSpy = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockImplementation(((kind: string) => (kind === '2d' ? createMock2D() : null)) as never)
    let rafBudget = 0
    let rafId = 0
    globalThis.requestAnimationFrame = vi.fn((cb: FrameRequestCallback) => {
      rafId += 1
      if (rafBudget < 4) {
        rafBudget += 1
        cb(performance.now() + 16)
      }
      return rafId
    })
    globalThis.cancelAnimationFrame = vi.fn()

    try {
      const ctrl = new EffortSliderController(document)
      ctrl.attach()
      ctrl.configure({
        enabled: true,
        effortSliderMaterial: 'crystal', effortSliderModule: 'auto',
        effortMemory: 'on',
        localeCode: 'en',
        isDark: true,
        accentTone: 'cobalt',
        palette: 'obsidian',
        ambientIntensity: 0.7,
        reduceMotion: false,
      })

      rememberModelEffort('deepseek', 'deepseek-v4-pro', 'xhigh')
      document.dispatchEvent(new CustomEvent('dsh:prism:model-state', { detail: makeModelSnapshot() }))

      expect(selectEvents).toHaveLength(0)
      expect(getRememberedModelEffort('deepseek', 'deepseek-v4-pro')).toBe('medium')

      // A later, observed model switch may restore that model's remembered effort.
      document.dispatchEvent(new CustomEvent('dsh:prism:model-state', {
        detail: makeModelSnapshot({ current: { provider: 'deepseek', model: 'deepseek-v4-flash' } }),
      }))
      rememberModelEffort('deepseek', 'deepseek-v4-pro', 'xhigh')
      document.dispatchEvent(new CustomEvent('dsh:prism:model-state', { detail: makeModelSnapshot() }))
      expect(selectEvents.some(e => e.reasoningEffort === 'xhigh')).toBe(true)

      const track = panel.querySelector('.ces-track.ag-cs-orch-track') as HTMLElement
      expect(track).not.toBeNull()
      track.getBoundingClientRect = () => ({
        left: 0, top: 0, width: 228, height: 28, right: 228, bottom: 28, x: 0, y: 0, toJSON: () => ({}),
      })

      // Reset RAF budget so startKnobLoop executes frames during drag & keyboard navigation
      rafBudget = 0
      fireEvent.pointerDown(track, { button: 0, clientX: 20, clientY: 14 })
      fireEvent.pointerMove(track, { clientX: 210, clientY: 14 })
      fireEvent.pointerUp(track)
      fireEvent.keyDown(track, { key: 'ArrowRight' })
      fireEvent.keyDown(track, { key: 'ArrowLeft' })
      fireEvent.keyDown(track, { key: 'Home' })
      fireEvent.keyDown(track, { key: 'End' })
      expect(selectEvents.length).toBeGreaterThan(1)

      // Context menu opens slider sub-settings popup; switch to Full motion for 22 stars
      fireEvent.contextMenu(track)
      const popup = panel.querySelector('[data-ces-settings="1"]')!
      expect(popup).not.toBeNull()
      const fullBtn = Array.from(popup.querySelectorAll('button')).find(b => b.textContent === 'Full')!
      fireEvent.click(fullBtn)
      expect(panel.querySelectorAll('.ces-star').length).toBeGreaterThan(0)

      // Toggle ticks hidden -> reset while settings popup remains open
      const hiddenBtn = Array.from(panel.querySelectorAll('.ces-set-btn')).find(b => b.textContent === 'Hidden')!
      fireEvent.click(hiddenBtn)
      expect(panel.querySelector('.ces-ticks')).toBeNull()

      const resetBtn = Array.from(panel.querySelectorAll('.ces-set-btn')).find(b => b.textContent === 'Reset')!
      fireEvent.click(resetBtn)
      expect(readEffortSliderSettings().motion).toBe('fast')

      // Click inside live popup keeps it open; click outside closes it
      const livePopup = panel.querySelector('.ces-set')!
      fireEvent.pointerDown(livePopup)
      expect(panel.querySelector('[data-ces-settings="1"]')).not.toBeNull()
      fireEvent.pointerDown(document.body)
      expect(panel.querySelector('[data-ces-settings="1"]')).toBeNull()

      // Single-effort model renders locked state
      document.dispatchEvent(new CustomEvent('dsh:prism:model-state', {
        detail: makeModelSnapshot({
          current: { provider: 'openai', model: 'gpt-5', reasoningEffort: 'fixed' },
          effectiveEffort: 'fixed',
        }),
      }))
      expect(panel.querySelector('[data-testid="orchestrator-effort-bar"]')).not.toBeNull()

      // effortMemory === 'off' clears memory guard
      ctrl.configure({
        enabled: true,
        effortSliderMaterial: 'crystal', effortSliderModule: 'auto',
        effortMemory: 'off',
        localeCode: 'en',
        isDark: false,
        accentTone: 'follow',
        palette: 'warm',
        ambientIntensity: 0.5,
        reduceMotion: true,
      })
      expect(ctrl.getState().memoryGuardActive).toBe(false)
      expect(ctrl.getState().rememberEffort).toBe(false)

      // External slider triggers auto-yield
      const ext = document.createElement('style')
      ext.id = 'ag-codex-effort-slider-styles'
      document.head.appendChild(ext)
      ctrl.configure({
        enabled: true,
        effortSliderMaterial: 'crystal', effortSliderModule: 'auto',
        effortMemory: 'on',
        localeCode: 'en',
        isDark: true,
        accentTone: 'cobalt',
        palette: 'obsidian',
        ambientIntensity: 0.7,
        reduceMotion: false,
      })
      expect(ctrl.getState().yieldedToExternal).toBe(true)

      // effortSliderModule === 'off' restores native section
      ext.remove()
      ;(window as unknown as Record<string, unknown>).__agCodexEffortSliderInstance = {}
      ctrl.configure({
        enabled: true,
        effortSliderMaterial: 'crystal', effortSliderModule: 'auto',
        effortMemory: 'on',
        localeCode: 'en',
        isDark: true,
        accentTone: 'cobalt',
        palette: 'obsidian',
        ambientIntensity: 0.7,
        reduceMotion: false,
      })
      expect(ctrl.getState().yieldedToExternal).toBe(true)
      delete (window as unknown as Record<string, unknown>).__agCodexEffortSliderInstance

      ctrl.configure({
        enabled: true,
        effortSliderMaterial: 'crystal', effortSliderModule: 'off',
        effortMemory: 'on',
        localeCode: 'en',
        isDark: true,
        accentTone: 'cobalt',
        palette: 'obsidian',
        ambientIntensity: 0.7,
        reduceMotion: false,
      })
      expect(panel.querySelector('.ces-track')).toBeNull()

      // Null/model pane/missing effort edge cases
      document.dispatchEvent(new CustomEvent('dsh:prism:model-state'))
      document.dispatchEvent(new CustomEvent('dsh:prism:model-state', {
        detail: makeModelSnapshot({ pane: 'model' }),
      }))
      expect(panel.querySelector('.ces-track')).toBeNull()
      document.dispatchEvent(new CustomEvent('dsh:prism:model-state', {
        detail: makeModelSnapshot({ current: null }),
      }))
      expect(panel.querySelector('.ces-track')).toBeNull()
      ctrl.configure({
        enabled: true,
        effortSliderMaterial: 'crystal', effortSliderModule: 'auto',
        effortMemory: 'on',
        localeCode: 'en',
        isDark: true,
        accentTone: 'cobalt',
        palette: 'obsidian',
        ambientIntensity: 0.7,
        reduceMotion: false,
      })
      // The integrated model list keeps its reasoning control available.
      document.dispatchEvent(new CustomEvent('dsh:prism:model-state', {
        detail: makeModelSnapshot({ pane: 'model' }),
      }))
      expect(panel.querySelector('.ces-track')).toBeNull()
      document.dispatchEvent(new CustomEvent('dsh:prism:model-state', {
        detail: makeModelSnapshot({
          current: { provider: 'deepseek', model: 'deepseek-v4-pro', reasoningEffort: 'medium' },
        }),
      }))
      // Pointer cancel and non-left pointerdown
      const track2 = panel.querySelector('.ces-track') as HTMLElement
      track2.getBoundingClientRect = () => ({
        left: 0, top: 0, width: 228, height: 28, right: 228, bottom: 28, x: 0, y: 0, toJSON: () => ({}),
      })
      fireEvent.pointerDown(track2, { button: 2, clientX: 20 })
      fireEvent.pointerDown(track2, { button: 0, clientX: 20 })
      fireEvent.pointerCancel(track2)

      // Quick motion commits immediately without RAF and syncs in place while settings popup is open
      fireEvent.contextMenu(track2)
      const quickBtn = panel.querySelectorAll('.ces-set-btn')[1]!
      fireEvent.click(quickBtn)
      fireEvent.keyDown(panel.querySelector('.ces-track')!, { key: 'End' })
      document.dispatchEvent(new CustomEvent('dsh:prism:model-state', {
        detail: makeModelSnapshot({
          current: { provider: 'deepseek', model: 'deepseek-v4-pro', reasoningEffort: 'xhigh' },
          effectiveEffort: 'xhigh',
        }),
      }))
      expect(panel.querySelector('[data-ces-settings="1"]')).not.toBeNull()

      ctrl.destroy()
      expect(ctrl.getState().mountedPrism).toBe(false)
      // Post-destroy events and configure calls are ignored cleanly
      document.dispatchEvent(new CustomEvent('dsh:prism:model-state', { detail: makeModelSnapshot() }))
      ctrl.configure({
        enabled: true,
        effortSliderMaterial: 'crystal', effortSliderModule: 'on',
        effortMemory: 'on',
        localeCode: 'en',
        isDark: true,
        accentTone: 'cobalt',
        palette: 'obsidian',
        ambientIntensity: 0.7,
        reduceMotion: false,
      })

      // Second controller exercising: ArrowUp/ArrowDown/Tab, hover & sub-hysteresis pointermove,
      // pointerup without drag, locked pointerdown, empty efforts, same-model update, syncInPlace loop resume,
      // and pending RAF callbacks cancelled/exiting when destroyed mid-RAF
      const pendingRafs: FrameRequestCallback[] = []
      let pId = 0
      globalThis.requestAnimationFrame = vi.fn((cb: FrameRequestCallback) => {
        pId += 1
        pendingRafs.push(cb)
        return pId
      })
      const ctrl2 = new EffortSliderController(document)
      ctrl2.attach()
      ctrl2.configure({
        enabled: true,
        effortSliderMaterial: 'crystal', effortSliderModule: 'on',
        effortMemory: 'on',
        localeCode: 'en',
        isDark: true,
        accentTone: 'cobalt',
        palette: 'obsidian',
        ambientIntensity: 0.7,
        reduceMotion: false,
      })
      writeEffortSliderSettings({ motion: 'fast', ticks: 'dim' })
      rememberModelEffort('deepseek', 'deepseek-v4-pro', 'low')
      // Locked === true prevents automatic remembered restore
      document.dispatchEvent(new CustomEvent('dsh:prism:model-state', {
        detail: makeModelSnapshot({
          locked: true,
          current: { provider: 'deepseek', model: 'deepseek-v4-pro', reasoningEffort: 'high' },
          effectiveEffort: 'high',
        }),
      }))
      const tLock = panel.querySelector('.ces-track') as HTMLElement
      tLock.getBoundingClientRect = () => ({
        left: 0, top: 0, width: 228, height: 28, right: 228, bottom: 28, x: 0, y: 0, toJSON: () => ({}),
      })
      fireEvent.pointerDown(tLock, { button: 0, clientX: 20 }) // locked -> no-op
      // Unlock and test hover move, pointerup without drag, sub-hysteresis drag, ArrowUp/ArrowDown/Tab, same-effort commit
      document.dispatchEvent(new CustomEvent('dsh:prism:model-state', {
        detail: makeModelSnapshot({
          locked: false,
          current: { provider: 'deepseek', model: 'deepseek-v4-pro', reasoningEffort: 'high' },
          effectiveEffort: 'high',
        }),
      }))
      fireEvent.pointerMove(tLock, { clientX: 50, clientY: 14 }) // !dragging hover
      fireEvent.pointerUp(tLock) // !dragging finishDrag
      fireEvent.pointerDown(tLock, { button: 0, clientX: 148, clientY: 14 }) // snapped === curIdx (high=2)
      fireEvent.pointerMove(tLock, { clientX: 150, clientY: 14 }) // sub-hysteresis stay at 2
      fireEvent.pointerUp(tLock)
      fireEvent.keyDown(tLock, { key: 'ArrowUp' }) // -> xhigh
      fireEvent.keyDown(tLock, { key: 'ArrowDown' }) // -> high
      fireEvent.keyDown(tLock, { key: 'Tab' }) // unrelated key
      fireEvent.keyDown(tLock, { key: 'ArrowUp' }) // commit xhigh
      // Drain RAFs to settle so knobRaf becomes 0
      let nowT = performance.now()
      for (let i = 0; i < 100 && pendingRafs.length > 0; i += 1) {
        nowT += 16
        const batch = pendingRafs.splice(0, pendingRafs.length)
        for (const cb of batch) cb(nowT)
      }
      // Switch effort via model-state while knobRaf === 0 & !motionSettled -> syncInPlace resumes startKnobLoop
      document.dispatchEvent(new CustomEvent('dsh:prism:model-state', {
        detail: makeModelSnapshot({
          locked: false,
          current: { provider: 'deepseek', model: 'deepseek-v4-pro', reasoningEffort: 'low' },
          effectiveEffort: 'low',
        }),
      }))
      expect(pendingRafs.length).toBeGreaterThan(0)
      // Step once while live to run crystalHandle.step(dt) + re-queue, test hidden exit, then destroy mid-RAF
      nowT += 16
      const liveBatch = pendingRafs.splice(0, pendingRafs.length)
      for (const cb of liveBatch) cb(nowT)
      expect(pendingRafs.length).toBeGreaterThan(0)
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
      nowT += 16
      const hiddenBatch = pendingRafs.splice(0, pendingRafs.length)
      for (const cb of hiddenBatch) cb(nowT)
      delete (document as unknown as { hidden?: boolean }).hidden
      // Re-wake and destroy mid-RAF, then fire stale queued RAF callbacks to cover destroyed/!isConnected exits
      document.dispatchEvent(new CustomEvent('dsh:prism:model-state', {
        detail: makeModelSnapshot({
          locked: false,
          current: { provider: 'deepseek', model: 'deepseek-v4-pro', reasoningEffort: 'high' },
          effectiveEffort: 'high',
        }),
      }))
      const stale = pendingRafs.splice(0, pendingRafs.length)
      ctrl2.destroy()
      for (const cb of stale) cb(performance.now() + 32)

      // Destroy triggered from earlier listener during dispatch exercises `if (this.destroyed) return` inside onModelState
      const ctrlDestroyRace = new EffortSliderController(document)
      const raceKill = (): void => { ctrlDestroyRace.destroy() }
      document.addEventListener('dsh:prism:model-state', raceKill)
      ctrlDestroyRace.attach()
      document.dispatchEvent(new CustomEvent('dsh:prism:model-state', { detail: makeModelSnapshot() }))
      document.removeEventListener('dsh:prism:model-state', raceKill)

      // Model with empty reasoning.efforts + undefined effectiveEffort (first switch & same-model repeat)
      const ctrl3 = new EffortSliderController(document)
      ctrl3.attach()
      ctrl3.configure({
        enabled: true,
        effortSliderMaterial: 'crystal', effortSliderModule: 'on',
        effortMemory: 'on',
        localeCode: 'en',
        isDark: true,
        accentTone: 'cobalt',
        palette: 'obsidian',
        ambientIntensity: 0.7,
        reduceMotion: false,
      })
      const noEffortSnap = makeModelSnapshot({
        current: { provider: 'custom', model: 'no-eff', reasoningEffort: 'none' },
        groups: [{ id: 'custom', name: 'Custom', models: [{ id: 'no-eff', name: 'NoEffort' }] }],
      })
      document.dispatchEvent(new CustomEvent('dsh:prism:model-state', { detail: noEffortSnap }))
      expect(ctrl3.getState().mountedPrism).toBe(false)
      // Switch to unknown-remembered model with effectiveEffort: undefined, then same model again with effectiveEffort: undefined
      const undefEffortSnap = makeModelSnapshot({
        current: { provider: 'deepseek', model: 'deepseek-v4-flash', reasoningEffort: 'medium' },
        effectiveEffort: undefined,
      })
      localStorage.removeItem(EFFORT_MEMORY_KEY)
      document.dispatchEvent(new CustomEvent('dsh:prism:model-state', { detail: undefEffortSnap }))
      document.dispatchEvent(new CustomEvent('dsh:prism:model-state', { detail: undefEffortSnap }))
      ctrl3.destroy()
    } finally {
      getCtxSpy.mockRestore()
      globalThis.requestAnimationFrame = origRaf
      globalThis.cancelAnimationFrame = origCancelRaf
    }
  })
})
