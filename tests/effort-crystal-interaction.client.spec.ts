// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as crystal from '../src/theme/client/runtime/crystal-prism-bar.ts'
import { EffortSliderController, knobOffsetOf, rememberModelEffort, writeEffortSliderSettings, type EffortSliderConfig, type ModelBridgeEffort, type ModelBridgeSnapshot } from '../src/theme/client/runtime/effort-slider.ts'
import { EFFORT_SETTINGS_I18N } from '../src/theme/client/runtime/upstream-effort-i18n.cjs'
import { MOTION_OCCLUDED_ATTRIBUTE, MOTION_VISIBILITY_EVENT } from '../src/theme/shared/window-visibility.ts'

const config: EffortSliderConfig = {
  enabled: true, effortSliderMaterial: 'crystal', effortSliderModule: 'on', effortMemory: 'off', localeCode: 'en',
  isDark: true, accentTone: 'follow', palette: 'obsidian', ambientIntensity: 1, reduceMotion: false,
}

function snapshot(singleEffort = false): ModelBridgeSnapshot {
  return {
    current: { provider: 'deepseek', model: 'deepseek-v4-pro', reasoningEffort: 'high' },
    effectiveEffort: 'high', locked: false, open: true, pane: 'effort',
    groups: [{ id: 'deepseek', name: 'DeepSeek', models: [{
      id: 'deepseek-v4-pro', name: 'DeepSeek V4 Pro',
      reasoning: { defaultEffort: 'high', efforts: singleEffort ? [{ id: 'high', name: 'High' }] : [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }] },
    }] }],
  }
}

function effortSnapshot(efforts: readonly ModelBridgeEffort[]): ModelBridgeSnapshot {
  const first = efforts[0]!
  return {
    ...snapshot(),
    current: { provider: 'deepseek', model: 'deepseek-v4-pro', reasoningEffort: first.id },
    effectiveEffort: first.id,
    groups: [{ id: 'deepseek', name: 'DeepSeek', models: [{
      id: 'deepseek-v4-pro', name: 'DeepSeek V4 Pro', reasoning: { defaultEffort: first.id, efforts },
    }] }],
  }
}

function emit(state: ModelBridgeSnapshot): void {
  document.dispatchEvent(new CustomEvent('dsh:prism:model-state', { detail: state }))
}

function expectAutoStatus(track: HTMLElement, name: string): void {
  expect(track.getAttribute('role')).toBe('status')
  expect(track.tabIndex).toBe(-1)
  expect(track.getAttribute('aria-label')).toBe(name)
  expect(track.closest('.ces-ag-effort-row')?.querySelector('.ces-ag-effort-value')?.textContent).toBe(name)
  for (const attribute of ['aria-valuemin', 'aria-valuemax', 'aria-valuenow', 'aria-valuetext', 'aria-disabled']) {
    expect(track.hasAttribute(attribute), attribute).toBe(false)
  }
  expect(track.querySelector('.ces-knob, .ces-ticks')).toBeNull()
}

function mock2D(): CanvasRenderingContext2D {
  const gradient = { addColorStop: vi.fn() }
  return {
    save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(), closePath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(),
    arc: vi.fn(), roundRect: vi.fn(), clip: vi.fn(), fill: vi.fn(), stroke: vi.fn(), fillRect: vi.fn(), clearRect: vi.fn(),
    setTransform: vi.fn(), createLinearGradient: vi.fn(() => gradient), createRadialGradient: vi.fn(() => gradient),
  } as unknown as CanvasRenderingContext2D
}

const frames = new Map<number, FrameRequestCallback>()
let clock = 0
let nextFrame = 0
let hidden = false
const controllers: EffortSliderController[] = []

beforeEach(() => {
  clock = nextFrame = 0
  hidden = false
  frames.clear()
  localStorage.clear()
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden)
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
  vi.stubGlobal('devicePixelRatio', 1)
  vi.stubGlobal('ResizeObserver', undefined)
  vi.stubGlobal('requestAnimationFrame', vi.fn((callback: FrameRequestCallback) => {
    frames.set(++nextFrame, callback)
    return nextFrame
  }))
  vi.stubGlobal('cancelAnimationFrame', vi.fn((id: number) => { frames.delete(id) }))
  const rect = { left: 0, top: 0, width: 220, height: 28, right: 220, bottom: 28, x: 0, y: 0, toJSON: () => ({}) }
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(rect)
  const context = mock2D()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) => kind === '2d' ? context : null) as never)
})

