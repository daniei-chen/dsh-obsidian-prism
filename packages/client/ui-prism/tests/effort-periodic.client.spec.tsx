// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import type { ModelSelection } from '@deepseek-ai/dsh-api-remotes/client'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-runtime/client'
import { ModelSelect } from '../../ui-model-selection/src/client/ModelSelect.tsx'
import type { ModelDirectoryState } from '../../ui-model-selection/src/client/directory.ts'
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
  type ModelBridgeSnapshot,
} from '../src/client/runtime/effort-slider.ts'
import { mountPeriodicKeyboard3D } from '../src/client/runtime/periodic-picker-gl.ts'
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
  return {
    VERTEX_SHADER: 0x8b31,
    FRAGMENT_SHADER: 0x8b30,
    COMPILE_STATUS: 0x8b81,
    LINK_STATUS: 0x8b82,
    ARRAY_BUFFER: 0x8892,
    STATIC_DRAW: 0x88e4,
    FLOAT: 0x1406,
    TRIANGLES: 0x0004,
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
    bufferData: vi.fn(),
    getAttribLocation: vi.fn(() => 0),
    enableVertexAttribArray: vi.fn(),
    vertexAttribPointer: vi.fn(),
    useProgram: vi.fn(),
    getUniformLocation: vi.fn(() => ({ id: ++loc })),
    uniform2f: vi.fn(),
    uniform1f: vi.fn(),
    uniform3f: vi.fn(),
    viewport: vi.fn(),
    drawArrays: vi.fn(),
    deleteBuffer: vi.fn(),
    getExtension: vi.fn(() => ({ loseContext: vi.fn() })),
  }
}

