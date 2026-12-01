// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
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
import { mountPeriodicKeyboard3D, type PeriodicKeyboardState } from '../src/client/runtime/periodic-picker-gl.ts'
import { buildPeriodicKeycapGeometry, buildPeriodicChassisGeometry, buildPeriodicSwitchGeometry, createPeriodicKeyboardProjection } from '../src/client/runtime/periodic-keycap-geometry.ts'
import { PrismFrameClock, subscribePrismFrames } from '../src/client/runtime/frame-clock.ts'
import {
  PERIODIC_HIDDEN_RECLAIM_MS,
  PERIODIC_LONG_PRESS_MS,
  PERIODIC_STANDBY_RECLAIM_MS,
  PeriodicModelPickerHost,
} from '../src/client/ui/PeriodicModelPicker.tsx'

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

function createMockGl(failProgram = false) {
  let loc = 0
  const uniforms = new Map<string, readonly number[]>()
  const draws: { first: number; count: number; uniforms: Record<string, readonly number[]> }[] = []
  const recordUniform = (location: unknown, ...values: unknown[]) => {
    uniforms.set((location as { name: string }).name, values as number[])
  }
  return {
    draws,
    VERTEX_SHADER: 0x8b31,
    FRAGMENT_SHADER: 0x8b30,
    COMPILE_STATUS: 0x8b81,
    LINK_STATUS: 0x8b82,
    ARRAY_BUFFER: 0x8892,
    STATIC_DRAW: 0x88e4,
    FLOAT: 0x1406,
    TRIANGLES: 0x0004,
    DEPTH_TEST: 0x0b71,
    COLOR_BUFFER_BIT: 0x4000,
    DEPTH_BUFFER_BIT: 0x0100,
    MAX_TEXTURE_SIZE: 0x0d33,
    TEXTURE0: 0x84c0,
    TEXTURE_2D: 0x0de1,
    createShader: vi.fn(() => ({})),
    shaderSource: vi.fn(),
    compileShader: vi.fn(),
    getShaderParameter: vi.fn(() => true),
    deleteShader: vi.fn(),
    createProgram: vi.fn(() => (failProgram ? null : {})),
    attachShader: vi.fn(),
    linkProgram: vi.fn(),
    getProgramParameter: vi.fn(() => !failProgram),
    deleteProgram: vi.fn(),
    createBuffer: vi.fn(() => ({})),
    bindBuffer: vi.fn(),
    bufferData: vi.fn<(...args: unknown[]) => void>(),
    getAttribLocation: vi.fn(() => 0),
    enableVertexAttribArray: vi.fn(),
    vertexAttribPointer: vi.fn<(...args: unknown[]) => void>(),
    useProgram: vi.fn(),
    getUniformLocation: vi.fn((_program: unknown, name: string) => ({ id: ++loc, name })),
    uniform2f: vi.fn(recordUniform),
    uniform1f: vi.fn<(...args: unknown[]) => void>(recordUniform),
    uniform3f: vi.fn<(...args: unknown[]) => void>(recordUniform),
    uniform1i: vi.fn(),
    uniformMatrix4fv: vi.fn(),
    createTexture: vi.fn(() => ({})),
    deleteTexture: vi.fn(),
    bindTexture: vi.fn(),
    texParameteri: vi.fn(),
    texImage2D: vi.fn(),
    activeTexture: vi.fn(),
    getParameter: vi.fn(() => 4096),
    clear: vi.fn(),
    clearColor: vi.fn(),
    enable: vi.fn(),
    viewport: vi.fn(),
    drawArrays: vi.fn((_mode: number, first: number, count: number) => {
      draws.push({ first, count, uniforms: Object.fromEntries(uniforms) })
    }),
    deleteBuffer: vi.fn(),
    getExtension: vi.fn(() => ({ loseContext: vi.fn() })),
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

describe('Feature #18 periodic-picker-gl & PeriodicModelPickerHost', () => {
  it.each([false, true])('updates a settled keyboard on density changes with reduced motion %s', (reduceMotion) => {
    vi.stubGlobal('devicePixelRatio', 1)
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => createMock2D()) as never)
    const canvas = document.createElement('canvas')
    Object.defineProperties(canvas, {
      clientWidth: { value: 560 }, clientHeight: { value: 170 },
    })
    const handle = mountPeriodicKeyboard3D(canvas, {
      force2D: true, reduceMotion,
      getState: () => ({
        isDark: true, accentTone: 'follow', tiltX: 0, tiltY: 0,
        keycaps: [{ id: 'test', symbol: 'T', label: 'Test', active: true, depressed: false }],
      }),
    })
    try {
      handle.render()
      expect([canvas.width, canvas.height]).toEqual([560, 170])
      const drawCount = handle.getDebugState().drawCount
      vi.stubGlobal('devicePixelRatio', 2)
      window.dispatchEvent(new Event('resize'))
      expect([canvas.width, canvas.height]).toEqual([1120, 340])
      expect(handle.getDebugState().drawCount).toBe(drawCount + 1)

      handle.reclaim()
      vi.stubGlobal('devicePixelRatio', 1)
      window.dispatchEvent(new Event('resize'))
      expect([canvas.width, canvas.height]).toEqual([0, 0])
      handle.wake()
      expect([canvas.width, canvas.height]).toEqual([560, 170])
      handle.dispose()
      vi.stubGlobal('devicePixelRatio', 2)
      window.dispatchEvent(new Event('resize'))
      expect([canvas.width, canvas.height]).toEqual([0, 0])
    } finally {
      handle.dispose()
      vi.unstubAllGlobals()
    }
  })

  it('shares the resident scheduler with a separately materialized renderer and stops only its own task', async () => {
    const gl = createMockGl()
    const context2d = createMock2D()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) => kind === 'webgl2' ? gl : context2d) as never)
    const pending = new Map<number, FrameRequestCallback>()
    let id = 0
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      pending.set(++id, callback)
      return id
    })
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((frameId) => { pending.delete(frameId) })
    const resident = subscribePrismFrames(window, {
      clock: new PrismFrameClock(), targetFps: () => 'native', onFrame: () => true,
    })
    // Resetting the module cache reproduces the private copies in independent factory bundles.
    vi.resetModules()
    const deferred = await import('../src/client/runtime/periodic-picker-gl.ts')
    expect(deferred.mountPeriodicKeyboard3D).not.toBe(mountPeriodicKeyboard3D)
    const schedule = vi.fn(subscribePrismFrames)
    let active = false
    const handle = deferred.mountPeriodicKeyboard3D(document.createElement('canvas'), {
      subscribeFrames: schedule,
      getState: () => ({
        isDark: true, accentTone: 'follow', tiltX: 0, tiltY: 0,
        keycaps: [{ id: 'test', symbol: 'T', label: 'Test', active, depressed: false }],
      }),
    })
    try {
      handle.render()
      active = true
      handle.render()
      expect(schedule).toHaveBeenCalledTimes(1)
      expect(pending.size).toBe(1)
      const [frameId, callback] = [...pending][0]!
      pending.delete(frameId)
      callback(16)
      expect(pending.size).toBe(1)
      handle.reclaim()
      expect(resident.active).toBe(true)
      expect(pending.size).toBe(1)
      handle.wake()
      active = false
      handle.render()
      expect(schedule).toHaveBeenCalledTimes(2)
      expect(pending.size).toBe(1)
      handle.dispose()
      expect(resident.active).toBe(true)
    } finally {
      handle.dispose()
      resident.stop()
    }
    expect(pending.size).toBe(0)
  })

  it('supports WebGL2 rendering, context lost/restored fallback, and reclaim/wake/dispose', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => createMock2D()) as never)
    const canvas = document.createElement('canvas')
    canvas.width = 560
    canvas.height = 108
    const glMock = createMockGl(false)
    const mock2d = createMock2D()
    canvas.getContext = ((kind: string) => {
      if (kind === 'webgl2') return glMock as unknown as WebGL2RenderingContext
      return mock2d as unknown as CanvasRenderingContext2D
    }) as never

    let isDark = true
    let glAccent = 'cobalt'
    const handle = mountPeriodicKeyboard3D(canvas, {
      getState: () => ({
        isDark,
        accentTone: glAccent,
        tiltX: 0.2,
        tiltY: -0.1,
        keycaps: [
          { id: '1', symbol: 'Df', label: 'Flash', active: true, depressed: true },
          { id: '2', symbol: 'Dp', label: 'Pro', active: false, depressed: false },
        ],
      }),
    })

    expect(handle.getDebugState().rendererMode).toBe('webgl2')
    for (const nextAccent of ['cobalt', 'iris', 'amber', 'mono'] as const) {
      glAccent = nextAccent
      handle.render(0.016)
    }
    expect(glMock.drawArrays).toHaveBeenCalledTimes(12)

    canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }))
    expect(handle.getDebugState().rendererMode).toBe('2d')
    isDark = false
    handle.render(0.016)
    expect(mock2d.fillText).toHaveBeenCalled()

    canvas.dispatchEvent(new Event('webglcontextrestored'))
    expect(handle.getDebugState().rendererMode).toBe('webgl2')

    handle.reclaim()
    handle.reclaim()
    expect(handle.getDebugState().reclaimed).toBe(true)
    handle.render(0.016)
    canvas.dispatchEvent(new Event('webglcontextrestored'))
    handle.wake()
    handle.wake()
    expect(handle.getDebugState().reclaimed).toBe(false)
    handle.dispose()

    // Sibling-2D fallback when canvas is locked by WebGL2 and direct getContext('2d') returns null
    const wrap = document.createElement('div')
    const sibTarget = document.createElement('canvas')
    wrap.appendChild(sibTarget)
    document.body.appendChild(wrap)
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => mock2d) as never)
    sibTarget.getContext = ((kind: string) => (kind === 'webgl2' ? createMockGl(true) : null) as never) as never
    let fbAccent = 'iris'
    const sibHandle = mountPeriodicKeyboard3D(sibTarget, {
      reduceMotion: true,
      getState: () => ({
        isDark: true,
        accentTone: fbAccent,
        tiltX: 0.1,
        tiltY: -0.1,
        keycaps: [{ id: '1', symbol: 'Df', label: 'Flash', active: true, depressed: false }],
      }),
    })
    expect(sibHandle.getDebugState().rendererMode).toBe('2d')
    expect(wrap.querySelector('[data-periodic-gl-fallback="1"]')).not.toBeNull()
    fbAccent = 'mono'
    sibHandle.render(0.016)
    sibHandle.dispose()
    expect(wrap.querySelector('[data-periodic-gl-fallback="1"]')).toBeNull()
    vi.restoreAllMocks()

    // Fallback on force2D & throwing getContext
    const failCanvas = document.createElement('canvas')
    failCanvas.getContext = ((kind: string) => {
      if (kind === 'webgl2') throw new Error('boom')
      return mock2d as never
    }) as never
    const fb = mountPeriodicKeyboard3D(failCanvas, {
      force2D: false,
      getState: () => ({ isDark: false, accentTone: 'amber', tiltX: 0, tiltY: 0, keycaps: [] }),
    })
    expect(fb.getDebugState().rendererMode).toBe('2d')
    fb.dispose()

    // Explicit force2D + WebGL2 render with no active keycap + compileKeyboardProgram failures + detached ensureSibling2D
    const cForce2D = document.createElement('canvas')
    cForce2D.getContext = ((kind: string) => (kind === '2d' ? mock2d : glMock)) as never
    const hForce2D = mountPeriodicKeyboard3D(cForce2D, {
      force2D: true,
      getState: () => ({ isDark: true, accentTone: 'cobalt', tiltX: 0, tiltY: 0, keycaps: [] }),
    })
    expect(hForce2D.getDebugState().rendererMode).toBe('2d')
    hForce2D.dispose()

    const cNoActive = document.createElement('canvas')
    cNoActive.getContext = ((kind: string) => (kind === 'webgl2' ? glMock : mock2d)) as never
    const hNoActive = mountPeriodicKeyboard3D(cNoActive, {
      getState: () => ({ isDark: true, accentTone: 'cobalt', tiltX: 0, tiltY: 0, keycaps: [] }),
    })
    hNoActive.render(0.016)
    hNoActive.dispose()

    const failConfigs: Array<(gl: Record<string, unknown>) => void> = [
      (gl) => { gl.createShader = vi.fn(() => null) },
      (gl) => {
        let n = 0
        gl.createShader = vi.fn(() => { n += 1; return n === 1 ? {} : null })
      },
      (gl) => {
        let n = 0
        gl.createShader = vi.fn(() => { n += 1; return n === 1 ? null : {} })
      },
      (gl) => { gl.getShaderParameter = vi.fn(() => false) },
      (gl) => { gl.getProgramParameter = vi.fn(() => false) },
    ]
    for (const mut of failConfigs) {
      const fgl = createMockGl(false) as unknown as Record<string, unknown>
      mut(fgl)
      const fc = document.createElement('canvas')
      fc.getContext = ((kind: string) => (kind === 'webgl2' ? fgl : null)) as never
      // Detached fc (parentElement === null) also exercises ensureSibling2D returning null
      const fh = mountPeriodicKeyboard3D(fc, {
        getState: () => ({ isDark: true, accentTone: 'cobalt', tiltX: 0, tiltY: 0, keycaps: [] }),
      })
      expect(fh.getDebugState().rendererMode).toBe('2d')
      fh.dispose()
    }

    // Double webglcontextlost on sibling-2D with width/height=0 covers ctx2d !== null fast path & || 560/108 fallback
    const p2Wrap = document.createElement('div')
    const p2Canvas = document.createElement('canvas')
    p2Canvas.width = 0
    p2Canvas.height = 0
    p2Wrap.appendChild(p2Canvas)
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => mock2d) as never)
    p2Canvas.getContext = ((kind: string) => (kind === 'webgl2' ? createMockGl(false) : null)) as never
    const hDoubleLost = mountPeriodicKeyboard3D(p2Canvas, {
      getState: () => ({ isDark: true, accentTone: 'cobalt', tiltX: 0, tiltY: 0, keycaps: [] }),
    })
    p2Canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }))
    p2Canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }))
    hDoubleLost.dispose()
    vi.restoreAllMocks()
  })

  it('draws the uploaded optical switch material ranges at fixed bed dimensions across effort travel', () => {
    const gl = createMockGl()
    const context2d = createMock2D()
    const frames = vi.spyOn(window, 'requestAnimationFrame')
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) => kind === 'webgl2' ? gl : context2d) as never)
    let state: PeriodicKeyboardState = {
      isDark: false, material: 'crystal', accentTone: 'cobalt', tiltX: 0, tiltY: 0,
      keycaps: [{ id: 'native-model', symbol: 'Df', label: 'Native model', active: true, depressed: false, effort: 0 }],
    }
    const handle = mountPeriodicKeyboard3D(document.createElement('canvas'), { reduceMotion: true, getState: () => state })
    try {
      handle.render()
      const keycap = buildPeriodicKeycapGeometry()
      const chassis = buildPeriodicChassisGeometry()
      const keySwitch = buildPeriodicSwitchGeometry()
      const uploaded = gl.bufferData.mock.calls[0]![1] as Float32Array
      const switchFirst = keycap.vertexCount + chassis.vertexCount
      const switchDraws = gl.draws.filter(draw => draw.uniforms.u_plate![0]! >= 2)
      expect(switchDraws.map(draw => draw.uniforms.u_plate![0])).toEqual([2, 3, 4, 5, 6])
      expect(switchDraws.map(draw => draw.uniforms.u_roughness![0])).toEqual([0.50, 0.18, 0.06, 0.06, 0.04])
      keySwitch.ranges.forEach((range, index) => {
        const draw = switchDraws[index]!
        expect([draw.first, draw.count]).toEqual([switchFirst + range.first, range.count])
        expect(uploaded.slice(draw.first * 8, (draw.first + draw.count) * 8))
          .toEqual(keySwitch.vertices.slice(range.first * 8, (range.first + range.count) * 8))
        expect(draw.uniforms.u_scale).toEqual([1, 1, 1])
        expect(draw.uniforms.u_offset).toEqual([0, -0.06, 0])
      })
      const dimensions = switchDraws.map(draw => [draw.first, draw.count, draw.uniforms.u_offset, draw.uniforms.u_scale])
      expect(gl.draws.at(-1)?.uniforms.u_offset![1]).toBeCloseTo(0.40)
      gl.draws.length = 0
      state = { ...state, keycaps: state.keycaps.map(cap => ({ ...cap, effort: 1 })) }
      handle.render()
      expect(gl.draws.filter(draw => draw.uniforms.u_plate![0]! >= 2)
        .map(draw => [draw.first, draw.count, draw.uniforms.u_offset, draw.uniforms.u_scale])).toEqual(dimensions)
      expect(gl.draws.at(-1)?.uniforms.u_offset![1]).toBeCloseTo(1.06)
      expect(gl.bufferData).toHaveBeenCalledTimes(1)
      expect(gl.texImage2D).toHaveBeenCalledTimes(1)
      expect(frames).not.toHaveBeenCalled()
    } finally {
      handle.dispose()
    }
  })

  it.each([false, true])('binds cap regions, lens edge/core and chassis material tuples in actual draws, dark=$0', (isDark) => {
    const gl = createMockGl()
    const context2d = createMock2D()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) => kind === 'webgl2' ? gl : context2d) as never)
    const handle = mountPeriodicKeyboard3D(document.createElement('canvas'), {
      reduceMotion: true,
      getState: () => ({ isDark, material: isDark ? 'obsidian' : 'crystal', accentTone: 'cobalt', tiltX: 0, tiltY: 0,
        keycaps: [{ id: 'native-model', symbol: 'Df', label: 'Native model', active: true, depressed: false }] }),
    })
    try {
      handle.render()
      const uploaded = gl.bufferData.mock.calls[0]![1] as Float32Array
      const cap = gl.draws.find(draw => draw.uniforms.u_plate![0] === 0)!
      const chassis = gl.draws.find(draw => draw.uniforms.u_plate![0] === 1)!
      const lens = gl.draws.find(draw => draw.uniforms.u_plate![0] === 4)!
      expect(chassis.uniforms.u_chassisRoughness).toEqual([0.42, isDark ? 0.26 : 0.24, isDark ? 0.10 : 0.15])
      expect(chassis.uniforms.u_chassisMetallic).toEqual([0.66, isDark ? 0.87 : 0.89, isDark ? 0.96 : 0.94])
      expect(lens.uniforms.u_lensProfile).toEqual(buildPeriodicSwitchGeometry().lensProfile)
      expect(lens.uniforms.u_base).toEqual(isDark ? [0.26, 0.31, 0.39] : [0.40, 0.45, 0.54])
      const edge = lens.uniforms.u_lensEdge!, core = lens.uniforms.u_lensCore!
      expect(edge[2]! - edge[0]!).toBeGreaterThan(core[2]! - core[0]!)
      expect(core.every((channel, index) => channel > edge[index]!)).toBe(true)
      expect(edge[0]).toBeCloseTo(0.316)
      expect(core[0]).toBeCloseTo(0.538)
      const dish = cap.uniforms.u_heroBase!, skirt = cap.uniforms.u_heroSkirt!
      expect(skirt).not.toEqual(dish)
      expect(skirt[2]! - skirt[0]!).toBeGreaterThan(dish[2]! - dish[0]!)
      if (!isDark) {
        expect(Math.min(...dish)).toBeGreaterThan(0.94)
        expect(skirt[0]).toBeGreaterThan(0.70)
        expect(skirt[0]).toBeLessThan(dish[0]!)
      }
      const chassisRegions = new Set<number>(), capRegions = new Set<number>()
      for (let vertex = chassis.first; vertex < chassis.first + chassis.count; vertex++) {
        expect(uploaded[vertex * 8 + 6]).toBe(-1)
        chassisRegions.add(uploaded[vertex * 8 + 7]! + 1)
      }
      for (let vertex = cap.first; vertex < cap.first + cap.count; vertex++) {
        capRegions.add(uploaded[vertex * 8 + 6]! < 0 ? uploaded[vertex * 8 + 7]! + 1 : 1)
      }
      expect([...chassisRegions].sort()).toEqual([0, 0.5, 1])
      expect([...capRegions].sort()).toEqual([0, expect.closeTo(0.18), 0.5, 1])
      expect(gl.draws.filter(draw => draw.uniforms.u_plate![0]! >= 2)).toHaveLength(5)
      expect(gl.createBuffer).toHaveBeenCalledTimes(1)
      expect(gl.createTexture).toHaveBeenCalledTimes(1)
      expect(gl.createProgram).toHaveBeenCalledTimes(1)
      expect(gl.draws.every(draw => draw.uniforms.u_lensProfile![1]! > 0)).toBe(true)
    } finally {
      handle.dispose()
    }
    expect(gl.deleteBuffer).toHaveBeenCalledTimes(1)
    expect(gl.deleteTexture).toHaveBeenCalledTimes(1)
    expect(gl.deleteProgram).toHaveBeenCalledTimes(1)
  })

  it('keeps hover, selection and physical lift independent and clears retired switch energy', () => {
    const gl = createMockGl()
    const context2d = createMock2D()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) => kind === 'webgl2' ? gl : context2d) as never)
    let state: PeriodicKeyboardState = {
      isDark: false, material: 'crystal', accentTone: 'cobalt', tiltX: 0, tiltY: 0,
      keycaps: [
        { id: 'hovered', symbol: 'A', label: 'Hovered', active: false, hovered: true, depressed: false },
        { id: 'selected', symbol: 'B', label: 'Selected', active: true, depressed: false, effort: 0 },
      ],
    }
    const handle = mountPeriodicKeyboard3D(document.createElement('canvas'), { reduceMotion: true, getState: () => state })
    const caps = () => gl.draws.filter(draw => draw.uniforms.u_plate![0] === 0)
    try {
      handle.render()
      expect(caps().map(draw => [draw.uniforms.u_active![0], draw.uniforms.u_hover![0], draw.uniforms.u_keyLift![0]]))
        .toEqual([[0, 1, 0.08], [1, 0, 0.40]])
      expect(caps()[1]?.uniforms.u_heroBase).toEqual([0.945, 0.957, 0.976])
      expect(caps()[1]?.uniforms.u_base).toEqual([0.980, 0.984, 0.992])
      expect(caps()[1]?.uniforms.u_base).not.toEqual(caps()[1]?.uniforms.u_accent)
      expect(gl.draws.filter(draw => draw.uniforms.u_plate![0]! >= 2 && draw.uniforms.u_offset![0] === -0.5)
        .every(draw => draw.uniforms.u_active![0] === 0 && draw.uniforms.u_keyLift![0] === 0.08)).toBe(true)
      gl.draws.length = 0
      state = { ...state, keycaps: state.keycaps.map(cap => ({ ...cap, depressed: cap.active })) }
      handle.render()
      expect(caps()[1]?.uniforms.u_active).toEqual([1])
      expect(caps()[1]?.uniforms.u_keyLift).toEqual([0])
      expect(caps()[1]?.uniforms.u_offset![1]).toBe(-0.11)
      expect(gl.draws.every(draw => draw.uniforms.u_lift![0] === 0)).toBe(true)
      expect(gl.draws.filter(draw => draw.uniforms.u_plate![0]! >= 2 && draw.uniforms.u_offset![0] === 0.5)).toHaveLength(0)
      gl.draws.length = 0
      state = { ...state, isDark: true,
        keycaps: state.keycaps.map((cap, index) => ({ ...cap, active: index === 0, hovered: false, depressed: false })) }
      handle.render()
      expect(caps().map(draw => [draw.uniforms.u_active![0], draw.uniforms.u_hover![0], draw.uniforms.u_keyLift![0]]))
        .toEqual([[1, 0, 0.40], [0, 0, 0]])
      expect(caps()[0]?.uniforms.u_heroBase).toEqual([0.110, 0.141, 0.204])
      expect(caps()[0]?.uniforms.u_light).toEqual([0])
      expect(gl.draws.filter(draw => draw.uniforms.u_plate![0]! >= 2)
        .every(draw => draw.uniforms.u_offset![0] === -0.5 && draw.uniforms.u_active![0] === 1)).toBe(true)
      gl.draws.length = 0
      state = { ...state, keycaps: state.keycaps.map(cap => ({ ...cap, active: false })) }
      handle.render()
      expect(gl.draws.every(draw => draw.uniforms.u_lift![0] === 0)).toBe(true)
      expect(gl.draws[0]?.uniforms.u_selected).toEqual([-100, -100])
    } finally {
      handle.dispose()
    }
  })

  it('uses the current settling pose for switch illumination without stretching its static geometry', () => {
    const gl = createMockGl()
    const context2d = createMock2D()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) => kind === 'webgl2' ? gl : context2d) as never)
    const stop = vi.fn()
    const schedule = vi.fn<typeof subscribePrismFrames>(() => ({ active: true, stop }))
    let active = false
    const handle = mountPeriodicKeyboard3D(document.createElement('canvas'), {
      subscribeFrames: schedule,
      getState: () => ({ isDark: false, material: 'crystal', accentTone: 'follow', tiltX: 0, tiltY: 0,
        keycaps: [{ id: 'model', symbol: 'M', label: 'Model', active, depressed: false }] }),
    })
    try {
      handle.render()
      active = true
      gl.draws.length = 0
      handle.render(0.016)
      const cap = gl.draws.at(-1)!
      const lift = cap.uniforms.u_keyLift![0]!
      expect(lift).toBeGreaterThan(0.025)
      expect(lift).toBeLessThan(0.40)
      expect(gl.draws.every(draw => draw.uniforms.u_lift![0] === lift)).toBe(true)
      expect(gl.draws.filter(draw => draw.uniforms.u_plate![0]! >= 2).every(draw => draw.uniforms.u_scale!.join(',') === '1,1,1')).toBe(true)
      expect(schedule).toHaveBeenCalledTimes(1)
    } finally {
      handle.dispose()
    }
    expect(stop).toHaveBeenCalledTimes(1)
  })

  it.each([
    { accentTone: 'mono', material: 'warm' as const, stemTop: [0.89, 0.91, 0.94] },
    { accentTone: 'follow', material: 'warm' as const, stemTop: [1.0, 0.76, 0.28] },
    { accentTone: 'cobalt', material: 'warm' as const, stemTop: [0.404, 0.910, 0.976] },
    { accentTone: 'iris', material: 'crystal' as const, stemTop: [0.75, 0.52, 0.99] },
  ])('keeps the $accentTone optical spectrum independent from the $material cap finish', ({ accentTone, material, stemTop }) => {
    const gl = createMockGl()
    const context2d = createMock2D()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) => kind === 'webgl2' ? gl : context2d) as never)
    const handle = mountPeriodicKeyboard3D(document.createElement('canvas'), {
      reduceMotion: true,
      getState: () => ({ isDark: true, material, accentTone, tiltX: 0, tiltY: 0,
        keycaps: [{ id: 'model', symbol: 'M', label: 'Model', active: true, depressed: false }] }),
    })
    try {
      handle.render()
      expect(gl.draws.filter(draw => draw.uniforms.u_plate![0]! >= 2)).toHaveLength(5)
      expect(gl.draws.every(draw => draw.uniforms.u_stemTop!.join(',') === stemTop.join(','))).toBe(true)
    } finally {
      handle.dispose()
    }
  })

  it('uploads real geometry, draws every model without inventing selection, and releases all objects once', () => {
    const gl = createMockGl()
    const context2d = createMock2D()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) => kind === 'webgl2' ? gl : context2d) as never)
    const canvas = document.createElement('canvas')
    let state: PeriodicKeyboardState = {
      isDark: true, material: 'warm', accentTone: 'follow', tiltX: 0, tiltY: 0,
      keycaps: Array.from({ length: 7 }, (_, index) => ({ id: String(index), symbol: `M${String(index)}`, label: String(index), active: false, depressed: false })),
    }
    const handle = mountPeriodicKeyboard3D(canvas, { reduceMotion: true, getState: () => state })
    handle.render()
    const uploaded = gl.bufferData.mock.calls[0]![1] as Float32Array
    expect(uploaded.length).toBeGreaterThan(8000)
    expect(gl.vertexAttribPointer.mock.calls.map(call => call.slice(1))).toEqual([
      [3, gl.FLOAT, false, 32, 0], [3, gl.FLOAT, false, 32, 12], [2, gl.FLOAT, false, 32, 24],
    ])
    expect(gl.drawArrays).toHaveBeenCalledTimes(8)
    expect(gl.draws.filter(draw => draw.uniforms.u_plate![0] === 0)
      .every(draw => draw.count === buildPeriodicKeycapGeometry().outerVertexCount)).toBe(true)
    expect(gl.uniformMatrix4fv).toHaveBeenCalled()
    expect(gl.uniform1f.mock.calls.filter(([location]) => (location as { name: string }).name === 'u_active').every(([, value]) => value === 0)).toBe(true)
    const projection = createPeriodicKeyboardProjection(7, 560 / 170)
    const [x, , z] = projection.centers[6]!
    const m = projection.matrix
    const y = 0.54
    const w = m[3] * x + m[7] * y + m[11] * z + m[15]
    const px = (1 + (m[0] * x + m[4] * y + m[8] * z + m[12]) / w) * 280
    const py = (1 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w) * 85
    expect(handle.pickKey(px, py)).toBe('6')
    expect(handle.pickKey(-100, -100)).toBeNull()
    expect(gl.uniform1f.mock.calls.filter(([location]) => (location as { name: string }).name === 'u_plate').some(([, value]) => value === 2)).toBe(false)
    state = { ...state, keycaps: state.keycaps.map((cap, index) => ({ ...cap, hovered: index === 6 })) }
    gl.uniform3f.mockClear()
    handle.render()
    expect(gl.texImage2D).toHaveBeenCalledTimes(1)
    const hoverOffsets = gl.uniform3f.mock.calls.filter(([location]) => (location as { name: string }).name === 'u_offset')
    expect(hoverOffsets.at(-1)?.[2]).toBeCloseTo(0.08)
    expect(gl.uniform1f.mock.calls.filter(([location]) => (location as { name: string }).name === 'u_plate').some(([, value]) => value === 2)).toBe(true)
    state = { ...state, keycaps: state.keycaps.map((cap, index) => ({ ...cap, depressed: index === 6 })) }
    gl.uniform3f.mockClear()
    handle.render()
    const pressOffsets = gl.uniform3f.mock.calls.filter(([location]) => (location as { name: string }).name === 'u_offset')
    expect(pressOffsets.at(-1)?.[2]).toBeCloseTo(-0.11)
    gl.uniform1f.mockClear()
    state = { ...state, material: 'crystal', isDark: false, keycaps: [] }
    handle.render()
    expect(gl.uniform1f.mock.calls.find(([location]) => (location as { name: string }).name === 'u_light')?.[1]).toBe(1)
    expect(gl.uniform1f.mock.calls.find(([location]) => (location as { name: string }).name === 'u_lift')?.[1]).toBe(0)
    handle.reclaim()
    handle.reclaim()
    expect(gl.deleteBuffer).toHaveBeenCalledTimes(1)
    expect(gl.deleteTexture).toHaveBeenCalledTimes(1)
    expect(gl.deleteProgram).toHaveBeenCalledTimes(1)
    expect(gl.getExtension).not.toHaveBeenCalled()
    expect(handle.pickKey(px, py)).toBeNull()
    handle.wake()
    expect(gl.createProgram).toHaveBeenCalledTimes(2)
    handle.dispose()
    handle.dispose()
    const draws = gl.drawArrays.mock.calls.length
    handle.render()
    handle.wake()
    canvas.dispatchEvent(new Event('webglcontextrestored'))
    expect(gl.drawArrays).toHaveBeenCalledTimes(draws)
    expect(gl.deleteBuffer).toHaveBeenCalledTimes(2)
    expect(gl.deleteTexture).toHaveBeenCalledTimes(2)
    expect(gl.deleteProgram).toHaveBeenCalledTimes(2)
  })

  it('feeds later models and separate hover/press states to the renderer and traps dialog focus', () => {
    const gl = createMockGl()
    const context2d = createMock2D()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) => kind === 'webgl2' ? gl : context2d) as never)
    const root = document.createElement('div')
    root.setAttribute('data-model-selector-root', '')
    const trigger = document.createElement('button')
    trigger.setAttribute('data-testid', 'model-selector-trigger')
    root.appendChild(trigger)
    document.body.appendChild(root)
    const events: unknown[] = []
    root.addEventListener('dsh:prism:select-model', event => events.push((event as CustomEvent).detail))
    const { container, getByRole } = render(<PeriodicModelPickerHost enabled localeCode="en" colorScheme="dark" accentTone="follow" palette="warm" reduceMotion effortMemory="on" pickerMode="keyboard3d" />)
    const snapshot = makeModelSnapshot({
      current: { provider: 'test', model: 'm6' }, effectiveEffort: undefined,
      groups: [{ id: 'test', name: 'Test', models: Array.from({ length: 7 }, (_, index) => ({ id: `m${String(index)}`, name: `Model ${String(index)}` })) }],
    })
    act(() => { document.dispatchEvent(new CustomEvent('dsh:prism:model-state', { detail: snapshot })) })
    trigger.focus()
    fireEvent.keyDown(trigger, { key: 'm', altKey: true })
    expect(document.body.querySelectorAll('[data-periodic-card]')).toHaveLength(7)
    expect(container.querySelector('[role="dialog"]')).toBeNull()
    expect(document.body.querySelector('#ag-prism-periodic-picker-root')?.parentElement).toBe(document.body)
    const offsets = () => gl.uniform3f.mock.calls.filter(([location]) => (location as { name: string }).name === 'u_offset')
    const lastCard = document.body.querySelector<HTMLElement>('[data-periodic-card="m6"]')!
    gl.uniform3f.mockClear()
    fireEvent.pointerEnter(lastCard)
    expect(offsets().at(-1)?.[2]).toBeCloseTo(0.48)
    gl.uniform3f.mockClear()
    const lastModel = lastCard.querySelector('button')!
    fireEvent.pointerDown(lastModel, { button: 0 })
    expect(offsets().at(-1)?.[2]).toBeCloseTo(-0.11)
    gl.uniform3f.mockClear()
    fireEvent.pointerUp(document)
    expect(offsets().at(-1)?.[2]).toBeCloseTo(0.48)
    const audio = getByRole('button', { name: 'Switch Click SFX' })
    expect(document.activeElement).toBe(audio)
    fireEvent.keyDown(audio, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(lastModel)
    fireEvent.keyDown(lastModel, { key: 'Tab' })
    expect(document.activeElement).toBe(audio)
    expect(document.body.querySelector('[data-periodic-oled]')?.textContent).not.toContain('1M')
    fireEvent.click(lastModel)
    expect(events).toEqual([{ provider: 'test', model: 'm6' }])
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it('uses the live native catalog by default without creating a Canvas or WebGL context', () => {
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext')
    const root = document.createElement('div')
    root.setAttribute('data-model-selector-root', '')
    const trigger = document.createElement('button')
    trigger.setAttribute('data-testid', 'model-selector-trigger')
    root.appendChild(trigger)
    document.body.appendChild(root)
    const events: unknown[] = []
    root.addEventListener('dsh:prism:select-model', (event) => { events.push((event as CustomEvent).detail) })

    render(<PeriodicModelPickerHost enabled localeCode="en" colorScheme="dark" accentTone="follow" reduceMotion effortMemory="on" />)
    act(() => { document.dispatchEvent(new CustomEvent('dsh:prism:model-state', { detail: makeModelSnapshot() })) })
    trigger.focus()
    fireEvent.keyDown(trigger, { key: 'm', altKey: true })

    const picker = document.body.querySelector('#ag-prism-periodic-picker-root')!
    expect(picker.getAttribute('data-picker-mode')).toBe('standard')
    expect(picker.querySelector('[data-periodic-view-mode="standard"]')?.textContent).toBe('2D Table')
    expect(picker.querySelector('[data-periodic-model-grid]')).not.toBeNull()
    expect(picker.querySelector('[data-periodic-card="deepseek-v4-flash"] [aria-label="Model 01"]')).not.toBeNull()
    expect(picker.querySelector('[data-periodic-gl-canvas]')).toBeNull()
    expect(picker.querySelector('[data-periodic-oled]')).toBeNull()
    expect(getContext).not.toHaveBeenCalled()

    fireEvent.click(picker.querySelector('[data-periodic-card="deepseek-v4-flash"] button')!)
    expect(events).toEqual([{ provider: 'deepseek', model: 'deepseek-v4-flash', reasoningEffort: 'medium' }])
    expect(document.body.querySelector('#ag-prism-periodic-picker-root')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it.each(['shortcut', 'explicit', 'pending-long-press'] as const)('preserves native modal ownership during %s opening', (entry) => {
    if (entry === 'pending-long-press') vi.useFakeTimers()
    const root = document.createElement('div')
    root.setAttribute('data-model-selector-root', '')
    const trigger = document.createElement('button')
    trigger.setAttribute('data-testid', 'model-selector-trigger')
    root.appendChild(trigger)
    const modal = document.createElement('div')
    modal.setAttribute('role', 'dialog')
    modal.setAttribute('aria-modal', 'true')
    const owner = document.createElement('button')
    modal.appendChild(owner)
    document.body.appendChild(root)
    render(<PeriodicModelPickerHost enabled localeCode="en" colorScheme="dark" accentTone="follow" reduceMotion effortMemory="on" />)
    if (entry === 'pending-long-press') fireEvent.pointerDown(trigger, { button: 0, clientX: 10, clientY: 10 })
    document.body.appendChild(modal)
    owner.focus()
    if (entry === 'shortcut') expect(fireEvent.keyDown(owner, { key: 'm', altKey: true })).toBe(true)
    else if (entry === 'explicit') act(() => { document.dispatchEvent(new CustomEvent('dsh:prism:open-periodic-picker')) })
    else {
      act(() => { vi.advanceTimersByTime(PERIODIC_LONG_PRESS_MS + 1) })
      fireEvent.pointerUp(document)
      expect(fireEvent.click(trigger)).toBe(true)
    }
    expect(document.querySelector('#ag-prism-periodic-picker-root')).toBeNull()
    expect(document.activeElement).toBe(owner)
    modal.remove()
    trigger.focus()
    fireEvent.keyDown(trigger, { key: 'm', altKey: true })
    expect(document.querySelector('#ag-prism-periodic-picker-root')).not.toBeNull()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(document.activeElement).toBe(trigger)
  })

  it.each(['standard', 'keyboard3d'] as const)('preserves %s dialog ownership for composing and already-handled shortcuts', (pickerMode) => {
    const gl = createMockGl()
    const context2d = createMock2D()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) => kind === 'webgl2' ? gl : context2d) as never)
    const root = document.createElement('div')
    root.setAttribute('data-model-selector-root', '')
    const trigger = document.createElement('button')
    trigger.setAttribute('data-testid', 'model-selector-trigger')
    root.appendChild(trigger)
    document.body.appendChild(root)
    render(<PeriodicModelPickerHost enabled localeCode="en" colorScheme="dark" accentTone="follow" reduceMotion effortMemory="on" pickerMode={pickerMode} />)
    trigger.focus()
    for (const composing of [true, false]) {
      const open = new KeyboardEvent('keydown', { key: 'm', altKey: true, bubbles: true, cancelable: true, isComposing: composing })
      if (!composing) open.preventDefault()
      act(() => { trigger.dispatchEvent(open) })
      expect(document.querySelector('[role="dialog"]')).toBeNull()
    }
    fireEvent.keyDown(trigger, { key: 'm', altKey: true })
    expect(document.querySelector('[role="dialog"]')).not.toBeNull()
    for (const composing of [true, false]) {
      const close = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true, isComposing: composing })
      if (!composing) close.preventDefault()
      act(() => { document.activeElement?.dispatchEvent(close) })
      expect(document.querySelector('[role="dialog"]')).not.toBeNull()
    }
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it.each(['hidden', 'window-blur', 'host-blur'] as const)('keeps a reclaimed keyboard asleep during %s activity and wakes on return', (suspension) => {
    vi.useFakeTimers()
    let hidden = false
    vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden)
    const gl = createMockGl()
    const context2d = createMock2D()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) => kind === 'webgl2' ? gl : context2d) as never)
    render(<PeriodicModelPickerHost enabled localeCode="en" colorScheme="dark" accentTone="follow" reduceMotion effortMemory="on" pickerMode="keyboard3d" />)
    act(() => { document.dispatchEvent(new CustomEvent('dsh:prism:open-periodic-picker')) })
    try {
      if (suspension === 'hidden') hidden = true
      if (suspension === 'host-blur') document.documentElement.setAttribute('data-ag-cs-win-blur', '1')
      if (suspension === 'window-blur') fireEvent.blur(window)
      else fireEvent(document, new Event('visibilitychange'))
      act(() => { vi.advanceTimersByTime(PERIODIC_HIDDEN_RECLAIM_MS + 1) })
      expect(document.querySelector('[data-periodic-gpu-dormant]')).not.toBeNull()
      const buffers = gl.createBuffer.mock.calls.length
      const draws = gl.drawArrays.mock.calls.length
      fireEvent.pointerMove(document)
      fireEvent.keyDown(document, { key: 'ArrowRight' })
      expect(gl.createBuffer).toHaveBeenCalledTimes(buffers)
      expect(gl.drawArrays).toHaveBeenCalledTimes(draws)
      expect(document.querySelector('[data-periodic-gpu-dormant]')).not.toBeNull()

      hidden = false
      document.documentElement.removeAttribute('data-ag-cs-win-blur')
      if (suspension === 'window-blur') fireEvent.focus(window)
      else fireEvent(document, new Event('visibilitychange'))
      expect(document.querySelector('[data-periodic-gpu-dormant]')).toBeNull()
      expect(gl.createBuffer).toHaveBeenCalledTimes(buffers + 1)
      expect(gl.drawArrays.mock.calls.length).toBeGreaterThan(draws)
    } finally {
      document.documentElement.removeAttribute('data-ag-cs-win-blur')
    }
  })

  it('passes the resident scheduling callback through the picker component and releases it on close', () => {
    const gl = createMockGl()
    const context2d = createMock2D()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) => kind === 'webgl2' ? gl : context2d) as never)
    const root = document.createElement('div')
    root.setAttribute('data-model-selector-root', '')
    const trigger = document.createElement('button')
    trigger.setAttribute('data-testid', 'model-selector-trigger')
    root.appendChild(trigger)
    document.body.appendChild(root)
    let active = true
    const stop = vi.fn(() => { active = false })
    const schedule = vi.fn<typeof subscribePrismFrames>(() => ({ get active() { return active }, stop }))
    render(<PeriodicModelPickerHost enabled localeCode="en" colorScheme="dark" accentTone="follow" reduceMotion={false} effortMemory="on" pickerMode="keyboard3d" subscribeFrames={schedule} />)
    act(() => { document.dispatchEvent(new CustomEvent('dsh:prism:model-state', { detail: makeModelSnapshot() })) })
    fireEvent.keyDown(trigger, { key: 'm', altKey: true })
    expect(schedule).not.toHaveBeenCalled()
    fireEvent.pointerEnter(document.body.querySelector('[data-periodic-card="deepseek-v4-flash"]')!)
    expect(schedule).toHaveBeenCalledTimes(1)
    expect(schedule.mock.calls[0]?.[0]).toBe(window)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(stop).toHaveBeenCalledTimes(1)
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()
  })

  it('stays lazy when disabled/closed, opens on 420ms long-press or Alt+M, selects models/efforts, and reclaims GPU on standby/hidden', () => {
    vi.useFakeTimers()

    // Mock AudioContext for mechanical click toggle
    const oscMock = {
      type: 'triangle',
      frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    }
    const gainMock = {
      gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
      connect: vi.fn(),
    }
    ;(window as unknown as Record<string, unknown>).AudioContext = function AudioContextMock() {
      return {
        currentTime: 0,
        destination: {},
        createOscillator: () => oscMock,
        createGain: () => gainMock,
        close: vi.fn(),
      }
    }

    const root = document.createElement('div')
    root.setAttribute('data-model-selector-root', '')
    const trigger = document.createElement('button')
    trigger.setAttribute('data-testid', 'model-selector-trigger')
    root.appendChild(trigger)
    document.body.appendChild(root)

    const selectEvents: Array<Record<string, unknown>> = []
    root.addEventListener('dsh:prism:select-model', (ev) => {
      selectEvents.push((ev as CustomEvent<Record<string, unknown>>).detail)
    })

    const { rerender } = render(
      <PeriodicModelPickerHost
        enabled={false}
        localeCode="en"
        colorScheme="dark"
        accentTone="cobalt"
        reduceMotion={false}
        effortMemory="on"
      />,
    )
    expect(document.body.querySelector('#ag-prism-periodic-picker-root')).toBeNull()

    rerender(
      <PeriodicModelPickerHost
        enabled={true}
        localeCode="en"
        colorScheme="dark"
        accentTone="cobalt"
        reduceMotion={false}
        effortMemory="on"
        pickerMode="keyboard3d"
      />,
    )
    // Open via Alt+M before any model-state arrives -> handles modelState === null cleanly
    fireEvent.keyDown(document, { key: 'm', altKey: true })
    expect(document.body.querySelector('#ag-prism-periodic-picker-root')).not.toBeNull()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(document.body.querySelector('#ag-prism-periodic-picker-root')).toBeNull()

    document.dispatchEvent(new CustomEvent('dsh:prism:model-state', { detail: makeModelSnapshot() }))
    expect(document.body.querySelector('#ag-prism-periodic-picker-root')).toBeNull()

    // Short click (<420ms) and non-left/non-trigger/locked trigger do NOT open
    fireEvent.pointerDown(document.body, { button: 0, clientX: 10, clientY: 10 })
    fireEvent.pointerDown(trigger, { button: 2, clientX: 50, clientY: 50 })
    trigger.setAttribute('data-locked', '1')
    fireEvent.pointerDown(trigger, { button: 0, clientX: 50, clientY: 50 })
    trigger.removeAttribute('data-locked')

    fireEvent.pointerDown(trigger, { button: 0, clientX: 50, clientY: 50 })
    act(() => { vi.advanceTimersByTime(150) })
    fireEvent.pointerUp(trigger)
    act(() => { vi.advanceTimersByTime(400) })
    expect(document.body.querySelector('#ag-prism-periodic-picker-root')).toBeNull()

    // Drift > 12px cancels long-press
    fireEvent.pointerDown(trigger, { button: 0, clientX: 50, clientY: 50 })
    fireEvent.pointerMove(trigger, { clientX: 80, clientY: 50 })
    act(() => { vi.advanceTimersByTime(PERIODIC_LONG_PRESS_MS + 10) })
    fireEvent.pointerUp(trigger)
    expect(document.body.querySelector('#ag-prism-periodic-picker-root')).toBeNull()

    // Locked trigger blocks Alt+M
    trigger.setAttribute('data-locked', '1')
    fireEvent.keyDown(document, { key: 'm', altKey: true })
    expect(document.body.querySelector('#ag-prism-periodic-picker-root')).toBeNull()
    trigger.removeAttribute('data-locked')

    // Valid 420ms long-press with <=12px drift opens picker and suppresses subsequent synthetic click on trigger
    fireEvent.pointerDown(trigger, { button: 0, clientX: 50, clientY: 50 })
    fireEvent.pointerMove(trigger, { clientX: 54, clientY: 53 })
    act(() => { vi.advanceTimersByTime(PERIODIC_LONG_PRESS_MS + 10) })
    fireEvent.click(trigger)
    const picker = document.body.querySelector('#ag-prism-periodic-picker-root')
    expect(picker).not.toBeNull()
    expect(picker?.querySelector('[data-periodic-card="deepseek-v4-flash"]')?.textContent).toContain('Df')
    expect(picker?.querySelector('[data-periodic-card="deepseek-v4-pro"]')?.textContent).toContain('Dp')
    expect(picker?.querySelector('[data-periodic-card="deepseek-v4-flash-vision-exp"]')?.textContent).toContain('Dv')

    // Hovering updates OLED telemetry and triggers tilt
    const dialog = picker!.querySelector('[role="dialog"]')!
    dialog.getBoundingClientRect = () => ({
      left: 0, top: 0, width: 600, height: 400, right: 600, bottom: 400, x: 0, y: 0, toJSON: () => ({}),
    })
    fireEvent.pointerMove(dialog, { clientX: 400, clientY: 200 })
    const flashCard = picker!.querySelector('[data-periodic-card="deepseek-v4-flash"]')!
    fireEvent.pointerEnter(flashCard)
    expect(picker?.querySelector('[data-periodic-oled]')?.textContent).toContain('DeepSeek V4 Flash')
    fireEvent.pointerLeave(flashCard)

    // Toggle mechanical click audio and pick an effort pill
    const audioBtn = picker!.querySelector('button[aria-pressed="false"]')!
    fireEvent.click(audioBtn)
    const highPill = flashCard.querySelector('[data-periodic-effort="high"]')!
    fireEvent.click(highPill)
    expect(selectEvents.some(e => e.model === 'deepseek-v4-flash' && e.reasoningEffort === 'high')).toBe(true)
    expect(oscMock.start).toHaveBeenCalled()

    // Click model card main button (selects defaultEffort and closes picker)
    const openaiCardBtn = picker!.querySelector('[data-periodic-card="gpt-5"] button')!
    fireEvent.click(openaiCardBtn)
    expect(selectEvents.some(e => e.model === 'gpt-5')).toBe(true)
    expect(document.body.querySelector('#ag-prism-periodic-picker-root')).toBeNull()

    // Reopen picker for standby / blur / close-button assertions
    fireEvent.keyDown(document, { key: 'm', altKey: true })
    expect(document.body.querySelector('#ag-prism-periodic-picker-root')).not.toBeNull()

    // Activity before 20s standby resets standby timer, then standby 20s timeout reclaims GPU; keydown wakes it back up
    fireEvent.pointerMove(document)
    act(() => { vi.advanceTimersByTime(PERIODIC_STANDBY_RECLAIM_MS + 50) })
    expect(document.body.querySelector('[data-periodic-gpu-dormant="1"]')).not.toBeNull()
    fireEvent.keyDown(document, { key: 'ArrowRight' })
    expect(document.body.querySelector('[data-periodic-gpu-dormant="1"]')).toBeNull()
    fireEvent.pointerMove(document)

    // Window blur 2s reclaims GPU; focus wakes; visibilitychange hidden/unhidden cancels & reclaims
    fireEvent.blur(window)
    act(() => { vi.advanceTimersByTime(PERIODIC_HIDDEN_RECLAIM_MS + 50) })
    expect(document.body.querySelector('[data-periodic-gpu-dormant="1"]')).not.toBeNull()
    fireEvent.focus(window)
    expect(document.body.querySelector('[data-periodic-gpu-dormant="1"]')).toBeNull()

    let isHidden = true
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => isHidden })
    document.dispatchEvent(new Event('visibilitychange'))
    document.dispatchEvent(new Event('visibilitychange')) // duplicate hidden while timer already pending
    act(() => { vi.advanceTimersByTime(500) })
    isHidden = false
    document.dispatchEvent(new Event('visibilitychange'))
    isHidden = true
    document.dispatchEvent(new Event('visibilitychange'))
    act(() => { vi.advanceTimersByTime(PERIODIC_HIDDEN_RECLAIM_MS + 50) })
    expect(document.body.querySelector('[data-periodic-gpu-dormant="1"]')).not.toBeNull()
    isHidden = false
    document.dispatchEvent(new Event('visibilitychange'))
    delete (document as unknown as { hidden?: boolean }).hidden

    // Duplicate blur while hiddenTimer already pending, then close while standby & hidden timers active (clearTimers cleanup)
    fireEvent.blur(window)
    fireEvent.blur(window)

    // Close button closes picker; explicit dsh:prism:open-periodic-picker event opens; Escape & backdrop click close
    fireEvent.click(document.body.querySelector('[data-periodic-close]')!)
    expect(document.body.querySelector('#ag-prism-periodic-picker-root')).toBeNull()
    act(() => { document.dispatchEvent(new CustomEvent('dsh:prism:open-periodic-picker')) })
    expect(document.body.querySelector('#ag-prism-periodic-picker-root')).not.toBeNull()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(document.body.querySelector('#ag-prism-periodic-picker-root')).toBeNull()
    fireEvent.keyDown(document, { key: 'm', altKey: true })
    expect(document.body.querySelector('#ag-prism-periodic-picker-root')).not.toBeNull()
    // Let standby timer fire (standbyTimerRef.current === null), then close without waking (clearTimers standby===null branch)
    act(() => { vi.advanceTimersByTime(PERIODIC_STANDBY_RECLAIM_MS + 50) })
    fireEvent.click(document.body.querySelector('#ag-prism-periodic-picker-root')!)
    expect(document.body.querySelector('#ag-prism-periodic-picker-root')).toBeNull()

    // Also test single-word model name, reduceMotion=true, & absent AudioContext
    delete (window as unknown as Record<string, unknown>).AudioContext
    rerender(
      <PeriodicModelPickerHost
        enabled={true}
        localeCode="en"
        colorScheme="dark"
        accentTone="cobalt"
        reduceMotion={true}
        effortMemory="on"
        pickerMode="keyboard3d"
      />,
    )
    act(() => {
      document.dispatchEvent(new CustomEvent('dsh:prism:model-state', {
        detail: {
          current: null,
          effectiveEffort: undefined,
          locked: false,
          open: false,
          pane: 'root',
          groups: [{
            id: 'custom',
            name: 'Custom',
            models: [
              { id: 'alpha', name: 'Alpha' },
              { id: 'sym-empty', name: '---' },
              { id: 'sym-one', name: 'Z' },
            ],
          }],
        },
      }))
      document.dispatchEvent(new CustomEvent('dsh:prism:open-periodic-picker'))
    })
    expect(document.body.querySelector('[data-periodic-card="alpha"]')).not.toBeNull()
    expect(document.body.querySelector('[data-periodic-card="sym-empty"]')?.textContent).toContain('Mx')
    expect(document.body.querySelector('[data-periodic-card="sym-one"]')?.textContent).toContain('Zz')
  })

  it('closes ModelSelect <-> EffortSliderController <-> PeriodicModelPickerHost round-trips (drag, arrow focus, full RAF End, explicit effort pill, backdrop release)', async () => {
    const initialDir: ModelDirectoryState = {
      current: { provider: 'deepseek', model: 'deepseek-v4-pro', reasoningEffort: 'low' },
      routable: true,
      groups: [
        {
          id: 'deepseek',
          name: 'DeepSeek',
          models: [
            {
              id: 'deepseek-v4-pro',
              name: 'DeepSeek V4 Pro',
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
              id: 'deepseek-v4-flash',
              name: 'DeepSeek V4 Flash',
              reasoning: {
                efforts: [
                  { id: 'low', name: 'Low' },
                  { id: 'medium', name: 'Medium' },
                  { id: 'high', name: 'High' },
                ],
                defaultEffort: 'medium',
              },
            },
          ],
        },
      ],
      failures: [],
      status: 'ready',
      error: null,
    }
    const directory = createSnapshotStore<ModelDirectoryState>(initialDir)
    const select = vi.fn(async (selection: ModelSelection) => {
      directory.set({ ...directory.getSnapshot(), current: selection })
      return true
    })

    const origRaf = globalThis.requestAnimationFrame
    const origCancelRaf = globalThis.cancelAnimationFrame
    const rafQueue: FrameRequestCallback[] = []
    let nextRafId = 0
    globalThis.requestAnimationFrame = vi.fn((cb: FrameRequestCallback) => {
      rafQueue.push(cb)
      nextRafId += 1
      return nextRafId
    })
    globalThis.cancelAnimationFrame = vi.fn()
    const getCtxSpy = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockImplementation(((kind: string) => (kind === '2d' ? createMock2D() : null)) as never)

    const ctrl = new EffortSliderController(document)
    ctrl.configure({
      enabled: true,
      effortSliderMaterial: 'crystal', effortSliderModule: 'auto',
      effortMemory: 'on',
      localeCode: 'en',
      isDark: true,
      accentTone: 'cobalt',
      palette: 'obsidian',
      ambientIntensity: 1,
      reduceMotion: false,
    })

    try {
      const ui = render(
        <div>
          <ModelSelect
            locked={false}
            available
            directory={directory}
            load={vi.fn()}
            select={select}
            t={k => k}
          />
          <PeriodicModelPickerHost
            enabled
            localeCode="en"
            colorScheme="dark"
            accentTone="cobalt"
            reduceMotion={false}
            effortMemory="on"
            pickerMode="keyboard3d"
          />
        </div>,
      )

      ctrl.attach()

      const trigger = ui.container.querySelector('[data-testid="model-selector-trigger"]') as HTMLButtonElement
      const triggerClickSpy = vi.fn()
      trigger.addEventListener('click', triggerClickSpy)

      // Open ModelSelect menu -> EffortSliderController mounts .ces-track
      fireEvent.click(trigger)
      expect(triggerClickSpy).toHaveBeenCalledTimes(1)

      const panel = ui.container.querySelector('[data-model-selector-panel]') as HTMLElement
      const track = panel.querySelector('.ces-track.ag-cs-orch-track') as HTMLElement
      expect(track).not.toBeNull()
      track.getBoundingClientRect = () => ({
        left: 0, top: 0, width: 228, height: 28, right: 228, bottom: 28, x: 0, y: 0, toJSON: () => ({}),
      })

      // (a) Pointer drag across detents with ModelSelect round-trip keeps track & dragging intact
      fireEvent.pointerDown(track, { button: 0, clientX: 90, clientY: 14 })
      await waitFor(() => {
        expect(directory.getSnapshot().current?.reasoningEffort).toBe('medium')
      })
      expect(panel.querySelector('.ces-track.ag-cs-orch-track')).toBe(track)

      fireEvent.pointerMove(track, { clientX: 148, clientY: 14 })
      await waitFor(() => {
        expect(directory.getSnapshot().current?.reasoningEffort).toBe('high')
      })
      expect(panel.querySelector('.ces-track.ag-cs-orch-track')).toBe(track)

      // Release inertia flicks forward from high -> xhigh while track stays mounted
      fireEvent.pointerUp(track)
      await waitFor(() => {
        expect(directory.getSnapshot().current?.reasoningEffort).toBe('xhigh')
        expect(track.getAttribute('aria-valuenow')).toBe('3')
      })

      // (b) Consecutive ArrowLeft/ArrowRight keypresses preserve focus on .ces-track across model-state
      track.focus()
      expect(document.activeElement).toBe(track)
      fireEvent.keyDown(track, { key: 'ArrowLeft' })
      await waitFor(() => {
        expect(directory.getSnapshot().current?.reasoningEffort).toBe('high')
      })
      expect(document.activeElement).toBe(track)
      expect(panel.querySelector('.ces-track.ag-cs-orch-track')).toBe(track)

      fireEvent.keyDown(track, { key: 'ArrowRight' })
      await waitFor(() => {
        expect(directory.getSnapshot().current?.reasoningEffort).toBe('xhigh')
      })
      expect(document.activeElement).toBe(track)

      fireEvent.keyDown(track, { key: 'ArrowLeft' })
      await waitFor(() => {
        expect(directory.getSnapshot().current?.reasoningEffort).toBe('high')
      })
      expect(document.activeElement).toBe(track)

      fireEvent.keyDown(track, { key: 'Home' })
      await waitFor(() => {
        expect(directory.getSnapshot().current?.reasoningEffort).toBe('low')
      })
      // Drain initial RAF frames so knob settles at 0
      act(() => {
        let stepNow = performance.now()
        for (let i = 0; i < 40 && rafQueue.length > 0; i += 1) {
          stepNow += 16
          const batch = rafQueue.splice(0, rafQueue.length)
          for (const cb of batch) cb(stepNow)
        }
      })

      // (c) End under motion: 'full' completes animation to '* 1)' across model-state round-trip
      writeEffortSliderSettings({ motion: 'full' })
      fireEvent.contextMenu(track)
      fireEvent.contextMenu(track)
      const fullTrack = panel.querySelector('.ces-track.ag-cs-orch-track') as HTMLElement
      fireEvent.keyDown(fullTrack, { key: 'End' })
      await waitFor(() => {
        expect(directory.getSnapshot().current?.reasoningEffort).toBe('xhigh')
      })
      act(() => {
        let stepNow = performance.now()
        for (let i = 0; i < 120 && rafQueue.length > 0; i += 1) {
          stepNow += 16
          const batch = rafQueue.splice(0, rafQueue.length)
          for (const cb of batch) cb(stepNow)
        }
      })
      const knob = panel.querySelector('.ces-knob') as HTMLElement
      expect(fullTrack.style.getPropertyValue('--ces-fill')).toContain('* 1)')
      expect(knob.style.left).toBe('calc(14px + 1 * (100% - 28px))')

      // Close ModelSelect menu before periodic picker tests
      fireEvent.mouseDown(document.body)

      // Bug 2: Explicit inline effort pill on non-current model preserves 'low' even when 'high' was remembered
      rememberModelEffort('deepseek', 'deepseek-v4-flash', 'high')
      fireEvent.keyDown(document, { key: 'm', altKey: true })
      const flashLowPill = document.body.querySelector('[data-periodic-card="deepseek-v4-flash"] [data-periodic-effort="low"]') as HTMLElement
      fireEvent.click(flashLowPill)
      await waitFor(() => {
        expect(directory.getSnapshot().current).toEqual({
          provider: 'deepseek',
          model: 'deepseek-v4-flash',
          reasoningEffort: 'low',
        })
      })
      // Let EffortSliderController onModelState settle and assert it did NOT revert to 'high'
      await act(async () => { await Promise.resolve() })
      expect(directory.getSnapshot().current?.reasoningEffort).toBe('low')
      expect(getRememberedModelEffort('deepseek', 'deepseek-v4-flash')).toBe('low')

      // Card-body click back to deepseek-v4-pro honors remembered 'xhigh'
      const proCardBtn = document.body.querySelector('[data-periodic-card="deepseek-v4-pro"] button') as HTMLElement
      fireEvent.click(proCardBtn)
      await waitFor(() => {
        expect(directory.getSnapshot().current).toEqual({
          provider: 'deepseek',
          model: 'deepseek-v4-pro',
          reasoningEffort: 'xhigh',
        })
      })
      fireEvent.keyDown(document, { key: 'Escape' })
      expect(document.body.querySelector('#ag-prism-periodic-picker-root')).toBeNull()

      // Bug 3 + Backdrop Release: long-press opens picker -> pointerup + click on .backdrop keeps
      // picker open -> closing allows subsequent trigger.click()
      vi.useFakeTimers()
      triggerClickSpy.mockClear()
      fireEvent.pointerDown(trigger, { button: 0, clientX: 50, clientY: 50 })
      act(() => { vi.advanceTimersByTime(PERIODIC_LONG_PRESS_MS + 10) })
      const backdrop = document.body.querySelector('#ag-prism-periodic-picker-root') as HTMLElement
      expect(backdrop).not.toBeNull()
      fireEvent.pointerUp(backdrop)
      fireEvent.click(backdrop)
      // Single synthetic release click on .backdrop keeps picker open
      expect(document.body.querySelector('#ag-prism-periodic-picker-root')).not.toBeNull()
      // Second click on .backdrop closes picker
      fireEvent.click(backdrop)
      expect(document.body.querySelector('#ag-prism-periodic-picker-root')).toBeNull()
      // Subsequent keyboard/programmatic trigger.click() is NOT suppressed
      trigger.click()
      expect(triggerClickSpy).toHaveBeenCalledTimes(1)

      // Also verify pointerCancel after long-press clears guards on next timer tick
      fireEvent.pointerDown(trigger, { button: 0, clientX: 50, clientY: 50 })
      act(() => { vi.advanceTimersByTime(PERIODIC_LONG_PRESS_MS + 10) })
      fireEvent.pointerCancel(document.body)
      act(() => { vi.advanceTimersByTime(300) })
      fireEvent.keyDown(document, { key: 'Escape' })
      triggerClickSpy.mockClear()
      trigger.click()
      expect(triggerClickSpy).toHaveBeenCalledTimes(1)

      // M3B polish #2: touch release click 100ms after pointerUp keeps picker open, 300ms closes it
      fireEvent.pointerDown(trigger, { button: 0, clientX: 50, clientY: 50 })
      act(() => { vi.advanceTimersByTime(PERIODIC_LONG_PRESS_MS + 10) })
      const bdTouch = document.body.querySelector('#ag-prism-periodic-picker-root') as HTMLElement
      expect(bdTouch).not.toBeNull()
      fireEvent.pointerUp(bdTouch)
      act(() => { vi.advanceTimersByTime(100) })
      fireEvent.click(bdTouch)
      expect(document.body.querySelector('#ag-prism-periodic-picker-root')).not.toBeNull()
      act(() => { vi.advanceTimersByTime(300) })
      fireEvent.click(bdTouch)
      expect(document.body.querySelector('#ag-prism-periodic-picker-root')).toBeNull()

      // Also cover onPointerEnd when ignoreBackdropUntilRef already cleared to 0 while suppressNextClickRef set
      fireEvent.pointerDown(trigger, { button: 0, clientX: 50, clientY: 50 })
      act(() => { vi.advanceTimersByTime(PERIODIC_LONG_PRESS_MS + 10) })
      const bd2 = document.body.querySelector('#ag-prism-periodic-picker-root') as HTMLElement
      fireEvent.click(bd2)
      fireEvent.pointerUp(bd2)
      act(() => { vi.advanceTimersByTime(300) })
      if (document.body.querySelector('#ag-prism-periodic-picker-root')) {
        fireEvent.keyDown(document, { key: 'Escape' })
      }

      // M3B polish #4: EffortSliderController structSig change cancels active knobRaf & syncs motionState to targetPct
      ctrl.configure({
        enabled: true,
        effortSliderMaterial: 'crystal', effortSliderModule: 'on',
        effortMemory: 'off',
        localeCode: 'en',
        isDark: true,
        accentTone: 'cobalt',
        palette: 'obsidian',
        ambientIntensity: 0.7,
        reduceMotion: false,
      })
      writeEffortSliderSettings({ motion: 'fast', ticks: 'highlight' })
      // Open ModelSelect dropdown so panel is mounted
      fireEvent.click(trigger)
      const activePanel = ui.container.querySelector('[data-model-selector-panel]') as HTMLElement
      expect(activePanel).not.toBeNull()
      // Trigger drag to start active knobRaf without draining queue
      const liveTrack = activePanel.querySelector('.ces-track') as HTMLElement
      expect(liveTrack).not.toBeNull()
      liveTrack.getBoundingClientRect = () => ({
        left: 0, top: 0, width: 228, height: 28, right: 228, bottom: 28, x: 0, y: 0, toJSON: () => ({}),
      })
      fireEvent.pointerDown(liveTrack, { button: 0, clientX: 180, clientY: 14 })
      fireEvent.pointerUp(liveTrack)
      // Switch effort while mountedSection !== null and knobRaf !== 0 (updates structSig via model id)
      directory.update((draft) => {
        draft.current = { provider: 'deepseek', model: 'deepseek-v4-flash', reasoningEffort: 'high' }
      })
      const syncedKnob = activePanel.querySelector('.ces-knob') as HTMLElement
      expect(syncedKnob.style.left).toBe('calc(14px + 1 * (100% - 28px))')
    } finally {
      ctrl.destroy()
      getCtxSpy.mockRestore()
      globalThis.requestAnimationFrame = origRaf
      globalThis.cancelAnimationFrame = origCancelRaf
    }
  })
})