afterEach(() => {
  for (const controller of controllers.splice(0)) controller.destroy()
  document.documentElement.removeAttribute(MOTION_OCCLUDED_ATTRIBUTE)
  document.body.replaceChildren()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function mount(singleEffort = false, overrides: Partial<EffortSliderConfig> = {}, state = snapshot(singleEffort)) {
  const mountSpy = vi.spyOn(crystal, 'mountCrystalPrismBar')
  document.body.replaceChildren()
  const root = document.createElement('div')
  root.setAttribute('data-model-selector-root', '')
  const select = vi.fn()
  root.addEventListener('dsh:prism:select-model', select)
  const panel = document.createElement('div')
  panel.setAttribute('data-model-selector-panel', '')
  const nativeEffort = document.createElement('div')
  nativeEffort.setAttribute('data-model-native-effort', '')
  const nativeButton = document.createElement('button')
  nativeButton.textContent = 'Native effort'
  nativeEffort.appendChild(nativeButton)
  panel.appendChild(nativeEffort)
  document.body.append(root, panel)
  const controller = new EffortSliderController(document, localStorage)
  controllers.push(controller)
  controller.configure({ ...config, ...overrides })
  controller.attach()
  emit(state)
  const track = panel.querySelector<HTMLElement>('.ces-track')!
  const handle = mountSpy.mock.results.at(-1)?.value as crystal.CrystalPrismHandle | null | undefined
  if (handle == null) throw new Error('Expected a real crystal renderer')
  return { controller, panel, track, handle, mountSpy, select, nativeEffort, nativeButton }
}

function pointer(track: HTMLElement, type: string, clientX = 205): void {
  track.dispatchEvent(new MouseEvent(type, { button: 0, clientX, clientY: 14, bubbles: true }))
}

function tick(): void {
  clock += 16
  const pending = [...frames.values()]
  frames.clear()
  for (const callback of pending) callback(clock)
}

function settle(): void {
  for (let count = 0; frames.size > 0 && count < 4000; count++) tick()
  expect(frames.size).toBe(0)
}

describe('explicit single native Auto effort status', () => {
  it.each([
    { id: 'auto', name: '由服务商决定' },
    { id: ' AUTO ', name: 'Native adaptive tier' },
    { id: 'provider-managed', name: 'Auto' },
    { id: 'opaque', name: ' aUtO ' },
    { id: 'opaque', name: '自動' },
    { id: 'opaque', name: '自动' },
  ])('uses the native label for $id / $name without exposing or selecting a range', effort => {
    const state = effortSnapshot([effort])
    const { controller, panel, track, handle, select } = mount(false, {}, state)
    expectAutoStatus(track, effort.name)
    expect(track.querySelector('canvas')?.getAttribute('aria-hidden')).toBe('true')
    expect(handle.getDebugState().drawCount).toBeGreaterThan(0)
    for (const key of ['Home', 'End', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' ', 'Enter']) {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
      track.dispatchEvent(event)
      expect(event.defaultPrevented).toBe(false)
    }
    pointer(track, 'pointerdown', 14)
    pointer(track, 'pointermove', 205)
    pointer(track, 'pointerup', 205)
    track.click()
    emit({ ...state, locked: true, selecting: true })
    emit(state)
    controller.configure(config)
    expect(panel.querySelector('.ces-track')).toBe(track)
    expectAutoStatus(track, effort.name)
    expect(select).not.toHaveBeenCalled()
  })

  it.each([
    { id: 'high', name: 'High' },
    { id: 'BudgetAUTO', name: 'Automatic' },
    { id: 'automatic', name: 'Auto (recommended)' },
    { id: 'auto-high', name: 'Auto High' },
  ])('preserves the disabled slider for other sole native tiers: $id', effort => {
    const base = effortSnapshot([effort])
    const state = { ...base, providerDefaultLabel: 'Auto', groups: base.groups.map(group => ({
      ...group, name: 'Auto', models: group.models.map(model => ({ ...model, name: 'Auto Orchestrator' })),
    })) }
    const { track, select } = mount(false, {}, state)
    expect(track.getAttribute('role')).toBe('slider')
    expect(track.tabIndex).toBe(0)
    expect(track.getAttribute('aria-valuetext')).toBe(effort.name)
    expect(track.getAttribute('aria-valuemax')).toBe('0')
    expect(track.getAttribute('aria-disabled')).toBe('true')
    track.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }))
    pointer(track, 'pointerdown', 14)
    pointer(track, 'pointerup', 205)
    expect(select).not.toHaveBeenCalled()
  })

  it('keeps multiple native efforts including Auto selectable through the native bridge', () => {
    const { track, select } = mount(false, {}, effortSnapshot([{ id: 'auto', name: 'Native Auto' }, { id: 'high', name: 'High' }]))
    expect(track.getAttribute('role')).toBe('slider')
    expect(track.getAttribute('aria-valuemax')).toBe('1')
    expect(track.getAttribute('aria-disabled')).toBe('false')
    for (const key of ['End', 'Home']) track.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
    expect(select.mock.calls.map(([event]) => (event as CustomEvent).detail)).toEqual([
      { provider: 'deepseek', model: 'deepseek-v4-pro', reasoningEffort: 'high' },
      { provider: 'deepseek', model: 'deepseek-v4-pro', reasoningEffort: 'auto' },
    ])
  })

  it('keeps the full native ladder, row and section colors in sync across selection and native acknowledgement', () => {
    const colors = ['auto', 'off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra', 'fixed']
    const efforts = colors.map(color => ({ id: color === 'ultra' ? 'provider-ultra' : color, name: color === 'ultra' ? '極致' : `Native ${color}` }))
    const state = effortSnapshot(efforts)
    const { track, handle, select } = mount(false, { reduceMotion: true, accentTone: 'iris' }, state)
    const row = track.closest<HTMLElement>('.ces-ag-effort-row')!
    const section = track.closest<HTMLElement>('.ces-ag-section')!
    expect(track.getAttribute('aria-valuemax')).toBe(String(efforts.length - 1))
    for (const [i, { id, name }] of efforts.entries()) {
      if (i > 0) {
        track.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
        expect((select.mock.calls.at(-1)![0] as CustomEvent).detail.reasoningEffort).toBe(id)
      }
      expect(row.dataset.prismEffortColor).toBe(colors[i])
      emit({ ...state, effectiveEffort: id, current: { ...state.current!, reasoningEffort: id } })
      expect(section.dataset.prismEffortColor).toBe(colors[i])
      expect(row.dataset.prismEffortColor).toBe(colors[i])
      expect(track.getAttribute('aria-valuetext')).toBe(name)
      expect(handle.getDebugState().accentCode).toBe(3)
      expect(select).toHaveBeenCalledTimes(i)
    }
    emit({ ...state, locked: true })
    expect(row.dataset.prismEffortColor).toBe('auto')
    track.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }))
    expect(select).toHaveBeenCalledTimes(efforts.length - 1)
  })

  it('retains a separate provider-default choice when a sole Auto effort has no declared default', () => {
    const efforts = [{ id: 'auto', name: 'Native Auto' }]
    const base = effortSnapshot(efforts)
    const state: ModelBridgeSnapshot = {
      ...base, current: { provider: 'deepseek', model: 'deepseek-v4-pro' }, effectiveEffort: undefined,
      providerDefaultLabel: 'Auto', groups: base.groups.map(group => ({
        ...group, models: group.models.map(model => ({ ...model, reasoning: { efforts } })),
      })),
    }
    const { track, select } = mount(false, {}, state)
    expect(track.getAttribute('role')).toBe('slider')
    expect(track.getAttribute('aria-valuemax')).toBe('1')
    for (const key of ['End', 'Home']) track.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
    expect(select.mock.calls.map(([event]) => (event as CustomEvent).detail)).toEqual([
      { provider: 'deepseek', model: 'deepseek-v4-pro', reasoningEffort: 'auto' },
      { provider: 'deepseek', model: 'deepseek-v4-pro' },
    ])
  })

  it.each([{ id: 'auto', name: 'Native adaptive tier' }, { id: 'opaque', name: 'Auto' }])(
    'does not replay effort memory into a read-only $id tier on a native model switch', effort => {
      rememberModelEffort('deepseek', 'native-auto', effort.id)
      const { panel, select } = mount(false, { effortMemory: 'on' })
      const base = effortSnapshot([effort])
      const state: ModelBridgeSnapshot = {
        ...base, current: { provider: 'deepseek', model: 'native-auto' }, effectiveEffort: undefined,
        groups: base.groups.map(group => ({ ...group, models: group.models.map(model => ({ ...model, id: 'native-auto' })) })),
      }
      emit(state)
      emit({ ...state, locked: true, selecting: true })
      emit({ ...state, effectiveEffort: effort.id })
      expectAutoStatus(panel.querySelector<HTMLElement>('.ces-track')!, effort.name)
      expect(select).not.toHaveBeenCalled()
    },
  )

  it.each([false, true])('keeps the Auto canvas responsive to visibility and density with reduced motion %s', reduceMotion => {
    const name = 'Native adaptive tier'
    const { track, handle, select } = mount(false, { reduceMotion }, effortSnapshot([{ id: 'auto', name }]))
    const canvas = track.querySelector('canvas')!
    expect([canvas.width, canvas.height]).toEqual([220, 28])
    settle()
    const before = handle.getDebugState().drawCount
    pointer(track, 'pointerenter', 110)
    tick()
    expect(handle.getDebugState().drawCount > before).toBe(!reduceMotion)
    expect(frames.size).toBe(reduceMotion ? 0 : 1)
    hidden = true
    document.dispatchEvent(new Event('visibilitychange'))
    const suspended = handle.getDebugState().drawCount
    vi.stubGlobal('devicePixelRatio', 2)
    window.dispatchEvent(new Event('resize'))
    tick()
    expect(frames.size).toBe(0)
    expect(handle.getDebugState().drawCount).toBe(suspended)
    expect([canvas.width, canvas.height]).toEqual([220, 28])
    hidden = false
    document.dispatchEvent(new Event('visibilitychange'))
    expect([canvas.width, canvas.height]).toEqual([330, 42])
    expectAutoStatus(track, name)
    settle()
    expect(handle.isIdle()).toBe(true)
    expect(select).not.toHaveBeenCalled()
  })

  it('preserves settings focus and status when switching between crystal and static starfield', () => {
    const name = 'Native adaptive tier'
    const { controller, panel, track, handle, select, nativeEffort, nativeButton } = mount(false, {}, effortSnapshot([{ id: 'auto', name }]))
    const dispose = vi.spyOn(handle, 'dispose')
    track.dispatchEvent(new KeyboardEvent('keydown', { key: 'F10', shiftKey: true, bubbles: true, cancelable: true }))
    panel.querySelector<HTMLButtonElement>('[data-ces-setting="quick"]')!.click()
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    const updated = panel.querySelector<HTMLElement>('.ces-track')!
    expectAutoStatus(updated, name)
    expect(document.activeElement).toBe(updated)
    controller.configure({ ...config, effortSliderMaterial: 'starfield', reduceMotion: true })
    const stars = panel.querySelector<HTMLElement>('.ces-track')!
    expectAutoStatus(stars, name)
    expect(stars.querySelector('canvas')).toBeNull()
    expect(document.activeElement).toBe(stars)
    expect(dispose).toHaveBeenCalledOnce()
    expect(frames.size).toBe(0)
    controller.configure(config)
    const restored = panel.querySelector<HTMLElement>('.ces-track')!
    expectAutoStatus(restored, name)
    expect(restored.querySelector('canvas')).not.toBeNull()
    expect(document.activeElement).toBe(restored)
    expect(nativeEffort.hidden).toBe(true)
    controller.destroy()
    expect(nativeEffort.hidden).toBe(false)
    expect(document.activeElement).toBe(nativeButton)
    expect(select).not.toHaveBeenCalled()
  })

  it('retires Auto and adjustable canvases across native capability changes without late gesture writes', () => {
    const auto = effortSnapshot([{ id: 'auto', name: 'Native adaptive tier' }])
    const { controller, panel, track, handle, mountSpy, select } = mount(false, {}, auto)
    track.focus()
    pointer(track, 'pointerenter', 110)
    const retiredFrames = [...frames.values()]
    const canvas = track.querySelector('canvas')!
    const dispose = vi.spyOn(handle, 'dispose')
    emit(effortSnapshot([{ id: 'auto', name: 'Native adaptive tier' }, { id: 'high', name: 'High' }]))
    const slider = panel.querySelector<HTMLElement>('.ces-track')!
    const adjustable = mountSpy.mock.results.at(-1)!.value as crystal.CrystalPrismHandle
    const step = vi.spyOn(adjustable, 'step')
    const disposeAdjustable = vi.spyOn(adjustable, 'dispose')
    expect(slider.getAttribute('role')).toBe('slider')
    expect(document.activeElement).toBe(slider)
    expect(dispose).toHaveBeenCalledOnce()
    expect([canvas.width, canvas.height]).toEqual([0, 0])
    for (const callback of retiredFrames) callback(clock + 16)
    canvas.dispatchEvent(new Event('webglcontextrestored'))
    pointer(track, 'pointerdown', 14)
    pointer(track, 'pointerup', 205)
    expect(step).not.toHaveBeenCalled()
    pointer(slider, 'pointerdown', 14)
    pointer(slider, 'pointermove', 205)
    emit(auto)
    pointer(slider, 'pointerup', 205)
    slider.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }))
    const status = panel.querySelector<HTMLElement>('.ces-track')!
    expectAutoStatus(status, 'Native adaptive tier')
    expect(document.activeElement).toBe(status)
    expect(disposeAdjustable).toHaveBeenCalledOnce()
    expect(select).not.toHaveBeenCalled()
    controller.destroy()
    expect(dispose).toHaveBeenCalledOnce()
    expect(disposeAdjustable).toHaveBeenCalledOnce()
    expect(frames.size).toBe(0)
  })

  it.each(['disabled', 'closed', 'destroyed'])('releases the Auto canvas and restores native controls when %s', ending => {
    vi.useFakeTimers()
    try {
      const state = effortSnapshot([{ id: 'auto', name: 'Native adaptive tier' }])
      const { controller, panel, track, handle, select, nativeEffort, nativeButton } = mount(false, {}, state)
      const canvas = track.querySelector('canvas')!
      const dispose = vi.spyOn(handle, 'dispose')
      track.focus()
      pointer(track, 'pointerdown', 110)
      const retiredFrames = [...frames.values()]
      if (ending === 'disabled') controller.configure({ ...config, enabled: false })
      if (ending === 'closed') emit({ ...state, open: false })
      if (ending === 'destroyed') controller.destroy()
      expect(dispose).toHaveBeenCalledOnce()
      expect([canvas.width, canvas.height]).toEqual([0, 0])
      expect(nativeEffort.hidden).toBe(false)
      expect(document.activeElement).toBe(nativeButton)
      const step = vi.spyOn(handle, 'step')
      vi.advanceTimersByTime(500)
      for (const callback of retiredFrames) callback(clock + 16)
      canvas.dispatchEvent(new Event('webglcontextrestored'))
      pointer(track, 'pointermove', 205)
      pointer(track, 'pointerup', 205)
      track.dispatchEvent(new KeyboardEvent('keydown', { key: 'ContextMenu', bubbles: true }))
      expect(step).not.toHaveBeenCalled()
      expect(panel.querySelector('.ces-ag-section')).toBeNull()
      expect(frames.size).toBe(0)
      expect(select).not.toHaveBeenCalled()
      controller.destroy()
      expect(dispose).toHaveBeenCalledOnce()
    } finally { vi.useRealTimers() }
  })
})