describe('Feature #18 effort-slider math, settings, and memory', () => {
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
        effortSliderModule: 'auto',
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

      // Effort memory restores xhigh when switching to model with remembered effort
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
        effortSliderModule: 'auto',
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
        effortSliderModule: 'auto',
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
        effortSliderModule: 'auto',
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
        effortSliderModule: 'off',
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
        effortSliderModule: 'auto',
        effortMemory: 'on',
        localeCode: 'en',
        isDark: true,
        accentTone: 'cobalt',
        palette: 'obsidian',
        ambientIntensity: 0.7,
        reduceMotion: false,
      })
      // Test pane === 'model' unmount while effortSliderModule is active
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
        effortSliderModule: 'on',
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
        effortSliderModule: 'on',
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
        effortSliderModule: 'on',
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
  it('supports WebGL2 rendering, context lost/restored fallback, and reclaim/wake/dispose', () => {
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
    expect(glMock.drawArrays).toHaveBeenCalledTimes(4)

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

    const { container, rerender } = render(
      <PeriodicModelPickerHost
        enabled={false}
        localeCode="en"
        colorScheme="dark"
        accentTone="cobalt"
        reduceMotion={false}
        effortMemory="on"
      />,
    )
    expect(container.querySelector('#ag-prism-periodic-picker-root')).toBeNull()

    rerender(
      <PeriodicModelPickerHost
        enabled={true}
        localeCode="en"
        colorScheme="dark"
        accentTone="cobalt"
        reduceMotion={false}
        effortMemory="on"
      />,
    )
    // Open via Alt+M before any model-state arrives -> handles modelState === null cleanly
    fireEvent.keyDown(document, { key: 'm', altKey: true })
    expect(container.querySelector('#ag-prism-periodic-picker-root')).not.toBeNull()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(container.querySelector('#ag-prism-periodic-picker-root')).toBeNull()

    document.dispatchEvent(new CustomEvent('dsh:prism:model-state', { detail: makeModelSnapshot() }))
    expect(container.querySelector('#ag-prism-periodic-picker-root')).toBeNull()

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
    expect(container.querySelector('#ag-prism-periodic-picker-root')).toBeNull()

    // Drift > 12px cancels long-press
    fireEvent.pointerDown(trigger, { button: 0, clientX: 50, clientY: 50 })
    fireEvent.pointerMove(trigger, { clientX: 80, clientY: 50 })
    act(() => { vi.advanceTimersByTime(PERIODIC_LONG_PRESS_MS + 10) })
    fireEvent.pointerUp(trigger)
    expect(container.querySelector('#ag-prism-periodic-picker-root')).toBeNull()

    // Locked trigger blocks Alt+M
    trigger.setAttribute('data-locked', '1')
    fireEvent.keyDown(document, { key: 'm', altKey: true })
    expect(container.querySelector('#ag-prism-periodic-picker-root')).toBeNull()
    trigger.removeAttribute('data-locked')

    // Valid 420ms long-press with <=12px drift opens picker and suppresses subsequent synthetic click on trigger
    fireEvent.pointerDown(trigger, { button: 0, clientX: 50, clientY: 50 })
    fireEvent.pointerMove(trigger, { clientX: 54, clientY: 53 })
    act(() => { vi.advanceTimersByTime(PERIODIC_LONG_PRESS_MS + 10) })
    fireEvent.click(trigger)
    const picker = container.querySelector('#ag-prism-periodic-picker-root')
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
    expect(container.querySelector('#ag-prism-periodic-picker-root')).toBeNull()

    // Reopen picker for standby / blur / close-button assertions
    fireEvent.keyDown(document, { key: 'm', altKey: true })
    expect(container.querySelector('#ag-prism-periodic-picker-root')).not.toBeNull()

    // Activity before 20s standby resets standby timer, then standby 20s timeout reclaims GPU; keydown wakes it back up
    fireEvent.pointerMove(document)
    act(() => { vi.advanceTimersByTime(PERIODIC_STANDBY_RECLAIM_MS + 50) })
    expect(container.querySelector('[data-periodic-gpu-dormant="1"]')).not.toBeNull()
    fireEvent.keyDown(document, { key: 'ArrowRight' })
    expect(container.querySelector('[data-periodic-gpu-dormant="1"]')).toBeNull()
    fireEvent.pointerMove(document)

    // Window blur 2s reclaims GPU; focus wakes; visibilitychange hidden/unhidden cancels & reclaims
    fireEvent.blur(window)
    act(() => { vi.advanceTimersByTime(PERIODIC_HIDDEN_RECLAIM_MS + 50) })
    expect(container.querySelector('[data-periodic-gpu-dormant="1"]')).not.toBeNull()
    fireEvent.focus(window)
    expect(container.querySelector('[data-periodic-gpu-dormant="1"]')).toBeNull()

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
    expect(container.querySelector('[data-periodic-gpu-dormant="1"]')).not.toBeNull()
    isHidden = false
    document.dispatchEvent(new Event('visibilitychange'))
    delete (document as unknown as { hidden?: boolean }).hidden

    // Duplicate blur while hiddenTimer already pending, then close while standby & hidden timers active (clearTimers cleanup)
    fireEvent.blur(window)
    fireEvent.blur(window)

    // Close button closes picker; explicit dsh:prism:open-periodic-picker event opens; Escape & backdrop click close
    fireEvent.click(container.querySelector('[data-periodic-close]')!)
    expect(container.querySelector('#ag-prism-periodic-picker-root')).toBeNull()
    act(() => { document.dispatchEvent(new CustomEvent('dsh:prism:open-periodic-picker')) })
    expect(container.querySelector('#ag-prism-periodic-picker-root')).not.toBeNull()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(container.querySelector('#ag-prism-periodic-picker-root')).toBeNull()
    fireEvent.keyDown(document, { key: 'm', altKey: true })
    expect(container.querySelector('#ag-prism-periodic-picker-root')).not.toBeNull()
    // Let standby timer fire (standbyTimerRef.current === null), then close without waking (clearTimers standby===null branch)
    act(() => { vi.advanceTimersByTime(PERIODIC_STANDBY_RECLAIM_MS + 50) })
    fireEvent.click(container.querySelector('#ag-prism-periodic-picker-root')!)
    expect(container.querySelector('#ag-prism-periodic-picker-root')).toBeNull()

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
    expect(container.querySelector('[data-periodic-card="alpha"]')).not.toBeNull()
    expect(container.querySelector('[data-periodic-card="sym-empty"]')?.textContent).toContain('Mx')
    expect(container.querySelector('[data-periodic-card="sym-one"]')?.textContent).toContain('Zz')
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
      effortSliderModule: 'auto',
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
      const flashLowPill = ui.container.querySelector('[data-periodic-card="deepseek-v4-flash"] [data-periodic-effort="low"]') as HTMLElement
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
      const proCardBtn = ui.container.querySelector('[data-periodic-card="deepseek-v4-pro"] button') as HTMLElement
      fireEvent.click(proCardBtn)
      await waitFor(() => {
        expect(directory.getSnapshot().current).toEqual({
          provider: 'deepseek',
          model: 'deepseek-v4-pro',
          reasoningEffort: 'xhigh',
        })
      })
      fireEvent.keyDown(document, { key: 'Escape' })
      expect(ui.container.querySelector('#ag-prism-periodic-picker-root')).toBeNull()

      // Bug 3 + Backdrop Release: long-press opens picker -> pointerup + click on .backdrop keeps
      // picker open -> closing allows subsequent trigger.click()
      vi.useFakeTimers()
      triggerClickSpy.mockClear()
      fireEvent.pointerDown(trigger, { button: 0, clientX: 50, clientY: 50 })
      act(() => { vi.advanceTimersByTime(PERIODIC_LONG_PRESS_MS + 10) })
      const backdrop = ui.container.querySelector('#ag-prism-periodic-picker-root') as HTMLElement
      expect(backdrop).not.toBeNull()
      fireEvent.pointerUp(backdrop)
      fireEvent.click(backdrop)
      // Single synthetic release click on .backdrop keeps picker open
      expect(ui.container.querySelector('#ag-prism-periodic-picker-root')).not.toBeNull()
      // Second click on .backdrop closes picker
      fireEvent.click(backdrop)
      expect(ui.container.querySelector('#ag-prism-periodic-picker-root')).toBeNull()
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
      const bdTouch = ui.container.querySelector('#ag-prism-periodic-picker-root') as HTMLElement
      expect(bdTouch).not.toBeNull()
      fireEvent.pointerUp(bdTouch)
      act(() => { vi.advanceTimersByTime(100) })
      fireEvent.click(bdTouch)
      expect(ui.container.querySelector('#ag-prism-periodic-picker-root')).not.toBeNull()
      act(() => { vi.advanceTimersByTime(300) })
      fireEvent.click(bdTouch)
      expect(ui.container.querySelector('#ag-prism-periodic-picker-root')).toBeNull()

      // Also cover onPointerEnd when ignoreBackdropUntilRef already cleared to 0 while suppressNextClickRef set
      fireEvent.pointerDown(trigger, { button: 0, clientX: 50, clientY: 50 })
      act(() => { vi.advanceTimersByTime(PERIODIC_LONG_PRESS_MS + 10) })
      const bd2 = ui.container.querySelector('#ag-prism-periodic-picker-root') as HTMLElement
      fireEvent.click(bd2)
      fireEvent.pointerUp(bd2)
      act(() => { vi.advanceTimersByTime(300) })
      if (ui.container.querySelector('#ag-prism-periodic-picker-root')) {
        fireEvent.keyDown(document, { key: 'Escape' })
      }

      // M3B polish #4: EffortSliderController structSig change cancels active knobRaf & syncs motionState to targetPct
      ctrl.configure({
        enabled: true,
        effortSliderModule: 'on',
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