describe('real effort crystal pointer wake and lifetime', () => {
  it.each(Object.keys(EFFORT_SETTINGS_I18N))('uses the upstream %s settings labels, hints and selected state', language => {
    const localeCode = language as EffortSliderConfig['localeCode']
    const { track } = mount(false, { localeCode })
    track.dispatchEvent(new KeyboardEvent('keydown', { key: 'F10', shiftKey: true, bubbles: true, cancelable: true }))
    const popup = document.querySelector('[data-ces-settings]')!
    const pack = EFFORT_SETTINGS_I18N[localeCode]
    expect(popup.textContent).toContain(pack.motionLbl)
    expect(popup.textContent).toContain(pack.ticksLbl)
    expect(popup.querySelector('[data-ces-setting="fast"]')?.getAttribute('title')).toBe(pack.fastHint)
    expect(popup.querySelector('[data-ces-setting="highlight"]')?.getAttribute('aria-pressed')).toBe('true')
    expect(popup.querySelector('[data-ces-setting="full"]')?.textContent).toBe(pack.fullLbl)
    expect((window as unknown as Record<string, unknown>).__agEffortSliderI18n).toBeUndefined()
  })

  it('keeps focus after settings edits, copies current diagnostics and closes back to the slider', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    const { panel, track } = mount()
    track.dispatchEvent(new KeyboardEvent('keydown', { key: 'ContextMenu', bubbles: true, cancelable: true }))
    const quick = panel.querySelector<HTMLButtonElement>('[data-ces-setting="quick"]')!
    const popup = quick.closest('[data-ces-settings]')
    track.focus()
    quick.click()
    expect(quick.isConnected).toBe(true)
    expect(panel.querySelector('[data-ces-settings]')).toBe(popup)
    expect(document.activeElement?.getAttribute('data-ces-setting')).toBe('quick')
    expect(document.activeElement?.getAttribute('aria-pressed')).toBe('true')
    const copy = panel.querySelector<HTMLButtonElement>('[data-ces-setting="copy"]')!
    copy.click()
    await vi.waitFor(() => expect(copy.textContent).toBe('Copied'))
    expect(JSON.parse(writeText.mock.calls[0]![0])).toMatchObject({ settings: { motion: 'quick' },
      state: { mode: 'on', mountedPrism: true, rememberEffort: false } })
    const focusExit = vi.fn((event: FocusEvent) => {
      expect(quick.isConnected).toBe(true)
      expect(event.relatedTarget).toBe(panel.querySelector('.ces-track'))
    })
    quick.addEventListener('focusout', focusExit)
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    document.activeElement!.dispatchEvent(escape)
    expect(focusExit).toHaveBeenCalledOnce()
    expect(escape.defaultPrevented).toBe(true)
    expect(panel.querySelector('[data-ces-settings]')).toBeNull()
    expect(document.activeElement).toBe(panel.querySelector('.ces-track'))
    expect(panel.isConnected).toBe(true)
  })

  it('consumes settings Escape before native document capture and restores native Escape afterward', () => {
    const nativeEscape = vi.fn()
    document.addEventListener('keydown', nativeEscape, true)
    try {
      const { track } = mount()
      track.dispatchEvent(new KeyboardEvent('keydown', { key: 'F10', shiftKey: true, bubbles: true, cancelable: true }))
      nativeEscape.mockClear()
      document.querySelector<HTMLElement>('[data-ces-setting="fast"]')!
        .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
      expect(nativeEscape).not.toHaveBeenCalled()
      expect(document.activeElement).toBe(track)
      track.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
      expect(nativeEscape).toHaveBeenCalledOnce()
    } finally {
      document.removeEventListener('keydown', nativeEscape, true)
    }
  })

  it('opens after a stationary 500ms press and cancels moving, released and disposed gestures', () => {
    vi.useFakeTimers()
    try {
      const { controller, track } = mount()
      const opened = () => Boolean(document.querySelector('[data-ces-settings]'))
      pointer(track, 'pointerdown', 110)
      vi.advanceTimersByTime(499)
      expect(opened()).toBe(false)
      vi.advanceTimersByTime(1)
      expect(opened()).toBe(true)
      document.querySelector<HTMLButtonElement>('[data-ces-setting="close"]')!.click()
      pointer(track, 'pointerdown', 110)
      pointer(track, 'pointermove', 117)
      vi.advanceTimersByTime(500)
      expect(opened()).toBe(false)
      pointer(track, 'pointerdown', 110)
      pointer(track, 'pointerup', 110)
      vi.advanceTimersByTime(500)
      expect(opened()).toBe(false)
      pointer(track, 'pointerdown', 110)
      controller.destroy()
      vi.advanceTimersByTime(500)
      expect(opened()).toBe(false)
    } finally { vi.useRealTimers() }
  })

  it.each(['60', '120', 'native'] as const)('admits %s FPS crystal work on a 144 Hz display, including pointer bursts', (targetFps) => {
    const capConfig = { ...config, targetFps }
    const { track, handle } = mount(false, capConfig)
    track.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }))
    const step = vi.spyOn(handle, 'step')
    const start = clock
    for (let frame = 1; frame <= 144; frame++) {
      clock = start + frame * 1000 / 144
      const pending = [...frames.values()]
      frames.clear()
      for (const callback of pending) callback(clock)
      pointer(track, 'pointermove', 100 + frame % 4)
    }
    const cap = targetFps === 'native' ? 144 : Number(targetFps)
    expect(step.mock.calls.length).toBeGreaterThanOrEqual(cap - 1)
    expect(step.mock.calls.length).toBeLessThanOrEqual(cap + 1)
    expect(frames.size).toBe(1)
  })

  it('aligns the painted 2D split with each native knob centre, including after resize', () => {
    const state = effortSnapshot(['off', 'low', 'medium', 'high', 'max'].map(id => ({ id, name: id })))
    const { track } = mount(false, { reduceMotion: true }, state)
    const canvas = track.querySelector('canvas')!
    const rects = vi.mocked(canvas.getContext('2d')!.fillRect)
    for (const [index, centre] of [14, 62, 110, 158, 206].entries()) {
      if (index > 0) track.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
      expect(track.getAttribute('aria-valuenow')).toBe(String(index))
      expect(rects.mock.lastCall?.[2]).toBeCloseTo(centre, 5)
    }
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(20, 0, 308, 28))
    window.dispatchEvent(new Event('resize'))
    expect(rects.mock.lastCall?.[2]).toBeCloseTo(294, 5)
    expect(frames.size).toBe(0)
  })

  it('tracks nearby light relative to the moving knob and clears it immediately on leave or suspension', () => {
    const { track, panel, handle } = mount()
    const knob = track.querySelector<HTMLElement>('.ces-knob')!
    const x = () => knob.style.getPropertyValue('--knob-px')
    pointer(track, 'pointerenter', 200)
    tick()
    expect(x()).toBe('-6px')
    pointer(track, 'pointermove', 149)
    tick()
    expect(x()).toBe('-9999px')
    pointer(track, 'pointermove', 150)
    tick()
    expect(x()).toBe('-56px')
    pointer(track, 'pointerleave')
    expect(x()).toBe('-9999px')
    pointer(track, 'pointerenter', 206)
    tick()
    expect(x()).toBe('0px')
    document.documentElement.setAttribute(MOTION_OCCLUDED_ATTRIBUTE, '1')
    window.dispatchEvent(new Event(MOTION_VISIBILITY_EVENT))
    expect(x()).toBe('-9999px')
    expect(frames.size).toBe(0)
    document.documentElement.removeAttribute(MOTION_OCCLUDED_ATTRIBUTE)
    window.dispatchEvent(new Event(MOTION_VISIBILITY_EVENT))
    pointer(track, 'pointerenter', 205)
    tick()
    expect(x()).toBe('-1px')
    const draws = handle.getDebugState().drawCount
    panel.setAttribute('data-state', 'closed')
    tick()
    expect(frames.size).toBe(0)
    expect(handle.getDebugState().drawCount).toBe(draws)
    expect(x()).toBe('-9999px')
  })

  it.each([
    { down: 206, up: 20, index: '0', offset: '6px', submissions: 1 },
    { down: 14, up: 200, index: '1', offset: '-6px', submissions: 0 },
  ])('uses the release point for the rim without a final move at $up', ({ down, up, index, offset, submissions }) => {
    writeEffortSliderSettings({ motion: 'quick' })
    const { track, select } = mount()
    const knob = track.querySelector<HTMLElement>('.ces-knob')!
    pointer(track, 'pointerdown', down)
    tick()
    track.dispatchEvent(new MouseEvent('pointerup', { clientX: up, clientY: 10, bubbles: true }))
    tick()
    expect(track.getAttribute('aria-valuenow')).toBe(index)
    expect(select).toHaveBeenCalledTimes(submissions)
    expect(knob.style.getPropertyValue('--knob-px')).toBe(offset)
    expect(knob.style.getPropertyValue('--knob-py')).toBe('-4px')
  })

  it.each([{ reduceMotion: true }, { ambientIntensity: 0 }])('keeps knob lighting off for %o', overrides => {
    const { track } = mount(false, overrides)
    pointer(track, 'pointerenter', 202)
    settle()
    expect(track.querySelector<HTMLElement>('.ces-knob')!.style.getPropertyValue('--knob-px')).toBe('')
  })

  it('uses one native frame for concurrent knob and crystal animation', () => {
    const { track } = mount()
    settle()
    pointer(track, 'pointerenter', 110)
    track.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }))
    expect(frames.size).toBe(1)
  })

  it.each(['crystal', 'starfield'] as const)('leaves composing and already handled keys untouched with %s', (effortSliderMaterial) => {
    const { controller } = mount()
    controller.configure({ ...config, effortSliderMaterial })
    const track = document.querySelector<HTMLElement>('.ces-track')!
    const before = track.getAttribute('aria-valuenow')
    const select = vi.fn()
    const root = document.querySelector('[data-model-selector-root]')!
    root.addEventListener('dsh:prism:select-model', select)
    track.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, isComposing: true }))
    const handled = new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true })
    handled.preventDefault()
    track.dispatchEvent(handled)
    expect(track.getAttribute('aria-valuenow')).toBe(before)
    expect(select).not.toHaveBeenCalled()
  })
  it('keeps the only active choice on a binary Off/On ladder at the base brightness', () => {
    const { controller } = mount()
    controller.configure({ ...config, effortSliderMaterial: 'starfield' })
    emit(effortSnapshot([{ id: 'off', name: 'Off' }, { id: 'on', name: 'On' }]))
    const track = document.querySelector<HTMLElement>('.ces-track')!
    track.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }))
    settle()
    expect(track.getAttribute('aria-valuetext')).toBe('On')
    expect(track.hasAttribute('data-ces-off')).toBe(false)
    expect(track.querySelectorAll('.ces-tick.is-on')).toHaveLength(2)
    expect(track.querySelector('.ces-star:not([hidden])')).toBeNull()
    expect(Number(track.style.getPropertyValue('--ces-energy'))).toBe(0)
  })

  it.each(['fast', 'full'] as const)('keeps the material on the moving knob across two reversals in %s mode', (motion) => {
    const { controller, select } = mount()
    writeEffortSliderSettings({ motion })
    controller.configure({ ...config, effortSliderMaterial: 'starfield' })
    const initial = effortSnapshot(['off', 'low', 'high', 'max'].map(id => ({ id, name: id })))
    emit(initial)
    const track = document.querySelector<HTMLElement>('.ces-track')!
    const sample = () => ({
      lit: track.querySelectorAll('.ces-tick.is-on').length,
      particles: track.querySelectorAll('.ces-star:not([hidden])').length,
      energy: Number(track.style.getPropertyValue('--ces-energy')),
    })
    const move = (key: string) => track.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
    move('End')
    expect(track.getAttribute('aria-valuetext')).toBe('max')
    expect(sample()).toEqual({ lit: 1, particles: 0, energy: 0 })
    for (let i = 0; i < 120 && sample().particles < 12; i++) tick()
    const mid = sample()
    expect(mid.lit).toBe(3)
    expect(mid.energy).toBeGreaterThan(.5)
    expect(mid.particles).toBeLessThan(22)
    move('Home')
    expect(track.getAttribute('aria-valuetext')).toBe('off')
    expect(sample()).toEqual(mid)
    settle()
    expect(sample()).toEqual({ lit: 1, particles: 0, energy: 0 })
    move('End')
    settle()
    expect(sample()).toEqual({ lit: 4, particles: 22, energy: 1 })
    expect(select).toHaveBeenCalledTimes(3)
  })

  it.each(['fast', 'quick', 'full'] as const)('accelerates stars individually from the first energized tier in %s mode', (motion) => {
    const { controller } = mount()
    writeEffortSliderSettings({ motion })
    controller.configure({ ...config, effortSliderMaterial: 'starfield' })
    const base = snapshot()
    const levels = ['off', 'low', 'medium', 'high', 'max']
    const groups = [{ id: 'deepseek', name: 'DeepSeek', models: [{
      id: 'deepseek-v4-pro', name: 'DeepSeek Pro',
      reasoning: { defaultEffort: 'high', efforts: levels.map(id => ({ id, name: id })) },
    }] }]
    const durations: number[] = []
    const densities: number[] = []
    let firstStar: Element | null = null
    for (const effort of levels) {
      document.dispatchEvent(new CustomEvent('dsh:prism:model-state', { detail: {
        ...base, groups, current: { ...base.current!, reasoningEffort: effort }, effectiveEffort: effort,
      } }))
      settle()
      const stars = document.querySelector<HTMLElement>('.ces-stars')!
      expect(stars.getAttribute('data-star-motion')).toBe('full')
      const periods = Array.from(stars.children, star => Number.parseFloat((star as HTMLElement).style.getPropertyValue('--ces-star-duration')))
      expect(new Set(periods).size).toBeGreaterThan(15)
      durations.push(periods[0]!)
      if (effort === 'max') {
        const mean = motion === 'quick' ? 3.9 : 1.5
        expect(periods.every(period => Math.abs(period - mean) <= mean * .081)).toBe(true)
        const delays = Array.from(stars.children, star => Number.parseFloat((star as HTMLElement).style.getPropertyValue('--ces-star-delay')))
        expect(delays.every((delay, i) => delay < 0 && delay >= -periods[i]!)).toBe(true)
      }
      densities.push(stars.querySelectorAll('.ces-star:not([hidden])').length)
      if (firstStar === null) firstStar = stars.firstElementChild
      else expect(stars.firstElementChild).toBe(firstStar)
    }
    expect(durations[0]).toBe(durations[1])
    for (let index = 2; index < levels.length; index++) {
      expect(durations[index]).toBeLessThan(durations[index - 1]!)
    }
    expect(densities.slice(0, 2)).toEqual([0, 0])
    for (let index = 2; index < levels.length; index++) {
      expect(densities[index]).toBeGreaterThan(densities[index - 1]!)
    }
    expect(durations[2]! / durations.at(-1)!).toBeCloseTo(3, 2)
  })

  it('retains the animated field while an effort save locks input and clears it on a durable lock', () => {
    const { controller, select } = mount()
    controller.configure({ ...config, effortSliderMaterial: 'starfield' })
    const track = document.querySelector<HTMLElement>('.ces-track')!
    const star = track.querySelector<HTMLElement>('.ces-star:not([hidden])')!
    emit({ ...snapshot(), selecting: true, locked: true })
    expect(track.getAttribute('aria-disabled')).toBe('true')
    track.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }))
    expect(select).not.toHaveBeenCalled()
    expect(track.querySelector('.ces-star:not([hidden])')).toBe(star)
    emit({ ...snapshot(), selecting: false, locked: true })
    expect(track.querySelector('.ces-star:not([hidden])')).toBeNull()
  })

  it('removes the current-model effort control while browsing another provider and restores it on return', () => {
    mount()
    const base = snapshot()
    document.dispatchEvent(new CustomEvent('dsh:prism:model-state', { detail: { ...base, browsingProvider: 'other' } }))
    expect(document.querySelector('.ces-track')).toBeNull()
    document.dispatchEvent(new CustomEvent('dsh:prism:model-state', { detail: { ...base, browsingProvider: 'deepseek' } }))
    expect(document.querySelector('.ces-track')).not.toBeNull()
  })

  it('suspends full starfield motion while hidden and retains a static field under reduced motion', () => {
    const { controller, handle } = mount()
    const dispose = vi.spyOn(handle, 'dispose')
    writeEffortSliderSettings({ motion: 'full' })
    controller.configure({ ...config, effortSliderMaterial: 'starfield' })
    const section = document.querySelector<HTMLElement>('.ces-ag-section')!
    expect(section.querySelector('.ces-stars')?.getAttribute('data-star-motion')).toBe('full')
    const track = section.querySelector<HTMLElement>('.ces-track')!
    track.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }))
    expect(frames.size).toBe(1)
    hidden = true
    document.dispatchEvent(new Event('visibilitychange'))
    expect(section.getAttribute('data-effort-suspended')).toBe('true')
    expect(frames.size).toBe(0)
    hidden = false
    document.dispatchEvent(new Event('visibilitychange'))
    expect(section.getAttribute('data-effort-suspended')).toBe('false')
    controller.configure({ ...config, effortSliderMaterial: 'starfield', reduceMotion: true })
    expect(section.querySelector('.ces-stars')?.getAttribute('data-star-motion')).toBe('static')
    expect(section.querySelectorAll('.ces-star')).toHaveLength(22)
    expect(section.querySelector('canvas')).toBeNull()
    expect(frames.size).toBe(0)
    expect(dispose).toHaveBeenCalledOnce()
  })

  it('switches to a static starfield without a canvas, preserves focus and native keyboard selection, and restores crystal', () => {
    const { controller, track, handle, mountSpy } = mount()
    settle()
    track.focus()
    const dispose = vi.spyOn(handle, 'dispose')
    const select = vi.fn()
    document.querySelector('[data-model-selector-root]')!.addEventListener('dsh:prism:select-model', select)
    controller.configure({ ...config, effortSliderMaterial: 'starfield', reduceMotion: true })
    const stars = document.querySelector<HTMLElement>('[data-effort-material="starfield"] .ces-track')!
    expect(stars).not.toBeNull()
    expect(stars.querySelectorAll('.ces-star')).toHaveLength(22)
    expect(stars.querySelector('canvas')).toBeNull()
    expect(dispose).toHaveBeenCalledOnce()
    expect(document.activeElement).toBe(stars)
    expect(frames.size).toBe(0)
    stars.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }))
    expect(select).toHaveBeenCalledOnce()
    expect((select.mock.calls[0]![0] as CustomEvent).detail).toMatchObject({ reasoningEffort: 'low' })
    controller.configure({ ...config, effortSliderMaterial: 'starfield', reduceMotion: true })
    stars.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }))
    expect(select).toHaveBeenCalledTimes(2)
    expect((select.mock.calls[1]![0] as CustomEvent).detail).toMatchObject({ reasoningEffort: 'high' })
    controller.configure(config)
    expect(document.querySelector('[data-effort-material="crystal"] canvas')).not.toBeNull()
    expect(mountSpy).toHaveBeenCalledTimes(2)
    controller.destroy()
    expect(document.querySelector('.ces-ag-section')).toBeNull()
    expect(frames.size).toBe(0)
  })

  it.each([false, true])('repaints a sleeping track on layout-only resizes with reduced motion %s', reduceMotion => {
    let receive!: ResizeObserverCallback
    const observer = { observe: vi.fn(), unobserve: vi.fn(), disconnect: vi.fn() }
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: ResizeObserverCallback) { receive = callback }
      observe = observer.observe
      unobserve = observer.unobserve
      disconnect = observer.disconnect
    })
    const { controller, track, panel, handle, select } = mount(false, { reduceMotion })
    const canvas = track.querySelector('canvas')!
    const resize = (target: Element, width: number, height: number) => {
      receive([{ target, contentRect: new DOMRect(0, 0, width, height) } as ResizeObserverEntry], observer)
    }
    settle()
    const before = handle.getDebugState().drawCount
    expect(observer.observe).toHaveBeenCalledWith(track)
    expect(observer.observe).toHaveBeenCalledWith(panel)
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(20, 0, 270, 28))
    resize(track, 272, 30)
    expect([canvas.width, canvas.height]).toEqual([270, 28])
    resize(canvas, 270, 28)
    expect(handle.getDebugState().drawCount).toBe(before + 1)
    resize(canvas, 320, 32)
    expect([canvas.width, canvas.height]).toEqual([320, 32])
    expect(handle.getDebugState()).toMatchObject({ drawCount: before + 2, idle: true })
    resize(canvas, 0, 0)
    expect(handle.getDebugState().drawCount).toBe(before + 2)
    resize(canvas, 320, 32)
    expect(handle.getDebugState().drawCount).toBe(before + 3)
    expect(frames.size).toBe(0)
    hidden = true
    document.dispatchEvent(new Event('visibilitychange'))
    resize(canvas, 380, 32)
    expect(handle.getDebugState().drawCount).toBe(before + 3)
    hidden = false
    document.dispatchEvent(new Event('visibilitychange'))
    settle()
    expect([canvas.width, canvas.height]).toEqual([380, 32])
    const draws = handle.getDebugState().drawCount
    panel.setAttribute('data-state', 'closed')
    resize(canvas, 420, 32)
    expect(handle.getDebugState().drawCount).toBe(draws)
    expect(frames.size).toBe(0)
    panel.setAttribute('data-state', 'open')
    emit(snapshot())
    settle()
    expect([canvas.width, canvas.height]).toEqual([420, 32])
    expect(select).not.toHaveBeenCalled()
    controller.destroy()
    resize(canvas, 480, 32)
    expect([canvas.width, canvas.height]).toEqual([0, 0])
    expect(frames.size).toBe(0)
  })

  it.each([false, true])('resizes an idle crystal on density changes without leaving a frame loop with reduced motion %s', (reduceMotion) => {
    const { controller, track, handle } = mount(false, { reduceMotion })
    settle()
    const canvas = track.querySelector('canvas')!
    expect([canvas.width, canvas.height]).toEqual([220, 28])
    const drawCount = handle.getDebugState().drawCount

    vi.stubGlobal('devicePixelRatio', 2)
    window.dispatchEvent(new Event('resize'))
    expect([canvas.width, canvas.height]).toEqual([330, 42]) // beta.10 crystal DPR cap: 1.5
    expect(handle.getDebugState().drawCount).toBe(drawCount + 1)
    settle()

    hidden = true
    document.dispatchEvent(new Event('visibilitychange'))
    vi.stubGlobal('devicePixelRatio', 1)
    window.dispatchEvent(new Event('resize'))
    expect([canvas.width, canvas.height]).toEqual([330, 42])
    expect(frames.size).toBe(0)
    hidden = false
    document.dispatchEvent(new Event('visibilitychange'))
    expect([canvas.width, canvas.height]).toEqual([220, 28])
    settle()

    const step = vi.spyOn(handle, 'step')
    controller.destroy()
    vi.stubGlobal('devicePixelRatio', 2)
    window.dispatchEvent(new Event('resize'))
    expect(step).not.toHaveBeenCalled()
    expect([canvas.width, canvas.height]).toEqual([0, 0])
    expect(frames.size).toBe(0)
  })

  it.each([false, true])('redraws an idle crystal after context loss and restoration with reduced motion %s', (reduceMotion) => {
    const { controller, track, handle } = mount(false, { reduceMotion })
    settle()
    const canvas = track.querySelector('canvas')!
    const step = vi.spyOn(handle, 'step')
    canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }))
    expect(step).toHaveBeenCalledOnce()
    canvas.dispatchEvent(new Event('webglcontextrestored'))
    expect(step).toHaveBeenCalledTimes(2)
    settle()
    controller.configure({ ...config, enabled: false })
    step.mockClear()
    canvas.dispatchEvent(new Event('webglcontextrestored'))
    expect(step).not.toHaveBeenCalled()
    expect(frames.size).toBe(0)
  })

  it('keeps frames on blur but drops an occluded drag and resumes on the same canvas', () => {
    const { track, handle, select } = mount()
    const canvas = track.querySelector('canvas')
    const step = vi.spyOn(handle, 'step')
    pointer(track, 'pointerdown', 14)
    window.dispatchEvent(new Event('blur'))
    expect(frames.size).toBe(1)
    expect(select).not.toHaveBeenCalled()
    pointer(track, 'pointerdown', 14)
    document.documentElement.setAttribute(MOTION_OCCLUDED_ATTRIBUTE, '1')
    window.dispatchEvent(new Event(MOTION_VISIBILITY_EVENT))
    expect(frames.size).toBe(0)
    step.mockClear()
    pointer(track, 'pointerup', 14)
    window.dispatchEvent(new Event('resize'))
    document.dispatchEvent(new Event('visibilitychange'))
    expect(select).not.toHaveBeenCalled()
    expect(step).not.toHaveBeenCalled()
    expect(frames.size).toBe(0)
    document.documentElement.removeAttribute(MOTION_OCCLUDED_ATTRIBUTE)
    window.dispatchEvent(new Event(MOTION_VISIBILITY_EVENT))
    expect(track.querySelector('canvas')).toBe(canvas)
    expect(track.getAttribute('aria-valuetext')).toBe('High')
    expect(frames.size).toBe(1)
    settle()
  })

  it('suspends both motion loops while hidden and resumes the current native effort without replaying retired frames', () => {
    const { track, handle } = mount()
    settle()
    pointer(track, 'pointerenter', 110)
    track.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }))
    expect(frames.size).toBe(1)
    const retiredFrames = [...frames.values()]
    hidden = true
    document.dispatchEvent(new Event('visibilitychange'))
    expect(frames.size).toBe(0)
    const step = vi.spyOn(handle, 'step')
    const selected = snapshot()
    document.dispatchEvent(new CustomEvent('dsh:prism:model-state', { detail: {
      ...selected, current: { ...selected.current, reasoningEffort: 'low' }, effectiveEffort: 'low',
    } }))
    expect(track.getAttribute('aria-valuenow')).toBe('0')
    expect(frames.size).toBe(0)
    expect(step).not.toHaveBeenCalled()
    hidden = false
    document.dispatchEvent(new Event('visibilitychange'))
    expect(frames.size).toBe(1)
    step.mockClear()
    for (const callback of retiredFrames) callback(clock + 16)
    expect(step).not.toHaveBeenCalled()
    expect(frames.size).toBe(1)
    for (let count = 0; count < 120; count++) tick()
    expect(track.style.getPropertyValue('--ces-fill')).toBe(knobOffsetOf(0))
    expect(handle.getDebugState().proximityFactor).toBe(0)
    // In the 2D fallback a stationary split has no animated liquid shader.
    settle()
    document.dispatchEvent(new CustomEvent('dsh:prism:model-state', { detail: snapshot() }))
    settle()
    expect(track.style.getPropertyValue('--ces-fill')).toBe(knobOffsetOf(1))
    expect(handle.isIdle()).toBe(true)
  })

  it.each([false, true])('wakes an idle %s single-effort track on hover, then releases proximity and sleeps on leave', (singleEffort) => {
    const { track, handle } = mount(singleEffort)
    settle()
    const before = handle.getDebugState().drawCount
    expect(handle.isIdle()).toBe(true)
    pointer(track, 'pointerenter', 110)
    tick()
    expect(handle.getDebugState().drawCount).toBeGreaterThan(before)
    expect(handle.getDebugState().proximityFactor).toBeGreaterThan(0)
    expect(frames.size).toBe(1)
    pointer(track, 'pointermove', 120)
    expect(frames.size).toBe(1)
    pointer(track, 'pointerleave')
    settle()
    expect(handle.getDebugState().proximityFactor).toBe(0)
    expect(handle.isIdle()).toBe(true)
  })

  it('renders and schedules a wake when pressing the already-selected effort without selecting it again', () => {
    const { track, handle } = mount()
    settle()
    const select = vi.fn()
    document.addEventListener('dsh:prism:select-model', select)
    try {
      const before = handle.getDebugState().drawCount
      pointer(track, 'pointerdown')
      expect(handle.getDebugState().waking).toBe(true)
      tick()
      expect(handle.getDebugState().drawCount).toBeGreaterThan(before)
      expect(frames.size).toBe(1)
      expect(select).not.toHaveBeenCalled()
      pointer(track, 'pointercancel')
      pointer(track, 'pointerleave')
      settle()
    } finally {
      document.removeEventListener('dsh:prism:select-model', select)
    }
  })

  it('keeps reduced motion static through hover, press, leave and keyboard selection', () => {
    const { track, handle } = mount(false, { reduceMotion: true })
    for (const event of ['pointerenter', 'pointermove', 'pointerdown', 'pointerup', 'pointerleave']) {
      pointer(track, event)
      expect(frames.size).toBe(0)
    }
    track.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }))
    expect(track.getAttribute('aria-valuenow')).toBe('0')
    expect(frames.size).toBe(0)
    expect(handle.getDebugState().reduceMotion).toBe(true)
    expect(handle.getDebugState().proximityFactor).toBe(0)
  })

  it('paints each reduced-motion effort change immediately within the same frame interval', () => {
    const { track, handle } = mount(false, { reduceMotion: true, targetFps: '60' })
    for (const [key, index] of [['Home', '0'], ['End', '1'], ['Home', '0']] as const) {
      const before = handle.getDebugState().drawCount
      track.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
      expect(track.getAttribute('aria-valuenow')).toBe(index)
      expect(handle.getDebugState().drawCount).toBeGreaterThan(before)
      expect(frames.size).toBe(0)
    }
  })

  it('cancels old work when motion changes and rejects events from the retired track', () => {
    const { controller, track, handle, mountSpy } = mount()
    pointer(track, 'pointermove')
    expect(frames.size).toBe(1)
    const dispose = vi.spyOn(handle, 'dispose')
    controller.configure({ ...config, reduceMotion: true })
    const current = mountSpy.mock.results.at(-1)?.value as crystal.CrystalPrismHandle
    const step = vi.spyOn(current, 'step')
    expect(dispose).toHaveBeenCalledTimes(1)
    expect(frames.size).toBe(0)
    for (const event of ['pointerenter', 'pointermove', 'pointerdown', 'pointerup', 'pointerleave']) pointer(track, event)
    track.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }))
    expect(step).not.toHaveBeenCalled()
    expect(frames.size).toBe(0)
    controller.destroy()
    expect(dispose).toHaveBeenCalledTimes(1)
    expect(document.querySelector('canvas')).toBeNull()
  })

  it.each(['disabled', 'closed', 'destroyed'])('disposes an active renderer once when %s and cannot wake it through detached events', (ending) => {
    const { controller, track, handle } = mount()
    pointer(track, 'pointermove')
    expect(frames.size).toBe(1)
    const dispose = vi.spyOn(handle, 'dispose')
    if (ending === 'disabled') controller.configure({ ...config, enabled: false })
    if (ending === 'closed') document.dispatchEvent(new CustomEvent('dsh:prism:model-state', { detail: { ...snapshot(), open: false } }))
    if (ending === 'destroyed') controller.destroy()
    expect(dispose).toHaveBeenCalledTimes(1)
    expect(frames.size).toBe(0)
    for (const event of ['pointerenter', 'pointermove', 'pointerdown', 'pointerleave']) pointer(track, event)
    expect(frames.size).toBe(0)
    expect(document.querySelector('canvas')).toBeNull()
    controller.destroy()
    expect(dispose).toHaveBeenCalledTimes(1)
  })

  it('keeps a retired frame from consuming the new renderer frame owner after disable/re-enable', () => {
    const { controller, track, mountSpy } = mount()
    pointer(track, 'pointermove')
    const retiredFrame = [...frames.values()][0]!
    controller.configure({ ...config, enabled: false })
    controller.configure(config)
    const newTrack = document.querySelector<HTMLElement>('.ces-track')!
    const current = mountSpy.mock.results.at(-1)?.value as crystal.CrystalPrismHandle
    pointer(newTrack, 'pointermove')
    const step = vi.spyOn(current, 'step')
    const dispose = vi.spyOn(current, 'dispose')
    expect(frames.size).toBe(1)
    retiredFrame(clock + 16)
    expect(step).not.toHaveBeenCalled()
    expect(frames.size).toBe(1)
    controller.destroy()
    expect(frames.size).toBe(0)
    expect(dispose).toHaveBeenCalledTimes(1)
  })
})
